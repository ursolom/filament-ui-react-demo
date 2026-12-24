/** ListRecords / ManageRecords page template for a resource descriptor.
 *
 * Data: the package DataTable's official server mode (dataSource)
 * — one request per page/search/filter/sort change at exactly the
 * UI page size (default 10), DTO fields only, relation labels
 * included in each row, internal pagination from the returned
 * total. The first API failure flips the table to the local seed
 * store client-side (offline/static fallback, no error banner);
 * ManageRecords is always client-side (modal edit needs full
 * records). Header stats come from the stats endpoint under the
 * current query when the resource defines headerStatsQuery, with
 * the local headerStats widget as fallback.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActionRenderer,
  type ActionDef,
} from 'filament-ui-react/components/actions';
import {
  ListRecordsPage,
  ManageRecordsPage,
} from 'filament-ui-react/components/panels';
import {
  DataTable,
  applyFilters,
} from 'filament-ui-react/components/tables';
import {
  type ColumnDef,
  type DataTableProps,
  type FilterDef,
  type TableQueryState,
  getPathValue,
} from 'filament-ui-react/components/tables';
import { RELATIONSHIPS } from 'filament-ui-react/state';
import {
  DEFAULT_PER_PAGE,
  PAGE_SIZE_OPTIONS,
  fetchCollectionStats,
  fetchListPage,
  fetchOptions,
  includeFor,
  labelFieldFor,
  listFieldsFor,
  mapTableQuery,
  type SelectOption,
} from '../lib/data-api';
import {
  StatsOverviewWidget,
  type StatDef,
} from 'filament-ui-react/components/widgets';
import { useSimulatedLoading } from '../lib/latency';
import { recordInTenant } from '../lib/tenant-scope';
import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  resourceBasePath,
} from '../types';
import {
  blockedDelete,
  dedupeActions,
  defaultBulkActions,
  defaultRecordActions,
  importExportActions,
  mergeBulkActions,
  mergeRecordActions,
  toActionDef,
} from './actions';
import {
  type FormErrors,
  FormRenderer,
  allFields,
  initialData,
  validateFields,
} from './form';
import { InfolistRenderer } from './infolist';
import { saveRecord } from './save-record';

export function ResourceListPage(props: { def: ResourceDef; ctx: DemoCtx }) {
  // Keyed by resource: navigating Products -> Customers must remount
  // the table (records memo, tabs, search/filter/sort/page state all
  // belong to one resource). Without this the previous resource's
  // rows render under the new resource's columns.
  return <ResourceListPageInner key={props.def.slug} {...props} />;
}

function ResourceListPageInner({
  def,
  ctx,
}: {
  def: ResourceDef;
  ctx: DemoCtx;
}) {
  const base = resourceBasePath(def);
  const [activeTab, setActiveTab] = useState(def.tabs?.[0]?.id);
  // Simulated backend latency (~100ms): table skeleton on arrival.
  const tableLoading = useSimulatedLoading(`${def.collection}:${activeTab ?? ''}`);
  const [query, setQuery] = useState<TableQueryState | null>(null);
  // Manage + rowClickAction 'view' (Blog Categories): row click
  // opens the view dialog, not the edit modal.
  const [viewRecord, setViewRecord] = useState<DemoRecord | null>(null);

  const baseRecords = useMemo(() => {
    // Tenant-scoped: tab badges/stats counted the other seeded
    // tenant's rows merged into the local store.
    let rows = ctx
      .all(def.collection, true)
      .filter((row) => recordInTenant(ctx, row, def.collection));
    if (def.scope) rows = rows.filter((r) => def.scope!(r, ctx));
    return rows;
    // ctx.state identity changes on every store mutation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.state, def]);

  const records = useMemo(() => {
    const tab = def.tabs?.find((t) => t.id === activeTab);
    return tab?.filter
      ? baseRecords.filter((r) => tab.filter!(r, ctx))
      : baseRecords;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRecords, activeTab, def]);

  const filters = def.filters?.(ctx);

  // --- Server-driven page (see header) ---------------------------
  const columnsRaw =
    def.slug === 'shop/products'
      ? def
          .columns(ctx)
          .map((column) =>
            column.kind === 'image'
              ? { ...column, square: true, circular: false }
              : column,
          )
      : def.columns(ctx);
  const activeTabDef = def.tabs?.find((t) => t.id === activeTab);
  // Server probe: assume the API is there (except manage, always
  // client); the first failed page fetch flips to client mode.
  const [serverAvailable, setServerAvailable] = useState(
    def.archetype !== 'manage',
  );
  // Server total under the current query/tab, for select-all.
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  // Local store mutations (row/bulk actions) refetch the server
  // page + header stats so DTO rows do not go stale.
  const [reloadTick, setReloadTick] = useState(0);
  const firstState = useRef(true);
  useEffect(() => {
    if (firstState.current) {
      firstState.current = false;
      return;
    }
    setReloadTick((tick) => tick + 1);
  }, [ctx.state]);

  const dataSource = serverAvailable
    ? async (tableQuery: TableQueryState & { signal: AbortSignal }) => {
        const mapped = mapTableQuery(def.collection, tableQuery, filters);
        const page = await fetchListPage(
          def.collection,
          {
            page: tableQuery.page,
            // pageSizeOptions never offers 'all'; cap at the API max.
            perPage: tableQuery.perPage === 'all' ? 100 : tableQuery.perPage,
            search: mapped.search,
            sort: mapped.sort,
            dir: mapped.dir,
            filters: { ...mapped.filters, ...activeTabDef?.serverFilter },
            include: includeFor(def.collection),
            fields: listFieldsFor(
              def.collection,
              columnsRaw,
              def.recordTitleField,
            ),
          },
          tableQuery.signal,
        );
        if (!page) {
          if (tableQuery.signal.aborted) {
            throw new Error('aborted');
          }
          // Offline/static/unauthenticated: fall back to the local
          // store instead of the table's error + Retry banner.
          setServerAvailable(false);
          return { records: [], total: 0 };
        }
        setServerTotal(page.total);
        return {
          // DTO rows merged over the local record so row actions
          // that read non-DTO fields keep working; DTO/label
          // values win for display.
          records: page.data.map((dto) => ({
            ...(ctx.get(def.collection, dto.id) ?? {}),
            ...dto,
          })),
          total: page.total,
        };
      }
    : undefined;
  // Relation filter options from the async options endpoint
  // (limit=50), replacing ctx.all() dumps; local options show
  // until the response lands.
  const [relationOptions, setRelationOptions] = useState<
    Record<string, SelectOption[]>
  >({});
  useEffect(() => {
    let cancelled = false;
    for (const filter of filters ?? []) {
      const field = filter.attribute ?? filter.name;
      const relation = RELATIONSHIPS[def.collection].find(
        (r) => r.kind === 'belongsTo' && r.foreignKey === field,
      );
      if (!relation) continue;
      fetchOptions(relation.target, '', undefined, 50).then((options) => {
        if (!cancelled && options.length) {
          setRelationOptions((prev) => ({ ...prev, [filter.name]: options }));
        }
      });
    }
    return () => {
      cancelled = true;
    };
    // Filter defs are descriptor-stable per resource.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.collection]);

  // Filter defs as the table/badge/stats pipelines consume them:
  // relation options from the options endpoint, and trashed fixed
  // to demo records (the package predicate reads `deleted_at`;
  // records carry `deletedAt`) with the Filament default scope
  // "without trashed" as its default value.
  const adaptedFilters: FilterDef<DemoRecord>[] | undefined = filters?.map(
    (filter) => ({
      ...filter,
      options: relationOptions[filter.name] ?? filter.options,
      ...(filter.kind === 'trashed'
        ? {
            defaultValue: filter.defaultValue ?? 'without',
            apply: (record: DemoRecord, value: unknown) => {
              const trashed = Boolean(record.deletedAt);
              return value === 'with' || value === true
                ? true
                : value === 'only' || value === false
                  ? trashed
                  : !trashed;
            },
          }
        : {}),
    }),
  );
  const defaultFilterState = Object.fromEntries(
    (adaptedFilters ?? [])
      .filter((filter) => filter.defaultValue !== undefined)
      .map((filter) => [filter.name, filter.defaultValue]),
  );

  // Tab badges count the currently filtered results (table filters +
  // search + per-column search, before the tab's own predicate), so a
  // badge always equals the row count its tab would show. Mirrors the
  // DataTable query pipeline; before the table first reports its query
  // the default (empty) filter state is applied, as the table does.
  const tabBadges = useMemo(() => {
    if (!def.tabs?.length) return undefined;
    let rows = baseRecords;
    if (adaptedFilters?.length) {
      rows = applyFilters(rows, adaptedFilters, {
        ...defaultFilterState,
        ...query?.filters,
      });
    }
    const leaves = (columns: ColumnDef<DemoRecord>[]): ColumnDef<DemoRecord>[] =>
      columns.flatMap((column) =>
        column.columns?.length ? leaves(column.columns) : [column],
      );
    const allLeaves = leaves(def.columns(ctx));
    const columnValue = (column: ColumnDef<DemoRecord>, row: DemoRecord) =>
      column.getState ? column.getState(row) : getPathValue(row, column.name);
    const stringify = (value: unknown): string =>
      value === null || value === undefined
        ? ''
        : Array.isArray(value)
          ? value.map(stringify).join(' ')
          : value instanceof Date
            ? value.toISOString()
            : typeof value === 'object'
              ? ''
              : String(value);
    const matches = (haystacks: string[], search: string): boolean => {
      const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
      const haystack = haystacks.join(' ').toLowerCase();
      return terms.every((term) => haystack.includes(term));
    };
    if (query?.search.trim()) {
      const searchable = allLeaves.filter((column) => column.searchable);
      const searchColumns = searchable.length ? searchable : allLeaves;
      rows = rows.filter((row) =>
        matches(
          searchColumns.map((column) => stringify(columnValue(column, row))),
          query.search,
        ),
      );
    }
    for (const [name, term] of Object.entries(query?.columnSearch ?? {})) {
      if (!term.trim()) continue;
      const column = allLeaves.find((leaf) => leaf.name === name);
      if (!column) continue;
      rows = rows.filter((row) =>
        matches([stringify(columnValue(column, row))], term),
      );
    }
    return def.tabs.map((tab) =>
      tab.badge
        ? rows.filter((row) => !tab.filter || tab.filter(row, ctx)).length
        : undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRecords, query, def]);
  const filteredForStats = useMemo(() => {
    if (!query) return records.filter((r) => !r.deletedAt);
    let rows = records;
    if (adaptedFilters?.length) rows = applyFilters(rows, adaptedFilters, query.filters);
    if (query.search) {
      const term = query.search.toLowerCase();
      const searchable = def
        .columns(ctx)
        .filter((c) => c.searchable)
        .map((c) => c.name);
      rows = rows.filter((row) =>
        searchable.some((name) =>
          String(row[name] ?? '').toLowerCase().includes(term),
        ),
      );
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, query, def]);

  // Header stats from the stats endpoint under the current
  // search/filters/tab (debounced, aborted on change); null =
  // unavailable, render the local headerStats widget instead.
  const [serverStats, setServerStats] = useState<StatDef[] | null>(null);
  const statsQueryKey = JSON.stringify([
    query?.search ?? '',
    query?.columnSearch ?? {},
    query?.filters ?? {},
    activeTab ?? '',
  ]);
  useEffect(() => {
    const spec = def.headerStatsQuery;
    if (!spec || !serverAvailable) {
      setServerStats(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const mapped = mapTableQuery(
        def.collection,
        query ?? {
          search: '',
          columnSearch: {},
          filters: {},
          sortDirection: 'asc',
          page: 1,
          perPage: DEFAULT_PER_PAGE,
        },
        filters,
      );
      const currentFilters = {
        ...mapped.filters,
        ...activeTabDef?.serverFilter,
      };
      const extras = (spec.extra ?? []).map((extra) => {
        const merge =
          typeof extra.filters === 'function'
            ? extra.filters(currentFilters)
            : (extra.filters ?? {});
        return { extra, merge };
      });
      Promise.all([
        fetchCollectionStats(
          def.collection,
          {
            search: mapped.search,
            filters: currentFilters,
            agg: spec.agg,
            groupBy: spec.groupBy,
          },
          controller.signal,
        ),
        ...extras.map(({ extra, merge }) =>
          merge === null
            ? Promise.resolve(null)
            : fetchCollectionStats(
                def.collection,
                {
                  search: mapped.search,
                  filters: { ...currentFilters, ...merge },
                  agg: extra.agg,
                  groupBy: extra.groupBy,
                },
                controller.signal,
              ),
        ),
      ]).then(([main, ...extraResults]) => {
        if (controller.signal.aborted) return;
        if (!main) {
          setServerStats(null);
          return;
        }
        const byKey: Record<string, typeof main | null> = {};
        extras.forEach(({ extra }, index) => {
          byKey[extra.key] = extraResults[index] ?? null;
        });
        setServerStats(spec.fromStats(main, byKey));
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // statsQueryKey is the value form of search/filters/tab;
    // reloadTick refetches after local mutations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def, serverAvailable, statsQueryKey, reloadTick]);

  const headerActions: ActionDef<DemoRecord>[] = [
    ...importExportActions(def, ctx),
    ...(def.listHeaderActions ?? []).map((a) => toActionDef(a, ctx)),
    ...(def.archetype === 'manage'
      ? []
      : [
          {
            name: 'create',
            label: `New ${def.modelLabel.toLowerCase()}`,
            href: `${base}/create`,
          } satisfies ActionDef<DemoRecord>,
        ]),
  ];

  const recordActions: ActionDef<DemoRecord>[] =
    def.recordActions === 'default' || !def.recordActions
      ? dedupeActions(defaultRecordActions(def, ctx))
      : mergeRecordActions(
          def.recordActions.map((a) => toActionDef(a, ctx)),
          defaultRecordActions(def, ctx)
        );

  const bulkActions: ActionDef<DemoRecord>[] =
    def.bulkActions === 'default' || !def.bulkActions
      ? dedupeActions(defaultBulkActions(def, ctx))
      : mergeBulkActions(
          def.bulkActions.map((a) => toActionDef(a, ctx, { bulk: true })),
          defaultBulkActions(def, ctx)
        );

  // Relation columns read the DTO label (projectName) in server
  // mode, falling back to the local relation resolver client-side.
  // Search/filter flags stay intact: in dataSource mode the
  // package skips its client pipeline and reports the query.
  const adaptColumns = (cols: ColumnDef<DemoRecord>[]): ColumnDef<DemoRecord>[] =>
    cols.map((column) => {
      const labelField = labelFieldFor(def.collection, column.name);
      return {
        ...column,
        columns: column.columns ? adaptColumns(column.columns) : column.columns,
        getState: labelField
          ? (record: DemoRecord) =>
              (record[labelField] as string | undefined) ||
              column.getState?.(record) ||
              null
          : column.getState,
      };
    });

  const tableProps: DataTableProps<DemoRecord> = {
    isLoading: tableLoading,
    emptyState: {
      heading: `No ${def.label.toLowerCase()}`,
      description: `There are no ${def.label.toLowerCase()} to display.`,
    },
    // Client mode renders the local store; server mode ignores
    // records (dataSource pages drive the table + pagination).
    records: tableLoading || serverAvailable ? [] : records,
    dataSource,
    // Tab switches and local mutations refetch the current query.
    reloadKey: `${activeTab ?? ''}:${reloadTick}`,
    // Preserves search/filters/sort/page across the server->client
    // fallback remount below (read once on mount).
    initialQuery: query ? { ...query, page: 1 } : undefined,
    pageSizeOptions: [...PAGE_SIZE_OPTIONS],
    defaultPerPage: DEFAULT_PER_PAGE,
    searchable: columnsRaw.some((c) => c.searchable) || undefined,
    columns: adaptColumns(columnsRaw),
    filters: adaptedFilters,
    // Official Products table: FiltersLayout::AboveContentCollapsible
    // (full-width query-builder panel above the content). The resource
    // def still says 'dropdown', so the layout is corrected here.
    filtersLayout:
      def.slug === 'shop/products'
        ? 'above-content-collapsible'
        : def.filtersLayout,
    deferFilters: def.deferFilters,
    defaultSort: def.defaultSort,
    headerActions: [] as ActionDef<DemoRecord>[],
    recordActions,
    recordActionsGrouped: def.recordActionsGrouped,
    bulkActions,
    selectable: true,
    columnManager: true,
    contentGrid: def.contentGrid,
    striped: def.striped,
    groups: def.groups?.(ctx),
    defaultGroup: def.defaultGroup,
    stackedOnMobile: def.stackedOnMobile,
    recordClasses: def.recordClasses
      ? (record: DemoRecord) => def.recordClasses!(record, ctx)
      : undefined,
    reorderable: Boolean(def.reorderableField),
    onReorder: def.reorderableField
      ? (rows: DemoRecord[]) => {
          rows.forEach((row, index) => {
            ctx.store.update(def.collection, row.id, {
              [def.reorderableField!]: index,
            } as never);
          });
        }
      : undefined,
    // Row click destination matches official Filament per resource:
    // full-view resources open the view page, full resources the
    // edit page, manage resources have no record page — row click
    // opens the ManageRecords edit modal (no recordUrl at all, so
    // the package default applies).
    recordUrl:
      def.archetype === 'manage'
        ? undefined
        : (record: DemoRecord) =>
            def.archetype === 'full-view'
              ? `${base}/${record.id}`
              : `${base}/${record.id}/edit`,
    // Plain row clicks go through the SPA router (window.open
    // '_self' full reloads were unreliable live); ctrl/cmd-click
    // still opens recordUrl in a new tab via the package.
    onRecordClick:
      def.archetype === 'manage'
        ? undefined
        : (record: DemoRecord) =>
            ctx.navigate(
              def.archetype === 'full-view'
                ? `${base}/${record.id}`
                : `${base}/${record.id}/edit`,
            ),
    onRecordUpdate: (record: DemoRecord, column: string, value: unknown) => {
      ctx.store.update(def.collection, record.id, { [column]: value } as never);
    },
    onQueryChange: (next: TableQueryState) => {
      setQuery(next);
    },
    // URL-synced table query, and server select-all-matching so
    // bulk actions can cover every filtered row, not just the
    // page: the handler returns the matching records and the
    // table merges them into the selection.
    syncQueryToUrl: true,
    totalSelectableRecords: serverAvailable
      ? (serverTotal ?? undefined)
      : filteredForStats.length,
    onSelectAllMatching: async () => {
      if (!serverAvailable) return filteredForStats;
      const mapped = mapTableQuery(
        def.collection,
        query ?? {
          search: '',
          columnSearch: {},
          filters: {},
          sortDirection: 'asc',
          page: 1,
          perPage: DEFAULT_PER_PAGE,
        },
        filters,
      );
      const all: DemoRecord[] = [];
      let page = 1;
      for (;;) {
        const result = await fetchListPage(def.collection, {
          page,
          perPage: 100,
          search: mapped.search,
          sort: mapped.sort,
          dir: mapped.dir,
          filters: { ...mapped.filters, ...activeTabDef?.serverFilter },
          include: includeFor(def.collection),
          fields: listFieldsFor(
            def.collection,
            columnsRaw,
            def.recordTitleField,
          ),
        });
        if (!result) break;
        all.push(
          ...result.data.map((dto) => ({
            ...(ctx.get(def.collection, dto.id) ?? {}),
            ...dto,
          })),
        );
        if (page >= result.totalPages) break;
        page++;
      }
      return all;
    },
  };

  const headerStatDefs =
    serverStats ??
    (def.headerStats ? def.headerStats(filteredForStats, ctx) : undefined);
  // fi-grid-ctn: the stats inner grid resolves its columns via
  // container queries, so it needs a container ancestor or the
  // cards stack full-width (same fix as .fi-demo-widget-full).
  const headerWidgets = headerStatDefs ? (
    <div className="fi-grid-ctn">
      <StatsOverviewWidget stats={headerStatDefs} />
    </div>
  ) : undefined;

  if (def.archetype === 'manage') {
    const fields = allFields(def.form);
    const manageExtras: ActionDef<DemoRecord>[] = [
      ...recordActions.filter(
        (a) => !['view', 'edit', 'delete'].includes(a.name),
      ),
      // Blocked delete is demo-owned: the package default would
      // confirm, call onDelete (warning) AND toast "Deleted".
      ...(def.tableDeleteBlocked ? [blockedDelete(ctx)] : []),
      ...(def.infolist
        ? [
            {
              name: 'view',
              label: 'View',
              icon: 'eye' as const,
              color: 'gray' as const,
              modal: {
                heading: `View ${def.modelLabel}`,
                hideSubmit: true,
                cancelLabel: 'Close',
              },
              form: (formCtx: { record?: DemoRecord }) =>
                formCtx.record ? (
                  <InfolistRenderer
                    schema={def.infolist!}
                    record={formCtx.record}
                    ctx={ctx}
                  />
                ) : null,
            } satisfies ActionDef<DemoRecord>,
          ]
        : []),
    ];
    const viewAction: ActionDef<DemoRecord> | undefined = def.infolist
      ? {
          name: 'view',
          label: 'View',
          icon: 'eye',
          color: 'gray',
          modal: {
            heading: `View ${def.modelLabel}`,
            hideSubmit: true,
            cancelLabel: 'Close',
          },
          form: (formCtx: { record?: DemoRecord }) =>
            formCtx.record ? (
              <InfolistRenderer
                schema={def.infolist!}
                record={formCtx.record}
                ctx={ctx}
              />
            ) : null,
        }
      : undefined;
    return (
      <>
      <ManageRecordsPage<DemoRecord>
        heading={def.label}
        breadcrumbs={[{ label: def.label, href: base }, { label: 'List' }]}
        headerActions={headerActions}
        headerWidgets={headerWidgets}
        modelLabel={def.modelLabel}
        modelLabelPlural={def.label}
        listUrl={base}
        form={(formCtx) => (
          <FormRenderer
            schema={def.form}
            data={formCtx.data}
            errors={formCtx.errors as FormErrors}
            ctx={ctx}
            operation={formCtx.record ? 'edit' : 'create'}
            onChange={formCtx.setData}
          />
        )}
        fillForm={(record) => initialData(def.form, record ?? null)}
        validate={(data, record) => {
          const errors = validateFields(fields, data, ctx, {
            collection: def.collection,
            recordId: record?.id,
            operation: record ? 'edit' : 'create',
          });
          return Object.keys(errors).length ? errors : null;
        }}
        onCreate={({ data }) => {
          saveRecord(def, ctx, data, 'create');
        }}
        onEdit={({ record, data }) => {
          if (record) saveRecord(def, ctx, data, 'edit', record);
        }}
        canDelete={!def.tableDeleteBlocked}
        onDelete={({ record }) => {
          if (record) ctx.store.remove(def.collection, record.id);
        }}
        table={{
          ...tableProps,
          ...(def.rowClickAction === 'view' && viewAction
            ? {
                onRecordClick: (record: DemoRecord) =>
                  setViewRecord(record),
              }
            : {}),
          // Manage resources group row actions into one ellipsis menu
          // (package recordActionsGrouped, 0.1.4+).
          recordActions: manageExtras,
          recordActionsGrouped: def.recordActionsGrouped,
        }}
      />
      {viewRecord && viewAction ? (
        <ActionRenderer<DemoRecord>
          def={viewAction}
          record={viewRecord}
          hideTrigger
          modalOpen
          onModalOpenChange={(open) => {
            if (!open) setViewRecord(null);
          }}
        />
      ) : null}
      </>
    );
  }

  return (
    <ListRecordsPage<DemoRecord>
      modelLabel={def.modelLabel}
      modelLabelPlural={def.label}
      listUrl={base}
      heading={def.label}
      breadcrumbs={[{ label: def.label, href: base }, { label: 'List' }]}
      headerActions={headerActions}
      headerWidgets={headerWidgets}
      tabs={def.tabs?.map((tab, index) => ({
        id: tab.id,
        label: tab.label,
        icon: tab.icon,
        badge: tabBadges?.[index],
        badgeColor: tab.badgeColor,
      }))}
      activeTabId={activeTab}
      onTabChange={setActiveTab}
      tableSlot={
        // Keyed by mode + tab: the server->client fallback and
        // tab switches remount the table (initialQuery carries
        // search/filters/sort over, page resets to 1) instead of
        // showing the dataSource error state or a stale page.
        <DataTable<DemoRecord>
          key={`${serverAvailable ? 'server' : 'client'}:${activeTab ?? ''}`}
          {...tableProps}
        />
      }
    />
  );
}
