// Package pgintegration runs the Go API against a real PostgreSQL
// server (not PGlite, not the in-memory seed). It is skipped
// unless FILAMENT_TEST_POSTGRES_URL points at an isolated test
// database, e.g. an initdb cluster in /tmp:
//
//	initdb -D /tmp/pgtest/data -U postgres --auth=trust
//	postgres -D /tmp/pgtest/data -p 55432 -k /tmp/pgtest &
//	createdb -h /tmp/pgtest -p 55432 -U postgres filament_test
//	FILAMENT_TEST_POSTGRES_URL='postgres://postgres@/filament_test?host=/tmp/pgtest&port=55432&sslmode=disable' \
//	  go test ./internal/pgintegration/ -count=1 -v
//
// The test resets both seeded organizations first, so it is
// repeatable against the same isolated database. Never point it
// at a production database: resets reseed demo data.
package pgintegration

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"filament-ui-react-demo/internal/api"
	"filament-ui-react-demo/internal/db"
)

func TestMain(m *testing.M) {
	if url := os.Getenv("FILAMENT_TEST_POSTGRES_URL"); url != "" {
		// Must be set before the first db.Pool() call.
		os.Setenv("DATABASE_URL", url)
		if os.Getenv("AUTH_SECRET") == "" {
			os.Setenv("AUTH_SECRET", "pgintegration-test-secret")
		}
	}
	os.Exit(m.Run())
}

func do(t *testing.T, method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	var r *http.Request
	if body != "" {
		r = httptest.NewRequest(method, path, strings.NewReader(body))
	} else {
		r = httptest.NewRequest(method, path, nil)
	}
	if cookie != nil {
		r.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	api.Dispatch(rec, r)
	return rec
}

func login(t *testing.T, email string) *http.Cookie {
	t.Helper()
	rec := do(t, http.MethodPost, "/api/auth/login",
		`{"email":"`+email+`","password":"demo.Filament@2021!"}`, nil)
	if rec.Code != 200 {
		t.Fatalf("login %s against postgres: %d %s", email, rec.Code, rec.Body)
	}
	for _, c := range rec.Result().Cookies() {
		if c.Name == "demo_session" {
			return c
		}
	}
	t.Fatalf("login %s set no cookie", email)
	return nil
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode %q: %v", rec.Body, err)
	}
	return body
}

