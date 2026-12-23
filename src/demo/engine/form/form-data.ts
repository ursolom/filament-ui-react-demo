/** Form state shape, initial values and record coercion for descriptors. */

import { type UploadedFileItem } from 'filament-ui-react/components/forms';
import {
  type DemoCtx,
  type DemoRecord,
  type FieldDef,
  type FieldOptionDef,
  type FormSchemaDef,
} from '../../types';

export type FormData = Record<string, unknown>;
export type FormErrors = Record<string, string>;

export function optionsFor(
  field: FieldDef,
  ctx: DemoCtx,
  data: FormData = {},
  parent?: DemoRecord,
): FieldOptionDef[] {
  if (field.relation) {
    const labelField = field.relation.labelField ?? 'name';
    return ctx
      .all(field.relation.collection)
      .map((r) => ({ value: r.id, label: String(r[labelField] ?? r.id) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }
  if (typeof field.options === 'function') return field.options(ctx, data, parent);
  return field.options ?? [];
}

export function defaultFor(field: FieldDef): unknown {
  if (field.defaultValue !== undefined) return field.defaultValue;
  switch (field.kind) {
    case 'checkbox':
    case 'toggle':
      return false;
    case 'multiselect':
    case 'checkbox-list':
    case 'tags':
    case 'repeater':
    case 'builder':
      return [];
    case 'key-value':
      return {};
    case 'file':
      return field.multiple || (field.maxFiles ?? 1) > 1 ? [] : null;
    default:
      return null;
  }
}

/** Display name for an existing file URL (picsum seed URLs end in
 *  /80/80, so use the seed segment instead of the size). */
function fileDisplayName(url: string, fallback: string): string {
  const seed = url.match(/picsum\.photos\/seed\/([^/]+)\//);
  if (seed) return `${seed[1]}.jpg`;
  return url.split('/').pop() || fallback;
}

/**
 * One already-stored file as a form item. Seeded records hold
 * http(s) URLs (previewable); records saved after a resumable
 * upload hold the storage key (uploads/<id>/<filename>) — the
 * API serves no download route, so a key rides as `path`, never
 * as a `url` the preview would 404 on.
 */
function existingFileItem(
  stored: string,
  index: number,
  fallbackName: string,
): UploadedFileItem {
  const isUrl = /^https?:\/\//.test(stored);
  return {
    id: `existing-${index}`,
    name: fileDisplayName(stored, fallbackName),
    size: 0,
    type: 'image/jpeg',
    ...(isUrl ? { url: stored } : { path: stored }),
  } as UploadedFileItem;
}

/**
 * The record value for one uploaded item: the server storage
 * key when the resumable upload completed, else the seeded
 * http(s) URL. The local blob:/data: preview URL must never be
 * persisted — it dies with the tab and would save as a broken
 * image reference.
 */
function storedFileValue(item: UploadedFileItem): string {
  if (item.path) return item.path;
  if (item.url && /^https?:\/\//.test(item.url)) return item.url;
  return item.name;
}

export function initialData(
  schema: FormSchemaDef,
  record?: Record<string, unknown> | null,
): FormData {
  const data: FormData = {};
  for (const section of schema.sections) {
    for (const field of section.fields) {
      const fromRecord = record?.[field.name];
      data[field.name] =
        fromRecord !== undefined && fromRecord !== null
          ? fromRecord
          : record && fromRecord === null
            ? defaultFor(field) === false
              ? false
              : null
            : defaultFor(field);
      if (field.kind === 'file' && Array.isArray(fromRecord)) {
        data[field.name] = (fromRecord as string[]).map((stored, i) =>
          existingFileItem(stored, i, `image-${i + 1}`),
        );
      }
      if (field.kind === 'file' && typeof fromRecord === 'string' && fromRecord) {
        data[field.name] = existingFileItem(fromRecord, 0, 'file');
      }
    }
  }
  return data;
}

export function allFields(schema: FormSchemaDef): FieldDef[] {
  return schema.sections.flatMap((s) => s.fields);
}

export function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Coerce form data into record-shaped values for the store. */
export function coerceData(fields: FieldDef[], data: FormData): FormData {
  const out: FormData = {};
  for (const field of fields) {
    if (field.kind === 'placeholder') continue;
    let value = data[field.name];
    if (field.kind === 'number' || field.integer) {
      value = isEmpty(value) ? null : Number(value);
    } else if (field.kind === 'file') {
      if (Array.isArray(value)) {
        value = (value as UploadedFileItem[]).map(storedFileValue);
      } else if (value && typeof value === 'object') {
        value = storedFileValue(value as UploadedFileItem);
      } else {
        value = null;
      }
    } else if (
      (field.kind === 'select' || field.kind === 'radio' || field.kind === 'toggle-buttons') &&
      value === ''
    ) {
      value = null;
    }
    out[field.name] = value === undefined ? null : value;
  }
  return out;
}
