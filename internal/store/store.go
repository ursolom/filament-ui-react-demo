// Package store holds the demo state envelope. With DATABASE_URL set
// it persists to Postgres (Prisma Postgres) via the shared pool in
// internal/db, in app_state/records; without it, an in-memory seed
// is used (local fallback).
//
// Persistence is write-behind: mutations update the in-memory
// envelope under a RWMutex and record only what changed (the single
// record upserted/deleted, or the diff for a whole-envelope Save) in
// a pending set. A timer flushes the coalesced set to Postgres
// after a short window, so a burst of writes costs one batched
// round trip instead of re-mirroring every record on every write.
// Reset (and the initial seed) flush synchronously. The trade-off
// is a sub-second durability window: a crash inside it loses the
// last writes, which is acceptable for demo state whose client also
// keeps a LocalStorage copy.
package store

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"filament-ui-react-demo/internal/db"
)

//go:embed seed.json
var seedJSON []byte

type Envelope map[string]any

// persistDebounce bounds how long writes coalesce before flushing.
// The window starts at the first dirty write and is not extended, so
// continuous writes still flush at least this often.
var persistDebounce = 250 * time.Millisecond // var so tests can widen the window

type recordKey struct {
	collection string
	id         string
}

// persistSnapshot is one coalesced flush: the app_state document
// (when stateDirty), the record-level changes, or a full records
// rebuild (seed/reset) followed by any later record changes.
type persistSnapshot struct {
	stateRaw    []byte
	upserts     map[recordKey][]byte
	deletes     map[recordKey]bool
	fullSync    bool
	fullRecords map[recordKey][]byte
}

func (s *persistSnapshot) empty() bool {
	return s.stateRaw == nil && !s.fullSync &&
		len(s.upserts) == 0 && len(s.deletes) == 0
}

var (
	mu    sync.RWMutex
	state Envelope
	pool  *pgxpool.Pool
	once  sync.Once

	// Pending persistence, guarded by pmu. Lock ordering: mu before
	// pmu; Flush never holds pmu while taking mu.
	pmu            sync.Mutex
	pendingState   bool
	pendingUpserts = map[recordKey][]byte{}
	pendingDeletes = map[recordKey]bool{}
	pendingFull    bool
	flushTimer     *time.Timer
	flushMu        sync.Mutex // serializes Flush executions

	// persistEnabled mirrors pool != nil; a variable so tests can
	// exercise the coalescing logic with a stub writer and no DB.
	persistEnabled bool
	writeSnapshot  = writeToDB
)

func ensureLoaded() {
	once.Do(func() {
		pool = db.Pool()
		persistEnabled = pool != nil
		if pool != nil {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			_, _ = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS app_state (id int PRIMARY KEY, data jsonb NOT NULL)`)
			_, _ = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS records (collection text NOT NULL, id text NOT NULL, data jsonb NOT NULL, PRIMARY KEY (collection, id))`)
			var raw []byte
			err := pool.QueryRow(ctx, `SELECT data FROM app_state WHERE id=1`).Scan(&raw)
			cancel()
			if err == nil {
				var e Envelope
				if json.Unmarshal(raw, &e) == nil && e != nil {
					state = e
					return
				}
			}
		}
		state = seed()
		if persistEnabled {
			// First boot against an empty database: persist the
			// seed synchronously so it is durable before serving.
			scheduleFullSync()
			Flush()
		}
	})
}

func seed() Envelope {
	var e Envelope
	_ = json.Unmarshal(seedJSON, &e)
	return e
}

// Load returns the current envelope, seeding on first use. The map
// is shared: callers must treat it as read-only (handlers only
// marshal it). Mutations go through Save/Put/Delete/Reset.
func Load() Envelope {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	return state
}

// scheduleLocked records pending changes and arms the flush timer.
// Callers may hold mu; pmu is taken briefly inside.
func scheduleLocked(stateDirty bool, upserts map[recordKey][]byte, deletes map[recordKey]bool, fullSync bool) {
	if !persistEnabled {
		return
	}
	pmu.Lock()
	defer pmu.Unlock()
	if stateDirty {
		pendingState = true
	}
	for k, v := range upserts {
		pendingUpserts[k] = v
		delete(pendingDeletes, k)
	}
	for k := range deletes {
		pendingDeletes[k] = true
		delete(pendingUpserts, k)
	}
	if fullSync {
		pendingFull = true
	}
	if flushTimer == nil {
		flushTimer = time.AfterFunc(persistDebounce, func() {
			pmu.Lock()
			flushTimer = nil
			pmu.Unlock()
			Flush()
		})
	}
}

func scheduleFullSync() {
	scheduleLocked(true, nil, nil, true)
}

