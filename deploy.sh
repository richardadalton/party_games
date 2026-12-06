#!/usr/bin/env bash
# deploy.sh — test, send the code to the server, rebuild the image and restart the container.
#
# Usage:  ./deploy.sh
#
# Settings come from the environment or from a .env file beside this script (see .env.example):
#   DEPLOY_SERVER  the SSH target, e.g. user@host            (required)
#   PUBLIC_URL     the public address, e.g. https://games.example.com (used by docker compose and for the final message)
# .env is sent to the server along with the code, so docker compose there picks up PUBLIC_URL too.
#
# The app lives in ~/games on the server. Saved editions are in ~/games/data, which this never sends or deletes.
set -euo pipefail

LOCAL_DIR="$(cd "$(dirname "$0")" && pwd)/"
if [[ -f "$LOCAL_DIR.env" ]]; then set -a; source "$LOCAL_DIR.env"; set +a; fi
SERVER="${DEPLOY_SERVER:?set DEPLOY_SERVER (e.g. user@host) in the environment or in .env}"
REMOTE_DIR="games"

RSYNC_OPTS=(
  -a --delete
  --exclude='.git' --exclude='.idea' --exclude='.claude' --exclude='.DS_Store'
  --exclude='node_modules' --exclude='data' --exclude='*.log'
)

echo "▶ Running tests..."
(cd "$LOCAL_DIR" && npm test >/dev/null 2>&1) || { echo "ABORT: tests fail (run npm test). Nothing was deployed." >&2; exit 1; }

echo "▶ Checking the transfer cannot touch saved data..."
DRY_RUN="$(rsync -n --out-format='%n' "${RSYNC_OPTS[@]}" "$LOCAL_DIR" "$SERVER:$REMOTE_DIR/")" \
  || { echo "ABORT: could not dry-run the transfer — check SSH access to $SERVER." >&2; exit 1; }
if grep -qE '^data(/|$)' <<<"$DRY_RUN"; then
  echo "ABORT: the transfer includes data/ — saved editions would be overwritten." >&2
  exit 1
fi

echo "▶ Syncing files to $SERVER..."
ssh "$SERVER" "mkdir -p $REMOTE_DIR/data && chown 1000:1000 $REMOTE_DIR/data 2>/dev/null || true"
rsync "${RSYNC_OPTS[@]}" "$LOCAL_DIR" "$SERVER:$REMOTE_DIR/"

# Build before restarting: if the build fails, the old container keeps serving.
echo "▶ Building the image..."
ssh "$SERVER" "cd $REMOTE_DIR && docker compose build -q"

echo "▶ Restarting..."
ssh "$SERVER" "cd $REMOTE_DIR && docker compose up -d --force-recreate"

echo "▶ Checking it's serving..."
for _ in $(seq 1 30); do
  if ssh "$SERVER" "cd $REMOTE_DIR && docker compose exec -T app wget -qO- http://127.0.0.1:3000/api/games" 2>/dev/null | grep -q market-day; then
    ssh "$SERVER" "docker image prune -f >/dev/null"
    echo "✅ Deployed${PUBLIC_URL:+ — $PUBLIC_URL}"
    exit 0
  fi
  sleep 1
done
echo "FAILED: the app isn't answering. Look at: ssh $SERVER 'cd ~/$REMOTE_DIR && docker compose logs --tail 50'" >&2
exit 1
