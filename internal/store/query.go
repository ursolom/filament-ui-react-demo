package store

// Per-resource queries: server-side pagination, filtering, sorting
// and search over one collection at a time. This replaces the old
// whole-envelope dump (GET /api/state returned all 23 collections,
// ~461 KB of seed) with page-sized responses.
//
// With Postgres present the query runs in SQL against the records
// mirror table (WHERE collection=$1, filters on data->>'field',
// search on data::text ILIKE, ORDER BY, LIMIT/OFFSET, COUNT(*)).
// Without it, the in-memory envelope answers with identical
// semantics. Field names are validated against ValidField before
// they are interpolated into SQL; every value is a bound parameter.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"filament-ui-react-demo/internal/tenant"
)

// ErrInvalidQuery is returned for a bad sort/filter/group field or
// direction; handlers map it to 400.
var ErrInvalidQuery = errors.New("invalid query")

var fieldRE = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]*$`)

// ValidField reports whether name is safe to use as a JSON field in
// a query (sort, filter, groupBy, sum). Anything else is rejected
// before it can reach SQL text.
func ValidField(name string) bool { return fieldRE.MatchString(name) }

const (
	defaultPerPage = 25
	maxPerPage     = 100
	// Input bounds: a listing request is a page-sized question, so
	// search text, filter count and projection width are capped
	// instead of letting one URL amplify into unbounded scanning,
	// SQL predicates or per-row projection work. Overruns are
	// ErrInvalidQuery (400), never silently truncated.
	maxSearchLen    = 1000
	maxFilterFields = 50
	maxFields       = 100
	maxIncludes     = 10
)

// Query is one collection listing request. Page is 1-based;
// PerPage defaults to 25; values above 100 are invalid (400), not
// silently capped — a client asking for more than the UI shows is
// a bug to surface, not accommodate. Sort is a field name ("" = by
// id; an include label field like "projectName" sorts by the
// joined label), Dir "asc" (default) or "desc". Filters are exact
// matches on the field's text form (data->>'field' in SQL);
// MultiFilters (IN), RangeFilters (inclusive from/to) and
// QueryFilter (query-builder rule tree) are the non-scalar
// predicates of filter.go. Every present predicate must match.
// Search is a case-insensitive substring match over the record
// (and included relation labels). Include names belongsTo
// relations whose labels ride each row DTO as `<relation>Name`
// (see relations.go). Fields projects the DTO to those fields
// (+id, +include labels): list pages request only their columns.
type Query struct {
	Page         int
	PerPage      int
	Search       string
	Sort         string
	Dir          string
	Filters      map[string]string
	MultiFilters map[string][]string
	RangeFilters map[string]RangeFilter
	QueryFilter  *FilterNode
	Include      []string
	Fields       []string
}

func (q *Query) normalize() error {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PerPage < 1 {
		q.PerPage = defaultPerPage
	}
	if q.PerPage > maxPerPage {
		return fmt.Errorf("%w: perPage must be at most %d", ErrInvalidQuery, maxPerPage)
	}
	if len(q.Search) > maxSearchLen {
		return fmt.Errorf("%w: search exceeds %d characters", ErrInvalidQuery, maxSearchLen)
	}
	if len(q.Include) > maxIncludes {
		return fmt.Errorf("%w: at most %d includes", ErrInvalidQuery, maxIncludes)
	}
	if len(q.Filters)+len(q.MultiFilters)+len(q.RangeFilters) > maxFilterFields {
		return fmt.Errorf("%w: at most %d filter fields", ErrInvalidQuery, maxFilterFields)
	}
	if err := validateFields(q.Fields); err != nil {
		return err
	}
	if q.Dir == "" {
		q.Dir = "asc"
	}
	if q.Dir != "asc" && q.Dir != "desc" {
		return fmt.Errorf("%w: dir must be asc or desc", ErrInvalidQuery)
	}
	if q.Sort != "" && !ValidField(q.Sort) {
		return fmt.Errorf("%w: invalid sort field %q", ErrInvalidQuery, q.Sort)
	}
	for f, v := range q.Filters {
		if !ValidField(f) {
			return fmt.Errorf("%w: invalid filter field %q", ErrInvalidQuery, f)
		}
		if len(v) > maxFilterValueLen {
			return fmt.Errorf("%w: filter value too long", ErrInvalidQuery)
		}
	}
	return q.validateNonScalarFilters()
}

// Page is one page of records plus the totals a pager needs.
type Page struct {
	Data       []any `json:"data"`
	Total      int   `json:"total"`
	Page       int   `json:"page"`
	PerPage    int   `json:"perPage"`
	TotalPages int   `json:"totalPages"`
}

// offset is (Page-1)*PerPage without int overflow: page comes from
// the URL and can be near math.MaxInt, where the naive product
// wraps negative (a panic slicing the memory path, a negative SQL
// OFFSET). A page that far out is simply past the end.
func (q Query) offset() int64 {
	if int64(q.Page-1) > math.MaxInt64/int64(q.PerPage) {
		return math.MaxInt64
	}
	return int64(q.Page-1) * int64(q.PerPage)
}

func makePage(data []any, total int, q Query) Page {
	if data == nil {
		data = []any{}
	}
	totalPages := 0
	if total > 0 {
		totalPages = (total + q.PerPage - 1) / q.PerPage
	}
	return Page{Data: data, Total: total, Page: q.Page, PerPage: q.PerPage, TotalPages: totalPages}
}

// relationSpec narrows a collection query to the children of one
// parent record. Convention (documented in the README): a child
// belongs to the parent when child.{singular(parent)}Id == parent
// id, or child.{singular(parent)}Ids is an array containing the
// parent id, or the parent's {singular(relation)}Ids array lists
// the child id (childIDs, read from the parent record).
type relationSpec struct {
	fkField      string // e.g. customerId
	fkArrayField string // e.g. customerIds
	parentID     string
	childIDs     []string
}

// Singular turns a collection name into its singular form for the
// foreign-key convention: orders->order, orderItems->orderItem,
// addresses->address, productCategories->productCategory.
func Singular(coll string) string {
	switch {
	case strings.HasSuffix(coll, "ies") && len(coll) > 3:
		return coll[:len(coll)-3] + "y"
	case strings.HasSuffix(coll, "sses"):
		return coll[:len(coll)-2]
	case strings.HasSuffix(coll, "s"):
		return coll[:len(coll)-1]
	default:
		return coll
	}
}

// QueryCollection returns one page of a collection. The bool is
// false for an unknown collection.
func QueryCollection(org, coll string, q Query) (Page, bool, error) {
	return queryCollection(tenant.Normalize(org), coll, q, nil)
}

// Relation returns one page of the relation collection's records
// that belong to parent record id (see relationSpec for the
// convention). The bool is false when the parent collection, the
// relation collection, or the parent record does not exist.
func Relation(org, parent, id, relation string, q Query) (Page, bool, error) {
	org = tenant.Normalize(org)
	ensureLoaded()
	mu.RLock()
	parentRecs, parentKnown := entitiesLocked()[parent].(map[string]any)
	_, relationKnown := entitiesLocked()[relation].(map[string]any)
	var parentRec map[string]any
	if parentKnown {
		if rec, ok := parentRecs[id].(map[string]any); ok && recordOrg(parent, rec) == org {
			parentRec = rec
		}
	}
	mu.RUnlock()
	if !parentKnown || !relationKnown || parentRec == nil {
		return Page{}, false, nil
	}
	spec := &relationSpec{
		fkField:      Singular(parent) + "Id",
		fkArrayField: Singular(parent) + "Ids",
		parentID:     id,
		childIDs:     stringList(parentRec[Singular(relation)+"Ids"]),
	}
	return queryCollection(org, relation, q, spec)
}

func stringList(v any) []string {
	arr, _ := v.([]any)
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		if s, ok := item.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func queryCollection(org, coll string, q Query, rel *relationSpec) (Page, bool, error) {
	if err := q.normalize(); err != nil {
		return Page{}, false, err
	}
	includes, err := resolveIncludes(coll, q.Include)
	if err != nil {
		return Page{}, false, err
	}
	ensureLoaded()
	mu.RLock()
	_, known := entitiesLocked()[coll].(map[string]any)
	mu.RUnlock()
	if !known {
		return Page{}, false, nil
	}
	if pool != nil {
		// Flush write-behind changes first so SQL sees every
		// record the in-memory envelope already accepted.
		Flush()
		page, err := queryCollectionSQL(org, coll, q, rel, includes)
		if err != nil {
			fmt.Fprintln(os.Stderr, "store: query:", err)
			return Page{}, true, err
		}
		return page, true, nil
	}
	return queryCollectionMemory(org, coll, q, rel, includes), true, nil
}

// projectPage applies DTO field projection to a finished page
// (include labels already merged into each row survive).
func projectPage(page Page, fields []string) Page {
	if len(fields) == 0 {
		return page
	}
	for i, raw := range page.Data {
		if rec, ok := raw.(map[string]any); ok {
			labels := map[string]any{}
			for k, v := range rec {
				if strings.HasSuffix(k, "Name") {
					labels[k] = v
				}
			}
			page.Data[i] = projectDTO(rec, fields, labels)
		}
	}
	return page
}

// --- SQL path -------------------------------------------------------

// buildQuerySQL renders the COUNT and page queries for one
// collection listing. Only validated field names and the whitelisted
// direction are interpolated; all values are bound parameters.
func buildQuerySQL(org, coll string, q Query, rel *relationSpec, includes []BelongsTo) (countSQL, dataSQL string, args []any) {
	var where strings.Builder
	where.WriteString("r.collection = $1 AND r.organization_id = $2")
	args = []any{coll, tenant.Normalize(org)}
	next := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	if rel != nil {
		// fkField/fkArrayField derive from a known collection
		// name, but validate anyway before interpolating.
		if ValidField(rel.fkField) && ValidField(rel.fkArrayField) {
			fmt.Fprintf(&where,
				" AND (r.data->>'%s' = %s OR (jsonb_typeof(r.data->'%s') = 'array' AND r.data->'%s' @> to_jsonb(%s::text)) OR r.id = ANY(%s::text[]))",
				rel.fkField, next(rel.parentID),
				rel.fkArrayField, rel.fkArrayField, next(rel.parentID),
				next(rel.childIDs))
		}
	}
	// Scalar, multi, range and query-builder predicates, in that
	// order with sorted fields (deterministic SQL and tests).
	writeFilterPredicates(&where, q, next)
	// Include joins: one LEFT JOIN per belongsTo relation, labels
	// resolved inside this single query (no N+1, no extra request).
	joins := ""
	labelExpr := map[string]string{} // label field -> SQL expression
	for i, inc := range includes {
		alias := fmt.Sprintf("j%d", i)
		joins += fmt.Sprintf(" LEFT JOIN records %s ON %s.collection = %s AND %s.organization_id = r.organization_id AND %s.id = r.data->>'%s'",
			alias, alias, next(inc.Target), alias, alias, inc.ForeignKey)
		labelExpr[inc.LabelField()] = fmt.Sprintf("COALESCE(%s.data->>'%s', '')", alias, LabelFieldFor(inc.Target))
	}
	if q.Search != "" {
		pattern := next("%" + escapeLike(q.Search) + "%")
		conds := []string{fmt.Sprintf(`r.data::text ILIKE %s ESCAPE '\'`, pattern)}
		for _, expr := range labelExpr {
			conds = append(conds, fmt.Sprintf(`%s ILIKE %s ESCAPE '\'`, expr, pattern))
		}
		fmt.Fprintf(&where, " AND (%s)", strings.Join(conds, " OR "))
	}

	dir := "ASC"
	if q.Dir == "desc" {
		dir = "DESC"
	}
	order := "r.id ASC"
	if expr, isLabel := labelExpr[q.Sort]; q.Sort != "" && isLabel {
		// Sort by the joined relation label, not the FK id.
		order = fmt.Sprintf("%s %s NULLS LAST, r.id ASC", expr, dir)
	} else if q.Sort != "" {
		// Numeric values sort numerically, everything else by its
		// text form; missing/null values last in both directions;
		// id breaks ties. The memory path mirrors this exactly.
		order = fmt.Sprintf(
			"(CASE WHEN jsonb_typeof(r.data->'%s') = 'number' THEN (r.data->>'%s')::numeric END) %s NULLS LAST, "+
				"(r.data->>'%s') %s NULLS LAST, r.id ASC",
			q.Sort, q.Sort, dir, q.Sort, dir)
	}
	selectExpr := "r.data"
	if len(includes) > 0 {
		pairs := make([]string, 0, len(includes))
		for _, inc := range includes {
			pairs = append(pairs, fmt.Sprintf("'%s', %s", inc.LabelField(), labelExpr[inc.LabelField()]))
		}
		selectExpr = "r.data || jsonb_build_object(" + strings.Join(pairs, ", ") + ")"
	}
	countSQL = "SELECT COUNT(*) FROM records r" + joins + " WHERE " + where.String()
	dataSQL = "SELECT " + selectExpr + " FROM records r" + joins + " WHERE " + where.String() +
		" ORDER BY " + order + " LIMIT " + next(q.PerPage) +
		" OFFSET " + next(q.offset())
	return countSQL, dataSQL, args
}

