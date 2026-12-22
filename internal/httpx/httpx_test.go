package httpx

import (
	"net/http"
	"net/http/httptest"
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
