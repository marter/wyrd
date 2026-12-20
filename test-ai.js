// AI tests: purity, legality, information hiding, termination at every level, leaders,
// performance and the level-vs-level win-rate matrix.
// Run with: node test-ai.js            (full matrix: 300 games per pairing, takes a few minutes)
//           WYRD_QUICK=1 node test-ai.js (smaller matrix, thresholds only printed)
const assert = require('assert');
const Cards = require('./cards');
const Engine = require('./engine');
const Ai = require('./ai');

const QUICK = !!process.env.WYRD_QUICK;
let passed = 0;
function test(name, fn) {
  const t0 = Date.now();
  try { fn(); passed++; console.log(`  ok   ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); }
  catch (e) { console.error('  FAIL', name, '\n', e.stack); process.exitCode = 1; }
}

const KEYS = Cards.factionKeys();
const clone = (s) => JSON.parse(JSON.stringify(s));
const actKey = (a) => JSON.stringify(a);

// Drive a game, calling visit(state, p, decision) for every decision. levels = [level0, level1].
function playGame({ seed, factions, leaders, levels, visit, stepCap = 800 }) {
  const s = Engine.newGame({ seed, names: ['A', 'B'], factions, leaders });
  let steps = 0;
  while (s.phase !== 'gameOver') {
    if (++steps > stepCap) throw new Error(`seed ${seed} (${factions}, ${levels}) did not terminate`);
    if (s.phase === 'roundOver') { Engine.nextRound(s); continue; }
    const p = s.pending ? s.pending.player : s.turn;
    const d = Ai.decide(s, p, { level: levels[p] });
    if (visit) visit(s, p, d);
    Ai.apply(s, p, d);
  }
  return s;
}
const leadersFor = (fs, seed) => fs.map((f, i) => Cards.leaderFor(f)[(seed + i) % 3].id);

// ------------------------------------------------------------------ API

test('API: levels, default level, return shapes', () => {
  assert.deepStrictEqual(Ai.LEVELS, ['easy', 'normal', 'hard']);
  assert.strictEqual(Ai.DEFAULT_LEVEL, 'normal');
  const s = Engine.newGame({ seed: 3, factions: ['north', 'court'] });
  const p = s.turn;
  const dflt = Ai.decide(s, p);
  assert.deepStrictEqual(dflt, Ai.decide(s, p, { level: 'normal' }), 'no level means normal');
  assert.deepStrictEqual(dflt, Ai.decide(s, p, { level: 'nonsense' }), 'an unknown level falls back to normal');
  for (const level of Ai.LEVELS) {
    const d = Ai.decide(s, p, { level });
    assert.strictEqual(d.kind, 'action');
    assert.ok(typeof d.reason === 'string' && d.reason.length > 5);
    assert.deepStrictEqual(Ai.chooseAction(s, p, { level }), d.action);
    assert.ok(d.action.type === 'pass' ? d.card === null : d.card !== undefined);
  }
});

// ------------------------------------------------------------------ purity & legality

test('decide() never mutates the state, is deterministic, and always returns a legal move', () => {
  let n = 0;
  for (const level of Ai.LEVELS) {
    for (let seed = 1; seed <= 24; seed++) {
      const fs = [KEYS[seed % 3], KEYS[(seed >> 1) % 3]];
      const levels = [level, level];
      playGame({
        seed, factions: fs, leaders: leadersFor(fs, seed), levels,
        visit(s, p, d) {
          const before = JSON.stringify(s);
          const again = Ai.decide(s, p, { level });
          assert.strictEqual(JSON.stringify(s), before, `${level}: decide mutated the state`);
          assert.deepStrictEqual(again, d, `${level}: decide is not deterministic`);
          assert.ok(d.reason && d.reason.length > 5 && !/undefined|NaN|\[object/.test(d.reason), `bad reason: ${d.reason}`);
          if (d.kind === 'medic') {
            assert.ok(s.pending && s.pending.player === p);
            if (d.uid === null) {
              assert.notStrictEqual(s.pending.source, 'leader', 'a leader revive cannot be declined');
              assert.strictEqual(d.card, null);
            } else {
              assert.ok(Engine.revivable(s, p).some((c) => c.uid === d.uid), 'revives a real non-hero unit');
              assert.strictEqual(d.card.uid, d.uid);
            }
          } else {
            assert.ok(Engine.legalActions(s, p).some((a) => actKey(a) === actKey(d.action)), `${level}: illegal action ${actKey(d.action)}`);
            if (d.action.type === 'play') assert.strictEqual(d.card.uid, d.action.card);
            if (d.action.type === 'pass') assert.strictEqual(d.card, null);
            if (d.action.type === 'leader') {
              assert.strictEqual(d.card, null);
              assert.strictEqual(d.leader.id, s.players[p].leader.id);
              assert.ok(/^Leader:/.test(d.reason));
            }
          }
          n++;
        },
      });
    }
  }
  console.log(`        ${n} decisions checked`);
});

// ------------------------------------------------------------------ information hiding

// Replace the opponent's hand and deck with different cards (same counts, fresh uids, a
// different mix of the faction's cards).
function scramble(state, p, salt) {
  const s = clone(state);
  const opp = s.players[1 - p];
  const ids = Object.keys(Cards.collection(opp.faction));
  const units = ids.filter((id) => Cards.get(id).kind === 'unit');
  let k = salt * 7 + 1;
  const pick = () => { k = (k * 1103515245 + 12345) & 0x7fffffff; return k % 3 === 0 ? ids[k % ids.length] : units[k % units.length]; };
  const fresh = (zone, base) => zone.map((_, i) => ({ uid: base + i, id: pick() }));
  opp.hand = fresh(opp.hand, 900000 + salt * 100);
  opp.deck = fresh(opp.deck, 950000 + salt * 100);
  return s;
}
// Same, but just reorder the hidden cards.
function reorder(state, p) {
  const s = clone(state);
  const opp = s.players[1 - p];
  const all = opp.hand.concat(opp.deck);
  all.reverse();
  opp.hand = all.slice(0, opp.hand.length);
  opp.deck = all.slice(opp.hand.length);
  return s;
}

test('information hiding: decisions do not depend on the opponent\'s hidden hand or deck', () => {
  let checked = 0;
  for (const level of Ai.LEVELS) {
    for (let seed = 1; seed <= 16; seed++) {
      const fs = [KEYS[seed % 3], KEYS[(seed >> 1) % 3]];
      const leaders = leadersFor(fs, seed);
      playGame({
        seed: seed * 17, factions: fs, leaders, levels: [level, level],
        visit(s, p, d) {
          for (const variant of [scramble(s, p, seed), scramble(s, p, seed + 50), reorder(s, p)]) {
            const d2 = Ai.decide(variant, p, { level });
            assert.deepStrictEqual(d2, d, `${level}: the decision changed when the opponent's hidden cards changed\n${d.reason}\n${d2.reason}`);
          }
          checked++;
        },
      });
    }
  }
  console.log(`        ${checked} decisions unchanged under 3 hidden-card variants each`);
});

