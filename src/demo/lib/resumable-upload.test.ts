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
} from './resumable-upload';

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

  test('complete snapshot maps to the persisted storage key', () => {
    const mapped = demoResumableUpload().mapCompleteResponse!({
      uploadId: 'abc123',
      key: 'uploads/abc123/photo.jpg',
      filename: 'photo.jpg',
      size: 12345,
      mimeType: 'image/jpeg',
      status: 'completed',
    });
    assert.deepEqual(mapped, {
      id: 'abc123',
      path: 'uploads/abc123/photo.jpg',
      name: 'photo.jpg',
      size: 12345,
      type: 'image/jpeg',
    });
  });
});
