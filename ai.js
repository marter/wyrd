// A simple heuristic opponent. Tries each legal play on a cloned state and
// picks the cheapest card that does the job, saving heroes for when they matter.
//
// decide() works out a move and a plain-English reason without changing the game;
// apply() carries it out. The UI uses the split to show the reason before auto-play moves.
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cards'), require('./engine'));
  else global.Ai = factory(global.Cards, global.Engine);
})(this, function (Cards, Engine) {
  const clone = (s) => JSON.parse(JSON.stringify(s));

  function bestRevive(state, p) {
    const list = Engine.revivable(state, p);
    list.sort((a, b) => Cards.get(b.id).power - Cards.get(a.id).power);
    return list[0] || null;
  }

  const gap = (n) => (n === 0 ? 'level' : `${Math.abs(n)} behind`);

  // -> { kind: 'action', action, card, reason } | { kind: 'medic', uid, card, reason }
  function decide(state, p) {
    // A medic play is waiting for a choice.
    if (state.pending && state.pending.player === p) {
      const pick = bestRevive(state, p);
      return pick
        ? { kind: 'medic', uid: pick.uid, card: pick,
            reason: `Revive ${Cards.get(pick.id).name}: the strongest non-hero unit in my graveyard.` }
        : { kind: 'medic', uid: null, card: null, reason: 'Nothing worth reviving.' };
    }

    const q = 1 - p;
    const me = state.players[p];
    const opp = state.players[q];
    const base = Engine.total(state, p) - Engine.total(state, q);

    const plays = Engine.legalActions(state, p)
      .filter((a) => a.type === 'play')
      .map((action) => {
        const card = me.hand.find((c) => c.uid === action.card);
        const d = Cards.get(card.id);
        const sim = clone(state);
        Engine.act(sim, action);
        if (sim.pending) {
          const pick = bestRevive(sim, p);
          Engine.resolveMedic(sim, pick ? pick.uid : null);
        }
        const diff = Engine.total(sim, p) - Engine.total(sim, q);
        const raw = diff - base; // real change in the score gap
        let gain = raw;
        if (d.ability === 'spy') gain += 6; // two fresh cards are worth something
        const cost = d.kind === 'unit' ? d.power + (d.hero ? 5 : 0) : 6;
        return { action, card, def: d, diff, raw, gain, cost };
      });

    const cheapest = (list) => list.sort((a, b) => a.cost - b.cost)[0];
    const strongest = (list) => list.sort((a, b) => b.gain - a.gain || a.cost - b.cost)[0];

    const play = (x, why) => {
      const d = x.def;
      const where =
        d.kind === 'horn' ? ` over my ${x.action.row} row` :
        d.ability === 'spy' ? ` on the enemy ${d.row} row` :
        d.kind === 'unit' ? ` in the ${d.row} row` : '';
      const pts = x.raw > 0 ? ` (+${x.raw})` : x.raw < 0 ? ` (${x.raw})` : '';
      const spy = d.ability === 'spy' ? ' It draws 2 cards.' : '';
      return { kind: 'action', action: x.action, card: x.card, reason: `Play ${d.name}${where}${pts}: ${why}${spy}` };
    };
    const pass = (why) => ({ kind: 'action', action: { type: 'pass' }, card: null, reason: `Pass: ${why}` });

    if (!plays.length) return pass('no cards left to play.');

    if (opp.passed) {
      if (base > 0) return pass(`the opponent already passed and I'm ahead by ${base}, so there's no need to spend more cards.`);
      const winners = plays.filter((x) => x.diff > 0);
      if (winners.length) return play(cheapest(winners), 'the opponent passed, and this is the cheapest card that wins the round.');
      // One card isn't enough. Conserve cards, unless this round is do-or-die.
      if (me.lives === 1) return play(strongest(plays), 'last life and nothing wins outright, so throw in the best card and hope to catch up.');
      return pass(`no single card can overtake the opponent (I'm ${gap(base)}), so I'll save my hand for the next round.`);
    }

    if (base >= 12) return pass(`I'm ahead by ${base}. Passing makes the opponent spend cards to catch up.`);
    const helpful = plays.filter((x) => x.gain > 0);
    if (helpful.length) return play(cheapest(helpful), 'the cheapest card that still improves my position.');
    if (base > 0) return pass(`no card improves my position and I'm ahead by ${base}.`);
    return play(strongest(plays), "nothing clearly helps, so this is the least-bad option.");
  }

  function apply(state, p, decision) {
    if (decision.kind === 'medic') return Engine.resolveMedic(state, decision.uid);
    return Engine.act(state, decision.action);
  }

  // Decide and play in one step. Returns the decision so callers can show the reason.
  function takeTurn(state, p) {
    const d = decide(state, p);
    apply(state, p, d);
    return d;
  }

  const chooseAction = (state, p) => decide(state, p).action;

  return { decide, apply, takeTurn, chooseAction };
});
