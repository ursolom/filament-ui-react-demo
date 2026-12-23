package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestAttemptLimiterWindows(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	l := &attemptLimiter{windows: map[string]*attemptWindow{},
		now: func() time.Time { return now }}
	pair := []limitBucket{
		{limitKey("pair", "1.2.3.4", "a@b.com"), 3, 15 * time.Minute},
		{limitKey("ip", "1.2.3.4"), 5, 15 * time.Minute},
	}
	for i := 0; i < 3; i++ {
		if _, ok := l.reserve(pair); !ok {
			t.Fatalf("attempt %d refused inside the limit", i+1)
		}
	}
	retry, ok := l.reserve(pair)
	if ok || retry <= 0 || retry > 15*time.Minute {
		t.Fatalf("over-limit reserve ok=%v retry=%v", ok, retry)
	}
	// A refused reservation counts against neither bucket: the IP
	// bucket still has exactly the 3 counted attempts, so a
	// different email from the same IP gets its remaining 2.
	other := []limitBucket{
		{limitKey("pair", "1.2.3.4", "c@d.com"), 3, 15 * time.Minute},
		{limitKey("ip", "1.2.3.4"), 5, 15 * time.Minute},
	}
	for i := 0; i < 2; i++ {
		if _, ok := l.reserve(other); !ok {
			t.Fatalf("other-email attempt %d refused", i+1)
		}
	}
	if _, ok := l.reserve(other); ok {
		t.Fatal("IP bucket limit not enforced across emails")
	}
	// Success refunds: releasing one pair attempt reopens it.
	l.release(pair)
	if _, ok := l.reserve(pair); !ok {
		t.Fatal("released attempt did not reopen the pair bucket")
	}
	// Window expiry resets both buckets.
	now = now.Add(15 * time.Minute)
	for i := 0; i < 3; i++ {
		if _, ok := l.reserve(pair); !ok {
			t.Fatalf("attempt %d refused after window expiry", i+1)
		}
	}
}

func TestClientIPTrustRules(t *testing.T) {
	cases := []struct {
		name, remote, forwarded, want string
	}{
		{"public peer, spoofed XFF ignored", "203.0.113.9:5555", "198.51.100.1", "203.0.113.9"},
		{"private proxy peer, XFF honoured", "10.0.0.2:5555", "198.51.100.1, 10.0.0.1", "198.51.100.1"},
		{"loopback peer, XFF honoured", "127.0.0.1:5555", "198.51.100.7", "198.51.100.7"},
		{"private peer, garbage XFF ignored", "10.0.0.2:5555", "not-an-ip", "10.0.0.2"},
		{"no XFF", "203.0.113.9:5555", "", "203.0.113.9"},
		{"ipv6 peer", "[2001:db8::1]:5555", "198.51.100.1", "2001:db8::1"},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
		req.RemoteAddr = tc.remote
		if tc.forwarded != "" {
			req.Header.Set("X-Forwarded-For", tc.forwarded)
		}
		if got := clientIP(req); got != tc.want {
			t.Errorf("%s: clientIP=%q want %q", tc.name, got, tc.want)
		}
	}
}

// Without AUTH_SECRET, tokens must not be forgeable from source:
// the old public dev fallback string no longer verifies, while
// tokens issued in-process still round-trip.
func TestEphemeralSecretNotForgeableFromSource(t *testing.T) {
	t.Setenv("AUTH_SECRET", "")
	now := time.Now()
	token := IssueToken("user_1", DemoOrganizationID, now.Add(time.Hour))
	if id, _, ok := VerifyToken(token, now); !ok || id != "user_1" {
		t.Fatalf("ephemeral-secret token rejected: %q %v", id, ok)
	}
	payload := "user_1." + strconv.FormatInt(now.Add(time.Hour).Unix(), 10)
	mac := hmac.New(sha256.New,
		[]byte("filament-ui-react-dev-auth-secret-do-not-use-in-production"))
	mac.Write([]byte(payload))
	forged := payload + "." + hex.EncodeToString(mac.Sum(nil))
	if _, _, ok := VerifyToken(forged, now); ok {
		t.Fatal("token forged with the old public dev secret verified")
	}
}

// A stored hash with absurd parameters is rejected immediately,
// not honoured with unbounded PBKDF2 work.
func TestVerifyPasswordParameterBounds(t *testing.T) {
	salt := "c2FsdHNhbHRzYWx0c2FsdA=="   // 16 bytes
	key := strings.Repeat("a", 43) + "=" // ~32 bytes base64-ish
	for _, encoded := range []string{
		"pbkdf2$999999999$" + salt + "$" + key,
		"pbkdf2$2000001$" + salt + "$" + key,
		"pbkdf2$210000$c2FsdA==$" + key, // 4-byte salt
		"pbkdf2$210000$" + salt + "$aGFzaA==",
	} {
		if VerifyPassword("whatever", encoded) {
			t.Fatalf("out-of-bounds hash %q accepted", encoded)
		}
	}
}

func TestRegisterInputCaps(t *testing.T) {
	s := newMemoryStore()
	for _, bad := range [][3]string{
		{strings.Repeat("n", 201), "a@b.com", "long-enough"},
		{"Name", strings.Repeat("a", 245) + "@example.com", "long-enough"},
		{"Name", "a b@c.com", "long-enough"},
		{"Name", "a@@b.com", "long-enough"},
		{"Name", "Victim <a@b.com>", "long-enough"},
		{"Name", "a@b.com", strings.Repeat("p", 4097)},
	} {
		if _, err := s.register(bad[0], bad[1], bad[2]); err == nil {
			t.Errorf("register %q/%q accepted, want invalid input", bad[0][:min(20, len(bad[0]))], bad[1])
		}
	}
	if _, err := s.register("Name", "a@b.com", "long-enough"); err != nil {
		t.Fatalf("valid register rejected: %v", err)
	}
}
