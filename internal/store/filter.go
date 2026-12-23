package store

// Non-scalar collection filters: multi-select (IN), inclusive
// date/number ranges, and a query-builder rule tree. They compose
// with the original scalar filter[field]=value, search, sorting
// and pagination — every present predicate must match (AND) — and
// they run identically in the memory store and in Postgres SQL.
//
// Comparison semantics, shared by both paths:
//   - eq/neq/in compare the field's scalar text form (see
//     scalarText), except a JSON-number query-builder value also
//     matches a numeric field numerically (100 matches 100.0).
//   - gt/gte/lt/lte and ranges compare numerically when the field
//     value is a number and the bound parses as a number, and
//     lexically on the text form otherwise — which is chronological
//     for ISO date/datetime strings. Missing, null and composite
//     (array/object) values never match a comparison.
//   - contains is a case-insensitive substring match on the
//     scalar text form.
//   - isEmpty matches a missing field, null, "", [] and {};
//     isNotEmpty is its exact negation. neq requires a present
//     scalar value (SQL NULL semantics), so use isEmpty/neq
//     together to also catch missing values.
//
// Field names are validated against ValidField before they are
// interpolated into SQL; every value is a bound parameter.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
)

// Limits for non-scalar filters. Anything beyond them is a client
// error (400), never silently truncated.
const (
	// MaxMultiFilterValues caps filter[field][]=... values per field.
	MaxMultiFilterValues = 100
	// MaxQueryFilterBytes caps the filter[query]= JSON document.
	MaxQueryFilterBytes = 16 << 10
	// MaxQueryFilterDepth caps rule-tree nesting (root is depth 1).
	MaxQueryFilterDepth = 5
	// MaxQueryFilterNodes caps groups + constraints in one tree.
	MaxQueryFilterNodes = 50
	// MaxQueryFilterInValues caps an `in` constraint's value list.
	MaxQueryFilterInValues = 100

	maxFilterValueLen = 1000
)

// RangeFilter is one inclusive range: From is the lower bound
// (filter[field][from], alias [min]), To the upper bound
// (filter[field][to], alias [max]). Either bound may be absent.
type RangeFilter struct {
	From    string
	HasFrom bool
	To      string
	HasTo   bool
}

// FilterNode is one query-builder rule-tree node:
//
//	{"type":"constraint","field":"status","operator":"eq","value":"new"}
//	{"type":"group","boolean":"and","rules":[ ...nodes... ]}
//
// Operators: eq, neq, gt, gte, lt, lte, contains, isEmpty,
// isNotEmpty, in. `in` takes a JSON array of scalars; isEmpty and
// isNotEmpty take no value; every other operator takes one scalar
// (string, number or boolean). A group's boolean is "and" (the
// default when omitted) or "or". Type may be omitted when the
// shape is unambiguous (rules -> group, field/operator ->
// constraint); it is normalized during validation.
type FilterNode struct {
	Type     string        `json:"type"`
	Field    string        `json:"field,omitempty"`
	Operator string        `json:"operator,omitempty"`
	Value    any           `json:"value,omitempty"`
	Boolean  string        `json:"boolean,omitempty"`
	Rules    []*FilterNode `json:"rules,omitempty"`
}

var filterOperators = map[string]bool{
	"eq": true, "neq": true, "gt": true, "gte": true, "lt": true,
	"lte": true, "contains": true, "isEmpty": true,
	"isNotEmpty": true, "in": true,
}

// ParseQueryFilter parses and validates a filter[query]= JSON rule
// tree. Unknown keys, malformed JSON, trailing data, invalid
// fields/operators and depth/size overruns are all ErrInvalidQuery.
func ParseQueryFilter(raw string) (*FilterNode, error) {
	if len(raw) > MaxQueryFilterBytes {
		return nil, fmt.Errorf("%w: filter[query] exceeds %d bytes", ErrInvalidQuery, MaxQueryFilterBytes)
	}
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.DisallowUnknownFields()
	var node FilterNode
	if err := dec.Decode(&node); err != nil {
		return nil, fmt.Errorf("%w: filter[query] is not a valid rule tree: %v", ErrInvalidQuery, err)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return nil, fmt.Errorf("%w: filter[query] has trailing data", ErrInvalidQuery)
	}
	if err := validateFilterNode(&node); err != nil {
		return nil, err
	}
	return &node, nil
}

