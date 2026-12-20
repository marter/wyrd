// Run with: node test-tutorial.js
// The tutorial's pure parts: staged states, the scripted opponent, the runner, and the cheat-sheet.
const assert = require('assert');
const Cards = require('./cards');
const Engine = require('./engine');
const Tutorial = require('./tutorial');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n', e.stack); process.exitCode = 1; }
}

const L = Tutorial.lessons;
const clone = (x) => JSON.parse(JSON.stringify(x));
// Card uids come from a global counter, so compare states with every uid replaced by its first-seen index.
function norm(state) {
  const map = new Map();
  return JSON.stringify(state, (k, v) => {
    if (k === 'uid' || k === 'card') { if (!map.has(v)) map.set(v, map.size); return map.get(v); }
    return v;
  });
}
const ME = 0, OPP = 1;

// Any use of Math.random while the tutorial runs is a bug.
const realRandom = Math.random;
function noRandom(fn) {
  Math.random = () => { throw new Error('Math.random used'); };
  try { return fn(); } finally { Math.random = realRandom; }
}

function checkValid(state, label) {
  assert.strictEqual(state.players.length, 2, label);
  const uids = new Set();
  for (const pl of state.players) {
    const cards = [...pl.hand, ...pl.deck, ...pl.graveyard];
    for (const r of Engine.ROWS) { cards.push(...pl.board[r]); if (pl.horn[r]) cards.push(pl.horn[r]); }
    for (const c of cards) {
      assert.ok(Cards.DEFS[c.id], `${label}: unknown card ${c.id}`);
      assert.ok(!uids.has(c.uid), `${label}: duplicate uid`);
      uids.add(c.uid);
    }
    for (const r of Engine.ROWS) for (const c of pl.board[r]) assert.strictEqual(Cards.get(c.id).row, r, `${label}: ${c.id} in the wrong row`);
    assert.ok(pl.lives > 0 && pl.lives <= 2, label);
  }
  assert.ok(Number.isFinite(Engine.total(state, ME)) && Number.isFinite(Engine.total(state, OPP)), label);
}

test('there are 8 to 10 lessons with unique ids, titles and steps', () => {
  assert.ok(L.length >= 8 && L.length <= 10, `${L.length} lessons`);
  assert.strictEqual(new Set(L.map((l) => l.id)).size, L.length);
  for (const l of L) {
    assert.ok(l.title && l.steps.length >= 1 && typeof l.setup === 'function', l.id);
    assert.strictEqual(typeof l.allowed, 'function'); assert.strictEqual(typeof l.expect, 'function'); assert.strictEqual(typeof l.opponent, 'function');
  }
});

test('every lesson stages a valid, playable state with the player to move', () => {
  for (const l of L) {
    const s = noRandom(() => l.setup());
    checkValid(s, l.id);
    assert.strictEqual(s.phase, 'playing', l.id);
    assert.strictEqual(s.turn, ME, l.id);
    assert.strictEqual(s.pending, null, l.id);
    assert.ok(Engine.legalActions(s, ME).length > 1, `${l.id}: nothing to do`);
    assert.strictEqual(s.players[ME].faction, 'north');
    assert.deepStrictEqual(s.players.map((p) => p.lives), [2, 2]);
    assert.ok(s.players.every((p) => !p.passed && p.hand.length > 0));
  }
});

test('setup is deterministic: no RNG, same state every time (modulo uids)', () => {
  for (const l of L) {
    const a = noRandom(() => l.setup());
    const b = noRandom(() => l.setup());
    assert.strictEqual(norm(a), norm(b), l.id);
  }
});

test('copy is short, plain and free of other games\' names', () => {
  const bad = /gwent|witcher|geralt|nilfgaard|scoia|cd ?projekt|scorch/i;
  for (const l of L) {
    const s0 = l.setup();
    assert.ok(l.title.length <= 28, l.title);
    l.steps.forEach((st, i) => {
      const label = `${l.id}#${i}`;
      for (const key of ['text', 'task', 'nudge']) {
        let v = st[key];
        if (v === undefined) continue;
        if (typeof v === 'function') v = v(Tutorial.createRunner().start(L.indexOf(l), i));
        assert.ok(typeof v === 'string' && v.length > 0, `${label} ${key}`);
        assert.ok(!bad.test(v), `${label} ${key}: ${v}`);
        const max = { text: 300, task: 80, nudge: 90 }[key];
        assert.ok(v.length <= max, `${label} ${key} is ${v.length} chars: ${v}`);
      }
      if (st.kind === 'act') assert.ok(st.task && st.focus.length, `${label} needs a task and a focus`);
    });
  }
});

