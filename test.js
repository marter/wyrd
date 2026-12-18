// Run with: node test.js
const assert = require('assert');
const Cards = require('./cards');
const Engine = require('./engine');
const Ai = require('./ai');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n', e.stack); process.exitCode = 1; }
}

// A fresh game with empty boards so we can stage exact situations.
function stage(seed = 1) {
  const s = Engine.newGame({ seed, names: ['A', 'B'] });
  s.turn = 0;
  s.players.forEach((p) => { p.hand = []; p.board = { melee: [], ranged: [], siege: [] }; });
  return s;
}
const put = (s, p, row, ...ids) => ids.forEach((id) => s.players[p].board[row].push(Cards.make(id)));
const give = (s, p, id) => { const c = Cards.make(id); s.players[p].hand.push(c); return c; };

test('decks and hands are dealt', () => {
  const s = Engine.newGame({ seed: 7 });
  s.players.forEach((p) => assert.strictEqual(p.hand.length, 10));
});

test('tight bond multiplies by group size', () => {
  const s = stage();
  put(s, 0, 'melee', 'azure_guard', 'azure_guard', 'azure_guard');
  assert.strictEqual(Engine.rowPower(s, 0, 'melee'), 3 * (4 * 3)); // each is 4×3
});

test('morale boosts others but not itself', () => {
  const s = stage();
  put(s, 0, 'melee', 'imp', 'brute'); // 2 + (6+1)
  assert.strictEqual(Engine.rowPower(s, 0, 'melee'), 2 + 7);
});

test('weather clamps to 1, heroes immune, bond uses weathered base', () => {
  const s = stage();
  put(s, 0, 'melee', 'brute', 'kael', 'ghoul', 'ghoul');
  s.weather.melee = true;
  assert.strictEqual(Engine.rowPower(s, 0, 'melee'), 1 + 15 + 2 + 2);
});

test('horn doubles non-heroes only', () => {
  const s = stage();
  put(s, 0, 'melee', 'brute', 'kael');
  s.players[0].horn.melee = Cards.make('horn');
  assert.strictEqual(Engine.rowPower(s, 0, 'melee'), 12 + 15);
});

test('spy lands on the enemy side and draws two', () => {
  const s = stage();
  const spy = give(s, 0, 'whisperer');
  const deckBefore = s.players[0].deck.length;
  Engine.act(s, { type: 'play', card: spy.uid });
  assert.strictEqual(s.players[1].board.melee.length, 1);
  assert.strictEqual(s.players[0].hand.length, 2);
  assert.strictEqual(s.players[0].deck.length, deckBefore - 2);
});

test('wildfire kills the strongest non-hero units on both sides, ties included', () => {
  const s = stage();
  put(s, 0, 'melee', 'brute', 'kael');
  put(s, 1, 'siege', 'fire_elem', 'cave_spider');
  const sc = give(s, 0, 'wildfire');
  Engine.act(s, { type: 'play', card: sc.uid });
  assert.strictEqual(s.players[0].board.melee.length, 1); // hero left
  assert.strictEqual(s.players[1].board.siege.length, 1); // cave spider left
  assert.strictEqual(s.players[0].graveyard.length, 2);   // brute + wildfire
  assert.strictEqual(s.players[1].graveyard.length, 1);
});

test('medic revives a non-hero and ends the turn afterwards', () => {
  const s = stage();
  s.players[0].graveyard.push(Cards.make('kael'), Cards.make('brute'));
  const m = give(s, 0, 'field_medic');
  give(s, 0, 'ballista'); give(s, 1, 'ballista'); // keep both hands non-empty
  Engine.act(s, { type: 'play', card: m.uid });
  assert.deepStrictEqual(s.pending, { type: 'medic', player: 0 });
  assert.strictEqual(s.turn, 0);
  const fiend = s.players[0].graveyard.find((c) => c.id === 'brute');
  Engine.resolveMedic(s, fiend.uid);
  assert.strictEqual(s.players[0].board.melee[0].id, 'brute');
  assert.strictEqual(s.turn, 1);
  assert.throws(() => Engine.resolveMedic(s, null));
});

test('horn must go on an empty row', () => {
  const s = stage();
  const a = give(s, 0, 'horn'); const b = give(s, 0, 'horn');
  give(s, 0, 'ballista'); give(s, 1, 'ballista');
  Engine.act(s, { type: 'play', card: a.uid, row: 'ranged' });
  s.turn = 0;
  assert.throws(() => Engine.act(s, { type: 'play', card: b.uid, row: 'ranged' }));
});

test('round resolution, lives, and next-round cleanup', () => {
  const s = stage();
  put(s, 0, 'melee', 'brute');
  put(s, 1, 'melee', 'harpy');
  give(s, 0, 'ballista'); give(s, 1, 'ballista');
  Engine.act(s, { type: 'pass' });
  Engine.act(s, { type: 'pass' });
  assert.strictEqual(s.phase, 'roundOver');
  assert.strictEqual(s.lastRound.winner, 0);
  assert.strictEqual(s.players[1].lives, 1);
  Engine.nextRound(s);
  assert.strictEqual(s.round, 2);
  assert.strictEqual(s.players[0].board.melee.length, 0);
  assert.strictEqual(s.players[0].graveyard.length, 1);
  assert.strictEqual(s.turn, 0); // winner starts
});

test('a draw costs both players a life', () => {
  const s = stage();
  give(s, 0, 'ballista'); give(s, 1, 'ballista');
  Engine.act(s, { type: 'pass' }); Engine.act(s, { type: 'pass' });
  assert.strictEqual(s.lastRound.winner, -1);
  assert.deepStrictEqual(s.players.map((p) => p.lives), [1, 1]);
});

test('empty hand auto-passes', () => {
  const s = stage();
  give(s, 0, 'brute'); give(s, 1, 'harpy'); give(s, 1, 'harpy');
  Engine.act(s, { type: 'play', card: s.players[0].hand[0].uid }); // A plays last card
  assert.strictEqual(s.turn, 1);
  Engine.act(s, { type: 'play', card: s.players[1].hand[0].uid });
  assert.strictEqual(s.players[0].passed, true); // A had nothing left
  assert.strictEqual(s.turn, 1);                 // B keeps going
});

test('150 AI-vs-AI games all finish without errors', () => {
  const lens = [];
  for (let seed = 1; seed <= 150; seed++) {
    const s = Engine.newGame({
      seed, names: ['A', 'B'],
      factions: seed % 2 ? ['north', 'monsters'] : ['monsters', 'north'],
    });
    let steps = 0;
    while (s.phase !== 'gameOver') {
      if (++steps > 500) throw new Error(`seed ${seed} did not terminate`);
      if (s.phase === 'roundOver') { Engine.nextRound(s); continue; }
      Ai.takeTurn(s, s.pending ? s.pending.player : s.turn);
    }
    assert.ok(s.winner === -1 || s.players[s.winner].lives > 0);
    lens.push(s.round);
  }
  const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
  console.log(`        average rounds per game: ${avg.toFixed(2)}`);
});

console.log(`\n${passed} passed`);
