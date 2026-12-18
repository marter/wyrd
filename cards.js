// Card database + deck lists. Pure data, no DOM.
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.Cards = factory();
})(this, function () {
  // Helpers to keep the table below readable.
  const U = (name, power, row, extra = {}) =>
    Object.assign({ kind: 'unit', name, power, row, hero: false, ability: null }, extra);
  const H = (name, power, row, extra = {}) => U(name, power, row, Object.assign({ hero: true }, extra));
  const W = (name, weather) => ({ kind: 'weather', name, weather, power: 0 });

  // ability: 'spy' | 'medic' | 'bond' (needs bond: group) | 'morale'
  const DEFS = {
    // ---- The Marches ----
    kael:       H('Kael Ravenmoor', 15, 'melee'),
    sera:         H('Seraphine Dawnward', 15, 'melee'),
    brannoch:       H('Captain Brannoch', 10, 'melee'),
    ilsa:        H('Ilsa Emberwick', 7, 'melee'),
    morwen:     H('Morwen the Pale', 7, 'ranged', { ability: 'medic' }),
    azure_guard: U('Azure Guard', 4, 'melee', { ability: 'bond', bond: 'azure' }),
    pikeman: U('Levy Pikeman', 1, 'melee', { ability: 'bond', bond: 'pike' }),
    whisperer:     U('Court Whisperer', 4, 'melee', { ability: 'spy' }),
    cutpurse:       U('Cutpurse', 1, 'siege', { ability: 'spy' }),
    dragonbane:     U('Dragonbane Archer', 5, 'ranged', { ability: 'bond', bond: 'archer' }),
    tamsin:        U('Tamsin Thorne', 5, 'ranged'),
    wren:      U('Wren Hollis', 4, 'ranged'),
    ballista:     U('Ballista', 6, 'siege'),
    catapult:     U('Catapult', 8, 'siege', { ability: 'bond', bond: 'catapult' }),
    siege_tower:  U('Siege Tower', 6, 'siege'),
    standard:       U('Standard Bearer', 3, 'siege', { ability: 'morale' }),
    field_medic:  U('Field Medic', 5, 'siege', { ability: 'medic' }),

    // ---- The Wilds ----
    gorrath:     H('Gorrath the Horned', 10, 'melee'),
    hollow_king:        H('The Hollow King', 10, 'melee'),
    maw:       H('Abyssal Maw', 8, 'melee'),
    elder_oak:       H('Elder Oak', 10, 'ranged'),
    ghoul:        U('Ghoul', 1, 'melee', { ability: 'bond', bond: 'ghoul' }),
    imp:       U('Gutter Imp', 2, 'melee', { ability: 'morale' }),
    brute:        U('Antlered Brute', 6, 'melee'),
    werewolf:     U('Werewolf', 5, 'melee'),
    griffin:      U('Griffin', 5, 'melee'),
    blight_maiden:U('Blight Maiden', 5, 'melee'),
    night_stalker:      U('Night Stalker', 5, 'melee', { ability: 'medic' }),
    harpy:        U('Harpy', 2, 'ranged'),
    hag:        U('Marsh Hag', 6, 'ranged', { ability: 'bond', bond: 'hag' }),
    cockatrice:   U('Cockatrice', 5, 'ranged'),
    bog_toad:         U('Bog Toad', 7, 'ranged', { ability: 'spy' }),
    cave_spider:      U('Cave Spider', 4, 'siege', { ability: 'bond', bond: 'spider' }),
    fire_elem:    U('Fire Elemental', 6, 'siege'),
    earth_elem:   U('Earth Elemental', 6, 'siege'),

    // ---- Specials (shared) ----
    horn:   { kind: 'horn', name: "War Horn", power: 0 },
    wildfire: { kind: 'scorch', name: 'Wildfire', power: 0 },
    frost:  W('Hoarfrost', 'melee'),
    fog:    W('Creeping Mist', 'ranged'),
    rain:   W('Downpour', 'siege'),
    clear:  W('Clear Skies', 'clear'),
  };

  const DECKS = {
    north: {
      name: 'The Marches',
      crest: '🦁',
      blurb: 'Tight bonds and siege engines. Strong, steady, hard to burn.',
      cards: {
        kael: 1, sera: 1, brannoch: 1, ilsa: 1, morwen: 1,
        azure_guard: 3, pikeman: 3, whisperer: 1, cutpurse: 1,
        dragonbane: 3, tamsin: 1, wren: 1,
        ballista: 2, catapult: 2, siege_tower: 1, standard: 1, field_medic: 1,
        horn: 1, wildfire: 1, frost: 1, fog: 1, clear: 1,
      },
    },
    monsters: {
      name: 'The Wilds',
      crest: '🐉',
      blurb: 'Swarms and morale. Cheap bodies that snowball when left alone.',
      cards: {
        gorrath: 1, hollow_king: 1, maw: 1, elder_oak: 1,
        ghoul: 3, imp: 3, brute: 1, werewolf: 1, griffin: 1, blight_maiden: 1, night_stalker: 1,
        harpy: 2, hag: 3, cockatrice: 1, bog_toad: 1,
        cave_spider: 3, fire_elem: 1, earth_elem: 1,
        horn: 1, wildfire: 1, frost: 1, rain: 1, clear: 1,
      },
    },
  };

  for (const [key, deck] of Object.entries(DECKS)) {
    for (const id of Object.keys(deck.cards)) {
      if (DEFS[id].kind === 'unit') DEFS[id].faction = key;
    }
  }
  for (const [id, def] of Object.entries(DEFS)) def.id = id;

  // One glyph per card, shown on the card art.
  const ICONS = {
    kael: '🐺', sera: '⚡', brannoch: '🛡️', ilsa: '💫', morwen: '🔮',
    azure_guard: '🗡️', pikeman: '⚔️', whisperer: '🕵️', cutpurse: '🐀',
    dragonbane: '🏹', tamsin: '✨', wren: '🪄', ballista: '🎯', catapult: '☄️',
    siege_tower: '🗼', standard: '🚩', field_medic: '⚕️',
    gorrath: '👹', hollow_king: '💀', maw: '🦑', elder_oak: '🌳', ghoul: '🧟', imp: '👺',
    brute: '🦌', werewolf: '🌕', griffin: '🦅', blight_maiden: '☠️', night_stalker: '🧛',
    harpy: '🦇', hag: '🧙', cockatrice: '🐓', bog_toad: '🐸', cave_spider: '🕷️',
    fire_elem: '🌋', earth_elem: '🪨',
    horn: '📯', wildfire: '🔥', frost: '❄️', fog: '🌫️', rain: '🌧️', clear: '☀️',
  };
  for (const [id, glyph] of Object.entries(ICONS)) DEFS[id].icon = glyph;

  let nextUid = 0;
  const get = (id) => DEFS[id];
  const make = (id) => ({ uid: ++nextUid, id });
  function buildDeck(factionKey) {
    const out = [];
    for (const [id, n] of Object.entries(DECKS[factionKey].cards)) for (let i = 0; i < n; i++) out.push(make(id));
    return out;
  }

  const ABILITY_TEXT = {
    spy: "Spy — Played on your opponent's side of the board. Draw 2 cards.",
    medic: 'Medic — Revive a non-hero unit from your graveyard and play it.',
    bond: 'Tight Bond — Power multiplies by the number of units with the same bond in this row.',
    morale: 'Morale Boost — Every other unit in this row gets +1.',
  };
  function describe(def) {
    const bits = [];
    if (def.kind === 'unit') {
      bits.push(`${def.hero ? 'Hero' : 'Unit'} · ${def.row} · power ${def.power}`);
      if (def.hero) bits.push('Hero — immune to weather, abilities and Wildfire.');
      if (def.ability) bits.push(ABILITY_TEXT[def.ability]);
    } else if (def.kind === 'horn') {
      bits.push("Doubles the power of every non-hero unit in one of your rows. One per row.");
    } else if (def.kind === 'scorch') {
      bits.push('Destroys the strongest non-hero unit(s) on the whole board, yours included.');
    } else if (def.kind === 'weather') {
      bits.push(def.weather === 'clear'
        ? 'Removes all weather effects.'
        : `Sets every non-hero unit in both players' ${def.weather} rows to power 1 until the round ends.`);
    }
    return bits;
  }

  return { DEFS, DECKS, get, make, buildDeck, describe, ABILITY_TEXT };
});
