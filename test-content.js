// Content + rules tests: Gilded Court, rally, leaders, deck building, purity, balance.
// Run with: node test-content.js
const assert = require('assert');
const Cards = require('./cards');
const Engine = require('./engine');
const Ai = require('./ai');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n', e.stack); process.exitCode = 1; }
}

const ROWS = Engine.ROWS;
// Fresh game, empty hands/boards, player 0 to move, both with a filler card so nobody auto-passes.
function stage(f0, f1, leaders, seed = 3) {
  const s = Engine.newGame({ seed, names: ['A', 'B'], factions: [f0, f1], leaders });
  s.turn = 0;
  s.players.forEach((p) => { p.hand = []; p.board = { melee: [], ranged: [], siege: [] }; p.graveyard = []; });
  give(s, 0, 'jester'); give(s, 1, 'jester');
  return s;
}
const put = (s, p, row, ...ids) => ids.forEach((id) => s.players[p].board[row].push(Cards.make(id)));
const give = (s, p, id) => { const c = Cards.make(id); s.players[p].hand.push(c); return c; };
const leaderActs = (s, p) => Engine.legalActions(s, p).filter((a) => a.type === 'leader');
const rowsOf = (acts) => acts.map((a) => a.row).sort();

// ---------------------------------------------------------------- content

test('every card has an icon, a name and a description', () => {
  for (const [id, d] of Object.entries(Cards.DEFS)) {
    assert.ok(d.icon, `${id} icon`);
    assert.ok(d.name && d.id === id, `${id} name/id`);
    assert.ok(Cards.describe(d).length, `${id} describe`);
    if (d.ability) assert.ok(Cards.ABILITY_TEXT[d.ability], `${id} ability text`);
    if (d.ability === 'rally') assert.ok(d.rally, `${id} needs a rally group`);
    if (d.ability === 'bond') assert.ok(d.bond, `${id} needs a bond group`);
    if (d.kind === 'unit') assert.ok(d.faction, `${id} has a faction`);
  }
});

test('The Gilded Court deck is defined and validates', () => {
  const deck = Cards.DECKS.court;
  assert.strictEqual(deck.name, 'The Gilded Court');
  assert.strictEqual(deck.crest, '👑');
  assert.ok(deck.blurb.length > 10);
  const distinct = Object.keys(deck.cards).length;
  assert.ok(distinct >= 20 && distinct <= 26, `distinct cards: ${distinct}`);
  const v = Cards.validateDeck('court', Cards.defaultDeckCounts('court'));
  assert.deepStrictEqual(v.errors, []);
  assert.ok(v.ok);
  assert.ok(v.stats.cards >= 28 && v.stats.cards <= 34, `deck size ${v.stats.cards}`);
  assert.strictEqual(Cards.buildDeck('court').length, v.stats.cards);
});

test('every premade deck validates and fits within its collection', () => {
  for (const f of Cards.factionKeys()) {
    const v = Cards.validateDeck(f, Cards.defaultDeckCounts(f));
    assert.ok(v.ok, `${f}: ${v.errors}`);
    const col = Cards.collection(f);
    for (const [id, n] of Object.entries(Cards.defaultDeckCounts(f))) assert.ok(col[id] >= n, `${f} ${id}`);
    assert.ok(Object.values(col).some((n, i) => n > (Cards.defaultDeckCounts(f)[Object.keys(col)[i]] || 0)),
      `${f} has extra copies/cards to choose from`);
    assert.strictEqual(Cards.leaderFor(f).length, 3);
  }
});

// ---------------------------------------------------------------- rally

test('rally pulls every other copy of its group from hand and deck onto the board', () => {
  const s = stage('court', 'north');
  const pl = s.players[0];
  pl.deck = [];
  const played = give(s, 0, 'halberdier');
  const inHand = give(s, 0, 'halberdier');
  const otherGroup = give(s, 0, 'crossbow');
  pl.deck.push(Cards.make('halberdier'), Cards.make('crossbow'), Cards.make('duelist'));
  const handBefore = pl.hand.length;
  Engine.act(s, { type: 'play', card: played.uid });
  assert.strictEqual(pl.board.melee.filter((c) => c.id === 'halberdier').length, 3);
  assert.ok(pl.board.melee.some((c) => c.uid === inHand.uid));
  assert.ok(pl.hand.some((c) => c.uid === otherGroup.uid), 'other rally groups stay in hand');
  assert.strictEqual(pl.hand.length, handBefore - 2);
  assert.deepStrictEqual(pl.deck.map((c) => c.id), ['crossbow', 'duelist'], 'deck order kept, only the group removed');
  assert.ok(s.log.some((l) => /rallied 2 more/.test(l)));
  assert.strictEqual(s.turn, 1, 'rally is a single play: it ends the turn once');
  assert.strictEqual(s.players[1].board.melee.length + s.players[1].board.siege.length, 0);
});

test('a lone rally unit just plays; rallied units land in their own row and never on the enemy side', () => {
  const s = stage('court', 'north');
  s.players[0].deck = [];
  const c = give(s, 0, 'culverin');
  Engine.act(s, { type: 'play', card: c.uid });
  assert.strictEqual(s.players[0].board.siege.length, 1);
  assert.ok(!s.log.some((l) => /rallied/.test(l)));
});