// validateFilterNode checks a whole tree (also used for trees built
// programmatically) and normalizes type/boolean/value spellings.
func validateFilterNode(root *FilterNode) error {
	nodes := 0
	return validateNode(root, 1, &nodes)
}

func validateNode(n *FilterNode, depth int, nodes *int) error {
	if n == nil {
		return fmt.Errorf("%w: filter rule must be an object", ErrInvalidQuery)
	}
	*nodes++
	if *nodes > MaxQueryFilterNodes {
		return fmt.Errorf("%w: filter[query] exceeds %d rules", ErrInvalidQuery, MaxQueryFilterNodes)
	}
	if depth > MaxQueryFilterDepth {
		return fmt.Errorf("%w: filter[query] exceeds depth %d", ErrInvalidQuery, MaxQueryFilterDepth)
	}
	if n.Type == "" {
		switch {
		case len(n.Rules) > 0:
			n.Type = "group"
		case n.Field != "" || n.Operator != "":
			n.Type = "constraint"
		default:
			return fmt.Errorf("%w: filter rule needs a type", ErrInvalidQuery)
		}
	}
	switch n.Type {
	case "group":
		if n.Field != "" || n.Operator != "" || n.Value != nil {
			return fmt.Errorf("%w: filter group must not carry field/operator/value", ErrInvalidQuery)
		}
		n.Boolean = strings.ToLower(n.Boolean)
		if n.Boolean == "" {
			n.Boolean = "and"
		}
		if n.Boolean != "and" && n.Boolean != "or" {
			return fmt.Errorf("%w: filter group boolean must be and or or", ErrInvalidQuery)
		}
		if len(n.Rules) == 0 {
			return fmt.Errorf("%w: filter group needs at least one rule", ErrInvalidQuery)
		}
		for _, rule := range n.Rules {
			if err := validateNode(rule, depth+1, nodes); err != nil {
				return err
			}
		}
		return nil
	case "constraint":
		if n.Boolean != "" || len(n.Rules) > 0 {
			return fmt.Errorf("%w: filter constraint must not carry boolean/rules", ErrInvalidQuery)
		}
		if !ValidField(n.Field) {
			return fmt.Errorf("%w: invalid filter field %q", ErrInvalidQuery, n.Field)
		}
		if !filterOperators[n.Operator] {
			return fmt.Errorf("%w: invalid filter operator %q", ErrInvalidQuery, n.Operator)
		}
		switch n.Operator {
		case "isEmpty", "isNotEmpty":
			if n.Value != nil {
				return fmt.Errorf("%w: operator %s takes no value", ErrInvalidQuery, n.Operator)
			}
		case "in":
			values, err := scalarList(n.Value)
			if err != nil {
				return err
			}
			if len(values) == 0 || len(values) > MaxQueryFilterInValues {
				return fmt.Errorf("%w: operator in needs 1..%d values", ErrInvalidQuery, MaxQueryFilterInValues)
			}
			n.Value = values
		default:
			v, err := scalarValue(n.Value)
			if err != nil {
				return err
			}
			n.Value = v
		}
		return nil
	default:
		return fmt.Errorf("%w: invalid filter rule type %q", ErrInvalidQuery, n.Type)
	}
}

// scalarValue validates one constraint value: a string, number or
// boolean (ints from programmatic callers normalize to float64).
func scalarValue(v any) (any, error) {
	switch t := v.(type) {
	case string:
		if len(t) > maxFilterValueLen {
			return nil, fmt.Errorf("%w: filter value too long", ErrInvalidQuery)
		}
		return t, nil
	case float64:
		if math.IsNaN(t) || math.IsInf(t, 0) {
			return nil, fmt.Errorf("%w: filter value must be finite", ErrInvalidQuery)
		}
		return t, nil
	case bool:
		return t, nil
	case int:
		return float64(t), nil
	case int64:
		return float64(t), nil
	default:
		return nil, fmt.Errorf("%w: filter value must be a string, number or boolean", ErrInvalidQuery)
	}
}