// The ideal run: what the UI does when the player follows the coach. Returns the log of what happened.
function runIdeal(li, onStep) {
  const r = Tutorial.createRunner();
  let state = r.start(li, 0);
  const lesson = L[li];
  for (let si = 0; si < lesson.steps.length; si++) {
    assert.strictEqual(r.li, li); assert.strictEqual(r.si, si);
    const st = r.step;
    if (onStep) onStep(r, state, st, si);
    if (st.kind === 'act') {
      const before = clone(state);
      const action = st.ideal(state);
      assert.ok(r.check(action, state).ok, `${lesson.id}#${si}: ideal action is not allowed`);
      assert.ok(isLegal(state, action), `${lesson.id}#${si}: ideal action is not legal`);
      Tutorial.applyAction(state, action);
      const res = r.acted(state, before);
      assert.ok(res.done, `${lesson.id}#${si}: step not completed by the ideal action`);
      if (st.result) assert.ok(res.text.length > 0 && !/NaN|undefined/.test(res.text), `${lesson.id}#${si} result: ${res.text}`);
      // the scripted opponent answers
      let guard = 0;
      for (let a = r.opponentAction(state); a; a = r.opponentAction(state)) {
        assert.ok(guard++ < 12, 'opponent loop');
        if (a.type === 'medic') Engine.resolveMedic(state, a.uid);
        else { assert.ok(isLegal(state, a, OPP), `${lesson.id}#${si}: scripted move is not legal`); Engine.act(state, a); }
      }
      if (st.replyNote) { const note = r.note(state); assert.ok(note && !/NaN|undefined|\+-/.test(note), `${lesson.id}#${si} note: ${note}`); }
      // after the scripted replies it is the player's move again (or the round is over / a choice is pending)
      assert.ok(state.phase !== 'playing' || state.turn === ME || state.pending, `${lesson.id}#${si}: stuck on the opponent's turn`);
    }
    r.advance();
  }
  assert.strictEqual(r.fallbacks, 0, `${lesson.id}: the opponent ran out of script`);
  return state;
}
function isLegal(state, a, p = ME) {
  if (a.type === 'nextRound') return state.phase === 'roundOver';
  if (a.type === 'medic') return !!state.pending && state.pending.player === p && (a.uid == null || Engine.revivable(state, p).some((c) => c.uid === a.uid));
  // the UI sends no row for a plain unit (the engine puts it in its own row); a horn or leader names one
  return Engine.legalActions(state, p).some((x) => x.type === a.type && (x.card ?? null) === (a.card ?? null) && (a.row === undefined || x.row === a.row));
}

test('every lesson can be completed with the ideal moves, and the scripted opponent never stalls', () => {
  noRandom(() => { L.forEach((l, li) => { const end = runIdeal(li); checkValid(end, l.id); }); });
});

test('the whole tutorial runs end to end through the runner', () => {
  noRandom(() => {
    const r = Tutorial.createRunner();
    let state = r.start(0, 0);
    let steps = 0;
    for (;;) {
      const st = r.step;
      if (st.kind === 'act') {
        const before = clone(state);
        Tutorial.applyAction(state, st.ideal(state));
        assert.ok(r.acted(state, before).done);
        for (let a = r.opponentAction(state); a; a = r.opponentAction(state)) Tutorial.applyAction(state, a);
      }
      steps++;
      const adv = r.advance();
      if (adv.kind === 'end') break;
      if (adv.kind === 'lesson') state = r.start(r.li, 0);
    }
    assert.strictEqual(steps, L.reduce((n, l) => n + l.steps.length, 0));
    assert.strictEqual(r.fallbacks, 0);
  });
});

test('stateAt (used by Back) matches the state reached by playing the ideal moves', () => {
  noRandom(() => {
    L.forEach((l, li) => {
      const seen = [];
      runIdeal(li, (r, state, st, si) => seen.push(norm(state)));
      l.steps.forEach((st, si) => assert.strictEqual(norm(Tutorial.stateAt(li, si)), seen[si], `${l.id}#${si}`));
    });
  });
});

