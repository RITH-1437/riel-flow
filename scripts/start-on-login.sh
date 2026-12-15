#!/usr/bin/env bash
# Brings Salary Flow up after sign-in (Linux / macOS).
# Waits for the Docker daemon, runs `docker compose up -d --remove-orphans`,
# then waits for http://127.0.0.1:$APP_PORT/api/health. Idempotent.
# Log: ~/.local/state/salary-flow/autostart.log
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# APP_PORT from the environment, else from the repo's .env (as docker compose reads it), else 8080.
PORT="${APP_PORT:-$(sed -n 's/^[[:space:]]*APP_PORT[[:space:]]*=[[:space:]]*["'\'']\{0,1\}\([0-9][0-9]*\).*/\1/p' "$ROOT/.env" 2>/dev/null | tail -n 1)}"
PORT="${PORT:-8080}"
DOCKER_TIMEOUT="${DOCKER_TIMEOUT:-300}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
LOG_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/salary-flow"
mkdir -p "$LOG_DIR"; LOG="$LOG_DIR/autostart.log"
log() { printf '%s  %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }

log "---- Salary Flow autostart ($ROOT)"

# macOS: launch Docker Desktop if the daemon is down
if [ "$(uname)" = Darwin ] && ! docker info >/dev/null 2>&1; then
  open -ga Docker 2>/dev/null && log "Started Docker Desktop"
fi

end=$((SECONDS + DOCKER_TIMEOUT))
until docker info >/dev/null 2>&1; do
  [ $SECONDS -ge $end ] && { log "Docker daemon not ready after ${DOCKER_TIMEOUT}s: giving up"; exit 1; }
  sleep 3
done
log "Docker ready ($(docker info --format '{{.ServerVersion}}' 2>/dev/null))"

cd "$ROOT" || exit 1
docker compose up -d --remove-orphans 2>&1 | while IFS= read -r l; do log "  $l"; done
[ "${PIPESTATUS[0]}" -eq 0 ] || { log "docker compose up failed"; exit 1; }

end=$((SECONDS + HEALTH_TIMEOUT))
until body=$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null); do
  [ $SECONDS -ge $end ] && { log "App not healthy after ${HEALTH_TIMEOUT}s"; exit 1; }
  sleep 2
done
log "Healthy: $body"

if command -v tailscale >/dev/null 2>&1; then
  log "Phone: http://$(tailscale status --json 2>/dev/null | sed -n 's/.*"DNSName": *"\([^".]*\).*/\1/p' | head -1):$PORT  (or http://$(tailscale ip -4 2>/dev/null | head -1):$PORT)"
fi
