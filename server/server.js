'use strict';
// Wyrd game server: HTTP /healthz + WebSocket at /ws. See PROTOCOL.md.
//   node server.js        (PORT, ALLOWED_ORIGINS, TRUST_PROXY, ... see loadConfig)
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { Room, ProtoError, parseProfile, CODE_ALPHABET } = require('./room');

const DEFAULT_ORIGINS = 'https://wyrd.martinteran.me,localhost,null';

function loadConfig(env = process.env, overrides = {}) {
  const num = (k, d) => {
    const v = Number(env[k]);
    return Number.isFinite(v) && env[k] !== undefined && env[k] !== '' ? v : d;
  };
  return {
    port: num('PORT', 8787),
    host: env.HOST || '0.0.0.0',
    maxRooms: num('MAX_ROOMS', 200),
    maxConnPerIp: num('MAX_CONN_PER_IP', 8),
    maxMsgBytes: num('MAX_MSG_BYTES', 4096),
    ratePerSec: num('RATE_PER_SEC', 20), // sustained messages / second / connection
    rateBurst: num('RATE_BURST', 30),
    readyMs: num('READY_MS', 15_000),
    forfeitMs: num('FORFEIT_MS', 90_000),
    idleMs: num('IDLE_MS', 30 * 60_000), // room with no activity at all
    abandonMs: num('ABANDON_MS', 10 * 60_000), // room where nobody is connected
    lobbyMs: num('LOBBY_MS', 2 * 60_000), // connection that never created / joined anything
    heartbeatMs: num('HEARTBEAT_MS', 25_000),
    sweepMs: num('SWEEP_MS', 30_000),
    joinFailLimit: num('JOIN_FAIL_LIMIT', 10), // failed join / reconnect attempts per IP per minute
    trustProxy: /^(1|true|yes)$/i.test(env.TRUST_PROXY || ''),
    allowedOrigins: (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((s) => s.trim()).filter(Boolean),
    seedFn: null, // tests inject deterministic seeds; production uses crypto.randomInt
    ...overrides,
  };
}

function originAllowed(origin, list) {
  if (origin === undefined) return true; // not a browser (browsers always send Origin); no cookies are involved
  if (list.includes(origin)) return true;
  if (origin === 'null') return list.includes('null'); // file:// pages
  if (list.includes('localhost')) {
    try {
      const u = new URL(origin);
      return (u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    } catch { return false; }
  }
  return false;
}

function clientIp(req, trustProxy) {
  let ip = req.socket.remoteAddress || '?';
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff) ip = xff.split(',').pop().trim() || ip; // the hop our proxy appended
  }
  return ip.replace(/^::ffff:/, '');
}

