// Package store holds the demo state. Records live per collection
// (see query.go for the per-resource query API); the envelope only
// carries session/preferences/notifications plus the in-memory copy
// of the collections. With DATABASE_URL set it persists to
// Postgres (Prisma Postgres) via the shared pool in internal/db:
// records in the records table (authoritative for collections,
// queried in SQL), the rest in the app_state document. Without it,
// an in-memory seed is used (local fallback).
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
	"math"
	"os"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"filament-ui-react-demo/internal/db"
	"filament-ui-react-demo/internal/tenant"
)

//go:embed seed.json
var seedJSON []byte

type Envelope map[string]any

// persistDebounce bounds how long writes coalesce before flushing.
// The window starts at the first dirty write and is not extended, so
// continuous writes still flush at least this often.
var persistDebounce = 250 * time.Millisecond // var so tests can widen the window

// DefaultOrganizationID / SecondOrganizationID re-export the
// tenant ids for callers of this package.
const (
	DefaultOrganizationID = tenant.DefaultID
	SecondOrganizationID  = tenant.SecondID
)

// recordKey identifies one record. Ids are unique per
// organization, not globally: the records primary key is
// (organization_id, collection, id), so two organizations may
// each own a record with the same id. That removes the old
// existence oracle — creating a record whose id another
// organization uses now succeeds in the caller's organization
// (201, exactly like a fresh id) instead of answering 409.
// Every read and write predicates on the caller's organization,
// so a record of another organization is indistinguishable from a
// missing one.
type recordKey struct {
	collection     string
	organizationID string
	id             string
}

func keyOf(collection string, rec map[string]any) recordKey {
	id, _ := rec["id"].(string)
	return recordKey{collection, tenant.Of(collection, rec), id}
}

// mapKey is the in-memory entities map key for one record:
// "<len(organization)>:<organization>:<id>". The envelope's
// per-collection maps are keyed by it (never by the bare id, which
// two organizations may share); the record's own "id" field stays
// the plain id every API response carries. The length prefix makes
// the encoding unambiguous for arbitrary client-supplied ids, and
// it stays plain JSON text — the envelope persists into the
// app_state jsonb document, which cannot hold NUL bytes.
func mapKey(org, id string) string {
	org = tenant.Normalize(org)
	return strconv.Itoa(len(org)) + ":" + org + ":" + id
}

// recID is a record's plain id (its map key may be composite).
func recID(rec map[string]any) string {
	id, _ := rec["id"].(string)
	return id
}

// keyFromMapKey recovers a recordKey from a composite map key
// (for the non-record values diffRecords can meet in a hand-built
// envelope; a bare legacy key belongs to the default organization).
func keyFromMapKey(coll, key string) recordKey {
	if n, rest, ok := strings.Cut(key, ":"); ok {
		if length, err := strconv.Atoi(n); err == nil &&
			length >= 0 && length < len(rest) && rest[length] == ':' {
			return recordKey{coll, tenant.Normalize(rest[:length]), rest[length+1:]}
		}
	}
	return recordKey{coll, tenant.DefaultID, key}
}

// lookupLocked finds org's record id in a collection map. A record
// found under the composite key belongs to org by construction;
// the recordOrg check keeps legacy/hand-built maps honest.
func lookupLocked(coll string, recs map[string]any, org, id string) (map[string]any, bool) {
	rec, ok := recs[mapKey(org, id)].(map[string]any)
	if !ok || recordOrg(coll, rec) != tenant.Normalize(org) {
		return nil, false
	}
	return rec, true
}

