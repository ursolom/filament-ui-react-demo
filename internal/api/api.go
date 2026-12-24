// Package api holds every Go API handler behind the single
// catch-all route.go (app/api/[[...path]]/route.go). One route file
// means one serverless function on hosts that cap them (Vercel
// Hobby allows 12 total; twelve individual route.go files plus the
// admin/app/gallery pages exceeded it) — but one function is not
// one endpoint: Dispatch routes internally to a per-resource REST
// API (paginated/filtered/sorted collection listings, record CRUD,
// relations, stats, search, notifications, auth). Adding an
// endpoint adds a Dispatch case, never another function.
package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"filament-ui-react-demo/internal/auth"
	"filament-ui-react-demo/internal/httpx"
	"filament-ui-react-demo/internal/store"
)

type orgContextKey struct{}
type userContextKey struct{}

// organizationID is the caller's tenant, set by Dispatch from the
// authenticated user record. Every store call is scoped to it.
func organizationID(r *http.Request) string {
	org, _ := r.Context().Value(orgContextKey{}).(string)
	return org
}

// userID is the authenticated caller's id, set by Dispatch
// alongside the organization (upload sessions record their
// creator; scoping itself is by organization).
func userID(r *http.Request) string {
	id, _ := r.Context().Value(userContextKey{}).(string)
	return id
}

// authBodyLimit caps login/register bodies: credentials are small,
// and the cap runs before any PBKDF2 work.
const authBodyLimit = 16 << 10

