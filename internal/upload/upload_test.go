package upload

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// testConfig shrinks every bound so tests exercise caps with
// byte-sized files instead of megabytes.
func testConfig(t *testing.T) Config {
	t.Helper()
	return Config{
		Dir:                       t.TempDir(),
		MaxFileBytes:              1024,
		DefaultChunkBytes:         4,
		MinChunkBytes:             1,
		MaxChunkBytes:             64,
		MaxChunks:                 16,
		TTL:                       time.Hour,
		MaxActivePerTenant:        3,
		MaxReservedBytesPerTenant: 2048,
		InitPerHourPerTenant:      100,
	}
}

func newManager(t *testing.T, cfg Config) *Manager {
	t.Helper()
	manager, err := New(cfg)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return manager
}

func sha256Hex(data string) string {
	sum := sha256.Sum256([]byte(data))
	return hex.EncodeToString(sum[:])
}

func errorCode(t *testing.T, err error) string {
	t.Helper()
	var uploadErr *Error
	if !errors.As(err, &uploadErr) {
		t.Fatalf("error %v is not an upload.Error", err)
	}
	return uploadErr.Code
}

func initUpload(t *testing.T, m *Manager, org, data string) Snapshot {
	t.Helper()
	snapshot, err := m.Init(org, "user_1", InitRequest{
		Filename: "notes.txt", Size: int64(len(data)),
		MIMEType: "text/plain", ChunkSize: 4, Checksum: sha256Hex(data),
	})
	if err != nil {
		t.Fatalf("Init: %v", err)
	}
	return snapshot
}

func putChunk(t *testing.T, m *Manager, org, id string, index int, data string) Snapshot {
	t.Helper()
	snapshot, err := m.PutChunk(org, id, index, nil, strings.NewReader(data))
	if err != nil {
		t.Fatalf("PutChunk %d: %v", index, err)
	}
	return snapshot
}

func TestInitValidation(t *testing.T) {
	m := newManager(t, testConfig(t))
	for _, tc := range []struct {
		name string
		req  InitRequest
		code string
	}{
		{"traversal", InitRequest{Filename: "../../etc/passwd", Size: 1}, CodeInvalid},
		{"windows traversal", InitRequest{Filename: `..\..\secret.txt`, Size: 1}, CodeInvalid},
		{"nested path", InitRequest{Filename: "a/b.txt", Size: 1}, CodeInvalid},
		{"dotdot", InitRequest{Filename: "..", Size: 1}, CodeInvalid},
		{"empty name", InitRequest{Filename: "  ", Size: 1}, CodeInvalid},
		{"control char", InitRequest{Filename: "a\x00b.txt", Size: 1}, CodeInvalid},
		{"negative size", InitRequest{Filename: "a.txt", Size: -1}, CodeInvalid},
		{"too large", InitRequest{Filename: "a.txt", Size: 1025}, CodeTooLarge},
		{"html mime", InitRequest{Filename: "a.html", Size: 1, MIMEType: "text/html"}, CodeUnsupportedMIME},
		{"svg mime", InitRequest{Filename: "a.svg", Size: 1, MIMEType: "image/svg+xml"}, CodeUnsupportedMIME},
		{"unknown mime", InitRequest{Filename: "a.bin", Size: 1, MIMEType: "application/x-msdownload"}, CodeUnsupportedMIME},
		{"malformed mime", InitRequest{Filename: "a.txt", Size: 1, MIMEType: "not-a-mime"}, CodeInvalid},
		{"chunk too big", InitRequest{Filename: "a.txt", Size: 10, ChunkSize: 65}, CodeInvalid},
		{"too many chunks", InitRequest{Filename: "a.txt", Size: 100, ChunkSize: 4}, CodeInvalid},
		{"bad checksum", InitRequest{Filename: "a.txt", Size: 1, Checksum: "xyz"}, CodeInvalid},
		{"short checksum", InitRequest{Filename: "a.txt", Size: 1, Checksum: "abcd"}, CodeInvalid},
	} {
		if _, err := m.Init("team_1", "user_1", tc.req); err == nil || errorCode(t, err) != tc.code {
			t.Errorf("%s: err=%v, want code %s", tc.name, err, tc.code)
		}
	}

	// A name with spaces/unicode is fine; the stored key is the
	// sanitized basename under the server-generated id.
	snapshot, err := m.Init("team_1", "user_1", InitRequest{
		Filename: "my résumé (final).pdf", Size: 3, MIMEType: "application/pdf",
	})
	if err != nil {
		t.Fatalf("Init unicode name: %v", err)
	}
	if !strings.HasPrefix(snapshot.Key, "uploads/"+snapshot.UploadID+"/") ||
		strings.Contains(snapshot.Key, " ") || strings.Contains(snapshot.Key, "..") {
		t.Fatalf("unsafe key %q", snapshot.Key)
	}
	if snapshot.Filename != "my résumé (final).pdf" || snapshot.ChunkCount != 1 {
		t.Fatalf("snapshot=%+v", snapshot)
	}
	// Empty MIME defaults to octet-stream; parameters are stripped.
	snapshot, err = m.Init("team_1", "user_1", InitRequest{
		Filename: "a.txt", Size: 1, MIMEType: "Text/Plain; charset=utf-8",
	})
	if err != nil || snapshot.MIMEType != "text/plain" {
		t.Fatalf("mime normalization: %+v err=%v", snapshot, err)
	}
}

