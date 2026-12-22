// Package db owns the single process-wide Postgres pool shared by
// the demo store (internal/store) and auth users (internal/auth), so
// the process holds one bounded set of connections instead of one
// pool per package.
//
// The pool exists only when DATABASE_URL is a direct postgres:// or
// postgresql:// URL (a prisma+postgres:// Accelerate URL cannot be
// spoken by pgx) and the database answers a ping at first use.
// Otherwise Pool returns nil and callers use their in-memory
// fallbacks. The URL value is handed to pgx only — never logged.
package db

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	once sync.Once
	pool *pgxpool.Pool
)

// Pool returns the shared pool, opening it on first call, or nil
// when Postgres is not configured/reachable.
func Pool() *pgxpool.Pool {
	once.Do(open)
	return pool
}

// IsPostgresURL reports whether url is a direct Postgres URL pgx can
// dial, as opposed to an Accelerate or otherwise foreign scheme.
func IsPostgresURL(url string) bool {
	return strings.HasPrefix(url, "postgres://") ||
		strings.HasPrefix(url, "postgresql://")
}

// poolConfig parses url and applies the pool bounds. The demo API is
// a single process serving one envelope plus auth lookups, so a
// small pool is plenty and stays well inside managed-Postgres
// connection limits; lifetimes recycle connections so a database
// restart or credential rotation is picked up without a redeploy.
func poolConfig(url string) (*pgxpool.Config, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = 10
	cfg.MinConns = 0
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.MaxConnLifetimeJitter = 5 * time.Minute
	cfg.MaxConnIdleTime = 5 * time.Minute
	cfg.HealthCheckPeriod = 30 * time.Second
	return cfg, nil
}

func open() {
	url := os.Getenv("DATABASE_URL")
	if !IsPostgresURL(url) {
		return
	}
	cfg, err := poolConfig(url)
	if err != nil {
		fmt.Fprintln(os.Stderr, "db: invalid DATABASE_URL, using in-memory fallback")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	p, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		fmt.Fprintln(os.Stderr, "db: postgres unavailable, using in-memory fallback")
		return
	}
	if err := p.Ping(ctx); err != nil {
		p.Close()
		fmt.Fprintln(os.Stderr, "db: postgres unavailable, using in-memory fallback")
		return
	}
	pool = p
}