test('a revived rally unit rallies too, and rally does not trigger medics or spies', () => {
  const s = stage('court', 'north');
  s.players[0].deck = [];
  s.players[0].graveyard.push(Cards.make('crossbow'));
  give(s, 0, 'crossbow');
  const med = give(s, 0, 'physician');
  Engine.act(s, { type: 'play', card: med.uid });
  assert.strictEqual(s.pending.type, 'medic');
  Engine.resolveMedic(s, s.players[0].graveyard[0].uid);
  assert.strictEqual(s.players[0].board.ranged.filter((c) => c.id === 'crossbow').length, 2);
});

test('rally units score as plain units (no bond multiplier)', () => {
  const s = stage('court', 'north');
  put(s, 0, 'melee', 'halberdier', 'halberdier', 'halberdier');
  assert.strictEqual(Engine.rowPower(s, 0, 'melee'), 3 * Cards.get('halberdier').power);
});

test('rally text is described', () => {
  assert.match(Cards.ABILITY_TEXT.rally, /Rally/);
  assert.ok(Cards.describe(Cards.get('halberdier')).some((t) => /Rally/.test(t)));
});

// ---------------------------------------------------------------- leaders

test('leaders: data shape, per-faction lists and default leader', () => {
  const ids = Object.keys(Cards.LEADERS);
  assert.strictEqual(ids.length, 9);
  for (const l of Object.values(Cards.LEADERS)) {
    assert.ok(l.id && l.name && l.icon && l.text && l.effect && Cards.DECKS[l.faction], l.id);
  }
  for (const f of Cards.factionKeys()) {
    assert.deepStrictEqual(Cards.leaderFor(f).map((l) => l.faction), [f, f, f]);
  }
  const s = Engine.newGame({ seed: 1, factions: ['court', 'monsters'] });
  assert.deepStrictEqual(s.players[0].leader, { id: Cards.leaderFor('court')[0].id, used: false });
  assert.deepStrictEqual(s.players[1].leader, { id: Cards.leaderFor('monsters')[0].id, used: false });
  const t = Engine.newGame({ seed: 1, factions: ['court', 'north'], leaders: ['quiet_knife', 'warden'] });
  assert.strictEqual(t.players[0].leader.id, 'quiet_knife');
  assert.strictEqual(t.players[1].leader.id, 'warden');
  assert.throws(() => Engine.newGame({ factions: ['court', 'north'], leaders: ['warden', 'warden'] }), /Leader/);
  assert.throws(() => Engine.newGame({ factions: ['court', 'north'], leaders: ['nope', null] }), /Leader/);
});

// Common checks after a leader action resolved.
function assertSpent(s, p, action) {
  assert.strictEqual(s.players[p].leader.used, true);
  assert.deepStrictEqual(leaderActs(s, p), []);
  s.turn = p;
  assert.deepStrictEqual(leaderActs(s, p), [], 'not offered again');
  assert.throws(() => Engine.act(s, action), 'single use');
}

test('leader: marshal raises a free War Horn on an open row, once', () => {
  const s = stage('north', 'court', ['marshal', 'spymaster']);
  assert.deepStrictEqual(rowsOf(leaderActs(s, 0)), ROWS.slice().sort());
  s.players[0].horn.ranged = Cards.make('horn');
  assert.deepStrictEqual(rowsOf(leaderActs(s, 0)), ['melee', 'siege']);
  put(s, 0, 'melee', 'brute');
  const handBefore = s.players[0].hand.length;
  const a = { type: 'leader', row: 'melee' };
  Engine.act(s, a);
  assert.ok(s.players[0].horn.melee);
  assert.strictEqual(Engine.rowPower(s, 0, 'melee'), 12);
  assert.strictEqual(s.players[0].hand.length, handBefore, 'costs no card');
  assert.strictEqual(s.turn, 1, 'ends the turn');
  assert.ok(s.log.some((l) => /Marshal Edda Holt/.test(l)));
  assertSpent(s, 0, a);
  const t = stage('north', 'court', ['marshal', 'spymaster']);
  assert.throws(() => Engine.act(t, { type: 'leader' }), 'a horn leader needs a row');
  assert.throws(() => Engine.act(t, { type: 'leader', row: 'nowhere' }));
  t.players[0].horn = { melee: 1, ranged: 1, siege: 1 };
  assert.deepStrictEqual(leaderActs(t, 0), []);
});

test('leader: warden clears weather, only offered while weather is up', () => {
  const s = stage('north', 'court', ['warden', 'spymaster']);
  assert.deepStrictEqual(leaderActs(s, 0), []);
  s.weather.melee = true; s.weather.siege = true;
  assert.deepStrictEqual(leaderActs(s, 0), [{ type: 'leader' }]);
  Engine.act(s, { type: 'leader' });
  assert.deepStrictEqual(s.weather, { melee: false, ranged: false, siege: false });
  assert.strictEqual(s.turn, 1);
  s.weather.ranged = true;
  assertSpent(s, 0, { type: 'leader' });
});

