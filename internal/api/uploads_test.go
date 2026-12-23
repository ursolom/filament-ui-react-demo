package api

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"filament-ui-react-demo/internal/upload"
)

// useTestUploads swaps the process-wide upload manager for one
// rooted in a temp dir with byte-sized limits, restoring the
// previous manager afterwards.
func useTestUploads(t *testing.T) *upload.Manager {
	t.Helper()
	manager, err := upload.New(upload.Config{
		Dir:                       t.TempDir(),
		MaxFileBytes:              1024,
		DefaultChunkBytes:         4,
		MinChunkBytes:             1,
		MaxChunkBytes:             64,
		MaxChunks:                 64,
		TTL:                       time.Hour,
		MaxActivePerTenant:        10,
		MaxReservedBytesPerTenant: 8192,
		InitPerHourPerTenant:      1000,
	})
	if err != nil {
		t.Fatalf("upload.New: %v", err)
	}
	uploadMu.Lock()
	previous := uploadManager
	uploadManager = manager
	uploadMu.Unlock()
	t.Cleanup(func() {
		uploadMu.Lock()
		uploadManager = previous
		uploadMu.Unlock()
	})
	return manager
}

func uploadSHA256(data string) string {
	sum := sha256.Sum256([]byte(data))
	return hex.EncodeToString(sum[:])
}

// initUploadAPI opens a session as the demo user and returns its id.
func initUploadAPI(t *testing.T, data string) string {
	t.Helper()
	body := fmt.Sprintf(
		`{"filename":"notes.txt","size":%d,"mimeType":"text/plain","chunkSize":4,"checksum":%q}`,
		len(data), uploadSHA256(data))
	rec := do(http.MethodPost, "/api/uploads", body)
	if rec.Code != 201 {
		t.Fatalf("init upload: %d %s", rec.Code, rec.Body)
	}
	snapshot := decode(t, rec)
	id, _ := snapshot["uploadId"].(string)
	if id == "" || snapshot["key"] != "uploads/"+id+"/notes.txt" ||
		snapshot["status"] != "uploading" || snapshot["receivedBytes"] != float64(0) {
		t.Fatalf("init snapshot=%v", snapshot)
	}
	return id
}

func putChunkAPI(t *testing.T, id string, index int, data string) *httptest.ResponseRecorder {
	t.Helper()
	return do(http.MethodPut, fmt.Sprintf("/api/uploads/%s/chunks/%d", id, index), data)
}