function createServer(overrides = {}, env = process.env) {
  const cfg = loadConfig(env, overrides);
  const rooms = new Map();
  const ipConns = new Map(); // ip -> open connection count
  const ipFails = new Map(); // ip -> { n, reset }
  const conns = new Set();
  const now = () => Date.now();
  const log = cfg.quiet ? () => {} : (...a) => console.log(new Date().toISOString(), ...a);

  const httpServer = http.createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/healthz/') {
      res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
      return res.end('ok\n');
    }
    if (req.url === '/ws') { // plain GET to the websocket path
      res.writeHead(426, { 'content-type': 'text/plain', upgrade: 'websocket' });
      return res.end('upgrade required\n');
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found\n');
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: cfg.maxMsgBytes });

  httpServer.on('upgrade', (req, socket, head) => {
    const deny = (status, text) => {
      socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    let path;
    try { path = new URL(req.url, 'http://x').pathname; } catch { return deny(400, 'Bad Request'); }
    if (path !== '/ws' && path !== '/') return deny(404, 'Not Found');
    if (!originAllowed(req.headers.origin, cfg.allowedOrigins)) return deny(403, 'Forbidden');
    const ip = clientIp(req, cfg.trustProxy);
    if ((ipConns.get(ip) || 0) >= cfg.maxConnPerIp) return deny(429, 'Too Many Requests');
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, ip));
  });

  // ---- per-IP bookkeeping ----
  function noteFail(ip) {
    const t = now();
    let f = ipFails.get(ip);
    if (!f || f.reset < t) { f = { n: 0, reset: t + 60_000 }; ipFails.set(ip, f); }
    f.n++;
  }
  const blocked = (ip) => {
    const f = ipFails.get(ip);
    return !!f && f.reset > now() && f.n >= cfg.joinFailLimit;
  };

  // ---- connections ----
  function onConnection(ws, ip) {
    ipConns.set(ip, (ipConns.get(ip) || 0) + 1);
    const conn = {
      ws, ip, room: null, seat: -1, alive: true, openedAt: now(),
      tokens: cfg.rateBurst, tokenAt: now(), strikes: 0,
      send(obj) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > 1_000_000) return ws.terminate(); // client is not reading
        ws.send(JSON.stringify(obj));
      },
      detachRoom() { conn.room = null; conn.seat = -1; },
    };
    conns.add(conn);
    ws.on('pong', () => { conn.alive = true; });
    ws.on('message', (data, isBinary) => onMessage(conn, data, isBinary));
    ws.on('error', () => {});
    ws.on('close', () => {
      conns.delete(conn);
      const n = (ipConns.get(ip) || 1) - 1;
      if (n <= 0) ipConns.delete(ip); else ipConns.set(ip, n);
      if (conn.room) conn.room.detach(conn.seat, conn);
      conn.detachRoom();
    });
  }

  const err = (conn, code, message) => conn.send({ type: 'error', code, message });

  function allow(conn) {
    const t = now();
    conn.tokens = Math.min(cfg.rateBurst, conn.tokens + ((t - conn.tokenAt) / 1000) * cfg.ratePerSec);
    conn.tokenAt = t;
    if (conn.tokens < 1) return false;
    conn.tokens -= 1;
    return true;
  }

  function onMessage(conn, data, isBinary) {
    if (!allow(conn)) {
      err(conn, 'rate_limited', 'Slow down');
      if (++conn.strikes > 100) conn.ws.close(1008, 'rate limit');
      return;
    }
    let msg;
    try {
      if (isBinary) throw new Error('binary');
      msg = JSON.parse(data.toString('utf8'));
      if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') throw new Error('shape');
    } catch {
      return err(conn, 'bad_message', 'Messages must be JSON objects with a string "type"');
    }
    try {
      dispatch(conn, msg);
    } catch (e) {
      if (e instanceof ProtoError) return err(conn, e.code, e.message);
      log('internal error', e && e.stack);
      err(conn, 'internal', 'Internal error');
    }
  }

  function dispatch(conn, msg) {
    switch (msg.type) {
      case 'ping': return conn.send({ type: 'pong' });
      case 'create': return onCreate(conn, msg);
      case 'join': return onJoin(conn, msg);
      case 'reconnect': return onReconnect(conn, msg);
      case 'leave': return onLeave(conn);
      default:
        if (!conn.room) throw new ProtoError('not_in_room', 'Create or join a room first');
        return conn.room.handle(conn.seat, msg);
    }
  }

  function newCode() {
    for (let i = 0; i < 100; i++) {
      let c = '';
      for (let j = 0; j < 4; j++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
    throw new ProtoError('server_busy', 'Could not allocate a room code');
  }

  function onCreate(conn, msg) {
    if (conn.room) throw new ProtoError('already_in_room', 'Leave your current room first');
    if (rooms.size >= cfg.maxRooms) throw new ProtoError('server_busy', 'The server is full, try again later');
    const profile = parseProfile(msg, 'Player 1');
    const room = new Room(newCode(), cfg, { now, seedFn: cfg.seedFn });
    const token = room.addSeat(0, profile, conn);
    rooms.set(room.code, room);
    conn.room = room; conn.seat = 0;
    log('room created', room.code);
    conn.send({ type: 'joined', code: room.code, seat: 0, token, resumed: false });
    room.sendOpponent(0);
  }

  function onJoin(conn, msg) {
    if (conn.room) throw new ProtoError('already_in_room', 'Leave your current room first');
    if (blocked(conn.ip)) throw new ProtoError('rate_limited', 'Too many failed attempts, wait a minute');
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    const profile = parseProfile(msg, 'Player 2');
    const room = /^[A-Z0-9]{4}$/.test(code) ? rooms.get(code) : null;
    if (!room || room.closed) { noteFail(conn.ip); throw new ProtoError('no_such_room', 'No room with that code'); }
    if (room.seats[1]) throw new ProtoError('room_full', 'That room is full');
    room.preflight(profile);
    const token = room.addSeat(1, profile, conn);
    conn.room = room; conn.seat = 1;
    log('room joined', room.code);
    conn.send({ type: 'joined', code: room.code, seat: 1, token, resumed: false });
    try { room.begin(); } catch (e) { // the engine refused these settings: nobody has been told a game exists
      room.seats[1] = null; conn.detachRoom();
      throw e instanceof ProtoError ? e : new ProtoError('bad_deck', String(e.message).slice(0, 120));
    }
  }

  function onReconnect(conn, msg) {
    if (conn.room) throw new ProtoError('already_in_room', 'Already in a room');
    if (blocked(conn.ip)) throw new ProtoError('rate_limited', 'Too many failed attempts, wait a minute');
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    const room = /^[A-Z0-9]{4}$/.test(code) ? rooms.get(code) : null;
    const seat = room && !room.closed ? room.findSeatByToken(msg.token) : -1;
    if (seat < 0) { noteFail(conn.ip); throw new ProtoError('bad_token', 'Cannot resume: the room is gone or the token is wrong'); }
    const old = room.seats[seat].conn;
    if (old && old !== conn) {
      old.send({ type: 'closed', reason: 'replaced' });
      old.detachRoom();
      old.ws.close(4000, 'replaced');
    }
    room.attach(seat, conn);
    conn.room = room; conn.seat = seat;
    conn.send({ type: 'joined', code: room.code, seat, token: room.seats[seat].token, resumed: true });
    room.sendOpponent(seat);
    room.sendOpponent(1 - seat);
    room.sendState(seat);
  }

  function onLeave(conn) {
    const room = conn.room;
    if (!room) return;
    const seat = conn.seat;
    room.destroy('opponent_left', seat);
    rooms.delete(room.code);
    log('room closed (leave)', room.code);
  }

  // ---- housekeeping ----
  function removeRoom(room, reason) {
    room.destroy(reason);
    rooms.delete(room.code);
    log('room closed', room.code, reason);
  }

  const sweeper = setInterval(() => {
    const t = now();
    for (const room of [...rooms.values()]) {
      if (t - room.lastActive > cfg.idleMs) removeRoom(room, 'idle');
      else if (!room.anyConnected() && t - room.lastActive > cfg.abandonMs) removeRoom(room, 'abandoned');
    }
    for (const c of conns) {
      if (!c.room && t - c.openedAt > cfg.lobbyMs) c.ws.close(4008, 'idle');
    }
    for (const [ip, f] of ipFails) if (f.reset < t) ipFails.delete(ip);
  }, cfg.sweepMs);

  const heartbeat = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { /* socket already going away */ }
    }
  }, cfg.heartbeatMs);
  sweeper.unref(); heartbeat.unref();

  function listen(port = cfg.port, host = cfg.host) {
    return new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        httpServer.off('error', reject);
        resolve(httpServer.address().port);
      });
    });
  }

  function close() {
    clearInterval(sweeper); clearInterval(heartbeat);
    for (const room of [...rooms.values()]) removeRoom(room, 'server_shutdown');
    for (const c of conns) c.ws.close(1001, 'server shutdown');
    return new Promise((resolve) => {
      setTimeout(() => { for (const c of conns) c.ws.terminate(); }, 500).unref();
      wss.close(() => httpServer.close(() => resolve()));
      if (httpServer.closeAllConnections) httpServer.closeAllConnections();
    });
  }

  return { cfg, rooms, conns, httpServer, wss, listen, close };
}

module.exports = { createServer, loadConfig, originAllowed, clientIp };

if (require.main === module) {
  const srv = createServer();
  srv.listen().then((port) => {
    console.log(`wyrd-server listening on :${port}  (origins: ${srv.cfg.allowedOrigins.join(', ')})`);
  });
  const stop = () => srv.close().then(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
