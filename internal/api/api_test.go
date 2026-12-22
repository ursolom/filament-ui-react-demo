package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func do(method, path, body string) *httptest.ResponseRecorder {
	var r *http.Request
	if body != "" {
		r = httptest.NewRequest(method, path, strings.NewReader(body))
	} else {
		r = httptest.NewRequest(method, path, nil)
	}
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	return rec
}

func TestDispatchHealthAndSession(t *testing.T) {
	if rec := do(http.MethodGet, "/api/health", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("health: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/api/auth/session", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"user":null`) {
		t.Fatalf("session: %d %s", rec.Code, rec.Body)
	}
}

func TestDispatchUnknownAndWrongMethod(t *testing.T) {
	if rec := do(http.MethodGet, "/api/nope", ""); rec.Code != 404 {
		t.Fatalf("unknown: %d", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/health", ""); rec.Code != 405 {
		t.Fatalf("wrong method: %d", rec.Code)
	}
	if rec := do(http.MethodOptions, "/api/health", ""); rec.Code != 204 {
		t.Fatalf("options: %d", rec.Code)
	}
}

func TestDispatchCollectionsCRUD(t *testing.T) {
	rec := do(http.MethodPost, "/api/collections/brands", `{"id":"dispatch-test","name":"Dispatch"}`)
	if rec.Code != 201 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/api/collections/brands/dispatch-test", ""); rec.Code != 200 {
		t.Fatalf("get: %d", rec.Code)
	}
	if rec := do(http.MethodDelete, "/api/collections/brands/dispatch-test", ""); rec.Code != 200 {
		t.Fatalf("delete: %d", rec.Code)
	}
	if rec := do(http.MethodGet, "/api/collections/unknown-thing", ""); rec.Code != 404 {
		t.Fatalf("unknown collection: %d", rec.Code)
	}
}
