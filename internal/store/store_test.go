package store

import (
	"encoding/json"
	"sort"
	"strings"
	"testing"
	"time"
)

func TestSeedAndCRUD(t *testing.T) {
	Reset(DefaultOrganizationID)
	if len(Collections()) != 23 {
		t.Fatalf("collections=%d", len(Collections()))
	}
	recs, ok := List(DefaultOrganizationID, "products", "")
	if !ok || len(recs) == 0 {
		t.Fatal("products empty")
	}
	if !Put(DefaultOrganizationID, "products", "test_1", map[string]any{"name": "Test"}) {
		t.Fatal("put failed")
	}
	if rec, ok := Get(DefaultOrganizationID, "products", "test_1"); !ok || rec.(map[string]any)["name"] != "Test" {
		t.Fatal("get failed")
	}
	if !Delete(DefaultOrganizationID, "products", "test_1") {
		t.Fatal("delete failed")
	}
	if len(Search(DefaultOrganizationID, "demo", 0)) == 0 {
		t.Fatal("search empty")
	}
	if Backend() != "memory-seed" {
		t.Fatalf("backend=%s", Backend())
	}
}

func TestListFieldSearch(t *testing.T) {
	Reset(DefaultOrganizationID)
	Put(DefaultOrganizationID, "products", "search_1", map[string]any{
		"name":  "Blue Widget",
		"price": float64(42),
		"meta":  map[string]any{"sku": "WDG-9"},
		"tags":  []any{"shiny", "new"},
		"live":  true,
	})
	defer Delete(DefaultOrganizationID, "products", "search_1")

	for _, q := range []string{
		"blue widget", // string value, case-insensitive
		"BLUE",        // upper-case query
		"42",          // number in JSON spelling
		"wdg-9",       // nested map value
		"shiny",       // slice element
		"true",        // boolean
		"price",       // field name
	} {
		recs, ok := List(DefaultOrganizationID, "products", q)
		if !ok {
			t.Fatalf("List(DefaultOrganizationID, %q) collection missing", q)
		}
		found := false
		for _, rec := range recs {
			if rec.(map[string]any)["id"] == "search_1" {
				found = true
			}
		}
		if !found {
			t.Errorf("List(DefaultOrganizationID, %q) did not match search_1", q)
		}
	}
	// A query spanning JSON punctuation matched under the old
	// marshal-and-substring filter; field search must not match it.
	recs, _ := List(DefaultOrganizationID, "products", `":"`)
	for _, rec := range recs {
		if rec.(map[string]any)["id"] == "search_1" {
			t.Error("punctuation query matched search_1")
		}
	}
	if _, ok := List(DefaultOrganizationID, "nope", ""); ok {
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
	Reset(DefaultOrganizationID) // memory mode: no pending writes
	snaps, restore := stubPersistence(t)
	defer restore()

	// Two record writes + a delete coalesce into one flush carrying
	// only the changed records, not a mirror of every record.
	Put(DefaultOrganizationID, "products", "persist_1", map[string]any{"name": "One"})
	Put(DefaultOrganizationID, "products", "persist_1", map[string]any{"name": "One v2"})
	Put(DefaultOrganizationID, "products", "persist_2", map[string]any{"name": "Two"})
	Delete(DefaultOrganizationID, "products", "persist_2")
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
	raw := snap.upserts[recordKey{"products", DefaultOrganizationID, "persist_1"}]
	if !strings.Contains(string(raw), "One v2") {
		t.Errorf("upsert is not the latest write: %s", raw)
	}
	if !snap.deletes[recordKey{"products", DefaultOrganizationID, "persist_2"}] || len(snap.deletes) != 1 {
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
	Reset(DefaultOrganizationID)
	if len(*snaps) != 1 || !(*snaps)[0].fullSync {
		t.Fatalf("reset snapshots=%+v, want one full sync", *snaps)
	}
	if len((*snaps)[0].fullRecords) == 0 {
		t.Error("full sync carried no records")
	}
	if _, ok := Get(DefaultOrganizationID, "products", "persist_1"); ok {
		t.Error("reset did not reseed")
	}
}

func BenchmarkList(b *testing.B) {
	Reset(DefaultOrganizationID)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := List(DefaultOrganizationID, "products", ""); !ok {
			b.Fatal("products missing")
		}
	}
}

func BenchmarkListSearch(b *testing.B) {
	Reset(DefaultOrganizationID)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := List(DefaultOrganizationID, "products", "demo"); !ok {
			b.Fatal("products missing")
		}
	}
}

