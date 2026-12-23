/**
 * DEMO-RESOURCE-013..015 — Projects / Tasks / Timesheets.
 *
 * Specs: 04-demo-analysis/resources/projects.md (DEMO-RESOURCE-013),
 * project-tasks.md (DEMO-RESOURCE-014), project-timesheets.md
 * (DEMO-RESOURCE-015). Slugs are unprefixed in the original
 * (`projects`, `tasks`, `timesheets`) and preserved here.
 *
 * Descriptor API only (src/demo/types/): callbacks resolve relations
 * through ctx.all/get/rel and mutate through ctx.store; feedback goes
 * through ctx.toast. Enum options come from ../../state/enums mapped to
 * { value, label, color }.
 */

import {
  BLOCKED_DELETE_MESSAGE,
  type DemoActionDef,
  type DemoCtx,
  type DemoRecord,
  type FieldOptionDef,
} from '../../../../types';
import { type ColumnDef } from 'filament-ui-react/components/tables';
import {
  type EnumOption,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export const enumOptions = (options: readonly EnumOption[]): FieldOptionDef[] =>
  options.map(({ value, label, color }) => ({ value, label, color }));

export const enumColor =
  (options: readonly EnumOption[]) =>
  (value: unknown) =>
    options.find((o) => o.value === value)?.color;

export const enumLabelMap = (options: readonly EnumOption[]): Record<string, string> =>
  Object.fromEntries(options.map((o) => [o.value, o.label]));

export const enumLabel = (options: readonly EnumOption[], value: unknown): string =>
  options.find((o) => o.value === value)?.label ?? String(value ?? '');

/** Enum icons are Heroicon component names; the Icon primitive takes kebab. */
export const kebabIcon = (name: string | undefined): string | undefined =>
  name?.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

export const enumIcon =
  (options: readonly EnumOption[]) =>
  (value: unknown) =>
    kebabIcon(options.find((o) => o.value === value)?.icon);

export const badgeColumn = (
  name: string,
  label: string,
  options: readonly EnumOption[],
): ColumnDef<DemoRecord> => ({
  name,
  label,
  badge: true,
  options: enumLabelMap(options),
  color: enumColor(options),
  icon: enumIcon(options),
});

export const relationFilterOptions = (
  ctx: DemoCtx,
  collection: 'departments' | 'projects' | 'employees',
  labelField = 'name',
): { value: string; label: string }[] =>
  ctx.all(collection).map((r) => ({ value: r.id, label: String(r[labelField] ?? r.id) }));

export const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const today = (): string => new Date().toISOString().slice(0, 10);

export const slugify = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Row/bulk delete is blocked with a warning toast in all three resources. */
export const blockedDeleteAction = (name = 'delete'): DemoActionDef => ({
  name,
  label: 'Delete',
  icon: 'trash',
  color: 'danger',
  requiresConfirmation: true,
  run: (ctx) => {
    ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
  },
});

export const editAction = (slug: string): DemoActionDef => ({
  name: 'edit',
  label: 'Edit',
  icon: 'pencil-square',
  href: (record) => `/admin/${slug}/${record?.id}/edit`,
});

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-013 — Projects                                        */
/* ------------------------------------------------------------------ */

/**
 * Progress per projects.md §4/§6: actual/estimated × 100 rounded, 0% when
 * estimated is 0. (selectors.projectProgress is task-completion based and
 * marked TODO-VERIFY there; the verified spec formula is used instead.)
 */
