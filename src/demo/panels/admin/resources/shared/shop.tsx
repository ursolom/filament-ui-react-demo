/**
 * Shop resource descriptors — DEMO-RESOURCE-001..005
 * (Products, Orders, Customers, Brands, Shop Categories).
 *
 * Specs: 04-demo-analysis/resources/shop-{products,orders,customers,
 * brands,categories}.md; import/export columns per DEMO_RESOURCE_INDEX §4.
 * Descriptors compose only the demo descriptor API (../../../../types) over the
 * Phase 5 store; record fields are the camelCase names from
 * src/state/types.ts. No hard-coded hex; colours are FilamentColor names.
 */

import {
  BLOCKED_DELETE_MESSAGE,
  type DemoActionDef,
  type DemoCtx,
  type DemoRecord,
  type FieldDef,
  type FieldOptionDef,
  type FormSchemaDef,
} from '../../../../types';
import { type EnumOption } from 'filament-ui-react/state';
import { type CollectionName } from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const str = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value);

export const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Str::slug equivalent for the create-only slug derivation. */
export function slugify(value: unknown): string {
  return str(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Enum icons in src/state/enums.ts are Heroicon component names
 * ('Sparkles', 'ArrowPath'); descriptor IconName is kebab-case and a bare
 * name resolves to the solid variant, matching the demo's solid enum
 * icons. 'ArrowPath' -> 'arrow-path', 'CheckBadge' -> 'check-badge'.
 */
export function enumIcon(name: string | undefined): string | undefined {
  if (!name) return undefined;
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

/** Map a state enum onto descriptor field options (value/label/color/icon). */
export function enumOptions(options: readonly EnumOption[]): FieldOptionDef[] {
  return options.map((option) => ({
    value: option.value,
    label: option.label,
    color: option.color,
    icon: enumIcon(option.icon),
  }));
}

/** USD money for stat values (ProductStats / OrderStats average). */
export function moneyUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(value);
}

/** Money in a record's own currency (payments amount column). */
export function moneyIn(value: unknown, currency: unknown): string {
  const code = str(currency).toUpperCase() || 'USD';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
    }).format(num(value));
  } catch {
    return `${code} ${num(value).toFixed(2)}`;
  }
}

/**
 * Absolute date-time for the edit-page meta sidebars (official shows
 * e.g. "12/21/2026, 7:26 PM", not a relative "x ago").
 */
