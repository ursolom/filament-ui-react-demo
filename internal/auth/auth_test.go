package auth

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHashAndVerifyPassword(t *testing.T) {
	hash, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "pbkdf2$210000$") {
		t.Fatalf("unexpected hash format: %q", hash)
	}
	if parts := strings.Split(hash, "$"); len(parts) != 4 {
		t.Fatalf("hash has %d parts, want 4", len(parts))
	}
	if !VerifyPassword("correct horse battery staple", hash) {
		t.Fatal("correct password rejected")
	}
	if VerifyPassword("wrong password", hash) {
		t.Fatal("wrong password accepted")
	}
	// Random salt: the same password hashes differently each time.
	other, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if other == hash {
		t.Fatal("hashes identical; salt is not random")
	}
}

func TestVerifyPasswordMalformed(t *testing.T) {
	for _, encoded := range []string{
		"", "plaintext", "pbkdf2$abc$x$y", "pbkdf2$210000$!!$%%",
		"bcrypt$210000$c2FsdA==$aGFzaA==", "pbkdf2$0$c2FsdA==$aGFzaA==",
	} {
		if VerifyPassword("whatever", encoded) {
			t.Fatalf("malformed hash %q accepted", encoded)
		}
	}
}

func TestTokenRoundTrip(t *testing.T) {
	t.Setenv("AUTH_SECRET", "test-secret")
	now := time.Now()
	token := IssueToken("user_1", DemoOrganizationID, now.Add(time.Hour))
	parts := strings.Split(token, ".")
	if len(parts) != 4 || parts[0] != "user_1" || parts[1] != DemoOrganizationID {
		t.Fatalf("unexpected token shape: %q", token)
	}
	id, org, ok := VerifyToken(token, now)
	if !ok || id != "user_1" || org != DemoOrganizationID {
		t.Fatalf("valid token rejected: id=%q org=%q ok=%v", id, org, ok)
	}
	// Legacy pre-tenant token (userId.exp.hmac) still verifies,
	// with an empty organization resolved from the user record.
	legacyPayload := "user_1." + parts[2]
	legacy := legacyPayload + "." + sign(legacyPayload)
	if id, org, ok := VerifyToken(legacy, now); !ok || id != "user_1" || org != "" {
		t.Fatalf("legacy token rejected: id=%q org=%q ok=%v", id, org, ok)
	}
}

func TestTokenTampering(t *testing.T) {
	t.Setenv("AUTH_SECRET", "test-secret")
	now := time.Now()
	token := IssueToken("user_1", DemoOrganizationID, now.Add(time.Hour))
	parts := strings.Split(token, ".")

	tampered := []string{
		// Different user, original signature.
		"user_2." + parts[1] + "." + parts[2] + "." + parts[3],
		// Different organization, original signature.
		parts[0] + "." + SecondOrganizationID + "." + parts[2] + "." + parts[3],
		// Extended expiry, original signature.
		parts[0] + "." + parts[1] + ".9999999999." + parts[3],
		// Flipped signature nibble.
		parts[0] + "." + parts[1] + "." + parts[2] + "." + flipHex(parts[3]),
		// Garbage shapes.
		"", "user_1", "user_1." + parts[1], token + ".extra",
		parts[0] + "." + parts[1] + "." + parts[2] + ".nothex",
	}
	for _, bad := range tampered {
		if id, _, ok := VerifyToken(bad, now); ok {
			t.Fatalf("tampered token %q accepted as %q", bad, id)
		}
	}

	// A token signed with another secret must not verify.
	t.Setenv("AUTH_SECRET", "another-secret")
	if _, _, ok := VerifyToken(token, now); ok {
		t.Fatal("token verified under a different AUTH_SECRET")
	}
}

func flipHex(s string) string {
	if s[0] == '0' {
		return "1" + s[1:]
	}
	return "0" + s[1:]
}

func TestTokenExpiry(t *testing.T) {
	t.Setenv("AUTH_SECRET", "test-secret")
	now := time.Now()
	expired := IssueToken("user_1", DemoOrganizationID, now.Add(-time.Minute))
	if _, _, ok := VerifyToken(expired, now); ok {
		t.Fatal("expired token accepted")
	}
	// Boundary: exp == now is already expired.
	boundary := IssueToken("user_1", DemoOrganizationID, now)
	if _, _, ok := VerifyToken(boundary, now); ok {
		t.Fatal("token accepted at its expiry instant")
	}
}

func TestSeededDemoUserAuthenticates(t *testing.T) {
	s := newMemoryStore()
	user, ok := s.authenticate(DemoEmail, demoPassword)
	if !ok {
		t.Fatal("seeded demo user rejected with the documented password")
	}
	if user.ID != DemoUserID || user.Email != DemoEmail {
		t.Fatalf("unexpected demo user: %+v", user)
	}
	// Email matching is case-insensitive.
	if _, ok := s.authenticate("Admin@FilamentPHP.com", demoPassword); !ok {
		t.Fatal("demo login rejected for differently-cased email")
	}
	if _, ok := s.authenticate(DemoEmail, "wrong"); ok {
		t.Fatal("wrong password accepted")
	}
	if _, ok := s.authenticate("nobody@example.com", demoPassword); ok {
		t.Fatal("unknown email accepted")
	}
}

