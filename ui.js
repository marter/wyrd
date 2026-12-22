// Browser UI. `ME` is the human's seat (0 against the computer, 0 or 1 online), `OPP` the other one.
//
// Layout of this file (so later passes know where to plug in):
//   storage ........ remembered faction / leader / level / name / custom decks (localStorage, optional)
//   sound .......... sfx(), soundEvents() (state diff -> sounds), weather ambience
//   cards & preview  cardEl() uses Art.svg, showPreview(), leader previews
//   rendering ...... board, hand, panels (with the leader button), log
//   setup flow ..... faction -> leader (+ difficulty / online buttons) -> play / deck builder; pickOpponent()
//   hints .......... requestHint(): Ai.decide at 'hard', shown but never played unless asked
//   controllers .... `ctl` is LocalController (engine + AI) or RemoteController (Net client);
//                    only controllers change `state`, then commit(before) does sound / render / what next
//   flow ........... aiStep(), auto-play, round overlays (local and online)
//   online ......... lobby screens, Net event handlers, banners, emotes, resume
//   tutorial ....... TutorialController (staged lessons from tutorial.js), coach panel, rules cheat-sheet
(function () {
  const E = Engine, C = Cards;
  let ME = 0, OPP = 1;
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
  let overlayMode = null; // 'setup' | 'builder' | 'collection' | 'medic' | 'round' | 'lobby' | null
  let collectionBack = null; // where the Collection screen returns to (leaderStep, or the victory overlay)
  let ambientNow;         // last weather ambience requested from Sound
  let hint = null;        // { d: decision } while a hint is highlighted
  let hintInPreview = false; // the preview panel currently shows the hint
  let rivalLevel = 'normal'; // difficulty of the computer in the running game
  let ctl = null;         // the active controller (LocalController, RemoteController or TutorialController)
  let tut = null;         // the running tutorial (see the Tutorial section), or null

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
  const KEY_SETUP = 'wyrd.setup';  // { faction, level, leaders: { factionKey: leaderId } }
  const KEY_DECKS = 'wyrd.decks';  // { factionKey: { cardId: count } }
  const KEY_OWNED = 'wyrd.owned';  // { cardId: copies } of the unlockable cards won so far
  const KEY_NAME = 'wyrd.name';    // the name shown to an online opponent
  const KEY_TUT = 'wyrd.tutorialDone'; // the tutorial was finished (or exited at its end screen)

  const LEVELS = (window.Ai && window.Ai.LEVELS) || ['easy', 'normal', 'hard'];
  const LEVEL_INFO = {
    easy: 'Plays fast and forgiving: throws its strongest card, passes early, never uses its leader.',
    normal: 'The classic opponent: cheapest winning card, saves heroes, uses its leader when it pays.',
    hard: 'Plans ahead: reads the board, gives up rounds on purpose and holds its best cards for later.',
  };
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

  // mode: 'local' (vs computer) or 'online'; joinCode comes from a ?room=CODE link.
  const setup = { faction: null, leader: null, mode: 'local', joinCode: null };
  let saved = { faction: null, level: 'normal', leaders: {} };
  let customDecks = {};
  let owned = {};        // unlockable cards found by winning (Cards.UNLOCKS)
  let gameReward;        // the card the current local game's win earned: undefined = not decided yet, null = none left

  function loadChoices() {
    const s = store.get(KEY_SETUP, null);
    if (s && typeof s === 'object') {
      if (C.DECKS[s.faction]) saved.faction = s.faction;
      if (LEVELS.includes(s.level)) saved.level = s.level;
      if (s.leaders && typeof s.leaders === 'object') {
        for (const [f, id] of Object.entries(s.leaders)) {
          if (C.DECKS[f] && C.DECKS[f].leaders.includes(id)) saved.leaders[f] = id;
        }
      }
    }
    owned = C.sanitizeOwned(store.get(KEY_OWNED, null));
    const d = store.get(KEY_DECKS, null);
    if (d && typeof d === 'object') {
      for (const [f, counts] of Object.entries(d)) {
        if (C.DECKS[f] && C.validateDeck(f, counts, owned).ok) customDecks[f] = counts; // ignore anything stale or corrupt
      }
    }
  }
  const saveSetup = () => store.set(KEY_SETUP, saved);
  const saveDecks = () => store.set(KEY_DECKS, customDecks);
  const saveOwned = () => store.set(KEY_OWNED, owned);
  const foundCount = (f) => Object.keys(C.UNLOCKS[f] || {}).filter((id) => owned[id] > 0).length;
  // The name an online opponent sees. First visit: a made-up one ("Amber Fox"), so two new players are never both "Player".
  const NAME_ADJ = ['Amber', 'Ashen', 'Bold', 'Cinder', 'Dusk', 'Ember', 'Frost', 'Gilded', 'Hollow', 'Iron', 'Jade', 'Moss', 'Night', 'Oak', 'Quick', 'Raven', 'Silver', 'Storm', 'Thorn', 'Wild'];
  const NAME_NOUN = ['Badger', 'Crow', 'Drake', 'Elk', 'Fox', 'Hare', 'Heron', 'Lynx', 'Marten', 'Newt', 'Otter', 'Owl', 'Pike', 'Stag', 'Toad', 'Viper', 'Wolf', 'Wren'];
  let madeUpName = null;
  const randomName = () => madeUpName || (madeUpName = `${NAME_ADJ[Math.floor(Math.random() * NAME_ADJ.length)]} ${NAME_NOUN[Math.floor(Math.random() * NAME_NOUN.length)]}`);
  const cleanName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 20) : '');
  const playerName = () => {
    const n = cleanName(store.get(KEY_NAME, ''));
    if (n) return n;
    const made = randomName();
    store.set(KEY_NAME, made);
    return made;
  };
  const saveName = (v) => store.set(KEY_NAME, cleanName(v) || randomName());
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
    if (!S || !btn || !vol) { const box = $('#sound'); if (box) box.hidden = true; return; } // the ? button stays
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
    if (card.id) el.dataset.cid = card.id;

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
      // a hint panel that a hover replaced comes back when the pointer leaves the card
      el.addEventListener('mouseleave', () => { if (hint && !hintInPreview && state && !state.pending && hintAllowed()) showHintPanel(); });
    }
    return el;
  }

  function previewBox(cardNode, lines, title) {
    const box = $('#preview');
    hintInPreview = false;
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
    hintInPreview = false;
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
      else if (tut && !tutLeaderOk()) info.reason = tut.run.check({ type: 'leader' }, state).msg;
      else if (state.phase !== 'playing' || state.turn !== ME || state.pending) info.reason = 'Wait for your turn.';
    }
    return info;
  }
  const leaderUsable = (info) => !info.used && info.acts.length > 0 && !info.reason;

  function seenStrip(small) {
    const lead = state.players[ME].leader;
    if (!lead.seen || !lead.seen.length) return null;
    const oh = state.players[OPP].hand;
    const oppHand = Array.isArray(oh) && !(oh[0] && oh[0].hidden) ? new Set(oh.map((c) => c.uid)) : null; // redacted (online) view: can't tell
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
    return !!state && !auto && state.phase === 'playing' && state.turn === ME && !state.pending && !inflight;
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
    const away = online && oppInfo && oppInfo.present && !oppInfo.connected;
    const s =
      auto && state.turn === ME ? 'Auto-play is on…' :
      p && p.player === ME ? 'Choose a unit to revive…' :
      inflight ? 'Sending…' :
      state.turn === ME ? (targeting ? targeting.prompt : 'Your turn') :
      online ? (away ? 'Waiting for your opponent to reconnect…' : p ? 'Opponent is choosing a unit to revive…' : "Opponent's turn…") :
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
    const pb = $('#pass-btn');
    pb.disabled = !canAct;
    pb.classList.toggle('hinted', !!(hint && canAct && hint.d.action && hint.d.action.type === 'pass'));
    $('#hand').classList.toggle('waiting', !canAct);
    renderAuto();
    renderHintBtn();
    if (!$('#status').classList.contains('flash')) $('#status').textContent = statusText();
    updateAmbient();
    if (tut) tutAfterRender();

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
    el.dataset.side = side === ME ? 'me' : 'opp'; el.dataset.row = row;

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
    if (hintRow(side, row)) el.classList.add('hint-row');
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
      if (hintCard() === card.uid) el.classList.add('hinted');
      el.addEventListener('click', () => onHandClick(card));
      hand.append(el);
    });
    const hc = hand.querySelector('.hinted'); // keep the suggested card in view on a crowded phone hand
    if (hc) {
      const a = hc.getBoundingClientRect(), b = hand.getBoundingClientRect();
      hand.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2);
    }
  }

  function leaderButton(side) {
    const info = leaderInfo(side);
    const { ldef } = info;
    const usable = side === ME && leaderUsable(info);
    const el = h(side === ME ? 'button' : 'div', 'leader' + (info.used ? ' used' : '') + (usable ? ' ready' : '') +
      (targeting && targeting.kind === 'leader' && side === ME ? ' active' : '') + (side === ME && !usable && !info.used ? ' idle' : '') +
      (side === ME && hintLeader() ? ' hinted' : ''));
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
    const title = h('h2');
    title.append(h('span', 'nm', pl.name));
    if (!online && side === OPP) title.append(h('span', 'lvl', '\u00a0· ' + cap(rivalLevel)));
    if (online && side === ME) title.append(h('span', 'tag', 'you'));
    // Wide layout: state tags sit between the gems and the score. Narrow layout: next to the name.
    const marks = [];
    if (pl.passed) marks.push(['tag', 'passed']);
    if (online && side === OPP && oppInfo && oppInfo.present && !oppInfo.connected) marks.push(['tag away', 'away']);
    marks.forEach(([cls, txt]) => title.append(h('span', cls + ' t-title', txt)));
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
    const mid = h('div', 'midtags');
    marks.forEach(([cls, txt]) => mid.append(h('span', cls + ' t-stats', txt)));
    stats.append(gems, mid, score);

    el.replaceChildren(head, stats, leaderButton(side));
    if (bubbles[side]) el.append(bubbles[side].node);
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
    roundRefs = null;
    ov.replaceChildren(modal);
    ov.hidden = false;
    if (tut) tutAfterRender();
    return modal;
  }
  const hideOverlay = () => { overlayMode = null; roundRefs = null; const ov = $('#overlay'); ov.hidden = true; ov.replaceChildren(); };

  function btn(label, cls, onClick) {
    const b = h('button', cls || '', label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  // A quiet "Source on GitHub" link for the first screen (never shown on the board). Inline SVG mark, no external assets.
  const REPO_URL = 'https://github.com/marter/wyrd';
  function repoLink() {
    const a = h('a', 'repo-link');
    a.href = REPO_URL; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', 'Source on GitHub (opens in a new tab)');
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('d', 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z');
    svg.append(path);
    a.append(svg, h('span', '', 'Source on GitHub'));
    return a;
  }

  // ---------- setup flow: faction -> leader -> play / edit deck ----------
  function customDeckTag(f) {
    return customDecks[f] ? h('span', 'deck-tag', '★ custom deck') : null;
  }

  function factionStep() {
    sfxCancel(); resetAmbient();
    const isOnline = setup.mode === 'online';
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
    const nodes = [h('h1', '', 'WYRD')];
    const note = takeNotice();
    if (note) nodes.push(h('p', 'notice', note));
    if (isOnline && setup.joinCode) nodes.push(h('p', 'notice good', `You are invited to room ${setup.joinCode}. Choose your house to join it.`));
    const hasTut = !!window.Tutorial; // tutorial.js is optional: without it the buttons simply are not shown
    const tutDone = !!store.get(KEY_TUT, false);
    if (hasTut && !isOnline && !tutDone) {
      // first visit: a friendly, optional nudge to the tutorial
      const box = h('div', 'howto new');
      const txt = h('div', 'howto-txt');
      txt.append(h('b', '', 'New here?'), h('span', '', 'Learn the game in about 3 minutes.'));
      box.append(h('span', 'howto-ico', '📖'), txt, btn('How to play', 'primary howto-btn', () => startTutorial(0)));
      nodes.push(box);
    }
    nodes.push(
      h('p', 'lead', isOnline
        ? '🌐 Play a friend online. Choose your house:'
        : 'Win two of three rounds by out-scoring your opponent across three rows. Choose your house:'),
      choices);
    if (canOnline()) {
      const alt = h('div', 'altmode');
      alt.append(h('span', 'or', 'or'));
      alt.append(isOnline
        ? btn('⚔️ Play the computer instead', 'ghost small', () => { setup.mode = 'local'; setup.joinCode = null; factionStep(); })
        : btn('🌐 Play online', 'ghost', () => { setup.mode = 'online'; factionStep(); }));
      if (!isOnline) alt.append(h('span', 'fine', 'Duel a friend: share a 4-letter room code.'));
      nodes.push(alt);
    }
    if (hasTut) {
      const helpRow = h('div', 'helprow');
      if (!isOnline && tutDone) helpRow.append(btn('📖 How to play', 'ghost small', () => startTutorial(0)));
      helpRow.append(btn('📜 Rules', 'ghost small', () => openRules()));
      helpRow.append(repoLink());
      nodes.push(helpRow);
    } else {
      const helpRow = h('div', 'helprow');
      helpRow.append(repoLink());
      nodes.push(helpRow);
    }
    overlayMode = 'setup';
    showOverlay(...nodes);
  }

  function leaderStep() {
    const f = setup.faction, deck = C.DECKS[f];
    const isOnline = setup.mode === 'online';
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
      const v = C.validateDeck(f, custom, owned).stats;
      info.append(h('span', 'deck-tag', '★ custom deck'), h('span', '', `${v.cards} cards · ${v.units} units · ${v.specials} specials`));
      const premade = btn('Use premade', 'ghost small', () => { delete customDecks[f]; saveDecks(); leaderStep(); });
      info.append(premade);
    } else {
      const base = C.validateDeck(f, C.defaultDeckCounts(f)).stats;
      info.append(h('span', '', `Premade deck · ${base.cards} cards · ${base.units} units · ${base.specials} specials`));
    }
    info.append(h('span', 'found', `🎁 ${foundCount(f)}/${Object.keys(C.UNLOCKS[f]).length} new cards found`));

    const middle = [];
    const note = takeNotice();
    if (note) middle.push(h('p', 'notice', note));
    let nameInput = null;
    if (isOnline) {
      nameInput = h('input', 'nameinput');
      nameInput.type = 'text'; nameInput.maxLength = 20; nameInput.value = playerName();
      nameInput.autocomplete = 'nickname'; nameInput.spellcheck = false;
      nameInput.setAttribute('aria-label', 'Your name');
      nameInput.addEventListener('change', () => saveName(nameInput.value));
      const row = h('label', 'namerow');
      row.append(h('span', 'cl', 'Your name'), nameInput);
      middle.push(row);
    } else {
      const seg = h('div', 'seg');
      seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Opponent difficulty');
      const desc = h('p', 'leveldesc', LEVEL_INFO[saved.level]);
      LEVELS.forEach((lv) => {
        const b = btn(cap(lv), 'segbtn' + (saved.level === lv ? ' on' : ''));
        b.dataset.level = lv;
        b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(saved.level === lv));
        b.addEventListener('click', () => {
          saved.level = lv; saveSetup();
          seg.querySelectorAll('.segbtn').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
          desc.textContent = LEVEL_INFO[lv];
        });
        seg.append(b);
      });
      const row = h('div', 'levelrow');
      row.append(h('span', 'cl', 'Opponent'), seg);
      middle.push(row, desc);
    }

    const actions = h('div', 'actions');
    actions.append(btn('← Back', 'ghost', factionStep), btn('🛠 Edit deck', 'ghost', () => deckBuilder(f)),
      btn('📚 Collection', 'ghost', () => collectionScreen(f, leaderStep)));
    if (!isOnline) {
      actions.append(btn('⚔️ Play', 'primary', () => startGame(f, setup.leader)));
    } else {
      const go = (kind, code) => { saveName(nameInput.value); beginOnline(kind, code); };
      if (setup.joinCode) {
        actions.append(btn(`Join room ${setup.joinCode}`, 'primary', () => go('join', setup.joinCode)),
          btn('Create a room instead', 'ghost', () => { setup.joinCode = null; go('create'); }));
      } else {
        actions.append(btn('Create room', 'primary', () => go('create')),
          btn('Join with code', 'ghost', () => { saveName(nameInput.value); joinScreen(); }));
      }
    }
    overlayMode = 'setup';
    showOverlay(head, ...(note ? [middle.shift()] : []),
      h('p', 'lead', 'Choose your leader. Once per game, instead of playing a card, you may use its ability.'),
      list, info, ...middle,
      h('p', 'fine', isOnline ? 'Your friend picks their own house and leader. The first player is chosen at random.' : 'Your opponent will be a random rival house with a random leader.'),
      actions);
  }

  // The opponent for a new game: the single place that picks faction, leader and difficulty.
  function pickOpponent(myFaction) {
    const rivals = C.factionKeys().filter((f) => f !== myFaction);
    const faction = rivals[Math.floor(Math.random() * rivals.length)];
    const leaders = C.leaderFor(faction);
    const leader = leaders[Math.floor(Math.random() * leaders.length)].id;
    return { faction, leader, deck: null, name: 'Opponent', level: saved.level }; // deck: null = the premade deck
  }

  // ---------- deck builder ----------
  function deckBuilder(f) {
    const coll = C.collection(f, owned);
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
        if (d.rarity) { tile.classList.add('won'); tile.title = `${cap(d.rarity)} card you won`; }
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
      if (!C.validateDeck(f, counts, owned).ok) return;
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
      const v = C.validateDeck(f, countsOut(), owned);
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
    const lockedLeft = Object.keys(C.UNLOCKS[f]).filter((id) => !(owned[id] > 0)).length;
    grid.prepend(h('p', 'found-note', lockedLeft
      ? `🎁 ${lockedLeft} more card${lockedLeft === 1 ? '' : 's'} to find: win games with ${C.DECKS[f].name}. Harder opponents drop rarer cards.`
      : '🎁 You have found every card for this house.'));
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

  // ---------- collection: the cards of one house that can be won, owned or still hidden ----------
  // `back` is where Back / Esc return to; `fresh` is a card id to highlight (the one just won).
  function collectionScreen(f, back, fresh) {
    const pool = C.UNLOCKS[f];
    const ids = Object.keys(pool);
    const found = ids.filter((id) => owned[id] > 0).length;
    const copies = ids.reduce((a, id) => a + Math.min(owned[id] || 0, pool[id].max), 0);
    const totalCopies = ids.reduce((a, id) => a + pool[id].max, 0);
    const HOW = `Win games with ${C.DECKS[f].name} to find them. Harder opponents drop rarer cards.`;

    const prev = h('div', 'bprev');
    const hint = () => prev.replaceChildren(h('p', 'hint', isTouch ? 'Tap a card to read it.' : 'Hover a card to read it.'));
    hint();
    const showOwned = (d) => {
      prev.replaceChildren();
      const wrap = h('div', 'cardwrap');
      wrap.append(cardEl({ uid: -1, id: d.id }, undefined, { still: true }));
      const t = h('div', 'txt');
      t.append(h('h3', '', d.name), h('p', 'rar ' + d.rarity, `${cap(d.rarity)} · ${Math.min(owned[d.id], pool[d.id].max)} of ${pool[d.id].max} copies`));
      C.describe(d).forEach((line) => t.append(h('p', '', line)));
      prev.append(wrap, t);
    };
    const showLocked = (rarity) => {
      prev.replaceChildren(h('div', 'lockbig ' + rarity, '?'),
        h('h3', '', `Locked ${rarity} card`), h('p', '', HOW.replace('find them', 'find it')));
    };

    const grid = h('div', 'bgrid');
    ['common', 'rare', 'legendary'].forEach((rarity) => {
      const inRarity = ids.filter((id) => pool[id].rarity === rarity);
      if (!inRarity.length) return;
      const got = inRarity.filter((id) => owned[id] > 0).length;
      grid.append(h('h3', 'bgroup rar ' + rarity, `${cap(rarity)} · ${got}/${inRarity.length}`));
      const wrap = h('div', 'btiles');
      inRarity.sort((a, b) => C.get(a).name.localeCompare(C.get(b).name)).forEach((id) => {
        const tile = h('div', 'tile in');
        if (owned[id] > 0) {
          const d = C.get(id);
          tile.classList.add('won');
          if (id === fresh) tile.classList.add('fresh');
          const face = cardEl({ uid: -1, id }, undefined, { still: true });
          face.addEventListener('mouseenter', () => { if (!isTouch) showOwned(d); });
          face.addEventListener('click', () => showOwned(d));
          tile.append(face, h('span', 'qn', `${Math.min(owned[id], pool[id].max)}/${pool[id].max}`));
        } else {
          tile.classList.add('locked');
          const face = h('div', 'lock ' + rarity);
          face.tabIndex = 0;
          face.setAttribute('role', 'img');
          face.setAttribute('aria-label', `Locked ${rarity} card`);
          face.append(h('span', 'q', '?'), h('span', 'lr', rarity));
          face.addEventListener('mouseenter', () => { if (!isTouch) showLocked(rarity); });
          face.addEventListener('click', () => showLocked(rarity));
          tile.append(face, h('span', 'qn', `0/${pool[id].max}`));
        }
        wrap.append(tile);
      });
      grid.append(wrap);
    });

    const head = h('div', 'step-head');
    head.append(h('span', 'step-crest', C.DECKS[f].crest), h('h2', '', `${C.DECKS[f].name} — collection`));
    const sum = h('div', 'sumbar');
    const chip = (label, val, of) => { const c = h('div', 'chip'); c.append(h('span', 'cl', label), h('b', '', val), h('span', 'co', of)); return c; };
    sum.append(chip('Found', `${found}`, `/ ${ids.length}`), chip('Copies', `${copies}`, `/ ${totalCopies}`));
    const bhead = h('div', 'bhead');
    bhead.append(head, sum);
    const note = h('p', 'found-note', found === ids.length && copies === totalCopies
      ? '🎁 Collection complete: you have every copy of every card for this house.'
      : `🎁 ${HOW} You can add what you find from Edit deck.`);
    const body = h('div', 'bbody');
    body.append(grid, prev);
    const foot = h('div', 'actions');
    foot.append(btn('← Back', 'primary', back));

    collectionBack = back;
    overlayMode = 'collection';
    const modal = showOverlay(bhead, note, body, foot);
    modal.classList.add('builder', 'collection');
  }

  function medicPicker() {
    const forced = state.pending && state.pending.source === 'leader'; // a leader's revival cannot be declined
    const picker = h('div', 'picker');
    const els = {};
    E.revivable(state, ME).forEach((card) => {
      const el = cardEl(card);
      el.addEventListener('click', () => resolveMedic(card.uid));
      els[card.uid] = el;
      picker.append(el);
    });
    const decline = forced ? null : btn('Revive nothing', 'ghost', () => resolveMedic(null));
    const nodes = [h('h1', '', 'MEDIC'),
      h('p', '', forced ? 'Pick a unit to call back from your graveyard.' : 'Pick a unit to bring back from your graveyard.'), picker];

    // Hints work here too (the sidebar is behind the overlay): highlight the pick and offer to play it.
    const hintBox = h('div', 'medic-hint');
    let hintBtn = null;
    const paint = () => {
      Object.values(els).forEach((el) => el.classList.remove('hinted'));
      if (decline) decline.classList.remove('hinted');
      hintBox.replaceChildren();
      hintBox.hidden = !hint;
      if (hintBtn) hintBtn.textContent = hint ? '💡 Hide hint' : '💡 Hint';
      if (!hint) return;
      const d = hint.d;
      if (d.uid != null && els[d.uid]) els[d.uid].classList.add('hinted'); else if (decline) decline.classList.add('hinted');
      hintBox.append(h('p', '', d.reason || ''), btn('Play it', 'small primary', () => resolveMedic(d.uid == null ? null : d.uid)));
    };
    nodes.push(hintBox);
    const acts = h('div', 'actions');
    if (!online && !tut) {
      hintBtn = btn('💡 Hint', 'ghost', () => {
        if (hint) clearHint(); else computeHint();
        paint();
      });
      acts.append(hintBtn);
    }
    if (decline) acts.append(decline);
    if (acts.children.length) nodes.push(acts);
    overlayMode = 'medic';
    showOverlay(...nodes);
    paint();
  }

  // The spoils of a won game against the computer: decided and saved once per game, shown on the victory screen.
  function rewardBox() {
    if (gameReward === undefined) {
      gameReward = C.rollReward(setup.faction, owned, rivalLevel);
      if (gameReward) { owned[gameReward] = (owned[gameReward] || 0) + 1; saveOwned(); }
    }
    const box = h('div', 'reward');
    const seeAll = () => btn('📚 Collection', 'ghost small', () => { clearTimeout(nextTimer); collectionScreen(setup.faction, roundOverlay, gameReward); });
    if (!gameReward) {
      const t = h('div', 'txt');
      t.append(h('p', 'rtitle', '🎁 Collection complete'), h('p', 'fine', `You have found every card for ${C.DECKS[setup.faction].name}.`), seeAll());
      box.append(t);
      return box;
    }
    const d = C.get(gameReward), n = owned[gameReward], max = C.UNLOCKS[setup.faction][gameReward].max;
    const wrap = h('div', 'rcard');
    wrap.append(cardEl({ uid: -1, id: d.id }, undefined, { still: true }));
    const t = h('div', 'txt');
    t.append(h('p', 'rtitle', `🎁 New card · ${cap(d.rarity)}`), h('h3', '', d.name),
      h('p', 'fine', n > 1 ? `Copy ${n} of ${max}.` : 'Added to your collection.'),
      h('p', 'fine', 'Add it to your deck from Edit deck.'), seeAll());
    box.classList.add(d.rarity);
    box.append(wrap, t);
    return box;
  }

  // Local game: round / game result, with a countdown when auto-play is on.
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
      try { ctl.nextRound(); } catch (e) { fail(e); return roundOverlay(); }
      commit(before);
    });
    const score = h('div', 'big');
    score.append('You ', h('b', '', lr.totals[ME]), '  —  ', h('b', '', lr.totals[OPP]), ' Opponent');
    const acts = h('div', 'actions');
    acts.append(go);
    if (over) acts.append(btn('Change house', 'ghost', () => { clearTimeout(nextTimer); factionStep(); }));
    const parts = [h('h1', '', title), h('p', '', `Round ${lr.round}`), score, acts];
    if (over && state.winner === ME && ctl === LocalController && !tut) parts.splice(3, 0, rewardBox());
    if (tut) {
      const tip = lr.winner === ME ? 'Your opponent loses a life ◆.' : lr.winner === OPP ? 'You lose a life ◆.' : 'A tie: both players lose a life ◆.';
      parts.splice(3, 0, h('p', '', tip));
    }
    if (auto && !over) parts.splice(3, 0, h('p', '', 'Auto-play continues in a moment…'));
    overlayMode = 'round';
    showOverlay(...parts);
    clearTimeout(nextTimer);
    if (auto && !over) nextTimer = setTimeout(() => go.click(), 3000);
  }

  // ====================================================================
  // Controllers: the only code that changes `state`.
  //   LocalController   the engine plus the computer opponent; an action takes effect at once.
  //   RemoteController  actions are sent to the server and `state` is replaced by what it answers
  //                     (onRemoteState); `async` tells humanAct the change has not happened yet.
  // Both expose act / medic / nextRound and next() (what happens after a change).
  // ====================================================================
  const LocalController = {
    kind: 'local', async: false,
    act: (action) => E.act(state, action),
    medic: (uid) => E.resolveMedic(state, uid),
    nextRound: () => E.nextRound(state),
    next: () => afterChangeLocal(),
  };

  // Send something to the server; remember that we are waiting for its answer.
  function sendNet(fn) {
    if (!net || !fn(net)) throw new Error('Not connected to the game server.');
  }
  function setInflight() {
    inflight = true;
    clearTimeout(inflightTimer);
    inflightTimer = setTimeout(() => { inflight = false; if (state) render(); }, 5000);
  }
  function clearInflight() { inflight = false; clearTimeout(inflightTimer); }

  const RemoteController = {
    kind: 'remote', async: true,
    act(action) { sendNet((n) => n.action(action)); setInflight(); },
    medic(uid) { sendNet((n) => n.medic(uid)); setInflight(); },
    nextRound() { sendNet((n) => n.ready()); },
    rematch() { sendNet((n) => n.rematch()); },
    next: () => afterChangeRemote(),
  };

  // Called after any change to `state`: make noise, redraw, decide what happens next.
  function commit(before, opts = {}) {
    clearHint();
    if (before) {
      const after = snap(state);
      const s = soundEvents(before, after, {
        lastRound: state.lastRound, winner: state.winner,
        turnCue: !!opts.turnCue && !auto && !state.pending,
      });
      sfxPlay(s.events);
    }
    render();
    ctl.next();
  }

  // ====================================================================
  // Hints: Ai.decide at its strongest level, shown but never played unless asked.
  // ====================================================================
  const hintCard = () => (hint && hint.d.action && hint.d.action.type === 'play' ? hint.d.action.card : null);
  const hintLeader = () => !!(hint && hint.d.action && hint.d.action.type === 'leader' && myTurn());

  function hintRow(side, row) {
    if (!hint || !hint.d.action || !hint.d.action.row || !myTurn()) return false;
    const a = hint.d.action;
    if (a.row !== row) return false;
    if (a.type === 'play') { // only a War Horn lets you choose the row
      const c = state.players[ME].hand.find((x) => x.uid === a.card);
      return side === ME && !!c && C.get(c.id).kind === 'horn';
    }
    if (a.type === 'leader') return (LEADER_SIDES[C.leader(state.players[ME].leader.id).effect] || [ME]).includes(side);
    return false;
  }

  function hintAllowed() {
    if (online || (tut && tut.run.step.try !== 'hint') || !state || auto || overlayMode === 'setup' || overlayMode === 'builder' || overlayMode === 'collection') return false;
    if (state.phase !== 'playing') return false;
    if (state.pending) return state.pending.player === ME;
    return state.turn === ME && !inflight;
  }

  function decisionLabel(d) {
    if (d.kind === 'medic') return d.uid == null ? 'Revive nothing' : 'Revive ' + (d.card ? C.get(d.card.id).name : 'a unit');
    const a = d.action || {};
    if (a.type === 'pass') return 'Pass';
    if (a.type === 'leader') return 'Use your leader' + (a.row ? ` on ${a.row}` : '');
    const c = d.card ? C.get(d.card.id).name : 'a card';
    return `Play ${c}` + (a.row && d.card && C.get(d.card.id).kind === 'horn' ? ` on ${a.row}` : '');
  }

  function computeHint() {
    if (!hintAllowed()) return false;
    let d;
    try { d = Ai.decide(state, ME, { level: 'hard' }); } catch (e) { fail({ message: 'No hint available right now.' }); return false; }
    targeting = null; armed = null;
    hint = { d };
    return true;
  }

  function showHintPanel() {
    if (!hint) return;
    const d = hint.d;
    const play = btn('Play it', 'primary small', () => playHint());
    const dismiss = btn('Dismiss', 'ghost small', () => { clearHint(); render(); });
    const acts = h('div', 'hint-actions');
    if (!tut) acts.append(play); // the tutorial board is scripted: the hint only explains, it never plays
    acts.append(dismiss);
    const plain = d.kind === 'action' && d.action && d.action.type === 'play';
    showDecision(d, { title: plain ? '💡 Hint' : '💡 Hint: ' + decisionLabel(d), extra: [acts] });
    hintInPreview = true;
  }

  function playHint() {
    if (!hint) return;
    const d = hint.d;
    if (d.kind === 'medic') return resolveMedic(d.uid == null ? null : d.uid);
    if (!myTurn()) return;
    humanAct(d.action);
  }

  function clearHint() {
    if (!hint) return;
    hint = null;
    if (hintInPreview) { hintInPreview = false; clearPreview(); }
  }

  function toggleHint() {
    if (hint && hintInPreview) { clearHint(); return render(); }
    if (!hint && !computeHint()) return;
    if (state.pending) { medicPicker(); return render(); }
    showHintPanel();
    render();
  }

  function renderHintBtn() {
    const b = $('#hint-btn');
    const ok = hintAllowed();
    b.disabled = !ok;
    b.classList.toggle('on', !!hint && ok);
    b.setAttribute('aria-pressed', String(!!hint && ok));
    b.querySelector('.lbl').textContent = hint && ok ? 'Hide' : 'Hint';
    b.title = online ? 'Hints are off in online games' : 'Show the best move without playing it';
  }

  // ====================================================================
  // Flow (local game)
  // ====================================================================
  // Forget everything a previous game left on screen.
  function resetGameUi() {
    targeting = null; armed = null; hint = null; hintInPreview = false;
    clearTimeout(autoTimer); clearTimeout(nextTimer); clearTimeout(flashTimer); clearTimeout(roundShowTimer);
    clearInflight(); roundShowTimer = null;
    $('#status').classList.remove('flash');
    sfxCancel(); resetAmbient();
    seen = new Set(); lastScores = {};
    Object.keys(lastTotals).forEach((k) => delete lastTotals[k]);
    clearPreview();
    hideOverlay();
  }

  // `rival` ({faction, leader, deck, name, level}) overrides pickOpponent(): used by tests.
  function startGame(faction, leader, rival) {
    if (tut) tutTeardown();
    leaveOnlineUi();
    const opp = rival || pickOpponent(faction);
    rivalLevel = LEVELS.includes(opp.level) ? opp.level : 'normal';
    setup.faction = faction; setup.leader = leader;
    saved.faction = faction; saved.leaders[faction] = leader; saveSetup();
    const q = new URLSearchParams(window.location.search);
    const seed = q.get('seed') != null && q.get('seed') !== '' ? Number(q.get('seed')) : undefined;
    ME = 0; OPP = 1; ctl = LocalController;
    state = E.newGame({
      factions: [faction, opp.faction],
      decks: [customDecks[faction] || null, opp.deck],
      leaders: [leader, opp.leader],
      names: ['You', opp.name],
      seed,
    });
    gameReward = undefined;
    resetGameUi();
    render();
    for (let i = 0; i < Math.min(6, state.players[ME].hand.length); i++) sfx('deal', 120 + i * 80);
    afterChangeLocal();
  }

  function fail(err) {
    if (err && err.tutorial) return tutNudge(err.message);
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
    if (tut && !tut.run.allowsAny(state, (a) => a.type === 'play' && a.card === card.uid)) {
      return tutNudge(tut.run.check({ type: 'play', card: card.uid }, state).msg);
    }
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
    clearHint();
    const before = snap(state);
    try { ctl.act(action); } catch (e) { return fail(e); }
    targeting = null; armed = null;
    if (isTouch) clearPreview();
    if (ctl.async) return render(); // the new state arrives from the server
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
  const LEADER_SIDES = { get horn() { return [ME]; }, get weather() { return [ME, OPP]; }, get scorchRow() { return [OPP]; }, get breakHorn() { return [OPP]; } };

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
      if (tut) tutNudge(info.reason);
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
    clearHint();
    const before = snap(state);
    if (ctl.async) { // online: the picker stays up until the server's answer arrives
      if (inflight) return;
      try { ctl.medic(uid); } catch (e) { return fail(e); }
      return render();
    }
    hideOverlay();
    try { ctl.medic(uid); } catch (e) { fail(e); return medicPicker(); }
    commit(before);
  }

  // Decide what happens next: overlay, AI move, or wait for the human.
  function afterChangeLocal() {
    if (state.phase !== 'playing') return setTimeout(() => { if (ctl === LocalController && state && state.phase !== 'playing') roundOverlay(); }, 600);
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
    if (ctl !== LocalController || !state || state.phase !== 'playing' || state.turn !== OPP) return;
    const before = snap(state);
    try { Ai.takeTurn(state, OPP, { level: rivalLevel }); } catch (e) { recover(OPP, e); }
    commit(before, { turnCue: true });
  }

  // Auto-play always uses the strongest level so you see the best moves; the chosen difficulty only
  // controls the opponent. It works out the move first and shows why, then plays it after a pause.
  function scheduleAuto() {
    clearTimeout(autoTimer);
    let decision;
    try { decision = Ai.decide(state, ME, { level: 'hard' }); } catch (e) {
      decision = { kind: 'action', action: { type: 'pass' }, card: null, reason: 'Auto-play hit a snag, so it passes.' };
      if (state.pending && state.pending.player === ME) decision = { kind: 'medic', uid: (E.revivable(state, ME)[0] || {}).uid ?? null, card: null, reason: 'Auto-play hit a snag and revives anything.' };
    }
    showDecision(decision, { title: '🤖 Auto-play' });
    autoTimer = setTimeout(() => {
      if (!auto || state.phase !== 'playing' || state.turn !== ME) return;
      const before = snap(state);
      try { Ai.apply(state, ME, decision); state.log.push('🤖 ' + decision.reason); } catch (e) { recover(ME, e); }
      commit(before, { turnCue: false });
    }, AUTO_DELAY);
  }

  // Show a decision (auto-play or hint) in the preview panel: its card, then the plain-English reason.
  function showDecision(d, opts = {}) {
    let node = null;
    if (d.card) node = cardEl({ uid: -1, id: d.card.id }, undefined, { still: true });
    else if (d.action && d.action.type === 'leader') node = leaderEl(C.leader(state.players[ME].leader.id), '');
    previewBox(node, [d.reason || '', ...(opts.extra || [])], opts.title || '🤖 Auto-play');
  }

  function renderAuto() {
    const b = $('#auto-btn');
    const on = auto || !!(tut && tut.autoDemo);
    b.querySelector('.lbl').textContent = `Auto: ${on ? 'on' : 'off'}`;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = !!tut && tut.run.step.try !== 'auto';
  }

  $('#auto-btn').addEventListener('click', () => {
    if (online) return;
    if (tut) return tutToggleAutoDemo();
    auto = !auto;
    clearTimeout(autoTimer); clearTimeout(nextTimer);
    clearHint();
    targeting = null; armed = null;
    renderAuto();
    if (!state) return; // still on the setup screens
    if (!auto) clearPreview();
    if (overlayMode === 'medic' && auto) hideOverlay(); // auto-play will pick the revive itself
    render();
    if (overlayMode === 'setup' || overlayMode === 'builder' || overlayMode === 'collection') return;
    if (state.phase !== 'playing') roundOverlay(); // refresh the countdown line
    else afterChangeLocal();
  });

  $('#hint-btn').addEventListener('click', () => { if (hintAllowed()) toggleHint(); });

  $('#pass-btn').addEventListener('click', () => {
    if (!myTurn()) return;
    humanAct({ type: 'pass' });
  });

  // ====================================================================
  // Online play: lobby screens, Net handlers, banners, emotes
  // ====================================================================
  const CONNECT_MS = 6000;
  const OFFLINE_MSG = "Online play isn't available right now — the game server is offline. Try vs computer.";
  const ERR_TEXT = {
    offline: OFFLINE_MSG,
    unsupported: OFFLINE_MSG,
    no_such_room: 'There is no room with that code. Check it and try again.',
    room_full: 'That room already has two players.',
    server_busy: 'The server is busy right now. Please try again in a minute.',
    rate_limited: 'Too many tries in a row. Wait a moment and try again.',
    bad_name: 'That name is not allowed. Try a shorter one.',
    bad_deck: 'Your custom deck was rejected by the server. Use the premade deck or fix it in Edit deck.',
    bad_leader: 'That leader cannot be used here.',
    already_in_room: 'You are already in a room.',
  };
  const CLOSED_TEXT = {
    opponent_left: 'Your opponent left the game.',
    idle: 'The room was closed after sitting idle for a long time.',
    abandoned: 'The room was closed because nobody was connected.',
    replaced: 'This match was opened in another tab or window, so it was closed here.',
    server_shutdown: 'The game server is restarting. Please try again in a moment.',
    session_lost: 'That match is no longer available (the server may have restarted or the room was closed).',
  };
  const EMOTE_LABEL = { hello: '👋 Hello!', gg: 'GG', nice: '👏 Nice!', oops: '😬 Oops', thanks: '🙏 Thanks', hurry: '⏳ Hurry up', wow: '😮 Wow', sorry: '🙇 Sorry' };
  const EMOTE_ROW = ['hello', 'gg', 'nice', 'oops', 'thanks'];
  const EMOTE_SHOW_MS = 2500;
  const EMOTE_GAP_MS = 900;

  let net = null;        // the Net client of the current online session
  let netGen = 0;        // bumped whenever net is replaced so stale callbacks are ignored
  let online = false;    // a room is being joined / resumed / played: RemoteController is in charge
  let inGame = false;    // a state from the room has been shown
  let lobby = null;      // { stage: 'connecting' | 'resuming' | 'joined' | 'failed', kind, code, present }
  let oppInfo = null;    // last `opponent` message (with claimAt)
  let wait = null;       // last `wait` of a state message + `at`
  let connInfo = { status: 'idle' };
  let inflight = false, inflightTimer = null;
  let connTimer = null, tickTimer = null, roundShowTimer = null, emoteGapTimer = null;
  let roundRefs = null;  // live parts of the online round overlay
  let notice = '';       // one-shot message on the next setup screen
  let bannerKey = '';    // what the banner currently shows
  const bubbles = [null, null];

  const canOnline = () => !!(window.Net && window.WebSocket);
  const takeNotice = () => { const n = notice; notice = ''; return n; };

  // ?server=ws://localhost:8787 overrides the default server (only ws: and wss: are accepted).
  function serverUrl() {
    const raw = new URLSearchParams(window.location.search).get('server');
    if (!raw) return undefined;
    try { const u = new URL(raw); if (u.protocol === 'ws:' || u.protocol === 'wss:') return u.href; } catch (e) { /* ignore */ }
    return undefined;
  }

  function setOnlineClass(on) {
    document.body.classList.toggle('online', on);
    if (!on) { $('#emotes').hidden = true; $('#banner').hidden = true; }
  }

  function makeNet() {
    const gen = ++netGen;
    const live = (fn) => (...a) => { if (gen === netGen) fn(...a); };
    return Net.connect({
      url: serverUrl(),
      onJoined: live(onJoined), onState: live(onRemoteState), onOpponent: live(onOpponent),
      onError: live(onNetError), onEmote: live(onEmote), onClosed: live(onNetClosed), onStatus: live(onNetStatus),
    });
  }

  // Drop the connection for good (the room is abandoned, the opponent is told).
  function closeNet() {
    const n = net;
    net = null; netGen++;
    clearTimeout(connTimer);
    if (n) { try { n.leave(); } catch (e) { /* ignore */ } try { n.close(); } catch (e) { /* ignore */ } }
  }

  // Back to local mode: no net, no banners, no timers.
  function leaveOnlineUi() {
    if (!online && !net) return;
    closeNet();
    online = false; inGame = false; lobby = null; oppInfo = null; wait = null; roundRefs = null;
    connInfo = { status: 'idle' };
    clearInterval(tickTimer); tickTimer = null;
    clearTimeout(roundShowTimer); clearInflight();
    bubbles.forEach((b) => b && clearTimeout(b.timer)); bubbles[0] = bubbles[1] = null;
    ME = 0; OPP = 1; ctl = LocalController;
    setOnlineClass(false);
  }

  // Leave the online screens for the online setup screen with a message.
  function backToOnlineMenu(msg) {
    leaveOnlineUi();
    state = null;
    resetGameUi();
    notice = msg || '';
    setup.mode = 'online';
    if (!setup.faction && saved.faction) { setup.faction = saved.faction; setup.leader = leaderChoice(saved.faction); } // e.g. after a refresh
    if (setup.faction && setup.leader) leaderStep(); else factionStep();
  }

  function enterOnline() {
    online = true; inGame = false; auto = false; ctl = RemoteController;
    state = null; oppInfo = null; wait = null;
    clearHint();
    setOnlineClass(true);
    renderAuto();
    buildEmotes();
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, 500);
  }

  function beginOnline(kind, code) {
    closeNet();
    resetGameUi();
    enterOnline();
    const prof = { name: playerName(), faction: setup.faction, leader: setup.leader };
    if (customDecks[setup.faction]) prof.deck = customDecks[setup.faction];
    saved.faction = setup.faction; saved.leaders[setup.faction] = setup.leader; saveSetup();
    lobby = { stage: 'connecting', kind, code: code || null, present: false };
    net = makeNet();
    lobbyScreen();
    armConnectTimer();
    if (kind === 'create') net.create(prof); else net.join(code, prof);
  }

  function resumeOnline() {
    resetGameUi();
    enterOnline();
    lobby = { stage: 'resuming', kind: null, code: (Net.savedSession() || {}).code || null, present: false };
    net = makeNet();
    lobbyScreen();
    armConnectTimer();
  }

  function armConnectTimer() {
    clearTimeout(connTimer);
    connTimer = setTimeout(() => {
      if (!lobby || inGame) return;
      if (lobby.stage === 'connecting') backToOnlineMenu(OFFLINE_MSG);
      else if (lobby.stage === 'resuming') { lobby.stage = 'failed'; lobbyScreen(); }
    }, CONNECT_MS);
  }

  // The little screens shown before the game starts.
  function lobbyScreen() {
    if (!lobby || inGame) return;
    overlayMode = 'lobby';
    const cancel = btn('Cancel', 'ghost', () => backToOnlineMenu(''));
    if (lobby.stage === 'connecting' || lobby.stage === 'resuming') {
      const acts = h('div', 'actions'); acts.append(cancel);
      showOverlay(h('h1', '', 'WYRD'), h('p', 'lead spin', lobby.stage === 'resuming' ? 'Resuming your match…' : 'Connecting to the game server…'), acts);
      return;
    }
    if (lobby.stage === 'failed') {
      const acts = h('div', 'actions');
      acts.append(btn('Try again', 'primary', () => { lobby.stage = 'resuming'; if (net) net.retry(); lobbyScreen(); armConnectTimer(); }),
        btn('Back to menu', 'ghost', () => backToOnlineMenu('')));
      showOverlay(h('h1', '', 'WYRD'), h('p', 'lead', OFFLINE_MSG.replace(' Try vs computer.', ' Your match is kept for a while, so you can try again.')), acts);
      return;
    }
    // joined
    const code = lobby.code || '';
    if (lobby.present) {
      const acts = h('div', 'actions'); acts.append(cancel);
      showOverlay(h('h1', '', 'WYRD'), h('p', 'lead spin', 'Your opponent is here. Starting…'), acts);
      return;
    }
    const link = shareLink(code);
    const codeEl = h('div', 'roomcode', code);
    codeEl.setAttribute('aria-label', `Room code ${code.split('').join(' ')}`);
    const status = h('p', 'copied', '');
    const doCopy = (text, what) => copyText(text).then((ok) => { status.textContent = ok ? `${what} copied.` : `Copy this: ${text}`; });
    const copyBtn = btn('📋 Copy code', 'ghost', () => doCopy(code, 'Code'));
    const linkBtn = btn('🔗 Copy invite link', 'ghost', () => doCopy(link, 'Invite link'));
    const acts = h('div', 'actions'); acts.append(copyBtn, linkBtn);
    const acts2 = h('div', 'actions'); acts2.append(cancel);
    showOverlay(h('h1', '', 'ROOM'), h('p', 'lead', 'Share this code with your friend:'), codeEl, acts, status,
      h('p', 'lead spin', 'Waiting for a friend to join…'), acts2);
  }

  function shareLink(code) {
    const u = new URL(window.location.href);
    u.search = ''; u.hash = '';
    u.searchParams.set('room', code);
    const sv = serverUrl();
    if (sv) u.searchParams.set('server', sv);
    return u.href;
  }

  function copyText(text) {
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.append(ta); ta.select();
        const ok = document.execCommand && document.execCommand('copy');
        ta.remove();
        return !!ok;
      } catch (e) { return false; }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(() => true, () => fallback());
      }
    } catch (e) { /* fall through */ }
    return Promise.resolve(fallback());
  }

  // "Join with code" screen.
  function joinScreen(prefill, msg) {
    overlayMode = 'setup';
    const input = h('input', 'codeinput');
    input.type = 'text'; input.maxLength = 4; input.value = prefill || '';
    input.autocomplete = 'off'; input.autocapitalize = 'characters'; input.spellcheck = false;
    input.setAttribute('aria-label', 'Room code'); input.placeholder = 'CODE';
    input.setAttribute('inputmode', 'text');
    const go = btn('Join', 'primary', () => { setup.joinCode = null; beginOnline('join', input.value); });
    const ok = () => /^[A-Z0-9]{4}$/.test(input.value);
    input.addEventListener('input', () => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      go.disabled = !ok();
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ok()) go.click(); });
    go.disabled = !ok();
    const acts = h('div', 'actions');
    acts.append(btn('← Back', 'ghost', leaderStep), go);
    const nodes = [h('h1', '', 'JOIN'), h('p', 'lead', 'Type the 4-letter room code from your friend:')];
    if (msg) nodes.push(h('p', 'notice', msg));
    nodes.push(input, acts);
    showOverlay(...nodes);
    if (!isTouch) input.focus();
  }

  // ---- Net handlers ----
  function onJoined(m) {
    clearTimeout(connTimer);
    if (!lobby) lobby = { stage: 'joined', kind: null, code: m.code, present: false };
    lobby.stage = 'joined'; lobby.code = m.code;
    if (m.seat === 1) lobby.present = true; // a joiner always finds the creator there
    if (!inGame && !m.resumed) lobbyScreen();
  }

  function onOpponent(m) {
    oppInfo = m;
    if (lobby && !inGame) { lobby.present = !!m.present; lobbyScreen(); return; }
    if (inGame && state) { renderPanels(); if (!$('#status').classList.contains('flash')) $('#status').textContent = statusText(); }
    renderBanner();
  }

  function onNetStatus(status, info) {
    connInfo = Object.assign({ status }, info);
    renderBanner();
    if (status === 'closed' && lobby && !inGame && lobby.stage === 'resuming') { lobby.stage = 'failed'; lobbyScreen(); }
  }

  function onNetError(m) {
    if (!online) return;
    if (!inGame) {
      if (lobby && lobby.stage === 'connecting') {
        const text = ERR_TEXT[m.code] || m.message || 'Could not join that room.';
        if (lobby.kind === 'join' && m.code !== 'offline') {
          const tried = lobby.code;
          leaveOnlineUi(); state = null; resetGameUi(); setup.mode = 'online'; setup.joinCode = null;
          return joinScreen(tried, text);
        }
        return backToOnlineMenu(text);
      }
      return;
    }
    if (m.code === 'offline') return; // the banner says so, and a failed send already flashed
    clearInflight();
    sfxNow('error');
    flash(ERR_TEXT[m.code] || m.message || 'The server said no.');
    render();
  }

  function onNetClosed(m) {
    backToOnlineMenu(CLOSED_TEXT[m.reason] || 'The match ended.');
  }

  function onEmote(m) {
    if (!inGame || !EMOTE_LABEL[m.id]) return;
    showBubble(OPP, m.id);
  }

  function showBubble(side, id) {
    if (bubbles[side]) { clearTimeout(bubbles[side].timer); bubbles[side].node.remove(); }
    const node = h('div', 'bubble ' + (side === ME ? 'mine' : 'theirs'), EMOTE_LABEL[id]);
    const timer = setTimeout(() => { node.remove(); if (bubbles[side] && bubbles[side].node === node) bubbles[side] = null; }, EMOTE_SHOW_MS);
    bubbles[side] = { node, timer };
    $(side === OPP ? '#opp-panel' : '#me-panel').append(node);
    if (side === OPP) sfxNow('click');
  }

  function buildEmotes() {
    const box = $('#emotes');
    box.replaceChildren();
    EMOTE_ROW.filter((id) => !window.Net || Net.EMOTES.includes(id)).forEach((id) => {
      const b = btn(EMOTE_LABEL[id], 'emote nosfx', () => {
        if (!net || !inGame || emoteGapTimer) return;
        net.emote(id);
        showBubble(ME, id);
        box.hidden = true;
        emoteGapTimer = setTimeout(() => { emoteGapTimer = null; }, EMOTE_GAP_MS);
      });
      box.append(b);
    });
    box.hidden = true;
  }

  $('#emote-btn').addEventListener('click', () => {
    if (!online || !inGame) return;
    const box = $('#emotes');
    box.hidden = !box.hidden;
    if (!box.hidden) {
      const r = $('#emote-btn').getBoundingClientRect();
      box.style.visibility = 'hidden';
      const w = box.offsetWidth, hgt = box.offsetHeight;
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      const top = r.top - hgt - 8 > 8 ? r.top - hgt - 8 : r.bottom + 8;
      box.style.left = left + 'px'; box.style.top = top + 'px';
      box.style.visibility = '';
    }
  });
  document.addEventListener('click', (e) => {
    const box = $('#emotes');
    if (!box.hidden && !e.target.closest('#emotes') && !e.target.closest('#emote-btn')) box.hidden = true;
  });

  function confirmDialog(text, okLabel, onOk) {
    const d = $('#dialog');
    const modal = h('div', 'modal small');
    const close = () => { d.hidden = true; d.replaceChildren(); };
    const acts = h('div', 'actions');
    acts.append(btn('Stay', 'ghost', close), btn(okLabel, 'primary', () => { close(); onOk(); }));
    modal.append(h('p', 'lead', text), acts);
    d.replaceChildren(modal);
    d.hidden = false;
  }

  function leaveMatch() {
    confirmDialog('Leave this match? Your opponent will be told and the game ends.', 'Leave', () => backToOnlineMenu(''));
  }
  $('#leave-btn').addEventListener('click', () => { if (online && inGame) leaveMatch(); });

  // ---- the game itself ----
  function onRemoteState(msg) {
    clearTimeout(connTimer);
    clearInflight();
    const next = msg.state;
    const prev = inGame ? state : null;
    ME = msg.you; OPP = 1 - ME;
    wait = Object.assign({ at: Date.now() }, msg.wait || {});
    const fresh = !prev || (prev.phase === 'gameOver' && next.phase === 'playing') || next.round < prev.round;
    const before = prev && !fresh ? snap(prev) : null;
    state = next;
    if (fresh) {
      resetGameUi();
      lobby = null; inGame = true;
      render();
      for (let i = 0; i < Math.min(6, state.players[ME].hand.length); i++) sfx('deal', 120 + i * 80);
      renderBanner();
      ctl.next();
      return;
    }
    commit(before, { turnCue: !!before && (before.turn !== ME || before.phase !== 'playing') });
    renderBanner();
  }

  function afterChangeRemote() {
    if (state.phase !== 'playing') {
      if (overlayMode === 'round') {
        // the result can change under an open overlay (a round that ends the game at once): rebuild it then
        const lr = state.lastRound;
        if (roundRefs && (roundRefs.over !== (state.phase === 'gameOver') || roundRefs.round !== (lr && lr.round))) return onlineRoundOverlay();
        return updateOnlineRound();
      }
      if (!roundShowTimer) {
        roundShowTimer = setTimeout(() => {
          roundShowTimer = null;
          if (online && inGame && state && state.phase !== 'playing') onlineRoundOverlay();
        }, 600);
      }
      return;
    }
    clearTimeout(roundShowTimer); roundShowTimer = null;
    if (overlayMode === 'round') hideOverlay();
    if (state.pending && state.pending.player === ME) { if (overlayMode !== 'medic') medicPicker(); return; }
    if (overlayMode === 'medic') hideOverlay();
  }

  function onlineRoundOverlay() {
    const over = state.phase === 'gameOver';
    const lr = state.lastRound;
    const ff = state.forfeit;
    let title, sub = '';
    if (over) {
      title = state.winner === ME ? 'VICTORY' : state.winner === OPP ? 'DEFEAT' : 'DRAW';
      if (ff) sub = ff.by === ME ? 'You were away too long, so your opponent won by forfeit.' : 'Your opponent left the game, so you win by forfeit.';
    } else title = lr.winner === ME ? 'ROUND WON' : lr.winner === OPP ? 'ROUND LOST' : 'ROUND DRAWN';
    const nodes = [h('h1', '', title)];
    if (lr) {
      nodes.push(h('p', '', ff ? `Last round: ${lr.round}` : `Round ${lr.round}`));
      const score = h('div', 'big');
      score.append(h('span', 'who', state.players[ME].name), ' ', h('b', '', lr.totals[ME]), '  —  ', h('b', '', lr.totals[OPP]), ' ', h('span', 'who', state.players[OPP].name));
      nodes.push(score);
    }
    if (sub) nodes.push(h('p', '', sub));
    const go = btn(over ? 'Rematch' : 'Ready', 'primary', () => {
      go.disabled = true;
      try { if (over) ctl.rematch(); else ctl.nextRound(); } catch (e) { go.disabled = false; fail(e); }
    });
    const status = h('p', 'waitline', '');
    const count = h('p', 'countdown', '');
    const acts = h('div', 'actions');
    acts.append(go, btn('Leave', 'ghost', leaveMatch));
    nodes.push(status, count, acts);
    overlayMode = 'round';
    showOverlay(...nodes);
    roundRefs = { go, status, count, over, round: lr && lr.round };
    updateOnlineRound();
  }

  function updateOnlineRound() {
    if (!roundRefs || !state || state.phase === 'playing') return;
    const { go, status, count, over } = roundRefs;
    const w = wait || { ready: [], rematch: [] };
    const mine = !!(over ? w.rematch : w.ready)[ME], theirs = !!(over ? w.rematch : w.ready)[OPP];
    go.disabled = mine;
    go.textContent = mine ? 'Waiting…' : over ? 'Rematch' : 'Ready';
    const away = oppInfo && oppInfo.present && !oppInfo.connected;
    status.textContent = mine
      ? (away ? 'Waiting for your opponent to come back…' : 'Waiting for opponent…')
      : theirs ? (over ? 'Your opponent wants a rematch.' : 'Your opponent is ready.')
      : over ? (state.forfeit ? 'Want to play again?' : 'Play another game with the same house and leader?') : 'Press Ready to start the next round.';
    if (!over && w.readyMs != null) {
      const left = Math.max(0, Math.ceil((w.at + w.readyMs - Date.now()) / 1000));
      count.textContent = `Next round starts in ${left}s`;
    } else count.textContent = '';
  }

  // Twice a second: the away countdown and the between-rounds countdown.
  function tick() {
    if (!online) return;
    if (overlayMode === 'round') updateOnlineRound();
    renderBanner();
  }

  function renderBanner() {
    const b = $('#banner');
    if (!online || (!inGame && !lobby)) { b.hidden = true; bannerKey = ''; return; }
    const parts = [];
    const acts = [];
    const st = connInfo.status;
    if (st === 'reconnecting' || (st === 'connecting' && (inGame || (lobby && lobby.stage !== 'connecting')))) parts.push('Connection lost — reconnecting…');
    else if (st === 'closed' && (inGame || lobby)) {
      parts.push("Can't reach the game server.");
      acts.push(btn('Retry', 'small', () => { if (net) net.retry(); }));
    } else if (inGame && oppInfo && oppInfo.present && !oppInfo.connected) {
      parts.push('Your opponent has disconnected.');
      if (oppInfo.claimAt != null) {
        const left = oppInfo.claimAt - Date.now();
        if (left > 0) parts.push(`You can claim the win in ${Math.ceil(left / 1000)}s.`);
        else acts.push(btn('Claim win', 'small primary', () => { if (net) net.claim(); }));
      } else parts.push('Waiting for them to return…');
    }
    if (!parts.length) { b.hidden = true; bannerKey = ''; return; }
    const key = parts.join(' ') + '|' + acts.map((x) => x.textContent).join(',');
    if (key !== bannerKey || b.hidden) { // rebuild only on change, so a button never moves under a finger
      bannerKey = key;
      b.replaceChildren(h('span', 'btxt', parts.join(' ')), ...acts);
    }
    b.hidden = false;
  }

  // ====================================================================
  // Tutorial and rules cheat-sheet
  //   The lessons live in tutorial.js (pure data + a runner). Here: the TutorialController that plugs
  //   them into `ctl`, the coach panel, the spotlight, and the rules dialog. Nothing in here touches
  //   the AI or the network; every timer is tracked in `tut` and cleared by tutTeardown().
  // ====================================================================
  const TUT_DELAY = 950; // the scripted opponent thinks for a moment
  const clone = (x) => JSON.parse(JSON.stringify(x));

  function tutGuard(action) {
    const g = tut.run.check(action, state);
    if (!g.ok) { const e = new Error(g.msg); e.tutorial = true; throw e; }
  }
  // Like LocalController, but every action must be what the current lesson step asks for.
  const TutorialController = {
    kind: 'tutorial', async: false,
    act(action) { tutGuard(action); const before = clone(state); E.act(state, action); tut.acted = before; },
    medic(uid) { tutGuard({ type: 'medic', uid }); const before = clone(state); E.resolveMedic(state, uid); tut.acted = before; },
    nextRound() { tutGuard({ type: 'nextRound' }); const before = clone(state); E.nextRound(state); tut.acted = before; },
    next: () => tutAfterChange(),
  };

  const tutLeaderOk = () => !!tut && tut.run.allowsAny(state, (a) => a.type === 'leader');

  function startTutorial(li = 0) {
    if (online || !window.Tutorial) return;
    if (tut) tutTeardown();
    leaveOnlineUi();
    auto = false;
    hideDialog();
    tut = { run: window.Tutorial.createRunner(), acted: null, result: '', note: '', nudge: '', settled: true,
      oppTimer: null, roundTimer: null, advTimer: null, nudgeTimer: null, coach: null };
    ME = 0; OPP = 1; ctl = TutorialController; rivalLevel = 'practice';
    document.body.classList.add('tut-on');
    tutBuildCoach();
    renderAuto();
    tutLoad(li, 0);
  }

  function tutClearTimers() {
    if (!tut) return;
    ['oppTimer', 'roundTimer', 'advTimer', 'nudgeTimer'].forEach((k) => { clearTimeout(tut[k]); tut[k] = null; });
  }

  // Put the board in the state for lesson `li`, step `si` (replaying the earlier steps' ideal moves).
  function tutLoad(li, si) {
    const T = tut;
    tutClearTimers();
    state = T.run.start(li, si);
    T.autoDemo = false;
    T.acted = null; T.result = ''; T.note = ''; T.nudge = '';
    resetGameUi();
    render();
    for (let i = 0; i < Math.min(3, state.players[ME].hand.length); i++) sfx('deal', 120 + i * 80);
    tutFlow();
  }

  function tutAfterChange() {
    const T = tut;
    if (!T || ctl !== TutorialController) return;
    if (T.acted) {
      const before = T.acted; T.acted = null;
      const res = T.run.acted(state, before);
      if (res.done) { T.result = res.text; T.note = ''; T.nudge = ''; }
    }
    tutFlow();
  }

  // After any change: what happens next on screen (round overlay, revive picker, the scripted reply)?
  function tutFlow() {
    const T = tut;
    clearTimeout(T.oppTimer); clearTimeout(T.roundTimer); clearTimeout(T.advTimer);
    T.oppTimer = T.roundTimer = T.advTimer = null;
    T.settled = false;
    if (state.phase !== 'playing') {
      T.roundTimer = setTimeout(() => { T.roundTimer = null; if (tut !== T) return; roundOverlay(); tutSettled(); }, 600);
    } else if (state.pending && state.pending.player === ME) {
      medicPicker();
      tutSettled();
    } else if (state.pending || state.turn === OPP) {
      T.oppTimer = setTimeout(tutOppMove, TUT_DELAY);
    } else {
      tutSettled();
    }
    tutCoach();
    tutAfterRender();
  }

  function tutOppMove() {
    const T = tut;
    if (!T || ctl !== TutorialController) return;
    T.oppTimer = null;
    if (!state || state.phase !== 'playing') return;
    const a = T.run.opponentAction(state);
    if (!a) return tutFlow();
    const before = snap(state);
    try {
      if (a.type === 'medic') E.resolveMedic(state, a.uid); else E.act(state, a);
    } catch (e) { recover(OPP, e); }
    commit(before);
  }

  // Nothing more is scheduled: the player is up. A finished step now shows its follow-up and may move on by itself.
  function tutSettled() {
    const T = tut;
    T.settled = true;
    if (T.run.phase === 'result') {
      T.note = T.run.note(state);
      if (T.run.step.auto) T.advTimer = setTimeout(() => { T.advTimer = null; if (tut === T) tutAdvance(); }, T.result ? 700 : 0);
    }
  }

  // Hint and Auto are live in the "Tips and tools" lesson, but the board is scripted, so they only explain:
  // Hint shows its pick (without a "Play it" button) and Auto shows what it would play, then stops.
  function tutToggleAutoDemo() {
    const T = tut;
    if (!T || T.run.step.try !== 'auto' || !state || state.phase !== 'playing') return;
    T.autoDemo = !T.autoDemo;
    if (T.autoDemo) {
      let d;
      try { d = Ai.decide(state, ME, { level: 'hard' }); } catch (e) { T.autoDemo = false; return; }
      showDecision(d, { title: '🤖 Auto-play (demo)', extra: [h('p', 'demo-note', 'In a real game it plays this move for you after a short pause. Here it only shows its choice.')] });
    } else clearPreview();
    sfxNow('click');
    render();
  }
  function tutClearTry() {
    const T = tut;
    if (!T) return;
    if (T.autoDemo) { T.autoDemo = false; clearPreview(); }
    clearHint();
  }

  function tutAdvance() {
    const T = tut;
    if (!T) return;
    clearTimeout(T.advTimer); T.advTimer = null;
    tutClearTry();
    const adv = T.run.advance();
    T.result = ''; T.note = ''; T.nudge = '';
    if (adv.kind === 'end') return tutFinish();
    if (adv.kind === 'lesson') return tutLoad(T.run.li, 0);
    render(); // the leader and Pass buttons look different from step to step
    tutCoach();
  }

  function tutBack() { const [li, si] = tut.run.backTarget(); tutLoad(li, si); }
  function tutSkip() { const t = tut.run.skipTarget(); if (t) tutLoad(t[0], t[1]); else tutFinish(); }

  function tutExit() {
    if (!tut) return;
    const started = tut.run.li > 0 || tut.run.si > 0 || tut.run.phase === 'result';
    const leave = () => { tutTeardown(); factionStep(); };
    if (!started) return leave();
    confirmDialog('Leave the tutorial? You can start it again any time from the first screen.', 'Leave', leave);
  }

  // Back to a clean, normal app: no tutorial state, timers, classes or board left behind.
  function tutTeardown() {
    if (!tut) return;
    tutClearTimers();
    if (tut.ro) tut.ro.disconnect();
    tut = null;
    document.body.classList.remove('tut-on');
    document.body.style.removeProperty('--coach-h');
    const c = $('#coach'); c.hidden = true; c.replaceChildren();
    document.querySelectorAll('.tut-focus, .tut-off').forEach((el) => el.classList.remove('tut-focus', 'tut-do', 'tut-off', 'tut-shake'));
    $('#hand').classList.remove('tut-dim');
    ctl = LocalController;
    state = null;
    rivalLevel = 'normal';
    resetGameUi();
    renderAuto();
    idleControls();
  }
  // With no game on screen the controls just look idle (they are only redrawn by render()).
  function idleControls() {
    const b = $('#hint-btn'); b.disabled = true; b.classList.remove('on'); b.setAttribute('aria-pressed', 'false');
    $('#pass-btn').disabled = true; $('#pass-btn').classList.remove('hinted');
  }

  function tutFinish() {
    store.set(KEY_TUT, true);
    tutTeardown();
    overlayMode = 'setup';
    const acts = h('div', 'actions');
    acts.append(btn('⚔️ Start a game', 'primary', () => factionStep()), btn('↺ Replay tutorial', 'ghost', () => startTutorial(0)));
    const more = h('div', 'helprow');
    more.append(btn('📜 Rules cheat-sheet', 'ghost small', () => openRules()));
    showOverlay(h('h1', '', 'READY'),
      h('p', 'lead', 'That is all you need to know. Pick a house and play your first game against the computer. The ? button in a game opens the rules whenever you need them.'),
      acts, more);
  }

  // ---------- the coach panel ----------
  function tutBuildCoach() {
    const T = tut;
    const el = $('#coach');
    el.replaceChildren();
    const lessonTag = h('span', 'c-lesson');
    const dots = h('div', 'c-dots');
    dots.setAttribute('aria-hidden', 'true');
    window.Tutorial.lessons.forEach(() => dots.append(h('i')));
    const exit = btn('✕ Exit', 'ghost small c-exit', tutExit);
    exit.setAttribute('aria-label', 'Exit tutorial');
    const title = h('h2', 'c-title');
    const id = h('div', 'c-id');
    id.append(lessonTag, title);
    const head = h('div', 'c-head');
    head.append(id, exit);
    const text = h('p', 'c-text');
    const task = h('p', 'c-task');
    const result = h('div', 'c-result'); result.setAttribute('aria-live', 'polite');
    const nudge = h('p', 'c-nudge'); nudge.setAttribute('role', 'status');
    const back = btn('← Back', 'ghost small c-back', tutBack);
    const skip = btn('Skip lesson', 'ghost small c-skip', tutSkip);
    const next = btn('Next →', 'small primary c-next', () => { if (tut && tut.settled) tutAdvance(); });
    const foot = h('div', 'c-foot');
    foot.append(back, skip, next);
    el.append(dots, head, text, task, result, nudge, foot);
    el.hidden = false;
    T.coach = { lessonTag, dots, title, text, task, result, nudge, back, skip, next };
    if (window.ResizeObserver) { T.ro = new ResizeObserver(tutMeasure); T.ro.observe(el); }
    window.addEventListener('resize', tutMeasure);
  }
  function tutMeasure() {
    if (!tut) { window.removeEventListener('resize', tutMeasure); return; }
    document.body.style.setProperty('--coach-h', Math.ceil($('#coach').getBoundingClientRect().height) + 'px');
  }

  function tutCoach() {
    const T = tut;
    if (!T || !T.coach) return;
    const c = T.coach, run = T.run, st = run.step, L = run.lesson;
    const nLessons = run.lessonCount;
    c.lessonTag.textContent = `Lesson ${run.li + 1} of ${nLessons}`;
    [...c.dots.children].forEach((d, i) => { d.className = i < run.li ? 'done' : i === run.li ? 'on' : ''; });
    c.title.textContent = L.title;
    const act = st.kind === 'act';
    const done = act && run.phase === 'result';
    const showResult = done && !!(T.result || T.note);
    c.text.textContent = showResult ? '' : run.text(state) + (isTouch && run.li === 1 && run.si === 0 ? ' On a touch screen, tap a card once to read it and again to play it.' : '');
    c.text.hidden = showResult;
    const tryIt = !act && st.try ? `👉 Try it: press ${st.try === 'hint' ? '💡 Hint' : '🤖 Auto'}.` : '';
    c.task.textContent = act && !done ? '👉 ' + run.task(state) : tryIt;
    c.task.hidden = !((act && !done) || tryIt);
    c.result.replaceChildren();
    if (showResult) {
      if (T.result) c.result.append(h('p', 'c-res', '✓ ' + T.result));
      if (T.note) c.result.append(h('p', 'c-note', T.note));
    }
    c.result.hidden = !showResult;
    c.nudge.textContent = T.nudge || '';
    c.nudge.hidden = !T.nudge;
    c.back.disabled = run.li === 0 && run.si === 0 && !done;
    c.skip.hidden = run.isLastLesson;
    c.next.hidden = act && !done;
    c.next.disabled = !T.settled;
    c.next.textContent = run.isLastStep ? (run.isLastLesson ? 'Finish ✓' : 'Next lesson →') : 'Next →';
    tutMeasure();
  }

  function tutNudge(msg) {
    sfxNow('error');
    const T = tut;
    if (!T) return;
    T.nudge = msg || 'Try the highlighted one.';
    clearTimeout(T.nudgeTimer);
    T.nudgeTimer = setTimeout(() => { T.nudgeTimer = null; if (tut === T) { T.nudge = ''; tutCoach(); } }, 3600);
    tutCoach();
    const shake = (el) => { el.classList.remove('tut-shake'); void el.offsetWidth; el.classList.add('tut-shake'); setTimeout(() => el.classList.remove('tut-shake'), 500); };
    document.querySelectorAll('.tut-focus').forEach(shake);
    if (!T.coach.task.hidden) shake(T.coach.task);
  }

  // ---------- the spotlight ----------
  function tutResolve(key) {
    const all = (sel) => [...document.querySelectorAll(sel)];
    const [kind, a, b] = key.split(':');
    const panel = a === 'me' ? '#me-panel' : '#opp-panel';
    switch (kind) {
      case 'hand': return all(a ? `#hand .card[data-cid="${a}"]` : '#hand .card');
      case 'row': return all(`.row[data-side="${a}"][data-row="${b}"]`);
      case 'rows': return all(`.row[data-side="${a}"]`);
      case 'rowscore': return all(`.row[data-side="${a}"]${b ? `[data-row="${b}"]` : ''} .rowscore`);
      case 'total': return all(`${panel} .score`);
      case 'gems': return all(`${panel} .gems`);
      case 'leader': return all(`${panel} .leader`);
      case 'panel': return all(panel);
      case 'pass': return all('#pass-btn');
      case 'hint': return all('#hint-btn');
      case 'auto': return all('#auto-btn');
      case 'help': return all('#help-btn');
      case 'picker': return all(`#overlay .picker .card[data-cid="${a}"]`);
      case 'overlay-go': return all('#overlay .actions button.primary');
    }
    return [];
  }

  // Called after every render() / overlay: the board was rebuilt, so spotlight what the step points at.
  function tutAfterRender() {
    const T = tut;
    if (!T) return;
    document.querySelectorAll('.tut-focus, .tut-off').forEach((el) => el.classList.remove('tut-focus', 'tut-do', 'tut-off'));
    const st = T.run.step;
    const act = st.kind === 'act';
    const doing = act && T.run.phase === 'do';
    const keys = act && T.run.phase === 'result' ? st.then : st.focus;
    keys.forEach((k) => tutResolve(k).forEach((el) => { el.classList.add('tut-focus'); if (doing || st.try) el.classList.add('tut-do'); }));
    $('#hand').classList.toggle('tut-dim', doing && keys.some((k) => k.startsWith('hand:')));
    const canPass = !!state && T.run.allowsAny(state, (a) => a.type === 'pass');
    $('#pass-btn').classList.toggle('tut-off', !canPass);
    const hc = $('#hand .tut-focus'); // keep the card to play in view on a crowded phone hand
    if (hc) {
      const hand = $('#hand'), a = hc.getBoundingClientRect(), b = hand.getBoundingClientRect();
      if (a.left < b.left || a.right > b.right) hand.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2);
    }
  }

  // ---------- the rules cheat-sheet ----------
  function hideDialog() { const d = $('#dialog'); d.hidden = true; d.replaceChildren(); d.onclick = null; }

  function rulesBlock(b) {
    if (b.t === 'p') return h('p', 'r-p', b.text);
    const item = (it) => {
      const row = h('div', 'r-item');
      row.append(h('span', 'r-ico', it.icon));
      const t = h('div', 'r-txt');
      t.append(h('b', '', it.title), h('span', '', it.text));
      row.append(t);
      return row;
    };
    if (b.t === 'list') { const l = h('div', 'r-list'); b.items.forEach((it) => l.append(item(it))); return l; }
    if (b.t === 'cards') {
      const l = h('div', 'r-cards');
      b.items.forEach((it) => {
        const row = h('div', 'r-card');
        const w = h('div', 'cardwrap');
        w.append(cardEl({ uid: -1, id: it.id }, undefined, { still: true }));
        const t = h('div', 'r-txt');
        t.append(h('b', '', (it.icon ? it.icon + ' ' : '') + it.title), h('span', '', it.text));
        row.append(w, t);
        l.append(row);
      });
      return l;
    }
    if (b.t === 'leaders') {
      const l = h('div', 'r-groups');
      b.groups.forEach((g) => {
        const grp = h('div', 'r-group');
        grp.append(h('h4', '', `${g.crest} ${g.name}`));
        const list = h('div', 'r-list');
        g.items.forEach((it) => list.append(item(it)));
        grp.append(list);
        l.append(grp);
      });
      return l;
    }
    if (b.t === 'factions') {
      const l = h('div', 'r-groups');
      b.items.forEach((f) => {
        const grp = h('div', 'r-group r-faction');
        grp.append(h('h4', '', `${f.crest} ${f.name}`), h('p', 'r-p', f.blurb), h('p', 'r-fine', f.stats), h('p', 'r-fine', 'Leaders: ' + f.leaders.join(', ')));
        l.append(grp);
      });
      return l;
    }
    return h('div');
  }

  function openRules(tabId) {
    const d = $('#dialog');
    const sections = window.Tutorial ? window.Tutorial.rules() : [];
    const modal = h('div', 'modal rules');
    const head = h('div', 'r-head');
    const close = btn('✕', 'ghost small r-close', hideDialog);
    close.setAttribute('aria-label', 'Close the rules');
    head.append(h('h2', '', 'Rules'), close);
    const tabs = h('div', 'r-tabs'); tabs.setAttribute('role', 'tablist');
    const body = h('div', 'r-body'); body.setAttribute('role', 'tabpanel'); body.tabIndex = 0;
    const show = (sec) => {
      tabs.querySelectorAll('button').forEach((b) => {
        const on = b.dataset.id === sec.id;
        b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
        if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
      body.replaceChildren(...sec.blocks.map(rulesBlock));
      body.scrollTop = 0;
    };
    sections.forEach((sec) => {
      const b = btn(`${sec.icon} ${sec.title}`, 'r-tab nosfx', () => show(sec));
      b.dataset.id = sec.id; b.setAttribute('role', 'tab');
      tabs.append(b);
    });
    const foot = h('div', 'actions');
    if (!online && !tut && window.Tutorial) {
      foot.append(btn('📖 Take the tutorial', 'ghost', () => {
        const inGame = !!state && overlayMode !== 'setup' && overlayMode !== 'builder' && overlayMode !== 'collection';
        if (inGame) confirmDialog('Leave this game and start the tutorial?', 'Leave game', () => startTutorial(0));
        else startTutorial(0);
      }));
    }
    foot.append(btn('Close', 'primary', hideDialog));
    modal.append(head, tabs, body, foot);
    d.replaceChildren(modal);
    d.hidden = false;
    d.onclick = (e) => { if (e.target === d) hideDialog(); };
    show(sections.find((s) => s.id === tabId) || sections[0]);
    close.focus({ preventScroll: true });
  }
  $('#help-btn').addEventListener('click', () => openRules());
  if (!window.Tutorial) $('#help-btn').hidden = true;

  // ====================================================================
  // Keyboard, hooks, start
  // ====================================================================
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#dialog').hidden) { $('#dialog').hidden = true; $('#dialog').replaceChildren(); return; }
    if (!$('#emotes').hidden) { $('#emotes').hidden = true; return; }
    if (overlayMode === 'builder') return leaderStep();
    if (overlayMode === 'collection' && collectionBack) return collectionBack();
    if (targeting) { targeting = null; armed = null; if (state) render(); }
  });

  // A small, stable handle for tests.
  window.WyrdUI = {
    getState: () => state,
    startGame, pickOpponent,
    _render: () => render(),
    setAuto: (v) => { if (!!v !== auto) $('#auto-btn').click(); },
    getHint: () => (hint ? hint.d : null),
    getLevel: () => rivalLevel,
    getMode: () => (online ? 'online' : 'local'),
    getSeat: () => ME,
    isInGame: () => inGame,
    getServerUrl: serverUrl,
    startTutorial,
    isTutorial: () => !!tut,
    getTutorial: () => (tut ? { lesson: tut.run.li, step: tut.run.si, phase: tut.run.phase, lessons: tut.run.lessonCount, settled: tut.settled, kind: tut.run.step.kind, focus: tut.run.step.focus, id: tut.run.lesson.id } : null),
  };

  loadChoices();
  initSoundControls();
  clearPreview();
  ctl = LocalController;
  (function boot() {
    const q = new URLSearchParams(window.location.search);
    const room = (q.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (canOnline() && Net.savedSession()) return resumeOnline();
    if (canOnline() && room.length === 4) { setup.mode = 'online'; setup.joinCode = room; }
    factionStep();
  })();
})();