export function absoluteDateTime(value: unknown): string {
  const time = Date.parse(str(value));
  if (Number.isNaN(time)) return '';
  const date = new Date(time);
  const day = date.toLocaleDateString('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
  return `${day}, ${date.toLocaleTimeString('en-US', { timeStyle: 'short' })}`;
}

/**
 * 12-point monthly sparkline (OrderStats: Trend, last year -> now, per
 * month, computed from the filtered records).
 */
export function monthlySparkline(
  records: DemoRecord[],
  aggregate: (bucket: DemoRecord[]) => number,
): number[] {
  const now = new Date();
  const buckets: DemoRecord[][] = Array.from({ length: 12 }, () => []);
  for (const record of records) {
    const date = new Date(str(record.createdAt));
    if (Number.isNaN(date.getTime())) continue;
    const monthsAgo =
      (now.getFullYear() - date.getFullYear()) * 12 +
      (now.getMonth() - date.getMonth());
    if (monthsAgo >= 0 && monthsAgo < 12) {
      buckets[11 - monthsAgo].push(record);
    }
  }
  return buckets.map(aggregate);
}

/**
 * Order date column display: "Dec 20, 2026". The calendar day is taken
 * from the stored ISO date prefix so a timezone offset never shifts it.
 */
export function formatOrderDate(value: unknown): string {
  const match = str(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(str(value));
  if (Number.isNaN(date.getTime())) return str(value);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Store mutation helpers: descriptors carry DemoRecord-shaped data. */
export function updateRecord(
  ctx: DemoCtx,
  collection: CollectionName,
  id: string,
  patch: Record<string, unknown>,
): void {
  ctx.store.update(collection, id, patch as never);
}

export function createRecord(
  ctx: DemoCtx,
  collection: CollectionName,
  data: Record<string, unknown>,
): DemoRecord {
  return ctx.store.create(collection, data as never) as unknown as DemoRecord;
}

/** Medium-weight text cell (weight(FontWeight::Medium) in the specs). */
export const medium = (value: unknown) => <span className="font-medium">{str(value)}</span>;

/** Edit row action (engine defaults only apply when recordActions is omitted). */
export function editAction(
  slug: string,
  variant?: DemoActionDef['variant']
): DemoActionDef {
  return {
    name: 'edit',
    label: 'Edit',
    icon: 'pencil-square',
    color: 'primary',
    variant,
    href: (record) => `/admin/${slug}/${record?.id}/edit`,
  };
}

/**
 * Blocked delete (DEMO-RESOURCE-001 §4 / 002 §4 / 003 §4 / 004 §4 /
 * 005 §4): the action only sends the documented warning toast and
 * deletes nothing. `tableDeleteBlocked` on the resource mirrors this
 * for the engine's own row/bulk delete handling.
 */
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

/** Real delete row action (relation managers where deletes are real). */
export function realDeleteAction(collection: CollectionName): DemoActionDef {
  return {
    name: 'delete',
    label: 'Delete',
    icon: 'trash',
    color: 'danger',
    requiresConfirmation: true,
    run: (ctx, record) => {
      if (record) ctx.store.remove(collection, record.id);
    },
  };
}

export function realBulkDeleteAction(collection: CollectionName): DemoActionDef {
  return {
    name: 'delete',
    label: 'Delete',
    icon: 'trash',
    color: 'danger',
    requiresConfirmation: true,
    run: (ctx, _record, _data, selected) => {
      for (const record of selected ?? []) {
        ctx.store.remove(collection, record.id);
      }
    },
  };
}

/**
 * Restore / ForceDelete edit-header actions for soft-deletable resources
 * (DEMO-RESOURCE-002 §2, DEMO-RESOURCE-003 §2). Visibility is the
 * Filament default: only for trashed records (INFERRED — NOT EXPLICITLY
 * DEFINED IN SOURCE). The plain soft Delete header action is the
 * engine default beside these.
 */
export function restoreForceDeleteActions(
  collection: CollectionName,
  slug: string,
): DemoActionDef[] {
  const onlyTrashed = (record: DemoRecord | undefined) => !record?.deletedAt;
  return [
    {
      name: 'restore',
      label: 'Restore',
      icon: 'o-arrow-uturn-left',
      hidden: onlyTrashed,
      requiresConfirmation: true,
      run: (ctx, record) => {
        if (record) ctx.store.restore(collection, record.id);
      },
    },
    {
      name: 'force-delete',
      label: 'Force delete',
      icon: 'trash',
      color: 'danger',
      hidden: onlyTrashed,
      requiresConfirmation: true,
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.forceDelete(collection, record.id);
        ctx.navigate(`/admin/${slug}`);
      },
    },
  ];
}

/** Edit-only meta sidebar section (created/updated absolute entries). */
export function metaSidebarSection(createdLabel: string): FormSchemaDef['sections'][number] {
  return {
    span: 1,
    visibleWhen: (_data, operation) => operation === 'edit',
    fields: [
      {
        name: 'createdAt',
        kind: 'placeholder',
        label: createdLabel,
        content: (data) => absoluteDateTime(data.createdAt),
      },
      {
        name: 'updatedAt',
        kind: 'placeholder',
        label: 'Last modified',
        content: (data) => absoluteDateTime(data.updatedAt),
      },
    ],
  };
}

/** Name field with create-only slug derivation (Products/Brands/Categories). */
export function nameWithSlugField(): FieldDef {
  return {
    name: 'name',
    kind: 'text',
    label: 'Name',
    required: true,
    maxLength: 255,
    onChangeDerive: (value, _data, operation) =>
      operation === 'create' ? { slug: slugify(value) } : null,
  };
}

/** Disabled-but-submitted unique slug field. */
export function slugField(): FieldDef {
  return {
    name: 'slug',
    kind: 'text',
    label: 'Slug',
    required: true,
    disabled: true,
    maxLength: 255,
    unique: true,
  };
}
