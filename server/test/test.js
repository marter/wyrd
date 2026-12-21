'use strict';
// Run with: cd server && npm test      (plain node, no framework)
const assert = require('assert');
const WebSocket = require('ws');
const Cards = require('../../cards');
const Engine = require('../../engine');
const { viewFor } = require('../view');
const { hydrate } = require('../../net'); // the client's hydrate(): hidden zones -> placeholder arrays
const { Room, CODE_ALPHABET } = require('../room');
const { createServer, originAllowed, clientIp } = require('../server');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------- harness
async function startServer(over = {}) {
  let seed = 1;
  const srv = createServer({ port: 0, host: '127.0.0.1', quiet: true, readyMs: 120, forfeitMs: 300,
    heartbeatMs: 60_000, sweepMs: 60_000, seedFn: () => seed++, ...over }, {});
  srv.setSeed = (n) => { seed = n; };
  const port = await srv.listen(0, '127.0.0.1');
  srv.url = `ws://127.0.0.1:${port}/ws`;
  srv.port = port;
  return srv;
}

class TC {
  constructor(url, opts = {}) {
    this.msgs = [];
    this.cursor = 0;
    this.handlers = [];
    this.closeInfo = null;
    this.ws = new WebSocket(url, opts);
    this.ready = new Promise((res, rej) => { this.ws.once('open', res); this.ws.once('error', rej); this.ws.once('unexpected-response', (q, r) => rej(Object.assign(new Error('http ' + r.statusCode), { status: r.statusCode }))); });
    this.closed = new Promise((res) => this.ws.on('close', (code) => { this.closeInfo = { code }; res(code); }));
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      this.msgs.push(m);
      this.handlers.forEach((h) => h(m));
      this.poke();
    });
    this.waiters = [];
  }
  poke() {
    this.waiters = this.waiters.filter((w) => {
      for (let i = this.cursor; i < this.msgs.length; i++) {
        if (w.fn(this.msgs[i])) { this.cursor = i + 1; clearTimeout(w.t); w.res(this.msgs[i]); return false; }
      }
      return true;
    });
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  waitFor(fn, ms = 3000) {
    const pred = typeof fn === 'string' ? (m) => m.type === fn : fn;
    const where = new Error('waitFor').stack.split('\n')[2];
    return new Promise((res, rej) => {
      const w = { fn: pred, res, t: setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); rej(new Error('timeout waiting at ' + where + '; got ' + JSON.stringify(this.msgs.slice(this.cursor).map((m) => m.type)))); }, ms) };
      this.waiters.push(w);
      this.poke();
    });
  }
  // everything received since the cursor, without consuming
  drain() { const r = this.msgs.slice(this.cursor); this.cursor = this.msgs.length; return r; }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function client(srv, opts) { const c = new TC(srv.url, opts); await c.ready; return c; }

// Create + join; returns both clients with the first states consumed.
async function pair(srv, fa = 'north', fb = 'monsters') {
  const a = await client(srv);
  const b = await client(srv);
  a.send({ type: 'create', name: 'Alice', faction: fa });
  const ja = await a.waitFor('joined');
  b.send({ type: 'join', code: ja.code, name: 'Bob', faction: fb });
  const jb = await b.waitFor('joined');
  const sa = await a.waitFor('state');
  const sb = await b.waitFor('state');
  a.cursor = a.msgs.length; b.cursor = b.msgs.length;
  return { a, b, ja, jb, sa, sb, code: ja.code, room: srv.rooms.get(ja.code) };
}

// Server-side leak detector: checks every state message at serialization time against the true state.
const leakChecks = { n: 0 };
const origSendTo = Room.prototype.sendTo;
Room.prototype.sendTo = function (idx, obj) {
  if (obj.type === 'state') {
    // Peek leaders reveal up to 3 of the victim's cards to the peeker on purpose (players[x].leader.seen).
    const stripped = clone(obj);
    stripped.view.players.forEach((p) => { if (p.leader) delete p.leader.seen; });
    const json = JSON.stringify(stripped);
    const real = this.state;
    const opp = 1 - idx;
    for (const c of real.players[opp].hand) assert(!json.includes(`"uid":${c.uid},`) && !json.includes(`"uid":${c.uid}}`), 'opponent hand uid leaked');
    for (const c of real.players[idx].deck) assert(!json.includes(`"uid":${c.uid},`) && !json.includes(`"uid":${c.uid}}`), 'own deck uid leaked');
    for (const c of real.players[opp].deck) assert(!json.includes(`"uid":${c.uid},`) && !json.includes(`"uid":${c.uid}}`), 'opp deck uid leaked');
    assert.deepStrictEqual(obj.view.players[opp].hand, { count: real.players[opp].hand.length, hidden: true });
    assert.deepStrictEqual(obj.view.players[opp].deck, { count: real.players[opp].deck.length, hidden: true });
    assert.deepStrictEqual(obj.view.players[idx].deck, { count: real.players[idx].deck.length, hidden: true });
    assert.deepStrictEqual(obj.view.players[idx].hand, real.players[idx].hand);
    assert(!('rs' in obj.view), 'rng state leaked');
    leakChecks.n++;
    if (obj.view.players.some((p) => p.leader && p.leader.seen)) leakChecks.peeks = (leakChecks.peeks || 0) + 1;
  }
  return origSendTo.call(this, idx, obj);
};

