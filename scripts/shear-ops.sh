#!/usr/bin/env bash
# =============================================================================
# shear-ops.sh — Single-script Lightsail server operations for Shear
# Live target: https://shear.incepture.dev
#
# Usage:
#   ./scripts/shear-ops.sh --deploy [--tls]
#   ./scripts/shear-ops.sh --update [--tls]
#   ./scripts/shear-ops.sh --rollback [COMMIT_SHA] [--tls]
#   ./scripts/shear-ops.sh --status
#   ./scripts/shear-ops.sh --logs [web|worker|postgres|caddy]
#   ./scripts/shear-ops.sh --migrate
#   ./scripts/shear-ops.sh --backup-db
#   ./scripts/shear-ops.sh --qa [--url https://shear.incepture.dev]
#   ./scripts/shear-ops.sh --restart [--tls]
#   ./scripts/shear-ops.sh --stop
#   ./scripts/shear-ops.sh --help
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${ROOT_DIR}/deploy/docker-compose.prod.yml"
ENV_FILE="${ROOT_DIR}/.env"
HISTORY_FILE="${ROOT_DIR}/.deploy-history"
BACKUP_DIR="${ROOT_DIR}/backups"

ACTION=""
USE_TLS="false"
SERVICE_ARG=""
ROLLBACK_SHA=""
QA_URL=""

usage() {
  cat <<'EOF'
Shear Server Ops CLI (AWS Lightsail — https://shear.incepture.dev)

Commands (pick one):
  --deploy                 Build & launch Postgres + Web + Worker, apply migrations, verify health
  --update                 Record current SHA, pull origin/main, rebuild & restart, migrate, verify
  --rollback [SHA]         Roll back to previous deployed SHA (or explicit SHA), rebuild & verify
  --status                 Show git commit, container status, RAM/CPU, DB, Worker /health, Web /actions.json
  --logs [service]         Tail live logs (optional service: web | worker | postgres | caddy)
  --migrate                Apply pending Drizzle SQL migrations idempotently to Postgres
  --backup-db              Dump timestamped gzipped Postgres backup to ./backups/
  --qa                     Run Solana Blink & API end-to-end QA check
  --restart                Restart running containers
  --stop                   Stop and remove containers (preserves Postgres volume)
  -h, --help               Show this help message

Options:
  --tls                    Enable built-in Caddy HTTPS container on ports 80/443
                           (omit if Lightsail already runs Nginx/Caddy on 80/443)
  --url <url>              Target URL for --qa (default: http://127.0.0.1:3000)

Examples:
  ./scripts/shear-ops.sh --deploy
  ./scripts/shear-ops.sh --deploy --tls
  ./scripts/shear-ops.sh --update
  ./scripts/shear-ops.sh --rollback
  ./scripts/shear-ops.sh --status
  ./scripts/shear-ops.sh --logs worker
  ./scripts/shear-ops.sh --qa --url https://shear.incepture.dev
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy)
      ACTION="deploy"; shift ;;
    --update)
      ACTION="update"; shift ;;
    --rollback)
      ACTION="rollback"
      if [[ $# -gt 1 && "${2}" != --* ]]; then
        ROLLBACK_SHA="$2"; shift 2
      else
        shift
      fi ;;
    --status)
      ACTION="status"; shift ;;
    --logs)
      ACTION="logs"
      if [[ $# -gt 1 && "${2}" != --* ]]; then
        SERVICE_ARG="$2"; shift 2
      else
        shift
      fi ;;
    --migrate)
      ACTION="migrate"; shift ;;
    --backup-db)
      ACTION="backup-db"; shift ;;
    --qa)
      ACTION="qa"; shift ;;
    --restart)
      ACTION="restart"; shift ;;
    --stop)
      ACTION="stop"; shift ;;
    --tls)
      USE_TLS="true"; shift ;;
    --url)
      QA_URL="${2:?--url requires a value}"; shift 2 ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      echo "[shear-ops] Unknown argument: $1" >&2
      usage; exit 1 ;;
  esac
done

if [[ -z "$ACTION" ]]; then
  usage
  exit 1
fi

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "[shear-ops] ERROR: required command '$1' not found." >&2
    exit 1
  fi
}