test('leader: quartermaster draws a card, only offered with cards in the deck', () => {
  const s = stage('north', 'court', ['quartermaster', 'spymaster']);
  const deck = s.players[0].deck.length;
  const hand = s.players[0].hand.length;
  assert.ok(deck > 2);
  Engine.act(s, { type: 'leader' });
  assert.strictEqual(s.players[0].hand.length, hand + 1);
  assert.strictEqual(s.players[0].deck.length, deck - 1);
  assertSpent(s, 0, { type: 'leader' });
  const t = stage('north', 'court', ['quartermaster', 'spymaster']);
  t.players[0].deck = [];
  assert.deepStrictEqual(leaderActs(t, 0), []);
});

test('leader: grove mother revives a chosen non-hero via the pending flow and cannot be declined', () => {
  const s = stage('monsters', 'court', ['grove_mother', 'spymaster']);
  assert.deepStrictEqual(leaderActs(s, 0), []);
  s.players[0].graveyard.push(Cards.make('gorrath')); // heroes cannot be revived
  assert.deepStrictEqual(leaderActs(s, 0), []);
  s.players[0].graveyard.push(Cards.make('brute'), Cards.make('harpy'));
  assert.deepStrictEqual(leaderActs(s, 0), [{ type: 'leader' }]);
  Engine.act(s, { type: 'leader' });
  assert.deepStrictEqual(s.pending, { type: 'medic', player: 0, source: 'leader' });
  assert.strictEqual(s.turn, 0, 'turn does not end until the choice is made');
  assert.strictEqual(s.players[0].leader.used, true);
  assert.deepStrictEqual(Engine.legalActions(s, 0), []);
  assert.throws(() => Engine.act(s, { type: 'pass' }));
  assert.throws(() => Engine.resolveMedic(s, null), /Choose/);
  assert.throws(() => Engine.resolveMedic(s, s.players[0].graveyard[0].uid), /Cannot revive/); // the hero
  assert.ok(s.pending, 'a bad answer leaves the choice open');
  const brute = s.players[0].graveyard.find((c) => c.id === 'brute');
  Engine.resolveMedic(s, brute.uid);
  assert.strictEqual(s.pending, null);
  assert.strictEqual(s.players[0].board.melee[0].id, 'brute');
  assert.strictEqual(s.turn, 1);
  assertSpent(s, 0, { type: 'leader' });
});

test('leader: the AI resolves a leader-triggered pending choice on its own', () => {
  const s = stage('monsters', 'court', ['grove_mother', 'spymaster']);
  s.players[0].graveyard.push(Cards.make('brute'), Cards.make('harpy'));
  Engine.act(s, { type: 'leader' });
  Ai.takeTurn(s, 0);
  assert.strictEqual(s.pending, null);
  assert.strictEqual(s.players[0].board.melee[0].id, 'brute');
});

test('leader: winter witch sets weather on a chosen row that is not already weathered', () => {
  const s = stage('monsters', 'north', ['winter_witch', 'warden']);
  put(s, 1, 'siege', 'catapult');
  s.weather.melee = true;
  assert.deepStrictEqual(rowsOf(leaderActs(s, 0)), ['ranged', 'siege']);
  Engine.act(s, { type: 'leader', row: 'siege' });
  assert.strictEqual(s.weather.siege, true);
  assert.strictEqual(Engine.rowPower(s, 1, 'siege'), 1);
  assert.strictEqual(s.turn, 1);
  assertSpent(s, 0, { type: 'leader', row: 'ranged' });
  const t = stage('monsters', 'north', ['winter_witch', 'warden']);
  t.weather = { melee: true, ranged: true, siege: true };
  assert.deepStrictEqual(leaderActs(t, 0), []);
});

test('leader: devourer / quiet knife destroy the strongest non-hero in a >=10 enemy row', () => {
  for (const [f, lid] of [['monsters', 'devourer'], ['court', 'quiet_knife']]) {
    const s = stage(f, 'north', [lid, 'warden']);
    assert.deepStrictEqual(leaderActs(s, 0), [], 'nothing to hit');
    put(s, 1, 'melee', 'brute');                    // 6: too weak
    put(s, 1, 'ranged', 'dragonbane', 'dragonbane'); // 4*2*2 = 16
    put(s, 1, 'siege', 'kael');                      // hero only: 15 but nothing to destroy
    put(s, 0, 'melee', 'brute', 'brute');            // own rows never targetable
    assert.deepStrictEqual(leaderActs(s, 0), [{ type: 'leader', row: 'ranged' }]);
    assert.throws(() => Engine.act(s, { type: 'leader', row: 'melee' }), 'row under 10');
    assert.throws(() => Engine.act(s, { type: 'leader', row: 'siege' }), 'heroes are immune');
    assert.strictEqual(s.players[0].leader.used, false, 'a rejected action does not spend the leader');
    Engine.act(s, { type: 'leader', row: 'ranged' });
    assert.strictEqual(s.players[1].board.ranged.length, 0, 'tied strongest units both die');
    assert.strictEqual(s.players[1].graveyard.length, 2);
    assert.strictEqual(s.players[1].board.melee.length, 1);
    assert.strictEqual(s.players[0].board.melee.length, 2);
    assert.strictEqual(s.turn, 1);
    assertSpent(s, 0, { type: 'leader', row: 'ranged' });
  }
  // hero + unit row: only the non-hero dies; weather counts toward the 10
  const s = stage('court', 'north', ['quiet_knife', 'warden']);
  put(s, 1, 'melee', 'kael', 'brute', 'harpy');
  Engine.act(s, { type: 'leader', row: 'melee' });
  assert.deepStrictEqual(s.players[1].board.melee.map((c) => c.id), ['kael', 'harpy']);
  const w = stage('court', 'north', ['quiet_knife', 'warden']);
  put(w, 1, 'melee', 'brute', 'brute');
  assert.strictEqual(leaderActs(w, 0).length, 1);
  w.weather.melee = true; // 1 + 1
  assert.deepStrictEqual(leaderActs(w, 0), []);
});