// ---------------------------------------------------------------- game driver
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function drive(c, rng, { lazyReady = false, errors }) {
  let lastReadyRound = 0;
  const done = new Promise((resolve) => {
    c.handlers.push((m) => {
      if (m.type === 'error') { errors.push(m); return; }
      if (m.type !== 'state') return;
      const me = m.you; const v = m.view;
      if (v.phase === 'gameOver') return resolve(m);
      if (v.phase === 'roundOver') {
        if (!lazyReady && v.round !== lastReadyRound && !m.wait.ready[me]) { lastReadyRound = v.round; c.send({ type: 'ready' }); }
        return;
      }
      if (v.pending && v.pending.player === me) {
        const list = Engine.revivable(v, me);
        const mustPick = v.pending.source === 'leader';
        c.send({ type: 'medic', uid: list.length && (mustPick || rng() < 0.8) ? list[Math.floor(rng() * list.length)].uid : null });
      } else if (!v.pending && v.turn === me) {
        const acts = Engine.legalActions(hydrate(v), me); // the engine wants real arrays (e.g. peek checks opp.hand.length)
        const plays = acts.filter((a) => a.type !== 'pass'); // plays and leader abilities
        const act = !plays.length || rng() < 0.1 ? { type: 'pass' } : plays[Math.floor(rng() * plays.length)];
        c.send({ type: 'action', action: act });
      }
    });
  });
  return done;
}

// ---------------------------------------------------------------- tests
test('view: redacts hidden zones, keeps the rest, does not mutate', () => {
  const s = Engine.newGame({ seed: 5, names: ['A', 'B'] });
  const before = JSON.stringify(s);
  for (const seat of [0, 1]) {
    const v = viewFor(s, seat);
    assert.strictEqual(v.you, seat);
    assert(!('rs' in v));
    assert.deepStrictEqual(v.players[seat].hand, s.players[seat].hand);
    assert.deepStrictEqual(v.players[1 - seat].hand, { count: 10, hidden: true });
    for (const i of [0, 1]) assert.deepStrictEqual(v.players[i].deck, { count: s.players[i].deck.length, hidden: true });
    assert.strictEqual(v.turn, s.turn);
    assert.deepStrictEqual(v.players[0].board, s.players[0].board);
    const json = JSON.stringify(v);
    s.players[1 - seat].hand.forEach((c) => assert(!json.includes(`"uid":${c.uid},`)));
  }
  assert.strictEqual(JSON.stringify(s), before);
  assert.throws(() => viewFor(s, 2));
});

test('view: log control chars are stripped', () => {
  const s = Engine.newGame({ seed: 5 });
  s.log.push('a\u0000b\nc');
  assert(viewFor(s, 0).log.every((l) => !/[\u0000-\u001f]/.test(l)));
});

test('origin and ip helpers', () => {
  const list = ['https://wyrd.martinteran.me', 'localhost', 'null'];
  assert(originAllowed(undefined, list));
  assert(originAllowed('https://wyrd.martinteran.me', list));
  assert(originAllowed('http://localhost:5173', list));
  assert(originAllowed('http://127.0.0.1:8080', list));
  assert(originAllowed('null', list));
  assert(!originAllowed('https://evil.example', list));
  assert(!originAllowed('https://wyrd.martinteran.me.evil.example', list));
  assert(!originAllowed('http://localhost.evil.example', list));
  assert(!originAllowed('null', ['https://wyrd.martinteran.me']));
  const req = { socket: { remoteAddress: '::ffff:10.0.0.2' }, headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' } };
  assert.strictEqual(clientIp(req, false), '10.0.0.2');
  assert.strictEqual(clientIp(req, true), '5.6.7.8');
});

test('healthz, 404, and websocket origin enforcement', async () => {
  const srv = await startServer({ allowedOrigins: ['https://wyrd.martinteran.me', 'localhost'] });
  try {
    const r = await fetch(`http://127.0.0.1:${srv.port}/healthz`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await r.text()).trim(), 'ok');
    assert.strictEqual((await fetch(`http://127.0.0.1:${srv.port}/nope`)).status, 404);
    await assert.rejects(client(srv, { origin: 'https://evil.example' }), (e) => e.status === 403);
    (await client(srv, { origin: 'https://wyrd.martinteran.me' })).close();
    (await client(srv, { origin: 'http://localhost:3000' })).close();
  } finally { await srv.close(); }
});

