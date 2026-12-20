'use strict';
// Per-seat redacted view of a game state. Pure: never mutates `state`, returns a fresh object.
//
// Shape (everything not listed here is copied through unchanged, so new engine fields just work):
//
//   view.you                       seat this view was made for (0 | 1)
//   view.players[you].hand         Card[]          your own hand, full cards ({uid, id})
//   view.players[1 - you].hand     {count, hidden: true}   opponent hand: size only, no uids
//   view.players[0|1].deck         {count, hidden: true}   both decks: size only
//   view.rs                        removed (RNG state)
//   view.log                       string[] (control characters stripped, capped)
//
// Graveyards, boards, horns, weather, lives, passed, pending, lastRound, winner, leader, ... are public.
// Hidden zones are always non-array objects, visible zones are always arrays, so a client can write
//   const size = (zone) => (Array.isArray(zone) ? zone.length : zone.count);

// Player fields hidden from the opponent / from both players.
const HIDDEN_FROM_OPPONENT = ['hand'];
const HIDDEN_FROM_ALL = ['deck'];
const TOP_LEVEL_STRIPPED = ['rs'];

const zoneSize = (zone) => (Array.isArray(zone) ? zone.length : zone && Number.isInteger(zone.count) ? zone.count : 0);
const placeholder = (zone) => ({ count: zoneSize(zone), hidden: true });

function cleanLine(line) {
  // eslint-disable-next-line no-control-regex
  return String(line).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240);
}

// Log lines are public information by construction (the engine only logs what both players see:
// plays, passes, "drew N" counts, round results). This is the single choke point if that ever changes.
const sanitizeLog = (lines) => (Array.isArray(lines) ? lines.map(cleanLine) : []);

function viewFor(state, seat) {
  if (seat !== 0 && seat !== 1) throw new Error('bad seat');
  const v = JSON.parse(JSON.stringify(state));
  for (const k of TOP_LEVEL_STRIPPED) delete v[k];
  v.you = seat;
  v.players.forEach((p, i) => {
    for (const k of HIDDEN_FROM_ALL) if (k in p) p[k] = placeholder(state.players[i][k]);
    if (i !== seat) for (const k of HIDDEN_FROM_OPPONENT) if (k in p) p[k] = placeholder(state.players[i][k]);
  });
  v.log = sanitizeLog(v.log);
  return v;
}

module.exports = { viewFor, sanitizeLog, zoneSize };
