/** Form state shape, initial values and record coercion for descriptors. */

import { type UploadedFileItem } from 'filament-ui-react/components/forms';
import {
  resolveStoredFileUrl,
  uploadIdFromKey,
} from '../../lib/resumable-upload';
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

/** MIME type guessed from a stored name's extension (re-edit
 *  items carry no server metadata; the preview route serves the
 *  real declared type, this only steers the package's preview
 *  renderer — image vs video vs generic file tile). */
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  zip: 'application/zip',
};

function mimeForName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
}

/**
 * One already-stored file as a form item. Seeded records hold
 * http(s) URLs; records saved after a resumable upload hold the
 * storage key (uploads/<id>/<filename>), which rides as `path`
 * (what coerceData persists again) plus the auth+tenant-scoped
 * preview route as `url`, so re-editing shows the actual image/
 * video instead of a generic tile. Legacy placeholder paths get
 * neither url nor a previewable type claim beyond their name.
 */
function existingFileItem(
  stored: string,
  index: number,
  fallbackName: string,
): UploadedFileItem {
  // storedFileValue keeps the original filename in the URL
  // fragment (Cloudinary secure_urls end in the public_id).
  const fragmentName = stored.match(/#name=([^#]+)$/)?.[1];
  const bare = fragmentName ? stored.slice(0, stored.indexOf('#name=')) : stored;
  const name = fragmentName
    ? decodeURIComponent(fragmentName)
    : fileDisplayName(bare, fallbackName);
  const uploadId = uploadIdFromKey(bare);
  const url = resolveStoredFileUrl(bare);
  const type = mimeForName(name);
  return {
    id: uploadId ?? `existing-${index}`,
    name,
    size: 0,
    // Legacy bare public_ids carry no extension; demo file fields
    // are image/receipt fields, so preview as image instead of a
    // generic tile (the resolver redirects to the real asset).
    type: type === 'application/octet-stream' && url ? 'image/jpeg' : type,
    ...(uploadId ? { path: bare } : {}),
    ...(url ? { url } : {}),
    ...(!uploadId && !url ? { path: bare } : {}),
    // https stored values ride as path too so a re-save without
    // touching the field keeps the same record value.
    ...(!uploadId && url && /^https?:\/\//.test(bare) ? { path: stored } : {}),
  } as UploadedFileItem;
}

/**
 * The record value for one uploaded item: the server storage
 * key when the resumable upload completed, else the seeded
 * http(s) URL. The local blob:/data: preview URL must never be
 * persisted — it dies with the tab and would save as a broken
 * image reference.
 */
export function storedFileValue(item: UploadedFileItem): string {
  // Local resumable uploads: the storage key resolves back to the
  // preview route on reload, so persist the key.
  if (item.path && uploadIdFromKey(item.path)) return item.path;
  // Direct-to-Cloudinary uploads: `path` is the bare public_id,
  // which alone loses URL/mime/name after refresh (generic row,
  // no thumbnail). Persist the secure_url instead, with the
  // original filename in the fragment for display.
  const httpsUrl =
    item.url && /^https?:\/\//.test(item.url)
      ? item.url
      : item.path && /^https?:\/\//.test(item.path)
        ? item.path
        : undefined;
  if (httpsUrl) {
    const bare = httpsUrl.split('#')[0];
    return item.name && !bare.endsWith(`/${item.name}`)
      ? `${bare}#name=${encodeURIComponent(item.name)}`
      : httpsUrl;
  }
  if (item.path) return item.path;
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
      if (typeof value === 'number' && Number.isFinite(value)) {
        // Money fields (step 0.01) persist exact cents, never
        // 12.345 or float dust; integer fields persist integers.
        if (field.integer) value = Math.trunc(value);
        else if (field.step === 0.01) value = Math.round(value * 100) / 100;
      }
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