func BenchmarkSearch(b *testing.B) {
	Reset(DefaultOrganizationID)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if len(Search(DefaultOrganizationID, "demo", 0)) == 0 {
			b.Fatal("search empty")
		}
	}
}

// referenceMatches is the original, deliberately naive search
// semantics (fold both sides, json.Marshal scalars), kept in the
// test as the oracle the optimized needle matcher must equal.
func referenceMatches(v any, q string) bool {
	fold := func(s string) bool {
		if q == "" {
			return true
		}
		ascii := true
		for i := 0; i < len(q); i++ {
			if q[i] >= 0x80 {
				ascii = false
			}
		}
		if ascii {
			// ASCII needles fold A-Z only, byte by byte.
			if len(q) > len(s) {
				return false
			}
			for i := 0; i+len(q) <= len(s); i++ {
				ok := true
				for j := 0; j < len(q); j++ {
					a, b := s[i+j], q[j]
					if 'A' <= a && a <= 'Z' {
						a += 'a' - 'A'
					}
					if 'A' <= b && b <= 'Z' {
						b += 'a' - 'A'
					}
					if a != b {
						ok = false
						break
					}
				}
				if ok {
					return true
				}
			}
			return false
		}
		return strings.Contains(strings.ToLower(s), strings.ToLower(q))
	}
	switch t := v.(type) {
	case string:
		return fold(t)
	case map[string]any:
		for k, val := range t {
			if fold(k) || referenceMatches(val, q) {
				return true
			}
		}
		return false
	case []any:
		for _, val := range t {
			if referenceMatches(val, q) {
				return true
			}
		}
		return false
	case nil:
		return fold("null")
	default:
		b, err := json.Marshal(t)
		return err == nil && fold(string(b))
	}
}

