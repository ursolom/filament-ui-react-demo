/**
 * Demo data API client — the only network path for list/record/
 * option/count reads.
 *
 * Contract (mirrors internal/api + internal/store in Go):
 * - List pages request exactly the UI page size (default 10,
 *   user-selectable 10/25/50) with search/filter/sort/page resolved
 *   server-side; the response is that page of DTOs + pagination
 *   metadata. Relation labels ride each DTO via `include=`
 *   (`projectName`, `assigneeName`, …) — related collections are
 *   never fetched to render a list.
 * - `fields=` projects the DTO to the list columns (+ FK/status
 *   fields row actions need); heavy fields (description, content,
 *   images) stay off the wire.
 * - Select options come from the async options endpoint
 *   (`?q=&limit=`), debounced by the Select component.
 * - Sidebar badges + collection counts come from /api/counts;
 *   global search is scoped to the searchable collections and
 *   returns {collection,id,label} DTOs.
 * - Filters serialize scalar (filter[field]=v), multi-select
 *   (filter[field][]=a&filter[field][]=b), ranges
 *   (filter[field][from]=&filter[field][to]=) and the query
 *   builder (filter[query]=<JSON rule tree>); header stats come
 *   from /api/collections/{name}/stats aggregates, never a
 *   record dump.
 *
 * Every function resolves null/[] on failure (401/offline/static
 * deploy): callers fall back to the local seed store, which is
 * also what keeps the demo usable without the Go API.
 */

import {
  RELATIONSHIPS,
  type CollectionName,
} from 'filament-ui-react/state';
import type {
  ColumnDef,
  FilterDef,
  TableQueryState,
} from 'filament-ui-react/components/tables';
import type { DemoRecord } from '../types';

/** Go API origin; empty = same origin. */
export const API_BASE =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_BASE) || '';

/** UI page sizes; the first is the default the table shows. */
export const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;
export const DEFAULT_PER_PAGE = PAGE_SIZE_OPTIONS[0];

/** Async select search page size (options endpoint limit). */
export const OPTIONS_LIMIT = 20;

/** Query-builder rule tree as the Go API accepts it (filter[query]). */
export type QueryBuilderNode =
  | { type: 'group'; boolean: 'and' | 'or'; rules: QueryBuilderNode[] }
  | {
      type: 'constraint';
      field: string;
      operator: string;
      value?: string | number | boolean | Array<string | number | boolean>;
    };

/**
 * One server filter value: scalar exact match, multi-select (IN),
 * inclusive range, or — under the reserved `query` key only — a
 * query-builder rule tree.
 */
export type ServerFilterValue =
  | string
  | string[]
  | { from?: string; to?: string }
  | QueryBuilderNode;

export type ServerFilters = Record<string, ServerFilterValue>;

export interface ListQuery {
  page: number;
  perPage: number;
  search?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
  filters?: ServerFilters;
  include?: string[];
  fields?: string[];
}

export interface ListPage {
  data: DemoRecord[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface CountsPayload {
  data: Record<string, number>;
  badges: Record<string, number>;
}

/** belongsTo relation names includable for a collection. */
export function includeFor(collection: CollectionName): string[] {
  return RELATIONSHIPS[collection]
    .filter((r) => r.kind === 'belongsTo')
    .map((r) => r.name);
}

/** FK field -> include label field, e.g. projectId -> projectName. */
export function labelFieldFor(
  collection: CollectionName,
  foreignKey: string,
): string | undefined {
  const relation = RELATIONSHIPS[collection].find(
    (r) => r.kind === 'belongsTo' && r.foreignKey === foreignKey,
  );
  return relation ? `${relation.name}Name` : undefined;
}

/**
 * Serialize server filters onto params: scalar filter[field]=v,
 * multi filter[field][]=a&filter[field][]=b, range
 * filter[field][from]=&filter[field][to]=, and the reserved
 * `query` key as filter[query]=<JSON rule tree>.
 */
export function serializeFilters(
  params: URLSearchParams,
  filters: ServerFilters | undefined,
): void {
  for (const [field, value] of Object.entries(filters ?? {})) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== '') params.append(`filter[${field}][]`, item);
      }
    } else if (value !== null && typeof value === 'object') {
      if (field === 'query' && 'type' in value) {
        params.set('filter[query]', JSON.stringify(value));
      } else if ('from' in value || 'to' in value) {
        const range = value as { from?: string; to?: string };
        if (range.from) params.set(`filter[${field}][from]`, range.from);
        if (range.to) params.set(`filter[${field}][to]`, range.to);
      }
    } else if (value !== '') {
      params.set(`filter[${field}]`, value);
    }
  }
}

