/** CreateRecord / EditRecord page templates for a resource descriptor. */

import { useState } from 'react';
import { type ActionDef } from 'filament-ui-react/components/actions';
import {
  forceDeleteAction,
  restoreAction,
} from 'filament-ui-react/components/actions';
import {
  CreateRecordPage,
  EditRecordPage,
} from 'filament-ui-react/components/panels';
import { flushMutations, isSoftDeletable } from 'filament-ui-react/state';
import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  recordTitle,
  resourceBasePath,
} from '../types';
import {
  dedupeActions,
  realDelete,
  toActionDef,
} from './actions';
import {
  type FormData,
  type FormErrors,
  FormRenderer,
  allFields,
  initialData,
  validateFields,
} from './form';
import { subNavigation } from './record-sub-navigation';
import { RelationManagersNode } from './relation-managers';
import { mergeCreateDefaults, saveRecord } from './save-record';

export function ResourceCreatePage(props: { def: ResourceDef; ctx: DemoCtx }) {
  return <ResourceCreatePageInner key={props.def.slug} {...props} />;
}

function ResourceCreatePageInner({
  def,
  ctx,
}: {
  def: ResourceDef;
  ctx: DemoCtx;
}) {
  const base = resourceBasePath(def);
  const schema = def.wizard
    ? {
        sections: def.wizard.flatMap((step) => step.schema.sections),
      }
    : def.form;
  // Generated defaults (order/expense number, status) are part of
  // the create form state, as in Filament's fillForm: the disabled
  // number field shows the value that will be saved.
  const freshData = (): FormData =>
    def.createDefaults
      ? mergeCreateDefaults(initialData(schema), def.createDefaults(ctx))
      : initialData(schema);
  const [data, setData] = useState<FormData>(freshData);
  const [errors, setErrors] = useState<FormErrors>({});

  const submit = async ({ createAnother }: { createAnother: boolean }) => {
    const fields = allFields(schema);
    const validation = validateFields(fields, data, ctx, {
      collection: def.collection,
      operation: 'create',
    });
    setErrors(validation);
    if (Object.keys(validation).length) {
      ctx.toast({ title: 'Please fix the highlighted fields.', status: 'danger' });
      return;
    }
    let saved: DemoRecord;
    try {
      saved = saveRecord(def, ctx, data, 'create');
    } catch (error) {
      // Store validation (FK/unique) must surface, not crash the page.
      ctx.toast({
        title: 'Could not create record',
        body: error instanceof Error ? error.message : String(error),
        status: 'danger',
      });
      return;
    }
    // Persist before navigating: the edit/view route fetches the
    // record from the API and would 404 on the debounced sync.
    await flushMutations();
    ctx.toast({ title: 'Created', status: 'success' });
    if (createAnother) {
      setData(freshData());
      setErrors({});
    } else {
      ctx.navigate(
        def.archetype === 'full-view' ? `${base}/${saved.id}` : `${base}/${saved.id}/edit`,
      );
    }
  };

  return (
    <CreateRecordPage<DemoRecord>
      modelLabel={def.modelLabel}
      modelLabelPlural={def.label}
      listUrl={base}
      heading={`Create ${def.modelLabel}`}
      breadcrumbs={[
        { label: def.label, href: base },
        { label: 'Create' },
      ]}
      headerActions={(def.createHeaderActions ?? []).map((a) =>
        toActionDef(a, ctx),
      )}
      wizardSteps={
        def.wizard
          ? def.wizard.map((step, i) => ({
              id: `step-${i}`,
              label: step.label,
              icon: step.icon,
              description: step.description,
              content: (
                <FormRenderer
                  schema={step.schema}
                  data={data}
                  errors={errors}
                  ctx={ctx}
                  operation="create"
                  onChange={(patch) => {
                    setData((d) => ({ ...d, ...patch }));
                    setErrors((e) => {
                      const next = { ...e };
                      for (const key of Object.keys(patch)) delete next[key];
                      return next;
                    });
                  }}
                />
              ),
              validate: () => {
                const validation = validateFields(
                  allFields(step.schema),
                  data,
                  ctx,
                  { collection: def.collection, operation: 'create' },
                );
                setErrors((e) => ({ ...e, ...validation }));
                return Object.keys(validation).length === 0;
              },
            }))
          : undefined
      }
      form={
        def.wizard ? undefined : (
          <FormRenderer
            schema={def.form}
            data={data}
            errors={errors}
            ctx={ctx}
            operation="create"
            onChange={(patch) => {
                    setData((d) => ({ ...d, ...patch }));
                    setErrors((e) => {
                      const next = { ...e };
                      for (const key of Object.keys(patch)) delete next[key];
                      return next;
                    });
                  }}
          />
        )
      }
      onSubmit={submit}
      onCancel={() => ctx.navigate(base)}
    />
  );
}

