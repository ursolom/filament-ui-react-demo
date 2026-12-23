/** Relation manager tables/modals rendered under edit/view pages. */

import { deleteBulkAction } from 'filament-ui-react/components/actions';
import {
  RelationManager,
  RelationManagers,
} from 'filament-ui-react/components/panels';
import { useEffect, useState } from 'react';
import type { CollectionName } from 'filament-ui-react/state';
import {
  DEFAULT_PER_PAGE,
  fetchRelationPage,
  includeFor,
  listFieldsFor,
} from '../lib/data-api';
import { useSimulatedLoading } from '../lib/latency';
import {
  type DemoCtx,
  type DemoRecord,
  type RelationManagerDef,
} from '../types';
import {
  blockedDelete,
  blockedDeleteBulk,
  dedupeActions,
  singularize,
  toActionDef,
} from './actions';
import {
  type FormData,
  type FormErrors,
  FormRenderer,
  allFields,
  coerceData,
  initialData,
  validateFields,
} from './form';
import { InfolistRenderer } from './infolist';

export function RelationManagerNode({
  manager,
  parent,
  parentCollection,
  ctx,
}: {
  manager: RelationManagerDef;
  parent: DemoRecord;
  parentCollection?: CollectionName;
  ctx: DemoCtx;
}) {
  const tableLoading = useSimulatedLoading(
    `relation:${manager.relationship}:${parent.id}`,
  );
  const localRows = manager.rows(ctx, parent);
  // Lazy scoped fetch on open (managers are isLazy): exactly one
  // relation page at the UI page size with include labels, never
  // the whole related collection. DTOs merge over local rows for
  // display; the manager table itself stays client-paginated over
  // the local store until the package table gains a server mode.
  const [serverRows, setServerRows] = useState<DemoRecord[] | null>(null);
  // Refetch after local mutations so DTO labels/rows do not go
  // stale inside an open manager.
  const stateTick = ctx.state;
  useEffect(() => {
    if (!parentCollection) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
    fetchRelationPage(
      parentCollection,
      parent.id,
      manager.collection,
      {
        page: 1,
        perPage: DEFAULT_PER_PAGE,
        include: includeFor(manager.collection),
        fields: listFieldsFor(
          manager.collection,
          manager.columns(ctx, parent),
          'name',
        ),
      },
      controller.signal,
    ).then((page) => {
        if (!controller.signal.aborted && page) setServerRows(page.data);
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Scoped fetch per manager open + after mutations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentCollection, parent.id, manager.collection, stateTick]);
  // Union: server rows the local store has not merged yet (other
  // tenants, freshly created) must still appear.
  const rows = serverRows
    ? [
        ...localRows.map((row) => ({
          ...row,
          ...(serverRows.find((dto) => dto.id === row.id) ?? {}),
        })),
        ...serverRows.filter(
          (dto) => !localRows.some((row) => row.id === dto.id),
        ),
      ]
    : localRows;
  const formFields = manager.form ? allFields(manager.form) : [];
  const modalForm = manager.form
    ? (formCtx: {
        data: FormData;
        setData: (p: FormData) => void;
        errors: unknown;
        record?: DemoRecord;
      }) => (
        <FormRenderer
          schema={manager.form!}
          data={formCtx.data}
          errors={formCtx.errors as FormErrors}
          ctx={ctx}
          // Create vs edit drives visibleWhen (e.g. the Customer
          // Payments order select is hidden on edit) and `parent`
          // scopes option resolvers to this record.
          operation={formCtx.record ? 'edit' : 'create'}
          parent={parent}
          onChange={formCtx.setData}
        />
      )
    : undefined;
  const readOnly = manager.readOnly;
  return (
    <RelationManager<DemoRecord>
      canAssociate={
        !readOnly && Boolean(manager.associate) && manager.canAssociate !== false
      }
      canDetach={
        !readOnly && Boolean(manager.detach) && manager.canDetach !== false
      }
      relationship={manager.relationship}
      title={manager.title}
      icon={manager.icon}
      modelLabel={singularize(manager.title)}
      modelLabelPlural={manager.title}
      form={readOnly ? undefined : modalForm}
      infolist={
        manager.infolist
          ? (formCtx) =>
              formCtx.record ? (
                <InfolistRenderer
                  schema={manager.infolist!}
                  record={formCtx.record}
                  ctx={ctx}
                />
              ) : null
          : undefined
      }
      fillForm={(record) =>
        manager.form ? initialData(manager.form, record ?? null) : {}
      }
      validate={
        manager.form
          ? (data, record) => {
              const errors = validateFields(formFields, data, ctx, {
                collection: manager.collection,
                recordId: record?.id,
                operation: record ? 'edit' : 'create',
              });
              return Object.keys(errors).length ? errors : null;
            }
          : undefined
      }
      onCreate={
        readOnly
          ? undefined
          : ({ data }) => {
              const coerced = coerceData(formFields, data);
              if (manager.onCreate) {
                manager.onCreate(ctx, parent, coerced);
                return;
              }
              const created = ctx.store.create(manager.collection, {
                ...(manager.createDefaults?.(ctx, parent) ?? {}),
                ...coerced,
              } as never) as unknown as DemoRecord;
              manager.afterCreate?.(ctx, parent, created);
            }
      }
      onEdit={
        readOnly
          ? undefined
          : ({ record, data }) => {
              if (!record) return;
              const coerced = coerceData(formFields, data);
              if (manager.onUpdate) {
                manager.onUpdate(ctx, parent, record, coerced);
              } else {
                ctx.store.update(manager.collection, record.id, coerced as never);
              }
            }
      }
      onDelete={({ record }) => {
        if (record) ctx.store.remove(manager.collection, record.id);
      }}
      associateLabel={manager.associate?.label}
      detachLabel={manager.detach?.label}
      associateOptions={
        // Manager-owned options: the generic options endpoint
        // cannot compute labels (addresses) or exclude attached
        // records, and replaced the correct list with raw ids.
        manager.associate
          ? manager.associate.options(ctx, parent)
          : undefined
      }
      onAssociate={
        manager.associate
          ? ({ data }) => {
              const targetId = String(
                (data as FormData).recordId ?? (data as FormData).id ?? '',
              );
              if (targetId) manager.associate!.run(ctx, parent, targetId);
            }
          : undefined
      }
      onDetach={
        manager.detach
          ? ({ record }) => {
              if (record) manager.detach!.run(ctx, parent, record);
            }
          : undefined
      }
      canCreate={!readOnly && manager.canCreate !== false}
      canEdit={!readOnly && manager.canEdit !== false}
      canView={manager.canView ?? Boolean(manager.infolist)}
      // Package default delete only for real deletes; blocked
      // deletes are injected below (warning only, no "Deleted"
      // success toast) and read-only managers get no delete at all.
      canDelete={!readOnly && manager.canDelete !== false}
      table={{
        isLoading: tableLoading,
        emptyState: {
          heading: `No ${manager.title.toLowerCase()}`,
          description: `There are no ${manager.title.toLowerCase()} to display.`,
        },
        records: tableLoading ? [] : rows,
        columns: manager.columns(ctx, parent),
        filters: manager.filters?.(ctx, parent),
        defaultSort: manager.defaultSort,
        groups: manager.groups?.(ctx, parent),
        defaultGroup: manager.defaultGroup,
        stackedOnMobile: manager.stackedOnMobile,
        recordClasses: manager.recordClasses
          ? (record: DemoRecord) => manager.recordClasses!(record, ctx, parent)
          : undefined,
        headerActions: (manager.headerActions ?? []).map((a) =>
          toActionDef(a, ctx),
        ),
        recordActions: dedupeActions([
          ...(manager.recordActions ?? []).map((a) => toActionDef(a, ctx)),
          ...(!readOnly && manager.canDelete === false
            ? [blockedDelete(ctx)]
            : []),
        ]),
        bulkActions: dedupeActions([
          ...(manager.bulkActions ?? []).map((a) =>
            toActionDef(a, ctx, { bulk: true }),
          ),
          ...(readOnly
            ? []
            : [
                manager.canDelete === false
                  ? blockedDeleteBulk(ctx)
                  : deleteBulkAction<DemoRecord>({
                      onRun: ({ records }) => {
                        for (const record of records ?? []) {
                          ctx.store.remove(manager.collection, record.id);
                        }
                      },
                    }),
              ]),
        ]),
        onRecordUpdate: (record, column, value) => {
          ctx.store.update(manager.collection, record.id, {
            [column]: value,
          } as never);
        },
        // Embedded manager tables do not own the URL query.
        syncQueryToUrl: false,
        totalSelectableRecords: rows.length,
      }}
    />
  );
}

export function RelationManagersNode({
  managers,
  parent,
  parentCollection,
  ctx,
}: {
  managers: RelationManagerDef[];
  parent: DemoRecord;
  parentCollection?: CollectionName;
  ctx: DemoCtx;
}) {
  if (!managers.length) return null;
  return (
    <RelationManagers
      managers={managers.map((manager) => ({
        id: manager.relationship,
        title: manager.title,
        icon: manager.icon,
        isLazy: true,
        content: () => (
          <RelationManagerNode
            manager={manager}
            parent={parent}
            parentCollection={parentCollection}
            ctx={ctx}
          />
        ),
      }))}
    />
  );
}
