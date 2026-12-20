// Run with: node test-net.js
// Unit tests against a fake WebSocket, plus (if server/node_modules is installed) an end-to-end
// round against the real server on an ephemeral port.
const assert = require('assert');
const Net = require('./net');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- fakes
class FakeWS {
  constructor(url) {
    this.url = url; this.readyState = 0; this.sent = [];
    FakeWS.instances.push(this);
  }
  send(d) { assert.strictEqual(this.readyState, 1, 'send on a socket that is not open'); this.sent.push(JSON.parse(d)); }
  close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose && this.onclose({}), 0); }
  // test controls
  _open() { this.readyState = 1; this.onopen && this.onopen({}); }
  _recv(obj) { this.onmessage && this.onmessage({ data: JSON.stringify(obj) }); }
  _drop() { this.readyState = 3; this.onclose && this.onclose({}); }
  get last() { return this.sent[this.sent.length - 1]; }
}
FakeWS.instances = [];
const lastWS = () => FakeWS.instances[FakeWS.instances.length - 1];

function fakeClock() {
  let t = 0; let id = 0; const q = new Map();
  const api = {
    now: () => t,
    timers: {
      setTimeout: (f, ms) => { q.set(++id, { f, at: t + ms }); return id; },
      clearTimeout: (i) => q.delete(i),
      setInterval: (f, ms) => { q.set(++id, { f, at: t + ms, every: ms }); return id; },
      clearInterval: (i) => q.delete(i),
    },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let best = null;
        for (const [i, e] of q) if (e.at <= end && (!best || e.at < best.e.at)) best = { i, e };
        if (!best) break;
        t = best.e.at;
        if (best.e.every) best.e.at += best.e.every; else q.delete(best.i);
        best.e.f();
      }
      t = end;
    },
  };
  return api;
}

