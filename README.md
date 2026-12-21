# Wyrd

A small card game about rows, bonds and bad weather. Play it at https://wyrd.martinteran.me

It borrows the *mechanics* of two-player, three-row, best-of-three card games, but the
setting, cards, factions and art are original.

## How to play

New here? Press **📖 How to play** on the first screen (it is highlighted on your first visit; the game never
forces it) for a guided tutorial, or open the **📜 Rules** cheat-sheet from the first screen or the **?** button in a game.

- Each player starts with 10 cards and you take turns playing one card, or passing.
- Units go in a row (melee, ranged or siege). The round goes to whoever has the higher total
  once both players have passed. Win two of three rounds.
- **Factions:** The Marches (tight bonds, siege), The Wilds (swarms, morale) and The Gilded Court
  (spies and retinues).
- **Abilities:** *Tight bond* (multiplies with matching units in the row), *Morale* (+1 to the
  rest of the row), *Spy* (lands on the enemy side, you draw 2), *Medic* (revive a unit),
  *Rally* (playing one unit also brings every other unit of its rally group from your hand and
  deck onto the board, each in its own row).
- **Heroes** (gold frame) ignore weather, abilities and Wildfire.
- **Specials:** War Horn (doubles a row), Wildfire (burns the strongest units on the board),
  Hoarfrost / Creeping Mist / Downpour (set a row to 1 for everyone), Clear Skies.
- **Leaders:** each faction has three leaders; you bring one. Once per game, instead of playing a
  card, you may use its ability (this ends your turn). Marshal Edda Holt: free War Horn.
  Warden Tobias Reeve: clear all weather. Quartermaster Hale: draw a card.
  The Grove Mother: revive any non-hero unit of your choice. The Winter Witch: set weather on a
  row. The Devourer / The Quiet Knife: destroy the strongest non-hero unit(s) in an enemy row
  worth 10+. The Spymaster: see 3 random cards in the enemy hand, then draw a card.
  Lord Saboteur: destroy an enemy War Horn. A leader that has nothing to do isn't offered.

### Tutorial and rules cheat-sheet

The tutorial is ten short lessons (about 4 minutes) played on the real board with the real cards, sounds and
animations, but on staged, fully scripted situations: no randomness, and the opponent plays predefined moves after a
short pause (never the AI). Each lesson teaches one idea: the goal and lives, playing a card, passing and rounds,
heroes, tight bond and morale, weather, War Horn and Wildfire, spies and medics, leaders, and the tools (Hint, Auto,
difficulty, deck builder, online play).

