package store

import (
	"math"
	"strings"
	"testing"
)

func TestQueryCollectionPagination(t *testing.T) {
	Reset(DefaultOrganizationID)
	page, known, err := QueryCollection(DefaultOrganizationID, "products", Query{Page: 2, PerPage: 10})
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	if page.Total != 72 || len(page.Data) != 10 || page.Page != 2 || page.PerPage != 10 || page.TotalPages != 8 {
		t.Fatalf("page=%+v", page)
	}
	// Last page is partial; a page past the end is empty, not an error.
	last, _, _ := QueryCollection(DefaultOrganizationID, "products", Query{Page: 8, PerPage: 10})
	if len(last.Data) != 2 {
		t.Fatalf("last page len=%d", len(last.Data))
	}
	past, _, _ := QueryCollection(DefaultOrganizationID, "products", Query{Page: 99, PerPage: 10})
	if len(past.Data) != 0 || past.Total != 72 {
		t.Fatalf("past-end page=%+v", past)
	}
	// perPage above 100 is invalid, not capped; default is 25.
	if _, _, err := QueryCollection(DefaultOrganizationID, "products", Query{PerPage: 500}); err == nil {
		t.Fatal("perPage=500 accepted, want invalid-query error")
	}
	def, _, _ := QueryCollection(DefaultOrganizationID, "products", Query{})
	if def.PerPage != 25 || def.Page != 1 {
		t.Fatalf("defaults page=%d perPage=%d", def.Page, def.PerPage)
	}
	if _, known, _ := QueryCollection(DefaultOrganizationID, "nope", Query{}); known {
		t.Fatal("unknown collection reported known")
	}
}

func TestQueryCollectionFilterSortSearch(t *testing.T) {
	Reset(DefaultOrganizationID)
	// Filter: exact match on the field's text form.
	page, _, err := QueryCollection(DefaultOrganizationID, "orders", Query{Filters: map[string]string{"status": "delivered"}})
	if err != nil {
		t.Fatal(err)
	}
	if page.Total != 120 {
		t.Fatalf("delivered total=%d, want 120", page.Total)
	}
	for _, raw := range page.Data {
		if raw.(map[string]any)["status"] != "delivered" {
			t.Fatalf("filter leaked %+v", raw)
		}
	}
	// Sort desc by a numeric field: highest price first.
	page, _, _ = QueryCollection(DefaultOrganizationID, "products", Query{Sort: "price", Dir: "desc", PerPage: 3})
	prices := []float64{}
	for _, raw := range page.Data {
		prices = append(prices, raw.(map[string]any)["price"].(float64))
	}
	if !(prices[0] >= prices[1] && prices[1] >= prices[2]) || prices[0] != 877.71 {
		t.Fatalf("sort desc prices=%v", prices)
	}
	// Search: case-insensitive substring over record fields.
	Put(DefaultOrganizationID, "products", "query_search_1", map[string]any{"name": "Zebra Query Widget"})
	defer Delete(DefaultOrganizationID, "products", "query_search_1")
	page, _, _ = QueryCollection(DefaultOrganizationID, "products", Query{Search: "zebra query"})
	if page.Total != 1 || page.Data[0].(map[string]any)["id"] != "query_search_1" {
		t.Fatalf("search page=%+v", page)
	}
	// Invalid field names and directions are rejected, not ignored.
	for _, q := range []Query{
		{Sort: "price; DROP TABLE records"},
		{Sort: "price", Dir: "sideways"},
		{Filters: map[string]string{"a-b": "x"}},
	} {
		if _, _, err := QueryCollection(DefaultOrganizationID, "products", q); err == nil {
			t.Errorf("query %+v accepted", q)
		}
	}
}

func TestPatchMerges(t *testing.T) {
	Reset(DefaultOrganizationID)
	Put(DefaultOrganizationID, "brands", "patch_1", map[string]any{"name": "Before", "slug": "before", "position": float64(1)})
	defer Delete(DefaultOrganizationID, "brands", "patch_1")
	rec, ok := Patch(DefaultOrganizationID, "brands", "patch_1", map[string]any{"name": "After", "id": "hijack"})
	if !ok {
		t.Fatal("patch failed")
	}
	if rec["name"] != "After" || rec["slug"] != "before" || rec["position"] != float64(1) {
		t.Fatalf("merge wrong: %+v", rec)
	}
	if rec["id"] != "patch_1" {
		t.Fatalf("id mutated: %+v", rec["id"])
	}
	if _, ok := Patch(DefaultOrganizationID, "brands", "missing", map[string]any{}); ok {
		t.Fatal("patch of missing record reported ok")
	}
	if _, ok := Patch(DefaultOrganizationID, "nope", "patch_1", map[string]any{}); ok {
		t.Fatal("patch of unknown collection reported ok")
	}
}