function memStorage(initial) {
  const m = new Map(Object.entries(initial || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

function make(extra = {}) {
  FakeWS.instances.length = 0;
  const clock = fakeClock();
  const log = { state: [], opp: [], err: [], emote: [], status: [], joined: [], closed: [] };
  const storage = 'storage' in extra ? extra.storage : memStorage();
  const client = Net.connect(Object.assign({
    url: 'ws://test/ws', WebSocket: FakeWS, timers: clock.timers, now: clock.now, random: () => 0.5, storage,
    onState: (m) => log.state.push(m), onOpponent: (m) => log.opp.push(m), onError: (m) => log.err.push(m),
    onEmote: (m) => log.emote.push(m), onStatus: (s, i) => log.status.push([s, i]),
    onJoined: (m) => log.joined.push(m), onClosed: (m) => log.closed.push(m),
  }, extra));
  return { client, clock, log, storage };
}
const statuses = (log) => log.status.map((s) => s[0]);

const sampleView = (you = 0) => ({
  you, phase: 'playing', turn: 0, round: 1, pending: null, log: [],
  players: [0, 1].map((i) => ({
    name: 'P' + i, faction: 'north', lives: 2, passed: false, graveyard: [],
    board: { melee: [], ranged: [], siege: [] }, horn: { melee: null, ranged: null, siege: null },
    hand: i === you ? [{ uid: 5, id: 'kael' }, { uid: 6, id: 'horn' }] : { count: 3, hidden: true },
    deck: { count: 4, hidden: true },
  })),
});

// ---------------------------------------------------------------- unit tests
test('defaultUrl follows the page location', () => {
  assert.strictEqual(Net.defaultUrl({ protocol: 'https:', host: 'wyrd.martinteran.me', hostname: 'wyrd.martinteran.me' }), 'wss://wyrd.martinteran.me/ws');
  assert.strictEqual(Net.defaultUrl({ protocol: 'http:', host: 'example.com:8080', hostname: 'example.com' }), 'ws://example.com:8080/ws');
  assert.strictEqual(Net.defaultUrl({ protocol: 'http:', host: 'localhost:8000', hostname: 'localhost' }), 'ws://localhost:8787');
  assert.strictEqual(Net.defaultUrl({ protocol: 'https:', host: 'localhost:8443', hostname: 'localhost' }), 'ws://localhost:8787');
  assert.strictEqual(Net.defaultUrl({ protocol: 'file:', host: '', hostname: '' }), 'ws://localhost:8787');
  assert.strictEqual(Net.defaultUrl(null), 'ws://localhost:8787'.replace('localhost', 'localhost'));
});

test('hydrate turns hidden zones into placeholder arrays and keeps own cards', () => {
  const v = sampleView(1);
  const s = Net.hydrate(v);
  assert.strictEqual(s.players[0].hand.length, 3);
  assert(s.players[0].hand.every((c) => c.hidden && c.id === null && c.uid < 0));
  assert.strictEqual(s.players[0].deck.length, 4);
  assert.strictEqual(s.players[1].hand.length, 2);
  assert.deepStrictEqual(s.players[1].hand[0], { uid: 5, id: 'kael' });
  const uids = [...s.players[0].hand, ...s.players[0].deck, ...s.players[1].deck].map((c) => c.uid);
  assert.strictEqual(new Set(uids).size, uids.length, 'placeholder uids are unique');
  assert.strictEqual(Array.isArray(v.players[0].hand), false, 'input untouched');
  assert.strictEqual(Net.zoneSize(v.players[0].hand), 3);
  assert.strictEqual(Net.zoneSize(v.players[1].hand), 2);
});

test('create is queued until the socket opens, then encoded and validated', () => {
  const { client, log, storage } = make();
  assert.strictEqual(FakeWS.instances.length, 0, 'lazy: no socket until needed');
  client.create({ name: '  ' + 'N'.repeat(30) + '  ', faction: 'north', leader: 'x' });
  assert.strictEqual(FakeWS.instances.length, 1);
  assert.strictEqual(client.status, 'connecting');
  lastWS()._open();
  assert.deepStrictEqual(lastWS().sent, [{ type: 'create', name: 'N'.repeat(20), faction: 'north', leader: 'x' }]);
  lastWS()._recv({ type: 'joined', code: 'K7QD', seat: 0, token: 'a'.repeat(32), resumed: false });
  assert.strictEqual(client.seat, 0); assert.strictEqual(client.code, 'K7QD');
  assert.strictEqual(log.joined.length, 1);
  assert.deepStrictEqual(JSON.parse(storage.getItem('wyrd.session')), { code: 'K7QD', token: 'a'.repeat(32), seat: 0 });
  assert.deepStrictEqual(Net.savedSession(storage), { code: 'K7QD', token: 'a'.repeat(32), seat: 0 });
  assert.deepStrictEqual(statuses(log), ['connecting', 'open']);
});

test('all outgoing messages are encoded the way the protocol says', () => {
  const { client } = make();
  client.join(' k7qd ', { name: 'Bob', faction: 'monsters', deck: ['ghoul'] });
  lastWS()._open();
  assert.deepStrictEqual(lastWS().last, { type: 'join', name: 'Bob', faction: 'monsters', deck: ['ghoul'], code: 'K7QD' });
  assert(client.action({ type: 'play', card: 7, row: 'melee' }));
  assert.deepStrictEqual(lastWS().last, { type: 'action', action: { type: 'play', card: 7, row: 'melee' } });
  client.action({ type: 'pass' });
  assert.deepStrictEqual(lastWS().last, { type: 'action', action: { type: 'pass' } });
  client.medic(12); assert.deepStrictEqual(lastWS().last, { type: 'medic', uid: 12 });
  client.medic(null); assert.deepStrictEqual(lastWS().last, { type: 'medic', uid: null });
  client.medic(); assert.deepStrictEqual(lastWS().last, { type: 'medic', uid: null });
  client.ready(); assert.deepStrictEqual(lastWS().last, { type: 'ready' });
  client.rematch(); assert.deepStrictEqual(lastWS().last, { type: 'rematch' });
  client.rematch({ faction: 'north' }); assert.deepStrictEqual(lastWS().last, { type: 'rematch', faction: 'north' });
  client.emote('gg'); assert.deepStrictEqual(lastWS().last, { type: 'emote', id: 'gg' });
  client.claim(); assert.deepStrictEqual(lastWS().last, { type: 'claim' });
});

test('incoming messages reach the callbacks; state is hydrated', () => {
  const { client, log } = make();
  client.create({ name: 'A', faction: 'north' });
  lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 1, token: 'b'.repeat(32), resumed: false });
  lastWS()._recv({ type: 'opponent', present: true, connected: true, name: 'Zed', faction: 'monsters', claimInMs: null });
  lastWS()._recv({ type: 'state', code: 'ABCD', you: 1, seq: 3, view: sampleView(1), events: ['x'], wait: { ready: [false, false], rematch: [false, false], readyMs: null } });
  lastWS()._recv({ type: 'emote', id: 'gg', from: 0 });
  lastWS()._recv({ type: 'error', code: 'illegal', message: 'nope' });
  lastWS()._recv({ type: 'pong' });
  lastWS()._recv({ type: 'mystery' });
  assert.strictEqual(log.opp[0].name, 'Zed');
  assert.strictEqual(log.state[0].you, 1);
  assert.strictEqual(log.state[0].state.players[0].hand.length, 3);
  assert.strictEqual(log.state[0].view.players[0].hand.count, 3);
  assert.deepStrictEqual(log.state[0].events, ['x']);
  assert.strictEqual(client.view.you, 1);
  assert.deepStrictEqual(log.emote, [{ type: 'emote', id: 'gg', from: 0 }]);
  assert.strictEqual(log.err[0].code, 'illegal');
  // junk frames are ignored
  lastWS().onmessage({ data: 'not json' });
  lastWS().onmessage({ data: '5' });
  assert.strictEqual(log.err.length, 1);
});

test('sending while offline reports an error instead of throwing', () => {
  const { client, log } = make();
  assert.strictEqual(client.action({ type: 'pass' }), false);
  assert.strictEqual(log.err[0].code, 'offline');
  client.create({ faction: 'north' });
  lastWS()._drop(); // never opened
  assert.strictEqual(log.err[1].code, 'offline');
  assert.strictEqual(client.status, 'idle');
});

test('reconnect: exponential backoff, resume with token, backoff resets after joined', () => {
  const { client, clock, log } = make({ backoffBase: 500, backoffMax: 4000 });
  client.create({ name: 'A', faction: 'north' });
  lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'c'.repeat(32), resumed: false });
  const first = FakeWS.instances.length;

  lastWS()._drop(); // connection lost mid-game
  assert.strictEqual(client.status, 'reconnecting');
  assert.deepStrictEqual(log.status.slice(-1)[0], ['reconnecting', { attempt: 1, delay: 500 }]);
  clock.advance(499); assert.strictEqual(FakeWS.instances.length, first);
  clock.advance(1); assert.strictEqual(FakeWS.instances.length, first + 1);

  // new socket fails before opening -> next delay doubles, then caps
  const delays = [];
  for (let i = 0; i < 4; i++) {
    lastWS()._drop();
    delays.push(log.status.slice(-1)[0][1].delay);
    clock.advance(delays[delays.length - 1]);
  }
  assert.deepStrictEqual(delays, [1000, 2000, 4000, 4000]);

  lastWS()._open();
  assert.deepStrictEqual(lastWS().sent, [{ type: 'reconnect', code: 'ABCD', token: 'c'.repeat(32) }]);
  assert.strictEqual(client.status, 'open');
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'c'.repeat(32), resumed: true });
  lastWS()._recv({ type: 'state', code: 'ABCD', you: 0, seq: 9, view: sampleView(0), events: [], wait: {} });
  assert.strictEqual(log.state.length, 1);

  lastWS()._drop(); // attempts were reset by `joined`
  assert.deepStrictEqual(log.status.slice(-1)[0], ['reconnecting', { attempt: 1, delay: 500 }]);
});

