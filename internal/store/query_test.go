package store

import (
	"strings"
	"testing"
)

func TestQueryCollectionPagination(t *testing.T) {
	Reset()
	page, known, err := QueryCollection("products", Query{Page: 2, PerPage: 10})
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	if page.Total != 36 || len(page.Data) != 10 || page.Page != 2 || page.PerPage != 10 || page.TotalPages != 4 {
		t.Fatalf("page=%+v", page)
	}
	// Last page is partial; a page past the end is empty, not an error.
	last, _, _ := QueryCollection("products", Query{Page: 4, PerPage: 10})
	if len(last.Data) != 6 {
		t.Fatalf("last page len=%d", len(last.Data))
	}
	past, _, _ := QueryCollection("products", Query{Page: 99, PerPage: 10})
	if len(past.Data) != 0 || past.Total != 36 {
		t.Fatalf("past-end page=%+v", past)
	}
	// perPage is capped at 100 and defaults to 25.
	capped, _, _ := QueryCollection("products", Query{PerPage: 500})
	if capped.PerPage != 100 {
		t.Fatalf("perPage cap=%d", capped.PerPage)
	}
	def, _, _ := QueryCollection("products", Query{})
	if def.PerPage != 25 || def.Page != 1 {
		t.Fatalf("defaults page=%d perPage=%d", def.Page, def.PerPage)
	}
	if _, known, _ := QueryCollection("nope", Query{}); known {
		t.Fatal("unknown collection reported known")
	}
}

func TestQueryCollectionFilterSortSearch(t *testing.T) {
	Reset()
	// Filter: exact match on the field's text form.
	page, _, err := QueryCollection("orders", Query{Filters: map[string]string{"status": "delivered"}})
	if err != nil {
		t.Fatal(err)
	}
	if page.Total != 25 {
		t.Fatalf("delivered total=%d, want 25", page.Total)
	}
	for _, raw := range page.Data {
		if raw.(map[string]any)["status"] != "delivered" {
			t.Fatalf("filter leaked %+v", raw)
		}
	}
	// Sort desc by a numeric field: highest price first.
	page, _, _ = QueryCollection("products", Query{Sort: "price", Dir: "desc", PerPage: 3})
	prices := []float64{}
	for _, raw := range page.Data {
		prices = append(prices, raw.(map[string]any)["price"].(float64))
	}
	if !(prices[0] >= prices[1] && prices[1] >= prices[2]) || prices[0] != 886.56 {
		t.Fatalf("sort desc prices=%v", prices)
	}
	// Search: case-insensitive substring over record fields.
	Put("products", "query_search_1", map[string]any{"name": "Zebra Query Widget"})
	defer Delete("products", "query_search_1")
	page, _, _ = QueryCollection("products", Query{Search: "zebra query"})
	if page.Total != 1 || page.Data[0].(map[string]any)["id"] != "query_search_1" {
		t.Fatalf("search page=%+v", page)
	}
	// Invalid field names and directions are rejected, not ignored.
	for _, q := range []Query{
		{Sort: "price; DROP TABLE records"},
		{Sort: "price", Dir: "sideways"},
		{Filters: map[string]string{"a-b": "x"}},
	} {
		if _, _, err := QueryCollection("products", q); err == nil {
			t.Errorf("query %+v accepted", q)
		}
	}
}

func TestPatchMerges(t *testing.T) {
	Reset()
	Put("brands", "patch_1", map[string]any{"name": "Before", "slug": "before", "position": float64(1)})
	defer Delete("brands", "patch_1")
	rec, ok := Patch("brands", "patch_1", map[string]any{"name": "After", "id": "hijack"})
	if !ok {
		t.Fatal("patch failed")
	}
	if rec["name"] != "After" || rec["slug"] != "before" || rec["position"] != float64(1) {
		t.Fatalf("merge wrong: %+v", rec)
	}
	if rec["id"] != "patch_1" {
		t.Fatalf("id mutated: %+v", rec["id"])
	}
	if _, ok := Patch("brands", "missing", map[string]any{}); ok {
		t.Fatal("patch of missing record reported ok")
	}
	if _, ok := Patch("nope", "patch_1", map[string]any{}); ok {
		t.Fatal("patch of unknown collection reported ok")
	}
}

func TestRelation(t *testing.T) {
	Reset()
	// FK convention: orders.customerId == customer id.
	page, known, err := Relation("customers", "customer_1", "orders", Query{})
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	if page.Total != 1 || page.Data[0].(map[string]any)["id"] != "order_47" {
		t.Fatalf("customer orders=%+v", page)
	}
	// Parent id-array: customers.addressIds lists the addresses.
	page, known, _ = Relation("customers", "customer_1", "addresses", Query{})
	if !known || page.Total != 1 || page.Data[0].(map[string]any)["id"] != "address_20" {
		t.Fatalf("customer addresses=%+v known=%v", page, known)
	}
	// Child id-array: users.teamIds contains the team id.
	teamID := ""
	for id := range Load()["entities"].(map[string]any)["teams"].(map[string]any) {
		teamID = id
	}
	page, known, _ = Relation("teams", teamID, "users", Query{})
	if !known || page.Total != 1 {
		t.Fatalf("team users=%+v known=%v", page, known)
	}
	// Pagination applies to relations too.
	page, _, _ = Relation("customers", "customer_1", "orders", Query{PerPage: 1, Page: 2})
	if page.Total != 1 || len(page.Data) != 0 || page.TotalPages != 1 {
		t.Fatalf("relation page 2=%+v", page)
	}
	// Unknown parent collection, relation, or parent record: not known.
	for _, args := range [][3]string{
		{"nope", "customer_1", "orders"},
		{"customers", "customer_1", "nope"},
		{"customers", "missing", "orders"},
	} {
		if _, known, _ := Relation(args[0], args[1], args[2], Query{}); known {
			t.Errorf("relation %v reported known", args)
		}
	}
}

