# Wyrd

An original three-row card game (Gwent-like mechanics, own cards, factions and rules). Vanilla JS,
no build step, no client dependencies; classic `<script>` tags so it also runs from `file://`.

- **Prod:** https://wyrd.martinteran.me (static files, uploaded by `./deploy.sh`)
- **Repo:** github.com/marter/wyrd (public). `main` is not protected. CI (`.github/workflows/ci.yml`) runs the test gate
  on every PR and push to `main` but never deploys; a nightly run does the full `test-ai.js`. Deploys stay manual.
- **Work on a branch and open a PR**, never commit to `main`. "Ship it" means the `ship` skill.

## Layout
- `cards.js` card/faction/leader data and deck rules; `engine.js` pure rules engine (JSON-cloneable
  state, seeded RNG in `state.rs`); `ai.js` AI (easy/normal/hard, leaders); `art.js` SVG card art;
  `sound.js` WebAudio synth; `tutorial.js` lessons + rules cheat-sheet data; `net.js` online client;
  `ui.js` / `style.css` / `index.html` the browser UI (`ctl` controller abstraction: local, remote, tutorial).
- `server/` is the online-play WebSocket server (Node + `ws`). It is NOT part of the static site.
- Modules are UMD: they `require` in Node for tests and attach globals in the browser.

## Test (run all before a PR; `deploy.sh` runs the first five as a gate)
```
node test.js && node test-content.js && node test-art.js && node test-sound.js && node test-tutorial.js
node test-net.js && (cd server && npm test) && WYRD_QUICK=1 node test-ai.js   # full test-ai.js takes ~4 min
```
Look at UI changes in a real browser at desktop, phone (390x844) and landscape (844x390).
Open `index.html` directly to play locally. `?seed=N` makes a game reproducible; `?server=ws://...`
points online play at another server. Do not use the old copy in `~/.t3/scratch/` (stale).

## Deploy (static site)
`./deploy.sh` runs the test gate, then rsyncs to `ubuntu@100.30.119.10:/srv/wyrd/` with the key
`~/.ssh/sportsbook_deploy` (never read the key). It excludes `server/`, `test*.js`, `*-preview.html`,
`README.md`, `AGENTS.md`, `deploy.sh`. Caddy serves `/srv/wyrd` read-only; cache is `max-age=300`, so
hard-refresh to see a new deploy.

Verify: fetch the served files and compare with local (`curl -s https://wyrd.martinteran.me/ui.js | shasum`),
check that excluded files 404, and load the page in Chrome with no console errors (only a missing
favicon 404 is expected).

## Shared infrastructure (not in this repo)
One Lightsail server `martinteran-server` (static IP 100.30.119.10) runs the shared Caddy. The
Caddyfile and Caddy compose live in the **marter/fake-sportsbook** repo under `deploy/caddy/`; changing
them needs a PR there (protected `main`), and merging redeploys every site on the box. See
`~/Development/NEW-APP-HANDOFF.md`.

## Online play
Live: the game server in `server/` runs as its own compose project on the box (`/srv/wyrd-server`, `web` network,
service `wyrd-server`, 128 MB cap) and Caddy proxies `wyrd.martinteran.me/ws` to it (route lives in fake-sportsbook).
Update it with `server/deploy-server.sh` (runs tests, builds on the box, waits for healthy). Rooms are in memory, so
redeploying ends games in progress. Details, verify steps and the Caddy bind-mount gotcha: `server/DEPLOY.md`.