test('jitter stays within +-20% and uses the injected random', () => {
  const c = make({ random: () => 0, storage: memStorage({ 'wyrd.session': JSON.stringify({ code: 'ABCD', token: 'd'.repeat(32), seat: 0 }) }) });
  lastWS()._open(); lastWS()._drop();
  assert.strictEqual(c.log.status.slice(-1)[0][1].delay, 400);
  const hi = make({ random: () => 1, storage: memStorage({ 'wyrd.session': JSON.stringify({ code: 'ABCD', token: 'd'.repeat(32), seat: 0 }) }) });
  lastWS()._open(); lastWS()._drop();
  assert.strictEqual(hi.log.status.slice(-1)[0][1].delay, 600);
});

test('gives up after maxAttempts; retry() tries again with a fresh budget', () => {
  const sess = memStorage({ 'wyrd.session': JSON.stringify({ code: 'ABCD', token: 'e'.repeat(32), seat: 1 }) });
  const { client, clock, log } = make({ storage: sess, maxAttempts: 3, backoffBase: 100 });
  assert.strictEqual(FakeWS.instances.length, 1, 'saved session -> connects straight away');
  for (let i = 0; i < 3; i++) { lastWS()._drop(); clock.advance(10000); }
  lastWS()._drop();
  assert.deepStrictEqual(log.status.slice(-1)[0], ['closed', { reason: 'gave_up' }]);
  const n = FakeWS.instances.length;
  clock.advance(100000); assert.strictEqual(FakeWS.instances.length, n, 'no more attempts');
  assert(sess.getItem('wyrd.session'), 'session kept so a manual retry / refresh can still resume');
  client.retry();
  assert.strictEqual(FakeWS.instances.length, n + 1);
});