load_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "[shear-ops] ERROR: ${ENV_FILE} not found." >&2
    echo "  Run: cp .env.example .env  (then set CG_PRO_API_KEY, POSTGRES_PASSWORD, NEXT_PUBLIC_APP_URL=https://shear.incepture.dev)" >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
}

dc() {
  local profile_args=()
  if [[ "$USE_TLS" == "true" ]]; then
    profile_args+=(--profile tls)
  fi
  DOCKER_BUILDKIT=1 COMPOSE_DOCKER_CLI_BUILD=1 docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "${profile_args[@]}" "$@"
}

record_history() {
  local sha
  sha="$(git -C "$ROOT_DIR" rev-parse HEAD)"
  local last=""
  if [[ -f "$HISTORY_FILE" ]]; then
    last="$(tail -n 1 "$HISTORY_FILE" | awk '{print $1}')"
  fi
  if [[ "$sha" != "$last" ]]; then
    printf "%s %s\n" "$sha" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$HISTORY_FILE"
  fi
}

wait_for_health() {
  local web_port="${WEB_PORT:-3000}"
  local worker_port="${WORKER_PORT:-8080}"

  echo "[shear-ops] Waiting for web (http://127.0.0.1:${web_port}/actions.json)..."
  for i in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:${web_port}/actions.json" >/dev/null 2>&1; then
      echo "[shear-ops] Web is healthy."
      break
    fi
    if [[ "$i" -eq 30 ]]; then
      echo "[shear-ops] ERROR: Web failed to become healthy within 60s." >&2
      dc logs --tail=40 web
      exit 1
    fi
    sleep 2
  done

  echo "[shear-ops] Checking worker (http://127.0.0.1:${worker_port}/health)..."
  if curl -fsS "http://127.0.0.1:${worker_port}/health" >/dev/null 2>&1; then
    echo "[shear-ops] Worker is healthy."
  else
    echo "[shear-ops] WARN: Worker /health did not respond (if CG_PRO_API_KEY is unset, worker exits cleanly per DEC-005)."
  fi
}