func TestRelation(t *testing.T) {
	Reset(DefaultOrganizationID)
	// FK convention: orders.customerId == customer id.
	page, known, err := Relation(DefaultOrganizationID, "customers", "customer_96", "orders", Query{})
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	if page.Total != 4 {
		t.Fatalf("customer orders=%+v", page)
	}
	// Parent id-array: customers.addressIds lists the addresses.
	page, known, _ = Relation(DefaultOrganizationID, "customers", "customer_1", "addresses", Query{})
	if !known || page.Total != 2 || page.Data[0].(map[string]any)["id"] != "address_20" {
		t.Fatalf("customer addresses=%+v known=%v", page, known)
	}
	// Child id-array: users.teamIds contains the team id.
	teamID := DefaultOrganizationID
	page, known, _ = Relation(DefaultOrganizationID, "teams", teamID, "users", Query{})
	if !known || page.Total != 1 {
		t.Fatalf("team users=%+v known=%v", page, known)
	}
	// Pagination applies to relations too.
	page, _, _ = Relation(DefaultOrganizationID, "customers", "customer_96", "orders", Query{PerPage: 1, Page: 2})
	if page.Total != 4 || len(page.Data) != 1 || page.TotalPages != 4 {
		t.Fatalf("relation page 2=%+v", page)
	}
	// Unknown parent collection, relation, or parent record: not known.
	for _, args := range [][3]string{
		{"nope", "customer_1", "orders"},
		{"customers", "customer_1", "nope"},
		{"customers", "missing", "orders"},
	} {
		if _, known, _ := Relation(DefaultOrganizationID, args[0], args[1], args[2], Query{}); known {
			t.Errorf("relation %v reported known", args)
		}
	}
}

func TestStatsAndGroupStats(t *testing.T) {
	Reset(DefaultOrganizationID)
	counts := Stats(DefaultOrganizationID)
	if len(counts) != 23 || counts["products"] != 72 || counts["orders"] != 320 {
		t.Fatalf("stats=%v", counts)
	}
	groups, known, err := GroupStats(DefaultOrganizationID, "orders", "status", "totalPrice")
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	byValue := map[string]GroupStat{}
	for _, g := range groups {
		byValue[g.Value.(string)] = g
	}
	if byValue["delivered"].Count != 120 || byValue["new"].Count != 66 {
		t.Fatalf("groups=%+v", groups)
	}
	if byValue["delivered"].Sum == nil || *byValue["delivered"].Sum <= 0 {
		t.Fatalf("delivered sum=%v", byValue["delivered"].Sum)
	}
	// Without sum, no sum is reported.
	groups, _, _ = GroupStats(DefaultOrganizationID, "orders", "status", "")
	if groups[0].Sum != nil {
		t.Fatal("sum reported without sum field")
	}
	if _, known, _ := GroupStats(DefaultOrganizationID, "nope", "status", ""); known {
		t.Fatal("unknown collection reported known")
	}
	if _, _, err := GroupStats(DefaultOrganizationID, "orders", "status; DROP", ""); err == nil {
		t.Fatal("invalid groupBy accepted")
	}
}

