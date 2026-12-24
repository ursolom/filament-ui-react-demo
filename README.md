<div align="center">

<img src="public/logo.svg" alt="filament-ui-react logo" width="128" height="128" />

# filament-ui-react-demo

**The official Filament Demo, rebuilt with React + Next.js + Go — powered by [`filament-ui-react`](https://www.npmjs.com/package/filament-ui-react).**

[![package version](https://img.shields.io/npm/v/filament-ui-react.svg?label=filament-ui-react)](https://www.npmjs.com/package/filament-ui-react)
[![license](https://img.shields.io/github/license/ursolom/filament-ui-react-demo.svg)](https://github.com/ursolom/filament-ui-react-demo/blob/main/LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/ursolom/filament-ui-react-demo?style=social)](https://github.com/ursolom/filament-ui-react-demo/stargazers)

[**Live demo**](https://filament-ui-react-demo.vercel.app/admin) ·
[**Package repo**](https://github.com/ursolom/filament-ui-react) ·
[**Documentation**](https://filament-ui-react.vercel.app/docs) ·
[**npm**](https://www.npmjs.com/package/filament-ui-react)

</div>


The Filament Demo as a standalone Next.js app, consuming the
[`filament-ui-react`](https://github.com/ursolom/filament-ui-react) package
exactly as an external consumer would: every component, layout, state and
style import comes from `filament-ui-react` subpaths. Demo resources, pages,
widgets and seed data live here; library code lives in the package repo.

**Live:** https://filament-ui-react-demo.vercel.app/admin ·
**Package:** https://www.npmjs.com/package/filament-ui-react ·
**Docs:** https://filament-ui-react.vercel.app/docs

![filament-ui-react demo dashboard in light mode with sidebar, welcome widget and features overview](docs/screenshots/dashboard-light.webp)

| Dark mode dashboard | Products table (server search, filters, sort, pagination) |
|---|---|
| ![Demo dashboard in dark mode](docs/screenshots/dashboard-dark.webp) | ![Products list table with stat widgets, search and sortable columns](docs/screenshots/products-table-light.webp) |

| Create form (rich editor, file upload, sections) | Orders table in dark mode |
|---|---|
| ![Create product form with rich text editor, image upload and status sidebar](docs/screenshots/product-form-light.webp) | ![Orders table in dark mode](docs/screenshots/orders-table-dark.webp) |

![HR dashboard with charts and widgets](docs/screenshots/hr-dashboard-light.webp)

## How it was built

The official Filament Demo (Shop + HR dashboards, 15 resources, 12
relation managers, tenancy) recreated as a real product, not a mock:

- **Front end:** Next.js (App Router, streaming/Suspense — shell and
  sidebar render immediately, skeletons only over data regions) +
  React 19, consuming `filament-ui-react` from npm. Albert Sans,
  Blue primary, light/dark/system theme applied before first paint.
- **Backend:** Go only, via Next.js experimental `route.go`
  handlers — one catch-all function dispatching internally to
  per-resource REST endpoints (Vercel Hobby function cap). Real
  auth (PBKDF2 hashes, signed HttpOnly session cookie, rate
  limiting), organization-scoped tenant isolation on every query.
- **Data:** Postgres (Prisma Postgres) when `DATABASE_URL` is
  configured; otherwise an in-memory seed with identical
  semantics — which is how the live demo currently runs, until
  `DATABASE_URL` is set in Vercel. Search,
  filters, sorting and pagination run server-side over the
  whole dataset (in SQL when Postgres is configured) with DTO
  projection and relation labels in the same query — opening
  Tasks requests only Tasks, 10 rows shown = 10 rows requested, no N+1, no whole-state dump (`/api/state` is
  410 Gone).
- **Uploads:** resumable chunked uploads (pause/resume/cancel/
  retry, persisted session key, optional SHA-256) with a Go
  backend, plus signed Cloudinary direct uploads with local
  fallback.
- **Requirements to run it:** Bun, Go 1.26+ on PATH, and
  (optionally) a Postgres `DATABASE_URL` + `AUTH_SECRET` in env —
  see Run below. To build your own admin instead, you only need
  React 18/19 + Tailwind CSS v4 and `npm install
  filament-ui-react`.

## Package dependency

[`filament-ui-react`](https://www.npmjs.com/package/filament-ui-react) is
published on npm; this repo consumes it from the registry like any external
consumer:

```json
"filament-ui-react": "^0.1.10"
```

## Run

```bash
bun install
bun run dev        # needs Go 1.26+ on PATH for route.go handlers
```

Environment (see `.env.example`): `DATABASE_URL` (direct `postgres://`,
Prisma Postgres) and `AUTH_SECRET` belong in Vercel env vars only.
`DATABASE_URL` is not set on the live deployment yet, so the live
demo currently runs on the in-memory seed; set it (and redeploy)
to switch the Go API to Postgres. Seed/migrate with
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
| `GET /api/notifications?unread=1&limit=` | Caller's own, newest first; `POST …/{id}/read`, `POST …/read-all`, `DELETE …/{id}`, `DELETE /api/notifications` |
| `POST /api/uploads` | Open a resumable upload session → 201 (below) |
| `PUT`/`POST /api/uploads/{id}/chunks/{index}` | Send one chunk (raw body; `?index=&offset=` form too) |
| `GET /api/uploads/{id}` | Upload status: received bytes, received/missing chunks |
| `POST /api/uploads/{id}/complete` | Assemble + verify size/SHA-256 → storage key |
| `DELETE /api/uploads/{id}` | Abort an unfinished upload |
| `GET`/`HEAD /api/uploads/{id}/preview` | Serve completed file inline (media/PDF/text; attachment otherwise), range-capable |
| `GET`/`HEAD /api/uploads/{id}/download` | Serve completed file as attachment, range-capable |
| `POST /api/state/reset` | Reseed → `{ok:true}` |
| `POST /api/auth/login` · `register` · `logout`, `GET /api/auth/session`, `PATCH /api/auth/profile` | Auth; profile updates name/email/password (credential changes need the current password) |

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

## Tenant isolation

Every record, notification and auth user belongs to exactly one
organization (`organizationId` on records, `organization_id` column
in Postgres, migration `0004_tenant_isolation`). The organization
comes from the authenticated user record — never from the request —
and rides in the signed session token (legacy tokens without it
still verify and resolve from the user record). All collection
list/get/create/patch/put/delete, relations, include labels,
options, search, stats, counts, badges and notifications are scoped
to the caller's organization; another organization's record answers
404 exactly like a missing id, writes force the caller's
organization, and `POST /api/state/reset` reseeds only the caller's
organization. Record ids are unique per organization (migration
`0005_per_tenant_record_ids`, PK `(organization_id, collection,
id)`), so creating a record with an id another organization also
uses creates the caller's own record (201) — it neither overwrites
theirs nor reveals that it exists.

Seeded organizations: `team_1` (Acme, `admin@filamentphp.com`, the
original demo data — counts unchanged) and `team_2` (Globex,
`admin@globex.example.com`, same public demo password, its own
seeded records). Legacy records/users without an organization
belong to `team_1`. A newly registered account gets a fresh
organization of its own instead of joining the demo tenant.

## Resumable uploads

`POST /api/uploads` opens a session declaring
`{filename, size, mimeType, chunkSize?, checksum?}` (`mime`/
`contentType` accepted as aliases; `chunkSize` defaults to 1 MiB,
64 KiB–8 MiB; `checksum` is the optional SHA-256 hex of the whole
file) and returns `201 {uploadId, key, chunkCount, expiresAt, …}`.
Chunks are raw bodies at `PUT|POST /api/uploads/{id}/chunks/{index}`
(or `…/chunks?index=&offset=`), in any order, exactly `chunkSize`
bytes except the last; a declared offset (`?offset=`,
`X-Upload-Offset`, or `Content-Range`) must agree with the index,
and re-sending an index overwrites it. Re-POSTing init with a
persisted `sessionId` (what the package transport does after a
reload) returns that existing session with its received/missing
chunks instead of opening a new one — 409 if the declaration
disagrees, 404/410 if it is gone, so the client starts fresh.
`GET /api/uploads/{id}` is
the resume point after an interruption — `receivedBytes` plus the
exact `receivedChunks`/`missingChunks`. `POST …/complete`
(optional `{checksum}`) assembles the file, verifies size and
SHA-256, and returns the snapshot with its storage `key`
(`uploads/<uploadId>/<filename>`); missing chunks and checksum
mismatches are **422** and leave the session open so the bad/missing
chunk can be (re)sent. `DELETE /api/uploads/{id}` aborts an
unfinished session (a completed one is 409). Errors are the usual
`{"error": "…"}`: 400 validation, 401 unauthenticated, 404 unknown
or another organization's upload (indistinguishable), 409 conflict,
410 expired, 413 over the size cap, 415 MIME type not allowlisted,
422 incomplete/checksum, 429 rate/quota caps.

The demo's file fields (Product images, Post image, Expense
receipt) upload through these endpoints via
`src/demo/lib/resumable-upload.ts` — 256 KiB chunks (within the
64 KiB–8 MiB bounds, small enough that pause/resume/cancel/retry
are observable), whole-file SHA-256, session cookie auth; the
completed storage `key` is what the form persists on the record,
and the completed snapshot carries `previewUrl`/`downloadUrl`:
`GET /api/uploads/{id}/preview` serves the file inline (media,
PDF and text types; anything else downloads) and `…/download`
always as an attachment, both auth+tenant scoped like every
upload route (another organization's id, or a traversal-shaped
one, is the same 404 as a missing file; an unfinished session is
409). Serving is range-capable (`206`/`416`, MP4 seeking) with
the declared allowlisted `Content-Type`, `nosniff`, a sandboxed
CSP, `Cache-Control: private` and the verified SHA-256 as ETag
for conditional revalidation. Re-edit forms, table and infolist
images resolve a persisted key back to the preview route, so a
saved upload previews exactly like a just-uploaded one.

Sessions belong to the caller's organization and are stored on
local disk (`UPLOAD_DIR`, default under the OS temp dir) with their
state persisted per chunk, so an upload resumes across a process
restart wherever the directory survives; on serverless hosts that
is the instance temp dir, so resume covers client interruptions,
not instance replacement. Filenames with path separators are
rejected and the stored name is a sanitized basename under a
server-generated id — the client name is never a path. Caps:
100 MiB per file (`UPLOAD_MAX_BYTES`), 4096 chunks, 10 active
sessions and 256 MiB reserved per organization, 120 session
starts/hour/organization. The MIME allowlist covers common
image/document/audio/video types (`UPLOAD_ALLOWED_MIME` overrides,
comma-separated, `type/*` allowed); scriptable types
(`text/html`, `image/svg+xml`, JavaScript) are always refused.
Unfinished sessions expire after `UPLOAD_TTL` (default 24h) and
completed files are retained one TTL; expiry is swept lazily on
init, periodically in long-lived processes, and an expired session
answers its owner 410 once, then 404.

## Real-Postgres integration test

`internal/pgintegration` exercises the API (auth, list/filter/
search/stats/relations, cross-tenant IDOR) against a real
PostgreSQL server. It is skipped unless
`FILAMENT_TEST_POSTGRES_URL` points at an isolated test database
(never production — it reseeds both demo organizations):

```bash
initdb -D /tmp/pgtest/data -U postgres --auth=trust
postgres -D /tmp/pgtest/data -p 55432 -k /tmp/pgtest &
createdb -h /tmp/pgtest -p 55432 -U postgres filament_test
FILAMENT_TEST_POSTGRES_URL='postgres://postgres@/filament_test?host=/tmp/pgtest&port=55432&sslmode=disable' \
  go test ./internal/pgintegration/ -count=1 -v
```

## Community

- 🐛 [Report a bug](https://github.com/ursolom/filament-ui-react-demo/issues/new?template=bug_report.yml)
- 🤝 [Contributing guide](CONTRIBUTING.md)
- 🔒 [Security policy](SECURITY.md)

## License

[MIT](LICENSE) © Soliman Ramadan. Independent recreation, not affiliated with the Filament team.