func escapeLike(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}

func queryCollectionSQL(org, coll string, q Query, rel *relationSpec, includes []BelongsTo) (Page, error) {
	countSQL, dataSQL, args := buildQuerySQL(org, coll, q, rel, includes)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var total int
	countQuery() // COUNT
	// The count query takes every arg except LIMIT/OFFSET.
	if err := pool.QueryRow(ctx, countSQL, args[:len(args)-2]...).Scan(&total); err != nil {
		return Page{}, err
	}
	countQuery() // page (+ include JOIN labels in the same query)
	rows, err := pool.Query(ctx, dataSQL, args...)
	if err != nil {
		return Page{}, err
	}
	defer rows.Close()
	data := []any{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return Page{}, err
		}
		var rec any
		if err := json.Unmarshal(raw, &rec); err != nil {
			return Page{}, err
		}
		data = append(data, rec)
	}
	if err := rows.Err(); err != nil {
		return Page{}, err
	}
	return projectPage(makePage(data, total, q), q.Fields), nil
}

// --- Memory path (same semantics, no database) ----------------------

func queryCollectionMemory(org, coll string, q Query, rel *relationSpec, includes []BelongsTo) Page {
	mu.RLock()
	defer mu.RUnlock()
	countQuery() // one batched pass over the collection
	recs, _ := entitiesLocked()[coll].(map[string]any)
	type entry struct {
		id  string
		rec map[string]any
	}
	matched := make([]entry, 0, len(recs))
	for id, raw := range recs {
		rec, _ := raw.(map[string]any)
		if rec == nil || recordOrg(coll, rec) != org {
			continue
		}
		if rel != nil && !relationMatches(id, rec, rel) {
			continue
		}
		if !filtersMatch(rec, q.Filters) || !advancedFiltersMatch(rec, q) {
			continue
		}
		matched = append(matched, entry{id, rec})
	}
	// Include labels are resolved once, batched per target
	// collection, before search/sort so both can use the label
	// (search "project name", sort by projectName) exactly like
	// the SQL JOIN path.
	if len(includes) > 0 {
		rows := make([]map[string]any, len(matched))
		for i, e := range matched {
			rows[i] = e.rec
		}
		rows = enrichLabelsLocked(org, rows, includes)
		for i := range matched {
			matched[i].rec = rows[i]
		}
	}
	if q.Search != "" {
		needle := newSearchNeedle(q.Search)
		kept := matched[:0]
		for _, e := range matched {
			if recordMatchesNeedle(e.rec, needle) {
				kept = append(kept, e)
			}
		}
		matched = kept
	}
	sort.Slice(matched, func(i, j int) bool {
		if q.Sort != "" {
			if c := compareField(matched[i].rec[q.Sort], matched[j].rec[q.Sort], q.Dir); c != 0 {
				return c < 0
			}
		}
		return matched[i].id < matched[j].id
	})
	total := len(matched)
	start := total
	if off := q.offset(); off < int64(total) {
		start = int(off)
	}
	end := start + q.PerPage
	if end > total {
		end = total
	}
	data := make([]any, 0, end-start)
	for _, e := range matched[start:end] {
		data = append(data, e.rec)
	}
	return projectPage(makePage(data, total, q), q.Fields)
}