// Flush writes all pending changes to Postgres now, draining writes
// that arrive while it runs. It is a no-op without a database.
// Reset calls it so a reseed is durable before it returns.
func Flush() {
	if !persistEnabled {
		return
	}
	flushMu.Lock()
	defer flushMu.Unlock()
	for {
		pmu.Lock()
		if flushTimer != nil {
			flushTimer.Stop()
			flushTimer = nil
		}
		snap := persistSnapshot{
			upserts:  pendingUpserts,
			deletes:  pendingDeletes,
			fullSync: pendingFull,
		}
		stateDirty := pendingState
		pendingUpserts = map[recordKey][]byte{}
		pendingDeletes = map[recordKey]bool{}
		pendingFull = false
		pendingState = false
		pmu.Unlock()

		if stateDirty || snap.fullSync {
			// Marshal under the read lock so the snapshot is a
			// consistent envelope; writers block only for the
			// marshal, not for the database round trip.
			mu.RLock()
			if stateDirty && state != nil {
				snap.stateRaw, _ = json.Marshal(state)
			}
			if snap.fullSync {
				snap.fullRecords = marshalAllRecords(state)
			}
			mu.RUnlock()
		}
		if snap.empty() {
			return
		}
		if err := writeSnapshot(&snap); err != nil {
			fmt.Fprintln(os.Stderr, "store: persist:", err)
			return
		}
	}
}

func marshalAllRecords(e Envelope) map[recordKey][]byte {
	out := map[recordKey][]byte{}
	ents, _ := e["entities"].(map[string]any)
	for coll, recs := range ents {
		m, _ := recs.(map[string]any)
		for id, rec := range m {
			b, _ := json.Marshal(rec)
			out[recordKey{coll, id}] = b
		}
	}
	return out
}

// writeToDB applies one snapshot as a single pgx batch (one round
// trip): app_state first, then the records mirror — a full rebuild
// when fullSync is set, otherwise only the changed records.
func writeToDB(snap *persistSnapshot) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	batch := &pgx.Batch{}
	if snap.stateRaw != nil {
		batch.Queue(
			`INSERT INTO app_state (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data`,
			snap.stateRaw)
	}
	if snap.fullSync {
		batch.Queue(`DELETE FROM records`)
		for k, b := range snap.fullRecords {
			batch.Queue(
				`INSERT INTO records (collection, id, data) VALUES ($1,$2,$3) ON CONFLICT (collection,id) DO UPDATE SET data=EXCLUDED.data`,
				k.collection, k.id, b)
		}
	}
	for k, b := range snap.upserts {
		batch.Queue(
			`INSERT INTO records (collection, id, data) VALUES ($1,$2,$3) ON CONFLICT (collection,id) DO UPDATE SET data=EXCLUDED.data`,
			k.collection, k.id, b)
	}
	for k := range snap.deletes {
		batch.Queue(`DELETE FROM records WHERE collection=$1 AND id=$2`,
			k.collection, k.id)
	}
	if batch.Len() == 0 {
		return nil
	}
	br := pool.SendBatch(ctx, batch)
	defer br.Close()
	for i := 0; i < batch.Len(); i++ {
		if _, err := br.Exec(); err != nil {
			return err
		}
	}
	return br.Close()
}

// Save replaces the envelope and schedules persistence of the diff:
// only records that were added, changed, or removed are mirrored,
// plus the coalesced app_state document.
func Save(e Envelope) {
	ensureLoaded()
	mu.Lock()
	upserts, deletes := diffRecords(state, e)
	state = e
	scheduleLocked(true, upserts, deletes, false)
	mu.Unlock()
}

// diffRecords compares the entities of two envelopes record by
// record. Unchanged records (the overwhelming majority on a client
// sync) produce no database writes.
func diffRecords(old, new Envelope) (map[recordKey][]byte, map[recordKey]bool) {
	upserts := map[recordKey][]byte{}
	deletes := map[recordKey]bool{}
	oldEnts, _ := old["entities"].(map[string]any)
	newEnts, _ := new["entities"].(map[string]any)
	for coll, recs := range newEnts {
		newRecs, _ := recs.(map[string]any)
		oldRecs, _ := oldEnts[coll].(map[string]any)
		for id, rec := range newRecs {
			if prev, ok := oldRecs[id]; ok && reflect.DeepEqual(prev, rec) {
				continue
			}
			b, _ := json.Marshal(rec)
			upserts[recordKey{coll, id}] = b
		}
		for id := range oldRecs {
			if _, ok := newRecs[id]; !ok {
				deletes[recordKey{coll, id}] = true
			}
		}
	}
	for coll, recs := range oldEnts {
		if _, ok := newEnts[coll]; ok {
			continue
		}
		oldRecs, _ := recs.(map[string]any)
		for id := range oldRecs {
			deletes[recordKey{coll, id}] = true
		}
	}
	return upserts, deletes
}

// Reset reseeds and flushes synchronously, so the reseed (including
// the full records rebuild) is durable before it returns and no
// earlier pending write can resurrect pre-reset records afterwards.
func Reset() Envelope {
	ensureLoaded()
	mu.Lock()
	state = seed()
	scheduleFullSync()
	current := state
	mu.Unlock()
	Flush()
	return current
}

