// Package auth implements real credential authentication for the demo:
// PBKDF2-HMAC-SHA256 password hashes and HMAC-signed session tokens
// carried in an HttpOnly cookie. Users live in Postgres (auth_users)
// when DATABASE_URL is a direct postgres:// URL, with a seeded
// in-memory fallback otherwise (see users.go).
package auth

import (
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"filament-ui-react-demo/internal/httpx"
)

// CookieName is the session cookie set by login/register and cleared
// by logout. Middleware only checks its presence; the session route
// verifies the signature and expiry.
const CookieName = "demo_session"

// Password hashing parameters. The encoded form is
// pbkdf2$<iterations>$<salt base64>$<derived key base64>.
const (
	pbkdf2Iterations = 210000
	pbkdf2KeyLength  = 32
	saltLength       = 16
)

// Session lifetimes. "Remember me" keeps the cookie for 7 days;
// otherwise it is a browser-session cookie whose token still expires
// after sessionTokenTTL so a copied value cannot live forever.
const (
	rememberTTL     = 7 * 24 * time.Hour
	sessionTokenTTL = 12 * time.Hour
)

// devSecret signs tokens when AUTH_SECRET is not set. It is a public,
// documented development fallback only — set AUTH_SECRET in any real
// deployment so tokens cannot be forged from this source.
const devSecret = "filament-ui-react-dev-auth-secret-do-not-use-in-production"

func secret() []byte {
	if s := os.Getenv("AUTH_SECRET"); s != "" {
		return []byte(s)
	}
	return []byte(devSecret)
}

// HashPassword returns the encoded PBKDF2-HMAC-SHA256 hash of password
// with a fresh random salt.
func HashPassword(password string) (string, error) {
	salt := make([]byte, saltLength)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	key, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iterations, pbkdf2KeyLength)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2$%d$%s$%s",
		pbkdf2Iterations,
		base64.StdEncoding.EncodeToString(salt),
		base64.StdEncoding.EncodeToString(key)), nil
}

// VerifyPassword reports whether password matches the encoded hash.
// Malformed encodings simply fail; the comparison is constant-time.
func VerifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2" {
		return false
	}
	iterations, err := strconv.Atoi(parts[1])
	if err != nil || iterations <= 0 {
		return false
	}
	salt, err := base64.StdEncoding.DecodeString(parts[2])
	if err != nil || len(salt) == 0 {
		return false
	}
	want, err := base64.StdEncoding.DecodeString(parts[3])
	if err != nil || len(want) == 0 {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, iterations, len(want))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(got, want) == 1
}

// IssueToken builds a session token: userId.expUnix.hmacSHA256hex,
// where the HMAC covers "userId.expUnix" keyed with AUTH_SECRET
// (or the documented dev fallback).
func IssueToken(userID string, expires time.Time) string {
	payload := userID + "." + strconv.FormatInt(expires.Unix(), 10)
	return payload + "." + sign(payload)
}

func sign(payload string) string {
	mac := hmac.New(sha256.New, secret())
	mac.Write([]byte(payload))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyToken checks the signature (constant-time) and expiry of a
// token and returns the user id it was issued for.
func VerifyToken(token string, now time.Time) (string, bool) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 || parts[0] == "" {
		return "", false
	}
	payload := parts[0] + "." + parts[1]
	got, err := hex.DecodeString(parts[2])
	if err != nil {
		return "", false
	}
	want, err := hex.DecodeString(sign(payload))
	if err != nil || subtle.ConstantTimeCompare(got, want) != 1 {
		return "", false
	}
	exp, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || now.Unix() >= exp {
		return "", false
	}
	return parts[0], true
}

// ErrInvalidInput marks validation failures safe to show the client.
var ErrInvalidInput = errors.New("invalid input")

// ErrEmailTaken is returned by Register for a duplicate email.
var ErrEmailTaken = errors.New("email already registered")

// secureRequest reports whether the cookie may carry the Secure flag:
// only over HTTPS (directly or via a trusted proxy header), so plain
// http://localhost development keeps working.
func secureRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

// cookieAttrs picks the SameSite/Secure pair for the session
// cookie. Same-origin (the default deployment): SameSite=Lax, Secure
// only over HTTPS so http://localhost keeps working. Split
// deployment (allowlisted frontend origin calling this API
// cross-site, see internal/httpx.CORS): SameSite=None + Secure, the
// only combination browsers send on cross-site credentialed
// fetches; without HTTPS it cannot be set, so Lax stays and the
// split deployment requires HTTPS on the API host.
func cookieAttrs(r *http.Request) (http.SameSite, bool) {
	secure := secureRequest(r)
	if secure && httpx.CrossOriginAllowed(r) {
		return http.SameSiteNoneMode, true
	}
	return http.SameSiteLaxMode, secure
}

// SetSessionCookie issues a token for userID and writes it as the
// demo_session cookie: HttpOnly, Path=/, SameSite per cookieAttrs,
// MaxAge 7 days when remember is set, otherwise a browser-session
// cookie.
func SetSessionCookie(w http.ResponseWriter, r *http.Request, userID string, remember bool) {
	ttl := sessionTokenTTL
	maxAge := 0 // 0 = session cookie
	if remember {
		ttl = rememberTTL
		maxAge = int(rememberTTL / time.Second)
	}
	sameSite, secure := cookieAttrs(r)
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    IssueToken(userID, time.Now().Add(ttl)),
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		SameSite: sameSite,
		Secure:   secure,
	})
}

// ClearSessionCookie expires the demo_session cookie (logout), with
// the same attributes it was set with so the browser matches it.
func ClearSessionCookie(w http.ResponseWriter, r *http.Request) {
	sameSite, secure := cookieAttrs(r)
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		HttpOnly: true,
		SameSite: sameSite,
		Secure:   secure,
	})
}

// SessionUserID verifies the request's session cookie and returns the
// user id, or false when the cookie is missing, forged, or expired.
func SessionUserID(r *http.Request) (string, bool) {
	c, err := r.Cookie(CookieName)
	if err != nil || c.Value == "" {
		return "", false
	}
	return VerifyToken(c.Value, time.Now())
}
