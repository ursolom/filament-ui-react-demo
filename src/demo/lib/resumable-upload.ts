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

import type {
  ResumableChunkedEndpoint,
  ResumableUploadAdapter,
} from 'filament-ui-react/components/forms';
import { createCloudinaryResumableAdapter } from 'filament-ui-react/components/forms';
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
/**
 * Legacy Cloudinary records persisted only the bare public_id
 * (upload_<32 hex>, derived server-side in cloudinary.go) with no
 * URL/mime/name, so re-edit showed a generic row. The Go API
 * resolves it back to the delivery URL (auth+tenant scoped).
 */
const CLOUDINARY_PUBLIC_ID_RE = /^upload_[0-9a-f]{32}$/;

export function cloudinaryPreviewUrl(stored: unknown): string | undefined {
  if (typeof stored !== 'string' || !CLOUDINARY_PUBLIC_ID_RE.test(stored)) {
    return undefined;
  }
  return `${API_BASE}/api/uploads/cloudinary/preview/${stored}`;
}

export function resolveStoredFileUrl(stored: unknown): string | undefined {
  if (typeof stored !== 'string' || !stored) return undefined;
  if (/^https?:\/\//.test(stored)) return stored;
  return uploadedFilePreviewUrl(stored) ?? cloudinaryPreviewUrl(stored);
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

/**
 * Cloudinary-first wrapper: tries signed Cloudinary upload;
 * when the signing endpoint answers 503 (env not configured on
 * Vercel yet) falls back to the local Go resumable endpoints.
 * Session ids are prefixed so a resumed session always returns
 * to the transport that started it. 6 MiB chunks satisfy
 * Cloudinary's >5 MB non-final chunk floor and the local cap.
 */
export function demoUpload(): ResumableUploadAdapter {
  const chunkSize = 6 * 1024 * 1024;
  const cloud = createCloudinaryResumableAdapter({
    signUrl: `${API_BASE}/api/uploads/cloudinary/sign`,
    chunkSize,
    checksum: true,
    // Session cookie must ride the signing request even when
    // the API is cross-origin (split deployment).
    credentials: 'include',
  });
  const local = demoResumableUpload();
  const base = `${API_BASE}/api/uploads`;
  const json = async (url: string, init: RequestInit) => {
    const res = await fetch(url, { credentials: 'include', ...init });
    if (!res.ok) throw new Error(`Upload request failed (${res.status})`);
    return res.status === 204 ? {} : res.json().catch(() => ({}));
  };
  const localAdapter: ResumableUploadAdapter = {
    chunkSize,
    checksum: true,
    async init(ctx) {
      const body = await json(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctx.signal,
        body: JSON.stringify({
          uploadKey: ctx.uploadKey, sessionId: ctx.persistedSession?.sessionId,
          fileName: ctx.file.name, size: ctx.file.size, type: ctx.file.type,
          lastModified: ctx.file.lastModified, fieldName: ctx.fieldName,
          chunkSize, totalChunks: ctx.totalChunks, checksum: ctx.checksum,
        }),
      });
      return { sessionId: String(body.uploadId ?? body.sessionId ?? ''),
        uploadedBytes: body.uploadedBytes, uploadedChunks: body.uploadedChunks };
    },
    async uploadChunk(ctx) {
      const body = await json(`${base}/${ctx.sessionId}/chunks/${ctx.index}`, {
        method: 'PUT', signal: ctx.signal, body: ctx.chunk,
        headers: { 'X-Upload-Key': ctx.uploadKey, 'X-Chunk-Index': String(ctx.index),
          'X-Chunk-Offset': String(ctx.offset), 'X-Chunk-Size': String(ctx.chunk.size),
          'X-Total-Chunks': String(ctx.totalChunks), 'X-Total-Size': String(ctx.totalSize),
          ...(ctx.chunkChecksum ? { 'X-Chunk-Sha256': ctx.chunkChecksum } : {}) },
      });
      ctx.onChunkProgress(ctx.chunk.size);
      // Never return the raw snapshot: its uploadId would
      // overwrite the wrapper's prefixed session id in the
      // controller, routing later chunks to Cloudinary.
      return { uploadedBytes: body.uploadedBytes, uploadedChunks: body.uploadedChunks };
    },
    async status(ctx) {
      const body = await json(`${base}/${ctx.sessionId}`, { signal: ctx.signal });
      return { uploadedBytes: body.uploadedBytes, uploadedChunks: body.uploadedChunks };
    },
    async complete(ctx) {
      const body = await json(`${base}/${ctx.sessionId}/complete`, {
        method: 'POST', signal: ctx.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadKey: ctx.uploadKey, uploadId: ctx.sessionId,
          fileName: ctx.file.name, size: ctx.file.size, type: ctx.file.type, checksum: ctx.checksum }),
      });
      return local.mapCompleteResponse?.(body);
    },
    async abort(ctx) {
      await fetch(`${base}/${ctx.sessionId}`, { method: 'DELETE', credentials: 'include', signal: ctx.signal }).catch(() => undefined);
    },
  };
  const pick = (sessionId: string) =>
    sessionId.startsWith('local:') ? localAdapter : cloud;
  const strip = (sessionId: string) => sessionId.replace(/^(cloudinary|local):/, '');
  return {
    chunkSize, checksum: true,
    async init(ctx) {
      const persisted = ctx.persistedSession?.sessionId;
      if (persisted) {
        const adapter = pick(persisted);
        const state = await adapter.init({ ...ctx, persistedSession: { ...ctx.persistedSession!, sessionId: strip(persisted) } });
        const id = typeof state === 'string' ? state : state.sessionId ?? strip(persisted);
        return { ...(typeof state === 'object' ? state : {}), sessionId: `${persisted.startsWith('local:') ? 'local' : 'cloudinary'}:${id}` };
      }
      try {
        const state = await cloud.init(ctx);
        const id = typeof state === 'string' ? state : state.sessionId ?? '';
        return { ...(typeof state === 'object' ? state : {}), sessionId: `cloudinary:${id}` };
      } catch (error) {
        // AdapterHttpError carries the status separately; its
        // message is the server's error text, not "503".
        const status = (error as { status?: unknown })?.status;
        const unconfigured =
          status === 503 ||
          /not configured/i.test(String(error));
        if (!unconfigured) throw error;
        const state = await localAdapter.init(ctx);
        const id = typeof state === 'string' ? state : state.sessionId ?? '';
        return { ...(typeof state === 'object' ? state : {}), sessionId: `local:${id}` };
      }
    },
    uploadChunk: (ctx) => pick(ctx.sessionId).uploadChunk({ ...ctx, sessionId: strip(ctx.sessionId) }),
    status: (ctx) => pick(ctx.sessionId).status?.({ ...ctx, sessionId: strip(ctx.sessionId) }) ?? Promise.resolve({}),
    complete: async (ctx) => pick(ctx.sessionId).complete?.({ ...ctx, sessionId: strip(ctx.sessionId) }),
    abort: (ctx) => pick(ctx.sessionId).abort?.({ ...ctx, sessionId: strip(ctx.sessionId) }),
  };
}