// normalizeEnvelope stamps organizationId on every record and
// notification that lacks one (legacy data belongs to the default
// organization; a teams record is its own organization).
func normalizeEnvelope(e Envelope) Envelope {
	if e == nil {
		return e
	}
	if ents, ok := e["entities"].(map[string]any); ok {
		for coll, raw := range ents {
			if recs, ok := raw.(map[string]any); ok {
				// Rekey by (organization, id): seed/app_state
				// documents key records by bare id, but the live
				// map must hold same-id records of several
				// organizations side by side. Idempotent — a
				// record already under its composite key lands
				// on the same key.
				rekeyed := make(map[string]any, len(recs))
				for key, r := range recs {
					if rec, ok := r.(map[string]any); ok {
						if _, has := rec["id"]; !has {
							rec["id"] = key
						}
						rec[tenant.Field] = tenant.Of(coll, rec)
						rekeyed[mapKey(recordOrg(coll, rec), recID(rec))] = rec
					} else {
						rekeyed[key] = r
					}
				}
				ents[coll] = rekeyed
			}
		}
	}
	if notes, ok := e["databaseNotifications"].(map[string]any); ok {
		for _, r := range notes {
			if rec, ok := r.(map[string]any); ok {
				rec[tenant.Field] = tenant.Of("", rec)
			}
		}
	}
	return e
}

func recordOrg(collection string, rec map[string]any) string {
	return tenant.Of(collection, rec)
}