test('two players with the same name are told apart', async () => {
  const srv = await startServer();
  try {
    const a = await client(srv), b = await client(srv);
    a.send({ type: 'create', name: 'Amber Fox', faction: 'north' });
    const ja = await a.waitFor('joined');
    b.send({ type: 'join', code: ja.code, name: 'amber fox', faction: 'monsters' });
    await b.waitFor('joined');
    const sa = await a.waitFor('state');
    assert.strictEqual(sa.view.players[0].name, 'Amber Fox');
    assert.strictEqual(sa.view.players[1].name, 'amber fox (2)');
    assert.notStrictEqual(sa.view.players[0].name.toLowerCase(), sa.view.players[1].name.toLowerCase());
  } finally { await srv.close(); }
});

test('create / join basics and input validation', async () => {
  const srv = await startServer();
  try {
    const a = await client(srv); const b = await client(srv);
    a.send({ type: 'create', name: 'Alice', faction: 'north' });
    const ja = await a.waitFor('joined');
    assert.strictEqual(ja.seat, 0);
    assert.strictEqual(ja.code.length, 4);
    assert([...ja.code].every((ch) => CODE_ALPHABET.includes(ch)));
    assert.strictEqual(ja.token.length, 32);
    const oa = await a.waitFor('opponent');
    assert.strictEqual(oa.present, false);
    assert.strictEqual(srv.rooms.get(ja.code).state, null);

    // junk before joining
    for (const bad of [
      { type: 'join', code: 'ZZZZ', name: 'x', faction: 'north' },
      { type: 'join', code: 12, name: 'x', faction: 'north' },
      { type: 'join', code: ja.code, name: 'x'.repeat(21), faction: 'north' },
      { type: 'join', code: ja.code, name: { a: 1 }, faction: 'north' },
      { type: 'join', code: ja.code, name: 'x', faction: 'nope' },
      { type: 'join', code: ja.code, name: 'x', faction: ['north'] },
      { type: 'join', code: ja.code, name: 'x', faction: 'north', deck: 'abc' },
      { type: 'join', code: ja.code, name: 'x', faction: 'north', deck: ['not_a_card'] },
      { type: 'join', code: ja.code, name: 'x', faction: 'north', deck: { not_a_card: 2 } },
      { type: 'join', code: ja.code, name: 'x', faction: 'north', deck: { kael: 1 } }, // too few units
      { type: 'join', code: ja.code, name: 'x', faction: 'north', deck: { kael: 99 } },
      { type: 'join', code: ja.code, name: 'x', faction: 'north', leader: 'grove_mother' }, // other faction's leader
      { type: 'join', code: ja.code, name: 'x', faction: 'north', leader: 5 },
      { type: 'action', action: { type: 'pass' } },
      { type: 'wat' },
    ]) {
      b.send(bad);
      const e = await b.waitFor('error');
      assert(e.code && e.message, JSON.stringify(bad));
    }
    assert.strictEqual(srv.rooms.get(ja.code).seats[1], null, 'bad joins must not take the seat');
    b.ws.send('not json'); assert.strictEqual((await b.waitFor('error')).code, 'bad_message');
    b.ws.send('[1,2]'); assert.strictEqual((await b.waitFor('error')).code, 'bad_message');
    b.ws.send('{"type":5}'); assert.strictEqual((await b.waitFor('error')).code, 'bad_message');
    b.ws.send(Buffer.from([1, 2, 3])); assert.strictEqual((await b.waitFor('error')).code, 'bad_message');

    // lower-case code and padding are fine
    b.send({ type: 'join', code: ` ${ja.code.toLowerCase()} `, name: '  Bob <b>  ', faction: 'monsters' });
    const jb = await b.waitFor('joined');
    assert.strictEqual(jb.seat, 1);
    assert.strictEqual(srv.rooms.get(ja.code).seats[1].name, 'Bob b');
    const oa2 = await a.waitFor((m) => m.type === 'opponent' && m.present);
    const sa = await a.waitFor('state'); const sb = await b.waitFor('state');
    assert.strictEqual(sa.you, 0); assert.strictEqual(sb.you, 1);
    assert.strictEqual(sa.view.players[0].faction, 'north');
    assert.strictEqual(sa.view.players[1].faction, 'monsters');
    assert.strictEqual(sa.view.players[0].name, 'Alice');
    assert.strictEqual(oa2.name, 'Bob b'); assert.strictEqual(oa2.faction, 'monsters'); assert.strictEqual(oa2.connected, true);

    // third player
    const c = await client(srv);
    c.send({ type: 'join', code: ja.code, name: 'Carol', faction: 'north' });
    assert.strictEqual((await c.waitFor('error')).code, 'room_full');
    // a connection that is in a room cannot create another
    a.send({ type: 'create', name: 'Alice', faction: 'north' });
    assert.strictEqual((await a.waitFor('error')).code, 'already_in_room');
  } finally { await srv.close(); }
});

