/** ListRecords / ManageRecords page template for a resource descriptor.
 *
 * Data: the list is server-driven (useServerList) — one request per
 * page/search/filter/sort change at exactly the UI page size
 * (default 10), DTO fields only, relation labels included in each
 * row. The package DataTable has no server mode yet, so in server
 * mode it renders the single fetched page with paginated={false}
 * and the demo renders the Pagination footer from the response
 * metadata; its client pipeline is neutralised (filters already
 * applied server-side, search reported via onQueryChange). When
 * the API is unreachable the local seed store renders client-side
 * exactly as before. ManageRecords keeps the client table (modal
 * edit needs full records) but still fetches only one page.
 */

import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import { type ActionDef } from 'filament-ui-react/components/actions';
import {
  ListRecordsPage,
  ManageRecordsPage,
} from 'filament-ui-react/components/panels';
import { Pagination } from 'filament-ui-react/components/primitives';
import {
  DataTable,
  applyFilters,
} from 'filament-ui-react/components/tables';
import {
  type ColumnDef,
  type FilterDef,
  type TableQueryState,
  getPathValue,
} from 'filament-ui-react/components/tables';
import { RELATIONSHIPS } from 'filament-ui-react/state';
import { useServerList } from '../hooks/useServerList';
import {
  PAGE_SIZE_OPTIONS,
  fetchOptions,
  labelFieldFor,
  type SelectOption,
} from '../lib/data-api';
import { StatsOverviewWidget } from 'filament-ui-react/components/widgets';
import { useSimulatedLoading } from '../lib/latency';
import {
  BLOCKED_DELETE_MESSAGE,
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  resourceBasePath,
} from '../types';
import {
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

  const baseRecords = useMemo(() => {
    let rows = ctx.all(def.collection, true);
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
  const server = useServerList({
    collection: def.collection,
    columns: columnsRaw,
    filterDefs: filters,
    recordTitleField: def.recordTitleField,
    extraFilters: activeTabDef?.serverFilter,
    defaultSort: def.defaultSort,
  });
  const serverMode = server.page !== null && def.archetype !== 'manage';
  // DTO rows merged over the local record so row actions that read
  // non-DTO fields keep working; DTO/label values win for display.
  const serverRows: DemoRecord[] = (server.page?.data ?? []).map((dto) => ({
    ...(ctx.get(def.collection, dto.id) ?? {}),
    ...dto,
  }));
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

  // Tab badges count the currently filtered results (table filters +
  // search + per-column search, before the tab's own predicate), so a
  // badge always equals the row count its tab would show. Mirrors the
  // DataTable query pipeline; before the table first reports its query
  // the default (empty) filter state is applied, as the table does.
  const tabBadges = useMemo(() => {
    if (!def.tabs?.length) return undefined;
    let rows = baseRecords;
    if (filters?.length) {
      rows = applyFilters(rows, filters, query?.filters ?? {});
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
    if (filters?.length) rows = applyFilters(rows, filters, query.filters);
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

  // In server mode the client pipeline must not re-filter/re-search
  // the single fetched page: search is reported to the server via
  // onQueryChange (searchable flags stripped, search box kept via
  // `searchable`), filters pass through (already applied), and
  // relation columns read the DTO label (projectName) instead of
  // resolving through a locally-held related collection.
  const adaptColumns = (cols: ColumnDef<DemoRecord>[]): ColumnDef<DemoRecord>[] =>
    cols.map((column) => {
      const labelField = labelFieldFor(def.collection, column.name);
      return {
        ...column,
        searchable: serverMode ? false : column.searchable,
        individuallySearchable: serverMode
          ? false
          : column.individuallySearchable,
        columns: column.columns ? adaptColumns(column.columns) : column.columns,
        getState: labelField
          ? (record: DemoRecord) =>
              (record[labelField] as string | undefined) ||
              column.getState?.(record) ||
              null
          : column.getState,
      };
    });
  const adaptFilters = (
    defs: FilterDef<DemoRecord>[] | undefined,
  ): FilterDef<DemoRecord>[] | undefined =>
    defs?.map((filter) => ({
      ...filter,
      options: relationOptions[filter.name] ?? filter.options,
      apply: serverMode ? () => true : filter.apply,
    }));

  const tableProps = {
    isLoading: tableLoading || (server.loading && !server.page),
    records: tableLoading ? [] : serverMode ? serverRows : records,
    searchable: columnsRaw.some((c) => c.searchable) || undefined,
    columns: adaptColumns(columnsRaw),
    filters: adaptFilters(filters),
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
    recordActions: def.recordActionsGrouped
      ? [{ label: 'Actions', icon: 'o-ellipsis-vertical' as const, actions: recordActions }]
      : recordActions,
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
    recordUrl: (record: DemoRecord) =>
      def.archetype === 'manage'
        ? undefined
        : def.archetype === 'full-view'
          ? `${base}/${record.id}`
          : `${base}/${record.id}/edit`,
    onRecordUpdate: (record: DemoRecord, column: string, value: unknown) => {
      ctx.store.update(def.collection, record.id, { [column]: value } as never);
    },
    onQueryChange: (next: TableQueryState) => {
      setQuery(next);
      server.onQueryChange(next);
    },
  };

  const headerWidgets = def.headerStats ? (
    <StatsOverviewWidget stats={def.headerStats(filteredForStats, ctx)} />
  ) : undefined;

  if (def.archetype === 'manage') {
    const fields = allFields(def.form);
    const manageExtras: ActionDef<DemoRecord>[] = [
      ...recordActions.filter(
        (a) => !['view', 'edit', 'delete'].includes(a.name),
      ),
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
    return (
      <ManageRecordsPage<DemoRecord>
        heading={def.label}
        breadcrumbs={[{ label: def.label, href: base }, { label: 'List' }]}
        headerActions={headerActions}
        headerWidgets={headerWidgets}
        modelLabel={def.modelLabel}
        modelLabelPlural={def.label}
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
        onDelete={({ record }) => {
          if (!record) return;
          if (def.tableDeleteBlocked) {
            ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
            return;
          }
          ctx.store.remove(def.collection, record.id);
        }}
        table={{
          ...tableProps,
          // Manage resources group row actions into one ellipsis menu
          // (ManageRecordsPage merges its modal Edit/Delete into the
          // group); flat rendering was the icon+text row-action bug.
          recordActions: def.recordActionsGrouped
            ? [
                {
                  label: 'Actions',
                  icon: 'o-ellipsis-vertical' as const,
                  actions: manageExtras,
                },
              ]
            : manageExtras,
        }}
      />
    );
  }

  return (
    <ListRecordsPage<DemoRecord>
      heading={def.label}
      breadcrumbs={[{ label: def.label, href: base }, { label: 'List' }]}
      headerActions={headerActions}
      headerWidgets={headerWidgets}
      tabs={def.tabs?.map((tab, index) => ({
        id: tab.id,
        label: tab.label,
        icon: tab.icon,
        badge: tabBadges?.[index],
      }))}
      activeTabId={activeTab}
      onTabChange={setActiveTab}
      table={serverMode ? undefined : tableProps}
      tableSlot={
        serverMode && server.page ? (
          <>
            <DataTable<DemoRecord> {...tableProps} paginated={false} />
            <div className="fi-ta-pagination-ctn">
              <Pagination
                page={server.page.page}
                pageCount={Math.max(1, server.page.totalPages)}
                total={server.page.total}
                perPage={server.perPage}
                pageOptions={[...PAGE_SIZE_OPTIONS]}
                loading={server.loading}
                onPageChange={server.setPage}
                onPerPageChange={server.setPerPage}
              />
            </div>
          </>
        ) : undefined
      }
    />
  );
}
