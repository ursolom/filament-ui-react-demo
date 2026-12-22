# filament-ui-react-demo

The Filament Demo as a standalone Next.js app, consuming the
[`filament-ui-react`](https://github.com/ursolom/filament-ui-react) package
exactly as an external consumer would: every component, layout, state and
style import comes from `filament-ui-react` subpaths. Demo resources, pages,
widgets and seed data live here; library code lives in the package repo.

## Package dependency (interim)

The package is not on npm yet (first publish will be v1.0.0). Until then this
repo depends on a vendored tarball:

```json
"filament-ui-react": "file:./packages/filament-ui-react-0.1.0.tgz"
```

At v1 publish, switch that one line to `"filament-ui-react": "^1.0.0"` and
delete `packages/`. Refresh the tarball from the package repo with
`bun run build:package && npm pack` and copy the `.tgz` into `packages/`.

## Run

```bash
bun install
bun run dev        # needs Go 1.24+ on PATH for route.go handlers
```

Environment (see `.env.example`): `DATABASE_URL` (direct `postgres://`,
Prisma Postgres) and `AUTH_SECRET` live in Vercel env vars only. Without
`DATABASE_URL` the Go API falls back to the in-memory seed. Seed/migrate with
`bun run db:migrate && bun run db:seed`.

## Structure

- `app/(demo)/admin|app` — panel shells (3 dynamic functions total, Hobby-safe)
- `app/api/[[...path]]/route.go` — single Go catch-all API (`internal/`)
- `src/demo/` — resources, pages, widgets, auth, seed
- `prisma/` — schema, migrations, seed
- `scripts/vercel-build.sh` — installs Go toolchain on Vercel, then builds

## API

Per-resource REST, served by the Go handlers in `internal/`. There
is no whole-state dump: `GET`/`PUT /api/state` return **410 Gone**
pointing at the endpoints below (the old response was all 23
collections, ~461 KB of seed; a 10-record page is ~8 KB).

**One function ≠ one endpoint.** Vercel Hobby caps a deployment at
12 Serverless Functions, and twelve individual `route.go` files
plus the panel pages exceeded it. So the whole API is one catch-all
file, `app/api/[[...path]]/route.go` — one function — and
`internal/api.Dispatch` routes internally to every endpoint below.
Adding an endpoint adds a `Dispatch` case, never another function.

| Endpoint | Description |
|---|---|
| `GET /api/health` | `{ok, backend, collections}` |
| `GET /api/collections/{name}` | Paginated listing (below) |
| `POST /api/collections/{name}` | Create record → 201 |
| `GET /api/collections/{name}/{id}` | One record |
| `PATCH /api/collections/{name}/{id}` | Partial merge (`id` immutable) |
| `PUT /api/collections/{name}/{id}` | Replace record |
| `DELETE /api/collections/{name}/{id}` | Delete record |
| `GET /api/collections/{name}/{id}/relations/{relation}` | Related records, paginated |
| `GET /api/stats` | Record count per collection |
| `GET /api/stats/{name}?groupBy=field[&sum=field]` | Group counts (and sums) |
| `GET /api/search?q=&limit=` | Global search, ≤ `limit` (default 10, max 50) per collection |
| `GET /api/notifications?unread=1&limit=` | Newest first; `POST /api/notifications/{id}/read` marks read |
| `POST /api/state/reset` | Reseed → `{ok:true}` |
| `POST /api/auth/login` · `register` · `logout`, `GET /api/auth/session` | Auth (unchanged) |

Listing parameters: `page` (1-based), `perPage` (default 25, max
100), `search` (case-insensitive substring; `q` also accepted),
`sort=field`, `dir=asc|desc`, and exact-match
`filter[field]=value` (repeatable). Response:
`{data, total, page, perPage, totalPages}`. Invalid field names,
directions or page numbers are 400; unknown collections/records
are 404. Numeric sort fields sort numerically, missing values sort
last in both directions.

Relations use a foreign-key convention — `{relation}` is a
collection name, and a record belongs to the parent when any of
these hold: `child.{singular(parent)}Id == id` (e.g.
`orders.customerId`), `child.{singular(parent)}Ids` is an array
containing `id` (e.g. `users.teamIds`), or the parent's
`{singular(relation)}Ids` array lists the child's id (e.g.
`customers.addressIds`). Unknown parent, relation or parent record
→ 404.

With `DATABASE_URL` set, collection queries run in SQL against the
Postgres `records` table (`WHERE collection=$1`,
`filter` → `data->>'field'=$n`, `search` → `data::text ILIKE`,
`ORDER BY`, `LIMIT`/`OFFSET`, `COUNT(*)`; values are always bound
parameters, field names are regex-validated). Without it, the
in-memory seed answers with identical semantics. Record writes
persist only the changed record; the `records` table is
authoritative for collections at boot.
