#!/usr/bin/env bash
# One command to manage Salary Flow (Linux / macOS / WSL).
#   scripts/salary-flow.sh [status|up|restart|rebuild|logs|stop]   (default: status)
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# APP_PORT from the environment, else from the repo's .env (as docker compose reads it), else 8080.
PORT="${APP_PORT:-$(sed -n 's/^[[:space:]]*APP_PORT[[:space:]]*=[[:space:]]*["'\'']\{0,1\}\([0-9][0-9]*\).*/\1/p' "$ROOT/.env" 2>/dev/null | tail -n 1)}"
PORT="${PORT:-8080}"
cd "$ROOT" || exit 1
cmd="${1:-status}"
case "$cmd" in
  up)      exec "$ROOT/scripts/start-on-login.sh" ;;
  restart) docker compose restart ;;
  rebuild) docker compose up -d --build --remove-orphans ;;
  logs)    exec docker compose logs -f --tail 100 ;;
  stop)    exec docker compose stop ;;
  status)  ;;
  *) echo "usage: $0 [status|up|restart|rebuild|logs|stop]"; exit 2 ;;
esac
echo "== Containers"; docker compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
echo; echo "== Health"
curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" && echo || echo "NOT reachable on :$PORT"
echo; echo "== Tailscale"
if command -v tailscale >/dev/null 2>&1; then tailscale status --self=true --peers=false; echo "Phone URL: http://$(tailscale ip -4 | head -1):$PORT"
else echo "tailscale CLI not found here (on Windows use scripts\\salary-flow.ps1)"; fi
