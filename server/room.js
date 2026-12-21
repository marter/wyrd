'use strict';
// One game room: two seats, the authoritative state, and the round / rematch / forfeit flow.
// No sockets in here. A seat's `conn` is anything with send(obj) -> void; server.js supplies it.
const crypto = require('crypto');
const Cards = require('../cards');
const Engine = require('../engine');
const { viewFor, sanitizeLog } = require('./view');

class ProtoError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const EMOTES = ['hello', 'gg', 'nice', 'oops', 'thanks', 'hurry', 'wow', 'sorry'];
const ACTION_TYPES = ['pass', 'play', 'leader']; // everything else is rejected before it reaches the engine
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1
const NAME_MAX = 20;
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---- input validation (everything from the wire is untrusted) ----

function cleanName(v, fallback) {
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'string') throw new ProtoError('bad_message', 'name must be a string');
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length > NAME_MAX) throw new ProtoError('bad_name', `name is at most ${NAME_MAX} characters`);
  return s || fallback;
}

const ID_RE = /^[a-z0-9_]{1,32}$/;
function cleanId(v, what) {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new ProtoError('bad_message', `${what} must be an id string`);
  return v;
}

// Custom deck: { cardId: count } (the engine's Cards.buildDeckFromCounts format), at most 80 keys.
function cleanDeck(deck, faction) {
  if (!deck || typeof deck !== 'object' || Array.isArray(deck)) throw new ProtoError('bad_deck', 'deck must be an {id: count} object');
  const keys = Object.keys(deck);
  if (keys.length > 80) throw new ProtoError('bad_deck', 'deck has too many entries');
  const out = {};
  for (const k of keys) {
    if (!ID_RE.test(k) || !Number.isInteger(deck[k]) || deck[k] < 0 || deck[k] > 20) throw new ProtoError('bad_deck', 'bad deck entry');
    out[k] = deck[k];
  }
  if (typeof Cards.validateDeck === 'function') {
    const v = Cards.validateDeck(faction, out, 'all'); // unlocks live in the player's browser: the server trusts them
    if (!v.ok) throw new ProtoError('bad_deck', String(v.errors[0] || 'invalid deck').slice(0, 120));
  }
  return out;
}

function leaderOk(id, faction) {
  if (typeof Cards.leader !== 'function') return true; // engine without leaders: nothing to check
  const l = Cards.leader(id);
  return !!l && l.faction === faction;
}

// Profile = { name, faction, leader?, deck? } as sent by create / join / rematch.
// `prev` is the seat's earlier profile (rematch): omitted fields are kept while they stay valid.
function parseProfile(msg, fallbackName, prev = {}) {
  const p = { name: cleanName(msg.name, prev.name || fallbackName) };
  const faction = msg.faction === undefined && prev.faction ? prev.faction : msg.faction;
  if (typeof faction !== 'string' || !Object.prototype.hasOwnProperty.call(Cards.DECKS, faction)) {
    throw new ProtoError('bad_faction', 'unknown faction');
  }
  p.faction = faction;
  p.leader = prev.leader || null;
  p.deck = prev.deck || null;
  if (msg.leader !== undefined) {
    p.leader = msg.leader === null ? null : cleanId(msg.leader, 'leader');
    if (p.leader && !leaderOk(p.leader, faction)) throw new ProtoError('bad_leader', 'that leader does not belong to your faction');
  } else if (p.leader && !leaderOk(p.leader, faction)) p.leader = null; // faction changed on rematch
  if (msg.deck !== undefined) p.deck = msg.deck === null ? null : cleanDeck(msg.deck, faction);
  else if (p.deck && prev.faction !== faction) p.deck = null; // a deck is only valid for its faction
  return p;
}