test('custom decks and leaders pass through to the engine and are validated', async () => {
  const srv = await startServer();
  try {
    const a = await client(srv); const b = await client(srv);
    const deck = Cards.defaultDeckCounts('north');
    const leader = Cards.leaderFor('north')[1].id;
    a.send({ type: 'create', name: 'A', faction: 'north', leader, deck });
    const ja = await a.waitFor('joined');
    b.send({ type: 'join', code: ja.code, name: 'B', faction: 'court', leader: Cards.leaderFor('court')[0].id });
    await b.waitFor('joined');
    const sa = await a.waitFor('state'); const sb = await b.waitFor('state');
    assert.deepStrictEqual(sa.view.players[0].leader, { id: leader, used: false });
    assert.strictEqual(sb.view.players[1].leader.id, Cards.leaderFor('court')[0].id);
    assert.strictEqual(sa.view.players[0].faction, 'north');
    // a rematch may change faction: a leader/deck from the old faction is dropped, not carried over
    assert.strictEqual(srv.rooms.get(ja.code).seats[0].leader, leader);
  } finally { await srv.close(); }
});

test('a deck with unlocked cards is accepted (unlocks live in the client); another faction\'s unlock is not', async () => {
  const srv = await startServer();
  try {
    const a = await client(srv);
    const deck = Object.assign(Cards.defaultDeckCounts('north'), { trebuchet: 1, isolde: 1, drummer: 2 });
    a.send({ type: 'create', name: 'A', faction: 'north', deck });
    const ja = await a.waitFor('joined');
    assert.deepStrictEqual(srv.rooms.get(ja.code).seats[0].deck, deck);
    const b = await client(srv);
    b.send({ type: 'join', code: ja.code, name: 'B', faction: 'court', deck: Object.assign(Cards.defaultDeckCounts('court'), { trebuchet: 1 }) });
    await b.waitFor('error');
  } finally { await srv.close(); }
});

test('20 seeded full games over the wire: no leaks, both sides agree, ends in gameOver', async () => {
  const srv = await startServer({ rateBurst: 1000, ratePerSec: 1000 });
  const factions = Object.keys(Cards.DECKS);
  let rematched = false; let leadersUsed = 0;
  try {
    for (let i = 0; i < 20; i++) {
      srv.setSeed(1000 + i * 37);
      const fa = factions[i % factions.length]; const fb = factions[(i + 1) % factions.length];
      const a = await client(srv); const b = await client(srv);
      const errors = [];
      const rngA = mulberry(i * 2 + 1); const rngB = mulberry(i * 2 + 2);
      const doneA = drive(a, rngA, { errors });
      const doneB = drive(b, rngB, { errors, lazyReady: i % 2 === 1 }); // odd runs: B never readies -> server timeout
      a.send({ type: 'create', name: `A${i}`, faction: fa });
      const { code } = await a.waitFor('joined');
      b.send({ type: 'join', code, name: `B${i}`, faction: fb });
      const [ma, mb] = await Promise.race([Promise.all([doneA, doneB]), sleep(15000).then(() => { throw new Error(`game ${i} stalled; errors ${JSON.stringify(errors)}`); })]);
      assert.strictEqual(ma.view.phase, 'gameOver');
      assert.strictEqual(ma.view.winner, mb.view.winner);
      assert.deepStrictEqual(ma.view.lastRound, mb.view.lastRound);
      assert.deepStrictEqual(ma.view.players.map((p) => p.lives), mb.view.players.map((p) => p.lives));
      assert(ma.view.round >= 2 && ma.view.round <= 3);
      if (process.env.DBG) console.log(i, fa, fb, JSON.stringify(ma.view.players.map((p) => p.leader)));
      leadersUsed += ma.view.players.filter((p) => p.leader && p.leader.used).length;
      assert.deepStrictEqual(errors, [], `run ${i} errors: ${JSON.stringify(errors)}`);
      const room = srv.rooms.get(code);
      assert.strictEqual(room.state.phase, 'gameOver');
      // server's authoritative state matches what each player saw
      assert.deepStrictEqual(ma.view.players[0].board, room.state.players[0].board);

      if (i === 3) { // rematch flow: both agree, new seed, other player starts
        const firstBefore = room.firstTurn;
        a.cursor = a.msgs.length; b.cursor = b.msgs.length;
        a.send({ type: 'rematch' });
        const w = await b.waitFor((m) => m.type === 'state' && m.wait.rematch[0]);
        assert.strictEqual(w.view.phase, 'gameOver');
        a.handlers.length = 0; b.handlers.length = 0;
        b.send({ type: 'rematch', faction: fa }); // may switch faction on rematch
        const n = await a.waitFor((m) => m.type === 'state' && m.view.phase === 'playing');
        assert.strictEqual(n.view.round, 1);
        assert.notStrictEqual(n.view.turn, firstBefore, 'rematch swaps who starts');
        assert.strictEqual(n.view.players[1].faction, fa);
        assert.deepStrictEqual(n.view.log.length, 1);
        rematched = true;
      }
      a.close(); b.close();
    }
    assert(rematched);
    assert(leadersUsed > 5, 'leader abilities were exercised: ' + leadersUsed);
    assert(leakChecks.n > 500, 'leak checker ran: ' + leakChecks.n);
  } finally { await srv.close(); }
});