// TestSearchEquivalence pins Search/SearchScoped/List to the naive
// reference over the seed plus adversarial records (unicode, JSON
// number spellings, nested values, punctuation) and limits,
// including the smallest-limit-ids truncation order.
func TestSearchEquivalence(t *testing.T) {
	Reset(DefaultOrganizationID)
	defer Reset(DefaultOrganizationID)
	fixtures := map[string]map[string]any{
		"eq_1": {"name": "Café DEMO", "price": float64(42), "live": true, "note": nil,
			"meta": map[string]any{"sku": "WDG-9"}, "tags": []any{"Shiny", float64(1.5)}},
		"eq_2": {"name": "Kelvin \u212a sign", "big": 1e21, "small": 1e-7, "neg": -0.0,
			"ratio": 123456789.123456789, "off": false},
		"eq_3": {"name": "İstanbul ΣΣ ς", "count": float64(1000000)},
	}
	for id, rec := range fixtures {
		if !Put(DefaultOrganizationID, "brands", id, rec) {
			t.Fatalf("put %s", id)
		}
	}
	queries := []string{"demo", "DEMO", "DeMo", "café", "CAFÉ", "42", "1.5", "true",
		"false", "null", "price", `":"`, "", " ", "zzqqx", "e", "2026", "user_1",
		"admin@", "é", "k", "K", "wdg-9", "shiny", "1e+21", "1e-7", "-0",
		"1000000", "istanbul", "i̇stanbul", "σ", "ς", "Σ", "123456789.123456789"}
	// Oracle over the live envelope (test-only: read under the lock).
	oracle := func(q string, limit int, scoped bool) map[string][]string {
		mu.RLock()
		defer mu.RUnlock()
		out := map[string][]string{}
		for coll, raw := range entitiesLocked() {
			recs, _ := raw.(map[string]any)
			var ids []string
			for _, rec := range recs {
				m, ok := rec.(map[string]any)
				if !ok || recordOrg(coll, m) != DefaultOrganizationID {
					continue // oracle is scoped to the demo organization
				}
				_ = scoped
				if referenceMatches(rec, q) {
					ids = append(ids, recID(m))
				}
			}
			sort.Strings(ids)
			if len(ids) > limit {
				ids = ids[:limit]
			}
			if len(ids) > 0 {
				out[coll] = ids
			}
		}
		return out
	}
	for _, q := range queries {
		for _, limit := range []int{1, 2, 10, 50} {
			if strings.TrimSpace(q) != "" {
				want := oracle(q, limit, false)
				got := Search(DefaultOrganizationID, q, limit)
				if len(got) != len(want) {
					t.Fatalf("Search(DefaultOrganizationID, %q,%d) collections=%d want %d", q, limit, len(got), len(want))
				}
				for coll, ids := range want {
					recs := got[coll]
					if len(recs) != len(ids) {
						t.Fatalf("Search(DefaultOrganizationID, %q,%d)[%s]=%d want %d", q, limit, coll, len(recs), len(ids))
					}
					for i, id := range ids {
						if recs[i].(map[string]any)["id"] != id {
							t.Fatalf("Search(DefaultOrganizationID, %q,%d)[%s][%d]=%v want %s", q, limit, coll, i, recs[i], id)
						}
					}
				}
				wantScoped := oracle(q, limit, true)
				hits, err := SearchScoped(DefaultOrganizationID, q, limit, nil)
				if err != nil {
					t.Fatal(err)
				}
				gotScoped := map[string][]string{}
				for _, h := range hits {
					gotScoped[h.Collection] = append(gotScoped[h.Collection], h.ID)
					if h.Label == "" && h.Collection != "brands" {
						// Labels come from recordLabel; only the
						// label-less fixtures may be empty.
						t.Errorf("SearchScoped(DefaultOrganizationID, %q) hit %+v has empty label", q, h)
					}
				}
				if len(gotScoped) != len(wantScoped) {
					t.Fatalf("SearchScoped(DefaultOrganizationID, %q,%d) collections=%d want %d", q, limit, len(gotScoped), len(wantScoped))
				}
				for coll, ids := range wantScoped {
					gotIDs := gotScoped[coll]
					if len(gotIDs) != len(ids) {
						t.Fatalf("SearchScoped(DefaultOrganizationID, %q,%d)[%s]=%v want %v", q, limit, coll, gotIDs, ids)
					}
					for i := range ids {
						if gotIDs[i] != ids[i] {
							t.Fatalf("SearchScoped(DefaultOrganizationID, %q,%d)[%s]=%v want %v", q, limit, coll, gotIDs, ids)
						}
					}
				}
			}
		}
		// List search equals the oracle for one collection.
		recs, _ := List(DefaultOrganizationID, "brands", q)
		mu.RLock()
		var wantIDs []string
		for _, rec := range entitiesLocked()["brands"].(map[string]any) {
			m, ok := rec.(map[string]any)
			if !ok || recordOrg("brands", m) != DefaultOrganizationID {
				continue
			}
			if q == "" || referenceMatches(rec, q) {
				wantIDs = append(wantIDs, recID(m))
			}
		}
		mu.RUnlock()
		sort.Strings(wantIDs)
		if len(recs) != len(wantIDs) {
			t.Fatalf("List(DefaultOrganizationID, brands,%q)=%d want %d", q, len(recs), len(wantIDs))
		}
		for i, id := range wantIDs {
			if recs[i].(map[string]any)["id"] != id {
				t.Fatalf("List(DefaultOrganizationID, brands,%q)[%d] want %s", q, i, id)
			}
		}
	}
	// Empty/blank global search matches nothing (not a dump).
	if len(Search(DefaultOrganizationID, "", 10)) != 0 || len(Search(DefaultOrganizationID, "  ", 10)) != 0 {
		t.Fatal("blank Search returned results")
	}
	if hits, err := SearchScoped(DefaultOrganizationID, "  ", 10, nil); err != nil || len(hits) != 0 {
		t.Fatalf("blank SearchScoped hits=%v err=%v", hits, err)
	}
}