// Dispatch is the single entry point for /api/*.
func Dispatch(w http.ResponseWriter, r *http.Request) {
	if httpx.CORS(w, r) {
		return
	}
	// CSRF: a cross-origin mutation is refused before auth or any
	// handler runs (see httpx.MutationOriginAllowed).
	if !httpx.MutationOriginAllowed(r) {
		httpx.JSON(w, 403, map[string]string{"error": "cross-origin request blocked"})
		return
	}
	seg := segments(r.URL.Path)
	// Authz: every data endpoint requires a valid demo_session
	// cookie for a user that still exists (a token alone is not
	// enough once the account is gone — the session endpoint
	// already reported such a token as signed out, and data
	// endpoints must agree). Only health and the four auth
	// endpoints are public; anything else unauthenticated is a
	// 401, never data. The existence check is one primary-key
	// lookup in Postgres mode, a map lookup in memory mode.
	if !isPublic(seg) {
		userID, tokenOrg, ok := auth.Session(r)
		if !ok {
			httpx.JSON(w, 401, map[string]string{"error": "unauthorized"})
			return
		}
		user, exists := auth.FindByID(userID)
		if !exists {
			httpx.JSON(w, 401, map[string]string{"error": "unauthorized"})
			return
		}
		// Tenant isolation: the organization comes from the user
		// record (authoritative), never from the request. A token
		// carrying a different organization (stale after an org
		// change) is rejected; a legacy token with none resolves
		// to the user's organization.
		if tokenOrg != "" && tokenOrg != user.OrganizationID {
			httpx.JSON(w, 401, map[string]string{"error": "unauthorized"})
			return
		}
		ctx := context.WithValue(r.Context(), orgContextKey{}, user.OrganizationID)
		ctx = context.WithValue(ctx, userContextKey{}, user.ID)
		r = r.WithContext(ctx)
	}
	switch {
	case match(seg, "health"):
		only(w, r, http.MethodGet, health)
	case match(seg, "state"):
		// Removed: the whole-envelope dump (all 23 collections in
		// one ~461 KB response) is gone. 410 points clients at the
		// per-resource endpoints instead of silently 404ing.
		if r.Method == http.MethodGet || r.Method == http.MethodPut {
			stateGone(w)
		} else {
			methodNotAllowed(w)
		}
	case match(seg, "state", "reset"):
		only(w, r, http.MethodPost, stateReset)
	case len(seg) == 2 && seg[0] == "collections":
		switch r.Method {
		case http.MethodGet:
			collectionList(w, r, seg[1])
		case http.MethodPost:
			collectionCreate(w, r, seg[1])
		default:
			methodNotAllowed(w)
		}
	case len(seg) == 3 && seg[0] == "collections" && seg[2] == "options":
		only(w, r, http.MethodGet, func(w http.ResponseWriter, r *http.Request) {
			collectionOptions(w, r, seg[1])
		})
	case len(seg) == 3 && seg[0] == "collections" && seg[2] == "stats":
		only(w, r, http.MethodGet, func(w http.ResponseWriter, r *http.Request) {
			collectionStats(w, r, seg[1])
		})
	case len(seg) == 3 && seg[0] == "collections":
		switch r.Method {
		case http.MethodGet:
			collectionGet(w, r, seg[1], seg[2])
		case http.MethodPatch:
			collectionPatch(w, r, seg[1], seg[2])
		case http.MethodPut:
			collectionPut(w, r, seg[1], seg[2])
		case http.MethodDelete:
			collectionDelete(w, r, seg[1], seg[2])
		default:
			methodNotAllowed(w)
		}
	case len(seg) == 5 && seg[0] == "collections" && seg[3] == "relations":
		only(w, r, http.MethodGet, func(w http.ResponseWriter, r *http.Request) {
			collectionRelation(w, r, seg[1], seg[2], seg[4])
		})
	case match(seg, "counts"):
		only(w, r, http.MethodGet, counts)
	case match(seg, "stats"):
		only(w, r, http.MethodGet, stats)
	case len(seg) == 2 && seg[0] == "stats":
		only(w, r, http.MethodGet, func(w http.ResponseWriter, r *http.Request) {
			statsGroup(w, r, seg[1])
		})
	case match(seg, "search"):
		only(w, r, http.MethodGet, search)
	case match(seg, "notifications"):
		switch r.Method {
		case http.MethodGet:
			notifications(w, r)
		case http.MethodDelete:
			notificationsClear(w, r)
		default:
			methodNotAllowed(w)
		}
	case match(seg, "notifications", "read-all"):
		only(w, r, http.MethodPost, notificationsReadAll)
	case len(seg) == 3 && seg[0] == "notifications" && seg[2] == "read":
		only(w, r, http.MethodPost, func(w http.ResponseWriter, r *http.Request) {
			notificationRead(w, r, seg[1])
		})
	case len(seg) == 2 && seg[0] == "notifications":
		only(w, r, http.MethodDelete, func(w http.ResponseWriter, r *http.Request) {
			notificationDelete(w, r, seg[1])
		})
	case match(seg, "uploads"), match(seg, "uploads", "init"):
		only(w, r, http.MethodPost, uploadInit)
	case len(seg) == 4 && seg[0] == "uploads" && seg[1] == "cloudinary" && seg[2] == "preview":
		// Legacy bare-public_id stored values -> delivery URL.
		if r.Method == http.MethodGet || r.Method == http.MethodHead {
			cloudinaryPreview(w, r, seg[3])
		} else {
			methodNotAllowed(w)
		}
	case match(seg, "uploads", "cloudinary", "sign"):
		// Signed direct-to-Cloudinary uploads (cloudinary.go).
		// Not public: Dispatch already required a session and
		// scoped the tenant above.
		only(w, r, http.MethodPost, cloudinarySign)
	case len(seg) == 2 && seg[0] == "uploads":
		switch r.Method {
		case http.MethodGet:
			uploadStatus(w, r, seg[1])
		case http.MethodDelete:
			uploadAbort(w, r, seg[1])
		default:
			methodNotAllowed(w)
		}
	case len(seg) == 3 && seg[0] == "uploads" && seg[2] == "chunks":
		// Index/offset form: PUT|POST /uploads/{id}/chunks?index=&offset=
		if r.Method == http.MethodPut || r.Method == http.MethodPost {
			uploadChunk(w, r, seg[1], "")
		} else {
			methodNotAllowed(w)
		}
	case len(seg) == 4 && seg[0] == "uploads" && seg[2] == "chunks":
		if r.Method == http.MethodPut || r.Method == http.MethodPost {
			uploadChunk(w, r, seg[1], seg[3])
		} else {
			methodNotAllowed(w)
		}
	case len(seg) == 3 && seg[0] == "uploads" && seg[2] == "complete":
		only(w, r, http.MethodPost, func(w http.ResponseWriter, r *http.Request) {
			uploadComplete(w, r, seg[1])
		})
	case len(seg) == 3 && seg[0] == "uploads" &&
		(seg[2] == "preview" || seg[2] == "download"):
		// Serving a completed file: GET for browsers/media
		// elements, HEAD for metadata probes. Range/conditional
		// handling is http.ServeContent's (see uploadServe).
		if r.Method == http.MethodGet || r.Method == http.MethodHead {
			uploadServe(w, r, seg[1], seg[2] == "download")
		} else {
			methodNotAllowed(w)
		}
	case match(seg, "auth", "login"):
		only(w, r, http.MethodPost, authLogin)
	case match(seg, "auth", "register"):
		only(w, r, http.MethodPost, authRegister)
	case match(seg, "auth", "logout"):
		only(w, r, http.MethodPost, authLogout)
	case match(seg, "auth", "session"):
		only(w, r, http.MethodGet, authSession)
	case match(seg, "auth", "profile"):
		// Not public: Dispatch already required a valid session
		// above (isPublic lists only the four auth endpoints).
		only(w, r, http.MethodPatch, authProfile)
	default:
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
	}
}