// TestUploadResumeAfterInterruption walks the whole protocol the
// way a client whose connection drops mid-upload would: send some
// chunks out of order, stop, ask for status to learn what is
// missing, send only the missing chunk, complete, and verify the
// assembled size/checksum/key.
func TestUploadResumeAfterInterruption(t *testing.T) {
	useTestUploads(t)
	data := "0123456789ab" // 3 chunks of 4
	id := initUploadAPI(t, data)

	if rec := putChunkAPI(t, id, 0, "0123"); rec.Code != 200 {
		t.Fatalf("chunk 0: %d %s", rec.Code, rec.Body)
	}
	// POST alias + Content-Range offset declaration.
	r := httptest.NewRequest(http.MethodPost, "/api/uploads/"+id+"/chunks/2",
		strings.NewReader("89ab"))
	r.AddCookie(login(nil))
	r.Header.Set("Content-Range", "bytes 8-11/12")
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	if rec.Code != 200 {
		t.Fatalf("chunk 2 via POST: %d %s", rec.Code, rec.Body)
	}

	// --- interruption: client reconnects and asks where it left off
	status := decode(t, do(http.MethodGet, "/api/uploads/"+id, ""))
	if status["receivedBytes"] != float64(8) || status["chunkCount"] != float64(3) {
		t.Fatalf("status after interruption=%v", status)
	}
	missing, _ := status["missingChunks"].([]any)
	if len(missing) != 1 || missing[0] != float64(1) {
		t.Fatalf("missingChunks=%v, want [1]", status["missingChunks"])
	}
	// Completing early is a 422 naming the missing chunk.
	rec = do(http.MethodPost, "/api/uploads/"+id+"/complete", "")
	if rec.Code != 422 || !strings.Contains(rec.Body.String(), `"missingChunks":[1]`) {
		t.Fatalf("early complete: %d %s", rec.Code, rec.Body)
	}

	// Send only the missing chunk, via the index/offset query form.
	rec = do(http.MethodPut, "/api/uploads/"+id+"/chunks?index=1&offset=4", "4567")
	if rec.Code != 200 {
		t.Fatalf("resume chunk 1: %d %s", rec.Code, rec.Body)
	}
	rec = do(http.MethodPost, "/api/uploads/"+id+"/complete", `{}`)
	if rec.Code != 200 {
		t.Fatalf("complete: %d %s", rec.Code, rec.Body)
	}
	completed := decode(t, rec)
	if completed["status"] != "completed" || completed["size"] != float64(len(data)) ||
		completed["receivedBytes"] != float64(len(data)) ||
		completed["checksum"] != uploadSHA256(data) ||
		completed["key"] != "uploads/"+id+"/notes.txt" {
		t.Fatalf("completed=%v", completed)
	}
	// Status after completion, idempotent complete, and the
	// conflicts for late chunks/abort.
	if rec := do(http.MethodGet, "/api/uploads/"+id, ""); rec.Code != 200 ||
		!strings.Contains(rec.Body.String(), `"status":"completed"`) {
		t.Fatalf("status completed: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodPost, "/api/uploads/"+id+"/complete", ""); rec.Code != 200 {
		t.Fatalf("second complete: %d %s", rec.Code, rec.Body)
	}
	if rec := putChunkAPI(t, id, 0, "0123"); rec.Code != 409 {
		t.Fatalf("chunk after complete: %d, want 409", rec.Code)
	}
	if rec := do(http.MethodDelete, "/api/uploads/"+id, ""); rec.Code != 409 {
		t.Fatalf("abort after complete: %d, want 409", rec.Code)
	}
}

// TestUploadCrossTenant404: every verb on another organization's
// upload id answers 404 like a missing id, and the owner's
// session is untouched.
func TestUploadCrossTenant404(t *testing.T) {
	useTestUploads(t)
	globex := loginAs(t, "admin@globex.example.com")
	id := initUploadAPI(t, "01234567")
	if rec := putChunkAPI(t, id, 0, "0123"); rec.Code != 200 {
		t.Fatalf("chunk 0: %d %s", rec.Code, rec.Body)
	}

	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/uploads/" + id, ""},
		{http.MethodPut, "/api/uploads/" + id + "/chunks/1", "4567"},
		{http.MethodPost, "/api/uploads/" + id + "/chunks/1", "4567"},
		{http.MethodPost, "/api/uploads/" + id + "/complete", ""},
		{http.MethodDelete, "/api/uploads/" + id, ""},
		{http.MethodGet, "/api/uploads/" + strings.Repeat("0", 32), ""},
	} {
		if rec := doCookie(tc.method, tc.path, tc.body, globex); rec.Code != 404 ||
			!strings.Contains(rec.Body.String(), `"error":"upload not found"`) {
			t.Errorf("globex %s %s = %d %s, want 404 upload not found",
				tc.method, tc.path, rec.Code, rec.Body)
		}
	}
	// Owner still sees exactly the one chunk it sent.
	status := decode(t, do(http.MethodGet, "/api/uploads/"+id, ""))
	if status["receivedBytes"] != float64(4) {
		t.Fatalf("owner status after cross-tenant probes=%v", status)
	}
	// And globex can run its own upload independently.
	rec := doCookie(http.MethodPost, "/api/uploads",
		`{"filename":"g.txt","size":4,"mimeType":"text/plain","chunkSize":4}`, globex)
	if rec.Code != 201 {
		t.Fatalf("globex init: %d %s", rec.Code, rec.Body)
	}
	globexID := decode(t, rec)["uploadId"].(string)
	if rec := do(http.MethodGet, "/api/uploads/"+globexID, ""); rec.Code != 404 {
		t.Fatalf("demo reading globex upload: %d, want 404", rec.Code)
	}
}

