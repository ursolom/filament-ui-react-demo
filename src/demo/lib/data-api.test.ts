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
  fetchListPage,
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