// segments returns the decoded path segments after /api.
func segments(path string) []string {
	rest := strings.Trim(strings.TrimPrefix(path, "/api"), "/")
	if rest == "" {
		return nil
	}
	parts := strings.Split(rest, "/")
	for i, p := range parts {
		if decoded, err := url.PathUnescape(p); err == nil {
			parts[i] = decoded
		}
	}
	return parts
}

func match(seg []string, want ...string) bool {
	if len(seg) != len(want) {
		return false
	}
	for i := range want {
		if seg[i] != want[i] {
			return false
		}
	}
	return true
}

// isPublic reports whether a route needs no session: the health
// probe and exactly the four auth endpoints. Any other
// /api/auth/* path is not public by prefix — a future auth
// sub-route must opt in here explicitly.
func isPublic(seg []string) bool {
	return match(seg, "health") ||
		match(seg, "auth", "login") || match(seg, "auth", "register") ||
		match(seg, "auth", "logout") || match(seg, "auth", "session")
}

func only(w http.ResponseWriter, r *http.Request, method string, h http.HandlerFunc) {
	if r.Method != method {
		methodNotAllowed(w)
		return
	}
	h(w, r)
}

func methodNotAllowed(w http.ResponseWriter) {
	httpx.JSON(w, 405, map[string]string{"error": "method not allowed"})
}

func health(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, 200, map[string]any{"ok": true, "backend": store.Backend(), "collections": store.Collections()})
}

func stateGone(w http.ResponseWriter) {
	httpx.JSON(w, 410, map[string]any{
		"error":   "gone",
		"message": "GET/PUT /api/state was removed; use the per-resource endpoints",
		"use": []string{
			"GET /api/collections/{name}?page&perPage&search&sort&dir&filter[field]=value&filter[field][]=a&filter[field][]=b&filter[field][from]=v&filter[field][to]=v&filter[query]={rule-tree-json}&include=relation&fields=a,b",
			"GET /api/collections/{name}/stats?search&filter[field]=value&filter[field][]=a&filter[field][from]=v&filter[query]={rule-tree-json}&agg=count,sum:field,avg:field,min:field,max:field&groupBy=field",
			"GET /api/collections/{name}/options?q&limit",
			"GET /api/counts",
			"GET /api/collections/{name}/{id}",
			"POST /api/collections/{name}",
			"PATCH /api/collections/{name}/{id}",
			"PUT /api/collections/{name}/{id}",
			"DELETE /api/collections/{name}/{id}",
			"GET /api/collections/{name}/{id}/relations/{relation}",
			"GET /api/stats",
			"GET /api/stats/{name}?groupBy=field&sum=field",
			"POST /api/uploads",
			"PUT /api/uploads/{id}/chunks/{index}",
			"GET /api/uploads/{id}",
			"POST /api/uploads/{id}/complete",
			"DELETE /api/uploads/{id}",
			"GET /api/uploads/{id}/preview",
			"GET /api/uploads/{id}/download",
			"POST /api/uploads/cloudinary/sign",
		},
	})
}