func relationMatches(id string, rec map[string]any, rel *relationSpec) bool {
	if s, ok := scalarText(rec[rel.fkField]); ok && s == rel.parentID {
		return true
	}
	for _, v := range stringList(rec[rel.fkArrayField]) {
		if v == rel.parentID {
			return true
		}
	}
	for _, v := range rel.childIDs {
		if v == id {
			return true
		}
	}
	return false
}

// scalarText is the text form SQL's data->>'field' produces:
// strings as-is, numbers/booleans in JSON spelling, and no value
// (ok=false) for missing, null, objects and arrays.
func scalarText(v any) (string, bool) {
	switch t := v.(type) {
	case string:
		return t, true
	case bool:
		if t {
			return "true", true
		}
		return "false", true
	case float64:
		if math.IsNaN(t) || math.IsInf(t, 0) {
			return "", false
		}
		var buf [32]byte
		return string(appendJSONFloat(buf[:0], t)), true
	default:
		return "", false
	}
}

func filtersMatch(rec map[string]any, filters map[string]string) bool {
	for f, want := range filters {
		got, ok := scalarText(rec[f])
		if !ok || got != want {
			return false
		}
	}
	return true
}

// compareField mirrors the SQL ORDER BY: numbers first (numeric
// order), then other scalars by text form, missing/null last in
// both directions. Returns -1, 0 or 1.
func compareField(a, b any, dir string) int {
	ra, rb := fieldRank(a), fieldRank(b)
	if ra != rb {
		if ra < rb {
			return -1
		}
		return 1
	}
	var c int
	switch {
	case ra == 0: // both numbers
		af, bf := a.(float64), b.(float64)
		switch {
		case af < bf:
			c = -1
		case af > bf:
			c = 1
		}
	case ra == 1: // both non-number scalars
		at, _ := scalarText(a)
		bt, _ := scalarText(b)
		c = strings.Compare(at, bt)
	default: // both missing/null/composite: tie, id decides
		return 0
	}
	if dir == "desc" {
		return -c
	}
	return c
}

