package auth

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/mail"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"filament-ui-react-demo/internal/db"
	"filament-ui-react-demo/internal/tenant"
)

// User is an auth account. PasswordHash never leaves the server.
type User struct {
	ID             string    `json:"id"`
	Email          string    `json:"email"`
	Name           string    `json:"name"`
	OrganizationID string    `json:"organizationId"`
	PasswordHash   string    `json:"-"`
	CreatedAt      time.Time `json:"createdAt"`
}

// Seeded demo account: the same public credentials the login page
// prefills and the README documents, mirroring the official demo.
// The id matches the demo store's seeded user so the client session
// maps straight onto it.
const (
	DemoUserID         = "user_1"
	DemoEmail          = "admin@filamentphp.com"
	DemoName           = "Demo User"
	DemoOrganizationID = tenant.DefaultID
	// Second seeded organization (Globex) and its admin, with the
	// same public demo password, so tenant isolation is visible
	// with real seeded accounts.
	SecondUserID         = "user_2"
	SecondEmail          = "admin@globex.example.com"
	SecondName           = "Globex Admin"
	SecondOrganizationID = tenant.SecondID
	demoPassword         = "demo.Filament@2021!"
)

// userStore persists auth users. Exactly one backend is active: a
// Postgres pool when DATABASE_URL is a direct postgres:// URL, or an
// in-memory map seeded with the same demo user.
type userStore struct {
	pool *pgxpool.Pool

	mu      sync.RWMutex
	byEmail map[string]*User
	byID    map[string]*User
}

var (
	defaultStore *userStore
	initOnce     sync.Once
)

// store returns the process-wide user store, initialising (and
// seeding) it on first use.
func store() *userStore {
	initOnce.Do(func() { defaultStore = openStore() })
	return defaultStore
}

// openStore picks the backend: the shared Postgres pool from
// internal/db when DATABASE_URL is a direct postgres:// URL and the
// database is reachable, otherwise the in-memory store. A failure
// setting up auth_users on a reachable database also falls back to
// memory (the shared pool stays up for the demo store).
func openStore() *userStore {
	if pool := db.Pool(); pool != nil {
		if s, err := openPostgres(pool); err == nil {
			return s
		}
		fmt.Fprintln(os.Stderr, "auth: postgres setup failed, using in-memory users")
	}
	return newMemoryStore()
}

func openPostgres(pool *pgxpool.Pool) (*userStore, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	_, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS auth_users (
		id text PRIMARY KEY,
		email text NOT NULL UNIQUE,
		name text NOT NULL,
		organization_id text NOT NULL DEFAULT 'team_1',
		password_hash text NOT NULL,
		created_at timestamptz NOT NULL DEFAULT now()
	)`)
	if err != nil {
		return nil, err
	}
	// Converge a pre-tenant table (migration 0004): existing users
	// keep the default organization, so the demo account and any
	// previously registered account keep their data access.
	if _, err := pool.Exec(ctx, `ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS organization_id text NOT NULL DEFAULT 'team_1'`); err != nil {
		return nil, err
	}
	_, _ = pool.Exec(ctx, `CREATE INDEX IF NOT EXISTS auth_users_organization_idx ON auth_users (organization_id)`)
	// Seed the public demo users once (one per seeded
	// organization); existing rows are left untouched.
	for _, seedUser := range []struct{ id, email, name, org string }{
		{DemoUserID, DemoEmail, DemoName, DemoOrganizationID},
		{SecondUserID, SecondEmail, SecondName, SecondOrganizationID},
	} {
		var exists bool
		err = pool.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM auth_users WHERE email = $1)`,
			seedUser.email).Scan(&exists)
		if err != nil {
			return nil, err
		}
		if exists {
			continue
		}
		hash, err := HashPassword(demoPassword)
		if err != nil {
			return nil, err
		}
		if _, err := pool.Exec(ctx,
			`INSERT INTO auth_users (id, email, name, organization_id, password_hash)
			 VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING`,
			seedUser.id, seedUser.email, seedUser.name, seedUser.org, hash); err != nil {
			return nil, err
		}
	}
	return &userStore{pool: pool}, nil
}

// newMemoryStore builds the fallback store, seeded with the demo user.
func newMemoryStore() *userStore {
	s := &userStore{
		byEmail: map[string]*User{},
		byID:    map[string]*User{},
	}
	hash, err := HashPassword(demoPassword)
	if err == nil {
		s.insert(&User{
			ID: DemoUserID, Email: DemoEmail, Name: DemoName,
			OrganizationID: DemoOrganizationID,
			PasswordHash:   hash, CreatedAt: time.Now().UTC(),
		})
		s.insert(&User{
			ID: SecondUserID, Email: SecondEmail, Name: SecondName,
			OrganizationID: SecondOrganizationID,
			PasswordHash:   hash, CreatedAt: time.Now().UTC(),
		})
	}
	return s
}

