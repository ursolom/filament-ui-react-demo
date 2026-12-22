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
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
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
)

// Query is one collection listing request. Page is 1-based;
// PerPage defaults to 25; values above 100 are invalid (400), not
// silently capped — a client asking for more than the UI shows is
// a bug to surface, not accommodate. Sort is a field name ("" = by
// id; an include label field like "projectName" sorts by the
// joined label), Dir "asc" (default) or "desc". Filters are exact
// matches on the field's text form (data->>'field' in SQL).
// Search is a case-insensitive substring match over the record
// (and included relation labels). Include names belongsTo
// relations whose labels ride each row DTO as `<relation>Name`
// (see relations.go). Fields projects the DTO to those fields
// (+id, +include labels): list pages request only their columns.
type Query struct {
	Page    int
	PerPage int
	Search  string
	Sort    string
	Dir     string
	Filters map[string]string
	Include []string
	Fields  []string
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
	for f := range q.Filters {
		if !ValidField(f) {
			return fmt.Errorf("%w: invalid filter field %q", ErrInvalidQuery, f)
		}
	}
	return nil
}

// Page is one page of records plus the totals a pager needs.
type Page struct {
	Data       []any `json:"data"`
	Total      int   `json:"total"`
	Page       int   `json:"page"`
	PerPage    int   `json:"perPage"`
	TotalPages int   `json:"totalPages"`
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
func QueryCollection(coll string, q Query) (Page, bool, error) {
	return queryCollection(coll, q, nil)
}

// Relation returns one page of the relation collection's records
// that belong to parent record id (see relationSpec for the
// convention). The bool is false when the parent collection, the
// relation collection, or the parent record does not exist.
func Relation(parent, id, relation string, q Query) (Page, bool, error) {
	ensureLoaded()
	mu.RLock()
	parentRecs, parentKnown := entitiesLocked()[parent].(map[string]any)
	_, relationKnown := entitiesLocked()[relation].(map[string]any)
	var parentRec map[string]any
	if parentKnown {
		parentRec, _ = parentRecs[id].(map[string]any)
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
	return queryCollection(relation, q, spec)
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

func queryCollection(coll string, q Query, rel *relationSpec) (Page, bool, error) {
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
		page, err := queryCollectionSQL(coll, q, rel, includes)
		if err != nil {
			fmt.Fprintln(os.Stderr, "store: query:", err)
			return Page{}, true, err
		}
		return page, true, nil
	}
	return queryCollectionMemory(coll, q, rel, includes), true, nil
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
func buildQuerySQL(coll string, q Query, rel *relationSpec, includes []BelongsTo) (countSQL, dataSQL string, args []any) {
	var where strings.Builder
	where.WriteString("r.collection = $1")
	args = []any{coll}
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
	// Sorted filter fields keep the SQL (and tests) deterministic.
	fields := make([]string, 0, len(q.Filters))
	for f := range q.Filters {
		fields = append(fields, f)
	}
	sort.Strings(fields)
	for _, f := range fields {
		fmt.Fprintf(&where, " AND r.data->>'%s' = %s", f, next(q.Filters[f]))
	}
	// Include joins: one LEFT JOIN per belongsTo relation, labels
	// resolved inside this single query (no N+1, no extra request).
	joins := ""
	labelExpr := map[string]string{} // label field -> SQL expression
	for i, inc := range includes {
		alias := fmt.Sprintf("j%d", i)
		joins += fmt.Sprintf(" LEFT JOIN records %s ON %s.collection = %s AND %s.id = r.data->>'%s'",
			alias, alias, next(inc.Target), alias, inc.ForeignKey)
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
		" OFFSET " + next((q.Page-1)*q.PerPage)
	return countSQL, dataSQL, args
}

func escapeLike(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}

func queryCollectionSQL(coll string, q Query, rel *relationSpec, includes []BelongsTo) (Page, error) {
	countSQL, dataSQL, args := buildQuerySQL(coll, q, rel, includes)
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

func queryCollectionMemory(coll string, q Query, rel *relationSpec, includes []BelongsTo) Page {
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
		if rec == nil {
			continue
		}
		if rel != nil && !relationMatches(id, rec, rel) {
			continue
		}
		if !filtersMatch(rec, q.Filters) {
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
		rows = enrichLabelsLocked(rows, includes)
		for i := range matched {
			matched[i].rec = rows[i]
		}
	}
	if q.Search != "" {
		kept := matched[:0]
		for _, e := range matched {
			if recordMatches(e.rec, q.Search) {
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
	start := (q.Page - 1) * q.PerPage
	if start > total {
		start = total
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
	case float64, bool:
		b, err := json.Marshal(t)
		return string(b), err == nil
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
func Patch(coll, id string, partial map[string]any) (map[string]any, bool) {
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return nil, false
	}
	rec, ok := recs[id].(map[string]any)
	if !ok {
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
	recs[id] = merged
	b, _ := json.Marshal(merged)
	scheduleLocked(false, map[recordKey][]byte{{coll, id}: b}, nil, false)
	return merged, true
}

// --- Stats ----------------------------------------------------------

// Stats returns the record count of every collection.
func Stats() map[string]int {
	ensureLoaded()
	if pool != nil {
		Flush()
		if counts, err := statsSQL(); err == nil {
			return counts
		} else {
			fmt.Fprintln(os.Stderr, "store: stats:", err)
		}
	}
	mu.RLock()
	defer mu.RUnlock()
	out := map[string]int{}
	for coll, recs := range entitiesLocked() {
		if m, ok := recs.(map[string]any); ok {
			out[coll] = len(m)
		}
	}
	return out
}

func statsSQL() (map[string]int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := pool.Query(ctx,
		`SELECT collection, COUNT(*) FROM records GROUP BY collection`)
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
func GroupStats(coll, groupBy, sumField string) ([]GroupStat, bool, error) {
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
		groups, err := groupStatsSQL(coll, groupBy, sumField)
		if err != nil {
			fmt.Fprintln(os.Stderr, "store: group stats:", err)
			return nil, true, err
		}
		return groups, true, nil
	}
	return groupStatsMemory(coll, groupBy, sumField), true, nil
}

func groupStatsSQL(coll, groupBy, sumField string) ([]GroupStat, error) {
	sumExpr := "NULL"
	if sumField != "" {
		sumExpr = fmt.Sprintf(
			"COALESCE(SUM(CASE WHEN jsonb_typeof(data->'%s') = 'number' THEN (data->>'%s')::numeric ELSE 0 END), 0)::float8",
			sumField, sumField)
	}
	sql := fmt.Sprintf(
		"SELECT data->>'%s', COUNT(*), %s FROM records WHERE collection = $1 GROUP BY 1 ORDER BY 1 NULLS LAST",
		groupBy, sumExpr)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	rows, err := pool.Query(ctx, sql, coll)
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

func groupStatsMemory(coll, groupBy, sumField string) []GroupStat {
	mu.RLock()
	defer mu.RUnlock()
	recs, _ := entitiesLocked()[coll].(map[string]any)
	byValue := map[string]*GroupStat{}
	var nullGroup *GroupStat
	for _, raw := range recs {
		rec, _ := raw.(map[string]any)
		if rec == nil {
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