// persistSnapshot is one coalesced flush: the app_state document
// (when stateDirty), the record-level changes, or a full records
// rebuild (seed/reset) followed by any later record changes.
type persistSnapshot struct {
	stateRaw    []byte
	upserts     map[recordKey][]byte
	deletes     map[recordKey]bool
	fullSync    bool
	fullSyncOrg string // "" = every organization (first seed)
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
	pendingFullOrg string
	pendingFullAll bool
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
			_, _ = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS records (collection text NOT NULL, id text NOT NULL, organization_id text NOT NULL DEFAULT 'team_1', data jsonb NOT NULL, PRIMARY KEY (organization_id, collection, id))`)
			// Converge a pre-tenant database (migration 0004 does
			// the same for Prisma-managed installs): add the
			// tenant column, backfill it from the record JSON
			// (legacy rows belong to the default organization, a
			// teams row to itself), and index the scoped access
			// pattern every query now uses.
			_, _ = pool.Exec(ctx, `ALTER TABLE records ADD COLUMN IF NOT EXISTS organization_id text NOT NULL DEFAULT 'team_1'`)
			_, _ = pool.Exec(ctx, `UPDATE records SET organization_id = COALESCE(NULLIF(data->>'organizationId',''), CASE WHEN collection='teams' THEN id ELSE 'team_1' END) WHERE organization_id IS DISTINCT FROM COALESCE(NULLIF(data->>'organizationId',''), CASE WHEN collection='teams' THEN id ELSE 'team_1' END)`)
			// Per-tenant ids (migration 0005): widen a legacy
			// (collection, id) primary key to
			// (organization_id, collection, id) so same-id
			// records of different organizations coexist.
			// Idempotent: only fires while the PK lacks the
			// tenant column.
			_, _ = pool.Exec(ctx, `DO $$ BEGIN
				IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'records'::regclass AND contype = 'p'
					AND NOT ('organization_id' = ANY (SELECT attname FROM pg_attribute WHERE attrelid = 'records'::regclass AND attnum = ANY (conkey)))) THEN
					ALTER TABLE records DROP CONSTRAINT records_pkey;
					ALTER TABLE records ADD PRIMARY KEY (organization_id, collection, id);
				END IF;
			END $$`)
			_, _ = pool.Exec(ctx, `CREATE INDEX IF NOT EXISTS records_org_collection_idx ON records (organization_id, collection, id)`)
			_, _ = pool.Exec(ctx, `CREATE INDEX IF NOT EXISTS records_org_collection_status_idx ON records (organization_id, collection, ((data ->> 'status')))`)
			var raw []byte
			err := pool.QueryRow(ctx, `SELECT data FROM app_state WHERE id=1`).Scan(&raw)
			if err == nil {
				var e Envelope
				if json.Unmarshal(raw, &e) == nil && e != nil {
					state = e
					// The records table is authoritative for
					// collections (record writes no longer
					// rewrite app_state), so overlay it on the
					// envelope. An empty records table means a
					// legacy database: rebuild the mirror from
					// the envelope instead.
					if rows, rerr := loadRecords(ctx); rerr == nil && len(rows) > 0 {
						mergeRecords(state, rows)
						normalizeEnvelope(state)
					} else {
						cancel()
						scheduleFullSync("")
						Flush()
						return
					}
					cancel()
					return
				}
			}
			cancel()
		}
		state = seed()
		if persistEnabled {
			// First boot against an empty database: persist the
			// seed synchronously so it is durable before serving.
			scheduleFullSync("")
			Flush()
		}
	})
}

func seed() Envelope {
	var e Envelope
	_ = json.Unmarshal(seedJSON, &e)
	return normalizeEnvelope(rebaseSeedDates(e, time.Now().UTC()))
}

// rebaseSeedDates shifts every seeded date/datetime by the gap
// between the seed file's seededAt anchor and now, so a fresh
// seed/reset always looks current (flagged orders days old, not
// months; dashboards bucket into the last 12 months) instead of
// freezing at the calendar date seed.json was generated. Relative
// offsets — ages, tenures, future-dated drafts — are preserved.
// Only ISO date (YYYY-MM-DD) and datetime strings shift; ids,
// slugs and free text never match those shapes.
func rebaseSeedDates(e Envelope, now time.Time) Envelope {
	anchorRaw, _ := e["seededAt"].(string)
	anchor, err := time.Parse(time.RFC3339, anchorRaw)
	if err != nil {
		return e
	}
	shift := now.Sub(anchor)
	if shift > -time.Hour && shift < time.Hour {
		return e
	}
	var walk func(v any) any
	walk = func(v any) any {
		switch value := v.(type) {
		case map[string]any:
			for key, item := range value {
				value[key] = walk(item)
			}
			return value
		case []any:
			for i, item := range value {
				value[i] = walk(item)
			}
			return value
		case string:
			if parsed, err := time.Parse("2006-01-02T15:04:05.000Z", value); err == nil {
				return parsed.Add(shift).UTC().Format("2006-01-02T15:04:05.000Z")
			}
			if parsed, err := time.Parse("2006-01-02", value); err == nil {
				return parsed.Add(shift).UTC().Format("2006-01-02")
			}
			return value
		default:
			return v
		}
	}
	walk(map[string]any(e))
	e["seededAt"] = now.Format("2006-01-02T15:04:05.000Z")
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
func scheduleLocked(stateDirty bool, upserts map[recordKey][]byte, deletes map[recordKey]bool, fullSyncOrg string, fullSyncAll bool) {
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
	if fullSyncAll {
		pendingFull = true
		pendingFullAll = true
	} else if fullSyncOrg != "" {
		if pendingFull && !pendingFullAll && pendingFullOrg != fullSyncOrg {
			pendingFullAll = true // two scoped resets coalesce to all
		}
		pendingFull = true
		pendingFullOrg = fullSyncOrg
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

// scheduleFullSync schedules a full records rebuild: every
// organization on first seed, or only org's rows for a scoped reset.
func scheduleFullSync(org string) {
	if org == "" {
		scheduleLocked(true, nil, nil, "", true)
	} else {
		scheduleLocked(true, nil, nil, org, false)
	}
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
		if pendingFull && !pendingFullAll {
			snap.fullSyncOrg = pendingFullOrg
		}
		stateDirty := pendingState
		pendingUpserts = map[recordKey][]byte{}
		pendingDeletes = map[recordKey]bool{}
		pendingFull = false
		pendingFullOrg = ""
		pendingFullAll = false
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
				snap.fullRecords = marshalAllRecords(state, snap.fullSyncOrg)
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

func marshalAllRecords(e Envelope, org string) map[recordKey][]byte {
	out := map[recordKey][]byte{}
	ents, _ := e["entities"].(map[string]any)
	for coll, recs := range ents {
		m, _ := recs.(map[string]any)
		for _, raw := range m {
			rec, _ := raw.(map[string]any)
			if rec == nil || (org != "" && recordOrg(coll, rec) != org) {
				continue
			}
			b, _ := json.Marshal(rec)
			out[keyOf(coll, rec)] = b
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
		if snap.fullSyncOrg != "" {
			batch.Queue(`DELETE FROM records WHERE organization_id=$1`, snap.fullSyncOrg)
		} else {
			batch.Queue(`DELETE FROM records`)
		}
		for k, b := range snap.fullRecords {
			batch.Queue(
				`INSERT INTO records (collection, id, organization_id, data) VALUES ($1,$2,$3,$4) ON CONFLICT (organization_id,collection,id) DO UPDATE SET data=EXCLUDED.data`,
				k.collection, k.id, k.organizationID, b)
		}
	}
	for k, b := range snap.upserts {
		batch.Queue(
			`INSERT INTO records (collection, id, organization_id, data) VALUES ($1,$2,$3,$4) ON CONFLICT (organization_id,collection,id) DO UPDATE SET data=EXCLUDED.data`,
			k.collection, k.id, k.organizationID, b)
	}
	for k := range snap.deletes {
		batch.Queue(`DELETE FROM records WHERE collection=$1 AND id=$2 AND organization_id=$3`,
			k.collection, k.id, k.organizationID)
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
	normalizeEnvelope(e)
	mu.Lock()
	upserts, deletes := diffRecords(state, e)
	state = e
	scheduleLocked(true, upserts, deletes, "", false)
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
		for id, raw := range newRecs {
			rec, _ := raw.(map[string]any)
			if prev, ok := oldRecs[id]; ok && reflect.DeepEqual(prev, raw) {
				continue
			}
			b, _ := json.Marshal(raw)
			if rec != nil {
				upserts[keyOf(coll, rec)] = b
			} else {
				upserts[keyFromMapKey(coll, id)] = b
			}
		}
		for id, raw := range oldRecs {
			if _, ok := newRecs[id]; !ok {
				if rec, ok := raw.(map[string]any); ok {
					deletes[keyOf(coll, rec)] = true
				} else {
					deletes[keyFromMapKey(coll, id)] = true
				}
			}
		}
	}
	for coll, recs := range oldEnts {
		if _, ok := newEnts[coll]; ok {
			continue
		}
		oldRecs, _ := recs.(map[string]any)
		for id, raw := range oldRecs {
			if rec, ok := raw.(map[string]any); ok {
				deletes[keyOf(coll, rec)] = true
			} else {
				deletes[keyFromMapKey(coll, id)] = true
			}
		}
	}
	return upserts, deletes
}

// Reset reseeds only org's records and notifications, preserving
// every other organization's current data, and flushes
// synchronously so the reseed is durable before it returns.
func Reset(org string) Envelope {
	org = tenant.Normalize(org)
	ensureLoaded()
	mu.Lock()
	fresh := seed()
	if state == nil {
		state = fresh
	} else {
		ents := entitiesLocked()
		if ents == nil {
			ents = map[string]any{}
			state["entities"] = ents
		}
		freshEnts, _ := fresh["entities"].(map[string]any)
		for coll, raw := range ents {
			recs, _ := raw.(map[string]any)
			for id, r := range recs {
				if rec, ok := r.(map[string]any); ok && recordOrg(coll, rec) == org {
					delete(recs, id)
				}
			}
			_ = coll
		}
		for coll, raw := range freshEnts {
			recs, ok := ents[coll].(map[string]any)
			if !ok {
				recs = map[string]any{}
				ents[coll] = recs
			}
			freshRecs, _ := raw.(map[string]any)
			for key, r := range freshRecs {
				// key is the composite (organization, id) map
				// key seed() normalized to.
				if rec, ok := r.(map[string]any); ok && recordOrg(coll, rec) == org {
					recs[key] = rec
				}
			}
		}
		notes, _ := state["databaseNotifications"].(map[string]any)
		if notes == nil {
			notes = map[string]any{}
			state["databaseNotifications"] = notes
		}
		for id, r := range notes {
			if rec, ok := r.(map[string]any); ok && recordOrg("", rec) == org {
				delete(notes, id)
			}
		}
		freshNotes, _ := fresh["databaseNotifications"].(map[string]any)
		for id, r := range freshNotes {
			if rec, ok := r.(map[string]any); ok && recordOrg("", rec) == org {
				notes[id] = rec
			}
		}
	}
	scheduleFullSync(org)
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
func List(org, coll, q string) ([]any, bool) {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	return listLocked(tenant.Normalize(org), coll, q)
}

func listLocked(org, coll, q string) ([]any, bool) {
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return nil, false
	}
	type entry struct {
		id  string
		rec any
	}
	needle := newSearchNeedle(q)
	entries := make([]entry, 0, len(recs))
	for _, raw := range recs {
		rec, _ := raw.(map[string]any)
		if rec == nil || recordOrg(coll, rec) != org {
			continue
		}
		if q != "" && !recordMatchesNeedle(rec, needle) {
			continue
		}
		entries = append(entries, entry{recID(rec), rec})
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].id < entries[j].id })
	out := make([]any, len(entries))
	for i, e := range entries {
		out[i] = e.rec
	}
	return out, true
}

// searchNeedle is a query prepared once for a whole scan: the
// lowercased form, whether it is ASCII, and which scalar spellings
// it could possibly match. Preparing it once (instead of folding
// the query again for every field of every record) and matching
// numbers/booleans/null without json.Marshal is what keeps global
// search allocation-light; semantics are exactly recordMatches'
// original field-content match.
type searchNeedle struct {
	raw   string
	lower string // strings.ToLower(raw); == raw when already lower
	ascii bool
	// couldNumber: every byte can appear in a JSON number spelling
	// ([0-9.eE+-]), so formatting a float to test it is worthwhile.
	couldNumber bool
	matchTrue   bool // needle is a substring of "true", folded
	matchFalse  bool
	matchNull   bool
}

func newSearchNeedle(q string) searchNeedle {
	n := searchNeedle{raw: q, lower: q, ascii: isASCII(q), couldNumber: q != ""}
	hasUpper := false
	for i := 0; i < len(q); i++ {
		c := q[i]
		if 'A' <= c && c <= 'Z' {
			hasUpper = true
		}
		if !(('0' <= c && c <= '9') || c == '.' || c == 'e' || c == 'E' ||
			c == '+' || c == '-') {
			n.couldNumber = false
		}
	}
	if hasUpper || !n.ascii {
		n.lower = strings.ToLower(q)
	}
	n.matchTrue = containsFold("true", q)
	n.matchFalse = containsFold("false", q)
	n.matchNull = containsFold("null", q)
	return n
}

// contains reports whether s contains the needle, case-insensitively,
// with exactly containsFold's semantics: ASCII needles fold A-Z only
// (a Kelvin sign does not match "k"), other needles fold Unicode.
func (n searchNeedle) contains(s string) bool {
	if n.raw == "" {
		return true
	}
	if len(n.raw) > len(s) && n.ascii {
		// An ASCII needle longer than s cannot be a substring of it,
		// whatever the folding. (Non-ASCII folding can change byte
		// lengths, so that path keeps the general check below.)
		return false
	}
	if n.ascii {
		// One candidate scan; a strings.Contains fast path first
		// would scan every non-matching field twice.
		return containsASCIIFoldLower(s, n.lower)
	}
	// Exact lowercase form first: it avoids allocating a lowercased
	// copy of s when the needle is already there verbatim.
	if strings.Contains(s, n.lower) {
		return true
	}
	return strings.Contains(strings.ToLower(s), n.lower)
}

// containsBytes is contains for a short ASCII byte spelling (a JSON
// number); the needle is known ASCII there (couldNumber), and the
// spelling is already lowercase except a possible exponent 'e'.
func (n searchNeedle) containsBytes(b []byte) bool {
	if len(n.lower) > len(b) {
		return false
	}
	for i := 0; i+len(n.lower) <= len(b); i++ {
		match := true
		for j := 0; j < len(n.lower); j++ {
			if lowerASCII(b[i+j]) != n.lower[j] {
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

// recordMatches reports whether any field of rec contains q,
// case-insensitively: map keys, string values, and scalar values
// (numbers/booleans/null in their JSON spelling), recursing into
// nested maps and slices. It replaces the old marshal-the-whole-
// record-and-substring-search, so a query spanning JSON punctuation
// no longer matches — field content is what search means here.
func recordMatches(v any, q string) bool {
	return recordMatchesNeedle(v, newSearchNeedle(q))
}

func recordMatchesNeedle(v any, n searchNeedle) bool {
	switch t := v.(type) {
	case string:
		return n.contains(t)
	case map[string]any:
		for k, val := range t {
			if n.contains(k) || recordMatchesNeedle(val, n) {
				return true
			}
		}
		return false
	case []any:
		for _, val := range t {
			if recordMatchesNeedle(val, n) {
				return true
			}
		}
		return false
	case nil:
		return n.matchNull
	case bool:
		if t {
			return n.matchTrue
		}
		return n.matchFalse
	case float64:
		if !n.couldNumber || math.IsNaN(t) || math.IsInf(t, 0) {
			return false
		}
		var buf [32]byte
		return n.containsBytes(appendJSONFloat(buf[:0], t))
	default:
		// Other Go types (records are JSON-shaped, so this is only
		// programmatic callers): JSON spelling, as before.
		b, err := json.Marshal(t)
		return err == nil && n.contains(string(b))
	}
}

// appendJSONFloat appends f in encoding/json's spelling (the form
// json.Marshal produces and search has always matched against),
// without allocating. f must be finite.
func appendJSONFloat(dst []byte, f float64) []byte {
	abs := math.Abs(f)
	format := byte('f')
	if abs != 0 && (abs < 1e-6 || abs >= 1e21) {
		format = 'e'
	}
	dst = strconv.AppendFloat(dst, f, format, -1, 64)
	if format == 'e' {
		// encoding/json cleans e-09 up to e-9.
		if i := len(dst) - 4; i >= 0 && dst[i] == 'e' && dst[i+2] == '0' {
			dst = append(dst[:i+2], dst[i+3:]...)
		}
	}
	return dst
}

// containsFold is strings.Contains with case folding. ASCII queries
// (the common case) scan without allocating a lowercased copy of
// every field; anything else falls back to Unicode lowercasing.
func containsFold(s, q string) bool {
	if q == "" {
		return true
	}
	if isASCII(q) {
		if len(q) > len(s) {
			return false
		}
		if strings.Contains(s, q) {
			return true
		}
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

// containsASCIIFoldLower is containsASCIIFold with the needle
// already lowercased: only first-byte candidates (either case,
// found with memchr-backed IndexByte) pay for a full comparison.
func containsASCIIFoldLower(s, lower string) bool {
	if len(lower) > len(s) {
		return false
	}
	first := lower[0]
	upper := first
	if 'a' <= first && first <= 'z' {
		upper = first - ('a' - 'A')
	}
	for i := 0; i+len(lower) <= len(s); {
		next := -1
		if j := strings.IndexByte(s[i:], first); j >= 0 {
			next = i + j
		}
		if upper != first {
			if j := strings.IndexByte(s[i:], upper); j >= 0 && (next < 0 || i+j < next) {
				next = i + j
			}
		}
		if next < 0 || next+len(lower) > len(s) {
			return false
		}
		match := true
		for j := 1; j < len(lower); j++ {
			if lowerASCII(s[next+j]) != lower[j] {
				match = false
				break
			}
		}
		if match {
			return true
		}
		i = next + 1
	}
	return false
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

// idSelection keeps the smallest limit ids offered to it, in sorted
// order, reusing its buffer across collections. Global search used
// to collect and sort every match in every collection, then throw
// all but limit away; the result is identical (the smallest limit
// matching ids, sorted) with neither the sort nor the slices.
type idSelection struct {
	ids   []string
	limit int
}

func (s *idSelection) reset(limit int) {
	s.ids = s.ids[:0]
	s.limit = limit
}

func (s *idSelection) offer(id string) {
	if s.limit < 1 {
		return
	}
	if len(s.ids) == s.limit && id >= s.ids[len(s.ids)-1] {
		return // not among the smallest limit
	}
	pos := sort.SearchStrings(s.ids, id)
	s.ids = append(s.ids, "")
	copy(s.ids[pos+1:], s.ids[pos:])
	s.ids[pos] = id
	if len(s.ids) > s.limit {
		s.ids = s.ids[:s.limit]
	}
}

// Get one record of org. Another organization's record is
// reported missing, exactly like an unknown id.
func Get(org, coll, id string) (any, bool) {
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return nil, false
	}
	rec, ok := lookupLocked(coll, recs, org, id)
	if !ok {
		return nil, false
	}
	return rec, true
}

// Put creates or replaces a record of org, persisting only that
// record. The organization is forced to the caller's: a body
// naming another organization cannot move or plant a record
// there. An id another organization also uses is no conflict —
// ids are per-organization, so the caller's record coexists with
// theirs and neither overwrites the other. It returns false only
// for an unknown collection.
func Put(org, coll, id string, rec map[string]any) bool {
	org = tenant.Normalize(org)
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return false
	}
	rec["id"] = id
	rec[tenant.Field] = org
	recs[mapKey(org, id)] = rec
	b, _ := json.Marshal(rec)
	scheduleLocked(false,
		map[recordKey][]byte{{coll, org, id}: b}, nil, "", false)
	return true
}

// Delete removes a record of org, persisting only that deletion.
// Another organization's record is reported missing.
func Delete(org, coll, id string) bool {
	org = tenant.Normalize(org)
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	recs, ok := entitiesLocked()[coll].(map[string]any)
	if !ok {
		return false
	}
	if _, ok := lookupLocked(coll, recs, org, id); !ok {
		return false
	}
	delete(recs, mapKey(org, id))
	scheduleLocked(false, nil,
		map[recordKey]bool{{coll, org, id}: true}, "", false)
	return true
}

// Search matches q across collections, scoped to at most limit
// records per collection (default 10, max 50). An empty q matches
// nothing: global search is a lookup, not a dump.
func Search(org, q string, limit int) map[string][]any {
	org = tenant.Normalize(org)
	out := map[string][]any{}
	if strings.TrimSpace(q) == "" {
		return out
	}
	if limit < 1 {
		limit = 10
	}
	if limit > 50 {
		limit = 50
	}
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	needle := newSearchNeedle(q)
	var sel idSelection
	for coll, raw := range entitiesLocked() {
		recs, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		sel.reset(limit)
		for _, raw := range recs {
			rec, _ := raw.(map[string]any)
			if rec != nil && recordOrg(coll, rec) == org && recordMatchesNeedle(rec, needle) {
				sel.offer(recID(rec))
			}
		}
		if len(sel.ids) == 0 {
			continue
		}
		matched := make([]any, len(sel.ids))
		for i, id := range sel.ids {
			matched[i] = recs[mapKey(org, id)]
		}
		out[coll] = matched
	}
	return out
}

// Notifications returns one user's database notifications, newest
// first. Notifications are personal: scoping is organization AND
// user, so a colleague in the same tenant never receives (or can
// probe) another user's bell items. An empty userID matches
// nothing. unread keeps only those with no readAt; limit caps the
// result (default 50, max 100).
func Notifications(org, userID string, unread bool, limit int) []any {
	org = tenant.Normalize(org)
	if limit < 1 {
		limit = 50
	}
	if limit > 100 {
		limit = 100
	}
	ensureLoaded()
	mu.RLock()
	defer mu.RUnlock()
	m, _ := state["databaseNotifications"].(map[string]any)
	out := make([]any, 0, len(m))
	for _, v := range m {
		rec, _ := v.(map[string]any)
		if rec == nil || recordOrg("", rec) != org ||
			userID == "" || rec["userId"] != userID {
			continue
		}
		if unread {
			if readAt, _ := rec["readAt"].(string); readAt != "" {
				continue
			}
		}
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool {
		a, _ := out[i].(map[string]any)
		b, _ := out[j].(map[string]any)
		ca, _ := a["createdAt"].(string)
		cb, _ := b["createdAt"].(string)
		if ca != cb {
			return ca > cb
		}
		ia, _ := a["id"].(string)
		ib, _ := b["id"].(string)
		return ia < ib
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

// loadRecords reads the whole records mirror at boot.
func loadRecords(ctx context.Context) (map[recordKey]any, error) {
	rows, err := pool.Query(ctx, `SELECT collection, organization_id, id, data FROM records`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[recordKey]any{}
	for rows.Next() {
		var coll, org, id string
		var raw []byte
		if err := rows.Scan(&coll, &org, &id, &raw); err != nil {
			return nil, err
		}
		var rec any
		if err := json.Unmarshal(raw, &rec); err != nil {
			return nil, err
		}
		if m, ok := rec.(map[string]any); ok {
			m[tenant.Field] = tenant.Normalize(org) // column is authoritative
		}
		out[recordKey{coll, tenant.Normalize(org), id}] = rec
	}
	return out, rows.Err()
}

// mergeRecords replaces the envelope's collections with the records
// table contents. Collections known to the envelope but absent
// from records become empty (they were emptied, not lost); records
// for collections the envelope does not know are kept.
func mergeRecords(e Envelope, rows map[recordKey]any) {
	ents := map[string]any{}
	if old, ok := e["entities"].(map[string]any); ok {
		for coll := range old {
			ents[coll] = map[string]any{}
		}
	}
	for k, rec := range rows {
		m, ok := ents[k.collection].(map[string]any)
		if !ok {
			m = map[string]any{}
			ents[k.collection] = m
		}
		m[mapKey(k.organizationID, k.id)] = rec
	}
	e["entities"] = ents
}

// notificationFor returns the notification id when it belongs to
// org+user; another user's (or tenant's) id is indistinguishable
// from a missing one. Caller holds mu.
func notificationFor(org, userID, id string) (map[string]any, map[string]any, bool) {
	m, _ := state["databaseNotifications"].(map[string]any)
	rec, ok := m[id].(map[string]any)
	if !ok || recordOrg("", rec) != tenant.Normalize(org) ||
		userID == "" || rec["userId"] != userID {
		return nil, nil, false
	}
	return m, rec, true
}

// MarkNotificationRead stamps readAt with the actual read time
// (it was a hard-coded seed timestamp, so "read just now" sorted
// and displayed as months old). Notifications live only in the
// app_state document, so no record mirror write is scheduled.
func MarkNotificationRead(org, userID, id string) bool {
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	_, rec, ok := notificationFor(org, userID, id)
	if !ok {
		return false
	}
	now := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	rec["readAt"] = now
	rec["updatedAt"] = now
	scheduleLocked(true, nil, nil, "", false)
	return true
}

// DeleteNotification removes one of the user's notifications, so
// dismissing a bell item survives the next server reload instead
// of resurrecting from the app_state document.
func DeleteNotification(org, userID, id string) bool {
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	m, _, ok := notificationFor(org, userID, id)
	if !ok {
		return false
	}
	delete(m, id)
	scheduleLocked(true, nil, nil, "", false)
	return true
}

// MarkAllNotificationsRead stamps every unread notification of
// the user read in one pass (the bell's "mark all" action).
// Returns how many changed.
func MarkAllNotificationsRead(org, userID string) int {
	if userID == "" {
		return 0
	}
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	m, _ := state["databaseNotifications"].(map[string]any)
	now := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	changed := 0
	for _, v := range m {
		rec, ok := v.(map[string]any)
		if !ok || recordOrg("", rec) != tenant.Normalize(org) ||
			rec["userId"] != userID {
			continue
		}
		if readAt, _ := rec["readAt"].(string); readAt == "" {
			rec["readAt"] = now
			rec["updatedAt"] = now
			changed++
		}
	}
	if changed > 0 {
		scheduleLocked(true, nil, nil, "", false)
	}
	return changed
}

// DeleteAllNotifications clears the user's bell items server-side
// (the "clear all" action). Returns how many were removed.
func DeleteAllNotifications(org, userID string) int {
	if userID == "" {
		return 0
	}
	ensureLoaded()
	mu.Lock()
	defer mu.Unlock()
	m, _ := state["databaseNotifications"].(map[string]any)
	removed := 0
	for id, v := range m {
		rec, ok := v.(map[string]any)
		if !ok || recordOrg("", rec) != tenant.Normalize(org) ||
			rec["userId"] != userID {
			continue
		}
		delete(m, id)
		removed++
	}
	if removed > 0 {
		scheduleLocked(true, nil, nil, "", false)
	}
	return removed
}

// Backend reports which persistence is active.
func Backend() string {
	ensureLoaded()
	if pool != nil {
		return "postgres"
	}
	return "memory-seed"
}
