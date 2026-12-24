package store

// BelongsTo registry + DTO shaping for list responses.
//
// A list page must never fetch a whole related collection just to
// print a name next to each row (the old /admin/tasks load pulled
// tasks, projects and employees in full to render 10 rows).
// Instead the client asks for `include=project,assignee` and the
// server resolves the labels in the same query: one LEFT JOIN per
// included belongsTo relation in SQL, one batched id->label pass
// per target collection in memory. Either way there is no N+1 and
// no related-collection response on the wire — each row DTO gains
// `<relation>Name` (e.g. projectName, assigneeName).
//
// The registry mirrors the belongsTo relations of the package's
// RELATIONSHIPS table (filament-ui-react/state); only belongsTo is
// includable because only it has a single label per row.

import (
	"fmt"
	"sort"
	"strings"
	"sync/atomic"

	"filament-ui-react-demo/internal/tenant"
)

// BelongsTo is one includable belongsTo relation.
type BelongsTo struct {
	Name       string // include name, e.g. "assignee"
	Target     string // target collection, e.g. "employees"
	ForeignKey string // FK field on the source record, e.g. "assignedTo"
}

// LabelField is the DTO field the resolved label lands in.
func (r BelongsTo) LabelField() string { return r.Name + "Name" }

// belongsToRelations is the server-side relation registry, keyed by
// source collection. Keep in sync with RELATIONSHIPS in the package.
var belongsToRelations = map[string][]BelongsTo{
	"productCategories": {{"parent", "productCategories", "parentId"}},
	"products":          {{"brand", "brands", "brandId"}},
	"orders":            {{"customer", "customers", "customerId"}},
	"orderItems": {
		{"order", "orders", "orderId"},
		{"product", "products", "productId"},
	},
	"orderAddresses": {{"order", "orders", "addressableId"}},
	"payments":       {{"order", "orders", "orderId"}},
	"posts": {
		{"author", "authors", "authorId"},
		{"category", "postCategories", "postCategoryId"},
	},
	"comments":    {{"customer", "customers", "customerId"}},
	"departments": {{"parent", "departments", "parentId"}},
	"employees":   {{"department", "departments", "departmentId"}},
	"leaveRequests": {
		{"employee", "employees", "employeeId"},
		{"approver", "employees", "approverId"},
	},
	"projects": {{"department", "departments", "departmentId"}},
	"tasks": {
		{"project", "projects", "projectId"},
		{"assignee", "employees", "assignedTo"},
	},
	"timesheets": {
		{"employee", "employees", "employeeId"},
		{"project", "projects", "projectId"},
		{"task", "tasks", "taskId"},
	},
	"expenses": {
		{"employee", "employees", "employeeId"},
		{"project", "projects", "projectId"},
		{"approvedByEmployee", "employees", "approvedBy"},
	},
	"expenseLines": {{"expense", "expenses", "expenseId"}},
}

// labelFields is the display-label field per collection, used for
// include labels and select options. Collections not listed fall
// back through name/title/number/reference/id (see recordLabel).
var labelFields = map[string]string{
	"posts": "title", "tasks": "title", "comments": "title",
	"orders": "number", "payments": "reference",
	"expenses": "expenseNumber", "addresses": "city",
	"orderAddresses": "city",
}

// LabelFieldFor returns the label field of a collection.
func LabelFieldFor(coll string) string {
	if f, ok := labelFields[coll]; ok {
		return f
	}
	return "name"
}

// recordLabel is the display label of one record: its label field,
// else the first present of name/title/number/reference, else id.
func recordLabel(coll string, rec map[string]any) string {
	// Sequential checks, no slice literal: this runs per search hit
	// and per option, and the literal allocated on every call.
	if s, ok := rec[LabelFieldFor(coll)].(string); ok && s != "" {
		return s
	}
	for _, f := range [5]string{"name", "title", "number", "reference", "id"} {
		if s, ok := rec[f].(string); ok && s != "" {
			return s
		}
	}
	return ""
}

// resolveIncludes validates include names for a collection and
// returns the relations in request order. Unknown names are a
// client error (400), never silently dropped.
func resolveIncludes(coll string, include []string) ([]BelongsTo, error) {
	if len(include) == 0 {
		return nil, nil
	}
	if len(include) > maxIncludes {
		return nil, fmt.Errorf("%w: at most %d includes", ErrInvalidQuery, maxIncludes)
	}
	known := map[string]BelongsTo{}
	for _, r := range belongsToRelations[coll] {
		known[r.Name] = r
	}
	out := make([]BelongsTo, 0, len(include))
	seen := map[string]bool{}
	for _, name := range include {
		r, ok := known[name]
		if !ok {
			return nil, fmt.Errorf("%w: unknown include %q for %s", ErrInvalidQuery, name, coll)
		}
		if seen[name] {
			continue
		}
		seen[name] = true
		out = append(out, r)
	}
	return out, nil
}