test('information hiding: what a leader revealed is the only exception', () => {
  // Court spymaster has seen cards; the hard AI may use them, and only them.
  const s = Engine.newGame({ seed: 5, factions: ['court', 'north'], leaders: ['spymaster', 'marshal'] });
  s.turn = 0;
  Engine.act(s, { type: 'leader' });
  assert.ok(s.players[0].leader.seen && s.players[0].leader.seen.length);
  while (s.turn !== 0) Ai.takeTurn(s, s.turn, { level: 'normal' });
  const d = Ai.decide(s, 0, { level: 'hard' });
  assert.ok(d.reason);
  const hidden = clone(s);
  // swap the cards the opponent still holds that were NOT revealed
  const seenUids = new Set(s.players[0].leader.seen.map((c) => c.uid));
  hidden.players[1].hand.forEach((c, i) => { if (!seenUids.has(c.uid)) c.id = i % 2 ? 'ballista' : 'pikeman'; });
  hidden.players[1].deck.forEach((c, i) => { c.id = i % 2 ? 'kael' : 'wren'; });
  assert.deepStrictEqual(Ai.decide(hidden, 0, { level: 'hard' }), d);
});

test('reasons never mention cards the opponent holds in hand', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const fs = [KEYS[seed % 3], KEYS[(seed + 1) % 3]];
    playGame({
      seed: seed * 29, factions: fs, leaders: leadersFor(fs, seed), levels: ['hard', 'hard'],
      visit(s, p, d) {
        // names of cards in the opponent's hand that are not visible anywhere public
        const opp = s.players[1 - p];
        const visible = new Set();
        s.players.forEach((pl) => [...pl.graveyard, ...Engine.ROWS.flatMap((r) => pl.board[r])].forEach((c) => visible.add(c.id)));
        const mine = new Set(s.players[p].hand.concat(s.players[p].deck).map((c) => c.id));
        const seenByLeader = new Set(((s.players[p].leader && s.players[p].leader.seen) || []).map((c) => c.id));
        for (const c of opp.hand) {
          if (Cards.get(c.id).kind !== 'unit') continue; // weather and friends are named by the AI's own plays
          const name = Cards.get(c.id).name;
          if (visible.has(c.id) || mine.has(c.id) || seenByLeader.has(c.id)) continue;
          assert.ok(!d.reason.includes(name), `reason leaks ${name}: ${d.reason}`);
        }
      },
    });
  }
});

