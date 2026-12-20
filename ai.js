// The computer opponent, in three strengths.
//
//   easy    greedy and forgiving: throws its strongest card at the problem, passes early,
//           never uses its leader and never bluffs.
//   normal  the classic heuristic: cheapest card that improves the position, saves heroes,
//           passes when well ahead, and uses its leader when it clearly pays off.
//   hard    plans: it samples what the opponent could be holding (from public information
//           only: what has been played, the faction's deck and the hand sizes), tries every
//           sensible move on those worlds, plays the round out with a fast model of the
//           opponent and scores where that leaves the *game* (lives, cards in hand, leader).
//           That is what lets it concede a round it cannot win cheaply, hold heroes and
//           weather until they matter, and pass while ahead.
//
// decide() works out a move and a plain-English reason without changing the game (it never
// mutates its input and never uses Math.random); apply() carries it out. The UI uses the split
// to show the reason before auto-play moves and for hints.
//
//   decide(state, p, { level }) -> { kind: 'action', action, card, reason, leader? }
//                                | { kind: 'medic', uid|null, card, reason }
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cards'), require('./engine'));
  else global.Ai = factory(global.Cards, global.Engine);
})(this, function (Cards, Engine) {
  const ROWS = Engine.ROWS;
  const LEVELS = ['easy', 'normal', 'hard'];
  const DEFAULT_LEVEL = 'normal';
  const WEATHER_NAME = { melee: 'Hoarfrost', ranged: 'Creeping Mist', siege: 'Downpour' };
  const def = (c) => Cards.get(c.id);

  // ------------------------------------------------------------------ cloning & randomness

  // Cheap state copy for simulation: arrays and small objects are copied, cards (never
  // mutated by the engine) are shared, and the log is dropped.
  function cloneState(s) {
    const players = s.players.map((pl) => Object.assign({}, pl, {
      deck: pl.deck.slice(),
      hand: pl.hand.slice(),
      graveyard: pl.graveyard.slice(),
      board: { melee: pl.board.melee.slice(), ranged: pl.board.ranged.slice(), siege: pl.board.siege.slice() },
      horn: Object.assign({}, pl.horn),
      leader: pl.leader ? Object.assign({}, pl.leader) : pl.leader,
    }));
    return Object.assign({}, s, {
      players,
      weather: Object.assign({}, s.weather),
      pending: s.pending ? Object.assign({}, s.pending) : null,
      log: [],
    });
  }

  function mulberry(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A seed that depends only on public facts of the position (never on hidden card identities).
  function seedOf(state, p) {
    let h = state.rs | 0;
    const mix = (n) => { h = Math.imul(h ^ (n | 0), 0x9e3779b1); h ^= h >>> 15; };
    mix(state.round); mix(state.turn); mix(p);
    for (const pl of state.players) {
      mix(pl.lives); mix(pl.hand.length); mix(pl.deck.length); mix(pl.graveyard.length);
      for (const r of ROWS) mix(pl.board[r].length);
    }
    return h;
  }

  function shuffled(arr, rnd) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // ------------------------------------------------------------------ small helpers

  const lead = (s, p) => Engine.total(s, p) - Engine.total(s, 1 - p);
  const gap = (n) => (n === 0 ? 'level' : `${Math.abs(n)} behind`);
  const names = (cards) => cards.map((c) => def(c).name).join(', ');

  function bestRevive(state, p) {
    const list = Engine.revivable(state, p);
    list.sort((a, b) => Cards.get(b.id).power - Cards.get(a.id).power);
    return list[0] || null;
  }

  function resolveBest(sim, p) {
    if (sim.pending) {
      const pick = bestRevive(sim, sim.pending.player);
      Engine.resolveMedic(sim, pick ? pick.uid : null);
    }
  }

  // Try an action on a copy; returns the copy (pending medic resolved the obvious way).
  function simulate(state, p, action) {
    const sim = cloneState(state);
    Engine.act(sim, action);
    resolveBest(sim, p);
    return sim;
  }

  const cardCost = (d) => (d.kind === 'unit' ? d.power + (d.hero ? 5 : 0) : 6);

  // ------------------------------------------------------------------ the classic evaluation
  // (shared by 'normal' and by hard's model of the opponent)

  // plays: [{ action, def, raw, gain, diff, cost, card? }]
  function classicPick(base, oppPassed, myLives, plays) {
    const cheapest = (list) => list.slice().sort((a, b) => a.cost - b.cost)[0];
    const strongest = (list) => list.slice().sort((a, b) => b.gain - a.gain || a.cost - b.cost)[0];
    const pass = (why) => ({ pass: true, why });
    const play = (x, why) => ({ x, why });
    if (!plays.length) return pass('no cards left to play.');
    if (oppPassed) {
      if (base > 0) return pass(`the opponent already passed and I'm ahead by ${base}, so there's no need to spend more cards.`);
      const winners = plays.filter((x) => x.diff > 0);
      if (winners.length) return play(cheapest(winners), 'the opponent passed, and this is the cheapest card that wins the round.');
      if (myLives === 1) return play(strongest(plays), 'last life and nothing wins outright, so throw in the best card and hope to catch up.');
      return pass(`no single card can overtake the opponent (I'm ${gap(base)}), so I'll save my hand for the next round.`);
    }
    if (base >= 12) return pass(`I'm ahead by ${base}. Passing makes the opponent spend cards to catch up.`);
    const helpful = plays.filter((x) => x.gain > 0);
    if (helpful.length) return play(cheapest(helpful), 'the cheapest card that still improves my position.');
    if (base > 0) return pass(`no card improves my position and I'm ahead by ${base}.`);
    return play(strongest(plays), 'nothing clearly helps, so this is the least-bad option.');
  }

  // Exact evaluation of every play by simulating it.
  function exactPlays(state, p) {
    const q = 1 - p;
    const me = state.players[p];
    const base = lead(state, p);
    const out = [];
    for (const action of Engine.legalActions(state, p)) {
      if (action.type !== 'play') continue;
      const card = me.hand.find((c) => c.uid === action.card);
      const d = def(card);
      const sim = simulate(state, p, action);
      const diff = Engine.total(sim, p) - Engine.total(sim, q);
      const raw = diff - base;
      let gain = raw;
      if (d.ability === 'spy') gain += 6; // two fresh cards are worth something
      out.push({ action, card, def: d, diff, raw, gain, cost: cardCost(d) });
    }
    return out;
  }

  // Fast estimate of every play (no cloning for plain units); used inside rollouts.
  function estimatePlays(S, q, base) {
    const me = S.players[q];
    const opp = S.players[1 - q];
    const out = [];
    const seenKey = {};
    for (const card of me.hand) {
      const d = def(card);
      if (d.kind === 'unit') {
        const key = card.id;
        if (seenKey[key] !== undefined) { const o = seenKey[key]; out.push({ action: { type: 'play', card: card.uid, row: d.row }, def: d, raw: o.raw, gain: o.gain, diff: o.diff, cost: o.cost }); continue; }
        let raw;
        if (d.ability === 'spy') {
          const arr = opp.board[d.row];
          const before = Engine.rowPower(S, 1 - q, d.row);
          arr.push(card);
          raw = -(Engine.rowPower(S, 1 - q, d.row) - before);
          arr.pop();
        } else {
          const arr = me.board[d.row];
          const before = Engine.rowPower(S, q, d.row);
          arr.push(card);
          raw = Engine.rowPower(S, q, d.row) - before;
          arr.pop();
          if (d.ability === 'medic') {
            const r = bestRevive(S, q);
            if (r) raw += S.weather[def(r).row] ? 1 : def(r).power;
          } else if (d.ability === 'rally') {
            for (const zone of [me.hand, me.deck]) for (const c of zone) {
              const dd = def(c);
              if (c !== card && dd.ability === 'rally' && dd.rally === d.rally) raw += S.weather[dd.row] ? 1 : dd.power;
            }
          }
        }
        const gain = raw + (d.ability === 'spy' ? 6 : 0);
        const x = { action: { type: 'play', card: card.uid, row: d.row }, def: d, raw, gain, diff: base + raw, cost: cardCost(d) };
        seenKey[key] = x;
        out.push(x);
      } else if (d.kind === 'horn') {
        for (const r of ROWS) {
          if (me.horn[r]) continue;
          const before = Engine.rowPower(S, q, r);
          me.horn[r] = card;
          const raw = Engine.rowPower(S, q, r) - before;
          me.horn[r] = null;
          out.push({ action: { type: 'play', card: card.uid, row: r }, def: d, raw, gain: raw, diff: base + raw, cost: 6 });
        }
      } else if (d.kind === 'weather') {
        const saved = Object.assign({}, S.weather);
        if (d.weather === 'clear') S.weather = { melee: false, ranged: false, siege: false };
        else S.weather = Object.assign({}, saved, { [d.weather]: true });
        const raw = lead(S, q) - base;
        S.weather = saved;
        out.push({ action: { type: 'play', card: card.uid }, def: d, raw, gain: raw, diff: base + raw, cost: 6 });
      } else {
        const sim = cloneState(S);
        Engine.act(sim, { type: 'play', card: card.uid });
        const diff = lead(sim, q);
        out.push({ action: { type: 'play', card: card.uid }, def: d, raw: diff - base, gain: diff - base, diff, cost: 6 });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ describing what a move did

  function boardUnits(s) {
    const out = new Map();
    s.players.forEach((pl, q) => ROWS.forEach((r) => pl.board[r].forEach((c) => {
      out.set(c.uid, { c, q, r, pw: Engine.unitPower(s, q, r, c) });
    })));
    return out;
  }
  // Units that were on the board before and are gone after.
  function lostUnits(before, after) {
    const a = boardUnits(before);
    const b = boardUnits(after);
    const lost = [];
    for (const [uid, u] of a) if (!b.has(uid)) lost.push(u);
    return lost;
  }
  const unitWithPower = (u) => `${u.pw}-power ${def(u.c).name}`;
  const joinList = (arr) => (arr.length <= 1 ? arr.join('') : `${arr.slice(0, -1).join(', ')} and ${arr[arr.length - 1]}`);

  function leaderText(ldef, action, state, p, sim) {
    const row = action.row;
    switch (ldef.effect) {
      case 'horn': return `${ldef.name} raises a free War Horn over my ${row} row.`;
      case 'clear': {
        const hurt = ROWS.filter((r) => state.weather[r]);
        const mine = ROWS.filter((r) => state.weather[r] && state.players[p].board[r].some((c) => !def(c).hero));
        const w = joinList(hurt.map((r) => WEATHER_NAME[r]));
        return mine.length > hurt.length / 2 || (mine.length && sim && lead(sim, p) >= lead(state, p))
          ? `${ldef.name} clears the ${w} that's crushing my ${joinList(mine)} row${mine.length > 1 ? 's' : ''}.`
          : `${ldef.name} clears the ${w}.`;
      }
      case 'draw': return `${ldef.name} draws me a card.`;
      case 'revive': return `${ldef.name} calls a fallen unit back onto the board.`;
      case 'weather': return `${ldef.name} brings ${WEATHER_NAME[row]} down on the ${row} rows.`;
      case 'scorchRow': {
        const lost = lostUnits(state, sim).filter((u) => u.q !== p);
        return lost.length
          ? `${ldef.name} destroys ${joinList(lost.map(unitWithPower))} in the enemy ${row} row.`
          : `${ldef.name} strikes the enemy ${row} row.`;
      }
      case 'spymaster':
      case 'peek': return `${ldef.name} spies on the opponent's hand and draws me a card.`;
      case 'breakHorn': return `${ldef.name} shatters the War Horn over the enemy ${row} row.`;
    }
    return `${ldef.name} acts.`;
  }

  // ------------------------------------------------------------------ leaders for 'normal'

  // Minimum immediate swing (in points) before the classic AI spends its once-per-game leader.
  const LEADER_MIN_GAIN = { horn: 14, clear: 6, weather: 9, scorchRow: 9, breakHorn: 8, revive: 6 };

  function leaderDecision(state, p, action, reason, sim) {
    const ldef = Cards.leader(state.players[p].leader.id);
    return {
      kind: 'action', action, card: null,
      leader: { id: ldef.id, name: ldef.name, icon: ldef.icon, effect: ldef.effect, row: action.row || null },
      reason: `Leader: ${reason || leaderText(ldef, action, state, p, sim)}`,
    };
  }

  // Classic leader logic: use it when it clearly swings the round (or, for draw/peek leaders,
  // as a free waiting move when ahead or short of cards). Returns a decision or null.
  function classicLeader(state, p, base, oppPassed) {
    const acts = Engine.leaderActions(state, p);
    if (!acts.length) return null;
    const me = state.players[p];
    const ldef = Cards.leader(me.leader.id);
    const eff = ldef.effect;
    const rounds = state.round;
    if (eff === 'draw' || eff === 'peek') {
      const lowHand = me.hand.length <= 3 && rounds >= 2;
      if (!lowHand) return null;
      if (eff === 'draw' && !me.deck.length) return null;
      return leaderDecision(state, p, acts[0], `${ldef.name} draws me a card: my hand is running low.`);
    }
    let best = null;
    for (const a of acts) {
      const sim = simulate(state, p, a);
      const gain = lead(sim, p) - base;
      if (!best || gain > best.gain) best = { a, gain, sim };
    }
    if (!best || best.gain < (LEADER_MIN_GAIN[eff] || 8)) return null;
    // Only worth it if the round is still live for me.
    if (oppPassed && lead(best.sim, p) <= 0 && me.lives > 1) return null;
    const why = `${leaderText(ldef, best.a, state, p, best.sim)} (+${best.gain})`;
    return leaderDecision(state, p, best.a, why, best.sim);
  }

  // ------------------------------------------------------------------ easy / normal

  function playDecision(x, state, p, why, extraRaw) {
    const d = x.def;
    const where =
      d.kind === 'horn' ? ` over my ${x.action.row} row` :
      d.ability === 'spy' ? ` on the enemy ${d.row} row` :
      d.kind === 'unit' ? ` in the ${d.row} row` : '';
    const raw = extraRaw === undefined ? x.raw : extraRaw;
    const pts = raw > 0 ? ` (+${raw})` : raw < 0 ? ` (${raw})` : '';
    const spy = d.ability === 'spy' ? ' It draws 2 cards.' : '';
    return { kind: 'action', action: x.action, card: x.card, reason: `Play ${d.name}${where}${pts}: ${why}${spy}` };
  }
  const passDecision = (why) => ({ kind: 'action', action: { type: 'pass' }, card: null, reason: `Pass: ${why}` });

  function medicDecision(state, p, level) {
    const list = Engine.revivable(state, p);
    if (!list.length) return { kind: 'medic', uid: null, card: null, reason: 'Nothing worth reviving.' };
    if (level === 'easy') {
      const rnd = mulberry(seedOf(state, p));
      const pick = list[Math.floor(rnd() * list.length)];
      return { kind: 'medic', uid: pick.uid, card: pick, reason: `Revive ${def(pick).name}: it's a decent unit to bring back.` };
    }
    const pick = bestRevive(state, p);
    return {
      kind: 'medic', uid: pick.uid, card: pick,
      reason: `Revive ${def(pick).name}: the strongest non-hero unit in my graveyard.`,
    };
  }

  function normalDecide(state, p) {
    const q = 1 - p;
    const opp = state.players[q];
    const me = state.players[p];
    const base = lead(state, p);
    const plays = exactPlays(state, p);
    // The leader first: if it clearly pays off, use it instead of a card.
    const ld = classicLeader(state, p, base, opp.passed);
    if (ld) return ld;
    const pick = classicPick(base, opp.passed, me.lives, plays);
    if (pick.pass) return passDecision(pick.why);
    return playDecision(pick.x, state, p, pick.why);
  }

  // Easy: plays sensibly some of the time, but often grabs its strongest card (heroes included)
  // too early, gives up a round as soon as it is a bit ahead, and has no idea what a leader is for.
  function easyDecide(state, p) {
    const q = 1 - p;
    const opp = state.players[q];
    const me = state.players[p];
    const rnd = mulberry(seedOf(state, p));
    const base = lead(state, p);
    const plays = exactPlays(state, p);
    if (!plays.length) return passDecision('no cards left to play.');
    if (opp.passed) {
      if (base > 0) return passDecision("I'm ahead and the opponent passed, so that's the round.");
      const winners = plays.filter((x) => x.diff > 0);
      if (winners.length) {
        // any winning card will do; the strongest one is the most tempting
        const x = rnd() < 0.5 ? winners.sort((a, b) => b.def.power - a.def.power || b.diff - a.diff)[0]
          : winners.slice().sort((a, b) => a.cost - b.cost)[0];
        return playDecision(x, state, p, 'this card should win the round.');
      }
      return passDecision("I can't catch up with one card, so I give up on this round.");
    }
    if (base >= 6 && rnd() < 0.7) return passDecision(`I'm ahead by ${base}, so I'll stop here.`);
    const helpful = plays.filter((x) => x.gain > 0);
    if (rnd() < 0.5 || !helpful.length) {
      const useful = plays.filter((x) => x.raw > 0 || x.def.kind === 'unit');
      const pool = useful.length ? useful : plays;
      const x = pool.slice().sort((a, b) => (b.def.kind === 'unit' ? b.def.power : b.raw) - (a.def.kind === 'unit' ? a.def.power : a.raw))[0];
      return playDecision(x, state, p, 'my strongest card, to get ahead as fast as I can.');
    }
    const x = helpful.slice().sort((a, b) => a.cost - b.cost)[0];
    return playDecision(x, state, p, 'a card that improves my position.');
  }

  // ------------------------------------------------------------------ hard: worlds and rollouts

  // Value of a finished (or ended-round) position for player `me`: P(win game) in [0, 1].
  // Fitted on self-play (see test-ai.js / README): lives, hand sizes and power in hand, leaders.
  const VAL = {
    ahead: { life: 0.59, dn: 0.1, dpow: 0.011, dspec: -0.01, first: 0.59, leader: 0.31 }, // one of us has 2 lives
    decider: { life: 0, dn: 0.09, dpow: 0.017, dspec: 0.01, first: -0.068, leader: 0.106 }, // 1 life each
  };

  function handStats(pl) {
    let n = 0, pow = 0, spec = 0;
    for (const c of pl.hand) {
      const d = def(c);
      n++;
      if (d.kind === 'unit') pow += d.power + (d.hero ? 3 : 0) + (d.ability === 'spy' ? 3 : 0);
      else spec++;
    }
    return { n, pow, spec };
  }
  function features(S, me) {
    const A = S.players[me];
    const B = S.players[1 - me];
    const a = handStats(A);
    const b = handStats(B);
    const w = S.lastRound ? S.lastRound.winner : -1;
    return {
      life: A.lives - B.lives,
      one: A.lives === 1 && B.lives === 1 ? 1 : 0,
      dn: a.n - b.n,
      dpow: a.pow - b.pow,
      dspec: a.spec - b.spec,
      first: w === me ? 1 : w === 1 - me ? -1 : 0,
      leader: (A.leader && !A.leader.used ? 1 : 0) - (B.leader && !B.leader.used ? 1 : 0),
    };
  }
  // A tiny nudge towards finishing the round with a better score, so that when every line looks
  // equally lost (or won) the AI still plays for the best margin.
  function marginNudge(S, me) {
    const t = S.lastRound && S.lastRound.totals;
    return t ? 0.002 * Math.tanh((t[me] - t[1 - me]) / 40) : 0;
  }
  function valueOf(S, me) {
    if (S.phase === 'gameOver') return (S.winner === me ? 1 : S.winner === -1 ? 0.5 : 0) + marginNudge(S, me);
    if (S.phase !== 'roundOver') return 0.5;
    const f = features(S, me);
    const v = f.one ? VAL.decider : VAL.ahead;
    const x = v.life * f.life + v.dn * f.dn + v.dpow * f.dpow + v.dspec * f.dspec + v.first * f.first + v.leader * f.leader;
    return 1 / (1 + Math.exp(-x)) + marginNudge(S, me);
  }

  // Cards the opponent has revealed (or that sit on the board / in graveyards), by id.
  function publicOppCards(state, p) {
    const me = state.players[p];
    const opp = state.players[1 - p];
    const seen = {};
    const add = (c) => { seen[c.id] = (seen[c.id] || 0) + 1; };
    const isSpy = (c) => def(c).ability === 'spy';
    const uids = new Set();
    for (const pl of state.players) {
      for (const r of ROWS) { pl.board[r].forEach((c) => uids.add(c.uid)); if (pl.horn[r]) uids.add(pl.horn[r].uid); }
      pl.graveyard.forEach((c) => uids.add(c.uid));
    }
    for (const r of ROWS) {
      opp.board[r].forEach((c) => { if (!isSpy(c)) add(c); });
      if (opp.horn[r]) add(opp.horn[r]);
      me.board[r].forEach((c) => { if (isSpy(c)) add(c); });
    }
    opp.graveyard.forEach((c) => { if (!isSpy(c)) add(c); });
    me.graveyard.forEach((c) => { if (isSpy(c)) add(c); });
    // cards my leader revealed that have not been played yet are still in their hand
    const known = [];
    const peek = me.leader && me.leader.seen;
    if (peek) for (const c of peek) if (!uids.has(c.uid)) known.push({ uid: c.uid, id: c.id });
    return { seen, known };
  }

  // One possible world: the opponent's hidden hand and deck replaced by a sample of the cards
  // they could still hold, and my own deck order shuffled (I don't know it either).
  function makeWorld(state, p, rnd, info) {
    const W = cloneState(state);
    const q = 1 - p;
    const opp = W.players[q];
    const nHand = opp.hand.length;
    const nDeck = opp.deck.length;
    const need = nHand + nDeck - info.known.length;
    const pool = info.pool.slice();
    shuffled(pool, rnd);
    let k = 0;
    const draw = () => {
      let id;
      if (k < pool.length) id = pool[k];
      else id = info.filler[Math.floor(rnd() * info.filler.length)];
      k++;
      return id;
    };
    const fresh = [];
    for (let i = 0; i < Math.max(0, need); i++) fresh.push({ uid: -(i + 1), id: draw() });
    const hand = info.known.map((c) => ({ uid: -(1000 + c.uid), id: c.id }));
    const fromPool = fresh.slice();
    while (hand.length < nHand && fromPool.length) hand.push(fromPool.pop());
    opp.hand = hand;
    opp.deck = fromPool.slice(0, nDeck);
    while (opp.deck.length < nDeck) opp.deck.push({ uid: -(2000 + opp.deck.length), id: info.filler[0] });
    shuffled(W.players[p].deck, rnd);
    return W;
  }

  function worldInfo(state, p) {
    const opp = state.players[1 - p];
    const { seen, known } = publicOppCards(state, p);
    const counts = Object.assign({}, (Cards.DECKS[opp.faction] || { cards: {} }).cards);
    for (const k of known) seen[k.id] = (seen[k.id] || 0) + 1;
    const pool = [];
    for (const id of Object.keys(counts)) {
      const n = counts[id] - (seen[id] || 0);
      for (let i = 0; i < n; i++) pool.push(id);
    }
    const coll = Cards.collection(opp.faction);
    const filler = Object.keys(coll).filter((id) => Cards.get(id).kind === 'unit' && !Cards.get(id).hero && Cards.get(id).ability !== 'spy');
    return { pool, known, filler: filler.length ? filler : ['sellsword'] };
  }

  // The fast "what would a reasonable player do" model used for both sides inside rollouts.
  function modelAction(S, q) {
    const base = lead(S, q);
    const plays = estimatePlays(S, q, base);
    const pick = classicPick(base, S.players[1 - q].passed, S.players[q].lives, plays);
    return pick.pass ? { type: 'pass' } : pick.x.action;
  }

  function rollout(S, me) {
    let guard = 0;
    while (S.phase === 'playing' && guard++ < 120) {
      if (S.pending) { resolveBest(S, S.pending.player); continue; }
      Engine.act(S, modelAction(S, S.turn));
    }
    return valueOf(S, me);
  }

  const HARD = { rollouts: 160, minWorlds: 6, maxWorlds: 40, maxCandidates: 12 };

  function hardCandidates(state, p, W0) {
    const me = state.players[p];
    const base = lead(W0, p);
    const acts = Engine.legalActions(state, p);
    const cands = [];
    const leaders = [];
    const seenKey = new Set();
    const plays = [];
    for (const action of acts) {
      if (action.type === 'pass') { cands.push({ action, kind: 'pass' }); continue; }
      if (action.type === 'leader') { leaders.push(action); continue; }
      const card = me.hand.find((c) => c.uid === action.card);
      const key = `${card.id}/${action.row || ''}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      const d = def(card);
      const sim = simulate(W0, p, action);
      const diff = lead(sim, p);
      const raw = diff - base;
      plays.push({ action, card, def: d, raw, diff, gain: raw + (d.ability === 'spy' ? 6 : 0), cost: cardCost(d), kind: 'play' });
    }
    const chosen = new Set();
    const take = (list, n) => { for (const x of list.slice(0, n)) chosen.add(x); };
    const by = (f) => plays.slice().sort((a, b) => f(b) - f(a));
    take(by((x) => x.raw), 3);
    take(by((x) => x.raw - x.cost), 3);
    take(plays.filter((x) => x.raw > 0).sort((a, b) => a.cost - b.cost), 2);
    take(plays.filter((x) => x.def.kind !== 'unit' && x.raw > 0), 3);
    take(plays.filter((x) => x.def.ability === 'spy'), 2);
    take(plays.filter((x) => x.def.ability === 'medic' || x.def.ability === 'rally'), 2);
    // a cheap card to bait with, even when it does not move the score
    take(plays.slice().sort((a, b) => a.cost - b.cost), 1);
    let list = plays.filter((x) => chosen.has(x));
    list.sort((a, b) => (b.raw - b.cost * 0.3) - (a.raw - a.cost * 0.3));
    list = list.slice(0, HARD.maxCandidates);
    return cands.concat(leaderCandidates(state, p, W0, leaders, base), list);
  }

  // Which leader moves are worth considering right now. The leader is a once-per-game resource,
  // so an effect has to be clearly useful (or the game close to over) before it is spent.
  const HARD_LEADER_MIN = { horn: 8, clear: 4, weather: 6, scorchRow: 8, breakHorn: 6, revive: 4 };
  function leaderCandidates(state, p, W0, acts, base) {
    if (!acts.length) return [];
    const me = state.players[p];
    const opp = state.players[1 - p];
    const ldef = Cards.leader(me.leader.id);
    const eff = ldef.effect;
    const scored = acts.map((action) => {
      const sim = simulate(W0, p, action);
      return { action, kind: 'leader', gain: lead(sim, p) - base };
    });
    const lastStand = me.lives === 1 || opp.lives === 1 || state.round >= 3;
    if (eff === 'draw') return me.hand.length <= 5 || lastStand ? scored : [];
    if (eff === 'peek') return state.round === 1 || me.hand.length <= 5 || lastStand ? scored : [];
    // row-based effects: only the best row (ties: the row with the most to work with)
    const rowWeight = (a) => {
      const r = a.row;
      if (!r) return 0;
      return eff === 'horn' ? Engine.rowPower(W0, p, r) : eff === 'weather' || eff === 'scorchRow' || eff === 'breakHorn' ? Engine.rowPower(W0, 1 - p, r) : 0;
    };
    scored.sort((a, b) => b.gain - a.gain || rowWeight(b.action) - rowWeight(a.action));
    const best = scored[0];
    // near the end there is nothing to save the leader for, but it still has to do something
    if (lastStand) return scored.filter((x) => x.gain > 0).slice(0, 2);
    if (best.gain < (HARD_LEADER_MIN[eff] || 6) && !(eff === 'revive' && !me.hand.length)) return [];
    return [best];
  }

  function scoreCandidates(state, p, worlds, cands, applyFn) {
    const scores = cands.map(() => 0);
    for (const W of worlds) {
      cands.forEach((c, i) => {
        const S = cloneState(W);
        applyFn(S, c);
        scores[i] += rollout(S, p);
      });
    }
    return scores.map((s) => s / worlds.length);
  }

  function hardMedic(state, p) {
    const pend = state.pending;
    const list = Engine.revivable(state, p);
    const rnd = mulberry(seedOf(state, p));
    const info = worldInfo(state, p);
    const worlds = [];
    for (let i = 0; i < 3; i++) worlds.push(makeWorld(state, p, rnd, info));
    const seen = new Set();
    const cands = [];
    for (const c of list) { if (!seen.has(c.id)) { seen.add(c.id); cands.push({ uid: c.uid, card: c }); } }
    if (pend.source !== 'leader') cands.push({ uid: null, card: null });
    if (!cands.length) return { kind: 'medic', uid: null, card: null, reason: 'Nothing worth reviving.' };
    const scores = scoreCandidates(state, p, worlds, cands, (S, c) => Engine.resolveMedic(S, c.uid));
    let bi = 0;
    scores.forEach((s, i) => {
      const better = s > scores[bi] + 1e-9 ||
        (Math.abs(s - scores[bi]) <= 1e-9 && cands[i].card && (!cands[bi].card || def(cands[i].card).power > def(cands[bi].card).power));
      if (better) bi = i;
    });
    const pick = cands[bi];
    if (!pick.card) return { kind: 'medic', uid: null, card: null, reason: "I'd rather keep my graveyard as it is: nothing worth reviving right now." };
    const W0 = worlds[0];
    const withIt = cloneState(W0); Engine.resolveMedic(withIt, pick.uid);
    const gain = lead(withIt, p) - lead(W0, p);
    const d = def(pick.card);
    const best = bestRevive(state, p);
    const why = d.ability === 'spy'
      ? `Revive ${d.name}: it lands on your side, but the two cards it draws me are worth more.`
      : pick.uid === best.uid
        ? `Revive ${d.name}: the strongest non-hero unit in my graveyard${gain > 0 ? ` (+${gain} on the board)` : ''}.`
        : `Revive ${d.name}: it adds ${gain} on the board right now, more than the bigger units would.`;
    return { kind: 'medic', uid: pick.uid, card: pick.card, reason: why };
  }

  function hardDecide(state, p) {
    const q = 1 - p;
    const me = state.players[p];
    const opp = state.players[q];
    const rnd = mulberry(seedOf(state, p));
    const info = worldInfo(state, p);
    const worlds = [makeWorld(state, p, rnd, info)];
    const base = lead(state, p);
    const cands = hardCandidates(state, p, worlds[0]);
    // more candidate moves, fewer sampled worlds: a fixed budget of rollouts per decision
    const nWorlds = Math.max(HARD.minWorlds, Math.min(HARD.maxWorlds, Math.floor(HARD.rollouts / cands.length)));
    while (worlds.length < nWorlds) worlds.push(makeWorld(state, p, rnd, info));
    if (cands.length === 1) return explain(state, p, cands[0], { base, scores: [0.5], cands, worlds });
    const scores = scoreCandidates(state, p, worlds, cands, (S, c) => { Engine.act(S, c.action); });
    // a small tie-break towards keeping cards
    let bi = 0;
    const adj = (c, i) => scores[i] - (c.kind === 'play' ? c.cost * 1e-4 : c.kind === 'leader' ? 2e-4 : 0);
    cands.forEach((c, i) => { if (adj(c, i) > adj(cands[bi], bi) + 1e-12) bi = i; });
    return explain(state, p, cands[bi], { base, scores, cands, worlds, best: bi });
  }

  const points = (n) => `${n} point${n === 1 ? '' : 's'}`;

  // Turn the chosen candidate into a decision with a readable reason. Only the AI's own hand
  // and the public board are mentioned, never anything hidden.
  function explain(state, p, c, ctx) {
    const q = 1 - p;
    const me = state.players[p];
    const opp = state.players[q];
    const base = ctx.base;
    const W0 = ctx.worlds[0];
    const doOrDie = me.lives === 1 || opp.lives === 1;
    if (c.kind === 'leader') {
      const sim = simulate(W0, p, c.action);
      const gain = lead(sim, p) - lead(W0, p);
      const ldef = Cards.leader(me.leader.id);
      let why = leaderText(ldef, c.action, state, p, sim);
      if (gain > 0 && ldef.effect !== 'draw' && ldef.effect !== 'peek') why += ` (+${gain})`;
      if (ldef.effect === 'draw' || ldef.effect === 'peek') {
        why += me.hand.length <= 5 ? ' My hand is getting thin.' : base > 0 ? " It's a free move while I'm ahead." : '';
      }
      return leaderDecision(state, p, c.action, why, sim);
    }
    if (c.kind === 'pass') return passDecision(passReason(state, p, base));
    const d = c.def;
    const sim = simulate(W0, p, c.action);
    const diff = lead(sim, p);
    const raw = diff - base;
    const lost = lostUnits(W0, sim);
    const theirLoss = lost.filter((u) => u.q === q);
    const myLoss = lost.filter((u) => u.q === p && u.c.uid !== c.card.uid);
    const yours = (list) => joinList(list.map((u) => `your ${unitWithPower(u)}`));
    const mine = (list) => joinList(list.map((u) => `my ${unitWithPower(u)}`));
    let why;
    if (d.kind === 'scorch') {
      if (theirLoss.length) {
        why = myLoss.length
          ? `it burns ${yours(theirLoss)} and costs me only ${mine(myLoss)}.`
          : `it burns ${yours(theirLoss)} and costs me nothing.`;
      } else why = 'it burns the strongest unit on the board.';
    } else if (d.kind === 'weather') {
      if (d.weather === 'clear') why = 'it clears weather that hurts me more than it hurts the opponent.';
      else {
        const r = d.weather;
        const t0 = Engine.rowPower(state, q, r), t1 = Engine.rowPower(sim, q, r);
        const m0 = Engine.rowPower(state, p, r), m1 = Engine.rowPower(sim, p, r);
        why = `it crushes your ${r} row from ${t0} to ${t1}` +
          (m0 === m1 ? ' and my own units there are safe.' : ` while mine only drops from ${m0} to ${m1}.`);
      }
    } else if (d.kind === 'horn') {
      why = `it doubles my ${c.action.row} row, the best place for it.`;
    } else if (d.ability === 'spy') {
      const n = Engine.rowPower(sim, q, d.row) - Engine.rowPower(state, q, d.row);
      why = `the spy lands on your ${d.row} row (it gives you ${points(n)}), but the two cards I draw are worth more.`;
    } else if (opp.passed && diff > 0 && base <= 0) {
      why = 'the opponent has passed, and this is the cheapest way to win the round.';
    } else if (opp.passed) {
      why = doOrDie ? "I can't afford to lose this round, so I keep pushing." : 'it moves me closer to overtaking the passed opponent.';
    } else if (base <= 0 && diff > 0) {
      why = d.hero
        ? `it takes the lead (${diff} ahead), and a hero is worth spending when it can't be burned or weathered away.`
        : `it ${base < 0 ? 'retakes' : 'takes'} the lead (${diff} ahead) without using my best cards.`;
    } else if (d.hero && doOrDie && base < 0) {
      why = "I can't afford to lose this round, so the hero goes in now.";
    } else if (d.ability === 'medic') {
      why = 'it brings a fallen unit back as well.';
    } else if (d.ability === 'rally') {
      why = 'it rallies the rest of its group onto the board in one move.';
    } else if (d.ability === 'bond' && raw > d.power) {
      why = 'it forms a bond that makes the whole row stronger.';
    } else if (d.ability === 'morale') {
      why = 'it lifts every other unit in the row.';
    } else if (base > 0) {
      why = 'I keep building so the opponent has to spend more than they gain.';
    } else {
      why = 'it is the most efficient way to stay in this round.';
    }
    return playDecision({ action: c.action, card: c.card, def: d, raw }, state, p, why, raw);
  }

  function passReason(state, p, base) {
    const me = state.players[p];
    const opp = state.players[1 - p];
    const doOrDie = me.lives === 1 || opp.lives === 1;
    if (!me.hand.length) return 'no cards left to play.';
    const heroes = me.hand.filter((c) => def(c).hero).sort((a, b) => def(b).power - def(a).power);
    const keep = heroes.length ? ` ${def(heroes[0]).name} stays in my hand for a round that matters.` : '';
    const n = me.hand.length;
    if (opp.passed) {
      if (base > 0) return `the opponent already passed and I'm ahead by ${base}, so there's no need to spend more cards.`;
      return `the opponent passed ${base < 0 ? `${-base} ahead` : 'with the scores level'}, and catching up would cost more cards than this round is worth, so I'm saving my ${n}.${keep}`;
    }
    if (base > 0) {
      return `I'm ahead by ${base}. Passing now makes the opponent spend cards to catch up, and I keep my ${n}.${keep}`;
    }
    if (doOrDie) return `nothing I can play improves my position (I'm ${gap(base)}).`;
    if (me.lives === 2 && opp.lives === 1) {
      return `I'm up on lives, so I'll give this round away cheaply (I'm ${gap(base)}) and keep my ${n} cards for the decider.${keep}`;
    }
    if (state.round === 1) {
      return `this round isn't worth fighting for. I'm ${gap(base)}, and I'd rather give it up cheaply and win the next two with more cards in hand.${keep}`;
    }
    return `this round isn't worth the cards. I'm ${gap(base)}, so I'll save my best units for the next round.${keep}`;
  }

  // ------------------------------------------------------------------ public API

  function decide(state, p, opts) {
    const level = (opts && opts.level) || DEFAULT_LEVEL;
    if (state.pending && state.pending.player === p) {
      return level === 'hard' ? hardMedic(state, p) : medicDecision(state, p, level);
    }
    const acts = Engine.legalActions(state, p);
    if (!acts.length) return passDecision('no cards left to play.');
    if (level === 'easy') return easyDecide(state, p);
    if (level === 'hard') return hardDecide(state, p);
    return normalDecide(state, p);
  }

  function apply(state, p, decision) {
    if (decision.kind === 'medic') return Engine.resolveMedic(state, decision.uid);
    return Engine.act(state, decision.action);
  }

  // Decide and play in one step. Returns the decision so callers can show the reason.
  function takeTurn(state, p, opts) {
    const d = decide(state, p, opts);
    apply(state, p, d);
    return d;
  }

  const chooseAction = (state, p, opts) => decide(state, p, opts).action;

  return {
    decide, apply, takeTurn, chooseAction, LEVELS, DEFAULT_LEVEL,
    // exposed for tests and tuning
    _internal: { cloneState, features, valueOf, VAL, HARD, makeWorld, worldInfo, seedOf },
  };
});
