package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// TestAuthProfileEndpoint: PATCH /api/auth/profile requires a
// session, updates the session's own account (name/email/password
// really change server-side), and refuses credential changes
// without the current password.
func TestAuthProfileEndpoint(t *testing.T) {
	if rec := doAnon(http.MethodPatch, "/api/auth/profile",
		`{"name":"Anon","email":"anon@example.com"}`); rec.Code != 401 {
		t.Fatalf("anon profile patch: %d, want 401", rec.Code)
	}

	// A fresh account, so the seeded demo login stays untouched.
	register := doAnon(http.MethodPost, "/api/auth/register",
		`{"name":"Profile Pat","email":"profile-pat@example.com",`+
			`"password":"old-password-1","passwordConfirmation":"old-password-1"}`)
	if register.Code != 201 {
		t.Fatalf("register: %d %s", register.Code, register.Body)
	}
	var cookie *http.Cookie
	for _, c := range register.Result().Cookies() {
		if c.Name == "demo_session" {
			cookie = c
		}
	}
	if cookie == nil {
		t.Fatal("register set no demo_session cookie")
	}
	patch := func(body string) *httptest.ResponseRecorder {
		return doCookie(http.MethodPatch, "/api/auth/profile", body, cookie)
	}

	// Name-only change works without a password.
	rec := patch(`{"name":"Patricia","email":"profile-pat@example.com"}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"name":"Patricia"`) {
		t.Fatalf("name-only patch: %d %s", rec.Code, rec.Body)
	}
	// Password change without the current password: 403.
	rec = patch(`{"name":"Patricia","email":"profile-pat@example.com",` +
		`"password":"new-password-2","passwordConfirmation":"new-password-2"}`)
	if rec.Code != 403 {
		t.Fatalf("password change without current: %d %s, want 403", rec.Code, rec.Body)
	}
	// Confirmation mismatch: 400.
	rec = patch(`{"name":"Patricia","email":"profile-pat@example.com",` +
		`"currentPassword":"old-password-1","password":"new-password-2",` +
		`"passwordConfirmation":"different-2"}`)
	if rec.Code != 400 {
		t.Fatalf("confirmation mismatch: %d %s, want 400", rec.Code, rec.Body)
	}
	// Email + password change with the current password sticks:
	// session reports the new email and the new password logs in.
	rec = patch(`{"name":"Patricia","email":"patricia-profile@example.com",` +
		`"currentPassword":"old-password-1","password":"new-password-2",` +
		`"passwordConfirmation":"new-password-2"}`)
	if rec.Code != 200 ||
		!strings.Contains(rec.Body.String(), `"email":"patricia-profile@example.com"`) {
		t.Fatalf("credential patch: %d %s", rec.Code, rec.Body)
	}
	loginRec := doAnon(http.MethodPost, "/api/auth/login",
		`{"email":"patricia-profile@example.com","password":"new-password-2"}`)
	if loginRec.Code != 200 {
		t.Fatalf("login with new credentials: %d %s", loginRec.Code, loginRec.Body)
	}
	oldRec := doAnon(http.MethodPost, "/api/auth/login",
		`{"email":"profile-pat@example.com","password":"old-password-1"}`)
	if oldRec.Code != 401 {
		t.Fatalf("login with old credentials: %d, want 401", oldRec.Code)
	}
	if rec := do(http.MethodGet, "/api/auth/profile", ""); rec.Code != 405 {
		t.Fatalf("GET profile: %d, want 405", rec.Code)
	}
}