test('every act step is strict: the ideal move is allowed and every allowed legal move completes it', () => {
  noRandom(() => {
    L.forEach((l, li) => {
      l.steps.forEach((st, si) => {
        if (st.kind !== 'act') return;
        const r = Tutorial.createRunner();
        const state = r.start(li, si);
        r.start(li, si);
        const acts = candidateActions(state);
        let allowed = 0, blocked = 0;
        for (const a of acts) {
          const ok = r.check(a, state).ok;
          if (ok) {
            allowed++;
            const copy = clone(state);
            Tutorial.applyAction(copy, a);
            assert.ok(st.expect(copy, state), `${l.id}#${si}: allowed ${JSON.stringify(a)} does not complete the step`);
          } else {
            blocked++;
            const m = r.check(a, state).msg;
            assert.ok(m && m.length < 100, `${l.id}#${si}: missing nudge`);
          }
        }
        assert.ok(allowed >= 1, `${l.id}#${si}: nothing allowed`);
        if (acts.length > 1) assert.ok(blocked >= 1, `${l.id}#${si}: nothing is blocked`);
        // nonsense is never allowed
        assert.ok(!r.check({ type: 'play', card: 987654 }, state).ok);
        assert.ok(!r.check({ type: 'bogus' }, state).ok);
        assert.ok(!r.check({ type: 'play' }, state).ok);
      });
    });
  });
});

// Every action the UI could send in `state`: legal ones, plus a few it must not let through.
function candidateActions(state) {
  const acts = [];
  if (state.pending && state.pending.player === ME) {
    acts.push({ type: 'medic', uid: null });
    Engine.revivable(state, ME).forEach((c) => acts.push({ type: 'medic', uid: c.uid }));
    return acts;
  }
  if (state.phase === 'roundOver') return [{ type: 'nextRound' }];
  acts.push(...Engine.legalActions(state, ME));
  // other rows for a horn card or a leader
  for (const c of state.players[ME].hand) if (Cards.get(c.id).kind === 'horn') for (const r of Engine.ROWS) acts.push({ type: 'play', card: c.uid, row: r });
  for (const r of Engine.ROWS) acts.push({ type: 'leader', row: r });
  const seen = new Set();
  return acts.filter((a) => { const k = JSON.stringify(a); if (seen.has(k)) return false; seen.add(k); return true; })
    .filter((a) => a.type !== 'leader' && a.type !== 'play' ? true : isLegalOrHorn(state, a));
}
function isLegalOrHorn(state, a) {
  if (a.type === 'leader') return Engine.leaderActions(state, ME).some((x) => x.row === a.row);
  return isLegal(state, a);
}

test('info steps and finished steps block every action', () => {
  noRandom(() => {
    L.forEach((l, li) => {
      l.steps.forEach((st, si) => {
        const r = Tutorial.createRunner();
        const state = r.start(li, si);
        if (st.kind === 'info') {
          for (const a of candidateActions(state)) assert.ok(!r.check(a, state).ok, `${l.id}#${si} info step allows ${JSON.stringify(a)}`);
        } else {
          const before = clone(state);
          Tutorial.applyAction(state, st.ideal(state));
          r.acted(state, before); // now in the result phase
          assert.strictEqual(r.phase, 'result');
          for (const a of Engine.legalActions(state, ME)) assert.ok(!r.check(a, state).ok);
        }
      });
    });
  });
});

test('acted() does not complete a step the player has not done', () => {
  noRandom(() => {
    L.forEach((l, li) => l.steps.forEach((st, si) => {
      if (st.kind !== 'act') return;
      const r = Tutorial.createRunner();
      const state = r.start(li, si);
      assert.ok(!r.acted(state, clone(state)).done, `${l.id}#${si}: complete before anything happened`);
    }));
  });
});

test('lesson-level allowed / expect / opponent agree with the steps', () => {
  noRandom(() => {
    L.forEach((l, li) => l.steps.forEach((st, si) => {
      if (st.kind !== 'act') return;
      const r = Tutorial.createRunner();
      const state = r.start(li, si);
      const ideal = st.ideal(state);
      assert.ok(l.allowed(ideal, state, si));
      const before = clone(state);
      Tutorial.applyAction(state, ideal);
      assert.ok(l.expect(state, before, si));
      if (st.reply.length) assert.ok(l.opponent(state, si, 0), `${l.id}#${si}: first reply cannot be resolved`);
    }));
  });
});