test('out-of-turn / illegal actions are rejected and never corrupt state', async () => {
  const srv = await startServer();
  try {
    const { a, b, room } = await pair(srv);
    const players = [a, b];
    const turn = room.state.turn;
    const mover = players[turn]; const waiter = players[1 - turn];
    const snap = () => JSON.stringify(room.state);
    const before = snap();
    const seqBefore = room.seq;
    const err = async (c, msg, code) => { c.send(msg); const e = await c.waitFor('error'); if (code) assert.strictEqual(e.code, code, JSON.stringify(msg)); assert.strictEqual(snap(), before); assert.strictEqual(room.seq, seqBefore); return e; };

    const mine = room.state.players[turn].hand; const theirs = room.state.players[1 - turn].hand;
    // not your turn (valid pass and valid card, wrong player)
    await err(waiter, { type: 'action', action: { type: 'pass' } }, 'not_your_turn');
    await err(waiter, { type: 'action', action: { type: 'play', card: theirs[0].uid } }, 'not_your_turn');
    // forging a seat is meaningless: the seat comes from the connection
    await err(waiter, { type: 'action', seat: turn, action: { type: 'pass' } }, 'not_your_turn');
    // the player on turn plays a card he does not hold (the opponent's)
    await err(mover, { type: 'action', action: { type: 'play', card: theirs[0].uid } }, 'illegal');
    await err(mover, { type: 'action', action: { type: 'play', card: 987654 } }, 'illegal');
    await err(mover, { type: 'action', action: { type: 'play' } }, 'illegal');
    // garbage actions
    await err(mover, { type: 'action', action: { type: 'hax' } }, 'bad_message');
    await err(mover, { type: 'action', action: 'pass' }, 'bad_message');
    await err(mover, { type: 'action', action: null }, 'bad_message');
    await err(mover, { type: 'action' }, 'bad_message');
    await err(mover, { type: 'action', action: { type: 'play', card: { $gt: 0 } } }, 'bad_message');
    await err(mover, { type: 'action', action: { type: 'play', card: mine[0].uid, ['__proto__']: 1 } }, 'bad_message');
    await err(mover, { type: 'action', action: { type: 'play', card: 'x'.repeat(40) } }, 'bad_message');
    // medic with nothing pending, ready mid-round, rematch mid-game, claim while opponent connected
    await err(mover, { type: 'medic', uid: null }, 'not_your_turn');
    await err(mover, { type: 'ready' }, 'illegal');
    await err(mover, { type: 'rematch' }, 'illegal');
    await err(mover, { type: 'claim' }, 'illegal');
    await err(mover, { type: 'emote', id: 'not-an-emote' }, 'bad_message');
    // an out-of-range horn row is an engine error and must roll back (state is cloned before applying)
    const horn = Cards.make('horn');
    room.state.players[turn].hand.push(horn);
    const withHorn = JSON.stringify(room.state);
    mover.send({ type: 'action', action: { type: 'play', card: horn.uid, row: 'sky' } });
    assert.strictEqual((await mover.waitFor('error')).code, 'illegal');
    assert.strictEqual(JSON.stringify(room.state), withHorn);
    room.state.players[turn].hand.pop();

    // pending medic: only its owner may resolve it, and nothing else may be played meanwhile
    room.state.pending = { type: 'medic', player: turn };
    room.state.players[turn].graveyard.push(Cards.make('brute'), Cards.make('kael'));
    const pend = snap();
    mover.send({ type: 'action', action: { type: 'pass' } });
    assert.strictEqual((await mover.waitFor('error')).code, 'pending_choice');
    waiter.send({ type: 'action', action: { type: 'pass' } });
    assert.strictEqual((await waiter.waitFor('error')).code, 'not_your_turn');
    waiter.send({ type: 'medic', uid: null });
    assert.strictEqual((await waiter.waitFor('error')).code, 'not_your_turn');
    mover.send({ type: 'medic', uid: 'abc' });
    assert.strictEqual((await mover.waitFor('error')).code, 'bad_message');
    mover.send({ type: 'medic', uid: 123456 });
    assert.strictEqual((await mover.waitFor('error')).code, 'illegal');
    const heroUid = room.state.players[turn].graveyard.find((c) => c.id === 'kael').uid;
    mover.send({ type: 'medic', uid: heroUid }); // heroes cannot be revived
    assert.strictEqual((await mover.waitFor('error')).code, 'illegal');
    assert.strictEqual(snap(), pend);
    const brute = room.state.players[turn].graveyard.find((c) => c.id === 'brute').uid;
    mover.send({ type: 'medic', uid: brute });
    const s = await waiter.waitFor('state');
    assert.strictEqual(s.view.pending, null);
    assert(s.view.players[turn].board.melee.some((c) => c.id === 'brute'));
    assert(s.events.some((l) => /revived/.test(l)));
    assert.strictEqual(s.view.turn, 1 - turn);

    // and now the other player is on turn and can still act
    waiter.send({ type: 'action', action: { type: 'pass' } });
    const s2 = await mover.waitFor((m) => m.type === 'state' && m.view.players[1 - turn].passed);
    assert.deepStrictEqual(s2.events.length, 1);
  } finally { await srv.close(); }
});

