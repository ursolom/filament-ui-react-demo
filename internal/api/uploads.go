package api

// Resumable chunked uploads (see internal/upload for the session
// protocol and storage):
//
//	POST   /api/uploads                              init a session
//	PUT    /api/uploads/{id}/chunks/{index}          send one chunk
//	POST   /api/uploads/{id}/chunks/{index}          same (POST alias)
//	PUT    /api/uploads/{id}/chunks?index=&offset=  index/offset form
//	GET    /api/uploads/{id}                         status / resume point
//	POST   /api/uploads/{id}/complete                assemble + verify
//	DELETE /api/uploads/{id}                         abort
//
// Like every data endpoint these require the session cookie
// (Dispatch), and sessions are scoped to the caller's
// organization: another tenant's upload id is a 404 exactly like a
// missing one. Errors are the API-wide {"error": "..."} shape.

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"filament-ui-react-demo/internal/httpx"
	"filament-ui-react-demo/internal/upload"
)

// uploadInitBodyLimit caps init/complete JSON: a filename and a
// few numbers never need more.
const uploadInitBodyLimit = 16 << 10

var (
	uploadMu      sync.Mutex
	uploadManager *upload.Manager
)

// uploads returns the process-wide upload manager, created lazily
// on first use from the environment (UPLOAD_DIR and friends) so
// merely importing the API never touches the filesystem. A
// periodic cleanup sweep runs alongside the lazy expiry checks
// inside the manager.
func uploads() (*upload.Manager, error) {
	uploadMu.Lock()
	defer uploadMu.Unlock()
	if uploadManager != nil {
		return uploadManager, nil
	}
	manager, err := upload.New(upload.DefaultConfig())
	if err != nil {
		return nil, err
	}
	go manager.CleanupLoop(15*time.Minute, make(chan struct{}))
	uploadManager = manager
	return manager, nil
}

// writeUploadError maps upload.Error codes to HTTP statuses,
// keeping the {"error": ...} body every endpoint uses. Unknown
// errors are a generic 500 — internals never leak to clients.
func writeUploadError(w http.ResponseWriter, err error) {
	var uploadErr *upload.Error
	if !errors.As(err, &uploadErr) {
		httpx.JSON(w, 500, map[string]string{"error": "upload failed"})
		return
	}
	status := map[string]int{
		upload.CodeInvalid:          400,
		upload.CodeTooLarge:         413,
		upload.CodeUnsupportedMIME:  415,
		upload.CodeNotFound:         404,
		upload.CodeExpired:          410,
		upload.CodeConflict:         409,
		upload.CodeIncomplete:       422,
		upload.CodeChecksumMismatch: 422,
		upload.CodeRateLimited:      429,
		upload.CodeQuota:            429,
	}[uploadErr.Code]
	if status == 0 {
		status = 500
	}
	if uploadErr.RetryAfter > 0 {
		seconds := int(uploadErr.RetryAfter.Seconds())
		if uploadErr.RetryAfter > time.Duration(seconds)*time.Second {
			seconds++
		}
		if seconds < 1 {
			seconds = 1
		}
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
	}
	body := map[string]any{"error": uploadErr.Message}
	if len(uploadErr.MissingChunks) > 0 {
		body["missingChunks"] = uploadErr.MissingChunks
	}
	httpx.JSON(w, status, body)
}

func uploadManagerOr500(w http.ResponseWriter) (*upload.Manager, bool) {
	manager, err := uploads()
	if err != nil {
		httpx.JSON(w, 500, map[string]string{"error": "upload storage unavailable"})
		return nil, false
	}
	return manager, true
}

