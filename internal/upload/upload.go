// Package upload implements resumable, chunked file uploads for
// the demo API.
//
// A client opens a session (Init) declaring the filename, total
// size, MIME type, chunk size and optionally the SHA-256 of the
// whole file, then sends the file as numbered chunks in any order
// (PutChunk), asks what the server already holds (Status) after an
// interruption, and finally asks the server to assemble and verify
// the file (Complete) or throws the session away (Abort).
//
// Sessions are scoped to a tenant (organization): every operation
// takes the caller's organization and a session belonging to
// another organization answers exactly like a missing one, so ids
// cannot be probed across tenants. The organization always comes
// from the authenticated user record (internal/api), never from
// the request.
//
// Storage is a local directory (Config.Dir, UPLOAD_DIR):
//
//	<dir>/sessions/<uploadId>/meta.json   session state
//	<dir>/sessions/<uploadId>/chunks/     received chunks
//	<dir>/files/<uploadId>/<filename>     assembled file (the key)
//
// Session state is persisted on every change, so an upload resumes
// across a process restart as long as the directory survives. On
// serverless hosts the directory is the instance's temp dir and
// does not survive the instance — resumability there covers client
// interruptions, not instance replacement, which is the honest
// limit of local storage; a shared object store would slot in
// behind this same session protocol.
//
// The client-supplied filename is never used as a path: names with
// separators or control characters are rejected, and the stored
// name is a sanitized basename under a server-generated id.
package upload

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

// Status values of a session.
const (
	StatusUploading = "uploading"
	StatusCompleted = "completed"
)

// Error codes. The API layer maps them to HTTP statuses; keeping
// the mapping there leaves this package transport-agnostic.
const (
	CodeInvalid          = "invalid"
	CodeTooLarge         = "too_large"
	CodeUnsupportedMIME  = "unsupported_mime"
	CodeNotFound         = "not_found"
	CodeExpired          = "expired"
	CodeConflict         = "conflict"
	CodeIncomplete       = "incomplete"
	CodeChecksumMismatch = "checksum_mismatch"
	CodeRateLimited      = "rate_limited"
	CodeQuota            = "quota"
)

// Error is a client-facing upload failure. Message is written for
// API consumers; MissingChunks is set for CodeIncomplete and
// RetryAfter for CodeRateLimited.
type Error struct {
	Code          string
	Message       string
	MissingChunks []int
	RetryAfter    time.Duration
}

func (e *Error) Error() string { return e.Message }