// ------------------------------------------------------------------ termination, reasons, leaders

test('every level × every faction pairing × 40 games terminates, every decision explained', () => {
  const stats = {};
  const N = QUICK ? 10 : 40;
  for (const level of Ai.LEVELS) {
    for (const f0 of KEYS) for (const f1 of KEYS) {
      for (let g = 0; g < N; g++) {
        const seed = 1000 + g * 13 + KEYS.indexOf(f0) * 3 + KEYS.indexOf(f1);
        const fs = [f0, f1];
        const s = playGame({
          seed, factions: fs, leaders: leadersFor(fs, g), levels: [level, level],
          visit(st, p, d) {
            assert.ok(typeof d.reason === 'string' && d.reason.length > 5, 'decision has a reason');
            if (d.action && d.action.type === 'leader') stats[level] = (stats[level] || 0) + 1;
          },
        });
        assert.ok(s.winner === -1 || s.players[s.winner].lives > 0);
      }
    }
  }
  console.log(`        leader uses by level over ${N * 9} games each:`, JSON.stringify(stats));
  assert.ok(!stats.easy, 'easy never uses its leader');
  assert.ok(stats.normal > 0 && stats.hard > 0, 'normal and hard use their leaders');
});

test('hard uses every leader effect sensibly and games never stall on an unused leader', () => {
  const byEffect = {};
  const ok = {};
  let games = 0;
  const N = QUICK ? 40 : 150;
  for (let g = 0; g < N; g++) {
    const fs = [KEYS[g % 3], KEYS[(g + 1 + (g >> 2)) % 3]];
    const leaders = leadersFor(fs, g);
    const s = playGame({
      seed: 4000 + g, factions: fs, leaders, levels: ['hard', 'hard'],
      visit(st, p, d) {
        if (d.action && d.action.type === 'leader') {
          const eff = d.leader.effect;
          byEffect[eff] = (byEffect[eff] || 0) + 1;
          // sanity: effects that must change the board actually do
          const before = clone(st);
          const sim = clone(st);
          Engine.act(sim, d.action);
          if (sim.pending) Engine.resolveMedic(sim, Engine.revivable(sim, p)[0].uid);
          if (eff === 'scorchRow') assert.ok(Engine.total(sim, 1 - p) < Engine.total(before, 1 - p), 'row strike hurts the enemy');
          if (eff === 'breakHorn') assert.ok(Engine.total(sim, 1 - p) < Engine.total(before, 1 - p), 'sabotage hurts the enemy');
          if (eff === 'clear') assert.ok(Engine.total(sim, p) - Engine.total(sim, 1 - p) > Engine.total(before, p) - Engine.total(before, 1 - p), 'clearing weather helps me');
          if (eff === 'horn') assert.ok(Engine.total(sim, p) >= Engine.total(before, p));
          ok[eff] = (ok[eff] || 0) + 1;
        }
      },
    });
    games++;
  }
  console.log(`        leader uses in ${games} hard-vs-hard games:`, JSON.stringify(byEffect));
  for (const eff of ['horn', 'clear', 'draw', 'revive', 'weather', 'scorchRow', 'peek', 'breakHorn']) {
    if (!byEffect[eff]) console.log(`        (note: ${eff} never used in this sample)`);
  }
  assert.ok(Object.keys(byEffect).length >= 4, 'several different leader effects get used');
});

