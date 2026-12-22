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
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"filament-ui-react-demo/internal/auth"
	"filament-ui-react-demo/internal/httpx"
	"filament-ui-react-demo/internal/store"
)

// Dispatch is the single entry point for /api/*.
func Dispatch(w http.ResponseWriter, r *http.Request) {
	if httpx.CORS(w, r) {
		return
	}
	seg := segments(r.URL.Path)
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
	case match(seg, "stats"):
		only(w, r, http.MethodGet, stats)
	case len(seg) == 2 && seg[0] == "stats":
		only(w, r, http.MethodGet, func(w http.ResponseWriter, r *http.Request) {
			statsGroup(w, r, seg[1])
		})
	case match(seg, "search"):
		only(w, r, http.MethodGet, search)
	case match(seg, "notifications"):
		only(w, r, http.MethodGet, notifications)
	case len(seg) == 3 && seg[0] == "notifications" && seg[2] == "read":
		only(w, r, http.MethodPost, func(w http.ResponseWriter, r *http.Request) {
			notificationRead(w, r, seg[1])
		})
	case match(seg, "auth", "login"):
		only(w, r, http.MethodPost, authLogin)
	case match(seg, "auth", "register"):
		only(w, r, http.MethodPost, authRegister)
	case match(seg, "auth", "logout"):
		only(w, r, http.MethodPost, authLogout)
	case match(seg, "auth", "session"):
		only(w, r, http.MethodGet, authSession)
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
			"GET /api/collections/{name}?page&perPage&search&sort&dir&filter[field]=value",
			"GET /api/collections/{name}/{id}",
			"POST /api/collections/{name}",
			"PATCH /api/collections/{name}/{id}",
			"PUT /api/collections/{name}/{id}",
			"DELETE /api/collections/{name}/{id}",
			"GET /api/collections/{name}/{id}/relations/{relation}",
			"GET /api/stats",
			"GET /api/stats/{name}?groupBy=field&sum=field",
		},
	})
}

func stateReset(w http.ResponseWriter, r *http.Request) {
	store.Reset()
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// parseQuery reads the listing parameters shared by collection and
// relation endpoints: page, perPage (max 100), search (q accepted
// as an alias), sort, dir, and filter[field]=value pairs. Invalid
// values are a 400, never silently ignored.
func parseQuery(w http.ResponseWriter, r *http.Request) (store.Query, bool) {
	params := r.URL.Query()
	q := store.Query{
		Search:  params.Get("search"),
		Sort:    params.Get("sort"),
		Dir:     params.Get("dir"),
		Filters: map[string]string{},
	}
	if q.Search == "" {
		q.Search = params.Get("q")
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
	for key, values := range params {
		if strings.HasPrefix(key, "filter[") && strings.HasSuffix(key, "]") && len(values) > 0 {
			q.Filters[key[len("filter["):len(key)-1]] = values[0]
		}
	}
	return q, true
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
	page, known, err := store.QueryCollection(collection, q)
	writePage(w, page, known, err)
}

func collectionRelation(w http.ResponseWriter, r *http.Request, collection, id, relation string) {
	q, ok := parseQuery(w, r)
	if !ok {
		return
	}
	page, known, err := store.Relation(collection, id, relation, q)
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
	if !store.Put(collection, id, rec) {
		httpx.JSON(w, 404, map[string]string{"error": "unknown collection"})
		return
	}
	httpx.JSON(w, 201, rec)
}

func collectionGet(w http.ResponseWriter, r *http.Request, collection, id string) {
	rec, ok := store.Get(collection, id)
	if !ok {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, rec)
}

// collectionPatch merges the body into the record (partial update);
// PUT below replaces it wholesale.
func collectionPatch(w http.ResponseWriter, r *http.Request, collection, id string) {
	var partial map[string]any
	if err := httpx.Decode(r, &partial); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid json"})
		return
	}
	rec, ok := store.Patch(collection, id, partial)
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
	if !store.Put(collection, id, rec) {
		httpx.JSON(w, 404, map[string]string{"error": "unknown collection"})
		return
	}
	httpx.JSON(w, 200, rec)
}

func collectionDelete(w http.ResponseWriter, r *http.Request, collection, id string) {
	if !store.Delete(collection, id) {
		httpx.JSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	httpx.JSON(w, 200, map[string]bool{"ok": true})
}

// stats returns the record count of every collection, for
// dashboard widgets that previously needed the whole state dump
// just to count things.
func stats(w http.ResponseWriter, r *http.Request) {
	counts := store.Stats()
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
	groups, known, err := store.GroupStats(collection, groupBy, params.Get("sum"))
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

// search is global lookup, scoped per collection: at most limit
// records (default 10, max 50) from each collection that matches.
func search(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	httpx.JSON(w, 200, map[string]any{
		"results": store.Search(r.URL.Query().Get("q"), limit),
	})
}

func notifications(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()
	unread := params.Get("unread") == "1" || params.Get("unread") == "true"
	limit, _ := strconv.Atoi(params.Get("limit"))
	httpx.JSON(w, 200, map[string]any{"data": store.Notifications(unread, limit)})
}

func notificationRead(w http.ResponseWriter, r *http.Request, id string) {
	if !store.MarkNotificationRead(id) {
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
	if err := httpx.Decode(r, &body); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid request body"})
		return
	}
	user, ok := auth.Authenticate(body.Email, body.Password)
	if !ok {
		httpx.JSON(w, 401, map[string]string{"error": "invalid credentials"})
		return
	}
	auth.SetSessionCookie(w, r, user.ID, body.Remember)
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
	if err := httpx.Decode(r, &body); err != nil {
		httpx.JSON(w, 400, map[string]string{"error": "invalid request body"})
		return
	}
	if body.PasswordConfirmation != "" && body.Password != body.PasswordConfirmation {
		httpx.JSON(w, 400, map[string]string{"error": "password confirmation does not match"})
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
	auth.SetSessionCookie(w, r, user.ID, false)
	httpx.JSON(w, 201, map[string]any{"user": user})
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
	userID, ok := auth.SessionUserID(r)
	if !ok {
		httpx.JSON(w, 200, map[string]any{"user": nil})
		return
	}
	user, ok := auth.FindByID(userID)
	if !ok {
		httpx.JSON(w, 200, map[string]any{"user": nil})
		return
	}
	httpx.JSON(w, 200, map[string]any{"user": user})
}
