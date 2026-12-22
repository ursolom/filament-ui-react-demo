package api

import (
	"encoding/json"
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

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode %q: %v", rec.Body, err)
	}
	return body
}

func reset(t *testing.T) {
	t.Helper()
	rec := do(http.MethodPost, "/api/state/reset", "")
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != `{"ok":true}` {
		t.Fatalf("reset: %d %s", rec.Code, rec.Body)
	}
}

func TestStateGone(t *testing.T) {
	for _, method := range []string{http.MethodGet, http.MethodPut} {
		rec := do(method, "/api/state", "")
		if rec.Code != 410 {
			t.Fatalf("%s /api/state: %d", method, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), "/api/collections/{name}") {
			t.Fatalf("410 does not point at resource endpoints: %s", rec.Body)
		}
	}
	reset(t)
}

func TestCollectionPaginationFilterSortSearch(t *testing.T) {
	reset(t)
	rec := do(http.MethodGet, "/api/collections/products?page=2&perPage=10", "")
	body := decode(t, rec)
	if rec.Code != 200 || body["total"] != float64(36) || body["page"] != float64(2) ||
		body["perPage"] != float64(10) || body["totalPages"] != float64(4) ||
		len(body["data"].([]any)) != 10 {
		t.Fatalf("pagination: %d %s", rec.Code, rec.Body)
	}
	// perPage caps at 100.
	body = decode(t, do(http.MethodGet, "/api/collections/products?perPage=500", ""))
	if body["perPage"] != float64(100) {
		t.Fatalf("perPage cap: %v", body["perPage"])
	}
	// Filter + sort desc.
	body = decode(t, do(http.MethodGet,
		"/api/collections/orders?filter[status]=delivered&sort=totalPrice&dir=desc&perPage=5", ""))
	if body["total"] != float64(25) || len(body["data"].([]any)) != 5 {
		t.Fatalf("filter: %v", body["total"])
	}
	first := body["data"].([]any)[0].(map[string]any)
	second := body["data"].([]any)[1].(map[string]any)
	if first["status"] != "delivered" || first["totalPrice"].(float64) < second["totalPrice"].(float64) {
		t.Fatalf("filter/sort desc: %v then %v", first, second)
	}
	// Search.
	do(http.MethodPost, "/api/collections/brands", `{"id":"search-brand","name":"Zebra Search Brand"}`)
	body = decode(t, do(http.MethodGet, "/api/collections/brands?search=zebra", ""))
	if body["total"] != float64(1) {
		t.Fatalf("search total=%v", body["total"])
	}
	// Invalid query params are 400.
	for _, path := range []string{
		"/api/collections/products?sort=price%3BDROP",
		"/api/collections/products?dir=sideways",
		"/api/collections/products?page=zero",
	} {
		if rec := do(http.MethodGet, path, ""); rec.Code != 400 {
			t.Errorf("%s: %d, want 400", path, rec.Code)
		}
	}
	reset(t)
}

func TestCollectionPatchMerges(t *testing.T) {
	reset(t)
	do(http.MethodPost, "/api/collections/brands", `{"id":"patch-brand","name":"Before","slug":"before"}`)
	rec := do(http.MethodPatch, "/api/collections/brands/patch-brand", `{"name":"After"}`)
	body := decode(t, rec)
	if rec.Code != 200 || body["name"] != "After" || body["slug"] != "before" {
		t.Fatalf("patch: %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodPatch, "/api/collections/brands/missing", `{"name":"X"}`); rec.Code != 404 {
		t.Fatalf("patch missing: %d", rec.Code)
	}
	// PUT still replaces wholesale.
	rec = do(http.MethodPut, "/api/collections/brands/patch-brand", `{"name":"Replaced"}`)
	body = decode(t, rec)
	if body["name"] != "Replaced" || body["slug"] != nil {
		t.Fatalf("put: %s", rec.Body)
	}
	reset(t)
}

func TestCollectionRelation(t *testing.T) {
	reset(t)
	body := decode(t, do(http.MethodGet, "/api/collections/customers/customer_1/relations/orders", ""))
	if body["total"] != float64(1) ||
		body["data"].([]any)[0].(map[string]any)["id"] != "order_47" {
		t.Fatalf("relation: %v", body)
	}
	for _, path := range []string{
		"/api/collections/customers/customer_1/relations/nope",
		"/api/collections/customers/missing/relations/orders",
		"/api/collections/nope/customer_1/relations/orders",
	} {
		if rec := do(http.MethodGet, path, ""); rec.Code != 404 {
			t.Errorf("%s: %d, want 404", path, rec.Code)
		}
	}
}

func TestStatsEndpoints(t *testing.T) {
	reset(t)
	body := decode(t, do(http.MethodGet, "/api/stats", ""))
	data := body["data"].(map[string]any)
	if len(data) != 23 || data["products"] != float64(36) {
		t.Fatalf("stats: %v", data)
	}
	body = decode(t, do(http.MethodGet, "/api/stats/orders?groupBy=status&sum=totalPrice", ""))
	found := false
	for _, raw := range body["data"].([]any) {
		g := raw.(map[string]any)
		if g["value"] == "delivered" {
			found = true
			if g["count"] != float64(25) || g["sum"].(float64) <= 0 {
				t.Fatalf("delivered group: %v", g)
			}
		}
	}
	if !found {
		t.Fatalf("delivered group missing: %v", body["data"])
	}
	if rec := do(http.MethodGet, "/api/stats/orders", ""); rec.Code != 400 {
		t.Fatalf("stats without groupBy: %d", rec.Code)
	}
	if rec := do(http.MethodGet, "/api/stats/nope?groupBy=status", ""); rec.Code != 404 {
		t.Fatalf("stats unknown collection: %d", rec.Code)
	}
}

func TestNotificationsAndSearchParams(t *testing.T) {
	reset(t)
	body := decode(t, do(http.MethodGet, "/api/notifications?unread=1", ""))
	if len(body["data"].([]any)) != 4 {
		t.Fatalf("unread: %v", body["data"])
	}
	body = decode(t, do(http.MethodGet, "/api/notifications?limit=3", ""))
	if len(body["data"].([]any)) != 3 {
		t.Fatalf("limit: %v", body["data"])
	}
	body = decode(t, do(http.MethodGet, "/api/search?q=demo&limit=2", ""))
	for coll, recs := range body["results"].(map[string]any) {
		if len(recs.([]any)) > 2 {
			t.Fatalf("search limit exceeded for %s", coll)
		}
	}
	body = decode(t, do(http.MethodGet, "/api/search", ""))
	if len(body["results"].(map[string]any)) != 0 {
		t.Fatalf("empty search returned results: %v", body["results"])
	}
}