run_migrations() {
  local pg_user="${POSTGRES_USER:-shear}"
  local pg_db="${POSTGRES_DB:-shear}"
  echo "[shear-ops] Applying Drizzle SQL migrations to Postgres (${pg_db})..."

  dc exec -T postgres psql -U "$pg_user" -d "$pg_db" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE IF NOT EXISTS _shear_migrations (
  filename TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
SQL

  shopt -s nullglob
  local files=("${ROOT_DIR}"/packages/db/drizzle/*.sql)
  shopt -u nullglob

  if [[ ${#files[@]} -eq 0 ]]; then
    echo "[shear-ops] No SQL migrations found."
    return 0
  fi

  for file in "${files[@]}"; do
    local name
    name="$(basename "$file")"
    local applied
    applied="$(dc exec -T postgres psql -U "$pg_user" -d "$pg_db" -tAc "SELECT 1 FROM _shear_migrations WHERE filename = '${name}'")"
    if [[ "$applied" == "1" ]]; then
      echo "  [skip] ${name} (already applied)"
      continue
    fi
    echo "  [apply] ${name}"
    dc exec -T postgres psql -U "$pg_user" -d "$pg_db" -v ON_ERROR_STOP=1 < "$file"
    dc exec -T postgres psql -U "$pg_user" -d "$pg_db" -v ON_ERROR_STOP=1 -c "INSERT INTO _shear_migrations (filename) VALUES ('${name}');"
  done
  echo "[shear-ops] Migrations complete."
}

run_status() {
  local web_port="${WEB_PORT:-3000}"
  local worker_port="${WORKER_PORT:-8080}"
  local pg_user="${POSTGRES_USER:-shear}"
  local pg_db="${POSTGRES_DB:-shear}"

  echo "=== Git Commit ==="
  git -C "$ROOT_DIR" log -n 1 --oneline

  echo ""
  echo "=== Containers ==="
  dc ps

  echo ""
  echo "=== Resource Usage ==="
  docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}" 2>/dev/null || true

  echo ""
  echo "=== Postgres Health ==="
  dc exec -T postgres pg_isready -U "$pg_user" -d "$pg_db" || echo "Postgres NOT ready"

  echo ""
  echo "=== Worker /health ==="
  curl -sS "http://127.0.0.1:${worker_port}/health" && echo "" || echo "Worker /health unreachable"

  echo ""
  echo "=== Web /actions.json ==="
  curl -sS "http://127.0.0.1:${web_port}/actions.json" && echo "" || echo "Web /actions.json unreachable"
}

run_qa() {
  local web_port="${WEB_PORT:-3000}"
  local target="${QA_URL:-http://127.0.0.1:${web_port}}"
  echo "[shear-ops] Running QA against ${target}..."
  if command -v npx >/dev/null 2>&1 && [[ -d "${ROOT_DIR}/node_modules" ]]; then
    (cd "$ROOT_DIR" && npm run qa:mainnet-blink -- --url "$target")
  else
    echo "[shear-ops] Running lightweight curl QA checks (host node_modules not installed):"
    curl -fsSI "${target}/actions.json" | grep -iE "(HTTP/|access-control-allow-origin|x-action-version)" || true
    curl -fsS "${target}/api/replay/fixtures" | head -c 240 && echo "..."
    curl -fsS "${target}/api/exits" | head -c 240 && echo "..."
  fi
}

require_cmd docker
require_cmd git
require_cmd curl

case "$ACTION" in
  deploy)
    load_env
    record_history
    echo "[shear-ops] Deploying Shear ($(git -C "$ROOT_DIR" rev-parse --short HEAD))..."
    dc up -d --build
    run_migrations
    wait_for_health
    echo "[shear-ops] Deploy complete! Live target: ${NEXT_PUBLIC_APP_URL:-https://shear.incepture.dev}"
    ;;

  update)
    load_env
    record_history
    echo "[shear-ops] Pulling latest origin/main..."
    git -C "$ROOT_DIR" fetch origin main
    git -C "$ROOT_DIR" checkout main
    git -C "$ROOT_DIR" pull --ff-only origin main
    record_history
    echo "[shear-ops] Rebuilding and restarting containers..."
    dc up -d --build --remove-orphans
    run_migrations
    wait_for_health
    echo "[shear-ops] Update complete at $(git -C "$ROOT_DIR" rev-parse --short HEAD)!"
    ;;

  rollback)
    load_env
    if [[ -z "$ROLLBACK_SHA" ]]; then
      if [[ ! -f "$HISTORY_FILE" ]] || [[ "$(wc -l < "$HISTORY_FILE")" -lt 2 ]]; then
        echo "[shear-ops] ERROR: No previous commit in ${HISTORY_FILE}. Pass an explicit SHA: --rollback <sha>" >&2
        exit 1
      fi
      ROLLBACK_SHA="$(tail -n 2 "$HISTORY_FILE" | head -n 1 | awk '{print $1}')"
    fi
    echo "[shear-ops] Rolling back to ${ROLLBACK_SHA}..."
    git -C "$ROOT_DIR" checkout "$ROLLBACK_SHA"
    dc up -d --build --remove-orphans
    wait_for_health
    echo "[shear-ops] Rollback to ${ROLLBACK_SHA} complete!"
    ;;

  status)
    load_env
    run_status
    ;;

  logs)
    load_env
    if [[ -n "$SERVICE_ARG" ]]; then
      dc logs -f --tail=100 "$SERVICE_ARG"
    else
      dc logs -f --tail=100
    fi
    ;;

  migrate)
    load_env
    run_migrations
    ;;

  backup-db)
    load_env
    mkdir -p "$BACKUP_DIR"
    local_pg_user="${POSTGRES_USER:-shear}"
    local_pg_db="${POSTGRES_DB:-shear}"
    out_file="${BACKUP_DIR}/shear_${local_pg_db}_$(date -u +%Y%m%d_%H%M%S).sql.gz"
    echo "[shear-ops] Backing up Postgres to ${out_file}..."
    dc exec -T postgres pg_dump -U "$local_pg_user" "$local_pg_db" | gzip > "$out_file"
    ls -lh "$out_file"
    ;;

  qa)
    load_env
    run_qa
    ;;

  restart)
    load_env
    dc restart
    wait_for_health
    ;;

  stop)
    load_env
    dc down
    echo "[shear-ops] Shear stack stopped (Postgres volume preserved)."
    ;;
esac