func TestRegisterMemoryStore(t *testing.T) {
	s := newMemoryStore()
	user, err := s.register("New User", "New@Example.com", "long-enough")
	if err != nil {
		t.Fatal(err)
	}
	if user.Email != "new@example.com" || user.ID == "" || user.ID == DemoUserID {
		t.Fatalf("unexpected registered user: %+v", user)
	}
	if _, ok := s.authenticate("new@example.com", "long-enough"); !ok {
		t.Fatal("registered user cannot log in")
	}
	if _, err := s.register("Copy", "new@example.com", "long-enough"); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("duplicate email error = %v, want ErrEmailTaken", err)
	}
	if _, err := s.register("Copy", DemoEmail, "long-enough"); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("demo email error = %v, want ErrEmailTaken", err)
	}
	for _, bad := range [][3]string{
		{"", "a@b.com", "long-enough"},
		{"Name", "not-an-email", "long-enough"},
		{"Name", "a@b.com", "short"},
	} {
		if _, err := s.register(bad[0], bad[1], bad[2]); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("register %v error = %v, want ErrInvalidInput", bad, err)
		}
	}
}

func TestUserJSONHidesPasswordHash(t *testing.T) {
	hash, err := HashPassword("long-enough")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(User{ID: "user_1", Email: DemoEmail, PasswordHash: hash})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), hash) || strings.Contains(string(raw), "password") {
		t.Fatalf("password hash leaked in JSON: %s", raw)
	}
}

func TestSessionCookieAttributes(t *testing.T) {
	t.Setenv("AUTH_SECRET", "test-secret")
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)

	// Remember me: persistent 7-day cookie.
	rec := httptest.NewRecorder()
	SetSessionCookie(rec, req, "user_1", DemoOrganizationID, true)
	cookie := findCookie(t, rec)
	if !cookie.HttpOnly || cookie.Path != "/" || cookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("cookie attributes wrong: %+v", cookie)
	}
	if cookie.MaxAge != 7*24*60*60 {
		t.Fatalf("remember MaxAge = %d, want %d", cookie.MaxAge, 7*24*60*60)
	}
	if _, _, ok := VerifyToken(cookie.Value, time.Now()); !ok {
		t.Fatal("remember cookie token does not verify")
	}

	// No remember: browser-session cookie (no MaxAge), token still valid.
	rec = httptest.NewRecorder()
	SetSessionCookie(rec, req, "user_1", DemoOrganizationID, false)
	cookie = findCookie(t, rec)
	if cookie.MaxAge != 0 {
		t.Fatalf("session cookie MaxAge = %d, want 0", cookie.MaxAge)
	}
	if _, _, ok := VerifyToken(cookie.Value, time.Now()); !ok {
		t.Fatal("session cookie token does not verify")
	}

	// Logout clears it.
	rec = httptest.NewRecorder()
	ClearSessionCookie(rec, req)
	cookie = findCookie(t, rec)
	if cookie.Value != "" || cookie.MaxAge >= 0 {
		t.Fatalf("cleared cookie wrong: %+v", cookie)
	}
}

func findCookie(t *testing.T, rec *httptest.ResponseRecorder) *http.Cookie {
	t.Helper()
	for _, c := range rec.Result().Cookies() {
		if c.Name == CookieName {
			return c
		}
	}
	t.Fatalf("no %s cookie in %v", CookieName, rec.Header())
	return nil
}

func BenchmarkVerifyPassword(b *testing.B) {
	hash, err := HashPassword("correct horse battery staple")
	if err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if !VerifyPassword("correct horse battery staple", hash) {
			b.Fatal("correct password rejected")
		}
	}
}

func BenchmarkVerifyToken(b *testing.B) {
	b.Setenv("AUTH_SECRET", "bench-secret")
	now := time.Now()
	token := IssueToken("user_1", DemoOrganizationID, now.Add(time.Hour))
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, _, ok := VerifyToken(token, now); !ok {
			b.Fatal("valid token rejected")
		}
	}
}

func TestSessionCookieCrossOrigin(t *testing.T) {
	t.Setenv("AUTH_SECRET", "test-secret")
	t.Setenv("CORS_ALLOWED_ORIGINS", "https://app.example.com")

	// Allowlisted frontend origin over HTTPS: SameSite=None; Secure
	// so the cookie rides cross-site credentialed fetches.
	req := httptest.NewRequest(http.MethodPost, "https://api.example.com/api/auth/login", nil)
	req.Header.Set("Origin", "https://app.example.com")
	req.Header.Set("X-Forwarded-Proto", "https")
	rec := httptest.NewRecorder()
	SetSessionCookie(rec, req, "user_1", DemoOrganizationID, true)
	cookie := findCookie(t, rec)
	if cookie.SameSite != http.SameSiteNoneMode || !cookie.Secure {
		t.Fatalf("cross-origin cookie attrs wrong: %+v", cookie)
	}

	// Same allowlist but plain HTTP: SameSite=None would be rejected
	// without Secure, so Lax stays (split deployment needs HTTPS).
	req = httptest.NewRequest(http.MethodPost, "http://api.example.com/api/auth/login", nil)
	req.Header.Set("Origin", "https://app.example.com")
	rec = httptest.NewRecorder()
	SetSessionCookie(rec, req, "user_1", DemoOrganizationID, true)
	cookie = findCookie(t, rec)
	if cookie.SameSite != http.SameSiteLaxMode || cookie.Secure {
		t.Fatalf("http cross-origin cookie attrs wrong: %+v", cookie)
	}

	// Unlisted origin over HTTPS: plain Lax + Secure.
	req = httptest.NewRequest(http.MethodPost, "https://api.example.com/api/auth/login", nil)
	req.Header.Set("Origin", "https://evil.example.com")
	req.Header.Set("X-Forwarded-Proto", "https")
	rec = httptest.NewRecorder()
	SetSessionCookie(rec, req, "user_1", DemoOrganizationID, true)
	cookie = findCookie(t, rec)
	if cookie.SameSite != http.SameSiteLaxMode || !cookie.Secure {
		t.Fatalf("unlisted-origin cookie attrs wrong: %+v", cookie)
	}
}
