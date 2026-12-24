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
import { flushMutations, isSoftDeletable } from 'filament-ui-react/state';
import { fetchListPage } from '../lib/data-api';
import {
  BLOCKED_DELETE_MESSAGE,
  type DemoActionDef,
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  resourceBasePath,
} from '../types';
import { tenantRecords } from '../lib/tenant-scope';
import { createXlsxBlob } from './export-xlsx';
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

/**
 * Blocked delete: Filament's DeleteAction with its action replaced
 * by the warning notification. The confirmation modal stays (it is
 * part of DeleteAction), but there is no success toast — the
 * warning is the only notification, and nothing is deleted.
 */
export function blockedDelete(ctx: DemoCtx): ActionDef<DemoRecord> {
  return deleteAction<DemoRecord>({
    onRun: () => {
      ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
    },
    overrides: { successNotificationTitle: undefined },
  });
}

export function blockedDeleteBulk(ctx: DemoCtx): ActionDef<DemoRecord> {
  return deleteBulkAction<DemoRecord>({
    onRun: () => {
      ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
    },
    overrides: { successNotificationTitle: undefined },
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

/** Exporter/importer column name: camelCase state field -> snake_case. */
export function exportColumnName(field: string): string {
  return field.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

const COLUMN_LABELS: Record<string, string> = {
  id: 'ID',
  isVisible: 'Visibility',
  seoTitle: 'SEO title',
  seoDescription: 'SEO description',
  updatedAt: 'Last modified at',
  githubHandle: 'GitHub handle',
  twitterHandle: 'Twitter handle',
};

/** Modal column label (Filament exporter label, not the raw field). */
export function exportColumnLabel(field: string): string {
  if (COLUMN_LABELS[field]) return COLUMN_LABELS[field];
  const words = exportColumnName(field).replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function toCsv(columns: string[], rows: DemoRecord[]): string {
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    columns.map(exportColumnName).join(','),
    ...rows.map((row) => columns.map((c) => escape(row[c])).join(',')),
  ].join('\n');
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, csv: string) {
  downloadBlob(filename, new Blob([csv], { type: 'text/csv' }));
}

/**
 * XLSX twin of toCsv: same snake_case header row, typed cells
 * (numbers/booleans stay typed, text never becomes a formula).
 */
export function toXlsxBlob(
  columns: string[],
  rows: DemoRecord[],
  sheetName?: string,
): Blob {
  return createXlsxBlob(
    columns.map((c) => ({ key: c, label: exportColumnName(c) })),
    rows,
    { sheetName },
  );
}

/** Minimal RFC-4180 CSV parser (quoted fields, CRLF, escapes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((cells) =>
    Object.fromEntries(header.map((name, i) => [name.trim(), cells[i] ?? ''])),
  );
}

function coerceImportValue(field: string, value: string): unknown {
  if (value === '') return null;
  if (/^(is[A-Z]|has[A-Z])/.test(field)) {
    return ['1', 'true', 'yes'].includes(value.toLowerCase());
  }
  if (/^(position|sort|qty|.*Count|.*Limit)$/.test(field)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}

/**
 * Import parsed rows into a collection, upserting by slug (the
 * documented importer resolution) or name. Returns row counts.
 */
export function importRows(
  def: ResourceDef,
  ctx: DemoCtx,
  rows: Record<string, string>[],
  selectedColumns: string[],
): { created: number; updated: number } {
  let created = 0;
  let updated = 0;
  for (const row of rows) {
    const data: Record<string, unknown> = {};
    for (const column of selectedColumns) {
      const raw = row[column] ?? row[exportColumnName(column)];
      if (raw !== undefined) data[column] = coerceImportValue(column, raw);
    }
    if (!Object.values(data).some((value) => value !== null && value !== '')) {
      continue;
    }
    const existing = tenantRecords(ctx, def.collection).find(
      (record) =>
        (data.slug && record.slug === data.slug) ||
        (!data.slug && data.name && record.name === data.name),
    );
    if (existing) {
      ctx.store.update(def.collection, existing.id, data as never);
      updated++;
    } else {
      ctx.store.create(def.collection, {
        ...(def.createDefaults ? def.createDefaults(ctx) : {}),
        ...data,
      } as never);
      created++;
    }
  }
  return { created, updated };
}

async function readImportFile(file: unknown): Promise<string | null> {
  const item = Array.isArray(file) ? file[0] : file;
  if (!item) return null;
  const candidate =
    item instanceof Blob
      ? item
      : ((item as { file?: unknown }).file as Blob | undefined);
  if (candidate instanceof Blob) return candidate.text();
  const url = (item as { url?: string }).url;
  if (url) {
    try {
      const response = await fetch(url);
      return response.ok ? await response.text() : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function importExportActions(
  def: ResourceDef,
  ctx: DemoCtx,
): ActionDef<DemoRecord>[] {
  const actions: ActionDef<DemoRecord>[] = [];
  if (def.importColumns?.length) {
    actions.push(
      importAction<DemoRecord>({
        modelLabelPlural: def.label,
        columns: def.importColumns.map((c) => ({
          value: c,
          label: exportColumnLabel(c),
        })),
        // All importer columns mapped by default.
        fillForm: { columns: [...def.importColumns] },
        // The handler toasts once; the preset success title would
        // add a second "Import started" toast on top.
        overrides: { successNotificationTitle: undefined },
        onRun: async ({ data }) => {
          const text = await readImportFile(data.file);
          if (text === null) {
            ctx.toast({
              title: 'Import failed',
              body: 'The CSV file could not be read.',
              status: 'danger',
            });
            return;
          }
          const selected = Array.isArray(data.columns)
            ? def.importColumns!.filter((c) =>
                (data.columns as unknown[]).includes(c),
              )
            : def.importColumns!;
          const { created, updated } = importRows(
            def,
            ctx,
            parseCsv(text),
            selected.length ? selected : def.importColumns!,
          );
          // Persist imported rows to the backend before reporting
          // completion (mutation sync is otherwise debounced).
          await flushMutations();
          ctx.toast({
            title: 'Import completed',
            body: `${created} created, ${updated} updated in ${def.label}.`,
            status: 'success',
          });
          ctx.notifyDb({
            title: 'Import completed',
            body: `${def.label}: ${created} created, ${updated} updated.`,
            icon: 'o-arrow-up-tray',
            status: 'success',
          });
        },
      }),
    );
  }
  if (def.exportColumns?.length) {
    actions.push(
      exportAction<DemoRecord>({
        modelLabelPlural: def.label,
        // Both formats are really produced (CSV text / XLSX
        // OOXML writer in export-xlsx.ts); CSV stays the default.
        formats: ['csv', 'xlsx'],
        columns: def.exportColumns.map((c) => ({
          value: c,
          label: exportColumnLabel(c),
        })),
        // Every exporter column selected by default (Filament).
        fillForm: { format: 'csv', columns: [...def.exportColumns] },
        onRun: async ({ data }) => {
          const selected = Array.isArray(data.columns)
            ? def.exportColumns!.filter((c) =>
                (data.columns as unknown[]).includes(c),
              )
            : def.exportColumns!;
          const columns = selected.length ? selected : def.exportColumns!;
          // Backend export: page through the collection endpoint
          // (server tenant-scopes and excludes soft-deleted);
          // fall back to the tenant-scoped local store offline.
          await flushMutations();
          const serverRows: DemoRecord[] = [];
          let page = 1;
          for (;;) {
            const result = await fetchListPage(def.collection, {
              page,
              perPage: 100,
              fields: columns,
            });
            if (!result) break;
            serverRows.push(...result.data);
            if (page >= result.totalPages) break;
            page++;
          }
          const exportRows = serverRows.length
            ? serverRows
            : tenantRecords(ctx, def.collection);
          const baseName = def.slug.replace(/\//g, '-');
          if (data.format === 'xlsx') {
            downloadBlob(
              `${baseName}.xlsx`,
              toXlsxBlob(columns, exportRows, def.label),
            );
          } else {
            downloadCsv(`${baseName}.csv`, toCsv(columns, exportRows));
          }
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