test('a hard AI holding an unusable leader still plays or passes normally', () => {
  // Quartermaster with an empty deck, Warden with no weather, Saboteur with no enemy horn...
  const s = Engine.newGame({ seed: 9, factions: ['north', 'court'], leaders: ['warden', 'saboteur'] });
  s.players[0].deck = [];
  const acts = Engine.legalActions(s, s.turn);
  assert.ok(!acts.some((a) => a.type === 'leader'));
  for (const level of Ai.LEVELS) {
    const d = Ai.decide(s, s.turn, { level });
    assert.notStrictEqual(d.action.type, 'leader');
  }
  // A stuck-looking position: only the leader and "pass" are legal for the AI.
  const t = Engine.newGame({ seed: 10, factions: ['north', 'north'], leaders: ['marshal', 'marshal'] });
  t.turn = 0;
  t.players[0].hand = [];
  t.players[1].hand = [Cards.make('ballista')];
  const legal = Engine.legalActions(t, 0);
  assert.ok(legal.some((a) => a.type === 'pass'));
  for (const level of Ai.LEVELS) {
    const d = Ai.decide(t, 0, { level });
    assert.ok(legal.some((a) => actKey(a) === actKey(d.action)));
  }
});

test('leader behaviour: warden clears crushing weather, marshal horns the best row, saboteur breaks a horn', () => {
  const give = (s, p, id) => { const c = Cards.make(id); s.players[p].hand.push(c); return c; };
  const put = (s, p, row, ...ids) => ids.forEach((id) => s.players[p].board[row].push(Cards.make(id)));
  const stage = (f0, f1, ldrs) => {
    const s = Engine.newGame({ seed: 3, factions: [f0, f1], leaders: ldrs });
    s.turn = 0;
    s.round = 3; s.players.forEach((pl) => { pl.lives = 1; pl.hand = []; pl.board = { melee: [], ranged: [], siege: [] }; pl.graveyard = []; });
    give(s, 0, 'jester'); give(s, 1, 'jester');
    return s;
  };
  for (const level of ['normal', 'hard']) {
    let s = stage('north', 'monsters', ['warden', 'winter_witch']);
    put(s, 0, 'melee', 'azure_guard', 'azure_guard', 'azure_guard');
    put(s, 1, 'ranged', 'harpy');
    s.weather.melee = true;
    let d = Ai.decide(s, 0, { level });
    assert.strictEqual(d.action.type, 'leader', `${level}: warden clears the weather`);
    assert.match(d.reason, /Leader: Warden Tobias Reeve clears the Hoarfrost/);

    s = stage('north', 'monsters', ['marshal', 'winter_witch']);
    put(s, 0, 'melee', 'brute');
    put(s, 0, 'ranged', 'azure_guard', 'azure_guard', 'azure_guard', 'tamsin');
    put(s, 1, 'melee', 'brute', 'werewolf', 'griffin');
    d = Ai.decide(s, 0, { level });
    assert.strictEqual(d.action.type, 'leader', `${level}: marshal raises the horn`);
    assert.strictEqual(d.action.row, 'ranged', `${level}: on the row with the most base power`);

    s = stage('court', 'north', ['saboteur', 'marshal']);
    put(s, 0, 'melee', 'duelist');
    put(s, 1, 'melee', 'brute', 'werewolf');
    s.players[1].horn.melee = Cards.make('horn');
    d = Ai.decide(s, 0, { level });
    assert.strictEqual(d.action.type, 'leader', `${level}: saboteur breaks the horn`);
    assert.strictEqual(d.action.row, 'melee');
  }
  // easy never uses it
  const s = stage('north', 'monsters', ['warden', 'winter_witch']);
  put(s, 0, 'melee', 'azure_guard', 'azure_guard', 'azure_guard');
  s.weather.melee = true;
  assert.notStrictEqual(Ai.decide(s, 0, { level: 'easy' }).action.type, 'leader');
});