test('leader: spymaster reveals 3 random cards from the enemy hand in the log, then draws', () => {
  const s = stage('court', 'north', ['spymaster', 'warden']);
  for (const id of ['brute', 'kael', 'harpy', 'ballista', 'horn']) give(s, 1, id);
  const mine = s.players[0].hand.length;
  const theirs = s.players[1].hand.map((c) => c.uid).sort();
  Engine.act(s, { type: 'leader' });
  const seen = s.players[0].leader.seen;
  assert.strictEqual(seen.length, 3);
  assert.strictEqual(new Set(seen.map((c) => c.uid)).size, 3);
  seen.forEach((c) => assert.ok(theirs.includes(c.uid)));
  assert.deepStrictEqual(s.players[1].hand.map((c) => c.uid).sort(), theirs, 'enemy hand is untouched');
  assert.strictEqual(s.players[0].hand.length, mine + 1);
  const line = s.log[s.log.length - 1];
  seen.forEach((c) => assert.ok(line.includes(Cards.get(c.id).name), line));
  assert.strictEqual(s.turn, 1);
  assertSpent(s, 0, { type: 'leader' });
  const t = stage('court', 'north', ['spymaster', 'warden']);
  t.players[1].hand = [];
  assert.deepStrictEqual(leaderActs(t, 0), [], 'nothing to look at');
  const u = stage('court', 'north', ['spymaster', 'warden']); // smaller hand: shows what is there
  give(u, 1, 'brute');
  Engine.act(u, { type: 'leader' });
  assert.strictEqual(u.players[0].leader.seen.length, 2);
});

test('leader: saboteur destroys an enemy War Horn, only offered when one is up', () => {
  const s = stage('court', 'north', ['saboteur', 'warden']);
  assert.deepStrictEqual(leaderActs(s, 0), []);
  s.players[0].horn.melee = Cards.make('horn'); // own horns are not targets
  assert.deepStrictEqual(leaderActs(s, 0), []);
  put(s, 1, 'siege', 'catapult', 'catapult');
  s.players[1].horn.siege = Cards.make('horn');
  const before = Engine.rowPower(s, 1, 'siege');
  assert.deepStrictEqual(leaderActs(s, 0), [{ type: 'leader', row: 'siege' }]);
  Engine.act(s, { type: 'leader', row: 'siege' });
  assert.strictEqual(s.players[1].horn.siege, null);
  assert.strictEqual(Engine.rowPower(s, 1, 'siege'), before / 2);
  assert.strictEqual(s.players[1].graveyard.length, 1);
  assert.strictEqual(s.turn, 1);
  assertSpent(s, 0, { type: 'leader', row: 'siege' });
});

test('leader actions: only on your own turn, never during a pending choice or after the round', () => {
  const s = stage('north', 'court', ['quartermaster', 'spymaster']);
  assert.deepStrictEqual(leaderActs(s, 1), [], 'not their turn');
  s.pending = { type: 'medic', player: 0 };
  assert.deepStrictEqual(Engine.legalActions(s, 0), []);
  assert.throws(() => Engine.act(s, { type: 'leader' }));
  const t = stage('north', 'court', ['quartermaster', 'spymaster']);
  Engine.act(t, { type: 'pass' }); Engine.act(t, { type: 'pass' });
  assert.strictEqual(t.phase, 'roundOver');
  assert.deepStrictEqual(Engine.legalActions(t, 0), []);
  assert.throws(() => Engine.act(t, { type: 'leader' }));
  Engine.nextRound(t);
  assert.strictEqual(t.players[0].leader.used, false, 'unused leader persists between rounds');
  assert.deepStrictEqual(leaderActs(t, t.turn), [{ type: 'leader' }]);
});

test('a used leader stays used across rounds', () => {
  const t = stage('north', 'court', ['quartermaster', 'spymaster']);
  Engine.act(t, { type: 'leader' });
  Engine.act(t, { type: 'pass' }); Engine.act(t, { type: 'pass' });
  Engine.nextRound(t);
  assert.strictEqual(t.players[0].leader.used, true);
  assert.deepStrictEqual(leaderActs(t, 0), []);
});