// --- Query counting (tests / observability) -------------------------
//
// queryCount counts logical data queries: a collection listing is
// 2 (COUNT + page; include labels ride the page query's JOINs), a
// memory listing is 1 batched pass (+1 batched label pass when
// includes are present, regardless of row count — that is the
// no-N+1 guarantee made measurable).

var queryCount atomic.Int64

// QueryCount returns logical queries executed since ResetQueryCount.
func QueryCount() int64 { return queryCount.Load() }

// ResetQueryCount zeroes the counter (tests).
func ResetQueryCount() { queryCount.Store(0) }

func countQuery() { queryCount.Add(1) }

// --- DTO projection --------------------------------------------------

// projectDTO copies rec keeping only fields (id always kept) plus
// any include label fields. No fields requested = full record copy
// with labels merged. The stored record is never mutated.
func projectDTO(rec map[string]any, fields []string, labels map[string]any) map[string]any {
	out := make(map[string]any, len(rec))
	if len(fields) == 0 {
		for k, v := range rec {
			out[k] = v
		}
	} else {
		out["id"] = rec["id"]
		for _, f := range fields {
			if v, ok := rec[f]; ok {
				out[f] = v
			}
		}
	}
	for k, v := range labels {
		out[k] = v
	}
	return out
}

// validateFields rejects malformed projection field names.
func validateFields(fields []string) error {
	if len(fields) > maxFields {
		return fmt.Errorf("%w: at most %d fields", ErrInvalidQuery, maxFields)
	}
	for _, f := range fields {
		if !ValidField(f) {
			return fmt.Errorf("%w: invalid field %q", ErrInvalidQuery, f)
		}
	}
	return nil
}

// enrichLabels resolves include labels for a page of records in one
// batched pass per target collection (memory path). Caller holds mu.
func enrichLabelsLocked(org string, records []map[string]any, rels []BelongsTo) []map[string]any {
	if len(rels) == 0 {
		return records
	}
	countQuery() // one batched label pass, independent of row count
	// id -> label per target collection, built once.
	labelsByTarget := map[string]map[string]string{}
	for _, rel := range rels {
		if _, done := labelsByTarget[rel.Target]; done {
			continue
		}
		m := map[string]string{}
		if recs, ok := entitiesLocked()[rel.Target].(map[string]any); ok {
			for _, raw := range recs {
				if rec, ok := raw.(map[string]any); ok && recordOrg(rel.Target, rec) == org {
					m[recID(rec)] = recordLabel(rel.Target, rec)
				}
			}
		}
		labelsByTarget[rel.Target] = m
	}
	out := make([]map[string]any, len(records))
	for i, rec := range records {
		labels := map[string]any{}
		for _, rel := range rels {
			fk, _ := rec[rel.ForeignKey].(string)
			labels[rel.LabelField()] = labelsByTarget[rel.Target][fk]
		}
		out[i] = projectDTO(rec, nil, labels)
	}
	return out
}

// --- Select options --------------------------------------------------

// Option is one select option DTO: value + label only.
type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Options returns up to limit {value,label} options of a collection
// matching q (case-insensitive substring on the label), sorted by
// label, plus the total match count. This is the async-search
// endpoint behind relation selects: limit+query, never a dump.
// limit defaults to 20 and is capped at 50 by the handler's
// validation; labelField overrides the collection's label field.
func Options(org, coll, q string, limit int, labelField string) ([]Option, int, bool, error) {
	org = tenant.Normalize(org)
	if labelField != "" && !ValidField(labelField) {
		return nil, 0, false, fmt.Errorf("%w: invalid labelField %q", ErrInvalidQuery, labelField)
	}
	if len(q) > maxSearchLen {
		return nil, 0, false, fmt.Errorf("%w: search exceeds %d characters", ErrInvalidQuery, maxSearchLen)
	}
	if limit < 1 {
		limit = 20
	}
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	recs, known := entitiesLocked()[coll].(map[string]any)
	if !known {
		return nil, 0, false, nil
	}
	countQuery()
	needle := newSearchNeedle(strings.TrimSpace(q))
	opts := []Option{}
	for _, raw := range recs {
		rec, ok := raw.(map[string]any)
		if !ok || recordOrg(coll, rec) != org {
			continue
		}
		label := recordLabel(coll, rec)
		if labelField != "" {
			if s, ok := rec[labelField].(string); ok && s != "" {
				label = s
			}
		}
		if needle.raw != "" && !needle.contains(label) {
			continue
		}
		opts = append(opts, Option{Value: recID(rec), Label: label})
	}
	sort.Slice(opts, func(i, j int) bool {
		if opts[i].Label != opts[j].Label {
			return opts[i].Label < opts[j].Label
		}
		return opts[i].Value < opts[j].Value
	})
	total := len(opts)
	if len(opts) > limit {
		opts = opts[:limit]
	}
	return opts, total, true, nil
}

// --- Counts / sidebar badges -----------------------------------------

