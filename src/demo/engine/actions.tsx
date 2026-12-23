/**
 * Action wiring: descriptor DemoActionDef -> ActionDef conversion,
 * default row/bulk/header actions, import/export CSV actions.
 */

import { type ActionDef } from 'filament-ui-react/components/actions';
import {
  deleteAction,
  deleteBulkAction,
  exportAction,
  forceDeleteAction,
  importAction,
  restoreAction,
} from 'filament-ui-react/components/actions';
import { isSoftDeletable } from 'filament-ui-react/state';
import {
  BLOCKED_DELETE_MESSAGE,
  type DemoActionDef,
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  resourceBasePath,
} from '../types';
import {
  type FormData,
  type FormErrors,
  FormRenderer,
  validateFields,
} from './form';

/* ------------------------------------------------------------------ */
/* Action conversion                                                   */
/* ------------------------------------------------------------------ */

export function toActionDef(
  def: DemoActionDef,
  ctx: DemoCtx,
  opts: { bulk?: boolean } = {},
): ActionDef<DemoRecord> {
  const labelOf = (record?: DemoRecord) =>
    typeof def.label === 'function' ? def.label(record, ctx) : def.label;
  const iconOf =
    typeof def.icon === 'function' ? def.icon : undefined;
  return {
    name: def.name,
    // Per-record label/icon (Hide/Show, eye/eye-slash): pass the
    // callback through instead of evaluating once with no record.
    label:
      typeof def.label === 'function'
        ? (record?: DemoRecord) => labelOf(record)
        : def.label,
    icon: iconOf
      ? (record?: DemoRecord) => iconOf(record, ctx)
      : (def.icon as string | undefined),
    color: typeof def.color === 'function' ? (record?: DemoRecord) => (def.color as Function)(record, ctx) : def.color,
    variant: def.variant,
    outlined: def.outlined,
    tooltip: def.tooltip,
    badge: def.badge ? def.badge(ctx) : undefined,
    keyBinding: def.keyBinding,
    hidden: def.hidden ? (record) => def.hidden!(record, ctx) : undefined,
    disabled: def.disabled
      ? (record) => def.disabled!(record, ctx)
      : undefined,
    requiresConfirmation: def.requiresConfirmation,
    modal:
      def.form || def.requiresConfirmation || def.modalHeading
        ? {
            // Delete confirmations follow Filament: "Delete {title}"
            // / "Delete selected records" with a Delete submit, not
            // the bare action label + generic Confirm.
            heading:
              typeof def.modalHeading === 'function'
                ? def.modalHeading(undefined)
                : (def.modalHeading ??
                  (def.name === 'delete' && def.requiresConfirmation
                    ? opts.bulk
                      ? 'Delete selected records'
                      : (record?: DemoRecord) =>
                          `Delete ${String(
                            record?.name ??
                              record?.title ??
                              record?.number ??
                              record?.expenseNumber ??
                              'record',
                          )}`
                    : labelOf(undefined))),
            description: def.modalDescription,
            icon: def.modalIcon,
            width: def.modalWidth,
            slideOver: def.slideOver,
            submitLabel:
              def.submitLabel ??
              (def.name === 'delete' && def.requiresConfirmation
                ? 'Delete'
                : undefined),
            extraActions: def.extraModalActions?.map((extra) => ({
              name: extra.name,
              label: extra.label,
              icon: extra.icon,
              color: extra.color,
              outlined: extra.outlined,
              onClick: async ({ data, record, close }) => {
                await extra.run(ctx, record as DemoRecord | undefined, data);
                if (extra.successTitle) {
                  ctx.toast({ title: extra.successTitle, status: 'success' });
                }
                close();
              },
            })),
          }
        : undefined,
    form: def.form
      ? (formCtx) => (
          <ModalForm
            fields={def.form!}
            data={formCtx.data}
            errors={formCtx.errors as FormErrors}
            ctx={ctx}
            setData={formCtx.setData}
          />
        )
      : undefined,
    fillForm: def.fillForm
      ? (record) => def.fillForm!(record, ctx)
      : def.form
        ? Object.fromEntries(def.form.map((f) => [f.name, f.defaultValue ?? null]))
        : undefined,
    validate: def.form
      ? (data, record) => {
          const errors = validateFields(def.form!, data, ctx, {
            operation: record ? 'edit' : 'create',
            recordId: record?.id,
          });
          return Object.keys(errors).length ? errors : null;
        }
      : undefined,
    href: def.href
      ? (record) =>
          typeof def.href === 'function' ? def.href(record, ctx) : def.href!
      : undefined,
    openInNewTab: def.openInNewTab,
    successNotificationTitle: def.successTitle,
    deselectAfterCompletion: opts.bulk,
    onRun: def.run
      ? async (runCtx) => {
          await def.run!(ctx, runCtx.record, runCtx.data, runCtx.records);
        }
      : undefined,
  };
}