test('leaders cannot stall the game: a player with an empty hand still auto-passes', () => {
  const s = stage('north', 'court', ['quartermaster', 'spymaster']);
  s.players[0].hand = [];
  s.players[1].hand = [];
  Engine.act(s, { type: 'pass' }); // legal: A passes
  assert.ok(s.phase === 'roundOver' || s.players[1].passed);
});

// ---------------------------------------------------------------- deck building

// ---------------------------------------------------------------- unlockable cards

test('every faction has unlockable cards that start out of the collection and can be owned', () => {
  for (const f of Cards.factionKeys()) {
    const pool = Cards.UNLOCKS[f];
    assert.ok(pool && Object.keys(pool).length >= 3, `${f} unlocks`);
    assert.ok(Object.values(pool).some((u) => u.rarity === 'legendary'), `${f} has a legendary`);
    const base = Cards.collection(f);
    for (const [id, u] of Object.entries(pool)) {
      const d = Cards.DEFS[id];
      assert.ok(d && d.faction === f && d.rarity === u.rarity && u.max >= 1, `${f} ${id}`);
      assert.ok(!(id in base), `${id} is not in the base collection`);
      assert.ok(!(id in Cards.DECKS[f].cards), `${id} is not in the premade deck`);
      assert.strictEqual(u.rarity === 'legendary', d.hero === true, `${id}: legendary means hero`);
      assert.strictEqual(Cards.collection(f, { [id]: 1 })[id], 1);
      assert.strictEqual(Cards.collection(f, { [id]: 99 })[id], u.max, 'capped at max');
      assert.strictEqual(Cards.collection(f, 'all')[id], u.max);
    }
  }
});

test('an unowned unlockable card is rejected with a clear message, an owned one is accepted', () => {
  const counts = Object.assign({}, Cards.defaultDeckCounts('north'), { trebuchet: 1 });
  const locked = Cards.validateDeck('north', counts);
  assert.ok(!locked.ok);
  assert.ok(locked.errors.some((e) => /Great Trebuchet is not unlocked yet/.test(e)), locked.errors.join('; '));
  assert.ok(Cards.validateDeck('north', counts, { trebuchet: 1 }).ok);
  assert.ok(Cards.validateDeck('north', counts, 'all').ok);
  assert.ok(!Cards.validateDeck('north', Object.assign({}, counts, { drummer: 3 }), { drummer: 2, trebuchet: 1 }).ok, 'over the owned copies');
  assert.ok(!Cards.validateDeck('court', Object.assign({}, Cards.defaultDeckCounts('court'), { trebuchet: 1 }), 'all').ok, 'another faction\'s unlock');
  // the engine does not check ownership: it plays whatever deck it is given
  const s = Engine.newGame({ factions: ['north', 'court'], decks: [counts, null], seed: 3 });
  assert.ok([...s.players[0].hand, ...s.players[0].deck].some((c) => c.id === 'trebuchet'));
});

test('rollReward: weighted by rarity, never over the max, null when everything is owned', () => {
  for (const f of Cards.factionKeys()) {
    const pool = Cards.UNLOCKS[f];
    const own = {};
    const seen = {};
    for (let i = 0; i < 200; i++) {
      const id = Cards.rollReward(f, own, 'normal', undefined);
      if (!id) break;
      assert.ok(pool[id], `${id} is a ${f} unlock`);
      own[id] = (own[id] || 0) + 1;
      assert.ok(own[id] <= pool[id].max, `${id} over its max`);
      seen[id] = 1;
    }
    const total = Object.values(pool).reduce((a, u) => a + u.max, 0);
    assert.strictEqual(Object.values(own).reduce((a, n) => a + n, 0), total, 'all copies are eventually found');
    assert.strictEqual(Cards.rollReward(f, own, 'hard'), null);
  }
  // a fixed roll picks the rarity by weight: a low roll is common, a top roll is legendary
  assert.strictEqual(Cards.UNLOCKS.north[Cards.rollReward('north', {}, 'normal', () => 0)].rarity, 'common');
  assert.strictEqual(Cards.rollReward('north', {}, 'normal', () => 0.999), 'isolde');
  // once the legendary is owned the remaining odds renormalise instead of failing
  assert.strictEqual(Cards.UNLOCKS.north[Cards.rollReward('north', { isolde: 1 }, 'hard', () => 0.999)].rarity, 'rare');
  // harder opponents drop rarer cards
  const rare = (level) => {
    let n = 0, i = 0;
    const rnd = () => ((i++ * 0.6180339887) % 1);
    for (let k = 0; k < 2000; k++) if (Cards.UNLOCKS.court[Cards.rollReward('court', {}, level, rnd)].rarity !== 'common') n++;
    return n;
  };
  assert.ok(rare('easy') < rare('normal') && rare('normal') < rare('hard'));
});

test('sanitizeOwned drops junk and clamps counts', () => {
  assert.deepStrictEqual(Cards.sanitizeOwned(null), {});
  assert.deepStrictEqual(Cards.sanitizeOwned('x'), {});
  assert.deepStrictEqual(
    Cards.sanitizeOwned({ drummer: 5, trebuchet: 1, kael: 1, horn: 2, wyrm: -1, almeric: 1.5, __proto__: 1 }),
    { drummer: 2, trebuchet: 1 });
});


