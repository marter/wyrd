# Deploying the Wyrd game server (instructions only, nothing here has been run)

Target: the existing shared Lightsail box (`martinteran-server`). Caddy already runs there in docker compose
(config in the `marter/fake-sportsbook` repo under `deploy/caddy/`) and serves the static game from `/srv/wyrd`
at https://wyrd.martinteran.me. The game server is one more small container next to it. The browser connects to
`wss://wyrd.martinteran.me/ws`; Caddy terminates TLS and proxies that single path.

The server keeps all rooms in memory: restarting it ends games in progress (clients will fail to resume and go
back to the lobby). One instance is enough: 200 rooms at ~20 KB each is a few MB, the cap is 128 MB.

## 1. Build the image

The server reuses `cards.js` and `engine.js` from the repo root, so build with the **repo root as context**:

```sh
cd wyrd
node test.js && (cd server && npm install && npm test)    # rules + server tests
docker build -f server/Dockerfile -t wyrd-server:latest .
```

On the box either build it there (clone/rsync the repo, run the same `docker build`) or build locally and
`docker save wyrd-server:latest | gzip | ssh ubuntu@<box> 'gunzip | docker load'`. If the box is small, prefer
the save/load route; building on a 512 MB instance can be slow.
If `engine.js` ever requires another file than `cards.js`, add a matching `COPY` line to `server/Dockerfile`.

## 2. docker compose service

Add to the compose file that already contains Caddy (same file, same default network, so the name `wyrd-server`
resolves from Caddy):

```yaml
  wyrd-server:
    image: wyrd-server:latest
    restart: unless-stopped
    mem_limit: 128m
    cpus: 0.25
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    environment:
      PORT: "8787"
      ALLOWED_ORIGINS: "https://wyrd.martinteran.me"
      TRUST_PROXY: "1"          # use the client IP Caddy puts at the end of X-Forwarded-For
      NODE_OPTIONS: "--max-old-space-size=96"
    # no `ports:` - only Caddy talks to it over the compose network
    logging:
      driver: json-file
      options: { max-size: "5m", max-file: "3" }
```

The image has its own HEALTHCHECK (`GET /healthz`). `docker compose ps` shows `healthy` once it is up.
Do **not** publish 8787 on the host and keep it out of the Lightsail firewall.

`TRUST_PROXY=1` is only safe because the container is reachable solely through Caddy. Without it every player
would share Caddy's IP and the per-IP caps (8 connections, 10 failed joins/minute) would hit everybody at once.

## 3. Caddy: proxy `/ws`

In the site block for `wyrd.martinteran.me` (in the fake-sportsbook repo's Caddyfile, edited there, not here), put
the proxy **before** the file server:

```caddyfile
wyrd.martinteran.me {
	encode zstd gzip

	handle /ws {
		reverse_proxy wyrd-server:8787 {
			# WebSocket upgrade is automatic. Keep idle sockets open longer than the app heartbeat (25 s).
			transport http {
				read_timeout 0
			}
		}
	}

	handle {
		root * /srv/wyrd
		file_server
	}
}
```

Caddy sets `X-Forwarded-For` itself, and the server's origin check sees the browser's `Origin: https://wyrd.martinteran.me`.
Reload without downtime: `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`.

Alternative: a separate subdomain (`play.martinteran.me` -> `reverse_proxy wyrd-server:8787`). That needs a new DNS
record, and the client must be given `url: 'wss://play.martinteran.me/ws'` instead of the same-host default
(`ALLOWED_ORIGINS` is unchanged: the browser's Origin is still the game page). The same-host path avoids DNS changes.

## 4. Ship the client files

`net.js` is a normal static file. Add `<script src="net.js"></script>` to `index.html`, then run `./deploy.sh` as
usual (rsync excludes only `deploy.sh`, README, `test*.js`; note that the `server/` folder would be uploaded to
`/srv/wyrd` too, so add `--exclude server` to `deploy.sh`'s rsync line when you wire this up).

## 5. Verify

```sh
curl -s https://wyrd.martinteran.me/ws -i          # 426 Upgrade Required from the server is the expected answer to a plain GET
docker compose logs --tail=50 wyrd-server
# end to end from your laptop (needs `npm install` in server/):
node -e "const W=require('./server/node_modules/ws');const w=new W('wss://wyrd.martinteran.me/ws',{origin:'https://wyrd.martinteran.me'});w.on('open',()=>w.send(JSON.stringify({type:'create',faction:'north'})));w.on('message',d=>{console.log(String(d));process.exit()})"
```

`/healthz` is served by the container only; Caddy does not expose it. Check it from the box:
`docker compose exec wyrd-server wget -qO- http://127.0.0.1:8787/healthz`.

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
