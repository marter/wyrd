// Browser UI. Player 0 is the human, player 1 is the AI.
(function () {
  const E = Engine, C = Cards;
  const ME = 0, OPP = 1;
  const AI_DELAY = 850;
  const AUTO_DELAY = 1500; // long enough to read why auto-play chose its move

  const ROW_ICON = { melee: '⚔️', ranged: '🏹', siege: '🏰' };
  const ABILITY_BADGE = { spy: '🕵️', medic: '✚', bond: '🔗', morale: '▲' };

  // On touch screens there is no hover, so a first tap previews a card and a second tap plays it.
  const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;

  let state = null;
  let selected = null; // uid of a horn waiting for a row to be chosen
  let armed = null;    // touch only: uid of the card that has been previewed once
  let seen = new Set();   // card uids already drawn once (so only new ones animate in)
  let lastScores = {};    // "side-row" -> last rendered row score (for the bump animation)
  let auto = false;       // auto-play: the AI plays the human's turns too
  let autoTimer = null;
  let nextTimer = null;   // auto-advances the round-over screen
  let overlayMode = null; // 'start' | 'medic' | 'round' | null

  const $ = (sel) => document.querySelector(sel);
  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // ---------- card element ----------
  function cardEl(card, power, opts = {}) {
    const d = C.get(card.id);
    const cls = ['card', d.kind];
    if (d.hero) cls.push('hero');
    if (d.faction) cls.push('f-' + d.faction);
    if (d.kind === 'weather') cls.push('w-' + d.weather);
    if (!opts.still && !seen.has(card.uid)) cls.push('enter');
    const el = h('div', cls.join(' '));

    const art = h('div', 'art');
    art.append(h('div', 'glyph', d.icon));
    el.append(art);

    if (d.kind === 'unit') {
      const shown = power ?? d.power;
      el.append(h('div', 'power' + (shown > d.power ? ' up' : shown < d.power ? ' down' : ''), shown));
      if (d.ability) el.append(h('div', 'badge', ABILITY_BADGE[d.ability]));
      el.append(h('div', 'rowpip', ROW_ICON[d.row]));
    }
    el.append(h('div', 'name', d.name));
    if (d.hero) el.append(h('div', 'shine'));

    if (!opts.still) {
      el.addEventListener('mouseenter', () => showPreview(d));
      el.addEventListener('click', () => showPreview(d));
    }
    return el;
  }

  function showPreview(d) {
    const box = $('#preview');
    box.classList.remove('empty');
    const pv = h('div', 'pv');
    const wrap = h('div', 'cardwrap');
    wrap.append(cardEl({ uid: -1, id: d.id }, undefined, { still: true }));
    const text = h('div', 'txt');
    text.append(h('h3', '', d.name));
    C.describe(d).forEach((line) => text.append(h('p', '', line)));
    pv.append(wrap, text);
    box.replaceChildren(pv);
  }

  function clearPreview() {
    const box = $('#preview');
    box.classList.add('empty');
    box.replaceChildren(h('p', 'hint', 'Hover a card to read it.'));
  }

  // ---------- rendering ----------
  function myTurn() {
    return !auto && state.phase === 'playing' && state.turn === ME && !state.pending;
  }

  function render() {
    renderBoard();
    renderHand();
    renderPanels();
    renderLog();
    const canAct = myTurn();
    $('#pass-btn').disabled = !canAct;
    $('#hand').classList.toggle('waiting', !canAct);
    renderAuto();

    let status = '';
    if (state.phase === 'playing') {
      status =
        auto && state.turn === ME ? 'Auto-play is on…' :
        state.pending && state.pending.player === ME ? 'Choose a unit to revive…' :
        state.turn === ME ? (selected ? 'Choose a row for the horn' : 'Your turn') :
        'Opponent is thinking…';
      status = `Round ${state.round} · ${status}`;
    }
    $('#status').textContent = status;

    // Everything on screen has now been drawn once.
    for (const pl of state.players) {
      pl.hand.forEach((c) => seen.add(c.uid));
      for (const r of E.ROWS) { pl.board[r].forEach((c) => seen.add(c.uid)); if (pl.horn[r]) seen.add(pl.horn[r].uid); }
    }
  }

  function rowEl(side, row) {
    const pl = state.players[side];
    const el = h('div', `row ${side === ME ? 'mine' : 'opp'} ${row}${state.weather[row] ? ' weather-' + row : ''}`);

    const score = E.rowPower(state, side, row);
    const key = `${side}-${row}`;
    const scoreEl = h('div', 'rowscore', score);
    if (key in lastScores && lastScores[key] !== score) scoreEl.classList.add('bump');
    lastScores[key] = score;
    el.append(scoreEl);

    const horn = h('div', 'hornslot');
    if (pl.horn[row]) horn.append(cardEl(pl.horn[row]));
    el.append(horn);

    const cards = h('div', 'cards');
    pl.board[row].forEach((c) => cards.append(cardEl(c, E.unitPower(state, side, row, c))));
    el.append(cards);

    el.append(h('div', 'rowlabel', row));
    if (side === ME && selected && !pl.horn[row]) {
      el.classList.add('target');
      el.addEventListener('click', () => play(selected, row));
    }
    return el;
  }

  function renderBoard() {
    const board = $('#board');
    board.replaceChildren();
    ['siege', 'ranged', 'melee'].forEach((r) => board.append(rowEl(OPP, r)));
    board.append(h('div', 'divider'));
    ['melee', 'ranged', 'siege'].forEach((r) => board.append(rowEl(ME, r)));
  }

  function renderHand() {
    const hand = $('#hand');
    hand.replaceChildren();
    state.players[ME].hand.forEach((card, i) => {
      const el = cardEl(card);
      if (el.classList.contains('enter')) el.style.animationDelay = `${i * 45}ms`;
      if (card.uid === selected || card.uid === armed) el.classList.add('selected');
      el.addEventListener('click', () => onHandClick(card));
      hand.append(el);
    });
  }

  const lastTotals = {};
  function renderPanel(side, el) {
    const pl = state.players[side];
    el.classList.toggle('active', state.phase === 'playing' && state.turn === side);

    const head = h('div', 'head');
    head.append(h('div', 'crest', C.DECKS[pl.faction].crest));
    const who = h('div', 'who');
    const title = h('h2', '', pl.name);
    if (pl.passed) title.append(h('span', 'tag', 'passed'));
    who.append(title, h('div', 'sub', `${C.DECKS[pl.faction].name} · hand ${pl.hand.length} · deck ${pl.deck.length}`));
    head.append(who);

    const gems = h('div', 'gems');
    for (let i = 0; i < 2; i++) gems.append(h('span', i < pl.lives ? 'gem-on' : 'gem-off', '◆'));
    const total = E.total(state, side);
    const score = h('div', 'score', total);
    if (side in lastTotals && lastTotals[side] !== total) score.classList.add('bump');
    lastTotals[side] = total;
    const stats = h('div', 'stats');
    stats.append(gems, score);

    el.replaceChildren(head, stats);
  }

  function renderPanels() {
    renderPanel(OPP, $('#opp-panel'));
    renderPanel(ME, $('#me-panel'));
  }

  function renderLog() {
    const log = $('#log');
    log.replaceChildren(...state.log.slice(-40).map((m) => h('div', '', m)));
    log.scrollTop = log.scrollHeight;
  }

  // ---------- overlay helpers ----------
  function showOverlay(...nodes) {
    const ov = $('#overlay');
    const modal = h('div', 'modal');
    modal.append(...nodes);
    ov.replaceChildren(modal);
    ov.hidden = false;
  }
  const hideOverlay = () => { overlayMode = null; $('#overlay').hidden = true; };

  function startScreen() {
    const choices = h('div', 'choices');
    Object.entries(C.DECKS).forEach(([key, deck]) => {
      const c = h('div', 'choice');
      c.append(h('div', 'big-crest', deck.crest), h('h3', '', deck.name), h('p', '', deck.blurb));
      c.addEventListener('click', () => startGame(key));
      choices.append(c);
    });
    overlayMode = 'start';
    showOverlay(
      h('h1', '', 'WYRD'),
      h('p', '', 'Win two of three rounds by out-scoring your opponent across three rows. Pick your deck:'),
      choices
    );
  }

  function medicPicker() {
    const picker = h('div', 'picker');
    E.revivable(state, ME).forEach((card) => {
      const el = cardEl(card);
      el.addEventListener('click', () => resolveMedic(card.uid));
      picker.append(el);
    });
    const skip = h('button', 'ghost', 'Revive nothing');
    skip.addEventListener('click', () => resolveMedic(null));
    overlayMode = 'medic';
    showOverlay(h('h1', '', 'MEDIC'), h('p', '', 'Pick a unit to bring back from your graveyard.'), picker, skip);
  }

  function roundOverlay() {
    const lr = state.lastRound;
    const over = state.phase === 'gameOver';
    let title;
    if (over) title = state.winner === ME ? 'VICTORY' : state.winner === OPP ? 'DEFEAT' : 'DRAW';
    else title = lr.winner === ME ? 'ROUND WON' : lr.winner === OPP ? 'ROUND LOST' : 'ROUND DRAWN';
    const btn = h('button', '', over ? 'Play again' : 'Next round');
    btn.addEventListener('click', () => {
      clearTimeout(nextTimer);
      if (over) return startScreen();
      hideOverlay();
      E.nextRound(state);
      render();
      afterChange();
    });
    const score = h('div', 'big');
    score.innerHTML = `You <b>${lr.totals[ME]}</b> &nbsp;—&nbsp; <b>${lr.totals[OPP]}</b> Opponent`;
    const parts = [h('h1', '', title), h('p', '', `Round ${lr.round}`), score, btn];
    if (auto && !over) parts.splice(3, 0, h('p', '', 'Auto-play continues in a moment…'));
    overlayMode = 'round';
    showOverlay(...parts);
    clearTimeout(nextTimer);
    if (auto && !over) nextTimer = setTimeout(() => btn.click(), 3000);
  }

  // ---------- flow ----------
  function startGame(faction) {
    const other = faction === 'north' ? 'monsters' : 'north';
    state = E.newGame({ factions: [faction, other], names: ['You', 'Opponent'] });
    selected = null; armed = null;
    clearTimeout(autoTimer); clearTimeout(nextTimer);
    seen = new Set(); lastScores = {};
    Object.keys(lastTotals).forEach((k) => delete lastTotals[k]);
    clearPreview();
    hideOverlay();
    render();
    afterChange();
  }

  function onHandClick(card) {
    const d = C.get(card.id);
    if (!myTurn()) return;
    if (isTouch && armed !== card.uid) { // first tap: just look at it
      armed = card.uid;
      selected = null;
      showPreview(d);
      render();
      return;
    }
    armed = null;
    if (d.kind === 'horn') {
      selected = selected === card.uid ? null : card.uid;
      render();
    } else {
      play(card.uid);
    }
  }

  function play(uid, row) {
    E.act(state, { type: 'play', card: uid, row });
    selected = null; armed = null;
    if (isTouch) clearPreview();
    render();
    afterChange();
  }

  function resolveMedic(uid) {
    hideOverlay();
    E.resolveMedic(state, uid);
    render();
    afterChange();
  }

  // Decide what happens next: overlay, AI move, or wait for the human.
  function afterChange() {
    if (state.phase !== 'playing') return setTimeout(roundOverlay, 600);
    if (auto && state.turn === ME) return scheduleAuto(); // also covers a pending medic choice
    if (state.pending && state.pending.player === ME) return medicPicker();
    if (state.turn === OPP) setTimeout(aiStep, AI_DELAY);
  }

  function aiStep() {
    if (state.phase !== 'playing' || state.turn !== OPP) return;
    Ai.takeTurn(state, OPP);
    render();
    afterChange();
  }

  // Auto-play: work out the move first and show why, then play it after a short pause.
  function scheduleAuto() {
    clearTimeout(autoTimer);
    const decision = Ai.decide(state, ME);
    showDecision(decision);
    autoTimer = setTimeout(() => {
      if (!auto || state.phase !== 'playing' || state.turn !== ME) return;
      Ai.apply(state, ME, decision);
      state.log.push('🤖 ' + decision.reason);
      render();
      afterChange();
    }, AUTO_DELAY);
  }

  function showDecision(d) {
    const box = $('#preview');
    box.classList.remove('empty');
    const pv = h('div', 'pv');
    if (d.card) {
      const wrap = h('div', 'cardwrap');
      wrap.append(cardEl({ uid: -1, id: d.card.id }, undefined, { still: true }));
      pv.append(wrap);
    }
    const text = h('div', 'txt');
    text.append(h('h3', '', '🤖 Auto-play'), h('p', '', d.reason));
    pv.append(text);
    box.replaceChildren(pv);
  }

  function renderAuto() {
    const btn = $('#auto-btn');
    btn.textContent = `🤖 Auto: ${auto ? 'on' : 'off'}`;
    btn.classList.toggle('on', auto);
    btn.setAttribute('aria-pressed', String(auto));
  }

  $('#auto-btn').addEventListener('click', () => {
    auto = !auto;
    clearTimeout(autoTimer); clearTimeout(nextTimer);
    selected = null; armed = null;
    renderAuto();
    if (!state) return; // still on the start screen
    if (!auto) clearPreview();
    if (overlayMode === 'medic' && auto) hideOverlay(); // auto-play will pick the revive itself
    render();
    if (overlayMode === 'start') return;
    if (state.phase !== 'playing') roundOverlay(); // refresh the countdown line
    else afterChange();
  });

  $('#pass-btn').addEventListener('click', () => {
    if (!myTurn()) return;
    selected = null; armed = null;
    if (isTouch) clearPreview();
    E.act(state, { type: 'pass' });
    render();
    afterChange();
  });

  clearPreview();
  startScreen();
})();