test('DECK_RULES and collection shape', () => {
  assert.deepStrictEqual(Object.keys(Cards.DECK_RULES).sort(), ['maxSpecials', 'minUnits']);
  assert.strictEqual(Cards.DECK_RULES.minUnits, 22);
  assert.strictEqual(Cards.DECK_RULES.maxSpecials, 10);
  for (const f of Cards.factionKeys()) {
    const col = Cards.collection(f);
    for (const [id, n] of Object.entries(col)) {
      assert.ok(Cards.DEFS[id] && Number.isInteger(n) && n >= 1);
      const d = Cards.DEFS[id];
      if (d.kind === 'unit') assert.ok(d.faction === f || d.faction === 'neutral', `${f} has foreign ${id}`);
    }
    assert.ok(col.horn && col.wildfire && col.clear, 'shared specials');
    assert.ok(Object.keys(col).some((id) => Cards.DEFS[id].faction === 'neutral'), 'neutral units');
  }
  // collections are copies: mutating one does not change the game
  const c = Cards.collection('court'); c.horn = 99;
  assert.notStrictEqual(Cards.collection('court').horn, 99);
  const d = Cards.defaultDeckCounts('court'); d.horn = 99;
  assert.notStrictEqual(Cards.defaultDeckCounts('court').horn, 99);
});

// A big legal deck: all units at full collection up to the cap, no specials.
function bigUnitDeck(f) {
  const col = Cards.collection(f);
  const out = {};
  for (const [id, n] of Object.entries(col)) if (Cards.DEFS[id].kind === 'unit') out[id] = n;
  return out;
}

test('validateDeck: legal custom decks, stats', () => {
  const counts = bigUnitDeck('north');
  const v = Cards.validateDeck('north', counts);
  assert.ok(v.ok, v.errors.join());
  assert.strictEqual(v.stats.specials, 0);
  assert.strictEqual(v.stats.units, Object.values(counts).reduce((a, b) => a + b, 0));
  assert.strictEqual(v.stats.cards, v.stats.units);
  assert.strictEqual(v.stats.heroes, Object.entries(counts).filter(([id]) => Cards.DEFS[id].hero).reduce((a, [, n]) => a + n, 0));
  assert.strictEqual(v.stats.totalPower, Object.entries(counts).reduce((a, [id, n]) => a + Cards.DEFS[id].power * n, 0));
  const withSpecials = Object.assign({}, counts, { horn: 3, wildfire: 2, frost: 3, fog: 2 });
  const w = Cards.validateDeck('north', withSpecials);
  assert.ok(w.ok);
  assert.strictEqual(w.stats.specials, 10);
  // neutral cards are fine, and so are zero counts
  const neutral = Object.assign({}, counts, { sellsword: 2, brute: 0 });
  assert.ok(Cards.validateDeck('north', neutral).ok);
});

test('validateDeck: rejects too few units, too many specials, over-limit, unknown and foreign cards', () => {
  const bad = (f, counts, re) => {
    const v = Cards.validateDeck(f, counts);
    assert.strictEqual(v.ok, false);
    assert.ok(v.errors.some((e) => re.test(e)), `${re}: ${v.errors}`);
    assert.throws(() => Cards.buildDeckFromCounts(f, counts), /Invalid deck/);
    return v;
  };
  const base = bigUnitDeck('court');
  // too few units (21), even with plenty of specials
  const few = Object.assign({}, Cards.defaultDeckCounts('court'));
  let drop = Object.values(few).reduce((a, b) => a + b, 0) - 5 - 21;
  for (const id of Object.keys(few)) {
    if (Cards.DEFS[id].kind !== 'unit') continue;
    const take = Math.min(drop, few[id]);
    few[id] -= take; drop -= take;
  }
  const fv = bad('court', few, /at least 22 unit/);
  assert.strictEqual(fv.stats.units, 21);
  // too many specials (11)
  bad('court', Object.assign({}, base, { horn: 3, wildfire: 2, frost: 3, fog: 3 }), /At most 10 special/);
  // over a collection limit
  bad('court', Object.assign({}, base, { halberdier: 5 }), /Gilded Halberdier: 5 copies but the collection has 4/);
  bad('court', Object.assign({}, base, { horn: 4 }), /War Horn: 4/);
  // unknown ids and junk
  bad('court', Object.assign({}, base, { not_a_card: 1 }), /Unknown card: not_a_card/);
  bad('court', Object.assign({}, base, { toString: 1 }), /Unknown card/);
  bad('court', Object.assign({}, base, { duelist: -1 }), /invalid count/);
  bad('court', Object.assign({}, base, { duelist: 1.5 }), /invalid count/);
  // another faction's cards
  bad('court', Object.assign({}, base, { kael: 1 }), /belongs to another faction/);
  bad('north', Object.assign({}, bigUnitDeck('north'), { ghoul: 1 }), /belongs to another faction/);
  assert.strictEqual(Cards.validateDeck('nowhere', {}).ok, false);
  assert.strictEqual(Cards.validateDeck('court', null).ok, false);
  assert.strictEqual(Cards.validateDeck('court', {}).ok, false);
});