test('the staged rounds really end: lesson 3 finishes round 1 and starts round 2', () => {
  noRandom(() => {
    const li = L.findIndex((l) => l.id === 'rounds');
    const end = runIdeal(li);
    assert.strictEqual(end.round, 2);
    assert.strictEqual(end.phase, 'playing');
    assert.strictEqual(end.turn, ME); // the round winner goes first
    assert.strictEqual(end.players[OPP].lives, 1);
    assert.strictEqual(end.players[ME].lives, 2);
  });
});

test('each lesson teaches what it says (spot checks)', () => {
  noRandom(() => {
    const byId = (id) => L.findIndex((l) => l.id === id);
    const at = (id, si) => Tutorial.stateAt(byId(id), si);
    const done = (id) => runIdeal(byId(id));
    // bond: three azure guards in melee
    assert.strictEqual(done('bond').players[ME].board.melee.filter((c) => c.id === 'azure_guard').length, 3);
    // weather: opponent's melee row is 1,1,1 + a hero 14
    const w = done('weather');
    assert.strictEqual(w.weather.melee, true);
    assert.strictEqual(Engine.rowPower(w, OPP, 'melee'), 1 + 1 + 1 + 14);
    assert.ok(Engine.total(w, ME) > Engine.total(w, OPP), 'the player leads after the weather lesson');
    // horn + wildfire
    const h = done('horn');
    assert.ok(h.players[ME].horn.ranged);
    assert.strictEqual(h.players[OPP].board.siege.length, 0);
    assert.ok(h.players[ME].board.ranged.length === 3, 'wildfire must not burn the player\'s own units here');
    // spy + medic
    const sp = done('spy');
    assert.ok(sp.players[OPP].board.melee.some((c) => c.id === 'whisperer'));
    assert.ok(sp.players[ME].board.siege.some((c) => c.id === 'ballista'));
    assert.strictEqual(sp.pending, null);
    // leader
    const ld = done('leader');
    assert.ok(ld.players[ME].leader.used && ld.players[ME].horn.melee);
    // heroes
    assert.ok(done('heroes').players[ME].board.melee.some((c) => c.id === 'kael'));
    // the medic picker only offers non-heroes, and the ballista is one of them
    const picker = Tutorial.stateAt(byId('spy'), 4);
    assert.ok(picker.pending && picker.pending.player === ME);
    const offered = Engine.revivable(picker, ME).map((c) => c.id);
    assert.ok(offered.includes('ballista') && !offered.includes('ilsa'));
    assert.ok(at('play', 0).players[ME].hand.some((c) => c.id === 'tamsin'));
  });
});

test('runner: back / skip targets and navigation', () => {
  noRandom(() => {
    const r = Tutorial.createRunner();
    r.start(2, 0);
    assert.deepStrictEqual(r.backTarget(), [1, 0]);
    r.start(2, 1);
    assert.deepStrictEqual(r.backTarget(), [2, 0]);
    // finished step: back restarts it
    const state = r.start(2, 1);
    const before = clone(state);
    Tutorial.applyAction(state, r.step.ideal(state));
    r.acted(state, before);
    assert.deepStrictEqual(r.backTarget(), [2, 1]);
    assert.deepStrictEqual(r.skipTarget(), [3, 0]);
    r.start(L.length - 1, 0);
    assert.strictEqual(r.skipTarget(), null);
    r.start(0, 0);
    assert.deepStrictEqual(r.backTarget(), [0, 0]);
    assert.throws(() => r.start(99, 0));
    assert.throws(() => r.start(0, 99));
    // advance walks every step then ends
    r.start(L.length - 1, L[L.length - 1].steps.length - 1);
    assert.strictEqual(r.advance().kind, 'end');
  });
});

