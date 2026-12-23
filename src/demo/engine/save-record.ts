/** Persist a descriptor form submission through the store. */

import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
} from '../types';
import {
  type FormData,
  allFields,
  coerceData,
} from './form';

/**
 * Create defaults fill only empty form values. Merging them under
 * the form data let the blank disabled fields (order number,
 * expense number, slug) overwrite the generated defaults with
 * null, so created records lost their number entirely.
 */
export function mergeCreateDefaults(
  data: FormData,
  defaults: Record<string, unknown>,
): FormData {
  const out = { ...data };
  for (const [key, value] of Object.entries(defaults)) {
    if (out[key] === null || out[key] === undefined || out[key] === '') {
      out[key] = value;
    }
  }
  return out;
}

export function saveRecord(
  def: ResourceDef,
  ctx: DemoCtx,
  rawData: FormData,
  operation: 'create' | 'edit',
  record?: DemoRecord,
): DemoRecord {
  const fields = allFields(def.form);
  let data = coerceData(fields, rawData);
  if (operation === 'create' && def.createDefaults) {
    data = mergeCreateDefaults(data, def.createDefaults(ctx));
  }
  if (def.beforeSave) {
    data = def.beforeSave(ctx, data, operation, record);
  }
  // Disabled slug fields derive from the name; a duplicate name
  // would otherwise fail unique validation with no way to fix the
  // slug. Suffix it (-2, -3, …) like a slug generator would.
  if (typeof data.slug === 'string' && data.slug) {
    const taken = new Set(
      ctx
        .all(def.collection, true)
        .filter((row) => row.id !== record?.id)
        .map((row) => String(row.slug ?? '')),
    );
    if (taken.has(data.slug)) {
      let suffix = 2;
      while (taken.has(`${data.slug}-${suffix}`)) suffix++;
      data = { ...data, slug: `${data.slug}-${suffix}` };
    }
  }
  // Strip undefined so store defaults/validation see clean input.
  // An untouched/cleared relation select submits '' — a foreign key
  // must be a real id or null, never '' (store FK validation).
  for (const key of Object.keys(data)) {
    if (data[key] === undefined) delete data[key];
    if (data[key] === '' && key.endsWith('Id')) data[key] = null;
  }
  const saved =
    operation === 'create'
      ? (ctx.store.create(def.collection, data as never) as unknown as DemoRecord)
      : (ctx.store.update(
          def.collection,
          record!.id,
          data as never,
        ) as unknown as DemoRecord);
  def.afterSave?.(ctx, saved, rawData, operation);
  return saved;
}
