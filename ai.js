// A simple heuristic opponent. Tries each legal play on a cloned state and
// picks the cheapest card that does the job, saving heroes for when they matter.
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

  function chooseAction(state, p) {
    const q = 1 - p;
    const me = state.players[p];
    const opp = state.players[q];
    const base = Engine.total(state, p) - Engine.total(state, q);

    const plays = Engine.legalActions(state, p)
      .filter((a) => a.type === 'play')
      .map((action) => {
        const d = Cards.get(me.hand.find((c) => c.uid === action.card).id);
        const sim = clone(state);
        Engine.act(sim, action);
        if (sim.pending) {
          const pick = bestRevive(sim, p);
          Engine.resolveMedic(sim, pick ? pick.uid : null);
        }
        const diff = Engine.total(sim, p) - Engine.total(sim, q);
        let gain = diff - base;
        if (d.ability === 'spy') gain += 6; // two fresh cards are worth something
        const cost = d.kind === 'unit' ? d.power + (d.hero ? 5 : 0) : 6;
        return { action, diff, gain, cost };
      });

    const pass = { type: 'pass' };
    const cheapest = (list) => list.sort((a, b) => a.cost - b.cost)[0];
    const strongest = (list) => list.sort((a, b) => b.gain - a.gain || a.cost - b.cost)[0];

    if (!plays.length) return pass;

    if (opp.passed) {
      if (base > 0) return pass; // already winning, stop spending cards
      const winners = plays.filter((x) => x.diff > 0);
      if (winners.length) return cheapest(winners).action;
      // One card isn't enough. Conserve cards, unless this round is do-or-die.
      return me.lives === 1 ? strongest(plays).action : pass;
    }

    if (base >= 12) return pass; // comfortably ahead: make them spend
    const helpful = plays.filter((x) => x.gain > 0);
    if (helpful.length) return cheapest(helpful).action;
    if (base > 0) return pass;
    return strongest(plays).action;
  }

  // Take one full step for player p (either resolving a medic or making a move).
  function takeTurn(state, p) {
    if (state.pending && state.pending.player === p) {
      const pick = bestRevive(state, p);
      return Engine.resolveMedic(state, pick ? pick.uid : null);
    }
    return Engine.act(state, chooseAction(state, p));
  }

  return { chooseAction, takeTurn };
});
