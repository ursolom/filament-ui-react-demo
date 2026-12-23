#!/usr/bin/env bash
# Vercel build entry point.
#
# The backend is Go only (experimental Next.js `route.go` handlers),
# so `next build` needs a Go 1.26+ toolchain on PATH. Vercel build
# images do not ship Go, which made Turbopack fail the build with
# "Go not found on PATH". This script installs the official Go
# tarball into .go-toolchain/ when `go` is missing (checksum-verified against
# go.dev), then runs the normal Next build. Locally, where Go is
# already installed, it is a no-op wrapper around `bun run build`.
set -euo pipefail

GO_VERSION="1.26.12"
GO_INSTALL_DIR="${GO_INSTALL_DIR:-$PWD/.go-toolchain}"

if ! command -v go >/dev/null 2>&1; then
  case "$(uname -m)" in
    x86_64) GO_ARCH="amd64" ;;
    aarch64 | arm64) GO_ARCH="arm64" ;;
    *)
      echo "vercel-build: unsupported architecture $(uname -m) for Go tarball" >&2
      exit 1
      ;;
  esac

  TARBALL="go${GO_VERSION}.linux-${GO_ARCH}.tar.gz"
  echo "vercel-build: Go not found, installing ${TARBALL} to ${GO_INSTALL_DIR}"

  mkdir -p "${GO_INSTALL_DIR}"
  cd "${GO_INSTALL_DIR}"
  curl -fsSL -o "${TARBALL}" "https://dl.google.com/go/${TARBALL}"
  # Official checksum published next to the tarball (dl.google.com
  # serves the raw hash; go.dev/dl/<file>.sha256 returns HTML).
  EXPECTED_SHA256="$(curl -fsSL "https://dl.google.com/go/${TARBALL}.sha256")"
  echo "${EXPECTED_SHA256}  ${TARBALL}" | sha256sum -c -
  tar -xzf "${TARBALL}"
  rm -f "${TARBALL}"
  cd - >/dev/null

  export PATH="${GO_INSTALL_DIR}/go/bin:${PATH}"
fi

# Keep Go caches inside the project dir: build sandboxes may have a
# read-only/ephemeral HOME and a small /tmp, so neither can be relied on.
export GOPATH="${GOPATH:-$PWD/.go-path}"
# Turbopack requires GOCACHE outside the source project.
export GOCACHE="${GOCACHE:-${TMPDIR:-/tmp}/filament-go-cache}"
export GOMODCACHE="${GOMODCACHE:-$PWD/.go-path/pkg/mod}"
mkdir -p "${GOPATH}" "${GOCACHE}" "${GOMODCACHE}"

go version

# Next compiles route.go with GOPROXY=off, so every module in go.mod
# must already be in the module cache before `next build` starts.
go mod download

exec bun run build
