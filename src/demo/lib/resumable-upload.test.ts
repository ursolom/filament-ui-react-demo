/**
 * Wiring tests for the demo resumable-upload endpoint.
 * Run: bun test src/demo/lib/resumable-upload.test.ts
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  DEMO_UPLOAD_CHUNK_SIZE,
  UPLOAD_MAX_CHUNK_BYTES,
  UPLOAD_MIN_CHUNK_BYTES,
  demoResumableUpload,
  resolveStoredFileUrl,
  uploadedFileDownloadUrl,
  uploadedFilePreviewUrl,
} from './resumable-upload';
import { storedFileValue } from '../engine/form/form-data';

const UPLOAD_ID = '0123456789abcdef0123456789abcdef';

describe('demo resumable upload endpoint', () => {
  test('chunk size is within the backend bounds', () => {
    assert.ok(DEMO_UPLOAD_CHUNK_SIZE >= UPLOAD_MIN_CHUNK_BYTES);
    assert.ok(DEMO_UPLOAD_CHUNK_SIZE <= UPLOAD_MAX_CHUNK_BYTES);
    assert.equal(demoResumableUpload().chunkSize, DEMO_UPLOAD_CHUNK_SIZE);
  });

  test('points at the Go upload routes with cookie auth', () => {
    const endpoint = demoResumableUpload();
    assert.equal(endpoint.initUrl, '/api/uploads');
    assert.equal(endpoint.chunkUrl, '/api/uploads/{uploadId}/chunks/{index}');
    assert.equal(endpoint.statusUrl, '/api/uploads/{uploadId}');
    assert.equal(endpoint.completeUrl, '/api/uploads/{uploadId}/complete');
    assert.equal(endpoint.abortUrl, '/api/uploads/{uploadId}');
    // Session cookie on every call; tenant is server-derived.
    assert.equal(endpoint.credentials, 'include');
    assert.equal(endpoint.checksum, true);
    // No deleteUrl: DELETE aborts unfinished sessions only.
    assert.equal(endpoint.deleteUrl, undefined);
  });

  test('complete snapshot maps to the persisted key + preview url', () => {
    const mapped = demoResumableUpload().mapCompleteResponse!({
      uploadId: UPLOAD_ID,
      key: `uploads/${UPLOAD_ID}/photo.jpg`,
      filename: 'photo.jpg',
      size: 12345,
      mimeType: 'image/jpeg',
      status: 'completed',
      previewUrl: `/api/uploads/${UPLOAD_ID}/preview`,
      downloadUrl: `/api/uploads/${UPLOAD_ID}/download`,
    });
    assert.deepEqual(mapped, {
      id: UPLOAD_ID,
      path: `uploads/${UPLOAD_ID}/photo.jpg`,
      url: `/api/uploads/${UPLOAD_ID}/preview`,
      name: 'photo.jpg',
      size: 12345,
      type: 'image/jpeg',
    });
    // Without previewUrl in the snapshot the key still derives it.
    const derived = demoResumableUpload().mapCompleteResponse!({
      uploadId: UPLOAD_ID,
      key: `uploads/${UPLOAD_ID}/clip.mp4`,
      filename: 'clip.mp4',
      mimeType: 'video/mp4',
    });
    assert.equal((derived as { url?: string }).url, `/api/uploads/${UPLOAD_ID}/preview`);
  });

  test('stored keys resolve to preview/download, junk does not', () => {
    const key = `uploads/${UPLOAD_ID}/clip.mp4`;
    assert.equal(uploadedFilePreviewUrl(key), `/api/uploads/${UPLOAD_ID}/preview`);
    assert.equal(
      uploadedFileDownloadUrl(key),
      `/api/uploads/${UPLOAD_ID}/download`,
    );
    assert.equal(resolveStoredFileUrl(key), `/api/uploads/${UPLOAD_ID}/preview`);
    assert.equal(
      resolveStoredFileUrl('https://picsum.photos/seed/x/80/80'),
      'https://picsum.photos/seed/x/80/80',
    );
    for (const junk of [
      '',
      null,
      undefined,
      42,
      '/images/placeholder.jpg',
      'uploads/../../etc/passwd',
      'uploads/abc123/photo.jpg',
      `uploads/${UPLOAD_ID}/a/b.jpg`,
      `uploads/${UPLOAD_ID.toUpperCase()}/photo.jpg`,
    ]) {
      assert.equal(uploadedFilePreviewUrl(junk), undefined, String(junk));
      assert.equal(resolveStoredFileUrl(junk), undefined, String(junk));
    }
  });
  test('legacy bare Cloudinary public_id resolves via the Go preview route', () => {
    const publicId = `upload_${UPLOAD_ID}`;
    assert.equal(
      resolveStoredFileUrl(publicId),
      `/api/uploads/cloudinary/preview/${publicId}`,
    );
    assert.equal(resolveStoredFileUrl('upload_xyz'), undefined);
  });

  test('storedFileValue persists secure_url for Cloudinary, key for local', () => {
    // Cloudinary: path is the bare public_id — persisting it lost
    // the preview after refresh.
    assert.equal(
      storedFileValue({
        id: `upload_${UPLOAD_ID}`,
        path: `upload_${UPLOAD_ID}`,
        url: `https://res.cloudinary.com/demo/image/upload/v1/folder/upload_${UPLOAD_ID}.jpg`,
        name: 'my photo.jpg',
      } as never),
      `https://res.cloudinary.com/demo/image/upload/v1/folder/upload_${UPLOAD_ID}.jpg#name=my%20photo.jpg`,
    );
    // Local resumable: storage key.
    assert.equal(
      storedFileValue({
        id: UPLOAD_ID,
        path: `uploads/${UPLOAD_ID}/photo.jpg`,
        url: `/api/uploads/${UPLOAD_ID}/preview`,
        name: 'photo.jpg',
      } as never),
      `uploads/${UPLOAD_ID}/photo.jpg`,
    );
  });
});