func TestPostgresAPIAndTenantIsolation(t *testing.T) {
	if os.Getenv("FILAMENT_TEST_POSTGRES_URL") == "" {
		t.Skip("FILAMENT_TEST_POSTGRES_URL not set; skipping real-Postgres integration test")
	}
	// Health proves the SQL backend, not memory-seed.
	if rec := do(t, http.MethodGet, "/api/health", "", nil); !strings.Contains(rec.Body.String(), `"backend":"postgres"`) {
		t.Fatalf("health is not postgres-backed: %d %s", rec.Code, rec.Body)
	}
	demo := login(t, "admin@filamentphp.com")
	globex := login(t, "admin@globex.example.com")
	for _, cookie := range []*http.Cookie{demo, globex} {
		if rec := do(t, http.MethodPost, "/api/state/reset", "", cookie); rec.Code != 200 {
			t.Fatalf("reset: %d %s", rec.Code, rec.Body)
		}
	}

	// List + pagination + filter + sort + search in SQL.
	body := decode(t, do(t, http.MethodGet, "/api/collections/tasks?page=2&perPage=10&include=project,assignee&fields=title,status", "", demo))
	if body["total"] != float64(60) || len(body["data"].([]any)) != 10 {
		t.Fatalf("tasks page: %v", body["total"])
	}
	body = decode(t, do(t, http.MethodGet, "/api/collections/orders?filter[status]=delivered&perPage=1", "", demo))
	if body["total"] != float64(25) {
		t.Fatalf("delivered orders total=%v, want 25", body["total"])
	}
	body = decode(t, do(t, http.MethodGet, "/api/collections/products?search=Globex%20Widget", "", demo))
	if body["total"] != float64(0) {
		t.Fatalf("demo SQL search leaked globex product: %v", body["total"])
	}
	body = decode(t, do(t, http.MethodGet, "/api/collections/products?search=Globex%20Widget", "", globex))
	if body["total"] != float64(1) {
		t.Fatalf("globex SQL search total=%v, want 1", body["total"])
	}
	// Stats / group stats / counts in SQL.
	body = decode(t, do(t, http.MethodGet, "/api/collections/orders/stats?groupBy=status&agg=sum:totalPrice", "", demo))
	if body["data"].(map[string]any)["count"] != float64(80) {
		t.Fatalf("demo order stats=%v", body["data"])
	}
	body = decode(t, do(t, http.MethodGet, "/api/stats", "", globex))
	if body["data"].(map[string]any)["products"] != float64(1) {
		t.Fatalf("globex stats=%v", body["data"])
	}
	// Relations + include labels, tenant-scoped.
	body = decode(t, do(t, http.MethodGet, "/api/collections/customers/customer_globex/relations/orders", "", globex))
	if body["total"] != float64(1) {
		t.Fatalf("globex relation total=%v", body["total"])
	}
	if rec := do(t, http.MethodGet, "/api/collections/customers/customer_globex/relations/orders", "", demo); rec.Code != 404 {
		t.Fatalf("cross-tenant relation = %d, want 404", rec.Code)
	}
	// Cross-tenant IDOR on the SQL path.
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/collections/products/product_globex", ""},
		{http.MethodPatch, "/api/collections/products/product_globex", `{"name":"Pwned"}`},
		{http.MethodPut, "/api/collections/products/product_globex", `{"name":"Pwned"}`},
		{http.MethodDelete, "/api/collections/products/product_globex", ""},
	} {
		if rec := do(t, tc.method, tc.path, tc.body, demo); rec.Code != 404 {
			t.Errorf("demo %s %s = %d, want 404", tc.method, tc.path, rec.Code)
		}
	}
	if rec := do(t, http.MethodGet, "/api/search?q=Globex%20Widget", "", demo); strings.Contains(rec.Body.String(), "product_globex") {
		t.Fatalf("global search leaked: %s", rec.Body)
	}
	if rec := do(t, http.MethodGet, "/api/notifications", "", demo); strings.Contains(rec.Body.String(), "Globex") {
		t.Fatalf("notifications leaked: %s", rec.Body)
	}
	// Write + read back through Postgres, then clean up.
	if rec := do(t, http.MethodPost, "/api/collections/brands", `{"id":"brand_pg_test","name":"PG Test Brand"}`, demo); rec.Code != 201 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, http.MethodGet, "/api/collections/brands/brand_pg_test", "", globex); rec.Code != 404 {
		t.Fatalf("globex read demo brand = %d, want 404", rec.Code)
	}
	if rec := do(t, http.MethodDelete, "/api/collections/brands/brand_pg_test", "", demo); rec.Code != 200 {
		t.Fatalf("delete: %d %s", rec.Code, rec.Body)
	}

	// Per-tenant ids on the SQL path: creating a record with an id
	// the other organization owns succeeds in the caller's
	// organization (201, no 409 existence oracle), both records
	// coexist under the widened PK, and deleting the caller's copy
	// leaves the other organization's untouched.
	if rec := do(t, http.MethodPost, "/api/collections/products", `{"id":"product_globex","name":"Demo Copy"}`, demo); rec.Code != 201 {
		t.Fatalf("same-id create: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, http.MethodGet, "/api/collections/products/product_globex", "", globex); rec.Code != 200 || !strings.Contains(rec.Body.String(), "Globex Widget") {
		t.Fatalf("globex product after same-id create: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, http.MethodDelete, "/api/collections/products/product_globex", "", demo); rec.Code != 200 {
		t.Fatalf("delete same-id copy: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, http.MethodGet, "/api/collections/products/product_globex", "", globex); rec.Code != 200 {
		t.Fatalf("globex product after demo delete: %d", rec.Code)
	}

	// The tenant column itself: both organizations present, and
	// the demo org holds the full seed while globex holds only
	// its seeded records.
	pool := db.Pool()
	if pool == nil {
		t.Fatal("db pool is nil in postgres integration test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	counts := map[string]int{}
	rows, err := pool.Query(ctx, `SELECT organization_id, COUNT(*) FROM records GROUP BY organization_id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var org string
		var n int
		if err := rows.Scan(&org, &n); err != nil {
			t.Fatal(err)
		}
		counts[org] = n
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	t.Logf("records per organization: %v", counts)
	if counts["team_1"] < 1000 || counts["team_2"] == 0 || counts["team_2"] > 50 {
		t.Fatalf("unexpected per-organization record counts: %v", counts)
	}
	var version string
	if err := pool.QueryRow(ctx, `SELECT version()`).Scan(&version); err != nil {
		t.Fatal(err)
	}
	t.Logf("postgres version: %s", version)
}