func fieldRank(v any) int {
	switch v.(type) {
	case float64:
		return 0
	case string, bool:
		return 1
	default:
		return 2
	}
}

// --- Patch ----------------------------------------------------------

// Patch merges partial into the existing record (top-level fields;
// id is immutable) and persists only that record. The bool is
// false for an unknown collection or a missing record.
func Patch(org, coll, id string, partial map[string]any) (map[string]any, bool) {
	org = tenant.Normalize(org)
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return nil, false
	}
	rec, ok := recs[id].(map[string]any)
	if !ok || recordOrg(coll, rec) != org {
		return nil, false
	}
	merged := make(map[string]any, len(rec)+len(partial))
	for k, v := range rec {
		merged[k] = v
	}
	for k, v := range partial {
		merged[k] = v
	}
	merged["id"] = id
	merged[tenant.Field] = org // organization is immutable
	recs[id] = merged
	b, _ := json.Marshal(merged)
	scheduleLocked(false, map[recordKey][]byte{{coll, org, id}: b}, nil, "", false)
	return merged, true
}

// --- Stats ----------------------------------------------------------

// Stats returns the record count of every collection.
func Stats(org string) map[string]int {
	org = tenant.Normalize(org)
	ensureLoaded()
	if pool != nil {
		Flush()
		if counts, err := statsSQL(org); err == nil {
			return counts
		} else {
			fmt.Fprintln(os.Stderr, "store: stats:", err)
		}
	}
	mu.RLock()
	defer mu.RUnlock()
	out := map[string]int{}
	for coll, recs := range entitiesLocked() {
		out[coll] = 0
		if m, ok := recs.(map[string]any); ok {
			for _, raw := range m {
				if rec, ok := raw.(map[string]any); ok && recordOrg(coll, rec) == org {
					out[coll]++
				}
			}
		}
	}
	return out
}

