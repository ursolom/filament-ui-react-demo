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
	"sync"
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
	pbkdf2Iterations    = 210000
	maxPBKDF2Iterations = 2000000
	pbkdf2KeyLength     = 32
	saltLength          = 16
)

// Session lifetimes. "Remember me" keeps the cookie for 7 days;
// otherwise it is a browser-session cookie whose token still expires
// after sessionTokenTTL so a copied value cannot live forever.
const (
	rememberTTL     = 7 * 24 * time.Hour
	sessionTokenTTL = 12 * time.Hour
)

// ephemeralSecret signs tokens when AUTH_SECRET is not set. It is
// random per process — never a value from this source, which anyone
// could use to forge a session for any user id. The trade-off is
// deliberate and fail-secure: sessions reset on restart and do not
// verify across instances, so a real deployment must set
// AUTH_SECRET (see .env.example); local development just works.
var ephemeralSecret = sync.OnceValue(func() []byte {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		// Without randomness there is no safe fallback secret.
		panic("auth: cannot generate ephemeral secret: " + err.Error())
	}
	fmt.Fprintln(os.Stderr,
		"auth: AUTH_SECRET not set; using an ephemeral per-process secret "+
			"(sessions reset on restart — set AUTH_SECRET in production)")
	return b
})

func secret() []byte {
	if s := os.Getenv("AUTH_SECRET"); s != "" {
		return []byte(s)
	}
	return ephemeralSecret()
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
	// Bounds, not just positivity: the iteration count comes from
	// the stored hash, and an absurd value (corrupt or tampered
	// row) must not turn one login attempt into unbounded CPU.
	// The cap leaves ~10x headroom over the current cost.
	if err != nil || iterations <= 0 || iterations > maxPBKDF2Iterations {
		return false
	}
	salt, err := base64.StdEncoding.DecodeString(parts[2])
	if err != nil || len(salt) < 8 || len(salt) > 64 {
		return false
	}
	want, err := base64.StdEncoding.DecodeString(parts[3])
	if err != nil || len(want) < 16 || len(want) > 64 {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, iterations, len(want))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(got, want) == 1
}

// IssueToken builds a session token:
// userId.organizationId.expUnix.hmacSHA256hex, where the HMAC
// covers everything before it. The organization rides in the
// signed token; Dispatch also checks it against the user record,
// so a token cannot outlive an organization change.
func IssueToken(userID, organizationID string, expires time.Time) string {
	payload := userID + "." + organizationID + "." + strconv.FormatInt(expires.Unix(), 10)
	return payload + "." + sign(payload)
}

func sign(payload string) string {
	mac := hmac.New(sha256.New, secret())
	mac.Write([]byte(payload))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyToken checks the signature (constant-time) and expiry of
// a token and returns the user and organization ids it was issued
// for. Legacy three-part tokens (userId.expUnix.hmac, issued
// before tenant isolation) still verify with an empty
// organization, which callers resolve from the user record —
// existing demo sessions keep working across the upgrade.
func VerifyToken(token string, now time.Time) (string, string, bool) {
	parts := strings.Split(token, ".")
	var userID, organizationID, expPart, sigPart string
	switch len(parts) {
	case 4:
		userID, organizationID, expPart, sigPart = parts[0], parts[1], parts[2], parts[3]
	case 3:
		userID, expPart, sigPart = parts[0], parts[1], parts[2]
	default:
		return "", "", false
	}
	if userID == "" {
		return "", "", false
	}
	payload := strings.Join(parts[:len(parts)-1], ".")
	got, err := hex.DecodeString(sigPart)
	if err != nil {
		return "", "", false
	}
	want, err := hex.DecodeString(sign(payload))
	if err != nil || subtle.ConstantTimeCompare(got, want) != 1 {
		return "", "", false
	}
	exp, err := strconv.ParseInt(expPart, 10, 64)
	if err != nil || now.Unix() >= exp {
		return "", "", false
	}
	return userID, organizationID, true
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
func SetSessionCookie(w http.ResponseWriter, r *http.Request, userID, organizationID string, remember bool) {
	ttl := sessionTokenTTL
	maxAge := 0 // 0 = session cookie
	if remember {
		ttl = rememberTTL
		maxAge = int(rememberTTL / time.Second)
	}
	sameSite, secure := cookieAttrs(r)
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    IssueToken(userID, organizationID, time.Now().Add(ttl)),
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

// Session verifies the request's session cookie and returns the
// user and organization ids, or false when the cookie is missing,
// forged, or expired. A legacy token returns an empty organization.
func Session(r *http.Request) (string, string, bool) {
	c, err := r.Cookie(CookieName)
	if err != nil || c.Value == "" {
		return "", "", false
	}
	return VerifyToken(c.Value, time.Now())
}
