package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func loginAs(t *testing.T, email string) *http.Cookie {
	t.Helper()
	r := httptest.NewRequest(http.MethodPost, "/api/auth/login",
		strings.NewReader(`{"email":"`+email+`","password":"demo.Filament@2021!"}`))
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	if rec.Code != 200 {
		t.Fatalf("login %s: %d %s", email, rec.Code, rec.Body)
	}
	for _, c := range rec.Result().Cookies() {
		if c.Name == "demo_session" {
			return c
		}
	}
	t.Fatalf("login %s set no session cookie", email)
	return nil
}

func doCookie(method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	var r *http.Request
	if body != "" {
		r = httptest.NewRequest(method, path, strings.NewReader(body))
	} else {
		r = httptest.NewRequest(method, path, nil)
	}
	r.AddCookie(cookie)
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	return rec
}

// TestTenantIsolationIDOR: the demo org (team_1) and the seeded
// Globex org (team_2) must not read, update, delete, relate to,
// search, count or infer each other's records. Cross-tenant ids
// answer exactly like missing ids.
func TestTenantIsolationIDOR(t *testing.T) {
	login(nil) // demo session cookie (cached by login)
	globex := loginAs(t, "admin@globex.example.com")
	reset(t)
	if rec := doCookie(http.MethodPost, "/api/state/reset", "", globex); rec.Code != 200 {
		t.Fatalf("globex reset: %d %s", rec.Code, rec.Body)
	}

	// Session carries the organization.
	if rec := doCookie(http.MethodGet, "/api/auth/session", "", globex); !strings.Contains(rec.Body.String(), `"organizationId":"team_2"`) {
		t.Fatalf("globex session lacks organization: %s", rec.Body)
	}
	if rec := do(http.MethodGet, "/api/auth/session", ""); !strings.Contains(rec.Body.String(), `"organizationId":"team_1"`) {
		t.Fatalf("demo session lacks organization: %s", rec.Body)
	}

	// List totals are per-organization (demo unchanged: 72).
	if body := decode(t, do(http.MethodGet, "/api/collections/products?perPage=1", "")); body["total"] != float64(72) {
		t.Fatalf("demo products total=%v, want 72", body["total"])
	}
	if body := decode(t, doCookie(http.MethodGet, "/api/collections/products?perPage=10", "", globex)); body["total"] != float64(1) {
		t.Fatalf("globex products total=%v, want 1", body["total"])
	}
	// Filter cannot cross the tenant boundary.
	if body := decode(t, do(http.MethodGet, "/api/collections/products?filter[organizationId]=team_2", "")); body["total"] != float64(0) {
		t.Fatalf("filter[organizationId]=team_2 leaked: %v", body["total"])
	}

	// Read / update / delete cross-tenant: 404 like a missing id,
	// and the record is untouched afterwards.
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/collections/products/product_globex", ""},
		{http.MethodPatch, "/api/collections/products/product_globex", `{"name":"Pwned"}`},
		{http.MethodPut, "/api/collections/products/product_globex", `{"name":"Pwned"}`},
		{http.MethodDelete, "/api/collections/products/product_globex", ""},
		{http.MethodGet, "/api/collections/customers/customer_globex/relations/orders", ""},
		{http.MethodGet, "/api/collections/products/product_missing", ""},
	} {
		if rec := do(tc.method, tc.path, tc.body); rec.Code != 404 {
			t.Errorf("demo %s %s = %d, want 404 (%s)", tc.method, tc.path, rec.Code, rec.Body)
		}
	}
	if rec := doCookie(http.MethodGet, "/api/collections/products/product_globex", "", globex); rec.Code != 200 || !strings.Contains(rec.Body.String(), "Globex Widget") {
		t.Fatalf("globex product damaged by cross-tenant writes: %d %s", rec.Code, rec.Body)
	}
	// Reverse direction too.
	if rec := doCookie(http.MethodGet, "/api/collections/products/product_1", "", globex); rec.Code != 404 {
		t.Fatalf("globex read demo product = %d, want 404", rec.Code)
	}
	// Relation inside the owning org works.
	if body := decode(t, doCookie(http.MethodGet, "/api/collections/customers/customer_globex/relations/orders", "", globex)); body["total"] != float64(1) {
		t.Fatalf("globex customer orders total=%v, want 1", body["total"])
	}
	// Include label from another org never resolves: a demo task
	// pointing at the globex project gets an empty label.
	if rec := do(http.MethodPost, "/api/collections/tasks", `{"id":"task_cross_label","title":"Cross","projectId":"project_globex","organizationId":"team_2"}`); rec.Code != 201 || !strings.Contains(rec.Body.String(), `"organizationId":"team_1"`) {
		t.Fatalf("create must force caller organization: %d %s", rec.Code, rec.Body)
	}
	defer do(http.MethodDelete, "/api/collections/tasks/task_cross_label", "")
	if rec := do(http.MethodGet, "/api/collections/tasks/task_cross_label?include=project", ""); strings.Contains(rec.Body.String(), "Globex Project") {
		t.Fatalf("include label leaked cross-tenant: %s", rec.Body)
	}
	// Create with an id owned by another org: ids are
	// per-organization, so this creates the caller's OWN record
	// (201, indistinguishable from a fresh id — no existence
	// oracle) and leaves the other org's record untouched.
	if rec := do(http.MethodPost, "/api/collections/products", `{"id":"product_globex","name":"Demo Copy"}`); rec.Code != 201 {
		t.Fatalf("cross-tenant id create = %d, want 201 (%s)", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/api/collections/products/product_globex", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), "Demo Copy") {
		t.Fatalf("demo same-id product = %d %s", rec.Code, rec.Body)
	}
	if rec := doCookie(http.MethodGet, "/api/collections/products/product_globex", "", globex); rec.Code != 200 || !strings.Contains(rec.Body.String(), "Globex Widget") {
		t.Fatalf("globex product overwritten by same-id create: %d %s", rec.Code, rec.Body)
	}
	// Patch/delete of the caller's same-id record never reach the
	// other organization's.
	if rec := do(http.MethodPatch, "/api/collections/products/product_globex", `{"name":"Demo Patched"}`); rec.Code != 200 {
		t.Fatalf("demo patch same-id = %d %s", rec.Code, rec.Body)
	}
	if rec := doCookie(http.MethodGet, "/api/collections/products/product_globex", "", globex); !strings.Contains(rec.Body.String(), "Globex Widget") {
		t.Fatalf("globex product patched cross-tenant: %s", rec.Body)
	}
	if rec := do(http.MethodDelete, "/api/collections/products/product_globex", ""); rec.Code != 200 {
		t.Fatalf("demo delete same-id = %d %s", rec.Code, rec.Body)
	}
	if rec := do(http.MethodGet, "/api/collections/products/product_globex", ""); rec.Code != 404 {
		t.Fatalf("demo same-id after delete = %d, want 404", rec.Code)
	}
	if rec := doCookie(http.MethodGet, "/api/collections/products/product_globex", "", globex); rec.Code != 200 {
		t.Fatalf("globex product deleted cross-tenant: %d", rec.Code)
	}

	// Search / options / stats / counts / badges / notifications
	// must not infer the other organization.
	if rec := do(http.MethodGet, "/api/search?q=Globex%20Widget", ""); strings.Contains(rec.Body.String(), "globex") {
		t.Fatalf("search leaked globex: %s", rec.Body)
	}
	if rec := doCookie(http.MethodGet, "/api/search?q=Globex%20Widget", "", globex); !strings.Contains(rec.Body.String(), "product_globex") {
		t.Fatalf("globex search missed own product: %s", rec.Body)
	}
	if rec := do(http.MethodGet, "/api/collections/products/options?q=Globex", ""); strings.Contains(rec.Body.String(), "Globex") {
		t.Fatalf("options leaked globex: %s", rec.Body)
	}
	if body := decode(t, do(http.MethodGet, "/api/stats", "")); body["data"].(map[string]any)["products"] != float64(72) {
		t.Fatalf("demo stats products=%v", body["data"])
	}
	if body := decode(t, doCookie(http.MethodGet, "/api/counts", "", globex)); body["data"].(map[string]any)["orders"] != float64(1) || body["badges"].(map[string]any)["orders"] != float64(1) {
		t.Fatalf("globex counts=%s", body)
	}
	if body := decode(t, do(http.MethodGet, "/api/collections/orders/stats?groupBy=status&agg=sum:totalPrice", "")); body["data"].(map[string]any)["count"] != float64(320) {
		t.Fatalf("demo order stats count=%v, want 320", body["data"])
	}
	if body := decode(t, doCookie(http.MethodGet, "/api/collections/orders/stats?groupBy=status", "", globex)); body["data"].(map[string]any)["count"] != float64(1) {
		t.Fatalf("globex order stats=%v", body["data"])
	}
	if body := decode(t, do(http.MethodGet, "/api/stats/orders?groupBy=status", "")); strings.Contains(recString(body), "GLX") {
		t.Fatalf("group stats leaked: %v", body)
	}
	if rec := do(http.MethodGet, "/api/notifications", ""); strings.Contains(rec.Body.String(), "Globex") {
		t.Fatalf("notifications leaked globex: %s", rec.Body)
	}
	if rec := do(http.MethodPost, "/api/notifications/notification_globex/read", ""); rec.Code != 404 {
		t.Fatalf("cross-tenant notification read = %d, want 404", rec.Code)
	}
	if rec := doCookie(http.MethodGet, "/api/notifications", "", globex); !strings.Contains(rec.Body.String(), "Globex order") {
		t.Fatalf("globex notifications missing own: %s", rec.Body)
	}

	// Scoped reset: resetting demo must not wipe globex data.
	reset(t)
	if rec := doCookie(http.MethodGet, "/api/collections/products/product_globex", "", globex); rec.Code != 200 {
		t.Fatalf("demo reset wiped globex product: %d", rec.Code)
	}
}

func recString(v any) string {
	return strings.TrimSpace(strings.ReplaceAll(strings.TrimSpace(fmt.Sprint(v)), " ", " "))
}
