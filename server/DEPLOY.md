# Deploying the Wyrd game server

Live since 2026-12-20. Target: the shared Lightsail box (`martinteran-server`, 100.30.119.10). The static game is
served by the shared Caddy from `/srv/wyrd` (see `../deploy.sh`); the game server is one more small container, its
own compose project, on the same `web` Docker network. The browser connects to `wss://wyrd.martinteran.me/ws`;
Caddy terminates TLS and proxies that single path to `wyrd-server:8787`.

The server keeps all rooms in memory: redeploying it ends games in progress (clients fail to resume and go back to
the lobby). One instance is plenty (a few MB of rooms, 128 MB cap).

## Deploy / update

```sh
server/deploy-server.sh      # runs the rules + server tests, uploads, builds on the box, waits for "healthy"
```

It rsyncs `cards.js`, `engine.js`, `server/` and `server/docker-compose.prod.yml` (as `docker-compose.yml`) to
`/srv/wyrd-server/` and runs `docker compose up -d --build`. The image is built on the box (the build context is that
directory, because the server reuses `cards.js`/`engine.js`; if `engine.js` ever requires another file, add a matching
`COPY` to `server/Dockerfile`). Compose project name `wyrd-server` is unique so `--remove-orphans` can't touch other apps.
The container has no published ports, 128 MB / 0.25 CPU limits, a read-only filesystem and no capabilities.

One-time setup on a fresh box (already done): `sudo mkdir -p /srv/wyrd-server && sudo chown ubuntu:ubuntu /srv/wyrd-server`.

## Caddy route (lives in the fake-sportsbook repo)

`deploy/caddy/Caddyfile` there has, inside the `wyrd.martinteran.me` block, `handle /ws { reverse_proxy wyrd-server:8787 }`
above the static file server. Changing it needs a PR (protected `main`); merging redeploys everything and reloads Caddy.

Gotcha (fixed in fake-sportsbook #32): the Caddyfile is bind-mounted as a single file and rsync replaces it with a new
inode, so the container kept the old copy and `caddy reload --config /etc/caddy/Caddyfile` loaded stale config while the
deploy still went green. The deploy now feeds the file to `caddy reload` on stdin. If a Caddy change ever seems ignored,
compare `grep` of the file on the host vs `docker exec caddy-caddy-1 cat /etc/caddy/Caddyfile`.

## Verify

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://wyrd.martinteran.me/ws   # 426 = the server answering a plain GET
ssh ubuntu@100.30.119.10 'docker ps --filter name=wyrd-server --format "{{.Status}}"; docker logs --tail 20 wyrd-server-wyrd-server-1'
ssh ubuntu@100.30.119.10 'docker exec caddy-caddy-1 wget -qO- http://wyrd-server:8787/healthz'   # ok (not exposed publicly)
```
End to end: open the game in two browsers, "Play online", create a room in one and join with the code in the other.
Or script two `ws` clients against `wss://wyrd.martinteran.me/ws` with `Origin: https://wyrd.martinteran.me`
(needs `npm install` in `server/`).

## Configuration reference

| env | default | meaning |
|---|---|---|
| `PORT` | 8787 | listen port |
| `ALLOWED_ORIGINS` | `https://wyrd.martinteran.me,localhost,null` | comma list; `localhost` = any localhost/127.0.0.1 port, `null` = `file://` pages. Requests with no Origin header (non-browser) are allowed. Set to just the production origin in prod |
| `TRUST_PROXY` | off | `1` to read the client IP from `X-Forwarded-For` |
| `MAX_ROOMS` | 200 | new rooms are refused with `server_busy` beyond this |
| `MAX_CONN_PER_IP` | 8 | concurrent sockets per client IP (HTTP 429 on upgrade) |
| `MAX_MSG_BYTES` | 4096 | frame cap |
| `RATE_PER_SEC` / `RATE_BURST` | 20 / 30 | per-connection token bucket |
| `READY_MS` | 15000 | between-round auto-advance |
| `FORFEIT_MS` | 90000 | how long an opponent must be away before `claim` |
| `IDLE_MS` | 1800000 | room with no activity is deleted |
| `ABANDON_MS` | 600000 | room with nobody connected is deleted |
| `HEARTBEAT_MS` | 25000 | ws ping interval; unanswered pings terminate the socket |

## Operating notes

- Logs are one line per room create/join/close, no player names, no tokens.
- Update: build the new image, `docker compose up -d wyrd-server` (a few seconds of downtime; games in progress end).
- Rollback: re-tag the previous image, same command.
- Nothing is persisted, so there is nothing to back up.
