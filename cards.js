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

  // ability: 'spy' | 'medic' | 'bond' (needs bond: group) | 'morale' | 'rally' (needs rally: group)
  const DEFS = {
    // ---- The Marches ----
    kael:       H('Kael Ravenmoor', 15, 'melee'),
    sera:         H('Seraphine Dawnward', 13, 'melee'),
    brannoch:       H('Captain Brannoch', 9, 'melee'),
    ilsa:        H('Ilsa Emberwick', 7, 'melee'),
    morwen:     H('Morwen the Pale', 7, 'ranged', { ability: 'medic' }),
    azure_guard: U('Azure Guard', 4, 'melee', { ability: 'bond', bond: 'azure' }),
    pikeman: U('Levy Pikeman', 1, 'melee', { ability: 'bond', bond: 'pike' }),
    whisperer:     U('Court Whisperer', 4, 'melee', { ability: 'spy' }),
    cutpurse:       U('Cutpurse', 1, 'siege', { ability: 'spy' }),
    dragonbane:     U('Dragonbane Archer', 4, 'ranged', { ability: 'bond', bond: 'archer' }),
    tamsin:        U('Tamsin Thorne', 5, 'ranged'),
    wren:      U('Wren Hollis', 4, 'ranged'),
    ballista:     U('Ballista', 6, 'siege'),
    catapult:     U('Catapult', 6, 'siege', { ability: 'bond', bond: 'catapult' }),
    siege_tower:  U('Siege Tower', 6, 'siege'),
    standard:       U('Standard Bearer', 3, 'siege', { ability: 'morale' }),
    field_medic:  U('Field Medic', 5, 'siege', { ability: 'medic' }),

    // ---- The Wilds ----
    gorrath:     H('Gorrath the Horned', 14, 'melee'),
    hollow_king:        H('The Hollow King', 13, 'melee'),
    maw:       H('Abyssal Maw', 12, 'melee'),
    elder_oak:       H('Elder Oak', 14, 'ranged'),
    ghoul:        U('Ghoul', 1, 'melee', { ability: 'bond', bond: 'ghoul' }),
    imp:       U('Gutter Imp', 2, 'melee', { ability: 'morale' }),
    brute:        U('Antlered Brute', 6, 'melee'),
    werewolf:     U('Werewolf', 6, 'melee'),
    griffin:      U('Griffin', 6, 'melee'),
    blight_maiden:U('Blight Maiden', 6, 'melee'),
    night_stalker:      U('Night Stalker', 6, 'melee', { ability: 'medic' }),
    harpy:        U('Harpy', 4, 'ranged'),
    hag:        U('Marsh Hag', 7, 'ranged', { ability: 'bond', bond: 'hag' }),
    cockatrice:   U('Cockatrice', 6, 'ranged'),
    bog_toad:         U('Bog Toad', 8, 'ranged', { ability: 'spy' }),
    cave_spider:      U('Cave Spider', 5, 'siege', { ability: 'bond', bond: 'spider' }),
    fire_elem:    U('Fire Elemental', 6, 'siege'),
    earth_elem:   U('Earth Elemental', 6, 'siege'),

    // ---- The Gilded Court ----
    champion:   H('Sir Aldric Vane', 10, 'melee'),
    duchess:    H('Duchess Corvane', 10, 'ranged'),
    chancellor: H('The Masked Chancellor', 8, 'siege'),
    almoner:    H('Almoner Teris', 6, 'ranged', { ability: 'medic' }),
    courtier:   U('Honeyed Courtier', 4, 'melee', { ability: 'spy' }),
    envoy:      U('Silken Envoy', 5, 'ranged', { ability: 'spy' }),
    informant:  U('Alley Informant', 3, 'siege', { ability: 'spy' }),
    poisoner:   U('The Cupbearer', 6, 'melee', { ability: 'spy' }),
    halberdier: U('Gilded Halberdier', 2, 'melee', { ability: 'rally', rally: 'halberd' }),
    crossbow:   U('Livery Crossbow', 2, 'ranged', { ability: 'rally', rally: 'crossbow' }),
    culverin:   U('Gilded Culverin', 3, 'siege', { ability: 'rally', rally: 'culverin' }),
    duelist:    U('Silver Duelist', 5, 'melee'),
    physician:  U('Court Physician', 4, 'ranged', { ability: 'medic' }),
    herald:     U('Royal Herald', 2, 'siege', { ability: 'morale' }),
    jester:     U('Court Jester', 3, 'melee'),
    mortar:     U('Gilded Mortar', 5, 'siege'),
    falconer:   U('Royal Falconer', 5, 'ranged'),
    sentinel:   U('Tower Sentinel', 5, 'melee'),
    bravo:      U('Hired Bravo', 5, 'melee'),
    chambermaid:U('Whispering Maid', 2, 'ranged', { ability: 'spy' }),

    // ---- extra collection cards (not in the premade decks) ----
    lancer:     U('Ironvale Lancer', 6, 'melee'),
    scout:      U('Marcher Scout', 4, 'ranged'),
    boar:       U('Tusked Boar', 5, 'melee'),
    wyvern:     U('Cliff Wyvern', 6, 'ranged'),

    // ---- Unlockable cards: not in the base collection; found by winning games (see UNLOCKS) ----
    drummer:    U('Marcher Drummer', 2, 'melee', { ability: 'morale' }),
    vanguard:   U('Azure Vanguard', 5, 'melee', { ability: 'bond', bond: 'azure' }),
    surgeon:    U('Battle Surgeon', 3, 'ranged', { ability: 'medic' }),
    trebuchet:  U('Great Trebuchet', 9, 'siege'),
    isolde:     H('Dame Isolde Fenn', 11, 'siege'),
    howler:     U('Moonlit Howler', 3, 'melee', { ability: 'morale' }),
    ghoul_alpha:U('Ghoul Alpha', 3, 'melee', { ability: 'bond', bond: 'ghoul' }),
    spore_seer: U('Spore Seer', 3, 'ranged', { ability: 'medic' }),
    troll:      U('Cave Troll', 9, 'siege'),
    wyrm:       H('The Ashen Wyrm', 12, 'siege'),
    sergeant:   U('Halberd Sergeant', 3, 'melee', { ability: 'rally', rally: 'halberd' }),
    page:       U('Gilded Page', 2, 'ranged', { ability: 'morale' }),
    seneschal:  U('Court Seneschal', 3, 'siege', { ability: 'medic' }),
    double_agent: U('Double Agent', 7, 'siege', { ability: 'spy' }),
    almeric:    H('Grand Duke Almeric', 11, 'ranged'),

    // ---- Neutral (any faction may field these) ----
    sellsword:  U('Wandering Sellsword', 5, 'melee'),
    hedge_witch:U('Hedge Witch', 3, 'ranged', { ability: 'medic' }),
    bard:       U('Roadside Bard', 2, 'siege', { ability: 'morale' }),
    nameless:   H('The Nameless Knight', 8, 'melee'),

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
    court: {
      name: 'The Gilded Court',
      crest: '👑',
      blurb: 'Spies and retinues. Plant agents, draw deep, and rally whole households onto the board.',
      cards: {
        champion: 1, duchess: 1, chancellor: 1, almoner: 1,
        courtier: 1, envoy: 1, informant: 1, poisoner: 1,
        halberdier: 3, crossbow: 3, culverin: 2,
        duelist: 1, physician: 1, herald: 1, jester: 2, mortar: 1, falconer: 1, sentinel: 2,
        horn: 1, wildfire: 1, fog: 1, rain: 1, clear: 1,
      },
    },
  };
  DECKS.north.leaders = ['marshal', 'warden', 'quartermaster'];
  DECKS.monsters.leaders = ['grove_mother', 'winter_witch', 'devourer'];
  DECKS.court.leaders = ['spymaster', 'saboteur', 'quiet_knife'];

  // Extra cards each faction may add to a custom deck, and higher copy limits for
  // cards in the premade deck: { id: maxCopies }.
  const EXTRA = {
    north: { azure_guard: 4, pikeman: 4, dragonbane: 4, ballista: 3, lancer: 2, scout: 2 },
    monsters: { ghoul: 4, imp: 4, hag: 4, cave_spider: 4, harpy: 3, boar: 2, wyvern: 1 },
    court: { courtier: 3, halberdier: 4, crossbow: 4, culverin: 3, jester: 3, bravo: 2, chambermaid: 2 },
  };
  // Cards a player earns by winning games with that faction: { id: { max copies, rarity } }.
  // They are not in collection() until owned (see collection(f, owned) and rollReward).
  const UNLOCKS = {
    north: {
      drummer:   { max: 2, rarity: 'common' },
      vanguard:  { max: 2, rarity: 'common' },
      surgeon:   { max: 2, rarity: 'common' },
      trebuchet: { max: 1, rarity: 'rare' },
      isolde:    { max: 1, rarity: 'legendary' },
    },
    monsters: {
      howler:      { max: 2, rarity: 'common' },
      ghoul_alpha: { max: 2, rarity: 'common' },
      spore_seer:  { max: 2, rarity: 'common' },
      troll:       { max: 1, rarity: 'rare' },
      wyrm:        { max: 1, rarity: 'legendary' },
    },
    court: {
      sergeant:     { max: 2, rarity: 'common' },
      page:         { max: 2, rarity: 'common' },
      seneschal:    { max: 2, rarity: 'common' },
      double_agent: { max: 1, rarity: 'rare' },
      almeric:      { max: 1, rarity: 'legendary' },
    },
  };
  // Chance (relative weights) of each rarity for a win against each computer level.
  const REWARD_ODDS = {
    easy:   { common: 80, rare: 18, legendary: 2 },
    normal: { common: 62, rare: 30, legendary: 8 },
    hard:   { common: 45, rare: 38, legendary: 17 },
  };
  // Units any faction can field, and shared specials, with their copy limits.
  const NEUTRAL = { sellsword: 2, hedge_witch: 1, bard: 2, nameless: 1 };
  const SPECIALS = { horn: 3, wildfire: 2, frost: 3, fog: 3, rain: 3, clear: 2 };

  // Custom-deck rules. Heroes have no count cap of their own (each is limited by its
  // collection limit). minUnits also guarantees a deck deep enough for a 10-card hand plus draws.
  const DECK_RULES = { minUnits: 22, maxSpecials: 10 };

  for (const [key, deck] of Object.entries(DECKS)) {
    for (const id of Object.keys(deck.cards)) {
      if (DEFS[id].kind === 'unit') DEFS[id].faction = key;
    }
  }
  for (const [key, extra] of Object.entries(EXTRA)) {
    for (const id of Object.keys(extra)) {
      if (DEFS[id].kind === 'unit' && !DEFS[id].faction) DEFS[id].faction = key;
    }
  }
  for (const [key, pool] of Object.entries(UNLOCKS)) {
    for (const [id, u] of Object.entries(pool)) { DEFS[id].faction = key; DEFS[id].rarity = u.rarity; }
  }
  for (const id of Object.keys(NEUTRAL)) DEFS[id].faction = 'neutral';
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
    champion: '⚜️', duchess: '👸', chancellor: '🎭', almoner: '🕊️', courtier: '🍷', envoy: '💌',
    informant: '🗝️', poisoner: '🧪', halberdier: '🔱', crossbow: '🪶', culverin: '💣',
    duelist: '🤺', physician: '💉', herald: '📜', jester: '🃏', mortar: '🧨', falconer: '🦜',
    sentinel: '🏰', bravo: '🥊', chambermaid: '🧹',
    lancer: '🐎', scout: '🔭', boar: '🐗', wyvern: '🐲',
    drummer: '🥁', vanguard: '🔰', surgeon: '🩺', trebuchet: '🏗️', isolde: '🌟',
    howler: '🌙', ghoul_alpha: '🦴', spore_seer: '🍄', troll: '🧌', wyrm: '🦎',
    sergeant: '🪖', page: '🎀', seneschal: '📚', double_agent: '🕶️', almeric: '🏆',
    sellsword: '🪙', hedge_witch: '🌿', bard: '🎶', nameless: '🕯️',
    horn: '📯', wildfire: '🔥', frost: '❄️', fog: '🌫️', rain: '🌧️', clear: '☀️',
  };
  for (const [id, glyph] of Object.entries(ICONS)) DEFS[id].icon = glyph;

  // ---- Leaders: one once-per-game ability each, used instead of playing a card. ----
  // effect is interpreted by the engine (see Engine.leaderActions).
  const LEADERS = {
    marshal:      { id: 'marshal', name: 'Marshal Edda Holt', icon: '🎖️', faction: 'north', effect: 'horn',
                    text: 'Raise a free War Horn over one of your rows.' },
    warden:       { id: 'warden', name: 'Warden Tobias Reeve', icon: '🛡️', faction: 'north', effect: 'clear',
                    text: 'Clear all weather from the board.' },
    quartermaster:{ id: 'quartermaster', name: 'Quartermaster Hale', icon: '📦', faction: 'north', effect: 'draw',
                    text: 'Draw a card from your deck.' },
    grove_mother: { id: 'grove_mother', name: 'The Grove Mother', icon: '🌿', faction: 'monsters', effect: 'revive',
                    text: 'Revive any non-hero unit from your graveyard and play it.' },
    winter_witch: { id: 'winter_witch', name: 'The Winter Witch', icon: '🌨️', faction: 'monsters', effect: 'weather',
                    text: 'Bring bad weather down on a row of your choice, for both players.' },
    devourer:     { id: 'devourer', name: 'The Devourer', icon: '👁️', faction: 'monsters', effect: 'scorchRow',
                    text: "Destroy the strongest non-hero unit(s) in one enemy row, if that row totals 10 or more." },
    spymaster:    { id: 'spymaster', name: 'The Spymaster', icon: '🔍', faction: 'court', effect: 'peek',
                    text: "Reveal 3 random cards from the opponent's hand, then draw a card." },
    saboteur:     { id: 'saboteur', name: 'Lord Saboteur', icon: '🧯', faction: 'court', effect: 'breakHorn',
                    text: "Destroy the War Horn over one of the opponent's rows." },
    quiet_knife:  { id: 'quiet_knife', name: 'The Quiet Knife', icon: '🗡️', faction: 'court', effect: 'scorchRow',
                    text: "Destroy the strongest non-hero unit(s) in one enemy row, if that row totals 10 or more." },
  };
  const leaderFor = (factionKey) => DECKS[factionKey].leaders.map((id) => LEADERS[id]);
  const leader = (id) => LEADERS[id];

  // ---- Deck building ----
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const factionKeys = () => Object.keys(DECKS);
  const isSpecial = (d) => d.kind !== 'unit';

  // { id: maxCopies } for every card this faction may put in a deck. `owned` ({ id: copies }, or 'all')
  // adds the unlockable cards the player has found; without it only the base collection counts.
  function collection(factionKey, owned) {
    if (!DECKS[factionKey]) throw new Error(`Unknown faction: ${factionKey}`);
    const out = {};
    for (const [id, n] of Object.entries(DECKS[factionKey].cards)) out[id] = n;
    for (const [id, n] of Object.entries(EXTRA[factionKey] || {})) out[id] = Math.max(n, out[id] || 0);
    for (const [id, n] of Object.entries(NEUTRAL)) out[id] = n;
    for (const [id, n] of Object.entries(SPECIALS)) out[id] = Math.max(n, out[id] || 0);
    for (const [id, u] of Object.entries(UNLOCKS[factionKey] || {})) {
      const n = owned === 'all' ? u.max : Math.min(u.max, (owned && Number.isInteger(owned[id]) && owned[id]) || 0);
      if (n > 0) out[id] = n;
    }
    return out;
  }

  // Cleans a stored { id: copies } of owned unlockable cards: unknown ids and bad counts are dropped.
  function sanitizeOwned(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const pool of Object.values(UNLOCKS)) {
      for (const [id, u] of Object.entries(pool)) {
        const n = has(raw, id) ? raw[id] : 0;
        if (Number.isInteger(n) && n > 0) out[id] = Math.min(n, u.max);
      }
    }
    return out;
  }

  // The card a win earns: random, weighted by rarity (REWARD_ODDS[level]), never more copies than a card's max.
  // Returns an id, or null when this faction's unlockable cards are all owned. `rnd` is for tests.
  function rollReward(factionKey, owned, level, rnd) {
    const pool = UNLOCKS[factionKey];
    if (!pool) return null;
    rnd = rnd || Math.random;
    const left = Object.keys(pool).filter((id) => ((owned && owned[id]) || 0) < pool[id].max);
    if (!left.length) return null;
    const odds = has(REWARD_ODDS, level) ? REWARD_ODDS[level] : REWARD_ODDS.normal;
    const rarities = Object.keys(odds).filter((r) => left.some((id) => pool[id].rarity === r));
    let x = rnd() * rarities.reduce((a, r) => a + odds[r], 0);
    let rarity = rarities[rarities.length - 1];
    for (const r of rarities) { if ((x -= odds[r]) < 0) { rarity = r; break; } }
    const ids = left.filter((id) => pool[id].rarity === rarity);
    return ids[Math.min(ids.length - 1, Math.floor(rnd() * ids.length))];
  }
  const defaultDeckCounts = (factionKey) => Object.assign({}, DECKS[factionKey].cards);

  // `owned` as in collection(): the decks of a player who has found nothing are checked against the base collection.
  function validateDeck(factionKey, counts, owned) {
    const errors = [];
    const stats = { units: 0, specials: 0, heroes: 0, totalPower: 0, cards: 0 };
    if (!DECKS[factionKey]) return { ok: false, errors: [`Unknown faction: ${factionKey}`], stats };
    if (!counts || typeof counts !== 'object') return { ok: false, errors: ['Deck must be an {id: count} object'], stats };
    const pool = collection(factionKey, owned);
    for (const [id, n] of Object.entries(counts)) {
      const d = has(DEFS, id) ? DEFS[id] : null;
      if (!d) { errors.push(`Unknown card: ${id}`); continue; }
      if (!Number.isInteger(n) || n < 0) { errors.push(`${d.name}: invalid count ${n}`); continue; }
      if (n === 0) continue;
      if (!has(pool, id)) {
        errors.push(d.kind === 'unit' && d.faction !== 'neutral' && d.faction !== factionKey
          ? `${d.name} belongs to another faction`
          : has(UNLOCKS[factionKey] || {}, id)
            ? `${d.name} is not unlocked yet`
            : `${d.name} is not in this faction's collection`);
        continue;
      }
      if (n > pool[id]) errors.push(`${d.name}: ${n} copies but the collection has ${pool[id]}`);
      stats.cards += n;
      if (isSpecial(d)) stats.specials += n;
      else {
        stats.units += n;
        stats.totalPower += d.power * n;
        if (d.hero) stats.heroes += n;
      }
    }
    if (stats.units < DECK_RULES.minUnits) errors.push(`Need at least ${DECK_RULES.minUnits} unit cards (have ${stats.units})`);
    if (stats.specials > DECK_RULES.maxSpecials) errors.push(`At most ${DECK_RULES.maxSpecials} special cards (have ${stats.specials})`);
    return { ok: errors.length === 0, errors, stats };
  }

  // Deterministic order (card-table order) so equal counts give equal decks for a given seed.
  // Ownership is the client's business (the deck builder) and the server's trust; the engine accepts any real card.
  function buildDeckFromCounts(factionKey, counts) {
    const v = validateDeck(factionKey, counts, 'all');
    if (!v.ok) throw new Error(`Invalid deck: ${v.errors.join('; ')}`);
    const out = [];
    for (const id of Object.keys(DEFS)) for (let i = 0; i < (counts[id] || 0); i++) out.push(make(id));
    return out;
  }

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
    rally: 'Rally — When played, every other unit of its rally group in your hand and deck joins it on the board.',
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

  return {
    DEFS, DECKS, LEADERS, DECK_RULES, UNLOCKS, REWARD_ODDS, sanitizeOwned, rollReward, get, make, buildDeck, describe, ABILITY_TEXT,
    leaderFor, leader, collection, defaultDeckCounts, validateDeck, buildDeckFromCounts, factionKeys,
  };
});