func scalarList(v any) ([]any, error) {
	var raw []any
	switch t := v.(type) {
	case []any:
		raw = t
	case []string:
		for _, s := range t {
			raw = append(raw, s)
		}
	default:
		return nil, fmt.Errorf("%w: operator in needs an array value", ErrInvalidQuery)
	}
	out := make([]any, 0, len(raw))
	for _, item := range raw {
		v, err := scalarValue(item)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, nil
}

// validateNonScalarFilters checks the multi/range/tree parts of a
// Query (called from Query.normalize).
func (q *Query) validateNonScalarFilters() error {
	for field, values := range q.MultiFilters {
		if !ValidField(field) {
			return fmt.Errorf("%w: invalid filter field %q", ErrInvalidQuery, field)
		}
		if len(values) == 0 || len(values) > MaxMultiFilterValues {
			return fmt.Errorf("%w: filter[%s][] needs 1..%d values", ErrInvalidQuery, field, MaxMultiFilterValues)
		}
		for _, v := range values {
			if len(v) > maxFilterValueLen {
				return fmt.Errorf("%w: filter value too long", ErrInvalidQuery)
			}
		}
	}
	for field, r := range q.RangeFilters {
		if !ValidField(field) {
			return fmt.Errorf("%w: invalid filter field %q", ErrInvalidQuery, field)
		}
		if !r.HasFrom && !r.HasTo {
			return fmt.Errorf("%w: filter[%s] range needs a from/to bound", ErrInvalidQuery, field)
		}
		for _, bound := range []struct {
			value string
			set   bool
		}{{r.From, r.HasFrom}, {r.To, r.HasTo}} {
			if bound.set && (bound.value == "" || len(bound.value) > maxFilterValueLen) {
				return fmt.Errorf("%w: filter[%s] range bound must be non-empty", ErrInvalidQuery, field)
			}
		}
	}
	if q.QueryFilter != nil {
		// Validation also normalizes the spellings the matchers
		// rely on (type/boolean defaults, value types).
		return validateFilterNode(q.QueryFilter)
	}
	return nil
}

// --- Memory matching -------------------------------------------------

// advancedFiltersMatch applies multi, range and query-builder
// predicates to one record (scalar filters stay in filtersMatch).
func advancedFiltersMatch(rec map[string]any, q Query) bool {
	for field, values := range q.MultiFilters {
		got, ok := scalarText(rec[field])
		if !ok || !containsString(values, got) {
			return false
		}
	}
	for field, r := range q.RangeFilters {
		if r.HasFrom {
			if c, ok := compareToBound(rec[field], r.From); !ok || c < 0 {
				return false
			}
		}
		if r.HasTo {
			if c, ok := compareToBound(rec[field], r.To); !ok || c > 0 {
				return false
			}
		}
	}
	if q.QueryFilter != nil && !filterNodeMatches(rec, q.QueryFilter) {
		return false
	}
	return true
}

func containsString(values []string, want string) bool {
	for _, v := range values {
		if v == want {
			return true
		}
	}
	return false
}

// compareToBound compares a record value against a string bound:
// numerically for a numeric value with a numeric bound, lexically
// on the text form otherwise. ok=false for missing/null/composite
// values and for a numeric value against a non-numeric bound.
func compareToBound(v any, bound string) (int, bool) {
	if num, isNum := v.(float64); isNum {
		b, err := strconv.ParseFloat(bound, 64)
		if err != nil || math.IsNaN(b) || math.IsInf(b, 0) {
			return 0, false
		}
		switch {
		case num < b:
			return -1, true
		case num > b:
			return 1, true
		default:
			return 0, true
		}
	}
	text, ok := scalarText(v)
	if !ok {
		return 0, false
	}
	return strings.Compare(text, bound), true
}

func filterNodeMatches(rec map[string]any, n *FilterNode) bool {
	if n.Type == "group" {
		if n.Boolean == "or" {
			for _, rule := range n.Rules {
				if filterNodeMatches(rec, rule) {
					return true
				}
			}
			return false
		}
		for _, rule := range n.Rules {
			if !filterNodeMatches(rec, rule) {
				return false
			}
		}
		return true
	}
	value := rec[n.Field]
	switch n.Operator {
	case "isEmpty":
		return isEmptyValue(value)
	case "isNotEmpty":
		return !isEmptyValue(value)
	case "eq":
		return valueEquals(value, n.Value)
	case "neq":
		_, scalar := scalarText(value)
		return scalar && !valueEquals(value, n.Value)
	case "in":
		for _, want := range n.Value.([]any) {
			if valueEquals(value, want) {
				return true
			}
		}
		return false
	case "contains":
		text, ok := scalarText(value)
		return ok && containsFold(text, canonicalText(n.Value))
	default: // gt, gte, lt, lte
		c, ok := compareToBound(value, canonicalText(n.Value))
		if !ok {
			return false
		}
		switch n.Operator {
		case "gt":
			return c > 0
		case "gte":
			return c >= 0
		case "lt":
			return c < 0
		default: // lte
			return c <= 0
		}
	}
}

// isEmptyValue: missing/null, "", [] and {} are empty.
func isEmptyValue(v any) bool {
	switch t := v.(type) {
	case nil:
		return true
	case string:
		return t == ""
	case []any:
		return len(t) == 0
	case map[string]any:
		return len(t) == 0
	default:
		return false
	}
}

// valueEquals is eq semantics: a JSON-number filter value matches
// a numeric field numerically; everything else compares scalar
// text forms (so "100" also matches the number 100, exactly like
// the scalar filter[field]=100).
func valueEquals(recValue, filterValue any) bool {
	if num, ok := recValue.(float64); ok {
		if want, ok := filterValue.(float64); ok {
			return num == want
		}
	}
	got, ok := scalarText(recValue)
	return ok && got == canonicalText(filterValue)
}

// canonicalText is a filter value's text form: strings as-is,
// numbers/booleans in JSON spelling.
func canonicalText(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	b, _ := json.Marshal(v)
	return string(bytes.TrimSpace(b))
}

// --- SQL predicates --------------------------------------------------

// writeFilterPredicates appends every filter predicate of q
// (scalar, multi, range, query-builder) as AND conditions. Sorted
// field names keep the SQL deterministic. Only validated field
// names are interpolated; next binds each value as a parameter.
func writeFilterPredicates(where *strings.Builder, q Query, next func(any) string) {
	for _, f := range sortedKeys(q.Filters) {
		fmt.Fprintf(where, " AND r.data->>'%s' = %s", f, next(q.Filters[f]))
	}
	for _, f := range sortedKeys(q.MultiFilters) {
		values := append([]string(nil), q.MultiFilters[f]...)
		fmt.Fprintf(where,
			" AND jsonb_typeof(r.data->'%s') IN ('string','number','boolean') AND r.data->>'%s' = ANY(%s::text[])",
			f, f, next(values))
	}
	for _, f := range sortedKeys(q.RangeFilters) {
		r := q.RangeFilters[f]
		if r.HasFrom {
			fmt.Fprintf(where, " AND %s", comparisonSQL(f, ">=", r.From, next))
		}
		if r.HasTo {
			fmt.Fprintf(where, " AND %s", comparisonSQL(f, "<=", r.To, next))
		}
	}
	if q.QueryFilter != nil {
		fmt.Fprintf(where, " AND %s", filterNodeSQL(q.QueryFilter, next))
	}
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// comparisonSQL renders one gt/gte/lt/lte/range comparison. A
// numeric bound gets a numeric branch for numeric fields plus a
// lexical branch for string/boolean fields; a non-numeric bound
// (a date) only ever matches string/boolean fields lexically —
// the memory path's compareToBound exactly.
func comparisonSQL(field, op, bound string, next func(any) string) string {
	text := next(bound)
	if num, err := strconv.ParseFloat(bound, 64); err == nil &&
		!math.IsNaN(num) && !math.IsInf(num, 0) {
		// The numeric bound binds as text and casts in SQL, so
		// parameter typing never depends on float->numeric
		// inference in the driver.
		return fmt.Sprintf(
			"((jsonb_typeof(r.data->'%s') = 'number' AND (r.data->>'%s')::numeric %s (%s::text)::numeric) "+
				"OR (jsonb_typeof(r.data->'%s') IN ('string','boolean') AND r.data->>'%s' %s %s))",
			field, field, op, next(numericText(num)), field, field, op, text)
	}
	return fmt.Sprintf(
		"(jsonb_typeof(r.data->'%s') IN ('string','boolean') AND r.data->>'%s' %s %s)",
		field, field, op, text)
}

func filterNodeSQL(n *FilterNode, next func(any) string) string {
	if n.Type == "group" {
		joiner := " AND "
		if n.Boolean == "or" {
			joiner = " OR "
		}
		parts := make([]string, 0, len(n.Rules))
		for _, rule := range n.Rules {
			parts = append(parts, filterNodeSQL(rule, next))
		}
		return "(" + strings.Join(parts, joiner) + ")"
	}
	f := n.Field
	scalar := fmt.Sprintf("jsonb_typeof(r.data->'%s') IN ('string','number','boolean')", f)
	switch n.Operator {
	case "isEmpty":
		return fmt.Sprintf(
			"(r.data->'%s' IS NULL OR r.data->'%s' = 'null'::jsonb OR r.data->>'%s' = '' "+
				"OR r.data->'%s' = '[]'::jsonb OR r.data->'%s' = '{}'::jsonb)",
			f, f, f, f, f)
	case "isNotEmpty":
		return "NOT " + filterNodeSQL(&FilterNode{Type: "constraint", Field: f, Operator: "isEmpty"}, next)
	case "eq":
		return "(" + scalar + " AND " + equalitySQL(f, n.Value, next) + ")"
	case "neq":
		return "(" + scalar + " AND NOT " + equalitySQL(f, n.Value, next) + ")"
	case "in":
		values := n.Value.([]any)
		texts := make([]string, 0, len(values))
		var nums []string
		for _, v := range values {
			texts = append(texts, canonicalText(v))
			if num, ok := v.(float64); ok {
				nums = append(nums, numericText(num))
			}
		}
		expr := fmt.Sprintf("r.data->>'%s' = ANY(%s::text[])", f, next(texts))
		if len(nums) > 0 {
			expr = fmt.Sprintf("(%s OR (jsonb_typeof(r.data->'%s') = 'number' AND (r.data->>'%s')::numeric = ANY((%s::text[])::numeric[])))",
				expr, f, f, next(nums))
		}
		return "(" + scalar + " AND " + expr + ")"
	case "contains":
		pattern := next("%" + escapeLike(canonicalText(n.Value)) + "%")
		return fmt.Sprintf("(%s AND r.data->>'%s' ILIKE %s ESCAPE '\\')", scalar, f, pattern)
	default: // gt, gte, lt, lte
		op := map[string]string{"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}[n.Operator]
		return comparisonSQL(f, op, canonicalText(n.Value), next)
	}
}

// equalitySQL is eq's inner comparison (the caller adds the scalar
// type guard): numeric filter values also match numerically.
func equalitySQL(field string, value any, next func(any) string) string {
	text := next(canonicalText(value))
	if num, ok := value.(float64); ok {
		return fmt.Sprintf(
			"((jsonb_typeof(r.data->'%s') = 'number' AND (r.data->>'%s')::numeric = (%s::text)::numeric) OR r.data->>'%s' = %s)",
			field, field, next(numericText(num)), field, text)
	}
	return fmt.Sprintf("r.data->>'%s' = %s", field, text)
}

// numericText renders a finite float as a plain numeric literal
// string Postgres can cast (bound as a text parameter).
func numericText(num float64) string {
	return strconv.FormatFloat(num, 'g', -1, 64)
}
