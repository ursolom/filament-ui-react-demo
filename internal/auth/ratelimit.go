package auth

// Rate limiting for the credential endpoints. PBKDF2 at 210k
// iterations is deliberately expensive, which makes an unthrottled
// login endpoint both a password-guessing oracle and a CPU
// amplifier: every attempt (known email or not — unknown emails
// verify against a dummy hash) costs the same work. Attempts are
// therefore reserved against fixed windows before any hashing:
//
//   - login: 10 attempts per (client IP, email) and 100 per client
//     IP, per 15 minutes. A successful login releases its
//     reservation, so only failures accumulate.
//   - register: 20 attempts per client IP per hour, success or not
//     (account-creation spam and hashing cost are the concern).
//
// Reserving before verification also bounds concurrency: a parallel
// burst cannot all pass the check and then hash at once.
//
// The limiter is in-memory, per process. On a multi-instance host
// each instance keeps its own windows, so the effective limit is
// the per-instance limit times the instance count — still a hard
// bound on guessing/CPU per instance, and the demo has no shared
// store to coordinate through. Keys are SHA-256 hashes, so emails
// and IPs are not retained in plain text, and the window map is
// size-capped (expired windows swept, then oldest evicted).

import (
	"crypto/sha256"
	"encoding/hex"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	loginPairLimit    = 10
	loginIPLimit      = 100
	loginWindow       = 15 * time.Minute
	registerIPLimit   = 20
	registerWindow    = time.Hour
	maxLimiterWindows = 16384
)

type attemptWindow struct {
	start time.Time
	count int
}

type attemptLimiter struct {
	mu      sync.Mutex
	windows map[string]*attemptWindow
	now     func() time.Time
}

var limiter = &attemptLimiter{
	windows: map[string]*attemptWindow{},
	now:     time.Now,
}

type limitBucket struct {
	key   string
	limit int
	dur   time.Duration
}

// reserve atomically counts one attempt against every bucket, or
// none of them when any bucket is full. retryAfter is how long
// until the fullest bucket's window resets.
func (l *attemptLimiter) reserve(buckets []limitBucket) (retryAfter time.Duration, ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	for _, b := range buckets {
		if w, exists := l.windows[b.key]; exists && now.Before(w.start.Add(b.dur)) {
			if w.count >= b.limit {
				if remaining := w.start.Add(b.dur).Sub(now); remaining > retryAfter {
					retryAfter = remaining
				}
			}
		}
	}
	if retryAfter > 0 {
		return retryAfter, false
	}
	for _, b := range buckets {
		w, exists := l.windows[b.key]
		if !exists || !now.Before(w.start.Add(b.dur)) {
			l.makeRoomLocked(now)
			w = &attemptWindow{start: now}
			l.windows[b.key] = w
		}
		w.count++
	}
	return 0, true
}

// release refunds one reserved attempt in each bucket (a successful
// login). Windows that drain to zero are dropped.
func (l *attemptLimiter) release(buckets []limitBucket) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, b := range buckets {
		if w, exists := l.windows[b.key]; exists {
			w.count--
			if w.count <= 0 {
				delete(l.windows, b.key)
			}
		}
	}
}

// makeRoomLocked bounds the window map: sweep expired windows
// first, then evict the oldest. Caller holds mu and is about to
// insert a new key. Window durations differ per bucket, so expiry
// here uses the longest window — a window is only swept when it is
// expired for every possible bucket.
func (l *attemptLimiter) makeRoomLocked(now time.Time) {
	if len(l.windows) < maxLimiterWindows {
		return
	}
	for key, w := range l.windows {
		if !now.Before(w.start.Add(registerWindow)) {
			delete(l.windows, key)
		}
	}
	for len(l.windows) >= maxLimiterWindows {
		oldestKey, oldest := "", time.Time{}
		for key, w := range l.windows {
			if oldestKey == "" || w.start.Before(oldest) {
				oldestKey, oldest = key, w.start
			}
		}
		delete(l.windows, oldestKey)
	}
}

func limitKey(parts ...string) string {
	sum := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(sum[:])
}

// clientIP is the address rate limits key on. X-Forwarded-For is
// honoured only when the direct peer is a private/loopback address
// (a platform or local reverse proxy that sets the header — on
// Vercel the peer is the platform, and keying on it would lump
// every visitor into one bucket). A public direct peer can spoof
// X-Forwarded-For, so there the peer address itself is the key.
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	if ip != nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast()) {
		if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
			first, _, _ := strings.Cut(forwarded, ",")
			if parsed := net.ParseIP(strings.TrimSpace(first)); parsed != nil {
				return parsed.String()
			}
		}
	}
	if ip != nil {
		return ip.String()
	}
	return host
}

// ReserveLoginAttempt counts one login attempt for (client IP,
// email) before credentials are checked. When ok is false the
// caller must refuse with 429 and retryAfter, without hashing.
// When ok, the caller reports the outcome through the returned
// func: success refunds the reservation, failure keeps it counted.
func ReserveLoginAttempt(r *http.Request, email string) (done func(success bool), retryAfter time.Duration, ok bool) {
	ip := clientIP(r)
	buckets := []limitBucket{
		{limitKey("login-pair", ip, normalizeEmail(email)), loginPairLimit, loginWindow},
		{limitKey("login-ip", ip), loginIPLimit, loginWindow},
	}
	retryAfter, ok = limiter.reserve(buckets)
	if !ok {
		return func(bool) {}, retryAfter, false
	}
	return func(success bool) {
		if success {
			limiter.release(buckets)
		}
	}, 0, true
}

// ReserveRegisterAttempt counts one registration attempt for the
// client IP. Attempts count whether or not they succeed.
func ReserveRegisterAttempt(r *http.Request) (retryAfter time.Duration, ok bool) {
	buckets := []limitBucket{
		{limitKey("register-ip", clientIP(r)), registerIPLimit, registerWindow},
	}
	return limiter.reserve(buckets)
}