// uploadInit opens a session:
//
//	{"filename":"photo.png","size":123456,"mimeType":"image/png",
//	 "chunkSize":262144,"checksum":"<sha256 hex, optional>"}
//
// "mime" and "contentType" are accepted aliases for mimeType.
// size is required (0 is a valid empty file); chunkSize defaults
// to 1 MiB. The 201 snapshot carries uploadId, the storage key,
// chunkCount and expiresAt.
//
// Resume-init: a client that persisted its session (the package
// transport does, in localStorage) re-POSTs init with that
// sessionId after an interruption/reload. That must return the
// existing session — received/missing chunks included — instead
// of opening a second empty one and orphaning the first. The
// lookup is tenant-scoped like every other operation, a
// declaration that disagrees with the session is a 409, and a
// gone/expired session answers 404/410 so the client starts a
// fresh session rather than failing.
func uploadInit(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Filename    string `json:"filename"`
		Size        *int64 `json:"size"`
		MIMEType    string `json:"mimeType"`
		MIME        string `json:"mime"`
		ContentType string `json:"contentType"`
		ChunkSize   int64  `json:"chunkSize"`
		Checksum    string `json:"checksum"`
		SessionID   string `json:"sessionId"`
		UploadID    string `json:"uploadId"`
	}
	if err := httpx.DecodeLimit(r, &body, uploadInitBodyLimit); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	if body.Size == nil {
		httpx.JSON(w, 400, map[string]string{"error": "size is required"})
		return
	}
	mediaType := body.MIMEType
	if mediaType == "" {
		mediaType = body.MIME
	}
	if mediaType == "" {
		mediaType = body.ContentType
	}
	manager, ok := uploadManagerOr500(w)
	if !ok {
		return
	}
	if resumeID := body.SessionID; resumeID != "" || body.UploadID != "" {
		if resumeID == "" {
			resumeID = body.UploadID
		}
		snapshot, err := manager.Status(organizationID(r), resumeID)
		if err != nil {
			writeUploadError(w, err)
			return
		}
		if snapshot.Size != *body.Size ||
			(body.ChunkSize != 0 && snapshot.ChunkSize != body.ChunkSize) ||
			(body.Checksum != "" && snapshot.Checksum != "" &&
				!strings.EqualFold(snapshot.Checksum, body.Checksum)) {
			httpx.JSON(w, 409, map[string]string{
				"error": "sessionId does not match the declared file",
			})
			return
		}
		httpx.JSON(w, 200, snapshot)
		return
	}
	snapshot, err := manager.Init(organizationID(r), userID(r), upload.InitRequest{
		Filename:  body.Filename,
		Size:      *body.Size,
		MIMEType:  mediaType,
		ChunkSize: body.ChunkSize,
		Checksum:  body.Checksum,
	})
	if err != nil {
		writeUploadError(w, err)
		return
	}
	httpx.JSON(w, 201, snapshot)
}

// uploadChunk stores one raw chunk body. The index comes from the
// path (/chunks/{index}) or ?index=; the offset may be declared
// via ?offset=, the X-Upload-Offset header, or a Content-Range
// header ("bytes <start>-<end>/<total>") and must agree with the
// index. Re-sending an index overwrites it.
func uploadChunk(w http.ResponseWriter, r *http.Request, id, indexSegment string) {
	params := r.URL.Query()
	for key := range params {
		if key != "index" && key != "offset" {
			httpx.JSON(w, 400, map[string]string{"error": "unknown query parameter " + key})
			return
		}
	}
	rawIndex := indexSegment
	if rawIndex == "" {
		rawIndex = params.Get("index")
	}
	index, err := strconv.Atoi(rawIndex)
	if err != nil || index < 0 {
		httpx.JSON(w, 400, map[string]string{"error": "chunk index must be a non-negative integer"})
		return
	}
	if indexSegment != "" && params.Get("index") != "" && params.Get("index") != indexSegment {
		httpx.JSON(w, 400, map[string]string{"error": "chunk index in path and query disagree"})
		return
	}
	offset, ok := chunkOffset(w, r)
	if !ok {
		return
	}
	manager, ok := uploadManagerOr500(w)
	if !ok {
		return
	}
	snapshot, err := manager.PutChunk(organizationID(r), id, index, offset, r.Body)
	if err != nil {
		writeUploadError(w, err)
		return
	}
	httpx.JSON(w, 200, snapshot)
}

