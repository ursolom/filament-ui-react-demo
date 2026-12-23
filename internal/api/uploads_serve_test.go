package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// completeUploadAPI uploads data in 4-byte chunks and completes
// it, returning the upload id.
func completeUploadAPI(t *testing.T, filename, mimeType, data string) string {
	t.Helper()
	body := fmt.Sprintf(
		`{"filename":%q,"size":%d,"mimeType":%q,"chunkSize":4,"checksum":%q}`,
		filename, len(data), mimeType, uploadSHA256(data))
	rec := do(http.MethodPost, "/api/uploads", body)
	if rec.Code != 201 {
		t.Fatalf("init %s: %d %s", filename, rec.Code, rec.Body)
	}
	snapshot := decode(t, rec)
	id, _ := snapshot["uploadId"].(string)
	if id == "" {
		t.Fatalf("init snapshot=%v", snapshot)
	}
	// No serving URLs before completion: there is no file yet.
	if _, ok := snapshot["previewUrl"]; ok {
		t.Fatalf("init snapshot carries previewUrl before complete: %v", snapshot)
	}
	for index, offset := 0, 0; offset < len(data); index, offset = index+1, offset+4 {
		end := offset + 4
		if end > len(data) {
			end = len(data)
		}
		if rec := putChunkAPI(t, id, index, data[offset:end]); rec.Code != 200 {
			t.Fatalf("chunk %d: %d %s", index, rec.Code, rec.Body)
		}
	}
	rec = do(http.MethodPost, "/api/uploads/"+id+"/complete", "")
	if rec.Code != 200 {
		t.Fatalf("complete %s: %d %s", filename, rec.Code, rec.Body)
	}
	completed := decode(t, rec)
	if completed["previewUrl"] != "/api/uploads/"+id+"/preview" ||
		completed["downloadUrl"] != "/api/uploads/"+id+"/download" {
		t.Fatalf("completed snapshot urls=%v", completed)
	}
	return id
}

// serveRequest issues one preview/download request with headers.
func serveRequest(method, path string, cookie *http.Cookie, headers map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, nil)
	if cookie != nil {
		r.AddCookie(cookie)
	}
	for key, value := range headers {
		r.Header.Set(key, value)
	}
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	return rec
}

// TestUploadPreviewDownloadAndRange: a completed MP4 previews
// inline with its declared type, downloads as an attachment, and
// answers byte ranges (the seeking contract) plus conditionals.
func TestUploadPreviewDownloadAndRange(t *testing.T) {
	useTestUploads(t)
	data := "0123456789abcdef" // stand-in MP4 bytes; type is declared
	id := completeUploadAPI(t, "clip.mp4", "video/mp4", data)
	cookie := login(nil)

	rec := serveRequest(http.MethodGet, "/api/uploads/"+id+"/preview", cookie, nil)
	if rec.Code != 200 || rec.Body.String() != data {
		t.Fatalf("preview: %d %q", rec.Code, rec.Body)
	}
	h := rec.Header()
	if h.Get("Content-Type") != "video/mp4" ||
		!strings.HasPrefix(h.Get("Content-Disposition"), "inline") ||
		!strings.Contains(h.Get("Content-Disposition"), "clip.mp4") ||
		h.Get("Accept-Ranges") != "bytes" ||
		h.Get("X-Content-Type-Options") != "nosniff" ||
		!strings.Contains(h.Get("Cache-Control"), "private") ||
		h.Get("ETag") != `"`+uploadSHA256(data)+`"` {
		t.Fatalf("preview headers=%v", h)
	}

	rec = serveRequest(http.MethodGet, "/api/uploads/"+id+"/download", cookie, nil)
	if rec.Code != 200 || rec.Body.String() != data ||
		!strings.HasPrefix(rec.Header().Get("Content-Disposition"), "attachment") {
		t.Fatalf("download: %d %v", rec.Code, rec.Header())
	}

	for _, tc := range []struct {
		rangeHeader string
		code        int
		body        string
		contentRng  string
	}{
		{"bytes=2-5", 206, "2345", "bytes 2-5/16"},
		{"bytes=10-", 206, "abcdef", "bytes 10-15/16"},
		{"bytes=-3", 206, "def", "bytes 13-15/16"},
		{"bytes=0-0", 206, "0", "bytes 0-0/16"},
		{"bytes=999-", 416, "", "bytes */16"},
		// Syntactically invalid range: ServeContent 416s without
		// a Content-Range (only unsatisfiable ranges carry one).
		{"bytes=5-2", 416, "", ""},
	} {
		rec := serveRequest(http.MethodGet, "/api/uploads/"+id+"/preview",
			cookie, map[string]string{"Range": tc.rangeHeader})
		if rec.Code != tc.code ||
			(tc.body != "" && rec.Body.String() != tc.body) ||
			rec.Header().Get("Content-Range") != tc.contentRng {
			t.Errorf("Range %s: %d body=%q content-range=%q, want %d %q %q",
				tc.rangeHeader, rec.Code, rec.Body,
				rec.Header().Get("Content-Range"), tc.code, tc.body, tc.contentRng)
		}
	}

	// Conditional revalidation against the checksum ETag, and HEAD.
	rec = serveRequest(http.MethodGet, "/api/uploads/"+id+"/preview", cookie,
		map[string]string{"If-None-Match": `"` + uploadSHA256(data) + `"`})
	if rec.Code != 304 || rec.Body.Len() != 0 {
		t.Fatalf("If-None-Match: %d body=%q, want 304 empty", rec.Code, rec.Body)
	}
	rec = serveRequest(http.MethodHead, "/api/uploads/"+id+"/download", cookie, nil)
	if rec.Code != 200 || rec.Body.Len() != 0 ||
		rec.Header().Get("Content-Length") != "16" {
		t.Fatalf("HEAD download: %d len=%q body=%q",
			rec.Code, rec.Header().Get("Content-Length"), rec.Body)
	}
}