func TestBuildQuerySQL(t *testing.T) {
	q := Query{
		Page: 3, PerPage: 10, Search: "Wid%get", Sort: "price", Dir: "desc",
		Filters: map[string]string{"status": "new", "brandId": "brand_5"},
	}
	countSQL, dataSQL, args := buildQuerySQL(DefaultOrganizationID, "products", q, nil, nil)
	for _, want := range []string{
		"r.collection = $1 AND r.organization_id = $2",
		"r.data->>'brandId' = $3",
		"r.data->>'status' = $4",
		`data::text ILIKE $5 ESCAPE '\'`,
		"ORDER BY (CASE WHEN jsonb_typeof(r.data->'price') = 'number'",
		"(r.data->>'price') DESC NULLS LAST",
		"LIMIT $6 OFFSET $7",
	} {
		if !strings.Contains(dataSQL, want) {
			t.Errorf("dataSQL missing %q:\n%s", want, dataSQL)
		}
	}
	if !strings.HasPrefix(countSQL, "SELECT COUNT(*) FROM records r WHERE r.collection = $1") {
		t.Errorf("countSQL=%s", countSQL)
	}
	// Values are bound, never interpolated; LIKE wildcards escaped.
	if strings.Contains(dataSQL, "brand_5") || strings.Contains(dataSQL, "Wid") {
		t.Errorf("value interpolated into SQL: %s", dataSQL)
	}
	if args[1] != DefaultOrganizationID || args[4] != `%Wid\%get%` || args[5] != 10 || args[6] != int64(20) {
		t.Errorf("args=%v", args)
	}

	// Relation SQL carries the FK / id-array / parent-list branches.
	rel := &relationSpec{
		fkField: "customerId", fkArrayField: "customerIds",
		parentID: "customer_1", childIDs: []string{"order_1"},
	}
	_, dataSQL, args = buildQuerySQL(DefaultOrganizationID, "orders", Query{Page: 1, PerPage: 25}, rel, nil)
	for _, want := range []string{
		"r.data->>'customerId' = $3",
		"r.data->'customerIds' @> to_jsonb($4::text)",
		"id = ANY($5::text[])",
	} {
		if !strings.Contains(dataSQL, want) {
			t.Errorf("relation SQL missing %q:\n%s", want, dataSQL)
		}
	}
	if args[2] != "customer_1" || args[4].([]string)[0] != "order_1" {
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
		{"products", DefaultOrganizationID, "product_1"}: map[string]any{"id": "product_1"},
	})
	ents := e["entities"].(map[string]any)
	products := ents["products"].(map[string]any)
	if _, ok := products[mapKey(DefaultOrganizationID, "product_1")]; !ok {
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
	Reset(DefaultOrganizationID)
	if got := Notifications(DefaultOrganizationID, "user_1", false, 0); len(got) != 12 {
		t.Fatalf("all notifications=%d", len(got))
	}
	if got := Notifications(DefaultOrganizationID, "user_1", true, 0); len(got) != 4 {
		t.Fatalf("unread notifications=%d, want 4", len(got))
	}
	if got := Notifications(DefaultOrganizationID, "user_1", false, 3); len(got) != 3 {
		t.Fatalf("limited notifications=%d", len(got))
	}
}

// Include labels: resolved server-side, batched (query count is
// constant regardless of page size — no N+1), searchable and
// sortable by label, DTO-projected with fields.
func TestIncludeLabelsBatchedAndProjected(t *testing.T) {
	Reset(DefaultOrganizationID)
	ResetQueryCount()
	page, known, err := QueryCollection(DefaultOrganizationID, "tasks", Query{
		Page: 1, PerPage: 10,
		Include: []string{"project", "assignee"},
		Fields:  []string{"title", "status", "projectId", "assignedTo"},
	})
	if err != nil || !known || len(page.Data) != 10 || page.Total != 180 {
		t.Fatalf("known=%v err=%v rows=%d total=%d", known, err, len(page.Data), page.Total)
	}
	// 1 collection pass + 1 batched label pass for 10 rows.
	if got := QueryCount(); got != 2 {
		t.Fatalf("query count=%d, want 2 (no N+1)", got)
	}
	for _, raw := range page.Data {
		row := raw.(map[string]any)
		if len(row) != 7 { // id + 4 fields + projectName + assigneeName
			t.Fatalf("DTO not projected: %v", row)
		}
		if row["projectName"] == "" {
			t.Fatalf("missing projectName: %v", row)
		}
	}
	// Same count at perPage=50: batching, not per-row lookups.
	ResetQueryCount()
	if _, _, err := QueryCollection(DefaultOrganizationID, "tasks", Query{
		PerPage: 50, Include: []string{"project", "assignee"},
	}); err != nil {
		t.Fatal(err)
	}
	if got := QueryCount(); got != 2 {
		t.Fatalf("query count at perPage=50: %d, want 2", got)
	}
	// Unknown include is invalid.
	if _, _, err := QueryCollection(DefaultOrganizationID, "tasks", Query{Include: []string{"nope"}}); err == nil {
		t.Fatal("unknown include accepted")
	}
	// Sort by joined label.
	sorted, _, err := QueryCollection(DefaultOrganizationID, "tasks", Query{
		PerPage: 10, Include: []string{"project"}, Sort: "projectName", Dir: "asc",
	})
	if err != nil {
		t.Fatal(err)
	}
	prev := ""
	for _, raw := range sorted.Data {
		name := raw.(map[string]any)["projectName"].(string)
		if name < prev {
			t.Fatalf("label sort broken: %q after %q", name, prev)
		}
		prev = name
	}
	// SQL shape: labels come from JOINs in the page query itself.
	_, dataSQL, _ := buildQuerySQL(DefaultOrganizationID, "tasks",
		Query{Page: 1, PerPage: 10, Sort: "projectName"},
		nil, []BelongsTo{{"project", "projects", "projectId"}, {"assignee", "employees", "assignedTo"}})
	for _, want := range []string{
		"LEFT JOIN records j0", "LEFT JOIN records j1",
		"jsonb_build_object('projectName'", "'assigneeName'",
		"ORDER BY COALESCE(j0.data->>'name', '') ASC",
	} {
		if !strings.Contains(dataSQL, want) {
			t.Errorf("dataSQL missing %q:\n%s", want, dataSQL)
		}
	}
}