func stateReset(w http.ResponseWriter, r *http.Request) {
	store.Reset(organizationID(r))
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// filterParamRE matches the non-scalar and scalar filter keys:
//
//	filter[field]=value                 exact match (original form)
//	filter[field][]=a&filter[field][]=b multi-select (IN)
//	filter[field][from]=v&[to]=v        inclusive range
//	                                     (aliases [min]/[max])
//
// filter[query]=<JSON rule tree> is handled separately; "query" is
// reserved there, so a field literally named query is filtered
// through the rule tree instead. Every present predicate must
// match (AND), on top of search. See internal/store/filter.go for
// comparison semantics and limits.
var filterParamRE = regexp.MustCompile(
	`^filter\[([A-Za-z][A-Za-z0-9_]*)\](?:\[\]|\[(from|to|min|max)\])?$`)

// parseQuery reads the listing parameters shared by collection and
// relation endpoints: page, perPage (max 100), search (q accepted
// as an alias), sort, dir, filter[...] pairs (scalar, multi,
// range, query-builder), include (comma-separated belongsTo
// relation names) and fields (comma-separated DTO projection).
// Anything invalid — unknown parameter, malformed filter key,
// non-integer page/perPage, perPage over the cap — is a 400, never
// silently ignored or capped.
func parseQuery(w http.ResponseWriter, r *http.Request) (store.Query, bool) {
	return parseFilterQuery(w, r, false)
}

// parseFilterQuery is parseQuery, or — with stats=true — the
// header-stats variant: same search/filter parameters, but
// pagination/sort/include/fields are rejected (stats aggregates
// the whole filtered set) and agg/groupBy are allowed instead
// (parsed by parseStatsRequest).
func parseFilterQuery(w http.ResponseWriter, r *http.Request, stats bool) (store.Query, bool) {
	params := r.URL.Query()
	q := store.Query{
		Search:  params.Get("search"),
		Filters: map[string]string{},
	}
	if q.Search == "" {
		q.Search = params.Get("q")
	}
	allowed := map[string]bool{"search": true, "q": true}
	if stats {
		allowed["agg"] = true
		allowed["groupBy"] = true
	} else {
		q.Sort = params.Get("sort")
		q.Dir = params.Get("dir")
		for _, key := range []string{"page", "perPage", "sort", "dir", "include", "fields"} {
			allowed[key] = true
		}
	}
	// Sorted keys: deterministic errors when several params are bad.
	keys := make([]string, 0, len(params))
	for key := range params {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		values := params[key]
		switch {
		case key == "filter[query]":
			if len(values) != 1 {
				httpx.JSON(w, 400, map[string]string{"error": "filter[query] must appear once"})
				return q, false
			}
			node, err := store.ParseQueryFilter(values[0])
			if err != nil {
				httpx.JSON(w, 400, map[string]string{"error": err.Error()})
				return q, false
			}
			q.QueryFilter = node
		case strings.HasPrefix(key, "filter[") || key == "filter":
			if err := parseFilterParam(&q, key, values); err != nil {
				httpx.JSON(w, 400, map[string]string{"error": err.Error()})
				return q, false
			}
		case allowed[key]:
		default:
			httpx.JSON(w, 400, map[string]string{"error": "unknown query parameter " + key})
			return q, false
		}
	}
	if stats {
		return q, true
	}
	for _, name := range []string{"page", "perPage"} {
		if raw := params.Get(name); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < 1 {
				httpx.JSON(w, 400, map[string]string{"error": name + " must be a positive integer"})
				return q, false
			}
			if name == "page" {
				q.Page = n
			} else {
				q.PerPage = n
			}
		}
	}
	q.Include = splitList(params.Get("include"))
	q.Fields = splitList(params.Get("fields"))
	return q, true
}

