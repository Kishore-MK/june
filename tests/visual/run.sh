#!/usr/bin/env bash
# Visual harness for the June card: builds the card and a tiny MCP Apps host, then screenshots
# them in the official Playwright container. Everything runs in Docker (AGENTS.md rule 1).
#
#   tests/visual/run.sh            # build + screenshots + checks -> tests/visual/out/
#   OUT=/some/dir tests/visual/run.sh
#   ONLY=dark-390 tests/visual/run.sh     # only shots whose name contains this
#   FLOWS=formats tests/visual/run.sh     # only these flows (interactions,reel,profile,formats,stills)
#   tests/visual/run.sh serve      # build, then serve the harness on http://localhost:8080
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
out="${OUT:-$root/tests/visual/out}"
pw_version="1.66.1" # must match the image tag below

"$root/scripts/dc" npm run build:ui
"$root/scripts/dc" npx vite build --config tests/visual/vite.config.ts --logLevel warn

if [[ "${1:-}" == "serve" ]]; then
  echo "harness: http://localhost:8080/?theme=light&w=390&scenario=rule (Ctrl-C to stop)"
  PORT_PUBLISH=8080 exec "$root/scripts/dc" node tests/visual/serve.mjs 3000
fi

mkdir -p "$out"
docker run --rm --init --ipc=host \
  -v "$root":/app:ro -v "$out":/out -v june-playwright:/pw \
  -e OUT=/out -e PW_DIR=/pw -e ONLY="${ONLY:-}" -e FLOWS="${FLOWS:-}" -w /app \
  "mcr.microsoft.com/playwright:v${pw_version}-noble" \
  bash -c "[ -d /pw/node_modules/playwright ] || npm i --prefix /pw --no-audit --no-fund --loglevel=error playwright@${pw_version}; node tests/visual/shoot.mjs"