// TestUploadServeScopingAndSafety: auth, tenant isolation,
// unfinished sessions, traversal-shaped ids, non-inline types on
// the preview route, and header-safe filenames.
func TestUploadServeScopingAndSafety(t *testing.T) {
	useTestUploads(t)
	id := completeUploadAPI(t, "photo.png", "image/png", "png-bytes!")
	globex := loginAs(t, "admin@globex.example.com")

	for _, path := range []string{
		"/api/uploads/" + id + "/preview",
		"/api/uploads/" + id + "/download",
	} {
		if rec := doAnon(http.MethodGet, path, ""); rec.Code != 401 {
			t.Errorf("anon GET %s = %d, want 401", path, rec.Code)
		}
		if rec := serveRequest(http.MethodGet, path, globex, nil); rec.Code != 404 ||
			!strings.Contains(rec.Body.String(), `"error":"upload not found"`) {
			t.Errorf("cross-tenant GET %s = %d %s, want 404 upload not found",
				path, rec.Code, rec.Body)
		}
		if rec := do(http.MethodPost, path, ""); rec.Code != 405 {
			t.Errorf("POST %s = %d, want 405", path, rec.Code)
		}
		if rec := do(http.MethodGet, path+"?bogus=1", ""); rec.Code != 400 {
			t.Errorf("GET %s?bogus=1 = %d, want 400", path, rec.Code)
		}
	}

	// Traversal-shaped and otherwise malformed ids never reach
	// the filesystem: same 404 as a missing upload.
	for _, path := range []string{
		"/api/uploads/..%2f..%2fetc%2fpasswd/preview",
		"/api/uploads/%2e%2e%2f%2e%2e%2fsecret/download",
		"/api/uploads/....//....//etc/preview",
		"/api/uploads/" + id + "/preview/extra",
		"/api/uploads/" + strings.Repeat("A", 32) + "/preview",
		"/api/uploads/not-an-id/preview",
	} {
		if rec := do(http.MethodGet, path, ""); rec.Code != 404 {
			t.Errorf("GET %s = %d %s, want 404", path, rec.Code, rec.Body)
		}
	}

	// Unfinished session of the caller's own tenant: 409, no bytes.
	unfinished := initUploadAPI(t, "01234567")
	if rec := do(http.MethodGet, "/api/uploads/"+unfinished+"/preview", ""); rec.Code != 409 {
		t.Errorf("preview unfinished: %d %s, want 409", rec.Code, rec.Body)
	}

	// Non-inert types are attachments even on the preview route.
	zipID := completeUploadAPI(t, "bundle.zip", "application/zip", "zip-bytes!")
	rec := do(http.MethodGet, "/api/uploads/"+zipID+"/preview", "")
	if rec.Code != 200 ||
		!strings.HasPrefix(rec.Header().Get("Content-Disposition"), "attachment") ||
		rec.Header().Get("Content-Type") != "application/zip" {
		t.Errorf("zip preview: %d %v, want attachment application/zip",
			rec.Code, rec.Header())
	}

	// A filename with quotes/spaces/non-ASCII cannot break the
	// disposition header.
	oddID := completeUploadAPI(t, `my "clip" é.mp4`, "video/mp4", "01234567")
	rec = do(http.MethodGet, "/api/uploads/"+oddID+"/download", "")
	disposition := rec.Header().Get("Content-Disposition")
	if rec.Code != 200 || !strings.HasPrefix(disposition, "attachment") ||
		strings.ContainsAny(disposition, "\r\n") {
		t.Errorf("odd filename download: %d disposition=%q", rec.Code, disposition)
	}
}