func TestStatsAndGroupStats(t *testing.T) {
	Reset()
	counts := Stats()
	if len(counts) != 23 || counts["products"] != 36 || counts["orders"] != 80 {
		t.Fatalf("stats=%v", counts)
	}
	groups, known, err := GroupStats("orders", "status", "totalPrice")
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	byValue := map[string]GroupStat{}
	for _, g := range groups {
		byValue[g.Value.(string)] = g
	}
	if byValue["delivered"].Count != 25 || byValue["new"].Count != 17 {
		t.Fatalf("groups=%+v", groups)
	}
	if byValue["delivered"].Sum == nil || *byValue["delivered"].Sum <= 0 {
		t.Fatalf("delivered sum=%v", byValue["delivered"].Sum)
	}
	// Without sum, no sum is reported.
	groups, _, _ = GroupStats("orders", "status", "")
	if groups[0].Sum != nil {
		t.Fatal("sum reported without sum field")
	}
	if _, known, _ := GroupStats("nope", "status", ""); known {
		t.Fatal("unknown collection reported known")
	}
	if _, _, err := GroupStats("orders", "status; DROP", ""); err == nil {
		t.Fatal("invalid groupBy accepted")
	}
}

func TestBuildQuerySQL(t *testing.T) {
	q := Query{
		Page: 3, PerPage: 10, Search: "Wid%get", Sort: "price", Dir: "desc",
		Filters: map[string]string{"status": "new", "brandId": "brand_5"},
	}
	countSQL, dataSQL, args := buildQuerySQL("products", q, nil)
	for _, want := range []string{
		"collection = $1",
		"data->>'brandId' = $2",
		"data->>'status' = $3",
		`data::text ILIKE $4 ESCAPE '\'`,
		"ORDER BY (CASE WHEN jsonb_typeof(data->'price') = 'number'",
		"(data->>'price') DESC NULLS LAST",
		"LIMIT $5 OFFSET $6",
	} {
		if !strings.Contains(dataSQL, want) {
			t.Errorf("dataSQL missing %q:\n%s", want, dataSQL)
		}
	}
	if !strings.HasPrefix(countSQL, "SELECT COUNT(*) FROM records WHERE collection = $1") {
		t.Errorf("countSQL=%s", countSQL)
	}
	// Values are bound, never interpolated; LIKE wildcards escaped.
	if strings.Contains(dataSQL, "brand_5") || strings.Contains(dataSQL, "Wid") {
		t.Errorf("value interpolated into SQL: %s", dataSQL)
	}
	if args[3] != `%Wid\%get%` || args[4] != 10 || args[5] != 20 {
		t.Errorf("args=%v", args)
	}

	// Relation SQL carries the FK / id-array / parent-list branches.
	rel := &relationSpec{
		fkField: "customerId", fkArrayField: "customerIds",
		parentID: "customer_1", childIDs: []string{"order_1"},
	}
	_, dataSQL, args = buildQuerySQL("orders", Query{Page: 1, PerPage: 25}, rel)
	for _, want := range []string{
		"data->>'customerId' = $2",
		"data->'customerIds' @> to_jsonb($3::text)",
		"id = ANY($4::text[])",
	} {
		if !strings.Contains(dataSQL, want) {
			t.Errorf("relation SQL missing %q:\n%s", want, dataSQL)
		}
	}
	if args[1] != "customer_1" || args[3].([]string)[0] != "order_1" {
		t.Errorf("relation args=%v", args)
	}
}

func TestSingular(t *testing.T) {
	for coll, want := range map[string]string{
		"orders":            "order",
		"orderItems":        "orderItem",
		"addresses":         "address",
		"productCategories": "productCategory",
		"expenseLines":      "expenseLine",
		"teams":             "team",
		"users":             "user",
	} {
		if got := Singular(coll); got != want {
			t.Errorf("Singular(%q)=%q, want %q", coll, got, want)
		}
	}
}

func TestMergeRecords(t *testing.T) {
	e := Envelope{"entities": map[string]any{
		"products": map[string]any{"stale": map[string]any{"id": "stale"}},
		"brands":   map[string]any{"brand_1": map[string]any{"id": "brand_1"}},
	}}
	mergeRecords(e, map[recordKey]any{
		{"products", "product_1"}: map[string]any{"id": "product_1"},
	})
	ents := e["entities"].(map[string]any)
	products := ents["products"].(map[string]any)
	if _, ok := products["product_1"]; !ok {
		t.Fatal("records row missing after merge")
	}
	if _, ok := products["stale"]; ok {
		t.Fatal("stale envelope record survived merge")
	}
	// A collection absent from records is emptied, not resurrected.
	if len(ents["brands"].(map[string]any)) != 0 {
		t.Fatal("brands not emptied by merge")
	}
}

func TestNotificationsUnreadAndLimit(t *testing.T) {
	Reset()
	if got := Notifications(false, 0); len(got) != 12 {
		t.Fatalf("all notifications=%d", len(got))
	}
	if got := Notifications(true, 0); len(got) != 4 {
		t.Fatalf("unread notifications=%d, want 4", len(got))
	}
	if got := Notifications(false, 3); len(got) != 3 {
		t.Fatalf("limited notifications=%d", len(got))
	}
}