test('round flow: ready from both advances immediately, timeout advances otherwise', async () => {
  const srv = await startServer({ readyMs: 400 });
  try {
    const { a, b, room } = await pair(srv);
    const passRound = async () => {
      for (let k = 0; k < 2; k++) {
        const t = room.state.turn; const seq = room.seq + 1;
        [a, b][t].send({ type: 'action', action: { type: 'pass' } });
        await Promise.all([a, b].map((c) => c.waitFor((m) => m.type === 'state' && m.seq >= seq)));
      }
    };
    room.state.players[0].board.melee.push(Cards.make('brute')); // player 0 wins round 1
    await passRound();
    assert.strictEqual(room.state.phase, 'roundOver');
    assert.strictEqual(room.state.lastRound.winner, 0);
    a.cursor = a.msgs.length; b.cursor = b.msgs.length;
    a.send({ type: 'ready' });
    const w = await b.waitFor((m) => m.type === 'state' && m.wait.ready[0]);
    assert.strictEqual(w.view.phase, 'roundOver');
    assert(w.wait.readyMs > 0 && w.view.lastRound.totals.length === 2);
    const t0 = Date.now();
    b.send({ type: 'ready' });
    const n = await a.waitFor((m) => m.type === 'state' && m.view.phase === 'playing' && m.view.round === 2);
    assert(Date.now() - t0 < 300, 'both ready advances without waiting for the timeout');
    assert.deepStrictEqual(n.wait.ready, [false, false]);
    assert(n.events.some((l) => /Round 2/.test(l)));
    // timeout path
    room.state.players[1].board.melee.push(Cards.make('brute')); // player 1 wins round 2, so there is a round 3
    await passRound();
    const t1 = Date.now();
    const n3 = await a.waitFor((m) => m.type === 'state' && m.view.phase === 'playing' && m.view.round === 3, 2000);
    assert(Date.now() - t1 >= 250, 'timeout path waits for READY_MS');
    assert.strictEqual(n3.view.round, 3);
  } finally { await srv.close(); }
});

test('emotes are relayed to the opponent only, rate limited, whitelisted', async () => {
  const srv = await startServer();
  try {
    const { a, b } = await pair(srv);
    a.send({ type: 'emote', id: 'gg' });
    const e = await b.waitFor('emote');
    assert.deepStrictEqual([e.id, e.from], ['gg', 0]);
    a.send({ type: 'emote', id: 'wow' }); // within 800ms: dropped quietly
    a.send({ type: 'emote', id: 'nice-<script>' });
    assert.strictEqual((await a.waitFor('error')).code, 'bad_message');
    await sleep(100);
    assert(!b.drain().some((m) => m.type === 'emote'));
    assert(!a.drain().some((m) => m.type === 'emote'));
  } finally { await srv.close(); }
});

