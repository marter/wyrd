#!/usr/bin/env bash
# Builds and (re)starts the Wyrd game server on the shared server. Run from your Mac:
#   server/deploy-server.sh
# The static game is deployed separately by ./deploy.sh. Rooms live in memory, so this ends games in progress.
set -euo pipefail
HOST="${DEPLOY_HOST:-ubuntu@100.30.119.10}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/sportsbook_deploy}"
APP_DIR=/srv/wyrd-server
SSH="ssh -i $KEY -o IdentitiesOnly=yes"
cd "$(dirname "$0")/.."

node test.js >/dev/null
[ -d server/node_modules ] && (cd server && npm test >/dev/null)   # skipped if `npm install` was never run here

$SSH "$HOST" "mkdir -p $APP_DIR/server"
rsync -az -e "$SSH" cards.js engine.js "$HOST:$APP_DIR/"
rsync -az --delete -e "$SSH" --exclude node_modules --exclude test --exclude docker-compose.prod.yml \
  server/ "$HOST:$APP_DIR/server/"
rsync -az -e "$SSH" server/docker-compose.prod.yml "$HOST:$APP_DIR/docker-compose.yml"

$SSH "$HOST" bash -s <<REMOTE
set -euo pipefail
cd $APP_DIR
docker compose up -d --build --remove-orphans
for i in \$(seq 1 30); do
  s=\$(docker inspect -f '{{.State.Health.Status}}' wyrd-server-wyrd-server-1 2>/dev/null || echo starting)
  [ "\$s" = healthy ] && { echo "wyrd-server is healthy"; docker image prune -f >/dev/null; exit 0; }
  sleep 2
done
echo "wyrd-server did not become healthy:"; docker compose logs --tail=40 wyrd-server; exit 1
REMOTE
