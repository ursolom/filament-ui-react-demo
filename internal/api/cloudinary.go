package api

// Cloudinary signed uploads:
//
//	POST /api/uploads/cloudinary/sign
//
// The browser uploads file bytes directly to Cloudinary; this
// endpoint only issues the signature that authorizes one upload.
// The API secret never leaves the server: it is read from the
// environment (CLOUDINARY_API_SECRET, with CLOUDINARY_CLOUD_NAME
// and CLOUDINARY_API_KEY) at request time and is never logged,
// returned, or defaulted. Without all three the endpoint answers
// 503 and uploads stay on the local resumable transport.
//
// Like every data endpoint this requires the session cookie
// (Dispatch, which also enforces the CSRF origin check), and the
// signature is scoped to the caller's tenant: the signed
// asset_folder is <base>/<organization>[/<requested subfolder>]
// (dynamic-folder mode; public_id prefixed with it) and the signed
// public_id is derived from organization + user + the client's
// uploadId, so a signature can only ever write that one asset in
// that tenant's folder, in the signed formats, for one hour.
// Re-signing the same uploadId (chunk retry after an expired
// signature, resumable session after a reload) returns the same
// asset_folder/public_id, which is what makes those retries idempotent
// (overwrite is signed on for exactly that reason; it can only
// overwrite the caller's own derived asset).
//
// Request (JSON, unknown fields rejected):
//
//	{"fileName":"photo.png","size":123456,"mimeType":"image/png",
//	 "fieldName":"image","resourceType":"image",
//	 "uploadId":"<client-generated id>",
//	 "folder":"products","tags":["products"],"type":"upload"}
//
// resourceType is image|video|raw|auto (auto resolves from the
// mime type); folder is an optional subfolder under the tenant
// folder; type is upload (default, publicly deliverable),
// private, or authenticated. The declared mime type and file
// extension must agree with an allowlist, and the signed
// allowed_formats makes Cloudinary enforce the same list on the
// actual bytes' format, so a lying declaration cannot widen it.
//
// Response:
//
//	{"cloudName":"…","apiKey":"…","timestamp":1700000000,
//	 "signature":"<sha256 hex>","resourceType":"image",
//	 "uploadUrl":"https://api.cloudinary.com/v1_1/…/image/upload",
//	 "expiresAt":"…","params":{…signed fields, verbatim…}}
//
// The client submits params + api_key + signature + file to
// uploadUrl; any added/dropped field invalidates the signature.
// Signature: SHA-256 hex of the alphabetically sorted
// name=value pairs joined with & (values' & escaped as %26),
// with the API secret appended and no separator — Cloudinary's
// documented scheme (SHA-256 is accepted alongside SHA-1).
//
// Optional env: CLOUDINARY_UPLOAD_FOLDER (base folder, default
// "filament-ui-react-demo"), CLOUDINARY_UPLOAD_PRESET (a signed
// upload preset to include), CLOUDINARY_UPLOAD_MAX_BYTES (size
// cap override). Credentials have no defaults and no other
// source.

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"filament-ui-react-demo/internal/httpx"
)

const (
	cloudinarySignBodyLimit = 16 << 10
	// Default caps: images are bounded tighter than video/raw.
	// CLOUDINARY_UPLOAD_MAX_BYTES overrides both.
	cloudinaryMaxImageBytes = 10 << 20
	cloudinaryMaxFileBytes  = 25 << 20
	// Signatures are bearer capabilities for one asset; a
	// generous per-user hourly budget still stops a compromised
	// session minting them in bulk.
	cloudinarySignPerHour = 120
)