func TestChunkValidationAndOverwrite(t *testing.T) {
	m := newManager(t, testConfig(t))
	data := "0123456789" // 3 chunks of 4,4,2
	snapshot := initUpload(t, m, "team_1", data)
	id := snapshot.UploadID
	if snapshot.ChunkCount != 3 || snapshot.Status != StatusUploading {
		t.Fatalf("snapshot=%+v", snapshot)
	}

	offset := int64(4)
	if _, err := m.PutChunk("team_1", id, 0, &offset, strings.NewReader("0123")); errorCode(t, err) != CodeInvalid {
		t.Fatalf("wrong offset: %v", err)
	}
	if _, err := m.PutChunk("team_1", id, 3, nil, strings.NewReader("x")); errorCode(t, err) != CodeInvalid {
		t.Fatalf("index out of range: %v", err)
	}
	if _, err := m.PutChunk("team_1", id, 0, nil, strings.NewReader("012")); errorCode(t, err) != CodeInvalid {
		t.Fatalf("short chunk: %v", err)
	}
	if _, err := m.PutChunk("team_1", id, 0, nil, strings.NewReader("01234")); errorCode(t, err) != CodeInvalid {
		t.Fatalf("long chunk: %v", err)
	}
	if _, err := m.PutChunk("team_1", id, 2, nil, strings.NewReader("89x")); errorCode(t, err) != CodeInvalid {
		t.Fatalf("long last chunk: %v", err)
	}

	// Out of order + overwrite: received bytes count each index once.
	putChunk(t, m, "team_1", id, 2, "89")
	snapshot = putChunk(t, m, "team_1", id, 0, "XXXX")
	snapshot = putChunk(t, m, "team_1", id, 0, "0123")
	if snapshot.ReceivedBytes != 6 || len(snapshot.MissingChunks) != 1 || snapshot.MissingChunks[0] != 1 {
		t.Fatalf("snapshot=%+v", snapshot)
	}
	putChunk(t, m, "team_1", id, 1, "4567")
	snapshot, err := m.Complete("team_1", id, "")
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	if snapshot.Status != StatusCompleted || snapshot.ReceivedBytes != 10 ||
		snapshot.Checksum != sha256Hex(data) || len(snapshot.MissingChunks) != 0 {
		t.Fatalf("completed snapshot=%+v", snapshot)
	}
	path, err := m.filePath(snapshot.Key)
	if err != nil {
		t.Fatalf("filePath: %v", err)
	}
	assembled, err := os.ReadFile(path)
	if err != nil || string(assembled) != data {
		t.Fatalf("assembled=%q err=%v", assembled, err)
	}
	// Complete is idempotent; chunks and abort after completion conflict.
	if _, err := m.Complete("team_1", id, ""); err != nil {
		t.Fatalf("second Complete: %v", err)
	}
	if _, err := m.PutChunk("team_1", id, 0, nil, strings.NewReader("0123")); errorCode(t, err) != CodeConflict {
		t.Fatalf("chunk after complete: %v", err)
	}
	if err := m.Abort("team_1", id); errorCode(t, err) != CodeConflict {
		t.Fatalf("abort after complete: %v", err)
	}
}

func TestCompleteIncompleteAndChecksumMismatch(t *testing.T) {
	m := newManager(t, testConfig(t))
	data := "abcdefgh"
	snapshot := initUpload(t, m, "team_1", data)
	id := snapshot.UploadID

	putChunk(t, m, "team_1", id, 0, "abcd")
	_, err := m.Complete("team_1", id, "")
	var uploadErr *Error
	if !errors.As(err, &uploadErr) || uploadErr.Code != CodeIncomplete ||
		len(uploadErr.MissingChunks) != 1 || uploadErr.MissingChunks[0] != 1 {
		t.Fatalf("incomplete complete: %v (%+v)", err, uploadErr)
	}

	// Wrong bytes in the last chunk: checksum mismatch, session
	// stays open, overwriting the chunk repairs it.
	putChunk(t, m, "team_1", id, 1, "wxyz")
	if _, err := m.Complete("team_1", id, ""); errorCode(t, err) != CodeChecksumMismatch {
		t.Fatalf("checksum mismatch: %v", err)
	}
	if status, err := m.Status("team_1", id); err != nil || status.Status != StatusUploading {
		t.Fatalf("session after mismatch: %+v err=%v", status, err)
	}
	putChunk(t, m, "team_1", id, 1, "efgh")
	if _, err := m.Complete("team_1", id, sha256Hex("other")); errorCode(t, err) != CodeInvalid {
		t.Fatalf("complete checksum disagrees with init: %v", err)
	}
	if _, err := m.Complete("team_1", id, ""); err != nil {
		t.Fatalf("Complete after repair: %v", err)
	}
}

