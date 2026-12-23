// Package httpx holds the shared HTTP helpers for the Go route.go
// handlers: JSON in/out and CORS for the split deployment where a
// frontend-only host (e.g. Vercel, NEXT_PUBLIC_API_BASE pointing
// here) calls this API cross-origin with credentials.
package httpx

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"sync"
)

// JSON writes v as the response body with the API's security
// headers: authenticated JSON is never stored by caches, never
// sniffed as another content type, and a direct navigation to an
// API URL renders under a deny-all CSP (stored record text cannot
// become a script-bearing document). Go's encoder also escapes
// <, > and & by default.
func JSON(w http.ResponseWriter, status int, v any) {
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Cache-Control", "no-store")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	h.Set("Referrer-Policy", "no-referrer")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func Decode(r *http.Request, v any) error {
	return DecodeLimit(r, v, 8<<20)
}

// DecodeLimit is Decode with an explicit body cap; auth endpoints
// use a small one so a login attempt cannot make the server buffer
// megabytes before the (deliberately expensive) password check.
func DecodeLimit(r *http.Request, v any, maxBytes int64) error {
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, maxBytes)).Decode(v)
}

// requestScheme is the scheme the client used, honouring a trusted
// proxy's X-Forwarded-Proto (the deployment terminates TLS there).
func requestScheme(r *http.Request) string {
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		return "https"
	}
	return "http"
}

// MutationOriginAllowed is the CSRF check for state-changing
// requests. SameSite=Lax already keeps the session cookie off
// cross-site POSTs in the same-origin deployment, but the split
// deployment's SameSite=None cookie rides any cross-site request,
// and a simple (no-preflight) form/fetch POST needs no CORS
// permission to mutate — only to read the response. So a mutation
// must come from this origin or a CORS-allowlisted frontend origin
// when the browser tells us where it came from (Origin, or
// Sec-Fetch-Site when Origin is absent). Requests with neither
// header are non-browser clients, which CSRF cannot ride, and stay
// allowed. Safe methods are always allowed; CORS governs reads.
func MutationOriginAllowed(r *http.Request) bool {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	if origin := r.Header.Get("Origin"); origin != "" {
		if _, ok := AllowedOrigin(r); ok {
			return true
		}
		return origin == requestScheme(r)+"://"+r.Host
	}
	switch r.Header.Get("Sec-Fetch-Site") {
	case "cross-site", "same-site":
		return false
	}
	return true
}

// CORSAllowedOriginsEnv names the env var listing the exact origins
// allowed to call the API cross-origin with credentials, comma
// separated, e.g. CORS_ALLOWED_ORIGINS="https://app.example.com".
// Empty (the default) means same-origin only: no CORS headers are
// emitted and cross-origin browsers are blocked as usual. Wildcards
// are deliberately unsupported — credentialed CORS must name origins.
const CORSAllowedOriginsEnv = "CORS_ALLOWED_ORIGINS"

var (
	originsMu    sync.Mutex
	originsRaw   string
	originsCache map[string]bool
)

func allowedOrigins() map[string]bool {
	raw := os.Getenv(CORSAllowedOriginsEnv)
	originsMu.Lock()
	defer originsMu.Unlock()
	if originsCache != nil && raw == originsRaw {
		return originsCache
	}
	set := map[string]bool{}
	for _, origin := range strings.Split(raw, ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			set[origin] = true
		}
	}
	originsRaw, originsCache = raw, set
	return set
}

// AllowedOrigin returns the request's Origin when it is on the
// CORS allowlist.
func AllowedOrigin(r *http.Request) (string, bool) {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return "", false
	}
	return origin, allowedOrigins()[origin]
}

// CrossOriginAllowed reports whether the request comes from an
// allowlisted origin different from this server's own origin — the
// split frontend/API deployment. Auth uses it to decide the session
// cookie needs SameSite=None to ride cross-site fetches.
func CrossOriginAllowed(r *http.Request) bool {
	origin, ok := AllowedOrigin(r)
	if !ok {
		return false
	}
	return origin != requestScheme(r)+"://"+r.Host
}

// CORS applies the CORS response headers for an allowlisted Origin
// and answers preflight requests. Every route.go handler calls it
// first and returns when it reports the request handled (OPTIONS);
// each route also exports an OPTIONS handler delegating here,
// because the router dispatches by method and a preflight would
// otherwise 405 before reaching the real handler.
func CORS(w http.ResponseWriter, r *http.Request) (handled bool) {
	if origin, ok := AllowedOrigin(r); ok {
		h := w.Header()
		h.Set("Access-Control-Allow-Origin", origin)
		h.Set("Access-Control-Allow-Credentials", "true")
		// File serving (preview/download) is read cross-origin in
		// the split deployment: range/download metadata must be
		// visible to fetch/XHR, not just the body.
		h.Set("Access-Control-Expose-Headers",
			"Accept-Ranges, Content-Disposition, Content-Length, Content-Range, ETag")
		h.Add("Vary", "Origin")
		if r.Method == http.MethodOptions {
			h.Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
			h.Set("Access-Control-Allow-Headers",
				"Content-Type, Range, If-Range, If-None-Match, If-Modified-Since")
			h.Set("Access-Control-Max-Age", "86400")
			h.Add("Vary", "Access-Control-Request-Method")
			h.Add("Vary", "Access-Control-Request-Headers")
		}
	}
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return true
	}
	return false
}