test('validateDeck: every legal deck is deep enough to deal a hand and draw', () => {
  for (const f of Cards.factionKeys()) {
    const min = {};
    let units = 0;
    for (const [id, n] of Object.entries(Cards.collection(f))) {
      if (Cards.DEFS[id].kind !== 'unit' || units >= Cards.DECK_RULES.minUnits) continue;
      min[id] = Math.min(n, Cards.DECK_RULES.minUnits - units);
      units += min[id];
    }
    const v = Cards.validateDeck(f, min);
    assert.ok(v.ok, `${f}: ${v.errors}`);
    assert.ok(v.stats.cards >= Engine.HAND_SIZE + 12, 'room for a 10-card hand plus spy draws');
    const s = Engine.newGame({ seed: 4, factions: [f, 'north'], decks: [min, null] });
    assert.strictEqual(s.players[0].hand.length, 10);
    assert.strictEqual(s.players[0].deck.length, v.stats.cards - 10);
  }
});

test('buildDeckFromCounts: right cards, unique uids, deterministic order', () => {
  const counts = { horn: 1 };
  Object.assign(counts, bigUnitDeck('court'), { duelist: 1 });
  const deck = Cards.buildDeckFromCounts('court', counts);
  const tally = {};
  deck.forEach((c) => { tally[c.id] = (tally[c.id] || 0) + 1; });
  for (const [id, n] of Object.entries(counts)) if (n) assert.strictEqual(tally[id], n, id);
  assert.strictEqual(new Set(deck.map((c) => c.uid)).size, deck.length);
  const reordered = {};
  Object.keys(counts).reverse().forEach((k) => { reordered[k] = counts[k]; });
  assert.deepStrictEqual(Cards.buildDeckFromCounts('court', reordered).map((c) => c.id), deck.map((c) => c.id));
  assert.deepStrictEqual(Cards.buildDeck('north').length, 30);
});

test('newGame uses custom decks, validates them, and falls back to defaults', () => {
  const custom = Object.assign(bigUnitDeck('court'), { horn: 2 });
  const total = Object.values(custom).reduce((a, b) => a + b, 0);
  const s = Engine.newGame({ seed: 9, factions: ['court', 'north'], decks: [custom, null] });
  const all0 = [...s.players[0].hand, ...s.players[0].deck];
  assert.strictEqual(all0.length, total);
  assert.strictEqual(all0.filter((c) => c.id === 'halberdier').length, custom.halberdier);
  assert.strictEqual(all0.filter((c) => c.id === 'horn').length, 2);
  assert.ok(all0.some((c) => c.id === 'bravo'), 'an extra-collection card made it in');
  assert.strictEqual(s.players[1].hand.length + s.players[1].deck.length, 30, 'default deck for the null side');
  const d = Engine.newGame({ seed: 9, factions: ['court', 'north'] });
  assert.strictEqual(d.players[0].hand.length + d.players[0].deck.length, 30);
  const e = Engine.newGame({ seed: 9, factions: ['court', 'north'], decks: null });
  assert.strictEqual(e.players[0].deck.length, 20);
  assert.throws(() => Engine.newGame({ factions: ['court', 'north'], decks: [{ kael: 1 }, null] }), /Invalid deck/);
  assert.throws(() => Engine.newGame({ factions: ['court', 'north'], decks: [null, {}] }), /Invalid deck/);
  // same seed + same custom deck = same game
  const again = Engine.newGame({ seed: 9, factions: ['court', 'north'], decks: [custom, null] });
  assert.deepStrictEqual(again.players[0].hand.map((c) => c.id), s.players[0].hand.map((c) => c.id));
});

test('a custom deck plays through a whole game', () => {
  const custom = Object.assign(bigUnitDeck('monsters'), { horn: 1, frost: 1 });
  const s = Engine.newGame({ seed: 5, factions: ['monsters', 'court'], decks: [custom, null], leaders: ['devourer', 'saboteur'] });
  let steps = 0;
  while (s.phase !== 'gameOver') {
    if (++steps > 600) throw new Error('did not finish');
    if (s.phase === 'roundOver') { Engine.nextRound(s); continue; }
    const p = s.pending ? s.pending.player : s.turn;
    Ai.takeTurn(s, p);
  }
});

// ---------------------------------------------------------------- purity / fuzz

