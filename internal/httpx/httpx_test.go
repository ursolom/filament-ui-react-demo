package httpx

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCORSAllowlistedOrigin(t *testing.T) {
	t.Setenv(CORSAllowedOriginsEnv, "https://app.example.com, https://admin.example.com")

	req := httptest.NewRequest(http.MethodGet, "https://api.example.com/api/health", nil)
	req.Header.Set("Origin", "https://app.example.com")
	rec := httptest.NewRecorder()
	if CORS(rec, req) {
		t.Fatal("GET reported handled")
	}
	h := rec.Header()
	if got := h.Get("Access-Control-Allow-Origin"); got != "https://app.example.com" {
		t.Fatalf("Allow-Origin=%q", got)
	}
	if got := h.Get("Access-Control-Allow-Credentials"); got != "true" {
		t.Fatalf("Allow-Credentials=%q", got)
	}
	if !CrossOriginAllowed(req) {
		t.Fatal("allowlisted foreign origin not cross-origin")
	}
}

func TestCORSPreflight(t *testing.T) {
	t.Setenv(CORSAllowedOriginsEnv, "https://app.example.com")

	req := httptest.NewRequest(http.MethodOptions, "https://api.example.com/api/auth/login", nil)
	req.Header.Set("Origin", "https://app.example.com")
	req.Header.Set("Access-Control-Request-Method", "POST")
	rec := httptest.NewRecorder()
	if !CORS(rec, req) {
		t.Fatal("preflight not handled")
	}
	if rec.Code != http.StatusNoContent {
		t.Fatalf("preflight status=%d", rec.Code)
	}
	h := rec.Header()
	if h.Get("Access-Control-Allow-Methods") == "" ||
		h.Get("Access-Control-Allow-Headers") == "" ||
		h.Get("Access-Control-Max-Age") == "" {
		t.Fatalf("preflight headers missing: %v", h)
	}
}

func TestCORSUnlistedAndUnset(t *testing.T) {
	// Unlisted origin: no CORS headers, request proceeds (the
	// browser blocks the response cross-origin).
	t.Setenv(CORSAllowedOriginsEnv, "https://app.example.com")
	req := httptest.NewRequest(http.MethodGet, "https://api.example.com/api/health", nil)
	req.Header.Set("Origin", "https://evil.example.com")
	rec := httptest.NewRecorder()
	if CORS(rec, req) {
		t.Fatal("GET reported handled")
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("unlisted origin allowed: %q", got)
	}
	if CrossOriginAllowed(req) {
		t.Fatal("unlisted origin reported cross-origin-allowed")
	}

	// No allowlist configured: same-origin only, no headers even
	// for a well-formed Origin; preflight still answered 204
	// (without headers, so the browser blocks it).
	t.Setenv(CORSAllowedOriginsEnv, "")
	req.Header.Set("Origin", "https://app.example.com")
	rec = httptest.NewRecorder()
	CORS(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("origin allowed with empty allowlist: %q", got)
	}
	pre := httptest.NewRequest(http.MethodOptions, "https://api.example.com/api/state", nil)
	pre.Header.Set("Origin", "https://app.example.com")
	rec = httptest.NewRecorder()
	if !CORS(rec, pre) || rec.Code != http.StatusNoContent {
		t.Fatalf("bare preflight handled=%v code=%d", CORS(rec, pre), rec.Code)
	}

	// Same-origin request from an allowlisted origin (the API host
	// also serving the frontend) is not cross-origin.
	t.Setenv(CORSAllowedOriginsEnv, "https://api.example.com")
	same := httptest.NewRequest(http.MethodGet, "https://api.example.com/api/health", nil)
	same.Header.Set("Origin", "https://api.example.com")
	same.Header.Set("X-Forwarded-Proto", "https")
	if CrossOriginAllowed(same) {
		t.Fatal("same origin reported cross-origin")
	}
}

func TestJSONSecurityHeaders(t *testing.T) {
	rec := httptest.NewRecorder()
	JSON(rec, 200, map[string]string{"x": "<script>"})
	h := rec.Header()
	for header, want := range map[string]string{
		"Content-Type":            "application/json",
		"X-Content-Type-Options":  "nosniff",
		"Cache-Control":           "no-store",
		"Content-Security-Policy": "default-src 'none'; sandbox",
		"Referrer-Policy":         "no-referrer",
	} {
		if got := h.Get(header); got != want {
			t.Errorf("%s=%q want %q", header, got, want)
		}
	}
	if body := rec.Body.String(); body == "" || body[0] != '{' {
		t.Fatalf("body=%q", body)
	}
}

func TestMutationOriginAllowed(t *testing.T) {
	t.Setenv(CORSAllowedOriginsEnv, "https://app.example.com")
	cases := []struct {
		name, method, origin, fetchSite string
		want                            bool
	}{
		{"same origin post", "POST", "https://api.example.com", "", true},
		{"allowlisted post", "POST", "https://app.example.com", "", true},
		{"evil post", "POST", "https://evil.example.com", "", false},
		{"subdomain post", "POST", "https://sub.api.example.com", "", false},
		{"null origin post", "DELETE", "null", "", false},
		{"no headers post (non-browser)", "POST", "", "", true},
		{"fetch-site cross-site", "POST", "", "cross-site", false},
		{"fetch-site same-site", "PATCH", "", "same-site", false},
		{"fetch-site same-origin", "POST", "", "same-origin", true},
		{"evil get is CORS-governed", "GET", "https://evil.example.com", "", true},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(tc.method, "https://api.example.com/api/state/reset", nil)
		req.Header.Set("X-Forwarded-Proto", "https")
		if tc.origin != "" {
			req.Header.Set("Origin", tc.origin)
		}
		if tc.fetchSite != "" {
			req.Header.Set("Sec-Fetch-Site", tc.fetchSite)
		}
		if got := MutationOriginAllowed(req); got != tc.want {
			t.Errorf("%s: MutationOriginAllowed=%v want %v", tc.name, got, tc.want)
		}
	}
	// Preflight must allow PATCH (the update verb the API exposes).
	req := httptest.NewRequest(http.MethodOptions, "https://api.example.com/api/collections/brands/x", nil)
	req.Header.Set("Origin", "https://app.example.com")
	rec := httptest.NewRecorder()
	CORS(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Methods"); got == "" ||
		!strings.Contains(got, "PATCH") {
		t.Fatalf("preflight Allow-Methods=%q, want PATCH included", got)
	}
}
