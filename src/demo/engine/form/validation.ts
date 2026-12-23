/** Descriptor field validation (required/unique/length/range/format rules). */

import { type CollectionName } from 'filament-ui-react/state';
import {
  type DemoCtx,
  type FieldDef,
} from '../../types';
import {
  type FormData,
  type FormErrors,
  isEmpty,
} from './form-data';

export function validateFields(
  fields: FieldDef[],
  data: FormData,
  ctx: DemoCtx,
  opts: {
    collection?: CollectionName;
    recordId?: string;
    operation: 'create' | 'edit';
  },
): FormErrors {
  const errors: FormErrors = {};
  for (const field of fields) {
    if (field.visibleWhen && !field.visibleWhen(data, opts.operation)) continue;
    // Disabled fields are not validated in Filament (the value is
    // system-generated, e.g. order number / slug): requiring them
    // made create forms impossible to submit.
    if (field.disabled) continue;
    const value = data[field.name];
    const label = field.label ?? field.name;
    if (field.required && isEmpty(value)) {
      errors[field.name] = `The ${label.toLowerCase()} field is required.`;
      continue;
    }
    if (isEmpty(value)) continue;
    const str = typeof value === 'string' ? value : null;
    if (str !== null && field.maxLength && str.length > field.maxLength) {
      errors[field.name] = `The ${label.toLowerCase()} must not exceed ${field.maxLength} characters.`;
      continue;
    }
    if (str !== null && field.minLength && str.length < field.minLength) {
      errors[field.name] = `The ${label.toLowerCase()} must be at least ${field.minLength} characters.`;
      continue;
    }
    if (field.email && str !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) {
      errors[field.name] = `The ${label.toLowerCase()} must be a valid email address.`;
      continue;
    }
    if (field.url && str !== null) {
      try {
        new URL(str);
      } catch {
        errors[field.name] = `The ${label.toLowerCase()} must be a valid URL.`;
        continue;
      }
    }
    if (field.pattern && str !== null && !field.pattern.test(str)) {
      errors[field.name] =
        field.patternMessage ?? `The ${label.toLowerCase()} format is invalid.`;
      continue;
    }
    if (field.kind === 'number' || field.minValue !== undefined || field.maxValue !== undefined) {
      const num = typeof value === 'number' ? value : Number(value);
      if (Number.isNaN(num)) {
        errors[field.name] = `The ${label.toLowerCase()} must be a number.`;
        continue;
      }
      if (field.integer && !Number.isInteger(num)) {
        errors[field.name] = `The ${label.toLowerCase()} must be an integer.`;
        continue;
      }
      if (field.minValue !== undefined && num < field.minValue) {
        errors[field.name] = `The ${label.toLowerCase()} must be at least ${field.minValue}.`;
        continue;
      }
      if (field.maxValue !== undefined && num > field.maxValue) {
        errors[field.name] = `The ${label.toLowerCase()} must not exceed ${field.maxValue}.`;
        continue;
      }
    }
    // Disabled unique fields are generated (slug from name, order
    // number): saveRecord suffixes/regenerates on clash, so the
    // user must not be blocked by a value they cannot edit.
    if (field.unique && opts.collection && !field.disabled) {
      const clash = ctx
        .all(opts.collection, true)
        .some((r) => r.id !== opts.recordId && String(r[field.name]) === String(value));
      if (clash) {
        errors[field.name] = `The ${label.toLowerCase()} has already been taken.`;
        continue;
      }
    }
    if (field.minItems !== undefined && Array.isArray(value) && value.length < field.minItems) {
      errors[field.name] = `The ${label.toLowerCase()} must have at least ${field.minItems} item(s).`;
      continue;
    }
    if (field.maxItems !== undefined && Array.isArray(value) && value.length > field.maxItems) {
      errors[field.name] = `The ${label.toLowerCase()} must not have more than ${field.maxItems} item(s).`;
      continue;
    }
    if (field.kind === 'repeater' && field.itemFields && Array.isArray(value)) {
      for (const item of value as FormData[]) {
        const itemErrors = validateFields(field.itemFields, item, ctx, opts);
        const first = Object.values(itemErrors)[0];
        if (first) {
          errors[field.name] = first;
          break;
        }
      }
      if (errors[field.name]) continue;
    }
    if (field.validate) {
      const message = field.validate(value, data, ctx);
      if (message) errors[field.name] = message;
    }
  }
  return errors;
}