test('page refresh: a saved session reconnects immediately and resumes', () => {
  const store = memStorage({ 'wyrd.session': JSON.stringify({ code: 'ZZ22', token: 'f'.repeat(32), seat: 1 }) });
  const { client, log } = make({ storage: store });
  assert.strictEqual(client.code, 'ZZ22'); assert.strictEqual(client.seat, 1);
  lastWS()._open();
  assert.deepStrictEqual(lastWS().sent, [{ type: 'reconnect', code: 'ZZ22', token: 'f'.repeat(32) }]);
  lastWS()._recv({ type: 'joined', code: 'ZZ22', seat: 1, token: 'f'.repeat(32), resumed: true });
  assert.strictEqual(log.joined[0].resumed, true);
});

test('a dead session (bad_token) is forgotten and not retried', () => {
  const store = memStorage({ 'wyrd.session': JSON.stringify({ code: 'ZZ22', token: 'f'.repeat(32), seat: 1 }) });
  const { client, clock, log } = make({ storage: store });
  lastWS()._open();
  lastWS()._recv({ type: 'error', code: 'bad_token', message: 'gone' });
  assert.strictEqual(store.getItem('wyrd.session'), null);
  assert.deepStrictEqual(log.closed, [{ reason: 'session_lost' }]);
  assert.strictEqual(log.err[0].code, 'bad_token');
  assert.strictEqual(client.code, null);
  lastWS()._drop();
  clock.advance(60000);
  assert.strictEqual(FakeWS.instances.length, 1, 'no reconnect loop without a session');
});

test('server `closed` ends the session; `replaced` does not reconnect', () => {
  const a = make();
  a.client.create({ faction: 'north' }); lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'a'.repeat(32), resumed: false });
  lastWS()._recv({ type: 'closed', reason: 'opponent_left' });
  assert.deepStrictEqual(a.log.closed, [{ reason: 'opponent_left' }]);
  assert.strictEqual(a.storage.getItem('wyrd.session'), null);
  assert.strictEqual(a.client.status, 'open', 'socket stays open for a new room');
  a.client.create({ faction: 'north' });
  assert.strictEqual(lastWS().last.type, 'create');

  const b = make();
  b.client.create({ faction: 'north' }); lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'a'.repeat(32), resumed: false });
  const n = FakeWS.instances.length;
  lastWS()._recv({ type: 'closed', reason: 'replaced' });
  lastWS()._drop();
  b.clock.advance(60000);
  assert.strictEqual(FakeWS.instances.length, n, 'another tab took the seat; stay away');
});

test('leave tells the server and forgets the session; close keeps it', () => {
  const a = make();
  a.client.create({ faction: 'north' }); lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'a'.repeat(32), resumed: false });
  a.client.leave();
  assert.deepStrictEqual(lastWS().last, { type: 'leave' });
  assert.strictEqual(a.storage.getItem('wyrd.session'), null);
  assert.strictEqual(a.client.code, null);

  const b = make();
  b.client.create({ faction: 'north' }); lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'a'.repeat(32), resumed: false });
  const n = FakeWS.instances.length;
  b.client.close();
  assert(b.storage.getItem('wyrd.session'));
  b.clock.advance(60000);
  assert.strictEqual(FakeWS.instances.length, n, 'close() does not reconnect');
  assert.strictEqual(b.client.status, 'closed');
});

test('ping keepalive, and a silent socket is dropped and reconnected', () => {
  const { client, clock, log } = make({ pingEvery: 1000, deadAfter: 3500 });
  client.create({ faction: 'north' }); lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'a'.repeat(32), resumed: false });
  const ws = lastWS(); const n = FakeWS.instances.length;
  clock.advance(1000); assert.deepStrictEqual(ws.last, { type: 'ping' });
  ws._recv({ type: 'pong' }); // activity resets the watchdog
  clock.advance(3000); assert.strictEqual(FakeWS.instances.length, n);
  clock.advance(2000); // > deadAfter since last message
  assert.strictEqual(client.status, 'reconnecting');
  clock.advance(600);
  assert.strictEqual(FakeWS.instances.length, n + 1);
  assert(log.status.some((s) => s[0] === 'reconnecting'));
});

test('storage that throws never breaks the client', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  const { client } = make({ storage: bad });
  client.create({ faction: 'north' }); lastWS()._open();
  lastWS()._recv({ type: 'joined', code: 'ABCD', seat: 0, token: 'a'.repeat(32), resumed: false });
  assert.strictEqual(client.code, 'ABCD');
  client.leave();
  assert.strictEqual(Net.savedSession(bad), null);
  const none = make({ storage: null });
  none.client.create({ faction: 'north' }); lastWS()._open();
});

