/**
 * Resumable upload wiring for every demo FileUpload field
 * (Product images, Post image, Expense receipt — the only
 * `kind: 'file'` descriptors in the demo).
 *
 * Transport: the package's chunked resumable transport against
 * the demo Go API (internal/api/uploads.go):
 *
 *   POST   /api/uploads                        init / resume-init
 *   PUT    /api/uploads/{id}/chunks/{index}    one raw chunk
 *   GET    /api/uploads/{id}                   status / resume point
 *   POST   /api/uploads/{id}/complete          assemble + verify
 *   DELETE /api/uploads/{id}                   abort (Cancel)
 *   GET    /api/uploads/{id}/preview           inline serving
 *   GET    /api/uploads/{id}/download          attachment serving
 *
 * Auth/tenant: `credentials: 'include'` sends the HttpOnly
 * demo_session cookie on every call (fetch control calls and the
 * XHR chunk transport alike); the server derives the organization
 * from that session, so no tenant id is ever sent from the
 * client and another tenant's upload id answers 404.
 *
 * Chunk size: 256 KiB — above the backend minimum (64 KiB) and
 * well under its cap (MaxChunkBytes, 8 MiB in
 * internal/upload/upload.go; the package default is 5 MiB).
 * Small chunks are deliberate for the demo: a typical product
 * photo is several chunks, so progress, Pause/Resume, Cancel and
 * Retry are actually observable instead of finishing in one PUT.
 *
 * The package renders the pause/resume/cancel/retry controls and
 * the interrupted-session banner itself once a resumable source
 * is passed as `upload`; the session persists in localStorage,
 * so re-selecting the same file after a reload resumes from the
 * server-confirmed chunks (init re-POSTs the persisted
 * sessionId, which the backend answers with the existing
 * session instead of opening a new one).
 *
 * No deleteUrl: DELETE /api/uploads/{id} aborts an *unfinished*
 * session and 409s once completed, so removing a finished file
 * from the form only unlinks it from the record; the stored
 * object is reclaimed by the backend TTL sweep.
 */

import type { ResumableChunkedEndpoint } from 'filament-ui-react/components/forms';
import { API_BASE } from './data-api';

/** Backend chunk bounds (internal/upload Config defaults). */
export const UPLOAD_MIN_CHUNK_BYTES = 64 * 1024;
export const UPLOAD_MAX_CHUNK_BYTES = 8 * 1024 * 1024;

/** Demo chunk size: observable multi-chunk uploads, within bounds. */
export const DEMO_UPLOAD_CHUNK_SIZE = 256 * 1024;

/**
 * A persisted storage key: uploads/<32-hex upload id>/<stored
 * name>. The id shape is the server's (internal/upload validID);
 * anything else — legacy placeholder paths, traversal-shaped
 * strings — is not a servable upload and must not become a URL.
 */
const UPLOAD_KEY_RE = /^uploads\/([0-9a-f]{32})\/[^/]+$/;

/** Upload id inside a persisted storage key, or undefined. */
export function uploadIdFromKey(stored: unknown): string | undefined {
  if (typeof stored !== 'string') return undefined;
  return UPLOAD_KEY_RE.exec(stored)?.[1];
}

/**
 * Inline preview URL for a persisted storage key (re-edit forms,
 * table/infolist images). The route is auth+tenant scoped and
 * range-capable, so <img>/<video> previews of a saved upload work
 * exactly like the just-uploaded local preview. Undefined for
 * anything that is not a storage key.
 */
export function uploadedFilePreviewUrl(stored: unknown): string | undefined {
  const id = uploadIdFromKey(stored);
  return id ? `${API_BASE}/api/uploads/${id}/preview` : undefined;
}

/** Attachment download URL for a persisted storage key. */
export function uploadedFileDownloadUrl(stored: unknown): string | undefined {
  const id = uploadIdFromKey(stored);
  return id ? `${API_BASE}/api/uploads/${id}/download` : undefined;
}

/**
 * Displayable URL for a stored file value: seeded http(s) URLs
 * pass through, storage keys resolve to the preview route, and
 * everything else (legacy /images/ placeholders, empty, non-string)
 * is undefined so callers can fall back instead of rendering a
 * broken relative path.
 */
export function resolveStoredFileUrl(stored: unknown): string | undefined {
  if (typeof stored !== 'string' || !stored) return undefined;
  if (/^https?:\/\//.test(stored)) return stored;
  return uploadedFilePreviewUrl(stored);
}

/**
 * The resumable endpoint every demo file field uploads through.
 * A fresh object per render is fine: the package derives the
 * persisted upload key from the init URL + field name + file
 * fingerprint, not from object identity.
 */
export function demoResumableUpload(): ResumableChunkedEndpoint {
  const base = `${API_BASE}/api/uploads`;
  return {
    protocol: 'chunked',
    // Explicit URLs, not the derived shorthand: init is POST
    // /api/uploads itself (the derived /api/uploads/init alias
    // also exists server-side, but the canonical route is the
    // one documented in the README).
    initUrl: base,
    chunkUrl: `${base}/{uploadId}/chunks/{index}`,
    statusUrl: `${base}/{uploadId}`,
    completeUrl: `${base}/{uploadId}/complete`,
    abortUrl: `${base}/{uploadId}`,
    chunkSize: DEMO_UPLOAD_CHUNK_SIZE,
    // Whole-file SHA-256 declared at init and verified by the
    // server at complete; a mismatch is a 422 the UI can retry
    // from instead of silently storing a corrupt file.
    checksum: true,
    credentials: 'include',
    // Complete returns the upload snapshot; map it onto the
    // UploadedFileItem shape. `path` is the storage key
    // (uploads/<id>/<filename>) — that is what coerceData
    // persists on the record. `url` is the auth+tenant-scoped
    // preview route (snapshot.previewUrl, derived from the key
    // as a fallback), so the preview survives save + re-edit
    // instead of dying with the local blob URL. coerceData
    // persists `path`, never this URL.
    mapCompleteResponse: (body) => {
      const snapshot = (body ?? {}) as Record<string, unknown>;
      const path =
        typeof snapshot.key === 'string' ? snapshot.key : undefined;
      const previewUrl =
        typeof snapshot.previewUrl === 'string' && snapshot.previewUrl
          ? `${API_BASE}${snapshot.previewUrl}`
          : uploadedFilePreviewUrl(path);
      return {
        id: String(snapshot.uploadId ?? ''),
        path,
        url: previewUrl,
        name:
          typeof snapshot.filename === 'string' ? snapshot.filename : undefined,
        size: typeof snapshot.size === 'number' ? snapshot.size : undefined,
        type:
          typeof snapshot.mimeType === 'string' ? snapshot.mimeType : undefined,
      };
    },
  };
}
