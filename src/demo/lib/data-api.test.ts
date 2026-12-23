/**
 * Network-shape tests for the list data contract.
 * Run: bun test src/demo/lib/data-api.test.ts
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DEFAULT_PER_PAGE,
  PAGE_SIZE_OPTIONS,
  buildListUrl,
  buildOptionsUrl,
  buildStatsUrl,
  fetchListPage,
  fetchSearch,
  includeFor,
  mapTableQuery,
} from './data-api';
import { routeDataPlan } from './route-data';

describe('list requests', () => {
  test('showing 10 requests perPage=10, only the tasks collection', () => {
    assert.equal(DEFAULT_PER_PAGE, 10);
    assert.deepEqual([...PAGE_SIZE_OPTIONS], [10, 25, 50]);
    const url = buildListUrl('tasks', {
      page: 1,
      perPage: DEFAULT_PER_PAGE,
      include: includeFor('tasks'),
      fields: ['title', 'status', 'projectId', 'assignedTo'],
    });
    assert.match(url, /^\/api\/collections\/tasks\?/);
    assert.match(url, /perPage=10/);
    assert.doesNotMatch(url, /perPage=100/);
    // Relation labels via include, not related-collection fetches.
    assert.match(url, /include=project%2Cassignee/);
    assert.doesNotMatch(url, /projects|employees/);
  });

  test('page change requests only that page at the chosen size', () => {
    const url = buildListUrl('tasks', { page: 3, perPage: 25 });
    assert.match(url, /page=3/);
    assert.match(url, /perPage=25/);
  });

  test('fetchListPage issues exactly one request', async () => {
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response(
        JSON.stringify({ data: [], total: 60, page: 1, perPage: 10, totalPages: 6 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    try {
      const page = await fetchListPage('tasks', {
        page: 1,
        perPage: DEFAULT_PER_PAGE,
        include: includeFor('tasks'),
      });
      assert.equal(page?.perPage, 10);
      assert.equal(calls.length, 1);
      assert.match(calls[0], /\/api\/collections\/tasks\?/);
      assert.doesNotMatch(calls[0], /projects|employees|perPage=100/);
    } finally {
      globalThis.fetch = original;
    }
  });

  test('options search is limit+query, never a dump', () => {
    const url = buildOptionsUrl('employees', 'ali');
    assert.match(url, /\/api\/collections\/employees\/options\?/);
    assert.match(url, /limit=20/);
    assert.match(url, /q=ali/);
  });

  test('table query maps search/filter/sort server-side', () => {
    const mapped = mapTableQuery(
      'tasks',
      {
        search: 'login',
        columnSearch: {},
        filters: { status: 'in_progress', project: 'project_1' },
        sortColumn: 'projectId',
        sortDirection: 'desc',
        page: 1,
        perPage: 10,
      },
      [
        { name: 'status', kind: 'select' },
        { name: 'project', kind: 'select', attribute: 'projectId' },
      ],
    );
    assert.equal(mapped.search, 'login');
    assert.deepEqual(mapped.filters, {
      status: 'in_progress',
      projectId: 'project_1',
    });
    // Relation column sorts by the joined label.
    assert.equal(mapped.sort, 'projectName');
    assert.equal(mapped.dir, 'desc');
  });
});

describe('route data plan', () => {
  test('list route preloads no collection (page fetches itself)', () => {
    const plan = routeDataPlan('/admin/tasks');
    assert.equal(plan.kind, 'resource-list');
    assert.equal(plan.loadRecord, false);
    assert.equal(plan.loadStats, false);
  });

  test('dashboard is stats only; record page is the single record', () => {
    assert.equal(routeDataPlan('/admin/shop').loadStats, true);
    const record = routeDataPlan('/admin/tasks/task_1/edit');
    assert.equal(record.kind, 'resource-record');
    assert.equal(record.loadRecord, true);
    assert.equal(record.recordId, 'task_1');
  });

  test('auth routes load nothing', () => {
    assert.equal(routeDataPlan('/admin/login').kind, 'none');
  });
});

describe('non-scalar filters', () => {
  const baseQuery = {
    search: '',
    columnSearch: {},
    sortDirection: 'asc' as const,
    page: 1,
    perPage: 10,
  };

  test('multi/range/query serialize to the Go contract', () => {
    const url = buildListUrl('orders', {
      page: 1,
      perPage: 10,
      filters: {
        status: ['new', 'processing'],
        totalPrice: { from: '10', to: '99' },
        query: {
          type: 'group',
          boolean: 'and',
          rules: [
            { type: 'constraint', field: 'status', operator: 'eq', value: 'new' },
          ],
        },
      },
    });
    const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    assert.deepEqual(params.getAll('filter[status][]'), ['new', 'processing']);
    assert.equal(params.get('filter[totalPrice][from]'), '10');
    assert.equal(params.get('filter[totalPrice][to]'), '99');
    assert.deepEqual(JSON.parse(params.get('filter[query]')!), {
      type: 'group',
      boolean: 'and',
      rules: [
        { type: 'constraint', field: 'status', operator: 'eq', value: 'new' },
      ],
    });
  });

  test('mapTableQuery maps multi-select and date ranges', () => {
    const mapped = mapTableQuery(
      'orders',
      {
        ...baseQuery,
        filters: {
          status: ['new', 'processing'],
          createdAt: { from: '2026-01-01', until: '2026-01-31' },
          trashed: 'only',
        },
      },
      [
        { name: 'status', kind: 'multi-select' },
        { name: 'createdAt', kind: 'filter' },
        { name: 'trashed', kind: 'trashed' },
      ],
    );
    assert.deepEqual(mapped.filters.status, ['new', 'processing']);
    // Datetime field: date-only `to` becomes end-of-day.
    assert.deepEqual(mapped.filters.createdAt, {
      from: '2026-01-01',
      to: '2026-01-31T23:59:59.999Z',
    });
    assert.deepEqual(mapped.filters.query, {
      type: 'constraint',
      field: 'deletedAt',
      operator: 'isNotEmpty',
    });
    assert.deepEqual(mapped.unmapped, []);
  });

  test('mapTableQuery maps publishedFrom/publishedUntil and date_range attribute', () => {
    const post = mapTableQuery(
      'posts',
      {
        ...baseQuery,
        filters: {
          publishedAt: { publishedFrom: '2026-01-01', publishedUntil: '2026-02-01' },
        },
      },
      [{ name: 'publishedAt', kind: 'filter' }],
    );
    assert.deepEqual(post.filters.publishedAt, {
      from: '2026-01-01',
      to: '2026-02-01T23:59:59.999Z',
    });
    const timesheet = mapTableQuery(
      'timesheets',
      { ...baseQuery, filters: { date_range: { from: '2026-01-05', until: '2026-01-11' } } },
      [{ name: 'date_range', kind: 'filter', attribute: 'date' }],
    );
    // Plain date field keeps the inclusive date bound.
    assert.deepEqual(timesheet.filters.date, {
      from: '2026-01-05',
      to: '2026-01-11',
    });
  });

  test('trashed defaults to without-trashed scope', () => {
    const mapped = mapTableQuery(
      'orders',
      { ...baseQuery, filters: {} },
      [{ name: 'trashed', kind: 'trashed' }],
    );
    assert.deepEqual(mapped.filters.query, {
      type: 'constraint',
      field: 'deletedAt',
      operator: 'isEmpty',
    });
    const withTrashed = mapTableQuery(
      'orders',
      { ...baseQuery, filters: { trashed: 'with' } },
      [{ name: 'trashed', kind: 'trashed' }],
    );
    assert.equal(withTrashed.filters.query, undefined);
  });

  test('query-builder package operators translate to Go operators', () => {
    const mapped = mapTableQuery(
      'products',
      {
        ...baseQuery,
        filters: {
          queryBuilder: {
            type: 'group',
            boolean: 'or',
            rules: [
              { type: 'constraint', field: 'name', operator: 'contains', value: 'wid' },
              { type: 'constraint', field: 'price', operator: '>=', value: '100' },
              { type: 'constraint', field: 'isVisible', operator: 'isTrue' },
              { type: 'constraint', field: 'publishedAt', operator: 'on', value: '2026-01-15' },
              { type: 'constraint', field: 'sku', operator: 'startsWith', value: 'AB' },
              { type: 'constraint', field: 'barcode', operator: 'isEmpty' },
            ],
          },
        },
      },
      [
        {
          name: 'queryBuilder',
          kind: 'query-builder',
          constraints: [
            { name: 'name', type: 'text' },
            { name: 'price', type: 'number' },
            { name: 'isVisible', type: 'boolean' },
            { name: 'publishedAt', type: 'date' },
            { name: 'sku', type: 'text' },
            { name: 'barcode', type: 'text' },
          ],
        },
      ],
    );
    assert.deepEqual(mapped.filters.query, {
      type: 'group',
      boolean: 'or',
      rules: [
        { type: 'constraint', field: 'name', operator: 'contains', value: 'wid' },
        { type: 'constraint', field: 'price', operator: 'gte', value: 100 },
        { type: 'constraint', field: 'isVisible', operator: 'eq', value: true },
        {
          type: 'group',
          boolean: 'and',
          rules: [
            { type: 'constraint', field: 'publishedAt', operator: 'gte', value: '2026-01-15' },
            { type: 'constraint', field: 'publishedAt', operator: 'lt', value: '2026-01-16' },
          ],
        },
        { type: 'constraint', field: 'barcode', operator: 'isEmpty' },
      ],
    });
    // startsWith has no Go operator: dropped and reported.
    assert.deepEqual(mapped.unmapped, ['queryBuilder']);
  });

  test('stats URL carries search/filters/agg/groupBy, no listing params', () => {
    const url = buildStatsUrl('orders', {
      search: 'acme',
      filters: { status: ['new', 'processing'], totalPrice: { from: '10' } },
      agg: ['count', 'sum:totalPrice', 'avg:totalPrice'],
      groupBy: ['status'],
    });
    assert.match(url, /^\/api\/collections\/orders\/stats\?/);
    const params = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    assert.equal(params.get('search'), 'acme');
    assert.deepEqual(params.getAll('filter[status][]'), ['new', 'processing']);
    assert.equal(params.get('filter[totalPrice][from]'), '10');
    assert.equal(params.get('agg'), 'count,sum:totalPrice,avg:totalPrice');
    assert.equal(params.get('groupBy'), 'status');
    assert.equal(params.get('page'), null);
    assert.equal(params.get('perPage'), null);
    assert.equal(params.get('sort'), null);
  });

  test('fetchSearch resolves null on failure, [] on no hits', async () => {
    const original = globalThis.fetch;
    try {
      globalThis.fetch = (async () =>
        new Response('nope', { status: 503 })) as typeof fetch;
      assert.equal(await fetchSearch('acme', ['orders']), null);
      globalThis.fetch = (async () => {
        throw new Error('offline');
      }) as typeof fetch;
      assert.equal(await fetchSearch('acme', ['orders']), null);
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch;
      assert.deepEqual(await fetchSearch('acme', ['orders']), []);
      assert.deepEqual(await fetchSearch('  ', ['orders']), []);
    } finally {
      globalThis.fetch = original;
    }
  });
});