// entitiesLocked returns the entities map; caller holds mu (read or
// write) and ensureLoaded has run.
func entitiesLocked() map[string]any {
	ents, _ := state["entities"].(map[string]any)
	return ents
}

// Collections lists collection names.
func Collections() []string {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	names := make([]string, 0, len(entitiesLocked()))
	for k := range entitiesLocked() {
		names = append(names, k)
	}
	sort.Strings(names)
	return names
}

// List returns records of a collection sorted by id, optionally
// filtered by q (case-insensitive field search, see recordMatches).
func List(coll, q string) ([]any, bool) {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	return listLocked(coll, q)
}

func listLocked(coll, q string) ([]any, bool) {
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return nil, false
	}
	type entry struct {
		id  string
		rec any
	}
	entries := make([]entry, 0, len(recs))
	for id, rec := range recs {
		if q != "" && !recordMatches(rec, q) {
			continue
		}
		entries = append(entries, entry{id, rec})
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].id < entries[j].id })
	out := make([]any, len(entries))
	for i, e := range entries {
		out[i] = e.rec
	}
	return out, true
}

// recordMatches reports whether any field of rec contains q,
// case-insensitively: map keys, string values, and scalar values
// (numbers/booleans/null in their JSON spelling), recursing into
// nested maps and slices. It replaces the old marshal-the-whole-
// record-and-substring-search, so a query spanning JSON punctuation
// no longer matches — field content is what search means here.
func recordMatches(v any, q string) bool {
	switch t := v.(type) {
	case string:
		return containsFold(t, q)
	case map[string]any:
		for k, val := range t {
			if containsFold(k, q) || recordMatches(val, q) {
				return true
			}
		}
		return false
	case []any:
		for _, val := range t {
			if recordMatches(val, q) {
				return true
			}
		}
		return false
	case nil:
		return containsFold("null", q)
	default:
		// Numbers and booleans: JSON spelling, e.g. 42, 1.5, true.
		b, err := json.Marshal(t)
		return err == nil && containsFold(string(b), q)
	}
}

// containsFold is strings.Contains with case folding. ASCII queries
// (the common case) scan without allocating a lowercased copy of
// every field; anything else falls back to Unicode lowercasing.
func containsFold(s, q string) bool {
	if q == "" {
		return true
	}
	if isASCII(q) {
		return containsASCIIFold(s, q)
	}
	return strings.Contains(strings.ToLower(s), strings.ToLower(q))
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return false
		}
	}
	return true
}

func containsASCIIFold(s, q string) bool {
	if len(q) > len(s) {
		return false
	}
	for i := 0; i+len(q) <= len(s); i++ {
		match := true
		for j := 0; j < len(q); j++ {
			if lowerASCII(s[i+j]) != lowerASCII(q[j]) {
				match = false
				break
			}
		}
		if match {
			return true
		}
	}
	return false
}

func lowerASCII(c byte) byte {
	if 'A' <= c && c <= 'Z' {
		return c + ('a' - 'A')
	}
	return c
}

// Get one record.
func Get(coll, id string) (any, bool) {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return nil, false
	}
	rec, ok := recs[id]
	return rec, ok
}

// Put creates or replaces a record, persisting only that record
// (plus the coalesced app_state document).
func Put(coll, id string, rec map[string]any) bool {
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return false
	}
	rec["id"] = id
	recs[id] = rec
	b, _ := json.Marshal(rec)
	scheduleLocked(true,
		map[recordKey][]byte{{coll, id}: b}, nil, false)
	return true
}

// Delete removes a record, persisting only that deletion (plus the
// coalesced app_state document).
func Delete(coll, id string) bool {
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return false
	}
	if _, ok := recs[id]; !ok {
		return false
	}
	delete(recs, id)
	scheduleLocked(true, nil,
		map[recordKey]bool{{coll, id}: true}, false)
	return true
}

// Search across collections, at most 10 records per collection.
func Search(q string) map[string][]any {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	out := map[string][]any{}
	for coll := range entitiesLocked() {
		if recs, ok := listLocked(coll, q); ok && len(recs) > 0 {
			if len(recs) > 10 {
				recs = recs[:10]
			}
			out[coll] = recs
		}
	}
	return out
}

// Notifications returns database notifications.
func Notifications() []any {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	m, _ := state["databaseNotifications"].(map[string]any)
	out := make([]any, 0, len(m))
	for _, v := range m {
		out = append(out, v)
	}
	return out
}

// MarkNotificationRead sets readAt. Notifications live only in the
// app_state document, so no record mirror write is scheduled.
func MarkNotificationRead(id string) bool {
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	m, _ := state["databaseNotifications"].(map[string]any)
	rec, ok := m[id].(map[string]any)
	if !ok {
		return false
	}
	rec["readAt"] = "2026-01-15T12:00:00.000Z"
	scheduleLocked(true, nil, nil, false)
	return true
}

// Backend reports which persistence is active.
func Backend() string {
	ensureLoaded()
	if pool != nil {
		return "postgres"
	}
	return "memory-seed"
}
