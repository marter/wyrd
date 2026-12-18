#!/usr/bin/env bash
# Uploads the game to the shared server, where Caddy serves /srv/wyrd at wyrd.martinteran.me.
#   ./deploy.sh
set -euo pipefail
HOST="${DEPLOY_HOST:-ubuntu@100.30.119.10}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/sportsbook_deploy}"
cd "$(dirname "$0")"
node test.js >/dev/null   # don't ship a broken rules engine
rsync -az --delete -e "ssh -i $KEY -o IdentitiesOnly=yes" \
  --exclude .git --exclude .gitignore --exclude .DS_Store \
  --exclude deploy.sh --exclude README.md --exclude test.js \
  ./ "$HOST:/srv/wyrd/"
echo "Deployed to https://wyrd.martinteran.me"
