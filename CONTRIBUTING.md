# Contributing

Thanks for your interest! This repo is the **live demo** — a standalone
Next.js + Go app consuming [`filament-ui-react`](https://github.com/ursolom/filament-ui-react)
from npm exactly like an external user. Component bugs/features belong in
the [package repo](https://github.com/ursolom/filament-ui-react/issues);
demo pages, seed data, API and deployment issues belong here.

## Development setup

Requirements: [Bun](https://bun.sh), Go 1.26+ on PATH.

```bash
git clone https://github.com/ursolom/filament-ui-react-demo.git
cd filament-ui-react-demo
bun install
bun run dev        # http://localhost:3000/admin
```

No env vars are needed locally (in-memory seed). `DATABASE_URL` and
`AUTH_SECRET` are Vercel-only; never commit secrets.

## Checks

```bash
bun run lint       # tsc --noEmit
bun test
go test ./...
bun run build
```

## Pull requests

- One feature or fix per PR, with a test where behaviour changes.
- Server-side search/filter/sort/pagination over the whole dataset —
  never fetch 100 rows to show 10, never search only the current page.
- Tenant isolation on every query; DTO projection, no N+1.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
