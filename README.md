# Wyrd

A small card game about rows, bonds and bad weather. Play it at https://wyrd.martinteran.me

It borrows the *mechanics* of two-player, three-row, best-of-three card games, but the
setting, cards, factions and art are original.

## How to play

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
- **Sound:** every effect is synthesized live (`sound.js`, WebAudio, no files): cards, spies, medics,
  horns, weather (with a looping ambience while it is up), Wildfire, passing, round and game results.
  Use the 🔊 button and slider under the controls to mute or change the volume (remembered).
  `?seed=123` in the URL makes a game reproducible.

On a touch screen, tap a card once to read it and again to play it.

**Auto-play:** the 🤖 Auto button lets the computer play your turns. Before each move it shows
the card it picked and why (pass, play the cheapest winning card, revive the best unit, ...).
Turn it off at any time to take back control.

## Develop

No build step: open `index.html` in a browser.

```
node test.js         # rules engine tests + 150 AI-vs-AI games
node test-content.js # factions, rally, leaders, deck building, fuzzing, win-rate matrix
node test-art.js     # every card has well-formed art
node test-sound.js   # the synth, with a fake AudioContext
./deploy.sh      # test, then upload to the shared server
```

- `cards.js` — cards, decks, collections, leaders and deck validation (add a card with one line)
- `engine.js` — rules; pure functions, no DOM
- `ai.js` — the opponent
- `art.js` — original inline-SVG card art (`Art.svg(id)`); `art-preview.html` shows all of it
- `sound.js` — synthesized sound effects (`Sound.play(name)`); `sound-preview.html` plays them
- `ui.js`, `style.css`, `index.html` — the browser front end

### UI structure (for the next pass)

`ui.js` is one script with these parts: setup flow (`factionStep` → `leaderStep` → `deckBuilder`,
`pickOpponent()`), rendering (`render()` redraws everything from `state`), the controller `ctl`
(the only code that mutates `state`) with `commit(before)` (sounds + render + what-happens-next),
and the flow (`afterChange`, `aiStep`, `scheduleAuto`). `window.WyrdUI` exposes `getState()`,
`startGame(faction, leader, rival?)` and `pickOpponent()` for tests and later features.
- *Hint button:* call `Ai.decide(state, 0)` and show it with `showDecision(decision)`.
- *Difficulty:* pass `{ level }` to the `Ai.takeTurn` / `Ai.decide` calls in `aiStep` and `scheduleAuto`
  and add the choice to `pickOpponent()` / the setup steps.
- *Online:* replace `ctl` with a controller that sends actions over a socket and feeds the server's
  redacted view to `commit()`; `render()` only needs counts for the opponent's `hand` / `deck`.

## Hosting

Static files, served by the shared Caddy on the `martinteran-server` Lightsail box from
`/srv/wyrd`. The Caddy config lives in the fake-sportsbook repo under `deploy/caddy/`.