var (
	cloudinaryFieldNameRE = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]{0,63}$`)
	cloudinaryUploadIDRE  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$`)
	cloudinarySegmentRE   = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)
	cloudinaryTagRE       = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)
	cloudinaryPresetRE    = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$`)
	cloudinaryCloudNameRE = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
)

// cloudinaryFormats is the allowlist per resource type: mime type
// -> accepted extensions. allowed_formats signed into the upload
// is the union of the extensions, so Cloudinary enforces it too.
// Scriptable types (html, js, svg) are deliberately absent.
var cloudinaryFormats = map[string]map[string][]string{
	"image": {
		"image/png":  {"png"},
		"image/jpeg": {"jpg", "jpeg"},
		"image/gif":  {"gif"},
		"image/webp": {"webp"},
		"image/avif": {"avif"},
		"image/bmp":  {"bmp"},
		"image/tiff": {"tif", "tiff"},
	},
	"video": {
		"video/mp4":       {"mp4"},
		"video/webm":      {"webm"},
		"video/quicktime": {"mov"},
		"audio/mpeg":      {"mp3"},
		"audio/wav":       {"wav"},
		"audio/x-wav":     {"wav"},
		"audio/ogg":       {"ogg"},
		"audio/mp4":       {"m4a"},
	},
	"raw": {
		"application/pdf": {"pdf"},
		"text/plain":      {"txt"},
		"text/csv":        {"csv"},
		"application/zip": {"zip"},
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document":   {"docx"},
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":         {"xlsx"},
		"application/vnd.openxmlformats-officedocument.presentationml.presentation": {"pptx"},
	},
}

type cloudinaryConfig struct {
	cloudName string
	apiKey    string
	apiSecret string
	folder    string
	preset    string
	maxBytes  int64
}

// cloudinaryConfigFromEnv reads the credentials from the
// environment only. ok is false when any credential is missing
// or malformed; the caller answers 503 without naming values.
func cloudinaryConfigFromEnv() (cloudinaryConfig, bool) {
	cfg := cloudinaryConfig{
		cloudName: strings.TrimSpace(os.Getenv("CLOUDINARY_CLOUD_NAME")),
		apiKey:    strings.TrimSpace(os.Getenv("CLOUDINARY_API_KEY")),
		// Trimmed like the other credentials: a trailing
		// newline/space from a dashboard env paste would
		// otherwise break every signature (Invalid Signature)
		// with no hint why.
		apiSecret: strings.TrimSpace(os.Getenv("CLOUDINARY_API_SECRET")),
		folder:    strings.Trim(strings.TrimSpace(os.Getenv("CLOUDINARY_UPLOAD_FOLDER")), "/"),
		preset:    strings.TrimSpace(os.Getenv("CLOUDINARY_UPLOAD_PRESET")),
	}
	if cfg.folder == "" {
		cfg.folder = "filament-ui-react-demo"
	}
	if raw := strings.TrimSpace(os.Getenv("CLOUDINARY_UPLOAD_MAX_BYTES")); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n > 0 {
			cfg.maxBytes = n
		}
	}
	if cfg.cloudName == "" || !cloudinaryCloudNameRE.MatchString(cfg.cloudName) ||
		cfg.apiKey == "" || strings.ContainsAny(cfg.apiKey, " \t\r\n") ||
		cfg.apiSecret == "" {
		return cloudinaryConfig{}, false
	}
	for _, segment := range strings.Split(cfg.folder, "/") {
		if !cloudinarySegmentRE.MatchString(segment) {
			return cloudinaryConfig{}, false
		}
	}
	if cfg.preset != "" && !cloudinaryPresetRE.MatchString(cfg.preset) {
		return cloudinaryConfig{}, false
	}
	return cfg, true
}

// cloudinarySignLimiter is a fixed-window per org+user budget.
// In-memory is enough here: it bounds abuse, it is not billing.
var cloudinarySignLimiter = struct {
	sync.Mutex
	windowStart time.Time
	counts      map[string]int
}{counts: map[string]int{}}

func cloudinarySignAllowed(key string, now time.Time) bool {
	cloudinarySignLimiter.Lock()
	defer cloudinarySignLimiter.Unlock()
	if now.Sub(cloudinarySignLimiter.windowStart) >= time.Hour {
		cloudinarySignLimiter.windowStart = now
		cloudinarySignLimiter.counts = map[string]int{}
	}
	if cloudinarySignLimiter.counts[key] >= cloudinarySignPerHour {
		return false
	}
	cloudinarySignLimiter.counts[key]++
	return true
}

type cloudinarySignRequest struct {
	FileName     string   `json:"fileName"`
	Size         *int64   `json:"size"`
	MIMEType     string   `json:"mimeType"`
	FieldName    string   `json:"fieldName"`
	ResourceType string   `json:"resourceType"`
	UploadID     string   `json:"uploadId"`
	Folder       string   `json:"folder"`
	Tags         []string `json:"tags"`
	Type         string   `json:"type"`
}

func cloudinaryBadRequest(w http.ResponseWriter, message string) {
	httpx.JSON(w, 400, map[string]string{"error": message})
}

// sanitizeCloudinarySegment maps a tenant/user identifier onto a
// folder-safe segment. Organization ids are already simple
// (team_1), but the folder must never gain a path separator or a
// traversal segment from an identifier.
func sanitizeCloudinarySegment(value string) string {
	var b strings.Builder
	for _, r := range value {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '_', r == '-':
			b.WriteRune(r)
		default:
			b.WriteByte('-')
		}
	}
	segment := strings.Trim(b.String(), "-")
	if len(segment) > 64 {
		segment = segment[:64]
	}
	return segment
}

// cloudinaryPublicID derives the asset id from tenant + user +
// uploadId: deterministic across re-signs, unguessable enough
// that another tenant cannot address it, and collision-free
// across tenants even for identical client upload ids.
func cloudinaryPublicID(org, user, uploadID string) string {
	sum := sha256.Sum256([]byte(org + "\x00" + user + "\x00" + uploadID))
	return "upload_" + hex.EncodeToString(sum[:16])
}

// signCloudinaryParams is Cloudinary's signature scheme: sorted
// name=value pairs joined with &, & inside values escaped as
// %26, secret appended with no separator, SHA-256 hex digest.
func signCloudinaryParams(params map[string]string, secret string) string {
	keys := make([]string, 0, len(params))
	for key := range params {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	pairs := make([]string, 0, len(keys))
	for _, key := range keys {
		pairs = append(pairs, key+"="+strings.ReplaceAll(params[key], "&", "%26"))
	}
	sum := sha256.Sum256([]byte(strings.Join(pairs, "&") + secret))
	return hex.EncodeToString(sum[:])
}

func cloudinaryAllowedFormats(resourceType string) string {
	seen := map[string]bool{}
	var formats []string
	for _, extensions := range cloudinaryFormats[resourceType] {
		for _, ext := range extensions {
			if !seen[ext] {
				seen[ext] = true
				formats = append(formats, ext)
			}
		}
	}
	sort.Strings(formats)
	return strings.Join(formats, ",")
}

// resolveCloudinaryResource validates the declared mime type and
// extension against the allowlist and returns the concrete
// resource type ("auto" resolves from the mime type).
func resolveCloudinaryResource(req cloudinarySignRequest) (string, error) {
	mimeType := strings.ToLower(strings.TrimSpace(req.MIMEType))
	// Strip parameters ("text/plain; charset=utf-8").
	if base, _, ok := strings.Cut(mimeType, ";"); ok {
		mimeType = strings.TrimSpace(base)
	}
	ext := strings.ToLower(strings.TrimPrefix(path.Ext(req.FileName), "."))
	if ext == "" {
		return "", fmt.Errorf("fileName must carry an extension")
	}
	resourceType := strings.ToLower(strings.TrimSpace(req.ResourceType))
	if resourceType == "" {
		resourceType = "auto"
	}
	if resourceType == "auto" {
		for candidate, byMime := range cloudinaryFormats {
			if _, ok := byMime[mimeType]; ok {
				resourceType = candidate
				break
			}
		}
		if resourceType == "auto" {
			return "", fmt.Errorf("mimeType %q is not allowed for Cloudinary uploads", mimeType)
		}
	}
	byMime, ok := cloudinaryFormats[resourceType]
	if !ok {
		return "", fmt.Errorf("resourceType must be image, video, raw or auto")
	}
	extensions, ok := byMime[mimeType]
	if !ok {
		return "", fmt.Errorf("mimeType %q is not allowed for %s uploads", mimeType, resourceType)
	}
	for _, allowed := range extensions {
		if ext == allowed {
			return resourceType, nil
		}
	}
	return "", fmt.Errorf("file extension .%s does not match mimeType %q", ext, mimeType)
}

// cloudinarySign issues one tenant-scoped signed upload. Auth
// and tenant come from Dispatch's session context, never the
// request body.
func cloudinarySign(w http.ResponseWriter, r *http.Request) {
	org, user := organizationID(r), userID(r)
	if org == "" || user == "" {
		httpx.JSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	if len(r.URL.Query()) > 0 {
		cloudinaryBadRequest(w, "unknown query parameter")
		return
	}
	if contentType := r.Header.Get("Content-Type"); contentType != "" &&
		!strings.HasPrefix(strings.ToLower(contentType), "application/json") {
		cloudinaryBadRequest(w, "content-type must be application/json")
		return
	}
	cfg, configured := cloudinaryConfigFromEnv()
	if !configured {
		httpx.JSON(w, 503, map[string]string{
			"error": "cloudinary uploads are not configured",
		})
		return
	}
	var req cloudinarySignRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, cloudinarySignBodyLimit))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		cloudinaryBadRequest(w, "invalid json")
		return
	}
	if decoder.Decode(&struct{}{}) != io.EOF {
		cloudinaryBadRequest(w, "invalid json")
		return
	}

	if req.FileName == "" || len(req.FileName) > 255 ||
		strings.ContainsAny(req.FileName, "/\\\x00") ||
		strings.ContainsFunc(req.FileName, func(r rune) bool { return r < 0x20 }) {
		cloudinaryBadRequest(w, "fileName is invalid")
		return
	}
	if req.Size == nil || *req.Size <= 0 {
		cloudinaryBadRequest(w, "size must be a positive number of bytes")
		return
	}
	if !cloudinaryFieldNameRE.MatchString(req.FieldName) {
		cloudinaryBadRequest(w, "fieldName is invalid")
		return
	}
	if !cloudinaryUploadIDRE.MatchString(req.UploadID) {
		cloudinaryBadRequest(w, "uploadId is invalid")
		return
	}
	resourceType, err := resolveCloudinaryResource(req)
	if err != nil {
		cloudinaryBadRequest(w, err.Error())
		return
	}
	maxBytes := cfg.maxBytes
	if maxBytes == 0 {
		maxBytes = cloudinaryMaxFileBytes
		if resourceType == "image" {
			maxBytes = cloudinaryMaxImageBytes
		}
	}
	if *req.Size > maxBytes {
		httpx.JSON(w, 413, map[string]string{
			"error": fmt.Sprintf("file exceeds the %d byte Cloudinary upload limit", maxBytes),
		})
		return
	}
	deliveryType := strings.ToLower(strings.TrimSpace(req.Type))
	if deliveryType == "" {
		deliveryType = "upload"
	}
	if deliveryType != "upload" && deliveryType != "private" && deliveryType != "authenticated" {
		cloudinaryBadRequest(w, "type must be upload, private or authenticated")
		return
	}
	// Requested subfolder: plain segments only, so it can never
	// escape the tenant folder it is nested under.
	subfolder := strings.Trim(strings.TrimSpace(req.Folder), "/")
	if subfolder != "" {
		segments := strings.Split(subfolder, "/")
		if len(segments) > 4 {
			cloudinaryBadRequest(w, "folder is nested too deeply")
			return
		}
		for _, segment := range segments {
			if !cloudinarySegmentRE.MatchString(segment) {
				cloudinaryBadRequest(w, "folder is invalid")
				return
			}
		}
	}
	if len(req.Tags) > 10 {
		cloudinaryBadRequest(w, "at most 10 tags are allowed")
		return
	}
	tags := []string{"filament-ui-react-demo"}
	seenTags := map[string]bool{tags[0]: true}
	for _, tag := range req.Tags {
		tag = strings.TrimSpace(tag)
		if !cloudinaryTagRE.MatchString(tag) {
			cloudinaryBadRequest(w, "tags are invalid")
			return
		}
		if !seenTags[tag] {
			seenTags[tag] = true
			tags = append(tags, tag)
		}
	}

	now := time.Now()
	if !cloudinarySignAllowed(org+"\x00"+user, now) {
		w.Header().Set("Retry-After", "3600")
		httpx.JSON(w, 429, map[string]string{
			"error": "too many Cloudinary upload signatures; retry later",
		})
		return
	}

	tenantSegment := sanitizeCloudinarySegment(org)
	if tenantSegment == "" {
		httpx.JSON(w, 500, map[string]string{"error": "upload signing failed"})
		return
	}
	folder := cfg.folder + "/" + tenantSegment
	if subfolder != "" {
		folder += "/" + subfolder
	}
	timestamp := now.Unix()
	params := map[string]string{
		"allowed_formats": cloudinaryAllowedFormats(resourceType),
		// asset_folder, not folder: new Cloudinary product
		// environments use dynamic folder mode, where folder
		// is deprecated/ignored for placement. The prefix
		// flag keeps public_id = <folder>/<public_id> like
		// fixed-folder mode did; on a legacy fixed-folder
		// account both params are ignored and the unique
		// derived public_id still lands safely.
		"asset_folder":                         folder,
		"use_asset_folder_as_public_id_prefix": "true",
		"invalidate":                           "true",
		"overwrite":                            "true",
		"public_id":                            cloudinaryPublicID(org, user, req.UploadID),
		"tags":                                 strings.Join(tags, ","),
		"timestamp":                            strconv.FormatInt(timestamp, 10),
		"type":                                 deliveryType,
		"unique_filename":                      "false",
		"use_filename":                         "false",
	}
	if cfg.preset != "" {
		params["upload_preset"] = cfg.preset
	}
	httpx.JSON(w, 200, map[string]any{
		"cloudName":    cfg.cloudName,
		"apiKey":       cfg.apiKey,
		"timestamp":    timestamp,
		"signature":    signCloudinaryParams(params, cfg.apiSecret),
		"resourceType": resourceType,
		"uploadUrl": fmt.Sprintf(
			"https://api.cloudinary.com/v1_1/%s/%s/upload",
			cfg.cloudName, resourceType,
		),
		// Cloudinary signatures stay valid for one hour.
		"expiresAt": now.Add(time.Hour).UTC().Format(time.RFC3339),
		"params":    params,
	})
}

// cloudinaryPreviewClient is the Admin API client for preview
// lookups; tests swap in a fake transport to assert exactly
// which public_ids are queried.
var cloudinaryPreviewClient = &http.Client{Timeout: 10 * time.Second}

var cloudinaryPublicIDRE = regexp.MustCompile(`^upload_[0-9a-f]{32}$`)

// cloudinaryPreview resolves a legacy stored value that is only
// the bare public_id (records saved before the demo persisted the
// secure_url) back to its delivery URL and redirects to it. The
// lookup uses the Admin API with the server-side credentials; the
// public_id is tenant-prefixed exactly as cloudinarySign issued
// it, so another tenant's id does not resolve. Auth/tenant come
// from Dispatch's session context.
func cloudinaryPreview(w http.ResponseWriter, r *http.Request, publicID string) {
	org := organizationID(r)
	if org == "" || userID(r) == "" {
		httpx.JSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	if !cloudinaryPublicIDRE.MatchString(publicID) {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	cfg, configured := cloudinaryConfigFromEnv()
	if !configured {
		httpx.JSON(w, 503, map[string]string{
			"error": "cloudinary uploads are not configured",
		})
		return
	}
	tenantSegment := sanitizeCloudinarySegment(org)
	// Tenant-prefixed candidate only. A bare public_id fallback
	// would resolve assets outside the caller's tenant folder
	// (legacy fixed-folder uploads included), so it is
	// deliberately not tried: another tenant's id must 404.
	candidate := cfg.folder + "/" + tenantSegment + "/" + publicID
	client := cloudinaryPreviewClient
	for _, resourceType := range []string{"image", "video", "raw"} {
		endpoint := fmt.Sprintf(
			"https://api.cloudinary.com/v1_1/%s/resources/%s/upload/%s",
			cfg.cloudName, resourceType, url.PathEscape(candidate),
		)
		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, endpoint, nil)
		if err != nil {
			continue
		}
		req.SetBasicAuth(cfg.apiKey, cfg.apiSecret)
		resp, err := client.Do(req)
		if err != nil {
			continue
		}
		var body struct {
			SecureURL string `json:"secure_url"`
		}
		_ = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body)
		resp.Body.Close()
		if resp.StatusCode == http.StatusOK && strings.HasPrefix(body.SecureURL, "https://") {
			http.Redirect(w, r, body.SecureURL, http.StatusFound)
			return
		}
	}
	httpx.JSON(w, 404, map[string]string{"error": "not found"})
}