// TestUploadChecksumMismatch: a corrupted chunk fails completion
// with 422, the session stays open, and re-sending the chunk
// repairs it.
func TestUploadChecksumMismatch(t *testing.T) {
	useTestUploads(t)
	data := "abcdefgh"
	id := initUploadAPI(t, data)
	putChunkAPI(t, id, 0, "abcd")
	putChunkAPI(t, id, 1, "wxyz") // corrupted in transit

	rec := do(http.MethodPost, "/api/uploads/"+id+"/complete", "")
	if rec.Code != 422 || !strings.Contains(rec.Body.String(), "checksum mismatch") {
		t.Fatalf("complete with bad chunk: %d %s", rec.Code, rec.Body)
	}
	status := decode(t, do(http.MethodGet, "/api/uploads/"+id, ""))
	if status["status"] != "uploading" || status["receivedBytes"] != float64(8) {
		t.Fatalf("status after mismatch=%v", status)
	}
	if rec := putChunkAPI(t, id, 1, "efgh"); rec.Code != 200 {
		t.Fatalf("repair chunk: %d %s", rec.Code, rec.Body)
	}
	rec = do(http.MethodPost, "/api/uploads/"+id+"/complete",
		fmt.Sprintf(`{"checksum":%q}`, uploadSHA256(data)))
	if rec.Code != 200 {
		t.Fatalf("complete after repair: %d %s", rec.Code, rec.Body)
	}
}

