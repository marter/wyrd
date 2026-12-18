// Rules engine. Pure functions over a JSON-cloneable state — no DOM, no timers.
// Players are indexed 0 and 1. All randomness comes from state.rs so games are reproducible.
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cards'));
  else global.Engine = factory(global.Cards);
})(this, function (Cards) {
  const ROWS = ['melee', 'ranged', 'siege'];
  const HAND_SIZE = 10;

  // ---- randomness (mulberry32 with state stored in the game state) ----
  function rand(state) {
    state.rs = (state.rs + 0x6d2b79f5) | 0;
    let t = state.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(arr, state) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand(state) * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const emptyRows = () => ({ melee: [], ranged: [], siege: [] });
  const emptyHorns = () => ({ melee: null, ranged: null, siege: null });
  const def = (card) => Cards.get(card.id);

  function log(state, msg) {
    state.log.push(msg);
    if (state.log.length > 80) state.log.shift();
  }

  function newGame(opts = {}) {
    const factions = opts.factions || ['north', 'monsters'];
    const names = opts.names || ['Player 1', 'Player 2'];
    const state = {
      rs: (opts.seed ?? Math.floor(Math.random() * 2 ** 32)) | 0,
      players: [],
      weather: { melee: false, ranged: false, siege: false },
      turn: 0,
      round: 1,
      phase: 'playing', // playing | roundOver | gameOver
      pending: null, // { type: 'medic', player }
      lastRound: null, // { round, totals, winner }
      winner: null, // 0 | 1 | -1 (draw) once gameOver
      log: [],
    };
    factions.forEach((f, i) => {
      const deck = shuffle(Cards.buildDeck(f), state);
      const hand = deck.splice(deck.length - HAND_SIZE, HAND_SIZE);
      state.players.push({
        name: names[i], faction: f, deck, hand, graveyard: [],
        board: emptyRows(), horn: emptyHorns(), lives: 2, passed: false,
      });
    });
    state.turn = rand(state) < 0.5 ? 0 : 1;
    log(state, `Round 1 — ${state.players[state.turn].name} goes first.`);
    autoPass(state);
    return state;
  }

  // ---- scoring ----
  function unitPower(state, p, row, card) {
    const d = def(card);
    if (d.hero) return d.power;
    let pw = d.power;
    if (state.weather[row]) pw = Math.min(pw, 1);
    const rowCards = state.players[p].board[row];
    if (d.ability === 'bond') {
      pw *= rowCards.filter((c) => def(c).bond === d.bond).length;
    }
    pw += rowCards.filter((c) => c.uid !== card.uid && def(c).ability === 'morale').length;
    if (state.players[p].horn[row]) pw *= 2;
    return pw;
  }
  const rowPower = (state, p, row) =>
    state.players[p].board[row].reduce((s, c) => s + unitPower(state, p, row, c), 0);
  const total = (state, p) => ROWS.reduce((s, r) => s + rowPower(state, p, r), 0);

  // ---- actions ----
  function legalActions(state, p) {
    if (state.phase !== 'playing' || state.pending || state.turn !== p) return [];
    const pl = state.players[p];
    const acts = [{ type: 'pass' }];
    for (const card of pl.hand) {
      const d = def(card);
      if (d.kind === 'unit') acts.push({ type: 'play', card: card.uid, row: d.row });
      else if (d.kind === 'horn') {
        for (const r of ROWS) if (!pl.horn[r]) acts.push({ type: 'play', card: card.uid, row: r });
      } else acts.push({ type: 'play', card: card.uid });
    }
    return acts;
  }

  const revivable = (state, p) =>
    state.players[p].graveyard.filter((c) => def(c).kind === 'unit' && !def(c).hero);

  function draw(state, p, n) {
    const pl = state.players[p];
    let drawn = 0;
    for (let i = 0; i < n && pl.deck.length; i++) {
      pl.hand.push(pl.deck.pop());
      drawn++;
    }
    return drawn;
  }

  function deployUnit(state, p, card) {
    const d = def(card);
    const side = d.ability === 'spy' ? 1 - p : p;
    state.players[side].board[d.row].push(card);
    if (d.ability === 'spy') {
      const n = draw(state, p, 2);
      log(state, `${state.players[p].name} planted ${d.name} on the enemy ${d.row} row and drew ${n}.`);
    } else {
      log(state, `${state.players[p].name} played ${d.name}.`);
    }
    if (d.ability === 'medic' && revivable(state, p).length) state.pending = { type: 'medic', player: p };
  }

  function destroy(state, p, row, card) {
    const arr = state.players[p].board[row];
    arr.splice(arr.indexOf(card), 1);
    state.players[p].graveyard.push(card);
  }

  function act(state, action) {
    if (state.phase !== 'playing') throw new Error('Game is not in play');
    if (state.pending) throw new Error('Resolve the pending choice first');
    const p = state.turn;
    const pl = state.players[p];

    if (action.type === 'pass') {
      pl.passed = true;
      log(state, `${pl.name} passed.`);
      return endTurn(state);
    }
    if (action.type !== 'play') throw new Error('Unknown action');

    const idx = pl.hand.findIndex((c) => c.uid === action.card);
    if (idx < 0) throw new Error('Card not in hand');
    const card = pl.hand[idx];
    const d = def(card);
    if (d.kind === 'horn' && (!ROWS.includes(action.row) || pl.horn[action.row])) {
      throw new Error('Horn needs an empty row');
    }
    pl.hand.splice(idx, 1);

    switch (d.kind) {
      case 'unit':
        deployUnit(state, p, card);
        break;
      case 'horn':
        pl.horn[action.row] = card;
        log(state, `${pl.name} raised a War Horn over their ${action.row} row.`);
        break;
      case 'weather':
        pl.graveyard.push(card);
        if (d.weather === 'clear') {
          state.weather = { melee: false, ranged: false, siege: false };
          log(state, `${pl.name} cleared the weather.`);
        } else {
          state.weather[d.weather] = true;
          log(state, `${pl.name} played ${d.name}.`);
        }
        break;
      case 'scorch': {
        pl.graveyard.push(card);
        const targets = [];
        for (const q of [0, 1]) for (const r of ROWS) for (const c of state.players[q].board[r]) {
          if (!def(c).hero) targets.push({ q, r, c, pw: unitPower(state, q, r, c) });
        }
        const max = Math.max(0, ...targets.map((t) => t.pw));
        const doomed = max > 0 ? targets.filter((t) => t.pw === max) : [];
        doomed.forEach((t) => destroy(state, t.q, t.r, t.c));
        log(state, doomed.length
          ? `${pl.name} played Wildfire — destroyed ${doomed.map((t) => def(t.c).name).join(', ')}.`
          : `${pl.name} played Wildfire, but nothing burned.`);
        break;
      }
    }
    if (!state.pending) endTurn(state);
  }

  // uid of a graveyard unit to revive, or null to decline.
  function resolveMedic(state, uid) {
    if (!state.pending || state.pending.type !== 'medic') throw new Error('No medic pending');
    const p = state.pending.player;
    state.pending = null;
    if (uid != null) {
      const gy = state.players[p].graveyard;
      const i = gy.findIndex((c) => c.uid === uid && def(c).kind === 'unit' && !def(c).hero);
      if (i < 0) throw new Error('Cannot revive that card');
      const [card] = gy.splice(i, 1);
      log(state, `${state.players[p].name} revived ${def(card).name}.`);
      deployUnit(state, p, card);
    }
    if (!state.pending) endTurn(state);
  }

  // ---- turn / round flow ----
  function endTurn(state) {
    const [a, b] = state.players;
    if (a.passed && b.passed) return endRound(state);
    let next = 1 - state.turn;
    if (state.players[next].passed) next = state.turn;
    state.turn = next;
    autoPass(state);
  }

  // A player with nothing left to play has to pass.
  function autoPass(state) {
    const pl = state.players[state.turn];
    if (!pl.passed && pl.hand.length === 0) {
      pl.passed = true;
      log(state, `${pl.name} has no cards left and passes.`);
      endTurn(state);
    }
  }

  function endRound(state) {
    const totals = [total(state, 0), total(state, 1)];
    let winner;
    if (totals[0] > totals[1]) { winner = 0; state.players[1].lives--; }
    else if (totals[1] > totals[0]) { winner = 1; state.players[0].lives--; }
    else { winner = -1; state.players[0].lives--; state.players[1].lives--; }
    state.lastRound = { round: state.round, totals, winner };
    log(state, winner < 0
      ? `Round ${state.round} is a draw (${totals[0]} – ${totals[1]}).`
      : `${state.players[winner].name} wins round ${state.round} (${totals[0]} – ${totals[1]}).`);

    const [l0, l1] = [state.players[0].lives, state.players[1].lives];
    if (l0 <= 0 || l1 <= 0) {
      state.phase = 'gameOver';
      state.winner = l0 <= 0 && l1 <= 0 ? -1 : l0 <= 0 ? 1 : 0;
    } else {
      state.phase = 'roundOver';
    }
  }

  function nextRound(state) {
    if (state.phase !== 'roundOver') throw new Error('Round is not over');
    for (const pl of state.players) {
      for (const r of ROWS) {
        pl.graveyard.push(...pl.board[r]);
        pl.board[r] = [];
        if (pl.horn[r]) { pl.graveyard.push(pl.horn[r]); pl.horn[r] = null; }
      }
      pl.passed = false;
    }
    state.weather = { melee: false, ranged: false, siege: false };
    state.round++;
    if (state.lastRound.winner >= 0) state.turn = state.lastRound.winner;
    state.phase = 'playing';
    log(state, `Round ${state.round} — ${state.players[state.turn].name} goes first.`);
    autoPass(state);
  }

  return {
    ROWS, HAND_SIZE, newGame, unitPower, rowPower, total, legalActions, revivable,
    act, resolveMedic, nextRound, rand,
  };
});