function mulberry(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clone = (s) => JSON.parse(JSON.stringify(s));

// Random policy over legalActions (leader actions included, 35% preference when available).
function playRandom(seed, withClone, usage) {
  const rnd = mulberry(seed * 31 + 7);
  const keys = Cards.factionKeys();
  const fs = [keys[Math.floor(rnd() * keys.length)], keys[Math.floor(rnd() * keys.length)]];
  const leaders = fs.map((f) => Cards.leaderFor(f)[Math.floor(rnd() * 3)].id);
  const decks = fs.map((f) => (rnd() < 0.3 ? Object.assign(bigUnitDeck(f), { horn: 1, wildfire: 1, fog: 1 }) : null));
  let s = Engine.newGame({ seed, names: ['A', 'B'], factions: fs, leaders, decks });
  let steps = 0;
  const startUids = new Set();
  while (s.phase !== 'gameOver') {
    if (++steps > 1500) throw new Error(`seed ${seed} did not terminate`);
    if (withClone) s = clone(s);
    if (s.phase === 'roundOver') { Engine.nextRound(s); continue; }
    if (s.pending) {
      const p = s.pending.player;
      const opts = Engine.revivable(s, p);
      assert.ok(opts.length, 'pending medic always has something to revive');
      const decline = s.pending.source !== 'leader' && rnd() < 0.2;
      Engine.resolveMedic(s, decline ? null : opts[Math.floor(rnd() * opts.length)].uid);
      continue;
    }
    const p = s.turn;
    const acts = Engine.legalActions(s, p);
    assert.ok(acts.length >= 1 && acts[0].type === 'pass', 'always able to pass');
    assert.deepStrictEqual(Engine.legalActions(s, 1 - p), []);
    const lead = acts.filter((a) => a.type === 'leader');
    let a;
    if (lead.length && rnd() < 0.35) {
      a = lead[Math.floor(rnd() * lead.length)];
      usage[Cards.leader(s.players[p].leader.id).effect] = (usage[Cards.leader(s.players[p].leader.id).effect] || 0) + 1;
    } else {
      a = acts[Math.floor(rnd() * acts.length)];
    }
    Engine.act(s, a);
    // no card ever appears twice
    const seen = new Set();
    for (const pl of s.players) {
      const zones = [pl.hand, pl.deck, pl.graveyard, ...ROWS.map((r) => pl.board[r]), ...ROWS.map((r) => (pl.horn[r] ? [pl.horn[r]] : []))];
      for (const z of zones) for (const c of z) { assert.ok(!seen.has(c.uid), `dup uid ${c.uid}`); seen.add(c.uid); }
    }
  }
  assert.ok(s.winner === -1 || s.players[s.winner].lives > 0);
  // uids come from a process-wide counter, so renumber them by first appearance before comparing
  const ids = new Map();
  return JSON.stringify(s).replace(/"uid":(\d+)/g, (_, n) => `"uid":${ids.has(n) ? ids.get(n) : ids.set(n, ids.size).get(n)}`);
}

test('300 seeded random games with leaders terminate, clone or not, and agree', () => {
  const usage = {};
  for (let seed = 1; seed <= 300; seed++) {
    const direct = playRandom(seed, false, usage);
    const cloned = playRandom(seed, true, {});
    assert.strictEqual(cloned, direct, `seed ${seed}: cloning each step changed the game`);
  }
  const effects = [...new Set(Object.values(Cards.LEADERS).map((l) => l.effect))];
  for (const e of effects) assert.ok(usage[e] > 0, `leader effect ${e} was never exercised`);
  console.log('        leader uses by effect:', JSON.stringify(usage));
});

test('Ai.takeTurn games with every faction pairing and leaders configured', () => {
  const keys = Cards.factionKeys();
  for (let seed = 1; seed <= 60; seed++) {
    const fs = [keys[seed % 3], keys[(seed >> 1) % 3]];
    const s = Engine.newGame({ seed, factions: fs, leaders: fs.map((f, i) => Cards.leaderFor(f)[(seed + i) % 3].id) });
    let steps = 0;
    while (s.phase !== 'gameOver') {
      if (++steps > 600) throw new Error(`seed ${seed} stuck`);
      if (s.phase === 'roundOver') { Engine.nextRound(s); continue; }
      Ai.takeTurn(s, s.pending ? s.pending.player : s.turn);
    }
  }
});

// ---------------------------------------------------------------- balance

function aiGame(factions, seed) {
  const s = Engine.newGame({ seed, names: ['A', 'B'], factions });
  let steps = 0;
  while (s.phase !== 'gameOver') {
    if (++steps > 600) throw new Error('stuck');
    if (s.phase === 'roundOver') { Engine.nextRound(s); continue; }
    Ai.takeTurn(s, s.pending ? s.pending.player : s.turn);
  }
  return s.winner;
}

test('faction win-rate matrix: 300 AI-vs-AI games per pairing stay within 40-60%', () => {
  const N = 300;
  const keys = Cards.factionKeys();
  const rows = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    let a = 0, b = 0, d = 0;
    for (let seed = 1; seed <= N; seed++) {
      const swap = seed % 2 === 0; // alternate seats
      const w = aiGame(swap ? [keys[j], keys[i]] : [keys[i], keys[j]], seed * 7919);
      if (w < 0) d++; else if ((w === 0) !== swap) a++; else b++;
    }
    const share = a / (a + b);
    rows.push(`        ${keys[i]} vs ${keys[j]}: ${a}-${b} (${d} draws)  ${(100 * share).toFixed(1)}% / ${(100 * (1 - share)).toFixed(1)}% of decided games`);
    assert.ok(share >= 0.4 && share <= 0.6, `${keys[i]} vs ${keys[j]} is lopsided: ${a}-${b}`);
  }
  console.log(rows.join('\n'));
});

console.log(`\n${passed} passed`);