func TestOptionsAndBadgeCounts(t *testing.T) {
	Reset(DefaultOrganizationID)
	opts, total, known, err := Options(DefaultOrganizationID, "employees", "", 5, "")
	if err != nil || !known || len(opts) != 5 || total != 80 {
		t.Fatalf("opts=%d total=%d known=%v err=%v", len(opts), total, known, err)
	}
	// Query narrows by label substring.
	one, total, _, _ := Options(DefaultOrganizationID, "projects", opts[0].Label[:1], 50, "")
	_ = one
	if total < 1 {
		t.Fatal("options query matched nothing")
	}
	if _, _, known, _ := Options(DefaultOrganizationID, "nope", "", 5, ""); known {
		t.Fatal("unknown collection options reported known")
	}
	badges := BadgeCounts(DefaultOrganizationID)
	if len(badges) != 6 {
		t.Fatalf("badges=%v", badges)
	}
}

// seedFilterFixture puts four controlled records in brands, all
// carrying marker=m1 so scalar+non-scalar predicates can isolate
// them from the seeded brands.
func seedFilterFixture(t *testing.T) {
	t.Helper()
	Reset(DefaultOrganizationID)
	for id, rec := range map[string]map[string]any{
		"flt_a": {"marker": "m1", "status": "new", "price": float64(10),
			"createdAt": "2026-01-01T00:00:00.000Z", "note": ""},
		"flt_b": {"marker": "m1", "status": "delivered", "price": float64(20),
			"createdAt": "2026-01-15T00:00:00.000Z", "note": "Hello World"},
		"flt_c": {"marker": "m1", "status": "shipped", "price": float64(30),
			"createdAt": "2026-02-01T00:00:00.000Z"},
		"flt_d": {"marker": "m1", "status": "new", "price": float64(40),
			"createdAt": "2026-02-15T00:00:00.000Z", "note": nil},
	} {
		Put(DefaultOrganizationID, "brands", id, rec)
	}
}

func queryTotal(t *testing.T, coll string, q Query) int {
	t.Helper()
	page, known, err := QueryCollection(DefaultOrganizationID, coll, q)
	if err != nil || !known {
		t.Fatalf("known=%v err=%v query=%+v", known, err, q)
	}
	return page.Total
}