// Only the fields the engine understands, only primitives, only whitelisted types.
function parseAction(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new ProtoError('bad_message', 'action must be an object');
  if (typeof a.type !== 'string' || !ACTION_TYPES.includes(a.type)) throw new ProtoError('bad_message', 'unknown action type');
  const keys = Object.keys(a);
  if (keys.length > 6) throw new ProtoError('bad_message', 'too many fields');
  const out = {};
  for (const k of keys) {
    const v = a[k];
    if (!/^[a-z]{1,16}$/.test(k)) throw new ProtoError('bad_message', 'bad field name');
    if (v === null || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 32) ||
        (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    else throw new ProtoError('bad_message', `bad value for ${k}`);
  }
  return out;
}

class Room {
  // hooks: { onEmpty(room), now() }
  constructor(code, cfg, hooks = {}) {
    this.code = code;
    this.cfg = cfg;
    this.now = hooks.now || Date.now;
    this.seedFn = hooks.seedFn || (() => crypto.randomInt(0, 2 ** 32));
    this.seats = [null, null];
    this.state = null;
    this.seq = 0;
    this.firstTurn = null;
    this.readyAt = null; // ms timestamp of the between-rounds timeout
    this.readyTimer = null;
    this.awayTimers = [null, null];
    this.lastActive = this.now();
    this.lastEmote = [0, 0];
    this.closed = false;
  }

  touch() { this.lastActive = this.now(); }

  // ---- seats ----
  addSeat(idx, profile, conn) {
    const token = crypto.randomBytes(16).toString('hex');
    this.seats[idx] = { ...profile, token, conn, awaySince: null, ready: false, rematch: false };
    this.touch();
    return token;
  }

  findSeatByToken(token) {
    if (typeof token !== 'string' || token.length !== 32) return -1;
    const tb = Buffer.from(token);
    for (let i = 0; i < 2; i++) {
      const s = this.seats[i];
      if (!s) continue;
      const sb = Buffer.from(s.token);
      if (sb.length === tb.length && crypto.timingSafeEqual(sb, tb)) return i;
    }
    return -1;
  }

  attach(idx, conn) {
    const s = this.seats[idx];
    s.conn = conn;
    s.awaySince = null;
    clearTimeout(this.awayTimers[idx]);
    this.awayTimers[idx] = null;
    this.touch();
  }

  detach(idx, conn) {
    const s = this.seats[idx];
    if (!s || s.conn !== conn) return; // already replaced by a newer connection
    s.conn = null;
    s.awaySince = this.now();
    this.touch();
    this.sendOpponent(1 - idx);
    // Tell the opponent again when the forfeit claim opens.
    clearTimeout(this.awayTimers[idx]);
    this.awayTimers[idx] = setTimeout(() => this.sendOpponent(1 - idx), this.cfg.forfeitMs + 20);
  }

  hasBoth() { return !!(this.seats[0] && this.seats[1]); }
  anyConnected() { return this.seats.some((s) => s && s.conn); }

  // ---- outbound ----
  sendTo(idx, obj) {
    const s = this.seats[idx];
    if (s && s.conn) s.conn.send(obj);
  }

  sendOpponent(to) {
    const opp = this.seats[1 - to];
    if (!opp) return this.sendTo(to, { type: 'opponent', present: false });
    const awayMs = opp.conn ? 0 : this.now() - opp.awaySince;
    const claimable = this.gameInProgress() && !opp.conn;
    this.sendTo(to, {
      type: 'opponent',
      present: true,
      connected: !!opp.conn,
      name: opp.name,
      faction: opp.faction,
      leader: opp.leader,
      awayMs,
      claimInMs: claimable ? Math.max(0, this.cfg.forfeitMs - awayMs) : null,
    });
  }

  waitInfo() {
    return {
      ready: this.seats.map((s) => !!(s && s.ready)),
      rematch: this.seats.map((s) => !!(s && s.rematch)),
      readyMs: this.readyAt ? Math.max(0, this.readyAt - this.now()) : null,
    };
  }

  sendState(idx, events = []) {
    if (!this.state) return;
    this.sendTo(idx, {
      type: 'state', code: this.code, you: idx, seq: this.seq,
      view: viewFor(this.state, idx), events: sanitizeLog(events), wait: this.waitInfo(),
    });
  }

  broadcastState(events = []) {
    this.seq++;
    this.sendState(0, events);
    this.sendState(1, events);
  }

  // ---- game lifecycle ----
  gameInProgress() { return !!this.state && this.state.phase !== 'gameOver'; }

  // Run an engine operation on a clone so a thrown error can never leave a half-applied state.
  // Returns the log lines the operation appended.
  mutate(fn) {
    const next = clone(this.state);
    const before = next.log;
    next.log = [];
    try { fn(next); } catch (e) {
      if (e instanceof ProtoError) throw e;
      const bad = e instanceof TypeError || e instanceof RangeError || !(e instanceof Error);
      throw new ProtoError('illegal', bad ? 'Illegal action' : String(e.message).slice(0, 120));
    }
    const events = next.log;
    next.log = before.concat(events).slice(-80);
    this.state = next;
    this.afterChange();
    return events;
  }

  afterChange() {
    clearTimeout(this.readyTimer);
    this.readyTimer = null;
    this.readyAt = null;
    for (const s of this.seats) if (s) { s.ready = false; s.rematch = false; }
    if (this.state.phase === 'roundOver') {
      this.readyAt = this.now() + this.cfg.readyMs;
      this.readyTimer = setTimeout(() => { try { this.advanceRound(); } catch (e) { console.error('advanceRound failed', e); } }, this.cfg.readyMs);
    }
  }

  gameOpts(a, b) {
    // Two players who typed the same name get told apart in the log and on the scoreboard.
    const same = a.name.toLowerCase() === b.name.toLowerCase();
    const opts = { names: [a.name, same ? `${b.name.slice(0, NAME_MAX - 4)} (2)` : b.name], factions: [a.faction, b.faction] };
    if (a.deck || b.deck) opts.decks = [a.deck, b.deck];
    if (a.leader || b.leader) opts.leaders = [a.leader, b.leader];
    return opts;
  }

  // Would the engine accept this joiner next to the creator? Throws ProtoError before any seat is taken.
  preflight(profile) {
    try { Engine.newGame({ ...this.gameOpts(this.seats[0], profile), seed: 1 }); } catch (e) {
      throw new ProtoError('bad_deck', String(e.message).slice(0, 120));
    }
  }

  startGame() {
    const opts = this.gameOpts(this.seats[0], this.seats[1]);
    let state;
    for (let tries = 0; tries < 20; tries++) {
      opts.seed = this.seedFn();
      state = Engine.newGame(opts);
      if (this.firstTurn === null || state.turn !== this.firstTurn) break; // rematch swaps who starts
    }
    this.firstTurn = state.turn;
    this.state = state;
    this.afterChange();
    this.seq++;
  }

  advanceRound() {
    if (this.closed || !this.state || this.state.phase !== 'roundOver') return;
    const events = this.mutate((s) => Engine.nextRound(s));
    this.broadcastState(events);
  }

  // Called once the second player has joined.
  begin() {
    this.startGame();
    this.sendOpponent(0);
    this.sendOpponent(1);
    this.sendState(0);
    this.sendState(1);
  }

  // ---- client messages (seat is trusted: it comes from the connection, never the payload) ----
  handle(idx, msg) {
    this.touch();
    switch (msg.type) {
      case 'action': return this.onAction(idx, msg);
      case 'medic': return this.onMedic(idx, msg);
      case 'ready': return this.onReady(idx);
      case 'rematch': return this.onRematch(idx, msg);
      case 'emote': return this.onEmote(idx, msg);
      case 'claim': return this.onClaim(idx);
      default: throw new ProtoError('bad_message', 'unknown message type');
    }
  }

  requireGame() {
    if (!this.state) throw new ProtoError('no_game', 'Waiting for an opponent');
  }

  onAction(idx, msg) {
    this.requireGame();
    const action = parseAction(msg.action);
    const st = this.state;
    if (st.phase !== 'playing') throw new ProtoError('illegal', 'Game is not in play');
    if (st.pending) {
      throw new ProtoError(st.pending.player === idx ? 'pending_choice' : 'not_your_turn',
        st.pending.player === idx ? 'Resolve the pending choice first' : 'Opponent is choosing');
    }
    if (st.turn !== idx) throw new ProtoError('not_your_turn', 'Not your turn');
    const events = this.mutate((s) => Engine.act(s, action));
    this.broadcastState(events);
  }

  onMedic(idx, msg) {
    this.requireGame();
    const st = this.state;
    if (!st.pending || st.pending.player !== idx) throw new ProtoError('not_your_turn', 'No choice pending for you');
    const uid = msg.uid;
    if (uid !== null && !(typeof uid === 'number' && Number.isSafeInteger(uid))) {
      throw new ProtoError('bad_message', 'uid must be an integer or null');
    }
    const events = this.mutate((s) => Engine.resolveMedic(s, uid));
    this.broadcastState(events);
  }

  onReady(idx) {
    this.requireGame();
    if (this.state.phase !== 'roundOver') throw new ProtoError('illegal', 'Not between rounds');
    this.seats[idx].ready = true;
    if (this.seats[0].ready && this.seats[1].ready) return this.advanceRound();
    this.broadcastState(); // let the opponent see who is waiting
  }

  onRematch(idx, msg) {
    this.requireGame();
    if (this.state.phase !== 'gameOver') throw new ProtoError('illegal', 'The game is not over');
    const seat = this.seats[idx];
    Object.assign(seat, parseProfile(msg, seat.name, seat)); // may change faction / leader / deck
    seat.rematch = true;
    if (this.seats[0].rematch && this.seats[1].rematch) {
      this.startGame();
      this.sendOpponent(0);
      this.sendOpponent(1);
      return this.broadcastState();
    }
    this.sendOpponent(1 - idx);
    this.broadcastState();
  }

  onEmote(idx, msg) {
    if (typeof msg.id !== 'string' || !EMOTES.includes(msg.id)) throw new ProtoError('bad_message', 'unknown emote');
    const t = this.now();
    if (t - this.lastEmote[idx] < 800) return; // quietly drop spam
    this.lastEmote[idx] = t;
    this.sendTo(1 - idx, { type: 'emote', id: msg.id, from: idx });
  }

  onClaim(idx) {
    this.requireGame();
    const opp = this.seats[1 - idx];
    if (!this.gameInProgress()) throw new ProtoError('illegal', 'The game is over');
    if (opp.conn) throw new ProtoError('illegal', 'Opponent is connected');
    if (this.now() - opp.awaySince < this.cfg.forfeitMs) throw new ProtoError('too_early', 'Opponent has not been away long enough');
    const next = clone(this.state);
    next.phase = 'gameOver';
    next.pending = null;
    next.winner = idx;
    next.forfeit = { by: 1 - idx };
    next.log.push(`${opp.name} left the game — ${this.seats[idx].name} wins by forfeit.`);
    next.log = next.log.slice(-80);
    this.state = next;
    this.afterChange();
    this.broadcastState([next.log[next.log.length - 1]]);
  }

  // The seat leaves for good: the room is over.
  destroy(reason, exceptSeat = -1) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.readyTimer);
    this.awayTimers.forEach((t) => clearTimeout(t));
    this.seats.forEach((s, i) => {
      if (s && s.conn && i !== exceptSeat) s.conn.send({ type: 'closed', reason });
      if (s && s.conn) s.conn.detachRoom();
    });
  }
}

module.exports = { Room, ProtoError, parseProfile, EMOTES, CODE_ALPHABET, NAME_MAX };