// chunkOffset reads the declared byte offset from ?offset=,
// X-Upload-Offset or Content-Range. Absent is fine (the index
// alone determines the offset); present-but-malformed or
// self-contradictory is a 400. Agreement with the index itself is
// checked in the manager, which knows the chunk size.
func chunkOffset(w http.ResponseWriter, r *http.Request) (*int64, bool) {
	var declared []int64
	if raw := r.URL.Query().Get("offset"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n < 0 {
			httpx.JSON(w, 400, map[string]string{"error": "offset must be a non-negative integer"})
			return nil, false
		}
		declared = append(declared, n)
	}
	if raw := r.Header.Get("X-Upload-Offset"); raw != "" {
		n, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
		if err != nil || n < 0 {
			httpx.JSON(w, 400, map[string]string{"error": "X-Upload-Offset must be a non-negative integer"})
			return nil, false
		}
		declared = append(declared, n)
	}
	if raw := r.Header.Get("Content-Range"); raw != "" {
		start, err := parseContentRangeStart(raw)
		if err != nil {
			httpx.JSON(w, 400, map[string]string{"error": err.Error()})
			return nil, false
		}
		declared = append(declared, start)
	}
	if len(declared) == 0 {
		return nil, true
	}
	for _, n := range declared[1:] {
		if n != declared[0] {
			httpx.JSON(w, 400, map[string]string{"error": "declared chunk offsets disagree"})
			return nil, false
		}
	}
	return &declared[0], true
}

// parseContentRangeStart extracts <start> from
// "bytes <start>-<end>/<total|*>".
func parseContentRangeStart(raw string) (int64, error) {
	rest, ok := strings.CutPrefix(strings.TrimSpace(raw), "bytes ")
	if !ok {
		return 0, fmt.Errorf("invalid Content-Range header")
	}
	rangePart, _, ok := strings.Cut(rest, "/")
	if !ok {
		return 0, fmt.Errorf("invalid Content-Range header")
	}
	startPart, endPart, ok := strings.Cut(rangePart, "-")
	if !ok {
		return 0, fmt.Errorf("invalid Content-Range header")
	}
	start, errStart := strconv.ParseInt(strings.TrimSpace(startPart), 10, 64)
	end, errEnd := strconv.ParseInt(strings.TrimSpace(endPart), 10, 64)
	if errStart != nil || errEnd != nil || start < 0 || end < start {
		return 0, fmt.Errorf("invalid Content-Range header")
	}
	return start, nil
}

// uploadStatus is the resume point: receivedBytes plus the exact
// received/missing chunk indexes.
func uploadStatus(w http.ResponseWriter, r *http.Request, id string) {
	manager, ok := uploadManagerOr500(w)
	if !ok {
		return
	}
	snapshot, err := manager.Status(organizationID(r), id)
	if err != nil {
		writeUploadError(w, err)
		return
	}
	httpx.JSON(w, 200, snapshot)
}

// uploadComplete assembles and verifies the file. The body is
// optional: {} or {"checksum":"<sha256 hex>"} when the digest was
// not declared at init. Missing chunks and checksum mismatches
// are 422 and leave the session open for repair.
func uploadComplete(w http.ResponseWriter, r *http.Request, id string) {
	var body struct {
		Checksum string `json:"checksum"`
	}
	if r.ContentLength != 0 {
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, uploadInitBodyLimit))
		if err := decoder.Decode(&body); err != nil {
			httpx.JSON(w, 400, map[string]string{"error": "invalid json"})
			return
		}
	}
	manager, ok := uploadManagerOr500(w)
	if !ok {
		return
	}
	snapshot, err := manager.Complete(organizationID(r), id, body.Checksum)
	if err != nil {
		writeUploadError(w, err)
		return
	}
	httpx.JSON(w, 200, snapshot)
}

// uploadAbort discards an unfinished session and its chunks.
func uploadAbort(w http.ResponseWriter, r *http.Request, id string) {
	manager, ok := uploadManagerOr500(w)
	if !ok {
		return
	}
	if err := manager.Abort(organizationID(r), id); err != nil {
		writeUploadError(w, err)
		return
	}
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}
