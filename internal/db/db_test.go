package db

import (
	"testing"
	"time"
)

func TestIsPostgresURL(t *testing.T) {
	for url, want := range map[string]bool{
		"postgres://u:p@host:5432/db":     true,
		"postgresql://u:p@host:5432/db":   true,
		"prisma+postgres://accelerate/db": false,
		"":                                false,
		"mysql://u:p@host/db":             false,
		" postgres://u:p@host:5432/db":    false,
	} {
		if got := IsPostgresURL(url); got != want {
			t.Errorf("IsPostgresURL(%q) = %v, want %v", url, got, want)
		}
	}
}

func TestPoolConfigBounds(t *testing.T) {
	cfg, err := poolConfig("postgres://u:p@localhost:5432/db")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxConns != 10 || cfg.MinConns != 0 {
		t.Fatalf("conns min=%d max=%d, want 0/10", cfg.MinConns, cfg.MaxConns)
	}
	if cfg.MaxConnLifetime != 30*time.Minute ||
		cfg.MaxConnIdleTime != 5*time.Minute ||
		cfg.HealthCheckPeriod != 30*time.Second {
		t.Fatalf("lifetimes lifetime=%s idle=%s health=%s",
			cfg.MaxConnLifetime, cfg.MaxConnIdleTime, cfg.HealthCheckPeriod)
	}
	if _, err := poolConfig("://not a url"); err == nil {
		t.Fatal("invalid URL accepted")
	}
}