test('reconnect mid-game restores the seat; old socket is replaced; bad token refused', async () => {
  const srv = await startServer();
  try {
    const { a, b, ja, jb, room } = await pair(srv);
    // play a couple of moves
    for (let k = 0; k < 3; k++) {
      const t = room.state.turn;
      const c = [a, b][t];
      const act = Engine.legalActions(room.state, t).find((x) => x.type === 'play');
      c.send({ type: 'action', action: act });
      await c.waitFor('state');
      await [a, b][1 - t].waitFor('state');
    }
    const snapState = JSON.stringify(room.state);
    a.ws.terminate();
    await a.closed;
    const away = await b.waitFor((m) => m.type === 'opponent' && m.connected === false);
    assert(away.awayMs >= 0 && away.claimInMs > 0 && away.claimInMs <= 300);

    // wrong token / wrong code
    const x = await client(srv);
    x.send({ type: 'reconnect', code: ja.code, token: 'f'.repeat(32) });
    assert.strictEqual((await x.waitFor('error')).code, 'bad_token');
    x.send({ type: 'reconnect', code: 'ZZZZ', token: ja.token });
    assert.strictEqual((await x.waitFor('error')).code, 'bad_token');
    x.send({ type: 'reconnect', code: ja.code, token: 12 });
    assert.strictEqual((await x.waitFor('error')).code, 'bad_token');
    // B's token does not give A's seat, it gives B's
    x.send({ type: 'reconnect', code: ja.code, token: ja.token });
    const jx = await x.waitFor('joined');
    assert.strictEqual(jx.seat, 0); assert.strictEqual(jx.resumed, true);
    const ox = await x.waitFor('opponent'); assert.strictEqual(ox.name, 'Bob'); assert.strictEqual(ox.connected, true);
    const sx = await x.waitFor('state');
    assert.strictEqual(sx.you, 0);
    assert.strictEqual(JSON.stringify(room.state), snapState);
    assert.deepStrictEqual(sx.view, viewFor(room.state, 0));
    const back = await b.waitFor((m) => m.type === 'opponent' && m.connected === true);
    assert.strictEqual(back.name, 'Alice');

    // taking over the seat from a second socket closes the first one
    const y = await client(srv);
    y.send({ type: 'reconnect', code: ja.code, token: ja.token });
    await y.waitFor('joined');
    assert.strictEqual((await x.waitFor('closed')).reason, 'replaced');
    assert.strictEqual(await x.closed, 4000);
    // and the new socket can play when it is its turn
    if (room.state.turn === 0) { y.send({ type: 'action', action: { type: 'pass' } }); await y.waitFor((m) => m.type === 'state' && m.view.players[0].passed); }
    else { b.send({ type: 'action', action: { type: 'pass' } }); await y.waitFor((m) => m.type === 'state' && m.view.players[1].passed); }

    // B reconnects the same way (after the other player is away B must see "away" cleared)
    b.ws.terminate(); await b.closed;
    await y.waitFor((m) => m.type === 'opponent' && m.connected === false);
    const b2 = await client(srv);
    b2.send({ type: 'reconnect', code: ja.code, token: jb.token });
    await b2.waitFor('joined');
    const s = await b2.waitFor('state');
    assert.strictEqual(s.you, 1);
  } finally { await srv.close(); }
});

test('reconnect works while waiting for an opponent, and in the lobby after join', async () => {
  const srv = await startServer();
  try {
    const a = await client(srv);
    a.send({ type: 'create', name: 'Alice', faction: 'north' });
    const ja = await a.waitFor('joined');
    a.ws.terminate(); await a.closed;
    const a2 = await client(srv);
    a2.send({ type: 'reconnect', code: ja.code, token: ja.token });
    assert.strictEqual((await a2.waitFor('joined')).resumed, true);
    assert.strictEqual((await a2.waitFor('opponent')).present, false);
    const b = await client(srv);
    b.send({ type: 'join', code: ja.code, name: 'Bob', faction: 'monsters' });
    await b.waitFor('joined');
    assert.strictEqual((await a2.waitFor('state')).you, 0);
  } finally { await srv.close(); }
});

test('forfeit: claim only after FORFEIT_MS, ends the game with a winner', async () => {
  const srv = await startServer({ forfeitMs: 300 });
  try {
    const { a, b, ja, room } = await pair(srv);
    a.ws.terminate(); await a.closed;
    await b.waitFor((m) => m.type === 'opponent' && m.connected === false);
    b.send({ type: 'claim' });
    assert.strictEqual((await b.waitFor('error')).code, 'too_early');
    assert.strictEqual(room.state.phase, 'playing');
    const ready = await b.waitFor((m) => m.type === 'opponent' && m.claimInMs === 0, 1500); // server pings again when it opens
    assert(ready.awayMs >= 300);
    b.send({ type: 'claim' });
    const s = await b.waitFor((m) => m.type === 'state' && m.view.phase === 'gameOver');
    assert.strictEqual(s.view.winner, 1);
    assert.deepStrictEqual(s.view.forfeit, { by: 0 });
    assert(/forfeit/.test(s.events[0]));
    // the absent player sees the result when they return
    const a2 = await client(srv);
    a2.send({ type: 'reconnect', code: ja.code, token: ja.token });
    await a2.waitFor('joined');
    const sa = await a2.waitFor('state');
    assert.strictEqual(sa.view.phase, 'gameOver'); assert.strictEqual(sa.view.winner, 1);
    // claiming again is refused; no actions possible
    b.send({ type: 'claim' }); assert.strictEqual((await b.waitFor('error')).code, 'illegal');
    b.send({ type: 'action', action: { type: 'pass' } }); assert.strictEqual((await b.waitFor('error')).code, 'illegal');
  } finally { await srv.close(); }
});