func TestCrossTenantAndAbort(t *testing.T) {
	m := newManager(t, testConfig(t))
	snapshot := initUpload(t, m, "team_1", "abcd")
	id := snapshot.UploadID

	for _, op := range []func() error{
		func() error { _, err := m.Status("team_2", id); return err },
		func() error { _, err := m.PutChunk("team_2", id, 0, nil, strings.NewReader("abcd")); return err },
		func() error { _, err := m.Complete("team_2", id, ""); return err },
		func() error { return m.Abort("team_2", id) },
		func() error { _, err := m.Status("team_1", strings.Repeat("0", 32)); return err },
		func() error { _, err := m.Status("team_1", "../../etc/passwd"); return err },
	} {
		if err := op(); err == nil || errorCode(t, err) != CodeNotFound {
			t.Errorf("cross-tenant/missing op: err=%v, want not_found", err)
		}
	}
	// The owner's session is untouched by the probes.
	if status, err := m.Status("team_1", id); err != nil || len(status.ReceivedChunks) != 0 {
		t.Fatalf("owner status after probes: %+v err=%v", status, err)
	}
	if err := m.Abort("team_1", id); err != nil {
		t.Fatalf("Abort: %v", err)
	}
	if _, err := m.Status("team_1", id); errorCode(t, err) != CodeNotFound {
		t.Fatalf("status after abort: %v", err)
	}
	if _, err := os.Stat(m.sessionDir(id)); !os.IsNotExist(err) {
		t.Fatalf("session dir survived abort: %v", err)
	}
}

// TestResumeAcrossRestart: session state and chunks persist on
// disk, so a fresh Manager over the same directory (a restarted
// process) reports the received chunks and can finish the upload.
func TestResumeAcrossRestart(t *testing.T) {
	cfg := testConfig(t)
	m := newManager(t, cfg)
	data := "0123456789"
	snapshot := initUpload(t, m, "team_1", data)
	putChunk(t, m, "team_1", snapshot.UploadID, 0, "0123")
	putChunk(t, m, "team_1", snapshot.UploadID, 2, "89")

	restarted := newManager(t, cfg)
	status, err := restarted.Status("team_1", snapshot.UploadID)
	if err != nil {
		t.Fatalf("Status after restart: %v", err)
	}
	if status.ReceivedBytes != 6 || len(status.MissingChunks) != 1 || status.MissingChunks[0] != 1 {
		t.Fatalf("status after restart=%+v", status)
	}
	putChunk(t, restarted, "team_1", snapshot.UploadID, 1, "4567")
	completed, err := restarted.Complete("team_1", snapshot.UploadID, "")
	if err != nil || completed.Checksum != sha256Hex(data) {
		t.Fatalf("Complete after restart: %+v err=%v", completed, err)
	}
}

func TestExpiryAndCleanup(t *testing.T) {
	cfg := testConfig(t)
	now := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
	cfg.Now = func() time.Time { return now }
	m := newManager(t, cfg)

	stale := initUpload(t, m, "team_1", "abcd")
	putChunk(t, m, "team_1", stale.UploadID, 0, "abcd")
	fresh := initUpload(t, m, "team_1", "efgh")

	now = now.Add(2 * time.Hour) // both past the 1h TTL
	// The owner touching an expired session gets CodeExpired and
	// the session is removed; another tenant still gets not_found
	// (expiry must not leak existence).
	if _, err := m.Status("team_2", fresh.UploadID); errorCode(t, err) != CodeNotFound {
		t.Fatalf("cross-tenant expired status: %v", err)
	}
	if _, err := m.Status("team_1", fresh.UploadID); errorCode(t, err) != CodeExpired {
		t.Fatalf("expired status: %v", err)
	}
	if removed := m.CleanupExpired(); removed != 1 {
		t.Fatalf("CleanupExpired removed %d, want 1 (stale)", removed)
	}
	if _, err := os.Stat(m.sessionDir(stale.UploadID)); !os.IsNotExist(err) {
		t.Fatalf("stale session dir survived cleanup: %v", err)
	}
	if _, err := m.Status("team_1", stale.UploadID); errorCode(t, err) != CodeNotFound {
		t.Fatalf("status after cleanup: %v", err)
	}

	// Completed files are retained for one TTL, then cleaned up
	// with their session.
	done := initUpload(t, m, "team_1", "wxyz")
	putChunk(t, m, "team_1", done.UploadID, 0, "wxyz")
	completed, err := m.Complete("team_1", done.UploadID, "")
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}
	path, _ := m.filePath(completed.Key)
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("completed file missing: %v", err)
	}
	now = now.Add(2 * time.Hour)
	if removed := m.CleanupExpired(); removed != 1 {
		t.Fatalf("CleanupExpired removed %d, want 1 (completed)", removed)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("completed file survived retention cleanup: %v", err)
	}
}

