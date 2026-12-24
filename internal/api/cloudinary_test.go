package api

// Cloudinary signing endpoint tests. Credentials are fake env
// values set per test; no real Cloudinary call is made — the
// endpoint only signs, and the signature is verified by
// recomputing Cloudinary's documented scheme locally.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"testing"
)

const cloudinarySignPath = "/api/uploads/cloudinary/sign"

// useFakeCloudinaryEnv installs obviously-fake credentials. The
// secret value is a test fixture, never a real credential.
func useFakeCloudinaryEnv(t *testing.T) {
	t.Helper()
	t.Setenv("CLOUDINARY_CLOUD_NAME", "demo-cloud")
	t.Setenv("CLOUDINARY_API_KEY", "123456789012345")
	t.Setenv("CLOUDINARY_API_SECRET", "fake-test-secret-not-real")
	t.Setenv("CLOUDINARY_UPLOAD_FOLDER", "")
	t.Setenv("CLOUDINARY_UPLOAD_PRESET", "")
	t.Setenv("CLOUDINARY_UPLOAD_MAX_BYTES", "")
}

func cloudinarySignBody(overrides string) string {
	base := `"fileName":"photo.png","size":1234,"mimeType":"image/png",` +
		`"fieldName":"image","resourceType":"image",` +
		`"uploadId":"11111111-2222-3333-4444-555555555555","folder":"products","tags":["products"]`
	if overrides != "" {
		base = overrides
	}
	return "{" + base + "}"
}

