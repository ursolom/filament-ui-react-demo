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

func JSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func Decode(r *http.Request, v any) error {
	defer r.Body.Close()
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 8<<20)).Decode(v)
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
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	return origin != scheme+"://"+r.Host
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
		h.Add("Vary", "Origin")
		if r.Method == http.MethodOptions {
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
			h.Set("Access-Control-Allow-Headers", "Content-Type")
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
