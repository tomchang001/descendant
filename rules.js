// The game's rules, with no drawing in them: a dungeon level, the hero's
// actions, the monsters' answers, what the hero can see. Pure enough to run
// in Node (tools/smoke.js plays it with bots).
(function (root) {
  const B = typeof module !== 'undefined' ? require('./balance.js') : root.BAL;

  // The state lives on the function (f.a), not in a closure, so a saved
  // run can write it down and a loaded one carry on with the same rolls.
  function rng(seed) {
    const f = () => {
      f.a = (f.a + 0x6D2B79F5) >>> 0;
      let t = f.a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.a = seed >>> 0;
    return f;
  }
  const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
  // A monster's kind. An elite's (2026-12-19) is its kind with its trait
  // laid over, made once per kind, trait and drain and kept: the rest of
  // the rules read speed, armour, the aura and the rest off MT as for any
  // monster, so an elite needs nothing of its own anywhere else.
  // The same for what changes its element (the Throne, 2026-12-24): the
  // one it wears now (m.wears) is laid over its kind, so its colour, its
  // resistance and what its hits do follow, and nothing else has to know.
  const eliteKinds = new Map();
  const dressed = (T, m) => ({
    ...T, element: m.wears, color: B.elements.coat[m.wears], ...(m.other ? { res: { [m.other]: T.twin } } : {}),
    // The burn and the chill of the valley's own; Maelstrom's spells say
    // for themselves what they leave on you.
    ...(T.casts ? {} : m.wears === 'fire' ? { sears: true } : m.wears === 'cold' ? { chills: B.elements.chills } : {}),
  });
  const MT = (m) => {
    if (!m.elite && !m.wears) return B.monsters[m.k];
    const key = `${m.k}|${m.elite || ''}|${m.drain || 0}|${m.wears || ''}|${m.other || ''}`;
    let T = eliteKinds.get(key);
    if (!T && !m.elite) eliteKinds.set(key, T = dressed(B.monsters[m.k], m));
    if (!T) {
      const T0 = m.wears ? dressed(B.monsters[m.k], m) : B.monsters[m.k], X = B.elites.traits[m.elite] || {};
      T = { ...T0, name: `${X.name} ${T0.name.toLowerCase()}`, eliteOf: m.elite };
      if (X.speedX) T.speed = T0.speed * X.speedX;
      if (X.aura) T.aura = X.aura;
      if (X.armour) T.armour = Math.min(0.75, (T0.armour || 0) + X.armour);
      if (X.drain) T.drain = m.drain;
      if (X.lurks) T.lurks = true;
      if (X.split) T.split = X.split;
      eliteKinds.set(key, T);
    }
    return T;
  };
  const euclid = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // s.walls: 0 floor, 1 rock, 2 a shut door (the Prison, 2026-12-23). A shut
  // door is a wall to every rule: sight, spells, pushes, a leap's landing.
  // Only finding a way (dist) and a monster's step know that it opens.
  const wall = (s, x, y) => x < 0 || y < 0 || x >= s.w || y >= s.h || s.walls[y * s.w + x] !== 0;
  const shutAt = (s, x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h && s.walls[y * s.w + x] === 2;
  const monAt = (s, x, y) => s.mons.find((m) => m.x === x && m.y === y);
  // Frozen Field's blocks (s.ice: { x, y, left, hits }): stop movement,
  // never sight or a spell. One marked `foe` is somebody else's (the
  // Throne): it stops you as well, and takes the same blows to break.
  const iceAt = (s, x, y) => (s.ice || []).find((b) => b.x === x && b.y === y);
  const foeIce = (s, x, y) => { const b = iceAt(s, x, y); return b && b.foe ? b : null; };

  // Bresenham: the tiles from a to b, both ends included.
  function line(x0, y0, x1, y1) {
    const pts = [];
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      pts.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return pts;
  }
  // Sight: no wall strictly between. Monsters do not block sight (they do
  // block a spell: it stops at the first one on its line).
  // Walks line()'s tiles without building them, and stops at the first wall:
  // on a village's open ground every tile of the map is asked for each turn.
  // The line back is not the same line, so one alone is not enough: until
  // 2026-12-27, of tiles within 7 that saw each other 1.5% did so one way
  // only (3.8% among the Throne's pillars), and a monster could shoot you
  // from where you could not shoot back. Either line clear is sight, for
  // both; and what flies follows the clear one (path).
  const los = (s, x0, y0, x1, y1) => ray(s, x0, y0, x1, y1) || ray(s, x1, y1, x0, y0);
  const path = (s, x0, y0, x1, y1) => ray(s, x0, y0, x1, y1) || !ray(s, x1, y1, x0, y0) ? line(x0, y0, x1, y1) : line(x1, y1, x0, y0).reverse();
  function ray(s, x0, y0, x1, y1) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let first = true; x0 !== x1 || y0 !== y1; first = false) {
      if (!first && wall(s, x0, y0)) return false;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return true;
  }

  // Steps from (x, y) to every tile, walls only. A shut door is a way
  // through, unless `shut`: the way for whoever would not open one.
  function dist(s, x, y, shut) {
    const d = new Array(s.w * s.h).fill(Infinity), q = [[x, y]];
    d[y * s.w + x] = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const [cx, cy] = q[qi];
      for (const [dx, dy] of N8) {
        const nx = cx + dx, ny = cy + dy;
        if ((wall(s, nx, ny) && (shut || !shutAt(s, nx, ny))) || d[ny * s.w + nx] !== Infinity) continue;
        d[ny * s.w + nx] = d[cy * s.w + cx] + 1;
        q.push([nx, ny]);
      }
    }
    return d;
  }

  // ---- mastery ----
  // Per spell: { hits, born, and a level for each attribute }. hits counts
  // everything, inherited included; born is what this character inherited,
  // so hits - born is what this life added. Points are not stored: they
  // follow from the hits, so nothing can drift out of step.
  const SPELLS = Object.keys(B.spells);
  // A grow attribute lives beside these in the same record, so it may never
  // share a name with one: Frozen Field's "hits" (blows to smash) was the
  // hit counter itself, every hit read as an unearned point and was taken
  // back, and the spell never learned (Tom, 2026-12-16).
  for (const k of SPELLS) for (const a of Object.keys(B.spells[k].grow)) {
    if (['hits', 'born', 'plus', 'lent'].includes(a)) throw new Error(`${k}: grow attribute "${a}" clashes with the mastery record`);
  }
  function freshMastery() {
    const m = {};
    for (const k of SPELLS) {
      m[k] = { hits: 0, born: 0 };
      for (const a of Object.keys(B.spells[k].grow)) m[k][a] = 0;
    }
    return m;
  }
  // The line's upgrades (B.lineUps), bought with banked experience. They
  // belong to the line, not to a run or a hero, so game.js hands them over
  // once (setUps, on load and on a purchase) instead of every caller
  // threading them through; tests set them the same way.
  let ups = {};
  const setUps = (u) => { ups = u || {}; };
  // Places in the bag: the ordinary ones, the freed miner's and the Lower
  // Mines' (balance.js items.sack, deepSack), which are the line's and so set the same way.
  let sack = 0;
  const setSack = (n) => { sack = n || 0; };
  const bagMax = () => B.items.bag + sack;
  const upLv = (k) => Math.min(B.lineUps.prices.length, ups[k] || 0);
  const upPrice = (k) => B.lineUps.prices[upLv(k)] ?? null;
  const learnX = () => 1 + B.lineUps.learn.per * upLv('learn');
  const keepShare = () => B.generations.keep + B.lineUps.keep.per * upLv('keep');
  const lastX = () => 1 + B.lineUps.last.per * upLv('last');
  // Total hits for n points: step x (1 + 2 + ... + n).
  const hitsFor = (n) => B.mastery.step * n * (n + 1) / 2;
  // Points earned by a spell's hits, up to the pool.
  function byHits(m) {
    let n = 0;
    while (n < B.mastery.pool && m.hits >= hitsFor(n + 1)) n++;
    return n;
  }
  // Points a spell has: its hits' plus what worn epics give it (m.plus,
  // set by fitMastery from the gear; each attribute still stops at 3).
  const earned = (m) => byHits(m) + (m.plus || 0);
  const placedIn = (m, k) => Object.keys(B.spells[k].grow).reduce((t, a) => t + (m[a] || 0), 0);
  // A spell with nothing to master (Phoenix Heart) never has one to place,
  // whatever gear lends its school.
  const freePoints = (mastery, k) => Object.keys(B.spells[k].grow).length ? earned(mastery[k]) - placedIn(mastery[k], k) : 0;
  // Hits at which the next point comes, or null with the pool full.
  const nextAt = (m) => byHits(m) < B.mastery.pool ? hitsFor(byHits(m) + 1) : null;
  // Points placed beyond what the hits earned are the gear's, and m.lent
  // lists the lines they went to, newest last, so that taking the epic off
  // takes back those points and never an earned one. Kept no longer than
  // the overspend: a new hit-earned point makes the oldest lent one its own.
  function trimLent(m, k) {
    if (!m.lent) return;
    const over = Math.max(0, placedIn(m, k) - byHits(m));
    while (m.lent.length > over) m.lent.shift();
    if (!m.lent.length) delete m.lent;
  }
  // Fit every spell's mastery to the gear worn now: set m.plus from the
  // kit, and take back points the gear no longer pays for (the lent ones
  // first). Returns the names of spells that lost a point.
  function fitMastery(mastery, H) {
    const K = kit(H), lost = [];
    for (const k of SPELLS) {
      const m = mastery[k];
      if (!m) continue;
      const plus = K[B.spells[k].school + 'Lv'] || 0;
      if (plus) m.plus = plus; else delete m.plus;
      trimLent(m, k);
      let took = false;
      while (placedIn(m, k) > earned(m)) {
        let a = m.lent && m.lent.pop();
        if (!a || !(m[a] > 0)) a = Object.keys(B.spells[k].grow).reduce((x, y) => (m[y] || 0) > (m[x] || 0) ? y : x);
        m[a]--; took = true;
      }
      trimLent(m, k);
      if (took) lost.push(B.spells[k].name);
    }
    return lost;
  }
  // A death: each spell keeps what was inherited plus `keep` of what this
  // life added, and that becomes the heir's start. Placements that the
  // smaller pool can no longer hold are cleared, to be placed again.
  // Returns, per spell, { had, gained, passed }.
  function inherit(mastery) {
    const out = {};
    for (const k of SPELLS) {
      const m = mastery[k], born = m.born || 0, gained = Math.max(0, m.hits - born);
      const passed = born + keepShare() * gained;
      out[k] = { had: m.hits, gained, passed };
      m.hits = m.born = passed;
      if (freePoints(mastery, k) < 0) for (const a of Object.keys(B.spells[k].grow)) m[a] = 0;
    }
    return out;
  }

  // Take a point back out (the page allows it only between runs).
  function shrink(mastery, k, attr) {
    const m = mastery[k];
    if (!m || !(attr in B.spells[k].grow) || !(m[attr] > 0)) return false;
    m[attr]--;
    const i = (m.lent || []).lastIndexOf(attr);
    if (i >= 0) m.lent.splice(i, 1);
    trimLent(m, k);
    return true;
  }
  const costCap = (k) => Math.round((B.spells[k].cost - B.mastery.minCost) / B.spells[k].grow.cost);
  // The most levels attribute a of spell k may take.
  // A spell may cap a line lower than maxLevel (`caps`: Mortar's splash at
  // two levels, where a third emptied a room).
  const capOf = (k, a) => Math.min(B.mastery.maxLevel, a === 'cost' ? costCap(k) : Infinity, (B.spells[k].caps || {})[a] ?? Infinity);
  // A spell's attributes now: base plus mastery levels times growth.
  function spell(mastery, k) {
    const S = B.spells[k], m = mastery[k], out = { ...S };
    for (const [a, g] of Object.entries(S.grow)) out[a] = a === 'cost' ? Math.max(B.mastery.minCost, S.cost - g * m.cost) : S[a] + g * m[a];
    return out;
  }
  function grow(mastery, k, attr) {
    const m = mastery[k];
    if (!m || freePoints(mastery, k) < 1 || !(attr in B.spells[k].grow) || m[attr] >= capOf(k, attr)) return false;
    m[attr]++;
    if (placedIn(m, k) > byHits(m)) (m.lent = m.lent || []).push(attr);
    return true;
  }

  // ---- a level ----
  let ids = 0;
  const scale = (depth) => 1 + B.spawn.depthGrow * (depth - 1);
  // A dungeon's data (test 14), and which kinds live at a depth of it, by
  // weight: the first table whose "up to" reaches the depth, the last
  // repeating below.
  const DG = (id) => B.dungeons[id] || B.dungeons.trial;
  const weightsAt = (id, depth) => { const W = DG(id).weights; return (W.find(([to]) => depth <= to) || W[W.length - 1])[1]; };

  // ---- resistance: one model, four types (2026-12-19) ----
  // Every hit is of one type: physical (arcane, the staff and the martial
  // schools, met by a monster's armour), fire, cold or storm (met by a
  // monster of that element, at B.elements.own). A resistance is a share
  // of the hit, fixed by the monster's kind, never grown with depth.
  // ignore: the share of that resistance the attack ignores, one rule for
  // what were two (Pierce on an element, bypass on armour; Tom, 2026-12-19):
  // an attack's own bypass (Exploit all of it, Lance half) plus an epic's
  // Pierce for its school. Of a 100 cold hit on a frost jackal 50 lands, a
  // quarter ignored lands 62.5; of a 100 staff hit on the warlord (50%),
  // 50, and Exploit's whole bypass lands 100.
  // An element's resistance also takes that element's effect (burn and
  // kindle; chill and hold; shock and silence), and ignoring part of it
  // does not give the effect back: Pierce is damage only. Arcane is never
  // resisted by element; no element is weak to another (2026-12-19).
  // A monster's armour: the share of a physical hit its kind takes
  // (2026-12-17). A monster saved before carries a flat number of its own
  // (m.armour); it is ignored, the kind's share read instead.
  const armourOf = (m) => MT(m).armour || 0;
  const resType = (school) => B.elements.types.includes(school) ? school : 'physical';
  // res: a monster's resistance to elements not its own (the dragons,
  // 2026-12-19: a quarter of the other two). Only its own element's
  // resistance takes the effect too.
  const resOf = (m, type) => type === 'physical' ? armourOf(m) : MT(m).element === type ? B.elements.own : ((MT(m).res || {})[type] || 0);
  function resist(m, dmg, school, ignore = 0) {
    const type = resType(school), full = resOf(m, type), x = dmg * (1 - full * (1 - Math.min(1, ignore)));
    let note = '';
    if (type === 'physical') { const was = Math.round(dmg); if (was > Math.round(x)) note = `armour took ${was - Math.max(1, Math.round(x))}`; }
    else if (full) note = ignore > 0 ? 'resisted, pierced' : 'resisted';
    return { dmg: Math.max(1, Math.round(x)), effect: type === 'physical' || MT(m).element !== type, note };
  }
  // pay: what a kill's experience and gold are multiplied by. A dungeon
  // with `monsters` times the ordinary density pays 1 / that a kill, so a
  // level pays as an ordinary one would (Tom, 2026-12-16: "the per-kill
  // rate can drop as we increase monster density"); a boss pays in full.
  const payOf = (id) => 1 / (((DG(id).level || {}).monsters) || B.level.monsters || 1);
  // id: the dungeon, for its pay and its gate (`hard`); none for a boss.
  function mon(k, x, y, depth, id) {
    // Health and damage grow by depthGrow; experience and gold by
    // rewardGrow (test 8; the same 8% since 2026-12-17).
    const T = B.monsters[k], mine = id && !T.boss, hard = mine ? DG(id).hard || 1 : 1;
    const f = scale(depth), g = 1 + B.spawn.rewardGrow * (depth - 1), hp = Math.round(T.hp * f * hard);
    const p = mine ? payOf(id) * hard : 1, xp = T.xp ? Math.max(1, Math.round(T.xp * g * p)) : 0;
    const m = { id: ++ids, k, x, y, hp, max: hp, dmg: Math.round(T.dmg * f), xp, gold: Math.round((T.gold || 0) * g * p), awake: false, fresh: false, energy: 0 };
    // What it wears first, and Maelstrom's order: from where it stands, so
    // it is drawn anew each time you meet it and a level's own dice, which
    // place everything else, are not touched.
    if (T.shifts || T.twin || T.casts) {
      const E = B.elements.types, i = x * 7 + y * 13 + depth, by = 1 + (Math.floor(i / 3) % 2), order = [0, 1, 2].map((n) => E[(i + n * by) % 3]);
      m.wears = order[0];
      if (T.twin) m.other = order[1];
      if (T.casts) { m.order = order; m.phase = 0; }
    }
    return m;
  }

  // ---- items (test 12) ----
  // Whether affix a can roll on base b found on `depth`: its slots, armour
  // only where it says so, and not before its `from` depth (Grounding:
  // storm monsters come at 35, and an affix with nothing to answer is a
  // wasted roll on every item before them).
  const affixFits = (a, b, depth) => { const A = I.affixes[a]; return !A.noRoll && (!A.armoured || b.armour) && (!A.slots || A.slots.includes(b.slot)) && !(A.from && depth < A.from); };
  // An item: { id, base, slot, depth, rarity, name, affixes: [{ a, v }],
  // mods }. mods is everything it does, worked out once when it is made:
  // armour, flat, spellCost, noDodge, melee, mp, an attribute (str...dex),
  // a school's damage (fireX...), resistance (resFire, resCold), regen,
  // light. The hero's kit is the sum of the mods worn.
  const I = B.items;
  let itemIds = 0;
  const pickW = (r, entries) => { let t = r() * entries.reduce((x, [, w]) => x + w, 0); for (const [k, w] of entries) if ((t -= w) < 0) return k; return entries[0][0]; };
  const roundTo = (v, step) => Math.round(v / step) * step;
  function affixValue(a, depth, roll) {
    const A = I.affixes[a], [lo, hi] = A.roll || [0.75, 1.25];
    const v = Math.max(A.step, roundTo((A.base + A.per * (depth - 1)) * (lo + (hi - lo) * roll), A.step));
    return +(A.max ? Math.min(A.max, v) : v).toFixed(2);
  }
  // What a kind of weapon or off-hand is worth at the depth it was found on
  // (balance.js giftGrow): x1 at first, x2 on 50, x5 on 100.
  const giftX = (depth) => 1 + I.giftGrow * (depth / 100) ** 2;
  // Artifacts (balance.js items.artifacts). `art` on an item is its key
  // there, `x` its gift's roll, 0 to 1.
  const AR = I.artifacts;
  const artOf = (it) => (it && it.art && AR.pieces[it.art]) || null;
  // What it gives beyond its bonuses, as mods.
  function givesOf(it) {
    const P = artOf(it), out = {};
    for (const [k, v] of Object.entries((P && P.gives) || {})) out[k] = Array.isArray(v) ? +roundTo(v[0] + (v[1] - v[0]) * (it.x == null ? 0.5 : it.x), v[1] < 1 ? 0.01 : 1).toFixed(2) : v;
    return out;
  }
  // An item in a sentence: "the Ox Heart", but "Gravebane", "Jack's Band".
  const called = (it, first) => { const P = artOf(it); return (P && (P.bare || P.name.includes("'s ")) ? '' : first ? 'The ' : 'the ') + it.name; };
  // The depth its bonuses roll at: a named Artifact's are a few deeper.
  const rollDepth = (it) => { const P = artOf(it); return (it.depth || 1) + (P ? P.deeper == null ? AR.deeper : P.deeper : 0); };
  function itemMods(it) {
    const b = I.bases[it.base], g = 1 + I.grow * (it.depth - 1), m = {};
    if (b.armour) m.armour = Math.round(b.armour * g);
    // The weapon's damage is its base, not grown with depth (2026-12-17).
    if (b.melee) m.melee = b.melee;
    if (b.mp) m.mp = Math.round(b.mp * g);
    if (b.flat) m.flat = Math.round(b.flat * (1 + I.flatGrow * (it.depth - 1)));
    if (b.spellCost) m.spellCost = b.spellCost;
    if (b.noDodge) m.noDodge = true;
    if (b.light) m.light = b.light;
    if (b.gift) { const { k, v, step } = b.gift; m[k] = (m[k] || 0) + +Math.max(step, roundTo(v * (k === 'armour' ? g : 1) * giftX(it.depth), step)).toFixed(2); }
    // An affix's max holds for items already found too (a save's 85% helm
    // reads 35%): the ceiling is a rule of the game, not of the roll.
    for (const { a, v } of it.affixes) { const A = I.affixes[a], k = A.mod; m[k] = +((m[k] || 0) + (A.max ? Math.min(A.max, v) : v)).toFixed(2); }
    // An epic's signature, read from balance each time (so a change to it
    // reaches epics already found): fireLv, fireThrift, fireDrain...
    if (it.sig && I.signatures[it.sig.k]) m[it.sig.school + SIG[it.sig.k]] = I.signatures[it.sig.k].v;
    if (it.glow) m.light = (m.light || 0) + it.glow;
    for (const [k, v] of Object.entries(givesOf(it))) m[k] = +((m[k] || 0) + v).toFixed(2);
    return m;
  }
  const SIG = { lv: 'Lv', thrift: 'Thrift', drain: 'Drain', pierce: 'Pierce' };
  // The hero's resistance to each element, as gear's mods name it.
  const RES = { fire: 'resFire', cold: 'resCold', storm: 'resStorm' };
  // An epic's Pierce for school c: the share of the resistance its hits
  // meet that they ignore (resist's `ignore`), whatever the type.
  const pierceOf = (H, c) => kit(H)[c + 'Pierce'] || 0;
  // Recompute saved items' mods under the current rules.
  // An affix the game no longer has (Charisma and Sturdy, 2026-12-17) is
  // dropped from items already found, and a magic item, named by its
  // affixes, is named again from what is left.
  // Changes to an affix's numbers that saved pieces take as well: rules
  // version -> affix -> its old [base, per]. An item's roll is not stored,
  // only its value, so the value is scaled by new / old at the item's
  // depth, which is the same roll under the new numbers (to the step).
  // makeItem stamps `rules` with the latest, so only older pieces move.
  // 2: the school affixes and Keen raised to beat Intelligence and
  // Strength (2026-12-17, balance.js affixes).
  // 3: Wisdom grows 0.2 a depth, was 0.1 (2026-12-22).
  const RESCALE = { 2: Object.fromEntries(['fiery', 'frozen', 'arcane', 'charged', 'keen'].map((a) => [a, [0.10, 0.025]])), 3: { wis: [1, 0.1] } };
  const RULES = Math.max(...Object.keys(RESCALE).map(Number));
  function rescale(it) {
    for (let v = (it.rules || 1) + 1; v <= RULES; v++) {
      const was = RESCALE[v] || {};
      const fix = (x) => {
        const old = was[x.a], A = I.affixes[x.a];
        if (!old || !A) return;
        const d = rollDepth(it), from = old[0] + old[1] * (d - 1), to = A.base + A.per * (d - 1);
        x.v = Math.max(A.step, roundTo(x.v * to / from, A.step));
        if (A.max) x.v = Math.min(A.max, x.v);
      };
      it.affixes.forEach(fix);
      if (it.reforge && it.reforge.offers) it.reforge.offers.forEach(fix);
    }
    it.rules = RULES;
  }
  function refreshItems(list) {
    for (const it of list || []) {
      if (!it || !it.affixes || !I.bases[it.base]) continue;
      rescale(it);
      delete it.forged; // the old one-affix lock, on pieces reforged before 2026-12-24
      const kept = it.affixes.filter((x) => I.affixes[x.a]);
      if (kept.length < it.affixes.length) {
        it.affixes = kept;
        if (it.rarity === 'magic' || it.rarity === 'normal') {
          const pre = kept.find((x) => I.affixes[x.a].pre), suf = kept.find((x) => !I.affixes[x.a].pre);
          it.name = [pre && I.affixes[pre.a].name, I.bases[it.base].name, suf && I.affixes[suf.a].name].filter(Boolean).join(' ');
        }
      }
      it.mods = itemMods(it);
    }
  }
  // The words a kind's rares and epics are named with: its own, or its slot's.
  const epicWord = (base) => I.epicB[base] || I.epicB[I.bases[base].slot];
  const rareWords = (base) => I.rareB[base] || I.rareB[I.bases[base].slot];
  // An Ancient piece is named for what it is and what it is heavy in.
  function ancientName(it) {
    const A = I.affixes[it.affixes.find((x) => x.heavy).a], n = I.bases[it.base].name;
    return A.pre ? `${AR.pieces.ancient.name} ${A.name} ${n}` : `${AR.pieces.ancient.name} ${n} ${A.name}`;
  }
  const artChance = (depth) => depth < AR.full ? AR.early : AR.chance;
  const artsAt = (depth) => Object.keys(AR.pieces).filter((k) => !AR.pieces[k].boss && depth >= AR.pieces[k].from);
  // What a boss leaves in place of his rare, or null: his own Artifact, or
  // now and then one of an earlier boss's (balance.js artifacts `kill`).
  function bossArt(r, boss, depth) {
    const P = AR.pieces, own = Object.keys(P).find((k) => P[k].boss === boss);
    if (!own || r() >= AR.kill) return null;
    const past = Object.keys(P).filter((k) => P[k].boss && P[k].from < P[own].from);
    return makeArtifact(r, depth, past.length && r() >= AR.own ? past[Math.floor(r() * past.length)] : own);
  }
  // An Artifact: `key`, or any this depth has.
  function makeArtifact(r, depth, key) {
    const pool = artsAt(depth), art = key || pool[Math.floor(r() * pool.length)], P = AR.pieces[art];
    const base = P.bases ? P.bases[Math.floor(r() * P.bases.length)] : pickW(r, Object.entries(I.bases).map(([k, b]) => [k, b.w]));
    const it = { id: ++itemIds, base, slot: I.bases[base].slot, depth, rarity: 'artifact', art, affixes: [], rules: RULES };
    const [lo, hi] = I.rarity.artifact.roll, at = rollDepth(it), val = (a) => affixValue(a, at, lo + (hi - lo) * r());
    if (P.affixes) for (const a of P.affixes) it.affixes.push({ a, v: val(a) });
    else {
      let pool = Object.keys(I.affixes).filter((a) => affixFits(a, I.bases[base], depth));
      const big = pool.filter((a) => P.on.includes(a)), a0 = big[Math.floor(r() * big.length)], A = I.affixes[a0];
      it.affixes.push({ a: a0, v: +roundTo(val(a0) * (P.heavy[0] + (P.heavy[1] - P.heavy[0]) * r()), A.step).toFixed(2), heavy: true });
      while (it.affixes.length < I.rarity.artifact.affixes[1]) {
        pool = pool.filter((a) => !it.affixes.some((x) => x.a === a));
        const a = pool[Math.floor(r() * pool.length)];
        it.affixes.push({ a, v: val(a) });
      }
    }
    if (P.gives) it.x = +r().toFixed(3);
    it.name = P.affixes ? P.name : ancientName(it);
    if (!(P.gives && P.gives.light) && r() < I.glow.chance) it.glow = I.glow.light;
    it.mods = itemMods(it);
    return it;
  }
  // A new item. base and rarity may be forced (the merchant's are plain).
  function makeItem(r, depth, base, rarity) {
    const any = !base && !rarity;
    base = base || pickW(r, Object.entries(I.bases).map(([k, b]) => [k, b.w]));
    const b = I.bases[base], R_ = I.rarity;
    if (!rarity) {
      const at = (k) => R_[k].at1 + R_[k].per * (depth - 1), x = r(), epic = at('epic'), rare = at('rare'), magic = at('magic');
      // The top of the same roll, so nothing else's share moves but normal's.
      if (any && x >= 1 - artChance(depth) && artsAt(depth).length) return makeArtifact(r, depth);
      rarity = x < epic ? 'epic' : x < epic + rare ? 'rare' : x < epic + rare + magic ? 'magic' : 'normal';
      if (rarity === 'normal' && b.magic) rarity = 'magic';
    }
    const it = { id: ++itemIds, base, slot: b.slot, depth, rarity, affixes: [], rules: RULES };
    if (rarity !== 'normal') {
      const [lo, hi] = R_[rarity].affixes, want = lo + Math.floor(r() * (hi - lo + 1));
      // At most one prefix and one suffix on a magic item; a rare or an
      // epic takes any mix, never the same affix twice. An epic's rolls are
      // squeezed into its rarity's `roll` (the top half).
      const [rlo, rhi] = R_[rarity].roll || [0, 1], named = rarity === 'rare' || rarity === 'epic';
      let pool = Object.keys(I.affixes).filter((a) => affixFits(a, b, depth));
      for (let n = 0; n < want && pool.length; n++) {
        const a = pool[Math.floor(r() * pool.length)];
        it.affixes.push({ a, v: affixValue(a, depth, rlo + (rhi - rlo) * r()) });
        pool = pool.filter((x) => x !== a && (named || !!I.affixes[x].pre !== !!I.affixes[a].pre));
      }
    }
    if (rarity === 'epic') {
      const sigs = Object.keys(I.signatures), order = B.schools.order;
      it.sig = { k: sigs[Math.floor(r() * sigs.length)], school: order[Math.floor(r() * order.length)] };
      it.name = `${epicWord(base)} of ${I.epicA[Math.floor(r() * I.epicA.length)]}`;
    } else if (rarity === 'rare') {
      const words = rareWords(base);
      it.name = `${I.rareA[Math.floor(r() * I.rareA.length)]} ${words[Math.floor(r() * words.length)]}`;
    } else {
      const pre = it.affixes.find((x) => I.affixes[x.a].pre), suf = it.affixes.find((x) => !I.affixes[x.a].pre);
      it.name = [pre && I.affixes[pre.a].name, b.name, suf && I.affixes[suf.a].name].filter(Boolean).join(' ');
    }
    // Light, free on top of the affixes (balance.js items.glow). Rolled
    // last, so everything before it rolls as it did.
    if (rarity !== 'normal' && r() < I.glow.chance) it.glow = I.glow.light;
    it.mods = itemMods(it);
    return it;
  }
  // The forge (2026-12-16). Salvage: the ingots an item breaks into (epics
  // only since 2026-12-17). Raising an item's depth was here and is gone
  // (Tom, 2026-12-17): it took the reason to look for new gear.
  const salvageOf = (it) => (it && I.forge.salvage[it.rarity]) || 0;
  // Reforging (2026-12-17): rares and epics only (a magic item's name is
  // its affixes, and it is never near-perfect). Any affix, as often as
  // the ingots last: a piece was locked to the first one reforged until
  // 2026-12-24 (balance.js forge). `it.reforge` holds a paid try's offers
  // until one is taken or the old kept, so leaving the page cannot roll
  // them again for free; until then nothing else on the piece can be tried.
  // An Ancient piece's heavy bonus stays what it was found as.
  const reforgeable = (it) => !!it && ['rare', 'epic', 'artifact'].includes(it.rarity);
  const canReforge = (it, a) => reforgeable(it) && !it.reforge && it.affixes.some((x) => x.a === a && !x.heavy);
  // Every affix a piece's base can roll (its slot, and armour if it needs
  // it): what a reforge's offers draw from, and what the forge page lists
  // (Tom, 2026-12-17, reforging away a damage affix a helm no longer rolls:
  // "Is it possible to list the possible affixes?").
  const slotAffixes = (it) => Object.keys(I.affixes).filter((x) => affixFits(x, I.bases[it.base], it.depth || 1));
  function reforgeOffers(r, it, a) {
    const [rlo, rhi] = I.rarity[it.rarity].roll || [0, 1], roll = () => rlo + (rhi - rlo) * r();
    let pool = slotAffixes(it).filter((x) => !it.affixes.some((y) => y.a === x));
    const at = rollDepth(it), out = [{ a, v: affixValue(a, at, roll()) }];
    for (let n = 0; n < I.forge.offers && pool.length; n++) {
      const x = pool[Math.floor(r() * pool.length)];
      pool = pool.filter((y) => y !== x);
      out.push({ a: x, v: affixValue(x, at, roll()) });
    }
    return out;
  }
  function startReforge(r, it, a) {
    if (!canReforge(it, a)) return false;
    it.reforge = { a, offers: reforgeOffers(r, it, a) };
    return true;
  }
  // Signatures (the Lower Mines, 2026-12-27): an epic's, tried the same way.
  // The offers are others than its own, never twice the same; the old one
  // can always be kept.
  const canSign = (it) => !!it && it.rarity === 'epic' && !!it.sig && !it.reforge;
  function startSign(r, it) {
    if (!canSign(it)) return false;
    let pool = Object.keys(I.signatures).flatMap((k) => B.schools.order.map((school) => ({ k, school }))).filter((o) => o.k !== it.sig.k || o.school !== it.sig.school);
    const offers = [];
    while (offers.length < I.forge.offers) { const o = pool[Math.floor(r() * pool.length)]; pool = pool.filter((q) => q !== o); offers.push(o); }
    it.reforge = { a: 'sig', offers };
    return true;
  }
  // n: which offer to take; anything else keeps the old affix. Returns the
  // affix now in that place.
  function takeReforge(it, n) {
    const p = it && it.reforge;
    if (!p) return null;
    if (p.a === 'sig') {
      const o = p.offers[n];
      if (o) it.sig = { k: o.k, school: o.school };
      delete it.reforge; it.mods = itemMods(it);
      return o ? 'sig' : null;
    }
    const i = it.affixes.findIndex((x) => x.a === p.a), o = p.offers[n];
    if (o && i >= 0) it.affixes[i] = { a: o.a, v: o.v };
    delete it.reforge;
    it.mods = itemMods(it);
    return o && i >= 0 ? o.a : p.a;
  }
  // Reshaping (2026-12-24): a rare or epic weapon or off-hand made into
  // another kind of its slot. Affixes, signature, light and depth stay; the
  // base, and so its gift, changes, and the name's word for the kind with it
  // (the same place in the new kind's list, so going back gives the old
  // name). Not while a reforge waits for an answer.
  // A named Artifact keeps its name, and to the kinds it can be found as (an
  // Oiled Shield is a shield).
  const shapesOf = (it) => reforgeable(it) && (it.slot === 'weapon' || it.slot === 'offhand') ? Object.keys(I.bases).filter((k) => I.bases[k].slot === it.slot && k !== it.base && !(artOf(it) && artOf(it).bases && !artOf(it).bases.includes(k))) : [];
  const canReshape = (it, base) => !!it && !it.reforge && shapesOf(it).includes(base);
  function reshape(it, base) {
    if (!canReshape(it, base)) return false;
    if (it.rarity === 'artifact') { if (!artOf(it).affixes) it.name = ancientName({ ...it, base }); }
    else if (it.rarity === 'epic') { const w = epicWord(it.base); if (it.name.startsWith(w + ' ')) it.name = epicWord(base) + it.name.slice(w.length); }
    else {
      const cut = it.name.lastIndexOf(' '), n = rareWords(it.base).indexOf(it.name.slice(cut + 1));
      if (n >= 0) it.name = it.name.slice(0, cut + 1) + rareWords(base)[n];
    }
    it.base = base;
    it.mods = itemMods(it);
    return true;
  }
  // What an item is worth, and what the merchant pays for it.
  const valueOf = (it) => Math.round(I.bases[it.base].price * I.rarity[it.rarity].x * (1 + I.valueGrow * (it.depth - 1)));
  const sellPrice = (it) => Math.max(1, Math.round(valueOf(it) * I.sell));

  // ---- kit: gold, gear, potions (test 7, items since test 12) ----
  // One mod of everything worn, for what is asked of every monster every
  // turn, where adding up the whole kit would be slow.
  const worn = (H, k) => { let t = 0; for (const it of Object.values((H && H.gear) || {})) t += (it && it.mods && it.mods[k]) || 0; return t; };
  // What the hero wears adds up to: every mod of every item worn.
  function kit(H) {
    const out = { armour: 0, flat: 0, spellCost: 0, noDodge: false };
    for (const it of Object.values((H && H.gear) || {})) {
      if (!it || !it.mods) continue;
      for (const [k, v] of Object.entries(it.mods)) out[k] = k === 'noDodge' ? out[k] || v : (out[k] || 0) + v;
    }
    // Jack's Band: every attribute, on top of what each has.
    if (out.allStats) for (const k of B.stats.order) out[k] = (out[k] || 0) + out.allStats;
    // The Elements (resAll) adds to each element's resistance, inside the cap.
    if (out.resAll) for (const k of Object.values(RES)) out[k] = (out[k] || 0) + out.resAll;
    // The alchemist's potions, by element, until you leave the floor.
    for (const [c, v] of Object.entries((H && H.wards) || {})) out[RES[c]] = (out[RES[c]] || 0) + v;
    for (const k of Object.values(RES)) if (out[k]) out[k] = +Math.min(I.resistCap, out[k]).toFixed(2);
    if (out.light) out.light = Math.min(I.lightCap, out.light);
    for (const sc of B.schools.order) if (out[sc + 'Thrift']) out[sc + 'Thrift'] = Math.min(I.signatures.thrift.cap, out[sc + 'Thrift']);
    for (const sc of B.schools.order) if (out[sc + 'Pierce']) out[sc + 'Pierce'] = Math.min(I.signatures.pierce.cap, out[sc + 'Pierce']);
    // Ice Armor 2 (cold II): its armour adds to gear's while it lasts, so
    // every place that reads armour (the cut, the sheet) counts it.
    if (H && H.buffs && H.buffs.ice2) out.armour += H.buffs.ice2.armour;
    return out;
  }
  // What a shrine's Might multiplies all your damage by (1 without it).
  const mightX = (H) => 1 + (boonOf(H, 'might') || { x: 0 }).x;
  // The hero as attributes and gear make them: derived() of the placed
  // attributes plus gear's, plus gear's flat mana, regen and staff.
  function heroD(H) {
    const K = kit(H), st = { ...(H.stats || {}) };
    for (const k of B.stats.order) if (K[k]) st[k] = (st[k] || 0) + K[k];
    // Whetted Mind (shadow II): each of Strength and Intelligence counts as
    // at least `share` of the other, gear's included, both read before
    // either is raised. Everything downstream (the weapon, spells, the
    // sheet) sees the raised value.
    const br = H && H.buffs && H.buffs.bridge;
    if (br) {
      const s0 = st.str || 0, i0 = st.int || 0;
      st.str = Math.max(s0, Math.floor(br.share * i0)); st.int = Math.max(i0, Math.floor(br.share * s0));
    }
    const D = derived(st);
    D.hp += K.hp || 0; D.mp += K.mp || 0; D.hpRegen += K.hpRegen || 0; D.mpRegen += K.mpRegen || 0;
    // Mana Aura holds back a share of the pool while it lasts: the max is
    // smaller, and comes back when it lapses (what is spent stays spent).
    if (H && H.buffs && H.buffs.aura) D.mp = Math.round(D.mp * (1 - H.buffs.aura.reserve));
    // Whetted Mind holds back its share the same way, on top.
    if (br) D.mp = Math.round(D.mp * (1 - br.reserve));
    // A shrine's Swiftness multiplies it, under the same ceiling.
    D.haste = K.haste || 0; D.speed = Math.min(B.stats.speedCap, (1 + curve('speed', D.haste)) * (1 + (boonOf(H, 'swift') || { speed: 0 }).speed));
    // The weapon adds like a spell (2026-12-17): (2 + the staff's damage) x
    // (1 + Strength's 8% a point + Keen). Keen and Strength add, as a
    // school's % adds with Intelligence; they used to multiply.
    D.meleeX += K.meleeX || 0;
    // A shrine's Might multiplies the lot, here and in spellMult.
    // A maul multiplies it all, as Might does.
    D.melee = Math.round((B.hero.melee + (K.melee || 0)) * (1 + D.meleeX) * (1 + (K.weaponX || 0)) * mightX(H));
    D.stats = st;
    return D;
  }
  // Put an item from the bag on (what was in its slot goes to the bag in
  // its place), or take one off into the bag. Max health and mana move with
  // it, as a placed attribute does mid-dive: the difference, not a refill.
  function withMax(H, fn) {
    const was = heroD(H); fn(); const now = heroD(H);
    H.hp = Math.max(1, Math.min(now.hp, H.hp + now.hp - was.hp)); H.mp = Math.max(0, Math.min(now.mp, H.mp + now.mp - was.mp));
  }
  function equip(H, i) {
    const it = H.bag[i];
    if (!it) return null;
    let slot = it.slot;
    if (slot === 'ring') slot = !H.gear.ring1 ? 'ring1' : !H.gear.ring2 ? 'ring2' : 'ring1';
    withMax(H, () => { const old = H.gear[slot]; H.gear[slot] = it; if (old) H.bag[i] = old; else H.bag.splice(i, 1); });
    return `You put on ${called(it)}.`;
  }
  function unequip(H, slot) {
    const it = H.gear[slot];
    if (!it) return null;
    if (H.bag.length >= bagMax()) return 'Your bag is full.';
    withMax(H, () => { delete H.gear[slot]; H.bag.push(it); });
    return `You take off ${called(it)}.`;
  }
  // Potion tiers (2026-12-17): a group's potions, smallest first; the one
  // that drops on depth d (the deepest whose `from` it has reached); and
  // the one to drink: `pin` if carried, else the smallest that covers the
  // health missing, else the biggest carried (null: none carried).
  const tiersOf = (group) => Object.keys(B.shop).filter((k) => B.shop[k].group === group).sort((a, b) => B.shop[a].hp - B.shop[b].hp);
  const potionAt = (group, d) => tiersOf(group).filter((k) => (B.shop[k].from || 1) <= d).pop();
  function pickPotion(H, group, pin) {
    const have = tiersOf(group).filter((k) => H.pack[k] > 0);
    if (!have.length) return null;
    if (pin && have.includes(pin)) return pin;
    const missing = heroD(H).hp - H.hp;
    return have.find((k) => B.shop[k].hp >= missing) || have[have.length - 1];
  }
  // Loot on the floor: { x, y, item } or { x, y, pot: a B.shop key (a potion or the scroll) }.
  const lootName = (l) => l.pack ? `${l.pack.owner}'s pack` : l.item ? l.item.name : B.shop[l.pot].name;
  // Pick up everything on the hero's tile: gold, potions, scrolls, and
  // gear while the bag has room.
  function pickUp(s, ev) {
    const H = s.hero;
    const p = (s.piles || []).find((q) => q.x === H.x && q.y === H.y);
    if (p) { H.gold = (H.gold || 0) + p.n; s.piles.splice(s.piles.indexOf(p), 1); ev.push({ t: 'good', msg: `You pick up ${p.n} gold.` }); }
    for (const l of (s.loot || []).filter((q) => q.x === H.x && q.y === H.y)) {
      // The fallen's pack (test 13): the gold at once, the item while the
      // bag has room. Emptied, it is reclaimed for good (s.reclaimed).
      if (l.pack) {
        const P = l.pack, got = [];
        if (P.gold) { H.gold = (H.gold || 0) + P.gold; got.push(`${P.gold} gold`); P.gold = 0; }
        if (P.item && H.bag.length < bagMax()) { H.bag.push(P.item); got.push(`${called(P.item)}`); P.item = null; }
        if (got.length) ev.push({ t: 'r-rare', msg: `You reclaim ${P.owner}'s pack: ${got.join(' and ')}.` });
        if (P.item) { ev.push({ t: 'warn', msg: `Your bag is full: ${called(P.item)} stays in ${P.owner}'s pack.` }); continue; }
        s.reclaimed = true;
      } else if (l.item) {
        // Rarities the player leaves (the Items page's Pick up row, Tom
        // 2026-12-16: "I pretty much ignore anything except rare and epic
        // now"): stepped over, left where they lie. H.leave is set by the
        // page before each action; a hero without it picks up everything.
        if (H.leave && H.leave.includes(l.item.rarity)) { ev.push({ t: 'muted', msg: `You leave ${called(l.item)} (not picking up ${l.item.rarity} items).` }); continue; }
        if (H.bag.length >= bagMax()) { ev.push({ t: 'warn', msg: `Your bag is full: ${called(l.item)} stays on the floor.` }); continue; }
        H.bag.push(l.item);
        ev.push({ t: l.item.rarity === 'normal' ? 'good' : 'r-' + l.item.rarity, msg: `You pick up ${called(l.item)}.` });
      } else {
        H.pack[l.pot] = (H.pack[l.pot] || 0) + 1;
        ev.push({ t: 'good', msg: `You pick up a ${B.shop[l.pot].name.toLowerCase()}.` });
      }
      s.loot.splice(s.loot.indexOf(l), 1);
    }
  }
  // A kill's chance of a Scroll of Mapping: the floor's scrollsPerFloor
  // over its monsters (set by newLevel). A level from an older save has
  // none: it is shared then among the monsters left, this one counted.
  function scrollShare(s, m) {
    if (s.scrollShare == null) {
      const left = s.mons.filter((o) => o !== m && !MT(o).boss).length + 1;
      s.scrollShare = I.drop.scrollsPerFloor / left;
    }
    return s.scrollShare;
  }
  // An elemental area's boss drop (2026-12-19; Tom: "Not terrible if the
  // drops are semi-random"): half the time an epic whose signature is
  // Pierce for the element, else a rare that carries the element's
  // resistance, rolled in the top half (one of its affixes swapped for it
  // if it did not already). Resistance answers the area for everyone;
  // Pierce for the one school it resists.
  function wardItem(r, depth, el) {
    let it;
    if (r() < 0.5) { it = makeItem(r, depth, null, 'epic'); it.sig = { k: 'pierce', school: el }; }
    else {
      it = makeItem(r, depth, null, 'rare');
      const a = Object.keys(I.affixes).find((x) => I.affixes[x].mod === RES[el]);
      if (!it.affixes.some((x) => x.a === a)) it.affixes[Math.floor(r() * it.affixes.length)] = { a, v: affixValue(a, depth, 0.5 + 0.5 * r()) };
    }
    refreshItems([it]);
    return it;
  }
  // A kill's drops, each rolled apart, on the tile it died on.
  function drops(s, m, ev) {
    const T = MT(m), D = I.drop, out = [];
    // The Tempest's own conduits pay nothing: he never runs out of them.
    // Nor does what comes up a lode's shafts, or what a tender grew again.
    if (m.planted || m.free) return;
    // A boss always leaves a rare (test 14), or an Artifact in its place; its first kill's prize, the
    // book, is the line's business and the game's (s.bossDown).
    const ward = DG(s.dungeon).bossDrop, E = B.elements.types;
    if (T.boss) out.push({ item: bossArt(s.rand, m.k, s.depth) || (ward ? wardItem(s.rand, s.depth, ward === 'any' ? E[Math.floor(s.rand() * E.length)] : ward) : makeItem(s.rand, s.depth, null, 'rare')) });
    else if (m.elite || T.prize) { let it = makeItem(s.rand, s.depth); if (it.rarity === 'normal') it = makeItem(s.rand, s.depth, null, 'magic'); out.push({ item: it }); }
    else if (s.rand() < (T.drop != null ? T.drop : D.item) * (s.itemShare != null ? s.itemShare : 1)) out.push({ item: makeItem(s.rand, s.depth) });
    if (s.rand() < D.potion) out.push({ pot: potionAt('heal', s.depth) });
    if (s.rand() < D.mana) out.push({ pot: 'mana' });
    if (!T.boss && s.rand() < scrollShare(s, m)) out.push({ pot: 'map' });
    for (const o of out) {
      (s.loot = s.loot || []).push({ x: m.x, y: m.y, ...o });
      if (sees(s, m.x, m.y)) ev.push({ t: o.item && o.item.rarity !== 'normal' ? 'r-' + o.item.rarity : 'muted', msg: `${o.item && o.item.art ? 'An Artifact! ' : ''}The ${T.name} drops ${o.item ? `${called(o.item)}` : `a ${B.shop[o.pot].name.toLowerCase()}`}.` });
    }
  }
  // Spells destroy loot on the floor by school (Tom, 2026-12-14): fire
  // burns scrolls, arcane shatters potions, wherever the spell lands: its
  // impact tile and splash, and every monster it strikes. Loot a kill drops
  // falls after the blast, so a spell never destroys its own kill's drop;
  // the next one may.
  const ruins = { fire: (l) => l.pot === 'map', arcane: (l) => !!l.pot && B.shop[l.pot].kind === 'potion' };
  function scorch(s, sp, at, struck, ev, tiles) {
    // Fire burns spores away: all along its flight, under the blast, or on a
    // cone's tiles, and where what it struck stands.
    if (sp.school === 'fire' && s.spore) {
      const n = s.spore.length, r = (sp.splash || 0) + 0.5;
      tiles = tiles || line(s.hero.x, s.hero.y, at.x, at.y);
      s.spore = s.spore.filter((f) => !tiles.some(([x, y]) => x === f.x && y === f.y) && euclid(f, at) > r && !struck.some((m) => m.x === f.x && m.y === f.y));
      if (s.spore.length < n) ev.push({ t: 'muted', msg: 'The spores go up in the flames.' });
      if (!s.spore.length) delete s.spore;
    }
    const bad = ruins[sp.school];
    if (!bad || !(s.loot && s.loot.length)) return;
    const reach = (sp.splash || 0) + 0.5;
    for (const l of s.loot.filter((q) => bad(q) && ((euclid(q, at) <= reach && los(s, at.x, at.y, q.x, q.y)) || struck.some((m) => m.x === q.x && m.y === q.y)))) {
      s.loot.splice(s.loot.indexOf(l), 1);
      if (sees(s, l.x, l.y)) ev.push({ t: 'warn', msg: `The ${sp.name} ${sp.school === 'fire' ? 'burns' : 'shatters'} a ${lootName(l).toLowerCase()} on the floor.` });
    }
  }
  // The share of a hit armour takes on a depth: A / (A + k), with k grown
  // by depth at the rate gear grows (see balance.js armour).
  const armourK = (depth = 1) => B.armour.k * (1 + B.items.grow * (Math.max(1, depth) - 1));
  const armourCut = (A, depth = 1) => A / (A + armourK(depth));
  // A monster's hit after armour: the share first, then the flat. `share`:
  // how much of the armour's cut the hit meets (storm's, half: balance.js
  // elements.bare).
  // H.rust: what the rust mites have eaten of it.
  const pastArmour = (H, dmg, depth, share) => Math.round(dmg * (1 - armourCut(kit(H).armour, depth) * share * (1 - (H.rust || 0))));
  const afterArmour = (H, dmg, depth = 1, share = 1) => Math.max(B.armour.minHit, pastArmour(H, dmg, depth, share) - kit(H).flat);
  // What the flat part (the buckler's block) took of that hit, for the log:
  // less than its number when little got past the armour.
  const blockTook = (H, dmg, depth = 1, share = 1) => Math.max(0, pastArmour(H, dmg, depth, share) - afterArmour(H, dmg, depth, share));
  // A spell's mana cost as cast, heavy armour included.
  // An epic's thrift takes its share off the spell's own cost first.
  // Fire Heart (fire II): its buff, if running.
  const heartOf = (H) => (H && H.buffs && H.buffs.heart) || null;
  // What a school's spells cost less: gear's Thrift and a spellbook's share,
  // under Thrift's own cap together, and Fire Heart's cut for fire on top,
  // the lot never past 90%.
  const gearThrift = (H, school) => { const K = kit(H); return Math.min(I.signatures.thrift.cap, (K[school + 'Thrift'] || 0) + (K.saveAll || 0)); };
  const thriftOf = (H, school) => Math.min(0.9, gearThrift(H, school) + (school === 'fire' && heartOf(H) ? heartOf(H).save : 0));
  // How much more a school's spells do now: Fire Heart, for fire. The
  // burn a hit sets is a share of the hit, so it is heated too.
  const heatOf = (H, school) => 1 + (school === 'fire' && heartOf(H) ? heartOf(H).hot : 0);
  // The burn a monster has still to take, all its burns together.
  const burnLeft = (m) => (m.burns || []).reduce((t, b) => t + b.per * b.left, 0);
  // A shrine's Focus takes its share off the whole of it.
  const costOf = (mastery, H, k) => { const K = kit(H), f = boonOf(H, 'focus'); return +((spell(mastery, k).cost * (1 - thriftOf(H, B.spells[k].school)) + K.spellCost) * (f ? 1 - f.save : 1)).toFixed(1); };
  // A spell worn, not known (Shadowstep's Shadow Leap): `lent` while it is
  // on, `freeCast` while it is ready, at no mana; to one who has the skill
  // anyway, the next leap free and the rest at its price. H.cool: turns left
  // until each is ready again, kept on the hero, so taking the piece off and
  // on does not wind it.
  const LENT = { leap: 'freeLeap' };
  const lent = (H, k) => !!LENT[k] && worn(H, LENT[k]) > 0;
  const freeCast = (H, k) => lent(H, k) && !(H.cool && H.cool[k] > 0);
  // Tier 3: a Disintegrate already drawn in was paid for then.
  const charged = (H, k) => k === 'disint' && !!(H.buffs && H.buffs.charge);
  // Quicken: the Storm attacks it counts (H.quick, those since the last free
  // one), how many more until one is free, and whether this one is. Only a
  // hero who has it, as with Phoenix Heart (`rises`).
  const hasQuick = (H) => !!H.spells && H.spells.includes('quicken');
  const quickens = (H, k) => hasQuick(H) && B.spells[k].school === 'storm' && B.spells[k].kind === 'attack';
  const quickIn = (H) => Math.max(0, B.spells.quicken.every - 1 - (H.quick || 0));
  const instant = (H, k) => quickens(H, k) && quickIn(H) === 0;
  const castCost = (s, k) => freeCast(s.hero, k) || charged(s.hero, k) || instant(s.hero, k) ? 0 : costOf(s.mastery, s.hero, k);
  // A shop entry's name and list price: gear is a plain base.
  const shopName = (key) => B.shop[key].kind === 'gear' ? I.bases[key].name : B.shop[key].name;
  const shopPrice = (key) => B.shop[key].kind === 'gear' ? I.bases[key].price : B.shop[key].price;
  // A shop price (gear's included). Was cut by Charisma until 2026-12-17.
  const priceOf = (key) => shopPrice(key);
  // Buy one thing for this hero. Returns a log line, or why not. Gear goes
  // on at once; what it replaces goes to the bag, or is left if it is full.
  function buy(H, key) {
    const it = B.shop[key];
    if (!it || it.sold === false) return { ok: false, msg: 'No such thing.' };
    const p = priceOf(key, H), name = shopName(key);
    if (H.gold < p) return { ok: false, msg: `${name} costs ${p} gold; you have ${H.gold}.` };
    H.gold -= p;
    if (it.kind !== 'gear') { H.pack[key] = (H.pack[key] || 0) + 1; return { ok: true, msg: `Bought a ${name} for ${p} gold.` }; }
    const item = makeItem(() => 0.5, 1, key, 'normal');
    H.bag.push(item);
    equip(H, H.bag.length - 1);
    let left = '';
    if (H.bag.length > bagMax()) left = `; ${called(H.bag.pop())} is left behind (your bag is full)`;
    return { ok: true, msg: `Bought ${name} for ${p} gold and put it on${left}.` };
  }
  // Sell an item from the bag.
  function sell(H, i) {
    const it = H.bag[i];
    if (!it) return null;
    const p = sellPrice(it, H);
    H.bag.splice(i, 1); H.gold = (H.gold || 0) + p;
    return `Sold ${called(it)} for ${p} gold.`;
  }
  // ---- what death keeps (test 13) ----
  const RANK = { normal: 0, magic: 1, rare: 2, epic: 3, artifact: 4 };
  const carried = (H) => [...Object.values(H.gear || {}), ...(H.bag || [])].filter(Boolean);
  // The heirlooms a hero carries: back to the chest when the life ends.
  const heirlooms = (H) => carried(H).filter((it) => it.heir);
  // The fallen's pack: the best rare-or-better item that is not an
  // heirloom, and half the gold. Null when there is nothing to leave.
  function packOf(H, owner, killer, depth) {
    const P = I.pack, pool = carried(H).filter((it) => !it.heir && RANK[it.rarity] >= RANK[P.min]);
    pool.sort((a, b) => RANK[b.rarity] - RANK[a.rarity] || b.depth - a.depth || valueOf(b) - valueOf(a));
    const gold = Math.floor((H.gold || 0) * P.gold);
    if (!pool.length && !gold) return null;
    return { owner, depth, killer: killer || null, item: pool[0] || null, gold };
  }
  // The pack on its depth: in a room that is neither the hero's nor the
  // merchant's, with the killer's kind sleeping round it. Called on every
  // arrival at that depth, since a level is built fresh each visit.
  function placePack(s, pk) {
    const H = s.hero, r = s.rand, here = s.roomOf[H.y * s.w + H.x];
    const ids = s.rooms.map((_, i) => i).filter((i) => i !== here && !(s.merchant && s.merchant.room === i) && !s.rooms[i].den && !s.rooms[i].vault && !s.rooms[i].shut);
    const room = s.rooms[ids.length ? ids[Math.floor(r() * ids.length)] : 0];
    const taken = (x, y) => wall(s, x, y) || monAt(s, x, y) || (x === H.x && y === H.y) || (s.merchant && s.merchant.x === x && s.merchant.y === y)
      || (s.captive && s.captive.x === x && s.captive.y === y)
      || [s.stairs.up, s.stairs.down, s.portal, s.waystone, s.shrine && [s.shrine.x, s.shrine.y]].some((st) => st && st[0] === x && st[1] === y);
    const spot = () => [room.x + Math.floor(r() * room.w), room.y + Math.floor(r() * room.h)];
    let at = spot();
    for (let t = 0; t < 300 && taken(at[0], at[1]); t++) at = spot();
    (s.loot = s.loot || []).push({ x: at[0], y: at[1], pack: { owner: pk.owner, item: pk.item, gold: pk.gold } });
    // The guard: the kind that killed the owner, else the depth's commonest.
    const k = B.monsters[pk.killer] && !B.monsters[pk.killer].boss ? pk.killer : Object.entries(weightsAt(s.dungeon, s.depth)).sort((a, b) => b[1] - a[1])[0][0];
    const T = B.monsters[k], size = T.pack ? ri(r, T.pack[0], T.pack[1]) : 1;
    for (let placed = 0, t = 0; placed < size && t < 60; t++) {
      const x = at[0] + ri(r, -2, 2), y = at[1] + ri(r, -2, 2);
      if (wall(s, x, y) || taken(x, y) || (x === at[0] && y === at[1]) || euclid({ x, y }, H) < 3) continue;
      const m = mon(k, x, y, s.depth, s.dungeon);
      m.hp = m.max = Math.round(m.hp * I.pack.hp); m.xp = Math.round(m.xp * I.pack.xp); m.guard = pk.owner;
      s.mons.push(m); placed++;
    }
    return at;
  }
  // The price of the next heirloom place, after `bought` of them.
  // null once every listed place is bought: the list is the cap.
  // smith: the Blacksmith is freed, and his five places follow the first.
  // mines, lower: the Upper and Lower Mines cleared, five more after each.
  const heirPrice = (bought, smith = false, mines = false, lower = false) => [...I.heirloom.prices, ...(smith ? I.heirloom.smith : []), ...(smith && mines ? I.heirloom.mines : []), ...(smith && mines && lower ? I.heirloom.lower : [])][bought] ?? null;

  // ---- attributes ----
  // What a set of attributes makes of the hero: maxima, regen, staff
  // damage, the spell multiplier, the dodge chance.
  // Dodge from Dexterity, speed from Haste (2026-12-17): max x R / (R + k)
  // of a rating R, rising with deeper gear and flattening (balance.js
  // stats.curves).
  const curve = (c, r) => { const C = B.stats.curves[c]; return r > 0 ? C.max * r / (r + C.k) : 0; };
  function derived(st = {}) {
    const P = B.stats.per, sum = (a) => B.stats.order.reduce((t, k) => t + (P[k][a] || 0) * (st[k] || 0), 0);
    return {
      hp: B.hero.hp + sum('hp'), mp: B.hero.mp + sum('mp'),
      hpRegen: B.hero.hpRegen + sum('hpRegen'), mpRegen: B.hero.mpRegen + sum('mpRegen'),
      meleeX: sum('meleeX'), melee: Math.round(B.hero.melee * (1 + sum('meleeX'))), spellX: 1 + sum('spellX'), dodge: Math.min(B.stats.dodgeCap, curve('dodge', sum('dodge'))),
      // Speed comes from Haste on gear (heroD); bare attributes give none.
      speed: 1,
    };
  }
  const freshStats = () => Object.fromEntries(B.stats.order.map((k) => [k, 0]));
  const placed = (st) => B.stats.order.reduce((t, k) => t + (st[k] || 0), 0);
  // The price of the next bought point, after `bought` of them.
  const statPrice = (bought) => Math.round(B.stats.buy.first * Math.pow(B.stats.buy.x, bought));
  // A hero at full health and mana for these attributes.
  function freshHero(stats = freshStats()) {
    const D = derived(stats);
    return { x: 0, y: 0, hp: D.hp, mp: D.mp, stats: { ...stats }, gold: 0, gear: {}, pack: {}, bag: [] };
  }
  const freshRun = () => ({ xp: 0, kills: 0, deepest: 1, turns: 0 });
  const litChance = (depth) => Math.max(B.sight.litMin, B.sight.lit - B.sight.litFall * (depth - 1));

  // ---- floor styles (balance.js layouts; Tom, 2026-12-23) ----
  // Each makes { walls, roomOf, rooms } or null if this try does not fit.
  // `rooms` is what everything below places things in, and mid(room) is
  // always floor with nothing solid beside it in a cave.
  const mid = (o) => [Math.floor(o.x + o.w / 2), Math.floor(o.y + o.h / 2)];
  // The web: rooms at random without touching, each joined to its nearest
  // (a shortest tree), and a few loops between near ones. It was a chain in
  // order from left to right, arriving in the leftmost: on 300 floors of
  // 300 the stairs down were to the right, and a third of the rooms lay on
  // the one road there (Tom: "it may be too predictable").
  function webFloor(r, L, lit) {
    const { w, h } = L, walls = new Uint8Array(w * h).fill(1), roomOf = new Int16Array(w * h).fill(-1), rooms = [];
    const want = ri(r, L.rooms[0], L.rooms[1]), doors = [];
    // A room of a set size, for a den or the Keymaster: placed first, while
    // there is space for it, and furnished once the hallways are dug.
    if (L.piece) { const [rw, rh] = PIECES[L.piece]; rooms.push({ x: ri(r, 2, w - rw - 3), y: ri(r, 2, h - rh - 3), w: rw, h: rh, lit: true, [L.piece === 'vault' || L.piece === 'throne' ? L.piece : 'den']: true }); }
    for (let a = 0; a < Math.max(300, 40 * want) && rooms.length < want; a++) {
      const rw = ri(r, L.roomW[0], L.roomW[1]), rh = ri(r, L.roomH[0], L.roomH[1]);
      const x = ri(r, 1, w - rw - 1), y = ri(r, 1, h - rh - 1);
      if (rooms.some((o) => x < o.x + o.w + 2 && o.x < x + rw + 2 && y < o.y + o.h + 2 && o.y < y + rh + 2)) continue;
      rooms.push({ x, y, w: rw, h: rh, lit: L.every ? true : r() < lit });
    }
    if (rooms.length < L.rooms[0]) return null;
    rooms.forEach((o, i) => {
      for (let y = o.y - 1; y <= o.y + o.h; y++) for (let x = o.x - 1; x <= o.x + o.w; x++) if (roomOf[y * w + x] < 0) roomOf[y * w + x] = i;
      for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) walls[y * w + x] = 0;
    });
    const dig = (a, b) => {
      let [x, y] = mid(a); const [tx, ty] = mid(b), hFirst = r() < 0.5;
      const go = (axis) => {
        if (axis === 'x') while (x !== tx) { x += Math.sign(tx - x); walls[y * w + x] = 0; }
        else while (y !== ty) { y += Math.sign(ty - y); walls[y * w + x] = 0; }
      };
      go(hFirst ? 'x' : 'y'); go(hFirst ? 'y' : 'x');
    };
    const pairs = [];
    rooms.forEach((a, i) => { for (let j = i + 1; j < rooms.length; j++) { const p = mid(a), q = mid(rooms[j]); pairs.push([Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]), i, j]); } });
    pairs.sort((a, b) => a[0] - b[0]);
    // Nearest pairs first, each joined only if it is not already reachable.
    const group = rooms.map((_, i) => i), spare = [];
    for (const [, i, j] of pairs) {
      if (group[i] === group[j]) { spare.push([i, j]); continue; }
      const from = group[j], to = group[i];
      group.forEach((g, k) => { if (g === from) group[k] = to; });
      dig(rooms[i], rooms[j]);
    }
    const near = spare.slice(0, rooms.length);
    for (let k = Math.max(1, Math.round(rooms.length * B.layouts.web.loops)); k > 0 && near.length; k--) { const [i, j] = near.splice(ri(r, 0, near.length - 1), 1)[0]; dig(rooms[i], rooms[j]); }
    if (L.piece) furnish(r, L.piece, { w, h, walls, roomOf, rooms, doors });
    if (L.every) for (const o of rooms) if (!o.throne) pillars(w, walls, o);
    return { walls, roomOf, rooms, doors };
  }
  // Pillars (the Throne), one tile each, every so many across and down.
  // Counted from the middle, which they stand clear of on all sides, and
  // never against a wall, so none can shut a hallway or cut a room.
  function pillars(w, walls, o) {
    const [ax, ay] = B.layouts.halls.every, [mx, my] = mid(o);
    for (let y = o.y + 1; y < o.y + o.h - 1; y++) for (let x = o.x + 1; x < o.x + o.w - 1; x++) if ((x - mx + 2 + 10 * ax) % ax === 0 && (y - my + 2 + 10 * ay) % ay === 0) walls[y * w + x] = 1;
  }
  // Pillared halls (the Throne): the web, with a few great rooms for many.
  const hallFloor = (r, L, lit) => webFloor(r, { ...L, ...B.layouts.halls }, lit);
  // The set pieces, inside sizes: a den's room (13 x 9, a walk one tile wide
  // round a chamber), the checkerboard's, and the Keymaster's (19 x 13, a
  // cell of 5 x 3 in each corner). A hallway aims at a room's middle row or
  // column, and these are laid over whatever was dug through them: a floor
  // cut in two by that is thrown away and made again (newLevel).
  // throne: Maelstrom's, all pillars (Tom: "a special room in the dungeon
  // with pillars as well, to break line of sight").
  const PIECES = { den: [13, 9], checker: [13, 9], vault: [19, 13], throne: [23, 15] };
  function furnish(r, kind, g) {
    const { w, walls, roomOf, rooms, doors } = g, o = rooms[0], at = (x, y) => y * w + x;
    if (kind === 'throne') { pillars(w, walls, o); return; }
    // A room of its own inside: walls round it, and its doors, shut.
    const box = (b, ds) => {
      const n = rooms.push({ ...b, lit: true, shut: true }) - 1;
      for (let y = b.y - 1; y <= b.y + b.h; y++) for (let x = b.x - 1; x <= b.x + b.w; x++) {
        const inn = x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;
        walls[at(x, y)] = inn ? 0 : 1; if (inn) roomOf[at(x, y)] = n;
      }
      for (const [x, y] of ds) { walls[at(x, y)] = 2; doors.push({ x, y, room: n }); }
    };
    if (kind === 'checker') { for (let y = 0; y < 7; y++) for (let x = 0; x < 11; x++) if ((x + y) % 2) walls[at(o.x + 1 + x, o.y + 1 + y)] = 1; }
    else if (kind === 'den') {
      const b = { x: o.x + 2, y: o.y + 2, w: 9, h: 5, den: true };
      box(b, r() < 0.5 ? [[b.x - 1, b.y + ri(r, 1, 3)], [b.x + 9, b.y + ri(r, 1, 3)]] : [[b.x + ri(r, 2, 6), b.y - 1], [b.x + ri(r, 2, 6), b.y + 5]]);
    } else for (const [x, y] of [[0, 0], [14, 0], [0, 10], [14, 10]]) {
      // Its door at the outer end, as far from the middle as it can be.
      box({ x: o.x + x, y: o.y + y, w: 5, h: 3, vault: true, cell: true }, [[o.x + x + (x ? 3 : 1), o.y + (y ? 9 : 3)]]);
    }
  }
  // Cell blocks (the Prison): three long halls, cells above and below each,
  // joined by passages. You arrive where a passage meets a hall. The halls
  // are lit (`lamps`), as a village's ground is by day; a cell is as dark as
  // any room of its depth. `rooms` are the cells; `halls` hold only monsters.
  function cellFloor(r, L, lit) {
    const V = B.layouts.cells, { w, h } = L, at = (x, y) => y * w + x;
    const walls = new Uint8Array(w * h).fill(1), roomOf = new Int16Array(w * h).fill(-1), rooms = [], halls = [], doors = [];
    const pass = [ri(r, 3, 12), ri(r, 32, w - 34), ri(r, w - 15, w - 5)], gate = (x) => x >= pass[0] && x <= pass[2] + 1;
    for (let u = 0; u < 3; u++) {
      const y0 = 2 + u * 18;
      halls.push({ x: pass[0], y: y0 + 6, w: pass[2] + 2 - pass[0], h: 3 });
      for (const top of [true, false]) {
        const y = top ? y0 : y0 + 10, door = top ? y0 + 5 : y0 + 9;
        let last = null;
        for (let x = 2; ;) {
          const cw = ri(r, ...V.wide);
          if (x + cw > w - 2) break;
          // A passage to the next hall goes between two cells.
          const hit = pass.find((p) => x <= p + 2 && x + cw >= p && (top ? u > 0 : u < 2));
          if (hit != null) { x = hit + 3; last = null; continue; }
          if (!gate(x + Math.floor(cw / 2)) || r() < V.sealed) { x += cw + 1; last = null; continue; }
          const o = { x, y, w: cw, h: 5, lit: r() < lit }, n = rooms.push(o) - 1, ds = [];
          for (let j = y; j < y + 5; j++) for (let i = x; i < x + cw; i++) { walls[at(i, j)] = 0; roomOf[at(i, j)] = n; }
          for (let i = x; i < x + cw; i++) if (gate(i)) ds.push(i);
          const dx = ds[ri(r, 0, ds.length - 1)];
          walls[at(dx, door)] = 0; doors.push({ x: dx, y: door, room: n });
          if (last && r() < V.knocked) { walls[at(x - 1, y + ri(r, 1, 3))] = 0; last.knocked = o.knocked = true; }
          last = o; x += cw + 1;
        }
      }
    }
    for (const q of halls) for (let y = q.y; y < q.y + 3; y++) for (let x = q.x; x < q.x + q.w; x++) walls[at(x, y)] = 0;
    for (const p of pass) for (let y = halls[0].y; y < halls[2].y + 3; y++) for (const x of [p, p + 1]) walls[at(x, y)] = 0;
    const start = { x: pass[ri(r, 0, 2)], y: halls[ri(r, 0, 2)].y + 1, w: 1, h: 1 };
    // Whose doors are shut: never one with a hole in its wall.
    const pool = doors.filter((q) => !rooms[q.room].knocked);
    for (let n = ri(r, ...V.shut); n > 0 && pool.length; n--) { const [q] = pool.splice(ri(r, 0, pool.length - 1), 1); walls[at(q.x, q.y)] = 2; rooms[q.room].shut = true; }
    return { walls, roomOf, rooms, start, halls, doors: doors.filter((q) => rooms[q.room].shut), lamps: true };
  }
  // A cave: grown, not dug (each tile takes after its neighbours, a few
  // times over), so no rooms and no doors. Its `rooms` are chambers: spots
  // with open floor on all sides, spread out, each with the box round it
  // to place things in, and owning the ground nearest to it on foot. Never
  // lit, at any depth (Tom, 2026-12-23, seeing monsters far past his torch:
  // "I'm in the caves, though, and it should never be lit").
  function caveFloor(r, L) {
    const C = B.layouts.caves, { w, h } = L, at = (x, y) => y * w + x;
    let walls = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) walls[at(x, y)] = x < 1 || y < 1 || x >= w - 1 || y >= h - 1 || r() < C.rock ? 1 : 0;
    for (let p = 0; p < C.passes; p++) {
      const next = new Uint8Array(w * h).fill(1);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let n = walls[at(x, y)]; for (const [a, b] of N8) n += walls[at(x + a, y + b)]; next[at(x, y)] = n >= 5 ? 1 : 0; }
      walls = next;
    }
    // The biggest cavern is the floor; the rest is filled in.
    const g = { w, h, walls }, done = new Uint8Array(w * h);
    let best = [];
    for (let i = 0; i < w * h; i++) {
      if (walls[i] || done[i]) continue;
      const q = [i]; done[i] = 1;
      for (let k = 0; k < q.length; k++) for (const [a, b] of N8) { const x = q[k] % w + a, y = Math.floor(q[k] / w) + b; if (!wall(g, x, y) && !done[at(x, y)]) { done[at(x, y)] = 1; q.push(at(x, y)); } }
      if (q.length > best.length) best = q;
    }
    if (best.length < C.least * w * h) return null;
    walls.fill(1); for (const i of best) walls[i] = 0;
    const e = Math.floor(C.box / 2), rooms = [], spots = best.filter((i) => {
      const x = i % w, y = Math.floor(i / w);
      return x > e && y > e && x < w - 1 - e && y < h - 1 - e && N8.every(([a, b]) => !walls[at(x + a, y + b)]);
    });
    const want = ri(r, L.rooms[0], L.rooms[1]);
    while (spots.length && rooms.length < want) {
      const i = spots.splice(Math.floor(r() * spots.length), 1)[0], x = i % w, y = Math.floor(i / w);
      if (rooms.some((o) => cheb({ x: o.x + e, y: o.y + e }, { x, y }) < C.box)) continue;
      rooms.push({ x: x - e, y: y - e, w: C.box, h: C.box, lit: false });
    }
    if (rooms.length < L.rooms[0]) return null;
    const roomOf = new Int16Array(w * h).fill(-1), q = rooms.map((o) => at(...mid(o)));
    q.forEach((i, n) => { roomOf[i] = n; });
    for (let k = 0; k < q.length; k++) for (const [a, b] of N8) {
      const x = q[k] % w + a, y = Math.floor(q[k] / w) + b, i = at(x, y);
      if (roomOf[i] >= 0) continue;
      roomOf[i] = roomOf[q[k]];
      if (!walls[i]) q.push(i);
    }
    return { walls, roomOf, rooms };
  }
  // A village (Tom: "an inverted dungeon ... a few rooms, but the entire
  // dungeon is "open-field" with a rock border ... small villages of
  // monsters?"): open ground, a few walled halls standing on it, square or
  // round, and camps between them. All of it in the light: the field is
  // `day` (roomOf -1), and each hall has its fire, so a look through the
  // door says who is home. `rooms` are the halls; `camps` hold only
  // monsters. You arrive by the border, on any side.
  function villageFloor(r, L, round) {
    const V = B.layouts.villages, { w, h } = L, at = (x, y) => y * w + x;
    const walls = new Uint8Array(w * h), roomOf = new Int16Array(w * h).fill(-1), rooms = [], trees = [];
    // The border: a wandering line of rock.
    const edge = (len) => { const e = []; let v = 3; for (let i = 0; i < len; i++) { if (r() < 0.45) v = Math.max(2, Math.min(6, v + (r() < 0.5 ? -1 : 1))); e.push(v); } return e; };
    const [t, b, l, g] = [edge(w), edge(w), edge(h), edge(h)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y < t[x] || y >= h - b[x] || x < l[y] || x >= w - g[y]) walls[at(x, y)] = 1;
    // A hall's own tiles: its rectangle, or the ellipse in it.
    const holds = (o, x, y) => x >= o.x && y >= o.y && x < o.x + o.w && y < o.y + o.h
      && (!round || ((x + .5 - o.x - o.w / 2) / (o.w / 2)) ** 2 + ((y + .5 - o.y - o.h / 2) / (o.h / 2)) ** 2 <= 1);
    const want = ri(r, ...V.halls), A = V.apart + 2;
    for (let a = 0; a < 600 && rooms.length < want; a++) {
      const rh = round ? ri(r, ...V.round) : ri(r, ...V.hallH), rw = round ? rh + ri(r, 0, 4) : ri(r, ...V.hallW), x = ri(r, 10, w - rw - 10), y = ri(r, 9, h - rh - 9);
      if (rooms.some((o) => x < o.x + o.w + A && o.x < x + rw + A && y < o.y + o.h + A && o.y < y + rh + A)) continue;
      rooms.push({ x, y, w: rw, h: rh, lit: true });
    }
    if (rooms.length < V.halls[0]) return null;
    rooms.forEach((o, n) => {
      for (let y = o.y - 1; y <= o.y + o.h; y++) for (let x = o.x - 1; x <= o.x + o.w; x++) {
        if (holds(o, x, y)) { walls[at(x, y)] = 0; roomOf[at(x, y)] = n; }
        else if (N8.some(([p, q]) => holds(o, x + p, y + q))) walls[at(x, y)] = 1;
      }
      // Its doors, on different sides: from the middle straight out.
      const sides = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      for (let k = o.w * o.h > 80 ? 2 : ri(r, ...V.doors); k > 0; k--) {
        const [p, q] = sides.splice(ri(r, 0, sides.length - 1), 1)[0], off = ri(r, -1, 1);
        let [x, y] = mid(o);
        if (p) y += off; else x += off;
        while (holds(o, x, y)) { x += p; y += q; }
        while (walls[at(x, y)] && x >= o.x - 1 && y >= o.y - 1 && x <= o.x + o.w && y <= o.y + o.h) { walls[at(x, y)] = 0; x += p; y += q; }
      }
    });
    // Boulders and stands of trees, two tiles clear of every hall, so no
    // door is ever blocked. A tree is rock to every rule (feet, sight,
    // shots): `trees` is only how it is drawn.
    const by = (x, y, n) => rooms.some((o) => x >= o.x - 1 - n && x <= o.x + o.w + n && y >= o.y - 1 - n && y <= o.y + o.h + n);
    for (let k = ri(r, ...V.rocks); k > 0; k--) {
      const tree = r() < V.trees; let x = ri(r, 5, w - 6), y = ri(r, 5, h - 6);
      for (let i = tree ? ri(r, 3, 11) : ri(r, 1, 5); i > 0; i--) {
        if (x > 1 && y > 1 && x < w - 2 && y < h - 2 && !walls[at(x, y)] && !by(x, y, 2)) { walls[at(x, y)] = 1; if (tree) trees.push(at(x, y)); }
        const step = tree ? ri(r, 1, 2) : 1;
        if (r() < 0.5) x += r() < 0.5 ? step : -step; else y += r() < 0.5 ? step : -step;
      }
    }
    const open = (x, y) => !walls[at(x, y)] && !by(x, y, 0);
    let start = null;
    for (let i = 0; i < 4000 && !start; i++) { const x = ri(r, 2, w - 3), y = ri(r, 2, h - 3); if (open(x, y) && !by(x, y, 6) && (x < 12 || y < 10 || x > w - 13 || y > h - 11)) start = { x, y, w: 1, h: 1 }; }
    if (!start) return null;
    const d = dist({ w, h, walls }, start.x, start.y);
    if (rooms.some((o) => !isFinite(d[at(...mid(o))]))) return null;
    for (let i = 0; i < d.length; i++) if (!isFinite(d[i])) walls[i] = 1;
    const camps = [], camp = V.camps;
    for (let i = 0; i < 2000 && camps.length < camp; i++) {
      const x = ri(r, 6, w - 7), y = ri(r, 6, h - 7);
      if (open(x, y) && euclid({ x, y }, start) >= V.berth + 3 && !camps.some((o) => cheb({ x: o.x + 2, y: o.y + 2 }, { x, y }) < 8)) camps.push({ x: x - 2, y: y - 2, w: 5, h: 5, camp: true });
    }
    return { walls, roomOf, rooms, start, camps, trees, day: true };
  }
  const FLOORS = { web: webFloor, halls: hallFloor, caves: caveFloor, cells: cellFloor, villages: (r, L) => villageFloor(r, L, false), round: (r, L) => villageFloor(r, L, true) };
  // The style of a floor: drawn by the dungeon's weights, a web where it
  // names none. A boss's floor is a web: every boss was tuned in a room.
  function styleOf(r, dg, depth) {
    const wt = Object.entries(dg.layouts || { web: 1 });
    if (wt.length === 1 || (dg.boss && depth >= dg.bottom)) return 'web';
    let t = r() * wt.reduce((x, [, v]) => x + v, 0);
    for (const [k, v] of wt) if ((t -= v) < 0) return k;
    return 'web';
  }

  // ---- shrines (balance.js shrine; Tom, 2026-12-23) ----
  // A boon you carry: hero.boons[key] is the floors it has left, this one
  // included. Null without it.
  const boonOf = (H, k) => (H && H.boons && H.boons[k] > 0 ? B.shrine.boons[k] : null);
  // What you take after Stoneskin.
  const skin = (H, n) => { const b = boonOf(H, 'stone'); return b && n > 0 ? Math.max(1, Math.round(n * (1 - b.cut))) : n; };
  // One floor less on every boon, as you leave a floor; what it says.
  function fadeBoons(H) {
    const ev = [];
    if (H.wards) { delete H.wards; ev.push({ t: 'muted', msg: 'What the alchemist brewed wears off.' }); }
    for (const k of Object.keys(H.boons || {})) if (--H.boons[k] <= 0) { delete H.boons[k]; ev.push({ t: 'muted', msg: `The shrine's ${B.shrine.boons[k].name} leaves you.` }); }
    return ev;
  }
  // The level as walking it would draw it (a Scroll of Mapping, Sight).
  // Floor, and the walls that face floor; not seen.fill(1), which marked
  // the solid rock between rooms too and drew it all as remembered wall,
  // leaving the rooms as black holes in grey (Tom, first play).
  function mapAll(s) {
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (!wall(s, x, y) || N8.some(([a, b]) => !wall(s, x + a, y + b))) s.seen[y * s.w + x] = 1;
  }

  // A level in one of the styles above. The hero arrives on the up stairs,
  // in any room (or, coming up from below, on the down stairs); the down
  // stairs are in any room most of the way (layouts.far) to the farthest.
  //   hero, run: carried from the level before (health, mana, experience).
  //   arrive: 'up' (came down) or 'down' (came up).
  //   opts (test 14): dungeon, its id (the Trial by default); captive, the
  //     Trial's bottom has the captive merchant, not a bare portal (until he
  //     is freed: then he is in town); town, a town exists, so the top
  //     level's up stairs lead to it; layout, a style by name (the tests).
  function newLevel(seed, depth, mastery, hero = freshHero(), run = freshRun(), arrive = 'up', opts = {}) {
    const id = B.dungeons[opts.dungeon] ? opts.dungeon : 'trial', dg = DG(id), r = rng(seed), L = { ...B.level, ...(dg.level || {}) }, { w, h } = L;
    // Someone held in a den (the Prison's alchemist) makes their floor a web.
    const held = dg.dens && depth < dg.bottom && dg.captives && dg.captives[depth] && !(opts.rescued || {})[dg.captives[depth]];
    const layout = FLOORS[opts.layout] ? opts.layout : held ? 'web' : styleOf(r, dg, depth), cave = layout === 'caves', village = layout === 'villages' || layout === 'round', V = B.layouts.villages;
    const block = layout === 'cells', K = B.layouts.cells;
    if (dg.boss && dg.boss.room && depth >= dg.bottom) L.piece = dg.boss.room;
    if (dg.dens && layout === 'web') L.piece = depth >= dg.bottom ? 'vault' : opts.piece || (held || r() >= B.den.checker ? 'den' : 'checker');
    // The rooms anything may be put in: not a den, nor the Keymaster's cells.
    const plain = (o) => !o.den && !(o.vault && o.cell);
    for (let tries = 0; tries < 200; tries++) {
      const made = FLOORS[layout](r, L, litChance(depth));
      if (!made) continue;
      const { walls, roomOf, rooms } = made, camps = made.camps || [];
      const s = {
        w, h, walls, roomOf, rooms, layout, depth, dungeon: id, mastery, hero, run, mons: [], turn: 0, over: null, go: null,
        stairs: { up: null, down: null }, seen: new Uint8Array(w * h), vis: new Uint8Array(w * h), rand: rng(seed ^ 0x9e3779b9),
      };
      if (village) { s.day = true; s.trees = made.trees; }
      if (made.lamps) s.lamps = true;
      if (made.doors && made.doors.length) s.doors = made.doors;
      // Arrival: any room, or a village's border. The way down: any of those
      // most of the way to the farthest, so the farthest corner is a guess
      // and not an answer. A village's is in a hall, always, or a floor
      // could be crossed without a door opened.
      // In the Prison, never a den, and never a shut cell.
      const open = rooms.filter((o) => plain(o) && !o.shut && !o.vault && !o.throne), start = made.start || open[ri(r, 0, open.length - 1)], sm = mid(start), d = dist(s, sm[0], sm[1]), walk = (o) => d[mid(o)[1] * w + mid(o)[0]];
      const away = rooms.filter((o) => o !== start), top = Math.max(...away.map(walk));
      if (!isFinite(top)) continue;
      const fars = away.filter((o) => plain(o) && !o.shut && walk(o) >= (village ? V.far : B.layouts.far) * top), far = L.piece === 'vault' || L.piece === 'throne' ? rooms[0] : fars[ri(r, 0, fars.length - 1)];
      if (!far) continue;
      // A floor tile of a room (a chamber's box has rock in it; a round
      // hall's corners are outside, and a camp is never in one).
      const own = (o, i) => !walls[i] && (!village || roomOf[i] === rooms.indexOf(o));
      const inside = (o) => { for (;;) { const x = ri(r, o.x, o.x + o.w - 1), y = ri(r, o.y, o.y + o.h - 1); if (own(o, y * w + x)) return [x, y]; } };
      // The bottom level: where the stairs down would be, a portal to town;
      // or the captive merchant, who opens it when you reach him; or
      // nothing, with the boss in that room, whose death opens it.
      const bottom = depth >= dg.bottom, bossRoom = bottom && dg.boss ? far : null;
      if (!bottom) s.stairs.down = inside(far);
      else if (bossRoom) s.bossAt = far.vault || far.throne ? mid(far) : inside(far);
      else if (dg.end === 'captive' && opts.captive) { const [cx_, cy_] = inside(far); s.captive = { x: cx_, y: cy_, who: 'merchant' }; }
      else s.portal = inside(far);
      // Up stairs: back a level; on the top level, to town once there is one.
      if (depth > dg.top || opts.town) s.stairs.up = sm;
      // The merchant: a room of his own, neither the arrival room nor the
      // stairs room, so he is a stop on the way and not the way itself.
      const sideRooms = rooms.filter((o) => o !== start && o !== far && plain(o) && !o.shut && isFinite(d[mid(o)[1] * w + mid(o)[0]]));
      if (dg.merchant.includes(depth) && sideRooms.length) {
        // A corner: corridors run through rooms' middles, never their corners.
        const room = sideRooms[ri(r, 0, sideRooms.length - 1)], mx = room.x, my = room.y;
        s.merchant = { x: mx, y: my, room: rooms.indexOf(room) };
      }
      // A waystone (test 14): in a side room, not the merchant's. Touched,
      // the line keeps this depth as an entry; on it, Enter goes to town.
      if (dg.waypoints.includes(depth)) {
        const wr = sideRooms.filter((o) => !(s.merchant && rooms.indexOf(o) === s.merchant.room));
        const room = wr.length ? wr[ri(r, 0, wr.length - 1)] : start;
        s.waystone = [Math.floor(room.x + room.w / 2), Math.floor(room.y + room.h / 2)];
        if (room === start && s.waystone[0] === sm[0] && s.waystone[1] === sm[1]) s.waystone[0] = room.x;
      }
      // A captive (Tom, 2026-12-16: the Blacksmith on the Warrens' depth 25): a
      // corner of a side room, not the merchant's or the waystone's, until
      // the line has reached them once.
      const who = dg.captives && dg.captives[depth];
      // In a den, the chamber's middle, among its company.
      if (who && held) { const [x, y] = mid(rooms.find((o) => o.den && o.shut)); s.captive = { x, y, who }; }
      else if (who && !(opts.rescued || {})[who]) {
        const inRoom = (o, p) => p && p[0] >= o.x && p[0] < o.x + o.w && p[1] >= o.y && p[1] < o.y + o.h;
        const cr = sideRooms.filter((o) => !(s.merchant && rooms.indexOf(o) === s.merchant.room) && !inRoom(o, s.waystone));
        const room = cr.length ? cr[ri(r, 0, cr.length - 1)] : sideRooms[0] || far;
        // In a cave, the chamber's middle: open on all sides, so whoever
        // stands there never plugs a passage.
        const [x, y] = cave || village ? mid(room) : [room.x + room.w - 1, room.y + room.h - 1];
        s.captive = { x, y, who };
      }
      // A shrine: a side room with nothing else in it, in a corner of its
      // own, so it is walked to and never run over. Its offer is drawn now
      // (two boons, none the hero carries), so it reads the same each time
      // you come back to it.
      if (dg.shrines !== false && r() < B.shrine.chance) {
        const has = (o, p) => p && p[0] >= o.x && p[0] < o.x + o.w && p[1] >= o.y && p[1] < o.y + o.h;
        const sr = sideRooms.filter((o) => !(s.merchant && rooms.indexOf(o) === s.merchant.room) && !has(o, s.waystone) && !has(o, s.captive && [s.captive.x, s.captive.y]));
        if (sr.length) {
          const room = sr[ri(r, 0, sr.length - 1)], [x, y] = cave || village ? mid(room) : [room.x + room.w - 1, room.y];
          const pool = Object.keys(B.shrine.boons).filter((k) => !boonOf(hero, k)), offer = [];
          while (offer.length < B.shrine.offers && pool.length) offer.push(pool.splice(ri(r, 0, pool.length - 1), 1)[0]);
          s.shrine = { x, y, offer };
        }
      }
      const here = arrive === 'down' ? (s.stairs.down || s.portal) : sm, hereRoom = arrive === 'down' ? far : start;
      hero.x = here[0]; hero.y = here[1];

      // Monsters: kinds by weight, never in the arrival room early on.
      const wt = Object.entries(weightsAt(id, depth));
      const pick = () => { let t = r() * wt.reduce((x, [, v]) => x + v, 0); for (const [k, v] of wt) if ((t -= v) < 0) return k; return wt[0][0]; };
      // The arrival room's share is of an unscaled level's count: on the
      // Warrens' x2.5, a 25% share put 2.5 times the monsters in the room
      // you arrive in, 15.5 on depth 22 and up to 34 (Tom, 2026-12-16:
      // "this is insane", going up and down for a quieter room).
      // None in a cave or a village: the ground kept clear there is wider
      // than where you arrive, so its share would be drawn and then lost (a
      // quarter of the Abyss's monsters, measured).
      const startChance = !cave && !village && !block && depth > B.spawn.safeUntil ? Math.min(B.spawn.startRoomMax, B.spawn.startRoom * (depth - B.spawn.safeUntil)) / L.monsters : 0;
      const n = Math.round((B.spawn.base + B.spawn.per * depth) * L.monsters);
      // No walls round where you arrive in a cave: more ground kept clear.
      const berth = cave ? B.layouts.caves.berth : village ? V.berth : block ? K.berth : 3;
      const clear = (x, y) => !monAt(s, x, y) && !(x === hero.x && y === hero.y) && euclid({ x, y }, hero) >= berth
        && !(s.shrine && s.shrine.x === x && s.shrine.y === y)
        && ![s.stairs.up, s.stairs.down, s.portal, s.waystone, s.bossAt].some((st) => st && st[0] === x && st[1] === y)
        && !(s.merchant && euclid({ x, y }, s.merchant) < 3) && !(s.captive && euclid({ x, y }, s.captive) < 2);
      // A pack (test 10) arrives whole in one room and uses packSlots of
      // the level's count, so a floor of jackals is not wall-to-wall. The
      // boss's room is left to the boss and his escort.
      // A village's go to a hall while it has places (V.perHall for the
      // biggest, by floor), or to a camp: V.outside of them, and whoever
      // finds every hall full. A camp holds one pack, or V.perCamp; they
      // fill in turn, so a quiet floor has few. One cry wakes nearly a
      // whole hall, and all of a camp.
      const big = Math.max(...rooms.map((o) => o.w * o.h)), inHall = new Map();
      const home = (size) => {
        const free = rooms.filter((o) => o !== hereRoom && (inHall.get(o) || 0) + size <= V.perHall * o.w * o.h / big);
        const camp = camps.find((o) => !inHall.get(o) || inHall.get(o) + size <= V.perCamp), out = camp && (!free.length || r() < V.outside);
        const o = out ? camp : free.length ? free[ri(r, 0, free.length - 1)]
          : rooms.filter((x) => x !== hereRoom).sort((a, b) => (inHall.get(a) || 0) / (a.w * a.h) - (inHall.get(b) || 0) / (b.w * b.h))[0];
        inHall.set(o, (inHall.get(o) || 0) + size);
        return o;
      };
      // A cell block's: some out in the halls, the rest in the shut cells
      // but `quiet` of them and in `held` of the open ones, perCell in each
      // at most. A lurker takes an open one that looks empty.
      const mix = (a) => { const q = a.slice(), out = []; while (q.length) out.push(q.splice(Math.floor(r() * q.length), 1)[0]); return out; };
      const some = block ? mix(rooms.filter((o) => o.shut)).slice(K.quiet).concat(mix(rooms.filter((o) => !o.shut && o !== hereRoom)).slice(0, K.held)) : [];
      const cell = (k, size) => {
        if (B.monsters[k].lurks) {
          // Out of empty ones, the emptiest that stands open.
          const e = rooms.filter((o) => !o.shut && o !== hereRoom && o !== far), least = Math.min(...e.map((o) => inHall.get(o) || 0));
          const free = e.filter((o) => !some.includes(o) && !inHall.get(o)), of = free.length ? free : e.filter((o) => (inHall.get(o) || 0) === least);
          if (of.length) { const o = of[ri(r, 0, of.length - 1)]; inHall.set(o, (inHall.get(o) || 0) + 1); return o; }
        }
        if (r() < K.hall) return made.halls[ri(r, 0, 2)];
        const free = some.filter((o) => (inHall.get(o) || 0) + size <= K.perCell);
        const o = free.length ? free[ri(r, 0, free.length - 1)] : some.slice().sort((a, b) => (inHall.get(a) || 0) - (inHall.get(b) || 0))[0];
        inHall.set(o, (inHall.get(o) || 0) + size);
        return o;
      };
      let inStart = 0;
      for (let used = 0; used < n;) {
        const k = pick(), T = B.monsters[k], size = T.pack ? ri(r, T.pack[0], T.pack[1]) : 1;
        used += T.pack ? B.spawn.packSlots : 1;
        const others = rooms.filter((o) => o !== hereRoom && o !== bossRoom && plain(o) && !(s.merchant && rooms.indexOf(o) === s.merchant.room));
        // The other room is drawn only when needed, as before the cap, so a
        // level that never meets the cap is the same level it was.
        const room = village ? home(size) : block ? cell(k, size) : r() < startChance && inStart + size <= B.spawn.startRoomCap ? hereRoom : others[ri(r, 0, others.length - 1)];
        if (room === hereRoom) inStart += size;
        for (let placed = 0, t = 0; placed < size && t < 30 * size; t++) {
          const [x, y] = inside(room);
          if (!clear(x, y)) continue;
          s.mons.push(mon(k, x, y, depth, id));
          placed++;
        }
        // Who leads that pack (the Throne): in the same room, and one of
        // the floor's count.
        const lead = dg.led && dg.led[k];
        if (lead) for (let t = 0; t < 30; t++) { const [x, y] = inside(room); if (clear(x, y)) { s.mons.push(mon(lead, x, y, depth, id)); used++; break; } }
      }
      // The boss (test 14), asleep where the portal will open, his escort
      // round him at the pack guards' strength.
      if (bossRoom) {
        const [bx, by] = s.bossAt, boss = mon(dg.boss.k, bx, by, depth);
        s.mons.push(boss);
        // Guards at the pack guards' strength; the Keymaster's are locked in
        // his cells, one lot in each.
        const guard = (k, x, y) => { const m = mon(k, x, y, depth, id); m.hp = m.max = Math.round(m.hp * I.pack.hp); m.xp = Math.round(m.xp * I.pack.xp); m.escort = true; s.mons.push(m); };
        if (dg.boss.cells) {
          const lots = mix(dg.boss.cells);
          rooms.filter((o) => o.vault && o.cell).forEach((o, i) => { for (const [k, c] of Object.entries(lots[i])) for (let q = 0, t = 0; q < c && t < 80; t++) { const [x, y] = inside(o); if (clear(x, y)) { guard(k, x, y); q++; } } });
        }
        // Maelstrom's: one adept of each element.
        for (const k of dg.boss.escorts || []) for (let t = 0; t < 80; t++) { const [x, y] = inside(bossRoom); if (clear(x, y)) { guard(k, x, y); break; } }
        const want = dg.boss.n ? ri(r, dg.boss.n[0], dg.boss.n[1]) : 0;
        for (let placed = 0, t = 0; placed < want && t < 80; t++) {
          const [x, y] = inside(bossRoom);
          if (!clear(x, y)) continue;
          guard(dg.boss.escort, x, y); placed++;
        }
      }
      // A den's company, asleep in its chamber or among the pillars, and
      // the prize in the middle. `den` keeps them out of the elites and the
      // floor's share of items: they are on top of both.
      const lair = rooms.find((o) => o.den && (o.shut || L.piece === 'checker'));
      if (lair) {
        const D = B.den, lots = D.companies.find(([to]) => depth <= to)[1];
        let t = r() * lots.reduce((x, [, v]) => x + v, 0);
        const who = L.piece === 'checker' ? D.pillars : (lots.find(([, v]) => (t -= v) < 0) || lots[0])[0], [px, py] = mid(lair);
        for (const [k, c] of Object.entries(who)) for (let q = 0, a = 0; q < c && a < 300; a++) {
          const [x, y] = inside(lair);
          if (!clear(x, y) || cheb({ x, y }, { x: px, y: py }) < 1) continue;
          if (L.piece === 'checker' && (x === lair.x || y === lair.y || x === lair.x + lair.w - 1 || y === lair.y + lair.h - 1)) continue;
          const m = mon(k, x, y, depth, id); m.den = true; s.mons.push(m); q++;
        }
        s.denAt = [px, py];
      }
      // The Throne's champions, each alone in a hall. Never where you
      // arrive or by the way down: one is a fight you may walk past. What it
      // stands for is taken from its own hall, the small ones first (their
      // adepts must not be left behind without them, nor they without an
      // adept), then from others; what is left over moves to another hall.
      if (dg.champions && layout === 'halls') {
        const C = dg.champions, small = dg.led || {}, adepts = Object.values(small), at = (o) => s.mons.filter((m) => !m.escort && !MT(m).boss && roomOf[m.y * w + m.x] === rooms.indexOf(o));
        const halls = mix(rooms.filter((o) => o !== hereRoom && o !== far && plain(o))).slice(0, C.n), rest = rooms.filter((o) => o !== hereRoom && !halls.includes(o) && plain(o));
        for (const o of rest.length ? halls : []) {
          const own = at(o).sort((a, b) => !!small[b.k] - !!small[a.k]), gone = [];
          let hp = 0;
          const take = (m) => { gone.push(m); hp += m.max; s.mons.splice(s.mons.indexOf(m), 1); };
          for (const m of own) s.mons.splice(s.mons.indexOf(m), 1);
          const [cx, cy] = mid(o), spot = clear(cx, cy) ? [cx, cy] : inside(o), c = mon(C.k, spot[0], spot[1], depth, id);
          s.mons.push(...own);
          for (const m of own) if (small[m.k] || hp < c.max) take(m);
          for (const m of mix(rest.flatMap(at))) if (hp < c.max && !small[m.k] && !adepts.includes(m.k)) take(m);
          for (const m of at(o)) for (let t = 0; t < 60; t++) { const [x, y] = inside(rest[ri(r, 0, rest.length - 1)]); if (clear(x, y)) { m.x = x; m.y = y; break; } }
          c.xp = gone.reduce((a, m) => a + m.xp, 0); c.gold = gone.reduce((a, m) => a + m.gold, 0); c.stands = gone.length;
          s.mons.push(c);
        }
      }
      // Gold lying about, in rooms other than the arrival room.
      // In a cell block, what lies about lies behind the shut doors.
      const lies = () => rooms.filter((o) => o !== hereRoom && plain(o) && (!block || o.shut));
      s.piles = [];
      const nPiles = ri(r, B.gold.piles[0], B.gold.piles[1]);
      for (let i = 0; i < nPiles; i++) {
        const others = lies(), [x, y] = inside(others[ri(r, 0, others.length - 1)]);
        if (s.piles.some((p) => p.x === x && p.y === y) || (s.merchant && s.merchant.x === x && s.merchant.y === y) || (s.captive && s.captive.x === x && s.captive.y === y)) continue;
        s.piles.push({ x, y, n: Math.max(1, Math.round(B.gold.pile * depth * (0.5 + r()))) });
      }
      // Loot (test 12): on half the levels, one item lying about.
      s.loot = [];
      if (r() < B.items.drop.floor) {
        const others = lies(), [x, y] = inside(others[ri(r, 0, others.length - 1)]);
        if (!(s.merchant && s.merchant.x === x && s.merchant.y === y) && !(s.captive && s.captive.x === x && s.captive.y === y)) s.loot.push({ x, y, item: makeItem(r, depth) });
      }
      // The stash: `stash` of the floor's itemsPerFloor lie behind shut
      // doors, one to a cell, and the kills share what is left of them.
      let stash = 0;
      if (block && dg.stash) for (const o of mix(lies()).slice(0, Math.floor(dg.stash + r()))) { const [x, y] = inside(o); s.loot.push({ x, y, item: makeItem(r, depth) }); stash++; }
      if (stash) s.stash = stash;
      if (s.denAt) {
        const [px, py] = s.denAt, side = s.captive && s.captive.x === px ? 1 : 0;
        s.loot.push({ x: px + side, y: py, item: makeItem(r, depth, null, 'rare') });
        s.piles.push({ x: px + side, y: py, n: Math.round(B.den.gold * depth * (0.75 + 0.5 * r())) });
        delete s.denAt;
      }
      // Items per floor (2026-12-17): the dungeon's itemsPerFloor shared
      // among this floor's monsters by weight (an ordinary kill `item`, a
      // big one its own `drop`), the boss outside it (his rare is his own).
      // s.itemShare scales each kill's chance; a level from an older save
      // has none and keeps the old per-kill chance (1).
      // Elites (2026-12-19): perLevel x the dungeon's density, chosen among
      // the ordinary monsters (never a boss or his escort). Chosen last,
      // so the rest of a level is the level it was before them.
      if (dg.elites !== false && B.elites) {
        const E = B.elites, pool = s.mons.filter((m) => !MT(m).boss && !m.escort && !m.den && !MT(m).prize), traits = Object.keys(E.traits);
        for (let ne = Math.floor(E.perLevel * L.monsters + r()); ne > 0 && pool.length; ne--) {
          const m = pool.splice(ri(r, 0, pool.length - 1), 1)[0], T = MT(m);
          const ok = traits.filter((x) => !(x === 'unseen' && T.dives) && !(x === 'frost' && (T.aura || T.element === 'fire' || T.shifts || T.twin)) && !(x === 'unseen' && (T.lurks || T.fixed)));
          m.elite = ok[ri(r, 0, ok.length - 1)];
          if (m.elite === 'soul') m.drain = Math.round(E.traits.soul.drain * scale(depth));
          m.hp = m.max = Math.round(m.hp * E.hp); m.dmg = Math.round(m.dmg * E.dmg);
          m.xp = Math.round(m.xp * E.xp); m.gold = Math.round(m.gold * E.gold);
        }
      }
      const wsum = s.mons.reduce((t, m) => t + (MT(m).boss || m.elite || m.den || MT(m).prize ? 0 : (MT(m).drop != null ? MT(m).drop : I.drop.item)), 0);
      // An elite's item comes on top of the floor's budget (Tom, 2026-12-19,
      // after playing the Vale with it inside: "I think the item budget is
      // low. I think elites will add onto the loot budget because they're
      // more optional that someone may run away from"). The ordinary
      // kills share the whole budget, as before elites.
      s.itemShare = dg.itemsPerFloor != null && wsum > 0 ? Math.max(0, dg.itemsPerFloor - stash) / wsum : 1;
      // Scrolls of Mapping per floor (2026-12-18): scrollsPerFloor shared
      // evenly among the floor's monsters, the boss aside.
      const nb = s.mons.filter((m) => !MT(m).boss).length;
      s.scrollShare = nb ? I.drop.scrollsPerFloor / nb : 0;
      // An ore vein (the Mines): a wall tile with room floor beside it,
      // never in the arrival or the boss's room. Placed last, so a level is
      // the level it was before them.
      if (dg.veins && r() < dg.veins) {
        const at = [];
        rooms.forEach((o) => {
          if (o === hereRoom || o === bossRoom) return;
          // A chamber: any rock in its box with floor beside it.
          if (cave) {
            for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) if (walls[y * w + x] && x > 0 && y > 0 && x < w - 1 && y < h - 1 && N8.slice(0, 4).some(([a, b]) => !walls[(y + b) * w + x + a])) at.push([x, y]);
            return;
          }
          for (let x = o.x; x < o.x + o.w; x++) for (const y of [o.y - 1, o.y + o.h]) if (walls[y * w + x] && y > 0 && y < h - 1) at.push([x, y]);
          for (let y = o.y; y < o.y + o.h; y++) for (const x of [o.x - 1, o.x + o.w]) if (walls[y * w + x] && x > 0 && x < w - 1) at.push([x, y]);
        });
        if (at.length) { const [x, y] = at[Math.floor(r() * at.length)]; s.veins = [{ x, y, left: B.vein.blows }]; }
      }
      // A lode (the Lower Mines): the ore and its three shafts, in the walls
      // of one room, well apart and all a short walk from the ore. Never
      // where you arrive, nor on the boss's floor.
      if (dg.lodes && !bottom && r() < dg.lodes) for (const o of mix(rooms)) {
        if (o === hereRoom || (s.merchant && rooms.indexOf(o) === s.merchant.room)) continue;
        const face = [];
        for (let y = o.y - 1; y <= o.y + o.h; y++) for (let x = o.x - 1; x <= o.x + o.w; x++) {
          if (x < 1 || y < 1 || x > w - 2 || y > h - 2 || !walls[y * w + x]) continue;
          const to = N8.slice(0, 4).map(([a, b]) => [x + a, y + b]).find(([a, b]) => !walls[b * w + a] && a >= o.x && b >= o.y && a < o.x + o.w && b < o.y + o.h);
          if (to) face.push({ x, y, fx: to[0], fy: to[1] });
        }
        if (face.length < 12) continue;
        const ore = face[Math.floor(r() * face.length)], near = dist(s, ore.fx, ore.fy), ways = [], gap = (p) => Math.min(...[ore, ...ways].map((q) => euclid(p, q)));
        const ok = face.filter((p) => near[p.fy * w + p.fx] <= B.lode.walk);
        while (ways.length < 3) { const p = ok.slice().sort((a, b) => gap(b) - gap(a))[0]; if (!p || gap(p) < B.lode.apart) break; ways.push(p); }
        if (ways.length < 3) continue;
        s.lode = { x: ore.x, y: ore.y, layer: 0, left: B.lode.blows, ways };
        break;
      }
      run.deepest = Math.max(run.deepest, depth);
      if (boonOf(hero, 'sight')) mapAll(s);
      view(s);
      return s;
    }
    throw new Error('no level fits');
  }

  // What the hero sees: tiles in sight within the torch's light, and every
  // tile of a lit room in sight. Everything once seen stays on the map.
  // Light carried: the torch, plus Ember Light while it lasts (and lamps
  // and the light affix, later: they all add).
  // Ice Armor 1's shell: a flat part and a share of max health (balance.js
  // spells.ice), read when it is cast, so Constitution and gear grow it.
  const iceShell = (H, sp) => Math.round(sp.flat + sp.absorb * heroD(H).hp);
  const lightOf = (H) => B.sight.torch + ((H.buffs && H.buffs.light) ? H.buffs.light.plus : 0) + (kit(H).light || 0) + (boonOf(H, 'sight') || { light: 0 }).light;
  // Sense Monsters: every monster within its radius, through walls.
  // A Seer's Circlet does the same, nearer and always.
  const senseR = (H) => Math.max(H.buffs && H.buffs.sense ? H.buffs.sense.radius : 0, worn(H, 'senses'));
  const sensed = (s) => { const r = senseR(s.hero); return r ? s.mons.filter((m) => euclid(m, s.hero) <= r + 0.5) : []; };
  function view(s) {
    const H = s.hero, vis = s.vis, reach = Math.max(lightOf(H), B.sight.infra) + 0.5;
    vis.fill(0);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x, ro = s.roomOf[i], lit = ro >= 0 ? s.rooms[ro].lit : !!(s.day || s.lamps);
      if (!lit && Math.hypot(x - H.x, y - H.y) > reach) continue;
      if (los(s, H.x, H.y, x, y)) { vis[i] = 1; s.seen[i] = 1; }
    }
    // A lamplit hall (the Prison): the walls beside any of its floor you
    // see, and so the shut doors ahead. A line to a wall far down a hall
    // grazes the wall before it, and showed you only the nearest few.
    if (s.lamps) for (let i = 0, n = s.w * s.h; i < n; i++) if (vis[i] === 1 && !s.walls[i] && s.roomOf[i] < 0) for (const j of [i - 1, i + 1, i - s.w, i + s.w]) if (s.walls[j] && !vis[j]) { vis[j] = 1; s.seen[j] = 1; }
    for (const v of [...(s.veins || []), ...(s.lode ? [s.lode] : [])]) if (euclid(v, H) <= B.vein.glint + 0.5 && los(s, H.x, H.y, v.x, v.y)) { vis[v.y * s.w + v.x] = 1; s.seen[v.y * s.w + v.x] = 1; }
  }
  const sees = (s, x, y) => s.vis[y * s.w + x] === 1;
  // A monster you see: on a tile you see, and, for one that lurks (the
  // snow lurker, 2026-12-19), found: beside you now or once, or hit by
  // anything. Being beside you finds it for good (the one side effect
  // here, so every caller agrees). Sense Monsters shows a lurker anyway
  // (sensed() goes by distance alone): that is its counter.
  // One that glows (the Cinder King) needs only a clear line, no light; a
  // conduit glows once it is awake.
  const aglow = (m) => { const g = MT(m).glows; return g === 'awake' ? m.awake : !!g; };
  const seesMon = (s, m) => (sees(s, m.x, m.y) || (aglow(m) && los(s, s.hero.x, s.hero.y, m.x, m.y))) && (!MT(m).lurks || m.found || (cheb(m, s.hero) <= 1 && (m.found = true)));

  // ---- combat ----
  // Waking: the monster, and every sleeper within shout range of it.
  // How near a sleeping monster notices you: its notice range, less
  // Stalk's cut (assassination) while it lasts, never under Stalk's floor;
  // never a boss's. (Mist Shroud's mist cut it too, until it was retired,
  // 2026-12-19; a saved monster's leftover `hazed` is ignored.)
  const noticeOf = (m, H) => {
    // Pilgrim's Boots add to it, under the same floor.
    const st = MT(m).boss ? 0 : (H && H.buffs && H.buffs.stalk ? H.buffs.stalk.cut : 0) + worn(H, 'quiet');
    return st ? Math.max(B.spells.stalk.floor, MT(m).detect - st) : MT(m).detect;
  };
  // Unaware (Exploit's weakness): asleep, or woken and not yet acted
  // (`idle`, cleared by its first action). A monster notices you in the
  // monster turn after you step within range and spends that turn noticing,
  // so the strike in your next move is the ambush. Bosses never are.
  const unaware = (m) => !MT(m).boss && (!m.awake || !!m.idle);
  // What Exploit counts on a monster, one each, however many burns. Heavy
  // and bosses count once between them: the big ones are its prey.
  const weaknesses = (m) => [unaware(m) && 'unaware', (MT(m).boss || MT(m).heavy) && (MT(m).boss ? 'a boss' : 'heavy'),
    m.burns && m.burns.length && 'burning', m.chill > 0 && 'chilled', m.crippled > 0 && 'crippled',
    m.frozen > 0 && 'frozen', m.kindled > 0 && 'kindled', m.shocked && 'shocked'].filter(Boolean);
  // Your dodge now: Dexterity's and gear's, plus Stalk's, inside the cap.
  // `slip`: the turn of a Shadow Leap (endTurn takes it away again).
  const dodgeOf = (H) => Math.min(B.stats.dodgeCap, heroD(H).dodge + (H.buffs && H.buffs.stalk ? H.buffs.stalk.dodge : 0) + (H.slip || 0));
  function wake(s, m, ev, fresh) {
    if (m.awake) return;
    m.awake = true; m.fresh = fresh; m.idle = true;
    if (seesMon(s, m)) ev.push({ t: 'warn', msg: `The ${MT(m).name} notices you!` });
    // A quiet monster (shocked, or silenced by Static Shock) wakes alone.
    if (m.quiet) return;
    for (const o of s.mons) if (!o.awake && euclid(o, m) <= B.shout && !muffled(s, m, o)) {
      o.awake = true; o.fresh = true; o.idle = true;
      ev.push({ t: 'warn', msg: seesMon(s, o) ? `Its cry wakes the ${MT(o).name}.` : 'A cry; something stirs in the dark.' });
    }
  }

  // ---- doors (the Prison, 2026-12-23) ----
  // s.doors: { x, y, room, heard }, shut while s.walls holds a 2 there. A
  // room is `shut` until the first of its doors opens: no cry goes in or out.
  const roomAt = (s, p) => s.rooms[s.roomOf[p.y * s.w + p.x]];
  const muffled = (s, a, b) => { const p = roomAt(s, a), q = roomAt(s, b); return p !== q && !!((p && p.shut) || (q && q.shut)); };
  const inRoomOf = (s, n) => s.mons.filter((m) => s.roomOf[m.y * s.w + m.x] === n);
  const doorAt = (s, x, y) => (s.doors || []).find((q) => q.x === x && q.y === y);
  function openDoor(s, x, y) {
    const q = doorAt(s, x, y);
    s.walls[y * s.w + x] = 0;
    if (q) { delete s.rooms[q.room].shut; q.open = true; }
    return q;
  }
  // What you hear behind a door you come near, kept on the door for the map.
  // Never wrong: a door that sounds empty is empty.
  function listen(s, ev) {
    for (const q of s.doors || []) {
      if (q.heard || !s.rooms[q.room].shut || euclid(q, s.hero) > B.door.hear + 0.5 || !los(s, s.hero.x, s.hero.y, q.x, q.y)) continue;
      const who = inRoomOf(s, q.room), n = who.length;
      q.heard = !n ? 'none' : n >= B.door.crowd ? 'crowd' : who.some((m) => MT(m).heavy || m.elite) ? 'big' : n > 1 ? 'some' : 'one';
      ev.push({ t: ['crowd', 'big'].includes(q.heard) ? 'warn' : 'muted', msg: `You listen at a door: ${{ none: 'nothing at all.', one: 'one thing breathing.', some: 'several of them, asleep.', big: 'something big shifts in its sleep.', crowd: 'a whole crowd of them.' }[q.heard]}` });
    }
  }

  // ---- what weapons and off-hands do (balance.js bases' `gift`) ----
  // The word for what you strike with.
  const weaponWord = (H) => H.gear && H.gear.weapon ? I.bases[H.gear.weapon.base].name.toLowerCase() : 'staff';
  // A lantern: your light, not a lit room's, and in a clear line of it.
  const lampOf = (s, m) => { const x = kit(s.hero).lampX || 0; return x && euclid(m, s.hero) <= lightOf(s.hero) + 0.5 && los(s, s.hero.x, s.hero.y, m.x, m.y) ? 1 + x : 1; };
  // Gravebane and Giantkiller: more to what they are for, whatever hurts it.
  // Heavy or a boss counts once, as it does for Exploit.
  const slayOf = (H, m) => { const T = MT(m); return (T.family === 'undead' ? 1 + worn(H, 'undeadX') : 1) * (T.heavy || T.boss ? 1 + worn(H, 'bigX') : 1); };
  // The bosses' own Artifacts, what they add to a hit and why. The Crown
  // counts for everything of yours, burns too; the others for the blow or
  // cast you make (s.acting), all of what it strikes, and not for what is
  // left burning after it. Spent in endTurn.
  function bossX(s, m) {
    const H = s.hero, out = [], pc = (v) => `+${Math.round(v * 100)}%`;
    let x = 1, v;
    if (H.burn && (v = worn(H, 'burnX'))) { x *= 1 + v; out.push(`ablaze ${pc(v)}`); }
    if (!s.acting) return { x, note: out.join('; ') };
    if ((v = worn(H, 'firstX'))) {
      if (m.struck == null || m.struck === s.turn) { m.struck = s.turn; x *= 1 + v; out.push(`first hit ${pc(v)}`); }
    }
    if (H.rally && (v = worn(H, 'killX'))) { H.rallied = true; x *= 1 + v; out.push(`after a kill ${pc(v)}`); }
    if (H.still && (v = worn(H, 'patienceX') * H.still)) { x *= 1 + v; out.push(`patience ${pc(v)}`); }
    return { x, note: out.join('; ') };
  }
  // A wand: spells that strike one foe. Lance counts however many it goes
  // through; Lightning, which takes the whole line, only when it found one
  // (n: how many this cast struck). Anything with a blast, a cone, a cloud or
  // a chain is not one of them, even on a monster standing alone.
  const single = (sp) => sp.kind === 'attack' && !sp.martial && (sp.travel === 'line' || sp.travel === 'tile') && !sp.splash && !sp.jumps;
  const singleX = (H, sp, n = 1) => single(sp) && (!sp.through || n === 1) ? 1 + (kit(H).singleX || 0) : 1;
  // What a weapon hit on m does more, and why: a dagger on the unaware, a
  // parrying dagger's answer (`ready`, taken by riposte below).
  function edge(H, m, ready) {
    const K = kit(H), out = [];
    let x = 1;
    if (K.ambushX && unaware(m)) { x *= 1 + K.ambushX; out.push(`from the dark: +${Math.round(K.ambushX * 100)}%`); }
    if (ready && K.riposteX) { x *= 1 + K.riposteX; out.push(`riposte: +${Math.round(K.riposteX * 100)}%`); }
    return { x, note: out.join('; ') };
  }
  // The opening a dodged blow left you, used up by asking.
  const riposte = (H) => { const r = !!H.riposte; delete H.riposte; return r; };
  const notes = (...xs) => xs.filter(Boolean).join('; ');

  // school: the school of the spell that struck, for an epic's drain.
  // mine: your own doing, as every school's hit is; a blow of the weapon has
  // no school and says so, a wisp's burst or a keg has neither.
  function hurt(s, m, dmg, ev, src, note, school, mine = !!school) {
    // Already dead: a wisp's burst (blowUp) can kill a monster an area
    // spell has listed and not yet reached.
    if (m.hp <= 0) return;
    // A lantern: more to what stands in your light, whatever hurts it. Here
    // and nowhere before, so a burn (a share of the hit) is not lit twice.
    // A slaying weapon the same.
    if (mine && dmg > 0) { const b = bossX(s, m); dmg = Math.round(dmg * lampOf(s, m) * slayOf(s.hero, m) * b.x); note = [note, b.note].filter(Boolean).join('; '); }
    // A mirror golem, struck again by the school that struck it last. The
    // whole of the cast that changes it lands in full (Ice Volley is four).
    const K = MT(m), by = school || 'staff';
    if (K.mirror && dmg > 0) {
      if (m.mirror !== by) { m.mirror = by; m.mirrorAt = s.turn; }
      else if (m.mirrorAt !== s.turn) { const w = Math.round(dmg * K.mirror); dmg -= w; note = [note, `mirrored, took ${w}`].filter(Boolean).join('; '); }
    }
    // A champion learns the schools that hit it. The whole of a turn's hits
    // from one school meet what it knew before them (Ice Volley is four, a
    // burn is one more), so a spell of many small hits is not worse off. An
    // epic's Pierce goes through what it has learned as through any
    // resistance.
    if (K.adapts && dmg > 0 && school) {
      const A = m.learnt = m.learnt || {}, w = m.learnAt && m.learnAt.turn === s.turn ? m.learnAt : (m.learnAt = { turn: s.turn });
      if (w[school] == null) {
        w[school] = A[school] || 0;
        for (const c of Object.keys(A)) if (c !== school) A[c] = Math.max(0, +(A[c] - K.adapts.step).toFixed(2));
        if (!B.schools[school].martial) A[school] = Math.min(K.adapts.max, +(w[school] + K.adapts.step).toFixed(2));
      }
      const cut = Math.min(dmg - 1, Math.round(dmg * w[school] * (1 - Math.min(1, pierceOf(s.hero, school)))));
      if (cut > 0) { dmg -= cut; note = [note, `it knows this, took ${cut}`].filter(Boolean).join('; '); }
    }
    // Maelstrom, spent: open to everything.
    if (m.slack > 0 && K.casts) { dmg = Math.round(dmg * K.casts.open); note = [note, 'spent'].filter(Boolean).join('; '); }
    // Maelstrom's last spell (balance.js casts.last): the hit that would
    // take it past its floor stops there and sets it off, once; until the
    // spell is over, nothing hurts it.
    let last = false;
    if (K.casts && dmg > 0) {
      if (s.finale) { if (src !== 'The burn') ev.push({ t: 'muted', msg: `${src} goes into the storm round the Maelstrom and does nothing. Not while its spell is coming.` }); return; }
      const floor = Math.ceil(m.max * K.casts.last.at);
      if (!m.last && m.hp - dmg <= floor) { dmg = Math.max(0, m.hp - floor); last = true; }
    }
    // A frost shaman's ward (2026-12-19) soaks what lands, from any school.
    if (m.ward > 0 && dmg > 0) { const w = Math.min(m.ward, dmg); m.ward -= w; dmg -= w; note = [note, m.ward > 0 ? `ice took ${w}, ${m.ward} left` : `ice took ${w} and shattered`].filter(Boolean).join('; '); }
    m.hp -= dmg; m.found = true; wake(s, m, ev, false);
    ev.push({ t: 'hit', msg: `${src} hits the ${MT(m).name} for ${dmg}${note ? ` (${note})` : ''}.` });
    if (last) lastSpell(s, m, ev);
    if (m.hp <= 0) {
      // It may die underground, of a burn it took down with it.
      if (s.mons.includes(m)) s.mons.splice(s.mons.indexOf(m), 1);
      else if (s.under) s.under = s.under.filter((o) => o !== m);
      if (MT(m).burst) blowUp(s, m, ev);
      if (MT(m).spores) puff(s, m.x, m.y, 0, B.spore.turns, m.k);
      // A dead sporeling, for a tender to grow again. The oldest are gone.
      if (m.k === 'sporeling' && !m.planted) { (s.husks = s.husks || []).push({ x: m.x, y: m.y, wave: !!m.wave }); if (s.husks.length > 12) s.husks.shift(); }
      // Motherroot: by your own hand, and never by the mould itself.
      if (mine && worn(s.hero, 'rootX') && !MT(m).boss) mould(s, m, ev);
      // A splitting elite: its kind, ordinary, at half an ordinary one's
      // health, on free tiles beside where it fell, awake.
      const sp = MT(m).split;
      for (let i = 0, made = 0; sp && made < sp && i < N8.length; i++) {
        const x = m.x + N8[i][0], y = m.y + N8[i][1];
        if (wall(s, x, y) || monAt(s, x, y) || iceAt(s, x, y) || (x === s.hero.x && y === s.hero.y)) continue;
        const o = mon(m.k, x, y, s.depth, s.dungeon);
        o.hp = o.max = Math.max(1, Math.round(o.hp / 2)); o.xp = Math.round(o.xp / 2); o.gold = Math.round(o.gold / 2);
        o.awake = true; o.fresh = true; o.found = true; s.mons.push(o); made++;
      }
      if (sp) ev.push({ t: 'warn', msg: `The ${MT(m).name} splits apart as it dies!` });
      s.run.xp += m.xp; s.run.kills++; (s.run.slain = s.run.slain || {})[m.k] = (s.run.slain[m.k] || 0) + 1; s.hero.gold = (s.hero.gold || 0) + m.gold;
      const H = s.hero, drain = school && kit(H)[school + 'Drain'], max = heroD(H).mp;
      const back = drain ? +Math.min(max - H.mp, drain * max).toFixed(1) : 0;
      if (back > 0) H.mp = +(H.mp + back).toFixed(1);
      // What it paid, if anything: one worth nothing just dies ("dies..", once).
      const paid = [m.planted || m.free ? '' : `+${m.xp} experience`, m.gold ? `+${m.gold} gold` : '', back > 0 ? `+${back} mana` : ''].filter(Boolean).join(', ');
      ev.push({ t: 'good', msg: `The ${MT(m).name} dies.${paid && ` ${paid}.`}` });
      // The boss's death opens the way out where he fell (test 14).
      if (MT(m).boss) {
        s.portal = [m.x, m.y]; s.bossDown = true;
        // Maelstrom's spells go out with it, whatever they were about to do.
        delete s.gale; delete s.rime; delete s.fork; delete s.squall;
        // What he planted goes with him. Health to 0 as well: this turn's
        // list of monsters, or a spell's, may still hold them.
        const left = s.mons.filter((o) => o.planted);
        for (const o of left) { o.hp = 0; s.mons.splice(s.mons.indexOf(o), 1); }
        if (left.length) ev.push({ t: 'good', msg: MT(m).mother ? 'Without her, what she called falls over where it stands.' : `Without him the conduit${left.length > 1 ? 's go' : ' goes'} dark.` });
        if (MT(m).mother) { delete s.spore; delete s.sprouts; }
        const they = MT(m).they || 'he', ing = DG(s.dungeon).bossIngots;
        ev.push({ t: 'r-rare', msg: `Where ${they} fell, the air tears open: a portal to town.` });
        if (ing) { s.run.ingots = (s.run.ingots || 0) + ing; ev.push({ t: 'good', msg: `There is good iron in what is left of ${they === 'it' ? 'it' : 'the place'}: ${ing} ingots.` }); }
      }
      // The Warlord's Standard. A kill by the very cast that spends it
      // raises it again, for the next.
      if (worn(s.hero, 'killX')) { if (s.acting) s.hero.rallyNext = true; else s.hero.rally = true; }
      drops(s, m, ev);
    }
  }

  // ---- fire on you (the Cinder Fields, 2026-12-22) ----
  // A flame wisp's death: a blow on every monster beside it, a hit on you.
  function blowUp(s, m, ev) {
    const X = MT(m).burst, H = s.hero;
    // Said and drawn even in the dark: its death is, and a blast is light.
    ev.push({ t: 'splash', at: [m.x, m.y], r: X.radius, color: MT(m).color }, { t: 'warn', msg: `The ${MT(m).name.toLowerCase()} bursts!` });
    for (const o of s.mons.filter((q) => cheb(q, m) <= X.radius)) {
      const rs = resist(o, Math.max(1, m.max * X.share), 'staff');
      hurt(s, o, rs.dmg, ev, 'The burst', rs.note);
    }
    if (H.hp > 0 && cheb(H, m) <= X.radius) hitHero(s, m, Math.round(m.dmg * X.x), 'bursts over', ev);
  }
  // ---- the rock gives way (the Upper Mines, 2026-12-22) ----
  const veinAt = (s, x, y) => (s.veins || []).find((v) => v.x === x && v.y === y);
  // Rock that may go: never the level's own edge, never a vein (its ore is
  // yours to dig).
  const soft = (s, x, y) => x > 0 && y > 0 && x < s.w - 1 && y < s.h - 1 && !!s.walls[y * s.w + x] && !veinAt(s, x, y) && !lodeAt(s, x, y) && wayAt(s, x, y) < 0;
  const lodeAt = (s, x, y) => !!s.lode && s.lode.x === x && s.lode.y === y;
  const wayAt = (s, x, y) => s.lode ? s.lode.ways.findIndex((p) => p.x === x && p.y === y) : -1;
  // The first blow at a vein or a lode: what sleeps near it hears.
  function clang(s, v, ev, what) {
    let n = 0;
    for (const m of s.mons) if (!m.awake && euclid(m, v) <= B.vein.noise) { m.awake = true; m.fresh = true; m.idle = true; n++; }
    ev.push({ t: 'warn', msg: `You swing at the ${what}. The noise carries${n ? ': something heard it' : ''}.` });
  }
  // ---- the lode (balance.js `lode`; Tom, 2026-12-27) ----
  // Whatever of a wave is still to come, or still alive.
  const waveOn = (s) => !!(s.lode && s.lode.wave);
  function dig(s, ev) {
    const L = s.lode, D = B.lode;
    if (!L.layer && L.left === D.blows) clang(s, L, ev, 'lode');
    if (--L.left > 0) { ev.push({ t: 'muted', msg: `The ore is coming loose: ${L.left} more.` }); return; }
    const n = D.pays[L.layer]; L.layer++; L.left = D.blows;
    s.run.ingots = (s.run.ingots || 0) + n;
    ev.push({ t: 'r-rare', msg: `A layer comes away: ${n} ingot${n > 1 ? 's' : ''} for the smith. ${D.pays.length - L.layer ? `${D.pays.length - L.layer} more behind it.` : 'That was the last of it.'}` });
    // Who is coming, and up which shaft: known before the powder is spent.
    const may = ['shooters', 'brutes', 'big'].filter((k) => k !== L.out), deal = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(s.rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
    L.out = deal(may)[0];
    const who = deal(['swarm', 'shooters', 'brutes', 'big'].filter((k) => k !== L.out));
    L.wave = { in: D.warn, clock: 0, powder: true, groups: who.map((k, i) => { const G = D.groups[k]; return { k, way: i, late: 0, left: Array.from({ length: Math.max(1, Math.round(G.share * D.waves[L.layer - 1])) }, (_, j) => G.kinds[j % G.kinds.length]) }; }) };
    ev.push({ t: 'bad', msg: `The rock rings like a bell, and something under it answers. About ${D.warn} turns, up the old shafts in the walls.` });
    for (const g of L.wave.groups) ev.push({ t: 'warn', msg: `From the ${whence(s.hero, L.ways[g.way])}: ${D.groups[g.k].hear}.` });
    ev.push({ t: 'muted', msg: 'The miners left one good charge of powder. Walk into a shaft to bring it down, and what is in it comes late, by another.' });
  }
  // North, south-east: from one tile to another, in words.
  const whence = (a, b) => { const d = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)); return ['west', 'north-west', 'north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west'][d + 4]; };
  // The powder, at a shaft. True if it went off (that is your turn).
  function blast(s, n, ev) {
    const L = s.lode, W = L.wave, g = W && W.groups.find((o) => o.way === n && o.left.length), D = B.lode;
    const no = (msg) => { ev.push({ t: 'warn', msg, free: true }); return false; };
    if (!W) return no('An old shaft, going down further than your light does. Something breathes at the bottom of it.');
    if (!g) return no('Nothing is coming up this one.');
    if (!W.powder) return no('You have no powder left for this one.');
    if (W.in <= 0) return no('Too late: they are at the top of it.');
    W.powder = false; g.late = D.late; g.shut = n; g.way = (n + 1) % 3;
    ev.push({ t: 'splash', at: [L.ways[n].x, L.ways[n].y], r: 1, color: '#ffbe46' }, { t: 'r-rare', msg: `You bring the shaft down. ${D.groups[g.k].name[0].toUpperCase()}${D.groups[g.k].name.slice(1)} will have to find another way up: about ${D.late} turns behind the rest.` });
    return true;
  }
  // The wave, a turn at a time: up the shafts, `pour` from each, onto the
  // nearest free floor to its mouth.
  function lodeTurn(s, ev, t) {
    const L = s.lode, W = L && L.wave, H = s.hero;
    if (!W || H.hp <= 0) return;
    W.in = +(W.in - t).toFixed(3); W.clock += t;
    while (W.clock >= 1 - 1e-9) {
      W.clock -= 1;
      for (const g of W.groups) {
        if (!g.left.length || W.in > 1e-9 - g.late) continue;
        const p = L.ways[g.way], G = B.lode.groups[g.k], at = [];
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const x = p.fx + dx, y = p.fy + dy;
          if (!wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y) && !(x === H.x && y === H.y) && !(s.captive && s.captive.x === x && s.captive.y === y) && los(s, p.fx, p.fy, x, y)) at.push({ x, y });
        }
        at.sort((a, b) => euclid(a, { x: p.fx, y: p.fy }) - euclid(b, { x: p.fx, y: p.fy }));
        if (!g.up) { g.up = true; ev.push({ t: 'splash', at: [p.x, p.y], r: 1, color: G.color }, { t: 'bad', msg: `Out of the shaft to the ${whence(H, p)}: ${G.name}!` }); }
        for (const q of at.slice(0, B.lode.pour)) if (g.left.length) { const m = mon(g.left.shift(), q.x, q.y, s.depth, s.dungeon); Object.assign(m, { awake: true, fresh: true, xp: 0, gold: 0, free: true, wave: true }); s.mons.push(m); }
      }
    }
    if (W.groups.some((g) => g.left.length) || s.mons.some((m) => m.wave)) return;
    L.wave = null;
    ev.push({ t: 'good', msg: L.layer < B.lode.pays.length ? `That was all of them. The shafts are quiet, and the lode has ${B.lode.pays.length - L.layer} more layer${B.lode.pays.length - L.layer > 1 ? 's' : ''}: the next will bring more.` : 'That was all of them, and the lode is empty. The shafts are quiet.' });
  }
  // Blows at a vein: yours alone, by walking into it.
  function mine(s, v, ev) {
    if (v.left === B.vein.blows) clang(s, v, ev, 'vein');
    if (--v.left > 0) { ev.push({ t: 'muted', msg: `The ore is coming loose: ${v.left} more.` }); return; }
    s.veins = s.veins.filter((o) => o !== v); s.walls[v.y * s.w + v.x] = 0;
    s.run.ingots = (s.run.ingots || 0) + B.vein.ingots;
    ev.push({ t: 'r-rare', msg: `The ore comes away: ${B.vein.ingots} ingot${B.vein.ingots > 1 ? 's' : ''} for the smith.` });
  }
  // The kegs, at the head of the monsters' turn. What throws the hit is the
  // keg, not the sapper, who may be dead: a stand-in on the keg's tile.
  function kegs(s, ev, t) {
    if (!s.kegs) return;
    for (const k of s.kegs.slice()) {
      k.left -= t;
      if (k.left > 1e-9) continue;
      s.kegs = s.kegs.filter((o) => o !== k);
      const X = B.monsters[k.by].keg, H = s.hero;
      ev.push({ t: 'splash', at: [k.x, k.y], r: X.radius, color: B.monsters[k.by].color }, { t: 'warn', msg: 'The keg goes off!' });
      let broke = 0;
      for (let dy = -X.radius; dy <= X.radius; dy++) for (let dx = -X.radius; dx <= X.radius; dx++) {
        const x = k.x + dx, y = k.y + dy, b = iceAt(s, x, y);
        if (soft(s, x, y)) { s.walls[y * s.w + x] = 0; broke++; }
        if (b && !b.door && --b.hits <= 0) s.ice = s.ice.filter((o) => o !== b);
      }
      if (broke && (sees(s, k.x, k.y) || cheb(k, H) <= 3)) ev.push({ t: 'muted', msg: 'The rock round it falls in.' });
      for (const o of s.mons.filter((q) => cheb(q, k) <= X.radius)) { const rs = resist(o, Math.max(1, k.hp * X.share), 'staff'); hurt(s, o, rs.dmg, ev, 'The keg', rs.note); }
      if (H.hp > 0 && cheb(H, k) <= X.radius) hitHero(s, { k: k.by, as: 'keg', x: k.x, y: k.y, hp: 1, awake: true }, Math.round(k.dmg * X.x), 'bursts over', ev);
    }
    if (!s.kegs.length) delete s.kegs;
  }
  // A digger's way to you through the rock (balance.js dig). `blocked`: its
  // own kind stand in the only way. True if it spent its action on it.
  function tunnel(s, m, d, ev, blocked) {
    const H = s.hero, G = B.dig, far = cheb(m, H);
    const free = (x, y) => !wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y) && !(x === H.x && y === H.y) && !(s.captive && s.captive.x === x && s.captive.y === y);
    // The tile it dug last action: in it goes.
    if (m.hole) { const [x, y] = m.hole; delete m.hole; if (free(x, y)) { m.dug = s.turn; crawl(s, m, x, y); return true; } }
    if (far > G.reach || (!blocked && d[m.y * s.w + m.x] <= G.detour * far + G.spare)) return false;
    if (s.mons.some((o) => o !== m && o.awake && MT(o).digs && o.dug >= s.turn - 2 && cheb(o, m) <= G.apart)) return false;
    let to;
    if (blocked) to = N8.map(([dx, dy]) => [m.x + dx, m.y + dy]).filter(([x, y]) => soft(s, x, y) && euclid({ x, y }, H) < euclid(m, H)).sort((a, b) => euclid({ x: a[0], y: a[1] }, H) - euclid({ x: b[0], y: b[1] }, H))[0];
    else to = line(m.x, m.y, H.x, H.y)[1];
    if (!to) return false;
    const [x, y] = to;
    if (free(x, y)) { m.dug = s.turn; crawl(s, m, x, y); return true; }
    if (!soft(s, x, y)) return false;
    // Heard once a tunnel, on its own count: the walk up to the rock marks
    // `dug` as well, and would silence the first blow.
    if (!seesMon(s, m) && !(m.heard >= s.turn - 6)) ev.push({ t: 'warn', msg: 'You hear digging in the rock.' });
    m.heard = s.turn;
    s.walls[y * s.w + x] = 0; m.hole = [x, y]; m.dug = s.turn;
    return true;
  }
  // Under: out of s.mons, into s.under, so that no spell, step or sight can
  // find it. The turns are the world's, not its own: a slowed worm keeps
  // the same clock, and the warning is the same number of your moves.
  function goUnder(s, m, ev) {
    const X = MT(m).dives;
    if (seesMon(s, m)) ev.push({ t: 'warn', msg: `The ${MT(m).name} goes under. The floor shakes.` });
    else ev.push({ t: 'warn', msg: 'Something heavy goes into the ground.' });
    s.mons.splice(s.mons.indexOf(m), 1); (s.under = s.under || []).push(m);
    m.under = X.under; mark(s, m, ev);
  }
  function mark(s, m, ev) {
    const X = MT(m).dives;
    if (m.mark || m.under > X.warn + 1e-9) return;
    m.mark = { x: s.hero.x, y: s.hero.y };
    ev.push({ t: 'bad', msg: 'The ground cracks under you: get off it!' });
  }
  function underTurn(s, ev, t) {
    for (const m of (s.under || []).slice()) {
      const X = MT(m).dives, H = s.hero;
      if (H.hp <= 0) return;
      m.under -= t;
      if (m.under > 1e-9) { mark(s, m, ev); continue; }
      const c = m.mark || { x: H.x, y: H.y }, at = [];
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = c.x + dx, y = c.y + dy;
        if (!wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y) && !(x === H.x && y === H.y) && !(s.captive && s.captive.x === x && s.captive.y === y)) at.push({ x, y });
      }
      // Nowhere at all to come up: it waits a turn.
      if (!at.length) { m.under = 1; continue; }
      const to = at.sort((a, b) => euclid(a, c) - euclid(b, c))[0];
      s.under = s.under.filter((o) => o !== m); s.mons.push(m);
      m.x = to.x; m.y = to.y; m.upT = X.up; m.energy = 0; m.fresh = false; m.found = true; delete m.mark; delete m.under;
      ev.push({ t: 'splash', at: [c.x, c.y], r: X.radius, color: MT(m).color }, { t: 'warn', msg: `The ${MT(m).name} breaks out of the ground!` });
      if (cheb(H, c) <= X.radius) hitHero(s, m, Math.round(m.dmg * X.x), 'comes up under', ev);
      // Up this turn: it acts from the next.
      m.risen = s.turn;
    }
    if (s.under && !s.under.length) delete s.under;
  }
  const fireRes = (H) => kit(H)[RES.fire] || 0;
  // One burn at a time, the biggest (balance.js elements.sear). It lives on
  // the hero, not among the buffs: those count your moves, this whole turns.
  function setAlight(s, m, dmg, ev) {
    const H = s.hero, S = B.elements.sear, per = Math.round(dmg * S.share * (1 - fireRes(H)) / S.turns), had = H.burn;
    if (per < 1 || (had && had.per > per)) return;
    // A Cooling Band takes a turn off the end; the burn itself is as hot.
    const left = Math.max(1, S.turns - worn(H, 'burnCut'));
    H.burn = { per, left, clock: had ? had.clock : 0, by: m.k };
    if (!had) ev.push({ t: 'bad', msg: `You are burning: ${per} a turn for ${left} turn${left === 1 ? '' : 's'}.` });
  }
  // ---- the Lower Mines' rot (2026-12-27) ----
  // Poison: one at a time, the strongest, its turns added up. On the hero
  // and by whole turns, as a burn is.
  function venom(s, dmg, turns, by, ev) {
    const H = s.hero, P = B.poison, had = H.poison, per = Math.max(1, Math.round(dmg * P.share)), p = H.poison = had || { per: 0, left: 0, clock: 0 };
    if (per > p.per) { p.per = per; p.by = by; }
    p.left = Math.min(P.max, p.left + turns);
    if (!had) ev.push({ t: 'bad', msg: `You are poisoned: ${p.per} a turn, and ${worn(H, 'toad') ? 'the Toadstone keeps your health coming back all the same' : 'no health comes back by itself while it lasts. A healing potion ends it'}.` });
  }
  const sporeAt = (s, x, y) => (s.spore || []).find((f) => f.x === x && f.y === y);
  // A cloud, `r` tiles round. by: the kind whose it is, for whoever dies in it.
  function puff(s, x, y, r, turns, by) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (wall(s, x + dx, y + dy)) continue;
      const f = sporeAt(s, x + dx, y + dy);
      if (f) f.left = Math.max(f.left, turns); else (s.spore = s.spore || []).push({ x: x + dx, y: y + dy, left: turns, by });
    }
  }
  // Ground that is about to go bad: `left` turns of warning, then a cloud.
  const sprout = (s, X, by) => { (s.sprouts = s.sprouts || []).push({ x: s.hero.x, y: s.hero.y, r: X.radius, left: X.warn, turns: X.turns, by }); };
  // The cloud you stand in, the poison in you, and the clouds' own time.
  // Before the monsters move, as burning ground is: what goes bad in their
  // turn leaves you one move to get out.
  function sporeTurn(s, ev, t) {
    const H = s.hero, S = B.spore, f = sporeAt(s, H.x, H.y), p = H.poison;
    if (f && H.hp > 0) {
      const bite = S.dmg * scale(s.depth), took = skin(H, Math.max(1, Math.round(bite * S.x * t)));
      H.hp -= took; s.lastHit = f.by;
      ev.push({ t: 'bad', msg: `You breathe the spores: ${took}.` });
      venom(s, bite, S.poison * t, f.by, ev);
    }
    if (p && H.hp > 0) {
      p.clock += t;
      while (p.clock >= 1 - 1e-9 && p.left > 1e-9 && H.hp > 0) { const per = skin(H, p.per); p.clock -= 1; p.left--; H.hp -= per; s.lastHit = p.by; ev.push({ t: 'bad', msg: `The poison takes ${per}.` }); }
      if (p.left <= 1e-9) { delete H.poison; ev.push({ t: 'muted', msg: 'The poison has run its course.' }); }
    }
    if (s.spore) { for (const q of s.spore) q.left -= t; s.spore = s.spore.filter((q) => q.left > 1e-9); if (!s.spore.length) delete s.spore; }
    if (s.sprouts) {
      for (const q of s.sprouts) if ((q.left -= t) <= 1e-9) puff(s, q.x, q.y, q.r, q.turns, q.by);
      s.sprouts = s.sprouts.filter((q) => q.left > 1e-9); if (!s.sprouts.length) delete s.sprouts;
    }
  }
  // Motherroot's mould: the same trick, on them.
  function mould(s, m, ev) {
    const n = Math.max(1, Math.round(m.max * worn(s.hero, 'rootX')));
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = m.x + dx, y = m.y + dy, f = (s.mould || []).find((q) => q.x === x && q.y === y);
      if (wall(s, x, y)) continue;
      if (f) { f.left = 3; f.dmg = Math.max(f.dmg, n); } else (s.mould = s.mould || []).push({ x, y, left: 3, dmg: n });
    }
    s.mouldT = s.mouldT || 0;
  }
  function mouldTurn(s, ev, t) {
    if (!s.mould) return;
    s.mouldT += t;
    while (s.mouldT >= 1 - 1e-9) {
      s.mouldT -= 1;
      for (const f of s.mould.slice()) { const m = f.left > 0 && monAt(s, f.x, f.y); f.left--; if (m) { const rs = resist(m, f.dmg, 'staff'); hurt(s, m, rs.dmg, ev, 'The mould', rs.note); } }
    }
    s.mould = s.mould.filter((f) => f.left > 0); if (!s.mould.length) { delete s.mould; delete s.mouldT; }
  }
  const fireAt = (s, x, y) => (s.fire || []).find((f) => f.x === x && f.y === y);
  // Sets a tile burning: `dmg` a turn to you while you stand on it.
  function lay(s, x, y, turns, dmg, by) {
    if (wall(s, x, y)) return;
    const f = fireAt(s, x, y);
    if (f) { f.left = Math.max(f.left, turns); if (dmg > f.dmg) { f.dmg = dmg; f.by = by; } } else (s.fire = s.fire || []).push({ x, y, left: turns, dmg, by });
  }
  // Your burn and the ground under you, before the monsters move: ground
  // set alight in their turn gives you one move to leave it.
  function heroFire(s, ev, t) {
    const H = s.hero, b = H.burn, f = fireAt(s, H.x, H.y);
    if (f && H.hp > 0) {
      const took = skin(H, Math.max(1, Math.round(f.dmg * (1 - fireRes(H)) * t)));
      H.hp -= took; s.lastHit = f.by;
      ev.push({ t: 'bad', msg: `The burning ground sears you for ${took}.` });
    }
    if (b && H.hp > 0) {
      b.clock += t;
      while (b.clock >= 1 - 1e-9 && b.left > 0) { const per = skin(H, b.per); b.clock -= 1; b.left--; H.hp -= per; s.lastHit = b.by; ev.push({ t: 'bad', msg: `You burn for ${per}.` }); }
      if (b.left <= 0) delete H.burn;
    }
    if (s.fire) { for (const q of s.fire) q.left -= t; s.fire = s.fire.filter((q) => q.left > 1e-9); if (!s.fire.length) delete s.fire; }
  }

  // Can the hero cast at (x, y) right now? null if so, else why not. Tiles
  // in the dark are fair targets (you may waste the mana). A 'self' spell
  // needs no target at all. H.spells, when set, is what this character can
  // cast (known, and of a school in use: the page decides it).
  function castBlock(s, x, y, k) {
    const H = s.hero, sp = spell(s.mastery, k);
    if (H.spells && !H.spells.includes(k) && !freeCast(H, k)) return lent(H, k) ? `${sp.name} is not ready: ${Math.ceil(H.cool[k])} more turn${Math.ceil(H.cool[k]) === 1 ? '' : 's'}.` : `You cannot cast ${sp.name} now.`;
    if (sp.kind === 'passive') return `${sp.name} works by itself: there is nothing to cast.`;
    if (H.mp < castCost(s, k)) return 'Not enough mana.';
    // Ice Armor 3 is both of the others, and better (Tom).
    if ((k === 'ice' || k === 'ice2') && H.buffs && H.buffs.ice2 && H.buffs.ice2.deep) return 'A stronger spell is in effect.';
    // Drawing a Disintegrate in needs no target; letting it go does.
    if (sp.travel === 'beam' && !charged(H, k)) return null;
    if (sp.fromIce && !iceShards(s).blocks.length) return 'No ice in a clear line to shatter.';
    if (sp.kind === 'self' || sp.kind === 'area') return null;
    // A thundercloud may hang over your own head: it strikes only monsters.
    // So with a meteor, a blizzard, a glacier or a well.
    if (x === H.x && y === H.y && !['cloud', 'sky', 'ground'].includes(sp.travel)) return 'Not at yourself.';
    // A cone (Flame Fan) is aimed by direction: any tile will do. The same
    // for a beam, and for what rolls or burns along the floor, if it has a
    // tile to start on.
    if (sp.travel === 'cone' || sp.travel === 'beam') return null;
    if (sp.travel === 'roll' || sp.travel === 'wall') return rollTiles(s, x, y).length ? null : sp.travel === 'roll' ? 'It has nowhere to roll.' : 'There is no floor that way to burn.';
    if (wall(s, x, y)) return 'Not into a wall.';
    if (euclid(H, { x, y }) > sp.range + 0.5) return 'Out of range.';
    // A lobbed shell (Mortar) goes over walls, so it needs no line of
    // sight: only ground you have seen, or a monster you sense. Not at
    // your feet: it needs room to fall.
    if (sp.travel === 'lob') {
      if (euclid(H, { x, y }) < (sp.minRange || 0)) return 'Too close: a shell needs room to fall.';
      if (!s.seen[y * s.w + x] && !sensed(s).some((m) => m.x === x && m.y === y)) return 'You do not know that ground.';
      return null;
    }
    // A meteor comes down over walls, as a shell does, and needs no room.
    if (sp.travel === 'sky') return s.seen[y * s.w + x] || sensed(s).some((m) => m.x === x && m.y === y) ? null : 'You do not know that ground.';
    if (!sp.phases && !los(s, H.x, H.y, x, y)) return 'No line of sight.';
    if (sp.travel === 'gate') {
      const gap = gapAt(s, sp, x, y);
      if (!gap) return `Too wide: a force door closes a gap of ${sp.wide} at most.`;
      if (gap.some(([a, b]) => a === H.x && b === H.y)) return 'You are standing in it.';
      return gap.some(([a, b]) => monAt(s, a, b) || folk(s, a, b)) ? 'Something stands in the gap.' : null;
    }
    // Shadow Leap (shadow II) strikes what it meets, or only moves you: a
    // tile with no monster on it must be ground you know, as for Blink.
    if (sp.travel === 'leap') {
      if (!monAt(s, x, y) && !s.seen[y * s.w + x]) return 'You do not know that ground.';
      const L = leapPath(s, x, y);
      if (!L.hit && L.land[0] === H.x && L.land[1] === H.y) return 'Something is in the way.';
      return null;
    }
    if (sp.martial && !monAt(s, x, y)) return 'Nothing there to strike.';
    if (sp.kind === 'move') {
      // Floor you have explored, not only what the torch lights now: with
      // a torch of 3, "lit now" made Blink 5 a Blink 3 in every corridor.
      // The dark may hold something; blinking into it is refused, not
      // fatal (a bump, as walking into it would be).
      if (!s.seen[y * s.w + x]) return 'You do not know that ground.';
      if (monAt(s, x, y) || iceAt(s, x, y) || (s.merchant && s.merchant.x === x && s.merchant.y === y) || (s.captive && s.captive.x === x && s.captive.y === y)) return 'Something is in the way.';
    }
    return null;
  }

  // Where a spell cast at tile (x, y) goes, and what it strikes. Nothing is
  // changed: the page asks this too, to preview a cast on hover.
  //   travel 'line' (Arcane Bolt): flies through the tile and on, to the end
  //     of its range, and stops at the first monster or wall.
  //   travel 'tile' (Frost Shard): flies to the tile, stopping early only at
  //     a monster in the way, and bursts there.
  // Splash is a circle around the impact (radius splash + 0.5, so 1 is the
  // eight neighbours and 2 a rounded 5x5) and reaches whatever the impact
  // point can see: round a pillar the hero cannot see past.
  // A cone's tiles (Flame Fan): within `length` of you (a tile counts
  // within length + 0.5) and 45 degrees of the line to (x, y), in a clear
  // line from you, not walls. Aimed along an axis, 3 long is 11 tiles and
  // 4 long 20; along a diagonal a few more.
  function coneTiles(s, sp, x, y) {
    const H = s.hero, ax = x - H.x, ay = y - H.y, al = Math.hypot(ax, ay), r = sp.length + 0.5, out = [];
    if (!al) return out;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      const d = Math.hypot(dx, dy), px = H.x + dx, py = H.y + dy;
      if (!d || d > r || (dx * ax + dy * ay) / (d * al) < Math.SQRT1_2 - 1e-9) continue;
      if (px < 0 || py < 0 || px >= s.w || py >= s.h || wall(s, px, py) || !los(s, H.x, H.y, px, py)) continue;
      out.push([px, py]);
    }
    return out;
  }
  // ---- the shapes of tier 3 ----
  const folk = (s, x, y) => [s.merchant, s.captive].some((o) => o && o.x === x && o.y === y);
  const freeAt = (s, x, y) => !wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y) && !folk(s, x, y) && !(s.hero.x === x && s.hero.y === y);
  // From you through (x, y) and on, n tiles or more: a whole multiple of
  // the aim keeps the line through the tile chosen.
  const farLine = (s, x, y, n) => { const H = s.hero, K = Math.ceil((n + 1) / Math.hypot(x - H.x, y - H.y)); return line(H.x, H.y, H.x + (x - H.x) * K, H.y + (y - H.y) * K).slice(1); };
  // Disintegrate: every tile to its range, rock and all, inside the map's
  // own edge.
  const beamTiles = (s, sp, x, y) => farLine(s, x, y, sp.range).filter(([a, b]) => Math.hypot(a - s.hero.x, b - s.hero.y) <= sp.range + 0.5 && a > 0 && b > 0 && a < s.w - 1 && b < s.h - 1);
  // Ball Lightning's way: to the tile aimed at by whichever line is clear,
  // then on past it to the first wall.
  function rollTiles(s, x, y) {
    const H = s.hero, all = farLine(s, x, y, s.w + s.h), i = all.findIndex(([a, b]) => a === x && b === y), out = [];
    for (const [a, b] of los(s, H.x, H.y, x, y) ? path(s, H.x, H.y, x, y).slice(1).concat(all.slice(i + 1)) : all) { if (wall(s, a, b)) break; out.push([a, b]); }
    return out;
  }
  // Firewall: from beside you the same way, as far as it is long.
  const wallTiles = (s, sp, x, y) => rollTiles(s, x, y).slice(0, Math.round(sp.long));
  // Force Door: the gap (x, y) is in, wall to wall, or null past its reach.
  // Straight across or straight up only: a slanted row of three can be
  // walked through corner to corner. The one across your aim if it will do.
  function gapAt(s, sp, x, y) {
    const H = s.hero, row = (dx, dy) => {
      const out = [[x, y]];
      for (const d of [1, -1]) for (let i = 1; !wall(s, x + dx * d * i, y + dy * d * i); i++) { out.push([x + dx * d * i, y + dy * d * i]); if (out.length > sp.wide) return null; }
      return out;
    };
    const flat = Math.abs(x - H.x) >= Math.abs(y - H.y);
    return row(flat ? 0 : 1, flat ? 1 : 0) || row(flat ? 1 : 0, flat ? 0 : 1);
  }
  // What a circle on the ground takes in: a well and a glacier only what
  // its middle has a clear line to, a meteor and a blizzard all of it.
  function groundTiles(s, k, sp, x, y) {
    const r = sp.radius, near = k === 'well' || k === 'glacier', out = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy) <= r + 0.5 && !wall(s, x + dx, y + dy) && (!near || los(s, x, y, x + dx, y + dy))) out.push([x + dx, y + dy]);
    return out;
  }
  const onTiles = (s, tiles) => s.mons.filter((m) => tiles.some(([x, y]) => x === m.x && y === m.y));
  function flight(s, k, x, y) {
    const H = s.hero, sp = spell(s.mastery, k);
    let tx = x, ty = y;
    // Tier 3: the tiles it takes, and what stands on them now.
    const shape = { beam: () => beamTiles(s, sp, x, y), roll: () => rollTiles(s, x, y), wall: () => wallTiles(s, sp, x, y), gate: () => gapAt(s, sp, x, y) || [], sky: () => groundTiles(s, k, sp, x, y), ground: () => groundTiles(s, k, sp, x, y) }[sp.travel];
    if (shape) {
      const tiles = shape(), struck = sp.travel === 'roll' ? s.mons.filter((m) => tiles.some(([a, b]) => euclid(m, { x: a, y: b }) <= sp.radius + 0.5)) : onTiles(s, tiles);
      return { sp, end: ['beam', 'roll', 'wall'].includes(sp.travel) ? tiles[tiles.length - 1] || [H.x, H.y] : [x, y], hit: struck[0] || null, struck, mult: struck.map(() => 1), tiles };
    }
    if (sp.travel === 'line') {
      // A whole multiple of the aim keeps the line through the chosen tile.
      const dx = x - H.x, dy = y - H.y, K = Math.ceil((sp.range + 1) / Math.hypot(dx, dy));
      tx = H.x + dx * K; ty = H.y + dy * K;
    }
    // By the way that is clear to the tile aimed at, then on past it.
    let way = path(s, H.x, H.y, x, y);
    if (sp.travel === 'line') { const all = line(H.x, H.y, tx, ty), i = all.findIndex(([a, b]) => a === x && b === y); way = i < 0 ? all : way.concat(all.slice(i + 1)); }
    // Lance (pierce): goes on through `pierce` monsters after the first,
    // each one passed costing `falloff` of the damage. mult: what each
    // struck monster takes of the full hit.
    let end = [H.x, H.y], hit = null;
    // Lightning (through): every monster on the line, to its end.
    const through = [], room = sp.through ? Infinity : 1 + Math.round(sp.pierce || 0);
    // Shadow Leap (shadow II): where you land, and the monster struck.
    if (sp.travel === 'leap') {
      const L = leapPath(s, x, y), by = leapAround(s, L.land, L.hit, sp.aroundR);
      return { sp, end: L.hit ? [L.hit.x, L.hit.y] : L.land, hit: L.hit, struck: (L.hit ? [L.hit] : []).concat(by), mult: (L.hit ? [1] : []).concat(by.map(() => sp.around || 0)), land: L.land };
    }
    // A thundercloud (storm II): the circle under the tile aimed at, what
    // is under it now (the page's preview; the strikes come later).
    if (sp.travel === 'cloud') {
      const tiles = [], r = sp.radius;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy) <= r + 0.5 && !wall(s, x + dx, y + dy)) tiles.push([x + dx, y + dy]);
      const struck = s.mons.filter((m) => euclid(m, { x, y }) <= r + 0.5);
      return { sp, end: [x, y], hit: struck[0] || null, struck, mult: struck.map(() => 1), tiles };
    }
    // A cone (Flame Fan): every monster on its tiles, all at full.
    if (sp.travel === 'cone') {
      const tiles = coneTiles(s, sp, x, y), al = Math.hypot(x - H.x, y - H.y);
      const struck = s.mons.filter((m) => tiles.some(([tx, ty]) => tx === m.x && ty === m.y));
      return { sp, end: [Math.round(H.x + (x - H.x) / al * sp.length), Math.round(H.y + (y - H.y) / al * sp.length)], hit: struck[0] || null, struck, mult: struck.map(() => 1), tiles };
    }
    // Lobbed (Mortar): over everything, onto the tile aimed at.
    if (sp.travel === 'lob') { end = [x, y]; hit = monAt(s, x, y) || null; }
    else for (const [px, py] of way.slice(1)) {
      if (wall(s, px, py) || Math.hypot(px - H.x, py - H.y) > sp.range + 0.5) break;
      end = [px, py];
      const m = monAt(s, px, py);
      if (m) { through.push(m); hit = hit || m; if (through.length >= room) break; }
    }
    const at = { x: end[0], y: end[1] };
    let struck, mult;
    if (sp.splash) {
      struck = s.mons.filter((m) => euclid(m, at) <= sp.splash + 0.5 && los(s, at.x, at.y, m.x, m.y));
      // ring: what the tiles round the impact take of the hit (Mortar,
      // half); the tile it lands on takes it all. Without it, all alike.
      mult = struck.map((m) => sp.ring && (m.x !== at.x || m.y !== at.y) ? sp.ring : 1);
    } else {
      struck = through;
      mult = through.map((m, i) => Math.pow(1 - (sp.falloff || 0), i));
    }
    return { sp, end, hit, struck, mult };
  }

  // ---- schools (test 9) ----
  const schoolOf = (k) => B.spells[k].school;
  // Every spell a school teaches, across its books, tier by tier.
  const schoolSpells = (c) => [...B.schools[c].spells, ...['tier2', 'tier3'].flatMap((t) => (B.schools[c][t] || {}).spells || [])];
  // The utility spells that learn from spell k's hits: the 'self' spells
  // of its school that this hero can cast.
  // Utility: cast on yourself ('self') or moving you ('move', Blink), or
  // one that says so (Glacier, Force Door: they strike nothing).
  const isUtility = (k) => B.spells[k].kind === 'self' || B.spells[k].kind === 'move' || !!B.spells[k].utility;
  const learners = (s, k) => (s.hero.spells || SPELLS).filter((u) => u !== k && isUtility(u) && schoolOf(u) === schoolOf(k));
  function addHit(s, k, ev) {
    // A spell only lent teaches nothing: its school is not yours.
    if (s.hero.spells && !s.hero.spells.includes(k) && lent(s.hero, k)) return;
    const M = s.mastery[k], had = earned(M);
    // Quick study: a hit teaches more than one (fractions kept, so x1.15
    // is not lost to rounding; the page shows whole hits).
    M.hits = (M.hits || 0) + learnX();
    if (earned(M) > had) ev.push({ t: 'good', msg: `Mastery point ${earned(M)} of ${B.mastery.pool}: ${B.spells[k].name} can grow.` });
  }

  // What a monster takes from a fire spell: Kindled makes it more.
  const fireX = (m, sp) => sp.school === 'fire' && m.kindled > 0 ? 1 + m.kindleX : 1;

  // A utility spell on yourself: Sense Monsters, Ember Light, Ice Armor. A
  // fresh cast replaces what is left of the last one, never adds to it.
  function selfCast(s, k, sp, ev) {
    const H = s.hero, bf = H.buffs = H.buffs || {};
    if (k === 'sense') { bf.sense = { left: Math.round(sp.duration), radius: sp.radius }; ev.push({ t: 'good', msg: `You sense every monster within ${sp.radius} tiles, for ${Math.round(sp.duration)} moves.` }); }
    else if (k === 'ember') { bf.light = { left: Math.round(sp.duration), plus: sp.light }; ev.push({ t: 'good', msg: `An ember light: you see ${sp.light} tiles further, for ${Math.round(sp.duration)} moves.` }); }
    else if (k === 'field') {
      // Fill every empty tile around you; renew the blocks already there.
      // Ice Burst's arms (cold II) carry the ring out along the 8
      // directions, a tile a level: a snowflake. An arm stops at a wall;
      // a monster's tile is skipped, the arm going on past it.
      const left = Math.round(sp.melt), hits = Math.round(sp.blows), I = s.ice = s.ice || [], arms = armsOf(s);
      let raised = 0, renewed = 0, chilled = 0;
      for (const [dx, dy] of N8) for (let d = 1; d <= arms; d++) {
        const x = H.x + dx * d, y = H.y + dy * d, b = iceAt(s, x, y);
        if (wall(s, x, y)) break;
        // Somebody else's block becomes yours: Maelstrom's ring, taken over,
        // is a fort and no longer about to burst.
        // A glacier's block is better than the Field's: never made worse.
        if (b && b.door) continue;
        if (b) { b.left = b.deep ? Math.max(b.left, left) : left; b.hits = b.deep ? Math.max(b.hits, hits) : hits; delete b.foe; delete b.ring; renewed++; continue; }
        if (monAt(s, x, y) || (s.captive && s.captive.x === x && s.captive.y === y) || (s.merchant && s.merchant.x === x && s.merchant.y === y)) continue;
        I.push({ x, y, left, hits }); raised++;
      }
      for (const m of s.mons) {
        if (!m.awake || cheb(m, H) !== 1 || !resist(m, 1, 'cold').effect) continue;
        m.chill = Math.max(m.chill || 0, sp.chill); chilled++;
      }
      ev.push({ t: 'good', msg: `Ice rises around you: ${raised} block${raised === 1 ? '' : 's'}${renewed ? `, ${renewed} renewed` : ''}, for ${left} turns; ${hits} blows smash one.${chilled ? ` ${chilled === 1 ? 'The one' : `The ${chilled}`} beside you ${chilled === 1 ? 'is' : 'are'} chilled.` : ''}` });
    }
    else if (k === 'aura') {
      // A recast replaces the last: its share and multiplier as mastered now.
      bf.aura = { left: Math.round(sp.duration), x: +(1 + sp.x).toFixed(3), reserve: +sp.reserve.toFixed(3) };
      H.mp = Math.min(H.mp, heroD(H).mp);
      ev.push({ t: 'good', msg: `A mana aura: your spells do ${Math.round(sp.x * 1000) / 10}% more, and ${Math.round(sp.reserve * 100)}% of your mana is held back, for ${bf.aura.left} moves.` });
    }
    else if (k === 'fireHeart') {
      bf.heart = { left: Math.round(sp.duration), save: +sp.save.toFixed(3), hot: +sp.hot.toFixed(3) };
      ev.push({ t: 'good', msg: `A fire heart: fire spells cost ${Math.round(sp.save * 100)}% less and do ${Math.round(sp.hot * 100)}% more damage, for ${bf.heart.left} moves.` });
    }
    else if (k === 'ice2') {
      bf.ice2 = { left: Math.round(sp.duration), armour: Math.round(sp.armour), radius: Math.round(sp.radius), chill: Math.round(sp.chill) };
      ev.push({ t: 'good', msg: `Ice armor 2: +${bf.ice2.armour} armour, and a frost aura chills every monster within ${bf.ice2.radius} tile${bf.ice2.radius > 1 ? 's' : ''} of you, for ${bf.ice2.left} moves.` });
    }
    // Both armours at once, marked `deep`: nothing lesser replaces them, and
    // the shell takes the whole of the hit that breaks it (hitHero).
    else if (k === 'ice3') {
      const n = iceShell(H, sp), left = Math.round(sp.duration);
      bf.ice = { left, absorb: n, max: n, deep: true };
      bf.ice2 = { left, armour: Math.round(sp.armour), radius: Math.round(sp.radius), chill: Math.round(sp.chill), deep: true };
      ev.push({ t: 'good', msg: `Ice armor 3: the next ${n} damage is soaked, and all of the hit that breaks it; +${bf.ice2.armour} armour, and a frost aura out to ${bf.ice2.radius} tiles, for ${left} moves.` });
    }
    else if (k === 'ice') { const n = iceShell(H, sp); bf.ice = { left: Math.round(sp.duration), absorb: n, max: n }; ev.push({ t: 'good', msg: `Ice armor: the next ${n} damage is soaked, for ${Math.round(sp.duration)} moves.` }); }
    else if (k === 'stalk') {
      bf.stalk = { left: Math.round(sp.duration), cut: Math.round(sp.cut), dodge: sp.dodge };
      ev.push({ t: 'good', msg: `You move quietly: sleeping monsters notice you ${bf.stalk.cut} tiles nearer (never at your side), and you dodge ${Math.round(sp.dodge * 100)}% more, for ${bf.stalk.left} moves.` });
    }
    else if (k === 'counter') {
      bf.counter = { left: Math.round(sp.duration), power: +sp.power.toFixed(3), spread: sp.spread };
      ev.push({ t: 'good', msg: `Your blade answers: every blow you dodge beside you is struck back at ${Math.round(sp.power * 100)}% of your weapon, for ${bf.counter.left} moves.` });
    }
    else if (k === 'bridge') {
      // A recast replaces the last, as Mana Aura's does.
      bf.bridge = { left: Math.round(sp.duration), share: +sp.share.toFixed(3), reserve: +sp.reserve.toFixed(3) };
      H.mp = Math.min(H.mp, heroD(H).mp);
      const st = heroD(H).stats;
      ev.push({ t: 'good', msg: `A whetted mind: Strength and Intelligence each count as at least ${Math.round(sp.share * 100)}% of the other (now ${st.str} and ${st.int}), and ${Math.round(sp.reserve * 100)}% of your mana is held back, for ${bf.bridge.left} moves.` });
    }
    else if (k === 'tailwind') {
      bf.tailwind = { left: Math.round(sp.duration), astray: +sp.astray.toFixed(3) };
      ev.push({ t: 'good', msg: `A tailwind: a step costs you half a turn, and ${Math.round(sp.astray * 100)}% of arrows go astray, for ${bf.tailwind.left} moves.` });
    }
    view(s);
  }

  // What Mana Aura multiplies a spell's damage by (1 without it).
  const auraX = (H) => (H && H.buffs && H.buffs.aura && H.buffs.aura.x) || 1;
  // A spell's damage multiplier: Intelligence, the school's gear, the aura.
  // A shrine's Might too.
  const spellMult = (H, school) => (heroD(H).spellX + (kit(H)[school + 'X'] || 0)) * auraX(H) * mightX(H);

  // Thundercloud (storm II): one at a time; a recast moves it and renews
  // it. `clock` banks the turns as they pass (a Tailwind step is half).
  // It strikes the moment it is cast (Tom, 2026-12-19: "when it is
  // summoned, it immediately fires"), and that strike is its first turn:
  // the cast's own turn banks no time (`skip`), so it is never two strikes
  // on one turn and the strikes over its life are as many as before, only
  // the first one sooner. Before, the first came when the clock reached a
  // whole turn, at the end of the cast's turn if the cast took one, but a
  // hasted cast takes less, and then nothing fell until a later action.
  // A recast every turn is still a strike a turn, now at the cast.
  function cloudCast(s, k, a, ev) {
    const H = s.hero, sp = spell(s.mastery, k), moved = !!s.cloud;
    H.mp -= castCost(s, k);
    s.cloud = { x: a.x, y: a.y, left: Math.round(sp.turns), clock: 0, skip: true };
    ev.push({ t: 'splash', at: [a.x, a.y], r: sp.radius, color: sp.color });
    ev.push({ t: 'good', msg: `${moved ? 'The thundercloud moves' : 'A thundercloud gathers'}${a.x === H.x && a.y === H.y ? ' over your head' : ''}: up to ${sp.strikes || 1} strikes a turn under it, each on a different monster, for ${s.cloud.left} turns.` });
    s.cloud.left--; cloudStrike(s, ev);
  }
  // Each whole turn that passes: one strike on a monster under the cloud
  // (within radius + 0.5, Explosion's circle; walls do not shelter, the
  // strike comes from above), at random, and a turn off its life. No shock (Tom: more than
  // one source of it multiplies a small chance into a lock). A turn with
  // nothing under it is still spent.
  function cloudTurn(s, ev, t) {
    const c = s.cloud;
    if (!c) return;
    // The cast's own turn was its first strike (cloudCast): bank nothing.
    if (c.skip) { delete c.skip; } else c.clock += t;
    while (c.clock >= 1 - 1e-9 && c.left > 0 && s.cloud) {
      c.clock -= 1; c.left--;
      cloudStrike(s, ev);
    }
    if (c.left <= 0) { delete s.cloud; ev.push({ t: 'muted', msg: 'The thundercloud spends itself.' }); }
  }
  // A turn's strikes: up to `strikes` different monsters under the cloud,
  // drawn at random, each struck once (2026-12-20; one before). A lone
  // monster takes one, as it always did. A mastery hit for each, as every
  // other spell counts one for each monster it strikes.
  function cloudStrike(s, ev) {
    const c = s.cloud, H = s.hero, sp = spell(s.mastery, 'cloud'), X = spellMult(H, sp.school), pi = pierceOf(H, sp.school);
    const under = s.mons.filter((m) => euclid(m, c) <= sp.radius + 0.5);
    for (let n = 0; n < (sp.strikes || 1) && under.length; n++) {
      const m = under.splice(Math.floor(s.rand() * under.length), 1)[0];
      if (m.hp <= 0) continue;
      ev.push({ t: 'bolt', from: [m.x, m.y - 2], to: [m.x, m.y], color: sp.color });
      const raw = Math.max(1, Math.round((sp.power + (s.rand() * 2 - 1) * sp.spread) * X));
      const rs = resist(m, raw, sp.school, pi);
      hurt(s, m, rs.dmg, ev, 'The thundercloud', rs.note, sp.school);
      addHit(s, 'cloud', ev);
      for (const u of learners(s, 'cloud')) addHit(s, u, ev);
    }
  }

  // Frozen Field's arms (cold II): Ice Burst's, if this hero knows it; the
  // Field's own ring (1) otherwise.
  const armsOf = (s) => {
    const H = s.hero;
    return s.mastery.iceBurst && (!H.spells || H.spells.includes('iceBurst')) ? Math.round(spell(s.mastery, 'iceBurst').arms) : 1;
  };
  // What Ice Burst would do now: the blocks in a clear line from you, and
  // every monster beside one (once, however many touch it). Castable
  // only with some. A clear line, not sight: walls block it, the dark does
  // not, as Explosion. "In sight" left a snowflake's diagonal tips (4.2
  // tiles out) unburst past a 3-tile torch (found in the browser).
  function iceShards(s) {
    const H = s.hero, blocks = (s.ice || []).filter((b) => !b.door && los(s, H.x, H.y, b.x, b.y));
    return { blocks, struck: s.mons.filter((m) => blocks.some((b) => cheb(m, b) <= 1)) };
  }
  // Ice Burst (cold II): the blocks shatter, the fort is spent, and each
  // monster beside one takes the hit and is chilled.
  function shatter(s, k, ev) {
    const H = s.hero, sp = spell(s.mastery, k), X = spellMult(H, sp.school), pi = pierceOf(H, sp.school);
    const { blocks, struck } = iceShards(s);
    H.mp -= castCost(s, k);
    s.ice = s.ice.filter((b) => !blocks.includes(b));
    for (const b of blocks) ev.push({ t: 'splash', at: [b.x, b.y], r: 1, color: sp.color });
    ev.push({ t: 'good', msg: `Your ice bursts: ${blocks.length} block${blocks.length === 1 ? '' : 's'} shatter${blocks.length === 1 ? 's' : ''}.` });
    let chilled = 0;
    const thick = blocks.filter((b) => b.deep);
    for (const m of struck) {
      // Beside a glacier's block, twice as much (balance.js glacier).
      const deep = thick.some((b) => cheb(m, b) <= 1);
      const raw = Math.max(1, Math.round((sp.power + (s.rand() * 2 - 1) * sp.spread) * X * (deep ? B.spells.glacier.burst : 1)));
      const rs = resist(m, raw, sp.school, pi);
      hurt(s, m, rs.dmg, ev, sp.name + (deep ? ' (glacier)' : ''), rs.note, sp.school);
      if (m.hp > 0 && rs.effect) { m.chill = Math.max(m.chill || 0, Math.round(sp.chill)); chilled++; }
    }
    if (chilled) ev.push({ t: 'hit', msg: `${chilled === 1 ? 'One is' : `${chilled} are`} chilled: half speed for ${Math.round(sp.chill)} turns.` });
    if (!struck.length) ev.push({ t: 'warn', msg: 'The shards hit nothing.' });
    for (let n = 0; n < struck.length; n++) {
      addHit(s, k, ev);
      for (const u of learners(s, k)) addHit(s, u, ev);
    }
  }
  // Ice Volley (cold II): `shards` shards, one after another, at `first`
  // (the monster its flight struck). A shard that finds its target dead
  // flies on to the monster you can see (or sense) nearest where it fell,
  // in range and a clear line. Shatter: a chilled monster takes `shatter` more, and
  // every shard that lands chills. Returns every monster struck.
  function volley(s, sp, first, ev) {
    const H = s.hero, X = spellMult(H, sp.school), pi = pierceOf(H, sp.school), struck = [];
    let cur = first, last = first;
    for (let i = 0; i < Math.round(sp.shards); i++) {
      if (cur.hp <= 0) {
        // Seen or sensed, as any target may be (2026-12-17).
        const known = sensed(s);
        const next = s.mons.filter((o) => o.hp > 0 && (seesMon(s, o) || known.includes(o)) && euclid(o, H) <= sp.range + 0.5 && los(s, H.x, H.y, o.x, o.y));
        if (!next.length) { ev.push({ t: 'muted', msg: `${Math.round(sp.shards) - i === 1 ? 'The last shard flies' : `${Math.round(sp.shards) - i} shards fly`} on and find nothing.` }); break; }
        next.sort((a, b) => euclid(a, last) - euclid(b, last));
        cur = next[0];
      }
      // The first shard's flight is already drawn (the cast's own bolt).
      if (i) ev.push({ t: 'bolt', from: [H.x, H.y], to: [cur.x, cur.y], color: sp.color });
      const m = cur, name = MT(m).name, brittle = m.chill > 0;
      const raw = Math.max(1, Math.round((sp.power + (s.rand() * 2 - 1) * sp.spread) * X * singleX(H, sp) * (brittle ? 1 + sp.shatter : 1)));
      const rs = resist(m, raw, sp.school, pi);
      hurt(s, m, rs.dmg, ev, sp.name + (brittle ? ' (shatter)' : ''), rs.note, sp.school);
      if (!struck.includes(m)) struck.push(m);
      last = m;
      if (m.hp > 0 && rs.effect) {
        if (!(m.chill > 0)) ev.push({ t: 'hit', msg: `The ${name} is chilled: ${slowSaid(m)} for ${Math.round(sp.chill)} turns.` });
        m.chill = Math.max(m.chill || 0, Math.round(sp.chill));
      }
    }
    return struck;
  }

  // Explosion (arcane II): everything within `radius` that you can see is
  // hit, the damage falling off with distance (full at 1, half at 2, a
  // third at 3...), then pushed straight away from you, furthest first so
  // the near ones have somewhere to go. A monster stopped by a wall, ice,
  // another monster or the merchant takes `slam` of its hit again, and so
  // does a monster it was knocked into.
  function burst(s, k, ev) {
    const H = s.hero, sp = spell(s.mastery, k), X = spellMult(H, sp.school), pi = pierceOf(H, sp.school);
    H.mp -= castCost(s, k);
    ev.push({ t: 'splash', at: [H.x, H.y], r: sp.radius, color: sp.color });
    const struck = s.mons.filter((m) => euclid(m, H) <= sp.radius + 0.5 && los(s, H.x, H.y, m.x, m.y));
    const took = new Map();
    for (const m of struck) {
      // Full beside you, sp.edge at the radius, evenly between (2026-12-18;
      // was 1 / distance, which made radius points nearly worthless).
      const far = Math.max(1, Math.round(euclid(m, H))), R0 = Math.max(1, sp.radius);
      const share = R0 <= 1 ? 1 : Math.max(sp.edge, 1 - (1 - sp.edge) * (far - 1) / (R0 - 1));
      const raw = Math.max(1, Math.round((sp.power + (s.rand() * 2 - 1) * sp.spread) * X * share));
      const rs = resist(m, raw, sp.school, (sp.bypass || 0) + pi);
      took.set(m, rs.dmg);
      hurt(s, m, rs.dmg, ev, sp.name, rs.note, sp.school);
    }
    const blocked = (x, y) => wall(s, x, y) || iceAt(s, x, y) || (x === H.x && y === H.y)
      || (s.merchant && s.merchant.x === x && s.merchant.y === y) || (s.captive && s.captive.x === x && s.captive.y === y);
    for (const m of struck.filter((o) => o.hp > 0).sort((a, b) => euclid(b, H) - euclid(a, H))) {
      if (m.hp <= 0) continue;
      const n = MT(m).fixed ? 0 : Math.round(MT(m).heavy || MT(m).boss ? sp.pushHeavy : sp.push), dx = Math.sign(m.x - H.x), dy = Math.sign(m.y - H.y);
      let moved = 0, into = null;
      const from = [m.x, m.y];
      while (moved < n) {
        const nx = m.x + dx, ny = m.y + dy, o = monAt(s, nx, ny);
        if (o) { into = o; break; }
        if (blocked(nx, ny)) { into = 'wall'; break; }
        m.x = nx; m.y = ny; moved++;
        // Thrown into your own firewall: burned as it goes by.
        singe(s, m, ev);
        if (m.hp <= 0) break;
      }
      // A streak from where it stood to where it landed: a fast monster
      // walks most of a push back before the map is drawn again, so
      // without it the push was never seen (Tom: "nothing moved").
      if (moved) ev.push({ t: 'bolt', from, to: [m.x, m.y], color: sp.color }, { t: 'hit', msg: `The ${MT(m).name} is thrown back ${moved} tile${moved > 1 ? 's' : ''}.` });
      if (into && sp.slam > 0) {
        const hit = Math.max(1, Math.round(took.get(m) * sp.slam)), what = into === 'wall' ? 'into the wall' : `into the ${MT(into).name}`;
        hurt(s, m, hit, ev, 'The slam', what, sp.school);
        if (into !== 'wall' && s.mons.includes(into)) hurt(s, into, hit, ev, 'The slam', `the ${MT(m).name} knocked into it`, sp.school);
      }
    }
    // A hit for every monster struck, as any area spell.
    for (let n = 0; n < struck.length; n++) {
      addHit(s, k, ev);
      for (const u of learners(s, k)) addHit(s, u, ev);
    }
    if (!struck.length) ev.push({ t: 'warn', msg: `The ${sp.name} hits nothing.` });
  }

  // ---- tier 3 (balance.js, Fire III) ----
  // What lasts on the ground keeps its own time: `clock` banks the turns as
  // they pass, `left` how many are still to come, and `skip` is the turn it
  // was cast on, which banks none (as Thundercloud's). How many whole turns
  // have come round since it was last asked.
  function beats(o, t) {
    if (o.skip) o.skip = false; else o.clock = +(o.clock + t).toFixed(6);
    const n = Math.min(o.left, Math.floor(o.clock + 1e-9));
    o.clock = +(o.clock - n).toFixed(6); o.left -= n;
    return n;
  }
  // A hit of mastery for a monster struck: once a cast for each, however
  // many turns a thing goes on hitting it (`o` remembers whom).
  function taught(s, k, m, ev, o) {
    if (o) { if (o.met.includes(m.id)) return; o.met.push(m.id); }
    addHit(s, k, ev);
    for (const u of learners(s, k)) addHit(s, u, ev);
  }
  // One monster struck by one of them: Intelligence, gear, kindle, Fire
  // Heart, Pierce, and then the burn or the chill it leaves.
  function smite(s, k, sp, m, ev, o) {
    const H = s.hero, fx = fireX(m, sp);
    const raw = Math.max(1, Math.round((sp.power + (s.rand() * 2 - 1) * sp.spread) * spellMult(H, sp.school) * fx * heatOf(H, sp.school)));
    const rs = resist(m, raw, sp.school, (sp.bypass || 0) + pierceOf(H, sp.school));
    taught(s, k, m, ev, o);
    hurt(s, m, rs.dmg, ev, sp.name + (fx > 1 ? ' (kindled)' : ''), rs.note, sp.school);
    if (m.hp <= 0 || !rs.effect) return;
    if (sp.chill) m.chill = Math.max(m.chill || 0, Math.round(sp.chill));
    if (sp.burn) (m.burns = m.burns || []).push({ per: Math.max(1, Math.round(rs.dmg * sp.burn / sp.burnTurns)), left: sp.burnTurns });
  }
  const turnsOf = (n) => `${n} turn${n === 1 ? '' : 's'}`;
  // Everything of tier 3 that is aimed. True if it was one of them.
  function castHigh(s, k, a, ev) {
    const H = s.hero, sp = spell(s.mastery, k), at = { x: a.x, y: a.y };
    if (!['sky', 'wall', 'ground', 'beam', 'gate', 'roll'].includes(sp.travel)) return false;
    const drawn = charged(H, k);
    H.mp = +(H.mp - castCost(s, k)).toFixed(2);
    if (k === 'disint' && !drawn) {
      (H.buffs = H.buffs || {}).charge = { left: sp.hold + 1 };
      ev.push({ t: 'good', msg: `You draw the light in. Cast it again to let it go: it will keep ${sp.hold} moves.` });
      return true;
    }
    const { tiles, struck } = flight(s, k, a.x, a.y);
    if (k === 'disint') {
      delete H.buffs.charge;
      ev.push({ t: 'bolt', from: [H.x, H.y], to: tiles[tiles.length - 1], color: sp.color });
      let n = 0;
      for (const [x, y] of tiles) {
        if (shutAt(s, x, y)) { openDoor(s, x, y); n++; }
        else if (soft(s, x, y)) { s.walls[y * s.w + x] = 0; n++; if (s.trees) s.trees = s.trees.filter((i) => i !== y * s.w + x); }
      }
      if (n) ev.push({ t: 'good', msg: `It goes through ${n} tile${n === 1 ? '' : 's'} of wall and leaves the way open.` });
      for (const m of struck) if (m.hp > 0) smite(s, k, sp, m, ev);
      if (!struck.length) ev.push({ t: 'warn', msg: `The ${sp.name} hits nothing.` });
    } else if (k === 'meteor') {
      (s.meteors = s.meteors || []).push({ ...at, left: sp.delay, skip: true });
      ev.push({ t: 'good', msg: `Something bright starts to fall. It lands in ${turnsOf(sp.delay)}.` });
    } else if (k === 'firewall') {
      s.firewall = { tiles, left: Math.round(sp.turns) - 1, clock: 0, skip: true, met: [], burnt: [] };
      ev.push({ t: 'good', msg: `A wall of fire, ${tiles.length} tiles of it, for ${turnsOf(Math.round(sp.turns))}.` });
      scorch(s, sp, { x: tiles[0][0], y: tiles[0][1] }, struck, ev, tiles);
      for (const m of s.mons.slice()) singe(s, m, ev);
    } else if (k === 'blizzard') {
      s.blizzard = { ...at, left: Math.round(sp.turns) - 1, clock: 0, skip: true, met: [] };
      ev.push({ t: 'splash', at: [a.x, a.y], r: sp.radius, color: sp.color }, { t: 'good', msg: `A blizzard: everything in it is hit and chilled each turn, for ${turnsOf(Math.round(sp.turns))}.` });
      for (const m of struck) if (m.hp > 0) smite(s, k, sp, m, ev, s.blizzard);
    } else if (k === 'well') {
      // Its first pull comes after the monsters have moved (haul), so the
      // clock starts with a turn already on it.
      s.well = { ...at, left: Math.round(sp.turns), clock: 1, skip: true, met: [] };
      ev.push({ t: 'splash', at: [a.x, a.y], r: sp.radius, color: sp.color }, { t: 'good', msg: `The floor leans toward one spot: everything near it is dragged in and crippled, for ${turnsOf(Math.round(sp.turns))}.` });
    } else if (k === 'glacier') {
      let n = 0, held = 0;
      for (const [x, y] of tiles) if (freeAt(s, x, y)) { (s.ice = s.ice || []).push({ x, y, left: Math.round(sp.melt), hits: Math.round(sp.blows), deep: true }); n++; }
      for (const m of struck) if (m.awake && resist(m, 1, 'cold').effect) { m.chill = Math.max(m.chill || 0, Math.round(sp.chill)); held++; }
      ev.push({ t: 'splash', at: [a.x, a.y], r: sp.radius, color: sp.color }, { t: 'good', msg: `A glacier: ${n} blocks, for ${turnsOf(Math.round(sp.melt))}${held ? `, and ${held === 1 ? 'one monster' : `${held} monsters`} chilled inside it` : ''}. Ice Burst does twice as much beside them.` });
    } else if (k === 'door') {
      s.ice = (s.ice || []).filter((b) => !tiles.some(([x, y]) => x === b.x && y === b.y));
      for (const [x, y] of tiles) s.ice.push({ x, y, left: Math.round(sp.turns), hits: 1, door: true });
      ev.push({ t: 'good', msg: `A door of force, ${turnsOf(Math.round(sp.turns))}: you and your spells go through it, and nothing else does.` });
    } else if (k === 'ball') {
      const b = { tiles: [[H.x, H.y], ...tiles], i: 0, dir: 1, v: Math.round(sp.speed), left: sp.turns - 1, clock: 0, skip: true, met: [] };
      (s.balls = s.balls || []).push(b);
      ev.push({ t: 'good', msg: `Ball lightning rolls away from you, for ${turnsOf(sp.turns)}.` });
      rollOn(s, b, ev);
    }
    return true;
  }
  // A monster in the firewall, standing or walking: once a turn each.
  function singe(s, m, ev) {
    const w = s.firewall;
    if (!w || m.hp <= 0 || w.burnt.includes(m.id) || !w.tiles.some(([x, y]) => x === m.x && y === m.y)) return;
    w.burnt.push(m.id);
    smite(s, 'firewall', spell(s.mastery, 'firewall'), m, ev, w);
  }
  // A turn of one ball: a zap for everything beside it on every tile it
  // rolls over, told and dealt together. A share of the health it has left,
  // zap by zap, down to `floor` of the whole and no further; so neither
  // Intelligence nor gear moves it, but for Pierce.
  function rollOn(s, b, ev) {
    const sp = spell(s.mastery, 'ball'), n = new Map(), from = b.tiles[b.i];
    for (let i = 0; i < b.v && b.tiles.length > 1; i++) {
      if (b.i + b.dir < 0 || b.i + b.dir >= b.tiles.length) b.dir = -b.dir;
      b.i += b.dir;
      const [x, y] = b.tiles[b.i];
      for (const m of s.mons) if (euclid(m, { x, y }) <= sp.radius + 0.5) n.set(m, (n.get(m) || 0) + 1);
    }
    ev.push({ t: 'bolt', from, to: b.tiles[b.i], color: sp.color });
    for (const [m, zaps] of n) {
      if (m.hp <= 0) continue;
      const over = m.hp - Math.ceil(m.max * sp.floor);
      if (over <= 0) {
        // Said once a ball, or it looks like a miss.
        if (!b.told) { b.told = true; ev.push({ t: 'muted', msg: `The ball rolls past the ${MT(m).name}: it takes nothing from what is down to ${Math.round(sp.floor * 100)}% health.` }); }
        continue;
      }
      const rs = resist(m, Math.max(1, Math.round(m.hp * (1 - Math.pow(1 - sp.pct * (MT(m).boss ? sp.bossX : 1), zaps)))), 'storm', pierceOf(s.hero, 'storm'));
      taught(s, 'ball', m, ev, b);
      hurt(s, m, Math.min(rs.dmg, over), ev, sp.name + (zaps > 1 ? ` (${zaps} zaps)` : ''), rs.note, 'storm');
    }
  }
  // The end of your action, before the monsters': what falls, burns, blows
  // and rolls.
  function highTurn(s, ev, t) {
    for (const q of (s.meteors || []).slice()) {
      if (q.skip) { q.skip = false; continue; }
      q.left = +(q.left - t).toFixed(6);
      if (q.left > 1e-9) continue;
      s.meteors = s.meteors.filter((o) => o !== q);
      const sp = spell(s.mastery, 'meteor'), struck = s.mons.filter((m) => euclid(m, q) <= sp.radius + 0.5);
      ev.push({ t: 'splash', at: [q.x, q.y], r: sp.radius, color: sp.color }, { t: 'warn', msg: `The meteor lands${struck.length ? '' : ', on nothing'}.` });
      scorch(s, { ...sp, splash: sp.radius }, q, struck, ev, []);
      for (const m of struck) if (m.hp > 0) smite(s, 'meteor', sp, m, ev);
    }
    const w = s.firewall;
    if (w) {
      for (let n = beats(w, t); n > 0; n--) { w.burnt = []; for (const m of s.mons.slice()) singe(s, m, ev); }
    }
    const z = s.blizzard;
    if (z) {
      const sp = spell(s.mastery, 'blizzard');
      for (let n = beats(z, t); n > 0; n--) for (const m of s.mons.filter((o) => euclid(o, z) <= sp.radius + 0.5)) smite(s, 'blizzard', sp, m, ev, z);
      if (z.left <= 0) { s.blizzard = null; ev.push({ t: 'muted', msg: 'The blizzard blows itself out.' }); }
    }
    // As many as you have thrown, each on its own way and its own clock.
    for (const b of (s.balls || []).slice()) {
      for (let n = beats(b, t); n > 0; n--) rollOn(s, b, ev);
      if (b.left <= 0) { s.balls = s.balls.filter((o) => o !== b); ev.push({ t: 'muted', msg: s.balls.length ? 'A ball of lightning goes out.' : 'The ball of lightning goes out.' }); }
    }
  }
  // After the monsters have moved: the well takes back what they walked.
  // The nearest first, so that they pack round the middle.
  function haul(s, ev, t) {
    // A firewall's last turn is over once they have walked it too.
    if (s.firewall && s.firewall.left <= 0) { s.firewall = null; ev.push({ t: 'muted', msg: 'The wall of fire burns down.' }); }
    const w = s.well;
    if (!w) return;
    const sp = spell(s.mastery, 'well');
    for (let n = beats(w, t); n > 0; n--) {
      for (const m of s.mons.filter((o) => euclid(o, w) <= sp.radius + 0.5 && los(s, w.x, w.y, o.x, o.y)).sort((a, b) => euclid(a, w) - euclid(b, w))) {
        const T = MT(m);
        taught(s, 'well', m, ev, w); wake(s, m, ev, false);
        m.crippled = Math.max(m.crippled || 0, sp.cripple);
        for (let i = T.boss || T.fixed ? 0 : T.heavy ? sp.heavy : sp.pull; i > 0 && m.hp > 0; i--) {
          const to = N8.map(([a, b]) => ({ x: m.x + a, y: m.y + b })).filter((q) => freeAt(s, q.x, q.y) && euclid(q, w) < euclid(m, w) - 1e-9).sort((a, b) => euclid(a, w) - euclid(b, w))[0];
          if (!to) break;
          m.x = to.x; m.y = to.y; singe(s, m, ev);
        }
      }
    }
    if (w.left <= 0) { s.well = null; ev.push({ t: 'muted', msg: 'The floor is level again.' }); }
  }
  // A force door between two places: a tile of it on the line, both ways of
  // drawing it, since a shot takes whichever is clear.
  const barred = (s, a, b) => (s.ice || []).some((q) => q.door) && path(s, a.x, a.y, b.x, b.y).slice(1, -1).some(([x, y]) => (iceAt(s, x, y) || {}).door);
  // Phoenix Heart, once a dive (the page clears H.ashes in town). Only a
  // hero who has it: H.spells unset is a test's, who has everything.
  const rises = (H) => !!H.spells && H.spells.includes('phoenix') && !H.ashes;

  // Shadow Leap (shadow II): the tiles from you toward (x, y), the target
  // included, up to it: you stop before a wall, ice, the merchant or a
  // captive, and beside the first monster, which is struck. `land` is
  // where you end up (your own tile if the first step is blocked).
  function leapPath(s, x, y) {
    const H = s.hero;
    let land = [H.x, H.y], hit = null;
    for (const [tx, ty] of path(s, H.x, H.y, x, y).slice(1)) {
      if (wall(s, tx, ty) || iceAt(s, tx, ty) || (s.merchant && s.merchant.x === tx && s.merchant.y === ty) || (s.captive && s.captive.x === tx && s.captive.y === ty)) break;
      const m = monAt(s, tx, ty);
      if (m) { hit = m; break; }
      land = [tx, ty];
    }
    return { land, hit };
  }
  // Every monster a landing reaches but the one leapt at (2026-12-20): a
  // circle, as a splash is, and nothing behind a wall.
  const leapAround = (s, land, hit, r) => s.mons.filter((m) => m !== hit && m.hp > 0 && Math.hypot(m.x - land[0], m.y - land[1]) <= r + 0.5 && los(s, land[0], land[1], m.x, m.y));
  function leap(s, k, a, ev) {
    const H = s.hero, sp = spell(s.mastery, k), { land, hit } = leapPath(s, a.x, a.y);
    const far = Math.max(Math.abs(land[0] - H.x), Math.abs(land[1] - H.y));
    if (far) ev.push({ t: 'bolt', from: [H.x, H.y], to: land, color: sp.color });
    H.x = land[0]; H.y = land[1]; s.trading = false;
    pickUp(s, ev);
    // Who the landing reaches, taken before the strike: a monster the
    // strike kills or splits does not change who the landing meets.
    const by = sp.around ? leapAround(s, land, hit, sp.aroundR) : [];
    H.slip = sp.slip;
    // The strike comes before anything sees you land: a sleeper is still
    // asleep, so unaware counts.
    if (hit) strike(s, k, { x: hit.x, y: hit.y }, ev);
    else { H.mp -= castCost(s, k); ev.push({ t: 'good', msg: `You leap through the shadows, ${far} tile${far === 1 ? '' : 's'}.` }); }
    // The landing (2026-12-20): every other monster it reaches takes
    // `around` of the leap's power, no weakness, armour ignored as the
    // strike's is; a mastery hit for each, as for any monster struck.
    if (by.length) ev.push({ t: 'splash', at: [H.x, H.y], r: sp.aroundR, color: sp.color });
    const melee = heroD(H).melee, pi = pierceOf(H, sp.school);
    for (const m of by) {
      if (m.hp <= 0) continue;
      const x = sp.power * sp.around * (1 + (s.rand() * 2 - 1) * sp.spread), E = edge(H, m);
      const rs = resist(m, Math.max(1, melee * x * E.x), 'staff', (sp.bypass || 0) + pi);
      hurt(s, m, rs.dmg, ev, `${sp.name}'s landing`, notes(rs.note, E.note), sp.school);
      addHit(s, k, ev);
      for (const u of learners(s, k)) addHit(s, u, ev);
    }
    view(s);
  }

  // A martial skill (assassination): the weapon's damage, a share of it,
  // varied by spread, cut by armour as the staff is. Exploit adds `debuff`
  // to the share for each weakness, debuffMax at most; Hamstring cripples. An 'area' skill
  // (none at tier 1 since Sweep went; kept for Fan of Knives) strikes
  // everything within reach that you can see.
  function strike(s, k, a, ev) {
    const H = s.hero, sp = spell(s.mastery, k), melee = heroD(H).melee;
    H.mp -= castCost(s, k);
    const struck = sp.kind === 'area'
      ? s.mons.filter((m) => euclid(m, H) <= sp.reach && los(s, H.x, H.y, m.x, m.y))
      : [monAt(s, a.x, a.y)].filter(Boolean);
    if (sp.kind === 'area') ev.push({ t: 'splash', at: [H.x, H.y], r: sp.reach - 0.5, color: sp.color });
    else if (struck.length) ev.push({ t: 'bolt', from: [H.x, H.y], to: [a.x, a.y], color: sp.color });
    const ready = struck.length > 0 && riposte(H);
    for (const m of struck) {
      const w = sp.debuff ? weaknesses(m).slice(0, sp.debuffMax != null ? sp.debuffMax : Infinity) : [];
      const x = (sp.power + (sp.debuff || 0) * w.length) * (1 + (s.rand() * 2 - 1) * sp.spread);
      const pi = pierceOf(H, sp.school), E = edge(H, m, ready);
      const rs = resist(m, Math.max(1, melee * x * E.x), 'staff', (sp.bypass || 0) + pi);
      hurt(s, m, rs.dmg, ev, sp.name + (w.length ? ` (${w.join(', ')}: +${Math.round(sp.debuff * w.length * 100)}%)` : ''), notes(rs.note, E.note), sp.school);
      // Exploit's refund (2026-12-17): mana back when the strike kills.
      if (sp.refund > 0 && m.hp <= 0) {
        const max = heroD(H).mp, back = Math.min(sp.refund, Math.max(0, max - H.mp));
        if (back > 0) { H.mp = +(H.mp + back).toFixed(1); ev.push({ t: 'good', msg: `${sp.name} kills: +${back} mana back.` }); }
      }
      // Hamstring: crippled, half speed; a fresh one replaces a shorter one.
      if (sp.cripple && m.hp > 0) {
        m.crippled = Math.max(m.crippled || 0, Math.round(sp.cripple));
        ev.push({ t: 'hit', msg: `The ${MT(m).name} is crippled: ${slowSaid(m)} for ${m.crippled} turns.` });
      }
    }
    // A hit for every monster struck, and for the school's utility skills.
    for (let n = 0; n < struck.length; n++) {
      addHit(s, k, ev);
      for (const u of learners(s, k)) addHit(s, u, ev);
    }
    if (!struck.length) ev.push({ t: 'warn', msg: `${sp.name} hits nothing.` });
  }

  // One hero action. Returns events (log lines, flights to draw). An action
  // that cannot happen (into a wall, out of range) spends no turn.
  //   move {dx, dy}: step, or bump a monster with the staff
  //   cast {x, y, spell}
  //   wait
  //   stairs: take the stairs you stand on; sets s.go to 'down' or 'up', and
  //     the page builds the next level (newLevel) from this one.
  function act(s, a) {
    if (s.over) return [];
    const ev = [], H = s.hero;
    // The share of a turn this action takes: a step under Tailwind, half.
    let pace = 1;
    // For the bosses' Artifacts, until endTurn: what is struck now is struck
    // by your own action; whether it was a cast; and whether it was neither a
    // move nor an attack (a wait, a potion, a spell on yourself).
    s.acting = { cast: a.type === 'cast', quiet: a.type === 'wait' || a.type === 'quaff' || (a.type === 'cast' && (B.spells[a.spell] || {}).kind === 'self') };
    if (a.type === 'move') {
      const nx = H.x + a.dx, ny = H.y + a.dy, m = monAt(s, nx, ny);
      // The captive merchant (test 14, Tom): reach him and he opens the
      // portal out where he stood, and goes through first. Takes no turn.
      if (s.captive && nx === s.captive.x && ny === s.captive.y && s.captive.who === 'miner') {
        s.captive = null; s.rescued = 'miner';
        return [{ t: 'r-rare', msg: '"Is it day?" The miner has been sewing in the dark, for something to do: packs, dozens, out of old ore sacks. "Take one. Take one for everybody. I know the way up from here."' }];
      }
      if (s.captive && nx === s.captive.x && ny === s.captive.y && s.captive.who === 'master') {
        s.captive = null; s.rescued = 'master';
        return [{ t: 'r-rare', msg: '"Is that his work you are wearing? Hm. The hands are right. He never let me teach him the last part." The smith\'s old master puts down a hammer worn thin as a spoon. "Well, he will listen now. I know the way up."' }];
      }
      if (s.captive && nx === s.captive.x && ny === s.captive.y && s.captive.who === 'alchemist') {
        s.captive = null; s.rescued = 'alchemist';
        return [{ t: 'r-rare', msg: '"Mind the glass." The alchemist steps over the last of the guards without looking down. "They wanted something for the cold in here, and something for the screaming. I can do better than that for you. I will be at the merchant\'s."' }];
      }
      if (s.captive && nx === s.captive.x && ny === s.captive.y && s.captive.who === 'smith') {
        s.captive = null; s.rescued = 'smith';
        return [{ t: 'r-rare', msg: '"About time someone came through that door." The smith rubs his wrists where the chains were. "They had me forging their blades. I know the way up; go on down, and find me at my anvil in town. I owe your line more than a fair price."' }];
      }
      if (s.captive && nx === s.captive.x && ny === s.captive.y) {
        s.portal = [s.captive.x, s.captive.y]; s.captive = null; s.freed = true;
        return [{ t: 'r-rare', msg: '"You cleared the way down! I thought I would die here." The merchant tears open a portal with a scroll he had saved, and steps through it. "Find me in town: I owe you a shop." The portal stays open for you.' }];
      }
      // Bumping the merchant opens his wares, and takes no turn.
      if (s.merchant && nx === s.merchant.x && ny === s.merchant.y) {
        s.trading = true;
        return [{ t: 'good', msg: 'The merchant spreads out his wares. (Buy from the panel; walk away to stop.)' }];
      }
      s.trading = false;
      if (m) {
        const E = edge(H, m, riposte(H)), rs = resist(m, heroD(H).melee * E.x, 'staff'), max = heroD(H).mp;
        // A staff gives a little mana back for each blow (the caster's use
        // for it: until 2026-12-24 a weapon was four affixes on a stick).
        // Before the blow, so a kill's Drain counts on top of it.
        const back = +Math.min(kit(H).blowMana || 0, Math.max(0, max - H.mp)).toFixed(1);
        if (back > 0) H.mp = +(H.mp + back).toFixed(1);
        hurt(s, m, rs.dmg, ev, `Your ${weaponWord(H)}`, notes(rs.note, E.note, back > 0 && `+${back} mana`), undefined, true);
      }
      // Your own ice does not stop you (2026-12-19): you walk over a block
      // as over floor, and it stays, a wall to them and not to you. (It
      // broke under you before, a turn, and the gap let them in.)
      else if (veinAt(s, nx, ny)) mine(s, veinAt(s, nx, ny), ev);
      else if (lodeAt(s, nx, ny)) {
        if (s.lode.layer >= B.lode.pays.length) return [{ t: 'muted', msg: 'There is no more ore in it.', free: true }];
        if (waveOn(s)) return [{ t: 'warn', msg: s.lode.wave.in > 0 ? 'Not with that coming up behind you: the next layer can wait.' : 'Not until the last of them is dead.', free: true }];
        dig(s, ev);
      }
      else if (wayAt(s, nx, ny) >= 0) { if (!blast(s, wayAt(s, nx, ny), ev)) return ev; }
      // Into a shut door: it opens, and that is your turn.
      else if (shutAt(s, nx, ny)) { openDoor(s, nx, ny); ev.push({ t: 'muted', msg: 'You push the door open.' }); view(s); }
      else if (wall(s, nx, ny)) return [];
      // Not yours, it does.
      else if (foeIce(s, nx, ny)) {
        const b = foeIce(s, nx, ny);
        if (--b.hits > 0) ev.push({ t: 'muted', msg: `You hack at the ice: ${b.hits} more.` });
        else { s.ice = s.ice.filter((o) => o !== b); ev.push({ t: 'good', msg: 'You break through the ice.' }); }
      }
      else {
        H.x = nx; H.y = ny;
        if (H.buffs && H.buffs.tailwind) pace = 0.5;
        // Stormstride: the step after a cast, when it is ready.
        else if (H.afterCast && !(H.cool && H.cool.stride > 0) && worn(H, 'stride')) { pace = 0.5; (H.cool = H.cool || {}).stride = worn(H, 'stride'); }
        pickUp(s, ev);
        if (s.shrine && s.shrine.x === nx && s.shrine.y === ny) ev.push({ t: 'good', msg: `A quiet shrine. It offers ${[...s.shrine.offer.map((k) => B.shrine.boons[k].name), 'the way home'].join(', ').replace(/, ([^,]*)$/, ' or $1')}: Enter to choose, or leave it and come back.` });
        // A waystone: touched, the line keeps this depth (the game reads
        // s.touched); said once a level.
        if (s.waystone && s.waystone[0] === nx && s.waystone[1] === ny && !s.touched) {
          s.touched = s.depth;
          ev.push({ t: 'r-rare', msg: `A waystone. It hums under your hand and will remember you: depth ${s.depth} is now an entry on the Dungeons page, for your whole line. Enter here goes to town.` });
        }
      }
    } else if (a.type === 'quaff') {
      // A potion takes the turn.
      const it = B.shop[a.item];
      if (!it || !(H.pack[a.item] > 0)) return [{ t: 'warn', msg: `No ${it ? it.name.toLowerCase() + 's' : 'such potion'} left.`, free: true }];
      const D = heroD(H);
      // The alchemist's: not one you have in you already, nor for what your
      // gear stops as well as anything can.
      if (it.ward) {
        const K = kit(H), more = it.ward.filter((c) => !(H.wards && H.wards[c]) && (K[RES[c]] || 0) < I.resistCap);
        if (!more.length) return [{ t: 'warn', msg: it.ward.some((c) => H.wards && H.wards[c]) ? 'That one is still working.' : `You already resist ${it.ward.join(', ')} as well as anyone can.`, free: true }];
        for (const c of more) (H.wards = H.wards || {})[c] = it.resist;
      }
      H.pack[a.item]--;
      // Scroll of Mapping (test 12).
      if (it.kind === 'scroll') {
        mapAll(s);
        ev.push({ t: 'good', msg: `You read a scroll of mapping: the whole level is drawn on your map. ${H.pack[a.item]} left.` });
        endTurn(s, ev);
        return ev;
      }
      if (it.hp) H.hp = Math.min(D.hp, H.hp + it.hp);
      if (it.hp && H.poison) { delete H.poison; ev.push({ t: 'good', msg: 'The poison is gone.' }); }
      if (it.mp) H.mp = Math.min(D.mp, H.mp + it.mp);
      ev.push({ t: 'good', msg: `You drink a ${it.name.toLowerCase()}: ${it.note}. ${H.pack[a.item]} left.` });
    } else if (a.type === 'cast') {
      const k = a.spell || 'bolt';
      const why = castBlock(s, a.x, a.y, k);
      if (why) return [{ t: 'warn', msg: why, free: true }];
      // Quicken: every way of casting ends in endTurn, which counts this one
      // or lets it take no time.
      s.quickly = quickens(H, k) ? (instant(H, k) ? 'free' : 'counts') : null;
      if (B.spells[k].kind === 'self') {
        // Lasting spells: every buff with a duration lasts longer.
        const sp0 = spell(s.mastery, k), sp = sp0.duration ? { ...sp0, duration: sp0.duration * lastX() } : sp0;
        H.mp -= castCost(s, k);
        selfCast(s, k, sp, ev);
        endTurn(s, ev);
        return ev;
      }
      if (B.spells[k].travel === 'leap') {
        const free = freeCast(H, k);
        leap(s, k, a, ev);
        if (free) (H.cool = H.cool || {})[k] = worn(H, LENT[k]);
        endTurn(s, ev);
        return ev;
      }
      if (B.spells[k].martial) { strike(s, k, a, ev); endTurn(s, ev); return ev; }
      if (B.spells[k].kind === 'area') { (B.spells[k].fromIce ? shatter : burst)(s, k, ev); endTurn(s, ev); return ev; }
      // Blink (test 11): you, moved. Paid like any cast; takes the turn.
      if (B.spells[k].kind === 'move') {
        const sp = spell(s.mastery, k);
        H.mp -= castCost(s, k);
        ev.push({ t: 'bolt', from: [H.x, H.y], to: [a.x, a.y], color: sp.color });
        const far = Math.round(euclid(H, { x: a.x, y: a.y }));
        H.x = a.x; H.y = a.y; s.trading = false;
        ev.push({ t: 'good', msg: `You blink ${far} tile${far > 1 ? 's' : ''}.` });
        // Blink 2: what stands beside where you land loses its next action,
        // as from any shock: never two running, and not a storm's own.
        if (sp.phases) {
          const by = s.mons.filter((m) => cheb(m, H) === 1 && !m.shockRest && resist(m, 1, 'storm').effect);
          for (const m of by) { m.shocked = true; m.quiet = true; wake(s, m, ev, false); delete m.quiet; }
          if (by.length) ev.push({ t: 'hit', msg: `The air cracks round you: ${by.length === 1 ? `the ${MT(by[0]).name} loses its` : `${by.length} monsters lose their`} next action.` });
        }
        pickUp(s, ev);
        view(s);
        endTurn(s, ev);
        return ev;
      }
      if (B.spells[k].travel === 'cloud') { cloudCast(s, k, a, ev); endTurn(s, ev); return ev; }
      if (castHigh(s, k, a, ev)) { endTurn(s, ev); return ev; }
      const { sp, end, struck: first, mult: firstMult, tiles } = flight(s, k, a.x, a.y);
      let struck = first, mult = firstMult;
      H.mp -= castCost(s, k);
      ev.push({ t: 'bolt', from: [H.x, H.y], to: end, color: sp.color });
      if (sp.splash) ev.push({ t: 'splash', at: end, r: sp.splash, color: sp.color });
      // Chain Lightning: from the first struck, `jumps` more, each to a
      // random monster within jumpRange of the last that it can see, never
      // one already struck. Full damage each (Tom: no loss per jump).
      if (sp.jumps && struck.length) {
        struck = [struck[0]];
        for (let j = 0; j < Math.round(sp.jumps); j++) {
          const last = struck[struck.length - 1];
          const next = s.mons.filter((o) => !struck.includes(o) && euclid(o, last) <= sp.jumpRange + 0.5 && los(s, last.x, last.y, o.x, o.y));
          if (!next.length) break;
          const o = next[Math.floor(s.rand() * next.length)];
          ev.push({ t: 'bolt', from: [last.x, last.y], to: [o.x, o.y], color: sp.color });
          struck.push(o);
        }
        mult = struck.map(() => 1);
      }
      // Lightning, grounded: one monster struck takes all the charge.
      const grounded = sp.grounded && struck.length === 1;
      if (grounded) mult = [1 + sp.grounded];
      // Ice Volley: its shards, struck in its own way (volley).
      if (sp.shards) struck = struck.length ? volley(s, sp, struck[0], ev) : [];
      scorch(s, sp, { x: end[0], y: end[1] }, struck, ev, tiles);
      if (struck.length) {
        if (!sp.shards) struck.forEach((m, i) => {
          const name = MT(m).name;
          // Storm: shock (lose the next action, and no cry) and Static's
          // silence (no cry) are rolled before the hit wakes it.
          let shocked = false;
          if (sp.school === 'storm' && resist(m, 1, 'storm').effect) {
            // Rested (2026-12-19): one that has just lost an action to
            // shock is not shocked again until it has acted.
            shocked = s.rand() < (sp.shock ?? B.storm.shock) && !m.shockRest;
            m.quiet = shocked || s.rand() < (sp.silence || 0);
            if (m.quiet && !m.awake) ev.push({ t: 'hit', msg: `The ${name} wakes without a sound.` });
          }
          if (sp.kind === 'control') {
            // Freeze: no damage; the hold wakes it, as any hit would. A
            // cold monster shrugs it off (its own element's effect).
            wake(s, m, ev, false);
            if (!resist(m, 1, sp.school).effect) { ev.push({ t: 'warn', msg: `The ${name} shrugs off the ${sp.name.toLowerCase()}: cold is its own element.` }); return; }
            m.frozen = Math.max(m.frozen || 0, Math.round(sp.hold));
            ev.push({ t: 'hit', msg: `The ${name} is frozen in place for ${m.frozen} turns.` });
            return;
          }
          const fx = fireX(m, sp);
          // Gear (test 12): a school's prefix adds to that school's spells.
          const roll = (sp.power + (s.rand() * 2 - 1) * sp.spread) * spellMult(H, sp.school);
          // Ignite (fire II): the burn it has left, `ignite` times over, now;
          // its burns end. The burn is already in damage, so it is added
          // after the multiplier; kindle and Fire Heart count on all of it
          // (the burn was heated when set: cashed, it is heated again, as
          // kindle already did; the multiplier was priced with it).
          const cashed = sp.ignite ? burnLeft(m) : 0;
          if (sp.ignite) { m.burns = []; if (cashed) ev.push({ t: 'hit', msg: `The ${name}'s burns flare: ${Math.round(cashed)} of burn, x${+sp.ignite.toFixed(2)}, at once.` }); }
          const raw = Math.max(1, Math.round((roll + (sp.ignite || 0) * cashed) * mult[i] * fx * heatOf(H, sp.school) * singleX(H, sp, struck.length)));
          // A spell's own bypass (Lance, half: 2026-12-17) adds to an epic's
          // Pierce, as Exploit's does (strike).
          const pi = pierceOf(H, sp.school);
          const rs = resist(m, raw, sp.school, (sp.bypass || 0) + pi), dmg = rs.dmg;
          hurt(s, m, dmg, ev, sp.name + (fx > 1 ? ' (kindled)' : '') + (grounded ? ' (grounded)' : ''), rs.note, sp.school);
          delete m.quiet;
          if (m.hp <= 0 || !rs.effect) return;
          if (shocked) { m.shocked = true; ev.push({ t: 'hit', msg: `The ${name} is shocked: it loses its next action.` }); }
          // Chill: a fresh chill replaces a weaker one, never stacks.
          if (sp.chill) {
            m.chill = Math.max(m.chill || 0, Math.round(sp.chill));
            ev.push({ t: 'hit', msg: `The ${name} is chilled: ${slowSaid(m)} for ${m.chill} turns.` });
          }
          // Burn: `burn` of this hit again, spread over burnTurns. Burns
          // stack: each fireball adds its own.
          if (sp.burn) {
            const per = Math.max(1, Math.round(dmg * sp.burn / sp.burnTurns));
            (m.burns = m.burns || []).push({ per, left: sp.burnTurns });
            ev.push({ t: 'hit', msg: `The ${name} burns: ${per} a turn for ${sp.burnTurns} turns.` });
          }
          // Kindled: refreshed by each Flame, never stacked.
          if (sp.kindle) {
            m.kindled = sp.kindleTurns; m.kindleX = sp.kindle;
            ev.push({ t: 'hit', msg: `The ${name} is kindled: fire does ${Math.round(sp.kindle * 100)}% more to it for ${sp.kindleTurns} turns.` });
          }
        });
        // A hit for every monster struck (Tom, test 11: a spell that kills a
        // pack in fewer casts should not master slower for it), and the same
        // for each of the school's utility spells (they learn only this way).
        for (let n = 0; n < struck.length; n++) {
          addHit(s, k, ev);
          for (const u of learners(s, k)) addHit(s, u, ev);
        }
      } else ev.push({ t: 'warn', msg: `The ${sp.name} hits nothing.` });
    } else if (a.type === 'stairs') {
      const on = (st) => st && st[0] === H.x && st[1] === H.y;
      if (on(s.stairs.down)) { s.go = 'down'; return [{ t: 'good', msg: `Down the stairs, to depth ${s.depth + 1}.` }]; }
      if (on(s.portal)) { s.go = 'portal'; return [{ t: 'good', msg: 'You step into the portal.' }]; }
      // A shrine asks first: the game shows the offer (s.asks), and the
      // answer comes back as a `boon` action. Neither takes a turn.
      if (s.shrine && on([s.shrine.x, s.shrine.y])) { s.asks = true; return []; }
      if (on(s.waystone)) { s.go = 'town'; s.touched = s.touched || s.depth; return [{ t: 'good', msg: 'You lay a hand on the waystone and think of town.' }]; }
      if (on(s.stairs.up) && s.depth <= DG(s.dungeon).top) { s.go = 'town'; return [{ t: 'muted', msg: 'Up the stairs and out, back to town.' }]; }
      if (on(s.stairs.up)) { s.go = 'up'; return [{ t: 'muted', msg: `Up the stairs, to depth ${s.depth - 1}. It has changed.` }]; }
      return [{ t: 'warn', msg: 'There are no stairs here.', free: true }];
    } else if (a.type === 'boon') {
      const S = s.shrine;
      if (!S || S.x !== H.x || S.y !== H.y) return [];
      if (a.v === 'home') { s.shrine = null; s.go = 'town'; return [{ t: 'good', msg: 'The shrine goes dark, and you are standing somewhere you know.' }]; }
      if (!S.offer.includes(a.v)) return [];
      s.shrine = null; (H.boons = H.boons || {})[a.v] = B.shrine.floors;
      view(s);
      return [{ t: 'r-rare', msg: `${B.shrine.boons[a.v].name}: ${B.shrine.boons[a.v].note}, on this floor and the next. The shrine goes dark.` }];
    } else if (a.type !== 'wait') return [];
    endTurn(s, ev, pace);
    return ev;
  }

  // A conduit out of its reach is a light in the distance: it will never
  // come. Counted, one you woke and left would stop your rest, your run and
  // your mana wherever a line of it reached.
  const tooFar = (s, m) => !!MT(m).fixed && euclid(m, s.hero) > MT(m).range + 0.5;
  // In a fight: an awake monster can see you (a line of sight, at any
  // distance; asleep or lost in the mist does not count).
  // Something underground is always a fight.
  // So is Maelstrom, awake, wherever you hide.
  const inFight = (s) => !!(s.under && s.under.length) || s.mons.some((m) => m.awake && MT(m).casts) || s.mons.some((m) => m.awake && !tooFar(s, m) && los(s, m.x, m.y, s.hero.x, s.hero.y));
  // Your speed now: Dexterity's, halved while a frost bite chills you.
  const heroSpeed = (H) => heroD(H).speed * (H.buffs && H.buffs.chill ? 0.5 : 1);

  // Ice Armor 2's frost aura (cold II): after the monsters move, every
  // awake one within its radius, in a clear line, is chilled. After, not
  // before: a chill set before their turn was worn off in that same turn,
  // so on yours nothing read as chilled, and Ice Volley's shatter and
  // Exploit's weakness never saw it. Set after, it holds through your
  // turn and halves the monster's next. Said only when a monster is newly
  // caught, not every turn it stays beside you.
  function frostAura(s, ev) {
    const H = s.hero, fa = H.buffs && H.buffs.ice2;
    if (!fa) return;
    let fresh = 0;
    for (const m of s.mons) {
      if (!m.awake || euclid(m, H) > fa.radius + 0.5 || !los(s, H.x, H.y, m.x, m.y) || !resist(m, 1, 'cold').effect) continue;
      if (m.auraAt !== s.turn - 1 && !(m.chill > 0)) fresh++;
      m.auraAt = s.turn;
      m.chill = Math.max(m.chill || 0, fa.chill);
    }
    if (fresh) ev.push({ t: 'hit', msg: `Your frost aura chills ${fresh === 1 ? 'a monster' : `${fresh} monsters`}: half speed.` });
  }

  // Chills last a share less with a Hearthstone, one move at the least, so
  // to stand in the Rime Queen's cold is still to be slow.
  const chillFor = (H, n) => Math.max(1, Math.ceil(n * (1 - Math.min(1, worn(H, 'chillCut')))));
  // What gear casts by itself: a Frostguard's Ice Armor 1, as your line has
  // mastered it, every so many turns, whatever is left of the last. An
  // unhurt shell is renewed without a word.
  function gearCasts(s, ev, t) {
    const H = s.hero, every = worn(H, 'freeIce');
    for (const k of Object.keys(H.cool || {})) { H.cool[k] = +(H.cool[k] - t).toFixed(3); if (H.cool[k] <= 0) delete H.cool[k]; }
    if (!every || H.hp <= 0 || (H.cool && H.cool.ice > 0)) return;
    // Never over an Ice Armor 3 that still holds.
    if (H.buffs && H.buffs.ice && H.buffs.ice.deep) return;
    (H.cool = H.cool || {}).ice = every;
    const sp = spell(s.mastery, 'ice'), n = iceShell(H, sp), had = H.buffs && H.buffs.ice;
    (H.buffs = H.buffs || {}).ice = { left: Math.round(sp.duration * lastX()), absorb: n, max: n };
    if (!had || had.absorb < n) ev.push({ t: 'good', msg: `Your Frostguard freezes over: the next ${n} damage is soaked.` });
  }

  // The bosses' Artifacts, at the end of your action: what it spent, and
  // what it earned for the next.
  function settle(s) {
    // Emptied, never deleted: a `delete` on s every action made the engine
    // keep the whole level as a slow lookup table, and every wall asked for
    // paid for it (tests/tpotion.js, 5 seconds, took 38). The hero's, read
    // far less, are only deleted when there.
    const H = s.hero, A = s.acting || {};
    s.acting = null;
    if (H.rallied) H.rally = H.rallied = false;
    if (H.rallyNext) { H.rally = true; H.rallyNext = false; }
    if (A.cast || H.afterCast) H.afterCast = !!A.cast;
    // Asked before the monsters move: a turn spent waiting out of a fight
    // that then begins is not patience.
    if (A.quiet && worn(H, 'patienceX') && inFight(s)) H.still = Math.min(AR.patienceMax, (H.still || 0) + 1); else if (H.still) H.still = 0;
  }

  function endTurn(s, ev, pace = 1) {
    const H = s.hero, quick = s.quickly;
    settle(s);
    s.quickly = null;
    if (quick) H.quick = quick === 'free' ? 0 : (H.quick || 0) + 1;
    // Quicken's free attack: no time passes, for you, for them or for what
    // is on the ground. What it left there has had no turn of its cast to
    // sit out (`skip`), so it goes on with your next action.
    if (quick === 'free') {
      for (const o of [...(s.balls || []), s.cloud]) if (o) o.skip = false;
      ev.push({ t: 'good', msg: 'Quicken: that one took no time and no mana.' });
      view(s);
      fallen(s, ev);
      return;
    }
    const D = heroD(H);
    // Speed (test 8): an action of a hero at speed 1.24 takes 1/1.24 of a
    // turn. Regen and the monsters' energy are paid per turn, so both are
    // scaled by it: speed buys actions, not healing. `pace`: a step under
    // Tailwind is half an action's time.
    const t = pace / heroSpeed(H);
    // Mana: only gear's and Wisdom's trickle in a fight; the pool's share
    // on top out of one (balance.js hero.mpRest).
    // Rounded: ten turns of 1.6 summed to 15.999, which reads "15 / 16".
    H.mp = Math.min(D.mp, +(H.mp + (D.mpRegen + (inFight(s) ? 0 : B.hero.mpRest * D.mp)) * t).toFixed(2));
    // Not from the dead: a wisp's burst can fell you in your own action.
    // Nor while poisoned, but for a Toadstone.
    if (H.hp > 0 && (!H.poison || worn(H, 'toad'))) H.hp = Math.min(D.hp, H.hp + D.hpRegen * t);
    // Utility spells last a number of your actions (paces), not turns.
    for (const [b, v] of Object.entries(H.buffs || {})) {
      if (--v.left > 0) continue;
      delete H.buffs[b];
      if (v.deep) { if (b === 'ice2') ev.push({ t: 'muted', msg: 'Your ice armor 3 thaws: its armour and aura are gone.' }); continue; }
      ev.push({ t: 'muted', msg: { charge: 'The light you drew in goes out, unused.', counter: 'Your blade stops answering.', bridge: 'The edge goes off your mind: your whole pool is yours again.', ice2: 'Your ice armor 2 thaws: its armour and aura are gone.', tailwind: 'The tailwind dies down.', sense: 'Your sense of the monsters fades.', light: 'The ember light goes out.', ice: 'Your ice armor melts away.', chill: 'The chill leaves you.', kindled: 'The fire on you goes out.', stalk: 'You stop stalking.', aura: 'Your mana aura fades: your whole pool is yours again.', heart: 'Your fire heart cools.' }[b] });
    }
    s.turn++; s.run.turns++;
    gearCasts(s, ev, t);
    heroFire(s, ev, t);
    sporeTurn(s, ev, t);
    lodeTurn(s, ev, t);
    // Rusted armour comes back once nothing is after you.
    if (H.rust && !inFight(s)) { H.rust = +(H.rust - B.monsters.rustMite.rusts.per * t).toFixed(3); if (H.rust <= 0) { delete H.rust; ev.push({ t: 'muted', msg: 'The last of the rust flakes off your armour.' }); } }
    cloudTurn(s, ev, t);
    highTurn(s, ev, t);
    monsters(s, ev, t);
    haul(s, ev, t);
    delete H.slip;
    frostAura(s, ev);
    view(s);
    listen(s, ev);
    fallen(s, ev);
  }
  // Whether that killed you: your own cast can, by what a kill lets off.
  function fallen(s, ev) {
    const H = s.hero;
    if (H.hp <= 0 && rises(H)) {
      H.ashes = true; H.hp = Math.round(heroD(H).hp * B.spells.phoenix.back); delete H.burn; delete H.poison;
      ev.push({ t: 'r-rare', msg: `You fall, and get up out of the ashes with ${H.hp} health. Not again this dive.` });
    }
    if (H.hp <= 0) { s.over = 'dead'; ev.push({ t: 'bad', msg: `You fall on depth ${s.depth}.` }); }
  }

  // Running (the page takes the steps, one action each, and stops for what
  // it sees). Rooms and hallways have straight walls, so there a wall that
  // opens beside you is a door and stops you. A cave's or a field's edge
  // opens every other step (Tom, 2026-12-23: "It stops quite suddenly at a
  // lot of edges"): there only coming out of a passage does, and a bump in
  // the way is stepped round, where straight on is rock and a tile beside
  // it is not.
  const rough = (s) => !!s.layout && s.layout !== 'web' && s.layout !== 'cells';
  // The next step of a run, or null where it ends.
  function runStep(s, dx, dy) {
    // Nor into spores, or ground about to go bad.
    const foul = (x, y) => !!sporeAt(s, x, y) || (s.sprouts || []).some((q) => cheb(q, { x, y }) <= q.r);
    const H = s.hero, open = ([a, b]) => !wall(s, H.x + a, H.y + b) && !foul(H.x + a, H.y + b) && !monAt(s, H.x + a, H.y + b) && !foeIce(s, H.x + a, H.y + b);
    if (open([dx, dy])) return [dx, dy];
    if (!rough(s) || monAt(s, H.x + dx, H.y + dy)) return null;
    return (dx && dy ? [[dx, 0], [0, dy]] : dx ? [[dx, -1], [dx, 1]] : [[-1, dy], [1, dy]]).find(open) || null;
  }
  // The walls either side of a run, and whether going from `was` to `now`
  // is a reason to stop.
  const runSides = (s, dx, dy) => [[-dy, dx], [dy, -dx]].map(([a, b]) => (wall(s, s.hero.x + a, s.hero.y + b) ? '#' : '.')).join('');
  const runOpens = (s, was, now) => (rough(s) ? was === '##' && now === '..' : [0, 1].some((i) => was[i] === '#' && now[i] === '.'));
  // The monsters a run watches: one that comes into this list, or moves in
  // it, stops you. By day a sleeper is seen from across the map, so one
  // counts only within sight.rest, still well outside any notice.
  const runWatch = (s) => new Map(s.mons.filter((m) => seesMon(s, m) && (!(s.day || s.lamps) || m.awake || euclid(m, s.hero) <= B.sight.rest)).map((m) => [m, m.x + ',' + m.y]));

  // Rest: wait until health and mana are full, or something comes into
  // sight, or you are hurt. A sleeper further than sight.rest is no reason
  // not to: on open ground one is nearly always in sight. Up to 500 turns at a time.
  function rest(s) {
    if (s.over) return [];
    const H = s.hero, seen = () => !!(s.under && s.under.length) || s.mons.some((m) => seesMon(s, m) && !tooFar(s, m) && (m.awake || euclid(m, H) <= B.sight.rest));
    if (seen()) return [{ t: 'warn', msg: 'Not with something in sight.', free: true }];
    // Poison is waited out: stopping for it would be a key press a turn, 20
    // of them. Not below a quarter of your health, and not in a cloud.
    if (sporeAt(s, H.x, H.y)) return [{ t: 'warn', msg: 'Not in the middle of this.', free: true }];
    const ev = [];
    let n = 0;
    while (n < 500 && !s.over && (H.hp < heroD(H).hp || H.mp < heroD(H).mp)) {
      const hp = H.hp, sick = !!H.poison, low = heroD(H).hp / 4;
      endTurn(s, ev); n++;
      if (seen() || (H.hp < hp && (!sick || H.hp < low)) || (waveOn(s) && s.lode.wave.in <= 0)) break;
    }
    return [{ t: 'muted', msg: `You rest ${n} turn${n === 1 ? '' : 's'}.` }, ...ev.filter((e) => e.t !== 'hit')];
  }

  // The monsters' turn. A monster that has only just noticed you spends this
  // turn noticing: you always get one move after the "!".
  // The Dinner Bell: everything near you wakes, walls or no, and comes.
  // Without a cry each (as a blow at a vein wakes them), or a crowd would
  // fill the log and wake the next one past the bell's reach.
  function rouse(s, ev) {
    const H = s.hero, r = worn(H, 'rouse');
    if (!r || H.hp <= 0) return;
    let n = 0;
    for (const m of s.mons) {
      if (m.awake || MT(m).boss || m.escort || euclid(m, H) > r + 0.5 || muffled(s, H, m)) continue;
      m.awake = true; m.fresh = true; m.idle = true; n++;
    }
    if (n) ev.push({ t: 'warn', msg: `Your Dinner Bell rings: ${n === 1 ? 'something wakes' : `${n} things wake`}, and ${n === 1 ? 'comes' : 'come'} for you.` });
  }
  function monsters(s, ev, t) {
    const H = s.hero;
    rouse(s, ev);
    for (const m of s.mons) {
      if (!m.awake && euclid(m, H) <= noticeOf(m, H) && los(s, m.x, m.y, H.x, H.y)) wake(s, m, ev, true);
    }
    let d = null;
    // t: the share of a turn your action took, fixed when it began (a
    // chill wearing off this action still slowed it).
    // Burns bite once each whole turn, asleep or awake (banked, so a fast
    // hero sees one every few actions), starting the turn they are set.
    // Kindled and the hold wear off AFTER the monster's turn (below), so
    // "held 2 turns" means two turns it spends held, the first of them the
    // one right after the cast. Wearing off first cost Freeze a whole turn.
    kegs(s, ev, t);
    groundSpells(s, ev, t);
    mouldTurn(s, ev, t);
    for (const m of [...s.mons, ...(s.under || [])]) {
      if (!(m.burns && m.burns.length)) continue;
      m.burnT = (m.burnT || 0) + t;
      while (m.burnT >= 1 && m.burns.length && m.hp > 0) {
        m.burnT -= 1;
        const x = m.kindled > 0 ? 1 + m.kindleX : 1;
        const dmg = Math.max(1, Math.round(m.burns.reduce((a, b) => a + b.per, 0) * x));
        m.burns.forEach((b) => b.left--); m.burns = m.burns.filter((b) => b.left > 0);
        hurt(s, m, dmg, ev, 'The burn', null, 'fire');
      }
    }
    underTurn(s, ev, t);
    // A foreman's kobolds (balance.js `drives`): he is awake, and near.
    const bosses = s.mons.filter((o) => o.awake && MT(o).drives);
    const driven = (m) => bosses.reduce((x, o) => o !== m && !MT(m).drives && MT(o).family === MT(m).family && euclid(o, m) <= MT(o).drives.radius + 0.5 ? Math.max(x, MT(o).drives.x) : x, 1);
    for (const m of s.mons.slice()) {
      if (!m.awake || m.risen === s.turn) continue;
      if (m.fresh) { m.fresh = false; continue; }
      // Down it goes, unless it is held where it is.
      const X = MT(m).dives;
      if (X && m.hp > 0) {
        if (m.upT == null) m.upT = MT(m).boss ? X.up : 0;
        m.upT -= t;
        if (m.upT <= 1e-9 && !(m.frozen > 0)) { goUnder(s, m, ev); continue; }
      }
      // Speed is banked as energy, so a slowed rat (3 x 0.5) alternates one
      // move and two, and a slowed brute moves every fourth turn.
      // Crippled (Hamstring) slows the same, not on top: slowed is slowed.
      m.energy += MT(m).speed * driven(m) * (m.chill > 0 || m.crippled > 0 ? slowOf(m) : 1) * t;
      // Chill wears off by the monster's turn, so it also lasts more of
      // your actions when you are fast. A cripple likewise.
      if (m.chill > 0) m.chill = Math.max(0, m.chill - t);
      if (m.crippled > 0) m.crippled = Math.max(0, m.crippled - t);
      // Nobody opens a door to get to you but one shut in behind it.
      d = d || dist(s, H.x, H.y, true);
      const way = isFinite(d[m.y * s.w + m.x]) || !(roomAt(s, m) || {}).shut ? d : dist(s, H.x, H.y);
      // m.hp: a blow answered (Answering Blade) may have killed it.
      while (m.energy >= 1 && H.hp > 0 && m.hp > 0) {
        m.energy -= 1;
        // Shocked (storm): this action is lost, the next is its own.
        if (m.shocked) { m.shocked = false; m.shockRest = true; ev.push({ t: 'muted', msg: `The ${seesMon(s, m) ? MT(m).name : 'something'} twitches, shocked.` }); continue; }
        m.idle = false; m.shockRest = false;
        monTurn(s, m, way, ev);
        singe(s, m, ev);
      }
    }
    // A chilling aura (the Rime Queen, 2026-12-19): awake, and seeing you
    // within its radius, it chills you after its turn, renewed each turn
    // you stay; stepping out leaves the chill to run its course.
    for (const m of s.mons) {
      const A = MT(m).aura;
      if (!A || !m.awake || H.hp <= 0 || euclid(m, H) > A.radius + 0.5 || !los(s, m.x, m.y, H.x, H.y)) continue;
      const bf = H.buffs = H.buffs || {}, had = bf.chill;
      bf.chill = { left: Math.max((had && had.left) || 0, chillFor(H, A.chill)) };
      if (!had) ev.push({ t: 'bad', msg: `The ${MT(m).name}'s cold reaches you: half speed while you stay within ${A.radius} tiles of ${MT(m).boss ? 'her' : 'it'}.` });
    }
    for (const m of s.mons) {
      // A cave troll mends, unless it burns.
      const mends = MT(m).mends;
      if (mends && m.awake && m.hp < m.max && !(m.burns && m.burns.length)) m.hp = Math.min(m.max, m.hp + Math.round(m.max * mends * t));
      if (m.kindled > 0) m.kindled = Math.max(0, m.kindled - t);
      if (m.frozen > 0) m.frozen = Math.max(0, m.frozen - t);
      if (m.slack > 0) m.slack = Math.max(0, +(m.slack - t).toFixed(3));
    }
    // Ice melts by the monsters' turn too, after it, like the hold.
    if (s.ice && s.ice.length) {
      for (const b of s.ice) b.left -= t;
      const gone = s.ice.filter((b) => b.left <= 0);
      if (gone.length) {
        s.ice = s.ice.filter((b) => b.left > 0);
        if (gone.some((b) => b.door)) ev.push({ t: 'muted', msg: 'The force door is gone.' });
        if (gone.some((b) => !b.door && sees(s, b.x, b.y))) ev.push({ t: 'muted', msg: s.ice.length ? 'Some of the ice melts.' : 'The ice melts away.' });
      }
    }
  }

  function step(s, m, d, better) {
    let best = null, bv = d[m.y * s.w + m.x];
    for (const [dx, dy] of N8) {
      const nx = m.x + dx, ny = m.y + dy;
      if ((wall(s, nx, ny) && !shutAt(s, nx, ny)) || monAt(s, nx, ny) || iceAt(s, nx, ny) || (nx === s.hero.x && ny === s.hero.y)) continue;
      if (s.captive && nx === s.captive.x && ny === s.captive.y) continue;
      // No monster sets foot in the merchant's room (its floor, not the
      // ring of wall and doorway around it).
      if (s.merchant) {
        const o = s.rooms[s.merchant.room];
        if (nx >= o.x && nx < o.x + o.w && ny >= o.y && ny < o.y + o.h) continue;
      }
      const v = d[ny * s.w + nx];
      if (better(v, bv)) { best = [nx, ny]; bv = v; }
    }
    if (best) crawl(s, m, best[0], best[1]);
    return !!best;
  }
  // A monster's own step: a magma crawler's leaves the tile behind burning.
  function crawl(s, m, x, y) {
    const tr = MT(m).trail;
    if (shutAt(s, x, y)) openDoor(s, x, y);
    if (tr) lay(s, m.x, m.y, tr.turns, m.dmg * tr.x, m.k);
    m.x = x; m.y = y;
  }

  // A monster's hit on you, from its turn or its burst: dodge, armour and
  // resistance, ice, and what it leaves on you. True if it landed.
  // SWEEPS: what falls on a place, not aimed at you: no blade answers it.
  const SWEEPS = ['bursts over', 'comes up under', 'comes down on'];
  const SHOTS = ['throws fire at', 'throws frost at', 'throws lightning at', 'shoots', 'throws its chain at', 'hurls fire at', 'hurls a boulder at', 'strikes', 'buffets'];
  // What a chill or a cripple leaves of a monster's speed: half, but for one
  // that shrugs some of it off (balance.js maelstrom), and how to say so.
  const slowOf = (m) => MT(m).slowX || B.spells.frost.slowX;
  const slowSaid = (m) => slowOf(m) === 0.5 ? 'half speed' : `${Math.round((1 - slowOf(m)) * 100)}% slower`;
  // sure: a blow with its own warning and its own way out, so no dodge
  // chance and no Tailwind saves you from it: only being elsewhere does.
  function hitHero(s, m, dmg, how, ev, sure) {
    const T = MT(m), H = s.hero, near = cheb(m, H) === 1;
    const name = m.as ? `The ${m.as}` : seesMon(s, m) ? `The ${T.name}` : 'Something', shot = SHOTS.includes(how);
    // A force door stops what is thrown or breathed at you through it. Not
    // what a warning came with: that has its own way out.
    if (!sure && !near && !m.as && !SWEEPS.includes(how) && barred(s, m, H)) { ev.push({ t: 'good', msg: `Your force door stops what ${name.toLowerCase()} sends.` }); return false; }
    // Dexterity: a chance to dodge any attack, melee or arrow.
    // Tailwind (storm II): a share of what is shot goes astray.
    if (!sure && shot && H.buffs && H.buffs.tailwind && s.rand() < H.buffs.tailwind.astray) { ev.push({ t: 'good', msg: `The wind turns ${name.toLowerCase()}'s shot aside.` }); return false; }
    // Plate loses the dodge (noDodge).
    if (!sure && !kit(H).noDodge && s.rand() < dodgeOf(H)) {
      ev.push({ t: 'good', msg: SWEEPS.includes(how) ? `You throw yourself clear${how === 'bursts over' ? ' of the burst' : ''}.` : `You dodge: ${name.toLowerCase()} ${shot ? 'shoots' : 'swings'} and misses.` });
      // Answering Blade (shadow II): a dodged blow from beside you is
      // struck back, armour ignored. Arrows are not answered.
      // (`as`: a keg, a spell's blast. Until 2026-12-24 a blade answered a
      // dodged keg, "killed" the stand-in that threw the hit, and its
      // missing experience made the hero's own NaN.)
      const ab = H.buffs && H.buffs.counter;
      if (ab && !shot && near && m.hp > 0 && !m.as) {
        const x = ab.power * (1 + (s.rand() * 2 - 1) * ab.spread);
        const rs = resist(m, Math.max(1, heroD(H).melee * x), 'staff', 1);
        hurt(s, m, rs.dmg, ev, 'Your answering blade', rs.note, 'assassination');
        addHit(s, 'counter', ev);
        for (const u of learners(s, 'counter')) addHit(s, u, ev);
      }
      // A parrying dagger: the miss is your opening, for your own next
      // weapon hit. The answering blade above neither takes it nor needs it.
      if (!shot && near && !m.as && kit(H).riposteX) H.riposte = true;
      return false;
    }
    // A mirror shield: of the shots that got this far, its share goes back,
    // on a count and not a roll, so the page can say which one is next.
    // The whole shot, to whoever sent it. Not the wind (`buffets`), nor a
    // warned blow (`sure`), nor what falls from above (never in SHOTS).
    if (shot && !sure && !m.as && how !== 'buffets' && kit(H).reflect) {
      H.mirror = +((H.mirror || 0) + kit(H).reflect).toFixed(2);
      if (H.mirror >= 1) {
        H.mirror = +(H.mirror - 1).toFixed(2);
        ev.push({ t: 'bolt', from: [H.x, H.y], to: [m.x, m.y], color: '#dfe8f4' }, { t: 'good', msg: `Your mirror shield throws ${name.toLowerCase()}'s shot back.` });
        if (m.hp > 0) { const rs = resist(m, dmg, T.element || 'staff'); hurt(s, m, rs.dmg, ev, 'Its own shot', rs.note); }
        return false;
      }
    }
    // An elemental monster's hit (2026-12-20): B.elements.split of it is
    // its element, cut by your matching resistance (resFire, resCold,
    // resStorm) and nothing else; the rest is physical, cut by armour.
    // A plain monster's hit is all physical, as ever. (Was resistance,
    // then armour, on the whole hit: see balance.js elements.split.)
    // Kindled (the Throne): the fire in it does more.
    const lit = T.element === 'fire' && H.buffs && H.buffs.kindled;
    let el = T.element ? Math.round(dmg * B.elements.split) : 0;
    if (lit) { const more = Math.round(el * lit.x); el += more; dmg += more; }
    const res = T.element ? kit(H)[RES[T.element]] || 0 : 0;
    const elTook = Math.round(el * (1 - res)), resTook = el - elTook;
    // Storm's physical half meets only part of the armour (elements.bare).
    const bare = (B.elements.bare || {})[T.element];
    const phys = [H, dmg - el, s.depth, bare == null ? 1 : bare];
    let took = (dmg - el > 0 ? afterArmour(...phys) : 0) + elTook;
    took = Math.max(B.armour.minHit, took);
    // The shield's block is told apart from armour (Tom, 2026-12-24: "the
    // logs don't show the shield reducing the damage"; it was counted in it).
    const shieldTook = dmg - el > 0 ? blockTook(...phys) : 0;
    const armTook = Math.max(0, dmg - resTook - took - shieldTook);
    // A shrine's Stoneskin, on what armour let through, before ice.
    const bare0 = took; took = skin(H, took); const skinTook = bare0 - took;
    // Winterkeep: less of every hit while you are chilled. The chill stays.
    const keep = H.buffs && H.buffs.chill ? worn(H, 'chillGuard') : 0, bare1 = took;
    if (keep && took > 0) took = Math.max(1, Math.round(took * (1 - keep)));
    const keepTook = bare1 - took;
    // Ice Armor soaks what armour lets through, then breaks.
    const ice = H.buffs && H.buffs.ice;
    let soaked = 0;
    if (ice) {
      soaked = Math.min(ice.absorb, took); ice.absorb -= soaked; took -= soaked;
      // Ice Armor 3 goes with the whole of the hit that breaks it.
      if (ice.absorb <= 0) { if (ice.deep) { soaked += took; took = 0; } delete H.buffs.ice; }
    }
    H.hp -= took;
    // The last thing to hurt you (test 13): if it kills you, its kind
    // guards your pack for the heir.
    if (took > 0) s.lastHit = m.k;
    // What took what: armour, the shield, your resistance, when they took any.
    const cut = [armTook > 0 && `armour took ${armTook}`, shieldTook > 0 && `shield blocked ${shieldTook}`, resTook > 0 && `${T.element} resistance took ${resTook}`, skinTook > 0 && `stoneskin took ${skinTook}`, keepTook > 0 && `Winterkeep took ${keepTook}`].filter(Boolean).join(', ');
    ev.push({ t: 'bad', msg: `${name} ${how} you for ${took}${cut ? ` (${cut})` : ''}${lit ? ' (kindled)' : ''}${soaked ? ` (ice took ${soaked}${H.buffs.ice ? `, ${H.buffs.ice.absorb} left` : ' and shattered'})` : ''}.` });
    // A wraith's touch (test 14) drains mana with every hit that lands,
    // armour or no: ice and armour keep the body, not the mind.
    if (T.drain && H.mp > 0) {
      // Quiet Mind keeps its share of it.
      const lost = Math.min(H.mp, T.drain * (1 - Math.min(1, worn(H, 'drainCut'))));
      H.mp = +(H.mp - lost).toFixed(2);
      ev.push({ t: 'bad', msg: `Its touch drains ${Math.round(lost)} mana.` });
    }
    // Ice Armor bites back: a melee hit the shell soaked chills the
    // attacker, starting now. Its banked actions this turn are halved
    // too (once: an already chilled one was slowed when it banked them),
    // or a rat's second and third bites would land at full speed.
    if (soaked > 0 && !shot && m.hp > 0 && resist(m, 1, 'cold').effect) {
      const fresh = !(m.chill > 0);
      if (fresh) m.energy *= slowOf(m);
      m.chill = Math.max(m.chill || 0, B.spells.ice.chill);
      if (fresh) ev.push({ t: 'hit', msg: `The ice bites back: ${name.toLowerCase()} is chilled.` });
    }
    // A frost bite chills you: half speed for `chills` of your moves,
    // refreshed by each bite, never stacked. Only a bite that drew blood.
    if (T.chills && took > 0) {
      const bf = H.buffs = H.buffs || {}, had = bf.chill;
      const n = chillFor(H, T.chills);
      bf.chill = { left: Math.max((had && had.left) || 0, n) };
      if (!had) ev.push({ t: 'bad', msg: `You are chilled: half speed for ${n} move${n === 1 ? '' : 's'}.` });
    }
    if (T.sears && took > 0) setAlight(s, m, dmg, ev);
    if (T.poisons && took > 0) venom(s, dmg, B.poison.add, m.k, ev);
    // A rotback's blow shoves you a tile straight back, if there is room.
    if (T.shoves && took > 0 && H.hp > 0) {
      const x = H.x + Math.sign(H.x - m.x), y = H.y + Math.sign(H.y - m.y), here = (o) => o && o.x === x && o.y === y;
      if (!wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y) && !here(s.captive) && !here(s.merchant)) { H.x = x; H.y = y; ev.push({ t: 'bad', msg: 'It shoves you back a tile.' }); view(s); }
    }
    // A rust mite's bite eats your armour; with none, there is nothing to.
    if (T.rusts && took > 0 && kit(H).armour > 0) {
      // An Oiled Shield: half as fast, and half as deep.
      const had = H.rust || 0, x = 1 - Math.min(1, worn(H, 'rustCut'));
      H.rust = +Math.max(had, Math.min(T.rusts.max * x, had + T.rusts.per * x)).toFixed(3);
      if (H.rust > had) ev.push({ t: 'bad', msg: `It eats into your armour: ${Math.round(H.rust * 100)}% of it gone, for now.` });
    }
    return true;
  }

  // A blink (the storm adept; Maelstrom): to a free tile in clear sight of
  // you, that many tiles away. True if there was one.
  function blinkOff(s, m, [lo, hi], ev) {
    const H = s.hero, at = [];
    for (let dy = -hi; dy <= hi; dy++) for (let dx = -hi; dx <= hi; dx++) {
      const p = { x: H.x + dx, y: H.y + dy }, far = euclid(p, H);
      if (far >= lo && far <= hi + 0.5 && !wall(s, p.x, p.y) && !monAt(s, p.x, p.y) && !iceAt(s, p.x, p.y) && los(s, p.x, p.y, H.x, H.y)
        && !(s.captive && s.captive.x === p.x && s.captive.y === p.y) && !(s.merchant && s.roomOf[p.y * s.w + p.x] === s.merchant.room)) at.push(p);
    }
    if (!at.length) return false;
    const to = at[Math.floor(s.rand() * at.length)];
    ev.push({ t: 'bolt', from: [m.x, m.y], to: [to.x, to.y], color: MT(m).color }, { t: 'warn', msg: `The ${MT(m).name} is gone, and then it is somewhere else.` });
    m.x = to.x; m.y = to.y;
    return true;
  }

  // ---- Maelstrom (balance.js; Tom, 2026-12-24) ----
  // Its spells are ours, turned round. m.act: the step of the combo it is
  // on (none between combos); m.comboT: its actions until the next. What it
  // leaves on the ground keeps the world's time, as a keg does, so that a
  // chill on it never shortens a warning: s.gale (the cloud), s.rime (the
  // ring of ice, its blocks in s.ice), s.fork (the marked line).
  const third = (m) => { const x = m.hp / m.max; return x > 2 / 3 ? 0 : x > 1 / 3 ? 1 : 2; };
  // Out of the way of the blow: it stands open. One turn more than it says,
  // since this turn takes one off.
  function spend(s, m, ev) {
    const C = MT(m).casts;
    m.act = 0; m.slack = C.spent + 1; delete s.gale;
    ev.push({ t: 'good', msg: `It hits nothing, and the Maelstrom is spent: x${C.open} damage for ${C.spent} turns. Now!` });
  }
  // The spell itself throws the hit, not the boss: a stand-in, as a keg's.
  const spellOf = (m, as, p) => ({ k: m.k, wears: m.wears, as, x: p.x, y: p.y, hp: 1, awake: true });
  // The last spell (balance.js casts.last), set off by the hit that found
  // its floor (hurt). Whatever else it was doing stops.
  // The mark is drawn no wider than you can walk out of in time: three
  // steps from its middle, or two where a wall or a crowd leaves no third.
  function wayOut(s, r, n) {
    const H = s.hero, seen = new Set([H.x + ',' + H.y]);
    let edge = [[H.x, H.y]];
    for (let i = 0; i < n; i++) {
      const next = [];
      for (const [x, y] of edge) for (const [a, b] of N8) {
        const q = [x + a, y + b], key = q.join();
        if (seen.has(key) || wall(s, q[0], q[1]) || monAt(s, q[0], q[1]) || foeIce(s, q[0], q[1]) || folk(s, q[0], q[1])) continue;
        seen.add(key); next.push(q);
        if (Math.hypot(q[0] - H.x, q[1] - H.y) > r + 0.5) return true;
      }
      edge = next;
    }
    return false;
  }
  function lastSpell(s, m, ev) {
    const H = s.hero, L = MT(m).casts.last, el = m.wears, r = wayOut(s, L.radius, L.warn) ? L.radius : 1;
    m.last = true; m.act = 0; m.slack = 0; m.hid = 0;
    delete s.gale; delete s.rime; delete s.fork;
    if (s.ice) s.ice = s.ice.filter((b) => !b.ring);
    // The turn it is set off on is not one of the warning's: that turn's
    // own count (groundSpells) is still to come, or is already past.
    s.finale = { el, left: L.warn, skip: !!s.acting || s.groundAt !== s.turn, x: H.x, y: H.y, r };
    ev.push({ t: 'splash', at: [m.x, m.y], r: 2, color: MT(m).color }, { t: 'r-rare', msg: 'The Maelstrom stops. Everything loose in the hall turns toward it, and nothing you do reaches it.' },
      { t: 'bad', msg: { fire: `Far up, something is falling on where you stand. ${L.warn} turns: be somewhere else!`, cold: `The air round you goes white. ${L.warn} turns until it breaks, and it will stay: be out of it!`, storm: `Lightning winds itself into a ball. In ${L.warn} turns it comes after you, wherever you walk: put stone between you!` }[el] });
  }
  // The spell done with, one way or the other: it fights on, and if it
  // caught nothing it is spent first.
  function lastDone(s, m, ev, missed) {
    s.finale = null; m.comboT = MT(m).casts.every;
    if (missed) spend(s, m, ev);
  }
  function lastTurn(s, m, ev, t, blow) {
    const f = s.finale, H = s.hero, L = MT(m).casts.last, color = MT(m).color;
    if (f.skip) { f.skip = false; return; }
    if (f.ball) {
      const b = f.ball;
      b.clock += t;
      while (b.clock >= 1 - 1e-9) {
        b.clock -= 1; b.left--;
        const from = [b.x, b.y];
        for (let i = 0; i < L.ball.speed; i++) {
          const [x, y] = path(s, b.x, b.y, H.x, H.y)[1] || [H.x, H.y], ice = iceAt(s, x, y);
          if (wall(s, x, y) || ice || !los(s, b.x, b.y, H.x, H.y)) {
            if (ice) s.ice = s.ice.filter((o) => o !== ice);
            ev.push({ t: 'bolt', from, to: [x, y], color }, { t: 'splash', at: [b.x, b.y], r: 1, color }, { t: 'warn', msg: `The ball breaks on the ${ice ? (ice.door ? 'force door' : 'ice') : 'stone'}.` });
            lastDone(s, m, ev, true); return;
          }
          if (cheb(b, H) > 1) { b.x = x; b.y = y; }
          if (cheb(b, H) <= 1) {
            ev.push({ t: 'bolt', from, to: [H.x, H.y], color });
            const at = { x: b.x, y: b.y }; lastDone(s, m, ev, false); blow('ball lightning', at, L.ball.x, 'bursts over', true); return;
          }
        }
        ev.push({ t: 'bolt', from, to: [b.x, b.y], color });
        if (b.left <= 0) { ev.push({ t: 'warn', msg: 'The ball burns itself out.' }); lastDone(s, m, ev, true); return; }
      }
      return;
    }
    f.left = +(f.left - t).toFixed(6);
    if (f.left > 1e-9) return;
    const in_ = euclid(H, f) <= f.r + 0.5;
    if (f.el === 'storm') { f.ball = { x: m.x, y: m.y, left: L.ball.turns, clock: 0 }; ev.push({ t: 'bad', msg: 'The ball of lightning comes for you!' }); return; }
    ev.push({ t: 'splash', at: [f.x, f.y], r: f.r, color });
    ev.push({ t: 'warn', msg: f.el === 'fire' ? 'The meteor lands!' : 'The blizzard breaks!' });
    lastDone(s, m, ev, !in_);
    if (f.el === 'fire') { if (in_) blow('meteor', { x: f.x, y: f.y }, L.meteor, 'comes down on', true); return; }
    s.squall = { x: f.x, y: f.y, r: f.r, left: L.blizzard.turns, clock: 1 };
    squallTurn(s, ev, 0, blow);
  }
  // The blizzard it leaves: each turn in it hurts, and slows your way out.
  function squallTurn(s, ev, t, blow) {
    const q = s.squall, H = s.hero, L = B.monsters.maelstrom.casts.last.blizzard;
    q.clock += t;
    while (q.clock >= 1 - 1e-9 && q.left > 0) {
      q.clock -= 1; q.left--;
      if (H.hp <= 0 || euclid(H, q) > q.r + 0.5) continue;
      blow('blizzard', { x: H.x, y: H.y - 2 }, L.x, 'comes down on', true);
      const bf = H.buffs = H.buffs || {};
      if (!bf.chill) ev.push({ t: 'bad', msg: 'You are chilled: half speed.' });
      bf.chill = { left: Math.max((bf.chill && bf.chill.left) || 0, chillFor(H, L.chill)) };
    }
    if (q.left <= 0) { delete s.squall; ev.push({ t: 'muted', msg: 'The Maelstrom\'s blizzard dies down.' }); }
  }
  function groundSpells(s, ev, t) {
    s.groundAt = s.turn;
    if (!s.gale && !s.rime && !s.fork && !s.finale && !s.squall) return;
    const H = s.hero, m = s.mons.find((o) => MT(o).casts);
    if (!m) { delete s.gale; delete s.rime; delete s.fork; delete s.finale; delete s.squall; return; }
    const C = MT(m).casts, blow = (as, p, x, how, sure) => hitHero(s, spellOf(m, as, p), Math.round(m.dmg * x), how, ev, sure);
    if (s.squall) squallTurn(s, ev, t, blow);
    if (s.finale && H.hp > 0) lastTurn(s, m, ev, t, blow);
    const c = s.gale;
    if (c) {
      c.clock += t; c.left -= t;
      if (c.clock >= 1 - 1e-9) {
        c.clock -= 1;
        if (euclid(H, c) <= C.cloud.radius + 0.5) { ev.push({ t: 'bolt', from: [H.x, H.y - 2], to: [H.x, H.y], color: MT(m).color }); blow('thundercloud', c, C.set, 'comes down on'); }
      }
      if (c.left <= 1e-9) delete s.gale;
    }
    if (s.rime && (s.rime.left -= t) <= 1e-9 && H.hp > 0) {
      const blocks = (s.ice || []).filter((b) => b.ring), near = blocks.find((b) => cheb(b, H) <= 1);
      delete s.rime; s.ice = (s.ice || []).filter((b) => !b.ring);
      for (const b of blocks) ev.push({ t: 'splash', at: [b.x, b.y], r: 1, color: MT(m).color });
      if (blocks.length) ev.push({ t: 'warn', msg: 'The ring of ice bursts!' });
      if (near) blow('ice', near, C.pay.cold, 'bursts over', true); else spend(s, m, ev);
    }
    if (s.fork && (s.fork.left -= t) <= 1e-9 && H.hp > 0) {
      const f = s.fork, in_ = f.tiles.some(([x, y]) => x === H.x && y === H.y);
      delete s.fork;
      ev.push({ t: 'bolt', from: [m.x, m.y], to: f.to, color: MT(m).color }, { t: 'warn', msg: 'Lightning comes down the line!' });
      if (in_) blow('lightning', { x: H.x, y: H.y - 2 }, C.pay.storm, 'comes down on', true); else spend(s, m, ev);
    }
  }
  // The ring: ice on every free tile round you but two opposite corners,
  // the pair with the better way out. Through a corner you are clear of
  // every block in two steps; a gap in a side takes three. False with no
  // way out at all (a corner of a room): then it waits.
  function ring(s, m, ev) {
    const H = s.hero, C = MT(m).casts, free = (x, y) => !wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y);
    const way = ([a, b]) => free(H.x + a, H.y + b) && free(H.x + 2 * a, H.y + 2 * b) ? 1 : 0;
    const pairs = [[[1, 1], [-1, -1]], [[1, -1], [-1, 1]]].map((p) => [way(p[0]) + way(p[1]), p]).sort((a, b) => b[0] - a[0]);
    if (!pairs[0][0]) return false;
    const [g] = pairs[0][0] === pairs[1][0] && s.rand() < 0.5 ? [pairs[1][1]] : [pairs[0][1]];
    let n = 0;
    for (const [a, b] of N8) {
      if (g.some(([p, q]) => p === a && q === b) || !free(H.x + a, H.y + b)) continue;
      (s.ice = s.ice || []).push({ x: H.x + a, y: H.y + b, left: C.warn + 1, hits: C.blows, foe: true, ring: true }); n++;
    }
    if (!n) return false;
    s.rime = { left: C.warn };
    ev.push({ t: 'bad', msg: `Ice closes round you, open at two corners. It bursts in ${C.warn} turns: get out, and clear of it!` });
    return true;
  }
  // The lightning's line: through you and on, three tiles wide, to the
  // first wall or the end of its reach.
  function fork(s, m, ev) {
    const H = s.hero, T = MT(m), n = Math.ceil(T.range / Math.max(1, cheb(m, H))), dx = H.x - m.x, dy = H.y - m.y;
    const on = [], tiles = [], seen = new Set();
    // To you first, the line it sees you down, and then on past you.
    for (const [x, y] of [...line(m.x, m.y, H.x, H.y).slice(1), ...line(H.x, H.y, H.x + dx * n, H.y + dy * n).slice(1)]) { if (wall(s, x, y) || cheb({ x, y }, m) > T.range) break; on.push([x, y]); }
    for (const [x, y] of on) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = (y + b) * s.w + x + a;
      if (seen.has(k) || wall(s, x + a, y + b) || (x + a === m.x && y + b === m.y)) continue;
      seen.add(k); tiles.push([x + a, y + b]);
    }
    s.fork = { left: T.casts.warn, tiles, to: on[on.length - 1] };
    ev.push({ t: 'bad', msg: `A line of light runs through you. Lightning in ${T.casts.warn} turns: get off it!` });
  }
  function castTurn(s, m, d, ev) {
    const H = s.hero, C = MT(m).casts, held = m.frozen > 0;
    if (s.finale) return;
    if (m.comboT > 0) m.comboT--;
    if (m.slack > 0) return;
    // The next element once its health is past the third, after whatever it
    // is in the middle of; one at a time, so that everyone meets all three.
    if (!m.act && m.phase < third(m)) {
      m.phase++; m.wears = m.order[m.phase]; m.comboT = 0;
      ev.push({ t: 'splash', at: [m.x, m.y], r: 1, color: MT(m).color }, { t: 'warn', msg: `The Maelstrom turns to ${m.wears}.` });
    }
    const T = MT(m), el = m.wears, clear = euclid(m, H) <= T.range + 0.5 && los(s, m.x, m.y, H.x, H.y);
    const bolt = (x) => { ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color }); return hitHero(s, m, Math.round(m.dmg * x), `throws ${{ fire: 'fire', cold: 'frost', storm: 'lightning' }[el]} at`, ev); };
    if (!m.act && !(m.comboT > 0) && clear) { m.comboT = C.every; m.act = 1; m.hid = 0; combo(1); return; }
    if (m.act) { combo(m.act); return; }
    if (clear) { m.hid = 0; bolt(1); return; }
    m.hid = (m.hid || 0) + 1;
    if (!held && m.hid >= C.hide && blinkOff(s, m, C.to, ev)) { m.hid = 0; return; }
    if (!held) step(s, m, d, (v, bv) => v < bv);
    // Step n of the combo, and on to the next.
    function combo(n) {
      m.act = n === 4 ? 0 : n + 1;
      if (el === 'fire') {
        if (n === 1) {
          if (bolt(C.set) && H.hp > 0) (H.buffs = H.buffs || {}).kindled = { left: C.kindle.moves, x: C.kindle.x };
          ev.push({ t: 'bad', msg: 'Flame, a fireball, then Ignite. Get out of its sight!' });
        } else if (n === 2) { if (clear && bolt(C.set) && H.hp > 0) setAlight(s, m, m.dmg, ev); }
        else if (n === 3) ev.push({ t: 'warn', msg: 'The Maelstrom draws the fire in. Ignite comes next!' });
        else if (!clear) spend(s, m, ev);
        else { ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color }); hitHero(s, m, Math.round(m.dmg * C.pay.fire), 'ignites the fire on', ev, true); if (H.buffs) delete H.buffs.kindled; delete H.burn; }
      } else if (el === 'cold') {
        // Behind something before the ring could close: it closed on nothing.
        if (n === 1) bolt(C.set);
        else if (n === 2) { if (!clear) spend(s, m, ev); else if (!ring(s, m, ev)) { m.act = 2; bolt(1); } }
        else if (n === 3 && clear) bolt(C.set);
      } else {
        if (n === 1) { s.gale = { x: H.x, y: H.y, left: C.cloud.turns, clock: 0 }; ev.push({ t: 'splash', at: [H.x, H.y], r: C.cloud.radius, color: T.color }, { t: 'bad', msg: 'A thundercloud gathers over your head, and it is not yours: get out from under it!' }); }
        else if (n === 2) { if (!clear) spend(s, m, ev); else fork(s, m, ev); }
      }
    }
  }

  // ---- the Sporemother (balance.js) ----
  // The mark costs her nothing; the call and the lash are her action. None
  // of it waits for you to come near: she sees you, or she heals.
  function motherTurn(s, m, ev, { near, clearLine, open, name }) {
    const T = MT(m), M = T.mother, H = s.hero;
    if (m.rotT == null) { m.rotT = 2; m.callT = 2; }
    m.away = clearLine ? 0 : (m.away || 0) + 1;
    if (m.away > M.lose && m.hp < m.max) {
      if (m.away === M.lose + 1) ev.push({ t: 'warn', msg: `Out of your sight, the ${T.name} is closing her wounds.` });
      m.hp = Math.min(m.max, m.hp + Math.round(m.max * M.mends));
    }
    if (!(m.rotT > 0) && clearLine) { m.rotT = M.rot; sprout(s, M, m.k); ev.push({ t: 'bad', msg: `${name} sighs, and the ground round you starts to grow: get off it!` }); }
    if (!(m.callT > 0)) {
      m.callT = M.call;
      const room = M.max - s.mons.filter((o) => o.planted === m.id).length, at = [];
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (open(m.x + dx, m.y + dy) && los(s, m.x, m.y, m.x + dx, m.y + dy)) at.push([m.x + dx, m.y + dy]);
      let n = 0;
      for (; n < Math.min(M.n, room) && at.length; n++) {
        const [x, y] = at.splice(Math.floor(s.rand() * at.length), 1)[0], o = mon(M.k, x, y, s.depth);
        Object.assign(o, { awake: true, fresh: true, xp: 0, gold: 0, planted: m.id }); s.mons.push(o);
      }
      if (n) { ev.push({ t: 'warn', msg: `${name} shakes, and ${n === 1 ? 'something drops' : `${n} things drop`} off her and get${n === 1 ? 's' : ''} up.` }); return; }
    }
    if (near && !(m.lashT > 0)) { m.lashT = M.lash; hitHero(s, m, m.dmg, 'lashes', ev); }
  }

  // A tile with rock on two opposite sides: a doorway, or a hall.
  const narrow = (s, m) => (wall(s, m.x - 1, m.y) && wall(s, m.x + 1, m.y)) || (wall(s, m.x, m.y - 1) && wall(s, m.x, m.y + 1));
  function monTurn(s, m, d, ev) {
    const T = MT(m), H = s.hero, near = cheb(m, H) === 1;
    const name = seesMon(s, m) ? `The ${T.name}` : 'Something';
    const hit = (dmg, how) => hitHero(s, m, dmg, how, ev);
    // Frozen: held where it stands. It still strikes or shoots from there.
    // A conduit (`fixed`) is held for good.
    const held = m.frozen > 0 || !!T.fixed;
    const clearLine = los(s, m.x, m.y, H.x, H.y);
    // A tile a monster may land on, or be planted on.
    const open = (x, y) => !wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y) && !(x === H.x && y === H.y)
      && !(s.captive && s.captive.x === x && s.captive.y === y) && !(s.merchant && s.merchant.x === x && s.merchant.y === y);
    // Walled out (Frozen Field): with no step nearer, it hacks at the block
    // nearest you instead of standing still. One blow a turn, however fast
    // it is: a goblin (speed 2) took a 2-blow block in one turn, and six of
    // them opened the whole fort before your second move.
    const smash = () => {
      if (m.blowAt === s.turn) return;
      m.blowAt = s.turn;
      let best = null, bv = d[m.y * s.w + m.x];
      for (const [dx, dy] of N8) {
        const b = iceAt(s, m.x + dx, m.y + dy), v = b && d[b.y * s.w + b.x];
        if (b && v < bv) { best = b; bv = v; }
      }
      if (!best) return;
      if (best.door) { if (seesMon(s, m)) ev.push({ t: 'muted', msg: `${name} beats on the force door.` }); return; }
      if (--best.hits <= 0) { s.ice = s.ice.filter((o) => o !== best); ev.push({ t: 'warn', msg: `${name} smashes through the ice.` }); }
      else if (seesMon(s, m)) ev.push({ t: 'muted', msg: `${name} hacks at the ice.` });
    };
    // Cooldowns, counted in the monster's own actions.
    for (const c of ['wardT', 'chargeT', 'breathT', 'leapT', 'gustT', 'plantT', 'kegT', 'keysT', 'openT', 'markT', 'iceT', 'blinkT', 'spitT', 'tendT', 'rotT', 'callT', 'lashT']) if (m[c] > 0) m[c]--;
    // A shifting elemental's next element, after so many actions in this.
    if (T.shifts) {
      const E = B.elements.types;
      if (m.shiftT === 0) { m.wears = E[(E.indexOf(m.wears) + 1) % E.length]; m.shiftT = T.shifts.every; }
      m.shiftT = (m.shiftT == null ? T.shifts.every : m.shiftT) - 1;
    }
    if (T.casts) { castTurn(s, m, d, ev); return; }
    if (T.mother) { motherTurn(s, m, ev, { near, clearLine, open, name }); return; }
    const inReach = T.range && euclid(m, H) <= T.range + 0.5 && clearLine;
    // The spitter's spores, and the puffcap's: on the tile you stand on.
    if (T.spits && !(m.spitT > 0) && inReach) {
      m.spitT = T.spits.every; sprout(s, T.spits, m.k);
      ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color }, { t: 'bad', msg: `${name} ${T.fixed ? 'puffs up' : 'spits'}, and the ground under you starts to grow: step away!` });
      return;
    }
    if (T.fixed && T.spits) return;
    // The rot tender: the nearest dead sporeling, up again.
    if (T.tends) {
      if (m.tendT == null) m.tendT = T.tends.every - 1;
      const q = !(m.tendT > 0) && (s.husks || []).filter((o) => euclid(o, m) <= T.tends.range + 0.5 && open(o.x, o.y)).sort((a, b) => euclid(a, m) - euclid(b, m))[0];
      if (q) {
        m.tendT = T.tends.every; s.husks = s.husks.filter((o) => o !== q);
        const o = mon(T.tends.k, q.x, q.y, s.depth, s.dungeon);
        Object.assign(o, { awake: true, fresh: true, xp: 0, gold: 0, free: true, wave: q.wave || !!m.wave }); s.mons.push(o);
        if (seesMon(s, m) || seesMon(s, o)) ev.push({ t: 'bolt', from: [m.x, m.y], to: [q.x, q.y], color: T.color }, { t: 'warn', msg: `${name} hums, and a dead sporeling gets up.` });
        return;
      }
    }
    // The flame adept's mark: no damage, and nothing to dodge.
    if (T.kindles && !(m.markT > 0) && inReach && !(H.buffs && H.buffs.kindled)) {
      m.markT = T.kindles.every; (H.buffs = H.buffs || {}).kindled = { left: T.kindles.moves, x: T.kindles.x };
      ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color }, { t: 'bad', msg: `${name} kindles you: the fire in every hit does ${Math.round(T.kindles.x * 100)}% more, for ${T.kindles.moves} moves.` });
      return;
    }
    // The frost adept's ice: the free tiles beside you furthest from it.
    // Never while Maelstrom's ring is closed: it would plug the way out.
    if (T.walls && !(m.iceT > 0) && inReach && !s.rime) {
      const back = N8.map(([a, b]) => ({ x: H.x + a, y: H.y + b, far: (a * (H.x - m.x) + b * (H.y - m.y)) / Math.hypot(a, b) })).filter((p) => p.far > 0 && open(p.x, p.y)).sort((a, b) => b.far - a.far).slice(0, T.walls.n);
      if (back.length) {
        m.iceT = T.walls.every;
        for (const p of back) (s.ice = s.ice || []).push({ x: p.x, y: p.y, left: T.walls.turns, hits: T.walls.blows, foe: true });
        ev.push({ t: 'warn', msg: `${name} raises ice behind you.` });
        return;
      }
    }
    // The storm adept, with you too near.
    if (T.blinks && !held && !(m.blinkT > 0) && euclid(m, H) <= T.blinks.near + 0.5 && blinkOff(s, m, T.blinks.to, ev)) { m.blinkT = T.blinks.every; return; }
    // The frost shaman's ward: the awake monster nearest you, within its
    // reach and sight, not already iced, wrapped in ice.
    if (T.ward && !(m.wardT > 0)) {
      const o = s.mons.filter((x) => x !== m && x.awake && !(x.ward > 0) && euclid(x, m) <= T.ward.range + 0.5 && los(s, m.x, m.y, x.x, x.y)).sort((a, b) => euclid(a, H) - euclid(b, H))[0];
      if (o) {
        o.ward = Math.round(o.max * T.ward.share); m.wardT = T.ward.every;
        if (seesMon(s, m) || seesMon(s, o)) ev.push({ t: 'warn', msg: `${name} wraps the ${MT(o).name.toLowerCase()} in ice: the next ${o.ward} damage is the ice's.` });
        return;
      }
    }
    // The Cinder King: the ground around you alight, or fire thrown from
    // range. Seeing you he stands and throws; out of sight, he walks.
    if (T.throws && euclid(m, H) <= T.throws + 0.5 && los(s, m.x, m.y, H.x, H.y)) {
      const A = T.ablaze;
      if (A && !(m.ablazeT > 0)) {
        m.ablazeT = A.every - 1; // counted in throws and blows, not steps
        for (let dy = -A.radius; dy <= A.radius; dy++) for (let dx = -A.radius; dx <= A.radius; dx++) lay(s, H.x + dx, H.y + dy, A.turns, m.dmg * A.x, m.k);
        ev.push({ t: 'splash', at: [H.x, H.y], r: A.radius, color: T.color }, { t: 'warn', msg: `${name} sets the ground around you ablaze: get off it!` });
        return;
      }
      if (m.ablazeT > 0) m.ablazeT--;
      if (!near) { ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color }); hit(Math.round(m.dmg * (T.throwX || 1)), T.element === 'fire' ? 'hurls fire at' : 'hurls a boulder at'); return; }
    }
    // A leap to the free tile at your side nearest it, over whatever stands
    // between: only walls stop it (no line, no leap).
    if (T.leap && !held && !near && !(m.leapT > 0) && euclid(m, H) <= T.leap.range + 0.5 && clearLine) {
      const to = N8.map(([dx, dy]) => ({ x: H.x + dx, y: H.y + dy })).filter((p) => open(p.x, p.y)).sort((a, b) => euclid(a, m) - euclid(b, m))[0];
      if (to) {
        ev.push({ t: 'bolt', from: [m.x, m.y], to: [to.x, to.y], color: T.color });
        m.x = to.x; m.y = to.y; m.leapT = T.leap.every;
        ev.push({ t: 'warn', msg: `The ${T.name} leaps to your side!` });
        if (T.leap.strikes) hit(m.dmg, 'lands on');
        return;
      }
    }
    // The Tempest plants a conduit: three to five tiles from you, in clear
    // sight of you. The leap comes first when both are ready: a conduit
    // planted from afar would give away the blow he lands with.
    if (T.plants && !(m.plantT > 0) && clearLine && euclid(m, H) <= T.leap.range + 0.5 && s.mons.filter((o) => o.planted === m.id).length < T.plants.max) {
      const at = [];
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
        const x = H.x + dx, y = H.y + dy, r = euclid({ x, y }, H);
        if (r >= 3 && r <= 5.5 && open(x, y) && los(s, x, y, H.x, H.y) && !(s.portal && s.portal[0] === x && s.portal[1] === y)) at.push([x, y]);
      }
      if (at.length) {
        const [x, y] = at[Math.floor(s.rand() * at.length)], o = mon(T.plants.k, x, y, s.depth);
        Object.assign(o, { awake: true, fresh: true, xp: 0, gold: 0, planted: m.id });
        s.mons.push(o); m.plantT = T.plants.every;
        ev.push({ t: 'bolt', from: [m.x, m.y], to: [x, y], color: MT(o).color }, { t: 'warn', msg: `${name} drives a conduit into the ground: break it, or get out of its sight!` });
        return;
      }
    }
    // A cell opened by someone else: whoever is in it is up, and spends the
    // turn noticing, as anything newly woken does.
    const letOut = (n) => { for (const o of inRoomOf(s, n)) if (!o.awake) { o.awake = true; o.fresh = true; o.idle = true; } };
    // The Keymaster: one of his cells, wherever you have taken the fight.
    if (T.opens && !(m.openT > 0)) {
      const full = (s.doors || []).filter((q) => s.rooms[q.room].vault && s.rooms[q.room].shut && inRoomOf(s, q.room).length);
      if (full.length) {
        const q = full[Math.floor(s.rand() * full.length)];
        m.openT = T.opens.every; openDoor(s, q.x, q.y); letOut(q.room);
        ev.push({ t: 'splash', at: [q.x, q.y], r: 0.5, color: T.color }, { t: 'bad', msg: `${name} turns a key, and one of his cells swings open. ${full.length > 1 ? `${full.length - 1} left.` : 'That was the last.'}` });
        return;
      }
    }
    // The gaoler: the nearest shut cell with someone in it, never a den;
    // with none near, everyone asleep near him, once.
    if (T.keys && !(m.keysT > 0) && clearLine) {
      const q = (s.doors || []).filter((o) => s.rooms[o.room].shut && !s.rooms[o.room].den && !s.rooms[o.room].vault && euclid(o, m) <= T.keys.range + 0.5 && inRoomOf(s, o.room).length).sort((a, b) => euclid(a, m) - euclid(b, m))[0];
      if (q) {
        m.keysT = T.keys.every; openDoor(s, q.x, q.y); letOut(q.room);
        ev.push({ t: 'splash', at: [q.x, q.y], r: 0.5, color: T.color }, { t: 'bad', msg: `${name} unlocks a cell: what was in it comes out.` });
        return;
      }
      const up = m.roused ? [] : s.mons.filter((o) => !o.awake && !MT(o).boss && euclid(o, m) <= T.keys.rouse + 0.5 && !muffled(s, m, o));
      if (up.length) {
        m.roused = true; m.keysT = T.keys.every;
        for (const o of up) { o.awake = true; o.fresh = true; o.idle = true; }
        ev.push({ t: 'bad', msg: `${name} rattles his keys along the wall. Something stirs.` });
        return;
      }
    }
    // The sapper's keg: at the tile beside you on its side.
    if (T.keg && !(m.kegT > 0) && cheb(m, H) >= 3 && euclid(m, H) <= T.range + 0.5 && clearLine) {
      const p = path(s, H.x, H.y, m.x, m.y)[1], [x, y] = wall(s, ...p) ? [H.x, H.y] : p;
      m.kegT = T.keg.every;
      (s.kegs = s.kegs || []).push({ x, y, left: T.keg.fuse, dmg: m.dmg, hp: m.max, by: m.k });
      ev.push({ t: 'arrow', from: [m.x, m.y], to: [x, y] }, { t: 'bad', msg: `${name} lobs a keg beside you, its fuse lit: step away!` });
      return;
    }
    // The gale witch's gust: a shot that drags you towards her, along the
    // line between you, until something is in the way or you are beside her.
    if (T.gust && !near && !(m.gustT > 0) && euclid(m, H) <= T.range + 0.5 && clearLine) {
      m.gustT = T.gust.every; m.shot = true;
      ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color });
      if (hit(Math.round(m.dmg * (T.gust.x || 1)), T.gust.chain ? 'throws its chain at' : 'buffets') && H.hp > 0) {
        let k = 0;
        for (const [x, y] of path(s, H.x, H.y, m.x, m.y).slice(1, -1)) {
          if (k >= T.gust.pull || !open(x, y)) break;
          H.x = x; H.y = y; k++;
        }
        if (k) { ev.push({ t: 'bad', msg: `The ${T.gust.chain ? 'chain' : 'gust'} drags you ${k} tile${k > 1 ? 's' : ''} towards ${seesMon(s, m) && !T.gust.chain ? 'her' : 'it'}.` }); view(s); }
      }
      return;
    }
    // The magma crawler, after a bite: to another tile at your side, one not
    // burning yet if it can.
    if (T.trail && near && m.bit && !held) {
      m.bit = false;
      const to = N8.map(([dx, dy]) => [m.x + dx, m.y + dy]).filter(([x, y]) => cheb({ x, y }, H) === 1 && !wall(s, x, y) && !monAt(s, x, y) && !iceAt(s, x, y)
        && !(s.captive && s.captive.x === x && s.captive.y === y) && !(s.merchant && s.merchant.x === x && s.merchant.y === y));
      const cold = to.filter(([x, y]) => !fireAt(s, x, y)), pick = cold.length ? cold : to;
      if (pick.length) { crawl(s, m, ...pick[Math.floor(s.rand() * pick.length)]); return; }
    }
    // The whelp's breath: seeing you within reach, a hit and a half.
    if (T.breath && !(m.breathT > 0) && euclid(m, H) <= T.breath.range + 0.5 && los(s, m.x, m.y, H.x, H.y)) {
      m.breathT = T.breath.every;
      ev.push({ t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color });
      hit(Math.round(m.dmg * T.breath.x), `breathes ${{ cold: 'frost', storm: 'lightning' }[T.element] || 'fire'} on`);
      if (T.twin) [m.wears, m.other] = [m.other, m.wears];
      return;
    }
    // The mammoth's charge: in a straight line, 2 to range tiles off, the
    // way clear; up to you, a hit and a half, and you are thrown back.
    if (T.charge && !held && !(m.chargeT > 0)) {
      const dx = H.x - m.x, dy = H.y - m.y, n = Math.max(Math.abs(dx), Math.abs(dy)), sx = Math.sign(dx), sy = Math.sign(dy);
      let clear = (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) && n >= 2 && n <= T.charge.range;
      for (let i = 1; clear && i < n; i++) { const x = m.x + sx * i, y = m.y + sy * i; if (wall(s, x, y) || monAt(s, x, y) || iceAt(s, x, y)) clear = false; }
      if (clear) {
        m.x = H.x - sx; m.y = H.y - sy; m.chargeT = T.charge.every;
        if (seesMon(s, m)) ev.push({ t: 'warn', msg: `${name} charges!` });
        if (hit(Math.round(m.dmg * T.charge.x), 'tramples') && H.hp > 0) {
          let k = 0;
          while (k < T.charge.push) {
            const x = H.x + sx, y = H.y + sy;
            if (wall(s, x, y) || monAt(s, x, y) || iceAt(s, x, y) || (s.captive && s.captive.x === x && s.captive.y === y) || (s.merchant && s.merchant.x === x && s.merchant.y === y)) break;
            H.x = x; H.y = y; k++;
          }
          if (k) { ev.push({ t: 'bad', msg: `You are thrown back ${k} tile${k > 1 ? 's' : ''}.` }); view(s); }
        }
        return;
      }
    }
    if (T.ai === 'ranged') {
      // Archers keep their distance: too close, they back off if they can.
      // (A conduit has nowhere to go, and strikes as hard at your side.)
      if (near && !T.fixed) { if (held || !step(s, m, d, (v, bv) => v > bv)) hit(Math.ceil(m.dmg / 2), 'claws'); return; }
      // The fire imp: a shot, then a step away from one who is close.
      if (T.skirmish && m.shot && !held && euclid(m, H) <= T.skirmish + 0.5 && step(s, m, d, (v, bv) => v > bv)) { m.shot = false; return; }
      if (euclid(m, H) <= T.range + 0.5 && los(s, m.x, m.y, H.x, H.y)) {
        // Out of the doorway first, or what is behind it can't come.
        if (T.clears && !held && cheb(m, H) > 2 && narrow(s, m) && step(s, m, d, (v, bv) => v < bv)) return;
        // The crossbow: a hard shot, then an action to load.
        if (T.reload && m.spent) { m.spent = false; if (seesMon(s, m)) ev.push({ t: 'muted', msg: `${name} winds the crossbow.` }); return; }
        if (T.reload) m.spent = true;
        m.shot = true;
        ev.push(T.fixed ? { t: 'bolt', from: [m.x, m.y], to: [H.x, H.y], color: T.color } : { t: 'arrow', from: [m.x, m.y], to: [H.x, H.y] });
        hit(Math.round(m.dmg * (T.reload ? T.reload.x : 1)), T.fixed ? 'strikes' : 'shoots');
        return;
      }
      if (!held && !step(s, m, d, (v, bv) => v < bv)) smash();
      return;
    }
    // The executioner, once you are hurt enough.
    if (near && T.culls && H.hp < heroD(H).hp * T.culls.below) { hit(Math.round(m.dmg * T.culls.x), 'brings the axe down on'); return; }
    if (near) { hit(m.dmg, 'hits'); if (T.trail) m.bit = true; }
    else if (T.rounds && !held) {
      // The turnkey: the way round, taking the others for walls. It keeps
      // to it for a while, or it would turn back each time one of them moved.
      const round = () => {
        const put = s.mons.filter((o) => o !== m && o.awake && !s.walls[o.y * s.w + o.x]);
        for (const o of put) s.walls[o.y * s.w + o.x] = 1;
        const e = dist(s, H.x, H.y);
        for (const o of put) s.walls[o.y * s.w + o.x] = 0;
        const v = e[m.y * s.w + m.x];
        return v > 0 && v <= T.rounds.far ? e : null;
      };
      if (m.round > 0) { m.round--; const e = round(); if (e && step(s, m, e, (v, bv) => v < bv)) return; }
      if (step(s, m, d, (v, bv) => v < bv)) return;
      const e = round();
      if (e) { m.round = T.rounds.keep; step(s, m, e, (v, bv) => v < bv); } else smash();
    }
    // A digger looks to the rock first, and again when its way is taken.
    else if (!held && !(T.digs && tunnel(s, m, d, ev, false)) && !step(s, m, d, (v, bv) => v < bv) && !(T.digs && tunnel(s, m, d, ev, true))) smash();
  }

  // ---- the run save ----
  // A level as plain data, for JSON: the typed arrays as strings or plain
  // arrays, the rng as its state. Not saved: mastery (the line's own, saved
  // beside it and handed back on load) and vis (worked out again by view).
  // Everything else in a level is plain data already; a new field on `s`
  // is saved without touching this, as long as it is not a reference into
  // another part of the level (JSON would split it into two copies).
  // ---- the save file (Tom, 2026-12-22) ----
  // A browser keeps a save per address, so the save of a double-clicked
  // index.html is out of reach of the same game on a website. A file is the
  // way across, and a backup. The save goes in as the very string that was
  // stored, so what comes back is what went out, and a save that will not
  // load can still be carried out and looked at.
  const saveFile = (raw, at = new Date()) => JSON.stringify({ game: 'descendant', version: B.version, at: at.toISOString(), save: raw });
  // Reads one back: { raw, name, gen, xp, version, at, where } or { error },
  // the error worded for the player. `raw` is what to store.
  function readSaveFile(text) {
    const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    let f, sv;
    try { f = JSON.parse(text); } catch (e) { return { error: 'That file is not a Descendant save: it could not be read.' }; }
    if (!obj(f) || f.game !== 'descendant' || typeof f.save !== 'string') return { error: 'That file is not a Descendant save.' };
    try { sv = JSON.parse(f.save); } catch (e) { return { error: 'The save in that file is damaged: it could not be read.' }; }
    if (!obj(sv) || !obj(sv.mastery)) return { error: 'The save in that file is damaged: parts of it are missing.' };
    // The page writes names from the save straight into its markup, and a
    // save file may come from anyone: one holding markup of its own could
    // run as a script here. The game never puts these characters in a save
    // except in the log's lines, which are only talk, so the log is dropped
    // and anything else holding them is refused.
    if (obj(sv.run)) sv.run.log = [];
    const clean = (x) => typeof x === 'string' ? !/[<>"]/.test(x)
      : !x || typeof x !== 'object' || Object.entries(x).every(([k, v]) => clean(k) && clean(v));
    if (!clean(sv)) return { error: 'The save in that file holds text the game never writes, so it was not loaded.' };
    const L = obj(sv.life) ? sv.life : {}, at = new Date(f.at), r = obj(sv.run) && obj(sv.run.s) ? sv.run : null;
    return {
      raw: JSON.stringify(sv), name: L.name || 'A hero', gen: L.gen || 1, xp: (sv.bank && sv.bank.xp) || 0,
      version: /^[\w.]{1,12}$/.test(f.version) ? f.version : '?', at: isNaN(at) ? null : at,
      where: !r ? 'between lives' : r.town ? 'in town' : B.dungeons[r.s.dungeon] ? `${B.dungeons[r.s.dungeon].name}, depth ${r.s.depth}` : 'mid-run',
    };
  }

  function packRun(s) {
    const o = { ...s, rand: s.rand.a, walls: s.walls.join(''), seen: s.seen.join(''), roomOf: Array.from(s.roomOf) };
    delete o.mastery; delete o.vis;
    return o;
  }
  function unpackRun(o, mastery) {
    const s = { ...o, mastery, walls: Uint8Array.from(o.walls, Number), seen: Uint8Array.from(o.seen, Number),
      roomOf: Int16Array.from(o.roomOf), vis: new Uint8Array(o.w * o.h), rand: rng(0) };
    s.rand.a = o.rand >>> 0;
    // Ids are counted from page load: start past every id the run holds,
    // so a monster or item made after loading never shares one.
    for (const m of [...s.mons, ...(s.under || [])]) ids = Math.max(ids, m.id);
    const items = [...Object.values(s.hero.gear || {}), ...(s.hero.bag || []), ...(s.loot || []).map((l) => l.item || (l.pack && l.pack.item))];
    for (const it of items) if (it) itemIds = Math.max(itemIds, it.id);
    // An item's numbers come from its base, depth and affix rolls, under
    // today's rules (a resistance ceiling, say): worked out again on load,
    // never trusted from the save.
    refreshItems(items);
    // Quicken was a buff, before 1.13, and there was one ball at a time.
    if (s.hero.buffs) delete s.hero.buffs.quick;
    if (s.ball) { s.balls = [s.ball]; delete s.ball; }
    view(s);
    return s;
  }

  const R = {
    shutAt, doorAt, openDoor, listen, packOf, placePack, heirlooms, heirPrice, RANK, DG, tooFar,
    charged, rises, hasQuick, quickIn, barred, gapAt, wallTiles, rollTiles, beamTiles, wayOut,
    path, sporeAt, lodeAt, wayAt, waveOn, whence, canSign, startSign,
    packRun, unpackRun, saveFile, readSaveFile, foeIce, rng, line, los, wall, monAt, dist, euclid, cheb, sees, SPELLS, spell, grow, shrink, costCap, capOf, flight,
    setUps, setSack, bagMax, veinAt, upLv, upPrice, learnX, keepShare, lastX, coneTiles, heartOf, thriftOf, heatOf, burnLeft, iceShards, armsOf, frostAura,
    hitsFor, earned, byHits, fitMastery, costOf, placedIn, freePoints, nextAt, inherit, kit, armourK, armourCut, afterArmour, castCost, priceOf, buy,
    curve, tiersOf, potionAt, pickPotion, noticeOf, unaware, weaknesses, iceAt, dodgeOf, inFight, freshMastery, freshHero, freshRun, freshStats, derived, placed, statPrice, newLevel, view, act, rest, castBlock, MT, armourOf, resist, wardItem, seesMon, resType, resOf, pierceOf, RES, heroSpeed, weightsAt, isUtility,
    boonOf, fadeBoons, runStep, runSides, runOpens, runWatch, schoolOf, lightOf, iceShell, sensed, auraX, spellMult, schoolSpells,
    hitHero, makeItem, makeArtifact, artsAt, bossArt, artOf, givesOf, called, rollDepth, slayOf, lent, freeCast, senseR, itemMods, refreshItems, valueOf, sellPrice, salvageOf, slotAffixes, reforgeable, canReforge, reforgeOffers, startReforge, takeReforge, giftX, shapesOf, canReshape, reshape, single, singleX, gearThrift, weaponWord, withMax, heroD, equip, unequip, sell, pickUp, lootName, shopName, shopPrice,
  };
  if (typeof module !== 'undefined') module.exports = R; else root.RULES = R;
})(this);