export function ResourceEditPage(props: {
  def: ResourceDef;
  ctx: DemoCtx;
  record: DemoRecord;
}) {
  return (
    <ResourceEditPageInner
      key={`${props.def.slug}:${props.record.id}`}
      {...props}
    />
  );
}

function ResourceEditPageInner({
  def,
  ctx,
  record,
}: {
  def: ResourceDef;
  ctx: DemoCtx;
  record: DemoRecord;
}) {
  const base = resourceBasePath(def);
  const [data, setData] = useState<FormData>(() => ({
    ...initialData(def.form, record),
    ...(def.fillEditData ? def.fillEditData(ctx, record) : {}),
  }));
  const [errors, setErrors] = useState<FormErrors>({});

  const headerActions: ActionDef<DemoRecord>[] = dedupeActions([
    ...(def.editHeaderActions ?? []).map((a) => toActionDef(a, ctx)),
    ...(def.archetype === 'full-view'
      ? [
          {
            name: 'view',
            label: 'View',
            icon: 'eye' as const,
            color: 'gray' as const,
            href: `${base}/${record.id}`,
          } satisfies ActionDef<DemoRecord>,
        ]
      : []),
    realDelete(def, ctx, () => ctx.navigate(base)),
    ...(isSoftDeletable(def.collection) && record.deletedAt
      ? [
          restoreAction<DemoRecord>({
            onRun: () => { ctx.store.restore(def.collection, record.id); },
          }),
          forceDeleteAction<DemoRecord>({
            onRun: () => {
              ctx.store.forceDelete(def.collection, record.id);
              ctx.navigate(base);
            },
          }),
        ]
      : []),
  ]);

  return (
    <EditRecordPage<DemoRecord>
      modelLabel={def.modelLabel}
      modelLabelPlural={def.label}
      recordTitle={recordTitle(def, record)}
      listUrl={base}
      heading={`Edit ${recordTitle(def, record)}`}
      breadcrumbs={[
        { label: def.label, href: base },
        { label: recordTitle(def, record) },
        { label: 'Edit' },
      ]}
      record={record}
      headerActions={headerActions}
      subNavigation={subNavigation(def, record, ctx, 'edit')}
      form={
        <FormRenderer
          schema={def.form}
          data={data}
          errors={errors}
          ctx={ctx}
          operation="edit"
          onChange={(patch) => {
                    setData((d) => ({ ...d, ...patch }));
                    setErrors((e) => {
                      const next = { ...e };
                      for (const key of Object.keys(patch)) delete next[key];
                      return next;
                    });
                  }}
        />
      }
      relationManagers={
        def.relationManagers?.length ? (
          <RelationManagersNode
            managers={def.relationManagers}
            parent={record}
            parentCollection={def.collection}
            ctx={ctx}
          />
        ) : undefined
      }
      onSubmit={async () => {
        const validation = validateFields(allFields(def.form), data, ctx, {
          collection: def.collection,
          recordId: record.id,
          operation: 'edit',
        });
        setErrors(validation);
        if (Object.keys(validation).length) {
          ctx.toast({
            title: 'Please fix the highlighted fields.',
            status: 'danger',
          });
          return;
        }
        try {
          saveRecord(def, ctx, data, 'edit', record);
        } catch (error) {
          ctx.toast({
            title: 'Could not save record',
            body: error instanceof Error ? error.message : String(error),
            status: 'danger',
          });
          return;
        }
        await flushMutations();
        ctx.toast({ title: 'Saved', status: 'success' });
      }}
      onCancel={() => ctx.navigate(base)}
    />
  );
}
