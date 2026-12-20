// Online play: browser client for the Wyrd game server (see server/PROTOCOL.md).
// UMD, no dependencies. Global `Net` in the browser, module.exports under Node.
//
//   const net = Net.connect({
//     onState(msg)    { /* msg.state is an engine-shaped, hydrated state; msg.view is the raw redacted view */ },
//     onOpponent(msg) { /* presence / name / faction / away timers */ },
//     onError(msg)    { /* { code, message } from the server, or a local 'offline' error */ },
//     onEmote(msg)    { /* { id, from } */ },
//     onStatus(status, info) { /* 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed' */ },
//   });
//   net.create({ name, faction });   // -> onJoined({code, seat, token}), then state when a friend joins
//   net.join('K7QD', { name, faction });
//
// The connection is opened lazily by create()/join(), or immediately when a saved session exists in
// sessionStorage (page refresh), in which case it sends `reconnect` and resumes the match.
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(global);
  else global.Net = factory(global);
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function (global) {
  const NAME_MAX = 20;
  const EMOTES = ['hello', 'gg', 'nice', 'oops', 'thanks', 'hurry', 'wow', 'sorry'];
  const DEFAULTS = {
    storageKey: 'wyrd.session',
    backoffBase: 500, // ms; doubles each attempt
    backoffMax: 15000,
    maxAttempts: 20, // then status 'closed' (reason 'gave_up'); call retry() or refresh to try again
    pingEvery: 20000, // app-level ping so dead links are noticed (the server answers {type:'pong'})
    deadAfter: 50000, // no message at all for this long -> drop the socket and reconnect
  };

  // ---- helpers usable on their own ----

  function defaultUrl(loc) {
    loc = loc || global.location;
    const host = loc && loc.hostname;
    if (!loc || loc.protocol === 'file:' || !host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return 'ws://localhost:8787';
    }
    return (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/ws';
  }

  // Number of cards in a zone, whether it is a real array (visible) or a {count} placeholder (hidden).
  const zoneSize = (z) => (Array.isArray(z) ? z.length : z && Number.isInteger(z.count) ? z.count : 0);

  // Turn a redacted view into something shaped like an engine state: hidden hands/decks become arrays
  // of placeholder cards { uid: <negative>, id: null, hidden: true } so `.length` and index loops keep working.
  // Render those as card backs (never call Cards.get(card.id) when card.hidden).
  function hydrate(view) {
    const s = JSON.parse(JSON.stringify(view));
    s.players.forEach((p, i) => {
      ['hand', 'deck'].forEach((zone, zi) => {
        if (p[zone] && !Array.isArray(p[zone])) {
          const n = zoneSize(p[zone]);
          p[zone] = Array.from({ length: n }, (_, k) => ({ uid: -1 - (i * 2000 + zi * 1000 + k), id: null, hidden: true }));
        }
      });
    });
    return s;
  }

  function defaultStorage() {
    try { return global.sessionStorage || null; } catch (e) { return null; }
  }
  const readSession = (storage, key) => {
    try {
      const raw = storage && storage.getItem(key);
      const s = raw && JSON.parse(raw);
      return s && typeof s.code === 'string' && typeof s.token === 'string' ? s : null;
    } catch (e) { return null; }
  };
  const savedSession = (storage = defaultStorage(), key = DEFAULTS.storageKey) => readSession(storage, key);

  const cleanProfile = (type, p) => {
    p = p || {};
    const m = { type, name: String(p.name == null ? '' : p.name).trim().slice(0, NAME_MAX), faction: p.faction };
    if (p.leader !== undefined) m.leader = p.leader;
    if (p.deck !== undefined) m.deck = p.deck;
    if (!m.name) delete m.name; // server picks "Player N"
    return m;
  };

  // ---- the client ----

  function connect(opts = {}) {
    const o = Object.assign({}, DEFAULTS, opts);
    const WS = o.WebSocket || global.WebSocket;
    const T = o.timers || {
      setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
      setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t),
    };
    const random = o.random || Math.random;
    const storage = 'storage' in o ? o.storage : defaultStorage();
    const url = o.url || defaultUrl();
    const call = (name, ...args) => { if (typeof o[name] === 'function') { try { o[name](...args); } catch (e) { if (global.console) console.error(e); } } };

    let ws = null;
    let session = readSession(storage, o.storageKey); // { code, token, seat }
    let queued = null; // create/join message waiting for the socket to open
    let attempts = 0;
    let retryTimer = null;
    let pingTimer = null;
    let lastRecv = 0;
    let intentional = false; // we closed it ourselves (or the server told us to stay away)
    let resuming = false; // a `reconnect` is in flight
    const now = o.now || Date.now;

    const client = {
      seat: session ? session.seat : null,
      code: session ? session.code : null,
      status: 'idle',
      view: null, // last redacted view
      opponent: null, // last opponent message
    };

    function setStatus(status, info) {
      if (client.status === status && !info) return;
      client.status = status;
      call('onStatus', status, info || {});
    }

    function saveSession() {
      try { storage && storage.setItem(o.storageKey, JSON.stringify(session)); } catch (e) { /* private mode */ }
    }
    function clearSession() {
      session = null; client.seat = null; client.code = null; client.view = null; client.opponent = null;
      try { storage && storage.removeItem(o.storageKey); } catch (e) { /* ignore */ }
    }

    function stopTimers() {
      if (pingTimer != null) T.clearInterval(pingTimer);
      pingTimer = null;
      if (retryTimer != null) T.clearTimeout(retryTimer);
      retryTimer = null;
    }

    function rawSend(obj) {
      if (!ws || ws.readyState !== 1) return false;
      try { ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
    }

    function open() {
      if (ws) return;
      if (!WS) { call('onError', { type: 'error', code: 'unsupported', message: 'WebSocket is not available' }); return; }
      intentional = false;
      setStatus(attempts > 0 ? 'reconnecting' : 'connecting', { attempt: attempts });
      let sock;
      try { sock = new WS(url); } catch (e) { sock = null; }
      if (!sock) { onClose(null); return; }
      ws = sock;
      sock.onopen = () => {
        if (ws !== sock) return;
        lastRecv = now();
        setStatus('open');
        pingTimer = T.setInterval(() => {
          if (now() - lastRecv > o.deadAfter) { try { sock.close(); } catch (e) { /* ignore */ } onClose(sock); return; }
          rawSend({ type: 'ping' });
        }, o.pingEvery);
        if (queued) { const q = queued; queued = null; rawSend(q); }
        else if (session) { resuming = true; rawSend({ type: 'reconnect', code: session.code, token: session.token }); }
      };
      sock.onmessage = (ev) => {
        if (ws !== sock) return;
        lastRecv = now();
        let m;
        try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch (e) { return; }
        if (m && typeof m === 'object') onServerMessage(m);
      };
      sock.onerror = () => { /* the close event follows */ };
      sock.onclose = () => onClose(sock);
    }

    function onClose(sock) {
      if (sock && ws !== sock) return;
      if (pingTimer != null) T.clearInterval(pingTimer);
      pingTimer = null;
      ws = null;
      resuming = false;
      if (queued) { // create/join never made it out
        queued = null;
        call('onError', { type: 'error', code: 'offline', message: 'Could not reach the game server' });
      }
      if (intentional) { setStatus(session ? 'closed' : 'idle', { reason: 'closed' }); return; }
      if (!session) { setStatus('idle', { reason: 'dropped' }); return; }
      scheduleReconnect();
    }

    function scheduleReconnect() {
      attempts++;
      if (attempts > o.maxAttempts) {
        attempts = 0;
        setStatus('closed', { reason: 'gave_up' });
        return;
      }
      const base = Math.min(o.backoffMax, o.backoffBase * Math.pow(2, attempts - 1));
      const delay = Math.round(base * (0.8 + random() * 0.4));
      setStatus('reconnecting', { attempt: attempts, delay });
      retryTimer = T.setTimeout(() => { retryTimer = null; open(); }, delay);
    }

    function onServerMessage(m) {
      switch (m.type) {
        case 'joined':
          resuming = false;
          attempts = 0;
          session = { code: m.code, token: m.token, seat: m.seat };
          client.code = m.code; client.seat = m.seat;
          saveSession();
          call('onJoined', m);
          break;
        case 'state':
          client.view = m.view;
          client.seat = m.you;
          call('onState', Object.assign({}, m, { state: hydrate(m.view) }));
          break;
        case 'opponent':
          client.opponent = m;
          call('onOpponent', Object.assign({}, m, { receivedAt: now(), claimAt: m.claimInMs == null ? null : now() + m.claimInMs }));
          break;
        case 'emote': call('onEmote', m); break;
        case 'pong': break;
        case 'closed':
          clearSession();
          if (m.reason === 'replaced') { intentional = true; stopTimers(); }
          call('onClosed', { reason: m.reason });
          break;
        case 'error':
          if (resuming && (m.code === 'bad_token' || m.code === 'no_such_room')) {
            resuming = false;
            clearSession();
            call('onClosed', { reason: 'session_lost' });
          }
          call('onError', m);
          break;
        default: break;
      }
    }

    function ensureOpen() {
      if (!ws) { stopTimers(); open(); }
    }

    function send(obj) {
      if (rawSend(obj)) return true;
      call('onError', { type: 'error', code: 'offline', message: 'Not connected to the game server' });
      return false;
    }

    // ---- public API ----
    Object.assign(client, {
      url,
      create(profile) {
        queued = cleanProfile('create', profile);
        if (ws && ws.readyState === 1) { const q = queued; queued = null; return rawSend(q); }
        ensureOpen();
        return true;
      },
      join(code, profile) {
        queued = Object.assign(cleanProfile('join', profile), { code: String(code == null ? '' : code).trim().toUpperCase() });
        if (ws && ws.readyState === 1) { const q = queued; queued = null; return rawSend(q); }
        ensureOpen();
        return true;
      },
      action(action) { return send({ type: 'action', action }); },
      medic(uid) { return send({ type: 'medic', uid: uid == null ? null : uid }); },
      ready() { return send({ type: 'ready' }); },
      // Optional profile lets the player switch faction / leader / deck for the next game.
      rematch(profile) { return send(profile ? cleanProfile('rematch', profile) : { type: 'rematch' }); },
      emote(id) { return send({ type: 'emote', id }); },
      claim() { return send({ type: 'claim' }); }, // opponent has been away long enough: take the win
      // Leave the room for good (the opponent is told). Forgets the saved session.
      leave() {
        rawSend({ type: 'leave' });
        clearSession();
        queued = null;
        stopTimers();
      },
      // Drop the socket but keep the session, so a refresh (or retry()) resumes the match.
      close() {
        intentional = true;
        stopTimers();
        const s = ws;
        if (s) { try { s.close(); } catch (e) { /* ignore */ } onClose(s); }
        else setStatus(session ? 'closed' : 'idle', { reason: 'closed' });
      },
      // Try to reach the server now (after 'closed' / gave_up, or to skip a backoff wait).
      retry() {
        attempts = 0;
        stopTimers();
        if (ws) return;
        if (session) open();
      },
      session() { return session ? Object.assign({}, session) : null; },
    });

    if (session || o.eager) open(); // refresh mid-match: resume straight away
    return client;
  }

  return { connect, defaultUrl, hydrate, zoneSize, savedSession, EMOTES, NAME_MAX };
});