func (s *userStore) insert(u *User) {
	s.byEmail[u.Email] = u
	s.byID[u.ID] = u
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func (s *userStore) findByEmail(email string) (*User, bool) {
	email = normalizeEmail(email)
	if s.pool != nil {
		return s.queryOne(`SELECT id, email, name, organization_id, password_hash, created_at
			FROM auth_users WHERE email = $1`, email)
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	u, ok := s.byEmail[email]
	return u, ok
}

func (s *userStore) findByID(id string) (*User, bool) {
	if s.pool != nil {
		return s.queryOne(`SELECT id, email, name, organization_id, password_hash, created_at
			FROM auth_users WHERE id = $1`, id)
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	u, ok := s.byID[id]
	return u, ok
}

func (s *userStore) queryOne(sql, arg string) (*User, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var u User
	err := s.pool.QueryRow(ctx, sql, arg).Scan(
		&u.ID, &u.Email, &u.Name, &u.OrganizationID, &u.PasswordHash, &u.CreatedAt)
	u.OrganizationID = tenant.Normalize(u.OrganizationID)
	if err != nil {
		return nil, false
	}
	return &u, true
}

// dummyHash lets Authenticate spend the same PBKDF2 work for unknown
// emails as for wrong passwords, so timing does not reveal which
// emails are registered. Computed lazily, once.
var dummyHash = sync.OnceValue(func() string {
	hash, err := HashPassword("not-a-real-password")
	if err != nil {
		return ""
	}
	return hash
})

// Authenticate verifies email + password. The boolean is the only
// signal: unknown email and wrong password look identical.
func Authenticate(email, password string) (User, bool) {
	return store().authenticate(email, password)
}

func (s *userStore) authenticate(email, password string) (User, bool) {
	u, ok := s.findByEmail(email)
	if !ok {
		VerifyPassword(password, dummyHash())
		return User{}, false
	}
	if !VerifyPassword(password, u.PasswordHash) {
		return User{}, false
	}
	return *u, true
}

// FindByID returns the user for a verified session token.
func FindByID(id string) (User, bool) {
	u, ok := store().findByID(id)
	if !ok {
		return User{}, false
	}
	return *u, true
}

// Register creates an account with a hashed password. It returns
// ErrEmailTaken for a duplicate email and ErrInvalidInput (wrapped
// with a client-safe message) for bad fields.
func Register(name, email, password string) (User, error) {
	return store().register(name, email, password)
}

func (s *userStore) register(name, email, password string) (User, error) {
	name = strings.TrimSpace(name)
	email = normalizeEmail(email)
	// Length caps keep one registration from storing unbounded
	// name/email text (the request body cap alone allows ~16KB).
	// The email must parse as exactly one bare address — no display
	// name, spaces or control characters ride into storage.
	addr, addrErr := mail.ParseAddress(email)
	switch {
	case name == "":
		return User{}, fmt.Errorf("%w: name is required", ErrInvalidInput)
	case len(name) > 200:
		return User{}, fmt.Errorf("%w: name is too long", ErrInvalidInput)
	case len(email) > 254 || addrErr != nil || addr.Address != email:
		return User{}, fmt.Errorf("%w: a valid email is required", ErrInvalidInput)
	case len(password) < 8:
		return User{}, fmt.Errorf("%w: password must be at least 8 characters", ErrInvalidInput)
	case len(password) > 4096:
		return User{}, fmt.Errorf("%w: password is too long", ErrInvalidInput)
	}

	hash, err := HashPassword(password)
	if err != nil {
		return User{}, err
	}
	id, err := newUserID()
	if err != nil {
		return User{}, err
	}
	// A newly registered account gets its own fresh organization:
	// it must not join the demo tenant and see its records.
	orgID, err := newOrganizationID()
	if err != nil {
		return User{}, err
	}
	u := &User{
		ID:             id,
		Email:          email,
		Name:           name,
		OrganizationID: orgID,
		PasswordHash:   hash,
		CreatedAt:      time.Now().UTC(),
	}

	if s.pool != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		err := s.pool.QueryRow(ctx,
			`INSERT INTO auth_users (id, email, name, organization_id, password_hash)
			 VALUES ($1, $2, $3, $4, $5) RETURNING created_at`,
			u.ID, u.Email, u.Name, u.OrganizationID, u.PasswordHash).Scan(&u.CreatedAt)
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" { // unique_violation
				return User{}, ErrEmailTaken
			}
			return User{}, err
		}
		return *u, nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.byEmail[email]; exists {
		return User{}, ErrEmailTaken
	}
	s.insert(u)
	return *u, nil
}

func newUserID() (string, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "user_" + hex.EncodeToString(b), nil
}

func newOrganizationID() (string, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "org_" + hex.EncodeToString(b), nil
}