- A **coach panel** gives a title, one to three plain sentences and, on action steps, an instruction ("Play the Azure
  Guard next to the other two"). It sits in its own column on a wide desktop, in a column on the right in landscape and
  in a bottom sheet on phones, so it never covers what it points at. The thing to look at or use is spotlighted with a
  pulsing warm outline (hints are blue); the board shrinks to fit.
- A step only advances when you do the one required thing. Anything else is blocked with a friendly nudge ("Not that one.
  Play the highlighted Tamsin Thorne.") and a shake. After each action the coach states the consequence in numbers
  ("+20. Your three Azure Guards now bond: 4 × 3 = 12 each, 36 in all.") and then the scripted opponent answers.
- **Next** (explanations and finished steps), **Back** (restarts the step, or goes to the previous one), **Skip lesson**,
  **Exit** (asks first if you are part-way). Hint, Auto, Pass and the leader button only work when a step asks for them.
- Finishing (or reaching the end screen) sets `wyrd.tutorialDone` in `localStorage`, which only decides whether the first
  screen nudges you toward the tutorial. Exit and the normal setup screen come back cleanly (all timers are cleared).
- The tutorial can only be started from the setup screens (or from the cheat-sheet in a game against the computer, which
  asks before leaving the game), never during an online match, so it cannot disturb a connection.

The **Rules** cheat-sheet (one modal with tabs: Goal, Rows, Abilities, Specials, Leaders, Houses, Tips) is generated from
`cards.js` and `engine.js` (ability texts, card descriptions, all nine leaders, the three houses with their deck stats,
hand size, deck-builder limits), so it cannot drift from the rules. Press Esc or Close to dismiss it.

### Starting a game

Pick your house, then your leader, then **Play** (or **Edit deck** first). Your opponent is a
random rival house with a random leader. The game remembers your last house, leader and custom
decks in the browser (`localStorage`; it works without it too).

- **Your leader** sits in your panel (the opponent's is in theirs). It glows when you can use it;
  hover it (or tap it once on a touch screen) to read it, click it (tap again) to use it. If it
  needs a row, the legal rows light up (enemy rows for The Devourer, The Quiet Knife and
  Lord Saboteur) and you click one. It greys out once used. The Grove Mother's revival can't be
  declined. After The Spymaster acts, the cards it saw are listed under "Seen in their hand".
- **Deck builder:** a custom deck needs at least 22 unit cards and at most 10 specials. Each card
  is limited by the faction's collection (its premade deck plus a few extra copies/cards, the
  neutral units and the shared specials); heroes have no limit beyond that. The builder shows the
  collection grouped as Heroes / Units / Specials / Neutral with − / + counts, a live summary (units,
  specials, total power, heroes) and plain-English errors; **Save** is disabled while the deck is
  invalid. Tap or hover a card to read it. Custom decks are stored per faction; the opponent
  always plays its premade deck. In code: `Cards.validateDeck`, `Engine.newGame({ decks, leaders })`.
- **Winning new cards:** every house has 5 unlockable cards (3 common, 1 rare, 1 legendary hero; `Cards.UNLOCKS`).
  Each game you win against the computer drops one at random for the house you played, weighted by rarity and by the
  opponent's level (Easy mostly commons, Hard many more rares and legendaries; `Cards.REWARD_ODDS`). The victory screen
  shows the card; it is then in that house's collection in the deck builder (marked with a gold glow), up to its copy
  limit, and a card you already own the maximum of is never dropped again. Online and tutorial wins give nothing.
  **📚 Collection** (on the leader step, and on the victory screen) lists a house's unlockable cards by rarity: the
  ones you own with their copies (tap or hover to read), the rest as face-down `?` silhouettes with how to get them.
  Owned cards are stored in the browser (`wyrd.owned`); the online server trusts them (there are no accounts), and the
  engine plays any real card. In code: `Cards.rollReward`, `Cards.collection(faction, owned)`, `Cards.validateDeck(faction, counts, owned)`.
- **Sound:** every effect is synthesized live (`sound.js`, WebAudio, no files): cards, spies, medics,
  horns, weather (with a looping ambience while it is up), Wildfire, passing, round and game results.
  Use the 🔊 button and slider under the controls to mute or change the volume (remembered).
  `?seed=123` in the URL makes a game reproducible.

On a touch screen, tap a card once to read it and again to play it.

**Auto-play:** the 🤖 Auto button lets the computer play your turns. Before each move it shows
the card it picked and why (pass, play the cheapest winning card, revive the best unit, ...).
Turn it off at any time to take back control. Auto-play always uses the strongest ("hard") AI so you
see the best decisions; the difficulty you chose only controls your opponent.

**Hint:** the 💡 Hint button (next to Auto, on your turn or while choosing a unit to revive) asks the
strongest AI what it would do and shows the move with a plain-English reason, *without playing it*.
The suggested card pulses in your hand (for a pass the Pass button pulses; for a leader the leader button
and, if it needs one, the target row; for a revive the unit in the picker). Click **Play it** in the hint
panel or just play yourself; the hint disappears as soon as the game state changes. Hints always use the hard
level whatever the opponent's difficulty, are not counted for anything, and are off in online games.

### Difficulty

Pick **Easy / Normal / Hard** on the leader screen (remembered). It only changes the opponent, which is shown
as "Opponent · Hard" in its panel.

- **Easy** — greedy and forgiving: throws its strongest card at the problem, passes early, never uses its
  leader and never bluffs.
- **Normal** — the classic heuristic: plays the cheapest card that improves the position, saves heroes, passes
  when well ahead and uses its leader when it clearly pays off.
- **Hard** — plans: it samples what you could be holding (from public information only: what has been played,
  the faction's deck and hand sizes), tries every sensible move on those worlds, plays the round out with a
  fast model of you and scores where that leaves the *game* (lives, cards in hand, leader). That is why it can
  give up a round on purpose, hold heroes and weather until they matter, and pass while ahead.

### Playing online (2 players)

Choose **🌐 Play online** on the first screen, then your house and leader (your custom deck is used), type a
name (remembered, up to 20 characters) and either:

- **Create room** — you get a 4-character code, a copy button and an invite link (`?room=CODE`, which opens
  the game with the join already filled in). Wait for your friend; Cancel closes the room.
- **Join with code** — type the code from your friend.

The server is authoritative and sends each player only what they may see: you never get the opponent's hand
or either deck, just counts. Between rounds both players press **Ready** (or the next round starts after about
15 s); after the game, **Rematch** needs both. The emote button (💬) sends a quick "GG" / "Nice!" bubble. If your
connection drops the game reconnects by itself, a refresh resumes the match, and if your opponent stays away for
90 s you can **Claim win**. **Leave** (with a confirmation) ends the match for both. Hints, auto-play and
difficulty are off online.

Where the server lives: on the deployed site the client connects to `wss://<host>/ws`; from `file://` or
`localhost` it connects to `ws://localhost:8787`. Add `?server=ws://localhost:8799` (only `ws:` / `wss:`
are accepted) to point it somewhere else. If nothing answers within about 6 s the game says online play is
unavailable and you can still play the computer.

To run the server locally:

```
cd server && npm install && npm start      # listens on :8787 (PORT=8799 npm start to change it)
```

then open `index.html` in two browser windows and play. `file://` pages are allowed by the default
`ALLOWED_ORIGINS`. The wire protocol is in `server/PROTOCOL.md`; putting it on the shared box is described in
`server/DEPLOY.md`.

## Develop

No build step: open `index.html` in a browser (online play additionally needs the server, see above).

```
node test.js         # rules engine tests + 150 AI-vs-AI games
node test-content.js # factions, rally, leaders, deck building, fuzzing, win-rate matrix
node test-tutorial.js # tutorial lessons (every lesson completable, deterministic, strict) and the cheat-sheet data
node test-art.js     # every card has well-formed art
node test-sound.js   # the synth, with a fake AudioContext
node test-net.js     # browser net client vs a fake socket (and the real server if server/node_modules exists)
WYRD_QUICK=1 node test-ai.js    # the three AI levels
(cd server && npm install && npm test)   # server tests
./deploy.sh      # test, then upload the static client (not server/, tests, previews) to the shared server
```

- `cards.js` — cards, decks, collections, leaders and deck validation (add a card with one line)
- `engine.js` — rules; pure functions, no DOM
- `ai.js` — the opponent: `Ai.decide(state, p, {level})` (plan a move + reason, no side effects), `Ai.apply`,
  `Ai.takeTurn`, `Ai.LEVELS`
- `tutorial.js` — the tutorial as pure data (`Tutorial.lessons`, staged states, scripted opponent), its runner
  (`Tutorial.createRunner()`, `Tutorial.stateAt(lesson, step)`) and the cheat-sheet content (`Tutorial.rules()`); loads in Node too
- `net.js` — browser client for the game server (`Net.connect`, `Net.hydrate`, saved session); also loads in Node
- `server/` — the authoritative WebSocket server (reuses `cards.js` and `engine.js`)
- `art.js` — original inline-SVG card art (`Art.svg(id)`); `art-preview.html` shows all of it
- `sound.js` — synthesized sound effects (`Sound.play(name)`); `sound-preview.html` plays them
- `ui.js`, `style.css`, `index.html` — the browser front end

### UI structure (for contributors)

`ui.js` is one script with these parts: setup flow (`factionStep` → `leaderStep` → `deckBuilder`; the leader step
has the difficulty selector locally and the name / create / join buttons online; `pickOpponent()` is the single
place that picks the computer's faction, leader and level), rendering (`render()` redraws everything from `state`),
the controllers, hints, the flow, and the online lobby.

**Controllers.** `ctl` is either the `LocalController` (engine + computer) or the `RemoteController` (a `Net`
client), and controllers are the only code that changes `state`. Both have `act(action)`, `medic(uid)`,
`nextRound()` and `next()` (what happens after a change); `async` tells `humanAct()` whether the change has
already happened:

- *Local:* `act` calls `Engine.act` right away, then `commit(before)` plays the sounds, renders and calls
  `ctl.next()` (`afterChangeLocal`: round overlay, medic picker, or `aiStep` which calls
  `Ai.takeTurn(state, OPP, { level })` after a short delay).
- *Remote:* `act` sends `net.action(...)` and waits. The server answers with the redacted view, which
  `Net.hydrate` turns into an engine-shaped state; `onRemoteState` then does the same before/after
  `commit()` (so sounds still work) and `afterChangeRemote` shows the round / game-over overlay (Ready, Rematch,
  countdown from `wait.readyMs`) or the medic picker. `ME` is a variable (the seat the server assigned), opponent
  hands and both decks are placeholder cards (`{uid < 0, id: null, hidden: true}`) that are only ever counted,
  never looked up.

`commit(before, opts)` is the hand-off for both: it diffs `snap(before)` and `snap(state)` for sounds, redraws
and asks the controller what comes next. `showDecision(decision, opts)` renders an AI decision in the preview
panel (hints and auto-play), `humanAct(action)` and `resolveMedic(uid)` are what clicks call. Online UI lives in
the last section (`beginOnline`, `resumeOnline`, `lobbyScreen`, `joinScreen`, `onRemoteState`, banners, emotes).
`window.WyrdUI` exposes `getState()`, `startGame(faction, leader, rival?)` (rival may carry a `level`),
`pickOpponent()`, `getHint()`, `getLevel()`, `getMode()`, `getSeat()`, `startTutorial(lesson?)`, `isTutorial()` and
`getTutorial()` for tests.

**Tutorial.** `TutorialController` is a third controller (`kind: 'tutorial'`): `act`/`medic`/`nextRound` first ask the runner
(`run.check(action, state)`) whether the current lesson step allows the action, otherwise they throw an error flagged
`tutorial` that `fail()` turns into a nudge. After each change `ctl.next()` runs `tutAfterChange()`: it asks the runner whether
the step is complete (`expect(state, before)`), then schedules whatever comes next (round overlay, revive picker, or the
scripted opponent move via `run.opponentAction(state)`). All timers live on `tut` and are cleared by `tutTeardown()`.
`tutAfterRender()` (called at the end of `render()` and when an overlay opens) puts the spotlight classes on the elements named by
the step's `focus` keys (`hand:<card id>`, `row:me:melee`, `rowscore:opp`, `total:me`, `gems:opp`, `leader:me`, `pass`,
`picker:<card id>`, ...), using `data-cid` / `data-side` / `data-row` attributes on cards and rows. "Back" rebuilds a step's
board with `Tutorial.stateAt`, which replays the earlier steps' ideal moves on the engine. In a lesson, a step is an info step
(`text`, `focus`) or an action step (`task`, `allowed`, `expect`, `ideal`, `result`, `reply`, `replyNote`, `then`, `auto`).

Browser storage: `wyrd.setup` (faction, leaders, level) and `wyrd.decks` and `wyrd.owned` and `wyrd.name` and `wyrd.tutorialDone` in `localStorage`;
the online session `{code, token, seat}` in `sessionStorage` (per tab, so a refresh resumes the match).

## Hosting

Static files, served by the shared Caddy on the `martinteran-server` Lightsail box from
`/srv/wyrd`. The Caddy config lives in the fake-sportsbook repo under `deploy/caddy/`. `./deploy.sh` uploads the
client (including `net.js` and `tutorial.js`) and leaves out `server/`, the tests, the `*-preview.html` pages and the docs.

Online play needs the game server running next to Caddy and `/ws` proxied to it; until that is done the deployed
game shows "online play isn't available right now". See `server/DEPLOY.md` for the steps.