func fail(code, format string, args ...any) *Error {
	return &Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

// errNotFound is shared so cross-tenant and missing ids are
// indistinguishable, message included.
var errNotFound = &Error{Code: CodeNotFound, Message: "upload not found"}

// Config bounds every upload. Zero fields take the defaults in
// withDefaults; DefaultConfig layers environment overrides on top.
type Config struct {
	// Dir is the storage root (sessions/ and files/ under it).
	Dir string
	// MaxFileBytes caps one file's declared size.
	MaxFileBytes int64
	// DefaultChunkBytes is used when Init omits chunkSize;
	// Min/MaxChunkBytes bound an explicit one. The max stays
	// under common serverless request-body limits (~4.5 MB).
	DefaultChunkBytes int64
	MinChunkBytes     int64
	MaxChunkBytes     int64
	// MaxChunks caps size/chunkSize, so a tiny chunk size cannot
	// turn one file into unbounded metadata and files on disk.
	MaxChunks int
	// TTL is how long an unfinished session may idle before it
	// expires, and how long a completed file is retained.
	TTL time.Duration
	// MaxActivePerTenant caps concurrent unfinished sessions and
	// MaxReservedBytesPerTenant the sum of their declared sizes,
	// so one tenant cannot fill the disk with open sessions.
	MaxActivePerTenant        int
	MaxReservedBytesPerTenant int64
	// InitPerHourPerTenant rate-limits session creation.
	InitPerHourPerTenant int
	// AllowedMIME lists exact media types or "type/*" wildcards.
	AllowedMIME []string
	// Now is the clock; tests substitute a fake one.
	Now func() time.Time
}

// defaultAllowedMIME is deliberately a media/document list, not
// "anything": scriptable types (text/html, image/svg+xml,
// JavaScript) are absent and additionally denied outright below,
// so an allowlist wildcard can never re-admit them.
var defaultAllowedMIME = []string{
	"image/png", "image/jpeg", "image/gif", "image/webp", "image/avif",
	"application/pdf", "text/plain", "text/csv", "application/json",
	"application/zip", "application/octet-stream",
	"application/msword",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"application/vnd.ms-excel",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"application/vnd.ms-powerpoint",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation",
	"audio/*", "video/mp4", "video/webm", "video/quicktime",
}

var deniedMIME = map[string]bool{
	"text/html":              true,
	"image/svg+xml":          true,
	"text/javascript":        true,
	"application/javascript": true,
	"application/x-html":     true,
}

func (c Config) withDefaults() Config {
	if c.Dir == "" {
		c.Dir = filepath.Join(os.TempDir(), "filament-demo-uploads")
	}
	if c.MaxFileBytes <= 0 {
		c.MaxFileBytes = 100 << 20 // 100 MiB
	}
	if c.DefaultChunkBytes <= 0 {
		c.DefaultChunkBytes = 1 << 20 // 1 MiB
	}
	if c.MinChunkBytes <= 0 {
		c.MinChunkBytes = 64 << 10 // 64 KiB
	}
	if c.MaxChunkBytes <= 0 {
		c.MaxChunkBytes = 8 << 20 // 8 MiB, above package default 5 MiB
	}
	if c.MaxChunks <= 0 {
		c.MaxChunks = 4096
	}
	if c.TTL <= 0 {
		c.TTL = 24 * time.Hour
	}
	if c.MaxActivePerTenant <= 0 {
		c.MaxActivePerTenant = 10
	}
	if c.MaxReservedBytesPerTenant <= 0 {
		c.MaxReservedBytesPerTenant = 256 << 20 // 256 MiB
	}
	if c.InitPerHourPerTenant <= 0 {
		c.InitPerHourPerTenant = 120
	}
	if len(c.AllowedMIME) == 0 {
		c.AllowedMIME = defaultAllowedMIME
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	return c
}

// DefaultConfig is withDefaults plus environment overrides:
//
//	UPLOAD_DIR            storage root (default: os temp dir)
//	UPLOAD_MAX_BYTES      per-file size cap
//	UPLOAD_TTL            session lifetime, Go duration (e.g. 12h)
//	UPLOAD_ALLOWED_MIME   comma-separated media types / type/*
//
// Unparseable values fall back to the default rather than failing
// startup: a typo must not take the whole API down, and the
// fallback is the stricter built-in bound.
func DefaultConfig() Config {
	cfg := Config{
		Dir: os.Getenv("UPLOAD_DIR"),
	}
	if n, err := strconv.ParseInt(os.Getenv("UPLOAD_MAX_BYTES"), 10, 64); err == nil && n > 0 {
		cfg.MaxFileBytes = n
	}
	if d, err := time.ParseDuration(os.Getenv("UPLOAD_TTL")); err == nil && d > 0 {
		cfg.TTL = d
	}
	if raw := os.Getenv("UPLOAD_ALLOWED_MIME"); raw != "" {
		for _, entry := range strings.Split(raw, ",") {
			if entry = strings.TrimSpace(strings.ToLower(entry)); entry != "" {
				cfg.AllowedMIME = append(cfg.AllowedMIME, entry)
			}
		}
	}
	return cfg.withDefaults()
}

// InitRequest is what a client declares when opening a session.
// Size is a pointer at the API layer so "absent" can be told from
// a legitimate zero-byte file; here it is the plain value.
type InitRequest struct {
	Filename  string
	Size      int64
	MIMEType  string
	ChunkSize int64  // 0 = Config.DefaultChunkBytes
	Checksum  string // optional SHA-256 hex of the whole file
}

// Session is the persisted state of one upload. The JSON form is
// meta.json on disk; Snapshot is the client-facing view.
type Session struct {
	ID             string       `json:"uploadId"`
	Key            string       `json:"key"`
	OrganizationID string       `json:"organizationId"`
	CreatedBy      string       `json:"createdBy,omitempty"`
	Filename       string       `json:"filename"`
	MIMEType       string       `json:"mimeType"`
	Size           int64        `json:"size"`
	ChunkSize      int64        `json:"chunkSize"`
	ChunkCount     int          `json:"chunkCount"`
	Checksum       string       `json:"checksum,omitempty"`
	FinalChecksum  string       `json:"finalChecksum,omitempty"`
	Status         string       `json:"status"`
	Received       map[int]bool `json:"received"`
	CreatedAt      time.Time    `json:"createdAt"`
	UpdatedAt      time.Time    `json:"updatedAt"`
	ExpiresAt      time.Time    `json:"expiresAt"`
	CompletedAt    *time.Time   `json:"completedAt,omitempty"`

	mu sync.Mutex `json:"-"`
}

// Snapshot is the client-facing session state: enough for a client
// to resume (which chunks are missing, how many bytes landed)
// without exposing server paths or the owning tenant.
type Snapshot struct {
	UploadID       string `json:"uploadId"`
	Key            string `json:"key"`
	Filename       string `json:"filename"`
	MIMEType       string `json:"mimeType"`
	Size           int64  `json:"size"`
	ChunkSize      int64  `json:"chunkSize"`
	ChunkCount     int    `json:"chunkCount"`
	Status         string `json:"status"`
	ReceivedBytes  int64  `json:"receivedBytes"`
	ReceivedChunks []int  `json:"receivedChunks"`
	MissingChunks  []int  `json:"missingChunks"`
	Checksum       string `json:"checksum,omitempty"`
	// PreviewURL/DownloadURL are the auth+tenant-scoped serving
	// routes for the assembled file. They are only present once
	// completed — before that there is nothing to serve, and a
	// client must not swap its local preview for a 409.
	PreviewURL  string     `json:"previewUrl,omitempty"`
	DownloadURL string     `json:"downloadUrl,omitempty"`
	CreatedAt   time.Time  `json:"createdAt"`
	UpdatedAt   time.Time  `json:"updatedAt"`
	ExpiresAt   time.Time  `json:"expiresAt"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

// chunkLen is the expected byte length of chunk index: chunkSize
// for every chunk but the last, the remainder for the last.
func (s *Session) chunkLen(index int) int64 {
	if index == s.ChunkCount-1 {
		return s.Size - int64(index)*s.ChunkSize
	}
	return s.ChunkSize
}

// snapshot builds the client view. Caller holds s.mu (or the
// session is not yet shared).
func (s *Session) snapshot() Snapshot {
	received := make([]int, 0, len(s.Received))
	missing := make([]int, 0)
	var receivedBytes int64
	for i := 0; i < s.ChunkCount; i++ {
		if s.Received[i] {
			received = append(received, i)
			receivedBytes += s.chunkLen(i)
		} else if s.Status == StatusUploading {
			missing = append(missing, i)
		}
	}
	if s.Status == StatusCompleted {
		receivedBytes = s.Size
	}
	checksum := s.FinalChecksum
	if checksum == "" {
		checksum = s.Checksum
	}
	snap := Snapshot{
		UploadID: s.ID, Key: s.Key, Filename: s.Filename,
		MIMEType: s.MIMEType, Size: s.Size, ChunkSize: s.ChunkSize,
		ChunkCount: s.ChunkCount, Status: s.Status,
		ReceivedBytes: receivedBytes, ReceivedChunks: received,
		MissingChunks: missing, Checksum: checksum,
		CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
		ExpiresAt: s.ExpiresAt, CompletedAt: s.CompletedAt,
	}
	if s.Status == StatusCompleted {
		snap.PreviewURL = "/api/uploads/" + s.ID + "/preview"
		snap.DownloadURL = "/api/uploads/" + s.ID + "/download"
	}
	return snap
}

type initWindow struct {
	start time.Time
	count int
}

// Manager owns the sessions under one storage directory. Safe for
// concurrent use; each session additionally serializes its own
// operations so chunk writes for different uploads never block
// each other.
type Manager struct {
	cfg Config

	mu          sync.Mutex
	sessions    map[string]*Session
	initWindows map[string]*initWindow
}

// New prepares the storage directory and reloads any sessions a
// previous process left behind (restart resume), sweeping expired
// ones. Corrupt or partial session directories are skipped here
// and removed by CleanupExpired once past the TTL.
func New(cfg Config) (*Manager, error) {
	m := &Manager{
		cfg:         cfg.withDefaults(),
		sessions:    map[string]*Session{},
		initWindows: map[string]*initWindow{},
	}
	for _, sub := range []string{"sessions", "files"} {
		if err := os.MkdirAll(filepath.Join(m.cfg.Dir, sub), 0o700); err != nil {
			return nil, fmt.Errorf("upload storage: %w", err)
		}
	}
	entries, err := os.ReadDir(filepath.Join(m.cfg.Dir, "sessions"))
	if err != nil {
		return nil, fmt.Errorf("upload storage: %w", err)
	}
	for _, entry := range entries {
		if !entry.IsDir() || !validID(entry.Name()) {
			continue
		}
		if sess, err := m.loadMeta(entry.Name()); err == nil {
			m.sessions[sess.ID] = sess
		}
	}
	m.CleanupExpired()
	return m, nil
}

// Config returns the effective configuration (diagnostics/tests).
func (m *Manager) Config() Config { return m.cfg }

var idRE = regexp.MustCompile(`^[0-9a-f]{32}$`)

// validID gates every path built from a client-supplied id: only
// server-generated ids (32 lowercase hex chars) ever reach the
// filesystem, so "../" and friends die here.
func validID(id string) bool { return idRE.MatchString(id) }

func newID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}

func (m *Manager) sessionDir(id string) string {
	return filepath.Join(m.cfg.Dir, "sessions", id)
}

func (m *Manager) chunkPath(id string, index int) string {
	return filepath.Join(m.sessionDir(id), "chunks", fmt.Sprintf("%06d.part", index))
}

// filePath resolves a session key to its assembled-file path. The
// key is server-generated (uploads/<id>/<sanitized name>); the
// containment check is defense in depth so no future key shape
// can escape the storage root.
func (m *Manager) filePath(key string) (string, error) {
	path := filepath.Join(m.cfg.Dir, "files", filepath.FromSlash(strings.TrimPrefix(key, "uploads/")))
	rel, err := filepath.Rel(filepath.Join(m.cfg.Dir, "files"), path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fail(CodeInvalid, "invalid upload key")
	}
	return path, nil
}

func (m *Manager) loadMeta(id string) (*Session, error) {
	raw, err := os.ReadFile(filepath.Join(m.sessionDir(id), "meta.json"))
	if err != nil {
		return nil, err
	}
	var sess Session
	if err := json.Unmarshal(raw, &sess); err != nil {
		return nil, err
	}
	if sess.ID != id || sess.Received == nil {
		return nil, errors.New("upload: inconsistent session metadata")
	}
	return &sess, nil
}

// persistMeta writes meta.json atomically (temp file + rename) so
// a crash mid-write cannot leave a torn session behind. Caller
// holds sess.mu, or the session is not yet shared.
func (m *Manager) persistMeta(sess *Session) error {
	raw, err := json.Marshal(sess)
	if err != nil {
		return err
	}
	dir := m.sessionDir(sess.ID)
	tmp, err := os.CreateTemp(dir, "meta-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(raw); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), filepath.Join(dir, "meta.json"))
}

// validateFilename rejects anything that could act as a path and
// returns the name to store under: the client's basename with
// unsafe characters folded to '-', length-capped, never a dotfile.
func validateFilename(name string) (display, stored string, err error) {
	display = strings.TrimSpace(name)
	switch {
	case display == "":
		return "", "", fail(CodeInvalid, "filename is required")
	case len(display) > 255:
		return "", "", fail(CodeInvalid, "filename is too long (max 255 bytes)")
	case strings.ContainsAny(display, `/\`):
		return "", "", fail(CodeInvalid, "filename must not contain path separators")
	case display == "." || display == "..":
		return "", "", fail(CodeInvalid, "invalid filename")
	}
	for _, r := range display {
		if unicode.IsControl(r) {
			return "", "", fail(CodeInvalid, "filename must not contain control characters")
		}
	}
	var b strings.Builder
	for _, r := range display {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9',
			r == '.', r == '_', r == '-':
			b.WriteRune(r)
		default:
			b.WriteRune('-')
		}
	}
	stored = strings.Trim(b.String(), "-")
	if stored == "" || stored == "." || stored == ".." {
		stored = "file"
	}
	if strings.HasPrefix(stored, ".") {
		stored = "file" + stored
	}
	if len(stored) > 100 {
		ext := filepath.Ext(stored)
		if len(ext) > 20 {
			ext = ""
		}
		stored = stored[:100-len(ext)] + ext
	}
	return display, stored, nil
}

// normalizeMIME parses the declared media type (parameters
// stripped, lowercased) and checks it against the allowlist. An
// empty declaration means application/octet-stream.
func (m *Manager) normalizeMIME(raw string) (string, error) {
	mediaType := strings.TrimSpace(strings.ToLower(raw))
	if mediaType == "" {
		mediaType = "application/octet-stream"
	} else {
		parsed, _, err := mime.ParseMediaType(mediaType)
		if err != nil || !strings.Contains(parsed, "/") {
			return "", fail(CodeInvalid, "invalid mime type %q", raw)
		}
		mediaType = parsed
	}
	if deniedMIME[mediaType] {
		return "", fail(CodeUnsupportedMIME, "mime type %s is not allowed", mediaType)
	}
	for _, allowed := range m.cfg.AllowedMIME {
		if allowed == mediaType {
			return mediaType, nil
		}
		if strings.HasSuffix(allowed, "/*") &&
			strings.HasPrefix(mediaType, strings.TrimSuffix(allowed, "*")) {
			return mediaType, nil
		}
	}
	return "", fail(CodeUnsupportedMIME, "mime type %s is not allowed", mediaType)
}

// normalizeChecksum accepts a SHA-256 hex digest, optionally
// "sha256:"-prefixed, and returns it lowercase ("" stays "").
func normalizeChecksum(raw string) (string, error) {
	sum := strings.ToLower(strings.TrimSpace(raw))
	sum = strings.TrimPrefix(sum, "sha256:")
	if sum == "" {
		return "", nil
	}
	if len(sum) != 64 {
		return "", fail(CodeInvalid, "checksum must be a SHA-256 hex digest")
	}
	if _, err := hex.DecodeString(sum); err != nil {
		return "", fail(CodeInvalid, "checksum must be a SHA-256 hex digest")
	}
	return sum, nil
}

// Init validates the declaration, applies the per-tenant rate and
// quota caps, and opens a session. Expired sessions are swept
// first so they never count against the caps.
func (m *Manager) Init(org, userID string, req InitRequest) (Snapshot, error) {
	if org == "" {
		return Snapshot{}, errNotFound
	}
	displayName, storedName, err := validateFilename(req.Filename)
	if err != nil {
		return Snapshot{}, err
	}
	if req.Size < 0 {
		return Snapshot{}, fail(CodeInvalid, "size must not be negative")
	}
	if req.Size > m.cfg.MaxFileBytes {
		return Snapshot{}, fail(CodeTooLarge,
			"size %d exceeds the maximum upload size of %d bytes", req.Size, m.cfg.MaxFileBytes)
	}
	mediaType, err := m.normalizeMIME(req.MIMEType)
	if err != nil {
		return Snapshot{}, err
	}
	chunkSize := req.ChunkSize
	if chunkSize == 0 {
		chunkSize = m.cfg.DefaultChunkBytes
	}
	if chunkSize < m.cfg.MinChunkBytes || chunkSize > m.cfg.MaxChunkBytes {
		return Snapshot{}, fail(CodeInvalid,
			"chunkSize must be between %d and %d bytes", m.cfg.MinChunkBytes, m.cfg.MaxChunkBytes)
	}
	chunkCount := 0
	if req.Size > 0 {
		chunkCount = int((req.Size + chunkSize - 1) / chunkSize)
	}
	if chunkCount > m.cfg.MaxChunks {
		return Snapshot{}, fail(CodeInvalid,
			"file needs %d chunks (max %d); use a larger chunkSize", chunkCount, m.cfg.MaxChunks)
	}
	checksum, err := normalizeChecksum(req.Checksum)
	if err != nil {
		return Snapshot{}, err
	}

	m.CleanupExpired()

	now := m.cfg.Now()
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.reserveInitLocked(org, now); err != nil {
		return Snapshot{}, err
	}
	active, reserved := 0, int64(0)
	for _, sess := range m.sessions {
		if sess.OrganizationID != org || sess.Status != StatusUploading {
			continue
		}
		active++
		reserved += sess.Size
	}
	if active >= m.cfg.MaxActivePerTenant {
		return Snapshot{}, fail(CodeQuota,
			"too many active uploads (max %d); complete or abort one first", m.cfg.MaxActivePerTenant)
	}
	if reserved+req.Size > m.cfg.MaxReservedBytesPerTenant {
		return Snapshot{}, fail(CodeQuota,
			"active uploads already reserve %d of %d bytes for this organization",
			reserved, m.cfg.MaxReservedBytesPerTenant)
	}

	id, err := newID()
	if err != nil {
		return Snapshot{}, err
	}
	sess := &Session{
		ID: id, Key: "uploads/" + id + "/" + storedName,
		OrganizationID: org, CreatedBy: userID,
		Filename: displayName, MIMEType: mediaType,
		Size: req.Size, ChunkSize: chunkSize, ChunkCount: chunkCount,
		Checksum: checksum, Status: StatusUploading,
		Received:  map[int]bool{},
		CreatedAt: now, UpdatedAt: now, ExpiresAt: now.Add(m.cfg.TTL),
	}
	if err := os.MkdirAll(filepath.Join(m.sessionDir(id), "chunks"), 0o700); err != nil {
		return Snapshot{}, err
	}
	if err := m.persistMeta(sess); err != nil {
		os.RemoveAll(m.sessionDir(id))
		return Snapshot{}, err
	}
	m.sessions[id] = sess
	return sess.snapshot(), nil
}

// reserveInitLocked counts one Init against the tenant's hourly
// fixed window. Caller holds m.mu.
func (m *Manager) reserveInitLocked(org string, now time.Time) error {
	window, ok := m.initWindows[org]
	if !ok || !now.Before(window.start.Add(time.Hour)) {
		window = &initWindow{start: now}
		m.initWindows[org] = window
		// Bound the map: windows older than an hour are dead.
		for key, w := range m.initWindows {
			if !now.Before(w.start.Add(time.Hour)) && key != org {
				delete(m.initWindows, key)
			}
		}
	}
	if window.count >= m.cfg.InitPerHourPerTenant {
		return &Error{
			Code:       CodeRateLimited,
			Message:    "too many uploads started; try again later",
			RetryAfter: window.start.Add(time.Hour).Sub(now),
		}
	}
	window.count++
	return nil
}

// lookup resolves a session for org: unknown id, malformed id and
// another tenant's id are all errNotFound. An expired session is
// removed and reported as CodeExpired — but only to its owner;
// the tenant check runs first so expiry never leaks existence.
func (m *Manager) lookup(org, id string) (*Session, error) {
	if org == "" || !validID(id) {
		return nil, errNotFound
	}
	m.mu.Lock()
	sess, ok := m.sessions[id]
	if !ok {
		// A session another process (or a restart before New
		// scanned) left on disk: adopt it if it parses.
		if loaded, err := m.loadMeta(id); err == nil {
			sess, ok = loaded, true
			m.sessions[id] = sess
		}
	}
	m.mu.Unlock()
	if !ok || sess.OrganizationID != org {
		return nil, errNotFound
	}
	sess.mu.Lock()
	expired := !m.cfg.Now().Before(sess.ExpiresAt)
	sess.mu.Unlock()
	if expired {
		m.remove(sess)
		return nil, fail(CodeExpired, "upload session expired")
	}
	return sess, nil
}

// remove drops a session from the map and deletes its session
// directory and assembled file. Safe to call twice.
func (m *Manager) remove(sess *Session) {
	m.mu.Lock()
	if current, ok := m.sessions[sess.ID]; ok && current == sess {
		delete(m.sessions, sess.ID)
	}
	m.mu.Unlock()
	os.RemoveAll(m.sessionDir(sess.ID))
	if path, err := m.filePath(sess.Key); err == nil {
		os.RemoveAll(filepath.Dir(path))
	}
}

// Status returns the session snapshot a client resumes from.
func (m *Manager) Status(org, id string) (Snapshot, error) {
	sess, err := m.lookup(org, id)
	if err != nil {
		return Snapshot{}, err
	}
	sess.mu.Lock()
	defer sess.mu.Unlock()
	return sess.snapshot(), nil
}

// PutChunk stores one chunk. Chunks may arrive in any order and
// re-sending an index overwrites it (idempotent retry, and the
// way to repair a chunk after a checksum mismatch). The body must
// be exactly the expected length for the index; offset, when
// given, must equal index*chunkSize.
func (m *Manager) PutChunk(org, id string, index int, offset *int64, body io.Reader) (Snapshot, error) {
	sess, err := m.lookup(org, id)
	if err != nil {
		return Snapshot{}, err
	}
	sess.mu.Lock()
	if sess.Status != StatusUploading {
		sess.mu.Unlock()
		return Snapshot{}, fail(CodeConflict, "upload is already %s", sess.Status)
	}
	if index < 0 || index >= sess.ChunkCount {
		sess.mu.Unlock()
		return Snapshot{}, fail(CodeInvalid,
			"chunk index %d out of range (chunkCount %d)", index, sess.ChunkCount)
	}
	if offset != nil && *offset != int64(index)*sess.ChunkSize {
		sess.mu.Unlock()
		return Snapshot{}, fail(CodeInvalid,
			"offset %d does not match chunk index %d (expected %d)",
			*offset, index, int64(index)*sess.ChunkSize)
	}
	expected := sess.chunkLen(index)
	chunksDir := filepath.Join(m.sessionDir(id), "chunks")
	sess.mu.Unlock()

	// Stream to a temp file outside the session lock so a slow
	// client blocks only itself; the length check runs on the
	// bytes actually received, capped at expected+1 so an
	// oversized body is refused without buffering it.
	tmp, err := os.CreateTemp(chunksDir, "chunk-*.tmp")
	if err != nil {
		return Snapshot{}, errNotFound // aborted/expired mid-flight
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	written, copyErr := io.Copy(tmp, io.LimitReader(body, expected+1))
	closeErr := tmp.Close()
	if copyErr != nil {
		return Snapshot{}, fail(CodeInvalid, "could not read chunk body")
	}
	if closeErr != nil {
		return Snapshot{}, closeErr
	}
	if written != expected {
		return Snapshot{}, fail(CodeInvalid,
			"chunk %d must be exactly %d bytes, got %d", index, expected, written)
	}

	sess.mu.Lock()
	defer sess.mu.Unlock()
	// The session may have been aborted, expired or completed
	// while the body streamed in; only commit into a live one.
	m.mu.Lock()
	current, alive := m.sessions[id]
	m.mu.Unlock()
	if !alive || current != sess || sess.Status != StatusUploading {
		return Snapshot{}, errNotFound
	}
	if err := os.Rename(tmpName, m.chunkPath(id, index)); err != nil {
		return Snapshot{}, err
	}
	sess.Received[index] = true
	sess.UpdatedAt = m.cfg.Now()
	if err := m.persistMeta(sess); err != nil {
		return Snapshot{}, err
	}
	return sess.snapshot(), nil
}

// Complete assembles the chunks in order, verifies total size and
// SHA-256 (the checksum declared at Init, the one passed here, or
// both — they must agree), and moves the file to its key. A
// checksum mismatch leaves the session open so the client can
// re-send the bad chunk and complete again. Completing an already
// completed session returns the same snapshot (idempotent).
func (m *Manager) Complete(org, id, checksum string) (Snapshot, error) {
	sess, err := m.lookup(org, id)
	if err != nil {
		return Snapshot{}, err
	}
	provided, err := normalizeChecksum(checksum)
	if err != nil {
		return Snapshot{}, err
	}

	sess.mu.Lock()
	defer sess.mu.Unlock()
	if sess.Status == StatusCompleted {
		if provided != "" && provided != sess.FinalChecksum {
			return Snapshot{}, fail(CodeChecksumMismatch,
				"checksum does not match the completed file")
		}
		return sess.snapshot(), nil
	}
	if sess.Checksum != "" && provided != "" && sess.Checksum != provided {
		return Snapshot{}, fail(CodeInvalid,
			"checksum does not match the checksum declared at init")
	}
	want := sess.Checksum
	if want == "" {
		want = provided
	}
	var missing []int
	for i := 0; i < sess.ChunkCount; i++ {
		if !sess.Received[i] {
			missing = append(missing, i)
		}
	}
	if len(missing) > 0 {
		return Snapshot{}, &Error{
			Code:          CodeIncomplete,
			Message:       fmt.Sprintf("upload is incomplete: %d of %d chunks missing", len(missing), sess.ChunkCount),
			MissingChunks: missing,
		}
	}

	finalPath, err := m.filePath(sess.Key)
	if err != nil {
		return Snapshot{}, err
	}
	if err := os.MkdirAll(filepath.Dir(finalPath), 0o700); err != nil {
		return Snapshot{}, err
	}
	tmp, err := os.CreateTemp(filepath.Dir(finalPath), "assemble-*.tmp")
	if err != nil {
		return Snapshot{}, err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)

	hash := sha256.New()
	var total int64
	for i := 0; i < sess.ChunkCount; i++ {
		chunk, err := os.Open(m.chunkPath(id, i))
		if err != nil {
			tmp.Close()
			return Snapshot{}, fail(CodeIncomplete, "chunk %d is missing on disk", i)
		}
		n, copyErr := io.Copy(io.MultiWriter(tmp, hash), chunk)
		chunk.Close()
		if copyErr != nil {
			tmp.Close()
			return Snapshot{}, copyErr
		}
		total += n
	}
	if err := tmp.Close(); err != nil {
		return Snapshot{}, err
	}
	if total != sess.Size {
		return Snapshot{}, fail(CodeChecksumMismatch,
			"assembled size %d does not match declared size %d", total, sess.Size)
	}
	digest := hex.EncodeToString(hash.Sum(nil))
	if want != "" && digest != want {
		return Snapshot{}, fail(CodeChecksumMismatch,
			"checksum mismatch: assembled file does not match the declared SHA-256")
	}
	if err := os.Rename(tmpName, finalPath); err != nil {
		return Snapshot{}, err
	}

	now := m.cfg.Now()
	sess.Status = StatusCompleted
	sess.FinalChecksum = digest
	sess.CompletedAt = &now
	sess.UpdatedAt = now
	// Retention: the completed file lives for one more TTL, then
	// CleanupExpired removes it with the session.
	sess.ExpiresAt = now.Add(m.cfg.TTL)
	if err := m.persistMeta(sess); err != nil {
		return Snapshot{}, err
	}
	// Chunks are redundant once assembled; free the space. A
	// failure here is not fatal — cleanup removes the directory
	// at expiry either way.
	os.RemoveAll(filepath.Join(m.sessionDir(id), "chunks"))
	return sess.snapshot(), nil
}

// Abort discards an unfinished session and its chunks. A completed
// upload cannot be aborted (409): its file is the result the
// client already holds a key for, and retention expiry is what
// removes it.
func (m *Manager) Abort(org, id string) error {
	sess, err := m.lookup(org, id)
	if err != nil {
		return err
	}
	sess.mu.Lock()
	completed := sess.Status == StatusCompleted
	sess.mu.Unlock()
	if completed {
		return fail(CodeConflict, "upload is already completed and cannot be aborted")
	}
	m.remove(sess)
	return nil
}

// File is an opened assembled upload, ready to serve. The caller
// owns Content and must close it. Filename/MIMEType are the
// validated declarations from Init (never a client-supplied path),
// Size/ModTime describe the bytes on disk, and Checksum is the
// verified whole-file SHA-256 (a strong ETag).
type File struct {
	Filename string
	MIMEType string
	Size     int64
	ModTime  time.Time
	Checksum string
	Content  io.ReadSeekCloser
}

// Open resolves a completed upload for org and opens its assembled
// file for preview/download. Scoping is exactly lookup's: another
// tenant's id, a malformed id (path traversal included — only
// server-generated 32-hex ids ever reach the filesystem) and a
// missing id are all errNotFound, an expired one is CodeExpired,
// and an unfinished session of the caller's own tenant is
// CodeConflict (there is no assembled file yet). The on-disk path
// comes from the server-generated session key through filePath's
// containment check, never from the request.
func (m *Manager) Open(org, id string) (*File, error) {
	sess, err := m.lookup(org, id)
	if err != nil {
		return nil, err
	}
	sess.mu.Lock()
	if sess.Status != StatusCompleted {
		sess.mu.Unlock()
		return nil, fail(CodeConflict, "upload is not completed yet")
	}
	key, filename, mimeType, checksum := sess.Key, sess.Filename, sess.MIMEType, sess.FinalChecksum
	var completedAt time.Time
	if sess.CompletedAt != nil {
		completedAt = *sess.CompletedAt
	}
	sess.mu.Unlock()

	path, err := m.filePath(key)
	if err != nil {
		return nil, errNotFound
	}
	content, err := os.Open(path)
	if err != nil {
		// Retention sweep or a lost temp dir raced us: the file
		// is gone, which is a 404, not a 500.
		return nil, errNotFound
	}
	info, err := content.Stat()
	if err != nil || !info.Mode().IsRegular() {
		content.Close()
		return nil, errNotFound
	}
	modTime := info.ModTime()
	if !completedAt.IsZero() {
		modTime = completedAt
	}
	return &File{
		Filename: filename, MIMEType: mimeType, Size: info.Size(),
		ModTime: modTime, Checksum: checksum, Content: content,
	}, nil
}

// CleanupExpired removes every session past its expiry — stale
// unfinished uploads and completed files past retention — plus
// orphaned session directories whose metadata never parsed and
// whose mtime is past the TTL. It runs lazily on Init and at
// startup; CleanupLoop adds a periodic sweep for long-lived
// processes. Returns how many sessions were removed.
func (m *Manager) CleanupExpired() int {
	now := m.cfg.Now()
	m.mu.Lock()
	var expired []*Session
	for _, sess := range m.sessions {
		sess.mu.Lock()
		if !now.Before(sess.ExpiresAt) {
			expired = append(expired, sess)
		}
		sess.mu.Unlock()
	}
	m.mu.Unlock()
	for _, sess := range expired {
		m.remove(sess)
	}

	// Orphans: directories with no live session (corrupt meta, a
	// crash between mkdir and meta write). Only past-TTL ones go,
	// so a session being created right now is never swept.
	removed := len(expired)
	entries, err := os.ReadDir(filepath.Join(m.cfg.Dir, "sessions"))
	if err != nil {
		return removed
	}
	for _, entry := range entries {
		if !entry.IsDir() || !validID(entry.Name()) {
			continue
		}
		m.mu.Lock()
		_, alive := m.sessions[entry.Name()]
		m.mu.Unlock()
		if alive {
			continue
		}
		if info, err := entry.Info(); err == nil &&
			now.Sub(info.ModTime()) > m.cfg.TTL {
			if os.RemoveAll(filepath.Join(m.cfg.Dir, "sessions", entry.Name())) == nil {
				removed++
			}
		}
	}
	return removed
}

// CleanupLoop sweeps expired sessions every interval until stop is
// closed. The API layer starts one for the process-wide manager;
// lazy sweeping on Init covers hosts where goroutines do not
// outlive a request.
func (m *Manager) CleanupLoop(interval time.Duration, stop <-chan struct{}) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			m.CleanupExpired()
		case <-stop:
			return
		}
	}
}