func TestNonScalarFiltersMemory(t *testing.T) {
	seedFilterFixture(t)
	marker := map[string]string{"marker": "m1"}

	// Multi-select (IN) composes with the scalar filter.
	if got := queryTotal(t, "brands", Query{
		Filters:      marker,
		MultiFilters: map[string][]string{"status": {"new", "delivered"}},
	}); got != 3 {
		t.Fatalf("multi IN total=%d, want 3", got)
	}
	// Seed-scale multi: delivered (120) + new (66).
	if got := queryTotal(t, "orders", Query{
		MultiFilters: map[string][]string{"status": {"delivered", "new"}},
	}); got != 186 {
		t.Fatalf("orders multi total=%d, want 186", got)
	}

	// Number range, inclusive on both ends.
	if got := queryTotal(t, "brands", Query{
		Filters:      marker,
		RangeFilters: map[string]RangeFilter{"price": {From: "20", HasFrom: true, To: "30", HasTo: true}},
	}); got != 2 {
		t.Fatalf("price range total=%d, want 2", got)
	}
	// One-sided range.
	if got := queryTotal(t, "brands", Query{
		Filters:      marker,
		RangeFilters: map[string]RangeFilter{"price": {From: "35", HasFrom: true}},
	}); got != 1 {
		t.Fatalf("price from-only total=%d, want 1", got)
	}
	// Date range compares ISO strings chronologically.
	if got := queryTotal(t, "brands", Query{
		Filters: marker,
		RangeFilters: map[string]RangeFilter{"createdAt": {
			From: "2026-01-15T00:00:00.000Z", HasFrom: true,
			To: "2026-02-01T00:00:00.000Z", HasTo: true}},
	}); got != 2 {
		t.Fatalf("date range total=%d, want 2", got)
	}

	// Query-builder: nested (status=new AND price>15) OR shipped,
	// on top of the scalar marker filter -> flt_d + flt_c.
	tree, err := ParseQueryFilter(`{"type":"group","boolean":"or","rules":[
		{"type":"group","boolean":"and","rules":[
			{"type":"constraint","field":"status","operator":"eq","value":"new"},
			{"type":"constraint","field":"price","operator":"gt","value":15}]},
		{"type":"constraint","field":"status","operator":"eq","value":"shipped"}]}`)
	if err != nil {
		t.Fatal(err)
	}
	if got := queryTotal(t, "brands", Query{Filters: marker, QueryFilter: tree}); got != 2 {
		t.Fatalf("nested tree total=%d, want 2", got)
	}

	// Remaining operators, each against the fixture.
	for name, raw := range map[string]string{
		"neq":        `{"type":"constraint","field":"status","operator":"neq","value":"new"}`,
		"in":         `{"type":"constraint","field":"status","operator":"in","value":["new","shipped"]}`,
		"contains":   `{"type":"constraint","field":"note","operator":"contains","value":"hello"}`,
		"isEmpty":    `{"type":"constraint","field":"note","operator":"isEmpty"}`,
		"isNotEmpty": `{"type":"constraint","field":"note","operator":"isNotEmpty"}`,
		"gte":        `{"type":"constraint","field":"price","operator":"gte","value":30}`,
		"lt":         `{"type":"constraint","field":"price","operator":"lt","value":"20"}`,
		"lte-date":   `{"type":"constraint","field":"createdAt","operator":"lte","value":"2026-01-15T00:00:00.000Z"}`,
	} {
		want := map[string]int{
			"neq": 2, "in": 3, "contains": 1, "isEmpty": 3,
			"isNotEmpty": 1, "gte": 2, "lt": 1, "lte-date": 2,
		}[name]
		node, err := ParseQueryFilter(raw)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if got := queryTotal(t, "brands", Query{Filters: marker, QueryFilter: node}); got != want {
			t.Errorf("%s total=%d, want %d", name, got, want)
		}
	}

	// Relation listings share the same predicates: customer_96
	// has one shipped and one new order, none cancelled.
	page, known, err := Relation(DefaultOrganizationID, "customers", "customer_96", "orders", Query{
		MultiFilters: map[string][]string{"status": {"shipped", "new"}},
	})
	if err != nil || !known || page.Total != 2 {
		t.Fatalf("relation multi total=%d known=%v err=%v", page.Total, known, err)
	}
	page, _, _ = Relation(DefaultOrganizationID, "customers", "customer_96", "orders", Query{
		MultiFilters: map[string][]string{"status": {"cancelled"}},
	})
	if page.Total != 0 {
		t.Fatalf("relation multi excluding total=%d, want 0", page.Total)
	}
}