// parseFilterParam folds one scalar/multi/range filter key into q.
func parseFilterParam(q *store.Query, key string, values []string) error {
	m := filterParamRE.FindStringSubmatch(key)
	if m == nil || len(values) == 0 {
		return fmt.Errorf("invalid filter parameter %s", key)
	}
	field, bound := m[1], m[2]
	switch {
	case bound != "": // range bound, exactly one value
		if len(values) != 1 {
			return fmt.Errorf("filter[%s][%s] must appear once", field, bound)
		}
		if q.RangeFilters == nil {
			q.RangeFilters = map[string]store.RangeFilter{}
		}
		r := q.RangeFilters[field]
		// from/min are the same bound, to/max likewise: sending
		// both spellings is fine only when they agree.
		set := func(current string, present bool) (string, bool, error) {
			if present && current != values[0] {
				return "", false, fmt.Errorf(
					"filter[%s] has conflicting %s bounds", field, bound)
			}
			return values[0], true, nil
		}
		var err error
		if bound == "from" || bound == "min" {
			r.From, r.HasFrom, err = set(r.From, r.HasFrom)
		} else {
			r.To, r.HasTo, err = set(r.To, r.HasTo)
		}
		if err != nil {
			return err
		}
		q.RangeFilters[field] = r
	case strings.HasSuffix(key, "[]"): // multi-select (IN)
		if q.MultiFilters == nil {
			q.MultiFilters = map[string][]string{}
		}
		q.MultiFilters[field] = append(q.MultiFilters[field], values...)
	default: // scalar exact match, unchanged original behavior
		q.Filters[field] = values[0]
	}
	return nil
}

// splitList parses a comma-separated query value ("" -> nil).
func splitList(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}

