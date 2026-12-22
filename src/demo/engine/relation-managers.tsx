/** Relation manager tables/modals rendered under edit/view pages. */

import { deleteBulkAction } from 'filament-ui-react/components/actions';
import {
  RelationManager,
  RelationManagers,
} from 'filament-ui-react/components/panels';
import { useSimulatedLoading } from '../lib/latency';
import {
  BLOCKED_DELETE_MESSAGE,
  type DemoCtx,
  type DemoRecord,
  type RelationManagerDef,
} from '../types';
import {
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
  ctx,
}: {
  manager: RelationManagerDef;
  parent: DemoRecord;
  ctx: DemoCtx;
}) {
  const tableLoading = useSimulatedLoading(
    `relation:${manager.relationship}:${parent.id}`,
  );
  const rows = manager.rows(ctx, parent);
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
        if (!record) return;
        if (manager.canDelete === false) {
          ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
          return;
        }
        ctx.store.remove(manager.collection, record.id);
      }}
      associateLabel={manager.associate?.label}
      detachLabel={manager.detach?.label}
      associateOptions={
        manager.associate ? manager.associate.options(ctx, parent) : undefined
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
      canDelete={!readOnly && manager.canDelete !== false ? true : manager.canDelete === false}
      table={{
        isLoading: tableLoading,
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
        recordActions: dedupeActions(
          (manager.recordActions ?? []).map((a) => toActionDef(a, ctx))
        ),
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
      }}
    />
  );
}

export function RelationManagersNode({
  managers,
  parent,
  ctx,
}: {
  managers: RelationManagerDef[];
  parent: DemoRecord;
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
          <RelationManagerNode manager={manager} parent={parent} ctx={ctx} />
        ),
      }))}
    />
  );
}