// TestAppendJSONFloatMatchesEncodingJSON: the allocation-free
// number spelling must byte-match json.Marshal, including the
// exponent cleanup and the f/e format switch.
func TestAppendJSONFloatMatchesEncodingJSON(t *testing.T) {
	for _, f := range []float64{0, -0.0, 42, 1.5, -2.25, 1000000, 1e20, 1e21,
		1.5e21, 1e-6, 1e-7, 5e-7, 123456789.123456789, 0.1, 1e100, 5e-324,
		9007199254740993, 3.141592653589793} {
		want, err := json.Marshal(f)
		if err != nil {
			t.Fatal(err)
		}
		var buf [32]byte
		if got := appendJSONFloat(buf[:0], f); string(got) != string(want) {
			t.Errorf("appendJSONFloat(%v)=%s want %s", f, got, want)
		}
		if text, ok := scalarText(f); !ok || text != string(want) {
			t.Errorf("scalarText(%v)=%q,%v want %s", f, text, ok, want)
		}
	}
}

func BenchmarkSearchScoped(b *testing.B) {
	Reset(DefaultOrganizationID)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		hits, err := SearchScoped(DefaultOrganizationID, "demo", 10, nil)
		if err != nil || len(hits) == 0 {
			b.Fatal(err, len(hits))
		}
	}
}

func BenchmarkSearchScopedMiss(b *testing.B) {
	Reset(DefaultOrganizationID)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		hits, err := SearchScoped(DefaultOrganizationID, "zzqqx", 10, nil)
		if err != nil || len(hits) != 0 {
			b.Fatal(err, len(hits))
		}
	}
}

// TestSameIDAcrossOrganizations: ids are per-organization. Two
// organizations hold records with the same id side by side; each
// reads/patches/deletes only its own, and a scoped reset of one
// leaves the other's same-id record in place. This is the fix for
// the old globally-unique id 409 existence oracle.
func TestSameIDAcrossOrganizations(t *testing.T) {
	Reset(DefaultOrganizationID)
	Reset(SecondOrganizationID)
	defer Reset(DefaultOrganizationID)
	defer Reset(SecondOrganizationID)

	if !Put(DefaultOrganizationID, "products", "shared_1", map[string]any{"name": "Demo"}) {
		t.Fatal("demo put shared id")
	}
	if !Put(SecondOrganizationID, "products", "shared_1", map[string]any{"name": "Globex"}) {
		t.Fatal("globex put shared id")
	}
	if rec, ok := Get(DefaultOrganizationID, "products", "shared_1"); !ok || rec.(map[string]any)["name"] != "Demo" {
		t.Fatalf("demo shared_1=%v ok=%v", rec, ok)
	}
	if rec, ok := Get(SecondOrganizationID, "products", "shared_1"); !ok || rec.(map[string]any)["name"] != "Globex" {
		t.Fatalf("globex shared_1=%v ok=%v", rec, ok)
	}
	if _, ok := Patch(DefaultOrganizationID, "products", "shared_1", map[string]any{"name": "Demo v2"}); !ok {
		t.Fatal("demo patch shared id")
	}
	if rec, _ := Get(SecondOrganizationID, "products", "shared_1"); rec.(map[string]any)["name"] != "Globex" {
		t.Fatalf("globex patched cross-tenant: %v", rec)
	}
	// Scoped reset removes only the resetting org's copy.
	Reset(DefaultOrganizationID)
	if _, ok := Get(DefaultOrganizationID, "products", "shared_1"); ok {
		t.Fatal("demo shared_1 survived demo reset")
	}
	if rec, ok := Get(SecondOrganizationID, "products", "shared_1"); !ok || rec.(map[string]any)["name"] != "Globex" {
		t.Fatalf("globex shared_1 after demo reset=%v ok=%v", rec, ok)
	}
	if !Delete(SecondOrganizationID, "products", "shared_1") {
		t.Fatal("globex delete shared id")
	}
}
