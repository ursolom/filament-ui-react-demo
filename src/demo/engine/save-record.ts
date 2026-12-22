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
    data = { ...def.createDefaults(ctx), ...data };
  }
  if (def.beforeSave) {
    data = def.beforeSave(ctx, data, operation, record);
  }
  // Strip undefined so store defaults/validation see clean input.
  for (const key of Object.keys(data)) {
    if (data[key] === undefined) delete data[key];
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
