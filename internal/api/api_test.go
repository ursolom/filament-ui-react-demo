package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"filament-ui-react-demo/internal/auth"
)

// sessionCookie logs in with the seeded demo account once; data
// endpoints require it (401 otherwise).
var sessionCookie *http.Cookie

func login(t interface{ Helper() }) *http.Cookie {
	if sessionCookie != nil {
		return sessionCookie
	}
	r := httptest.NewRequest(http.MethodPost, "/api/auth/login",
		strings.NewReader(`{"email":"admin@filamentphp.com","password":"demo.Filament@2021!"}`))
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	for _, c := range rec.Result().Cookies() {
		if c.Name == "demo_session" {
			sessionCookie = c
			return c
		}
	}
	panic("login did not set demo_session: " + rec.Body.String())
}

func do(method, path, body string) *httptest.ResponseRecorder {
	return doAs(method, path, body, true)
}

func doAnon(method, path, body string) *httptest.ResponseRecorder {
	return doAs(method, path, body, false)
}

func doAs(method, path, body string, authed bool) *httptest.ResponseRecorder {
	var r *http.Request
	if body != "" {
		r = httptest.NewRequest(method, path, strings.NewReader(body))
	} else {
		r = httptest.NewRequest(method, path, nil)
	}
	if authed {
		r.AddCookie(login(nil))
	}
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	return rec
}

