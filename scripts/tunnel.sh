#!/usr/bin/env bash
# Demo fallback: serve June from Docker through a temporary public HTTPS URL (Cloudflare quick
# tunnel), so it can be added to Claude when no Vercel deployment is available.
# Usage: scripts/tunnel.sh up | down | url
# - Uses the local Postgres from docker/compose.yaml (database june_demo) and .env.local
#   (JUNE_ENC_KEY, MONID_API_KEY). Real OAuth only: JUNE_DEV_AUTH is forced to 0.
# - The quick-tunnel URL changes on every `up`; Claude's connector URL must match it.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

case "${1:-}" in
  up)
    docker compose -f docker/compose.yaml up -d --wait >/dev/null
    docker exec june-infra-postgres-1 createdb -U june june_demo 2>/dev/null || true
    JUNE_DB=june_demo scripts/dc npx drizzle-kit migrate >/dev/null
    docker rm -f june-tunnel june-demo >/dev/null 2>&1 || true
    docker run -d --name june-tunnel --add-host=host.docker.internal:host-gateway \
      cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://host.docker.internal:3100 >/dev/null
    url=""
    for _ in $(seq 1 30); do
      url="$(docker logs june-tunnel 2>&1 | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | head -1 || true)"
      [[ -n "$url" ]] && break
      sleep 1
    done
    [[ -n "$url" ]] || { echo "tunnel did not start; see: docker logs june-tunnel" >&2; exit 1; }
    JUNE_DB=june_demo scripts/dc sh -c "JUNE_BASE_URL=$url npm run build" >/dev/null
    docker run -d --name june-demo -v "$root":/app -w /app \
      --add-host=host.docker.internal:host-gateway --env-file .env.local \
      -e DATABASE_URL=postgres://june:june@host.docker.internal:5433/june_demo \
      -e JUNE_BASE_URL="$url" -e JUNE_DEV_AUTH=0 -e NEXT_TELEMETRY_DISABLED=1 \
      -p 127.0.0.1:3100:3000 node:22-bookworm-slim npx next start -H 0.0.0.0 -p 3000 >/dev/null
    echo "June is live at: $url"
    echo "Connector URL:   $url/mcp"
    ;;
  url)
    docker logs june-tunnel 2>&1 | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | head -1
    ;;
  down)
    docker rm -f june-tunnel june-demo >/dev/null 2>&1 || true
    echo "stopped"
    ;;
  *)
    echo "usage: scripts/tunnel.sh up|down|url" >&2
    exit 2
    ;;
esac