func TestTenantCapsAndRateLimit(t *testing.T) {
	cfg := testConfig(t)
	cfg.MaxActivePerTenant = 2
	cfg.MaxReservedBytesPerTenant = 12
	cfg.InitPerHourPerTenant = 100
	m := newManager(t, cfg)

	initUpload(t, m, "team_1", "01234567") // reserves 8 of 12
	if _, err := m.Init("team_1", "u", InitRequest{Filename: "b.txt", Size: 8}); errorCode(t, err) != CodeQuota {
		t.Fatalf("reserved-bytes cap: %v", err)
	}
	second := initUpload(t, m, "team_1", "abcd") // 2 active, 12 reserved
	if _, err := m.Init("team_1", "u", InitRequest{Filename: "c.txt", Size: 1}); errorCode(t, err) != CodeQuota {
		t.Fatalf("active-session cap: %v", err)
	}
	// Caps are per tenant: team_2 is unaffected.
	initUpload(t, m, "team_2", "01234567")
	// Aborting frees both caps.
	if err := m.Abort("team_1", second.UploadID); err != nil {
		t.Fatalf("Abort: %v", err)
	}
	initUpload(t, m, "team_1", "abcd")

	cfg = testConfig(t)
	cfg.InitPerHourPerTenant = 2
	cfg.MaxActivePerTenant = 100
	m = newManager(t, cfg)
	initUpload(t, m, "team_1", "ab")
	initUpload(t, m, "team_1", "cd")
	_, err := m.Init("team_1", "u", InitRequest{Filename: "e.txt", Size: 1})
	var uploadErr *Error
	if !errors.As(err, &uploadErr) || uploadErr.Code != CodeRateLimited || uploadErr.RetryAfter <= 0 {
		t.Fatalf("init rate limit: %v (%+v)", err, uploadErr)
	}
	initUpload(t, m, "team_2", "ab") // other tenant unaffected
}

func TestZeroByteFile(t *testing.T) {
	m := newManager(t, testConfig(t))
	snapshot, err := m.Init("team_1", "u", InitRequest{
		Filename: "empty.txt", Size: 0, MIMEType: "text/plain",
		Checksum: sha256Hex(""),
	})
	if err != nil {
		t.Fatalf("Init zero-byte: %v", err)
	}
	if snapshot.ChunkCount != 0 {
		t.Fatalf("chunkCount=%d, want 0", snapshot.ChunkCount)
	}
	completed, err := m.Complete("team_1", snapshot.UploadID, "")
	if err != nil || completed.Size != 0 || completed.Checksum != sha256Hex("") {
		t.Fatalf("Complete zero-byte: %+v err=%v", completed, err)
	}
	path, _ := m.filePath(completed.Key)
	if info, err := os.Stat(path); err != nil || info.Size() != 0 {
		t.Fatalf("zero-byte file: %v %v", info, err)
	}
	// The assembled file really is under the storage root.
	if !strings.HasPrefix(path, filepath.Join(m.cfg.Dir, "files")+string(filepath.Separator)) {
		t.Fatalf("file path %q escapes storage", path)
	}
}

// TestParallelChunks: chunks for one session arriving concurrently
// (a client uploading with several connections) all land exactly
// once in the accounting.
func TestParallelChunks(t *testing.T) {
	m := newManager(t, testConfig(t))
	data := "0123456789abcdefghijklmnopqrstuv" // 8 chunks of 4
	snapshot := initUpload(t, m, "team_1", data)

	errs := make(chan error, snapshot.ChunkCount)
	for i := 0; i < snapshot.ChunkCount; i++ {
		go func(index int) {
			chunk := data[index*4 : index*4+4]
			_, err := m.PutChunk("team_1", snapshot.UploadID, index, nil,
				strings.NewReader(chunk))
			errs <- err
		}(i)
	}
	for i := 0; i < snapshot.ChunkCount; i++ {
		if err := <-errs; err != nil {
			t.Fatalf("parallel PutChunk: %v", err)
		}
	}
	completed, err := m.Complete("team_1", snapshot.UploadID, "")
	if err != nil || completed.Checksum != sha256Hex(data) ||
		completed.ReceivedBytes != int64(len(data)) {
		t.Fatalf("Complete after parallel chunks: %+v err=%v", completed, err)
	}
}
