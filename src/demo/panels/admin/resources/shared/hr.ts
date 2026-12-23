/**
 * HR resources — DEMO-RESOURCE-009 (Employees), DEMO-RESOURCE-010
 * (Departments), DEMO-RESOURCE-011 (Leave Requests), DEMO-RESOURCE-012
 * (Expenses), in that order (nav sort 0–3 in the HR group).
 *
 * Specs: 04-demo-analysis/resources/hr-{employees,departments,
 * leave-requests,expenses}.md. Descriptor API only (src/demo/types/);
 * enum labels/colors/icons come from src/state/enums.ts, never redeclared.
 *
 * TODO-VERIFY (descriptor API gaps, not invented behaviour):
 * - Phone mask `(999) 999-9999`, skills checkbox-list `columns(5)`,
 *   key-value Property/Value labels + reorderable rows, repeater table
 *   layout/column widths, and hiding the slide-over submit button
 *   (view_profile) have no FieldDef/DemoActionDef props.
 * - Whether blocked table deletes show a confirmation first is UNVERIFIED
 *   in the specs; they toast the documented warning immediately.
 * - Leave record title attribute is not set in source (INFERRED generated
 *   from model/id); `id` is used here.
 * - New leave request DB default status is UNVERIFIED (expected pending);
 *   `pending` is forced on create. Hidden salary/hourly_rate dehydration
 *   is likewise UNVERIFIED; both persist as numbers (state type).
 */

import {
  BLOCKED_DELETE_MESSAGE,
  type DemoActionDef,
  type DemoRecord,
  type FieldOptionDef,
} from '../../../../types';
import { type ColumnDef } from 'filament-ui-react/components/tables';
import {
  enumLabel,
  enumOption,
  type EnumOption,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/** Heroicon component name ('Sparkles') → icon name ('o-sparkles'). */
export function iconName(pascal: string): string {
  const kebab = pascal
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .toLowerCase();
  return `o-${kebab}`;
}

/** Enum options → field options {value,label,color,icon}. */
export function enumOptions(options: readonly EnumOption[]): FieldOptionDef[] {
  return options.map((o) => ({
    value: o.value,
    label: o.label,
    color: o.color,
    icon: o.icon ? iconName(o.icon) : undefined,
  }));
}

/** Badge column/entry colour+icon resolvers from an enum. */
export function enumBadge(options: readonly EnumOption[]) {
  return {
    color: (value: unknown) =>
      enumOption(options, typeof value === 'string' ? value : undefined)?.color,
    icon: (value: unknown) => {
      const icon = enumOption(
        options,
        typeof value === 'string' ? value : undefined,
      )?.icon;
      return icon ? iconName(icon) : undefined;
    },
    formatState: (value: unknown) =>
      enumLabel(options, typeof value === 'string' ? value : undefined),
  };
}

export function badgeColumn(
  name: string,
  label: string,
  options: readonly EnumOption[],
  extra: Partial<ColumnDef<DemoRecord>> = {},
): ColumnDef<DemoRecord> {
  const badge = enumBadge(options);
  return {
    name,
    label,
    badge: true,
    color: badge.color,
    icon: badge.icon,
    formatState: badge.formatState,
    ...extra,
  };
}

export const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

export const str = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value);

export const today = (): string => new Date().toISOString().slice(0, 10);
export const nowIso = (): string => new Date().toISOString();
export const round2 = (value: number): number => Math.round(value * 100) / 100;

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Row/bulk delete blocked with the documented warning toast (all four). */
export function blockedDeleteAction(): DemoActionDef {
  return {
    name: 'delete',
    label: 'Delete',
    icon: 'trash',
    color: 'danger',
    requiresConfirmation: true,
    run: (ctx) => {
      ctx.toast({ title: BLOCKED_DELETE_MESSAGE, status: 'warning' });
    },
  };
}

export function editLinkAction(slug: string): DemoActionDef {
  return {
    name: 'edit',
    label: 'Edit',
    icon: 'pencil-square',
    href: (record) => `/admin/${slug}/${record?.id}/edit`,
  };
}

export function viewLinkAction(slug: string): DemoActionDef {
  return {
    name: 'view',
    label: 'View',
    icon: 'eye',
    href: (record) => `/admin/${slug}/${record?.id}`,
  };
}

/** Scalar-or-array filter predicate (select filters). */
export function matchesValue(recordValue: unknown, filterValue: unknown): boolean {
  if (filterValue === null || filterValue === undefined || filterValue === '') {
    return true;
  }
  const values = Array.isArray(filterValue) ? filterValue : [filterValue];
  return values.some((v) => String(v) === String(recordValue));
}
