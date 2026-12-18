# Wyrd

A small card game about rows, bonds and bad weather. Play it at https://wyrd.martinteran.me

It borrows the *mechanics* of two-player, three-row, best-of-three card games, but the
setting, cards, factions and art are original.

## How to play

- Each player starts with 10 cards and you take turns playing one card, or passing.
- Units go in a row (melee, ranged or siege). The round goes to whoever has the higher total
  once both players have passed. Win two of three rounds.
- **Abilities:** *Tight bond* (multiplies with matching units in the row), *Morale* (+1 to the
  rest of the row), *Spy* (lands on the enemy side, you draw 2), *Medic* (revive a unit).
- **Heroes** (gold frame) ignore weather, abilities and Wildfire.
- **Specials:** War Horn (doubles a row), Wildfire (burns the strongest units on the board),
  Hoarfrost / Creeping Mist / Downpour (set a row to 1 for everyone), Clear Skies.

On a touch screen, tap a card once to read it and again to play it.

**Auto-play:** the 🤖 Auto button lets the computer play your turns. Before each move it shows
the card it picked and why (pass, play the cheapest winning card, revive the best unit, ...).
Turn it off at any time to take back control.

## Develop

No build step: open `index.html` in a browser.

```
node test.js     # rules engine tests + 150 AI-vs-AI games
./deploy.sh      # test, then upload to the shared server
```

- `cards.js` — card and deck data (add a card with one line)
- `engine.js` — rules; pure functions, no DOM
- `ai.js` — the opponent
- `ui.js`, `style.css`, `index.html` — the browser front end

## Hosting

Static files, served by the shared Caddy on the `martinteran-server` Lightsail box from
`/srv/wyrd`. The Caddy config lives in the fake-sportsbook repo under `deploy/caddy/`.
