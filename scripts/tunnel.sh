#!/usr/bin/env bash
# Demo fallback: serve June from Docker through a public HTTPS URL, so it can be added to Claude
# when no Vercel deployment is available.
# Usage: [TUNNEL=cloudflare|ngrok] scripts/tunnel.sh up | down | url
# - TUNNEL=cloudflare (default): Cloudflare quick tunnel, no account; the URL changes on every `up`.
# - TUNNEL=ngrok: your ngrok account's dev domain, which stays the same across restarts
#   (ngrok.com/docs/pricing-limits/free-plan-limits). The authtoken comes from NGROK_AUTHTOKEN or
#   your ngrok config file and is never printed. Free plan: browsers see a one-time "You are about
#   to visit" page on GET; Claude's server-side requests do not (ngrok.com/docs/faq/browser-warning).
# - Uses the local Postgres from docker/compose.yaml (database june_demo) and .env.local
#   (JUNE_ENC_KEY). Real OAuth only: JUNE_DEV_AUTH is forced to 0.
# - Claude's connector URL must match the printed URL.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
tunnel="${TUNNEL:-cloudflare}"

start_tunnel() {
  docker rm -f june-tunnel >/dev/null 2>&1 || true
  if [[ "$tunnel" == ngrok ]]; then
    local cfg="${NGROK_CONFIG:-$HOME/Library/Application Support/ngrok/ngrok.yml}"
    local tok="${NGROK_AUTHTOKEN:-}"
    if [[ -z "$tok" && -f "$cfg" ]]; then
      tok="$(sed -n 's/^[[:space:]]*authtoken:[[:space:]]*//p' "$cfg" | head -1 | tr -d "\"' ")"
    fi
    [[ -n "$tok" ]] || { echo "no ngrok authtoken: run 'ngrok config add-authtoken' or set NGROK_AUTHTOKEN" >&2; exit 1; }
    local envf
    envf="$(mktemp)"
    chmod 600 "$envf"
    printf 'NGROK_AUTHTOKEN=%s\n' "$tok" >"$envf"
    docker run -d --name june-tunnel --add-host=host.docker.internal:host-gateway --env-file "$envf" \
      ngrok/ngrok:latest http http://host.docker.internal:3100 --log stdout --log-format logfmt >/dev/null
    rm -f "$envf"
  else
    docker run -d --name june-tunnel --add-host=host.docker.internal:host-gateway \
      cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://host.docker.internal:3100 >/dev/null
  fi
}

tunnel_url() {
  docker logs june-tunnel 2>&1 |
    grep -oE 'https://[a-z0-9-]+\.(trycloudflare\.com|ngrok-free\.(app|dev)|ngrok\.(app|dev))' | head -1 || true
}

case "${1:-}" in
  up)
    docker compose -f docker/compose.yaml up -d --wait >/dev/null
    docker exec june-infra-postgres-1 createdb -U june june_demo 2>/dev/null || true
    JUNE_DB=june_demo scripts/dc npx drizzle-kit migrate >/dev/null
    docker rm -f june-demo >/dev/null 2>&1 || true
    start_tunnel
    url=""
    for _ in $(seq 1 30); do
      url="$(tunnel_url)"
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
    tunnel_url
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