// TestUploadValidationAndAuth covers the refusal shapes: 401
// unauthenticated, 400/413/415 validation, offset disagreement,
// abort-then-404 and wrong methods.
func TestUploadValidationAndAuth(t *testing.T) {
	useTestUploads(t)

	for _, tc := range []struct{ method, path, body string }{
		{http.MethodPost, "/api/uploads", `{"filename":"a.txt","size":1}`},
		{http.MethodGet, "/api/uploads/" + strings.Repeat("a", 32), ""},
		{http.MethodPut, "/api/uploads/" + strings.Repeat("a", 32) + "/chunks/0", "x"},
		{http.MethodPost, "/api/uploads/" + strings.Repeat("a", 32) + "/complete", ""},
		{http.MethodDelete, "/api/uploads/" + strings.Repeat("a", 32), ""},
	} {
		if rec := doAnon(tc.method, tc.path, tc.body); rec.Code != 401 {
			t.Errorf("anon %s %s = %d, want 401", tc.method, tc.path, rec.Code)
		}
	}

	for _, tc := range []struct {
		name, body string
		code       int
	}{
		{"traversal", `{"filename":"../../etc/passwd","size":1}`, 400},
		{"missing size", `{"filename":"a.txt"}`, 400},
		{"negative size", `{"filename":"a.txt","size":-1}`, 400},
		{"too large", `{"filename":"a.txt","size":2048}`, 413},
		{"html mime", `{"filename":"a.html","size":1,"mimeType":"text/html"}`, 415},
		{"svg mime", `{"filename":"a.svg","size":1,"mime":"image/svg+xml"}`, 415},
		{"chunk too large", `{"filename":"a.txt","size":10,"chunkSize":4096}`, 400},
		{"bad checksum", `{"filename":"a.txt","size":1,"checksum":"zz"}`, 400},
		{"invalid json", `{"filename":`, 400},
	} {
		rec := do(http.MethodPost, "/api/uploads", tc.body)
		if rec.Code != tc.code || !strings.Contains(rec.Body.String(), `"error":`) {
			t.Errorf("%s: %d %s, want %d with error body", tc.name, rec.Code, rec.Body, tc.code)
		}
	}

	id := initUploadAPI(t, "01234567")
	// Offset that disagrees with the index, wrong chunk length,
	// out-of-range index, unknown query parameter.
	if rec := do(http.MethodPut, "/api/uploads/"+id+"/chunks/1?offset=0", "4567"); rec.Code != 400 {
		t.Errorf("offset mismatch: %d, want 400", rec.Code)
	}
	if rec := putChunkAPI(t, id, 0, "012"); rec.Code != 400 {
		t.Errorf("short chunk: %d, want 400", rec.Code)
	}
	if rec := putChunkAPI(t, id, 5, "0123"); rec.Code != 400 {
		t.Errorf("index out of range: %d, want 400", rec.Code)
	}
	if rec := do(http.MethodPut, "/api/uploads/"+id+"/chunks/0?bogus=1", "0123"); rec.Code != 400 {
		t.Errorf("unknown query param: %d, want 400", rec.Code)
	}
	r := httptest.NewRequest(http.MethodPut, "/api/uploads/"+id+"/chunks/0",
		strings.NewReader("0123"))
	r.AddCookie(login(nil))
	r.Header.Set("X-Upload-Offset", "4")
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	if rec.Code != 400 {
		t.Errorf("X-Upload-Offset mismatch: %d, want 400", rec.Code)
	}

	// Wrong methods are 405, abort removes the session.
	if rec := do(http.MethodGet, "/api/uploads", ""); rec.Code != 405 {
		t.Errorf("GET /api/uploads: %d, want 405", rec.Code)
	}
	if rec := do(http.MethodPatch, "/api/uploads/"+id, ""); rec.Code != 405 {
		t.Errorf("PATCH upload: %d, want 405", rec.Code)
	}
	if rec := do(http.MethodDelete, "/api/uploads/"+id, ""); rec.Code != 200 ||
		strings.TrimSpace(rec.Body.String()) != `{"ok":true}` {
		t.Fatalf("abort: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/api/uploads/"+id, ""); rec.Code != 404 {
		t.Fatalf("status after abort: %d, want 404", rec.Code)
	}
}

// TestUploadResumeInitReturnsExistingSession: the package
// transport re-POSTs init with its persisted sessionId after an
// interruption/reload. That must answer the existing session
// (received chunks intact), not open a second empty one; a
// mismatched declaration is 409, a gone session 404 (the client
// then starts fresh), and another tenant's id is 404.
func TestUploadResumeInitReturnsExistingSession(t *testing.T) {
	useTestUploads(t)
	data := "0123456789ab"
	id := initUploadAPI(t, data)
	if rec := putChunkAPI(t, id, 0, "0123"); rec.Code != 200 {
		t.Fatalf("chunk 0: %d %s", rec.Code, rec.Body)
	}

	resume := fmt.Sprintf(
		`{"filename":"notes.txt","size":%d,"mimeType":"text/plain","chunkSize":4,"checksum":%q,"sessionId":%q}`,
		len(data), uploadSHA256(data), id)
	rec := do(http.MethodPost, "/api/uploads", resume)
	if rec.Code != 200 {
		t.Fatalf("resume-init: %d %s", rec.Code, rec.Body)
	}
	snapshot := decode(t, rec)
	if snapshot["uploadId"] != id || snapshot["receivedBytes"] != float64(4) {
		t.Fatalf("resume-init snapshot=%v, want same id with 4 received bytes", snapshot)
	}
	received, _ := snapshot["receivedChunks"].([]any)
	if len(received) != 1 || received[0] != float64(0) {
		t.Fatalf("resume-init receivedChunks=%v, want [0]", snapshot["receivedChunks"])
	}

	// Same session, wrong declared size: conflict, not a new session.
	mismatch := fmt.Sprintf(
		`{"filename":"notes.txt","size":99,"mimeType":"text/plain","chunkSize":4,"sessionId":%q}`, id)
	if rec := do(http.MethodPost, "/api/uploads", mismatch); rec.Code != 409 {
		t.Fatalf("resume-init size mismatch: %d %s, want 409", rec.Code, rec.Body)
	}
	// Gone session: 404 so the client restarts fresh.
	gone := fmt.Sprintf(
		`{"filename":"notes.txt","size":%d,"mimeType":"text/plain","chunkSize":4,"sessionId":%q}`,
		len(data), strings.Repeat("0", 32))
	if rec := do(http.MethodPost, "/api/uploads", gone); rec.Code != 404 {
		t.Fatalf("resume-init gone session: %d %s, want 404", rec.Code, rec.Body)
	}
	// Another tenant cannot resume (or probe) the session.
	globex := loginAs(t, "admin@globex.example.com")
	if rec := doCookie(http.MethodPost, "/api/uploads", resume, globex); rec.Code != 404 {
		t.Fatalf("cross-tenant resume-init: %d %s, want 404", rec.Code, rec.Body)
	}
}