export function ModalForm({
  fields,
  data,
  errors,
  ctx,
  setData,
}: {
  fields: NonNullable<DemoActionDef['form']>;
  data: FormData;
  errors: FormErrors;
  ctx: DemoCtx;
  setData: (patch: FormData) => void;
}) {
  return (
    <FormRenderer
      schema={{ sections: [{ columns: 1, fields }] }}
      data={data}
      errors={errors}
      ctx={ctx}
      operation="edit"
      onChange={setData}
    />
  );
}

export function blockedDelete(ctx: DemoCtx): ActionDef<DemoRecord> {
  return deleteAction<DemoRecord>({
    onRun: () => {
      ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
    },
    overrides: { requiresConfirmation: false, successNotificationTitle: undefined },
  });
}

export function blockedDeleteBulk(ctx: DemoCtx): ActionDef<DemoRecord> {
  return deleteBulkAction<DemoRecord>({
    onRun: () => {
      ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
    },
    overrides: { requiresConfirmation: false, successNotificationTitle: undefined },
  });
}

export function realDelete(
  def: ResourceDef,
  ctx: DemoCtx,
  after?: () => void,
): ActionDef<DemoRecord> {
  return deleteAction<DemoRecord>({
    modelLabel: def.modelLabel,
    onRun: ({ record }) => {
      if (record) ctx.store.remove(def.collection, record.id);
      after?.();
    },
  });
}

export function defaultRecordActions(
  def: ResourceDef,
  ctx: DemoCtx,
): ActionDef<DemoRecord>[] {
  const base = resourceBasePath(def);
  const actions: ActionDef<DemoRecord>[] = [];
  if (def.archetype === 'full-view') {
    actions.push({
      name: 'view',
      label: 'View',
      icon: 'eye',
      color: 'gray',
      href: (record) => (record ? `${base}/${record.id}` : base),
    });
  }
  actions.push({
    name: 'edit',
    label: 'Edit',
    icon: 'pencil-square',
    color: 'primary',
    href: (record) => (record ? `${base}/${record.id}/edit` : base),
  });
  actions.push(
    def.tableDeleteBlocked ? blockedDelete(ctx) : realDelete(def, ctx),
  );
  if (isSoftDeletable(def.collection)) {
    actions.push(
      restoreAction<DemoRecord>({
        isTrashed: (record) => Boolean(record?.deletedAt),
        onRun: ({ record }) => {
          if (record) ctx.store.restore(def.collection, record.id);
        },
      }),
      forceDeleteAction<DemoRecord>({
        overrides: { hidden: (record) => !record?.deletedAt },
        onRun: ({ record }) => {
          if (record) ctx.store.forceDelete(def.collection, record.id);
        },
      }),
    );
  }
  return actions;
}