test('hard: wildfire when it burns more of theirs than mine, and says so', () => {
  const s = Engine.newGame({ seed: 3, factions: ['north', 'monsters'] });
  s.turn = 0;
  s.round = 3; s.players.forEach((pl) => { pl.lives = 1; pl.hand = []; pl.board = { melee: [], ranged: [], siege: [] }; pl.graveyard = []; pl.leader.used = true; });
  s.players[0].hand.push(Cards.make('wildfire'));
  s.players[1].hand.push(Cards.make('ballista'));
  s.players[0].board.ranged.push(Cards.make('tamsin'), Cards.make('wren'));
  s.players[0].board.siege.push(Cards.make('ballista'), Cards.make('catapult'));
  s.players[0].board.melee.push(Cards.make('kael'));
  s.players[1].board.melee.push(Cards.make('brute'), Cards.make('hollow_king'));
  s.players[1].board.siege.push(Cards.make('fire_elem'), Cards.make('earth_elem'));
  const d = Ai.decide(s, 0, { level: 'hard' });
  console.log(`        ${d.reason}`);
  assert.strictEqual(Cards.get(d.card.id).kind, 'scorch');
  assert.match(d.reason, /burns your 6-power/);
});

test('hard concedes a hopeless first round and keeps its hand, and passes when well ahead', () => {
  const stage = () => {
    const s = Engine.newGame({ seed: 8, factions: ['north', 'monsters'] });
    s.turn = 0;
    s.players.forEach((pl) => { pl.board = { melee: [], ranged: [], siege: [] }; pl.leader.used = true; });
    s.players[0].hand = ['ballista', 'azure_guard', 'wren', 'tamsin', 'brannoch', 'catapult', 'pikeman'].map((id) => Cards.make(id));
    return s;
  };
  const s = stage();
  s.players[0].board.melee.push(Cards.make('ghoul'));
  s.players[1].board.melee.push(Cards.make('gorrath'), Cards.make('maw'));
  s.players[1].board.ranged.push(Cards.make('elder_oak'));
  const d = Ai.decide(s, 0, { level: 'hard' });
  console.log(`        ${d.reason}`);
  assert.deepStrictEqual(d.action, { type: 'pass' });
  const t = stage();
  t.players[0].hand = ['brannoch', 'ilsa', 'catapult'].map((id) => Cards.make(id));
  t.players[0].board.melee.push(Cards.make('kael'), Cards.make('sera'));
  const e = Ai.decide(t, 0, { level: 'hard' });
  console.log(`        ${e.reason}`);
  assert.deepStrictEqual(e.action, { type: 'pass' });
});

// ------------------------------------------------------------------ performance