// parseLimit validates a limit parameter: absent -> def, present
// must be an integer in [1, max] or the request is a 400.
func parseLimit(w http.ResponseWriter, r *http.Request, def, max int) (int, bool) {
	raw := r.URL.Query().Get("limit")
	if raw == "" {
		return def, true
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 || n > max {
		httpx.JSON(w, 400, map[string]string{
			"error": fmt.Sprintf("limit must be an integer between 1 and %d", max),
		})
		return 0, false
	}
	return n, true
}

// writePage renders a store.Page or the error it came with:
// ErrInvalidQuery is the client's fault (400), anything else 500.
func writePage(w http.ResponseWriter, page store.Page, known bool, err error) {
	switch {
	case errors.Is(err, store.ErrInvalidQuery):
		httpx.JSON(w, 400, map[string]string{"error": err.Error()})
	case err != nil:
		httpx.JSON(w, 500, map[string]string{"error": "query failed"})
	case !known:
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
	default:
		httpx.JSON(w, 200, page)
	}
}

func collectionList(w http.ResponseWriter, r *http.Request, collection string) {
	q, ok := parseQuery(w, r)
	if !ok {
		return
	}
	page, known, err := store.QueryCollection(organizationID(r), collection, q)
	writePage(w, page, known, err)
}

func collectionRelation(w http.ResponseWriter, r *http.Request, collection, id, relation string) {
	q, ok := parseQuery(w, r)
	if !ok {
		return
	}
	page, known, err := store.Relation(organizationID(r), collection, id, relation, q)
	writePage(w, page, known, err)
}

func collectionCreate(w http.ResponseWriter, r *http.Request, collection string) {
	var rec map[string]any
	if err := httpx.Decode(r, &rec); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	id, _ := rec["id"].(string)
	if id == "" {
		id = fmt.Sprintf("%d", time.Now().UnixNano())
	}
	if !store.Put(organizationID(r), collection, id, rec) {
		// Unknown collection only: ids are per-organization, so
		// an id another organization uses creates the caller's
		// own record (201) and reveals nothing about theirs.
		httpx.JSON(w, 404, map[string]string{"error": "unknown collection"})
		return
	}
	httpx.JSON(w, 201, rec)
}

func collectionGet(w http.ResponseWriter, r *http.Request, collection, id string) {
	params := r.URL.Query()
	for key := range params {
		if key != "include" && key != "fields" {
			httpx.JSON(w, 400, map[string]string{"error": "unknown query parameter " + key})
			return
		}
	}
	rec, ok, err := store.GetDTO(organizationID(r), collection, id,
		splitList(params.Get("include")), splitList(params.Get("fields")))
	switch {
	case errors.Is(err, store.ErrInvalidQuery):
		httpx.JSON(w, 400, map[string]string{"error": err.Error()})
	case !ok:
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
	default:
		httpx.JSON(w, 200, rec)
	}
}

// collectionOptions is the async select-search endpoint:
// GET /api/collections/{name}/options?q=&limit=&labelField=
// returns at most limit {value,label} DTOs plus the match total.
func collectionOptions(w http.ResponseWriter, r *http.Request, collection string) {
	limit, ok := parseLimit(w, r, 20, 50)
	if !ok {
		return
	}
	params := r.URL.Query()
	for key := range params {
		if key != "q" && key != "limit" && key != "labelField" {
			httpx.JSON(w, 400, map[string]string{"error": "unknown query parameter " + key})
			return
		}
	}
	opts, total, known, err := store.Options(organizationID(r), collection, params.Get("q"), limit, params.Get("labelField"))
	switch {
	case errors.Is(err, store.ErrInvalidQuery):
		httpx.JSON(w, 400, map[string]string{"error": err.Error()})
	case !known:
		httpx.JSON(w, 404, map[string]string{"error": "unknown collection"})
	default:
		httpx.JSON(w, 200, map[string]any{"data": opts, "total": total, "limit": limit})
	}
}

// collectionStats is the header-stats endpoint:
// GET /api/collections/{name}/stats with the listing's
// search/filter parameters (scalar, multi, range, query-builder)
// plus aggregations:
//
//	agg=count,sum:totalPrice,avg:price,min:createdAt,max:createdAt
//	groupBy=status          (comma-separated for several fields)
//
// Count is always returned (agg=count is accepted for symmetry);
// sums/avgs/mins/maxs carry only the requested fields; groups is
// {field: {value: count}} with missing/null/composite values
// under "null". Response: {"data": {count, sums, avgs, mins,
// maxs, groups}} — see store.StatsResult for null/zero rules.
// Auth is the dispatch-wide session check, same as the list.
func collectionStats(w http.ResponseWriter, r *http.Request, collection string) {
	q, ok := parseFilterQuery(w, r, true)
	if !ok {
		return
	}
	req, ok := parseStatsRequest(w, r)
	if !ok {
		return
	}
	result, known, err := store.CollectionStats(organizationID(r), collection, q, req)
	switch {
	case errors.Is(err, store.ErrInvalidQuery):
		httpx.JSON(w, 400, map[string]string{"error": err.Error()})
	case err != nil:
		httpx.JSON(w, 500, map[string]string{"error": "query failed"})
	case !known:
		httpx.JSON(w, 404, map[string]string{"error": "unknown collection"})
	default:
		httpx.JSON(w, 200, map[string]any{"data": result})
	}
}

// parseStatsRequest reads agg and groupBy. Both may repeat and
// comma-separate (agg=sum:a&agg=avg:b, groupBy=status,priority).
// Unknown aggregation kinds and malformed fields are a 400;
// duplicates collapse in the store's validation.
func parseStatsRequest(w http.ResponseWriter, r *http.Request) (store.StatsRequest, bool) {
	var req store.StatsRequest
	params := r.URL.Query()
	// Bound raw token count before dedup: agg/groupBy may repeat,
	// and an unbounded repetition is work for no wider result (the
	// store caps distinct fields far below this).
	tokens := 0
	for _, raw := range append(params["agg"], params["groupBy"]...) {
		tokens += strings.Count(raw, ",") + 1
	}
	if tokens > 100 {
		httpx.JSON(w, 400, map[string]string{"error": "too many agg/groupBy values"})
		return req, false
	}
	for _, raw := range params["agg"] {
		for _, token := range strings.Split(raw, ",") {
			token = strings.TrimSpace(token)
			kind, field, hasField := strings.Cut(token, ":")
			switch {
			case token == "count":
				// Always computed; accepted so clients can ask
				// for exactly the shape they render.
			case hasField && store.ValidField(field):
				switch kind {
				case "sum":
					req.Sums = append(req.Sums, field)
				case "avg":
					req.Avgs = append(req.Avgs, field)
				case "min":
					req.Mins = append(req.Mins, field)
				case "max":
					req.Maxs = append(req.Maxs, field)
				default:
					httpx.JSON(w, 400, map[string]string{
						"error": "unknown aggregation " + token})
					return req, false
				}
			default:
				httpx.JSON(w, 400, map[string]string{
					"error": "invalid aggregation " + token +
						" (want count, sum:field, avg:field, min:field or max:field)"})
				return req, false
			}
		}
	}
	for _, raw := range params["groupBy"] {
		req.GroupBy = append(req.GroupBy, splitList(raw)...)
	}
	return req, true
}

// counts is the chrome/dashboard counts endpoint: collection
// counts plus the six sidebar badge predicates, one small payload
// instead of the collections behind them.
func counts(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, 200, map[string]any{
		"data":   store.Stats(organizationID(r)),
		"badges": store.BadgeCounts(organizationID(r)),
	})
}

