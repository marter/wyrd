# Wyrd online protocol

Transport: one WebSocket per player at `/ws`, text frames only, each frame one JSON object with a string
`type`. Max frame 4096 bytes (larger frames close the socket with code 1009). Max 20 messages/s sustained
(burst 30) per connection; excess messages get `error` `rate_limited` and are dropped.

The server is authoritative. It owns the RNG seed (never taken from clients), applies actions only for the
seat that owns the turn (or the pending choice), applies them to a clone of the state and commits only on
success, and sends every seat a **redacted view** after every change.

Seat 0 is the room creator, seat 1 the joiner; the seat comes from the connection, never from a payload.
Who moves first is decided by the engine from the seed; a rematch re-rolls the seed until the other seat starts.

## Client to server

| message | fields | notes |
|---|---|---|
| `create` | `name?` (string, max 20), `faction`, `leader?`, `deck?` | makes a room; replies `joined` |
| `join` | `code`, `name?`, `faction`, `leader?`, `deck?` | code is 4 chars, case-insensitive; game starts when seat 1 joins. If both players chose the same name (ignoring case), the joiner appears as `<name> (2)` in the game |
| `reconnect` | `code`, `token` | resume a seat; replies `joined` (`resumed:true`), `opponent`, `state` |
| `action` | `action` | `{type:'pass'}`, `{type:'play', card, row?}`, `{type:'leader', row?}`; passed straight to `Engine.act` |
| `medic` | `uid` (integer or null) | resolves `view.pending` (medic or leader revive) via `Engine.resolveMedic` |
| `ready` | | between rounds; when both seats are ready (or after 15 s) the next round starts |
| `rematch` | `faction?`, `leader?`, `deck?`, `name?` | after `gameOver`; both seats must send it; may change faction/leader/deck |
| `emote` | `id` | one of `hello gg nice oops thanks hurry wow sorry`; relayed to the opponent, max 1 per 800 ms |
| `claim` | | opponent has been disconnected for at least `FORFEIT_MS` (90 s): win by forfeit |
| `leave` | | leave for good; the room is destroyed and the opponent gets `closed` |
| `ping` | | app-level keepalive; replies `pong` |

`leader` is an id from `Cards.LEADERS` that belongs to the faction. `deck` is `{cardId: count}` (the engine's
`buildDeckFromCounts` format), validated with `Cards.validateDeck`. Both are passed to `Engine.newGame` as
`decks[seat]` / `leaders[seat]`. Invalid values fail `create`/`join` with `bad_leader` / `bad_deck`.
Action objects may only contain `[a-z]{1,16}` keys with string (max 32 chars) / finite number / boolean / null
values, and `type` must be `pass`, `play` or `leader`.

## Server to client

`joined`  `{type, code, seat, token, resumed}` - keep `token` secret; it is the only way back into the seat.
The client stores `{code, token, seat}` in sessionStorage.

`opponent`  `{type, present, connected, name, faction, leader, awayMs, claimInMs}`
`present:false` while waiting for a friend. `connected:false` means "away". `claimInMs` is null unless the
game is in progress and the opponent is away; it is the remaining time before `claim` is allowed (0 = allowed
now). The server re-sends `opponent` when that timer expires.

`state`  `{type, code, you, seq, view, events, wait}`
- `you`: this client's seat. `seq`: increases with every state change in the room.
- `view`: the redacted state, see below. `events`: log lines produced by this change (already in `view.log`).
- `wait`: `{ready:[bool,bool], rematch:[bool,bool], readyMs}`; `readyMs` is the time left until the next round
  starts on its own while `view.phase==='roundOver'`, else null.

`error`  `{type, code, message}` sent to the offending connection only. Codes: `bad_message`, `bad_name`,
`bad_faction`, `bad_leader`, `bad_deck`, `rate_limited`, `no_such_room`, `room_full`, `bad_token`,
`already_in_room`, `not_in_room`, `no_game`, `not_your_turn`, `pending_choice`, `illegal` (engine said no),
`too_early`, `server_busy`, `internal`.
An error never changes the game state and never produces a `state` broadcast.

`emote`  `{type, id, from}` `closed`  `{type, reason}` with reason `opponent_left`, `idle`, `abandoned`,
`replaced` (the seat was taken over by a newer connection; the old socket is closed with code 4000) or
`server_shutdown`. After `closed` the connection is free to `create`/`join` again. `pong`  `{type}`.

## The redacted view

`view` is the engine state (`Engine.newGame` shape) with these changes, everything else is copied as is:

```
view.you                       0 | 1, the seat this view is for
view.rs                        removed
view.players[you].hand         Card[]                  your own hand, full {uid, id}
view.players[1-you].hand       {count: n, hidden: true}   opponent hand: size only, no uids/ids
view.players[0|1].deck         {count: n, hidden: true}   both decks: size only
view.log                       string[] (max 80, control chars stripped)
```

Rule for clients: a hidden zone is an object, a visible zone is an array; zone size is
`Array.isArray(z) ? z.length : z.count`. `Net.hydrate(view)` converts hidden zones to arrays of placeholder cards
`{uid: <negative>, id: null, hidden: true}` so engine helpers (`Engine.legalActions`, `Engine.total`, ...) and
existing render code keep working. Boards, graveyards, horns, weather, lives, passed, turn, round, phase,
pending, lastRound, winner, leader (`{id, used, seen?}`) are public. `view.forfeit = {by: seat}` is present
after a forfeit. `leader.seen` (Spymaster peek) deliberately shows the peeked cards.

## Flows

Create/join: `create` -> `joined`, `opponent{present:false}` ... friend `join`s -> creator gets
`opponent{present:true}` + `state`; joiner gets `joined`, `opponent`, `state`.

Turns: the seat with `view.turn === you && !view.pending` sends `action`. If `view.pending.player === you` it
sends `medic` instead. Everyone gets `state` after each accepted message.

Rounds: when `view.phase==='roundOver'` both sides show the result (`view.lastRound`) and send `ready`;
the next round starts as soon as both did, or after `wait.readyMs` (15 s). Every `ready` also broadcasts `state`
so you can show "opponent is ready". When `view.phase==='gameOver'` (`view.winner` = 0, 1 or -1 for a draw)
send `rematch`; when both did, a new game starts (`state` with round 1 and a fresh log).

Reconnect: the socket drops -> the opponent gets `opponent{connected:false}`. Reconnect with `reconnect`;
the other side gets `opponent{connected:true}`. After 90 s away the opponent may send `claim`; the game ends
as `gameOver` with `view.winner = claimer` and `view.forfeit`. Rooms with no activity for 30 min, or with
nobody connected for 10 min, are removed.

Limits (env): `MAX_ROOMS` 200, `MAX_CONN_PER_IP` 8, `JOIN_FAIL_LIMIT` 10 failed join/reconnect attempts per
IP per minute, `READY_MS`, `FORFEIT_MS`, `IDLE_MS`, `ABANDON_MS`, `LOBBY_MS` (connection that never joins a room
is closed after 2 min), `HEARTBEAT_MS` (ws ping every 25 s, dead sockets terminated).