// BadgeCounts is the sidebar badge payload: the six nav predicates
// computed server-side in one pass, so the chrome never needs the
// underlying collections. Mirrors navBadges() in the package.
func BadgeCounts(org string) map[string]int {
	org = tenant.Normalize(org)
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	countQuery()
	count := func(coll string, keep func(map[string]any) bool) int {
		n := 0
		recs, _ := entitiesLocked()[coll].(map[string]any)
		for _, raw := range recs {
			if rec, ok := raw.(map[string]any); ok && recordOrg(coll, rec) == org && keep(rec) {
				n++
			}
		}
		return n
	}
	live := func(rec map[string]any) bool { return rec["deletedAt"] == nil }
	status := func(want string) func(map[string]any) bool {
		return func(rec map[string]any) bool { return live(rec) && rec["status"] == want }
	}
	return map[string]int{
		"products": count("products", func(rec map[string]any) bool {
			qty, _ := rec["qty"].(float64)
			security, _ := rec["securityStock"].(float64)
			return qty < security
		}),
		"orders":        count("orders", status("new")),
		"leaveRequests": count("leaveRequests", status("pending")),
		"expenses":      count("expenses", status("submitted")),
		"projects":      count("projects", status("active")),
		"tasks":         count("tasks", status("in_progress")),
	}
}

// GetDTO returns one record DTO with include labels / projection.
func GetDTO(org, coll, id string, include, fields []string) (map[string]any, bool, error) {
	org = tenant.Normalize(org)
	if err := validateFields(fields); err != nil {
		return nil, false, err
	}
	rels, err := resolveIncludes(coll, include)
	if err != nil {
		return nil, false, err
	}
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	recs, known := entitiesLocked()[coll].(map[string]any)
	if !known {
		return nil, false, nil
	}
	raw, ok := lookupLocked(coll, recs, org, id)
	if !ok {
		return nil, false, nil
	}
	countQuery()
	rec := enrichLabelsLocked(org, []map[string]any{raw}, rels)[0]
	if len(fields) > 0 {
		labels := map[string]any{}
		for _, rel := range rels {
			labels[rel.LabelField()] = rec[rel.LabelField()]
		}
		rec = projectDTO(rec, fields, labels)
	}
	return rec, true, nil
}

// maxSearchCollections caps ?collections= repetitions (the seed
// has 23 collections; 32 leaves headroom without amplification).
const maxSearchCollections = 32

// SearchHit is one global-search DTO: collection + id + label only,
// never the whole record.
type SearchHit struct {
	Collection string `json:"collection"`
	ID         string `json:"id"`
	Label      string `json:"label"`
}

// SearchScoped is global search limited to the named collections
// (empty = all), at most limit hits per collection. Unknown
// collection names are a client error.
func SearchScoped(org, q string, limit int, collections []string) ([]SearchHit, error) {
	org = tenant.Normalize(org)
	if limit < 1 {
		limit = 10
	}
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	// Dedupe (order-preserving): repeating a collection in
	// ?collections= must not rescan it or re-emit its hits as
	// duplicates in the palette.
	seen := make(map[string]bool, len(collections))
	targets := make([]string, 0, len(collections))
	for _, coll := range collections {
		if !seen[coll] {
			seen[coll] = true
			targets = append(targets, coll)
		}
	}
	if len(targets) == 0 {
		for coll := range entitiesLocked() {
			targets = append(targets, coll)
		}
		sort.Strings(targets)
	}
	hits := []SearchHit{}
	if strings.TrimSpace(q) == "" {
		return hits, nil
	}
	// Bound the amplification one request can ask for: the same
	// collection repeated in ?collections= would otherwise be
	// rescanned (and its hits re-emitted) once per repetition.
	if len(q) > maxSearchLen {
		return nil, fmt.Errorf("%w: search exceeds %d characters", ErrInvalidQuery, maxSearchLen)
	}
	if len(collections) > maxSearchCollections {
		return nil, fmt.Errorf("%w: at most %d collections", ErrInvalidQuery, maxSearchCollections)
	}
	countQuery()
	needle := newSearchNeedle(q)
	var sel idSelection
	for _, coll := range targets {
		recs, known := entitiesLocked()[coll].(map[string]any)
		if !known {
			return nil, fmt.Errorf("%w: unknown collection %q", ErrInvalidQuery, coll)
		}
		// Keep only the smallest limit matching ids (the hits the
		// old collect-sort-truncate returned); labels are resolved
		// for kept hits only, not for every match.
		sel.reset(limit)
		for _, raw := range recs {
			rec, ok := raw.(map[string]any)
			if ok && recordOrg(coll, rec) == org && recordMatchesNeedle(rec, needle) {
				sel.offer(recID(rec))
			}
		}
		for _, id := range sel.ids {
			rec, _ := recs[mapKey(org, id)].(map[string]any)
			hits = append(hits, SearchHit{coll, id, recordLabel(coll, rec)})
		}
	}
	return hits, nil
}
