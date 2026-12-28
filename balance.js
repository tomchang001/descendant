// Every number the game plays by. rules.js reads it, in the browser and in
// Node, so a harness can be added later without copying a value.
(function (root) {
  const BAL = {
    // The version players quote in a report: the CHANGELOG's heading for it.
    // Shown on the sheet's menu and written into exported saves.
    version: '1.14',

    // A dungeon level: rooms joined by corridors, on a grid this size. It is
    // also the size of the view: a dungeon with a bigger `level` of its own
    // scrolls (game.js camera). monsters: the level's count times this.
    level: { w: 44, h: 28, rooms: [6, 9], roomW: [5, 10], roomH: [4, 7], monsters: 1 },

    // The hero with every attribute at 0. Health and mana carry between
    // levels. Health comes back slowly by the turn (0.1: 300 turns from
    // empty to full), so resting (X) for it costs turns.
    // Mana (Tom, 2026-12-15, "a bit of mana scarcity": potions worth
    // drinking, mana per hit worth a thought, fights planned, room for
    // martial skills). No base regeneration while an awake monster can
    // see you: a fight runs on the pool, potions, and only what Wisdom
    // and gear add (mpRegen, the trickle; was a base 1 a turn, which with a
    // mastered Bolt at 2.5 paid for a cast every turn and a half, forever).
    // Out of a fight, `mpRest` of the pool a turn on top: full in about 10
    // steps, so crossing a hallway refills you and resting for mana is not
    // a chore ("I just hit 'X' anyway").
    hero: { hp: 30, mp: 16, mpRegen: 0, mpRest: 0.10, hpRegen: 0.1, melee: 2 },

    // Attributes (test 4). A budget, not a roll (Tom, 2026-12-13): every
    // character has `budget` points to place, as many in one attribute as
    // they like (it was 8 until 2026-12-25; the price of the next point is
    // the brake), and may move them freely between runs (after a death, or
    // on depth 1 before the first step). Experience is banked across runs
    // and buys extra points: the first costs buy.first, each one after
    // buy.x times the last (15, 22, 34, 51, 76, 114...: x1.5 since test 8, was x5,
    // so it slows but never stops). A bought point can be placed at any time, even
    // mid-dive; only taking points back waits. per: what one point gives.
    //   str: staff damage        con: health, and health regen
    //   int: spell damage (x)    wis: mana, and mana regen
    //   dex: dodge, on a curve (`curves.dodge`)
    // Speed is Haste's, a gear affix, not an attribute's (below).
    // Charisma (a merchant's discount) was removed 2026-12-17 (Tom: "Let's
    // get rid of charisma for now. No discount necessary. We get plenty of
    // gold"): 5% a point with no cap, its affix growing 0.4 a depth, it
    // passed 100% on two depth-25 items, and from Charisma 12 bought plate
    // sold back for more than it cost: an endless gold loop. Points placed
    // in it return to the budget on load (rules.js placed counts `order`).
    stats: {
      // Dodge and speed, 2026-12-17. Dexterity gave both, linearly (2% dodge
      // and 3% speed a point), with no ceiling on speed; with its affix
      // growing 0.4 a depth, 5 placed and four depth-35 pieces made 50%
      // dodge (the cap, from gear alone by depth 15, leaving Stalk nothing)
      // and speed 2.95, every boss's hits a hero turn cut to a third. Tom:
      // separate them, as Warcraft's Dodge and Haste ("tying the two
      // together means we have to tune the k values together"), and let
      // them grow with diminishing returns "to give players something to
      // aspire for". So each is a curve, max x R / (R + k), R the rating
      // (Dexterity for dodge, Haste for speed): it rises with deeper gear
      // and flattens, never reaching max. Dodge, 8 placed and four
      // Dexterity pieces: 25% on depth 5, 32% on 15, 39% on 35, 45% on
      // 100. Speed, four Haste pieces: 1.12, 1.21, 1.30, 1.40. "Stalk
      // means that gear could focus on Haste and less on Dodge" (Tom).
      // dodgeCap and speedCap are hard ceilings over everything.
      // dodgeCap 0.75, was 0.5 (Tom, 2026-12-24: "let Stalk EXCEED the
      // limit, stacking on top of the dodge from dex"): the curve's max
      // plus a mastered Stalk's 25%, so nothing today reaches it and it only
      // guards against a third source. At 0.5 a mastered Stalk and one
      // depth-46 Dexterity piece were already there, and every later piece
      // gave nothing. With 5 placed and Stalk, 1 / 2 / 4 pieces on 46 now
      // give 52 / 59 / 65%.
      curves: { dodge: { max: 0.5, k: 20 }, speed: { max: 0.5, k: 40 } },
      budget: 10, buy: { first: 15, x: 1.5 }, dodgeCap: 0.75, speedCap: 1.5,
      order: ['str', 'con', 'int', 'wis', 'dex'],
      names: { str: 'Strength', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', dex: 'Dexterity' },
      per: {
        // Strength: +8% weapon damage a point, Intelligence's rate for
        // spells, added with Keen as a school's % adds with Intelligence
        // (2026-12-17, worked out on tools/depth-table.js; ROADMAP "After the
        // Warlord"). It was +1 to the weapon, then
        // multiplied by Keen and a staff grown with depth: three growing
        // numbers multiplied, a curve monster health could not follow
        // (Exploit x3.4 from depth 15 to 35, spells x1.9; Tom: "martial
        // skills grow too fast").
        str: { meleeX: 0.08 },
        con: { hp: 4, hpRegen: 0.02 },
        int: { spellX: 0.08 },
        // Wisdom is the pool; Clarity is the trickle (Tom, 2026-12-16: "Yes,
        // go with that, Clarity at 1.25"). Wisdom's 0.1 regen a point, with
        // its affix growing, made a long fight free from about depth 10.
        wis: { mp: 2 },
        // A point of Dexterity is a point of dodge rating (curves.dodge).
        // Test 8 gave it speed too, like a tactical RPG unit; Haste has
        // that now (2026-12-17).
        dex: { dodge: 1 },
      },
    },

    // The dungeons (test 14, Tom 2026-12-15). Data, not code: the code names
    // a dungeon only by its id, so a rename is one line here (Tom: names
    // will change). Depth grows monsters and rewards (spawn) in every
    // dungeon alike; from the Warrens on, a dungeon's roster is also bigger
    // than the one before at the same depth (Tom, 2026-12-16: "I'd rather
    // meet it with a harder dungeon so that people don't just coast"), so
    // the jump is at the door, not on the slope.
    //   after: the dungeon whose conquest opens this one (none: the town);
    //     a list, all of them.
    //   hard: its monsters' health, experience and gold times this (the
    //     boss's are its own): a gate later than the roster it borrows.
    //   led: { pack kind: who comes with it }.
    //   captives: { depth: who } held on a level, in a side room, until
    //     reached once by the line (quests.rescued). The Trial's merchant
    //     is its `end` instead, and opens the portal.
    //   frees: who the boss's first death frees (quests.rescued).
    //   top, bottom: its depths. The bottom has no stairs down; its end is
    //     a portal to town, or (end) the captive merchant who opens it, or
    //     (boss) a boss whose death opens it.
    //   merchant: depths with a merchant's room. The Trial's were 2 and 4
    //     while there was no town; one, midway, now (Tom: every two levels
    //     was frequent). The Abyss has none: its waypoint and town serve.
    //   waypoints: depths with a waystone. Touched, the line keeps it for
    //     good (Tom: losing them over a dozen dungeons would be rough); it
    //     is an entry on the Dungeons page and a way home. An ordinary
    //     floor, not a safe room (Tom).
    //   weights: [up to depth, kinds by weight], the last repeating below.
    //   blurb, done: the Dungeons page's copy, before and after conquest.
    // The dungeons not built yet, shown on the Dungeons page under "Still
    // to come" (Tom, 2026-12-23: "put placeholders for them on the dungeon
    // menu"), once the paths they continue are open: the first of those
    // opens with the Warrens' fall, and before it a new line has enough to
    // read. A list of its own and never in `dungeons`, so that no save,
    // entry, quest or bestiary page can reach one. No rewards are named:
    // this is what players are promised, and those may still change.
    // Building one: write it in `dungeons` under the same key and take it
    // out of here (tests/tahead.js fails until both are done). `after`:
    // what comes before it, in words; the last has no name on purpose.
    ahead: [
      { k: 'westWing', name: 'Iron Prison: West Wing', top: 50, bottom: 65, after: 'after the East Wing', blurb: 'For the prisoners who fought back.' },
      { k: 'deepMines', name: 'Deep Mines', top: 65, bottom: 80, after: 'after the Lower Mines', blurb: 'Nobody dug this part.' },
      { k: 'wardensWing', name: 'Iron Prison: Warden\'s Wing', top: 65, bottom: 80, after: 'after the West Wing', blurb: 'The prison closed long ago. The Warden was not told.' },
      { k: 'last', name: '???', top: 80, bottom: 100, after: 'where every path ends', blurb: 'Nobody has come back to give it a name.' },
    ],
    dungeons: {
      order: ['trial', 'abyss', 'warrens', 'vale', 'cinder', 'cliffs', 'mines', 'eastWing', 'throne', 'lowerMines'],
      trial: {
        name: 'Trial of Beginners', theme: 'mixed', top: 1, bottom: 5, merchant: [3], waypoints: [], end: 'captive', itemsPerFloor: 1, elites: false, shrines: false,
        blurb: 'Where new adventurers learn what their spells are for. They say a merchant went down to trade and never came back up.',
        done: 'The merchant you freed keeps shop in town.',
        // Test 10: one new kind a depth, each asking for a different spell.
        // The elementals (frost jackals at 4, ember beetles at 5) are out
        // (Tom, 2026-12-15: "a good test, but we can add those guys when
        // we're theming"): the element rules stay, and the monsters are
        // still defined, for a themed dungeon to bring back. Their weights
        // went to the plain jackal and beetle, the totals kept (8.8, 8.5).
        weights: [
          [1, { rat: 3, archer: 2 }],
          [2, { rat: 2, archer: 2, jackal: 3 }],                                   // packs
          [3, { rat: 1, archer: 2, jackal: 2, beetle: 3, brute: 0.6 }],            // armour
          [4, { archer: 2, jackal: 3, beetle: 3, brute: 0.8 }],
          [5, { archer: 1.5, jackal: 2, beetle: 4, brute: 1 }],
        ],
      },
      abyss: {
        name: 'Cave of Abyss', theme: 'undead', top: 5, bottom: 15, merchant: [], waypoints: [10], itemsPerFloor: 1.5,
        // The styles of its floors (see `layouts` below). The web is what
        // is left once a dungeon's own are taken out, never none: if every
        // floor were a cave, a cave would be nothing by the third.
        layouts: { web: 40, caves: 60 },
        blurb: 'Dark mages hid here once. What they left behind still walks, and the air below is wrong. They say the last of them never came out, and neither did his book.',
        done: 'The Hollow Magister is dust. You found his book.',
        // Wardens and archers first; ghoul packs from 5, wraiths from 8,
        // and the colossus (the boss's rehearsal) from 8 too.
        weights: [
          [7, { archer: 2, warden: 3, ghoul: 1 }],
          [10, { archer: 2, warden: 3, ghoul: 2, wraith: 1, colossus: 0.5 }],
          [13, { archer: 1.5, warden: 2, ghoul: 2, wraith: 2, colossus: 0.5 }],
          [15, { archer: 1, warden: 2, ghoul: 2, wraith: 3, colossus: 0.5 }],
        ],
        // The bottom (Tom): the book and the portal out are earned by
        // killing the boss, who waits asleep in the far room with an escort
        // at the pack guards' strength (items.pack.hp). The first kill gives
        // the prize (the Manual of Assassination; was Dark I, dropped
        // 2026-12-15 for the first martial school); every later one a rare.
        boss: { k: 'magister', escort: 'wraith', n: [3, 4] }, prize: 'assassination',
      },
      // The third dungeon (Tom, 2026-12-16): depths 15-35, 21 levels so
      // every landmark sits on a five (Tom: "I like the numbers to be at
      // the 5s"): waystones on 20, 25, 30, the Blacksmith held on 25 (so the heirloom places and
      // the forge come while the epics pile up) and the Loremaster at the
      // bottom, behind its boss: his books and his story open the three
      // dungeons that follow. Name and theme are working ones. The roster
      // is x2.75 the Abyss's health and x1.75 its damage at the same depth
      // (Tom: "assume 100-200% extra damage on spells and exploit doing
      // 70-90 without any weaknesses"): on 15 a standard monster is ~3 of
      // his workhorse hits (orc ~106), a big one 3-4 Exploits (ogre ~350),
      // and a pack of goblins makes you drink. Goal: the first five levels
      // are where a hero geared like his nearly dies, or does.
      warrens: {
        name: 'Goblin Warrens', theme: 'goblins and orcs', top: 15, bottom: 35, after: 'abyss', merchant: [], waypoints: [20, 25, 30], itemsPerFloor: 3,
        layouts: { web: 35, caves: 15, round: 50 }, // goblins live in huts
        field: { tree: '#5f9a58', ground: ['#1f2821', '#222c24'] },
        captives: { 25: 'smith' }, frees: 'loremaster',
        blurb: 'Goblins dug in under the hills, and an orc warlord came to rule them. They took the town\'s smith to forge for them, and the old Loremaster for what he knows.',
        done: 'The warlord is dead. The Loremaster walks home with you.',
        // Goblins and archers first; orcs from the door, hexers from 20,
        // the ogre (the warlord's rehearsal) from 20 too.
        // Four times the floor of the earlier dungeons (Tom, 2026-12-16, on
        // depth 22: "the warrens need to be larger maps. Like, 4x the size"):
        // 88 x 56 and bigger rooms, about 1,350 floor tiles to their ~340.
        // Monsters x2.5, not x4 (Tom: he already has plenty of experience
        // and gold): rooms stay as dense as he liked them, and the space
        // between is room to retreat, pull and choose a route.
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        weights: [
          [19, { goblin: 3, goblinArcher: 2, orc: 2 }],
          [24, { goblin: 3, goblinArcher: 2, orc: 3, hexer: 1, ogre: 0.4 }],
          [29, { goblin: 2, goblinArcher: 2, orc: 3, hexer: 2, ogre: 0.6 }],
          [35, { goblin: 2, goblinArcher: 1.5, orc: 3, hexer: 2, ogre: 0.8 }],
        ],
        boss: { k: 'warlord', escort: 'orc', n: [3, 4] },
      },
      // The Elemental Valley's ice area (2026-12-19; ROADMAP "Three lines
      // after the Warrens"), the first of three side by side on 35-45, its
      // fire and storm areas to follow. Name a working one. Opened by the
      // Loremaster once he is home (`after` the Warrens, `giver`). Every
      // monster resists cold (half, and no chill or hold): a cold mage
      // fights here with a second school, Pierce, or Ice Blocks and range.
      // The roster is the Warrens' kinds at the gate's x1.75 health, damage
      // on the same 8% line (Tom: "raising damage is scarier than just
      // making them harder to kill"); experience and gold x1.75 too.
      // Warrens-sized floors and density. The Rime Queen drops a piece with
      // cold resistance or cold Pierce every time she falls (`bossDrop`),
      // so farming her is a way to gear for the area (Tom: "Not terrible if
      // the drops are semi-random").
      vale: {
        name: 'Frozen Vale', theme: 'ice', top: 35, bottom: 45, after: 'warrens', giver: 'loremaster', merchant: [], waypoints: [40], itemsPerFloor: 3,
        layouts: { web: 30, caves: 50, villages: 20 },
        field: { tree: '#9fc4c0', ground: ['#262c36', '#2a303b'] },
        blurb: 'The valley the Loremaster calls the elements\' cradle: its cold end has frozen hard, and what lives in it is made of the cold.',
        quest: 'The Loremaster: "Something has woken in the valley\'s cold end, and the cold answers it. Go and see, and be ready: nothing there minds the frost."',
        done: 'The Rime Queen is broken. The cold end of the valley is only cold again.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        // Jackals, wisps, lurkers (the area's question: what you cannot
        // see) and shamans from the door; golems and mammoths from 38,
        // the frost whelp (the first dragon) from 42. Seven kinds where
        // the first draft had four (Tom, 2026-12-19: "Did you not want to
        // try to introduce more monster types to add some variety?"): the
        // jackal's share was 68% of the monsters with four.
        weights: [
          [37, { frostJackal: 2.5, frostWisp: 2, snowLurker: 1.5, frostShaman: 1 }],
          [41, { frostJackal: 2.5, frostWisp: 1.5, snowLurker: 2, frostShaman: 1, glacierMammoth: 1, iceGolem: 0.5 }],
          [45, { frostJackal: 2, frostWisp: 1.5, snowLurker: 2, frostShaman: 1.5, glacierMammoth: 1.2, iceGolem: 0.8, frostWhelp: 0.5 }],
        ],
        boss: { k: 'rimeQueen', escort: 'frostWisp', n: [3, 4] }, bossDrop: 'cold',
      },
      // The Valley's fire area (2026-12-22), beside the Vale: the same
      // depths, floors, density and door. Name a working one. Every monster
      // is fire but the obsidian brute, so fire keeps one full-strength
      // target and armour stays worth wearing. Its question is where you
      // stand: burning ground, wisps you want to kill at a distance, and a
      // boss who throws. Escort: flame wisps, whose bursts hurt him too.
      cinder: {
        name: 'Cinder Fields', theme: 'fire', top: 35, bottom: 45, after: 'warrens', giver: 'loremaster', merchant: [], waypoints: [40], itemsPerFloor: 3,
        layouts: { web: 25, caves: 25, villages: 50 }, // they are fields
        field: { tree: '#a0613c', ground: ['#2a201d', '#2e2420'] },
        blurb: 'The valley\'s other end, where the ground never stopped burning. What walks on it leaves it alight.',
        quest: 'The Loremaster: "The valley\'s far end burns, and something there calls itself a king. You cannot run from him as you ran from the others. Take something for the fire."',
        done: 'The Cinder King is out. The fields still smoke, but nothing feeds them now.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        // Hounds, imps, wisps, crawlers and beetles from the door; brutes
        // from 38, the fire whelp from 42.
        weights: [
          [37, { cinderHound: 2.5, fireImp: 1.5, flameWisp: 1.5, magmaCrawler: 1.5, slagBeetle: 0.7 }],
          [41, { cinderHound: 2.2, fireImp: 1.5, flameWisp: 1.5, magmaCrawler: 1.5, slagBeetle: 1, obsidianBrute: 0.6 }],
          [45, { cinderHound: 2, fireImp: 1.5, flameWisp: 1.5, magmaCrawler: 1.5, slagBeetle: 1, obsidianBrute: 0.8, fireWhelp: 0.5 }],
        ],
        boss: { k: 'cinderKing', escort: 'flameWisp', n: [3, 4] }, bossDrop: 'fire',
      },
      // The Valley's storm area (2026-12-22), the third beside the Vale and
      // the Cinder Fields: the same depths, floors, density and door. Name a
      // working one. Its question: what do you do when you can't keep your
      // distance? Bats outrun you, elementals leap, witches drag you out of
      // your doorway, and conduits reach further than you do. Every monster
      // is storm but the cliff giant, the storm mage's full-strength target.
      // Escort: spark bats. Conduits were the first idea, but three or four
      // beside the two he plants would be 150 a turn from things that
      // outrange every spell, before he has done anything.
      cliffs: {
        name: 'Thunder Cliffs', theme: 'storm', top: 35, bottom: 45, after: 'warrens', giver: 'loremaster', merchant: [], waypoints: [40], itemsPerFloor: 3,
        layouts: { web: 60, caves: 40 }, // no open ground: a conduit strikes whatever it sees
        blurb: 'The valley\'s walls, where the storm has stood for years without moving on. It has got into the rock, and into what lives there.',
        quest: 'The Loremaster: "The storm on the cliffs does not drift, because something holds it there. Your armour will not save you from lightning, and you will not keep it at arm\'s length."',
        done: 'The Tempest is spent. Over the cliffs, for the first time in years, the sky is moving.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        // Bats, conduits, elementals and witches from the door; golems and
        // giants from 38, the storm whelp from 42.
        weights: [
          [37, { sparkBat: 1.8, conduit: 1.5, stormElemental: 1.7, galeWitch: 1.2 }],
          [41, { sparkBat: 1.6, conduit: 1.5, stormElemental: 1.7, galeWitch: 1.2, galvanicGolem: 0.5, cliffGiant: 0.5 }],
          [45, { sparkBat: 1.4, conduit: 1.5, stormElemental: 1.7, galeWitch: 1.4, galvanicGolem: 0.7, cliffGiant: 0.6, stormWhelp: 0.5 }],
        ],
        boss: { k: 'tempest', escort: 'sparkBat', n: [3, 4] }, bossDrop: 'storm',
      },
      // The first of the Mines (Tom, 2026-12-22: go wide before going deep;
      // the first layer of each of the three paths before the second of
      // any). The Blacksmith's path, beside the Valley: the same gate, but
      // 16 levels to its 11. Name a working one. Its question: what do you
      // do when walls don't hold? A corridor or a corner is the answer to
      // nearly everything before it; here things dig, blast the rock open,
      // and go under it. No element at all, so armour is what counts and
      // resistance does nothing. The roster is the Vale's in sum
      // (tests/tmines.js). Heavy armour is held to a fifth or so of the
      // health there, or arcane and the staff would have no business in it.
      // veins: the chance of an ore vein on a level (see `vein` below).
      // Lower (50-65) and Deep Mines to follow; signature reforging is
      // theirs.
      mines: {
        name: 'Upper Mines', theme: 'kobolds and what they woke', top: 35, bottom: 50, after: 'warrens', giver: 'smith', merchant: [], waypoints: [40, 45], itemsPerFloor: 3,
        layouts: { web: 75, caves: 25 }, // diggers need walls to dig through
        captives: { 40: 'miner' }, veins: 0.5, bossIngots: 5,
        blurb: 'The town\'s old iron workings, shut since the kobolds broke in from below. They dig where they like, and the walls are not to be trusted.',
        quest: 'The Blacksmith: "Best iron I ever worked came out of those mines. Then the kobolds dug too deep and something started digging back. Clear it out and I will build you a chest worth filling."',
        done: 'The Undermaw is dead, and the iron is coming up again.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        // Kobolds, sappers, mites, foremen and husks from the door; trolls
        // from 40, the rock worm (the Undermaw's rehearsal) from 45.
        weights: [
          [39, { kobold: 2.3, sapper: 1.5, rustMite: 1.5, foreman: 1, ironHusk: 0.8 }],
          [44, { kobold: 2.1, sapper: 1.5, rustMite: 1.5, foreman: 1, ironHusk: 1, caveTroll: 0.7 }],
          [50, { kobold: 1.9, sapper: 1.5, rustMite: 1.5, foreman: 1.2, ironHusk: 1.1, caveTroll: 0.8, rockWorm: 0.6 }],
        ],
        boss: { k: 'undermaw', escort: 'kobold', n: [3, 4] },
      },
      // The second of the Mines (Tom, 2026-12-27: "Build it"). Its question:
      // which way in do you close? Every other dungeon brings its fights to
      // you as you walk; here you start one, and choose who reaches you
      // first. lodes: the chance of a lode on a level (see `lode` below).
      // No diggers and no single veins; the lode is the ore. Its boss alone
      // has no escort: she calls her own.
      lowerMines: {
        name: 'Lower Mines', theme: 'what grows in the dark', top: 50, bottom: 65, after: 'mines', giver: 'smith', merchant: [], waypoints: [55, 60], itemsPerFloor: 3,
        layouts: { web: 50, caves: 50 }, hard: 1.35,
        captives: { 55: 'master' }, lodes: 0.67, bossIngots: 5,
        blurb: 'The miners stopped digging here. So did the kobolds, and they will not say why.',
        quest: 'The Blacksmith: "There is a richer seam under the one you cleared. My old master went down to look at it with a lamp and a week of bread. That was nineteen years ago. If the ore rings when you hit it, stop and listen before you hit it again."',
        done: 'The Sporemother is dead. Nothing that grows down there grows on purpose any more.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        // Rotbacks from the door (drafted from 55: without them the first
        // floors held 51,000 health to the Throne's 72,000), the gravecap
        // from 55, the puffcap (the Sporemother's rehearsal) from 60.
        weights: [
          [54, { sporeling: 1.4, crawler: 1.4, spitter: 1.6, tender: 1.2, rotback: 1.9 }],
          [59, { sporeling: 1.4, crawler: 1.4, spitter: 1.5, tender: 1.1, rotback: 1.6, gravecap: 0.3 }],
          [65, { sporeling: 1.4, crawler: 1.3, spitter: 1.3, tender: 1.1, rotback: 1.5, gravecap: 0.3, puffcap: 0.9 }],
        ],
        boss: { k: 'sporemother' },
      },
      // The first of the Prison (Tom, 2026-12-23, on the draft: "Build it"),
      // beside the Valley and the Mines, the same gate and the Mines' 16
      // levels. Its question: do you open the door? A shut door hides what
      // is behind it, keeps its noise in, and tells you a little if you
      // listen; most of a floor's items are behind one (`stash`), and the
      // gaolers open them for you. No element, like the Mines; the roster is
      // their sum (tests/teast.js). Its floors are cell blocks, which no
      // other dungeon has, and webs, each with a den (`dens`; see `den`).
      // The bottom is a web: the Keymaster's room has four cells in it, and
      // `cells` is who sleeps in each.
      eastWing: {
        name: 'Iron Prison: East Wing', theme: 'prisoners and their keepers', top: 35, bottom: 50, after: 'warrens', giver: 'merchant', merchant: [], waypoints: [40, 45], itemsPerFloor: 3,
        layouts: { web: 30, cells: 70 }, dens: true, stash: 1.5,
        captives: { 45: 'alchemist' },
        blurb: 'Rooms inside rooms, built to keep things in. Most of them still do.',
        quest: 'The merchant: "We had an alchemist here, before the Prison took to locking up anyone useful. Nobody has let that place out since, least of all the ones with the keys. Listen at the doors before you open them."',
        done: 'The Keymaster is dead, and the doors in the East Wing open from both sides.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        // Convicts, turnkeys, crossbows, gaolers and the forgotten from the
        // door; the manacled from 40, the executioner from 45.
        weights: [
          [39, { convict: 2.3, turnkey: 1.5, crossbow: 1.5, gaoler: 0.8, forgotten: 1.3 }],
          [44, { convict: 2.1, turnkey: 1.5, crossbow: 1.5, gaoler: 1, forgotten: 1.3, manacled: 1 }],
          [50, { convict: 1.9, turnkey: 1.5, crossbow: 1.5, gaoler: 1, forgotten: 1.3, manacled: 1.1, executioner: 0.8 }],
        ],
        boss: { k: 'keymaster', cells: [{ convict: 3 }, { turnkey: 2 }, { crossbow: 2 }, { manacled: 1 }] },
      },
      // Where the valley's three ends meet (Tom, 2026-12-24, on the draft:
      // "I love the rest of it ... Let's build it"). Its question: which one
      // do you stop first? The elements came one at a time until here; now
      // they set each other up, a pack with an adept behind it, and every
      // floor teaches a piece of the last fight. Its floors are pillared
      // halls, and that is a rule as much as a look: what a caster does is
      // answered by leaving its sight, and in two steps that can be done
      // from 88 spots in 100 in a hall with these pillars, 15 in a web, 19
      // in a cave (scratch throne1.js, 2026-12-24).
      // hard 1.35 and not the 1.75 of the gate before: that one came with
      // tier-2 books on sale, and tier 3 is this one's reward.
      // Name: the boss was the Archmagus in the draft. Tom keeps that name
      // for a later dungeon, where he is beaten for the right to write our
      // own school books.
      throne: {
        name: 'Elemental Throne', theme: 'fire, cold and storm together', top: 45, bottom: 60, after: ['vale', 'cinder', 'cliffs'], giver: 'loremaster', merchant: [], waypoints: [50, 55], itemsPerFloor: 3,
        layouts: { web: 40, halls: 60 }, hard: 1.35,
        blurb: 'Frost, fire and storm all answer to someone. This is where they sit.',
        quest: 'The Loremaster: "Three storms, three courts, and all of them bowing the same way. The spirits have a king. Every spell in my books was copied down by somebody who watched it from a long way off, so whatever you know, expect it to know better."',
        done: 'The throne is empty. The spirits have gone back to being weather.',
        level: { w: 88, h: 56, rooms: [16, 22], roomW: [6, 14], roomH: [4, 9], monsters: 2.5 },
        led: { frostJackal: 'frostAdept', cinderHound: 'flameAdept', sparkBat: 'stormAdept' },
        // Champions (Tom, 2026-12-26: "One tough mob would take away the AoE
        // advantage ... with mini-bosses in pillar rooms"): on a floor of
        // pillared halls, `n` of them, each alone in a hall. One stands for
        // its own health in ordinary monsters, about ten, and pays what they
        // would have, so a floor holds and pays what it did; its item is on
        // top, as an elite's is. A hall holds about 18, so standing for the
        // whole of it would have been a gift to every school.
        champions: { k: 'champion', n: 3 },
        // The valley's packs, each with its adept, adepts alone, and the
        // shifting elemental from the door; mirror golems from 50, the
        // drake from 55. The valley's two golems as well: without them the
        // first five floors held nothing big, and no more health than the
        // valley's last (10,200 a floor before depth to its 11,100; 11,800
        // with them, 14,800 on 50, 19,200 on 59).
        weights: [
          [49, { frostJackal: 1, cinderHound: 1, sparkBat: 0.8, flameAdept: 0.7, frostAdept: 0.7, stormAdept: 0.7, shifter: 2, iceGolem: 0.4, galvanicGolem: 0.4 }],
          [54, { frostJackal: 0.9, cinderHound: 0.9, sparkBat: 0.7, flameAdept: 0.7, frostAdept: 0.7, stormAdept: 0.7, shifter: 1.9, iceGolem: 0.3, galvanicGolem: 0.3, mirrorGolem: 0.8 }],
          [60, { frostJackal: 0.8, cinderHound: 0.8, sparkBat: 0.6, flameAdept: 0.7, frostAdept: 0.7, stormAdept: 0.7, shifter: 1.8, iceGolem: 0.2, galvanicGolem: 0.2, mirrorGolem: 0.8, drake: 0.7 }],
        ],
        // One adept of each element round the throne. bossDrop 'any': a
        // sure piece against one of the three, at random.
        boss: { k: 'maelstrom', room: 'throne', escorts: ['flameAdept', 'frostAdept', 'stormAdept'] }, bossDrop: 'any',
      },
    },

    // Gold (test 7). Monsters carry it, grown with depth like their health
    // (see monsters' gold); each level also has `piles` heaps of about
    // pile x depth (half to one and a half times). A death loses it all.
    gold: { piles: [1, 2], pile: 5 },

    // Armour (test 7, Tom: like Diablo II). Two layers, in this order:
    //   1. rating A cuts a share of every hit: A / (A + k). 5 is 20%, 10 is
    //      33%, 20 is 50%, 40 is 67%, never all of it. Being a share, it
    //      keeps pace with monster damage on its own, where a flat -3 makes
    //      rats harmless and does nothing against a deep brute.
    //   2. flat reduction, rare: a fixed amount off each hit. Strong early,
    //      fading deep, by design.
    // Every hit still does at least minHit.
    // k grows with the depth of the fight by items.grow, the rate gear grows
    // with the depth it was found on (test 14 follow-up, Tom 2026-12-15). With
    // k fixed, a full plate kit found on 15 cut 84% there and the Magister's
    // 30 came through as 4; now gear from the depth you fight on always cuts
    // the same share (plate 56%, a plate kit 62%), and old gear fades deeper.
    // Depth 1 is unchanged. Armour is meant to be near-required deep down;
    // going without asks for Ice Armor, Constitution and potions instead.
    armour: { k: 20, minHit: 1 },

    // The merchant's wares (test 7). Gear sits in a slot;
    // buying for a full slot replaces what was there. spellCost: mana added
    // to every spell (a mage pays for heavy armour); noDodge: Dexterity's
    // dodge is lost while worn. Any two of tough / cheap / free to cast.
    // Gear sold here is plain (normal, depth 1): an item base from `items`.
    shop: {
      // Healing potions come in tiers by depth (Tom, 2026-12-17: "Tiers by
      // depth", as Diablo II). A potion meets the damage taken in the turn
      // it costs, and that grows with depth while health depends on the
      // build (62 to 602 on depth 35); +15 alone undid 15 hits on depth 1
      // and a quarter of the warlord's (61 after armour, about 41 a turn),
      // so it lost health against a boss. Each tier doubles: undoes about
      // 10-15 ordinary hits where it arrives, and Greater about two of the
      // warlord's. `from`: the depth it drops from, and the deepest the line
      // must have reached for the shop to sell it. group: one slot and key
      // on the bar for all of them (game.js picks the tier: the smallest
      // that covers the health missing, else the biggest carried; a
      // right-click pins one). `heal` keeps its key so old saves' potions
      // stay what they were: +15.
      heal: { name: 'Minor healing potion', kind: 'potion', group: 'heal', from: 1, price: 15, hp: 15, key: 'h', note: '+15 health' },
      heal2: { name: 'Light healing potion', kind: 'potion', group: 'heal', from: 10, price: 40, hp: 30, note: '+30 health' },
      heal3: { name: 'Healing potion', kind: 'potion', group: 'heal', from: 20, price: 100, hp: 60, note: '+60 health' },
      heal4: { name: 'Greater healing potion', kind: 'potion', group: 'heal', from: 30, price: 250, hp: 120, note: '+120 health' },
      heal5: { name: 'Super healing potion', kind: 'potion', group: 'heal', from: 40, price: 600, hp: 240, note: '+240 health' },
      // Found, never sold (Tom, 2026-12-17: "letting the mana potion recover
      // 20, but not making it purchasable"). Spells cost the same at every
      // depth (a 12-turn Fireball fight is 96 mana on 5 and on 45), so +10
      // never faded the way +15 health did; its flat 15 gold did, against
      // a level's kill gold (68 of them for a level on 30). Out of the shop,
      // gold cannot buy mana at all: the drop rate (items.drop.mana) is the
      // one number, to raise when the dearer spells come. `sold: false`
      // keeps it off the merchant's shelf and out of buy().
      mana: { name: 'Mana potion', kind: 'potion', sold: false, mp: 20, key: 'm', note: '+20 mana' },
      // Test 12: the scroll fire burns. Reading it takes the turn.
      map: { name: 'Scroll of Mapping', kind: 'scroll', price: 20, key: 'r', note: 'the whole level, walls and floor' },
      // The alchemist's (freed in the East Wing; `by`), sold in town only.
      // ward: +`resist` to that element's resistance until you leave the
      // floor, inside resistCap. A quarter takes about a fifth off an
      // elemental hit for a hero in resistant gear, much what Stoneskin
      // does. Floors, not turns, for the shrines' reason. The last one needs
      // the Keymaster dead (`after`).
      wardFire: { name: 'Fire resistance potion', label: 'Fire', kind: 'potion', by: 'alchemist', price: 800, key: 'j', ward: ['fire'], resist: 0.25, note: '+25% fire resistance until you leave the floor' },
      wardCold: { name: 'Cold resistance potion', label: 'Cold', kind: 'potion', by: 'alchemist', price: 800, key: 'k', ward: ['cold'], resist: 0.25, note: '+25% cold resistance until you leave the floor' },
      wardStorm: { name: 'Storm resistance potion', label: 'Storm', kind: 'potion', by: 'alchemist', price: 800, key: 'l', ward: ['storm'], resist: 0.25, note: '+25% storm resistance until you leave the floor' },
      wardAll: { name: 'Threefold resistance potion', label: 'All three', kind: 'potion', by: 'alchemist', after: 'eastWing', price: 1600, key: 'o', ward: ['fire', 'cold', 'storm'], resist: 0.25, note: '+25% fire, cold and storm resistance until you leave the floor' },
      leather: { kind: 'gear' }, chain: { kind: 'gear' }, plate: { kind: 'gear' }, buckler: { kind: 'gear' },
    },

    // Gear (test 12, Tom: Diablo II lines). An item is a base, the depth it
    // was found at, a rarity, and affixes. Depth is its budget: a base's
    // numbers grow by `grow` a depth, and every affix's value by its `per`,
    // so a rare from depth 4 is in the end weaker than one from deeper.
    items: {
      slots: ['weapon', 'offhand', 'helm', 'body', 'legs', 'feet', 'ring1', 'ring2', 'amulet'],
      slotNames: { weapon: 'Weapon', offhand: 'Off-hand', helm: 'Helm', body: 'Body', legs: 'Legs', feet: 'Feet', ring1: 'Ring', ring2: 'Ring', amulet: 'Amulet' },
      grow: 0.15,
      // The buckler's block (`flat`) grows apart from armour, and slower:
      // 1, then 2 from depth 11, 3 from 31, 4 from 51 (rounded). It was 1
      // at every depth, set when a rat bit for 1, and Tom had stopped
      // reading it by 46 (2026-12-24: "It never increases, so it's often an
      // attribute I ignore entirely"). It comes off every hit after armour,
      // so it is strong against many small blows and nearly nothing against
      // a boss: at 3 on depth 46 a convict's ~11 lands for ~8, the
      // Keymaster's ~53 for ~51. At the monsters' own 0.08 it would be 5,
      // near half of every convict's blow.
      flatGrow: 0.05,
      // What each kind of weapon and off-hand does (`gift` on its base; Tom,
      // 2026-12-24: "I'm sure we can use more than Staffs", then "I like
      // bonuses, but not penalties. So, small bonuses" and "allow these
      // attributes to grow at deeper levels, getting close to being broken
      // at much deeper levels"). One curve for all of them, by the depth the
      // piece was found on: x (1 + giftGrow x (depth / 100) squared), so
      // twice its start on 50 and five times on 100. Slow, then steep. Too
      // strong late? This one number; too strong everywhere, its `v`.
      // Affixes grow in a straight line and add to each other; these
      // multiply what the affixes made, which is why they start small.
      giftGrow: 4,
      // Bases: what the piece is before affixes. w: how often it drops.
      // magic: never plain (rings and amulets are all affixes).
      bases: {
        // melee: the weapon's own damage, NOT grown with the depth found
        // (as a spell's power is not) (2026-12-17, worked out on tools/depth-table.js; ROADMAP "After the Warlord"); 8,
        // was 2 grown 15% a depth.
        // gift: { k: the mod it gives, v: at depth 1, step }. Every weapon
        // has the staff's damage: none is worse at anything, each is better
        // at one thing. The kinds of a slot share the weight the slot had
        // (2 each) and its average price, so what drops and what it sells
        // for did not move when they came in (2026-12-24).
        //   blowMana: mana back for each blow with it (walking into a foe)
        //   singleX:  spells that strike one foe (rules.js singleX)
        //   ambushX:  weapon hits on the unaware; never a boss
        //   weaponX:  all weapon damage, over Strength and Keen
        staff: { name: 'Staff', slot: 'weapon', price: 20, melee: 8, w: 0.5, gift: { k: 'blowMana', v: 1, step: 1 } },
        wand: { name: 'Wand', slot: 'weapon', price: 20, melee: 8, w: 0.5, gift: { k: 'singleX', v: 0.05, step: 0.01 } },
        dagger: { name: 'Dagger', slot: 'weapon', price: 20, melee: 8, w: 0.5, gift: { k: 'ambushX', v: 0.15, step: 0.01 } },
        maul: { name: 'Maul', slot: 'weapon', price: 20, melee: 8, w: 0.5, gift: { k: 'weaponX', v: 0.06, step: 0.01 } },
        // The buckler and the orb grew with depth already, and keep to it.
        buckler: { name: 'Studded buckler', slot: 'offhand', price: 60, armour: 2, flat: 1, w: 2 / 7 },
        orb: { name: 'Orb', slot: 'offhand', price: 40, mp: 4, w: 2 / 7 },
        // The tower shield's armour grows as armour does and then by the
        // curve: 9% off a hit in light armour at depth 1, 15% on 45, 19% on
        // 60, 33% on 100. No block: that is the buckler's.
        tower: { name: 'Tower shield', slot: 'offhand', price: 50, w: 2 / 7, gift: { k: 'armour', v: 3, step: 1 } },
        // reflect: that share of the shots that would have hit you go back.
        // Counted, never rolled (rules.js hitHero), so you know which one.
        mirror: { name: 'Mirror shield', slot: 'offhand', price: 50, w: 2 / 7, gift: { k: 'reflect', v: 0.10, step: 0.01 } },
        // saveAll: off every spell's and skill's cost, under the epics'
        // Thrift cap with them (`signatures.thrift.cap`). Drafted at 20%:
        // Tom, "too powerful in its current form".
        book: { name: 'Spellbook', slot: 'offhand', price: 50, w: 2 / 7, gift: { k: 'saveAll', v: 0.06, step: 0.01 } },
        // riposteX: your next weapon hit after you dodge a melee blow.
        parry: { name: 'Parrying dagger', slot: 'offhand', price: 50, w: 2 / 7, gift: { k: 'riposteX', v: 0.08, step: 0.01 } },
        // lampX: all your damage to what stands in your light (rules.js
        // hurt). light: under lightCap, like any other. It has a gift of its
        // own because light alone is never chosen (Tom, at `glow` below).
        lantern: { name: 'Lantern', slot: 'offhand', price: 50, light: 2, w: 2 / 7, gift: { k: 'lampX', v: 0.04, step: 0.01 } },
        cap: { name: 'Leather cap', slot: 'helm', price: 15, armour: 2, w: 2 },
        leggings: { name: 'Leggings', slot: 'legs', price: 20, armour: 3, w: 2 },
        boots: { name: 'Boots', slot: 'feet', price: 10, armour: 1, w: 2 },
        leather: { name: 'Leather armour', slot: 'body', price: 30, armour: 5, w: 2 },
        chain: { name: 'Chain mail', slot: 'body', price: 100, armour: 12, spellCost: 1, w: 1 },
        plate: { name: 'Plate', slot: 'body', price: 300, armour: 25, spellCost: 1, noDodge: true, w: 0.4 },
        ring: { name: 'Ring', slot: 'ring', price: 40, magic: true, w: 1.5 },
        amulet: { name: 'Amulet', slot: 'amulet', price: 50, magic: true, w: 1 },
      },
      // Rarity: chance at depth 1, plus per a depth after. x: value
      // multiplier. Rare is a flat 20% at every depth (Tom, 2026-12-15:
      // "often, but not so often it feels like a given"). It was 4% + 2.25%
      // a depth, 36% by depth 15 and every item by 44, and four rares in a
      // row in the Abyss. Magic is a flat 30% (was 26% + 4% a depth, which
      // left no normal items past depth 13), normal the rest. The table
      // agreed (Tom, 2026-12-15) is normal 48, magic 30, rare 20, epic 2,
      // the same at every depth; until epic is built its 2% is normal's.
      // Artifacts are off this table (`artifacts` below): 1 drop in 50, out
      // of normal's share.
      // x for rare 3 (was 6) and epic 4 (was 15) (Tom, 2026-12-17: "rares
      // and epics sell for too much ... if gold gets out of control, we may
      // as well make potions free"). Rares are 20% of drops but were 42% of
      // an average drop's value; once they stopped salvaging, selling them
      // took a Warrens clear from ~21,900 home to ~27,800. At 3: ~24,800
      // (sales 9,500), a rare chain on 35 sells for 279, a little over a
      // magic one. Epic 4: one sold on 35 was 1,395 against 5 ingots, a pull
      // away from the only ingot source; at 4 it is 372 and salvage is the
      // plain choice. Kill gold (15,400 a clear) is the bigger part of
      // income either way, so potions are priced against it (ROADMAP).
      rarity: {
        magic: { at1: 0.30, per: 0, x: 2.5, affixes: [1, 2], color: '#6c9cff' },
        rare: { at1: 0.20, per: 0, x: 3, affixes: [3, 4], color: '#ffd84a' },
        // Epic (Tom, 2026-12-15): a rare that rolled well, plus a signature
        // nothing else rolls. Always 4 affixes, each rolled in the top half
        // (roll: the 0-1 roll is squeezed into 0.5-1, so x1.0-1.25 where a
        // rare gets x0.75-1.25), and one signature (`signatures`). Caps
        // still hold. 10%, half of rare (Tom, 2026-12-20: "they're so rare,
        // it's hardly any fun"), out of normal's share (now 40%). It was 2%,
        // a tenth of rare: 2.3 a Warrens clear, 1.2 a Vale's, and an armour
        // epic carries both of two wanted affixes (Intelligence and
        // Constitution) about 9% of the time (4 of 12), so a good one was
        // a few clears apart. Now 11.5 and 6; salvage went 5 -> 2 with it.
        epic: { at1: 0.10, per: 0, x: 4, affixes: [4, 4], roll: [0.5, 1], color: '#b67cff' },
        // Artifact (Tom, 2026-12-25; "a nod to Angband"): what it is comes
        // from `artifacts`; affixes and roll here are an epic's. x: worth a
        // little more than an epic to the merchant, no reason to sell one.
        artifact: { x: 6, affixes: [4, 4], roll: [0.5, 1], color: '#ff9838' },
        normal: { x: 1, color: '#d8dce6' },
      },
      // Artifacts (Tom, 2026-12-25). New things, not bigger numbers: a named
      // piece has four bonuses that belong together, rolled as an epic's but
      // `deeper` depths down (+43% on 10, +11% on 45: it fades by itself),
      // and one thing nothing else gives (`gives`), where an epic has its
      // signature. The bonuses grow with the depth it is found on, the gift
      // does not, so there is no "greater" anything: a deeper one of the
      // same is the upgrade, and a power (the Circlet's) is worth having at
      // every depth while the piece around it ages.
      //   chance: of any drop (a boss's rare and forced rarities aside). It
      //           was 0.01: a whole game, every dungeon once, found 3 with
      //           half the loot picked up and 6 with all of it (Tom,
      //           2026-12-25: "only finding a handful"). Now 6 and 11.
      //   early:  the chance above depth `full`, still the old one: only the
      //           Apprentice's Ring drops up there, and it is to stay lucky.
      //   from:   the first depth it drops on; no last one (Tom: "so we don't
      //           force people to go back to lower dungeons to farm"). Set
      //           where the gift is worth about 1.5 ordinary bonuses or less:
      //           +25 health is 1.4 of Constitution's on 10, and nearly
      //           doubles a hero on 3.
      //   bases:  what it can be found as, and what the smith can make it
      //   bare:   a name that takes no "the" (one with 's never does)
      //   gives:  mod -> value, or [lo, hi] rolled once and kept as a share
      //           (it.x), so a change here reaches pieces already found
      // Nothing is counted or kept back: a second one can always drop, lost
      // or sold or still worn, and any number are worn together, which is
      // why each is small. No gift switches a monster's trick off, only
      // softens it; none has a drawback (Tom, 2026-12-24).
      // All are one share of `chance`, so the deeper you are the more of
      // them there are, and the less likely a given one.
      artifacts: {
        chance: 0.02, early: 0.01, full: 10, deeper: 5,
        // The bosses' own (`boss` on a piece; Tom, 2026-12-25): never a
        // common drop. `kill`: the chance a boss's rare is one instead, no
        // guarantee, since he is there again after a trip up the stairs and
        // back. `own`: how often it is his; otherwise one of an earlier
        // boss's (`from` less than his), at this depth, so that a deeper
        // copy of a shallow one can still be found.
        kill: 0.10, own: 0.75, patienceMax: 2,
        pieces: {
          // Its bonuses are only two, and not deeper: +5 on depth 3 would
          // double them. Never given for free (Tom: "it should feel like a
          // very special thing"): about 1 Trial clear in 21, 1 Abyss in 6.
          // Under the Thrift cap with every other saving.
          apprentice: { name: "Apprentice's Ring", bases: ['ring'], from: 3, deeper: 0, affixes: ['int', 'con'], gives: { saveAll: 0.10 } },
          oxHeart: { name: 'Ox Heart', bases: ['amulet'], from: 10, affixes: ['con', 'int', 'str', 'mending'], gives: { hp: [20, 30] } },
          // A sleeper's notice, one tile nearer; never a boss's, and never
          // under Stalk's floor.
          pilgrim: { name: "Pilgrim's Boots", bases: ['boots'], from: 10, affixes: ['dex', 'haste', 'con', 'int'], gives: { quiet: 1 } },
          // Under lightCap, as all light is. It frees the hand a Lantern held.
          lamplighter: { name: "Lamplighter's Hood", bases: ['cap'], from: 10, affixes: ['int', 'con', 'clarity', 'elements'], gives: { light: 2 } },
          quietMind: { name: 'Quiet Mind', bare: true, bases: ['cap'], from: 10, affixes: ['int', 'wis', 'con', 'clarity'], gives: { drainCut: 0.5 } },
          // All your damage, as a lantern's (rules.js slayOf).
          gravebane: { name: 'Gravebane', bare: true, bases: ['staff', 'wand', 'dagger', 'maul'], from: 10, affixes: ['int', 'str', 'con', 'haste'], gives: { undeadX: [0.15, 0.25] } },
          // An Ancient piece: no gift. Four bonuses at random, one of them
          // (from `on`) x `heavy`. That one is never reforged, so what it
          // lands on stays luck. Not a resistance: one piece would come
          // near the cap (resistCap) by itself. Not deeper: it is already
          // past the epics it was found beside.
          ancient: { name: 'Ancient', from: 10, deeper: 0, heavy: [1.5, 2], on: ['str', 'con', 'int', 'wis', 'dex', 'haste', 'fiery', 'frozen', 'arcane', 'charged', 'keen'] },
          stillwater: { name: 'Stillwater Ring', bases: ['ring'], from: 15, affixes: ['int', 'wis', 'con', 'haste'], gives: { mp: [8, 12] } },
          jack: { name: "Jack's Band", bases: ['ring'], from: 15, affixes: ['str', 'int', 'dex', 'con'], gives: { allStats: 2 } },
          mender: { name: "Mender's Greaves", bases: ['leggings'], from: 15, affixes: ['con', 'int', 'haste', 'elements'], gives: { hpRegen: [0.2, 0.3] } },
          // Tiles. Always, through walls, lurkers too: Angband's telepathy.
          seer: { name: "Seer's Circlet", bases: ['cap'], from: 20, affixes: ['int', 'con', 'wis', 'haste'], gives: { senses: 6 } },
          // Turns between castings, whatever your schools (rules.js gearCasts).
          frostguard: { name: 'Frostguard', bare: true, bases: ['leather'], from: 20, affixes: ['con', 'int', 'warmth', 'clarity'], gives: { freeIce: 50 } },
          giantkiller: { name: 'Giantkiller', bare: true, bases: ['staff', 'wand', 'dagger', 'maul'], from: 20, affixes: ['int', 'str', 'con', 'dex'], gives: { bigX: [0.10, 0.20] } },
          // Tiles. It wakes what is near, through walls, and they come (rules.js
          // rouse): Angband's aggravation, which Tom asked about as a way to
          // farm (2026-12-25): a floor's loot is fixed, so walking less is
          // more of it an hour. Worn at his wish, not blown like a horn: "I
          // kind of want to try it out". Never a boss or his escort, nor
          // through a shut door, as no cry goes through one.
          bell: { name: 'Dinner Bell', bases: ['amulet'], from: 20, affixes: ['con', 'int', 'str', 'haste'], gives: { rouse: 15 } },
          // Turns until it can be used again; it is a spell on your bar.
          shadowstep: { name: 'Shadowstep', bare: true, bases: ['boots'], from: 25, affixes: ['str', 'dex', 'haste', 'int'], gives: { freeLeap: 25 } },
          trollHeart: { name: 'Troll Heart', bases: ['amulet'], from: 30, affixes: ['con', 'int', 'haste', 'mending'], gives: { hp: [60, 90] } },
          hearthstone: { name: 'Hearthstone', bases: ['amulet'], from: 35, affixes: ['con', 'int', 'warmth', 'mending'], gives: { chillCut: 0.5 } },
          // Turns off a burn; one turn of it always stays.
          coolingBand: { name: 'Cooling Band', bases: ['ring'], from: 35, affixes: ['int', 'con', 'wis', 'salamander'], gives: { burnCut: 1 } },
          toadstone: { name: 'Toadstone', bases: ['ring'], from: 50, affixes: ['con', 'int', 'str', 'mending'], gives: { toad: 1 } },
          oiledShield: { name: 'Oiled Shield', bases: ['buckler', 'tower', 'mirror'], from: 35, affixes: ['con', 'int', 'str', 'elements'], gives: { rustCut: 0.5 } },
          // ---- the bosses' own. What each does to you, turned to your use;
          // none switches it off. Numbers simulated under the real rules
          // first (ROADMAP, "the bosses' own").
          // Your first hit on each monster. It was to be the first of a
          // FIGHT, one hit in fifteen: worth 1-3%. This is 4-20% on a floor,
          // hence the lower range, and 1-4% on a lone boss.
          magisterStaff: { boss: 'magister', name: "Magister's Staff", bases: ['staff'], from: 15, affixes: ['int', 'wis', 'con', 'haste'], gives: { firstX: [0.10, 0.20] } },
          // After a kill, your next hit. Any off-hand, as Gravebane is any
          // weapon: it is a banner tied to whatever you carry.
          standard: { boss: 'warlord', name: "Warlord's Standard", bases: ['orb', 'buckler', 'tower', 'mirror', 'book', 'parry', 'lantern'], from: 35, affixes: ['str', 'int', 'con', 'haste'], gives: { killX: [0.15, 0.25] } },
          // The share of every hit it takes off while you are chilled. The
          // light armour: mail's mana cost would be a drawback.
          winterkeep: { boss: 'rimeQueen', name: 'Winterkeep', bare: true, bases: ['leather'], from: 45, affixes: ['con', 'int', 'str', 'warmth'], gives: { chillGuard: 0.25 } },
          cinderCrown: { boss: 'cinderKing', name: 'Cinder Crown', bases: ['cap'], from: 45, affixes: ['int', 'str', 'con', 'salamander'], gives: { burnX: [0.15, 0.25] } },
          // Turns between uses. After every cast, a hero of speed 1.2 could
          // step away from anything of speed 0.75 for ever: 60 casts in the
          // open and never touched, 10 standing, 32 with plain steps. Once
          // in 5 turns it is 35. (Tailwind does the same, for its mana.)
          stormstride: { boss: 'tempest', name: 'Stormstride', bare: true, bases: ['boots'], from: 45, affixes: ['int', 'haste', 'dex', 'con'], gives: { stride: 5 } },
          // A turn, up to `patienceMax` of them, and in a fight alone:
          // counted outside one, the best play is to wait at every door.
          patience: { boss: 'undermaw', name: "Maw's Patience", bases: ['leggings'], from: 50, affixes: ['str', 'int', 'con', 'mending'], gives: { patienceX: 0.25 } },
          // These two are plain numbers, 1 to 1.4 of an epic's roll at their
          // first depth (Constitution's is 93 health on 50, Wisdom's 29 mana
          // on 60).
          keyRing: { boss: 'keymaster', name: "Keymaster's Ring", bases: ['ring'], from: 50, affixes: ['con', 'int', 'str', 'haste'], gives: { hp: [90, 130] } },
          // What you kill leaves mould on the 3x3 round where it fell, 3 turns:
          // this share of the dead one's health a turn to every monster in
          // it. What the mould kills leaves none.
          motherroot: { boss: 'sporemother', name: 'Motherroot', bare: true, bases: ['staff', 'wand', 'dagger', 'maul'], from: 65, affixes: ['int', 'str', 'con', 'haste'], gives: { rootX: [0.06, 0.10] } },
          eye: { boss: 'maelstrom', name: 'Eye of the Maelstrom', bases: ['amulet'], from: 60, affixes: ['int', 'wis', 'con', 'elements'], gives: { mp: [30, 45] } },
        },
      },
      // Affixes. Value at depth d: (base + per x (d - 1)) x a roll of 0.75
      // to 1.25 (or the affix's own `roll`), rounded to `step`, never below
      // one step nor above its `max`, if it has one. pre: a prefix
      // (before the name), else a suffix ("of ..."). armoured: only on a
      // piece with armour. slots: only on bases of these slots (Tom,
      // 2026-12-16: "Weapons, Rings and Amulet allowed most/all affixes,
      // but armor was more about stats, regen, light and resistances"):
      // the % damage affixes are held or worn as jewellery, Clarity is
      // armour's. Items found before keep what they rolled, except where
      // rules.js `RESCALE` carries a change to saved pieces.
      //
      // The school affixes, and Keen beside them, beat a piece of
      // Intelligence or Strength (Tom, 2026-12-17: "we can make school
      // affix beat intelligence"; "build it at 1.5x"). A point of either is
      // 8% and their affix grows 0.4 points a depth, so a piece is 0.08 +
      // 0.032 a depth, for every school, on all nine slots. The school
      // affix was 0.10 + 0.025, on five, for one school: below it from
      // depth 5 on, so specialising was the weaker path (a fresh caster
      // with arcane on all five pieces: Lance 38 on depth 15, an ogre on 20
      // nine Lances, 72 mana). At 1.5x Intelligence's piece, 0.12 + 0.048:
      // +79% a piece on 15 to Intelligence's 56%; Lance 57 there, 70 on 20,
      // the ogre 6 Lances (4 with power mastered). The bosses' heroes carry
      // Intelligence on half of nine slots and the school on two or three,
      // so they barely move: the Magister 12 -> 10 Fireballs at 50%, the
      // warlord 13 -> 11 Exploits, 15 -> 12 Fireballs (depth table,
      // tools/scenarios.js school15k).
      affixes: {
        fiery: { pre: true, name: 'Fiery', mod: 'fireX', base: 0.12, per: 0.048, step: 0.01, slots: ['weapon', 'offhand', 'ring', 'amulet'] },
        frozen: { pre: true, name: 'Frozen', mod: 'coldX', base: 0.12, per: 0.048, step: 0.01, slots: ['weapon', 'offhand', 'ring', 'amulet'] },
        arcane: { pre: true, name: 'Arcane', mod: 'arcaneX', base: 0.12, per: 0.048, step: 0.01, slots: ['weapon', 'offhand', 'ring', 'amulet'] },
        charged: { pre: true, name: 'Charged', mod: 'stormX', base: 0.12, per: 0.048, step: 0.01, slots: ['weapon', 'offhand', 'ring', 'amulet'] },
        // Weapon damage (Tom, 2026-12-15, a gearless assassin who moved 4
        // Wisdom into Strength: "it's hard to get the EXACT stat you need
        // in a drop"). The martial school's answer to Fiery and the rest,
        // at their numbers (since 2026-12-17 +12% at depth 1, +4.8% a depth,
        // to beat a piece of Strength as they beat Intelligence; above). It
        // multiplies the whole weapon (2 + Strength + the staff), so Exploit,
        // Hamstring and the staff's bump all take it.
        keen: { pre: true, name: 'Keen', mod: 'meleeX', base: 0.12, per: 0.048, step: 0.01, slots: ['weapon', 'offhand', 'ring', 'amulet'] },
        // Glowing: no longer rolled (noRoll: never on a new item, never a
        // reforge's offer), kept so pieces found before keep their light.
        // Light comes free on top of a piece's affixes now (items.glow).
        glowing: { pre: true, name: 'Glowing', mod: 'light', base: 1, per: 0, step: 1, noRoll: true },
        str: { name: 'of Strength', mod: 'str', base: 1, per: 0.4, step: 1 },
        con: { name: 'of Constitution', mod: 'con', base: 1, per: 0.4, step: 1 },
        int: { name: 'of Intellect', mod: 'int', base: 1, per: 0.4, step: 1 },
        // Wisdom grows 0.2 a depth, not 0.4: spell costs barely grow, so a
        // pool that grew as fast as damage made mana free (see stats.per).
        // It was 0.1 until 2026-12-22, set when a point gave regen too; with
        // that gone Clarity beat it in any fight past 4 turns on depth 15, 7
        // on 35 (Tom: "a complete overlap, with Wisdom being weaker"). Now
        // it is 6 and 12: Wisdom for short heavy fights, Clarity for long
        // ones. At 0.4 a depth-35 caster casts Flame Fan 12 turns for free.
        wis: { name: 'of Wisdom', mod: 'wis', base: 1, per: 0.2, step: 1 },
        // Dexterity and Haste grow with depth as attributes do: what they
        // give is on a curve (stats.curves), so a deeper piece is always
        // better, by less each time. (Dexterity was a flat +2 for a day,
        // 2026-12-17, before the curves.)
        dex: { name: 'of Dexterity', mod: 'dex', base: 1, per: 0.4, step: 1 },
        haste: { name: 'of Haste', mod: 'haste', base: 1, per: 0.4, step: 1 },
        // Resistance (Tom, 2026-12-15, after a depth-13 helm rolled 85%):
        // a share of each hit, so it keeps its worth at any depth without
        // growing; it grows only 1% a depth, rolls wide (roll: 0.5-1.5 of
        // the value, not 0.75-1.25) so a deep piece can still be weak, and
        // never passes `max` on one ordinary piece, however deep (there may
        // be 100 depths). Three pieces to reach resistCap. Was 20% + 5% a
        // depth, which put one piece at the cap from about depth 11.
        warmth: { name: 'of Warmth', mod: 'resCold', base: 0.1, per: 0.01, step: 0.05, roll: [0.5, 1.5], max: 0.35 },
        salamander: { name: 'of the Salamander', mod: 'resFire', base: 0.1, per: 0.01, step: 0.05, roll: [0.5, 1.5], max: 0.35 },
        // Grounding (2026-12-19): storm's, for the Valley's storm area, the
        // same numbers as the other two. from: it rolls on nothing found
        // above depth 30, five floors before the first storm monster, so a
        // player can gear for the Tempest before the gate but no early
        // item wastes a roll on it.
        grounding: { name: 'of Grounding', mod: 'resStorm', base: 0.1, per: 0.01, step: 0.05, roll: [0.5, 1.5], max: 0.35, from: 30 },
        // The Elements (Tom, 2026-12-20): fire, cold and storm at once, a
        // third of one element's affix (base, per and max), so it never
        // replaces the matching piece for a dungeon's element but a set of
        // it carries a hero from one area to the next without a bag of
        // spares or a reforge each time. Three pieces: about 36% on depth
        // 35, a little over one Warmth. Not held back to depth 30 as
        // Grounding is: its fire and cold are of use from the start. Adds
        // to each element's resistance (rules.js kit), under resistCap.
        elements: { name: 'of the Elements', mod: 'resAll', base: 0.035, per: 0.0035, step: 0.01, roll: [0.5, 1.5], max: 0.12 },
        mending: { name: 'of Mending', mod: 'hpRegen', base: 0.05, per: 0.01, step: 0.01 },
        // Clarity: the only mana trickle, 1.25 a piece at any depth, on
        // armour only (was 0.2 + 0.05 a depth, anywhere).
        clarity: { name: 'of Clarity', mod: 'mpRegen', base: 1.25, per: 0, step: 0.05, slots: ['helm', 'body', 'legs', 'feet'] },
      },
      // Resistance from all worn gear together, at most this.
      resistCap: 0.75,
      // Light, free (Tom, 2026-12-20: "+ Light has to be free on gear or
      // else it'll never be chosen. All of my +1 Light gear was discarded"):
      // a magic, rare or epic piece glows (`light` more) on `chance`, on
      // top of its affixes, so it never takes the place of Intelligence or
      // Constitution. About one kept piece in five. Gear's light together
      // stops at lightCap, Ember Light's +3, so a full set cannot light
      // the level (the torch is 3; lit rooms are seen whatever it is).
      glow: { chance: 0.2, light: 1 },
      lightCap: 3,
      // Drops. A kill: an item, a healing potion, a mana potion, a scroll,
      // each rolled apart. A level: one item lying about on `floor` of them.
      // Items are budgeted per floor (Tom, 2026-12-17: "So we can start
      // thinking of 'drops per floor'?"): a dungeon's `itemsPerFloor` is
      // shared among a floor's monsters by weight, `item` for an ordinary
      // one and a big one's own `drop` (a brute 3x, an ogre 6x), so a full
      // clear drops about that many whatever the floor's size. At 8% a kill
      // the Warrens' floors (50-105 kills) dropped 7.9 items to the Abyss's
      // 1.6: 165 a clear, 3.3 epics, 9,600 in sales. Budgets 1 / 1.5 / 3
      // (Trial / Abyss / Warrens; the first two about what they dropped):
      // the Warrens ~74 items a clear, ~1.5 epics, ~7 ingots, ~4,100 in
      // sales, ~19,500 home, the tier-2 book about two runs again. The
      // boss's rare is on top. Potions stay per kill (below). Value: price x rarity x
      // (1 + valueGrow a depth); the merchant pays `sell` of it.
      // potion: healing only, 0.01 (Tom, 2026-12-17: "I don't use them very
      // often and they're purchasable"). At 0.04 (its half of the old 0.08
      // shared with mana) ~65 dropped a Warrens clear, 2-6 a level, as many
      // as a level's whole kill gold buys (4-7), so from the Warrens on
      // nobody bought healing and gold lost its last regular use. At 0.01:
      // ~16 a clear (0.5-1.5 a level), 1.4 an Abyss clear, 0.4 a Trial's;
      // the shop is the supply, each tier 13-31% of a level's kill gold
      // where it is sold (prices left as they are). mana 0.003, was 0.04 (Tom, 2026-12-17: "I currently have 44
      // and I've never popped one. If I had a stash of 10, that would be
      // pretty rich"): ~5 a Warrens clear (1,620 kills), 0.4 an Abyss
      // clear (139), 0.1 a Trial's (37). Five is 100 mana, about what a
      // Lance build lacks for one warlord fight on 35.
      // scrollsPerFloor: Scrolls of Mapping, 0.5 a floor in every dungeon,
      // shared evenly among the floor's monsters (the boss aside), so a
      // floor drops one every other level whatever its size (Tom,
      // 2026-12-18: "I have 131 and counting, since I only need 1 per
      // level"). It was 6% a kill: 2.2 a Trial clear, 7.9 an Abyss's, 96 a
      // Warrens's (4.6 a level, one read). The third per-kill drop found
      // multiplied by the Warrens' density, after healing and mana. Now
      // 2.5 / 5.5 / 10.5 a clear; the merchant sells the rest at 20 gold.
      drop: { item: 0.08, potion: 0.01, mana: 0.003, scrollsPerFloor: 0.5, floor: 0.5 },
      // valueGrow 0.08, was 0.25 (Tom, 2026-12-16: "Experience, gold and sell
      // value need to drop a lot more"): the monsters' +8% a depth.
      valueGrow: 0.08, sell: 0.25,
      // 20 since the menu pass gave items a page of their own (was 12).
      bag: 20,
      // The miner freed on the Mines' depth 40 sews the line bigger packs:
      // this many places more, for every hero after (rules.js bagMax).
      sack: 10,
      // Five more with the Lower Mines cleared (Tom, 2026-12-27: a whole set
      // for a second school is still pricey to reforge, so there is room to
      // carry one: "increase heirloom count and inventory 5 each dungeon").
      // The Deep Mines are to give the same again.
      deepSack: 5,
      // What death keeps (test 13, Tom 2026-12-14). The fallen's pack: the
      // one best item of `min` rarity or better that is not an heirloom
      // (rarity, then depth found, then worth), and `gold` of the gold; no
      // potions, nothing lesser ("they could just flood the inventory").
      // Guarded by the killer's kind (its whole pack, if it hunts in one),
      // with `hp` x health and `xp` x experience: the reclaim is revenge.
      pack: { min: 'rare', gold: 0.5, hp: 1.5, xp: 2 },
      // Heirlooms: a mark on an item, kept past death in the camp chest.
      // The first trip through the bottom portal unlocks them with one
      // place; more places cost banked experience (Tom: "allowing a variety
      // to stay with us may be desirable"). An attribute point costs
      // 15 x 1.5 each; a dive banks 100-300.
      // The list is the cap (Tom, 2026-12-15): one place free, four bought,
      // five in all, then the line holds no more. Flat 600 forever had no
      // ceiling, and Abyss experience (x4-6) made places cheap. A plateau,
      // not a slope: easy early, then locked until something new opens it
      // (later, a Blacksmith from a dungeon selling a second tier at about
      // ten times these: 1500, 3000, 6000...). Of nine worn slots, five
      // heirlooms is just over half a kit.
      // smith: the places the freed Blacksmith opens (Tom, 2026-12-16:
      // "he allows us to expand our heirloom chest, which opens up 5 more
      // slots"), bought on after the first five, at ten times their price.
      // mines: five more, once the Upper Mines are cleared (Tom, 2026-12-22:
      // "we may wear 9 pieces, but having off-spec items is desirable").
      // Together about one clear of the Mines' experience (~74,000), as the
      // smith's five are of the Warrens'. lower: the same again for the Lower
      // Mines (~200,000), with the bag's deepSack: twenty places, two sets.
      heirloom: { prices: [150, 300, 600, 600], smith: [1500, 3000, 6000, 6000, 6000], mines: [7500, 12500, 18000, 18000, 18000], lower: [20000, 34000, 48000, 48000, 48000] },
      // The smith's forge (Tom, 2026-12-16: "I like the forge concept,
      // especially reforging or raising item's levels"). Placeholders, to be
      // felt in play.
      // salvage: ingots an epic breaks into, and nothing else does (Tom,
      // 2026-12-17: "salvaging may be limited to Epics"). Rares salvaged at
      // 1 each were ~33 of a Warrens clear's ~49 ingots, far from "scarce,
      // and cost an epic"; now ~16 a clear (3.3 epics), and rares are sold.
      // Ingots are the line's, kept by the smith: a death does not take them.
      // No raise (built 2026-12-16, taken out 2026-12-17, Tom: "it feels
      // like it takes the incentive to look for new gear"): a piece stays
      // the depth it was found at, so deeper finds replace it, heirlooms too.
      // reforge (Tom, 2026-12-17): an affix of a rare or an epic, for
      // `reforge` ingots a try. A try offers the same affix rerolled and
      // `offers` others from the slot's list the item lacks; take one or
      // keep what was there. Never the epic's signature.
      // Any affix, any number of them, since 2026-12-24 (Tom: "steady,
      // reliable and EARNED"). A piece used to lock to the first affix
      // reforged, so that "random pieces can't be made perfect"; ingots
      // already saw to that, and all the lock did was send epics two
      // affixes off to salvage. At 3 a try, one named affix is 3 offers of
      // the 8 an armour piece lacks (37%, ~8 ingots, 4 epics) or of the 12
      // a weapon or jewel lacks (25%, ~12 ingots, 6 epics): two or three
      // on one armour piece is about a Warrens clear's ~23 ingots. A try
      // rolls at the piece's own depth, so deeper finds still replace it.
      // Too quick? Raise this price; don't bring the lock back.
      // Salvage 2, was 5 (2026-12-20): epics went from 2% to 10% of drops,
      // so at 5 a Warrens clear gave ~58 ingots (19 reforges) to today's
      // 12; at 2, ~23 (Tom: "Let's just cut salvage to 2 ingots").
      // reshape (2026-12-24): what a rare or epic weapon or off-hand costs
      // to become another kind of the same slot, keeping its affixes, its
      // signature and its depth. With 4 weapons and 7 off-hands where there
      // were 1 and 2, the kind you want is that much rarer; this keeps a
      // piece already reforged from being junk the day a better kind drops.
      // An Artifact breaks into what an epic does; its bonuses are reforged
      // as an epic's are, its gift and an Ancient's heavy one never.
      // sign: ingots to change an epic's signature, once the smith's old
      // master is home (the Lower Mines): 3 offers of the 19 others, so one
      // exact signature is 16% a try, and any of four you'd be glad of 53%.
      forge: { salvage: { epic: 2, artifact: 2 }, reforge: 3, offers: 3, reshape: 5, sign: 6 },
      // Epic signatures, one an epic, always for one school (Tom,
      // 2026-12-15). lv: one free mastery point in every spell of the
      // school, on top of the pool; each attribute still stops at 3, so
      // three such pieces fill a spell and nothing passes it. The point is
      // the item's: taking it off takes back that point (the line it went
      // to), never an earned one. thrift: that share off the school's
      // spells' mana, exact (mana is fractional, so 10% of 3 is 2.7, not a
      // third off), all gear together at most `cap`, so a spell never
      // costs nothing. drain: that share of maximum mana back for each kill
      // by the school's spells (a burn's included): per kill, not per hit,
      // so a chain or a fireball through a weak pack pays for itself.
      signatures: {
        lv: { v: 1 },
        thrift: { v: 0.10, cap: 0.5 },
        drain: { v: 0.05 },
        // pierce (Tom, 2026-12-15, Cold spells on a frost jackal pack):
        // that share of what a monster resists of the school is not
        // resisted, of whichever type the school's hits meet (one rule
        // since 2026-12-19): fire, cold and storm their element (a cold
        // monster takes 50 of a 100 cold hit; one epic makes it 62.5, the
        // cap 75); Arcane and Shadow armour (Exploit's own bypass adds to
        // it). Storm rolls it too now that storm monsters are planned.
        // Damage only: a cold monster is still never chilled or frozen.
        // Capped at `cap` of all gear together (Tom: "full piercing damage
        // would completely take away that part of the game"): two epics
        // reach it; an Artifact may carry the whole 50% (see ROADMAP).
        pierce: { v: 0.25, cap: 0.5 },
      },
      // Rares are named, not described: two words. Epics too, from their
      // own lists: "Diadem of Ruin".
      epicA: ['Sorrow', 'Vigil', 'Ruin', 'Oath', 'Wake', 'Dirge', 'Hallow', 'Omen'],
      epicB: { weapon: 'Reach', offhand: 'Bulwark', helm: 'Diadem', body: 'Raiment', legs: 'March', feet: 'Path', ring: 'Seal', amulet: 'Relic',
        // By kind, where it has its own; else its slot's.
        wand: 'Whisper', dagger: 'Fang', maul: 'Verdict', tower: 'Rampart', mirror: 'Gaze', book: 'Codex', parry: 'Answer', lantern: 'Beacon' },
      rareA: ['Storm', 'Grim', 'Dusk', 'Ember', 'Frost', 'Hollow', 'Bright', 'Raven', 'Ash', 'Iron', 'Pale', 'Wyrm'],
      rareB: { weapon: ['Branch', 'Rod', 'Spine'], offhand: ['Ward', 'Eye', 'Guard'], helm: ['Crown', 'Visor', 'Brow'], body: ['Mantle', 'Shell', 'Coat'],
        legs: ['Greaves', 'Stride', 'Wraps'], feet: ['Tread', 'Step', 'Soles'], ring: ['Loop', 'Band', 'Coil'], amulet: ['Charm', 'Heart', 'Star'],
        wand: ['Twig', 'Needle', 'Quill'], dagger: ['Thorn', 'Tooth', 'Sting'], maul: ['Hammer', 'Knell', 'Fist'], tower: ['Wall', 'Gate', 'Bastion'], mirror: ['Glass', 'Face', 'Pool'],
        book: ['Pages', 'Verse', 'Folio'], parry: ['Catch', 'Hook', 'Retort'], lantern: ['Lamp', 'Wick', 'Glow'] },
    },

    // Sight. In the dark you see `infra` tiles (everyone's innate
    // infravision); the torch lights `torch` tiles. A lit room is seen
    // whole, from anywhere you can see into it. Rooms are lit less often
    // the deeper you go: litFall less chance a level, never below litMin.
    // rest: a sleeping monster further off than this does not stop a rest.
    sight: { infra: 1, torch: 3, lit: 0.9, litFall: 0.12, litMin: 0.15, rest: 10 },

    // How floors are laid out (Tom, 2026-12-23: a new map "changes a lot
    // without changing the numbers in a fight"). Each dungeon's `layouts`
    // weighs the styles; none named is a web. rules.js FLOORS makes them.
    //   far: the way down is in a room at least this share of the longest
    //     walk from the arrival.
    //   web.loops: extra hallways, as a share of the rooms.
    //   caves.rock: how much starts as rock, passes: the times it is
    //     smoothed, least: the floor it must leave, as a share of the map.
    //     box: how far apart its chambers are, and the ground each places
    //     things in. berth: no monster starts nearer. No light in one, ever:
    //     half the chambers were lit for a day, and it was no cave (Tom).
    layouts: { far: 0.7, web: { loops: 0.2 }, caves: { rock: 0.44, passes: 5, least: 0.3, box: 9, berth: 6 },
      // villages (and `round`, the same with round halls): halls, how many;
      // hallW, hallH, round: their inside, a round one's by its height;
      // apart: open ground between two; doors each; rocks: boulders and
      // stands of trees (`trees` the share), cover for a fight in the open.
      // perHall: monsters in the biggest hall, smaller ones by floor;
      // outside: the share in camps, which hold a pack or perCamp each, up
      // to `camps` of them. far: as above. berth: no monster starts nearer.
      // cells (the Prison): three long lamplit halls, cells above and below
      // each, joined by passages. wide: a cell's width; sealed: the share
      // walled up for good, knocked: broken through into the next one.
      // shut: how many have their door shut, `quiet` of those with nobody
      // in; the rest stand open, `held` of them with someone in. perCell:
      // monsters at most; hall: the share out in the halls. berth, as above.
      // The first draft's 48 doors a floor were to be all shut: a chore.
      // halls (the Throne): a web of a few great rooms, always lit, with a
      // pillar every 5 x 4 tiles. Lit, because which one to stop first is
      // only a question if you can see them.
      halls: { rooms: [8, 11], roomW: [14, 21], roomH: [9, 13], every: [5, 4] },
      cells: { wide: [4, 8], sealed: 0.12, knocked: 0.15, shut: [13, 17], quiet: 4, held: 14, perCell: 6, hall: 0.12, far: 0.7, berth: 8 },
      villages: { halls: [6, 8], hallW: [8, 14], hallH: [5, 9], round: [7, 11], apart: 6, doors: [1, 2], rocks: [26, 36], trees: 0.65, perHall: 12, outside: 0.2, perCamp: 4, camps: 16, far: 0.5, berth: 9 },
    },

    // Doors (the Prison): how near you hear what is behind one, and how
    // many behind it sound like a crowd.
    door: { hear: 2, crowd: 8 },
    // Dens (Tom, 2026-12-23, from Angband and Moria: "a room-within-a-room"):
    // one on each of the Prison's webs, never on a boss's floor. A walled
    // chamber in a room, a door on opposite sides, a company asleep in it;
    // or (`checker` of them) a block with every other tile a pillar. A fight
    // you choose, so its monsters and its prize (a rare, and `gold` x depth)
    // are on top of the floor's. companies: [up to depth, who, how often].
    // Twelve of one kind was the first idea: fought out under the real
    // rules, a half-geared caster in the doorway won nearly every time with
    // 56-86% health left. The guards, with crossbows behind them, win 3 in 10.
    den: {
      checker: 0.33, gold: 15,
      companies: [
        [39, [[{ turnkey: 7, crossbow: 4, gaoler: 1 }, 2], [{ convict: 14 }, 1]]],
        [80, [[{ turnkey: 6, crossbow: 4, manacled: 2 }, 2], [{ convict: 14 }, 1]]],
      ],
      pillars: { turnkey: 4, crossbow: 2, forgotten: 2 },
    },

    // Shrines (Tom, 2026-12-23: "SOMETHING ELSE to find in the dungeon").
    // On `chance` of the floors (none in a dungeon with shrines: false),
    // in a side room: `offers` boons drawn when the floor is made, or the
    // way home. One choice, one use. A boon lasts `floors` floors, the one
    // it is taken on included: floors and not turns, or finding one would
    // start a clock and hurry a player who came to look around.
    // The rule for a new one (Tom, taking out +50% experience): a boon
    // changes how a floor is cleared, never what it pays.
    shrine: {
      chance: 0.5, offers: 2, floors: 2,
      boons: {
        swift: { name: 'Swiftness', color: '#9af0c0', speed: 0.2, note: 'you act 20% faster' },
        might: { name: 'Might', color: '#ffa070', x: 0.2, note: 'everything you do hits 20% harder' },
        stone: { name: 'Stoneskin', color: '#c8c0b0', cut: 0.2, note: 'you take 20% less damage' },
        focus: { name: 'Focus', color: '#8fb4ff', save: 0.25, note: 'spells and skills cost 25% less mana' },
        sight: { name: 'Sight', color: '#ffe08a', light: 3, note: 'you see 3 tiles further, and the next floor comes already mapped' },
      },
    },

    // Who lives on a level. count = base + per x depth (a pack counts as
    // packSlots of it). Every monster's health and damage grow by
    // depthGrow a level: 0.08 (was 0.15, test 10), since depth now brings
    // new kinds, one a level, and older kinds fade (each dungeon's weights,
    // test 14). No monster starts in your arrival room until safeUntil; past
    // it, each one has startRoom x (depth - safeUntil) chance of doing so,
    // up to startRoomMax ("sometimes made me freak out"). Experience and gold
    // a kill grow faster, by rewardGrow a level (x2.4 at depth 5 against x1.6
    // health; Tom, test 8): deep is riskier and pays for it, shallow is safe
    // and slow.
    // startRoomCap (Tom, 2026-12-16, the bigger Warrens): never more than
    // this many in the arrival room (Tom: 5 "is already a lot if all of the
    // monsters are archers"); a group that would pass it goes to
    // another room. Before it, an unlucky Warrens level put 21 there.
    spawn: {
      // rewardGrow 0.08, was 0.35 (Tom, 2026-12-16): a full Warrens clear paid
      // 80k gold; at 0.08, and a kill's pay divided by the dungeon's density
      // (rules.js mon), about 15k. "The per-kill rate can drop as we
      // increase monster density."
      base: 3, per: 1, depthGrow: 0.08, rewardGrow: 0.08, safeUntil: 3, startRoom: 0.04, startRoomMax: 0.25, startRoomCap: 5, packSlots: 3,
    },

    // Elites (2026-12-19; Tom: "Do we have mini-boss type monsters yet?"):
    // an ordinary monster, chosen when its level is made, with x`hp`
    // health, x`dmg` hit, x`xp` experience and gold, an item always (magic
    // or better), and one trait, in its name. perLevel x the dungeon's
    // density a level: about 1 in the Abyss, 2 in the Warrens and the
    // Vale. Never in the Trial (its `elites: false`), never a boss, an
    // escort or a pack's guard. One of a pack may be one; its pack is
    // with it. On depth 40 an elite snow lurker is about 1,090 health, a
    // quarter of the Rime Queen: 3-4 turns of a boss attack.
    // Traits are mostly rules the game has already (speed, the aura,
    // armour, the wraith's drain, the lurker), so one build makes every
    // dungeon's monsters new again; splitting is the new one.
    elites: {
      perLevel: 0.8, hp: 3, dmg: 1.25, xp: 4, gold: 4, color: '#f0c860',
      traits: {
        swift: { name: 'Swift', speedX: 1.5, text: 'half again as fast' },
        frost: { name: 'Frost-touched', aura: { radius: 2, chill: 2 }, text: 'its cold chills you within 2 tiles' },
        ironhide: { name: 'Ironhide', armour: 0.25, text: '+25% armour' },
        // drain: mana a hit, x the depth's growth (3 on depth 1, 11 on 35).
        soul: { name: 'Soul-eating', drain: 3, text: 'every hit that lands drains mana' },
        unseen: { name: 'Unseen', lurks: true, text: 'unseen until beside you, sensed or hit' },
        // split: on death, this many of its kind, ordinary, at half an
        // ordinary one's health, awake beside where it fell.
        splitting: { name: 'Splitting', split: 2, text: 'splits in two when it dies' },
      },
    },

    // A monster that wakes cries out: every sleeper within this many tiles
    // wakes too, seen or not. This is what makes a pull a decision: hit the
    // rat next to the brute and you get both.
    shout: 5,

    // Spells. Damage is power +/- spread, rounded. grow: what one mastery
    // level adds to each attribute (cost subtracts), so a spell's attributes
    // are just the keys here. Frost trades damage for time: a chilled
    // monster moves at slowX speed for `chill` of its turns.
    //
    // Damage, cost, range: any two, never all three (Tom, 2026-12-13; see
    // DESIGN.md). Splash counts as reach. Uncapped range outgrows every
    // detection ring and the room becomes a shooting gallery.
    //
    // travel: 'line' flies on past the tile aimed at, 'tile' lands on it
    // (see flight() in rules.js).
    //
    // Test 9 (schools, Tom 2026-12-14): every spell belongs to a school, and
    // a character casts from two schools at most. kind: 'attack' does
    // damage; 'control' lands on a monster without damage (Freeze had it; none now); 'self'
    // is a utility spell cast on yourself (no target). A utility spell never
    // learns from its own casts (an empty room would be free practice): it
    // learns from every hit its school's other spells land. Its mastery
    // grows strength and cost only, never range (Tom's utility rule).
    // Names are plain in tiers 1-2 (Tom: Bolt, not Arcane Bolt).
    spells: {
      // ARCANE, raw force. The cannon: long, steady; reaches 6, up to 9.
      bolt: { name: 'Bolt', school: 'arcane', kind: 'attack', color: '#a8b8ff', travel: 'line', power: 6, spread: 1, cost: 4, range: 6,
        grow: { power: 1.5, cost: 0.5, range: 1 } },
      // The sniper rifle: hard and far, costly, and it goes through. pierce:
      // monsters it passes through after the first; each one passed costs
      // `falloff` of the damage (a bullet slowing), so 11, 7, 5.
      // Cost 10, range 7 (were 8 and 9; Tom, 2026-12-14: "I don't even use
      // Bolt"). Even per mana with Bolt, it won on TURNS: twice the damage a
      // turn, armour's flat cut barely felt (11 -> 8 against Bolt's 6 -> 3),
      // and range 9 outranged archers (7), so they never shot back. Players
      // rest between fights, so mana a cast is a weak lever and the pool is
      // the real one: at 10, a full pool of 16 holds one Lance and a Bolt.
      // Range 7 trades shots with an archer on even terms. Power kept: the
      // big hit is what a Lance is.
      // bypass 0.5 (Tom, 2026-12-16, "Yes, half"): Lance ignores half of a
      // monster's armour. With Exploit ignoring it and fire, cold and storm
      // never cut, armour taxed arcane alone, and Lance was the worst attack
      // on a boss (88 a turn on 35; 132 now). Bolt stays fully cut. An
      // arcane epic's Piercing adds to the half, so two of them (50%, the
      // cap) take Lance through all of it (Tom, 2026-12-17: "its fine for
      // Lance to bypass all armor if geared right").
      // cost 8, -0.5 a mastery point to 6.5 (Tom, 2026-12-17, back from
      // the 10 above): the reasons for 10 were a flat armour cut that
      // spared big hits and range 9, both gone. At 10, a pierce-mastered
      // Lance needed 220 mana for the warlord, 11 potions past a 50%
      // caster's 118 for a 12-turn fight (Fireball: none). At 8: 6. The
      // split it keeps: Bolt the better spell a mana at every mastery
      // (21.7 on the warlord on 35; Lance 16.5, 20.3 cost-mastered), Lance
      // the better a turn (x2.4 Bolt's hit). Cost mastery at 1 a point
      // would have reached 5 and beaten Bolt at both.
      lance: { name: 'Lance', school: 'arcane', kind: 'attack', color: '#d0d8ff', travel: 'line', power: 11, spread: 1, cost: 8, range: 7, pierce: 1, falloff: 0.35, bypass: 0.5,
        grow: { power: 2, cost: 0.5, pierce: 1 } },
      // An early warning: every monster within `radius`, through walls, for
      // `duration` of your actions. No walls, no light. Its monsters are
      // targetable (Tom, 2026-12-18; was "no targeting"): Tab and F take
      // one in a clear line, as a click always could.
      sense: { name: 'Sense Monsters 1', school: 'arcane', kind: 'self', color: '#c8a8ff', cost: 3, radius: 15, duration: 100,
        grow: { duration: 50, cost: 0.5 } },

      // ARCANE II (Tom, 2026-12-17), from the Loremaster at tier2Price. A
      // tier is a fresh take on its school, not more of the same: tier 1
      // fades at every wing's gate (monster health jumps about x1.75 there,
      // and mastery is capped, so a mastered Lance cannot follow). So a
      // tier's attacks hit about as hard fresh as the tier below mastered,
      // and cost about x1.75 (SCHOOLS.md rule 1, back in force: Tom, "we
      // have no choice but to create spells that hit harder and cost more
      // mana"). Arcane stays force: it pushes, it pierces, armour cuts it.
      //
      // Mortar: a shell lobbed over walls. Aimed at any tile you have seen,
      // or a monster you sense (Sense Monsters is its spotter), within
      // `range`, never nearer than `minRange` (Explosion is the close one).
      // The tile it lands on takes the full hit, the ring around it `ring`
      // of it. Power 16 = a mastered Lance's 17, cost 14 = Lance's 8 x 1.75.
      // bypass 0.5, and +3 power a point (Tom, 2026-12-17, "I like the
      // changes to mortar"): built first fully cut by armour and +2 a
      // point, the depth table showed it a step up only where nothing was
      // armoured. On 35, mastered, the 50% hero: unarmoured 280, an ogre
      // 182, the warlord 140, against Lance's 216 / 179 / 162; and +2 grew
      // it x1.375 where Bolt grows x1.75 and Lance x1.55. Now 16 -> 25
      // (x1.56): mastered 318 / 262 / 238, x1.47 Lance on all three; fresh
      // 203 / 168 / 152, about a mastered Lance, as the tier rule asks.
      // About 510 a shell on a goblin pack of four, fresh. Range 6, frozen (Tom: "useful
      // around corners and around rooms, but not ... long enough to nuke
      // people across the screen"). Splash: 3x3, then radius 2 (13), then
      // 2.5 (21): capped at two levels (caps), as a third made 29 tiles at
      // full mastery, an emptied room a shell.
      mortar: { name: 'Mortar', school: 'arcane', kind: 'attack', color: '#c0a8ff', travel: 'lob', power: 16, spread: 2, cost: 14, range: 6, minRange: 2, splash: 1, ring: 0.5, bypass: 0.5,
        grow: { power: 3, cost: 1, splash: 0.5 }, caps: { splash: 2 } },
      // Explosion: force out from you. Everything within `radius` in a clear
      // line takes the hit (walls block it, the dark does not), falling off with distance: full beside you,
      // `edge` (half) at the radius's edge, evenly between (Tom,
      // 2026-12-18: "Build it: full beside you, half at the edge"). It was
      // 1 / distance (Tom, "I love the falloff idea"), fixed per tile, so a
      // mastered radius 5 only added rings at 5-8 where the hit beside you
      // was 25 (Tom: "Making the radius bigger is almost useless like
      // that"); now 25, 22, 19, 16, 13. Radius 2 is unchanged (half at 2).
      // A packed room takes 64 hits' worth, not 33: at about 200 health a
      // Warrens monster on 35, still a tenth of each a cast. Each one is
      // pushed `push` tiles straight away from you (`pushHeavy` for heavy
      // monsters and bosses). Push 3, not 2: goblins move 2 a turn, so a
      // 2-tile push brought them back at once and bought nothing. Slam: a
      // monster stopped by a wall, ice or another monster takes `slam` of
      // its hit again, and so does the monster it hit (Tom's Telekinetic
      // Punch, folded in). Damage starts at Frost Shard's (Tom: "Kinda
      // weak, but not non-existent"); its job is the push. The radius grows
      // to 5 (Tom: "a mastered radius of like 5 or 6"), which the falloff
      // keeps from being a room-clearer.
      // Push grows, slam no longer does (Tom, 2026-12-19: "normal monsters
      // can get pushed more, which matters a lot more when they're faster.
      // I was using explosion and nothing moved"). A push is undone before
      // you act again by a monster's speed: a jackal (2) thrown 3 came back
      // 2, and 4 when a frost bite had you at half speed, so in the Vale it
      // landed exactly where it stood. Push 3 to 6 mastered: 4 tiles net
      // against a jackal, 2 while you are chilled. Heavies and bosses stay
      // at pushHeavy 1: a boss (speed 0.75) thrown 3 would take 4 turns to
      // come back, Explosion and three Mortars a cycle with no blow ever
      // landing, the kite his speed was set to stop. Slam is a fixed half
      // of the hit (was 0, growing to 1.5): a wall still hurts, and the
      // points go to control rather than damage, its job.
      explosion: { name: 'Explosion', school: 'arcane', kind: 'area', color: '#b8c4ff', power: 3, spread: 1, cost: 6, radius: 2, edge: 0.5, push: 3, pushHeavy: 1, slam: 0.5,
        grow: { power: 1, radius: 1, push: 1 } },
      // Mana Aura 1: holds back `reserve` of your mana pool while it lasts,
      // and multiplies the damage of every spell you cast, any school
      // (not martial skills), by 1 + `x`. No mana spent: the held-back
      // pool is the price, and letting it lapse gives it back (Tom). A
      // multiplier on the total, not a bonus added in: added to a x4.8
      // total, +10% was +2%; multiplied, it is 10% for every hero at every
      // depth, and never drifts. Fresh, +5% a cast for 12% of the pool (a
      // short fight's spell: 8% less from a full pool); mastered, +12.5%
      // for 6% (6% more), nearly free, the sign to look up a tier.
      aura: { name: 'Mana Aura 1', school: 'arcane', kind: 'self', color: '#9ab4ff', cost: 0, x: 0.05, reserve: 0.12, duration: 150,
        grow: { x: 0.025, reserve: -0.02, duration: 50 } },

      // ARCANE III (2026-12-27; what tier 3 is for: Fire III).
      // Gravity Well: after the monsters move, each turn, everything in a
      // clear line of its centre is dragged `pull` tiles in (a heavy one
      // `heavy`, a boss or a rooted thing none) and crippled. It does no
      // damage: it holds a crowd where Mortar and Explosion want it.
      well: { name: 'Gravity Well', school: 'arcane', kind: 'attack', color: '#b890ff', travel: 'ground', radius: 4, turns: 3, pull: 2, heavy: 1, cripple: 2, cost: 18, range: 7,
        grow: { cost: 2, turns: 1, range: 1 } },
      // Disintegrate: one cast draws it in (the mana is paid then), the next
      // lets it go, aimed then: everything on the line to its full range,
      // through armour and through rock, which it leaves open behind it.
      // Drawn, it keeps `hold` moves, so it can open a fight but cannot be
      // carried about all day. At 45 it lost to Mortar's 660 a turn: it is
      // two turns, so it must be worth two.
      disint: { name: 'Disintegrate', school: 'arcane', kind: 'attack', color: '#d0b0ff', travel: 'beam', power: 60, spread: 6, bypass: 1, hold: 10, cost: 26, range: 9,
        grow: { power: 5, cost: 1, range: 1 } },
      // Force Door (Tom's idea, over a shield of mana: a mage's health is
      // many times its mana): seals a gap up to `wide` across, wall to wall.
      // Your spells go out through it and you walk through it; no monster
      // does, and nothing they throw. Wider than that it is refused, not
      // left with a hole in it.
      door: { name: 'Force Door', school: 'arcane', kind: 'attack', utility: true, color: '#98a8ff', travel: 'gate', wide: 3, turns: 5, cost: 18, range: 4,
        grow: { turns: 1, cost: 2 } },

      // FIRE, costly and powerful, and it burns. burn: the hit again as
      // damage over `burnTurns` of the monster's turns, `burn` of it in all;
      // burns stack, so a second fireball adds a second burn.
      // Power 8 (was 5; Tom, 2026-12-14): the spell budget showed Lance
      // (12.8 a cast) out-bursting it (7.5), when fire is the school meant
      // to drop high damage. Now 12 a cast with the burn. Cost 8 (was 6,
      // Tom): at 6 it also led value per mana (2.0 against Bolt's 1.5), and
      // fire is meant to be costly; at 8 it is level with Bolt, 1.5.
      // Splash (Tom, 2026-12-14): three upgrades a spell, one of them the
      // special. Fireball takes splash and freezes range at 5; cost stays,
      // since it is the costly one. Half a tile a level: a monster is hit
      // within splash + 0.5, so the shapes go target, plus (5 tiles), 3x3
      // (9), radius 2 (13). A full tile a level reached 37 tiles at 8
      // damage plus burn: an emptied room a cast.
      fireball: { name: 'Fireball', school: 'fire', kind: 'attack', color: '#ff9a4a', travel: 'line', power: 8, spread: 2, cost: 8, range: 5, burn: 0.5, burnTurns: 3, splash: 0,
        grow: { power: 1.5, cost: 0.5, splash: 0.5 } },
      // Weak and far; what it leaves is Kindled: every fire hit on that
      // monster (burns included) does `kindle` more, for `kindleTurns`.
      // A fresh Flame refreshes it; it never stacks.
      flame: { name: 'Flame', school: 'fire', kind: 'attack', color: '#ffc85a', travel: 'line', power: 2, spread: 1, cost: 3, range: 7, kindle: 0.3, kindleTurns: 5,
        grow: { power: 1, cost: 0.5, kindle: 0.1 } },
      // Fire's sight: your carried light reaches `light` tiles further, for
      // `duration` actions. Everything in it is seen: walls, floor, monsters.
      ember: { name: 'Ember Light 1', school: 'fire', kind: 'self', color: '#ffb070', cost: 3, light: 3, duration: 100,
        grow: { duration: 50, cost: 0.5 } },

      // FIRE II (Tom, 2026-12-18: "Yeah, let's talk fire!"), from the
      // Loremaster at tier2Price. Fire leans into area and burning, away
      // from efficiency, and is never cut by armour. Its tier 1 mastered
      // (Fireball, power and splash) is 12.5 + 50% burn on a 3x3 at range
      // 5 for 8: 239 a target at the 50% hero on 35 (spells x12.7; a
      // Warrens monster averages 153 there).
      //
      // Flame Fan: the wave, a cone from you, aimed at any tile (the
      // direction is what counts). Every monster within `length` tiles and
      // 45 degrees of the aim, in a clear line, takes the hit and a burn.
      // Fresh = mastered Fireball (the tier rule): 12 + 50% burn, 228 a
      // target on 35, on a cone 3 long (11 tiles), cost 14 (8 x 1.75).
      // Mastered 18: 343 a target, x1.44 Fireball, the step Mortar takes
      // over Lance (x1.47). Length capped at one point, 4 long (20 tiles):
      // 5 long was 27 tiles at 343, an emptied room a cast, which Fireball
      // already refused at 37 (Tom: "capping at 4 is good. It's powerful,
      // AoE, but more limited on distance").
      flameFan: { name: 'Flame Fan', school: 'fire', kind: 'attack', color: '#ff7a3a', travel: 'cone', power: 12, spread: 2, cost: 14, length: 3, burn: 0.5, burnTurns: 3,
        grow: { power: 2, length: 1, cost: 1 }, caps: { length: 1 } },
      // Ignite: cashes in. The first monster on its line takes `power` and
      // `ignite` x the burn it has left, at once, and its burns end. Kindle
      // and Fire Heart count on all of it, as on any fire hit.
      // Why x3 and not the drafted x2 (2026-12-18): a burn bites the turn it
      // is set and lasts 3 turns, so stacked casts leave only about the last
      // two's burn waiting (~80 on the warlord, not the ~160 first guessed),
      // and the turn spent on Ignite is a turn without a Fan or Fireball.
      // Cashing pays only above about x3.4, so x2 made a boss fight WORSE
      // (Fireballs then Ignite 221 a turn against Fireball alone 235). x3
      // fresh is even on a boss and ahead after a Fan has stacked a crowd's
      // burns; x4 mastered is +7% on Fans alone (360 against 338), and the
      // payoff with Fire Heart (468): the depth table's boss plan.
      // Kindle and the Heart count on the cashed burn again, though it was
      // boosted when set: kept (Tom, 2026-12-18: "it's the product of 3
      // steps"). With Flame in the rotation the kit is x1.6 a Fan, x2.1
      // with the Heart; see ROADMAP, Fire II, before turning anything.
      // Grows the multiplier (to 4), cost (to 3) and range (to 9).
      ignite: { name: 'Ignite', school: 'fire', kind: 'attack', color: '#ffb43a', travel: 'line', power: 4, spread: 1, cost: 6, range: 6, ignite: 3,
        grow: { ignite: 1 / 3, cost: 1, range: 1 } },
      // Fire Heart 1: fire's buff, cast before a fight like the others.
      // Fire spells cost `save` less (with gear's Thrift, never past 90%)
      // and do `hot` more damage, hits and the burns they set alike. 15%
      // and +8% fresh; mastered 30% and +20%, 250 moves.
      // Not "burns bigger", as drafted (Tom, 2026-12-18: "I hope that's not
      // too 1-dimensional"): with the Fan setting burns and Ignite cashing
      // them, a third spell about burns made the whole book one idea, and
      // doubling burns made a mastered Heart alone x1.33 a Fan, more than a
      // tier. +20% is above Mana Aura's x1.125 because it is fire's only and
      // is paid in its own cast, not a held-back pool. The cut stops at 30%:
      // fire is the costly school, and 35% on top of cost mastery made it
      // the efficient one (a mastered Fan 12 -> 8.4, Fireball 8 -> 5.6).
      // If Fan + Ignite + Heart (x1.4 a Fan) plays too strong, `hot` is the
      // lever, not Ignite.
      fireHeart: { name: 'Fire Heart 1', school: 'fire', kind: 'self', color: '#ff5a2a', cost: 6, save: 0.15, hot: 0.08, duration: 100,
        grow: { save: 0.05, hot: 0.04, duration: 50 } },

      // FIRE III (Tom, 2026-12-27: "Since Tier 3 is end-game, I'm going to
      // go a little nuts with this"). The tier-3 books are the Loremaster's,
      // once the Maelstrom is beaten: he writes them from what your line saw
      // it do. Tier 3 is the last tier, and is meant to matter without
      // retiring tier 2 (Tom is fine with a school casting both): each spell
      // does something tier 2 cannot, and all four elemental books were
      // fought out before they were built (ROADMAP, "Tier 3"). The final
      // dungeons' monsters get their health with these in mind.
      //
      // Meteor (Tom: slow, a large radius, over walls, and nothing hears it
      // coming): on any floor you have seen in range, walls or not, landing
      // `delay` turns after the cast (its own turn not counted). It burns
      // half the hit again: the first draft had no burn, for fear of
      // Ignite, and simulated it ends a lone heavy a third sooner (20 casts
      // to 29) and wins no more fights, so it stayed.
      meteor: { name: 'Meteor', school: 'fire', kind: 'attack', color: '#ff7038', travel: 'sky', power: 30, spread: 4, burn: 0.5, burnTurns: 3, delay: 2, radius: 3, cost: 28, range: 9,
        grow: { power: 5, cost: 2, range: 1 } },
      // Firewall: `long` tiles from your feet along the way you aim, any
      // distance off, to the first wall. Each monster is burned once a turn,
      // for standing in it or for walking through. Never you. It lay ACROSS
      // the aim at first, and Tom "couldn't get it to position nicely to
      // hit any targets" (2026-12-27): what comes at you crosses a line in
      // one turn, but walks the length of this one. It needs no range.
      firewall: { name: 'Firewall', school: 'fire', kind: 'attack', color: '#ff9850', travel: 'wall', power: 6, spread: 1, burn: 0.5, burnTurns: 3, long: 7, turns: 6, cost: 18,
        grow: { power: 1, long: 1, cost: 2 } },
      // Phoenix Heart: nothing to cast. Once a dive a killing blow leaves
      // you `back` of your health. Nothing to master either: a second life
      // that grew would be the only thing worth points.
      phoenix: { name: 'Phoenix Heart', school: 'fire', kind: 'passive', color: '#ffc080', cost: 0, back: 0.3, grow: {} },

      // COLD, weak on purpose (Tom): the chill and the hold are paid for out
      // of its damage. Short, cheap and soft; what it buys is time, and with
      // splash, time on a group. splash: tiles around the impact that are
      // hit too (0 = the target only). Cost frozen at 3 (Tom, 2026-12-14:
      // three upgrades a spell; it is already the cheapest attack). A full
      // tile a level: 3x3, then radius 2.5 (21 tiles), then 3.5 (37), fine
      // at 2 damage.
      frost: { name: 'Frost Shard', school: 'cold', kind: 'attack', color: '#9fe6f0', travel: 'tile', power: 2, spread: 1, cost: 3, range: 4, splash: 0, chill: 3, slowX: 0.5,
        grow: { power: 1, range: 1, splash: 1 } },
      // Frozen Field (Tom, 2026-12-16; replaces Freeze, which he never cast:
      // "stopping a target is usually less useful than killing it", and a
      // frozen monster beside you still hit you). Every empty tile around
      // you fills with an ice block: a fort for the moment you land among
      // six monsters. Blocks stop movement, not sight: you cast out, archers
      // and hexers shoot in. A monster smashes a block in `hits` blows; a
      // block melts in `melt` turns. Your own ice does not stop you: you
      // walk over a block as over floor and it stays (Tom, 2026-12-19: "It
      // blocks everyone AND me ... Is it possible for me to walk over it
      // without breaking it?"; it was a turn to break a block and another
      // to step, and the gap let them in). A one-way wall: step out of the
      // fort and it stands between you and them. Those already beside you are not held, only chilled
      // for `chill` turns (a weakness Exploit counts). A recast fills the
      // gaps and renews every block around you: more time, paid in mana.
      // Not a full-stop hold on purpose (Tom: alone against six goblins,
      // locking some down is less use than keeping them off you).
      field: { name: 'Frozen Field', school: 'cold', kind: 'self', color: '#e0f8ff', cost: 5, melt: 4, blows: 2, chill: 2,
        grow: { melt: 1, blows: 1, cost: 0.5 } },
      // A shell that soaks `flat` + `absorb` of your max health in damage,
      // then breaks; it lasts `duration` actions if nothing breaks it. (Ice
      // Armor 3, much deeper, will nullify whole hits; not this one.)
      // A share of health (Tom, 2026-12-21: "Ice Armor 1 is pretty weak
      // right now because things scale quickly"; "the 10% is something that
      // will be interesting to scale with constitution/health"): it was a
      // flat 6 + 3 a point, 15 at most, under one ordinary hit on 35 (19
      // before armour). Now 6 + 4/6/8/10%: a new hero 7-9 (the 6 keeps it
      // from falling below what it was early), a half-Constitution caster
      // on 35 (362 health) 20-42, about two hits a cast; all Constitution
      // (602) 30-66. `absorb` is the share, so a save's points in it stay
      // put. Duration became an upgrade (Tom: "please add a duration
      // upgrade"), 100 to 250, so its points are 6 of 9 like other spells'.
      // chill (Tom, 2026-12-15): a melee hit the shell soaks chills the
      // attacker for that many of its turns, at once (the rest of this
      // turn's actions slow too), so it buys time while it holds, and a
      // chill is a weakness Exploit counts. Cold monsters shrug it off.
      ice: { name: 'Ice Armor 1', school: 'cold', kind: 'self', color: '#bfe8ff', cost: 4, flat: 6, absorb: 0.04, duration: 100, chill: 1,
        grow: { absorb: 0.02, cost: 0.5, duration: 50 } },

      // COLD II (Tom, 2026-12-19), from the Loremaster at tier2Price. Cold
      // is the control school: every spell in the book touches chill (a
      // chilled monster gains half the energy, bosses too), and its answer
      // is the cold monster that shrugs chill off. Its tier 1 is weak on
      // purpose (Frost Shard mastered, 64 at the 50% hero on 35), so its
      // tier 2 is the catch-up, set at Fireball's level (239), not the
      // Fan's (344): the control is what the difference buys.
      //
      // Ice Volley (Tom: "a spell that throws several ice shards"):
      // `shards` shards, one after another, at the first monster on the way
      // to the aim. A shard that finds it dead flies on to the monster you
      // can see nearest where it fell, in range and a clear line (aimed at
      // empty ground, the volley is wasted: no homing). Shatter, what each
      // impact does: a shard on a chilled monster does `shatter` more, and
      // every shard that lands chills, so on a fresh target the first sets
      // up the other two. Fresh 3 + 4.5 + 4.5 = 12 (152 on 35), 13.5 (171)
      // on one already chilled; mastered power 4.5: 18 (229, Fireball's)
      // and 20 (257). Its mastery counts a hit per monster struck, not per
      // shard, as every spell does.
      volley: { name: 'Ice Volley', school: 'cold', kind: 'attack', color: '#a8ecff', travel: 'tile', power: 3, spread: 0.5, cost: 8, range: 6, shards: 3, shatter: 0.5, chill: 2,
        grow: { power: 0.5, range: 1, cost: 2 / 3 } },
      // Ice Burst (Tom: "freezes the space around them and then explodes
      // the ice, sending shards to nearby enemies"): every block of your
      // Frozen Field in a clear line from you (the dark does not matter)
      // shatters, and each monster beside one
      // takes the hit, once however many blocks touch it, and is chilled.
      // The fort is spent. Refused with no ice to shatter (no mana lost).
      // 10 fresh (127 a monster on 35), 16 mastered (203). Arms (Tom: "could
      // the upgrades for this affect Frozen Field?"): the first spell that
      // changes another. Arms 1 is the Field's ring of 8; each level grows
      // an arm a tile further along the 8 directions, a snowflake of 16,
      // then 24 blocks, so a pack comes in along the lanes between the
      // arms, and the burst reaches further into the room. An arm stops at
      // a wall. 8 levels for 6 points: damage, cost or the snowflake.
      iceBurst: { name: 'Ice Burst', school: 'cold', kind: 'area', fromIce: true, color: '#d0f4ff', power: 10, spread: 2, cost: 10, chill: 2, arms: 1,
        grow: { power: 2, cost: 1, arms: 1 }, caps: { arms: 2 } },
      // Ice Armor 2: armour on top of gear's, and a frost aura (Tom: "flat
      // armor isn't as exciting... a chilling aura around us"). At the
      // start of each of your turns every awake monster within `radius`
      // (1: beside you; 2: a rounded 5x5), in a clear line, is chilled for
      // `chill` turns. Halving arrows was the other idea: only three kinds
      // shoot and no boss does, so it did nothing where it mattered. Armour
      // 30 is 20% alone on 35 (armour k 122 there), 60 is 33%; less than
      // the drafted 40/70 because the aura halves what is beside you on its
      // own. Against one boss it adds little a 3-mana Frost Shard did not;
      // on a pack, everything that closes on you slows without your turn.
      // Runs beside Ice Armor 1's shell. 9 levels for 6 points.
      ice2: { name: 'Ice Armor 2', school: 'cold', kind: 'self', color: '#8fd8ff', cost: 8, armour: 30, radius: 1, chill: 1, duration: 100,
        grow: { armour: 10, radius: 1, duration: 50, cost: 1 }, caps: { radius: 1, cost: 2 } },

      // COLD III (2026-12-27; what tier 3 is for: Fire III). Cold is meant
      // to be the weakest at killing and the hardest to kill (Tom), but it
      // must still kill: "a ton of defense, but can't kill fast enough".
      // Blizzard: a storm on a spot. Everything in it is hit and chilled
      // each turn it lasts, the first at the cast; walls are no shelter.
      blizzard: { name: 'Blizzard', school: 'cold', kind: 'attack', color: '#d0f0ff', travel: 'ground', power: 6, spread: 1, chill: 2, radius: 3, turns: 5, cost: 24, range: 7,
        grow: { power: 1, turns: 1, cost: 2 } },
      // Glacier: Frozen Field thrown (Tom), its blocks round the spot aimed
      // at, so what stands there is boxed in. Ice Burst does `burst` times
      // as much beside one of these: this is where Cold's killing comes
      // from.
      glacier: { name: 'Glacier', school: 'cold', kind: 'attack', utility: true, color: '#a8dcf8', travel: 'ground', radius: 2, melt: 5, blows: 3, chill: 2, burst: 2, cost: 14, range: 6,
        grow: { cost: 1, melt: 1, range: 1 } },
      // Ice Armor 3 (Tom: 1 and 2 in one, and those refused under it: "A
      // stronger spell is in effect"). The hit that breaks the shell is
      // swallowed whole, however big.
      ice3: { name: 'Ice Armor 3', school: 'cold', kind: 'self', color: '#e8fbff', cost: 14, flat: 6, absorb: 0.12, armour: 60, radius: 2, chill: 1, duration: 200,
        grow: { absorb: 0.02, armour: 10, cost: 2 } },

      // STORM (test 11, Tom 2026-12-14): moderate power, great range,
      // focused jumps. A jump loses no damage ("losing power per jump made
      // it less fun"). Every storm hit has `storm.shock` chance to shock:
      // the monster loses its next action and cannot cry out. Its utility
      // is moving.
      // Static Shock: travels on the air and bursts on a tile, hitting the
      // target and everything touching it (splash 1, fixed). Weak and far.
      // Silence: the chance a monster it hits cannot cry out on waking,
      // 25% then +25% a point to 100%. Shock (the lost action) grows too,
      // but slowly (Tom, test 11): 25% then +5% a point to 40%, so mastery
      // buys a quiet pull and a little more control, never a lock.
      static: { name: 'Static Shock', school: 'storm', kind: 'attack', color: '#d8c8ff', travel: 'tile', power: 3, spread: 1, cost: 3, range: 7, splash: 1, silence: 0.25, shock: 0.25,
        // Range 7 and frozen (Tom, test 11): 8 and growing outsniped every
        // archer. Storm's range is good, not limitless. Its third upgrade is
        // Shock in range's place.
        grow: { power: 1, silence: 0.25, shock: 0.05 } },
      // Chain Lightning: short and costly; strikes the first monster on its
      // line, then jumps `jumps` times, each to a random monster within
      // `jumpRange` of the last one struck that it can see, never the same
      // one twice. Full damage every jump; a crowd makes it unpredictable.
      chain: { name: 'Chain Lightning', school: 'storm', kind: 'attack', color: '#f0e070', travel: 'line', power: 5, spread: 1, cost: 7, range: 3, jumps: 1, jumpRange: 3,
        // Cost stays at 7 (Tom, test 11): it grows reach instead.
        grow: { power: 1, range: 1, jumps: 1 } },
      // Blink 1: step through the air to a tile you can see within range,
      // in a clear line, onto open floor. No cooldown; the price is mana.
      // Learns from storm hits, like the other utility spells.
      blink: { name: 'Blink 1', school: 'storm', kind: 'move', color: '#c0b0ff', travel: 'tile', cost: 6, range: 5,
        grow: { range: 1, cost: 0.5 } },
      // Mist Shroud (a tier-2 trial in Storm I since 2026-12-14) is retired
      // (Tom, 2026-12-19: "arguably not a very strong utility spell anyway
      // and may be good to just remove"): Blink escapes, Tailwind outruns,
      // and a third escape was storm's weakest spell. A save that knew it
      // drops it on load (game.js keeps only spells that exist).

      // STORM II (Tom, 2026-12-19: "Build Storm II"), from the Loremaster at
      // tier2Price. Storm is range, movement and shock, and its tier 1 is
      // the weakest damage in the game (Chain Lightning mastered, 102 a
      // target at the 50% hero on 35). Its tier 2 is set at cold's level, a
      // little under Fireball (239), not the Fan's (344).
      //
      // Lightning: every monster on its line, full damage (no falloff, as
      // Lance has), walls stopping it; 1 tile wide (3 wide was about 24
      // tiles at range, 33 mastered, past the Fan's 20). Grounded (Tom:
      // "if there's only one target, the damage increase"): a bolt that
      // strikes only one monster puts all its charge into it, `grounded`
      // more. Fresh 11 (140 on 35, 182 grounded), line 8; mastered 17 (216,
      // 281 grounded: the warlord in about 10, level with Ice Volley on a
      // chilled boss), line 11. +50% grounded (324) was turned down: nearly
      // a Fan on a boss, with shock on top. Storm's 25% shock on each.
      lightning: { name: 'Lightning', school: 'storm', kind: 'attack', color: '#fff27a', travel: 'line', through: true, grounded: 0.3, power: 11, spread: 4, cost: 12, range: 8,
        grow: { power: 2, range: 1, cost: 1 } },
      // Tailwind (drafted as Haste 1, renamed: gear's Haste is actions a
      // turn): a step costs half a turn; casting and fighting do not
      // change. Storm as the kiter: two steps to a monster's one, cheaper
      // than Blinking (Tom: "It's cheaper than blinking and gives good
      // distance"). Astray: the share of arrows and hexers' bolts the wind
      // turns aside (the idea first offered for Ice Armor 2, where it did
      // nothing against a boss; here it suits the school that runs).
      tailwind: { name: 'Tailwind', school: 'storm', kind: 'self', color: '#c8f0e0', cost: 8, duration: 100, astray: 0.25,
        grow: { duration: 50, cost: 1, astray: 0.125 }, caps: { astray: 2 } },
      // Thundercloud (Tom wanted a third attack "on the Storm side"): a
      // cloud on a tile you can see in range. For `turns` turns it strikes
      // one monster under it at random each turn, while you cast
      // something else. Its `radius` is 2, the same circle as Explosion's
      // (21 tiles, the 5x5 less its corners): it only ever strikes one, so
      // a 3x3 (9) mostly meant moving it to keep a monster under it (Tom:
      // "It just hits 1 enemy at a time, so I think it could afford to be
      // a bit bigger"). Fixed, not a mastery line: on a lone boss the size
      // adds nothing, so the damage numbers below stand. ONE at a time: a recast moves it and renews it
      // (Tom: "so I could have 3-4 thunder clouds up at once??" — as first
      // drafted, six mastered clouds made 1,368 a turn on a boss). No shock
      // (Tom: "any small chance to stun gets multiplied"). Grows its power
      // and its turns, not strikes a turn: 2 strikes a turn made one cloud
      // plus Lightnings 462 a turn, fire's whole three-spell rotation.
      // Mastered 13 (165) for 7 turns: a cloud then six Lightnings on a
      // lone boss is about 406 a turn, x1.44 Lightning, the tier step.
      // The strikes go on in game turns, so Tailwind's half steps do not
      // make it strike twice as often.
      // `strikes` (2026-12-20): each turn it strikes up to that many
      // DIFFERENT monsters under it, each once. Storm trailed on packs
      // (Lightning on its line plus one cloud strike, about 490 a turn on
      // four, against about 1,000 for the Fan or Mortar) while leading on
      // a lone boss (cloud and Lightning ~406 a turn, the Fan 344). Never
      // two on one monster, so a lone boss takes one strike a turn as
      // before and every boss number above stands; a pack of four is about
      // 820 a turn. Tom: "Lightning doesn't go out of control and is still
      // good on bosses, but Thundercloud is better for AoE, hitting UP TO
      // 3 targets." See LESSONS: a pack skill that is a wash against a
      // lone boss is the right shape.
      cloud: { name: 'Thundercloud', school: 'storm', kind: 'attack', color: '#9ab0ff', travel: 'cloud', power: 9, spread: 4, cost: 12, range: 7, turns: 4, radius: 2, strikes: 3,
        grow: { power: 4 / 3, turns: 1, cost: 1 } },

      // STORM III (2026-12-27; what tier 3 is for: Fire III).
      // Ball Lightning (Tom: a share of a monster's health, faster as it is
      // mastered, several hits): it rolls away from you, `speed` tiles a
      // turn, and turns back at a wall. On every tile it zaps what is beside
      // it for `pct` of the health it has LEFT, an eighth of that on a boss,
      // and nothing once it is down to `floor` of its full health. So
      // neither depth nor gear makes it better or worse: it is for the big
      // ones, and something else has to finish them. It was a share of full
      // health to the end, and did 90% of a mastered Storm hero's damage
      // whatever a monster's health was (Tom, 2026-12-27: "probably too
      // strong. It may take a % of remaining health and have a limit").
      // Without the limit the share alone hardly slowed it. With it the rate
      // hardly matters to who wins (7% to 20% simulated alike), so it is set
      // for feel (Tom: at 10% "I'll have to hit it a number of times"): five
      // zaps to half, three when mastered, which is one pass of the ball. A
      // boss's share came down as the rate went up, so a zap on one is what
      // it was. As many at once as the mana allows (Tom, 2026-12-27, after
      // playing it: "limited enough to allow multiple to exist at once").
      ball: { name: 'Ball Lightning', school: 'storm', kind: 'attack', color: '#f8f8a0', travel: 'roll', pct: 0.15, floor: 0.5, bossX: 0.125, speed: 2, radius: 1, turns: 8, cost: 24,
        grow: { pct: 0.02, speed: 1, cost: 2 } },
      // Quicken: every `every`th Storm attack costs no mana and no turn, and
      // nothing is cast to have it. It was two actions a turn at half mana,
      // for 3 turns: "too short to be fun ... a chore to cast", and too
      // strong to last longer (Tom, 2026-12-27). This wins about as many
      // simulated fights as that did, with no upkeep. Which attack is the
      // free one is the player's to arrange: three cheap ones, then a Ball
      // Lightning. Nothing to master, as with Phoenix Heart.
      quicken: { name: 'Quicken', school: 'storm', kind: 'passive', color: '#fff0c0', cost: 0, every: 4, grow: {} },
      // Blink 2 (Tom: through walls): any floor you have seen in range, and
      // what stands beside where you land loses its next action.
      blink2: { name: 'Blink 2', school: 'storm', kind: 'move', phases: true, color: '#d8ccff', travel: 'tile', cost: 8, range: 8,
        grow: { range: 1, cost: 1 } },

      // ASSASSINATION (tier 1, Tom 2026-12-15; SCHOOLS.md): the first
      // martial school. Its skills are paid in mana like spells, less of it,
      // and hit with the weapon: `power` is a share of your melee damage
      // (2 + Strength + the staff), varied by `spread` either way, cut by
      // armour as the staff is. Intelligence and spell gear do nothing here.
      // Exploit: melee only, no range (Tom: the physical risk pays for the
      // low cost). Each weakness on the target adds `debuff` to the share
      // (points, not a multiplier: Tom, 2026-12-15, "150% + 25%" each, so
      // three are 225%): burning, chilled, crippled, frozen, kindled,
      // shocked, heavy or a boss (the big ones are its prey), and unaware
      // (asleep, or woken and not yet acted: the strike in the free move
      // after its "!"; a boss never is). With a 16-damage weapon: 24 plain;
      // the Magister crippled and chilled, 36 fresh, 58 mastered (about 300
      // health at depth 15: 5-6 mastered hits, against Chain Lightning's
      // 30-40 a hit with +122% storm gear).
      // bypass (Tom, 2026-12-15, a shell beetle "my worst match up"): the
      // share of a monster's armour it ignores, 40% then +20% a point, all
      // of it mastered. Monster armour is a flat cut (at most half the hit),
      // so it hurts small hits most: an ungeared Exploit of 6 lost 3 of it
      // to a beetle's 3, and the beetle is the slow big hitter you most
      // want to stab first. Now 4, and 6 mastered. In the cost upgrade's
      // place: cost fixed at 3 (Tom: "bypass armor to some degree and cost
      // 3 mana").
      // Since 2026-12-17 (Tom): cost 6 ("not spamable until you get more
      // gear to support it"); ignores all armour, as fire ignores it, power
      // 1.75, so it is x1.2 of Fireball on a boss, x1.3 with a weakness (the
      // aim, "25-50% better ... on heavier monsters or bosses"); and counts
      // at most `debuffMax` weaknesses ("so we don't throw 4 debuffs and
      // just go to town on a boss"). Two since 2026-12-23 (Tom, after the
      // Keymaster: "Exploit may not be as strong of a boss killer"): being
      // a boss is itself a weakness and had filled the one place, so no
      // debuff ever added a thing to a boss hit, and Flame Fan, built after
      // it, had passed it (10 casts to 12). Now it is the boss and one you
      // put there: +12% fresh, +20% mastered. A third still adds nothing.
      // It earns the lead by its reach (Tom: "within melee range, which
      // can be scarier"). Its bypass mastery had nothing left
      // to grow, so that line went (points placed there come back on load,
      // game.js), and with two lines the 6 points maxed both: no choice.
      // refund (Tom, 2026-12-17: "some people could choose to use it when
      // killing normal mobs, while others want to maximize damage"): mana
      // back when the strike kills, 1 a level, so a killing Exploit costs
      // 5, 4, 3. One strike kills the average monster on 35 (224 against
      // 154 health) where the free staff takes two; a boss dies once, so
      // power and weakness kill bosses, power and refund clear levels.
      // Considered and left: an ambush bonus on the unaware (Tom: "weak
      // enough where I would take it last"), execute, cost.
      exploit: { name: 'Exploit', school: 'assassination', kind: 'attack', martial: true, color: '#e8788e', travel: 'tile', power: 1.75, spread: 0.15, debuff: 0.25, debuffMax: 2, bypass: 1, cost: 6, range: 1, refund: 0,
        grow: { power: 0.15, debuff: 0.1, refund: 1 } },
      // Hamstring (replaced Sweep, Tom 2026-12-15: "as an AoE, it's not
      // effective, so I never use it over Frost Shard"): melee, 75% of the
      // weapon, and the target is crippled for `cripple` of its turns: half
      // speed (not stacking with a chill: slowed is slowed), and crippled
      // is a weakness Exploit counts, so the school feeds itself without a
      // partner. Works on bosses: a crippled Magister swings half as often.
      // Cost 4, was 2 (Tom, 2026-12-16: "Hamstring should probably cost more
      // as well"): at 2 it was the cheapest damage in the game.
      hamstring: { name: 'Hamstring', school: 'assassination', kind: 'attack', martial: true, color: '#c8607a', travel: 'tile', power: 0.75, spread: 0.15, cripple: 3, cost: 4, range: 1,
        grow: { power: 0.1, cripple: 1, cost: 0.5 } },
      // Stalk: for `duration` moves, sleeping monsters notice you `cut`
      // tiles nearer (never one at your side: `floor`; never a
      // boss), and you dodge `dodge` more, inside the 50% cap. The dodge is
      // why it is cast before every fight, not only to sneak (Tom: a damage
      // bonus stacked too high on the opener). Cut 2 fresh, 4 mastered
      // (Tom, 2026-12-15): beside a brute or beetle before its "!" fresh;
      // rats, colossi, wardens, ghouls once mastered; jackals, wraiths and
      // archers (notice 6-7) never at tier 1. Learns from Exploit's and
      // Hamstring's hits, like every utility spell. Lasts 100 (was 30; Tom,
      // 2026-12-15: "wears off too fast"; 100 is every utility's baseline).
      // floor: the nearest a monster's notice is ever cut to (not one at
      // your side, a diagonal neighbour included); Mist Shroud's, until it
      // was retired.
      stalk: { name: 'Stalk', school: 'assassination', kind: 'self', color: '#b49ab8', cost: 3, cut: 2, dodge: 0.10, duration: 100, floor: 1.5,
        grow: { cut: 1, dodge: 0.05, duration: 50 } },

      // SHADOW II (Tom, 2026-12-19; SCHOOLS.md), the school that was
      // Assassination (the key stays, for saves). Tier 1 already hits like
      // a tier-2 spell (35, the 50% hero: Exploit with a weakness 309 a turn
      // at 51.5 per mana; Flame Fan 344 at 24.6), so tier 2 is no bigger
      // Exploit: it reaches (the leap), it punishes a crowd (the counter),
      // and it lifts the tax a martial + spell pair pays on its stats (the
      // bridge).
      // Shadow Leap (Tom: "jump through the shadows to attack the enemy"):
      // a straight line toward the tile aimed at, up to `range`, stopped by
      // walls, ice and the first monster, which it strikes as Exploit does
      // (a weakness adds `debuff`, armour ignored). With nothing to strike
      // it only moves you: a one-way Blink that honours walls (Tom: "for
      // escape or creating distance"); Blink is 6 for 5 tiles anywhere you
      // can see, so this is the worse move and the only reach. It lands
      // before a sleeper's "!", so jackals and archers (notice 6-7), which
      // Stalk never gets you beside, can be struck unaware. On a boss (35):
      // 189 a turn fresh, 246 mastered, against Exploit's 309: it moves you.
      // `around` (2026-12-20, Tom: "could we let it hit all surrounding
      // tiles on landing?"): every other monster beside where you land
      // takes that share of the leap's power (no weakness, armour ignored,
      // as every Shadow strike). The one leapt at takes the full hit. On
      // 35, four around the landing: 214 + 3 x 107 = 535 a cast, 67 a mana
      // (107 mastered) against the Fan's ~1,030 at 74 (94): half the Fan
      // a cast, and you land among them. The full hit on all was 856 at
      // 107 (171 mastered), past every pack spell at 5 mana. A lone boss
      // has no one beside him: unchanged. Shadow's first pack damage.
      // `aroundR` 2 (was 1) and `slip` (2026-12-27, Tom: "groups of heavy
      // mobs in the Elemental Throne and the ranged attackers is quickly
      // showing the weakness that Shadow has"): the landing reaches 2 tiles
      // it can see, and until your next action you dodge `slip` more, blows
      // and arrows, inside the same 50% cap. Three heavies, three shooters
      // and two others on 55 at 75% gear: 43% won before, 60% with the reach
      // alone, 70% with the dodge alone, 88% with both. A leap hitting 40%
      // harder gave 57%: the trouble is standing among them, not the time it
      // takes. Healing (3% a monster, 60%) is left for the demonic path. The
      // hit stays under Exploit's, or Exploit has no job.
      leap: { name: 'Shadow Leap', school: 'assassination', kind: 'attack', martial: true, color: '#9a7ab8', travel: 'leap', power: 1.25, spread: 0.15, debuff: 0.25, debuffMax: 2, bypass: 1, cost: 8, range: 3, around: 0.5, aroundR: 2, slip: 0.25,
        grow: { power: 0.15, range: 1, cost: 1 }, caps: { range: 2 } },
      // Answering Blade (the dodge counter; Tom: "Wow, I love dodge
      // counter"): while it lasts, each melee blow you dodge is struck back
      // at `power` of the weapon, armour ignored. It adds no defence at all
      // (dodge stays inside its 50% cap) and cannot be spammed into safety:
      // the counters come only from blows aimed at you. What it replaced:
      // a guaranteed miss on the next blows, which with no cooldowns made a
      // melee boss harmless (2 caught blows in every three turns: 0.08 of
      // the warlord's blows landing a turn; Tom: "Guaranteed evasion is
      // bonkers"). On a boss (35, 50% dodge, 0.75 blows a turn) about 36 a
      // turn fresh, 57 mastered (+12-18%); surrounded by four, about 1.5
      // dodges a turn, 140-230 back at them while you Exploit one: the
      // school's answer to a crowd.
      counter: { name: 'Answering Blade', school: 'assassination', kind: 'self', martial: true, color: '#d0a0c0', cost: 4, power: 0.75, spread: 0.15, duration: 100,
        grow: { power: 0.15, duration: 50, cost: 1 }, caps: { cost: 2 } },
      // Whetted Mind (the stat bridge; Tom's idea, chosen over +10-25%
      // armour, which on 35 is 5-11% less damage taken): while it lasts your
      // Strength counts as at least `share` of your Intelligence, and your
      // Intelligence as at least `share` of your Strength, gear's included.
      // Both are worth 8% a point; on 35 a specialist has 79-81 in one, a
      // martial + spell hybrid splitting its gear about 35 in each, while a
      // spell + spell pair shares Intelligence for free. Half fresh: put
      // everything in Intelligence (81) and Strength counts 40, about what
      // split gear gives it now, with spells at a specialist's. Full when
      // mastered: both 81, where a spell + spell pair already is. Built as
      // Mana Aura is: free to cast, a share of your mana pool held back
      // while it lasts, so it is not a cost paid before every fight.
      bridge: { name: 'Whetted Mind', school: 'assassination', kind: 'self', color: '#c0b0e0', cost: 0, share: 0.5, reserve: 0.12, duration: 150,
        grow: { share: 1 / 6, reserve: -0.02, duration: 50 } },
    },

    // Storm's shock (test 11): a 25% chance a storm hit costs the monster
    // its next action, never more (Freeze is the control you count on).
    // Rested (Tom, 2026-12-19, on stun locks): a monster that has just lost
    // an action to shock cannot be shocked again until it has acted, so at
    // most every other action is lost. Without it, a boss held at half
    // speed by cold's aura and hit by storm every turn lost 54% of his
    // actions (0.17 a turn against 0.75); with it 35% (0.24).
    storm: { shock: 0.25 },

    // Schools and their tier 1 books (Tom, 2026-12-14). Everyone starts
    // knowing Bolt; the rest of a school comes from its book, sold by the
    // merchant. The family line keeps every spell learned, so a book is
    // bought once. `max` schools may be cast from at a time: a new one
    // goes into a free slot at once; changing a school waits for the same
    // moments as taking an attribute point back (after a death, or depth 1
    // before your first step).
    schools: {
      max: 2, start: ['bolt'],
      order: ['arcane', 'fire', 'cold', 'storm', 'assassination'],
      // A tier-2 book, any school, from the Loremaster. 20,000 (Tom,
      // 2026-12-18: "I have 23k gold and I've cleared the warrens 1.5x"),
      // priced against KILL GOLD ONLY: kills and piles pay about 15,400 a
      // full Warrens clear, so it is 1.3 runs. Sales are left out on
      // purpose: "I frequently skip items on the floor", and a player is
      // allowed to, so gold that needs every piece carried home is not
      // income to price against. History: 2,000 (a run paid about 5,000),
      // 30,000, then 40,000 (Tom, 2026-12-17, "Keep 40,000") while sales
      // were counted, at 1.4-1.6 runs; the per-floor drops (b060e0b) halved
      // sales and made it 2.1 (noted then, not re-priced until Tom asked).
      // Flat on purpose: income grows deeper (about 2,700 a level on 35,
      // 4,700 on 50), so the next dungeons make it about one run (Tom:
      // "letting it be easy to catch-up in higher dungeons is totally
      // fine"). The gold is the hero's, so a book is runs one hero survives.
      tier2Price: 20000,
      // tier2Test: a testing price for the tier-2 books, so they can be
      // tried on different heroes without a Warrens run for each (1,000
      // from 2026-12-18 to 2026-12-20, off when Tom started over on the
      // real price). While set, the shop charges it instead and says so;
      // null is tier2Price. Never set in a build anyone else plays.
      tier2Test: null,
      // A tier-3 book, from the Loremaster once the Maelstrom is beaten.
      // Twice a tier-2 book: the kills on seven of the Throne's floors
      // (about 6,000 a floor), five or six of the Lower Mines'. By tier 2's
      // measure (1.3 runs) it would be 125,000; at the end of the game a
      // line wants two of these to try at once, not one to save up for.
      // Shadow's is not written: it belongs to the West Wing.
      tier3Price: 40000,
      // An epic's Pierce for a school ignores a share of whatever its hits
      // meet (items.signatures.pierce; rules.js resist, 2026-12-19), so the
      // schools no longer say what they pierce.
      // tier2: the school's second book, from the Loremaster once he is home,
      // at tier2Price. Arcane first, one school end to end and played before
      // the others are drafted (2026-12-17).
      arcane: { name: 'Arcane', color: '#a8b8ff', book: 'Arcane I', price: 40, spells: ['bolt', 'lance', 'sense'],
        tier2: { book: 'Arcane II', spells: ['mortar', 'explosion', 'aura'] },
        tier3: { book: 'Arcane III', spells: ['well', 'disint', 'door'] } },
      fire: { name: 'Fire', color: '#ff9a4a', book: 'Fire I', price: 50, spells: ['fireball', 'flame', 'ember'],
        tier2: { book: 'Fire II', spells: ['flameFan', 'ignite', 'fireHeart'] },
        tier3: { book: 'Fire III', spells: ['meteor', 'firewall', 'phoenix'] } },
      cold: { name: 'Cold', color: '#9fe6f0', book: 'Cold I', price: 50, spells: ['frost', 'field', 'ice'],
        tier2: { book: 'Cold II', spells: ['volley', 'iceBurst', 'ice2'] },
        tier3: { book: 'Cold III', spells: ['blizzard', 'glacier', 'ice3'] } },
      storm: { name: 'Storm', color: '#f0e070', book: 'Storm I', price: 50, spells: ['static', 'chain', 'blink'],
        tier2: { book: 'Storm II', spells: ['lightning', 'tailwind', 'cloud'] },
        tier3: { book: 'Storm III', spells: ['ball', 'quicken', 'blink2'] } },
      // Martial (2026-12-15): no price, sold nowhere; `from` says where the
      // book is found. A school like the others: it takes a school slot.
      // Shadow: the school was Assassination until 2026-12-19 (Tom: "It's
      // less of assassination and could be named several things"); a dark
      // school, its tier 2 leaping through shadows. The key stays
      // 'assassination' so saves, mastery and the Magister's prize hold.
      assassination: { name: 'Shadow', color: '#e8788e', book: 'Shadow Manual', martial: true, from: "the Hollow Magister's prize (Cave of Abyss)", spells: ['exploit', 'hamstring', 'stalk'],
        tier2: { book: 'Shadow Manual II', spells: ['leap', 'counter', 'bridge'] } },
    },

    // Mastery (test 5, Tom 2026-12-13). Each spell counts its hits (one per
    // cast that strikes anything, wherever it lands: repetition teaches, and
    // the time a level takes is the price of grinding). Each point costs
    // `step` more hits than the last: 20, 40, 60, 80, 100, 120, so 20, 60,
    // 120, 200, 300, 420 in all. A spell holds at most `pool` points, fewer
    // than its attributes have room for (3 attributes x maxLevel 3 = 9), so
    // a full spell is still a choice of what it is for. Points move freely
    // between runs (respec), only add during one. Still kept whole on death
    // for now (generations will keep 20% of the hits; see DESIGN.md).
    // maxLevel: 3 for every attribute (Tom: "it just feels like a better
    // number").
    mastery: { step: 20, pool: 6, minCost: 1, maxLevel: 3 },

    // Generations (test 6, Tom 2026-12-13). A death ends the character; the
    // heir starts each spell with what the last one inherited plus `keep`
    // of the hits it added in its own life. Frost at 141 hits, all earned
    // in one life, passes on 28.2. Attributes and banked experience carry
    // whole (for now: see ROADMAP open questions).
    generations: { keep: 0.2 },

    // The line's upgrades (Tom, 2026-12-18): what banked experience buys
    // past the heirloom places, from the Loremaster once he is home. Meant
    // so that a new tier does not feel like starting from scratch (Tom:
    // "They're designed to help people work on Tier 2"). Five steps each,
    // at `prices` (Tom: "I like the prices"): the first steps under an
    // attribute point at the Warlord's stage (point 18 is about 14,800,
    // and a Warrens clear banks about 19,700), a whole ladder about eight
    // clears. No gold or experience gain: they buy their own income and
    // cheapen every price at once (Tom: "I'm wary of more gold or exp gain
    // upgrades").
    //   learn: each hit teaches 1 + per x level hits. x1.75 at five, so a
    //     spell fills in 240 hits, not 420. Tom's easiest of three; the
    //     other two (more for each mastered spell in the school, faster
    //     as a spell's hits grow) are in ROADMAP, not built.
    //   keep: generations.keep + per x level of a life's hits passed on,
    //     20% to 35% (Tom: "Much more, but not crazy breaking where we'd
    //     ignore death entirely. This will still hurt with death").
    //   last: buffs last 1 + per x level as long, x2 at five. Weak in
    //     power on purpose; it buys off a chore (Tom: "it IS a chore to
    //     keep refreshing buffs. This is going to be appropriately
    //     expensive since it's something that will make life easier").
    lineUps: {
      prices: [5000, 10000, 20000, 40000, 80000],
      order: ['learn', 'keep', 'last'],
      learn: { name: 'Quick study', per: 0.15 },
      keep: { name: 'Long memory', per: 0.03 },
      last: { name: 'Lasting spells', per: 0.2 },
    },

    // speed: actions per hero turn (energy). detect: how near you can get,
    // in tiles and in sight, before it wakes (light does not matter: they
    // smell you). xp: experience for the kill at depth 1, grown like health.
    // Tags (test 10, Tom 2026-12-14):
    //   element: 'fire' | 'cold'. Its own element does half and its extra
    //     effect (burn, kindle; chill, hold) does nothing (the opposite
    //     element's +50% went 2026-12-19, see elements). Arcane is never
    //     resisted.
    //   armour: the SHARE of each arcane or staff hit it takes (less an
    //     attack's bypass). Fire, cold and storm pass through it. A share
    //     keeps its worth at every depth without growing (2026-12-17, worked out on tools/depth-table.js; ROADMAP "After the Warlord");
    //     it was a flat cut grown with depth, at most half the hit, which
    //     took 14 of a 726 Exploit on the warlord. The big, slow ones
    //     carry most ("bigger/slower things should have some armor").
    //     Exploit ignores it; Lance ignores half; Bolt and the staff take
    //     it in full.
    //   living, heavy: shown, inert until Drain (dark) and knockback exist.
    //   pack: [min, max] arrive together in one room.
    //   chills: its bite halves YOUR speed for this many of your moves.
    // Families (Angband's hounds the model): a body and a behaviour, then
    // twists of a few fields. Know the jackals, learn only "frost".
    // A monster's own element: half damage (`own`), and none of that
    // element's effect. The opposed element's +50% (fire on a cold monster,
    // cold on a fire one) was removed 2026-12-19 (Tom: "It wasn't necessary
    // before and it makes each of those Valley bosses much easier for the
    // opposite school"): a resistance is the only element rule.
    // types: the elemental damage types; every other school's hit is
    // physical, met by armour (rules.js resist: one model, four types).
    // split (2026-12-20): an elemental MONSTER's hit on you is that share
    // its element, met by your resistance, and the rest physical, met by
    // your armour. It was resistance then armour on the whole hit, so a
    // capped resistance (75%) and the reference hero's armour (50%) let
    // through 12.5%: Tom, at the cap in the Vale, "enemies are hitting me
    // for single digit damage that my armor reduces further." All element
    // would let 75% resistance shrug off a whole dungeon and make armour
    // useless there ("too much" / "bad too"); half and half, neither can
    // take a hit down too far. Tom chose it without compensating the
    // monsters' damage: on the reference hero a hit lands 75% with no
    // resistance (was 50%), 62.5% with 25% (was 37.5%), 37.5% capped
    // (was 12.5%). The Vale is harder for everyone, most for the resistant.
    // sear (2026-12-22): a hit from a monster that `sears` burns you for
    // `share` of the hit again over `turns` turns, cut by fire resistance
    // alone. Only the biggest burn counts: were they to stack, every hit in
    // the Cinder Fields would simply be 30% harder, a pack's most of all.
    // Kept to one, a pack is about what it was and the big hits are the
    // ones to avoid. A hit dodged or wholly soaked by ice burns nothing.
    // bare (2026-12-22): the share of your armour's cut that the physical
    // half of an element's hit meets. Lightning finds the metal: half. It is
    // storm's answer to fire's burn and cold's chill, and it stays a
    // question of gear, not a stun (losing your turn is kept off monsters).
    // The reference hero (50% cut) takes 88 / 63 / 51% of a storm hit at
    // 0 / 50 / 75% resistance; cold 76 / 51 / 39, fire with its burn
    // 106 / 66 / 46. The old draft ignored armour altogether, from before
    // hits were split: that would be 100 / 75 / 63.
    // Digging (the Upper Mines, 2026-12-22). A digger goes through the rock
    // when the walk to you is over `detour` times the straight line (and
    // `spare` steps more), within `reach` tiles; or when its own kind are
    // in the way, as in a corridor held against them. A rock tile takes one
    // action to dig and one to enter. Only one of those within `apart` tiles
    // digs at a time: the rest walk, so a tunnel is the back door to your
    // corridor and not the end of corridors.
    dig: { detour: 2, spare: 2, reach: 12, apart: 8 },
    // An ore vein: `blows` turns of digging for `ingots`, and the first
    // blow wakes every sleeper within `noise`. It glints: seen in the dark
    // along a clear line within `glint` tiles. Five rooms in six are dark
    // down there, and by torchlight alone a vein was in view from a sixth
    // of its own room: most would have been walked past.
    vein: { blows: 4, ingots: 1, noise: 10, glint: 8 },
    // A lode (the Lower Mines): a vein in layers, `blows` turns of digging
    // each, worth `pays`. A finished layer rings, and `warn` turns later its
    // wave (`waves`, about how many) comes up the three old shafts in the
    // same room's walls, `pour` a turn from each. Stop after any layer and
    // keep what you have; the hero decides how strong the waves get by when
    // they stop. Waves pay nothing: the ore is the pay. (Why waves and not
    // the floor's sleepers: clear the floor first and nobody is left to
    // wake, so the best play would be the dull one.) The next layer can't be
    // started with a wave about, or five would be dug in fifteen turns and
    // carried to the stairs.
    // groups: who comes up a shaft: `share` of the wave, `kinds` in turn,
    // and what you hear first. The swarm always comes, and two of the other
    // three; the one left out is never the one left out last time. One charge
    // of powder a wave brings one shaft down, and that group is `late`
    // turns behind the rest, up another. One charge only, or closing
    // everything would always be right. The makeup has to change: simulated,
    // each makeup has one best shaft to close, and it is the same one for
    // nearly every school.
    // apart: tiles between the shafts, and from them to the ore.
    lode: { blows: 3, pays: [1, 1, 1, 1, 2], waves: [8, 12, 16, 20, 24], warn: 10, late: 15, pour: 2, apart: 4, walk: 18,
      groups: {
        swarm: { name: 'a swarm', share: 0.5, kinds: ['sporeling', 'crawler'], hear: 'scuttling, a great deal of it', ch: '∴', color: '#c8e070' },
        shooters: { name: 'the spitters', share: 0.25, kinds: ['spitter', 'tender', 'spitter', 'spitter'], hear: 'something wet, clearing its throat', ch: '°', color: '#90d050' },
        brutes: { name: 'the rotbacks', share: 0.25, kinds: ['rotback', 'crawler'], hear: 'heavy feet, more than two', ch: 'R', color: '#d0b080' },
        big: { name: 'the big one', share: 0.0625, kinds: ['gravecap'], hear: 'one slow tread, and dust coming off the walls', ch: 'G', color: '#ff9080' },
      } },
    // Poison (the Lower Mines), the trouble that outlasts the fight: `share`
    // of the bite again each turn. Each bite adds `add` turns, `max` at the
    // most, and while it lasts no health comes back by itself. A healing
    // potion ends it.
    poison: { share: 0.1, add: 5, max: 20 },
    // A spore cloud: one tile, `turns` long. Standing in one is `x` of a
    // small bite (`dmg`, grown by depth) a turn and `poison` turns of it. One
    // tile, so one step is always enough: at 3x3 they were the whole fight
    // for a blade, 20% won against 80%. Fire burns them away.
    spore: { dmg: 5, x: 0.5, turns: 5, poison: 3 },
    // coat, chills: what a monster that changes its element wears for each
    // (the Throne), and how long the cold one's hits chill.
    elements: { own: 0.5, split: 0.5, types: ['fire', 'cold', 'storm'], coat: { fire: '#ff8040', cold: '#90dcff', storm: '#f4e860' }, chills: 2, sear: { share: 0.3, turns: 3 }, bare: { storm: 0.5 } },
    // The bestiary (2026-12-22): kills of a kind before its page is whole.
    // Few, and nothing is paid for them: it is there to be read, and a
    // reward for filling it in would make it a grind.
    bestiary: { full: 5, boss: 1 },
    monsters: {
      // Rats are fast and cannot be outrun; two bolts each. Speed 3 (was 2,
      // Tom 2026-12-13): fast enough that slowing it is worth a turn.
      // Damage 1 (was 3; Tom, 2026-12-15: "weird that rats would hit
      // harder than jackals... they're like the smallest monster"). Each
      // action beside you is a bite, so speed 3 x 3 was 9 a turn against a
      // jackal's 2 x 2 = 4; now 3. Still uncatchable: it nibbles, it does
      // not maul.
      rat: { name: 'Rat', ch: 'r', color: '#d8a0b8', hp: 8, dmg: 1, speed: 3, detect: 4, ai: 'melee', xp: 2, gold: 2, family: 'vermin', living: true },
      // The archer outranges the bolt (7 to 6): close in behind cover.
      archer: { name: 'Skeleton archer', ch: 's', color: '#e4e4d8', hp: 10, dmg: 3, speed: 1, detect: 7, ai: 'ranged', range: 7, xp: 4, gold: 4, family: 'undead', living: false },
      // The brute hits hard and slowly: kite it, or do not wake it.
      brute: { name: 'Brute', ch: 'B', color: '#e07848', hp: 30, dmg: 8, speed: 0.5, detect: 3, ai: 'melee', xp: 10, gold: 10, family: 'giant', living: true, heavy: true, drop: 0.25, armour: 0.25 },
      // Depth 2, hounds: a pack of weak, fast biters. One bolt each, but
      // four of them reach you at once: an area spell's floor.
      jackal: { name: 'Jackal', ch: 'j', color: '#c8a060', hp: 6, dmg: 2, speed: 2, detect: 6, ai: 'melee', xp: 1, gold: 1, family: 'hound', living: true, pack: [3, 5] },
      // Depth 3: armour 3 halves a bolt (6 to 3) and the staff (2 to 1);
      // fire and cold go straight through. Slow enough to walk away from.
      beetle: { name: 'Shell beetle', ch: 'b', color: '#8fae78', hp: 16, dmg: 4, speed: 1, detect: 3, ai: 'melee', xp: 6, gold: 6, family: 'beetle', living: true, heavy: true, armour: 0.25 },
      // The Frozen Vale's pack (was the Trial's depth-4 twist at 8 health,
      // out since 2026-12-15; retuned 2026-12-19): the goblin's job at
      // the gate's x1.75 health. Cold halves on it and will not chill or
      // hold it. Its bite chills you.
      frostJackal: { name: 'Frost jackal', ch: 'j', color: '#8fd4ff', hp: 49, dmg: 5, speed: 2, detect: 6, ai: 'melee', xp: 11, gold: 5, family: 'hound', living: true, pack: [3, 4], element: 'cold', chills: 2 },
      // Depth 5: the beetle with one twist, ember. Armour blunts arcane,
      // fire halves and will not burn it; cold does +50%.
      emberBeetle: { name: 'Ember beetle', ch: 'b', color: '#ff8a48', hp: 16, dmg: 4, speed: 1, detect: 3, ai: 'melee', xp: 8, gold: 8, family: 'beetle', living: true, heavy: true, armour: 0.15, element: 'fire' },
      // The Cave of Abyss (test 14): the undead family, none of it living
      // (so Dark's Drain does nothing to the guardians of its own book).
      // The warden: an archer's body that walks up and hits; armour 2
      // blunts arcane, so an arcane mage wants a second school here.
      warden: { name: 'Bone warden', ch: 'S', color: '#d8d0b0', hp: 18, dmg: 4, speed: 1, detect: 5, ai: 'melee', xp: 7, gold: 6, family: 'undead', living: false, armour: 0.15 },
      // Ghouls: a small, quick pack, the Abyss's answer to jackals.
      ghoul: { name: 'Ghoul', ch: 'g', color: '#9ab088', hp: 10, dmg: 3, speed: 2, detect: 5, ai: 'melee', xp: 3, gold: 2, family: 'undead', living: false, pack: [2, 3] },
      // The wraith: the "evil energy". Every hit that lands also takes
      // `drain` mana, so kiting and casting becomes a fight for mana.
      wraith: { name: 'Wraith', ch: 'W', color: '#b0a8e8', hp: 14, dmg: 3, speed: 1.5, detect: 6, ai: 'melee', xp: 8, gold: 5, family: 'undead', living: false, drain: 3 },
      // The boss's rehearsal (Tom: "a training mob before an actual boss"):
      // the same shape at a third of the size. 60 x 1.72 = ~103 health at
      // depth 10, a little over one full mana bar of a mastered hero.
      colossus: { name: 'Bone colossus', ch: 'C', color: '#f0e6c8', hp: 60, dmg: 9, speed: 0.5, detect: 4, ai: 'melee', xp: 24, gold: 18, family: 'undead', living: false, heavy: true, drop: 0.5, armour: 0.35 },
      // The Hollow Magister (Tom: beefy, slow enough to outrun, powerful).
      // At depth 15 (x2.12): ~300 health, ~30 a hit. Sized against a
      // mastered mid-game hero (28 mana, +1.6 a turn, Bolt 15 for 5): one
      // full bar is ~87 damage, then ~5 a turn, so ~40 turns of kiting at
      // regen pace, or potions. Speed 0.75 (Tom, 2026-12-15; was 0.5): at
      // 0.5 each step gained half a tile and paid for a cast, so step-cast
      // kited him forever ("I didn't use any potions or even get hit"). At
      // 0.75 a cast costs three steps, so the fight asks for Blink, Freeze
      // or a trade of hits. Speed, not health: a melee hero meets him up
      // close either way, so this costs melee almost nothing.
      // The Goblin Warrens (Tom, 2026-12-16): each kind is an Abyss kind's
      // job at x2.75 health, x1.75 damage, about x2 experience, x1.5 gold.
      // Goblins: the ghoul's pack, a little slower to fill a corridor.
      goblin: { name: 'Goblin', ch: 'k', color: '#9cc860', hp: 28, dmg: 5, speed: 2, detect: 5, ai: 'melee', xp: 6, gold: 3, family: 'goblin', living: true, pack: [3, 4] },
      goblinArcher: { name: 'Goblin archer', ch: 'a', color: '#c8d878', hp: 26, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 7, xp: 8, gold: 6, family: 'goblin', living: true },
      // The hexer: the wraith's mana drain, from range.
      hexer: { name: 'Goblin hexer', ch: 'h', color: '#c890e0', hp: 30, dmg: 4, speed: 1, detect: 6, ai: 'ranged', range: 6, xp: 12, gold: 8, family: 'goblin', living: true, drain: 4 },
      // The orc: the warden's place, the standard monster of the band.
      orc: { name: 'Orc', ch: 'o', color: '#88a860', hp: 50, dmg: 7, speed: 1, detect: 5, ai: 'melee', xp: 14, gold: 9, family: 'orc', living: true, armour: 0.25 },
      // The ogre: the colossus's place, the boss's rehearsal.
      ogre: { name: 'Ogre', ch: 'O', color: '#d8a868', hp: 165, dmg: 16, speed: 0.5, detect: 4, ai: 'melee', xp: 50, gold: 27, family: 'giant', living: true, heavy: true, drop: 0.5, armour: 0.35 },
      // The warlord, on 35 (x3.72): ~930 health, ~82 a hit before armour,
      // armour ~22. Ten-plus Exploits; slow enough to outrun, like the
      // Magister, so the fight asks for Hamstring, Freeze and potions.
      // The bosses (2026-12-17, worked out on tools/depth-table.js; ROADMAP "After the Warlord"): about 12 turns of the
      // best attack for a hero geared to half of what it could be, who
      // lasts about 8 unaided (Tom: long enough for "mana meaningful and
      // allowing the hero time to use strategy"). Warlord x3 health and
      // x1.5 hit (was 250 / 22), Magister x4 and x2 (was 140 / 14).
      warlord: { name: 'Orc warlord', ch: 'K', color: '#e86848', hp: 750, dmg: 33, speed: 0.75, detect: 6, ai: 'melee', xp: 160, gold: 90, family: 'orc', living: true, heavy: true, boss: true, armour: 0.5 },
      // ---- the Frozen Vale (2026-12-19): the Warrens' kinds at x1.75
      // health, the same damage, x1.75 experience and gold; all cold. ----
      // The frost wisp: the goblin archer's place, and its bolt chills.
      frostWisp: { name: 'Frost wisp', ch: 'w', color: '#c8f0ff', hp: 46, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 7, xp: 14, gold: 11, family: 'elemental', living: false, element: 'cold', chills: 2 },
      // The snow lurker: the orc's place, and the area's new rule. It is
      // not seen until it is beside you (`lurks`): Sense Monsters shows it,
      // and once beside you or hit by anything (an area spell, a blind
      // shot) it stays seen. Resting is not stopped by one you cannot see.
      snowLurker: { name: 'Snow lurker', ch: 'L', color: '#e8f4ff', hp: 88, dmg: 7, speed: 1, detect: 5, ai: 'melee', xp: 25, gold: 16, family: 'beast', living: true, armour: 0.25, element: 'cold', lurks: true },
      // The ice golem: the ogre's place, the boss's rehearsal. Armour and
      // cold both: Shadow, fire and storm are its answers.
      iceGolem: { name: 'Ice golem', ch: 'G', color: '#a8d8f0', hp: 289, dmg: 16, speed: 0.5, detect: 4, ai: 'melee', xp: 88, gold: 47, family: 'elemental', living: false, heavy: true, drop: 0.5, armour: 0.35, element: 'cold' },
      // The frost shaman: the hexer's place, and the area's second
      // question, which to kill first. Every `ward.every` actions it wraps
      // the awake monster nearest you within `ward.range` of it in ice
      // that soaks the next `ward.share` of that monster's health, from
      // any school. Otherwise it shoots, like the wisp.
      frostShaman: { name: 'Frost shaman', ch: 'h', color: '#a0e0ff', hp: 53, dmg: 4, speed: 1, detect: 6, ai: 'ranged', range: 6, xp: 21, gold: 14, family: 'troll', living: true, element: 'cold', ward: { every: 3, range: 4, share: 0.3 } },
      // The glacier mammoth: a charger, the third question, where you
      // stand. With you in a straight line (a row, column or diagonal)
      // 2-`charge.range` tiles off and the way clear, it rushes up and
      // hits for `charge.x` of its hit, throwing you back `charge.push`
      // tiles; then it charges again only after `charge.every` actions.
      // Out of line, or beside you, it is an ordinary heavy brawler.
      glacierMammoth: { name: 'Glacier mammoth', ch: 'M', color: '#d0e8f8', hp: 175, dmg: 10, speed: 1, detect: 5, ai: 'melee', xp: 50, gold: 30, family: 'beast', living: true, heavy: true, drop: 0.4, armour: 0.25, element: 'cold', charge: { range: 4, every: 4, x: 1.5, push: 2 } },
      // The frost whelp: the first dragon (Tom, 2026-12-19: "it would be
      // cool to have dragons in the end dungeon as tough monsters.
      // Dragons have resistances to their element, but let's give them
      // 25% resist in others as well and armor too"). Half of cold, a
      // quarter of fire and storm (`res`), 30% armour: nothing hits it in
      // full but Exploit. Every `breath.every` actions, seeing you within
      // `breath.range`, it breathes frost for `breath.x` of its hit (the
      // bite and the breath both chill). A whelp now; young dragons and
      // their elders for the deeper dungeons.
      frostWhelp: { name: 'Frost whelp', ch: 'd', color: '#b8e8ff', hp: 240, dmg: 12, speed: 1, detect: 6, ai: 'melee', xp: 80, gold: 60, family: 'dragon', living: true, drop: 0.6, armour: 0.3, element: 'cold', res: { fire: 0.25, storm: 0.25 }, chills: 2, breath: { every: 3, range: 4, x: 1.5 } },
      // The Rime Queen: x1.25 the warlord's health, his hit and speed, 20%
      // armour (Tom, 2026-12-19: "1.25 health, but probably SOME armor";
      // tools/depth-table.js "The Valley's bosses": 10-16 turns for the
      // schools she does not resist, 30 for cold). Her aura chills you
      // within `aura.radius` (she must see you): half speed, so the fight
      // is held at range, which cold does with Ice Blocks (Tom).
      rimeQueen: { name: 'Rime Queen', ch: 'Q', color: '#e0f8ff', hp: 938, dmg: 33, speed: 0.75, detect: 6, ai: 'melee', xp: 280, gold: 158, family: 'elemental', living: false, heavy: true, boss: true, they: 'she', armour: 0.2, element: 'cold', aura: { radius: 3, chill: 2 } },
      // ---- the Cinder Fields (2026-12-22): the Vale's sizes, all fire but
      // the obsidian brute. `sears`: its hits burn you (elements.sear). ----
      cinderHound: { name: 'Cinder hound', ch: 'j', color: '#ff9a50', hp: 49, dmg: 5, speed: 2, detect: 6, ai: 'melee', xp: 11, gold: 5, family: 'hound', living: true, pack: [3, 4], element: 'fire', sears: true },
      // The fire imp shoots, then backs away if you are within `skirmish`
      // tiles, then shoots again: chased at its own speed it keeps half its
      // shots. Cover, a slow, or a faster way across is the answer.
      fireImp: { name: 'Fire imp', ch: 'i', color: '#ff7048', hp: 46, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 7, skirmish: 4, xp: 14, gold: 11, family: 'demon', living: true, element: 'fire', sears: true },
      // The slag beetle: heavy and 35% armoured, fire besides. Shadow, or
      // cold and storm.
      slagBeetle: { name: 'Slag beetle', ch: 'b', color: '#d07848', hp: 130, dmg: 11, speed: 0.75, detect: 4, ai: 'melee', xp: 38, gold: 22, family: 'beetle', living: true, heavy: true, drop: 0.3, armour: 0.35, element: 'fire', sears: true },
      // The flame wisp drifts up to you and bursts when it dies, on all
      // within `burst.radius`: `burst.x` its hit on you, and `burst.share`
      // of its own health on every monster (a blow, not fire: armour cuts
      // it, or it would halve on everything here). So it is a danger beside
      // you and a bomb beside them; one burst can set off the next.
      flameWisp: { name: 'Flame wisp', ch: 'w', color: '#ffc060', hp: 46, dmg: 5, speed: 1, detect: 6, ai: 'melee', xp: 14, gold: 11, family: 'elemental', living: false, element: 'fire', sears: true, burst: { radius: 1, x: 2, share: 0.5 } },
      // The magma crawler leaves each tile it steps off burning for
      // `trail.turns` turns, `trail.x` of its hit a turn to you. Beside you
      // it bites, then crawls to another tile at your side, so standing and
      // trading with it closes the ring.
      magmaCrawler: { name: 'Magma crawler', ch: 'm', color: '#ff5a30', hp: 80, dmg: 7, speed: 1.5, detect: 5, ai: 'melee', xp: 25, gold: 16, family: 'beast', living: true, armour: 0.15, element: 'fire', sears: true, trail: { turns: 6, x: 0.5 } },
      // The obsidian brute: no element at all. Its hit is all physical, so
      // fire resistance does nothing and armour everything.
      obsidianBrute: { name: 'Obsidian brute', ch: 'B', color: '#b4a8d4', hp: 289, dmg: 16, speed: 0.5, detect: 4, ai: 'melee', xp: 88, gold: 47, family: 'giant', living: false, heavy: true, drop: 0.5, armour: 0.3 },
      // The fire whelp: the frost whelp's twin (half of its own element, a
      // quarter of the others, 30% armour), its bite and breath burning.
      fireWhelp: { name: 'Fire whelp', ch: 'd', color: '#ff8860', hp: 240, dmg: 12, speed: 1, detect: 6, ai: 'melee', xp: 80, gold: 60, family: 'dragon', living: true, drop: 0.6, armour: 0.3, element: 'fire', res: { cold: 0.25, storm: 0.25 }, sears: true, breath: { every: 3, range: 4, x: 1.5 } },
      // The Cinder King: the boss you cannot outrun. The Queen's health and
      // armour; he throws fire at `throws` tiles for the same hit as his
      // fists, and every `ablaze.every` attacks sets the ground within
      // `ablaze.radius` of you burning instead (`x` of his hit a turn, fire
      // resistance alone against it), so standing still costs too. Out of
      // his sight he comes looking: cover, not distance. The range is 10,
      // past every spell but a mastered Lightning, and the ground is
      // counted in his attacks, not his steps: at 7, with steps counting,
      // the two tiles off the fire put you out of reach, he walked, and
      // came up with the ground ready again. He hardly threw, and lived-in
      // turns tripled (scratch simulation, 2026-12-22): he was outrun.
      // `glows`: seen in the dark wherever a clear line runs, as fire is;
      // 10 tiles is far past your light, and "Something" throwing is unfair.
      // The hit is 120 on 45 where the Queen's is 149, because his always
      // lands. Tuned at 50% fire resistance, not 0: all-element gear is
      // easy to collect (Tom, 2026-12-22; two Warrens clears give about 55%
      // to a player who values it with Int and Con). A weaker fist (75) was
      // drafted, so closing in would pay; it made him harmless to Shadow.
      cinderKing: { name: 'Cinder King', ch: 'K', color: '#ff6030', hp: 938, dmg: 26.5, speed: 0.75, detect: 6, ai: 'melee', xp: 280, gold: 158, family: 'elemental', living: false, heavy: true, boss: true, armour: 0.2, element: 'fire', sears: true, glows: true, throws: 10, ablaze: { every: 4, radius: 1, turns: 5, x: 0.2 } },
      // ---- the Thunder Cliffs (2026-12-22): the Vale's sizes, all storm
      // but the cliff giant. Storm hits meet half your armour
      // (elements.bare). ----
      // The spark bat: no bite worth fearing and no outrunning it. A swarm
      // is about a jackal pack's health and damage in more, smaller pieces.
      sparkBat: { name: 'Spark bat', ch: 'v', color: '#f0e070', hp: 36, dmg: 2.4, speed: 3, detect: 6, ai: 'melee', xp: 8, gold: 4, family: 'bat', living: true, pack: [4, 5], element: 'storm' },
      // The conduit never moves (`fixed`: no step, no push) and strikes
      // whatever it sees within `range`, which is past nearly every spell.
      // Awake it glows, so what strikes you from the dark can be found.
      conduit: { name: 'Conduit', ch: 'I', color: '#c8c0ff', hp: 70, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 8, xp: 18, gold: 13, family: 'elemental', living: false, element: 'storm', fixed: true, glows: 'awake' },
      // The storm elemental leaps to your side from `leap.range`, then not
      // for `leap.every` of its actions. It does not strike as it lands:
      // you get one move to answer it.
      stormElemental: { name: 'Storm elemental', ch: 'E', color: '#a8c0ff', hp: 88, dmg: 7, speed: 1, detect: 6, ai: 'melee', xp: 25, gold: 16, family: 'elemental', living: false, element: 'storm', leap: { range: 6, every: 3 } },
      // The gale witch: the shaman's body. Every `gust.every` actions her
      // shot drags you `gust.pull` tiles towards her: out of the doorway,
      // into the room.
      galeWitch: { name: 'Gale witch', ch: 'h', color: '#b0e8d8', hp: 53, dmg: 4, speed: 1, detect: 6, ai: 'ranged', range: 6, xp: 21, gold: 14, family: 'hag', living: true, element: 'storm', gust: { every: 3, pull: 2 } },
      // The galvanic golem: the ice golem's twin.
      galvanicGolem: { name: 'Galvanic golem', ch: 'G', color: '#d8d070', hp: 289, dmg: 16, speed: 0.5, detect: 4, ai: 'melee', xp: 88, gold: 47, family: 'elemental', living: false, heavy: true, drop: 0.5, armour: 0.35, element: 'storm' },
      // The cliff giant: no element, so armour meets all of its hit. Slow
      // enough to outrun, like every heavy, but it throws within `throws`
      // tiles for `throwX` of its hit, so outrunning means out of sight.
      cliffGiant: { name: 'Cliff giant', ch: 'C', color: '#c0b098', hp: 289, dmg: 16, speed: 0.5, detect: 4, ai: 'melee', xp: 88, gold: 47, family: 'giant', living: true, heavy: true, drop: 0.5, armour: 0.3, throws: 5, throwX: 0.6 },
      // The storm whelp: the third of the whelps.
      stormWhelp: { name: 'Storm whelp', ch: 'd', color: '#c0b8ff', hp: 240, dmg: 12, speed: 1, detect: 6, ai: 'melee', xp: 80, gold: 60, family: 'dragon', living: true, drop: 0.6, armour: 0.3, element: 'storm', res: { fire: 0.25, cold: 0.25 }, breath: { every: 3, range: 4, x: 1.5 } },
      // The Tempest: the boss who comes to you. The Queen's health and
      // armour, your speed, and a leap to your side from `leap.range` that
      // strikes as it lands. A leap that only closed the gap was drafted:
      // Blink out the moment it lands and he never touched you at all, for
      // ever (scratch simulation, 2026-12-22). Every `plants.every` actions
      // he spends one on a conduit near you, `plants.max` standing at most;
      // they pay nothing and go dark when he dies. A wall hides you from
      // them, not from him. The hit is 80 on 45 (the King 120, the Queen
      // 149): he acts every turn where they act three in four, his always
      // finds you, and half your armour does nothing.
      tempest: { name: 'Tempest', ch: 'T', color: '#d8d0ff', hp: 938, dmg: 17.7, speed: 1, detect: 6, ai: 'melee', xp: 280, gold: 158, family: 'elemental', living: false, heavy: true, boss: true, armour: 0.2, element: 'storm', glows: true, leap: { range: 8, every: 3, strikes: true }, plants: { k: 'conduit', every: 5, max: 2 } },
      // ---- the Upper Mines (2026-12-22): the Vale's sizes, no element
      // anywhere. ----
      // The kobold digger: the jackal's body and pace, and rock does not
      // stop it (`digs`, see dig above).
      kobold: { name: 'Kobold digger', ch: 'k', color: '#d8a070', hp: 49, dmg: 5, speed: 2, detect: 6, ai: 'melee', xp: 11, gold: 5, family: 'kobold', living: true, pack: [3, 4], digs: true },
      // The sapper lobs a keg every `keg.every` actions: at the tile beside
      // you on its own side, so one step away is always enough, and it goes
      // off a turn later. `x` its hit on you, `share` of the sapper's own
      // health on every monster in it, and rock in it is gone. Between
      // kegs, a sling.
      sapper: { name: 'Kobold sapper', ch: 'p', color: '#f0b040', hp: 46, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 6, xp: 16, gold: 12, family: 'kobold', living: true, keg: { every: 3, radius: 1, x: 2, share: 0.5, fuse: 1 } },
      // The rust mite: each bite that lands eats `rusts.per` of your armour,
      // `rusts.max` at most, and it comes back at the same rate a turn once
      // nothing is after you. In a dungeon with nothing but physical hits,
      // that is every other monster's damage going up.
      rustMite: { name: 'Rust mite', ch: 'x', color: '#d06838', hp: 80, dmg: 6, speed: 1.5, detect: 5, ai: 'melee', xp: 25, gold: 16, family: 'beetle', living: true, rusts: { per: 0.05, max: 0.5 } },
      // The foreman hangs back and shouts: kobolds within `drives.radius`
      // of him act `drives.x` as fast. The one to kill first.
      foreman: { name: 'Kobold foreman', ch: 'f', color: '#ff9070', hp: 60, dmg: 5, speed: 1, detect: 6, ai: 'ranged', range: 5, xp: 21, gold: 14, family: 'kobold', living: true, drives: { radius: 5, x: 1.5 } },
      // The iron husk: what the miners left standing. Heavy, and the most
      // armour of anything ordinary: Shadow, or an element.
      ironHusk: { name: 'Iron husk', ch: 'H', color: '#a0a8b8', hp: 130, dmg: 11, speed: 0.75, detect: 4, ai: 'melee', xp: 38, gold: 22, family: 'construct', living: false, heavy: true, drop: 0.3, armour: 0.4 },
      // The cave troll heals `mends` of its health a turn unless it burns:
      // hit, hide and hit again gets you nowhere.
      caveTroll: { name: 'Cave troll', ch: 'T', color: '#90c080', hp: 230, dmg: 15, speed: 0.75, detect: 5, ai: 'melee', xp: 80, gold: 44, family: 'troll', living: true, heavy: true, drop: 0.5, mends: 0.05 },
      // The rock worm: goes under as the Undermaw does, for less. It comes
      // for you underground, so it starts by going under.
      rockWorm: { name: 'Rock worm', ch: 'W', color: '#c8a088', hp: 260, dmg: 14, speed: 0.75, detect: 5, ai: 'melee', xp: 88, gold: 50, family: 'worm', living: true, heavy: true, drop: 0.5, armour: 0.25, dives: { up: 5, under: 2, warn: 2, radius: 1, x: 1 } },
      // The Undermaw: the boss who is not always there. `dives.up` turns in
      // the open, then `dives.under` underground, where nothing reaches it
      // but the burns it took down with it. `dives.warn` turns before it
      // comes up, the ground it will break is marked, `radius` round where
      // you stood: `x` its bite to whoever is still there. So it asks for
      // your best attacks in the open and your feet when it is not.
      // As quick as you (it was drafted at 0.75): fought out under the real
      // rules, a slower one never bit a caster who only walked backwards,
      // 58 turns and not a scratch. At 1 the same walk wins nothing. The
      // average hero with no potions: a caster who steps off the cracks wins
      // every time, one who stands on them one time in seven at best;
      // Shadow about half, before Hamstring, and few with the kobolds alive.
      undermaw: { name: 'Undermaw', ch: 'U', color: '#e8a890', hp: 900, dmg: 28, speed: 1, detect: 6, ai: 'melee', xp: 320, gold: 180, family: 'worm', living: true, heavy: true, boss: true, armour: 0.2, they: 'it', dives: { up: 4, under: 3, warn: 2, radius: 1, x: 1.5 } },
      // ---- the Lower Mines (2026-12-27): the Mines' sizes, no element, no
      // diggers. ----
      // The sporeling leaves a cloud where it dies (`spores`), so where you
      // kill it is where you can't stand.
      sporeling: { name: 'Sporeling', ch: 'o', color: '#c0d878', hp: 45, dmg: 5, speed: 1, detect: 6, ai: 'melee', xp: 11, gold: 5, family: 'rot', living: true, pack: [4, 5], spores: true },
      crawler: { name: 'Cave crawler', ch: 'c', color: '#d8b050', hp: 49, dmg: 5, speed: 2, detect: 6, ai: 'melee', xp: 12, gold: 6, family: 'crawler', living: true, pack: [2, 3], poisons: true },
      // The spitter: every `every` actions a cloud on the tile you stand on,
      // `warn` turns after you see it coming; else it shoots. `clears`: it
      // does not stop in a doorway to shoot. Drafted without that, one
      // plugged the way and the swarm behind it never came.
      spitter: { name: 'Spitter', ch: 'p', color: '#90d050', hp: 46, dmg: 4, speed: 1, detect: 7, ai: 'ranged', range: 6, xp: 16, gold: 12, family: 'rot', living: true, clears: true, spits: { every: 4, radius: 0, warn: 1.5, turns: 5 } },
      // The rot tender hangs back and grows a dead sporeling again every
      // `tends.every` actions, within `tends.range` of itself. What it grows
      // pays nothing, or a tender would be a mine of its own.
      tender: { name: 'Rot tender', ch: 't', color: '#e0a8e0', hp: 60, dmg: 4, speed: 1, detect: 6, ai: 'ranged', range: 5, xp: 21, gold: 14, family: 'rot', living: true, clears: true, tends: { k: 'sporeling', every: 4, range: 8 } },
      rotback: { name: 'Rotback', ch: 'R', color: '#b0a070', hp: 230, dmg: 15, speed: 0.75, detect: 5, ai: 'melee', xp: 80, gold: 44, family: 'rot', living: true, heavy: true, drop: 0.5, spores: true, shoves: 1 },
      // The puffcap: rooted, and it never strikes you: clouds, 3x3, where
      // you stand, for as long as it sees you.
      puffcap: { name: 'Puffcap', ch: 'P', color: '#f0c0a0', hp: 90, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 8, xp: 28, gold: 16, family: 'rot', living: true, fixed: true, spits: { every: 4, radius: 1, warn: 1.5, turns: 6 } },
      // The gravecap comes up a lode's shaft, one to a wave (two to the
      // last), and sleeps alone on a floor from 55: as quick as you, so it
      // is met and not walked away from.
      gravecap: { name: 'Gravecap', ch: 'G', color: '#ff9080', hp: 560, dmg: 22, speed: 1, detect: 6, ai: 'melee', xp: 190, gold: 100, family: 'rot', living: true, heavy: true, drop: 0.5 },
      // The Sporemother: the boss who never moves. Every `mother.rot`
      // actions the ground round you (3x3) is marked and goes bad `warn`
      // turns later, for `turns`; every `call` she calls `n` sporelings,
      // `max` alive at the most; every `lash` she strikes who stands beside
      // her. `lose` turns out of her sight and she heals `mends` of her
      // health a turn, so waiting behind a wall is not a plan. Her sporelings
      // have not the dungeon's gate on their health.
      // Drafted with clouds every 5 turns and 135 a turn beside her, Shadow
      // never won once. If she is too easy: dmg 20 is the first lever.
      sporemother: { name: 'Sporemother', ch: 'M', color: '#e8ff90', hp: 1000, dmg: 18, speed: 1, detect: 6, ai: 'melee', xp: 400, gold: 230, family: 'rot', living: true, heavy: true, boss: true, armour: 0.2, they: 'she', fixed: true, glows: 'awake', poisons: true,
        mother: { k: 'sporeling', rot: 8, radius: 1, warn: 1.5, turns: 8, call: 8, n: 4, max: 8, lash: 2, lose: 3, mends: 0.03 } },
      // ---- the Iron Prison: East Wing (2026-12-23): the Mines' sizes, no
      // element. ----
      convict: { name: 'Convict', ch: 'c', color: '#e8a860', hp: 49, dmg: 5, speed: 2, detect: 6, ai: 'melee', xp: 11, gold: 5, family: 'prisoner', living: true, pack: [3, 4] },
      // The turnkey `rounds`: with its way to you full of its friends it
      // takes another, if there is one within `rounds.far` steps, and keeps
      // to it for `rounds.keep` actions. Every other monster queues at the
      // nearest door (measured: a den's second door changed nothing).
      turnkey: { name: 'Turnkey', ch: 't', color: '#9ab0d0', hp: 88, dmg: 7, speed: 1, detect: 5, ai: 'melee', xp: 25, gold: 16, family: 'gaoler', living: true, armour: 0.25, rounds: { far: 40, keep: 12 } },
      // The crossbow guard: `reload.x` its hit, then an action to load. The
      // same damage as an archer, and a turn in every two to cross in.
      crossbow: { name: 'Crossbow guard', ch: 'a', color: '#b8c8e8', hp: 46, dmg: 5, speed: 1, detect: 7, ai: 'ranged', range: 7, xp: 14, gold: 11, family: 'gaoler', living: true, reload: { x: 2 } },
      // The gaoler: every `keys.every` actions, seeing you, he opens the
      // nearest shut cell within `keys.range` with someone in it, and they
      // come out awake. Never a den. With no such cell, he rouses everyone
      // asleep within `keys.rouse`, once.
      gaoler: { name: 'Gaoler', ch: 'g', color: '#ffd070', hp: 60, dmg: 5, speed: 1, detect: 6, ai: 'ranged', range: 5, xp: 21, gold: 14, family: 'gaoler', living: true, keys: { every: 4, range: 10, rouse: 9 } },
      // The forgotten one waits in a cell that stands open, and looks empty.
      forgotten: { name: 'Forgotten one', ch: 'f', color: '#b8b0a0', hp: 80, dmg: 6, speed: 1.5, detect: 4, ai: 'melee', xp: 25, gold: 16, family: 'prisoner', living: true, lurks: true },
      // The manacled brute throws its chain (the gale witch's gust, short,
      // for part of its hit) and pulls you out of your doorway.
      manacled: { name: 'Manacled brute', ch: 'B', color: '#d08868', hp: 130, dmg: 11, speed: 0.75, detect: 4, ai: 'melee', range: 3, xp: 38, gold: 22, family: 'prisoner', living: true, heavy: true, drop: 0.3, armour: 0.35, gust: { every: 3, pull: 2, x: 0.5, chain: true } },
      // The executioner: `culls.x` its hit once you are under `culls.below`
      // of your health. No armour: this one you race.
      executioner: { name: 'Executioner', ch: 'X', color: '#ff7060', hp: 240, dmg: 15, speed: 0.75, detect: 5, ai: 'melee', xp: 88, gold: 50, family: 'gaoler', living: true, heavy: true, drop: 0.5, culls: { below: 0.5, x: 1.5 } },
      // The Keymaster: the boss who brings the room. Every `opens.every`
      // actions he opens one of his four cells, wherever the fight has gone;
      // but you can open them first, one at a time, while he sleeps: he
      // notices late (4), and the doors are as far from him as they can be.
      keymaster: { name: 'Keymaster', ch: 'K', color: '#ffd050', hp: 900, dmg: 22, speed: 1, detect: 4, ai: 'melee', xp: 320, gold: 180, family: 'gaoler', living: true, heavy: true, boss: true, armour: 0.2, opens: { every: 5 } },
      // The Elemental Throne (2026-12-24). Health here is before the
      // dungeon's `hard`. The adepts are one body (the shaman's and the
      // witch's) with one trick each, and each trick is a piece of the
      // boss: the mark that makes fire hurt more, the ice behind you, the
      // caster you cannot walk up to.
      // kindles: your own Kindled turned round, `x` more from the fire in
      // every hit for `moves` of your moves, whoever's fire it is.
      flameAdept: { name: 'Flame adept', ch: 'a', color: '#ff9050', hp: 53, dmg: 4.5, speed: 1, detect: 6, ai: 'ranged', range: 6, xp: 21, gold: 14, family: 'adept', living: true, element: 'fire', sears: true, kindles: { every: 4, moves: 4, x: 0.5 } },
      // walls: two blocks of ice on your far side, which stop you as yours
      // stop them (`foe`, rules.js iceAt).
      frostAdept: { name: 'Frost adept', ch: 'a', color: '#a8e4ff', hp: 53, dmg: 4.5, speed: 1, detect: 6, ai: 'ranged', range: 6, xp: 21, gold: 14, family: 'adept', living: true, element: 'cold', walls: { every: 4, n: 2, turns: 4, blows: 2 } },
      // blinks: with you within `near`, to a tile `to` tiles from you.
      stormAdept: { name: 'Storm adept', ch: 'a', color: '#e8e480', hp: 53, dmg: 4.5, speed: 1, detect: 6, ai: 'ranged', range: 6, xp: 21, gold: 14, family: 'adept', living: true, element: 'storm', blinks: { near: 2, every: 4, to: [4, 6] } },
      // shifts: one element at a time, the next one after `every` of its
      // actions, always in the order fire, cold, storm (`wears`, rules.js
      // MT): its colour, what it resists and what its hits do all follow.
      shifter: { name: 'Shifting elemental', ch: 'E', color: '#d0c0e0', hp: 88, dmg: 7, speed: 1, detect: 6, ai: 'melee', xp: 25, gold: 16, family: 'elemental', living: false, shifts: { every: 3 } },
      // mirror: resists the school that struck it last by this much, any
      // school, until another strikes it. The first thing that resists
      // Shadow and arcane, so it has no armour as well.
      mirrorGolem: { name: 'Mirror golem', ch: 'G', color: '#d8e0e8', hp: 289, dmg: 16, speed: 0.5, detect: 4, ai: 'melee', xp: 88, gold: 47, family: 'elemental', living: false, heavy: true, drop: 0.5, mirror: 0.4 },
      // adapts: each of your turns that a school hits it, it takes `step`
      // less from that school from then on, to `max`, and forgets `step` of
      // every other. Shadow goes through it, as it does armour, and wears
      // the rest down. Fought out before it was built (depth 50, 50% gear):
      // 10% to 40% leaves every school a win in 16-25 actions to Shadow's
      // 15; 15% to 60% and Fire, Arcane and Storm never won. Health and hit:
      // the Undermaw's 900 before the dungeon's x1.35, and four fifths of
      // his bite. As quick as you, so walking backwards wins nothing.
      champion: { name: 'Court champion', ch: 'C', color: '#f0d0a0', hp: 667, dmg: 22, speed: 1, detect: 6, ai: 'melee', xp: 0, gold: 0, family: 'elemental', living: false, heavy: true, prize: true, adapts: { step: 0.1, max: 0.4 } },
      // twin: two of the elements. It wears one, resists the other by this
      // much, and changes over with each breath.
      drake: { name: 'Twin drake', ch: 'D', color: '#e0b0ff', hp: 300, dmg: 13, speed: 1, detect: 6, ai: 'melee', xp: 95, gold: 60, family: 'dragon', living: true, heavy: true, drop: 0.6, armour: 0.3, twin: 0.25, breath: { every: 3, range: 4, x: 1.5 } },
      // Maelstrom (Tom, 2026-12-24: "I'm thinking about having the final
      // boss use elemental spells to fight us, turning the tables a bit").
      // It wears one element and changes at each third of its health, in an
      // order of its own each time you meet it, and opens each with that
      // element's combo, then again every `every` of its actions. All three
      // take four actions: two that set up (`set` of its hit each), a
      // breath, and the blow (`pay`). Get out of the way of the blow and it
      // is `spent`: no action, and `open` times the damage from everything,
      // for that many turns. Without that, standing still and casting beat
      // stepping aside, whose two moves are two casts (scratch throne2.js).
      // Fire's blow is smaller: the mark it sets first makes up the rest.
      // Made deadlier before it was ever fought (Tom, 2026-12-24: "I haven't
      // really been too nervous for any of the boss fights"): the blow from
      // 300 to 400, no dodge chance against it (rules.js hitHero `sure`),
      // and slowX, what a chill or a cripple leaves of its speed, 0.75 and
      // not the usual half: Hamstring kept it to 7 turns in 14. More health
      // only made the fight longer (ROADMAP, "The Elemental Throne").
      // hide: turns out of its sight before it blinks to you, `to` tiles
      // off. While it is awake you are in a fight wherever you are, or two
      // turns behind a pillar would be a rest (hero.mpRest).
      maelstrom: { name: 'Maelstrom', ch: 'Ψ', color: '#d8c8ff', hp: 997, dmg: 17.5, speed: 1, detect: 6, ai: 'caster', range: 10, xp: 420, gold: 240, family: 'elemental', living: false, heavy: true, boss: true, they: 'it', armour: 0.2, glows: true, slowX: 0.75,
        casts: { every: 6, set: 0.3, pay: { fire: 3.2, cold: 4, storm: 4 }, spent: 2, open: 1.5, hide: 3, to: [3, 5], warn: 2, blows: 2, kindle: { moves: 5, x: 0.5 }, cloud: { radius: 2, turns: 4 },
          // The last spell (Tom, 2026-12-27: "I like the floor of 15% health
          // and then the cast before the boss is vulnerable again"). At `at`
          // of its health it stops, nothing hurts it, and it draws in the
          // great spell of the element it wears for `warn` turns: always
          // once, whatever hit it. Each has an answer the fight has already
          // taught: fire marks the ground you stand on, cold the same and
          // then stays there, storm's follows you until something solid is
          // between you. `radius` and `warn` agree: from the middle of the
          // mark to its edge is three steps. Out of the way of it, the
          // Maelstrom is spent as after a combo; caught, it only fights on.
          // The Loremaster's tier-3 books are these three and what goes
          // with them.
          last: { at: 0.15, warn: 3, radius: 2, meteor: 4.5, blizzard: { x: 1.1, turns: 4, chill: 2 }, ball: { x: 4.5, speed: 2, turns: 10 } } } },
      magister: { name: 'Hollow Magister', ch: 'Ω', color: '#c890ff', hp: 560, dmg: 28, speed: 0.75, detect: 6, ai: 'melee', xp: 80, gold: 60, family: 'undead', living: false, heavy: true, boss: true, armour: 0.3 },
    },
  };
  if (typeof module !== 'undefined') module.exports = BAL; else root.BAL = BAL;
})(this);