// ---------------------------------------------------------------- end to end
let server = null;
try { server = require('./server/server'); require('./server/node_modules/ws'); } catch (e) { server = null; }

if (!server) {
  console.log('  skip  end-to-end (run `cd server && npm install` to enable)');
} else {
  test('end to end against the real server: create, join, play a round, refresh-resume', async () => {
    const WS = require('./server/node_modules/ws');
    const srv = server.createServer({ port: 0, host: '127.0.0.1', quiet: true, readyMs: 5000, seedFn: () => 4242, heartbeatMs: 60000, sweepMs: 60000 }, {});
    const port = await srv.listen(0, '127.0.0.1');
    const url = `ws://127.0.0.1:${port}/ws`;
    const Engine = require('./engine');
    const mk = (storage) => {
      const box = { states: [], opp: [], errs: [], joined: [], closed: [], emotes: [] };
      const c = Net.connect({
        url, WebSocket: WS, storage,
        onState: (m) => box.states.push(m), onOpponent: (m) => box.opp.push(m), onError: (m) => box.errs.push(m),
        onJoined: (m) => box.joined.push(m), onClosed: (m) => box.closed.push(m), onEmote: (m) => box.emotes.push(m),
      });
      return { c, box };
    };
    const until = async (fn, ms = 3000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await sleep(5); } };
    const A = mk(memStorage()); const bStore = memStorage(); const B = mk(bStore);
    try {
      A.c.create({ name: 'Alice', faction: 'north' });
      await until(() => A.box.joined.length === 1);
      const code = A.c.code;
      assert.strictEqual(code.length, 4);
      B.c.join(code.toLowerCase(), { name: 'Bob', faction: 'monsters' });
      await until(() => A.box.states.length && B.box.states.length);
      assert.strictEqual(A.c.seat, 0); assert.strictEqual(B.c.seat, 1);
      const sa = A.box.states[0];
      assert.strictEqual(sa.state.players[1].hand.length, 10, 'hidden opponent hand hydrated to its size');
      assert(sa.state.players[1].hand.every((c) => c.hidden));
      assert(sa.state.players[0].hand.every((c) => !c.hidden && c.id));
      assert.strictEqual(A.box.opp.slice(-1)[0].name, 'Bob');

      A.c.emote('gg');
      await until(() => B.box.emotes.length === 1);

      // out-of-turn action: error to the sender only
      const turn = sa.view.turn; const [mover, waiter] = turn === 0 ? [A, B] : [B, A];
      waiter.c.action({ type: 'pass' });
      await until(() => waiter.box.errs.length === 1);
      assert.strictEqual(waiter.box.errs[0].code, 'not_your_turn');
      assert.strictEqual(mover.box.errs.length, 0);

      // both pass -> round over -> both ready -> round 2
      const last = (x) => x.box.states[x.box.states.length - 1];
      mover.c.action({ type: 'pass' });
      await until(() => last(waiter).state.players[turn].passed);
      waiter.c.action({ type: 'pass' });
      await until(() => last(A).state.phase === 'roundOver' && last(B).state.phase === 'roundOver');
      A.c.ready(); B.c.ready();
      await until(() => last(A).state.round === 2 && last(A).state.phase === 'playing');
      assert(last(A).events.some((l) => /Round 2/.test(l)));

      // B refreshes the page: new client, same storage -> resumes the same seat
      B.c.close();
      await until(() => A.box.opp.slice(-1)[0].connected === false);
      const B2 = mk(bStore);
      await until(() => B2.box.joined.length === 1 && B2.box.states.length === 1);
      assert.strictEqual(B2.box.joined[0].resumed, true);
      assert.strictEqual(B2.c.seat, 1);
      assert.strictEqual(B2.box.states[0].state.round, 2);
      await until(() => A.box.opp.slice(-1)[0].connected === true);
      const legal = Engine.legalActions(B2.box.states[0].state, 1);
      assert(Array.isArray(legal), 'hydrated state works with Engine.legalActions');

      // leave: the other side is told
      B2.c.leave();
      await until(() => A.box.closed.length === 1);
      assert.strictEqual(A.box.closed[0].reason, 'opponent_left');
      assert.strictEqual(bStore.getItem('wyrd.session'), null);
    } finally {
      A.c.close(); B.c.close();
      await srv.close();
    }
  });
}

(async () => {
  for (const t of tests) {
    try { await t.fn(); passed++; console.log('  ok  ', t.name); }
    catch (e) { console.error('  FAIL', t.name, '\n', e && e.stack || e); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} net tests passed`);
  setTimeout(() => process.exit(process.exitCode || 0), 30);
})();
