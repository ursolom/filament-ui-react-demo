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

export interface ListQuery {
  page: number;
  perPage: number;
  search?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
  filters?: Record<string, string>;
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
  for (const [field, value] of Object.entries(query.filters ?? {})) {
    if (value !== '') params.set(`filter[${field}]`, value);
  }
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

/** Global search, scoped to the given collections, DTO hits only. */
export async function fetchSearch(
  q: string,
  collections: CollectionName[],
  limit = 10,
): Promise<SearchHit[]> {
  if (!q.trim() || collections.length === 0) return [];
  const params = new URLSearchParams({
    q: q.trim(),
    limit: String(limit),
    collections: collections.join(','),
  });
  const body = await getJSON<{ data: SearchHit[] }>(
    `${API_BASE}/api/search?${params}`,
  );
  return body?.data ?? [];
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

/**
 * Map the DataTable query state to server parameters. Scalar
 * select/ternary filters become exact-match filter[field]=value;
 * relation columns sort by their include label; per-column search
 * terms fold into the global search. Non-scalar filters (multi,
 * query-builder, date ranges, custom predicates) have no server
 * equivalent yet and are reported in `unmapped` so the caller can
 * keep them client-side over the local store (documented gap).
 */
export function mapTableQuery(
  collection: CollectionName,
  query: TableQueryState,
  filterDefs: FilterDef<DemoRecord>[] | undefined,
): { search: string; sort?: string; dir: 'asc' | 'desc'; filters: Record<string, string>; unmapped: string[] } {
  const filters: Record<string, string> = {};
  const unmapped: string[] = [];
  for (const [name, value] of Object.entries(query.filters)) {
    if (value === null || value === undefined || value === '') continue;
    const def = filterDefs?.find((f) => f.name === name);
    const field = def?.attribute ?? name;
    if (
      (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') &&
      /^[A-Za-z][A-Za-z0-9_]*$/.test(field) &&
      !def?.apply
    ) {
      filters[field] = String(value);
    } else {
      unmapped.push(name);
    }
  }
  const columnTerms = Object.values(query.columnSearch).filter((t) => t.trim());
  const search = [query.search.trim(), ...columnTerms].filter(Boolean).join(' ');
  const sort = query.sortColumn
    ? (labelFieldFor(collection, query.sortColumn) ?? query.sortColumn)
    : undefined;
  return {
    search,
    sort: sort && /^[A-Za-z][A-Za-z0-9_]*$/.test(sort) ? sort : undefined,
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
