#!/usr/bin/env bash
# Uploads the game to the shared server, where Caddy serves /srv/wyrd at wyrd.martinteran.me.
#   ./deploy.sh
set -euo pipefail
HOST="${DEPLOY_HOST:-ubuntu@100.30.119.10}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/sportsbook_deploy}"
cd "$(dirname "$0")"
# don't ship a broken game (test-net.js and the server tests are run separately: they need server/node_modules)
node test.js >/dev/null && node test-content.js >/dev/null && node test-art.js >/dev/null && node test-sound.js >/dev/null && node test-tutorial.js >/dev/null
# net.js is part of the client and IS deployed; the game server (server/), tests, previews and docs are not.
rsync -az --delete -e "ssh -i $KEY -o IdentitiesOnly=yes" \
  --exclude '.git*' --exclude .claude --exclude .DS_Store \
  --exclude server/ --exclude 'test*.js' --exclude '*-preview.html' \
  --exclude README.md --exclude AGENTS.md --exclude deploy.sh \
  ./ "$HOST:/srv/wyrd/"
echo "Deployed to https://wyrd.martinteran.me"
