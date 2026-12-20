// The interactive tutorial and the rules cheat-sheet. Pure data and pure functions: no DOM, no timers,
// no randomness. ui.js plugs this into the game through a TutorialController.
//
//   Tutorial.lessons           the lessons (see below)
//   Tutorial.createRunner()    the little state machine that walks through them
//   Tutorial.stateAt(li, si)   the board as it is at the start of step `si` of lesson `li` (used by "Back")
//   Tutorial.rules()           the cheat-sheet, generated from cards.js / engine.js so it cannot drift
//
// A lesson is { id, title, setup(), steps: [...] }. `setup()` builds a staged engine state (real cards,
// no randomness). A step is either
//   info:  { text, focus, try? }                            read it, press Next (`try: 'hint' | 'auto'` also lets
//                                                           the player press that button for real)
//   act:   { text, task, focus, allowed(action, state),     the player must do exactly one thing
//            expect(state, before), ideal(state), result(state, before),
//            reply: [spec...], replyNote(state, before), then: [focus], auto }
// `focus` lists what the UI should spotlight (keys like 'hand:tamsin', 'row:me:melee', 'pass', 'total:opp').
// `reply` is the scripted opponent: specs such as { type: 'play', id: 'harpy' } played one per turn.
// Every lesson also exposes lesson.allowed / lesson.expect / lesson.opponent that take a step index.
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cards'), require('./engine'));
  else global.Tutorial = factory(global.Cards, global.Engine);
})(this, function (Cards, Engine) {
  const ME = 0, OPP = 1;
  const ROWS = Engine.ROWS;
  const N = (id) => Cards.get(id).name;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const rowP = (s, p, row) => Engine.rowPower(s, p, row);
  const tot = (s, p) => Engine.total(s, p);
  const count = (zone, id) => zone.filter((c) => c.id === id).length;
  const onBoard = (s, p, id) => ROWS.reduce((n, r) => n + count(s.players[p].board[r], id), 0);
  const gain = (s, b) => tot(s, OPP) - tot(b, OPP); // what the opponent just added
  const score = (s) => `${tot(s, ME)} to ${tot(s, OPP)}`;
  const lead = (s) => (tot(s, ME) > tot(s, OPP) ? 'you lead' : tot(s, ME) < tot(s, OPP) ? 'they lead' : 'it is level');
  const copy = (v, state) => (typeof v === 'function' ? v(state) : v);

  // ------------------------------------------------------------------ staging
  const FILLER = {
    north: ['pikeman', 'pikeman', 'pikeman', 'dragonbane', 'dragonbane', 'azure_guard', 'ballista', 'catapult', 'catapult', 'siege_tower', 'wren', 'tamsin'],
    monsters: ['ghoul', 'ghoul', 'ghoul', 'hag', 'hag', 'imp', 'harpy', 'cave_spider', 'cave_spider', 'fire_elem', 'earth_elem', 'brute'],
  };

  // A fresh, fully deterministic game state. `me` / `opp`: { hand, melee, ranged, siege, deck, gy, leader }
  // (lists of card ids). Player 0 (The Marches) is you, to move; player 1 (The Wilds) is the scripted opponent.
  function stage(spec) {
    const s = Engine.newGame({
      seed: 7, names: ['You', 'Opponent'], factions: ['north', 'monsters'],
      leaders: [(spec.me && spec.me.leader) || 'marshal', 'winter_witch'],
    });
    s.turn = ME; s.round = 1; s.phase = 'playing'; s.pending = null; s.lastRound = null; s.winner = null;
    s.log = ['Round 1 — You goes first.'];
    [spec.me || {}, spec.opp || {}].forEach((sp, i) => {
      const pl = s.players[i];
      const mk = (id) => Cards.make(id);
      pl.hand = (sp.hand || []).map(mk);
      pl.deck = (sp.deck || FILLER[pl.faction]).map(mk);
      pl.graveyard = (sp.gy || []).map(mk);
      pl.board = { melee: (sp.melee || []).map(mk), ranged: (sp.ranged || []).map(mk), siege: (sp.siege || []).map(mk) };
      pl.horn = { melee: null, ranged: null, siege: null };
      pl.lives = 2; pl.passed = false;
      pl.leader = { id: pl.leader.id, used: false };
    });
    s.weather = { melee: false, ranged: false, siege: false };
    return s;
  }

  // ------------------------------------------------------------------ step builders
  const myCard = (s, uid) => { const c = s.players[ME].hand.find((x) => x.uid === uid); return c ? c.id : null; };
  const inHand = (s, id) => {
    const c = s.players[ME].hand.find((x) => x.id === id);
    if (!c) throw new Error(`tutorial: ${id} is not in your hand`);
    return c;
  };
  const playsCard = (id, row) => (a, s) =>
    a.type === 'play' && myCard(s, a.card) === id && (row === undefined || a.row === row);
  const idealPlay = (id, row) => (s) => Object.assign({ type: 'play', card: inHand(s, id).uid }, row ? { row } : {});
  const leftHand = (id) => (s, b) => count(b.players[ME].hand, id) > count(s.players[ME].hand, id);

  // A step where the player plays one card.
  function play(o) {
    return Object.assign({
      allowed: playsCard(o.id, o.row), ideal: idealPlay(o.id, o.row), expect: leftHand(o.id),
      task: `Play ${N(o.id)}.`, focus: [`hand:${o.id}`], nudge: `Not that one. Play the highlighted ${N(o.id)}.`,
    }, o);
  }
  const reply = (...specs) => specs.map((x) => (typeof x === 'string' ? { type: 'play', id: x } : x));
  const info = (text, focus) => ({ text, focus: focus || [] });

  // ------------------------------------------------------------------ lessons
  const lessons = [];
  const lesson = (def) => lessons.push(def);

  // 1 ---------------------------------------------------------------- the goal
  const introBoard = () => stage({
    me: { hand: ['dragonbane', 'siege_tower', 'whisperer', 'frost', 'kael'], melee: ['brannoch', 'azure_guard'], ranged: ['tamsin', 'wren'], siege: ['ballista'] },
    opp: { hand: ['harpy', 'imp', 'ghoul', 'werewolf', 'hag'], melee: ['brute', 'werewolf'], ranged: ['harpy'] },
  });
  lesson({
    id: 'goal', title: 'The goal', setup: introBoard,
    steps: [
      info('Two players, two lives each (◆◆). Win a round and your opponent loses a life. Lose both of yours and the game is over.', ['gems:me', 'gems:opp']),
      info('Your side has three rows: Melee ⚔️, Ranged 🏹 and Siege 🏰. Each card\'s number is its power, and the circle at the left of a row adds them up.', ['rows:me']),
      info((s) => `Add your three rows together to get your total, the big number in your panel. The higher total wins the round. Right now it is ${tot(s, ME)} to ${tot(s, OPP)}.`, ['total:me', 'total:opp']),
      info('Win two rounds out of three to win the game. Your hand is at the bottom. Hover (or tap) a card to read what it does.', ['hand']),
    ],
  });

  // 2 ---------------------------------------------------------------- playing a card
  lesson({
    id: 'play', title: 'Playing a card',
    setup: () => stage({
      me: { hand: ['tamsin', 'ballista', 'azure_guard'], ranged: ['wren'] },
      opp: { hand: ['harpy', 'werewolf', 'imp'], melee: ['brute'] },
    }),
    steps: [
      play({
        id: 'tamsin', row: undefined,
        text: 'On your turn you play one card. A unit goes to its own row by itself: the little icon at the bottom-left of the card says which.',
        task: 'Play Tamsin Thorne from your hand.', focus: ['hand:tamsin', 'row:me:ranged'],
        reply: reply('harpy'), then: ['rowscore:me:ranged', 'total:me'],
        result: (s, b) => `+${tot(s, ME) - tot(b, ME)}. Tamsin joined your Ranged row, which now reads ${rowP(s, ME, 'ranged')}. Your total is ${tot(s, ME)}.`,
        replyNote: (s, b) => `The opponent answered with a Harpy (+${gain(s, b)}). You take turns, one card at a time.`,
      }),
      play({
        id: 'ballista',
        text: 'Each row keeps its own score, and the rows add up to your total. A different row is just another place to put points.',
        task: 'Now play the Ballista.', focus: ['hand:ballista', 'row:me:siege'],
        reply: reply('werewolf'), then: ['rowscore:me:siege', 'total:me', 'total:opp'],
        result: (s, b) => `+${tot(s, ME) - tot(b, ME)} in your Siege row. You lead ${tot(s, ME)} to ${tot(s, OPP)}.`,
        replyNote: (s, b) => `They answered with a Werewolf (+${gain(s, b)}). It is ${score(s)}.`,
      }),
    ],
  });

  // 3 ---------------------------------------------------------------- passing and rounds
  lesson({
    id: 'rounds', title: 'Passing and rounds',
    setup: () => stage({
      me: { hand: ['ballista', 'siege_tower', 'azure_guard'], melee: ['kael', 'brannoch'], ranged: ['tamsin', 'wren'] },
      opp: { hand: ['harpy', 'imp'], melee: ['brute', 'werewolf'], ranged: ['cockatrice'] },
    }),
    steps: [
      info((s) => `You lead ${tot(s, ME)} to ${tot(s, OPP)}, and the opponent has only two small cards left. They cannot catch up, so there is no need to spend more of yours.`, ['total:me', 'total:opp', 'panel:opp']),
      {
        text: 'When you pass you are out for the rest of the round, but your opponent may keep playing. The round ends when both players have passed.',
        task: 'Press Pass while you are ahead.', focus: ['pass'], nudge: 'Not yet. Press the highlighted Pass button.',
        allowed: (a) => a.type === 'pass', ideal: () => ({ type: 'pass' }),
        expect: (s) => s.players[ME].passed,
        reply: reply('harpy', 'imp'), auto: true,
        result: () => 'You passed and keep your cards. Watch the opponent play out their last two. They cannot reach your total.',
      },
      {
        text: (s) => {
          const lr = s.lastRound;
          const mine = lr ? lr.totals[ME] : 0, theirs = lr ? lr.totals[OPP] : 0;
          return `You won round 1, ${mine} to ${theirs}, so the opponent loses a life (◆). If totals are ever equal, both players lose a life. The round winner goes first next round.`;
        },
        task: 'Press Next round.', focus: ['overlay-go'], nudge: 'Press the Next round button.',
        allowed: (a) => a.type === 'nextRound', ideal: () => ({ type: 'nextRound' }),
        expect: (s, b) => s.round > b.round, auto: true,
      },
      info('Round 2. The boards are cleared into the graveyards, weather lifts, and you keep the cards in your hand. As round winner you go first. Win one more round and the game is yours.', ['gems:opp', 'hand']),
    ],
  });

  // 4 ---------------------------------------------------------------- heroes
  lesson({
    id: 'heroes', title: 'Heroes',
    setup: () => stage({
      me: { hand: ['kael', 'ballista', 'wren'], melee: ['azure_guard'], ranged: ['tamsin'] },
      opp: { hand: ['griffin', 'harpy', 'imp'], melee: ['brute', 'werewolf'], siege: ['fire_elem'] },
    }),
    steps: [
      info('Gold-framed cards are heroes. They have big numbers, and nothing can shrink or burn them: weather, Wildfire, War Horns and abilities all pass them by.', ['hand:kael']),
      play({
        id: 'kael', text: 'Kael Ravenmoor is a melee hero worth 15. Let\'s see what that does to the score.',
        task: 'Play Kael Ravenmoor.', focus: ['hand:kael', 'row:me:melee'], reply: reply('griffin'),
        then: ['rowscore:me:melee', 'total:me'],
        result: (s, b) => `+${tot(s, ME) - tot(b, ME)}. Your Melee row jumps from ${rowP(b, ME, 'melee')} to ${rowP(s, ME, 'melee')}.`,
        replyNote: (s, b) => `They answered with a Griffin (+${gain(s, b)}).`,
      }),
      info('There are only a few heroes, so spend them to win a close round, not one you are already winning. A Medic cannot bring a hero back either.', []),
    ],
  });

  // 5 ---------------------------------------------------------------- tight bond and morale
  lesson({
    id: 'bond', title: 'Bonds and morale',
    setup: () => stage({
      me: { hand: ['azure_guard', 'standard', 'tamsin'], melee: ['azure_guard', 'azure_guard'], siege: ['ballista'] },
      opp: { hand: ['werewolf', 'imp', 'harpy'], melee: ['brute'], ranged: ['harpy'] },
    }),
    steps: [
      info('Tight Bond 🔗: matching bonded units in the same row multiply each other. Two Azure Guards are worth 4 × 2 = 8 each.', ['row:me:melee']),
      play({
        id: 'azure_guard', text: 'Add a third Azure Guard to the same row and watch the multiplier grow.',
        task: 'Play the Azure Guard next to the other two.', focus: ['hand:azure_guard', 'row:me:melee'],
        reply: reply('werewolf'), then: ['rowscore:me:melee', 'total:me'],
        result: (s, b) => `+${rowP(s, ME, 'melee') - rowP(b, ME, 'melee')}. Your three Azure Guards now bond: 4 × 3 = 12 each, ${rowP(s, ME, 'melee')} in all.`,
        replyNote: (s, b) => `They played a Werewolf (+${gain(s, b)}).`,
      }),
      info('Morale ▲: a unit with Morale gives +1 to every other unit in its row (never to itself). It shines in a crowded row.', ['hand:standard']),
      play({
        id: 'standard', text: 'Your Siege row has a Ballista (6). The Standard Bearer will lift it.',
        task: 'Play the Standard Bearer in your Siege row.', focus: ['hand:standard', 'row:me:siege'],
        reply: reply('harpy'), then: ['rowscore:me:siege', 'total:me'],
        result: (s, b) => `+${rowP(s, ME, 'siege') - rowP(b, ME, 'siege')}. The Ballista went from 6 to 7, plus the Standard Bearer's own 3.`,
        replyNote: (s, b) => `They played a Harpy (+${gain(s, b)}).`,
      }),
    ],
  });

  // 6 ---------------------------------------------------------------- weather
  lesson({
    id: 'weather', title: 'Weather',
    setup: () => stage({
      me: { hand: ['frost', 'clear', 'dragonbane'], melee: ['brannoch'], ranged: ['tamsin', 'wren'], siege: ['ballista', 'siege_tower'] },
      opp: { hand: ['harpy', 'imp', 'cockatrice'], melee: ['brute', 'werewolf', 'griffin', 'gorrath'], ranged: ['harpy'] },
    }),
    steps: [
      info('Weather sets every non-hero unit in one row to 1 until the round ends, on both sides. ❄️ Hoarfrost hits Melee rows, 🌫️ Creeping Mist Ranged, 🌧️ Downpour Siege.', ['hand:frost']),
      info((s) => `Their Melee row is worth ${rowP(s, OPP, 'melee')}. Yours holds only a hero, so weather there would not hurt you. Always check your own row first.`, ['row:opp:melee', 'row:me:melee']),
      play({
        id: 'frost', text: 'Hoarfrost is aimed at the Melee rows. Their three ordinary units there will drop to 1.',
        task: 'Play Hoarfrost.', focus: ['hand:frost', 'row:opp:melee'], reply: reply('harpy'),
        then: ['rowscore:opp:melee', 'total:opp', 'total:me'],
        result: (s, b) => `❄️ Their Melee row fell from ${rowP(b, OPP, 'melee')} to ${rowP(s, OPP, 'melee')}. Three units dropped to 1, but Gorrath the Horned is a hero and did not care.`,
        replyNote: (s, b) => `They answered with a Harpy (+${gain(s, b)}). It is ${score(s)}, and ${lead(s)}.`,
      }),
      info('The weather stays until the round ends. ☀️ Clear Skies lifts it at once, handy when weather hurts you more than them.', ['hand:clear']),
    ],
  });

  // 7 ---------------------------------------------------------------- war horn and wildfire
  lesson({
    id: 'horn', title: 'War Horn and Wildfire',
    setup: () => stage({
      me: { hand: ['horn', 'wildfire', 'ballista'], melee: ['azure_guard'], ranged: ['tamsin', 'wren', 'scout'] },
      opp: { hand: ['harpy', 'imp', 'werewolf'], melee: ['brute'], siege: ['cave_spider', 'cave_spider', 'cave_spider'] },
    }),
    steps: [
      info('War Horn 📯 doubles every non-hero unit in one row of yours. Put it where you have the most points.', ['hand:horn', 'row:me:ranged']),
      play({
        id: 'horn', row: 'ranged', text: 'Click the card, then click the row you want to double.',
        task: 'Play the War Horn on your Ranged row.', focus: ['hand:horn', 'row:me:ranged'], nudge: 'Play the War Horn on the highlighted Ranged row.',
        reply: reply('harpy'), then: ['rowscore:me:ranged', 'total:me'],
        result: (s, b) => `📯 Your Ranged row doubled from ${rowP(b, ME, 'ranged')} to ${rowP(s, ME, 'ranged')}.`,
        replyNote: (s, b) => `They added a Harpy (+${gain(s, b)}).`,
      }),
      info('Wildfire 🔥 destroys the strongest non-hero unit(s) on the whole board. Ties all burn, and yours burn too. Three bonded Cave Spiders are 15 each, the strongest by far.', ['row:opp:siege', 'hand:wildfire']),
      play({
        id: 'wildfire', text: 'Your own units are weaker, so only the spiders burn.',
        task: 'Play Wildfire.', focus: ['hand:wildfire', 'row:opp:siege'], reply: reply('imp'),
        then: ['rowscore:opp:siege', 'total:opp'],
        result: (s, b) => `🔥 All three Cave Spiders burned: ${tot(b, OPP) - tot(s, OPP)} points gone from their total. Careful: if one of your units had been the strongest, it would have burned too.`,
        replyNote: (s) => `It is now ${score(s)}, and ${lead(s)}.`,
      }),
    ],
  });

  // 8 ---------------------------------------------------------------- spies and medics
  lesson({
    id: 'spy', title: 'Spies and medics',
    setup: () => stage({
      me: { hand: ['whisperer'], melee: ['azure_guard'], deck: ['pikeman', 'dragonbane', 'tamsin', 'field_medic'], gy: ['ballista', 'dragonbane', 'ilsa'] },
      opp: { hand: ['werewolf', 'imp', 'harpy'], ranged: ['harpy'], siege: ['fire_elem'] },
    }),
    steps: [
      info('Spy 🕵️: a spy is played on your opponent\'s side, so its points count for them. In return you draw 2 cards.', ['hand:whisperer']),
      play({
        id: 'whisperer', text: 'It looks odd to give away points, but cards win long games. Use a spy when you can afford it.',
        task: 'Play the Court Whisperer.', focus: ['hand:whisperer'], reply: reply('werewolf'),
        then: ['row:opp:melee', 'hand'],
        result: (s, b) => {
          const had = new Set(b.players[ME].hand.map((c) => c.uid));
          const drew = s.players[ME].hand.filter((c) => !had.has(c.uid)).map((c) => N(c.id));
          return `The Whisperer sits on their side (+4 for them), but you drew ${drew.join(' and ')}.`;
        },
        replyNote: (s, b) => `They played a Werewolf (+${gain(s, b)}).`,
      }),
      info('Medic ✚: when you play a Medic it revives a non-hero unit from your graveyard and plays it at once. You just drew one.', ['hand:field_medic']),
      play({
        id: 'field_medic', text: 'Your graveyard holds a few fallen units. Play the Medic and you get to choose.',
        task: 'Play the Field Medic.', focus: ['hand:field_medic'], auto: true,
      }),
      {
        text: 'Pick a unit to bring back from your graveyard. Heroes cannot be revived, so Ilsa Emberwick is not on offer.',
        task: 'Revive the Ballista.', focus: ['picker:ballista'], nudge: 'Pick the highlighted Ballista.',
        allowed: (a, s) => {
          if (a.type !== 'medic' || a.uid == null) return false;
          const c = s.players[ME].graveyard.find((x) => x.uid === a.uid);
          return !!c && c.id === 'ballista';
        },
        ideal: (s) => ({ type: 'medic', uid: s.players[ME].graveyard.find((x) => x.id === 'ballista').uid }),
        expect: (s, b) => onBoard(s, ME, 'ballista') > onBoard(b, ME, 'ballista'),
        reply: reply('harpy'), then: ['rowscore:me:siege', 'total:me'],
        result: () => '✚ The Ballista is back in your Siege row (+6), no card needed from your hand.',
        replyNote: (s, b) => `They played a Harpy (+${gain(s, b)}).`,
      },
    ],
  });

  // 9 ---------------------------------------------------------------- leaders
  lesson({
    id: 'leader', title: 'Leaders',
    setup: () => stage({
      me: { leader: 'marshal', hand: ['tamsin', 'ballista'], melee: ['azure_guard', 'azure_guard', 'lancer'] },
      opp: { hand: ['imp', 'ghoul'], ranged: ['harpy'] },
    }),
    steps: [
      info('Every player brings a leader, shown in the panel. Once per game, instead of playing a card, you may use its power. It glows when it is ready to use.', ['leader:me', 'leader:opp']),
      {
        text: 'Marshal Edda Holt raises a free War Horn over one of your rows. Your Melee row holds the most points.',
        task: 'Click your leader, then choose your Melee row.', focus: ['leader:me', 'row:me:melee'], nudge: 'Use the leader on the highlighted Melee row.',
        allowed: (a) => a.type === 'leader' && a.row === 'melee', ideal: () => ({ type: 'leader', row: 'melee' }),
        expect: (s) => s.players[ME].leader.used, reply: reply('imp'),
        then: ['rowscore:me:melee', 'leader:me', 'total:me'],
        result: (s, b) => `📯 A free War Horn doubled your Melee row from ${rowP(b, ME, 'melee')} to ${rowP(s, ME, 'melee')}. Your leader is spent for the rest of the game.`,
        replyNote: (s, b) => `They played a Gutter Imp (+${gain(s, b)}).`,
      },
      info('Each house has three leaders with different powers. You pick yours on the setup screen, and the Rules sheet (the ? button in a game) lists them all.', []),
    ],
  });

  // 10 --------------------------------------------------------------- tips and tools
  lesson({
    id: 'tools', title: 'Tips and tools', setup: introBoard,
    steps: [
      Object.assign(info('Stuck? 💡 Hint shows the best move and tells you why, without playing it. It works on your turn in a game against the computer. Press it now to see its pick for this board.', ['hint']), { try: 'hint' }),
      Object.assign(info('🤖 Auto lets the computer play your turns while you watch and read its reasoning. Press it to see what it would play here. Switch it off any time to take over again.', ['auto']), { try: 'auto' }),
      info('Before each game choose an Easy, Normal or Hard opponent. Hard plans ahead and can give up a round on purpose, so expect a fight.', []),
      info('You can build your own deck with 🛠 Edit deck, or duel a friend with 🌐 Play online. Both are on the first screens.', []),
      info('The ? button during a game opens the rules cheat-sheet whenever you need a reminder. Good luck out there!', ['help']),
    ],
  });

  // ------------------------------------------------------------------ wrappers & validation
  lessons.forEach((L, li) => {
    L.index = li;
    L.steps.forEach((st) => {
      st.kind = st.expect ? 'act' : 'info';
      if (st.kind === 'act') {
        if (!st.then) st.then = [];
        if (!st.reply) st.reply = [];
      }
    });
    // The spec-level view of a lesson: ask about step `si`.
    L.allowed = (action, state, si = 0) => !!(L.steps[si].allowed && L.steps[si].allowed(action, state));
    L.expect = (state, before, si = 0) => !!(L.steps[si].expect && L.steps[si].expect(state, before));
    L.opponent = (state, si = 0, n = 0) => resolveOpponent((L.steps[si].reply || [])[n], state);
  });

  // ------------------------------------------------------------------ scripted opponent
  // spec -> an engine action for player 1 in `state`, or null.
  //   { type:'play', id, row? }   play the first card with that id from the opponent's hand
  //   { type:'pass' }
  //   { type:'medic', id }        revive the first graveyard card with that id (id null: decline)
  function resolveOpponent(spec, state) {
    if (!spec) return null;
    const pl = state.players[OPP];
    if (spec.type === 'pass') return { type: 'pass' };
    if (spec.type === 'play') {
      const c = pl.hand.find((x) => x.id === spec.id);
      if (!c) return null;
      return Object.assign({ type: 'play', card: c.uid }, spec.row ? { row: spec.row } : {});
    }
    if (spec.type === 'medic') {
      if (spec.id == null) return { type: 'medic', uid: null };
      const c = pl.graveyard.find((x) => x.id === spec.id);
      return c ? { type: 'medic', uid: c.uid } : null;
    }
    return null;
  }

  // Apply a tutorial action (player or opponent) to a state with the plain engine.
  function applyAction(state, action) {
    if (action.type === 'medic') return Engine.resolveMedic(state, action.uid);
    if (action.type === 'nextRound') return Engine.nextRound(state);
    return Engine.act(state, action);
  }

  // What the opponent does next, given how many of this step's replies have been used: { action, spec } or null
  // when it is not the opponent's move. Out of script, it passes (counted as a fallback; the tests demand none).
  function opponentNext(state, step, used) {
    if (state.phase !== 'playing') return null;
    const theirMedic = state.pending && state.pending.player === OPP;
    if (state.pending && !theirMedic) return null;
    if (!theirMedic && state.turn !== OPP) return null;
    const spec = (step.reply || [])[used];
    const action = resolveOpponent(spec, state);
    if (action) return { action, fallback: false };
    return { action: theirMedic ? { type: 'medic', uid: null } : { type: 'pass' }, fallback: true };
  }

  // The state at the start of step `si` of lesson `li`, reached by playing the ideal moves of the earlier steps.
  function stateAt(li, si) {
    const L = lessons[li];
    const state = L.setup();
    for (let k = 0; k < si; k++) {
      const st = L.steps[k];
      if (st.kind !== 'act') continue;
      const before = clone(state);
      applyAction(state, st.ideal(state));
      if (!st.expect(state, before)) throw new Error(`tutorial: step ${k} of lesson ${L.id} did not complete`);
      let used = 0;
      for (;;) {
        const n = opponentNext(state, st, used++);
        if (!n) break;
        applyAction(state, n.action);
      }
    }
    return state;
  }

  // ------------------------------------------------------------------ the runner
  const GENERIC_NUDGE = {
    play: 'Not that one. Try the highlighted card.',
    pass: 'Not yet. Follow the highlighted step first.',
    leader: 'Your leader is not needed yet. Follow the highlighted step.',
    medic: 'Pick the highlighted unit.',
    nextRound: 'Not yet. Follow the highlighted step first.',
  };

  function createRunner() {
    const r = {
      li: 0, si: 0, phase: 'do', used: 0, fallbacks: 0, after: null,
      get lesson() { return lessons[r.li]; },
      get step() { return lessons[r.li].steps[r.si]; },
      get lessonCount() { return lessons.length; },
      get isLastStep() { return r.si === lessons[r.li].steps.length - 1; },
      get isLastLesson() { return r.li === lessons.length - 1; },
      // Jump to a step and return the staged state for it.
      start(li, si = 0) {
        if (li < 0 || li >= lessons.length || si < 0 || si >= lessons[li].steps.length) throw new Error('tutorial: no such step');
        r.li = li; r.si = si; r.phase = 'do'; r.used = 0; r.after = null;
        return stateAt(li, si);
      },
      text: (state) => copy(r.step.text, state) || '',
      task: (state) => copy(r.step.task, state) || '',
      // May the player do `action` right now? { ok, msg }
      check(action, state) {
        const st = r.step;
        if (st.kind !== 'act') return { ok: false, msg: 'Press Next to carry on.' };
        if (r.phase !== 'do') return { ok: false, msg: 'Press Next when you are ready.' };
        if (st.allowed(action, state)) return { ok: true, msg: '' };
        return { ok: false, msg: st.nudge || GENERIC_NUDGE[action.type] || 'Try the highlighted one.' };
      },
      // Is there any legal action of the player that the step allows? (decides what looks clickable)
      allowsAny(state, filter) {
        if (r.step.kind !== 'act' || r.phase !== 'do') return false;
        const acts = state.pending ? [] : Engine.legalActions(state, ME);
        if (state.pending && state.pending.player === ME) {
          return Engine.revivable(state, ME).some((c) => (!filter || filter({ type: 'medic', uid: c.uid })) && r.step.allowed({ type: 'medic', uid: c.uid }, state));
        }
        if (state.phase === 'roundOver') return (!filter || filter({ type: 'nextRound' })) && r.step.allowed({ type: 'nextRound' }, state);
        return acts.some((a) => (!filter || filter(a)) && r.step.allowed(a, state));
      },
      // The player just did something that worked: did that finish the step? { done, text }
      acted(state, before) {
        const st = r.step;
        if (st.kind !== 'act' || r.phase !== 'do' || !st.expect(state, before)) return { done: false, text: '' };
        r.phase = 'result'; r.used = 0; r.after = clone(state);
        return { done: true, text: typeof st.result === 'function' ? st.result(state, before) || '' : st.result || '' };
      },
      // The scripted opponent's next action, or null when it is not their move.
      opponentAction(state) {
        const n = opponentNext(state, r.step, r.used);
        if (!n) return null;
        r.used++;
        if (n.fallback) r.fallbacks++;
        return n.action;
      },
      // Text for after the opponent has answered.
      // (replyNote(state, after) compares with the state right after the player's move.)
      note(state) { const f = r.step.replyNote; return f && r.after ? f(state, r.after) : ''; },
      // The player moves on. kind: 'step' (same state), 'lesson' (call start(r.li)) or 'end'.
      advance() {
        r.phase = 'do'; r.used = 0; r.after = null;
        if (r.si + 1 < lessons[r.li].steps.length) { r.si++; return { kind: 'step' }; }
        if (r.li + 1 < lessons.length) { r.li++; r.si = 0; return { kind: 'lesson' }; }
        return { kind: 'end' };
      },
      // Where "Back" goes: [lesson, step]. From a finished step it restarts that step.
      backTarget() {
        if (r.step.kind === 'act' && r.phase === 'result') return [r.li, r.si];
        if (r.si > 0) return [r.li, r.si - 1];
        return [Math.max(0, r.li - 1), 0];
      },
      // "Skip lesson": the first step of the next lesson, or null at the last one.
      skipTarget() { return r.li + 1 < lessons.length ? [r.li + 1, 0] : null; },
    };
    return r;
  }

  // ------------------------------------------------------------------ the cheat-sheet
  const ABILITY_ICON = { spy: '🕵️', medic: '✚', bond: '🔗', morale: '▲', rally: '📣' };
  const firstWith = (pred) => Object.keys(Cards.DEFS).find((id) => pred(Cards.DEFS[id]));

  // Sections of blocks: { t: 'p', text } | { t: 'list', items: [{icon, title, text}] } |
  // { t: 'cards', items: [{id, title, text}] } | { t: 'leaders', groups: [{crest, name, items}] } | { t: 'factions', items }
  function rules() {
    const R = Cards.DECK_RULES;
    const rowIcons = { melee: '⚔️', ranged: '🏹', siege: '🏰' };
    const sections = [];

    sections.push({
      id: 'goal', title: 'Goal', icon: '🎯', blocks: [
        { t: 'p', text: 'Out-score your opponent in two of three rounds. Each player starts with two lives (◆◆), and the loser of a round loses one.' },
        { t: 'list', items: [
          { icon: '🃏', title: 'Your hand', text: `Each player is dealt ${Engine.HAND_SIZE} cards. Hands do not refill between rounds, so every card counts.` },
          { icon: '👆', title: 'Your turn', text: 'Play one card, or pass. Units go to their own row automatically.' },
          { icon: '✋', title: 'Passing', text: 'Once you pass you are out for the round, but your opponent may keep playing. The round ends when both players have passed (or run out of cards).' },
          { icon: '🏆', title: 'Winning a round', text: 'The higher total across your three rows wins, and the loser loses a life. A tie costs both players a life.' },
          { icon: '🔁', title: 'Next round', text: 'Boards are cleared into the graveyards and weather lifts. The round winner goes first.' },
          { icon: '👑', title: 'Winning the game', text: 'When a player is out of lives the other wins. If both run out together the game is a draw.' },
        ] },
      ],
    });

    sections.push({
      id: 'rows', title: 'Rows', icon: '⚔️', blocks: [
        { t: 'p', text: 'Every unit belongs to one row, shown by the icon at the bottom-left of the card. A unit\'s number is its power. A row\'s score is the sum of its units, and your total is the sum of your three rows.' },
        { t: 'list', items: [
          { icon: rowIcons.melee, title: 'Melee', text: 'Front-line fighters.' },
          { icon: rowIcons.ranged, title: 'Ranged', text: 'Archers and casters.' },
          { icon: rowIcons.siege, title: 'Siege', text: 'Engines and elementals.' },
          { icon: '🏅', title: 'Heroes', text: 'Gold-framed. Immune to weather, War Horn, Wildfire and all abilities, and a Medic cannot revive one.' },
          { icon: '🧮', title: 'Order of effects', text: 'Weather sets a unit to 1 first, then Tight Bond multiplies, Morale adds, and a War Horn doubles the result.' },
        ] },
      ],
    });

    const abilityItems = Object.keys(Cards.ABILITY_TEXT).map((key) => {
      const [title, ...rest] = Cards.ABILITY_TEXT[key].split(' — ');
      return { id: firstWith((d) => d.ability === key && d.kind === 'unit' && !d.hero), icon: ABILITY_ICON[key] || '•', title, text: rest.join(' — ') };
    });
    sections.push({
      id: 'abilities', title: 'Abilities', icon: '🔗', blocks: [
        { t: 'p', text: 'Some units carry an ability, shown as a badge in the top-right corner of the card.' },
        { t: 'cards', items: abilityItems },
      ],
    });

    const specialIds = ['horn', 'wildfire', 'frost', 'fog', 'rain', 'clear'].filter((id) => Cards.DEFS[id]);
    sections.push({
      id: 'specials', title: 'Specials', icon: '📯', blocks: [
        { t: 'p', text: 'Special cards are played from your hand like any other card, but they are not units.' },
        { t: 'cards', items: specialIds.map((id) => ({ id, title: N(id), text: Cards.describe(Cards.DEFS[id]).join(' ') })) },
      ],
    });

    sections.push({
      id: 'leaders', title: 'Leaders', icon: '🎖️', blocks: [
        { t: 'p', text: 'You bring one leader. Once per game, instead of playing a card, you may use its power. A leader with nothing to do is not offered.' },
        { t: 'leaders', groups: Cards.factionKeys().map((f) => ({
          crest: Cards.DECKS[f].crest, name: Cards.DECKS[f].name,
          items: Cards.leaderFor(f).map((l) => ({ icon: l.icon, title: l.name, text: l.text })),
        })) },
      ],
    });

    sections.push({
      id: 'factions', title: 'Houses', icon: '🏰', blocks: [
        { t: 'p', text: 'Pick a house before each game. Its premade deck and three leaders define how it plays. You can also build your own deck.' },
        { t: 'factions', items: Cards.factionKeys().map((f) => {
          const D = Cards.DECKS[f];
          const v = Cards.validateDeck(f, Cards.defaultDeckCounts(f)).stats;
          return { crest: D.crest, name: D.name, blurb: D.blurb, stats: `${v.cards} cards · ${v.units} units · ${v.specials} specials · ${v.heroes} heroes`, leaders: Cards.leaderFor(f).map((l) => l.name) };
        }) },
      ],
    });

    sections.push({
      id: 'tips', title: 'Tips', icon: '💡', blocks: [
        { t: 'list', items: [
          { icon: '✋', title: 'Pass while ahead', text: 'Cards are precious. If you are ahead and they cannot catch up, pass and keep your hand for the next round.' },
          { icon: '🏳️', title: 'Give up a round', text: 'Sometimes the best move is to let a round go cheaply and win the other two.' },
          { icon: '🔎', title: 'Count their cards', text: 'The panel shows how many cards your opponent has left. A small hand cannot catch up.' },
          { icon: '🌧️', title: 'Weather hits both sides', text: 'Check your own row before playing weather.' },
          { icon: '🔥', title: 'Wildfire is not picky', text: 'If your unit is the strongest on the board, it burns too.' },
          { icon: '🕵️', title: 'Spies cost points', text: 'A spy hands the opponent points. Use it when you are comfortably ahead or giving up the round anyway.' },
          { icon: '🏅', title: 'Save the big guns', text: 'Heroes, War Horns, Wildfire and leaders are best kept for the round that matters.' },
          { icon: '🛠', title: 'Deck builder', text: `A custom deck needs at least ${R.minUnits} unit cards and at most ${R.maxSpecials} specials.` },
          { icon: '💡', title: 'Hint and Auto', text: 'Hint explains the best move without playing it. Auto lets the computer play your turns.' },
        ] },
      ],
    });
    return sections;
  }

  return {
    lessons, createRunner, stateAt, rules, stage, resolveOpponent, applyAction, opponentNext, copy,
    ME, OPP, ABILITY_ICON,
  };
});
