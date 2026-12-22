package store

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestSeedAndCRUD(t *testing.T) {
	Reset()
	if len(Collections()) != 23 {
		t.Fatalf("collections=%d", len(Collections()))
	}
	recs, ok := List("products", "")
	if !ok || len(recs) == 0 {
		t.Fatal("products empty")
	}
	if !Put("products", "test_1", map[string]any{"name": "Test"}) {
		t.Fatal("put failed")
	}
	if rec, ok := Get("products", "test_1"); !ok || rec.(map[string]any)["name"] != "Test" {
		t.Fatal("get failed")
	}
	if !Delete("products", "test_1") {
		t.Fatal("delete failed")
	}
	if len(Search("demo", 0)) == 0 {
		t.Fatal("search empty")
	}
	if Backend() != "memory-seed" {
		t.Fatalf("backend=%s", Backend())
	}
}

func TestListFieldSearch(t *testing.T) {
	Reset()
	Put("products", "search_1", map[string]any{
		"name":  "Blue Widget",
		"price": float64(42),
		"meta":  map[string]any{"sku": "WDG-9"},
		"tags":  []any{"shiny", "new"},
		"live":  true,
	})
	defer Delete("products", "search_1")

	for _, q := range []string{
		"blue widget", // string value, case-insensitive
		"BLUE",        // upper-case query
		"42",          // number in JSON spelling
		"wdg-9",       // nested map value
		"shiny",       // slice element
		"true",        // boolean
		"price",       // field name
	} {
		recs, ok := List("products", q)
		if !ok {
			t.Fatalf("List(%q) collection missing", q)
		}
		found := false
		for _, rec := range recs {
			if rec.(map[string]any)["id"] == "search_1" {
				found = true
			}
		}
		if !found {
			t.Errorf("List(%q) did not match search_1", q)
		}
	}
	// A query spanning JSON punctuation matched under the old
	// marshal-and-substring filter; field search must not match it.
	recs, _ := List("products", `":"`)
	for _, rec := range recs {
		if rec.(map[string]any)["id"] == "search_1" {
			t.Error("punctuation query matched search_1")
		}
	}
	if _, ok := List("nope", ""); ok {
		t.Error("unknown collection reported ok")
	}
}

func TestContainsFold(t *testing.T) {
	for _, tc := range []struct {
		s, q string
		want bool
	}{
		{"Blue Widget", "blue", true},
		{"Blue Widget", "WIDGET", true},
		{"Blue Widget", "red", false},
		{"abc", "abcd", false},
		{"abc", "", true},
		{"Café", "café", true}, // non-ASCII falls back to Unicode folding
		{"Café", "CAFÉ", true},
		{"plain", "é", false},
	} {
		if got := containsFold(tc.s, tc.q); got != tc.want {
			t.Errorf("containsFold(%q, %q) = %v, want %v", tc.s, tc.q, got, tc.want)
		}
	}
}

// stubPersistence swaps the DB writer for a capture stub and enables
// the pending/flush machinery without a database. It returns the
// captured snapshots and a restore func.
func stubPersistence(t *testing.T) (*[]persistSnapshot, func()) {
	t.Helper()
	ensureLoaded()
	var snaps []persistSnapshot
	prevWriter, prevEnabled := writeSnapshot, persistEnabled
	prevDebounce := persistDebounce
	persistDebounce = time.Hour // flush only when the test says so
	writeSnapshot = func(snap *persistSnapshot) error {
		snaps = append(snaps, *snap)
		return nil
	}
	persistEnabled = true
	return &snaps, func() {
		// Drain anything left so later tests start clean, then
		// restore the real (disabled, in tests) persistence.
		Flush()
		writeSnapshot, persistEnabled = prevWriter, prevEnabled
		persistDebounce = prevDebounce
	}
}

func TestPersistCoalescesAndDiffs(t *testing.T) {
	Reset() // memory mode: no pending writes
	snaps, restore := stubPersistence(t)
	defer restore()

	// Two record writes + a delete coalesce into one flush carrying
	// only the changed records, not a mirror of every record.
	Put("products", "persist_1", map[string]any{"name": "One"})
	Put("products", "persist_1", map[string]any{"name": "One v2"})
	Put("products", "persist_2", map[string]any{"name": "Two"})
	Delete("products", "persist_2")
	if len(*snaps) != 0 {
		t.Fatalf("wrote before flush: %d snapshots", len(*snaps))
	}
	Flush()
	if len(*snaps) != 1 {
		t.Fatalf("snapshots=%d, want 1 coalesced", len(*snaps))
	}
	snap := (*snaps)[0]
	if snap.fullSync {
		t.Error("record writes triggered a full sync")
	}
	if len(snap.upserts) != 1 {
		t.Fatalf("upserts=%v, want only persist_1", snap.upserts)
	}
	raw := snap.upserts[recordKey{"products", "persist_1"}]
	if !strings.Contains(string(raw), "One v2") {
		t.Errorf("upsert is not the latest write: %s", raw)
	}
	if !snap.deletes[recordKey{"products", "persist_2"}] || len(snap.deletes) != 1 {
		t.Errorf("deletes=%v, want only persist_2", snap.deletes)
	}
	// Record writes no longer rewrite the app_state document; the
	// records table is authoritative for collections.
	if snap.stateRaw != nil {
		t.Error("record writes rewrote app_state")
	}

	// Saving an unchanged envelope mirrors no records.
	*snaps = nil
	var clone Envelope
	rawState, _ := json.Marshal(Load())
	if err := json.Unmarshal(rawState, &clone); err != nil {
		t.Fatal(err)
	}
	Save(clone)
	Flush()
	if len(*snaps) != 1 {
		t.Fatalf("snapshots=%d, want 1", len(*snaps))
	}
	if len((*snaps)[0].upserts) != 0 || len((*snaps)[0].deletes) != 0 {
		t.Errorf("unchanged Save mirrored records: %+v", (*snaps)[0])
	}

	// Reset flushes synchronously with a full records rebuild.
	*snaps = nil
	Reset()
	if len(*snaps) != 1 || !(*snaps)[0].fullSync {
		t.Fatalf("reset snapshots=%+v, want one full sync", *snaps)
	}
	if len((*snaps)[0].fullRecords) == 0 {
		t.Error("full sync carried no records")
	}
	if _, ok := Get("products", "persist_1"); ok {
		t.Error("reset did not reseed")
	}
}

func BenchmarkList(b *testing.B) {
	Reset()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := List("products", ""); !ok {
			b.Fatal("products missing")
		}
	}
}

func BenchmarkListSearch(b *testing.B) {
	Reset()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := List("products", "demo"); !ok {
			b.Fatal("products missing")
		}
	}
}

func BenchmarkSearch(b *testing.B) {
	Reset()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if len(Search("demo", 0)) == 0 {
			b.Fatal("search empty")
		}
	}
}