func TestDispatchHealthAndSession(t *testing.T) {
	if rec := do(http.MethodGet, "/api/health", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"ok":true`) {
		t.Fatalf("health: %d %s", rec.Code, rec.Body)
	}
	if rec := doAnon(http.MethodGet, "/api/auth/session", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"user":null`) {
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
	// perPage above the cap is a 400, not silently capped.
	if rec := do(http.MethodGet, "/api/collections/products?perPage=500", ""); rec.Code != 400 {
		t.Fatalf("perPage=500: %d %s", rec.Code, rec.Body)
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
	body = decode(t, do(http.MethodGet, "/api/search?q=demo&limit=2&collections=brands,products", ""))
	perColl := map[string]int{}
	for _, hit := range body["data"].([]any) {
		h := hit.(map[string]any)
		perColl[h["collection"].(string)]++
		if len(h) != 3 {
			t.Fatalf("search hit is not a DTO: %v", h)
		}
	}
	for coll, n := range perColl {
		if n > 2 {
			t.Fatalf("search limit exceeded for %s", coll)
		}
	}
	body = decode(t, do(http.MethodGet, "/api/search", ""))
	if len(body["data"].([]any)) != 0 {
		t.Fatalf("empty search returned results: %v", body["data"])
	}
	if rec := do(http.MethodGet, "/api/search?q=x&collections=nope", ""); rec.Code != 400 {
		t.Fatalf("search unknown collection: %d", rec.Code)
	}
}

// Data endpoints are 401 without a session; health/auth stay public.
func TestUnauthenticatedAPIIs401(t *testing.T) {
	for _, path := range []string{
		"/api/collections/tasks?perPage=10", "/api/collections/tasks/task_1",
		"/api/collections/projects/options", "/api/counts", "/api/stats",
		"/api/search?q=a", "/api/notifications",
	} {
		if rec := doAnon(http.MethodGet, path, ""); rec.Code != 401 {
			t.Errorf("anon GET %s: %d, want 401", path, rec.Code)
		}
	}
	if rec := doAnon(http.MethodPost, "/api/collections/brands", `{"id":"x"}`); rec.Code != 401 {
		t.Errorf("anon POST: %d, want 401", rec.Code)
	}
	if rec := doAnon(http.MethodGet, "/api/health", ""); rec.Code != 200 {
		t.Errorf("anon health: %d", rec.Code)
	}
}

// The Tasks list contract: showing 10 requests exactly 10, relation
// labels ride the row DTOs, projection keeps only list fields, and
// pagination metadata is consistent. One request, no related
// collection fetch, no N+1 (query count asserted in store tests).
func TestTasksListDTOIncludeProjection(t *testing.T) {
	reset(t)
	rec := do(http.MethodGet,
		"/api/collections/tasks?page=1&perPage=10&include=project,assignee&fields=title,status,priority,projectId,assignedTo", "")
	if rec.Code != 200 {
		t.Fatalf("tasks list: %d %s", rec.Code, rec.Body)
	}
	body := decode(t, rec)
	rows := body["data"].([]any)
	if len(rows) != 10 || body["total"] != float64(60) ||
		body["page"] != float64(1) || body["perPage"] != float64(10) ||
		body["totalPages"] != float64(6) {
		t.Fatalf("pagination metadata: total=%v page=%v perPage=%v totalPages=%v rows=%d",
			body["total"], body["page"], body["perPage"], body["totalPages"], len(rows))
	}
	for _, raw := range rows {
		row := raw.(map[string]any)
		// DTO: id + requested fields + 2 labels, nothing else.
		if len(row) != 8 {
			t.Fatalf("DTO not projected: %v", row)
		}
		if row["projectName"] == "" || row["projectName"] == nil {
			t.Fatalf("missing projectName label: %v", row)
		}
	}
	// Page 2 is a different 10, still exactly 10.
	body2 := decode(t, do(http.MethodGet,
		"/api/collections/tasks?page=2&perPage=10&include=project,assignee&fields=title", ""))
	rows2 := body2["data"].([]any)
	if len(rows2) != 10 || rows2[0].(map[string]any)["id"] == rows[0].(map[string]any)["id"] {
		t.Fatalf("page2 rows=%d", len(rows2))
	}
	// Invalid params are 400: unknown include, unknown param,
	// bad perPage, bad sort field, bad direction.
	for _, path := range []string{
		"/api/collections/tasks?include=nope",
		"/api/collections/tasks?bogus=1",
		"/api/collections/tasks?perPage=abc",
		"/api/collections/tasks?perPage=101",
		"/api/collections/tasks?sort=a-b",
		"/api/collections/tasks?dir=sideways",
		"/api/collections/tasks?fields=a-b",
	} {
		if rec := do(http.MethodGet, path, ""); rec.Code != 400 {
			t.Errorf("GET %s: %d, want 400", path, rec.Code)
		}
	}
}

// Options endpoint: limit+query DTOs for async selects; counts
// endpoint: collection counts + sidebar badges in one payload.
func TestOptionsAndCountsEndpoints(t *testing.T) {
	reset(t)
	body := decode(t, do(http.MethodGet, "/api/collections/employees/options?limit=5", ""))
	opts := body["data"].([]any)
	if len(opts) != 5 || body["total"] != float64(40) {
		t.Fatalf("options len=%d total=%v", len(opts), body["total"])
	}
	for _, raw := range opts {
		opt := raw.(map[string]any)
		if len(opt) != 2 || opt["value"] == "" || opt["label"] == "" {
			t.Fatalf("option not a DTO: %v", opt)
		}
	}
	if rec := do(http.MethodGet, "/api/collections/employees/options?limit=500", ""); rec.Code != 400 {
		t.Fatalf("options limit=500: %d, want 400", rec.Code)
	}
	if rec := do(http.MethodGet, "/api/collections/nope/options", ""); rec.Code != 404 {
		t.Fatalf("options unknown collection: %d", rec.Code)
	}
	body = decode(t, do(http.MethodGet, "/api/counts", ""))
	data := body["data"].(map[string]any)
	badges := body["badges"].(map[string]any)
	if data["tasks"] != float64(60) || len(badges) != 6 {
		t.Fatalf("counts data=%v badges=%v", data["tasks"], badges)
	}
}

// Non-scalar filters over HTTP: multi-select IN, inclusive
// ranges (from/to and min/max aliases), query-builder rule tree,
// all composing with scalar filters; malformed forms are 400.
func TestNonScalarFilterParams(t *testing.T) {
	reset(t)
	// Multi-select on seed data: delivered (25) + new (17).
	body := decode(t, do(http.MethodGet,
		"/api/collections/orders?filter[status][]=delivered&filter[status][]=new", ""))
	if body["total"] != float64(42) {
		t.Fatalf("multi total=%v, want 42", body["total"])
	}
	// Controlled fixture for ranges and the rule tree.
	for _, rec := range []string{
		`{"id":"flt-a","marker":"m1","status":"new","price":10,"createdAt":"2026-01-01T00:00:00.000Z","note":""}`,
		`{"id":"flt-b","marker":"m1","status":"delivered","price":20,"createdAt":"2026-01-15T00:00:00.000Z","note":"Hello"}`,
		`{"id":"flt-c","marker":"m1","status":"shipped","price":30,"createdAt":"2026-02-01T00:00:00.000Z"}`,
		`{"id":"flt-d","marker":"m1","status":"new","price":40,"createdAt":"2026-02-15T00:00:00.000Z","note":null}`,
	} {
		if rec := do(http.MethodPost, "/api/collections/brands", rec); rec.Code != 201 {
			t.Fatalf("seed fixture: %d %s", rec.Code, rec.Body)
		}
	}
	total := func(path string) float64 {
		t.Helper()
		rec := do(http.MethodGet, path, "")
		if rec.Code != 200 {
			t.Fatalf("GET %s: %d %s", path, rec.Code, rec.Body)
		}
		return decode(t, rec)["total"].(float64)
	}
	base := "/api/collections/brands?filter[marker]=m1"
	if got := total(base + "&filter[price][from]=20&filter[price][to]=30"); got != 2 {
		t.Fatalf("price range total=%v, want 2", got)
	}
	if got := total(base + "&filter[price][min]=20&filter[price][max]=30"); got != 2 {
		t.Fatalf("price min/max total=%v, want 2", got)
	}
	if got := total(base + "&filter[createdAt][from]=2026-01-15T00:00:00.000Z&filter[createdAt][to]=2026-02-01T00:00:00.000Z"); got != 2 {
		t.Fatalf("date range total=%v, want 2", got)
	}
	// Nested tree: (status=new AND price>15) OR status=shipped.
	tree := `{"type":"group","boolean":"or","rules":[` +
		`{"type":"group","boolean":"and","rules":[` +
		`{"type":"constraint","field":"status","operator":"eq","value":"new"},` +
		`{"type":"constraint","field":"price","operator":"gt","value":15}]},` +
		`{"type":"constraint","field":"status","operator":"eq","value":"shipped"}]}`
	if got := total(base + "&filter[query]=" + url.QueryEscape(tree)); got != 2 {
		t.Fatalf("tree total=%v, want 2", got)
	}
	// Relation listings accept the same parameters.
	if got := total("/api/collections/customers/customer_1/relations/orders" +
		"?filter[status][]=shipped&filter[status][]=new"); got != 1 {
		t.Fatalf("relation multi total=%v, want 1", got)
	}

	// Invalid forms are 400, never ignored.
	for _, path := range []string{
		"/api/collections/orders?filter[status][bogus]=new",
		"/api/collections/orders?filter[status][]=new" + strings.Repeat("&filter[status][]=new", 100),
		"/api/collections/orders?filter[]=new",
		"/api/collections/orders?filter[status][]=" + strings.Repeat("x", 1001),
		"/api/collections/brands?filter[price][from]=",
		"/api/collections/brands?filter[price][from]=10&filter[price][min]=20",
		"/api/collections/brands?filter[price][from]=10&filter[price][from]=20",
		"/api/collections/orders?filter[query]=" + url.QueryEscape(`{not json`),
		"/api/collections/orders?filter[query]=" + url.QueryEscape(
			`{"type":"constraint","field":"status","operator":"like","value":"new"}`),
		"/api/collections/orders?filter[query]=" + url.QueryEscape(
			`{"type":"constraint","field":"a-b","operator":"eq","value":"new"}`),
		"/api/collections/orders?filter[query]=" + url.QueryEscape(
			`{"type":"group","boolean":"xor","rules":[{"type":"constraint","field":"status","operator":"eq","value":"new"}]}`),
	} {
		if rec := do(http.MethodGet, path, ""); rec.Code != 400 {
			t.Errorf("GET %s: %d, want 400 (%s)", path, rec.Code, rec.Body)
		}
	}
	reset(t)
}

// Header stats: aggregates over the filtered set (not one page),
// groupBy counts, exact response shape, invalid params 400,
// unknown collection 404, unauthenticated 401.
func TestCollectionStatsEndpoint(t *testing.T) {
	reset(t)
	rec := do(http.MethodGet, "/api/collections/orders/stats"+
		"?agg=count,sum:totalPrice,avg:totalPrice,min:createdAt,max:createdAt"+
		"&groupBy=status&filter[status][]=delivered&filter[status][]=new", "")
	if rec.Code != 200 {
		t.Fatalf("stats: %d %s", rec.Code, rec.Body)
	}
	data := decode(t, rec)["data"].(map[string]any)
	if data["count"] != float64(42) {
		t.Fatalf("stats count=%v, want 42", data["count"])
	}
	sums := data["sums"].(map[string]any)
	avgs := data["avgs"].(map[string]any)
	if diff := sums["totalPrice"].(float64) - 81661.59; diff > 0.01 || diff < -0.01 {
		t.Fatalf("stats sum=%v", sums["totalPrice"])
	}
	if diff := avgs["totalPrice"].(float64) - sums["totalPrice"].(float64)/42; diff > 0.01 || diff < -0.01 {
		t.Fatalf("stats avg=%v", avgs["totalPrice"])
	}
	if data["mins"].(map[string]any)["createdAt"] != "2025-02-02T07:03:11.000Z" ||
		data["maxs"].(map[string]any)["createdAt"] != "2026-01-12T06:59:18.000Z" {
		t.Fatalf("stats mins/maxs=%v %v", data["mins"], data["maxs"])
	}
	groups := data["groups"].(map[string]any)["status"].(map[string]any)
	if len(groups) != 2 || groups["delivered"] != float64(25) || groups["new"] != float64(17) {
		t.Fatalf("stats groups=%v", groups)
	}

	// Range + query-builder + search narrow stats exactly like the list.
	tree := `{"type":"constraint","field":"status","operator":"neq","value":"cancelled"}`
	rec = do(http.MethodGet, "/api/collections/orders/stats?agg=sum:totalPrice"+
		"&filter[totalPrice][from]=5000&filter[query]="+url.QueryEscape(tree), "")
	data = decode(t, rec)["data"].(map[string]any)
	list := decode(t, do(http.MethodGet, "/api/collections/orders"+
		"?filter[totalPrice][from]=5000&filter[query]="+url.QueryEscape(tree), ""))
	if data["count"] != list["total"] || data["count"].(float64) == 0 {
		t.Fatalf("stats count=%v vs list total=%v", data["count"], list["total"])
	}
	// agg/groupBy repeat and comma-separate; duplicates collapse.
	data = decode(t, do(http.MethodGet, "/api/collections/orders/stats"+
		"?agg=count&agg=sum:totalPrice,sum:totalPrice&groupBy=status,shippingMethod", ""))["data"].(map[string]any)
	if data["count"] != float64(80) || len(data["sums"].(map[string]any)) != 1 ||
		len(data["groups"].(map[string]any)) != 2 {
		t.Fatalf("repeated agg/groupBy stats=%v", data)
	}
	// No agg/groupBy: count only, empty maps (never null).
	data = decode(t, do(http.MethodGet, "/api/collections/products/stats", ""))["data"].(map[string]any)
	if data["count"] != float64(36) ||
		len(data["sums"].(map[string]any)) != 0 ||
		len(data["groups"].(map[string]any)) != 0 {
		t.Fatalf("bare stats=%v", data)
	}

	for _, path := range []string{
		"/api/collections/orders/stats?agg=median:totalPrice",
		"/api/collections/orders/stats?agg=sum",
		"/api/collections/orders/stats?agg=sum:a-b",
		"/api/collections/orders/stats?agg=",
		"/api/collections/orders/stats?groupBy=a-b",
		"/api/collections/orders/stats?page=1",
		"/api/collections/orders/stats?sort=totalPrice",
		"/api/collections/orders/stats?bogus=1",
		"/api/collections/orders/stats?filter[status][bogus]=new",
	} {
		if rec := do(http.MethodGet, path, ""); rec.Code != 400 {
			t.Errorf("GET %s: %d, want 400 (%s)", path, rec.Code, rec.Body)
		}
	}
	if rec := do(http.MethodGet, "/api/collections/nope/stats", ""); rec.Code != 404 {
		t.Fatalf("stats unknown collection: %d", rec.Code)
	}
	if rec := do(http.MethodPost, "/api/collections/orders/stats", ""); rec.Code != 405 {
		t.Fatalf("stats POST: %d, want 405", rec.Code)
	}
	// Same authz as the list: 401 without a session.
	if rec := doAnon(http.MethodGet, "/api/collections/orders/stats?agg=count", ""); rec.Code != 401 {
		t.Fatalf("anon stats: %d, want 401", rec.Code)
	}
	reset(t)
}

// CSRF: cross-origin mutations are 403 even with a valid session
// (the split deployment's SameSite=None cookie would otherwise ride
// a simple cross-site POST); same-origin and headerless
// (non-browser) mutations still work.
func TestCrossOriginMutationBlocked(t *testing.T) {
	reset(t)
	post := func(origin string) int {
		r := httptest.NewRequest(http.MethodPost, "/api/state/reset", nil)
		r.AddCookie(login(nil))
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		rec := httptest.NewRecorder()
		Dispatch(rec, r)
		return rec.Code
	}
	if code := post("https://evil.example.com"); code != 403 {
		t.Fatalf("cross-origin reset: %d, want 403", code)
	}
	if code := post("http://example.com"); code != 200 {
		t.Fatalf("same-origin reset: %d, want 200", code)
	}
	if code := post(""); code != 200 {
		t.Fatalf("headerless reset: %d, want 200", code)
	}
	// Login CSRF (planting an attacker's session) is blocked too.
	r := httptest.NewRequest(http.MethodPost, "/api/auth/login",
		strings.NewReader(`{"email":"admin@filamentphp.com","password":"demo.Filament@2021!"}`))
	r.Header.Set("Origin", "https://evil.example.com")
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	if rec.Code != 403 {
		t.Fatalf("cross-origin login: %d, want 403", rec.Code)
	}
	// Oversized auth bodies are refused before credential checks.
	big := `{"email":"a@b.com","password":"` + strings.Repeat("x", 20000) + `"}`
	if rec := doAnon(http.MethodPost, "/api/auth/login", big); rec.Code != 400 {
		t.Fatalf("oversized login body: %d, want 400", rec.Code)
	}
}

// Login rate limiting: the 11th failed attempt for one
// (IP, email) inside the window is a 429 with Retry-After, refused
// before credential checking — even the correct password waits.
// A different email from the same IP is unaffected at this count.
func TestLoginRateLimited(t *testing.T) {
	body := `{"email":"ratelimit-probe@example.com","password":"wrong-password"}`
	for i := 1; i <= 10; i++ {
		if rec := doAnon(http.MethodPost, "/api/auth/login", body); rec.Code != 401 {
			t.Fatalf("failed attempt %d: %d, want 401", i, rec.Code)
		}
	}
	rec := doAnon(http.MethodPost, "/api/auth/login", body)
	if rec.Code != 429 {
		t.Fatalf("11th failed attempt: %d, want 429 (%s)", rec.Code, rec.Body)
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Fatal("429 without Retry-After")
	}
	// The seeded account (different email) still logs in: its pair
	// bucket is separate and success refunds the IP bucket.
	rec = doAnon(http.MethodPost, "/api/auth/login",
		`{"email":"admin@filamentphp.com","password":"demo.Filament@2021!"}`)
	if rec.Code != 200 {
		t.Fatalf("demo login after probe limited: %d %s", rec.Code, rec.Body)
	}
}

// A correctly signed token for a user that does not exist (deleted
// account, or issued before a store reset) is not a session: data
// endpoints agree with /api/auth/session and answer 401. Unknown
// /api/auth/* paths are not public by prefix.
func TestTokenForMissingUserIs401(t *testing.T) {
	t.Setenv("AUTH_SECRET", "test-secret-for-ghost-token")
	ghost := &http.Cookie{Name: "demo_session",
		Value: auth.IssueToken("user_ghost", auth.DemoOrganizationID, time.Now().Add(time.Hour))}
	r := httptest.NewRequest(http.MethodGet, "/api/collections/tasks?perPage=10", nil)
	r.AddCookie(ghost)
	rec := httptest.NewRecorder()
	Dispatch(rec, r)
	if rec.Code != 401 {
		t.Fatalf("ghost token data request: %d, want 401", rec.Code)
	}
	// The seeded demo user with the same signing secret passes.
	real := &http.Cookie{Name: "demo_session",
		Value: auth.IssueToken(auth.DemoUserID, auth.DemoOrganizationID, time.Now().Add(time.Hour))}
	r = httptest.NewRequest(http.MethodGet, "/api/collections/tasks?perPage=10", nil)
	r.AddCookie(real)
	rec = httptest.NewRecorder()
	Dispatch(rec, r)
	if rec.Code != 200 {
		t.Fatalf("real user token: %d, want 200 (%s)", rec.Code, rec.Body)
	}
	if rec := doAnon(http.MethodGet, "/api/auth/nope", ""); rec.Code != 401 {
		t.Fatalf("anon unknown auth path: %d, want 401", rec.Code)
	}
}