func TestQueryFilterValidation(t *testing.T) {
	// Depth: MaxQueryFilterDepth nested groups around a constraint.
	deep := `{"type":"constraint","field":"status","operator":"eq","value":"new"}`
	for i := 0; i < MaxQueryFilterDepth; i++ {
		deep = `{"type":"group","boolean":"and","rules":[` + deep + `]}`
	}
	for name, raw := range map[string]string{
		"malformed":     `{not json`,
		"trailing":      `{"type":"constraint","field":"status","operator":"eq","value":"new"} {}`,
		"unknown key":   `{"type":"constraint","field":"status","operator":"eq","value":"new","bogus":1}`,
		"bad type":      `{"type":"leaf","field":"status","operator":"eq","value":"new"}`,
		"bad field":     `{"type":"constraint","field":"status;DROP","operator":"eq","value":"new"}`,
		"bad operator":  `{"type":"constraint","field":"status","operator":"like","value":"new"}`,
		"missing value": `{"type":"constraint","field":"status","operator":"eq"}`,
		"object value":  `{"type":"constraint","field":"status","operator":"eq","value":{"x":1}}`,
		"empty in":      `{"type":"constraint","field":"status","operator":"in","value":[]}`,
		"scalar in":     `{"type":"constraint","field":"status","operator":"in","value":"new"}`,
		"isEmpty value": `{"type":"constraint","field":"note","operator":"isEmpty","value":"x"}`,
		"bad boolean":   `{"type":"group","boolean":"xor","rules":[{"type":"constraint","field":"status","operator":"eq","value":"new"}]}`,
		"empty group":   `{"type":"group","boolean":"and","rules":[]}`,
		"group with field": `{"type":"group","field":"status","rules":[` +
			`{"type":"constraint","field":"status","operator":"eq","value":"new"}]}`,
		"too deep": deep,
	} {
		if _, err := ParseQueryFilter(raw); err == nil {
			t.Errorf("%s accepted: %s", name, raw)
		}
	}
	// Node cap: one group with MaxQueryFilterNodes constraints.
	var b strings.Builder
	b.WriteString(`{"type":"group","boolean":"and","rules":[`)
	for i := 0; i < MaxQueryFilterNodes; i++ {
		if i > 0 {
			b.WriteString(",")
		}
		b.WriteString(`{"type":"constraint","field":"status","operator":"eq","value":"new"}`)
	}
	b.WriteString(`]}`)
	if _, err := ParseQueryFilter(b.String()); err == nil {
		t.Error("oversized rule tree accepted")
	}
	// Invalid multi/range shapes are invalid queries too.
	seedFilterFixture(t)
	for name, q := range map[string]Query{
		"multi bad field":  {MultiFilters: map[string][]string{"a-b": {"x"}}},
		"multi empty":      {MultiFilters: map[string][]string{"status": {}}},
		"range bad field":  {RangeFilters: map[string]RangeFilter{"a-b": {From: "1", HasFrom: true}}},
		"range no bound":   {RangeFilters: map[string]RangeFilter{"price": {}}},
		"range empty from": {RangeFilters: map[string]RangeFilter{"price": {From: "", HasFrom: true}}},
	} {
		if _, _, err := QueryCollection(DefaultOrganizationID, "brands", q); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
}

func TestCollectionStatsMemory(t *testing.T) {
	seedFilterFixture(t)
	req := StatsRequest{
		Sums: []string{"price"}, Avgs: []string{"price"},
		Mins: []string{"price", "createdAt"}, Maxs: []string{"price", "createdAt"},
		GroupBy: []string{"status", "note"},
	}
	result, known, err := CollectionStats(DefaultOrganizationID, "brands",
		Query{Filters: map[string]string{"marker": "m1"}}, req)
	if err != nil || !known {
		t.Fatalf("known=%v err=%v", known, err)
	}
	if result.Count != 4 || result.Sums["price"] != 100 ||
		result.Avgs["price"] == nil || *result.Avgs["price"] != 25 ||
		result.Mins["price"] != float64(10) || result.Maxs["price"] != float64(40) ||
		result.Mins["createdAt"] != "2026-01-01T00:00:00.000Z" ||
		result.Maxs["createdAt"] != "2026-02-15T00:00:00.000Z" {
		t.Fatalf("stats=%+v avgs=%v", result, result.Avgs["price"])
	}
	if result.Groups["status"]["new"] != 2 ||
		result.Groups["status"]["delivered"] != 1 ||
		result.Groups["status"]["shipped"] != 1 ||
		// note: "" once, "Hello World" once, missing+null under "null".
		result.Groups["note"][""] != 1 ||
		result.Groups["note"]["Hello World"] != 1 ||
		result.Groups["note"]["null"] != 2 {
		t.Fatalf("groups=%v", result.Groups)
	}

	// Filters (multi + range + tree) and search narrow the set the
	// aggregates run over: new/delivered with price<=20 -> a, b.
	tree, err := ParseQueryFilter(
		`{"type":"constraint","field":"note","operator":"isNotEmpty"}`)
	if err != nil {
		t.Fatal(err)
	}
	result, _, err = CollectionStats(DefaultOrganizationID, "brands", Query{
		Filters:      map[string]string{"marker": "m1"},
		MultiFilters: map[string][]string{"status": {"new", "delivered"}},
		RangeFilters: map[string]RangeFilter{"price": {To: "20", HasTo: true}},
	}, req)
	if err != nil || result.Count != 2 || result.Sums["price"] != 30 ||
		result.Groups["status"]["new"] != 1 || result.Groups["status"]["delivered"] != 1 ||
		len(result.Groups["status"]) != 2 {
		t.Fatalf("filtered stats=%+v err=%v", result, err)
	}
	result, _, _ = CollectionStats(DefaultOrganizationID, "brands", Query{
		Filters: map[string]string{"marker": "m1"}, QueryFilter: tree,
	}, req)
	if result.Count != 1 || result.Sums["price"] != 20 {
		t.Fatalf("tree stats=%+v", result)
	}
	result, _, _ = CollectionStats(DefaultOrganizationID, "brands", Query{Search: "hello world"}, req)
	if result.Count != 1 || result.Sums["price"] != 20 {
		t.Fatalf("search stats=%+v", result)
	}

	// Empty set: count 0, sum 0, avg/min/max null, groups empty.
	result, _, _ = CollectionStats(DefaultOrganizationID, "brands",
		Query{Filters: map[string]string{"marker": "nope"}}, req)
	if result.Count != 0 || result.Sums["price"] != 0 ||
		result.Avgs["price"] != nil || result.Mins["price"] != nil ||
		len(result.Groups["status"]) != 0 {
		t.Fatalf("empty stats=%+v", result)
	}

	// Seed-scale: delivered+new orders with a groupBy breakdown.
	result, known, err = CollectionStats(DefaultOrganizationID, "orders", Query{
		MultiFilters: map[string][]string{"status": {"delivered", "new"}},
	}, StatsRequest{
		Sums: []string{"totalPrice"}, Avgs: []string{"totalPrice"},
		Mins: []string{"createdAt"}, Maxs: []string{"createdAt"},
		GroupBy: []string{"status"},
	})
	if err != nil || !known || result.Count != 186 ||
		result.Groups["status"]["delivered"] != 120 ||
		result.Groups["status"]["new"] != 66 ||
		math.Abs(result.Sums["totalPrice"]-490332.45) > 0.01 ||
		result.Avgs["totalPrice"] == nil ||
		math.Abs(*result.Avgs["totalPrice"]-result.Sums["totalPrice"]/186) > 0.01 ||
		result.Mins["createdAt"] == nil || result.Maxs["createdAt"] == nil ||
		result.Mins["createdAt"].(string) >= result.Maxs["createdAt"].(string) {
		t.Fatalf("orders stats=%+v known=%v err=%v", result, known, err)
	}

	// Unknown collection is not known; bad fields are invalid.
	if _, known, _ := CollectionStats(DefaultOrganizationID, "nope", Query{}, req); known {
		t.Fatal("unknown collection stats reported known")
	}
	for name, bad := range map[string]StatsRequest{
		"sum":     {Sums: []string{"a-b"}},
		"avg":     {Avgs: []string{"a-b"}},
		"min":     {Mins: []string{"a-b"}},
		"max":     {Maxs: []string{"a-b"}},
		"groupBy": {GroupBy: []string{"a-b"}},
	} {
		if _, _, err := CollectionStats(DefaultOrganizationID, "orders", Query{}, bad); err == nil {
			t.Errorf("invalid %s field accepted", name)
		}
	}
	// Listing-only parameters are rejected, not ignored.
	if _, _, err := CollectionStats(DefaultOrganizationID, "orders", Query{PerPage: 10}, req); err == nil {
		t.Error("stats with perPage accepted")
	}
}

// Non-scalar predicates and stats aggregates in SQL: values are
// bound parameters, never interpolated, however hostile they look.
func TestBuildNonScalarAndStatsSQL(t *testing.T) {
	tree, err := ParseQueryFilter(`{"type":"group","boolean":"or","rules":[
		{"type":"constraint","field":"note","operator":"contains","value":"x'; DROP TABLE records; --"},
		{"type":"constraint","field":"price","operator":"in","value":[10,20]},
		{"type":"constraint","field":"note","operator":"isEmpty"}]}`)
	if err != nil {
		t.Fatal(err)
	}
	q := Query{
		Page: 1, PerPage: 25,
		Filters:      map[string]string{"marker": "m1"},
		MultiFilters: map[string][]string{"status": {"new", "delivered"}},
		RangeFilters: map[string]RangeFilter{"price": {From: "15", HasFrom: true, To: "35", HasTo: true}},
		QueryFilter:  tree,
	}
	_, dataSQL, args := buildQuerySQL(DefaultOrganizationID, "brands", q, nil, nil)
	for _, want := range []string{
		"r.data->>'marker' = $3",
		"r.data->>'status' = ANY($4::text[])",
		"(r.data->>'price')::numeric >= ($6::text)::numeric",
		"(r.data->>'price')::numeric <= ($8::text)::numeric",
		"ILIKE $9 ESCAPE '\\'",
		"(r.data->>'price')::numeric = ANY(($11::text[])::numeric[])",
		"r.data->'note' IS NULL",
		" OR ",
		"LIMIT $12 OFFSET $13",
	} {
		if !strings.Contains(dataSQL, want) {
			t.Errorf("dataSQL missing %q:\n%s", want, dataSQL)
		}
	}
	if strings.Contains(dataSQL, "DROP TABLE") || strings.Contains(dataSQL, "delivered") {
		t.Errorf("value interpolated into SQL: %s", dataSQL)
	}
	if got := args[3].([]string); len(got) != 2 || got[0] != "new" {
		t.Errorf("multi arg=%v", args[3])
	}

	aggSQL, groupSQLs, args, columns := buildStatsSQL(DefaultOrganizationID, "orders", Query{
		Search:       "Wid%get",
		MultiFilters: map[string][]string{"status": {"delivered", "new"}},
	}, StatsRequest{
		Sums: []string{"totalPrice"}, Avgs: []string{"totalPrice"},
		Mins: []string{"createdAt"}, Maxs: []string{"createdAt"},
		GroupBy: []string{"status"},
	})
	for _, want := range []string{
		"SELECT COUNT(*)",
		"COALESCE(SUM(CASE WHEN jsonb_typeof(r.data->'totalPrice') = 'number'",
		"AVG(CASE WHEN jsonb_typeof(r.data->'totalPrice') = 'number'",
		"MIN(CASE WHEN jsonb_typeof(r.data->'createdAt') IN ('string','number','boolean') THEN r.data->>'createdAt' END)",
		"r.organization_id = $2",
		"r.data->>'status' = ANY($3::text[])",
		`r.data::text ILIKE $4 ESCAPE '\'`,
	} {
		if !strings.Contains(aggSQL, want) {
			t.Errorf("aggSQL missing %q:\n%s", want, aggSQL)
		}
	}
	if strings.Contains(aggSQL, "delivered") || strings.Contains(aggSQL, "Wid") {
		t.Errorf("value interpolated into stats SQL: %s", aggSQL)
	}
	if len(groupSQLs) != 1 ||
		!strings.Contains(groupSQLs[0], "GROUP BY 1") ||
		!strings.Contains(groupSQLs[0], "r.data->>'status' = ANY($3::text[])") {
		t.Errorf("groupSQLs=%v", groupSQLs)
	}
	if args[3] != `%Wid\%get%` || len(columns) != 9 {
		t.Errorf("args=%v columns=%v", args, columns)
	}
}

// TestQueryInputBounds: hostile pagination/filter inputs are
// bounded (400 / empty page), never a panic, negative OFFSET or
// unbounded scan amplification.
func TestQueryInputBounds(t *testing.T) {
	Reset(DefaultOrganizationID)
	defer Reset(DefaultOrganizationID)
	// Page near MaxInt: empty page with correct totals, no overflow.
	page, known, err := QueryCollection(DefaultOrganizationID, "products",
		Query{Page: math.MaxInt, PerPage: 100})
	if err != nil || !known || len(page.Data) != 0 || page.Total != 72 {
		t.Fatalf("huge page: known=%v err=%v page=%+v", known, err, page)
	}
	// The SQL offset saturates instead of wrapping negative.
	_, _, args := buildQuerySQL(DefaultOrganizationID, "products",
		Query{Page: math.MaxInt, PerPage: 100}, nil, nil)
	if got := args[len(args)-1]; got != int64(math.MaxInt64) {
		t.Fatalf("huge page SQL offset=%v (%T), want saturated MaxInt64", got, got)
	}
	// Over-long search / filter values, too many filters, fields
	// and includes are invalid queries.
	long := strings.Repeat("x", 1001)
	manyFilters := map[string]string{}
	for i := 0; i < 51; i++ {
		manyFilters["f"+strings.Repeat("a", i+1)] = "v"
	}
	for name, q := range map[string]Query{
		"long search":       {Search: long},
		"long filter value": {Filters: map[string]string{"status": long}},
		"many filters":      {Filters: manyFilters},
		"many fields":       {Fields: strings.Split(strings.Repeat("name,", 100)+"name", ",")},
		"many includes":     {Include: strings.Split(strings.Repeat("brand,", 10)+"brand", ",")},
	} {
		if _, _, err := QueryCollection(DefaultOrganizationID, "products", q); err == nil {
			t.Errorf("%s accepted, want invalid-query error", name)
		}
	}
	// Global search: repeated collections and over-long q are 400s,
	// not rescans; the same request within bounds still works.
	if _, err := SearchScoped(DefaultOrganizationID, "demo", 10,
		strings.Split(strings.Repeat("brands,", 32)+"brands", ",")); err == nil {
		t.Error("33 repeated collections accepted")
	}
	if _, err := SearchScoped(DefaultOrganizationID, long, 10, nil); err == nil {
		t.Error("over-long global search accepted")
	}
	if _, _, _, err := Options(DefaultOrganizationID, "brands", long, 20, ""); err == nil {
		t.Error("over-long options search accepted")
	}
	if hits, err := SearchScoped(DefaultOrganizationID, "a", 2, []string{"brands", "brands"}); err != nil || len(hits) == 0 {
		t.Errorf("bounded repeated collections: hits=%d err=%v", len(hits), err)
	}
}