func statsSQL(org string) (map[string]int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := pool.Query(ctx,
		`SELECT collection, COUNT(*) FROM records WHERE organization_id=$1 GROUP BY collection`, org)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for _, coll := range Collections() {
		out[coll] = 0
	}
	for rows.Next() {
		var coll string
		var n int
		if err := rows.Scan(&coll, &n); err != nil {
			return nil, err
		}
		out[coll] = n
	}
	return out, rows.Err()
}

// GroupStat is one groupBy bucket: the field value, how many
// records carry it, and optionally the sum of a numeric field.
type GroupStat struct {
	Value any      `json:"value"`
	Count int      `json:"count"`
	Sum   *float64 `json:"sum,omitempty"`
}

// GroupStats groups a collection by a field's text value, counting
// records and optionally summing a numeric field (non-numeric
// values contribute 0). Groups sort by value, null group last.
// The bool is false for an unknown collection.
func GroupStats(org, coll, groupBy, sumField string) ([]GroupStat, bool, error) {
	org = tenant.Normalize(org)
	if !ValidField(groupBy) {
		return nil, false, fmt.Errorf("%w: invalid groupBy field %q", ErrInvalidQuery, groupBy)
	}
	if sumField != "" && !ValidField(sumField) {
		return nil, false, fmt.Errorf("%w: invalid sum field %q", ErrInvalidQuery, sumField)
	}
	ensureLoaded()
	mu.RLock()
	_, known := entitiesLocked()[coll].(map[string]any)
	mu.RUnlock()
	if !known {
		return nil, false, nil
	}
	if pool != nil {
		Flush()
		groups, err := groupStatsSQL(org, coll, groupBy, sumField)
		if err != nil {
			fmt.Fprintln(os.Stderr, "store: group stats:", err)
			return nil, true, err
		}
		return groups, true, nil
	}
	return groupStatsMemory(org, coll, groupBy, sumField), true, nil
}