// collectionPatch merges the body into the record (partial update);
// PUT below replaces it wholesale.
func collectionPatch(w http.ResponseWriter, r *http.Request, collection, id string) {
	var partial map[string]any
	if err := httpx.Decode(r, &partial); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	rec, ok := store.Patch(organizationID(r), collection, id, partial)
	if !ok {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, rec)
}

func collectionPut(w http.ResponseWriter, r *http.Request, collection, id string) {
	var rec map[string]any
	if err := httpx.Decode(r, &rec); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	// Replace requires an existing record of the caller's
	// organization: another organization's record and a missing
	// one are both 404, so PUT cannot probe or overwrite it.
	if _, exists := store.Get(organizationID(r), collection, id); !exists {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	if !store.Put(organizationID(r), collection, id, rec) {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, rec)
}

func collectionDelete(w http.ResponseWriter, r *http.Request, collection, id string) {
	if !store.Delete(organizationID(r), collection, id) {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// stats returns the record count of every collection, for
// dashboard widgets that previously needed the whole state dump
// just to count things.
func stats(w http.ResponseWriter, r *http.Request) {
	counts := store.Stats(organizationID(r))
	total := 0
	for _, n := range counts {
		total += n
	}
	httpx.JSON(w, 200, map[string]any{"data": counts, "total": total})
}

func statsGroup(w http.ResponseWriter, r *http.Request, collection string) {
	params := r.URL.Query()
	groupBy := params.Get("groupBy")
	if groupBy == "" {
		httpx.JSON(w, 400, map[string]string{"error": "groupBy is required"})
		return
	}
	groups, known, err := store.GroupStats(organizationID(r), collection, groupBy, params.Get("sum"))
	switch {
	case errors.Is(err, store.ErrInvalidQuery):
		httpx.JSON(w, 400, map[string]string{"error": err.Error()})
	case err != nil:
		httpx.JSON(w, 500, map[string]string{"error": "query failed"})
	case !known:
		httpx.JSON(w, 404, map[string]string{"error": "unknown collection"})
	default:
		httpx.JSON(w, 200, map[string]any{
			"data": groups, "collection": collection, "groupBy": groupBy,
		})
	}
}

// search is global lookup, scoped to the named collections
// (?collections=products,orders; default all): at most limit
// {collection,id,label} DTOs per collection, never whole records.
func search(w http.ResponseWriter, r *http.Request) {
	limit, ok := parseLimit(w, r, 10, 50)
	if !ok {
		return
	}
	hits, err := store.SearchScoped(organizationID(r),
		r.URL.Query().Get("q"), limit, splitList(r.URL.Query().Get("collections")))
	if errors.Is(err, store.ErrInvalidQuery) {
		httpx.JSON(w, 400, map[string]string{"error": err.Error()})
		return
	}
	httpx.JSON(w, 200, map[string]any{"data": hits})
}

func notifications(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()
	unread := params.Get("unread") == "1" || params.Get("unread") == "true"
	limit, ok := parseLimit(w, r, 50, 100)
	if !ok {
		return
	}
	// Personal items: scoped to the caller, not just the tenant.
	httpx.JSON(w, 200, map[string]any{
		"data": store.Notifications(organizationID(r), userID(r), unread, limit)})
}

func notificationRead(w http.ResponseWriter, r *http.Request, id string) {
	if !store.MarkNotificationRead(organizationID(r), userID(r), id) {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// notificationsReadAll marks every unread item of the caller read.
func notificationsReadAll(w http.ResponseWriter, r *http.Request) {
	changed := store.MarkAllNotificationsRead(organizationID(r), userID(r))
	httpx.JSON(w, 200, map[string]any{"ok": true, "updated": changed})
}

// notificationsClear deletes every bell item of the caller.
func notificationsClear(w http.ResponseWriter, r *http.Request) {
	removed := store.DeleteAllNotifications(organizationID(r), userID(r))
	httpx.JSON(w, 200, map[string]any{"ok": true, "deleted": removed})
}

// notificationDelete dismisses one of the caller's notifications
// server-side, so it does not resurrect on the next reload.
func notificationDelete(w http.ResponseWriter, r *http.Request, id string) {
	if !store.DeleteNotification(organizationID(r), userID(r), id) {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// authLogin verifies email + password against the auth user store
// (PBKDF2) and sets the signed demo_session cookie. Failures are a
// generic 401 so the response never reveals whether the email exists.
func authLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Remember bool   `json:"remember"`
	}
	if err := httpx.DecodeLimit(r, &body, authBodyLimit); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid request body"})
		return
	}
	// Reserve against the login rate limit before the PBKDF2 check
	// (see internal/auth/ratelimit.go); success refunds it.
	done, retryAfter, allowed := auth.ReserveLoginAttempt(r, body.Email)
	if !allowed {
		tooManyAttempts(w, retryAfter)
		return
	}
	user, ok := auth.Authenticate(body.Email, body.Password)
	done(ok)
	if !ok {
		httpx.JSON(w, 401, map[string]string{"error": "invalid credentials"})
		return
	}
	auth.SetSessionCookie(w, r, user.ID, user.OrganizationID, body.Remember)
	httpx.JSON(w, 200, map[string]any{"user": user})
}

// authRegister creates an account (PBKDF2-hashed password) and
// signs it in with a session cookie.
func authRegister(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name                 string `json:"name"`
		Email                string `json:"email"`
		Password             string `json:"password"`
		PasswordConfirmation string `json:"passwordConfirmation"`
	}
	if err := httpx.DecodeLimit(r, &body, authBodyLimit); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid request body"})
		return
	}
	if body.PasswordConfirmation != "" && body.Password != body.PasswordConfirmation {
		httpx.JSON(w, 400, map[string]string{"error": "password confirmation does not match"})
		return
	}
	if retryAfter, allowed := auth.ReserveRegisterAttempt(r); !allowed {
		tooManyAttempts(w, retryAfter)
		return
	}
	user, err := auth.Register(body.Name, body.Email, body.Password)
	switch {
	case errors.Is(err, auth.ErrEmailTaken):
		httpx.JSON(w, 409, map[string]string{"error": "email already registered"})
		return
	case errors.Is(err, auth.ErrInvalidInput):
		// The wrapped message is written for clients; strip the sentinel.
		msg := strings.TrimPrefix(err.Error(), auth.ErrInvalidInput.Error()+": ")
		httpx.JSON(w, 400, map[string]string{"error": msg})
		return
	case err != nil:
		httpx.JSON(w, 500, map[string]string{"error": "could not create account"})
		return
	}
	auth.SetSessionCookie(w, r, user.ID, user.OrganizationID, false)
	httpx.JSON(w, 201, map[string]any{"user": user})
}

// tooManyAttempts is the shared 429 for the credential endpoints.
func tooManyAttempts(w http.ResponseWriter, retryAfter time.Duration) {
	seconds := int(retryAfter.Seconds())
	if retryAfter > time.Duration(seconds)*time.Second {
		seconds++
	}
	if seconds < 1 {
		seconds = 1
	}
	w.Header().Set("Retry-After", strconv.Itoa(seconds))
	httpx.JSON(w, 429, map[string]string{
		"error": "too many attempts, please try again later"})
}

// authLogout clears the demo_session cookie. Tokens are stateless,
// so clearing the cookie is the whole logout.
func authLogout(w http.ResponseWriter, r *http.Request) {
	auth.ClearSessionCookie(w, r)
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// authSession verifies the demo_session cookie's signature and
// expiry and returns the user (never the password hash), or
// {"user": null} when there is no valid session.
func authSession(w http.ResponseWriter, r *http.Request) {
	userID, tokenOrg, ok := auth.Session(r)
	if !ok {
		httpx.JSON(w, 200, map[string]any{"user": nil})
		return
	}
	user, ok := auth.FindByID(userID)
	if !ok || (tokenOrg != "" && tokenOrg != user.OrganizationID) {
		httpx.JSON(w, 200, map[string]any{"user": nil})
		return
	}
	httpx.JSON(w, 200, map[string]any{"user": user})
}