/** Pure list URL builder (exported for tests). */
export function buildListUrl(
  collection: CollectionName,
  query: ListQuery,
): string {
  const params = new URLSearchParams({
    page: String(query.page),
    perPage: String(query.perPage),
  });
  if (query.search?.trim()) params.set('search', query.search.trim());
  if (query.sort) {
    params.set('sort', query.sort);
    params.set('dir', query.dir ?? 'asc');
  }
  serializeFilters(params, query.filters);
  if (query.include?.length) params.set('include', query.include.join(','));
  if (query.fields?.length) params.set('fields', query.fields.join(','));
  return `${API_BASE}/api/collections/${collection}?${params}`;
}

/** Pure options URL builder (exported for tests). */
export function buildOptionsUrl(
  collection: CollectionName,
  q: string,
  limit: number = OPTIONS_LIMIT,
  labelField?: string,
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q.trim()) params.set('q', q.trim());
  if (labelField) params.set('labelField', labelField);
  return `${API_BASE}/api/collections/${collection}/options?${params}`;
}

async function getJSON<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(url, { credentials: 'include', signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** One server page of a collection, exactly perPage DTOs. */
export function fetchListPage(
  collection: CollectionName,
  query: ListQuery,
  signal?: AbortSignal,
): Promise<ListPage | null> {
  return getJSON<ListPage>(buildListUrl(collection, query), signal);
}

/** One record with include labels (edit/view pages). */
export function fetchRecord(
  collection: CollectionName,
  id: string,
  signal?: AbortSignal,
): Promise<DemoRecord | null> {
  const include = includeFor(collection);
  const suffix = include.length ? `?include=${include.join(',')}` : '';
  return getJSON<DemoRecord>(
    `${API_BASE}/api/collections/${collection}/${encodeURIComponent(id)}${suffix}`,
    signal,
  );
}

/** Async select options: query + limit, DTOs only. */
export async function fetchOptions(
  collection: CollectionName,
  q: string,
  labelField?: string,
  limit: number = OPTIONS_LIMIT,
): Promise<SelectOption[]> {
  const body = await getJSON<{ data: SelectOption[] }>(
    buildOptionsUrl(collection, q, limit, labelField),
  );
  return body?.data ?? [];
}

/** Collection counts + sidebar badges (one small payload). */
export function fetchCounts(): Promise<CountsPayload | null> {
  return getJSON<CountsPayload>(`${API_BASE}/api/counts`);
}

/** Dashboard stats (collection counts). */
export function fetchStats(): Promise<{ data: Record<string, number> } | null> {
  return getJSON(`${API_BASE}/api/stats`);
}

export interface SearchHit {
  collection: string;
  id: string;
  label: string;
}

/**
 * Global search, scoped to the given collections, DTO hits only.
 * Resolves null on API failure (offline/401/static) so callers can
 * fall back to local results; [] means the API answered with no
 * hits (or the query was empty).
 */
export async function fetchSearch(
  q: string,
  collections: CollectionName[],
  limit = 10,
  signal?: AbortSignal,
): Promise<SearchHit[] | null> {
  if (!q.trim() || collections.length === 0) return [];
  const params = new URLSearchParams({
    q: q.trim(),
    limit: String(limit),
    collections: collections.join(','),
  });
  const body = await getJSON<{ data: SearchHit[] }>(
    `${API_BASE}/api/search?${params}`,
    signal,
  );
  return body ? (body.data ?? []) : null;
}

/** Aggregates from GET /api/collections/{name}/stats. */
export interface CollectionStats {
  count: number;
  sums: Record<string, number>;
  /** null when no numeric values matched. */
  avgs: Record<string, number | null>;
  mins: Record<string, unknown>;
  maxs: Record<string, unknown>;
  groups: Record<string, Record<string, number>>;
}

export interface StatsQuery {
  search?: string;
  filters?: ServerFilters;
  /** e.g. ['count', 'sum:totalPrice', 'avg:price', 'min:createdAt'] */
  agg?: string[];
  groupBy?: string[];
}

/** Pure stats URL builder (exported for tests). No listing params:
 * page/perPage/sort are rejected by the stats endpoint. */
export function buildStatsUrl(
  collection: CollectionName,
  query: StatsQuery,
): string {
  const params = new URLSearchParams();
  if (query.search?.trim()) params.set('search', query.search.trim());
  serializeFilters(params, query.filters);
  if (query.agg?.length) params.set('agg', query.agg.join(','));
  if (query.groupBy?.length) params.set('groupBy', query.groupBy.join(','));
  const suffix = params.size ? `?${params}` : '';
  return `${API_BASE}/api/collections/${collection}/stats${suffix}`;
}

/** Header-stat aggregates under the current search/filters. */
export async function fetchCollectionStats(
  collection: CollectionName,
  query: StatsQuery,
  signal?: AbortSignal,
): Promise<CollectionStats | null> {
  const body = await getJSON<{ data: CollectionStats }>(
    buildStatsUrl(collection, query),
    signal,
  );
  return body?.data ?? null;
}

/**
 * DTO fields for a list page: plain column fields, FK fields,
 * record title, and the status-ish fields row/bulk actions branch
 * on. Missing fields are ignored server-side, so one shared extra
 * set is safe across collections.
 */
const ACTION_FIELDS = [
  'status', 'priority', 'deletedAt', 'createdAt', 'updatedAt',
  'isActive', 'isVisible', 'position', 'sort', 'name', 'title',
  'number', 'email', 'slug', 'qty', 'securityStock', 'price',
  'totalPrice', 'estimatedHours', 'actualHours', 'publishedAt',
];

export function listFieldsFor(
  collection: CollectionName,
  columns: ColumnDef<DemoRecord>[],
  recordTitleField: string,
): string[] {
  const fields = new Set<string>([recordTitleField, ...ACTION_FIELDS]);
  const walk = (cols: ColumnDef<DemoRecord>[]) => {
    for (const column of cols) {
      if (column.columns?.length) walk(column.columns);
      // Plain record fields only; dotted paths are relation labels
      // delivered via include, computed columns need their inputs
      // (covered by ACTION_FIELDS / FK fields below).
      if (/^[A-Za-z][A-Za-z0-9_]*$/.test(column.name)) fields.add(column.name);
    }
  };
  walk(columns);
  for (const relation of RELATIONSHIPS[collection]) {
    if (relation.foreignKey) fields.add(relation.foreignKey);
    if (relation.idArrayField) fields.add(relation.idArrayField);
  }
  return [...fields];
}

const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isScalar(value: unknown): value is string | number | boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

/**
 * A date-only range `to` bound is lexical on the server, so it
 * would exclude that day's datetimes. Datetime fields (…At) get an
 * end-of-day bound; plain date fields keep the date (inclusive).
 */
function rangeToBound(field: string, to: string): string {
  return DATE_ONLY_RE.test(to) && /At$/.test(field)
    ? `${to}T23:59:59.999Z`
    : to;
}

/**
 * Recognise the demo's range-filter value shapes:
 * {from,until} (Order createdAt, Timesheet date), {from,to},
 * {min,max} and {publishedFrom,publishedUntil} (Post) — any
 * *From/*Until pair. Returns null for non-range objects.
 */
function rangeFromValue(
  value: Record<string, unknown>,
): { from?: string; to?: string } | null {
  const range: { from?: string; to?: string } = {};
  let recognised = false;
  for (const [key, bound] of Object.entries(value)) {
    if (bound === null || bound === undefined || bound === '') continue;
    if (!isScalar(bound)) return null;
    if (key === 'from' || key === 'min' || /From$/.test(key)) {
      range.from = String(bound);
      recognised = true;
    } else if (key === 'to' || key === 'until' || key === 'max' || /Until$/.test(key)) {
      range.to = String(bound);
      recognised = true;
    } else {
      return null;
    }
  }
  return recognised || Object.keys(value).length === 0 ? range : null;
}

function nextDay(dateOnly: string): string {
  const date = new Date(`${dateOnly}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Translate one package query-builder rule (filters.tsx value
 * shape: {type:'group',boolean,rules} / {type:'constraint',field,
 * operator,value} with package operators contains/equals/
 * startsWith/endsWith/isEmpty/isNotEmpty, =/!=/>/>=/</<=,
 * isTrue/isFalse, before/after/on, is/isNot) to the Go rule tree
 * (eq/neq/gt/gte/lt/lte/contains/isEmpty/isNotEmpty/in).
 * Incomplete rules (no value yet) drop out, as the package passes
 * them through client-side. Rules with no server operator
 * (startsWith/endsWith/month/year) drop out and set `unmapped`.
 * Date constraints are day-granular in the package, so on/after
 * become gte/lt day bounds (a date-only eq would never match a
 * datetime string server-side). Text equals is case-sensitive
 * server-side where the package compares case-insensitively.
 */
function translateRule(
  value: unknown,
  constraints: FilterDef<DemoRecord>['constraints'],
  report: { unmapped: boolean },
): QueryBuilderNode | null {
  if (!isPlainObject(value)) {
    report.unmapped = true;
    return null;
  }
  if (value.type === 'group' || Array.isArray(value.rules)) {
    const rules = (Array.isArray(value.rules) ? value.rules : [])
      .map((rule) => translateRule(rule, constraints, report))
      .filter((rule): rule is QueryBuilderNode => rule !== null);
    if (!rules.length) return null;
    return {
      type: 'group',
      boolean: value.boolean === 'or' ? 'or' : 'and',
      rules,
    };
  }
  const field = typeof value.field === 'string' ? value.field : '';
  const operator = typeof value.operator === 'string' ? value.operator : '';
  if (!FIELD_RE.test(field) || !operator) {
    report.unmapped = true;
    return null;
  }
  const constraint = (ruleOperator: string, ruleValue?: string | number | boolean | Array<string | number | boolean>): QueryBuilderNode =>
    ruleValue === undefined
      ? { type: 'constraint', field, operator: ruleOperator }
      : { type: 'constraint', field, operator: ruleOperator, value: ruleValue };
  if (operator === 'isEmpty' || operator === 'isNotEmpty') {
    return constraint(operator);
  }
  if (operator === 'isTrue') return constraint('eq', true);
  if (operator === 'isFalse') return constraint('eq', false);
  const raw = value.value;
  if (raw === null || raw === undefined || raw === '') return null; // incomplete
  const type = constraints?.find((c) => c.name === field)?.type;
  if (type === 'date' || ['before', 'after', 'on'].includes(operator)) {
    const day = String(raw).slice(0, 10);
    if (!DATE_ONLY_RE.test(day)) return null;
    if (operator === 'before') return constraint('lt', day);
    if (operator === 'after') return constraint('gte', nextDay(day));
    if (operator === 'on' || operator === 'equals' || operator === '=') {
      return {
        type: 'group',
        boolean: 'and',
        rules: [constraint('gte', day), constraint('lt', nextDay(day))],
      };
    }
    report.unmapped = true;
    return null;
  }
  const scalar =
    type === 'number' && isScalar(raw) && Number.isFinite(Number(raw))
      ? Number(raw)
      : isScalar(raw)
        ? raw
        : null;
  switch (operator) {
    case 'contains':
      return scalar === null ? null : constraint('contains', scalar);
    case 'equals':
    case '=':
    case 'is':
    case 'eq':
      return scalar === null ? null : constraint('eq', scalar);
    case '!=':
    case 'isNot':
    case 'neq':
      return scalar === null ? null : constraint('neq', scalar);
    case '>':
    case 'gt':
      return scalar === null ? null : constraint('gt', scalar);
    case '>=':
    case 'gte':
      return scalar === null ? null : constraint('gte', scalar);
    case '<':
    case 'lt':
      return scalar === null ? null : constraint('lt', scalar);
    case '<=':
    case 'lte':
      return scalar === null ? null : constraint('lte', scalar);
    case 'in':
      return Array.isArray(raw) && raw.length && raw.every(isScalar)
        ? constraint('in', raw)
        : null;
    default:
      // startsWith/endsWith/month/year: no Go operator.
      report.unmapped = true;
      return null;
  }
}

/**
 * Map the DataTable query state to server parameters. Scalar
 * select/ternary filters become exact-match filter[field]=value,
 * array values multi-select filter[field][]=…, range objects
 * filter[field][from]/[to], query-builder trees filter[query]=JSON
 * and trashed a deletedAt isEmpty/isNotEmpty constraint (blank =
 * without trashed, the Filament default scope; the package's own
 * client predicate reads `deleted_at`, which demo records do not
 * carry — list-page overrides it to deletedAt for client mode).
 * Per-column search terms fold into the global search; relation
 * columns sort by their include label. The demo's custom `apply`
 * predicates are all equality/multi/range shapes, so they map by
 * shape; only values with no server shape (unknown objects,
 * dotted fields, untranslatable query rules) land in `unmapped`.
 */
export function mapTableQuery(
  collection: CollectionName,
  query: TableQueryState,
  filterDefs: FilterDef<DemoRecord>[] | undefined,
): { search: string; sort?: string; dir: 'asc' | 'desc'; filters: ServerFilters; unmapped: string[] } {
  const filters: ServerFilters = {};
  const unmapped: string[] = [];
  const trees: QueryBuilderNode[] = [];
  const entries: Array<[string, unknown]> = Object.entries(query.filters);
  // Trashed defaults to "without" even when absent from state.
  for (const def of filterDefs ?? []) {
    if (def.kind === 'trashed' && !(def.name in query.filters)) {
      entries.push([def.name, 'without']);
    }
  }
  for (const [name, value] of entries) {
    const def = filterDefs?.find((f) => f.name === name);
    const field = def?.attribute ?? name;
    if (def?.kind === 'trashed') {
      const mode =
        value === 'with' || value === true
          ? 'with'
          : value === 'only' || value === false
            ? 'only'
            : 'without';
      if (mode !== 'with') {
        trees.push({
          type: 'constraint',
          field: 'deletedAt',
          operator: mode === 'only' ? 'isNotEmpty' : 'isEmpty',
        });
      }
      continue;
    }
    if (value === null || value === undefined || value === '') continue;
    if (def?.kind === 'query-builder') {
      const report = { unmapped: false };
      const tree = translateRule(
        Array.isArray(value)
          ? { type: 'group', boolean: 'and', rules: value }
          : value,
        def.constraints,
        report,
      );
      if (tree) trees.push(tree);
      if (report.unmapped) unmapped.push(name);
      continue;
    }
    if (!FIELD_RE.test(field)) {
      unmapped.push(name);
      continue;
    }
    if (Array.isArray(value)) {
      const values = value.filter(isScalar).map(String).filter(Boolean);
      if (values.length) filters[field] = values;
      else if (value.length) unmapped.push(name);
    } else if (isScalar(value)) {
      filters[field] = String(value);
    } else if (isPlainObject(value)) {
      const range = rangeFromValue(value);
      if (range && (range.from || range.to)) {
        filters[field] = {
          ...(range.from ? { from: range.from } : {}),
          ...(range.to ? { to: rangeToBound(field, range.to) } : {}),
        };
      } else if (!range) {
        unmapped.push(name);
      }
    } else {
      unmapped.push(name);
    }
  }
  if (trees.length === 1) {
    filters.query = trees[0];
  } else if (trees.length > 1) {
    filters.query = { type: 'group', boolean: 'and', rules: trees };
  }
  const columnTerms = Object.values(query.columnSearch).filter((t) => t.trim());
  const search = [query.search.trim(), ...columnTerms].filter(Boolean).join(' ');
  const sort = query.sortColumn
    ? (labelFieldFor(collection, query.sortColumn) ?? query.sortColumn)
    : undefined;
  return {
    search,
    sort: sort && FIELD_RE.test(sort) ? sort : undefined,
    dir: query.sortDirection,
    filters,
    unmapped,
  };
}

/**
 * One page of a record's relation (relation managers, lazy on
 * open): GET /api/collections/{parent}/{id}/relations/{relation}
 * with the same page/include/fields contract as lists.
 */
export function fetchRelationPage(
  parentCollection: CollectionName,
  parentId: string,
  relationCollection: CollectionName,
  query: ListQuery,
  signal?: AbortSignal,
): Promise<ListPage | null> {
  const list = buildListUrl(relationCollection, query);
  const params = list.slice(list.indexOf('?'));
  return getJSON<ListPage>(
    `${API_BASE}/api/collections/${parentCollection}/${encodeURIComponent(parentId)}/relations/${relationCollection}${params}`,
    signal,
  );
}
