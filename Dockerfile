# Self-host deployment: Next.js standalone server + Go route.go API
# in one image. The builder needs bun (install/build) and a Go 1.24+
# toolchain (next build compiles app/api/**/route.go to a native
# executable); the runtime image is Node only, because standalone
# output carries that Go executable with it.
#
#   docker build -t filament-ui-react-demo .
#   docker run --rm -p 3000:3000 \
#     -e DATABASE_URL="postgresql://user:password@host:5432/db?sslmode=require" \
#     -e AUTH_SECRET="<random secret>" \
#     filament-ui-react-demo
#
# DATABASE_URL/AUTH_SECRET are runtime env only — never build args,
# so no secret lands in the image. Without DATABASE_URL the Go API
# runs on its in-memory seed. For the split deployment (frontend on
# a host without Go, API here), also set on this container:
#   -e CORS_ALLOWED_ORIGINS="https://your-frontend.example.com"
# and build/deploy the frontend with NEXT_PUBLIC_API_BASE pointing
# at this host (see docs/NEXTJS_GO_PRISMA_DESIGN.md § Deploy).

FROM oven/bun:1 AS builder
COPY --from=golang:1.24-bookworm /usr/local/go /usr/local/go
ENV PATH="/usr/local/go/bin:${PATH}"
WORKDIR /app

# Dependencies first for layer caching.
COPY package.json bun.lock ./
COPY packages ./packages
RUN bun install --frozen-lockfile
COPY go.mod go.sum ./
RUN go mod download

COPY . .

# Baked into the client bundle at build time; empty (same-origin
# API) for the normal full-stack image.
ARG NEXT_PUBLIC_API_BASE=""
ENV NEXT_PUBLIC_API_BASE=${NEXT_PUBLIC_API_BASE}
RUN bun run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Standalone server (includes the compiled Go API executable) plus
# the static assets it does not trace. There is no public/ dir.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
