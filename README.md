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
