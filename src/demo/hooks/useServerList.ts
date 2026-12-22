/**
 * Server-driven list state for one resource.
 *
 * Owns page/perPage (default 10, user-selectable) and the table
 * query (search/filters/sort reported by DataTable.onQueryChange),
 * and fetches exactly one server page per change:
 *   GET /api/collections/{collection}?page&perPage&search&sort&dir
 *       &filter[field]=value&include=<belongsTo>&fields=<DTO>
 * Opening a list therefore requests only that collection, showing
 * 10 requests perPage=10, and a page change requests only that
 * page. Relation labels arrive inside the DTOs (include), so no
 * related collection is ever fetched for a list.
 *
 * `page` is null until the first response and stays null when the
 * API is unreachable/unauthenticated — the caller then renders the
 * local seed store client-side (offline/static fallback).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CollectionName } from 'filament-ui-react/state';
import type {
  ColumnDef,
  FilterDef,
  TableQueryState,
} from 'filament-ui-react/components/tables';
import type { DemoRecord } from '../types';
import {
  DEFAULT_PER_PAGE,
  fetchListPage,
  includeFor,
  listFieldsFor,
  labelFieldFor,
  mapTableQuery,
  type ListPage,
} from '../lib/data-api';

export interface ServerList {
  /** Latest server page, or null before load / on API failure. */
  page: ListPage | null;
  loading: boolean;
  pageNumber: number;
  perPage: number;
  setPage: (page: number) => void;
  setPerPage: (perPage: number) => void;
  /** DataTable query reporter (search/filters/sort). */
  onQueryChange: (query: TableQueryState) => void;
  /** Filters with no server equivalent (kept client-side). */
  unmappedFilters: string[];
}

export function useServerList(options: {
  collection: CollectionName;
  columns: ColumnDef<DemoRecord>[];
  filterDefs: FilterDef<DemoRecord>[] | undefined;
  recordTitleField: string;
  /** Extra exact-match filters (active tab), merged over table filters. */
  extraFilters?: Record<string, string>;
  defaultSort?: { column: string; direction?: 'asc' | 'desc' };
}): ServerList {
  const { collection, recordTitleField, defaultSort } = options;
  const [page, setPageData] = useState<ListPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageNumber, setPageNumber] = useState(1);
  const [perPage, setPerPageState] = useState<number>(DEFAULT_PER_PAGE);
  const [tableQuery, setTableQuery] = useState<TableQueryState | null>(null);
  const [unmappedFilters, setUnmappedFilters] = useState<string[]>([]);

  // Columns/filter defs/extra filters are rebuilt each render by
  // descriptors; keep the latest in refs so the fetch effect only
  // reruns on real query changes, not identity churn. Extra filters
  // (tab) are compared by value via their JSON form below.
  const columnsRef = useRef(options.columns);
  columnsRef.current = options.columns;
  const filterDefsRef = useRef(options.filterDefs);
  filterDefsRef.current = options.filterDefs;
  const extraFiltersKey = JSON.stringify(options.extraFilters ?? {});
  const extraFiltersRef = useRef(options.extraFilters ?? {});
  extraFiltersRef.current = options.extraFilters ?? {};

  const onQueryChange = useCallback((query: TableQueryState) => {
    setTableQuery((prev) => {
      // DataTable reports on mount and on every state change,
      // including its own page/perPage which the server pager
      // owns here — ignore reports that change nothing we send.
      const key = (q: TableQueryState | null) =>
        q
          ? JSON.stringify([q.search, q.columnSearch, q.filters, q.sortColumn, q.sortDirection])
          : '';
      return key(prev) === key(query) ? prev : query;
    });
  }, []);

  // Search/filter/sort/tab changes restart at page 1.
  const queryKey = tableQuery
    ? JSON.stringify([tableQuery.search, tableQuery.columnSearch, tableQuery.filters, tableQuery.sortColumn, tableQuery.sortDirection])
    : '';
  const firstQuery = useRef(true);
  useEffect(() => {
    if (firstQuery.current) {
      firstQuery.current = false;
      return;
    }
    setPageNumber(1);
  }, [queryKey, extraFiltersKey]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const mapped = tableQuery
      ? mapTableQuery(collection, tableQuery, filterDefsRef.current)
      : {
          search: '',
          sort: defaultSort
            ? (labelFieldFor(collection, defaultSort.column) ?? defaultSort.column)
            : undefined,
          dir: defaultSort?.direction ?? ('asc' as const),
          filters: {},
          unmapped: [],
        };
    setUnmappedFilters(mapped.unmapped);
    fetchListPage(
      collection,
      {
        page: pageNumber,
        perPage,
        search: mapped.search,
        sort: mapped.sort,
        dir: mapped.dir,
        filters: { ...mapped.filters, ...extraFiltersRef.current },
        include: includeFor(collection),
        fields: listFieldsFor(collection, columnsRef.current, recordTitleField),
      },
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted) return;
      setLoading(false);
      if (result) setPageData(result);
    });
    return () => controller.abort();
    // tableQuery identity changes only on real query changes
    // (onQueryChange dedupes); extraFiltersKey is its value form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection, pageNumber, perPage, tableQuery, extraFiltersKey, recordTitleField]);

  return {
    page,
    loading,
    pageNumber,
    perPage,
    setPage: setPageNumber,
    setPerPage: (next: number) => {
      setPerPageState(next);
      setPageNumber(1);
    },
    onQueryChange,
    unmappedFilters,
  };
}