func groupStatsSQL(org, coll, groupBy, sumField string) ([]GroupStat, error) {
	sumExpr := "NULL"
	if sumField != "" {
		sumExpr = fmt.Sprintf(
			"COALESCE(SUM(CASE WHEN jsonb_typeof(data->'%s') = 'number' THEN (data->>'%s')::numeric ELSE 0 END), 0)::float8",
			sumField, sumField)
	}
	sql := fmt.Sprintf(
		"SELECT data->>'%s', COUNT(*), %s FROM records WHERE collection = $1 AND organization_id = $2 GROUP BY 1 ORDER BY 1 NULLS LAST",
		groupBy, sumExpr)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := pool.Query(ctx, sql, coll, org)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GroupStat{}
	for rows.Next() {
		var value *string
		var count int
		var sum *float64
		if err := rows.Scan(&value, &count, &sum); err != nil {
			return nil, err
		}
		g := GroupStat{Count: count, Sum: sum}
		if value != nil {
			g.Value = *value
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func groupStatsMemory(org, coll, groupBy, sumField string) []GroupStat {
	mu.RLock()
	defer mu.RUnlock()
	recs, _ := entitiesLocked()[coll].(map[string]any)
	byValue := map[string]*GroupStat{}
	var nullGroup *GroupStat
	for _, raw := range recs {
		rec, _ := raw.(map[string]any)
		if rec == nil || recordOrg(coll, rec) != org {
			continue
		}
		value, ok := scalarText(rec[groupBy])
		var g *GroupStat
		if !ok {
			if nullGroup == nil {
				nullGroup = &GroupStat{}
			}
			g = nullGroup
		} else {
			g = byValue[value]
			if g == nil {
				g = &GroupStat{Value: value}
				byValue[value] = g
			}
		}
		g.Count++
		if sumField != "" {
			if g.Sum == nil {
				zero := 0.0
				g.Sum = &zero
			}
			if n, ok := rec[sumField].(float64); ok {
				*g.Sum += n
			}
		}
	}
	out := make([]GroupStat, 0, len(byValue)+1)
	for _, g := range byValue {
		out = append(out, *g)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Value.(string) < out[j].Value.(string)
	})
	if nullGroup != nil {
		out = append(out, *nullGroup)
	}
	return out
}

// --- Header stats ----------------------------------------------------
//
// Aggregates over exactly the records a listing with the same
// search/filter parameters would return (all rows, not one page):
// the header widgets above a table. Count is always computed;
// sums/avgs/mins/maxs carry only the requested fields; groups
// carries one value->count map per requested groupBy field.

const (
	// MaxStatsAggFields caps fields per aggregation kind.
	MaxStatsAggFields = 10
	// MaxStatsGroupByFields caps groupBy fields per request.
	MaxStatsGroupByFields = 5
)

// StatsRequest names the aggregations to compute. Field lists are
// deduplicated during validation.
type StatsRequest struct {
	Sums    []string
	Avgs    []string
	Mins    []string
	Maxs    []string
	GroupBy []string
}

// StatsResult is the header-stats payload. Sums of a field with no
// numeric values are 0; avgs/mins/maxs are then null. Mins/maxs
// are numbers when every present scalar value is numeric, else
// the lexical extreme of the text forms (ISO dates sort
// chronologically). Missing/null/composite groupBy values group
// under the "null" key, so group counts always add up to Count.
type StatsResult struct {
	Count  int                       `json:"count"`
	Sums   map[string]float64        `json:"sums"`
	Avgs   map[string]*float64       `json:"avgs"`
	Mins   map[string]any            `json:"mins"`
	Maxs   map[string]any            `json:"maxs"`
	Groups map[string]map[string]int `json:"groups"`
}

func (r *StatsRequest) normalize() error {
	lists := []struct {
		name   string
		fields *[]string
		max    int
	}{
		{"sum", &r.Sums, MaxStatsAggFields},
		{"avg", &r.Avgs, MaxStatsAggFields},
		{"min", &r.Mins, MaxStatsAggFields},
		{"max", &r.Maxs, MaxStatsAggFields},
		{"groupBy", &r.GroupBy, MaxStatsGroupByFields},
	}
	for _, list := range lists {
		seen := map[string]bool{}
		out := make([]string, 0, len(*list.fields))
		for _, f := range *list.fields {
			if !ValidField(f) {
				return fmt.Errorf("%w: invalid %s field %q", ErrInvalidQuery, list.name, f)
			}
			if !seen[f] {
				seen[f] = true
				out = append(out, f)
			}
		}
		if len(out) > list.max {
			return fmt.Errorf("%w: at most %d %s fields", ErrInvalidQuery, list.max, list.name)
		}
		*list.fields = out
	}
	return nil
}

// CollectionStats aggregates one collection under q's search and
// filter predicates (scalar, multi, range, query-builder).
// Pagination/sort/include/fields are listing concerns and are
// rejected here rather than silently ignored. The bool is false
// for an unknown collection.
func CollectionStats(org, coll string, q Query, req StatsRequest) (StatsResult, bool, error) {
	org = tenant.Normalize(org)
	if q.Page != 0 || q.PerPage != 0 || q.Sort != "" || q.Dir != "" ||
		len(q.Include) > 0 || len(q.Fields) > 0 {
		return StatsResult{}, false, fmt.Errorf(
			"%w: stats accepts search/filter parameters only", ErrInvalidQuery)
	}
	if err := q.normalize(); err != nil {
		return StatsResult{}, false, err
	}
	if err := req.normalize(); err != nil {
		return StatsResult{}, false, err
	}
	ensureLoaded()
	mu.RLock()
	_, known := entitiesLocked()[coll].(map[string]any)
	mu.RUnlock()
	if !known {
		return StatsResult{}, false, nil
	}
	if pool != nil {
		Flush()
		result, err := collectionStatsSQL(org, coll, q, req)
		if err != nil {
			fmt.Fprintln(os.Stderr, "store: collection stats:", err)
			return StatsResult{}, true, err
		}
		return result, true, nil
	}
	return collectionStatsMemory(org, coll, q, req), true, nil
}

func newStatsResult(req StatsRequest) StatsResult {
	result := StatsResult{
		Sums:   map[string]float64{},
		Avgs:   map[string]*float64{},
		Mins:   map[string]any{},
		Maxs:   map[string]any{},
		Groups: map[string]map[string]int{},
	}
	for _, f := range req.Sums {
		result.Sums[f] = 0
	}
	for _, f := range req.Avgs {
		result.Avgs[f] = nil
	}
	for _, f := range req.Mins {
		result.Mins[f] = nil
	}
	for _, f := range req.Maxs {
		result.Maxs[f] = nil
	}
	for _, f := range req.GroupBy {
		result.Groups[f] = map[string]int{}
	}
	return result
}

// extremum accumulates one min/max field: numeric extremes for an
// all-numeric field, lexical extremes otherwise (see StatsResult).
type extremum struct {
	scalars  int
	numerics int
	numMin   float64
	numMax   float64
	textMin  string
	textMax  string
}

func (e *extremum) add(v any) {
	text, ok := scalarText(v)
	if !ok {
		return
	}
	if e.scalars == 0 || text < e.textMin {
		e.textMin = text
	}
	if e.scalars == 0 || text > e.textMax {
		e.textMax = text
	}
	e.scalars++
	if num, ok := v.(float64); ok {
		if e.numerics == 0 || num < e.numMin {
			e.numMin = num
		}
		if e.numerics == 0 || num > e.numMax {
			e.numMax = num
		}
		e.numerics++
	}
}

func (e *extremum) min() any {
	switch {
	case e.scalars == 0:
		return nil
	case e.numerics == e.scalars:
		return e.numMin
	default:
		return e.textMin
	}
}

func (e *extremum) max() any {
	switch {
	case e.scalars == 0:
		return nil
	case e.numerics == e.scalars:
		return e.numMax
	default:
		return e.textMax
	}
}

func collectionStatsMemory(org, coll string, q Query, req StatsRequest) StatsResult {
	mu.RLock()
	defer mu.RUnlock()
	countQuery() // one batched pass over the collection
	result := newStatsResult(req)
	avgSums := map[string]float64{}
	avgCounts := map[string]int{}
	extrema := map[string]*extremum{}
	for _, f := range append(append([]string{}, req.Mins...), req.Maxs...) {
		if extrema[f] == nil {
			extrema[f] = &extremum{}
		}
	}
	needle := newSearchNeedle(q.Search)
	recs, _ := entitiesLocked()[coll].(map[string]any)
	for _, raw := range recs {
		rec, _ := raw.(map[string]any)
		if rec == nil || recordOrg(coll, rec) != org {
			continue
		}
		if !filtersMatch(rec, q.Filters) || !advancedFiltersMatch(rec, q) {
			continue
		}
		if q.Search != "" && !recordMatchesNeedle(rec, needle) {
			continue
		}
		result.Count++
		for _, f := range req.Sums {
			if num, ok := rec[f].(float64); ok {
				result.Sums[f] += num
			}
		}
		for _, f := range req.Avgs {
			if num, ok := rec[f].(float64); ok {
				avgSums[f] += num
				avgCounts[f]++
			}
		}
		for f, e := range extrema {
			e.add(rec[f])
		}
		for _, f := range req.GroupBy {
			key, ok := scalarText(rec[f])
			if !ok {
				key = "null"
			}
			result.Groups[f][key]++
		}
	}
	for _, f := range req.Avgs {
		if avgCounts[f] > 0 {
			avg := avgSums[f] / float64(avgCounts[f])
			result.Avgs[f] = &avg
		}
	}
	for _, f := range req.Mins {
		result.Mins[f] = extrema[f].min()
	}
	for _, f := range req.Maxs {
		result.Maxs[f] = extrema[f].max()
	}
	return result
}

// statColumn describes one selected aggregate column so the row
// can be scanned back into the result shape.
type statColumn struct {
	kind  string // count, sum, avg, numMin, numMax, textMin, textMax, scalars, numerics
	field string
}

// buildStatsSQL renders the aggregate query plus one GROUP BY
// query per groupBy field, all sharing the listing's filter/search
// WHERE clause and bound arguments. Only validated field names are
// interpolated.
func buildStatsSQL(org, coll string, q Query, req StatsRequest) (aggSQL string, groupSQLs []string, args []any, columns []statColumn) {
	var where strings.Builder
	where.WriteString("r.collection = $1 AND r.organization_id = $2")
	args = []any{coll, tenant.Normalize(org)}
	next := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	writeFilterPredicates(&where, q, next)
	if q.Search != "" {
		fmt.Fprintf(&where, ` AND r.data::text ILIKE %s ESCAPE '\'`,
			next("%"+escapeLike(q.Search)+"%"))
	}

	numeric := func(f string) string {
		return fmt.Sprintf("CASE WHEN jsonb_typeof(r.data->'%s') = 'number' THEN (r.data->>'%s')::numeric END", f, f)
	}
	exprs := []string{"COUNT(*)"}
	columns = []statColumn{{kind: "count"}}
	for _, f := range req.Sums {
		exprs = append(exprs, fmt.Sprintf("COALESCE(SUM(%s), 0)::float8", numeric(f)))
		columns = append(columns, statColumn{"sum", f})
	}
	for _, f := range req.Avgs {
		exprs = append(exprs, fmt.Sprintf("AVG(%s)::float8", numeric(f)))
		columns = append(columns, statColumn{"avg", f})
	}
	// One extremum block per distinct min/max field: numeric and
	// lexical extremes plus the counts that decide which to report.
	seen := map[string]bool{}
	for _, f := range append(append([]string{}, req.Mins...), req.Maxs...) {
		if seen[f] {
			continue
		}
		seen[f] = true
		scalar := fmt.Sprintf("CASE WHEN jsonb_typeof(r.data->'%s') IN ('string','number','boolean') THEN r.data->>'%s' END", f, f)
		exprs = append(exprs,
			fmt.Sprintf("MIN(%s)::float8", numeric(f)),
			fmt.Sprintf("MAX(%s)::float8", numeric(f)),
			fmt.Sprintf("MIN(%s)", scalar),
			fmt.Sprintf("MAX(%s)", scalar),
			fmt.Sprintf("COUNT(%s)", scalar),
			fmt.Sprintf("COUNT(%s)", numeric(f)),
		)
		for _, kind := range []string{"numMin", "numMax", "textMin", "textMax", "scalars", "numerics"} {
			columns = append(columns, statColumn{kind, f})
		}
	}
	aggSQL = "SELECT " + strings.Join(exprs, ", ") + " FROM records r WHERE " + where.String()
	for _, f := range req.GroupBy {
		groupSQLs = append(groupSQLs, fmt.Sprintf(
			"SELECT CASE WHEN jsonb_typeof(r.data->'%s') IN ('string','number','boolean') THEN r.data->>'%s' END, COUNT(*) "+
				"FROM records r WHERE %s GROUP BY 1",
			f, f, where.String()))
	}
	return aggSQL, groupSQLs, args, columns
}

func collectionStatsSQL(org, coll string, q Query, req StatsRequest) (StatsResult, error) {
	aggSQL, groupSQLs, args, columns := buildStatsSQL(org, coll, q, req)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	result := newStatsResult(req)
	// Scan destinations typed per column kind.
	var count int64
	sums := map[string]*float64{}
	avgs := map[string]**float64{}
	extrema := map[string]*struct {
		numMin, numMax   *float64
		textMin, textMax *string
		scalars          int64
		numerics         int64
	}{}
	dest := make([]any, 0, len(columns))
	for _, col := range columns {
		switch col.kind {
		case "count":
			dest = append(dest, &count)
		case "sum":
			v := new(float64)
			sums[col.field] = v
			dest = append(dest, v)
		case "avg":
			v := new(*float64)
			avgs[col.field] = v
			dest = append(dest, v)
		default:
			e := extrema[col.field]
			if e == nil {
				e = &struct {
					numMin, numMax   *float64
					textMin, textMax *string
					scalars          int64
					numerics         int64
				}{}
				extrema[col.field] = e
			}
			switch col.kind {
			case "numMin":
				dest = append(dest, &e.numMin)
			case "numMax":
				dest = append(dest, &e.numMax)
			case "textMin":
				dest = append(dest, &e.textMin)
			case "textMax":
				dest = append(dest, &e.textMax)
			case "scalars":
				dest = append(dest, &e.scalars)
			case "numerics":
				dest = append(dest, &e.numerics)
			}
		}
	}
	countQuery() // aggregates in one query
	if err := pool.QueryRow(ctx, aggSQL, args...).Scan(dest...); err != nil {
		return StatsResult{}, err
	}
	result.Count = int(count)
	for f, v := range sums {
		result.Sums[f] = *v
	}
	for f, v := range avgs {
		result.Avgs[f] = *v
	}
	for _, f := range req.Mins {
		if e := extrema[f]; e != nil && e.scalars > 0 {
			if e.numerics == e.scalars {
				result.Mins[f] = *e.numMin
			} else {
				result.Mins[f] = *e.textMin
			}
		}
	}
	for _, f := range req.Maxs {
		if e := extrema[f]; e != nil && e.scalars > 0 {
			if e.numerics == e.scalars {
				result.Maxs[f] = *e.numMax
			} else {
				result.Maxs[f] = *e.textMax
			}
		}
	}
	for i, f := range req.GroupBy {
		countQuery() // one GROUP BY per requested field
		rows, err := pool.Query(ctx, groupSQLs[i], args...)
		if err != nil {
			return StatsResult{}, err
		}
		for rows.Next() {
			var value *string
			var n int64
			if err := rows.Scan(&value, &n); err != nil {
				rows.Close()
				return StatsResult{}, err
			}
			key := "null"
			if value != nil {
				key = *value
			}
			result.Groups[f][key] = int(n)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return StatsResult{}, err
		}
		rows.Close()
	}
	return result, nil
}
