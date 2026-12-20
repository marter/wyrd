// Browser UI. Player 0 is the human, player 1 is the AI.
//
// Layout of this file (so later passes know where to plug in):
//   storage ........ remembered faction / leader / custom decks (localStorage, always optional)
//   sound .......... sfx(), soundEvents() (state diff -> sounds), weather ambience
//   cards & preview  cardEl() uses Art.svg, showPreview(), leader previews
//   rendering ...... board, hand, panels (with the leader button), log
//   setup flow ..... faction -> leader -> play / deck builder; pickOpponent()
//   controller ..... `ctl` applies actions to the local state; an online mode would swap this
//   flow ........... afterChange(), aiStep(), auto-play, round overlay
(function () {
  const E = Engine, C = Cards;
  const ME = 0, OPP = 1;
  const AI_DELAY = 850;
  const AUTO_DELAY = 1500; // long enough to read why auto-play chose its move

  const ROW_ICON = { melee: '⚔️', ranged: '🏹', siege: '🏰' };
  const ABILITY_BADGE = { spy: '🕵️', medic: '✚', bond: '🔗', morale: '▲', rally: '📣' };
  const WEATHER_SOUND = { melee: 'frost', ranged: 'fog', siege: 'rain' };
  const WEATHER_AMBIENT = [['melee', 'frost'], ['ranged', 'fog'], ['siege', 'rain']]; // priority order

  // On touch screens there is no hover, so a first tap previews a card and a second tap plays it.
  const narrow = () => !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
  const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;

  let state = null;
  let targeting = null; // waiting for a row: { kind:'horn', uid } | { kind:'leader', rows, sides, prompt }
  let armed = null;     // touch only: card uid (or 'leader') that has been previewed once
  let seen = new Set();   // card uids already drawn once (so only new ones animate in)
  let lastScores = {};    // "side-row" -> last rendered row score (for the bump animation)
  let auto = false;       // auto-play: the AI plays the human's turns too
  let autoTimer = null;
  let nextTimer = null;   // auto-advances the round-over screen
  let flashTimer = null;
  let overlayMode = null; // 'setup' | 'builder' | 'medic' | 'round' | null
  let ambientNow;         // last weather ambience requested from Sound

  const $ = (sel) => document.querySelector(sel);
  // A hidden zone arrives as a bare count in a redacted (online) view, a real zone as an array.
  const count = (zone) => (Array.isArray(zone) ? zone.length : zone | 0);
  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // ====================================================================
  // Remembered choices
  // ====================================================================
  const store = {
    get(key, fallback) {
      try { const raw = window.localStorage.getItem(key); return raw == null ? fallback : JSON.parse(raw); } catch (e) { return fallback; }
    },
    set(key, val) { try { window.localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage is optional */ } },
  };
  const KEY_SETUP = 'wyrd.setup';  // { faction, leaders: { factionKey: leaderId } }
  const KEY_DECKS = 'wyrd.decks';  // { factionKey: { cardId: count } }

  const setup = { faction: null, leader: null };
  let saved = { faction: null, leaders: {} };
  let customDecks = {};

  function loadChoices() {
    const s = store.get(KEY_SETUP, null);
    if (s && typeof s === 'object') {
      if (C.DECKS[s.faction]) saved.faction = s.faction;
      if (s.leaders && typeof s.leaders === 'object') {
        for (const [f, id] of Object.entries(s.leaders)) {
          if (C.DECKS[f] && C.DECKS[f].leaders.includes(id)) saved.leaders[f] = id;
        }
      }
    }
    const d = store.get(KEY_DECKS, null);
    if (d && typeof d === 'object') {
      for (const [f, counts] of Object.entries(d)) {
        if (C.DECKS[f] && C.validateDeck(f, counts).ok) customDecks[f] = counts; // ignore anything stale or corrupt
      }
    }
  }
  const saveSetup = () => store.set(KEY_SETUP, saved);
  const saveDecks = () => store.set(KEY_DECKS, customDecks);
  const leaderChoice = (f) => saved.leaders[f] || C.leaderFor(f)[0].id;

  // ====================================================================
  // Sound (all optional: the game works with sound.js missing or blocked)
  // ====================================================================
  let sfxTimers = [];
  function sfxNow(name) {
    try { if (window.Sound) window.Sound.play(name); } catch (e) { /* sound must never break the game */ }
  }
  function sfx(name, delay) {
    if (!delay || delay <= 0) return sfxNow(name);
    const t = setTimeout(() => { sfxTimers = sfxTimers.filter((x) => x !== t); sfxNow(name); }, delay);
    sfxTimers.push(t);
  }
  const sfxPlay = (events) => events.forEach((e) => sfx(e.n, e.t));
  function sfxCancel() { sfxTimers.forEach(clearTimeout); sfxTimers = []; }

  // A cheap picture of the parts of the state that make noise.
  function snap(s) {
    const out = { round: s.round, phase: s.phase, turn: s.turn, weather: Object.assign({}, s.weather), ids: {}, players: [] };
    const uids = (arr) => (Array.isArray(arr) ? arr.map((c) => { if (c.id) out.ids[c.uid] = c.id; return c.uid; }) : []);
    s.players.forEach((pl) => {
      const p = { passed: !!pl.passed, used: !!(pl.leader && pl.leader.used), hand: new Set(uids(pl.hand)), gy: new Set(uids(pl.graveyard)),
        board: new Set(), horn: {}, units: 0, leaderId: pl.leader && pl.leader.id };
      for (const r of E.ROWS) {
        uids(pl.board[r]).forEach((u) => { p.board.add(u); p.units++; });
        p.horn[r] = pl.horn[r] ? pl.horn[r].uid : null;
        if (pl.horn[r] && pl.horn[r].id) out.ids[pl.horn[r].uid] = pl.horn[r].id;
      }
      out.players.push(p);
    });
    return out;
  }

  // Which sounds does the change from `a` to `b` deserve? -> { events: [{n, t}], end }
  function soundEvents(a, b, opts = {}) {
    const ev = [];
    let end = 0;
    const add = (n, t) => { ev.push({ n, t }); end = Math.max(end, t); };

    // units that arrived on a board
    const arrivals = [];
    b.players.forEach((pb, i) => {
      const pa = a.players[i];
      pb.board.forEach((u) => { if (!pa.board.has(u)) arrivals.push({ uid: u, def: C.get(b.ids[u]), revived: pa.gy.has(u) }); });
    });
    if (arrivals.some((x) => x.revived)) add('medic', 0);
    else if (arrivals.length) {
      const d = arrivals[0].def;
      add(d.ability === 'spy' ? 'spy' : d.hero ? 'play-hero' : d.row === 'siege' ? 'play-siege' : 'play-unit', 0);
      arrivals.slice(1, 3).forEach((x, i) => add(x.def.row === 'siege' ? 'play-siege' : 'play-unit', 110 * (i + 1)));
    }

    // horns (played or granted)
    if (b.players.some((pb, i) => E.ROWS.some((r) => pb.horn[r] && pb.horn[r] !== a.players[i].horn[r]))) add('horn', 0);

    // weather
    const raised = E.ROWS.filter((r) => b.weather[r] && !a.weather[r]);
    if (raised.length) add(WEATHER_SOUND[raised[0]], 0);
    else if (E.ROWS.some((r) => a.weather[r]) && !E.ROWS.some((r) => b.weather[r]) && a.round === b.round) add('clear', 0);

    // Wildfire, and leaders that destroy things
    b.players.forEach((pb, i) => {
      const pa = a.players[i];
      pb.gy.forEach((u) => { if (!pa.gy.has(u) && b.ids[u] === 'wildfire') add('wildfire', 220); });
      if (pb.used && !pa.used) {
        const eff = (C.leader(pb.leaderId) || {}).effect;
        if (eff === 'scorchRow' || eff === 'breakHorn') add('wildfire', 150);
        else if (eff === 'peek') add('spy', 0);
      }
    });

    if (b.players.some((pb, i) => pb.passed && !a.players[i].passed)) add('pass', 0);

    // cards drawn into the human's hand
    const mine = b.players[ME], was = a.players[ME];
    let fresh = 0;
    mine.hand.forEach((u) => { if (!was.hand.has(u) && !a.players[OPP].hand.has(u)) fresh++; });
    const dealAt = end > 0 ? end + 180 : 0;
    for (let i = 0; i < Math.min(fresh, 4); i++) add('deal', dealAt + i * 90);

    // end of round / game
    if (a.phase === 'playing' && b.phase !== 'playing' && opts.lastRound) {
      const w = b.phase === 'gameOver' ? opts.winner : opts.lastRound.winner;
      add(b.phase === 'gameOver'
        ? (w === ME ? 'victory' : w === OPP ? 'defeat' : 'round-draw')
        : (w === ME ? 'round-win' : w === OPP ? 'round-lose' : 'round-draw'), end + 260);
    } else if (opts.turnCue && b.phase === 'playing' && b.turn === ME) {
      add('turn', end + 240);
    }
    return { events: ev, end };
  }

  function updateAmbient() {
    if (!state) return;
    const hit = WEATHER_AMBIENT.find(([row]) => state.weather[row]);
    const want = hit ? hit[1] : null;
    if (want === ambientNow) return;
    ambientNow = want;
    try { if (window.Sound) window.Sound.ambient(want); } catch (e) { /* ignore */ }
  }
  function resetAmbient() {
    ambientNow = null;
    try { if (window.Sound) window.Sound.ambient(null); } catch (e) { /* ignore */ }
  }

  // Every button and setup choice clicks.
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('button, .choice, .lchoice');
    if (t && t.id !== 'pass-btn' && !t.classList.contains('nosfx') && !t.disabled) sfxNow('click');
  }, true);

  // Mute button + volume slider. Persistence is Sound's job; we only mirror its state.
  function initSoundControls() {
    const btn = $('#mute-btn'), vol = $('#vol-slider');
    const S = window.Sound;
    if (!S || !btn || !vol) { const box = $('#sound'); if (box) box.hidden = true; return; }
    const paint = () => {
      const m = S.isMuted();
      btn.textContent = m ? '🔇' : '🔊';
      btn.setAttribute('aria-pressed', String(m));
      btn.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
      btn.title = m ? 'Sound is off' : 'Sound is on';
      vol.disabled = m;
      vol.value = String(Math.round(S.getVolume() * 100));
    };
    btn.addEventListener('click', () => { S.unlock(); S.setMuted(!S.isMuted()); paint(); if (!S.isMuted()) S.play('click'); });
    vol.addEventListener('input', () => S.setVolume(Number(vol.value) / 100));
    vol.addEventListener('change', () => S.play('click'));
    paint();
  }

  // ====================================================================
  // Cards
  // ====================================================================
  const artCache = {};
  function artNode(id) {
    if (!artCache[id]) {
      const box = document.createElement('div');
      try { box.innerHTML = window.Art ? window.Art.svg(id) : ''; } catch (e) { box.innerHTML = ''; }
      artCache[id] = box.firstElementChild;
    }
    return artCache[id] ? artCache[id].cloneNode(true) : null;
  }

  function cardEl(card, power, opts = {}) {
    const d = C.get(card.id);
    const cls = ['card', d.kind];
    if (d.hero) cls.push('hero');
    if (d.faction) cls.push('f-' + d.faction);
    if (d.kind === 'weather') cls.push('w-' + d.weather);
    if (!opts.still && !seen.has(card.uid)) cls.push('enter');
    const el = h('div', cls.join(' '));

    const art = h('div', 'art');
    const svg = artNode(card.id);
    if (svg) art.append(svg); else art.append(h('div', 'glyph', d.icon));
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

  function previewBox(cardNode, lines, title) {
    const box = $('#preview');
    box.classList.remove('empty');
    const pv = h('div', 'pv');
    if (cardNode) { const wrap = h('div', 'cardwrap'); wrap.append(cardNode); pv.append(wrap); }
    const text = h('div', 'txt');
    text.append(h('h3', '', title));
    lines.forEach((line) => text.append(typeof line === 'string' ? h('p', '', line) : line));
    pv.append(text);
    box.replaceChildren(pv);
  }

  function showPreview(d) {
    previewBox(cardEl({ uid: -1, id: d.id }, undefined, { still: true }), C.describe(d), d.name);
  }

  function clearPreview() {
    const box = $('#preview');
    box.classList.add('empty');
    box.replaceChildren(h('p', 'hint', isTouch ? 'Tap a card to read it.' : 'Hover a card to read it.'));
  }

  // ---------- leaders ----------
  function leaderEl(ldef, cls) {
    const el = h('div', 'card leadercard ' + (cls || ''));
    const art = h('div', 'art');
    art.append(h('div', 'glyph', ldef.icon));
    el.append(art, h('div', 'name', ldef.name));
    return el;
  }

  const NO_USE = {
    horn: 'Every one of your rows already has a War Horn.',
    clear: 'There is no weather to clear.',
    draw: 'Your deck is empty.',
    revive: 'You have no fallen unit to revive.',
    weather: 'Every row already has bad weather.',
    scorchRow: `No enemy row is worth ${E.SCORCH_ROW_MIN}+ with a non-hero unit to destroy.`,
    peek: 'The opponent has no cards in hand.',
    breakHorn: 'The opponent has no War Horn to break.',
  };

  // What is the state of a side's leader right now?
  function leaderInfo(side) {
    const pl = state.players[side];
    const ldef = C.leader(pl.leader.id);
    const info = { ldef, used: !!pl.leader.used, acts: [], reason: '' };
    if (info.used) { info.reason = 'Already used this game.'; return info; }
    if (side === ME) {
      info.acts = E.leaderActions(state, ME);
      if (!info.acts.length) info.reason = NO_USE[ldef.effect] || 'Nothing to do right now.';
      else if (auto) info.reason = 'Auto-play is on.';
      else if (state.phase !== 'playing' || state.turn !== ME || state.pending) info.reason = 'Wait for your turn.';
    }
    return info;
  }
  const leaderUsable = (info) => !info.used && info.acts.length > 0 && !info.reason;

  function seenStrip(small) {
    const lead = state.players[ME].leader;
    if (!lead.seen || !lead.seen.length) return null;
    const oh = state.players[OPP].hand;
    const oppHand = Array.isArray(oh) ? new Set(oh.map((c) => c.uid)) : null; // redacted view: can't tell
    const wrap = h('div', 'seen' + (small ? ' small' : ''));
    wrap.append(h('div', 'seen-title', 'Seen in their hand'));
    const row = h('div', 'seen-cards');
    lead.seen.forEach((c) => {
      const el = cardEl({ uid: -1, id: c.id }, undefined, { still: true });
      if (oppHand && !oppHand.has(c.uid)) { el.classList.add('gone'); el.title = 'No longer in their hand'; }
      row.append(el);
    });
    wrap.append(row);
    return wrap;
  }

  function showLeaderPreview(side) {
    const info = leaderInfo(side), ldef = info.ldef;
    const lines = [h('p', 'meta', `Leader · once per game${info.used ? ' · used' : ''}`), ldef.text];
    if (side === ME && !info.used && info.reason) lines.push(h('p', 'warn', info.reason));
    if (side === ME && leaderUsable(info) && info.acts.length > 1) lines.push('You will choose a row.');
    // On phones the sidebar strip is hidden, so the preview carries the seen cards.
    if (side === ME && narrow()) { const s = seenStrip(false); if (s) lines.push(s); }
    previewBox(leaderEl(ldef, info.used ? 'used' : ''), lines, ldef.name);
  }

  // ====================================================================
  // Rendering
  // ====================================================================
  function myTurn() {
    return !auto && state.phase === 'playing' && state.turn === ME && !state.pending;
  }

  function flash(msg) {
    const el = $('#status');
    el.textContent = msg;
    el.classList.add('flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.classList.remove('flash'); if (state) render(); }, 2200);
  }

  function statusText() {
    if (state.phase !== 'playing') return '';
    const p = state.pending;
    const s =
      auto && state.turn === ME ? 'Auto-play is on…' :
      p && p.player === ME ? 'Choose a unit to revive…' :
      state.turn === ME ? (targeting ? targeting.prompt : 'Your turn') :
      'Opponent is thinking…';
    return `Round ${state.round} · ${s}`;
  }

  function render() {
    renderBoard();
    renderHand();
    renderPanels();
    renderSeen();
    renderLog();
    const canAct = myTurn();
    $('#pass-btn').disabled = !canAct;
    $('#hand').classList.toggle('waiting', !canAct);
    renderAuto();
    if (!$('#status').classList.contains('flash')) $('#status').textContent = statusText();
    updateAmbient();

    // Everything on screen has now been drawn once.
    for (const pl of state.players) {
      if (Array.isArray(pl.hand)) pl.hand.forEach((c) => seen.add(c.uid));
      for (const r of E.ROWS) { pl.board[r].forEach((c) => seen.add(c.uid)); if (pl.horn[r]) seen.add(pl.horn[r].uid); }
    }
  }

  // Which rows can the current targeting choose, on which side?
  function targetable(side, row) {
    return !!targeting && targeting.sides.includes(side) && targeting.rows.includes(row);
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
    if (targetable(side, row)) {
      el.classList.add('target');
      el.addEventListener('click', () => chooseRow(row));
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
      if ((targeting && targeting.uid === card.uid) || card.uid === armed) el.classList.add('selected');
      el.addEventListener('click', () => onHandClick(card));
      hand.append(el);
    });
  }

  function leaderButton(side) {
    const info = leaderInfo(side);
    const { ldef } = info;
    const usable = side === ME && leaderUsable(info);
    const el = h(side === ME ? 'button' : 'div', 'leader' + (info.used ? ' used' : '') + (usable ? ' ready' : '') +
      (targeting && targeting.kind === 'leader' && side === ME ? ' active' : '') + (side === ME && !usable && !info.used ? ' idle' : ''));
    if (side === ME) { el.type = 'button'; el.setAttribute('aria-disabled', String(!usable)); }
    el.append(h('span', 'licon', ldef.icon));
    const txt = h('span', 'ltext');
    txt.append(h('span', 'lname', ldef.name),
      h('span', 'lstate', info.used ? 'used' : side !== ME ? 'unused' : usable ? 'ready' : info.acts.length ? 'waiting' : 'no use now'));
    el.append(txt);
    el.title = `${ldef.name} — ${ldef.text}${info.used ? ' (used)' : info.reason ? ' — ' + info.reason : ''}`;
    el.addEventListener('mouseenter', () => { if (!isTouch) showLeaderPreview(side); });
    if (side === ME) el.addEventListener('click', onLeaderClick);
    else el.addEventListener('click', () => showLeaderPreview(side));
    return el;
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
    const sub = h('div', 'sub');
    sub.append(h('span', 'fac', `${C.DECKS[pl.faction].name} · `), `hand ${count(pl.hand)} · deck ${count(pl.deck)}`);
    who.append(title, sub);
    head.append(who);

    const gems = h('div', 'gems');
    for (let i = 0; i < 2; i++) gems.append(h('span', i < pl.lives ? 'gem-on' : 'gem-off', '◆'));
    const total = E.total(state, side);
    const score = h('div', 'score', total);
    if (side in lastTotals && lastTotals[side] !== total) score.classList.add('bump');
    lastTotals[side] = total;
    const stats = h('div', 'stats');
    stats.append(gems, score);

    el.replaceChildren(head, stats, leaderButton(side));
  }

  function renderPanels() {
    renderPanel(OPP, $('#opp-panel'));
    renderPanel(ME, $('#me-panel'));
  }

  function renderSeen() {
    const box = $('#seen');
    const s = seenStrip(true);
    if (!s) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false;
    box.replaceChildren(s);
  }

  // The engine writes the human's name ("You") into plain sentences; fix the grammar for display.
  const youSpeak = (m) => m
    .replace(/\bYou's\b/g, 'Your')
    .replace(/\bYou has no cards left and passes\b/, 'You have no cards left and pass')
    .replace(/\bYou (goes|wins|has)\b/g, (_, v) => 'You ' + { goes: 'go', wins: 'win', has: 'have' }[v]);
  function renderLog() {
    const log = $('#log');
    log.replaceChildren(...state.log.slice(-40).map((m) => h('div', '', youSpeak(m))));
    log.scrollTop = log.scrollHeight;
  }

  // ====================================================================
  // Overlays
  // ====================================================================
  function showOverlay(...nodes) {
    const ov = $('#overlay');
    const modal = h('div', 'modal');
    modal.append(...nodes);
    ov.replaceChildren(modal);
    ov.hidden = false;
    return modal;
  }
  const hideOverlay = () => { overlayMode = null; const ov = $('#overlay'); ov.hidden = true; ov.replaceChildren(); };

  function btn(label, cls, onClick) {
    const b = h('button', cls || '', label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  // ---------- setup flow: faction -> leader -> play / edit deck ----------
  function customDeckTag(f) {
    return customDecks[f] ? h('span', 'deck-tag', '★ custom deck') : null;
  }

  function factionStep() {
    sfxCancel(); resetAmbient();
    const choices = h('div', 'choices');
    C.factionKeys().forEach((key) => {
      const deck = C.DECKS[key];
      const c = h('button', 'choice' + (saved.faction === key ? ' last' : ''));
      c.type = 'button';
      c.append(h('div', 'big-crest', deck.crest), h('h3', '', deck.name), h('p', '', deck.blurb));
      const tags = h('div', 'tags');
      if (saved.faction === key) tags.append(h('span', 'deck-tag plain', 'last played'));
      const ct = customDeckTag(key); if (ct) tags.append(ct);
      if (tags.children.length) c.append(tags);
      c.addEventListener('click', () => { setup.faction = key; setup.leader = leaderChoice(key); leaderStep(); });
      choices.append(c);
    });
    overlayMode = 'setup';
    showOverlay(
      h('h1', '', 'WYRD'),
      h('p', 'lead', 'Win two of three rounds by out-scoring your opponent across three rows. Choose your house:'),
      choices
    );
  }

  function leaderStep() {
    const f = setup.faction, deck = C.DECKS[f];
    const head = h('div', 'step-head');
    head.append(h('span', 'step-crest', deck.crest), h('h2', '', deck.name));
    const list = h('div', 'lchoices');
    C.leaderFor(f).forEach((l) => {
      const c = h('button', 'lchoice' + (setup.leader === l.id ? ' on' : ''));
      c.type = 'button';
      c.setAttribute('role', 'radio');
      c.setAttribute('aria-checked', String(setup.leader === l.id));
      c.append(h('span', 'licon', l.icon));
      const t = h('span', 'ltext');
      t.append(h('span', 'lname', l.name), h('span', 'ldesc', l.text));
      c.append(t);
      c.addEventListener('click', () => {
        setup.leader = l.id;
        list.querySelectorAll('.lchoice').forEach((x) => {
          const on = x === c; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on));
        });
      });
      list.append(c);
    });
    list.setAttribute('role', 'radiogroup');

    const custom = customDecks[f];
    const info = h('div', 'deckline');
    if (custom) {
      const v = C.validateDeck(f, custom).stats;
      info.append(h('span', 'deck-tag', '★ custom deck'), h('span', '', `${v.cards} cards · ${v.units} units · ${v.specials} specials`));
      const premade = btn('Use premade', 'ghost small', () => { delete customDecks[f]; saveDecks(); leaderStep(); });
      info.append(premade);
    } else {
      const base = C.validateDeck(f, C.defaultDeckCounts(f)).stats;
      info.append(h('span', '', `Premade deck · ${base.cards} cards · ${base.units} units · ${base.specials} specials`));
    }

    const actions = h('div', 'actions');
    actions.append(
      btn('← Back', 'ghost', factionStep),
      btn('🛠 Edit deck', 'ghost', () => deckBuilder(f)),
      btn('⚔️ Play', 'primary', () => startGame(f, setup.leader))
    );
    overlayMode = 'setup';
    showOverlay(head, h('p', 'lead', 'Choose your leader. Once per game, instead of playing a card, you may use its ability.'), list, info,
      h('p', 'fine', 'Your opponent will be a random rival house with a random leader.'), actions);
  }

  // The opponent for a new game. Later passes can read difficulty / online settings here.
  function pickOpponent(myFaction) {
    const rivals = C.factionKeys().filter((f) => f !== myFaction);
    const faction = rivals[Math.floor(Math.random() * rivals.length)];
    const leaders = C.leaderFor(faction);
    const leader = leaders[Math.floor(Math.random() * leaders.length)].id;
    return { faction, leader, deck: null, name: 'Opponent' }; // deck: null = the premade deck
  }

  // ---------- deck builder ----------
  function deckBuilder(f) {
    const coll = C.collection(f);
    const base = customDecks[f] || C.defaultDeckCounts(f);
    const draft = {};
    Object.keys(coll).forEach((id) => { draft[id] = Math.min(base[id] || 0, coll[id]); });
    const countsOut = () => {
      const o = {}; Object.keys(draft).forEach((id) => { if (draft[id] > 0) o[id] = draft[id]; });
      return o;
    };

    const groups = [
      ['Heroes', (d) => d.kind === 'unit' && d.hero && d.faction !== 'neutral'],
      ['Units', (d) => d.kind === 'unit' && !d.hero && d.faction !== 'neutral'],
      ['Specials', (d) => d.kind !== 'unit'],
      ['Neutral', (d) => d.kind === 'unit' && d.faction === 'neutral'],
    ];
    const rowOrder = { melee: 0, ranged: 1, siege: 2 };
    const sortDefs = (a, b) =>
      a.kind === 'unit' && b.kind === 'unit'
        ? rowOrder[a.row] - rowOrder[b.row] || b.power - a.power || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name);

    const sum = h('div', 'sumbar');
    const errBox = h('div', 'errors');
    const grid = h('div', 'bgrid');
    const prev = h('div', 'bprev');
    const refs = {}; // id -> { tile, count, minus, plus }

    const showTile = (d) => {
      prev.replaceChildren();
      const wrap = h('div', 'cardwrap');
      wrap.append(cardEl({ uid: -1, id: d.id }, undefined, { still: true }));
      const t = h('div', 'txt');
      t.append(h('h3', '', d.name));
      C.describe(d).forEach((line) => t.append(h('p', '', line)));
      prev.append(wrap, t);
    };
    prev.append(h('p', 'hint', isTouch ? 'Tap a card to read it.' : 'Hover a card to read it.'));

    groups.forEach(([title, pick]) => {
      const defs = Object.keys(coll).map((id) => C.get(id)).filter(pick).sort(sortDefs);
      if (!defs.length) return;
      grid.append(h('h3', 'bgroup', title));
      const wrap = h('div', 'btiles');
      defs.forEach((d) => {
        const tile = h('div', 'tile');
        const face = cardEl({ uid: -1, id: d.id }, undefined, { still: true });
        face.addEventListener('mouseenter', () => { if (!isTouch) showTile(d); });
        face.addEventListener('click', () => showTile(d));
        const ctl2 = h('div', 'qty');
        const minus = btn('−', 'qbtn nosfx', () => bump(d.id, -1));
        const plus = btn('+', 'qbtn nosfx', () => bump(d.id, +1));
        minus.setAttribute('aria-label', `Remove one ${d.name}`);
        plus.setAttribute('aria-label', `Add one ${d.name}`);
        const count = h('span', 'qn');
        ctl2.append(minus, count, plus);
        tile.append(face, ctl2);
        wrap.append(tile);
        refs[d.id] = { tile, count, minus, plus };
      });
      grid.append(wrap);
    });

    const save = btn('Save deck', 'primary', () => {
      const counts = countsOut();
      if (!C.validateDeck(f, counts).ok) return;
      const def = C.defaultDeckCounts(f);
      const same = Object.keys(coll).every((id) => (counts[id] || 0) === (def[id] || 0));
      if (same) delete customDecks[f]; else customDecks[f] = counts;
      saveDecks();
      leaderStep();
    });
    const reset = btn('Reset to default', 'ghost', () => {
      Object.keys(draft).forEach((id) => { draft[id] = C.defaultDeckCounts(f)[id] || 0; });
      refresh();
    });
    const cancel = btn('Cancel', 'ghost', leaderStep);

    function bump(id, delta) {
      const n = draft[id] + delta;
      if (n < 0 || n > coll[id]) { sfxNow('error'); return; }
      draft[id] = n;
      sfxNow('click');
      refresh();
    }

    function refresh() {
      const v = C.validateDeck(f, countsOut());
      const R = C.DECK_RULES;
      sum.replaceChildren(
        chip('Units', `${v.stats.units}`, `/ ${R.minUnits}+`, v.stats.units < R.minUnits),
        chip('Specials', `${v.stats.specials}`, `/ ${R.maxSpecials}`, v.stats.specials > R.maxSpecials),
        chip('Power', `${v.stats.totalPower}`, '', false),
        chip('Heroes', `${v.stats.heroes}`, '', false),
        chip('Cards', `${v.stats.cards}`, '', false)
      );
      errBox.replaceChildren(...v.errors.map((m) => h('div', 'err', m)));
      errBox.hidden = v.ok;
      save.disabled = !v.ok;
      Object.keys(refs).forEach((id) => {
        const r = refs[id];
        r.count.textContent = `${draft[id]}/${coll[id]}`;
        r.minus.disabled = draft[id] <= 0;
        r.plus.disabled = draft[id] >= coll[id];
        r.tile.classList.toggle('in', draft[id] > 0);
      });
    }
    function chip(label, val, of, bad) {
      const c = h('div', 'chip' + (bad ? ' bad' : ''));
      c.append(h('span', 'cl', label), h('b', '', val), h('span', 'co', of));
      return c;
    }

    const head = h('div', 'step-head');
    head.append(h('span', 'step-crest', C.DECKS[f].crest), h('h2', '', `${C.DECKS[f].name} — deck`));
    const body = h('div', 'bbody');
    body.append(grid, prev);
    const foot = h('div', 'actions');
    foot.append(cancel, reset, save);

    overlayMode = 'builder';
    const bhead = h('div', 'bhead');
    bhead.append(head, sum);
    const modal = showOverlay(bhead, errBox, body, foot);
    modal.classList.add('builder');
    refresh();
  }

  function medicPicker() {
    const forced = state.pending && state.pending.source === 'leader'; // a leader's revival cannot be declined
    const picker = h('div', 'picker');
    E.revivable(state, ME).forEach((card) => {
      const el = cardEl(card);
      el.addEventListener('click', () => resolveMedic(card.uid));
      picker.append(el);
    });
    const nodes = [h('h1', '', 'MEDIC'),
      h('p', '', forced ? 'Pick a unit to call back from your graveyard.' : 'Pick a unit to bring back from your graveyard.'), picker];
    if (!forced) nodes.push(btn('Revive nothing', 'ghost', () => resolveMedic(null)));
    overlayMode = 'medic';
    showOverlay(...nodes);
  }

  function roundOverlay() {
    const lr = state.lastRound;
    const over = state.phase === 'gameOver';
    let title;
    if (over) title = state.winner === ME ? 'VICTORY' : state.winner === OPP ? 'DEFEAT' : 'DRAW';
    else title = lr.winner === ME ? 'ROUND WON' : lr.winner === OPP ? 'ROUND LOST' : 'ROUND DRAWN';
    const go = btn(over ? 'Play again' : 'Next round', 'primary', () => {
      clearTimeout(nextTimer);
      if (over) return leaderStep();
      hideOverlay();
      const before = snap(state);
      ctl.nextRound();
      commit(before);
    });
    const score = h('div', 'big');
    score.innerHTML = `You <b>${lr.totals[ME]}</b> &nbsp;—&nbsp; <b>${lr.totals[OPP]}</b> Opponent`;
    const acts = h('div', 'actions');
    acts.append(go);
    if (over) acts.append(btn('Change house', 'ghost', () => { clearTimeout(nextTimer); factionStep(); }));
    const parts = [h('h1', '', title), h('p', '', `Round ${lr.round}`), score, acts];
    if (auto && !over) parts.splice(3, 0, h('p', '', 'Auto-play continues in a moment…'));
    overlayMode = 'round';
    showOverlay(...parts);
    clearTimeout(nextTimer);
    if (auto && !over) nextTimer = setTimeout(() => go.click(), 3000);
  }

  // ====================================================================
  // Controller: the only place that changes `state`.
  // A remote (online) controller would send the action over a socket instead and call
  // `onRemoteState(view)` when the server answers; see README "Extension points".
  // ====================================================================
  const ctl = {
    act: (action) => E.act(state, action),
    medic: (uid) => E.resolveMedic(state, uid),
    nextRound: () => E.nextRound(state),
  };

  // Called after any change to `state`: make noise, redraw, decide what happens next.
  function commit(before, opts = {}) {
    const after = snap(state);
    const s = soundEvents(before, after, {
      lastRound: state.lastRound, winner: state.winner,
      turnCue: !!opts.turnCue && !auto && !state.pending,
    });
    sfxPlay(s.events);
    render();
    afterChange();
  }

  // ====================================================================
  // Flow
  // ====================================================================
  // `rival` ({faction, leader, deck, name}) overrides pickOpponent(): used by tests and later by
  // difficulty / online setup.
  function startGame(faction, leader, rival) {
    const opp = rival || pickOpponent(faction);
    setup.faction = faction; setup.leader = leader;
    saved.faction = faction; saved.leaders[faction] = leader; saveSetup();
    const q = new URLSearchParams(window.location.search);
    const seed = q.get('seed') != null && q.get('seed') !== '' ? Number(q.get('seed')) : undefined;
    state = E.newGame({
      factions: [faction, opp.faction],
      decks: [customDecks[faction] || null, opp.deck],
      leaders: [leader, opp.leader],
      names: ['You', opp.name],
      seed,
    });
    targeting = null; armed = null;
    clearTimeout(autoTimer); clearTimeout(nextTimer); clearTimeout(flashTimer);
    $('#status').classList.remove('flash');
    sfxCancel(); resetAmbient();
    seen = new Set(); lastScores = {};
    Object.keys(lastTotals).forEach((k) => delete lastTotals[k]);
    clearPreview();
    hideOverlay();
    render();
    for (let i = 0; i < Math.min(6, state.players[ME].hand.length); i++) sfx('deal', 120 + i * 80);
    afterChange();
  }

  function fail(err) {
    sfxNow('error');
    flash(err && err.message ? err.message : 'That is not allowed.');
  }

  function onHandClick(card) {
    const d = C.get(card.id);
    if (!myTurn()) return;
    if (isTouch && armed !== card.uid) { // first tap: just look at it
      armed = card.uid;
      targeting = null;
      showPreview(d);
      render();
      return;
    }
    armed = null;
    if (d.kind === 'horn') {
      if (targeting && targeting.uid === card.uid) targeting = null;
      else {
        const rows = E.ROWS.filter((r) => !state.players[ME].horn[r]);
        targeting = { kind: 'horn', uid: card.uid, rows, sides: [ME], prompt: 'Choose a row for the horn' };
      }
      render();
    } else {
      play(card.uid);
    }
  }

  function humanAct(action) {
    const before = snap(state);
    try { ctl.act(action); } catch (e) { return fail(e); }
    targeting = null; armed = null;
    if (isTouch) clearPreview();
    commit(before);
  }

  const play = (uid, row) => humanAct({ type: 'play', card: uid, row });

  function chooseRow(row) {
    if (!targeting) return;
    if (targeting.kind === 'horn') play(targeting.uid, row);
    else humanAct({ type: 'leader', row });
  }

  // ---------- leader button ----------
  const LEADER_PROMPT = {
    horn: (l) => `Choose a row for ${l.name.split(' ')[0]}'s War Horn`,
    weather: (l) => `Choose a row for ${l.name}'s bad weather`,
    scorchRow: (l) => `Choose an enemy row for ${l.name} to strike`,
    breakHorn: () => 'Choose an enemy row to break a War Horn',
  };
  const LEADER_SIDES = { horn: [ME], weather: [ME, OPP], scorchRow: [OPP], breakHorn: [OPP] };

  function onLeaderClick() {
    if (!state) return;
    if (isTouch && armed !== 'leader') { // first tap: read it
      armed = 'leader'; targeting = null;
      showLeaderPreview(ME);
      render();
      return;
    }
    armed = null;
    const info = leaderInfo(ME);
    if (!leaderUsable(info)) {
      sfxNow('error');
      showLeaderPreview(ME);
      flash(info.reason || 'Your leader cannot do that now.');
      render();
      return;
    }
    if (targeting && targeting.kind === 'leader') { targeting = null; render(); return; }
    if (info.acts.length === 1) return humanAct(info.acts[0]);
    const eff = info.ldef.effect;
    targeting = {
      kind: 'leader', rows: info.acts.map((a) => a.row), sides: LEADER_SIDES[eff] || [ME],
      prompt: (LEADER_PROMPT[eff] || ((l) => `Choose a row for ${l.name}`))(info.ldef),
    };
    showLeaderPreview(ME);
    render();
  }

  function resolveMedic(uid) {
    hideOverlay();
    const before = snap(state);
    try { ctl.medic(uid); } catch (e) { fail(e); return medicPicker(); }
    commit(before);
  }

  // Decide what happens next: overlay, AI move, or wait for the human.
  function afterChange() {
    if (state.phase !== 'playing') return setTimeout(roundOverlay, 600);
    if (auto && state.turn === ME) return scheduleAuto(); // also covers a pending medic choice
    if (state.pending && state.pending.player === ME) return medicPicker();
    if (state.turn === OPP) setTimeout(aiStep, AI_DELAY);
  }

  // An AI move that threw must never freeze the game: log it and fall back to the safest legal move.
  function recover(p, err) {
    if (typeof console !== 'undefined') console.warn('AI move failed:', err);
    state.log.push('⚠ The computer stumbled and played the safe move.');
    try {
      if (state.pending && state.pending.player === p) {
        const pick = E.revivable(state, p)[0];
        E.resolveMedic(state, pick ? pick.uid : null);
      } else E.act(state, { type: 'pass' });
    } catch (e2) {
      try { E.resolveMedic(state, E.revivable(state, p)[0].uid); } catch (e3) { state.log.push('⚠ Could not recover the move.'); }
    }
  }

  function aiStep() {
    if (state.phase !== 'playing' || state.turn !== OPP) return;
    const before = snap(state);
    try { Ai.takeTurn(state, OPP); } catch (e) { recover(OPP, e); }
    commit(before, { turnCue: true });
  }

  // Auto-play: work out the move first and show why, then play it after a short pause.
  function scheduleAuto() {
    clearTimeout(autoTimer);
    let decision;
    try { decision = Ai.decide(state, ME); } catch (e) {
      decision = { kind: 'action', action: { type: 'pass' }, card: null, reason: 'Auto-play hit a snag, so it passes.' };
      if (state.pending && state.pending.player === ME) decision = { kind: 'medic', uid: (E.revivable(state, ME)[0] || {}).uid ?? null, card: null, reason: 'Auto-play hit a snag and revives anything.' };
    }
    showDecision(decision);
    autoTimer = setTimeout(() => {
      if (!auto || state.phase !== 'playing' || state.turn !== ME) return;
      const before = snap(state);
      try { Ai.apply(state, ME, decision); state.log.push('🤖 ' + decision.reason); } catch (e) { recover(ME, e); }
      commit(before, { turnCue: false });
    }, AUTO_DELAY);
  }

  function showDecision(d) {
    let node = null;
    if (d.card) node = cardEl({ uid: -1, id: d.card.id }, undefined, { still: true });
    else if (d.action && d.action.type === 'leader') node = leaderEl(C.leader(state.players[ME].leader.id), '');
    previewBox(node, [d.reason || ''], '🤖 Auto-play');
  }

  function renderAuto() {
    const b = $('#auto-btn');
    b.textContent = `🤖 Auto: ${auto ? 'on' : 'off'}`;
    b.classList.toggle('on', auto);
    b.setAttribute('aria-pressed', String(auto));
  }

  $('#auto-btn').addEventListener('click', () => {
    auto = !auto;
    clearTimeout(autoTimer); clearTimeout(nextTimer);
    targeting = null; armed = null;
    renderAuto();
    if (!state) return; // still on the setup screens
    if (!auto) clearPreview();
    if (overlayMode === 'medic' && auto) hideOverlay(); // auto-play will pick the revive itself
    render();
    if (overlayMode === 'setup' || overlayMode === 'builder') return;
    if (state.phase !== 'playing') roundOverlay(); // refresh the countdown line
    else afterChange();
  });

  $('#pass-btn').addEventListener('click', () => {
    if (!myTurn()) return;
    humanAct({ type: 'pass' });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (overlayMode === 'builder') return leaderStep();
    if (targeting) { targeting = null; armed = null; if (state) render(); }
  });

  // A small, stable handle for tests and for later passes (hint button, difficulty, online).
  window.WyrdUI = {
    getState: () => state,
    startGame, pickOpponent,
    _render: () => render(),
    setAuto: (v) => { if (!!v !== auto) $('#auto-btn').click(); },
  };

  loadChoices();
  initSoundControls();
  clearPreview();
  factionStep();
})();