export function defaultBulkActions(
  def: ResourceDef,
  ctx: DemoCtx,
): ActionDef<DemoRecord>[] {
  if (def.tableDeleteBlocked) return [blockedDeleteBulk(ctx)];
  return [
    deleteBulkAction<DemoRecord>({
      modelLabelPlural: def.label,
      onRun: ({ records }) => {
        for (const record of records ?? []) {
          ctx.store.remove(def.collection, record.id);
        }
      },
    }),
  ];
}

/**
 * Dedupe actions by name, first occurrence wins. Custom record/bulk
 * lists in the resource defs already spell out Edit/Delete where the
 * official table has them (and omit Delete where it does not), so a
 * custom list containing any of view/edit/delete is the complete
 * list — appending the engine defaults would duplicate Edit/Delete
 * or invent a Delete the official table does not have. Lists with
 * only custom actions (e.g. Blog toggle) still get the defaults.
 */
export function dedupeActions(
  actions: ActionDef<DemoRecord>[]
): ActionDef<DemoRecord>[] {
  const seen = new Set<string>();
  return actions.filter((action) => {
    // Presets use deleteBulk/forceDelete; defs use delete/force-delete.
    const normalized = action.name.toLowerCase().replace(/[-_]/g, '');
    const key = normalized === 'deletebulk' ? 'delete' : normalized;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function mergeRecordActions(
  custom: ActionDef<DemoRecord>[],
  defaults: ActionDef<DemoRecord>[]
): ActionDef<DemoRecord>[] {
  const complete = custom.some((a) =>
    ['view', 'edit', 'delete'].includes(a.name)
  );
  return dedupeActions(complete ? custom : [...custom, ...defaults]);
}

export function mergeBulkActions(
  custom: ActionDef<DemoRecord>[],
  defaults: ActionDef<DemoRecord>[]
): ActionDef<DemoRecord>[] {
  const complete = custom.some((a) =>
    ['delete', 'deleteBulk'].includes(a.name)
  );
  return dedupeActions(complete ? custom : [...custom, ...defaults]);
}

/** Addresses -> Address, Categories -> Category, Payments -> Payment. */
export function singularize(title: string): string {
  if (/ies$/i.test(title)) return title.replace(/ies$/i, 'y');
  if (/(sses|shes|ches|xes|zes)$/i.test(title)) return title.slice(0, -2);
  return title.replace(/s$/i, '');
}

/* ------------------------------------------------------------------ */
/* Import / export (client-side CSV; queued jobs are caller contract)  */
/* ------------------------------------------------------------------ */

export function toCsv(columns: string[], rows: DemoRecord[]): string {
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    columns.join(','),
    ...rows.map((row) => columns.map((c) => escape(row[c])).join(',')),
  ].join('\n');
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function importExportActions(
  def: ResourceDef,
  ctx: DemoCtx,
): ActionDef<DemoRecord>[] {
  const actions: ActionDef<DemoRecord>[] = [];
  if (def.importColumns?.length) {
    actions.push(
      importAction<DemoRecord>({
        columns: def.importColumns.map((c) => ({ value: c, label: c })),
        onRun: ({ data }) => {
          const file = data.file as { name?: string } | undefined;
          ctx.toast({
            title: 'Import queued',
            body: file?.name
              ? `${file.name} will be imported into ${def.label}.`
              : `Import into ${def.label} queued.`,
            status: 'success',
          });
          ctx.notifyDb({
            title: 'Import completed',
            body: `${def.label} import finished.`,
            icon: 'o-arrow-up-tray',
          });
        },
      }),
    );
  }
  if (def.exportColumns?.length) {
    actions.push(
      exportAction<DemoRecord>({
        columns: def.exportColumns.map((c) => ({ value: c, label: c })),
        onRun: () => {
          downloadCsv(
            `${def.slug.replace(/\//g, '-')}.csv`,
            toCsv(def.exportColumns!, ctx.all(def.collection, true)),
          );
          ctx.notifyDb({
            title: 'Export ready',
            body: `${def.label} export downloaded.`,
            icon: 'o-arrow-down-tray',
          });
        },
      }),
    );
  }
  return actions;
}
