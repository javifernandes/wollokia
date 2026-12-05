#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 ]]; then
  echo 'Uso: pnpm local /ruta/al/clon-descartable' >&2
  exit 1
fi

project_dir="$(cd "$(dirname "$0")" && pwd -P)"
export WOLLOKIA_REPO="$(cd "$1" && pwd -P)"
export OPENCODE_ENABLE_QUESTION_TOOL=1
export OPENCODE_SERVER_USERNAME=opencode
export OPENCODE_SERVER_PASSWORD="$(node -p "require('node:crypto').randomBytes(24).toString('hex')")"
opencode_port="${WOLLOKIA_OPENCODE_PORT:-49172}"
export OPENCODE_URL="http://127.0.0.1:$opencode_port"

cd "$project_dir"
pnpm build
repo_key="$(node -p "require('node:crypto').createHash('sha256').update(process.env.WOLLOKIA_REPO).digest('hex')")"
export WOLLOKIA_STATE_DIR="${WOLLOKIA_STATE_DIR:-$project_dir/.local-state/$repo_key}"
mkdir -p -m 700 "$WOLLOKIA_STATE_DIR"
export OPENCODE_DB="$WOLLOKIA_STATE_DIR/opencode.sqlite"
(
  cd "$WOLLOKIA_REPO"
  exec node "$project_dir/launch-opencode.mjs" "$opencode_port"
) &
launcher_pid=$!
trap 'kill "$launcher_pid" 2>/dev/null || true; wait "$launcher_pid" 2>/dev/null || true' EXIT
for ((attempt=0; attempt<240; attempt++)); do
  if curl -fsS -u "opencode:$OPENCODE_SERVER_PASSWORD" "$OPENCODE_URL/global/health" >/dev/null 2>&1; then
    node server.mjs
    exit
  fi
  kill -0 "$launcher_pid" 2>/dev/null || break
  sleep 0.5
done
echo 'OpenCode no arrancó. Revisá el puerto y la salida anterior.' >&2
exit 1