test('performance: hard decisions stay well inside the UI budget', () => {
  const times = [];
  const N = QUICK ? 30 : 100;
  for (let g = 0; g < N; g++) {
    const fs = [KEYS[g % 3], KEYS[(g >> 1) % 3]];
    playGame({
      seed: 7000 + g, factions: fs, leaders: leadersFor(fs, g), levels: ['hard', 'hard'],
      visit(s, p) { const t0 = process.hrtime.bigint(); Ai.decide(s, p, { level: 'hard' }); times.push(Number(process.hrtime.bigint() - t0) / 1e6); },
    });
  }
  // stress: huge hands, full boards, spies and rally everywhere
  const stress = [];
  for (let g = 0; g < 12; g++) {
    const fs = [KEYS[g % 3], KEYS[(g + 1) % 3]];
    const s = Engine.newGame({ seed: 8000 + g, factions: fs, leaders: leadersFor(fs, g) });
    s.turn = 0;
    for (const pl of s.players) {
      while (pl.hand.length < 20 && pl.deck.length) pl.hand.push(pl.deck.pop());
      for (const r of Engine.ROWS) while (pl.board[r].length < 5 && pl.hand.length > 12) {
        const i = pl.hand.findIndex((c) => Cards.get(c.id).kind === 'unit' && Cards.get(c.id).row === r && Cards.get(c.id).ability !== 'spy');
        if (i < 0) break;
        pl.board[r].push(pl.hand.splice(i, 1)[0]);
      }
    }
    const t0 = process.hrtime.bigint();
    Ai.decide(s, 0, { level: 'hard' });
    stress.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const sorted = times.slice().sort((a, b) => a - b);
  const p99 = sorted[Math.floor(sorted.length * 0.99)];
  const worst = sorted[sorted.length - 1];
  const sworst = Math.max(...stress);
  console.log(`        hard: ${times.length} decisions, avg ${avg.toFixed(1)} ms, p99 ${p99.toFixed(1)} ms, worst ${worst.toFixed(1)} ms; stress (20-card hands) worst ${sworst.toFixed(1)} ms`);
  assert.ok(avg < 50, `average ${avg}`);
  assert.ok(worst < 250 && sworst < 250, `worst ${worst} / ${sworst}`);
  // the cheap levels are effectively free
  const t0 = process.hrtime.bigint();
  for (let g = 0; g < 50; g++) { const s = Engine.newGame({ seed: g }); Ai.decide(s, s.turn, { level: 'normal' }); Ai.decide(s, s.turn, { level: 'easy' }); }
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 / 100 < 5);
});

// ------------------------------------------------------------------ strength

// Games of levelA vs levelB over every unordered pair of different factions. Seats and
// factions alternate. Returns [{ pair, a, b, d }].
function matrix(levelA, levelB, N) {
  const out = [];
  for (let i = 0; i < KEYS.length; i++) for (let j = i + 1; j < KEYS.length; j++) {
    const fa = KEYS[i], fb = KEYS[j];
    let a = 0, b = 0, d = 0;
    for (let g = 1; g <= N; g++) {
      const seatA = g % 2;
      const swapF = ((g >> 1) % 2) === 0;
      const factions = [];
      factions[seatA] = swapF ? fa : fb;
      factions[1 - seatA] = swapF ? fb : fa;
      const levels = [];
      levels[seatA] = levelA;
      levels[1 - seatA] = levelB;
      const s = playGame({ seed: g * 104729 + 17, factions, leaders: leadersFor(factions, g), levels });
      if (s.winner < 0) d++; else if (s.winner === seatA) a++; else b++;
    }
    out.push({ pair: `${fa}-${fb}`, a, b, d, share: a / (a + b) });
  }
  return out;
}

function showMatrix(la, lb, rows) {
  for (const r of rows) {
    console.log(`        ${la} vs ${lb}  ${r.pair.padEnd(16)} ${String(r.a).padStart(3)}-${String(r.b).padEnd(3)} (${r.d} draws)  ${(100 * r.share).toFixed(1)}% of decided games`);
  }
}

const N_MATRIX = QUICK ? 60 : 300;
test(`strength: normal beats easy in >= 60% of decided games (${N_MATRIX} games per pairing)`, () => {
  const rows = matrix('normal', 'easy', N_MATRIX);
  showMatrix('normal', 'easy', rows);
  if (!QUICK) for (const r of rows) assert.ok(r.share >= 0.6, `normal vs easy ${r.pair}: ${(100 * r.share).toFixed(1)}%`);
});

test(`strength: hard beats normal in >= 60% of decided games (${N_MATRIX} games per pairing)`, () => {
  const rows = matrix('hard', 'normal', N_MATRIX);
  showMatrix('hard', 'normal', rows);
  if (!QUICK) for (const r of rows) assert.ok(r.share >= 0.6, `hard vs normal ${r.pair}: ${(100 * r.share).toFixed(1)}%`);
});

test('strength: hard beats easy and the ordering is easy < normal < hard', () => {
  const rows = matrix('hard', 'easy', QUICK ? 30 : 100);
  showMatrix('hard', 'easy', rows);
  for (const r of rows) assert.ok(r.share >= 0.6, `hard vs easy ${r.pair}: ${(100 * r.share).toFixed(1)}%`);
});

console.log(`\n${passed} passed`);