test('leave closes the room for the opponent', async () => {
  const srv = await startServer();
  try {
    const { a, b, code } = await pair(srv);
    a.send({ type: 'leave' });
    assert.strictEqual((await b.waitFor('closed')).reason, 'opponent_left');
    assert(!srv.rooms.has(code));
    b.send({ type: 'action', action: { type: 'pass' } });
    assert.strictEqual((await b.waitFor('error')).code, 'not_in_room');
    // both may start over on the same sockets
    b.send({ type: 'create', name: 'Bob', faction: 'north' });
    await b.waitFor('joined');
  } finally { await srv.close(); }
});

test('rate limit kicks in; oversize message closes the socket', async () => {
  const srv = await startServer({ ratePerSec: 20, rateBurst: 30 });
  try {
    const c = await client(srv);
    for (let i = 0; i < 120; i++) c.send({ type: 'ping' });
    await sleep(200);
    const got = c.drain();
    assert(got.some((m) => m.type === 'error' && m.code === 'rate_limited'), 'rate limited');
    assert(got.filter((m) => m.type === 'pong').length < 120);
    await sleep(1600); // bucket refills
    c.send({ type: 'ping' });
    await c.waitFor('pong');

    const big = await client(srv);
    big.ws.send(JSON.stringify({ type: 'create', name: 'x', faction: 'north', pad: 'x'.repeat(5000) }));
    assert.strictEqual(await big.closed, 1009);
    // a message right under the cap is fine
    const ok = await client(srv);
    ok.ws.send(JSON.stringify({ type: 'ping', pad: 'x'.repeat(3000) }));
    await ok.waitFor('pong');
  } finally { await srv.close(); }
});

test('caps: rooms, connections per ip, failed joins per ip', async () => {
  let srv = await startServer({ maxRooms: 2 });
  try {
    const cs = [];
    for (let i = 0; i < 3; i++) { const c = await client(srv); cs.push(c); c.send({ type: 'create', name: 'n', faction: 'north' }); }
    await cs[0].waitFor('joined'); await cs[1].waitFor('joined');
    assert.strictEqual((await cs[2].waitFor('error')).code, 'server_busy');
    // leaving frees a slot
    cs[0].send({ type: 'leave' }); await sleep(30);
    cs[2].send({ type: 'create', name: 'n', faction: 'north' });
    await cs[2].waitFor('joined');
  } finally { await srv.close(); }

  srv = await startServer({ maxConnPerIp: 2 });
  try {
    const c1 = await client(srv); const c2 = await client(srv);
    await assert.rejects(client(srv), (e) => e.status === 429);
    c1.close(); await c1.closed; await sleep(20);
    (await client(srv)).close();
    c2.close();
  } finally { await srv.close(); }

  srv = await startServer({ joinFailLimit: 3 });
  try {
    const c = await client(srv);
    for (let i = 0; i < 3; i++) { c.send({ type: 'join', code: 'AAAA', name: 'n', faction: 'north' }); assert.strictEqual((await c.waitFor('error')).code, 'no_such_room'); }
    c.send({ type: 'join', code: 'AAAA', name: 'n', faction: 'north' });
    assert.strictEqual((await c.waitFor('error')).code, 'rate_limited');
  } finally { await srv.close(); }
});

test('idle rooms are collected; dead sockets are dropped by the heartbeat', async () => {
  let srv = await startServer({ idleMs: 150, sweepMs: 40 });
  try {
    const { a, b, code } = await pair(srv);
    assert.strictEqual((await a.waitFor('closed', 2000)).reason, 'idle');
    assert.strictEqual((await b.waitFor('closed', 2000)).reason, 'idle');
    assert(!srv.rooms.has(code));
  } finally { await srv.close(); }

  srv = await startServer({ heartbeatMs: 80 });
  try {
    const c = await client(srv, { autoPong: false });
    assert(await Promise.race([c.closed, sleep(1500).then(() => 'alive')]) !== 'alive', 'unresponsive socket terminated');
  } finally { await srv.close(); }
});

(async () => {
  for (const t of tests) {
    const t0 = Date.now();
    try { await t.fn(); passed++; console.log(`  ok   ${t.name} (${Date.now() - t0}ms)`); }
    catch (e) { console.error('  FAIL', t.name, '\n', e && e.stack || e); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} server tests passed (${leakChecks.n} state messages leak-checked, ${leakChecks.peeks || 0} carrying a peek)`);
  setTimeout(() => process.exit(process.exitCode || 0), 50);
})();