test('scripted opponent: resolves specs by card id and never uses the AI or RNG', () => {
  noRandom(() => {
    const s = L[1].setup();
    const a = Tutorial.resolveOpponent({ type: 'play', id: 'harpy' }, s);
    assert.strictEqual(a.type, 'play');
    assert.strictEqual(s.players[OPP].hand.find((c) => c.uid === a.card).id, 'harpy');
    assert.strictEqual(Tutorial.resolveOpponent({ type: 'play', id: 'kael' }, s), null);
    assert.deepStrictEqual(Tutorial.resolveOpponent({ type: 'pass' }, s), { type: 'pass' });
    assert.strictEqual(Tutorial.resolveOpponent(undefined, s), null);
    // not their turn: no move
    assert.strictEqual(Tutorial.opponentNext(s, { reply: [{ type: 'pass' }] }, 0), null);
  });
  const src = require('fs').readFileSync(require('path').join(__dirname, 'tutorial.js'), 'utf8');
  assert.ok(!/Math\.random|require\(['"]\.\/ai['"]\)|Ai\.|setTimeout|setInterval|Date\.now/.test(src.replace(/\/\/.*$/gm, '')), 'tutorial.js must stay pure');
});

// ---------------------------------------------------------------- cheat-sheet
test('cheat-sheet: sections generated from the card data', () => {
  const sections = Tutorial.rules();
  assert.deepStrictEqual(sections.map((s) => s.id), ['goal', 'rows', 'abilities', 'specials', 'leaders', 'factions', 'tips']);
  const text = JSON.stringify(sections);
  assert.ok(!/NaN|undefined|\[object/.test(text));
  const by = (id) => sections.find((s) => s.id === id);
  // abilities: every ability in cards.js, with the engine's own wording
  const ab = by('abilities').blocks.find((b) => b.t === 'cards').items;
  assert.strictEqual(ab.length, Object.keys(Cards.ABILITY_TEXT).length);
  for (const key of Object.keys(Cards.ABILITY_TEXT)) {
    assert.ok(Tutorial.ABILITY_ICON[key], `icon for ${key}`);
    const it = ab.find((x) => Cards.get(x.id).ability === key);
    assert.ok(it, key);
    assert.ok(Cards.ABILITY_TEXT[key].includes(it.text), key);
    assert.ok(!Cards.get(it.id).hero);
  }
  // specials: horn, wildfire and all four weathers
  const sp = by('specials').blocks.find((b) => b.t === 'cards').items.map((x) => x.id);
  assert.deepStrictEqual(sp.sort(), ['clear', 'fog', 'frost', 'horn', 'rain', 'wildfire'].sort());
  // leaders: all nine, grouped by faction, with the engine's text
  const groups = by('leaders').blocks.find((b) => b.t === 'leaders').groups;
  assert.strictEqual(groups.length, Cards.factionKeys().length);
  const names = groups.flatMap((g) => g.items.map((i) => i.title));
  assert.strictEqual(names.length, 9);
  for (const l of Object.values(Cards.LEADERS)) {
    assert.ok(names.includes(l.name), l.name);
    assert.ok(text.includes(JSON.stringify(l.text).slice(1, -1)), l.name);
  }
  // houses
  const fs = by('factions').blocks.find((b) => b.t === 'factions').items;
  assert.strictEqual(fs.length, 3);
  for (const f of Cards.factionKeys()) {
    const it = fs.find((x) => x.name === Cards.DECKS[f].name);
    assert.ok(it && it.crest === Cards.DECKS[f].crest && it.blurb === Cards.DECKS[f].blurb && it.leaders.length === 3, f);
  }
  // numbers come from the engine
  assert.ok(text.includes(`dealt ${Engine.HAND_SIZE} cards`));
  assert.ok(text.includes(`at least ${Cards.DECK_RULES.minUnits} unit cards`));
});

test('cheat-sheet text is short and plain', () => {
  for (const s of Tutorial.rules()) {
    assert.ok(s.title.length <= 12 && s.icon, s.id);
    for (const b of s.blocks) {
      if (b.t === 'p') assert.ok(b.text.length < 320, s.id);
      if (b.t === 'list' || b.t === 'cards') for (const it of b.items) assert.ok(it.title && it.text.length < 260, `${s.id}: ${it.title}`);
    }
  }
});

test('"try" steps point at the button they let the player press', () => {
  const tools = Tutorial.lessons.find((l) => l.id === 'tools');
  const tries = tools.steps.filter((st) => st.try);
  assert.deepStrictEqual(tries.map((st) => st.try), ['hint', 'auto']);
  for (const st of tries) {
    assert.strictEqual(st.kind, 'info', 'a try step is a normal info step: Next always works');
    assert.deepStrictEqual(st.focus, [st.try]);
  }
  for (const l of Tutorial.lessons) for (const st of l.steps) if (st.try) assert.strictEqual(l.id, 'tools');
});

console.log(`\n${passed} tutorial tests passed`);