// recomputeSignature independently rebuilds Cloudinary's scheme
// from the returned params: sorted name=value pairs joined with
// &, secret appended, SHA-256 hex.
func recomputeSignature(t *testing.T, body map[string]any, secret string) string {
	t.Helper()
	params, ok := body["params"].(map[string]any)
	if !ok {
		t.Fatalf("params missing in %v", body)
	}
	keys := make([]string, 0, len(params))
	for key := range params {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	pairs := make([]string, 0, len(keys))
	for _, key := range keys {
		pairs = append(pairs, fmt.Sprintf("%s=%s", key, params[key]))
	}
	sum := sha256.Sum256([]byte(strings.Join(pairs, "&") + secret))
	return hex.EncodeToString(sum[:])
}

func TestCloudinarySignIssuesTenantScopedSignature(t *testing.T) {
	useFakeCloudinaryEnv(t)
	rec := do(http.MethodPost, cloudinarySignPath, cloudinarySignBody(""))
	if rec.Code != 200 {
		t.Fatalf("sign: %d %s", rec.Code, rec.Body)
	}
	body := decode(t, rec)
	if body["cloudName"] != "demo-cloud" || body["apiKey"] != "123456789012345" ||
		body["resourceType"] != "image" ||
		body["uploadUrl"] != "https://api.cloudinary.com/v1_1/demo-cloud/image/upload" {
		t.Fatalf("sign body=%v", body)
	}
	if strings.Contains(rec.Body.String(), "fake-test-secret-not-real") {
		t.Fatal("response leaked the API secret")
	}
	params := body["params"].(map[string]any)
	// Tenant-scoped asset_folder: base/<org>/<requested subfolder>
	// (dynamic-folder mode), prefixed into the public_id.
	if params["asset_folder"] != "filament-ui-react-demo/team_1/products" {
		t.Fatalf("folder=%v", params["asset_folder"])
	}
	if params["type"] != "upload" || params["overwrite"] != "true" ||
		!strings.Contains(params["allowed_formats"].(string), "png") ||
		strings.Contains(params["allowed_formats"].(string), "svg") {
		t.Fatalf("params=%v", params)
	}
	publicID, _ := params["public_id"].(string)
	if !strings.HasPrefix(publicID, "upload_") || len(publicID) != len("upload_")+32 {
		t.Fatalf("public_id=%q", publicID)
	}
	if body["signature"] != recomputeSignature(t, body, "fake-test-secret-not-real") {
		t.Fatal("signature does not match recomputed Cloudinary scheme")
	}
	if params["timestamp"] != fmt.Sprintf("%v", int64(body["timestamp"].(float64))) {
		t.Fatalf("timestamp param %v != top-level %v", params["timestamp"], body["timestamp"])
	}

	// Re-signing the same uploadId (retry / resume) is
	// deterministic: same folder and public_id.
	rec = do(http.MethodPost, cloudinarySignPath, cloudinarySignBody(""))
	again := decode(t, rec)
	if again["params"].(map[string]any)["public_id"] != publicID {
		t.Fatal("re-sign returned a different public_id")
	}

	// Another tenant gets its own folder and a different
	// public_id for the identical client uploadId.
	globex := loginAs(t, "admin@globex.example.com")
	rec = doCookie(http.MethodPost, cloudinarySignPath, cloudinarySignBody(""), globex)
	if rec.Code != 200 {
		t.Fatalf("globex sign: %d %s", rec.Code, rec.Body)
	}
	other := decode(t, rec)["params"].(map[string]any)
	if other["asset_folder"] != "filament-ui-react-demo/team_2/products" ||
		other["public_id"] == publicID {
		t.Fatalf("cross-tenant params=%v", other)
	}
}

func TestCloudinarySignUnconfiguredAndAuth(t *testing.T) {
	t.Setenv("CLOUDINARY_CLOUD_NAME", "")
	t.Setenv("CLOUDINARY_API_KEY", "")
	t.Setenv("CLOUDINARY_API_SECRET", "")
	if rec := do(http.MethodPost, cloudinarySignPath, cloudinarySignBody("")); rec.Code != 503 {
		t.Fatalf("unconfigured: %d %s", rec.Code, rec.Body)
	}
	useFakeCloudinaryEnv(t)
	if rec := doAnon(http.MethodPost, cloudinarySignPath, cloudinarySignBody("")); rec.Code != 401 {
		t.Fatalf("anonymous: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, cloudinarySignPath, ""); rec.Code != 405 {
		t.Fatalf("GET: %d %s", rec.Code, rec.Body)
	}
}

func TestCloudinarySignValidation(t *testing.T) {
	useFakeCloudinaryEnv(t)
	cases := []struct {
		name string
		body string
		code int
	}{
		{"unknown field (preset injection)", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678","upload_preset":"evil"`), 400},
		{"traversal folder", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678","folder":"../team_2"`), 400},
		{"absolute folder", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678","folder":"/etc"`), 200}, // trimmed to subfolder "etc" under tenant
		{"scriptable mime", cloudinarySignBody(
			`"fileName":"x.html","size":1,"mimeType":"text/html","fieldName":"file","resourceType":"raw","uploadId":"upload-12345678"`), 400},
		{"svg rejected", cloudinarySignBody(
			`"fileName":"x.svg","size":1,"mimeType":"image/svg+xml","fieldName":"image","resourceType":"image","uploadId":"upload-12345678"`), 400},
		{"extension mismatch", cloudinarySignBody(
			`"fileName":"photo.exe","size":1,"mimeType":"image/png","fieldName":"image","resourceType":"image","uploadId":"upload-12345678"`), 400},
		{"mime/resource mismatch", cloudinarySignBody(
			`"fileName":"clip.mp4","size":1,"mimeType":"video/mp4","fieldName":"image","resourceType":"image","uploadId":"upload-12345678"`), 400},
		{"zero size", cloudinarySignBody(
			`"fileName":"photo.png","size":0,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678"`), 400},
		{"missing size", cloudinarySignBody(
			`"fileName":"photo.png","mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678"`), 400},
		{"oversize image", cloudinarySignBody(
			fmt.Sprintf(`"fileName":"photo.png","size":%d,"mimeType":"image/png","fieldName":"image","resourceType":"image","uploadId":"upload-12345678"`, cloudinaryMaxImageBytes+1)), 413},
		{"bad upload id", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"../x"`), 400},
		{"bad field name", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"a b","uploadId":"upload-12345678"`), 400},
		{"bad delivery type", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678","type":"public"`), 400},
		{"bad tag", cloudinarySignBody(
			`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678","tags":["a,b"]`), 400},
		{"auto resolves video", cloudinarySignBody(
			`"fileName":"clip.mp4","size":999999999,"mimeType":"video/mp4","fieldName":"video","resourceType":"auto","uploadId":"upload-12345678"`), 413},
		{"auto video ok", cloudinarySignBody(
			`"fileName":"clip.mp4","size":9999,"mimeType":"video/mp4","fieldName":"video","resourceType":"auto","uploadId":"upload-12345678"`), 200},
		{"raw pdf ok", cloudinarySignBody(
			`"fileName":"doc.pdf","size":9999,"mimeType":"application/pdf","fieldName":"file","resourceType":"raw","uploadId":"upload-12345678","type":"private"`), 200},
	}
	for _, tc := range cases {
		rec := do(http.MethodPost, cloudinarySignPath, tc.body)
		if rec.Code != tc.code {
			t.Errorf("%s: %d %s, want %d", tc.name, rec.Code, rec.Body, tc.code)
		}
		if strings.Contains(rec.Body.String(), "fake-test-secret-not-real") {
			t.Errorf("%s: response leaked the API secret", tc.name)
		}
	}
	// The trimmed absolute folder still lands under the tenant.
	rec := do(http.MethodPost, cloudinarySignPath, cloudinarySignBody(
		`"fileName":"photo.png","size":1,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678","folder":"/etc"`))
	folder := decode(t, rec)["params"].(map[string]any)["asset_folder"]
	if folder != "filament-ui-react-demo/team_1/etc" {
		t.Fatalf("folder=%v", folder)
	}
}

func TestCloudinarySignEnvOverrides(t *testing.T) {
	useFakeCloudinaryEnv(t)
	t.Setenv("CLOUDINARY_UPLOAD_FOLDER", "my-app")
	t.Setenv("CLOUDINARY_UPLOAD_PRESET", "signed-preset")
	t.Setenv("CLOUDINARY_UPLOAD_MAX_BYTES", "10")
	rec := do(http.MethodPost, cloudinarySignPath, cloudinarySignBody(
		`"fileName":"photo.png","size":11,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678"`))
	if rec.Code != 413 {
		t.Fatalf("max bytes override: %d %s", rec.Code, rec.Body)
	}
	rec = do(http.MethodPost, cloudinarySignPath, cloudinarySignBody(
		`"fileName":"photo.png","size":10,"mimeType":"image/png","fieldName":"image","uploadId":"upload-12345678"`))
	if rec.Code != 200 {
		t.Fatalf("sign with overrides: %d %s", rec.Code, rec.Body)
	}
	params := decode(t, rec)["params"].(map[string]any)
	if params["asset_folder"] != "my-app/team_1" || params["upload_preset"] != "signed-preset" {
		t.Fatalf("params=%v", params)
	}
}

func TestCloudinarySecretWhitespaceTrimmed(t *testing.T) {
	useFakeCloudinaryEnv(t)
	// A trailing newline/space from a dashboard env paste must
	// not break the signature: the secret is trimmed like the
	// cloud name and API key.
	t.Setenv("CLOUDINARY_API_SECRET", "  fake-test-secret-not-real\n")
	t.Setenv("CLOUDINARY_CLOUD_NAME", " demo-cloud ")
	t.Setenv("CLOUDINARY_API_KEY", " 123456789012345 ")
	rec := do(http.MethodPost, cloudinarySignPath, cloudinarySignBody(""))
	if rec.Code != 200 {
		t.Fatalf("sign: %d %s", rec.Code, rec.Body)
	}
	body := decode(t, rec)
	if body["cloudName"] != "demo-cloud" || body["apiKey"] != "123456789012345" {
		t.Fatalf("credentials not trimmed: %v", body)
	}
	if body["signature"] != recomputeSignature(t, body, "fake-test-secret-not-real") {
		t.Fatal("signature was computed with the untrimmed secret")
	}
	params := body["params"].(map[string]any)
	if params["asset_folder"] != "filament-ui-react-demo/team_1/products" ||
		params["use_asset_folder_as_public_id_prefix"] != "true" {
		t.Fatalf("asset_folder params=%v", params)
	}
	if _, ok := params["folder"]; ok {
		t.Fatalf("legacy folder param still signed: %v", params)
	}
}

// previewTransport fakes the Cloudinary Admin API: it records
// every queried public_id (decoded) and only "finds" the asset
// when the queried id equals existsAt.
type previewTransport struct {
	existsAt string
	queried  []string
}

func (pt *previewTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	decoded, err := url.PathUnescape(req.URL.EscapedPath())
	if err != nil {
		decoded = req.URL.Path
	}
	_, queried, _ := strings.Cut(decoded, "/upload/")
	pt.queried = append(pt.queried, queried)
	status, body := http.StatusNotFound, `{"error":{"message":"not found"}}`
	if queried == pt.existsAt {
		status = http.StatusOK
		body = `{"secure_url":"https://res.cloudinary.com/demo-cloud/image/upload/v1/x.jpg"}`
	}
	return &http.Response{
		StatusCode: status,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(body)),
		Request:    req,
	}, nil
}

// The preview lookup must only ever query the caller's
// tenant-prefixed public_id. A bare-id fallback would resolve
// another tenant's (or a legacy fixed-folder) asset, so an
// asset that exists only at the bare id must 404.
func TestCloudinaryPreviewTenantOnly(t *testing.T) {
	useFakeCloudinaryEnv(t)
	publicID := "upload_0123456789abcdef0123456789abcdef"
	path := "/api/uploads/cloudinary/preview/" + publicID
	original := cloudinaryPreviewClient
	t.Cleanup(func() { cloudinaryPreviewClient = original })

	bareOnly := &previewTransport{existsAt: publicID}
	cloudinaryPreviewClient = &http.Client{Transport: bareOnly}
	if rec := do(http.MethodGet, path, ""); rec.Code != 404 {
		t.Fatalf("bare-only asset: %d %s, want 404", rec.Code, rec.Body)
	}
	if len(bareOnly.queried) != 3 {
		t.Fatalf("queried %v, want one lookup per resource type", bareOnly.queried)
	}
	for _, queried := range bareOnly.queried {
		if queried != "filament-ui-react-demo/team_1/"+publicID {
			t.Fatalf("queried %q, want tenant-prefixed only", queried)
		}
	}

	tenantAsset := &previewTransport{
		existsAt: "filament-ui-react-demo/team_1/" + publicID,
	}
	cloudinaryPreviewClient = &http.Client{Transport: tenantAsset}
	rec := do(http.MethodGet, path, "")
	if rec.Code != http.StatusFound ||
		!strings.HasPrefix(rec.Header().Get("Location"), "https://res.cloudinary.com/") {
		t.Fatalf("tenant asset: %d Location=%q", rec.Code, rec.Header().Get("Location"))
	}
}

func TestCloudinaryDefaultSizeCaps(t *testing.T) {
	if cloudinaryMaxImageBytes != 10<<20 || cloudinaryMaxFileBytes != 25<<20 {
		t.Fatalf("caps image=%d file=%d, want 10MiB/25MiB",
			cloudinaryMaxImageBytes, cloudinaryMaxFileBytes)
	}
}
