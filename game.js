// Drawing and input. The rules are in rules.js; this file only asks them.
//
// The layout (UI pass, Tom 2026-12-14): sorted by WHEN you need a thing,
// not one panel per system. On the map: health and mana (bottom centre),
// effects with moves left (top right), who and where (top left), the
// monster you point at or target, and yourself on hover. Under the map: two
// bars of ten slots (1-0, Shift+1-0) and the potions. Right: the log, full
// height. Everything else is a sheet or a modal: the character sheet (I),
// the camp (after a death or a retirement: the only place points come
// back out), the merchant, help (Esc).
(function () {
  const B = BAL, R = RULES, T = 22;
  // The tab's title carries the version, from the one place it is kept: a
  // title typed by hand said "test 14" until 1.2 was live (Tom, 2026-12-22).
  document.title = `Descendant ${B.version}`;
  const cv = document.getElementById('cv'), cx = cv.getContext('2d');
  // The map's size in the page's own pixels, whatever the screen makes of
  // them: everything on the canvas is drawn in these.
  const MW = B.level.w * T, MH = B.level.h * T;
  cv.style.width = MW + 'px'; cv.style.height = MH + 'px';
  const $ = (id) => document.getElementById(id);
  // Each panel is written through .view, which touches the page only when
  // the markup changed. Rewriting on every redraw replaced the slot button
  // under the pointer as it moved (hovering a slot redraws), so a press and
  // its release landed on different elements and no click ever fired: the
  // slots could not be changed (Tom, 2026-12-14). A scripted .click() skips
  // press and release, which is why testing missed it.
  for (const id of ['who', 'buffs', 'hpmp', 'tip', 'targetCard', 'bar0', 'bar1', 'pots', 'slotCard', 'sheet', 'shop', 'modal', 'itemCard', 'side']) {
    Object.defineProperty($(id), 'view', {
      get() { return this._view || ''; },
      set(h) { if (this._view !== h) { this._view = h; this.innerHTML = h; } },
    });
  }

  // ---- the save ----
  const KEY = 'spellwright1';
  // A save that exists but will not load is never written over (Tom,
  // 2026-12-16: a load that threw halfway left most of the line fresh, and
  // the next autosave replaced his line with it). `broken` holds the error;
  // save() refuses while it is set, and the page says so. "No save yet" is
  // the only failure that may start fresh: nothing is stored under KEY.
  const stored = localStorage.getItem(KEY);
  let broken = null;
  const loadFailed = (e) => { if (stored !== null && !broken) { broken = e; console.error('Save did not load; saving is off so it is not overwritten.', e); } };
  // Saves from test 1 held the bolt's mastery at the top level: move it in.
  const mastery = R.freshMastery();
  try {
    let old = JSON.parse(localStorage.getItem(KEY)).mastery;
    if ('xp' in old) old = { bolt: old };
    // Freeze became Frozen Field (2026-12-16): its hits carry over; its
    // placed points do not (other attributes), so they wait to be placed.
    if (old.freeze && !old.field) old.field = { hits: old.freeze.hits || 0, born: old.freeze.born || 0 };
    // Explosion's slam stopped growing and push began to (2026-12-19):
    // points placed in slam move to push, gear's lent ones with them.
    const ex = old.explosion;
    if (ex && ex.slam && !ex.push) { ex.push = ex.slam; delete ex.slam; if (ex.lent) ex.lent = ex.lent.map((a) => a === 'slam' ? 'push' : a); }
    for (const k of R.SPELLS) Object.assign(mastery[k], old[k]);
  } catch (e) { loadFailed(e); }
  for (const k of R.SPELLS) {
    const m = mastery[k], grow = B.spells[k].grow;
    // Saves from tests 1-4 counted mastery as points at 3 hits each, plus
    // the hits toward the next (xp). Turn that back into hits landed.
    if (!('hits' in m) || 'points' in m) {
      let pts = m.points || 0;
      for (const a of Object.keys(m)) if (a !== 'xp' && a !== 'points' && a !== 'hits' && a !== 'born') pts += m[a] || 0;
      m.hits = (m.hits || 0) + 3 * pts + (m.xp || 0);
      delete m.xp; delete m.points;
    }
    // Attributes a spell no longer grows are dropped; levels over a cap are
    // trimmed; more placed than the hits have earned clears the spell.
    for (const a of Object.keys(m)) {
      // plus and lent: what worn epics give the spell (rules.js fitMastery).
      if (a === 'hits' || a === 'born' || a === 'plus' || a === 'lent') continue;
      if (!(a in grow)) { delete m[a]; continue; }
      m[a] = Math.min(m[a], R.capOf(k, a));
    }
    if (R.freePoints(mastery, k) < 0) for (const a of Object.keys(grow)) m[a] = 0;
  }
  // Attributes, the experience bank, the line (test 6), the spells the line
  // knows and the schools in use (test 9), and the slot bars (UI pass).
  let stats = R.freshStats(), bank = { xp: 0, bought: 0, ups: {} }, life = null, line = [];
  // The rarities walked over without picking up (Items page, Pick up row),
  // saved with the line: a preference, not a hero's. Declared HERE, before
  // the load below reads it: declared further down (2026-12-16), reading
  // it threw (a let before its line), the load's catch swallowed that, every
  // field after it stayed fresh, and the next save wrote the fresh values
  // over Tom's line.
  let leave = [];
  let known = [...B.schools.start], schools = ['arcane'], bars = [Array(10).fill(null), Array(10).fill(null)];
  // What death keeps (test 13): the chest of heirlooms, the heirloom places
  // bought, the quests done, and the fallen's pack waiting to be reclaimed.
  let chest = [], heirsBought = 0, quests = {}, pack = null;
  // The second dungeon (test 14): the waystones the line has touched, by
  // dungeon, and the entry Enter goes down to.
  let waypoints = {}, entry = { d: 'trial', depth: 1 };
  // The forge (2026-12-16): the ingots the smith keeps for the line.
  let ingots = 0;
  // One-time tips (Tom, 2026-12-20): the tips this line has been shown,
  // by key. Kept through Forget everything: the player has still read them.
  let tips = {};
  // The guide's cards (guide.js) this line has read, by section. Null after
  // a load: a save from before the guide (2026-12-22), whose open sections
  // are marked read below, once what is open can be asked.
  let cards = {};
  // The bestiary: every kind of monster the line has met, { n: kills }, by
  // key (guide.js bestiary). Null after a load from before it (2026-12-22):
  // kills were never counted by kind, so it starts from the dungeons
  // conquered, below. beastAt: the kind its page shows, the latest news.
  let beasts = {}, beastAt = null;
  // The version whose change notes this player has seen: this one for a new
  // player, to whom nothing is news.
  let seen = B.version;
  // A potion group's pinned tier (right-click its slot), else null: the
  // game picks (rules.js pickPotion). Saved, as the bars are.
  let potPin = {};
  try {
    const sv = JSON.parse(localStorage.getItem(KEY));
    if (sv.waypoints) waypoints = sv.waypoints;
    if (Array.isArray(sv.leave)) leave = sv.leave;
    if (sv.ingots > 0) ingots = sv.ingots;
    // A save from before tips with a death or a conquest behind it is a
    // player who knows the game: it gets none of them.
    cards = sv.cards || null;
    beasts = sv.beasts ? Object.fromEntries(Object.entries(sv.beasts).filter(([k, e]) => Object.hasOwn(B.monsters, k) && e).map(([k, e]) => [k, { n: Math.max(0, Math.floor(e.n) || 0), ...(e.old ? { old: 1 } : {}) }])) : null;
    seen = sv.seen || null;
    if (sv.tips) tips = sv.tips;
    else if ((sv.line && sv.line.length) || (sv.quests && sv.quests.conquer)) tips = { old: 1 };
    if (sv.potPin) potPin = Object.fromEntries(Object.entries(sv.potPin).filter(([, k]) => B.shop[k]));
    if (sv.entry && B.dungeons[sv.entry.d]) entry = sv.entry;
    if (sv.chest) { chest = sv.chest; R.refreshItems(chest); }
    if (sv.heirsBought) heirsBought = sv.heirsBought;
    if (sv.quests) quests = sv.quests;
    if (sv.pack) { pack = sv.pack; R.refreshItems([pack.item]); }
    // Only today's attributes: points in one since removed (Charisma,
    // 2026-12-17) are dropped, and so return to the budget to place again.
    if (sv.stats) for (const k of B.stats.order) if (sv.stats[k] > 0) stats[k] = sv.stats[k];
    if (sv.bank) bank = Object.assign(bank, sv.bank);
    bank.ups = bank.ups || {};
    R.setUps(bank.ups);
    if (sv.life) life = sv.life;
    if (sv.line) line = sv.line;
    const renamed = (k) => k === 'freeze' ? 'field' : k;
    if (sv.known) known = sv.known.map(renamed).filter((k) => B.spells[k]);
    // A save from before schools: Frost was everyone's then. Keep it, and
    // its school, so a line with Frost hits does not lose the spell.
    else if (mastery.frost.hits > 0) { known.push('frost'); schools.push('cold'); }
    if (sv.schools) schools = sv.schools.filter((c) => B.schools[c]).slice(0, B.schools.max);
    // Found books (a boss's prize) teach their school for good. Dark I, the
    // Magister's prize until 2026-12-15, is the Manual of Assassination now.
    if (quests.books) {
      quests.books = quests.books.map((b) => b === 'dark' ? 'assassination' : b);
      for (const b of quests.books) if (B.schools[b]) known.push(...B.schools[b].spells.filter((k) => !known.includes(k)));
    }
    if (sv.bars) bars = [0, 1].map((b) => Array.from({ length: 10 }, (_, i) => (sv.bars[b] && B.spells[renamed(sv.bars[b][i])]) ? renamed(sv.bars[b][i]) : null));
  } catch (e) { loadFailed(e); }
  const NAMES = ['Wren', 'Aldo', 'Mira', 'Corvin', 'Isla', 'Tamsin', 'Brann', 'Odile', 'Fenn', 'Hale', 'Ysolde', 'Piers',
    'Rook', 'Elsbeth', 'Garrick', 'Nell', 'Osric', 'Thea', 'Ludo', 'Sabine', 'Cass', 'Edric', 'Maud', 'Jory'];
  const newLife = (gen) => ({ gen, name: NAMES[Math.floor(Math.random() * NAMES.length)] });
  if (!life) life = newLife(line.length + 1);
  // The run (2026-12-14): the level, the hero with gold, gear and potions,
  // the log's tail. Saved with everything else after every action, so a
  // reload puts you back where you stood, and there is only ever one copy:
  // reloading cannot undo a fight. A run that is over (death, retirement),
  // or not yet started (the camp), saves as null; a death or a retirement
  // still takes the gold, gear and potions.
  // A living hero between dives, in town (test 14), is a run too: it saves,
  // and loads back into town.
  // `replaced`: an imported save is stored and the page is about to reload.
  // The reload fires pagehide, which saves, and that would write this line
  // over the one just brought in.
  let replaced = false;
  const save = () => broken || replaced ? undefined : localStorage.setItem(KEY, JSON.stringify({ mastery, stats, bank, life, line, known, schools, bars, chest, heirsBought, quests, pack, waypoints, entry, leave, ingots, potPin, tips, cards, beasts, seen,
    run: s && !s.over && (!camp || alive()) ? { s: R.packRun(s), log: log.slice(-100), banked, cur, town: camp } : null }));
  const budget = () => B.stats.budget + bank.bought;

  // What this character can cast now: known, and of a school in use.
  const own = () => B.schools.order.filter((c) => schools.includes(c)).flatMap((c) => R.schoolSpells(c)).filter((k) => known.includes(k));
  // And what a worn Artifact lends (Shadowstep's Shadow Leap), known or not.
  const lentNow = () => s && (!camp || alive()) ? R.SPELLS.filter((k) => R.lent(s.hero, k)) : [];
  const castable = () => { const mine = own(); return [...mine, ...lentNow().filter((k) => !mine.includes(k))]; };
  // A school's book of a tier (1, or 2 and 3 from the Loremaster): what it
  // teaches, and whether the line knows all of it already.
  const bookOf = (c, tier = 1) => tier > 1 ? B.schools[c]['tier' + tier] : { book: B.schools[c].book, spells: B.schools[c].spells };
  const bookDone = (c, tier = 1) => bookOf(c, tier).spells.every((k) => known.includes(k));
  // A spell that becomes castable and is in no slot goes into the first
  // empty one, top bar first, so learning a book needs no setting up.
  function fillBars() {
    for (const k of castable()) {
      // Phoenix Heart and Quicken work by themselves: nothing to press.
      if (B.spells[k].kind === 'passive' || bars.some((b) => b.includes(k))) continue;
      for (const b of bars) { const i = b.indexOf(null); if (i >= 0) { b[i] = k; break; } }
    }
  }
  // A spell whose school is no longer in use leaves its slot (Tom,
  // 2026-12-20): a school dropped at camp, after a death or retiring, left
  // its spells greyed on the bars for every heir after. The hole it leaves
  // is where the new school's spells go, so a swap keeps the layout.
  function clearBars() {
    const ok = castable();
    for (const b of bars) for (let i = 0; i < b.length; i++) if (b[i] && (!ok.includes(b[i]) || B.spells[b[i]].kind === 'passive')) b[i] = null;
  }
  // Gear put on or off: a lent spell comes onto the bar, or leaves it.
  // Only that one: a spell the player took off the bar stays off.
  function armLent() {
    clearBars();
    for (const k of lentNow()) {
      if (bars.some((b) => b.includes(k))) continue;
      const b = bars.find((x) => x.includes(null));
      if (b) b[b.indexOf(null)] = k;
      say([{ t: b ? 'good' : 'warn', msg: b ? `${B.spells[k].name} is on your bar, for as long as you wear it.` : `Your bar is full: right-click a slot to put ${B.spells[k].name} on it.` }]);
    }
    if (!castable().includes(cur)) cur = castable()[0] || null;
  }
  const arm = () => {
    clearBars();
    fillBars();
    // The rules hold a lent spell apart: free, on its own clock.
    if (s) s.hero.spells = own();
    if (!castable().includes(cur)) cur = castable()[0] || null;
  };

  // ---- state ----
  // camp: the sheet between runs, open at load, after a death (once the
  // death has been read) and after retiring. It is the only time points
  // come back out (Tom: death allows a full respec). sheet: the same sheet
  // mid-run, + only. modal: 'card' (a new part of the guide, `card` says
  // which) | 'pick' (choosing a slot's spell) |
  // 'confirm' (Retire, Forget everything: `asking` says which) | 'save'
  // (the save file; `incoming`: the file picked, read, waiting for a yes).
  // page: the sheet's page (the menu pass): stats | spells | items | quests.
  let s, log = [], hover = null, target = null, fx = [], cur = 'bolt', banked = 0, fell = null;
  let camp = true, sheet = false, modal = null, pickSlot = null, mouse = { x: 0, y: 0 }, slotHover = null, itemHover = null;
  let incoming = null, card = null;
  // The guide's page: the section open on it, and the page to go back to
  // when it was opened by Esc or the ?, so I still opens where you were.
  let guideAt = 'moving', backTo = null;
  // The change notes, once fetched: a list, or false if they would not load.
  let news = null, newsAt = null;
  let page = 'stats', asking = null, itemFilter = 'all', itemSort = 'found';
  const seed = () => (Math.random() * 2 ** 32) >>> 0;
  // The town (test 14) exists once the Trial is conquered; until then the
  // camp. A hero who has been down and lives is "alive": in town between
  // dives they keep their run, and nothing respecs (Tom: mages do not just
  // switch schools). Only a new generation, before its first step, does.
  const town = () => !!quests.conquer;
  // run.out is set when the hero first leaves camp; a count of turns would
  // call a hero who reached town without taking one "new" (and let them
  // respec), as the first browser test of this did.
  const alive = () => !!s && !s.over && !!s.run.out;
  const canEdit = () => camp && !alive();
  const DG = (d) => R.DG(d);
  const levelOpts = (d) => ({ dungeon: d, captive: !quests.conquer, town: town(), rescued: quests.rescued || {} });
  const rescued = (who) => !!(quests.rescued && quests.rescued[who]);
  const cleared = (d) => d === 'trial' ? !!quests.conquer : !!(quests.cleared && quests.cleared[d]);
  // A dungeon opens with the town, or (after) with another's conquest.
  // The Mines are the smith's to offer, and he can be left behind: the
  // Warrens fall without freeing him.
  // The Throne waits for all three ends of the valley (`after`, a list).
  const dungeonOpen = (d) => d === 'trial' || (town() && [].concat(DG(d).after || []).every(cleared) && (DG(d).giver !== 'smith' || rescued('smith')));
  const entries = (d) => [DG(d).top, ...(waypoints[d] || [])].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  // The developer's way straight to a boss's floor (Tom, 2026-12-24: "it's
  // slow for me to try it with so many levels"), for every dungeon open to
  // the line. Only where the game is served from this machine (serve.js), so
  // it can ship with the rest and no player on the site ever sees it. Not a
  // waystone: it is never saved as one, so a save taken to the site has only
  // the entries it earned. The floor itself is real: a win counts, so does
  // a death.
  const DEV = ['localhost', '127.0.0.1'].includes(location.hostname);
  const devEntry = (d) => DEV && DG(d).boss && !entries(d).includes(DG(d).bottom) ? DG(d).bottom : null;
  const canEnter = (d, depth) => !!B.dungeons[d] && dungeonOpen(d) && (entries(d).includes(depth) || (depth != null && depth === devEntry(d)));
  // What a level says as you arrive: where you are, and what is on it.
  function arrival() {
    const D = DG(s.dungeon), bits = [`${D.name}, depth ${s.depth} (${D.top}–${D.bottom}).`];
    if (s.layout === 'caves') bits.push('No halls here, only caves, and no light but yours.');
    else if (s.day) bits.push(`Open ground, and ${s.layout === 'round' ? 'huts' : 'halls'} standing on it.`);
    else if (s.layout === 'cells') bits.push('Long lamplit halls, with cells down both sides. Some of the doors are shut.');
    else if (s.layout === 'halls') bits.push('Great halls, lit from end to end, and full of pillars.');
    else if (!s.rooms.some((o) => o.lit)) bits.push('Every room here is dark.');
    if (s.merchant) bits.push('A merchant keeps shop on this level.');
    if (s.waystone) bits.push('A waystone stands somewhere on this level.');
    if (s.lode) bits.push('Old workings: there is a lode somewhere on this level.');
    if (s.captive && s.captive.who === 'smith') bits.push('Somewhere on this level, hammering: they keep the smith here.');
    else if (s.captive && s.captive.who === 'miner') bits.push('Somewhere on this level, a light that is not theirs: a lost miner.');
    else if (s.captive && s.captive.who === 'alchemist') bits.push('Glass clinks somewhere on this level, behind a door: they keep the alchemist here, and not alone.');
    else if (s.captive && s.captive.who === 'master') bits.push('Somewhere on this level, one hammer, very patient: somebody has been down here a long time.');
    else if (s.captive) bits.push('The bottom. The lost merchant is down here somewhere.');
    else if (s.bossAt && !s.portal) bits.push('The bottom. Something old is waiting here.');
    else if (s.portal) bits.push('The bottom: somewhere here is a portal to town.');
    return bits.join(' ');
  }

  // ---- heirlooms (test 13) ----
  // Places: none until the dungeon is first conquered, then one, plus each
  // bought. Every item marked counts, carried or in the chest.
  const allowance = () => quests.conquer ? 1 + heirsBought : 0;
  const nextHeir = () => R.heirPrice(heirsBought, rescued('smith'), cleared('mines'), cleared('lowerMines'));
  const marked = () => chest.filter((it) => it.heir).length + (s && !s.over && (!camp || alive()) ? R.heirlooms(s.hero).length : 0);
  // The pack goes down with the level it waits on, every visit.
  const packHere = () => {
    if (!pack || s.depth !== pack.depth || (pack.dungeon || 'trial') !== s.dungeon) return;
    R.placePack(s, pack);
    say([{ t: 'warn', msg: `${pack.owner}'s pack is on this level, marked on your map (&), and something sleeps beside it.` }]);
  };

  function newRun(d = 'trial', depth = 1) {
    s = R.newLevel(seed(), depth, mastery, R.freshHero(stats), R.freshRun(), 'up', levelOpts(d));
    target = null; fx = []; log = []; banked = 0; fell = null; arm();
    const inh = R.SPELLS.filter((k) => mastery[k].born >= 1).map((k) => `${B.spells[k].name} ${Math.floor(mastery[k].born)} hits`);
    const D = DG(d);
    say([{ t: 'muted', msg: `${life.name}, generation ${life.gen}, goes down.${inh.length ? ` Inherited: ${inh.join(', ')}.` : ''}${D.merchant.length ? ` A merchant keeps shop in the ${D.name} on depth ${D.merchant.join(' and ')}.` : ''}` }, { t: 'muted', msg: arrival() }]);
    packHere();
  }
  // Into a dungeon from town (test 14): a new level at the entry, carrying
  // the hero and the run.
  function enter(d, depth) {
    s = R.newLevel(seed(), depth, mastery, s.hero, s.run, 'up', levelOpts(d));
    target = null; fx = [];
    say([{ t: 'muted', msg: arrival() }]);
    packHere();
  }
  // Leaving the camp or town for an entry (the Dungeons page; Enter takes
  // the last one): a fresh run if the last one is over; a new hero at full
  // health and mana for whatever was placed; a living hero from town. What
  // was chosen from the chest goes with the hero: worn where its slot is
  // free, else in the bag; anything with no room stays in the chest.
  function goDown(d = entry.d, depth = entry.depth, sure) {
    if (!camp) return;
    if (!sure && unready().length) { diveTo = [d, depth]; asking = 'dive'; modal = 'confirm'; draw(); return; }
    if (!canEnter(d, depth)) { d = 'trial'; depth = 1; }
    entry = { d, depth };
    if (s.over) newRun(d, depth);
    else {
      if (!alive()) { const h = R.freshHero(stats); Object.assign(s.hero, { hp: h.hp, mp: h.mp, stats: h.stats }); arm(); }
      if (alive() || s.dungeon !== d || s.depth !== depth) {
        // A new hero's level was built, and announced, on the Trial's top
        // when the last one ended: going elsewhere replaces that arrival line
        // rather than logging two places in a row.
        if (!alive() && log.length && log[log.length - 1].msg === arrival()) log.pop();
        enter(d, depth);
      }
    }
    s.run.out = true;
    const H = s.hero, went = [];
    for (const it of chest.filter((x) => x.take)) {
      const slot = it.slot !== 'ring' ? it.slot : !H.gear.ring1 ? 'ring1' : !H.gear.ring2 ? 'ring2' : null;
      if (slot && !H.gear[slot]) H.gear[slot] = it;
      else if (H.bag.length < R.bagMax()) H.bag.push(it);
      else continue;
      delete it.take; chest.splice(chest.indexOf(it), 1); went.push(it.name);
    }
    const D = R.heroD(H); H.hp = D.hp; H.mp = D.mp;
    if (went.length) say([{ t: 'good', msg: `From the chest: ${went.join(', ')}.` }]);
    armLent();
    camp = false; sheet = false; tip(); save(); draw();
  }
  // Before a new generation's first step (Tom, 2026-12-20): what a new
  // player walks past at camp. Warnings, not gates: a hero may want no
  // heirloom, and points can still go in mid-dive. A living hero in town
  // is asked nothing.
  let diveTo = null;
  function unready() {
    if (alive()) return [];
    const out = [], left = budget() - R.placed(stats), heirs = chest.filter((it) => it.heir);
    if (left > 0) out.push(`${left} attribute ${left === 1 ? 'point is' : 'points are'} not placed (Stats).`);
    if (heirs.length && !heirs.some((it) => it.take)) out.push(heirs.length === 1 ? 'The heirloom in the chest stays behind (Items: click it to take it).' : `None of the ${heirs.length} heirlooms in the chest go down with you (Items: click one to take it).`);
    return out;
  }
  // The tips, in the order they are offered: at most one an action, the
  // first whose moment has come, so they arrive one at a time and never in
  // a pile. Each is shown once a line, in the log.
  const TIPS = [
    { k: 'foe', when: () => visible().some((m) => m.awake), msg: () => `A monster. ${slotKey(cur)} casts ${cur ? B.spells[cur].name : 'your spell'} at the one in the blue square; Tab moves the square. Walking into a monster swings your staff.` },
    { k: 'sleep', when: () => visible().some((m) => !m.awake), msg: () => 'A "z" is asleep. Its yellow circle is how close it lets you come before it wakes, and a monster that wakes cries out: the sleepers near it wake too.' },
    { k: 'hurt', when: () => s.hero.hp < R.heroD(s.hero).hp / 2, msg: () => 'Below half health. H drinks a healing potion; X rests until healed, once nothing awake can see you. Your @ turns red below a quarter.' },
    { k: 'mana', when: () => cur && s.hero.mp < R.castCost(s, cur), msg: () => 'Out of mana for that spell. Mana comes back fast once no awake monster can see you: step out of sight, or rest with X. Your staff costs nothing.' },
    { k: 'gear', when: () => s.hero.bag.length > 0, msg: () => 'Gear in your bag. I opens your sheet and 3 its Items page: click an item to wear it, hover to compare it with what you wear.' },
    { k: 'point', when: () => castable().some((k) => R.freePoints(mastery, k) > 0), msg: () => 'A slot glows: its spell has a mastery point waiting. Hover the slot and spend it on the card, or I then 2 for the Spells page.' },
    { k: 'stairs', when: () => s.stairs.down && s.seen[s.stairs.down[1] * s.w + s.stairs.down[0]], msg: () => 'The > is the way down: stand on it and press Enter. Deeper is harder and richer. Hold Shift with a direction to run.' },
    { k: 'merchant', when: () => s.merchant && s.vis[s.merchant.y * s.w + s.merchant.x], msg: () => 'The merchant (M): walk into him to trade. A school\'s book teaches its spells for good, to every heir after you.' },
  ];
  const slotKey = (k) => { for (const b of [0, 1]) { const i = bars[b].indexOf(k); if (i >= 0) return `${b ? 'Shift+' : ''}${(i + 1) % 10}`; } return 'Its slot key'; };
  function tip() {
    if (!s || s.over || camp || tips.old) return;
    const t = TIPS.find((t) => !tips[t.k] && t.when());
    if (!t) return;
    tips[t.k] = 1;
    say([{ t: 'tip', msg: `Tip: ${t.msg()}` }]);
  }
  // To town (test 14): through a bottom portal, a waystone, or the top
  // level's stairs up. Rested, keeping gold, gear, potions and the run;
  // nothing respecs. The first portal out of the Trial conquers it (test
  // 13's quest) and makes the town: the freed merchant keeps shop there,
  // and the Cave of Abyss opens.
  function toTown(how) {
    const H = s.hero, D = R.heroD(H);
    H.hp = D.hp; H.mp = D.mp; delete H.burn; delete H.poison; delete H.rust; delete H.boons; delete H.wards; delete H.riposte; delete H.mirror; delete H.ashes; s.go = null; s.trading = false;
    const first = how === 'portal' && s.dungeon === 'trial' && !quests.conquer;
    if (first) quests.conquer = true;
    camp = true; sheet = false; page = 'dungeons'; target = null;
    say([{ t: 'good', msg: `You come out in town, rested, with ${H.gold} gold.` }]);
    if (first) say([{ t: 'r-rare', msg: 'The Trial of Beginners is conquered, and there is a town now: the merchant you freed keeps shop in it (the Merchant page). Heirlooms are open to your line: mark an item with ★ (Items) and it outlives its owner, waiting in the chest. A new dungeon is open: the Cave of Abyss (Dungeons).' }]);
  }
  // The boss's first fall in a dungeon is its conquest, and the prize.
  function bossDown() {
    s.bossDown = false;
    const d = s.dungeon, D = DG(d);
    if (cleared(d)) { say([{ t: 'good', msg: `${D.name} is quiet again. The portal home is open where ${B.monsters[D.boss.k].they || 'he'} fell.` }]); return; }
    const before = B.dungeons.order.filter(dungeonOpen);
    quests.cleared = { ...(quests.cleared || {}), [d]: true };
    if (D.prize) {
      quests.books = [...(quests.books || []), D.prize];
      const S = B.schools[D.prize];
      known.push(...S.spells.filter((k) => !known.includes(k)));
      const names = S.spells.map((k) => B.spells[k].name).join(', ');
      const slot = !schools.includes(D.prize) && schools.length < B.schools.max;
      if (slot) schools.push(D.prize);
      say([{ t: 'r-rare', msg: `Among his robes, a black book: the ${S.book}. Not a mage's at all. Your line keeps it, and learns ${names}. ${slot ? `${S.name} is now one of your schools.` : `Both your school slots are full: you can take up ${S.name} at camp, after a death or retiring.`}` }]);
      arm();
    }
    if (D.frees === 'loremaster') {
      quests.rescued = { ...(quests.rescued || {}), loremaster: true };
      say([{ t: 'r-rare', msg: 'Behind the warlord\'s throne, in a cage of spears, an old man looks up from a book he should not have been able to keep. "So the line still walks. Good. Take me home: there is a great deal your family was never told."' }]);
      const opens = B.dungeons.order.filter((x) => DG(x).giver === 'loremaster' && dungeonOpen(x)).map((x) => `the ${DG(x).name}`);
      if (opens.length) say([{ t: 'r-rare', msg: `He has work for your line, too: ${opens.join(', ')} (the Quests and Dungeons pages).` }]);
    }
    if (d === 'mines') say([{ t: 'r-rare', msg: `The smith keeps his word: a bigger chest. ${B.items.heirloom.mines.length} more heirloom places are for sale on the Items page.` }]);
    if (d === 'lowerMines') packs();
    if (d === 'lowerMines') say([{ t: 'good', msg: `The smith builds the chest out again: ${B.items.heirloom.lower.length} more heirloom places are for sale on the Items page. And your bag holds ${R.bagMax()} now, as will every heir's.` }, { t: 'r-rare', msg: `Under her there is ore, and under the ore a lamp, very old, still a quarter full. ${rescued('master') ? 'You take it home. "Mine," says the smith\'s old master, and will not say more.' : 'Somebody was here before you, and did not go back up this way.'}` }]);
    if (d === 'eastWing') say([{ t: 'r-rare', msg: `On his ring, among a hundred others, the key to a cabinet: ${rescued('alchemist') ? 'the alchemist\'s own' : 'an alchemist\'s, by the smell of it'}. ${rescued('alchemist') ? 'There' : 'Once they are free, there'} is a ${B.shop.wardAll.name.toLowerCase()} at the merchant's.` }]);
    if (d === 'throne') say([{ t: 'r-rare', msg: 'The light goes out of the pillars one by one. "Then it is nobody\'s," says the Loremaster, when you tell it in town. "What it knew, I mean. The deep books, the ones I never dared to finish. They are on the shelf for you now."' }, { t: 'good', msg: `The Loremaster sells a third book for each school of the elements, and Arcane: the Merchant page, ${B.schools.tier3Price} gold.` }]);
    say([{ t: 'r-rare', msg: `${D.name} is conquered.` }]);
    // The last of the three ends of the valley opens what lies behind them.
    if (!before.includes('throne') && dungeonOpen('throne')) say([{ t: 'r-rare', msg: `All three ends of the valley are quiet, and something behind them is not. The Loremaster has one more place for you: the ${DG('throne').name} (the Quests and Dungeons pages).` }]);
  }
  // Retire (Tom, 2026-12-14): end the run by choice, and with it the
  // character: a new generation, as after a death (20% of the hits passed
  // down), losing the run's gold, gear and potions; heirlooms go to the
  // chest. It buys the camp's full respec and school changes; "if you want
  // to remove/change things, then that's the price." Confirmed since the
  // menu pass (Tom: resets here are seldom, unlike an idle game's).
  function retire() {
    if (s.over || (camp && !alive())) return;
    s.over = 'retired';
    say([{ t: 'warn', msg: `${life.name} retires from the dungeon, leaving ${s.hero.gold} gold and everything carried.` }]);
    mourn(true);
    camp = true; sheet = false; save(); draw();
  }
  // Trading: at a merchant in a dungeon, or with the freed one in town.
  const shopOpen = () => !!s && !s.over && (s.trading || (camp && town()));
  function shop(key) {
    if (!shopOpen()) return;
    const r = R.buy(s.hero, key);
    say([{ t: r.ok ? 'good' : 'warn', msg: r.msg }]);
    save(); draw();
  }
  // Gear (test 12): wearing, taking off, dropping and selling take no turn.
  const gearMsg = (msg) => {
    if (msg) say([{ t: /full/.test(msg) ? 'warn' : 'good', msg }]);
    // An epic's +1 comes and goes with it: off, its points come back out.
    const lost = R.fitMastery(mastery, s.hero);
    if (lost.length) say([{ t: 'warn', msg: `${lost.join(', ')} ${lost.length > 1 ? 'give' : 'gives'} back the point the gear lent.` }]);
    armLent();
    itemHover = null; showItemCard(); save(); draw();
  };
  const gearOk = () => s && !s.over && (!camp || alive());
  const equipI = (i) => gearOk() && gearMsg(R.equip(s.hero, i));
  const unequipS = (slot) => gearOk() && gearMsg(R.unequip(s.hero, slot));
  // An heirloom is never dropped or sold by accident: take the mark off first.
  const heirNo = (it, what) => it && it.heir && (say([{ t: 'warn', msg: `${R.called(it, true)} is an heirloom: take its ★ off before you ${what} it.` }]), draw(), true);
  function dropI(i) {
    const H = s.hero, it = gearOk() && !camp && H.bag[i];
    if (!it || heirNo(it, 'drop')) return;
    H.bag.splice(i, 1); (s.loot = s.loot || []).push({ x: H.x, y: H.y, item: it });
    gearMsg(`You drop ${R.called(it)}.`);
  }
  // Developer only (never on the published page): an Artifact into the bag,
  // found on the depth you are on, to try without waiting for one to drop.
  function devArt(k) {
    if (!DEV || !gearOk() || s.hero.bag.length >= R.bagMax()) return;
    const d = Math.max(fightDepth(), B.items.artifacts.pieces[k].from), it = R.makeArtifact(Math.random, d, k);
    s.hero.bag.push(it); gearMsg(`(dev) ${R.called(it, true)}, as found on depth ${d}.`);
  }
  // Drink from a slot or a key: a potion group drinks the tier the pin or
  // the game picks (rules.js pickPotion); anything else, itself.
  function quaff(key) {
    const g = B.shop[key] && B.shop[key].group;
    if (!g) { act({ type: 'quaff', item: key }); return; }
    const k = R.pickPotion(s.hero, g, potPin[g]);
    if (k) act({ type: 'quaff', item: k });
    else { say([{ t: 'warn', msg: 'No healing potions left.' }]); draw(); }
  }
  const sellI = (i) => gearOk() && shopOpen() && !heirNo(s.hero.bag[i], 'sell') && gearMsg(R.sell(s.hero, i));
  // The smith's forge (2026-12-16), in town once he is free, for a living
  // hero (the gold is the hero's; the ingots are the line's).
  const forgeOpen = () => camp && town() && rescued('smith') && alive();
  // The deepest the line has reached: the fallen's records and this hero's.
  const deepest = () => Math.max(1, ...line.map((x) => x.deepest || x.depth || 1), (s && s.run && s.run.deepest) || 1);
  function salvageI(i) {
    const it = forgeOpen() && s.hero.bag[i], n = R.salvageOf(it);
    if (!n || heirNo(it, 'salvage')) return;
    s.hero.bag.splice(i, 1); ingots += n;
    gearMsg(`The smith breaks ${R.called(it)} down: ${n} ingot${n > 1 ? 's' : ''} (${ingots} kept).`);
  }
  // Reforge (2026-12-17): pay for a try, then take one of its offers or
  // keep the old affix. A worn piece goes through withMax, so losing
  // Constitution or Wisdom cannot leave health or mana over the top.
  function reforgeI(v) {
    const [ref, a] = v.split('|'), { it } = itemOf(ref), cost = B.items.forge.reforge;
    if (!forgeOpen() || !R.canReforge(it, a)) return;
    if (ingots < cost) { say([{ t: 'warn', msg: `A reforge takes ${cost} ingots; you have ${ingots}.` }]); draw(); return; }
    ingots -= cost; R.startReforge(Math.random, it, a);
    gearMsg(`The smith reworks the ${affixLine(a, it.affixes.find((x) => x.a === a).v)} on ${R.called(it)} (${cost} ingots, ${ingots} kept). Pick what it becomes.`);
  }
  // An epic's signature (the Lower Mines): once the smith's old master is
  // home. Paid and answered as a reforge is.
  const sigLine = (o) => { const k = o.school + { lv: 'Lv', thrift: 'Thrift', drain: 'Drain', pierce: 'Pierce' }[o.k]; return MOD.find(([m]) => m === k)[1](B.items.signatures[o.k].v); };
  function signI(ref) {
    const { it } = itemOf(ref), cost = B.items.forge.sign;
    if (!forgeOpen() || !rescued('master') || !R.canSign(it)) return;
    if (ingots < cost) { say([{ t: 'warn', msg: `Changing a signature takes ${cost} ingots; you have ${ingots}.` }]); draw(); return; }
    ingots -= cost; R.startSign(Math.random, it);
    gearMsg(`The old master reads what is written in ${R.called(it)}, and shows the smith how it is done (${cost} ingots, ${ingots} kept). Pick what it becomes.`);
  }
  function takeReforgeI(v) {
    const [ref, n] = v.split('|'), { it, where } = itemOf(ref);
    if (!forgeOpen() || !it || !it.reforge) return;
    const o = it.reforge.offers[+n], sig = it.reforge.a === 'sig';
    if (where === 'worn') R.withMax(s.hero, () => R.takeReforge(it, +n)); else R.takeReforge(it, +n);
    gearMsg(o ? `${R.called(it, true)} now has ${sig ? sigLine(o) : affixLine(o.a, o.v)}.` : `${R.called(it, true)} keeps what it had.`);
  }
  // Reshape (2026-12-24): a weapon or off-hand made into another kind. A
  // worn orb becoming a shield takes its mana with it: withMax.
  function reshapeI(v) {
    const [ref, base] = v.split('|'), { it, where } = itemOf(ref), cost = B.items.forge.reshape;
    if (!forgeOpen() || !R.canReshape(it, base)) return;
    if (ingots < cost) { say([{ t: 'warn', msg: `Reshaping takes ${cost} ingots; you have ${ingots}.` }]); draw(); return; }
    const was = R.called(it);
    ingots -= cost;
    if (where === 'worn') R.withMax(s.hero, () => R.reshape(it, base)); else R.reshape(it, base);
    gearMsg(`The smith makes ${was} into a ${B.items.bases[base].name.toLowerCase()}${R.called(it) === was ? "" : `, ${R.called(it)}`}: everything else on it stays (${cost} ingots, ${ingots} kept).`);
  }
  // Mark or unmark an heirloom (★): any item, any time, within the places.
  // In the chest (camp only), unmarking makes it ordinary gear that goes
  // down with the next hero; nothing ordinary stays in the chest.
  function heirToggle(ref) {
    const { it, where } = itemOf(ref);
    if (!it || (where === 'chest' && !camp) || (where !== 'chest' && !gearOk())) return;
    if (it.heir) {
      it.heir = false;
      if (where === 'chest') it.take = true;
      say([{ t: 'muted', msg: `${R.called(it, true)} is no longer an heirloom${where === 'chest' ? ': it goes down with the next hero, as ordinary gear' : ''}.` }]);
    } else if (!quests.conquer) {
      say([{ t: 'warn', msg: 'Heirlooms open to your line once the dungeon is conquered: go through the portal at the bottom (Quests).' }]);
    } else if (marked() >= allowance()) {
      say([{ t: 'warn', msg: `${allowance() === 1 ? 'Your one heirloom place is' : `All ${allowance()} heirloom places are`} taken. Free one (take a ★ off) or buy another with experience on the Items page.` }]);
    } else {
      it.heir = true;
      say([{ t: 'r-rare', msg: `${R.called(it, true)} is an heirloom: when ${life.name}'s life ends it goes to the chest, not the grave. ${marked()} of ${allowance()} places.` }]);
    }
    itemHover = null; showItemCard(); save(); draw();
  }
  // At camp: choose what in the chest goes down with the next hero.
  function takeToggle(i) {
    const it = camp && chest[i];
    if (!it || !it.heir) return;
    it.take = !it.take; save(); draw();
  }
  function buyHeir() {
    const p = nextHeir();
    if (!quests.conquer || p === null || bank.xp < p) return;
    bank.xp -= p; heirsBought++;
    say([{ t: 'good', msg: `Bought an heirloom place for ${p} experience: ${allowance()} in all.` }]);
    save(); draw();
  }
  // A book (test 9): the line learns its spells for good. Into a free
  // school slot at once; with both slots taken, it waits for the camp.
  // Tier 2 (2026-12-17): the Loremaster's, in town once he is home, at
  // tier2Price for any school.
  // Tier 3 (2026-12-27): his too, once the Maelstrom is beaten.
  const bookPrice = (c, tier = 1) => tier === 3 ? B.schools.tier3Price : tier === 2 ? (B.schools.tier2Test || B.schools.tier2Price) : B.schools[c].price;
  const loreHas = (tier) => tier === 2 || (tier === 3 && cleared('throne'));
  const loreOpen = () => shopOpen() && camp && town() && rescued('loremaster');
  function buyBook(c, tier = 1) {
    if (!shopOpen() || !bookOf(c, tier) || bookDone(c, tier) || (tier > 1 && !(loreOpen() && loreHas(tier)))) return;
    const S = B.schools[c], bk = bookOf(c, tier), p = bookPrice(c, tier), H = s.hero;
    if (H.gold < p) { say([{ t: 'warn', msg: `${bk.book} costs ${p} gold; you have ${H.gold}.` }]); draw(); return; }
    H.gold -= p;
    const fresh = bk.spells.filter((k) => !known.includes(k));
    known.push(...fresh);
    const names = fresh.map((k) => B.spells[k].name).join(', ');
    if (!schools.includes(c) && schools.length < B.schools.max) {
      schools.push(c);
      say([{ t: 'good', msg: `You buy ${bk.book} for ${p} gold and learn ${names}. ${S.name} is now one of your schools.` }]);
    } else if (schools.includes(c)) say([{ t: 'good', msg: `You buy ${bk.book} for ${p} gold and learn ${names}.` }]);
    else say([{ t: 'good', msg: `You buy ${bk.book} for ${p} gold and learn ${names}. Both your school slots are full: you can take up ${S.name} at camp, after a death or retiring.` }]);
    arm(); save(); draw();
  }
  // Schools in use: one goes into a free slot any time; one comes out only
  // at camp.
  function setSchool(c, on) {
    if (on) { if (schools.includes(c) || schools.length >= B.schools.max || !R.schoolSpells(c).some((k) => known.includes(k))) return; schools.push(c); }
    else { if (!canEdit() || !schools.includes(c)) return; schools = schools.filter((x) => x !== c); }
    arm(); save(); draw();
  }
  // A death ends the character. Its spells pass 20% (more with Long memory) of what this life added
  // to the heir, who is chosen now so the points can be placed for them.
  function mourn(retired) {
    const passed = R.inherit(mastery);
    fell = { ...life, depth: s.depth, deepest: s.run.deepest, kills: s.run.kills, xp: s.run.xp, turns: s.run.turns, passed: {}, retired: !!retired };
    for (const k of R.SPELLS) fell.passed[k] = { gained: Math.floor(passed[k].gained), passed: Math.floor(passed[k].passed) };
    line.push(fell);
    // A new heir's Go down is the first dungeon's top again: the last entry
    // was the old hero's, and Enter out of habit put a fresh level-1 heir on
    // Abyss 10 in the first test of this. The waystones stay on the Dungeons
    // page for whoever means to use them.
    entry = { d: 'trial', depth: 1 };
    // Test 13. Heirlooms go home to the chest. A death leaves a pack (the
    // best rare-or-better item and half the gold) where it fell, guarded
    // by the killer's kind; any older pack is gone with the heir who did
    // not reclaim it. A retirement leaves none: that is its price.
    const H = s.hero, home = R.heirlooms(H);
    for (const it of home) { delete it.take; chest.push(it); }
    for (const sl of Object.keys(H.gear)) if (H.gear[sl] && H.gear[sl].heir) delete H.gear[sl];
    H.bag = H.bag.filter((it) => !it.heir);
    const had = pack;
    pack = retired ? null : R.packOf(H, life.name, s.lastHit, s.depth);
    if (pack) pack.dungeon = s.dungeon;
    const notes = [];
    if (home.length) notes.push({ t: 'r-rare', msg: `To the chest: ${home.map((it) => it.name).join(', ')}.` });
    if (had) notes.push({ t: 'muted', msg: `${had.owner}'s pack is lost for good.` });
    if (pack) notes.push({ t: 'warn', msg: `${life.name}'s pack waits in the ${DG(pack.dungeon).name} on depth ${pack.depth}${pack.item ? `: ${R.called(pack.item)}` : ''}${pack.gold ? `${pack.item ? ' and' : ':'} ${pack.gold} gold` : ''}, guarded by ${pack.killer ? `the ${B.monsters[pack.killer].name.toLowerCase()}'s kind` : 'what lives there'}.` });
    life = newLife(life.gen + 1);
    const words = R.SPELLS.filter((k) => passed[k].gained >= 1)
      .map((k) => `${B.spells[k].name} +${Math.floor(passed[k].gained)} hits this life, ${Math.floor(passed[k].passed)} passed down`);
    say([{ t: 'bad', msg: retired ? `${fell.name} hangs up the staff.` : `${fell.name} is gone.` }, { t: 'muted', msg: words.length ? words.join('; ') + '.' : 'No spell was learned this life.' },
      ...notes, { t: 'good', msg: `${life.name}, generation ${life.gen}, takes up the staff.` }]);
  }
  function setStat(k, d) {
    // Adding a point works any time (test 8: a good dive pays off at once);
    // taking one back only at camp.
    if ((d < 0 && !canEdit()) || B.stats.order.indexOf(k) < 0 || !Object.keys(B.stats.per[k]).length) return;
    const v = stats[k] + d;
    if (v < 0 || (d > 0 && R.placed(stats) >= budget())) return;
    const was = R.derived(stats);
    stats[k] = v;
    if (gearOk()) {
      // Mid-dive: the new maximum comes with the difference, not a refill.
      const now = R.derived(stats);
      s.hero.stats = { ...stats }; s.hero.hp += now.hp - was.hp; s.hero.mp += now.mp - was.mp;
      say([{ t: 'good', msg: `${B.stats.names[k]} ${v}.` }]);
    }
    save(); draw();
  }
  // The line's upgrades (2026-12-18), from the Loremaster once he is home.
  function buyUp(k) {
    const U = B.lineUps[k], p = R.upPrice(k);
    if (!U || !rescued('loremaster') || p === null || bank.xp < p) return;
    bank.xp -= p; bank.ups[k] = R.upLv(k) + 1; R.setUps(bank.ups);
    say([{ t: 'good', msg: `${U.name} ${bank.ups[k]} of ${B.lineUps.prices.length}, for ${p} experience: ${upSays(k)}.` }]);
    save(); draw();
  }
  const upSays = (k) => k === 'learn' ? `a hit teaches x${R.learnX().toFixed(2)}`
    : k === 'keep' ? `an heir inherits ${Math.round(R.keepShare() * 100)}% of the hits`
    : `buffs last x${R.lastX().toFixed(1)}`;
  function buyPoint() {
    const p = R.statPrice(bank.bought);
    if (bank.xp < p) return;
    bank.xp -= p; bank.bought++;
    say([{ t: 'good', msg: `Bought an attribute point for ${p} experience: ${budget()} to place.` }]);
    save(); draw();
  }
  function growSpell(k, a, d) {
    if (d < 0 ? canEdit() && R.shrink(mastery, k, a) : R.grow(mastery, k, a)) { save(); draw(); }
  }
  // ---- the guide (guide.js) ----
  const deeds = () => ({ conquer: !!quests.conquer, shadow: !!(quests.books && quests.books.includes('assassination')), smith: rescued('smith'), lore: rescued('loremaster'), mines: dungeonOpen('mines'), prison: dungeonOpen('eastWing'), throne: dungeonOpen('throne'), alchemist: rescued('alchemist'), lower: dungeonOpen('lowerMines'), deep: cleared('throne'), master: rescued('master') });
  // A part of the game just opened: its card, once (Tom, 2026-12-22: the
  // log said the smith was free and never that he has a forge). Asked at
  // every draw, so it waits out whatever is in the way (another dialog, a
  // death being read, a reload). Read when closed, not when shown.
  function nextCard() {
    if (modal || !cards || (s.over && !camp)) return;
    const x = GUIDE.open(deeds()).find((x) => x.card && !cards[x.k]);
    if (x) { card = x.k; modal = 'card'; }
  }
  // A shrine's answer: a boon's key, or 'home'.
  function takeBoon(v) { modal = null; act({ type: 'boon', v }); }
  function shutCard() { cards[card] = 1; card = null; modal = null; save(); }
  function openGuide(k) {
    if (page !== 'guide' && !camp) backTo = page;
    if (k) guideAt = k;
    page = 'guide'; if (!camp) sheet = true;
  }
  function shutSheet() { sheet = false; if (backTo) { page = backTo; backTo = null; } }
  // The stairs: a new level, built fresh, carrying health, mana and the run.
  function travel() {
    if (s.go === 'portal' || s.go === 'town') return toTown(s.go);
    const dir = s.go, depth = s.depth + (dir === 'down' ? 1 : -1), faded = R.fadeBoons(s.hero);
    s = R.newLevel(seed(), depth, mastery, s.hero, s.run, dir === 'down' ? 'up' : 'down', levelOpts(s.dungeon));
    target = null; fx = [];
    say([{ t: 'muted', msg: arrival() }, ...faded]);
    packHere();
  }
  function say(ev) {
    for (const e of ev) {
      if (e.msg) log.push(e);
      if (e.t === 'bolt' || e.t === 'arrow' || e.t === 'splash') fx.push({ ...e, until: performance.now() + (e.t === 'splash' ? 300 : 180) });
    }
    log = log.slice(-500);
  }
  // Monsters seen and killed, to the bestiary. The rules count a run's kills
  // by kind (s.run.slain); taken from there each time, so none counts twice.
  function noteBeasts() {
    const add = (k) => { beastAt = k; const b = B.monsters[k]; return `the ${b.boss ? b.name : b.name.toLowerCase()}`; };
    for (const m of visible()) if (!beasts[m.k]) { beasts[m.k] = { n: 0 }; say([{ t: 'muted', msg: `New in your bestiary: ${add(m.k)}.` }]); }
    for (const [k, n] of Object.entries(s.run.slain || {})) {
      const e = beasts[k] = beasts[k] || { n: 0 }, knew = GUIDE.knows(k, e);
      e.n += n;
      if (!knew && GUIDE.knows(k, e)) say([{ t: 'good', msg: `You know ${add(k)} now: how to fight it is in your bestiary (the Guide page).` }]);
    }
    delete s.run.slain;
  }
  function after() {
    noteBeasts();
    // Experience goes to the bank as it is earned: a death loses none.
    if (s.run.xp > banked) { bank.xp += s.run.xp - banked; banked = s.run.xp; }
    if (s.over === 'dead' && !fell) mourn();
    // The fallen's pack, emptied: reclaimed for good.
    if (s.reclaimed) { s.reclaimed = false; pack = null; }
    // A waystone touched: the line keeps it (test 14).
    if (s.touched) {
      const w = waypoints[s.dungeon] = waypoints[s.dungeon] || [];
      if (!w.includes(s.touched)) w.push(s.touched);
    }
    if (s.bossDown) bossDown();
    // A captive reached (the Blacksmith): the line keeps it for good.
    if (s.rescued) {
      const who = s.rescued; s.rescued = null;
      quests.rescued = { ...(quests.rescued || {}), [who]: true };
      if (who === 'smith') say([{ t: 'r-rare', msg: 'The Blacksmith is free, and sets up his forge in town.' }]);
      if (who === 'miner') { packs(); say([{ t: 'r-rare', msg: `Your bag holds ${R.bagMax()} now, and so will every heir's.` }]); }
      if (who === 'master') say([{ t: 'r-rare', msg: 'The smith\'s old master is home, and has already moved the anvil. The forge can change an epic\'s signature now.' }]);
      if (who === 'alchemist') say([{ t: 'r-rare', msg: 'The alchemist is free, and sets out their bottles beside the merchant\'s wares.' }]);
    }
    // Ore, and what a boss leaves: the line's at once, like experience.
    if (s.run.ingots) { ingots += s.run.ingots; s.run.ingots = 0; }
    if (s.asks) { s.asks = false; if (s.shrine) modal = 'shrine'; }
    if (s.go) travel();
    // Auto-target (Tom: left hand on Tab and F, right on the mouse).
    if (target && (!s.mons.includes(target) || !knownMon(target))) target = null;
    if (!target && !s.over) target = aimable()[0] || null;
    tip();
    save(); draw();
  }
  // Every action goes through here, so the rules see the Pick up choice.
  const packs = () => R.setSack((rescued('miner') ? B.items.sack : 0) + (cleared('lowerMines') ? B.items.deepSack : 0));
  const play = (a) => { s.hero.leave = leave; packs(); return R.act(s, a); };
  const act = (a) => { if (camp || s.over) return; say(play(a)); after(); };
  // Cast the chosen spell: a 'self' spell needs no target.
  const castAt = (x, y) => {
    if (!cur) { say([{ t: 'warn', msg: 'You have no spell to cast.' }]); draw(); return; }
    if (B.spells[cur].kind === 'self' || B.spells[cur].kind === 'area') act({ type: 'cast', spell: cur });
    else if (armed(cur)) {
      // Blink is one-shot: once you land, a map click casts what you had
      // before it again. (The turn, not the tile: a Force Door moves nobody.)
      const at = s.turn;
      act({ type: 'cast', x, y, spell: cur });
      if (s.turn !== at) { cur = blinkFrom || cur; blinkFrom = null; draw(); }
    } else act({ type: 'cast', x, y, spell: cur });
  };
  // Blink is aimed at ground, not a monster (test 11): its key or slot arms
  // it, and the next click on the map is where you go. Esc disarms.
  // A Force Door likewise: it goes in a gap, never at a monster.
  let blinkFrom = null;
  const armed = (k) => B.spells[k].kind === 'move' || B.spells[k].travel === 'gate';
  const armBlink = (prev) => {
    blinkFrom = prev && !armed(prev) ? prev : blinkFrom;
    const sp = R.spell(mastery, cur);
    say([{ t: 'muted', msg: `${sp.name}: click ${sp.travel === 'gate' ? `a gap up to ${sp.wide} wide` : 'explored floor'} within ${Math.round(sp.range)} tiles${sp.phases ? ', walls or not' : ', in a clear line'}. (Esc cancels.)` }]); draw();
  };
  // Cast without aiming: what F does, and a right-click on a slot (Tom,
  // 2026-12-14: self-buffing in one click). Self spells and anything with
  // range 0 (a future explosion centred on you) go off where you stand;
  // anything aimed goes at the current target.
  const quickCast = () => {
    const S = cur && B.spells[cur];
    if (S && armed(cur)) armBlink(null);
    // Drawing a Disintegrate in takes no aim; letting it go does.
    else if (S && S.travel === 'beam' && !R.charged(s.hero, cur)) castAt(s.hero.x, s.hero.y);
    // A cone has no range but is aimed (Flame Fan): by key it goes at the
    // target like a bolt; "no range" alone sent it at your own feet.
    else if (S && (S.kind === 'self' || S.kind === 'area' || (!S.range && !['cone', 'roll', 'wall'].includes(S.travel)))) castAt(s.hero.x, s.hero.y);
    else if (target) castAt(target.x, target.y);
    // Shadow Leap may go where nothing is: it waits for a click.
    else if (S && S.travel === 'leap') { say([{ t: 'muted', msg: `${S.name}: nothing to strike in sight; click a tile to leap toward it.` }]); draw(); }
    else { say([{ t: 'warn', msg: S && ['sky', 'ground', 'wall', 'roll', 'cloud', 'beam'].includes(S.travel) ? `Nothing in sight to target: click where ${S.name} should go.` : 'Nothing in sight to target.' }]); draw(); }
  };
  // Shift + a direction runs (Tom, 2026-12-13): step after step until the
  // way is blocked, a monster stands in it, you are hurt, a monster you can
  // see moves or a new one comes into sight, you reach stairs, or a side
  // opens (rock turning to floor beside you: a doorway, a side passage).
  // Not in a fight (Tom, 2026-12-16, after running up beside a monster and
  // losing his Ice Armor to it): a run neither starts nor goes on while an
  // awake monster has a line to you (R.inFight). The stops below only saw a
  // monster MOVE, and a slow one standing still for a turn never moved.
  // A sleeping one in sight does not stop it: running past is sneaking.
  function run(dx, dy) {
    if (R.inFight(s)) { say([{ t: 'warn', msg: 'Not while something is after you: one step at a time.' }]); draw(); return; }
    const H = s.hero, snap = () => R.runWatch(s), sides = () => R.runSides(s, dx, dy);
    let was = sides();
    for (let n = 0; n < 200 && !s.over; n++) {
      const step = R.runStep(s, dx, dy);
      if (!step) break;
      const nx = H.x + step[0], ny = H.y + step[1];
      const before = snap(), hp = H.hp, depth = s.depth, gold = H.gold;
      say(play({ type: 'move', dx: step[0], dy: step[1] }));
      after();
      if (s.over || s.depth !== depth || H.hp < hp || H.x !== nx || H.y !== ny || H.gold !== gold) break;
      if ([...snap()].some(([m, p]) => before.get(m) !== p) || R.inFight(s)) break;
      if ([s.stairs.up, s.stairs.down, s.portal, s.shrine && [s.shrine.x, s.shrine.y]].some((st) => st && st[0] === H.x && st[1] === H.y)) break;
      const nowSides = sides();
      if (R.runOpens(s, was, nowSides)) break;
      if (modal) break;
      was = nowSides;
    }
    draw();
  }

  // ---- input ----
  const KEYS = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], q: [-1, -1], e: [1, -1], z: [-1, 1], c: [1, 1],
    8: [0, -1], 2: [0, 1], 4: [-1, 0], 6: [1, 0], 7: [-1, -1], 9: [1, -1], 1: [-1, 1], 3: [1, 1],
  };
  // Seen monsters: a lurker not yet found is not among them (R.seesMon).
  const visible = () => s.mons.filter((m) => R.seesMon(s, m));
  // Sensed monsters are targetable (Tom, 2026-12-18: "Sensed monsters are
  // targetable"). A click could always cast at one (a cast checks range
  // and a clear line, not light), but Tab and auto-target took only what
  // the light showed, so a Bolt with range past the light had to be aimed
  // by hand. They take a sensed one in a clear line, what a bolt needs; a
  // click takes any sensed one (Mortar lobs over walls).
  const sensedOnly = () => R.sensed(s).filter((m) => !R.seesMon(s, m));
  const knownMon = (m) => R.seesMon(s, m) || R.sensed(s).includes(m);
  const aimable = () => [...visible(), ...sensedOnly().filter((m) => R.los(s, s.hero.x, s.hero.y, m.x, m.y))]
    .sort((a, b) => R.euclid(a, s.hero) - R.euclid(b, s.hero));
  // A slot's spell, if it can be cast now.
  const slotSpell = (b, i) => { const k = bars[b][i]; return k && castable().includes(k) ? k : null; };
  // Use a slot, WoW style (Tom, 2026-12-14): its key or a left-click casts
  // at once, at the target (self and range-0 spells where you stand). A
  // right-click chooses what goes in it. The slot's spell also becomes the
  // one a click on the map casts. An empty slot clicked opens the chooser.
  function useSlot(bi, i, fromKey) {
    const k = bars[bi][i];
    if (!k) { if (!fromKey) { pickSlot = [bi, i]; modal = 'pick'; draw(); } return; }
    if (camp || s.over || modal) return;
    if (!castable().includes(k)) { say([{ t: 'warn', msg: `${B.spells[k].name} is not in a school you have in use.` }]); draw(); return; }
    const prev = cur;
    cur = k;
    if (armed(k)) armBlink(prev); else quickCast();
  }
  addEventListener('keydown', (ev) => {
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    // Esc: close whatever is open, else open help.
    if (k === 'Escape') {
      if (modal === 'card') shutCard();
      else if (modal) modal = null;
      else if (cur && armed(cur) && !camp && !s.over) { say([{ t: 'muted', msg: `${B.spells[cur].name} cancelled.` }]); cur = blinkFrom || 'bolt'; blinkFrom = null; }
      else if (sheet) shutSheet();
      else if (s.trading && !camp) s.trading = false;
      else if (!camp) openGuide();
      draw(); return;
    }
    // Enter closes a card, but not the Enter (or its repeat) that took you
    // down the stairs onto it.
    if (modal === 'shrine' && /^Digit[1-9]$/.test(ev.code)) { const v = [...((s.shrine || {}).offer || []), 'home'][+ev.code.slice(5) - 1]; if (v) { ev.preventDefault(); takeBoon(v); } return; }
    if (modal === 'card' && k === 'Enter' && !ev.repeat) { ev.preventDefault(); shutCard(); draw(); return; }
    // The dive check came from Enter: Enter again goes anyway.
    if (modal === 'confirm' && asking === 'dive' && k === 'Enter') { ev.preventDefault(); modal = null; asking = null; goDown(...diveTo, true); return; }
    if (modal) return;
    // A death is read first; the next key opens the camp.
    if (s.over === 'dead' && !camp) { ev.preventDefault(); camp = true; draw(); return; }
    // In the sheet (camp or mid-run), the number row picks the page.
    const pg = /^Digit([1-9])$/.exec(ev.code);
    if ((camp || sheet) && pg && pages()[+pg[1] - 1]) { page = pages()[+pg[1] - 1]; backTo = null; draw(); return; }
    if (camp) { if (k === 'Enter' || k === 'r') { ev.preventDefault(); goDown(); } return; }
    if (k === 'i') { if (sheet) shutSheet(); else sheet = true; draw(); return; }
    if (sheet) return;
    // The number row: 1-0 the top bar, Shift with it the second. ev.code
    // tells the number row from the numpad, which keeps moving.
    const dm = /^Digit([0-9])$/.exec(ev.code);
    if (dm) {
      useSlot(ev.shiftKey ? 1 : 0, (+dm[1] + 9) % 10, true);
      return;
    }
    // H and M drink a potion (it takes the turn).
    const potion = Object.keys(B.shop).find((p) => B.shop[p].key === k);
    if (potion) { quaff(potion); return; }
    if (KEYS[k]) {
      ev.preventDefault();
      if (ev.shiftKey) run(KEYS[k][0], KEYS[k][1]); else act({ type: 'move', dx: KEYS[k][0], dy: KEYS[k][1] });
      return;
    }
    if (k === ' ' || k === '5' || k === '.') { ev.preventDefault(); act({ type: 'wait' }); return; }
    if (k === 'Enter' || k === '>' || k === '<') { ev.preventDefault(); act({ type: 'stairs' }); return; }
    if (k === 'x') { say(R.rest(s)); after(); return; }
    if (k === 'Tab') {
      ev.preventDefault();
      const seen = aimable();
      if (seen.length) target = seen[(seen.indexOf(target) + 1) % seen.length];
      draw(); return;
    }
    if (k === 'f') quickCast();
  });
  // The page grows with the window (Tom, 2026-12-22: "I'd like the current
  // scaling to be the minimum size"). zoom is how many times its own size it
  // is drawn: never under 1, never past what fits the window whole. Same
  // tiles in view at every size, so a big screen is no advantage. What is
  // left over sideways goes to the log (index.html).
  // CSS zoom, not a transform: text is laid out again at its real size, so
  // it stays sharp. The map is redrawn at the screen's true pixels for the
  // same reason, in steps of a whole pixel a tile, or seams show between
  // tiles. Mouse and getBoundingClientRect are in screen pixels, style.left
  // and offsetWidth in the page's: divide by zoom going from one to the other.
  let zoom = 1, sharp = 0;
  function fitPage() {
    const left = $('left'), dpr = devicePixelRatio || 1;
    const room = Math.min((innerWidth - 1) / (left.offsetWidth + 360 + 42), (innerHeight - 1) / (left.offsetHeight + 28));
    zoom = Math.max(1, Math.floor(room * T * dpr) / (T * dpr));
    document.documentElement.style.setProperty('--zoom', zoom);
    const k = Math.round(T * zoom * dpr) / T;
    // Setting a canvas's size wipes it, so only when it changes.
    if (k !== sharp) { sharp = k; cv.width = Math.round(MW * k); cv.height = Math.round(MH * k); draw(); }
    $('log').scrollTop = $('log').scrollHeight;
  }
  addEventListener('resize', fitPage);
  // The tile under the pointer, in the view (vx, vy) and on the map.
  const tileAt = (ev) => {
    const r = cv.getBoundingClientRect();
    const vx = Math.floor((ev.clientX - r.left) / r.width * B.level.w), vy = Math.floor((ev.clientY - r.top) / r.height * B.level.h);
    return { x: vx + cam.x, y: vy + cam.y, vx, vy };
  };
  addEventListener('mousemove', (ev) => { mouse = { x: ev.clientX, y: ev.clientY }; });
  cv.addEventListener('mousemove', (ev) => { hover = tileAt(ev); draw(); });
  cv.addEventListener('mouseleave', () => { hover = null; draw(); });
  // A click casts at any tile (Tom, 2026-12-13); a click on yourself opens
  // the character sheet instead.
  cv.addEventListener('click', (ev) => {
    if (camp || modal) return;
    if (s.over === 'dead') { camp = true; draw(); return; }
    const t = tileAt(ev);
    if (t.x === s.hero.x && t.y === s.hero.y) { if (sheet) shutSheet(); else sheet = true; draw(); return; }
    if (sheet) return;
    const m = R.monAt(s, t.x, t.y);
    if (m && knownMon(m)) target = m;
    castAt(t.x, t.y);
  });
  // Every button in the page says what it does in data-*; one listener.
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-do]');
    // .off, not disabled, on +/−: a disabled button gets no mouse events,
    // so it could not show its preview.
    if (!b || b.disabled || b.classList.contains('off')) return;
    const d = b.dataset, v = d.v;
    switch (d.do) {
      case 'stat': setStat(v, +d.d); break;
      case 'buyPoint': buyPoint(); break;
      case 'buyUp': buyUp(v); break;
      case 'grow': growSpell(v, d.a, +d.d); break;
      case 'school': setSchool(v, d.d === '1'); break;
      case 'goDown': goDown(); break;
      case 'retire': if (!s.over && (!camp || alive())) { asking = 'retire'; modal = 'confirm'; draw(); } break;
      case 'enter': { const [d, dp] = v.split(':'); goDown(d, +dp); break; }
      case 'confirm':
        modal = null;
        if (asking === 'retire') retire(); else if (asking === 'forget') forget(); else if (asking === 'dive') goDown(...diveTo, true); else draw();
        asking = null; break;
      case 'sheet': sheet = !sheet; if (v) page = v; draw(); break;
      case 'page': page = v; backTo = null; draw(); break;
      // The sidebar's headings: that page, whether the sheet is up or not.
      case 'open': page = v; backTo = null; if (!camp) sheet = true; draw(); break;
      case 'news': newsAt = v; draw(); $('sheet').scrollTop = 0; break;
      case 'guide': guideAt = v; draw(); $('sheet').scrollTop = 0; break;
      case 'beast': beastAt = v; draw(); break;
      case 'readCard': { const at = card; shutCard(); openGuide(at); draw(); break; }
      case 'shutCard': shutCard(); draw(); break;
      case 'cancel': modal = null; asking = null; draw(); break;
      case 'boon': takeBoon(v); break;
      case 'heir': heirToggle(v); break;
      case 'take': takeToggle(+v); break;
      case 'buyHeir': buyHeir(); break;
      case 'filter': itemFilter = v; draw(); break;
      case 'pickup': leave = leave.includes(v) ? leave.filter((x) => x !== v) : [...leave, v]; save(); draw(); break;
      case 'sort': itemSort = v; draw(); break;
      case 'close': modal = null; shutSheet(); draw(); break;
      case 'help': if (sheet && page === 'guide') shutSheet(); else openGuide(); draw(); break;
      case 'buy': shop(v); break;
      case 'equip': equipI(+v); break;
      case 'unequip': unequipS(v); break;
      case 'sell': sellI(+v); break;
      case 'salvage': salvageI(+v); break;
      case 'reforge': reforgeI(v); break;
      case 'retake': takeReforgeI(v); break;
      case 'sign': signI(v); break;
      case 'reshape': reshapeI(v); break;
      case 'devArt': devArt(v); break;
      case 'book': { const [c, t] = v.split(':'); buyBook(c, +t || 1); break; }
      case 'quaff': quaff(v); break;
      case 'slot': { const [bi, i] = v.split(':').map(Number); useSlot(bi, i); break; }
      case 'put': bars[pickSlot[0]][pickSlot[1]] = v || null; modal = null; save(); draw(); break;
      case 'forget': asking = 'forget'; modal = 'confirm'; draw(); break;
      case 'saveFile': incoming = null; modal = 'save'; draw(); break;
      case 'export': exportSave(); break;
      case 'import': importSave(); break;
      case 'replace': replaceSave(); break;
    }
  });
  // ---- the save file (rules.js saveFile, readSaveFile) ----
  // What is stored goes out, after a last save. A save that did not load
  // goes out as it is: save() does nothing then, and that is the file worth
  // sending in a report.
  function exportSave() {
    save();
    const day = new Date(), two = (n) => String(n).padStart(2, '0');
    const url = URL.createObjectURL(new Blob([R.saveFile(localStorage.getItem(KEY) || '', day)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `descendant-${life.name.toLowerCase()}-gen${life.gen}-${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  // Pick a file and read it; nothing is replaced until the button that says so.
  function importSave() {
    const f = document.createElement('input');
    f.type = 'file'; f.accept = '.json,application/json';
    f.addEventListener('change', async () => {
      if (!f.files[0]) return;
      try { incoming = R.readSaveFile(await f.files[0].text()); } catch (e) { incoming = { error: 'That file could not be opened.' }; }
      modal = 'save'; draw();
    });
    f.click();
  }
  // Store the file's save and start the page again on it, so it goes through
  // the same load as any other save, with every fix-up for old ones.
  function replaceSave() {
    if (!incoming || incoming.error) return;
    try { localStorage.setItem(KEY, incoming.raw); } catch (e) { incoming = { error: 'The browser would not store it. Your save here is unchanged.' }; draw(); return; }
    replaced = true;
    location.reload();
  }
  // Forget everything: the whole line, back to nothing. Confirmed: it
  // cannot be undone.
  function forget() {
    Object.assign(mastery, R.freshMastery()); stats = R.freshStats(); bank = { xp: 0, bought: 0, ups: {} }; R.setUps(bank.ups);
    line = []; life = newLife(1); known = [...B.schools.start]; schools = ['arcane']; cur = 'bolt';
    bars = [Array(10).fill(null), Array(10).fill(null)];
    chest = []; heirsBought = 0; quests = {}; pack = null; page = 'stats'; waypoints = {}; entry = { d: 'trial', depth: 1 }; ingots = 0;
    // The cards again, unlike the tips: they say what THIS line has opened.
    cards = {}; beasts = {}; beastAt = null; guideAt = 'moving';
    modal = null; newRun(); camp = true; save(); draw();
  }
  // Hovering a slot shows its spell's card (and its growth buttons).
  for (const id of ['bar0', 'bar1']) {
    $(id).addEventListener('mouseover', (ev) => {
      const b = ev.target.closest('[data-do="slot"]'), v = b ? b.dataset.v : null;
      if (v === (slotHover && slotHover.join(':'))) return;
      slotHover = v ? v.split(':').map(Number) : null; panels();
    });
  }
  // Hovering a +/− previews the value in its row as "now → after". The
  // row's text is changed in place, not re-rendered, so the button under
  // the pointer is never replaced (see the .view note above).
  const preview = (b, on) => {
    const row = b.closest('.row'), el = row && row.querySelector('[data-pv]');
    if (!el) return;
    if (el.dataset.now === undefined) el.dataset.now = el.innerHTML;
    const pre = b.dataset.pre;
    el.innerHTML = on ? `${el.dataset.now} → <b class="${+b.dataset.d > 0 ? 't-good' : 't-bad'}">${pre || (+b.dataset.d > 0 ? 'at the cap' : 'nothing to take back')}</b>` : el.dataset.now;
    row.classList.toggle('pv-on', on);
    if (!on) delete el.dataset.now;
  };
  document.addEventListener('mouseover', (ev) => { const b = ev.target.closest && ev.target.closest('.pm[data-pre]'); if (b) preview(b, true); });
  document.addEventListener('mouseout', (ev) => { const b = ev.target.closest && ev.target.closest('.pm[data-pre]'); if (b && !b.contains(ev.relatedTarget)) preview(b, false); });
  // Right-click a slot: choose what goes in it. A potion group's slot:
  // pin the next tier carried, and after the last, back to the game's pick.
  $('bars').addEventListener('contextmenu', (ev) => {
    const p = ev.target.closest('[data-do="quaff"]'), g = p && B.shop[p.dataset.v].group;
    if (g) {
      ev.preventDefault();
      const have = R.tiersOf(g).filter((k) => s.hero.pack[k] > 0), i = have.indexOf(potPin[g]);
      potPin[g] = i + 1 < have.length ? have[i + 1] : null;
      save(); draw();
      return;
    }
    const b = ev.target.closest('[data-do="slot"]');
    if (!b) return;
    ev.preventDefault();
    pickSlot = b.dataset.v.split(':').map(Number); modal = 'pick'; draw();
  });
  // Right-click an item in the bag: drop it where you stand.
  for (const id of ['sheet', 'side']) {
    $(id).addEventListener('contextmenu', (ev) => {
      const b = ev.target.closest('[data-do="equip"]');
      if (!b) return;
      ev.preventDefault(); dropI(+b.dataset.v);
    });
  }
  // Hovering any item (bag, worn, the merchant's) shows its card by the
  // pointer, compared with what it would replace.
  document.addEventListener('mouseover', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-item]');
    const v = b ? b.dataset.item : null;
    if (v === itemHover) return;
    itemHover = v; showItemCard();
  });
  addEventListener('mousemove', () => { if (itemHover) placeItemCard(); });
  $('bars').addEventListener('mouseleave', (ev) => { if (!ev.relatedTarget || !$('slotCard').contains(ev.relatedTarget)) { slotHover = null; panels(); } });
  $('slotCard').addEventListener('mouseleave', (ev) => { if (!ev.relatedTarget || !$('bars').contains(ev.relatedTarget)) { slotHover = null; panels(); } });

  // ---- drawing the map ----
  // A shut door: planks across the gap, and what you heard behind it. Dots
  // for how many, a red ! for something big, a line for nothing; bare until
  // you have been near enough to listen.
  function drawDoor(x, y, vis) {
    const q = R.doorAt(s, x, y), h = q && q.heard, a = vis ? 1 : 0.6, px = x * T, py = y * T;
    cx.globalAlpha = a; cx.fillStyle = '#7a5630'; cx.fillRect(px + 1, py + 1, T - 2, T - 2);
    cx.strokeStyle = '#c89858'; cx.lineWidth = 1; cx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
    cx.fillStyle = '#20160c'; cx.fillRect(px + 4, py + T / 2 - 5, T - 8, 10);
    const dot = (dx, c) => { cx.fillStyle = c; cx.beginPath(); cx.arc(px + T / 2 + dx, py + T / 2, 2, 0, 7); cx.fill(); };
    if (h === 'none') { cx.fillStyle = '#8a8070'; cx.fillRect(px + 7, py + T / 2 - 1, T - 14, 2); }
    if (h === 'one') dot(0, '#ffd070');
    if (h === 'some') { dot(-3.5, '#ffd070'); dot(3.5, '#ffd070'); }
    if (h === 'crowd') for (const d of [-5, 0, 5]) dot(d, '#ff7060');
    if (h === 'big') { cx.fillStyle = '#ff7060'; cx.font = 'bold 11px monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('!', px + T / 2, py + T / 2 + 1); }
    cx.globalAlpha = 1;
  }
  const C = (x) => x * T + T / 2;
  // The camera (2026-12-16, the Warrens at 88 x 56): the canvas shows
  // B.level's size of the map, its top-left tile at cam. It moves only when
  // you come within `margin` tiles of the view's edge, so the map does not
  // slide under you every step, and never past the map's edge. A level that
  // fits the view never scrolls.
  const cam = { x: 0, y: 0 }, margin = { x: 12, y: 8 };
  function follow() {
    const H = s.hero, VW = B.level.w, VH = B.level.h;
    const fit = (c, p, view, size, m) => size <= view ? 0 : Math.max(0, Math.min(size - view, Math.max(Math.min(c, p - m), p + m + 1 - view)));
    // A new level (or one smaller than the view): start centred on you.
    if (cam.level !== s) { cam.level = s; cam.x = Math.round(H.x - VW / 2); cam.y = Math.round(H.y - VH / 2); }
    cam.x = fit(cam.x, H.x, VW, s.w, margin.x); cam.y = fit(cam.y, H.y, VH, s.h, margin.y);
    // The pointer stays on the same spot of the screen: its tile moves.
    if (hover && hover.vx != null) { hover.x = hover.vx + cam.x; hover.y = hover.vy + cam.y; }
  }
  function draw() {
    nextCard();
    // Gear can change out of sight of gearMsg (a death, the chest, a load):
    // the spells' points always match what is worn when anything is drawn.
    R.fitMastery(mastery, s.hero);
    const H = s.hero, sp = cur ? R.spell(mastery, cur) : null, aimed = sp && sp.kind !== 'self' && sp.kind !== 'area';
    cx.setTransform(sharp || 1, 0, 0, sharp || 1, 0, 0);
    cx.fillStyle = '#000'; cx.fillRect(0, 0, MW, MH);
    follow();
    cx.save(); cx.translate(-cam.x * T, -cam.y * T);
    // A village's ground and trees, in its dungeon's colours. A tree is a
    // wall to the rules; here it is a club on open ground.
    const field = DG(s.dungeon).field || {}, trees = new Set(s.trees || []);
    for (let y = cam.y; y < Math.min(s.h, cam.y + B.level.h); y++) for (let x = cam.x; x < Math.min(s.w, cam.x + B.level.w); x++) {
      const i = y * s.w + x;
      if (!s.seen[i]) continue;
      const vis = s.vis[i], ro = s.roomOf[i], lit = ro >= 0 && s.rooms[ro].lit, hall = s.lamps && ro < 0, grass = s.day && ro < 0 && field.ground;
      // A remembered wall is dimmer than one in sight, but not near black:
      // at #262935 it vanished on a dimmed screen (Tom, 2026-12-20), and
      // the walls are the map you navigate by.
      cx.fillStyle = R.wall(s, x, y) && !trees.has(i)
        ? (vis ? '#4a4f60' : '#3d4252')
        : vis ? (grass ? grass[(x + y) % 2] : lit || hall ? ((x + y) % 2 ? '#2a2a26' : '#2d2d28') : ((x + y) % 2 ? '#22252e' : '#252832')) : '#14161c';
      cx.fillRect(x * T, y * T, T, T);
      if (R.shutAt(s, x, y)) drawDoor(x, y, vis);
      if (trees.has(i)) {
        cx.globalAlpha = vis ? 1 : 0.45; cx.fillStyle = field.tree || '#5f9a58'; cx.font = '17px monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
        cx.fillText('\u2663', C(x), C(y) + 1); cx.globalAlpha = 1;
      }
    }
    // An ore vein, in the wall that holds it.
    for (const v of s.veins || []) {
      const i = v.y * s.w + v.x;
      if (!s.seen[i]) continue;
      cx.fillStyle = s.vis[i] ? '#f0a860' : '#8a6848';
      for (const [dx, dy, r] of [[0.3, 0.35, 3], [0.65, 0.3, 2.5], [0.5, 0.7, 3.5]]) { cx.beginPath(); cx.arc((v.x + dx) * T, (v.y + dy) * T, r, 0, 7); cx.fill(); }
    }
    // A lode (the Lower Mines): richer than a vein, a spot fewer for each
    // layer gone; and its three shafts, black holes in the wall. With a wave
    // on its way up, each shows whose it is and how many turns are left.
    if (s.lode) {
      const L = s.lode, i = L.y * s.w + L.x, v = s.vis[i], left = B.lode.pays.length - L.layer;
      if (s.seen[i] && left) {
        cx.fillStyle = v ? '#5a3a20' : '#40332a'; cx.fillRect(L.x * T, L.y * T, T, T);
        cx.fillStyle = v ? '#ffc070' : '#9a7650';
        for (const [dx, dy, r] of [[0.5, 0.5, 4], [0.24, 0.26, 3], [0.76, 0.28, 3], [0.26, 0.76, 3], [0.76, 0.74, 3]].slice(0, left)) { cx.beginPath(); cx.arc((L.x + dx) * T, (L.y + dy) * T, r, 0, 7); cx.fill(); }
      }
      L.ways.forEach((p, n) => {
        const j = p.y * s.w + p.x, W = L.wave;
        if (!s.seen[j] && !(W && s.seen[p.fy * s.w + p.fx])) return;
        cx.fillStyle = '#050507'; cx.fillRect(p.x * T + 2, p.y * T + 2, T - 4, T - 4);
        cx.strokeStyle = s.vis[j] ? '#8a7258' : '#584a3c'; cx.strokeRect(p.x * T + 2.5, p.y * T + 2.5, T - 5, T - 5);
        const shut = W && W.groups.some((g) => g.shut === n), up = W && W.groups.filter((g) => g.way === n && g.left.length).sort((a, b) => a.late - b.late)[0];
        cx.textAlign = 'center'; cx.textBaseline = 'middle';
        if (shut && !up) { cx.fillStyle = '#7a6a58'; for (const [dx, dy] of [[0.35, 0.65], [0.62, 0.6], [0.5, 0.38]]) { cx.beginPath(); cx.arc((p.x + dx) * T, (p.y + dy) * T, 4, 0, 7); cx.fill(); } return; }
        if (!up) return;
        const G = B.lode.groups[up.k], n1 = Math.max(0, Math.ceil(W.in + up.late - 1e-9));
        cx.strokeStyle = G.color; cx.lineWidth = 2; cx.strokeRect(p.x * T + 1, p.y * T + 1, T - 2, T - 2); cx.lineWidth = 1;
        cx.fillStyle = G.color; cx.font = 'bold 15px monospace'; cx.fillText(n1 ? String(n1) : '!', C(p.x), C(p.y) + 1);
      });
    }
    // Spores: a green haze, thinner as it goes. Your own mould, violet.
    for (const [list, a, b] of [[s.spore, '150,220,90', '60,90,40'], [s.mould, '200,150,255', '80,60,100']]) for (const f of list || []) {
      const i = f.y * s.w + f.x;
      if (!s.seen[i]) continue;
      cx.fillStyle = s.vis[i] ? `rgba(${a},${0.18 + 0.05 * Math.min(5, f.left)})` : `rgba(${b},.3)`; cx.fillRect(f.x * T + 1, f.y * T + 1, T - 2, T - 2);
      if (!s.vis[i]) continue;
      cx.fillStyle = `rgba(${a},.8)`;
      for (const [dx, dy] of [[0.28, 0.35], [0.7, 0.28], [0.5, 0.72]]) { cx.beginPath(); cx.arc((f.x + dx) * T, (f.y + dy) * T, 1.7, 0, 7); cx.fill(); }
    }
    // Dead sporelings, while a tender you can see could have one up again.
    if ((s.husks || []).length && s.mons.some((m) => R.MT(m).tends && m.awake && R.seesMon(s, m))) for (const q of s.husks) {
      if (!s.vis[q.y * s.w + q.x]) continue;
      cx.fillStyle = 'rgba(224,168,224,.55)'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.font = 'bold 13px monospace'; cx.fillText('x', C(q.x), C(q.y) + 1);
    }
    // Ground about to go: a keg with its fuse lit, and the cracks where
    // something is coming up. The number is the turns left.
    const doomed = [...(s.kegs || []).map((k) => [k, R.MT({ k: k.by }).keg.radius, k.left, 'o', '255,190,70']), ...(s.under || []).filter((m) => m.mark).map((m) => [m.mark, R.MT(m).dives.radius, m.under, '', '255,90,70']),
      ...(s.sprouts || []).map((q) => [q, q.r, q.left, '', '190,240,110'])];
    for (const [c, r, left, ch, col] of doomed) {
      cx.fillStyle = `rgba(${col},.28)`; cx.strokeStyle = `rgba(${col},.9)`;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (!R.wall(s, c.x + dx, c.y + dy)) cx.fillRect((c.x + dx) * T + 1, (c.y + dy) * T + 1, T - 2, T - 2);
      cx.strokeRect((c.x - r) * T + 1.5, (c.y - r) * T + 1.5, (2 * r + 1) * T - 3, (2 * r + 1) * T - 3);
      cx.fillStyle = `rgba(${col},1)`; cx.textAlign = 'right'; cx.textBaseline = 'top'; cx.font = 'bold 12px monospace';
      cx.fillText(String(Math.max(1, Math.ceil(left - 1e-9))), (c.x + r + 1) * T - 4, (c.y - r) * T + 4);
      if (ch) { cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.font = 'bold 16px monospace'; cx.fillText(ch, C(c.x), C(c.y) + 1); }
    }
    // Maelstrom's spells, before they land (balance.js casts): the ring of
    // ice and where it will reach, the lightning's line, the cloud, and,
    // while it gathers its Ignite, the line it sees you down. Red and
    // numbered, as a keg is: the same sign for the same thing.
    const omen = (tiles, left, at) => {
      cx.fillStyle = 'rgba(255,90,70,.26)';
      for (const [x, y] of tiles) if (!R.wall(s, x, y)) cx.fillRect(x * T + 1, y * T + 1, T - 2, T - 2);
      cx.fillStyle = 'rgba(255,120,95,1)'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.font = 'bold 15px monospace';
      cx.fillText(String(Math.max(1, Math.ceil(left - 1e-9))), C(at[0]), C(at[1]));
    };
    const king = s.mons.find((m) => R.MT(m).casts);
    if (s.rime) {
      const near = new Map();
      for (const b of (s.ice || []).filter((b) => b.ring)) for (let y = b.y - 1; y <= b.y + 1; y++) for (let x = b.x - 1; x <= b.x + 1; x++) near.set(x + ',' + y, [x, y]);
      const tiles = [...near.values()], at = tiles.find(([x, y]) => !R.wall(s, x, y) && !R.iceAt(s, x, y) && !(x === H.x && y === H.y));
      if (at) omen(tiles, s.rime.left, at);
    }
    if (s.fork) omen(s.fork.tiles, s.fork.left, s.fork.to);
    if (s.gale && king) {
      const g = s.gale, r = R.MT(king).casts.cloud.radius;
      cx.fillStyle = 'rgba(255,90,70,.16)'; cx.strokeStyle = 'rgba(255,120,95,.9)'; cx.setLineDash([2, 3]);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy) <= r + 0.5 && !R.wall(s, g.x + dx, g.y + dy)) cx.fillRect((g.x + dx) * T, (g.y + dy) * T, T, T);
      cx.beginPath(); cx.arc(C(g.x), C(g.y), (r + 0.5) * T, 0, 7); cx.stroke(); cx.setLineDash([]);
    }
    // Its last spell: the ground it is about to land on, or its ball on the
    // way to you; and the blizzard that stays.
    const F = s.finale, Q = s.squall, mark = (c, r) => { const out = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy) <= r + 0.5) out.push([c.x + dx, c.y + dy]); return out; };
    if (F && F.el !== 'storm') omen(mark(F, F.r), F.left, [F.x, F.y]);
    if (Q) omen(mark(Q, Q.r), Q.left, [Q.x, Q.y]);
    if (F && F.el === 'storm' && king) {
      const b = F.ball || king;
      cx.strokeStyle = 'rgba(255,120,95,.7)'; cx.setLineDash([3, 4]); cx.beginPath(); cx.moveTo(C(b.x), C(b.y)); cx.lineTo(C(H.x), C(H.y)); cx.stroke(); cx.setLineDash([]);
      if (F.ball) { cx.fillStyle = 'rgba(255,240,140,.9)'; cx.beginPath(); cx.arc(C(b.x), C(b.y), T * 0.4, 0, 7); cx.fill(); cx.strokeStyle = '#ff5a46'; cx.lineWidth = 2; cx.stroke(); cx.lineWidth = 1; }
      else { cx.fillStyle = 'rgba(255,120,95,1)'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.font = 'bold 15px monospace'; cx.fillText(String(Math.max(1, Math.ceil(F.left - 1e-9))), C(b.x), C(b.y) - T); }
    }
    if (king && king.act && king.wears === 'fire' && R.los(s, king.x, king.y, H.x, H.y)) {
      cx.strokeStyle = 'rgba(255,120,60,.9)'; cx.lineWidth = king.act; cx.beginPath(); cx.moveTo(C(king.x), C(king.y)); cx.lineTo(C(H.x), C(H.y)); cx.stroke(); cx.lineWidth = 1;
    }
    // Frozen Field's blocks: pale ice, fainter once remembered, thinner
    // the fewer blows it has left.
    for (const b of s.ice || []) {
      const i = b.y * s.w + b.x;
      if (!s.seen[i]) continue;
      // A force door: not ice, though it stands where ice would.
      if (b.door) {
        cx.fillStyle = `rgba(152,168,255,${s.vis[i] ? 0.4 : 0.15})`; cx.fillRect(b.x * T, b.y * T, T, T);
        cx.strokeStyle = B.spells.door.color; cx.lineWidth = 2; cx.strokeRect(b.x * T + 2, b.y * T + 2, T - 4, T - 4); cx.lineWidth = 1;
        cx.fillStyle = '#fff'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.font = 'bold 12px monospace'; cx.fillText(String(Math.max(1, Math.ceil(b.left - 1e-9))), C(b.x), C(b.y) + 1);
        continue;
      }
      const full = Math.round(R.spell(mastery, 'field').blows), a = s.vis[i] ? 0.25 + 0.35 * Math.min(1, b.hits / full) : 0.15;
      // A glacier's is a deeper blue: Ice Burst does twice as much there.
      cx.fillStyle = b.deep ? `rgba(110,180,240,${a})` : `rgba(190,232,255,${a})`; cx.fillRect(b.x * T + 2, b.y * T + 2, T - 4, T - 4);
      // One that is not yours, and stops you, has a red edge.
      cx.strokeStyle = !s.vis[i] ? '#6a7c88' : b.foe ? '#ff8a78' : '#e0f8ff'; cx.strokeRect(b.x * T + 2.5, b.y * T + 2.5, T - 5, T - 5);
    }
    // Burning ground (the Cinder Fields): brighter the longer it has left,
    // a dull red where it is only remembered.
    for (const f of s.fire || []) {
      const i = f.y * s.w + f.x;
      if (!s.seen[i]) continue;
      cx.fillStyle = s.vis[i] ? `rgba(255,96,32,${0.22 + 0.06 * Math.min(5, f.left)})` : 'rgba(150,60,30,.2)';
      cx.fillRect(f.x * T + 1, f.y * T + 1, T - 2, T - 2);
      if (!s.vis[i]) continue;
      cx.fillStyle = 'rgba(255,190,80,.75)'; cx.font = 'bold 12px monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText('^', C(f.x), C(f.y) + 3);
    }
    // Your own firewall, as burning ground is but framed in its colour.
    if (s.firewall) for (const [x, y] of s.firewall.tiles) {
      if (!s.seen[y * s.w + x]) continue;
      cx.fillStyle = 'rgba(255,130,40,.4)'; cx.fillRect(x * T + 1, y * T + 1, T - 2, T - 2);
      cx.strokeStyle = B.spells.firewall.color; cx.strokeRect(x * T + 1.5, y * T + 1.5, T - 3, T - 3);
      cx.fillStyle = 'rgba(255,220,130,.95)'; cx.font = 'bold 12px monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText(s.firewall.tiles[0][0] === x && s.firewall.tiles[0][1] === y ? String(s.firewall.left) : '^', C(x), C(y) + 1);
    }
    // The balls of lightning, and the way each has to roll.
    for (const b of s.balls || []) {
      const [x, y] = b.tiles[b.i], [ex, ey] = b.tiles[b.tiles.length - 1], [sx, sy] = b.tiles[0], col = B.spells.ball.color;
      cx.strokeStyle = 'rgba(248,248,160,.3)'; cx.setLineDash([2, 5]); cx.beginPath(); cx.moveTo(C(sx), C(sy)); cx.lineTo(C(ex), C(ey)); cx.stroke(); cx.setLineDash([]);
      cx.fillStyle = 'rgba(248,248,160,.16)'; cx.fillRect((x - 1) * T, (y - 1) * T, 3 * T, 3 * T);
      cx.fillStyle = col; cx.beginPath(); cx.arc(C(x), C(y), T * 0.34, 0, 7); cx.fill();
      cx.fillStyle = '#222'; cx.font = 'bold 11px monospace'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(String(b.left), C(x), C(y) + 1);
    }
    // What lies on the ground in a circle: a meteor on its way, a blizzard,
    // a well, a thundercloud (storm II). The tiles shaded, a dashed circle
    // round them, and the turns left in the corner.
    const zones = [...(s.meteors || []).map((q) => [q, 'meteor']), ...(s.blizzard ? [[s.blizzard, 'blizzard']] : []), ...(s.well ? [[s.well, 'well']] : []), ...(s.cloud ? [[s.cloud, 'cloud']] : [])];
    for (const [c, k] of zones) {
      const col = B.spells[k].color, r = B.spells[k].radius;
      cx.fillStyle = k === 'cloud' ? 'rgba(120,140,220,.16)' : col + (k === 'meteor' ? '3a' : '22');
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy) <= r + 0.5) cx.fillRect((c.x + dx) * T, (c.y + dy) * T, T, T);
      cx.strokeStyle = col; cx.setLineDash([2, 3]); cx.beginPath(); cx.arc(C(c.x), C(c.y), (r + 0.5) * T, 0, 7); cx.stroke(); cx.setLineDash([]);
      cx.fillStyle = col; cx.font = 'bold 11px monospace'; cx.textAlign = 'right'; cx.textBaseline = 'top';
      cx.fillText(String(Math.max(1, Math.ceil(c.left - 1e-9))), (c.x + r + 1) * T - 3, (c.y - r) * T + 3);
    }
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const marks = [[s.stairs.down, '>', '#f0d070', '#8a7a48'], [s.stairs.up, '<', '#f0d070', '#8a7a48'], [s.portal, 'O', '#d08cff', '#6e4a88'],
      ...(s.piles || []).map((p) => [[p.x, p.y], '$', '#ffd84a', '#8a7a30']),
      // The fallen's pack (test 13): marked from the moment you arrive.
      ...(s.loot || []).map((l) => l.pack ? [[l.x, l.y], '&', '#ff9a4a', '#b8703a', true] : l.item ? [[l.x, l.y], '[', B.items.rarity[l.item.rarity].color, '#6a6e7a']
        : l.pot === 'map' ? [[l.x, l.y], '?', '#e0c890', '#6e6450'] : [[l.x, l.y], '!', B.shop[l.pot].hp ? '#e05a4a' : '#5a80e0', '#5a5e6a']),
      ...(s.merchant ? [[[s.merchant.x, s.merchant.y], 'M', '#7ce0a0', '#3e7050']] : []),
      // Test 14: the captive merchant, and the waystone.
      ...(s.captive && s.captive.who === 'alchemist' ? [[[s.captive.x, s.captive.y], 'A', '#a0f0b8', '#4e7859']] : s.captive && s.captive.who === 'miner' ? [[[s.captive.x, s.captive.y], 'N', '#ffd890', '#80704a']] : s.captive ? [[[s.captive.x, s.captive.y], ['smith', 'master'].includes(s.captive.who) ? 'F' : 'M', ['smith', 'master'].includes(s.captive.who) ? '#ffb060' : '#7ce0a0', ['smith', 'master'].includes(s.captive.who) ? '#80583a' : '#3e7050']] : []),
      ...(s.waystone ? [[s.waystone, '*', '#5ce0d0', '#2e7068']] : []),
      ...(s.shrine ? [[[s.shrine.x, s.shrine.y], '+', '#ffc8f4', '#80647c']] : [])];
    for (const [st, ch, on, off, always] of marks) {
      if (!st || (!always && !s.seen[st[1] * s.w + st[0]])) continue;
      cx.fillStyle = s.vis[st[1] * s.w + st[0]] ? on : off; cx.font = 'bold 17px monospace';
      cx.fillText(ch, C(st[0]), C(st[1]) + 1);
    }
    if (aimed) {
      cx.strokeStyle = 'rgba(130,150,255,.18)'; cx.setLineDash([4, 4]);
      // A cone's reach is its length (it has no range: NaN drew nothing).
      cx.beginPath(); cx.arc(C(H.x), C(H.y), ((sp.range ?? sp.length ?? -0.5) + 0.5) * T, 0, 7); cx.stroke(); cx.setLineDash([]);
    }
    if (sp && sp.kind === 'area' && !camp && !s.over) {
      cx.fillStyle = sp.color + '1c';
      const r = Math.ceil(sp.reach);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = H.x + dx, y = H.y + dy;
        if ((dx || dy) && Math.hypot(dx, dy) <= sp.reach && !R.wall(s, x, y)) cx.fillRect(x * T + 1, y * T + 1, T - 2, T - 2);
      }
    }
    // Sensed monsters out of sight: a faint letter, nothing more.
    for (const m of R.sensed(s)) {
      if (R.seesMon(s, m)) continue;
      cx.fillStyle = 'rgba(200,168,255,.10)'; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.42, 0, 7); cx.fill();
      cx.fillStyle = 'rgba(200,168,255,.75)'; cx.font = 'bold 14px monospace';
      cx.fillText(R.MT(m).ch, C(m.x), C(m.y) + 1);
      if (m === target) { cx.strokeStyle = '#8fa8ff'; cx.strokeRect(m.x * T + 1.5, m.y * T + 1.5, T - 3, T - 3); }
    }
    const seenMons = visible();
    for (const m of seenMons) if (!m.awake) {
      cx.fillStyle = 'rgba(240,200,80,.05)'; cx.strokeStyle = 'rgba(240,200,80,.35)';
      cx.beginPath(); cx.arc(C(m.x), C(m.y), R.noticeOf(m, H) * T, 0, 7); cx.fill(); cx.stroke();
    }
    // A chilling aura (the Rime Queen): where its cold reaches, awake or
    // not, so the fight can be held just outside it.
    for (const m of seenMons) {
      const A = R.MT(m).aura;
      if (!A) continue;
      cx.fillStyle = 'rgba(160,220,255,.06)'; cx.strokeStyle = 'rgba(160,220,255,.45)'; cx.setLineDash([3, 3]);
      cx.beginPath(); cx.arc(C(m.x), C(m.y), (A.radius + 0.5) * T, 0, 7); cx.fill(); cx.stroke(); cx.setLineDash([]);
    }
    // A conduit that can strike you is wired to you by a thin line: which
    // ones have you, and, gone when you step behind something, which do not.
    for (const m of seenMons) {
      const t = R.MT(m);
      if (!t.fixed || !m.awake || R.tooFar(s, m) || !R.los(s, m.x, m.y, H.x, H.y)) continue;
      cx.strokeStyle = t.color + 'aa'; cx.setLineDash([3, 4]);
      cx.beginPath(); cx.moveTo(C(m.x), C(m.y)); cx.lineTo(C(H.x), C(H.y)); cx.stroke(); cx.setLineDash([]);
    }
    // What a click on the hovered tile would do.
    let marked = [];
    const onHero = hover && hover.x === H.x && hover.y === H.y;
    if (aimed && hover && !s.over && !camp && !onHero) {
      const why = R.castBlock(s, hover.x, hover.y, cur);
      if (why) {
        cx.strokeStyle = 'rgba(230,110,100,.6)'; cx.setLineDash([3, 3]);
        cx.beginPath(); cx.moveTo(C(H.x), C(H.y)); cx.lineTo(C(hover.x), C(hover.y)); cx.stroke(); cx.setLineDash([]);
      } else {
        const f = R.flight({ ...s, mons: seenMons }, cur, hover.x, hover.y);
        cx.strokeStyle = sp.color; cx.globalAlpha = 0.8;
        cx.beginPath(); cx.moveTo(C(H.x), C(H.y)); cx.lineTo(C(f.end[0]), C(f.end[1])); cx.stroke();
        if (sp.splash) {
          cx.fillStyle = sp.color + '22';
          cx.beginPath(); cx.arc(C(f.end[0]), C(f.end[1]), (sp.splash + 0.5) * T, 0, 7); cx.fill(); cx.stroke();
        }
        // A cone (Flame Fan): its tiles, as the cast would take them.
        if (f.tiles) { cx.fillStyle = sp.color + '2a'; for (const [tx, ty] of f.tiles) cx.fillRect(tx * T + 1, ty * T + 1, T - 2, T - 2); }
        cx.globalAlpha = 1;
        marked = f.struck;
      }
      cx.strokeStyle = 'rgba(255,255,255,.3)'; cx.strokeRect(hover.x * T + .5, hover.y * T + .5, T - 1, T - 1);
    }
    for (const m of seenMons) {
      const t = R.MT(m);
      cx.fillStyle = '#0c0d11'; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.42, 0, 7); cx.fill();
      // The ring says its state: frozen white, chilled ice-blue, burning
      // orange, kindled yellow; else awake red, asleep grey.
      const burning = m.burns && m.burns.length;
      const ring = m.frozen > 0 ? '#e0f8ff' : m.chill > 0 ? B.spells.frost.color : m.crippled > 0 ? B.spells.hamstring.color : burning ? B.spells.fireball.color : m.kindled > 0 ? B.spells.flame.color : m.awake ? '#e05a4a' : '#6a6e7c';
      cx.strokeStyle = ring; cx.lineWidth = ring === '#e05a4a' || ring === '#6a6e7c' ? 2 : 3; cx.stroke(); cx.lineWidth = 1;
      // An elite: a gold ring outside the state ring. Iced by a shaman: a
      // square of ice round it while the ward holds.
      if (m.elite) { cx.strokeStyle = B.elites.color; cx.lineWidth = 2; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.56, 0, 7); cx.stroke(); cx.lineWidth = 1; }
      // A champion: ringed as an elite is, in its own colour, then in that of
      // the school it knows best.
      if (t.adapts) { const [c, v] = Object.entries(m.learnt || {}).sort((a, b) => b[1] - a[1])[0] || [], known = v > 0; cx.strokeStyle = known ? B.schools[c].color : t.color; cx.lineWidth = known ? 2 + 4 * v : 2; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.56, 0, 7); cx.stroke(); cx.lineWidth = 1; }
      if (m.ward > 0) { cx.strokeStyle = 'rgba(190,235,255,.8)'; cx.strokeRect(m.x * T + 2.5, m.y * T + 2.5, T - 5, T - 5); }
      if (m.frozen > 0) { cx.fillStyle = 'rgba(224,248,255,.18)'; cx.fill(); }
      // Maelstrom, drawing in its last spell: nothing reaches it.
      if (t.casts && s.finale) { cx.strokeStyle = '#e8e8f4'; cx.lineWidth = 4; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.7, 0, 7); cx.stroke(); cx.lineWidth = 1; }
      // Maelstrom, spent: a green ring, now is the time.
      if (m.slack > 0) { cx.strokeStyle = '#70f090'; cx.lineWidth = 3; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.62, 0, 7); cx.stroke(); cx.lineWidth = 1; }
      cx.fillStyle = t.color; cx.font = 'bold 14px monospace';
      cx.fillText(t.ch, C(m.x), C(m.y) + 1);
      cx.fillStyle = '#400'; cx.fillRect(m.x * T + 2, m.y * T, T - 4, 3);
      cx.fillStyle = '#e05a4a'; cx.fillRect(m.x * T + 2, m.y * T, (T - 4) * Math.max(0, m.hp) / m.max, 3);
      if (!m.awake) { cx.fillStyle = '#8a8e9c'; cx.font = '10px monospace'; cx.fillText('z', m.x * T + T - 3, m.y * T + 6); }
      if (m === target) { cx.strokeStyle = '#8fa8ff'; cx.strokeRect(m.x * T + 1.5, m.y * T + 1.5, T - 3, T - 3); }
      if (marked.includes(m) && sp) { cx.strokeStyle = sp.color; cx.lineWidth = 2; cx.beginPath(); cx.arc(C(m.x), C(m.y), T * 0.5, 0, 7); cx.stroke(); cx.lineWidth = 1; }
    }
    cx.strokeStyle = H.buffs && H.buffs.light ? 'rgba(255,176,112,.3)' : 'rgba(240,200,120,.12)';
    cx.beginPath(); cx.arc(C(H.x), C(H.y), (R.lightOf(H) + 0.5) * T, 0, 7); cx.stroke();
    if (H.buffs && H.buffs.ice) { cx.strokeStyle = B.spells.ice.color; cx.lineWidth = 2; cx.beginPath(); cx.arc(C(H.x), C(H.y), T * 0.55, 0, 7); cx.stroke(); cx.lineWidth = 1; }
    // Red below a quarter of health (Tom asked): a warning on the map itself.
    const low = H.hp < 0.25 * R.heroD(H).hp;
    cx.fillStyle = s.over === 'dead' ? '#553' : low ? '#d03a2a' : '#3a64d8'; cx.beginPath(); cx.arc(C(H.x), C(H.y), T * 0.44, 0, 7); cx.fill();
    cx.fillStyle = '#fff'; cx.font = 'bold 14px monospace'; cx.fillText('@', C(H.x), C(H.y) + 1);
    const now = performance.now();
    fx = fx.filter((f) => f.until > now);
    for (const f of fx) {
      if (f.t === 'splash') {
        cx.fillStyle = f.color + '40'; cx.strokeStyle = f.color;
        cx.beginPath(); cx.arc(C(f.at[0]), C(f.at[1]), (f.r + 0.5) * T, 0, 7); cx.fill(); cx.stroke();
        continue;
      }
      cx.strokeStyle = f.t === 'bolt' ? f.color : '#e8e0c0'; cx.lineWidth = f.t === 'bolt' ? 3 : 1.5;
      cx.beginPath(); cx.moveTo(C(f.from[0]), C(f.from[1])); cx.lineTo(C(f.to[0]), C(f.to[1])); cx.stroke(); cx.lineWidth = 1;
    }
    cx.restore();
    if (fx.length) requestAnimationFrame(draw);
    // A death: said on the map, read, then any key for the camp.
    if (s.over === 'dead' && !camp) {
      cx.fillStyle = 'rgba(0,0,0,.65)'; cx.fillRect(0, MH / 2 - 44, MW, 88);
      cx.fillStyle = '#e88a7a'; cx.font = 'bold 20px system-ui';
      const f = fell || {}, kept = R.SPELLS.filter((k) => f.passed && f.passed[k].passed >= 1)
        .map((k) => `${B.spells[k].name} ${f.passed[k].passed} hits`).join(', ');
      cx.fillText(`${f.name || 'You'}, generation ${f.gen || 1}, fell on depth ${s.depth} after ${s.run.kills} kill${s.run.kills === 1 ? '' : 's'}.`, MW / 2, MH / 2 - 22);
      cx.fillText(kept ? `${life.name} inherits ${kept}.` : `${life.name} inherits nothing yet.`, MW / 2, MH / 2 + 2);
      cx.fillStyle = '#9aa0b2'; cx.font = '15px system-ui';
      cx.fillText(`Press any key for ${town() ? 'town' : 'the camp'}.`, MW / 2, MH / 2 + 28);
    }
    panels();
  }

  // ---- everything that is not the map ----
  const per = (x) => +x.toFixed(2);
  const bar = (v, max, col) => `<div class="bar"><div style="width:${Math.max(0, Math.min(100, 100 * v / max))}%;background:${col}"></div></div>`;
  const toPlace = () => budget() - R.placed(stats) + castable().reduce((t, k) => t + Math.max(0, R.freePoints(mastery, k)), 0);
  // How far a spell is toward its next mastery point, 0 to 1 (Tom: a
  // filling bar, no numbers, measured from the last point, not from zero).
  function towardNext(k) {
    const m = mastery[k], e = R.earned(m);
    if (e >= B.mastery.pool) return 1;
    const lo = R.hitsFor(e), hi = R.hitsFor(e + 1);
    return Math.max(0, Math.min(1, (m.hits - lo) / (hi - lo)));
  }
  const NOTE = {
    bolt: 'Flies on past where you aim until it hits something.',
    lance: `Goes through monsters; each one it passes costs ${Math.round(B.spells.lance.falloff * 100)}% of the damage. Ignores ${Math.round(B.spells.lance.bypass * 100)}% of armour.`,
    sense: `Shows every monster within ${B.spells.sense.radius} tiles, through walls. No light; a sensed monster in a clear line can be targeted (Tab, F).`,
    fireball: `Burns: ${Math.round(B.spells.fireball.burn * 100)}% of the hit again over ${B.spells.fireball.burnTurns} turns. Burns stack.`,
    flame: `Kindles: fire does more to that monster for ${B.spells.flame.kindleTurns} turns, burns included. Refreshed, never stacked.`,
    ember: `Your light reaches ${B.spells.ember.light} tiles further: walls, floor and monsters all seen.`,
    frost: `Chills everything it hits: half speed for ${B.spells.frost.chill} turns.`,
    field: 'Fills every empty tile around you with ice. Blocks stop monsters, not sight: you cast out, archers shoot in. A monster smashes one in its blows; you walk over your own ice, and it stays. Those already beside you are chilled, not held. A recast fills the gaps and renews the rest. Ice Burst\'s Arms grow it into a snowflake.',
    ice: `Soaks ${B.spells.ice.flat} damage plus a share of your max health, after armour, then breaks: the more health, the stronger the shell. A melee hit it soaks chills the attacker at once, for its next turn too (half speed; a weakness Exploit counts). Cold monsters shrug that off.`,
    volley: `Throws ${B.spells.volley.shards} shards, one after another, at the first monster on the way. A shard that finds it dead flies on to the monster you can see nearest where it fell. Shatter: a chilled monster takes ${Math.round(B.spells.volley.shatter * 100)}% more from a shard, and every shard that lands chills it (half speed for ${B.spells.volley.chill} turns), so the first sets up the rest.`,
    iceBurst: 'Shatters every block of your Frozen Field in a clear line from you (walls block it, the dark does not): each monster beside one takes the hit, once however many blocks touch it, and is chilled. The ice is gone. Arms: Frozen Field reaches further along the eight directions, a snowflake of 16, then 24 blocks; an arm stops at a wall.',
    ice2: 'Armour on top of your gear\'s while it lasts. Frost aura: every awake monster within its radius, in a clear line, is chilled (half speed) once it has moved, and stays chilled while it stays there: a weakness Exploit counts, and Ice Volley shatters. Cold monsters shrug that off. Runs beside Ice Armor 1.',
    static: `Bursts on a tile, hitting it and everything touching it. Silence: the chance a monster it wakes cannot cry out. Shock: the chance a monster it hits loses its next action, and cannot cry out (other storm spells: ${Math.round(B.storm.shock * 100)}%).`,
    chain: `Strikes the first monster on its line, then jumps to a random monster within ${B.spells.chain.jumpRange} of the last, never the same one twice, at full damage. ${Math.round(B.storm.shock * 100)}% shock on each.`,
    blink: 'Its key or slot arms it; then click explored floor in a clear line. Monsters in the dark may be in the way.',
    exploit: `Strikes the monster beside you with your weapon, through any armour. Each weakness on it adds to the share, ${B.spells.exploit.debuffMax} at most: heavy or a boss, burning, chilled, crippled, frozen, kindled, shocked, and unaware (asleep, or it noticed you and has not acted yet: the move right after its "!"). A boss is never unaware, but it always has one weakness: cripple, burn or chill it for the other.`,
    hamstring: 'Strikes the monster beside you and cripples it: half speed (not on top of a chill), and a weakness Exploit counts. Works on bosses.',
    stalk: 'Sleeping monsters notice you nearer (never one at your side; never a boss), and you dodge more, on top of what Dexterity gives. Their rings shrink to show it.',
    mortar: `Lobbed over walls: aim at ground you have seen, or a monster you sense, at least ${B.spells.mortar.minRange} tiles away. The tile it lands on takes the full hit, the ring around it ${Math.round(B.spells.mortar.ring * 100)}%. Ignores ${Math.round(B.spells.mortar.bypass * 100)}% of armour.`,
    explosion: `Hits everything around you in a clear line (walls block it, the dark does not), less with distance: full beside you, half at the edge of its radius, evenly between. Throws each one straight back by its Push (${B.spells.explosion.pushHeavy} if heavy or a boss), the furthest first. Slam: one stopped by a wall, ice or another monster takes ${Math.round(B.spells.explosion.slam * 100)}% of its hit again, and so does the one it hit.`,
    aura: 'Every spell you cast, of any school, does more damage while it lasts (martial skills do not). The price is part of your mana pool, held back until it lapses; nothing is spent to cast it.',
    flameFan: `A cone from you, aimed at any tile: everything within its length and 45° of the aim, in a clear line, takes the hit and burns (${Math.round(B.spells.flameFan.burn * 100)}% of the hit again over ${B.spells.flameFan.burnTurns} turns). Length grows once, to ${B.spells.flameFan.length + 1}.`,
    ignite: 'Strikes the first monster on its line: the hit, plus the burn it has left times the multiplier, all at once. Its burns end. Kindled and Fire Heart count on all of it. Set burns first (Fireball, Flame Fan); a crowd the Fan has burned is what it is for.',
    fireHeart: 'Fire spells cost less and do more damage while it lasts: the hits, and so the burns they set. The cut joins gear\'s Thrift, never past 90%. Burns already running stay as they were.',
    lightning: `Strikes every monster on its line, at full damage, to the end of its range; walls stop it. Grounded: a bolt that strikes only one monster puts all its charge into it, +${Math.round(B.spells.lightning.grounded * 100)}%. ${Math.round(B.storm.shock * 100)}% shock on each.`,
    tailwind: 'A step costs half a turn; casting and fighting do not change. A share of arrows and hexers\' bolts goes astray.',
    leap: 'Leaps in a straight line toward the tile you aim at, as far as its range, and strikes the first monster it meets, as Exploit does: weaknesses add to the hit, armour is ignored. Walls, ice and monsters stop it; it never passes one. With nothing to strike it only moves you. It lands before a sleeper notices you, so the strike counts it unaware. Landing, every other monster within 2 tiles takes half its power (no weakness, armour ignored). Until your next action you dodge 25% more, arrows too (50% at most in all, and none in plate).',
    counter: 'While it lasts, every melee blow you dodge from a monster beside you is struck back, armour ignored. It adds no dodge of its own: Dexterity and Stalk decide how often. Arrows are not answered.',
    bridge: 'Strength counts as at least this share of your Intelligence, and Intelligence of your Strength, gear included: put your points and gear in one and both your weapon and your spells use it. The price is part of your mana pool, held back until it lapses; nothing is spent to cast it.',
    meteor: `Falls on any floor you have seen, walls in the way or not, ${B.spells.meteor.delay} turns after the cast: everything within ${B.spells.meteor.radius} tiles of the middle takes the hit and burns (${Math.round(B.spells.meteor.burn * 100)}% of it again over ${B.spells.meteor.burnTurns} turns). Nothing hears it coming, so sleepers stay where they are; what it does not kill, it wakes. Never hurts you.`,
    firewall: `A line of fire from your feet the way you aim, however far off you click, until it meets a wall. What comes at you down it burns all the way: back off, or push it along the fire. A monster is hit and set burning (${Math.round(B.spells.firewall.burn * 100)}% of the hit again) once a turn, for standing in it, walking through it, or being thrown along it by Explosion. Never hurts you. One at a time.`,
    phoenix: `Nothing to cast: once a dive, a blow that would kill you leaves you ${Math.round(B.spells.phoenix.back * 100)}% of your health instead, and puts out what burns or poisons you. Going to town makes it ready again. Works while Fire is one of your schools.`,
    well: `Each turn, once the monsters have moved, drags everything within ${B.spells.well.radius} tiles of its middle, in a clear line of it, ${B.spells.well.pull} tiles in (${B.spells.well.heavy} if heavy) and cripples it: half speed, and a weakness Exploit counts. It wakes sleepers. Bosses are crippled, not dragged. No damage: put something else in the middle.`,
    disint: `Takes two casts. The first draws it in, and pays; the second, free, lets it go where you aim. Hits everything on the line to the end of its range, through monsters, walls and all armour, and leaves the wall it went through open. Drawn in, it keeps ${B.spells.disint.hold} moves.`,
    door: `Closes a gap up to ${B.spells.door.wide} tiles across, from wall to wall. You and your spells go through it; no monster does, nor anything thrown, shot or breathed. Its key or slot arms it, then click the gap. Things that dig or blink can still find another way round.`,
    blizzard: `On a spot you can see: everything within ${B.spells.blizzard.radius} tiles is hit and chilled (half speed) at the cast and each turn it lasts, walls or not. One at a time.`,
    glacier: `Ice on every free tile within ${B.spells.glacier.radius} of a spot you can see, 20 blocks in the open. What stands there is boxed in and chilled, and breaks a block in ${B.spells.glacier.blows} blows. You walk over it. Ice Burst does twice as much to anything beside a glacier's block, however far off.`,
    ice3: `Ice Armor 1 and 2 in one, and better than either: both are refused while it holds. The shell soaks ${B.spells.ice3.flat} damage plus a share of your max health, and all of the hit that breaks it, however big. The armour, and an aura that chills monsters within ${B.spells.ice3.radius} tiles, go on after the shell is gone.`,
    ball: `Rolls away from you until it meets a wall, then back, and so on for ${B.spells.ball.turns} turns. On every tile it zaps whatever is within ${B.spells.ball.radius} of it for a share of the health that monster has left: an eighth as much on a boss, and nothing once it is down to ${Math.round(B.spells.ball.floor * 100)}%. Intelligence and gear do not change it, only Pierce does, so roll it at the big ones while they are fresh, and finish them with something else. Throw as many as your mana allows: each rolls its own way.`,
    quicken: `Nothing to cast: after ${B.spells.quicken.every - 1} Storm attacks, the next one costs no mana and takes no turn. Any Storm attack counts and the count keeps from fight to fight, so make the free one the dearest you have. Works while Storm is one of your schools.`,
    blink2: 'Its key or slot arms it; then click any explored floor in range, through walls or not. A monster beside where you land loses its next action (never two running).',
    cloud: `A cloud over a tile you can see (your own included): each turn it strikes up to ${B.spells.cloud.strikes} different monsters under it (radius ${B.spells.cloud.radius}, 21 tiles), at random, once each, while you cast something else: a lone monster takes one strike a turn. One at a time: casting again moves it and renews it. No shock.`,
  };
  const LABEL = { share: 'Counts as', power: 'Damage', cost: 'Mana cost', range: 'Range', splash: 'Splash', pierce: 'Pierce', kindle: 'Kindle', hold: 'Hold', duration: 'Lasts', melt: 'Melts in', blows: 'Blows', absorb: 'Absorbs', shock: 'Shock', silence: 'Silence', jumps: 'Jumps', mist: 'Mist',
    debuff: 'Weakness', refund: 'Kill refund', reach: 'Reach', cut: 'Notice', dodge: 'Dodge', bypass: 'Armour', cripple: 'Cripple',
    radius: 'Radius', slam: 'Slam', push: 'Push', x: 'Spell damage', reserve: 'Held back', length: 'Length', ignite: 'Burn cashed', save: 'Fire mana', hot: 'Fire damage', arms: 'Field arms', armour: 'Armour', astray: 'Astray', turns: 'Lasts', long: 'Length', pct: 'Damage', speed: 'Rolls' };
  // A cone's tiles aimed along an axis (Flame Fan), as rules.js counts them.
  const coneN = (len) => { let n = 0; for (let y = -6; y <= 6; y++) for (let x = 1; x <= 6; x++) { const d = Math.hypot(x, y); if (d <= len + 0.5 && Math.abs(y) <= x) n++; } return n; };
  // Tiles within r of you, yourself left out (Explosion's radius reaches 5).
  const around = (r) => { let n = 0; for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) if ((x || y) && Math.hypot(x, y) <= r) n++; return n; };
  // An area skill's reach by its shape (Sweep had one; Fan of Knives will).
  function reachShape(r) {
    let n = 0;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if ((x || y) && Math.hypot(x, y) <= r) n++;
    return `${r === 1 ? 'plus' : r === 1.5 ? '3×3' : `radius ${r}`} (${n} tiles)`;
  }
  // A spell's full card: what it is, its numbers with − (camp) and +, its
  // hits. Shown when hovering a slot, and in the sheet.
  // A splash named by its shape, not its number (half steps read oddly):
  // a monster within splash + 0.5 of the impact is hit.
  function splashShape(sp) {
    const r = sp + 0.5;
    let n = 0;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (Math.hypot(x, y) <= r) n++;
    const name = !sp ? 'target only' : r === 1 ? 'plus' : r === 1.5 ? '3×3' : `radius ${r}`;
    return sp ? `${name} (${n} tiles)` : name;
  }

  function spellCard(k) {
    const S = B.spells[k], m = mastery[k], p = R.spell(mastery, k), D = R.heroD(s.hero), K = R.kit(s.hero);
    const cap = (a) => R.capOf(k, a), free = R.freePoints(mastery, k), got = R.byHits(m), next = R.nextAt(m);
    // Gear's Thrift and, for fire, a running Fire Heart (rules.js thriftOf).
    const thrift = R.thriftOf(s.hero, S.school);
    // Damage as it lands: Intelligence and the gear's bonus to this school
    // both multiply it (rules.js cast), so the card shows both (Tom,
    // 2026-12-15: Chain Lightning read 10-14 and hit for 16 with storm gear).
    // Mana Aura multiplies it too, while it lasts.
    // Everything a cast multiplies by (rules.js: spellMult, and heatOf on
    // the hit): Fire Heart was missing, so a fire card under it read 8%
    // low (Tom, 2026-12-19: "Does my fire damage get reflected on the
    // spell details when Fire Heart is active?").
    const heat = R.heatOf(s.hero, S.school), gearX = K[S.school + 'X'] || 0, wand = R.singleX(s.hero, S), X = R.spellMult(s.hero, S.school) * heat * wand;
    // Martial skills: a share of the weapon's damage, as it lands.
    const val = (a, p = R.spell(mastery, k)) => a === 'power' && S.martial ? `${Math.round(p.power * 100)}% weapon, ${Math.max(1, Math.round(D.melee * p.power * (1 - p.spread)))}–${Math.round(D.melee * p.power * (1 + p.spread))}`
      : a === 'power' ? `${Math.round((p.power - p.spread) * X)}–${Math.round((p.power + p.spread) * X)}${p.shards ? ' a shard' : p.travel === 'cloud' ? ' a strike' : ''}`
      : a === 'astray' ? `${Math.round(p.astray * 100)}% of arrows`
      : a === 'turns' ? `${Math.round(p.turns)} turns`
      : a === 'long' ? `${Math.round(p.long)} tiles`
      : a === 'pct' ? `${Math.round(p.pct * 100)}% of the health it has left, a zap`
      : a === 'speed' ? `${Math.round(p.speed)} tiles a turn`
      : a === 'debuff' ? `+${Math.round(p.debuff * 100)}%${p.debuffMax === 1 ? ', one' : ` each, ${p.debuffMax} at most`}`
      : a === 'refund' ? (p.refund ? `+${p.refund} mana a kill` : 'none')
      : a === 'cripple' ? `${Math.round(p.cripple)} turns`
      : a === 'bypass' ? `ignores ${Math.round(Math.min(1, p.bypass) * 100)}%`
      : a === 'reach' ? reachShape(p.reach)
      : a === 'cut' ? `${p.cut} tiles nearer`
      : a === 'dodge' ? `+${Math.round(p.dodge * 100)}%`
      : a === 'splash' ? splashShape(p.splash)
      : a === 'push' ? `${Math.round(p.push)} tiles (heavy and bosses ${p.pushHeavy})`
      : a === 'radius' ? `${p.radius} tile${p.radius === 1 ? '' : 's'} (${around(p.radius + 0.5)} around you)`
      : a === 'arms' ? (Math.round(p.arms) <= 1 ? 'ring only (8 blocks)' : `${Math.round(p.arms)} tiles out (${8 * Math.round(p.arms)} blocks)`)
      : a === 'armour' ? `+${Math.round(p.armour)} (${cutPct(Math.round(p.armour))}% alone here)`
      : a === 'slam' ? (p.slam ? `+${Math.round(p.slam * 100)}% of the hit` : 'none')
      : a === 'x' ? `+${Math.round(p.x * 1000) / 10}%`
      : a === 'reserve' ? `${Math.round(p.reserve * 100)}% of your mana`
      : a === 'share' ? `${Math.round(p.share * 100)}% of the other`
      // Ice Armor 1: what the shell soaks for this hero now, and its parts.
      : a === 'absorb' ? `${R.iceShell(s.hero, p)} (${p.flat} + ${Math.round(p.absorb * 100)}% of health)`
      : a === 'length' ? `${p.length} tiles (${coneN(p.length)} in the cone)`
      : a === 'ignite' ? `x${+p.ignite.toFixed(2)} the burn left`
      : a === 'save' ? `−${Math.round(p.save * 100)}%`
      : a === 'hot' ? `+${Math.round(p.hot * 100)}%`
      // The armour's share goes in the muted "(lv …)" note, not here: here
      // it was said twice in a preview, "9 (+1 armour) → 8.5 (+1 armour)",
      // which overran the row (Tom, 2026-12-15, Mist Shroud in plate).
      : a === 'cost' && (K.spellCost || thrift) ? `${+(p.cost * (1 - thrift) + K.spellCost).toFixed(1)}`
      : a === 'pierce' ? `${p.pierce} more`
      // Mist: how much nearer than its notice a monster still loses you.
      : a === 'mist' ? (p.mist ? `${p.mist} ${p.mist === 1 ? 'tile' : 'tiles'} nearer` : 'none')
      : a === 'kindle' ? `+${Math.round(p.kindle * 100)}% fire`
      : a === 'hold' ? `${p.hold} turns`
      : a === 'silence' || a === 'shock' ? `${Math.round(Math.min(1, p[a]) * 100)}%`
      : a === 'jumps' ? `${Math.round(p.jumps)} (hits ${Math.round(p.jumps) + 1})`
      : a === 'duration' ? `${Math.round(p.duration * R.lastX())} moves`
      : a === 'melt' ? `${Math.round(p.melt)} turns`
      : a === 'blows' ? `${Math.round(p.blows)} to smash`
      : +p[a].toFixed(1);
    // Each button carries what the value would read after it (Tom: see the
    // slope without spending a point); hovering shows it in place.
    const after = (a, d) => { const lv = m[a] + d; return lv < 0 || lv > cap(a) ? '' : val(a, R.spell({ ...mastery, [k]: { ...m, [a]: lv } }, k)); };
    const btn = (a, d, ok, label) => `<button data-do="grow" data-v="${k}" data-a="${a}" data-d="${d}" data-pre="${after(a, d)}" ${ok ? '' : 'aria-disabled="true"'} class="pm${ok ? '' : ' off'}">${label}</button>`;
    // A hit that never grows (Ignite's: its mastery is the multiplier)
    // still says what it is, first, where every other card has Damage.
    const rows = (S.power && !S.martial && !('power' in S.grow) ? `<div class="row"><span class="lbl">Damage</span><span>${val('power')} <span class="muted">(fixed)</span></span><span></span></div>` : '')
      + Object.keys(S.grow).map((a) => `<div class="row"><span class="lbl">${LABEL[a]}</span><span><span data-pv>${val(a)}</span> <span class="muted">(lv ${m[a]}/${cap(a)}${a === 'cost' && thrift ? `, −${Math.round(thrift * 100)}%${R.heartOf(s.hero) && S.school === 'fire' ? ' with Fire Heart' : ' gear'}` : ''}${a === 'cost' && K.spellCost ? `, +${K.spellCost} armour` : ''}${a === 'power' && gearX ? `, gear +${Math.round(gearX * 100)}%` : ''}${a === 'power' && wand > 1 ? `, wand +${Math.round((wand - 1) * 100)}%${S.through ? ' on one foe' : ''}` : ''}${a === 'power' && heat > 1 ? `, with Fire Heart +${Math.round((heat - 1) * 100)}%` : ''})</span></span>
      <span>${btn(a, -1, canEdit() && m[a] > 0, '−')}${btn(a, 1, free > 0 && m[a] < cap(a), '+')}</span></div>`).join('');
    const fixed = [S.kind === 'self' ? 'on yourself' : null, S.kind === 'area' && !S.martial ? 'around you' : null, S.travel === 'lob' ? 'lobbed' : null, S.kind === 'passive' ? 'works by itself' : null, ['sky', 'ground'].includes(S.travel) ? `radius ${S.radius} (${around(S.radius + 0.5) + 1} tiles)` : null, k === 'ice3' ? `${Math.round(S.duration * R.lastX())} moves` : null, k === 'ball' || k === 'firewall' ? `${S.turns} turns` : null, S.travel === 'cone' ? 'a cone from you' : null,
      S.martial && S.kind === 'attack' && S.travel !== 'leap' ? 'melee' : 'range' in S && !('range' in S.grow) ? `range ${S.minRange ? `${S.minRange}–` : ''}${S.range}` : null,
      !('cost' in S.grow) && S.cost ? `${R.costOf(mastery, s.hero, k)} mana` : null, S.splash && !('splash' in S.grow) ? splashShape(S.splash) : null, S.trial ? 'trial' : null].filter(Boolean).join(' · ');
    const learns = R.isUtility(k) ? `<div class="muted">Learns from every hit your other ${B.schools[S.school].name.toLowerCase()} ${B.schools[S.school].martial ? 'skills' : 'spells'} land, never from its own casts.</div>` : '';
    return `<div class="card" style="border-color:${S.color}55"><h3 style="color:${S.color}">${S.name} <span class="muted small">${B.schools[S.school].name}${fixed ? ' · ' + fixed : ''}</span></h3>
      ${rows}<div class="muted">${NOTE[k] || ''}</div>${learns}${R.lent(s.hero, k) ? `<div class="t-r-artifact">${own().includes(k) ? `Free every ${R.kit(s.hero).freeLeap} turns while you wear Shadowstep.` : `Lent by Shadowstep: free, every ${R.kit(s.hero).freeLeap} turns. It learns nothing until you take up ${B.schools[S.school].name}.`}</div>` : ''}
      <div class="muted small" style="margin-top:4px">${S.kind === 'passive' ? `Nothing to master.${k !== 'phoenix' ? '' : !camp && R.rises(s.hero) ? ' <b class="t-good">Ready.</b>' : s.hero.ashes ? ' Spent for this dive.' : ''}` : `${Math.floor(m.hits)} hits · ${got} of ${B.mastery.pool} points${m.plus ? ` <span class="t-r-epic">+${m.plus} from gear</span>` : ''}${next ? ` · next at ${next}` : ' · pool full'}${free > 0 ? ` · <b class="t-good">${free} to place</b>` : ''}${m.born >= 1 ? ` · ${Math.floor(m.born)} inherited` : ''}`}</div></div>`;
  }

  function panels() {
    const H = s.hero, D = R.heroD(H), K = R.kit(H);
    // Top left: who, where, gold, and a badge when points wait (click or I).
    const n = toPlace();
    const where = camp ? (town() ? 'in town' : 'at camp') : `${DG(s.dungeon).name} · depth ${s.depth}/${DG(s.dungeon).bottom}`;
    $('who').view = `<b>${life.name}</b> <span class="muted">gen ${life.gen}</span> · ${where} · <span style="color:#ffd84a">${H.gold} gold</span> · <span style="color:#9ad0ff" title="Banked experience: the line's, spent on attributes, heirloom places and the Loremaster's teaching">${bank.xp} exp</span>${pack ? ` · <span style="color:#ff9a4a">${pack.owner}'s pack: ${(pack.dungeon || 'trial') !== s.dungeon || camp ? DG(pack.dungeon).name + ', ' : ''}depth ${pack.depth}</span>` : ''}
      ${n > 0 && !camp ? `<button data-do="sheet" data-v="stats" class="badge">${n} to place (I)</button>` : ''}<button data-do="help" class="icon" title="Help (Esc)">?</button>`;
    // Top right: what is running on you, with moves left.
    const bf = H.buffs || {}, on = [];
    // A shrine's boons first: they outlast everything else here.
    for (const [k, n] of Object.entries((!camp && H.boons) || {})) on.push(`<div style="color:${B.shrine.boons[k].color}" title="${B.shrine.boons[k].note}">${B.shrine.boons[k].name} · <b>this floor${n > 1 ? ` and ${n === 2 ? 'the next' : `${n - 1} more`}` : ''}</b></div>`);
    if (!camp && H.wards) on.push(`<div style="color:#a0f0b8" title="The alchemist's: until you leave this floor">Warded against ${Object.entries(H.wards).map(([c, v]) => `${c} +${Math.round(v * 100)}%`).join(', ')} · <b>this floor</b></div>`);
    // What the hands are waiting to do. The shield counts, so it can say.
    if (!camp && K.reflect) { const n = Math.max(1, Math.ceil((1 - (H.mirror || 0)) / K.reflect - 1e-9)); on.push(`<div style="color:#dfe8f4">Mirror shield: ${n === 1 ? '<b>throws the next shot back</b>' : `throws a shot back in <b>${n}</b>`}</div>`); }
    if (!camp && K.riposteX && H.riposte) on.push(`<div style="color:#f0d890">Riposte ready: <b>+${pct(K.riposteX)}</b> on your next weapon hit</div>`);
    if (!camp && H.rally && K.killX) on.push(`<div style="color:${B.items.rarity.artifact.color}">Warlord's Standard: <b>+${pct(K.killX)}</b> on your next hit</div>`);
    if (!camp && H.still && K.patienceX) on.push(`<div style="color:${B.items.rarity.artifact.color}">Maw's Patience: <b>+${pct(K.patienceX * H.still)}</b> on your next hit</div>`);
    if (!camp && K.stride) on.push(`<div style="color:${B.items.rarity.artifact.color}">Stormstride: ${H.cool && H.cool.stride > 0 ? `ready in <b>${Math.ceil(H.cool.stride)}</b>` : `a half-turn step ${H.afterCast ? '<b>now</b>' : 'after your next cast'}`}</div>`);
    if (bf.sense) on.push(`<div style="color:${B.spells.sense.color}">Sensing ${bf.sense.radius} · <b>${bf.sense.left}</b></div>`);
    if (bf.light) on.push(`<div style="color:${B.spells.ember.color}">Ember light +${bf.light.plus} · <b>${bf.light.left}</b></div>`);
    if (bf.stalk) on.push(`<div style="color:${B.spells.stalk.color}">Stalking: notice −${bf.stalk.cut}, dodge +${Math.round(bf.stalk.dodge * 100)}% · <b>${bf.stalk.left}</b></div>`);
    if (bf.ice) on.push(`<div style="color:${B.spells.ice.color}">Ice ${bf.ice.absorb}/${bf.ice.max}${bf.ice.deep ? ', and the hit that breaks it' : ''} · <b>${bf.ice.left}</b></div>`);
    if (!camp && R.hasQuick(H)) { const n = R.quickIn(H); on.push(`<div style="color:${B.spells.quicken.color}">Quicken: ${n ? `a free Storm attack after <b>${n}</b> more` : '<b>your next Storm attack is free</b>'}</div>`); }
    if (bf.charge) on.push(`<div style="color:${B.spells.disint.color}">Disintegrate drawn in: <b>cast it again to let it go</b> · <b>${bf.charge.left}</b></div>`);
    if (!camp && R.rises(H)) on.push(`<div style="color:${B.spells.phoenix.color}">Phoenix Heart: <b>ready</b></div>`);
    if (bf.counter) on.push(`<div style="color:${B.spells.counter.color}">Answering blade: ${Math.round(bf.counter.power * 100)}% back on a dodge · <b>${bf.counter.left}</b></div>`);
    if (bf.bridge) on.push(`<div style="color:${B.spells.bridge.color}">Whetted mind: Str/Int at least ${Math.round(bf.bridge.share * 100)}% of the other · <b>${bf.bridge.left}</b></div>`);
    if (bf.tailwind) on.push(`<div style="color:${B.spells.tailwind.color}">Tailwind: half-turn steps, ${Math.round(bf.tailwind.astray * 100)}% astray · <b>${bf.tailwind.left}</b></div>`);
    if (bf.ice2) on.push(`<div style="color:${B.spells.ice2.color}">Ice armor ${bf.ice2.deep ? 3 : 2}: +${bf.ice2.armour} armour, frost aura ${bf.ice2.radius} · <b>${bf.ice2.left}</b></div>`);
    if (bf.heart) on.push(`<div style="color:${B.spells.fireHeart.color}">Fire heart: fire −${Math.round(bf.heart.save * 100)}% mana, +${Math.round((bf.heart.hot || 0) * 100)}% damage · <b>${bf.heart.left}</b></div>`);
    if (bf.aura) on.push(`<div style="color:${B.spells.aura.color}">Mana aura: spells +${Math.round((bf.aura.x - 1) * 1000) / 10}%, ${Math.round(bf.aura.reserve * 100)}% held · <b>${bf.aura.left}</b></div>`);
    if (bf.chill) on.push(`<div style="color:${B.monsters.frostJackal.color}">Chilled: half speed${K.chillGuard ? `, hits on you −${pct(K.chillGuard)}` : ''} · <b>${bf.chill.left}</b></div>`);
    if (bf.kindled) on.push(`<div style="color:${B.spells.flame.color}">Kindled: the fire in a hit does ${Math.round(bf.kindled.x * 100)}% more · <b>${bf.kindled.left}</b></div>`);
    if (!camp && !s.over) {
      const king = s.mons.find((m) => R.MT(m).casts && m.awake), n = (x) => Math.max(1, Math.ceil(x - 1e-9)), warn = (t, x) => on.push(`<div style="color:#ff8a70">${t} · <b>${n(x)}</b></div>`);
      if (s.rime) warn('The ice bursts: get out by a corner, and clear of it', s.rime.left);
      if (s.fork) warn('Lightning down the line: get off it', s.fork.left);
      if (s.gale) warn('Its thundercloud: get out from under', s.gale.left);
      if (king && king.act && king.wears === 'fire') warn('Ignite: get out of its sight', 5 - king.act);
      if (s.finale && s.finale.ball) on.push('<div style="color:#ff8a70">Its lightning is coming for you: <b>put stone between you</b></div>');
      else if (s.finale) warn({ fire: 'A meteor, where the mark is: be off it', cold: 'A blizzard, where the mark is, and it stays: be out of it', storm: 'Ball lightning, straight at you: get behind stone' }[s.finale.el], s.finale.left);
      if (s.finale) on.push('<div style="color:#e8e8f4">Nothing hurts the Maelstrom until its spell is over</div>');
      if (s.squall && Math.hypot(H.x - s.squall.x, H.y - s.squall.y) <= s.squall.r + 0.5) warn('You are in its blizzard: get out', s.squall.left);
      if (king && king.slack > 0) on.push(`<div style="color:#70f090">The Maelstrom is spent: x${R.MT(king).casts.open} damage · <b>${n(king.slack)}</b></div>`);
    }
    if (H.burn && !camp) on.push(`<div style="color:${B.spells.fireball.color}">Burning: ${H.burn.per} a turn${K.burnX ? `, your damage +${pct(K.burnX)}` : ''} · <b>${H.burn.left}</b></div>`);
    if (H.poison && !camp) on.push(`<div style="color:${B.monsters.spitter.color}">Poisoned: ${H.poison.per} a turn, ${K.toad ? 'health still comes back' : 'no health comes back'} · <b>${Math.max(1, Math.ceil(H.poison.left - 1e-9))}</b></div>`);
    if (!camp && !s.over && R.waveOn(s)) {
      const L = s.lode, W = L.wave, near = Math.ceil(W.in - 1e-9);
      for (const g of W.groups) if (g.left.length) { const G = B.lode.groups[g.k], n = Math.max(0, Math.ceil(W.in + g.late - 1e-9)); on.push(`<div style="color:${G.color}">${G.name[0].toUpperCase()}${G.name.slice(1)}, ${R.whence(H, L.ways[g.way])} shaft · <b>${n || 'now'}</b></div>`); }
      if (near > 0) on.push(`<div style="color:#ffbe46">${W.powder ? 'One charge of powder: walk into a shaft to bring it down' : 'The powder is spent'}</div>`);
      const m = s.mons.filter((o) => o.wave).length; if (near <= 0 && m) on.push(`<div class="muted">Still up: <b>${m}</b></div>`);
    }
    if (H.rust && !camp) on.push(`<div style="color:${B.monsters.rustMite.color}">Rusted: ${Math.round(H.rust * 100)}% of your armour gone, back once nothing is after you</div>`);
    if (s.under && s.under.length && !camp) on.push(`<div style="color:#ff8a70">${s.under.some((m) => m.mark) ? 'The ground is cracking: be elsewhere' : 'Something is under the floor'} · <b>${Math.max(1, Math.ceil(Math.min(...s.under.map((m) => m.under)) - 1e-9))}</b></div>`);
    $('buffs').view = on.join('');
    $('buffs').style.display = on.length ? '' : 'none';
    // Under the map: health and mana, side by side.
    $('hpmp').view = `<div><div class="big"><span>Health</span><b>${Math.max(0, Math.floor(H.hp))} / ${D.hp}</b></div>${bar(H.hp, D.hp, H.hp < D.hp * 0.25 ? '#e03a2a' : '#d05a4a')}</div>
      <div><div class="big"><span>Mana${R.inFight(s) && H.mp < D.mp ? ` <span class="muted small">${D.mpRegen ? `+${per(D.mpRegen)} a turn` : 'no regen'} in a fight</span>` : ''}</span><b>${Math.floor(H.mp)} / ${D.mp}</b></div>${bar(H.mp, D.mp, '#4a70d0')}</div>`;

    // The card by the pointer: a monster you hover, yourself, else the target.
    const hm = hover && R.monAt(s, hover.x, hover.y), onHero = hover && hover.x === H.x && hover.y === H.y;
    const m = (hm && R.seesMon(s, hm) ? hm : null);
    let tip = '';
    if (onHero && !camp) {
      tip = `<h3>${life.name}, generation ${life.gen}</h3>
        <div class="muted">Health +${per(D.hpRegen)} a turn. Mana +${per(+(D.mpRegen + B.hero.mpRest * D.mp).toFixed(1))} a turn, ${D.mpRegen ? `+${per(D.mpRegen)}` : 'none'} while a monster sees you. Staff ${D.melee} damage. Spells x${per(D.spellX)}.${D.speed > 1 ? ` Speed x${per(D.speed)}.` : ''}${R.dodgeOf(H) ? ` Dodge ${K.noDodge ? '0% (plate)' : Math.round(R.dodgeOf(H) * 100) + '%'}${H.buffs && H.buffs.stalk ? ' (stalking)' : ''}.` : ''}</div>
        <div>Armour ${K.armour ? `${K.armour}: cuts ${cutPct(K.armour)}% here${K.flat ? `, then ${K.flat} off` : ''}` : 'none'}${Object.values(H.gear).length ? ` · ${Object.values(H.gear).map((g) => `<span style="color:${B.items.rarity[g.rarity].color}">${g.name}</span>`).join(', ')}` : ''}</div>
        <div class="muted">${B.stats.order.map((k) => `${B.stats.names[k].slice(0, 3)} ${stats[k]}`).join(' · ')}</div>
        <div class="muted">${s.run.xp} experience this run · ${s.run.kills} kills · turn ${s.run.turns}. Click yourself or press I for the sheet.</div>`;
    } else if (m) tip = monCard(m);
    else if (hover && !camp) {
      // Loot on a tile you have seen: what it is, and for gear its card.
      // The fallen's pack shows wherever it is, seen or not.
      const seenHere = s.seen[hover.y * s.w + hover.x];
      const here = (s.loot || []).filter((l) => l.x === hover.x && l.y === hover.y && (seenHere || l.pack));
      const L = s.lode, w = L && seenHere ? R.wayAt(s, hover.x, hover.y) : -1;
      if (seenHere && R.lodeAt(s, hover.x, hover.y)) tip = `<div class="card" style="border-color:#ffc07088"><b style="color:#ffc070">Lode</b> <span class="muted small">${B.lode.pays.length - L.layer} of ${B.lode.pays.length} layers left</span><div class="small muted">${L.layer < B.lode.pays.length ? `Walk into it: ${L.left} turns to the next layer, worth ${B.lode.pays[L.layer]} ingot${B.lode.pays[L.layer] > 1 ? 's' : ''}. Each layer brings about ${B.lode.waves[L.layer]} monsters up the shafts, ${B.lode.warn} turns after. Stop after any, and keep what you have.` : 'Empty.'}</div></div>`;
      if (w >= 0) { const g = L.wave && L.wave.groups.find((q) => q.way === w && q.left.length); tip = `<div class="card" style="border-color:#8a7258"><b>Old shaft</b><div class="small muted">${!g ? 'Quiet. Digging in the lode brings things up it.' : `Coming up it: <span style="color:${B.lode.groups[g.k].color}">${B.lode.groups[g.k].name}</span> (${g.left.map((k) => B.monsters[k].name.toLowerCase()).filter((k, i, a) => a.indexOf(k) === i).join(', ')}), ${g.left.length}.${L.wave.powder && L.wave.in > 0 ? ` Walk into it to bring it down: they come about ${B.lode.late} turns late, by another.` : ''}`}</div></div>`; }
      if (here.length) tip = here.map((l) => l.pack
        ? `<div class="card" style="border-color:#ff9a4a88"><b style="color:#ff9a4a">${l.pack.owner}'s pack</b><div class="small muted">Walk onto it to reclaim it.${l.pack.gold ? ` ${l.pack.gold} gold.` : ''}</div></div>${l.pack.item ? itemCardHtml(l.pack.item, true) : ''}`
        : l.item ? itemCardHtml(l.item, true) : `<div class="card"><b>${B.shop[l.pot].name}</b></div>`).join('');
    }
    const tipEl = $('tip');
    if (tip) {
      tipEl.view = tip; tipEl.style.display = '';
      const st = $('stage').getBoundingClientRect(), r = cv.getBoundingClientRect();
      const px = (r.left - st.left) / zoom + (hover.x - cam.x + 1) * T + 8, py = (r.top - st.top) / zoom + (hover.y - cam.y) * T;
      tipEl.style.left = Math.min(px, st.width / zoom - 270) + 'px'; tipEl.style.top = Math.min(py, st.height / zoom - tipEl.offsetHeight - 8) + 'px';
    } else tipEl.style.display = 'none';
    // The target, pinned under the top-left line when nothing is hovered.
    // Compact: the full card hid too much map in the corner; hover for it.
    $('targetCard').view = !tip && target && !camp ? monCard(target, true) : '';
    $('targetCard').style.display = !tip && target && !camp ? '' : 'none';

    // The bars of slots, and the potions.
    for (const b of [0, 1]) {
      $('bar' + b).view = bars[b].map((k, i) => {
        const ok = k && castable().includes(k), S = k && B.spells[k], free = ok && R.freePoints(mastery, k) > 0;
        // A lent spell counts down to its next use; one you know as well can
        // still be paid for meanwhile.
        const wait = ok && !camp && R.lent(H, k) && !R.freeCast(H, k) ? Math.ceil(H.cool[k]) : 0;
        const keyName = `${b ? '⇧' : ''}${(i + 1) % 10}`;
        return `<button data-do="slot" data-v="${b}:${i}" class="slot${k === cur && ok ? ' cur' : ''}${free ? ' glow' : ''}" style="${S ? `--c:${S.color};` : ''}${k && (!ok || (wait && !own().includes(k))) ? 'opacity:.4' : ''}">
          <span class="key">${keyName}</span><span class="nm">${S ? S.name.replace(/ 1$/, '') : ''}</span>
          ${wait ? `<span class="cd">${wait}</span>` : ''}${S ? `<span class="prog"><span style="width:${100 * towardNext(k)}%"></span></span>` : ''}</button>`;
      }).join('');
    }
    // One slot a potion group (all the healing tiers): the count is the
    // group's, the label the pinned tier's, the tooltip every tier carried.
    $('pots').view = Object.entries(B.shop).filter(([key, it]) => (it.kind === 'potion' || it.kind === 'scroll') && (!it.group || it.group === key) && (!it.ward || H.pack[key] > 0)).map(([key, it]) => {
      const tiers = it.group ? R.tiersOf(it.group) : [key], n = tiers.reduce((t, k) => t + (H.pack[k] || 0), 0), pin = it.group && potPin[it.group];
      // A pinned tier shows what it heals: by name, "Healing" (the 60) read
      // the same as the unpinned slot.
      const label = it.label || (it.kind === 'scroll') && 'Mapping' || (pin ? `+${B.shop[pin].hp} only` : it.group ? 'Healing' : it.name.split(' ')[0]);
      const tip = it.group ? `${tiers.filter((k) => H.pack[k] > 0).map((k) => `${B.shop[k].name} (${B.shop[k].note}): ${H.pack[k]}`).join('\n') || 'None carried.'}\n${pin ? `Drinks the ${B.shop[pin].name.toLowerCase()} while you have one.` : 'Drinks the smallest that covers the health you are missing, else the biggest.'} Right-click: ${pin ? 'the next, or back to that' : 'keep one tier'}.` : it.ward ? `${it.name}: ${it.note}` : '';
      return `<button data-do="quaff" data-v="${key}" class="slot pot" ${tip ? `title="${tip}"` : ''} ${n > 0 && !s.over && !camp ? '' : 'disabled'}><span class="key">${it.key.toUpperCase()}</span><span class="nm">${label}</span><b>×${pin ? H.pack[pin] || 0 : n}</b></button>`;
    }).join('');
    // A full bag scrolls; wearing something must not send it back to the top.
    const at = ($('side').querySelector('.bagcol .list') || {}).scrollTop || 0;
    $('side').view = sideHtml();
    if (at) $('side').querySelector('.bagcol .list').scrollTop = at;
    // The hovered slot's card, above the bars.
    const hk = slotHover && bars[slotHover[0]][slotHover[1]];
    $('slotCard').view = hk && castable().includes(hk) && !modal ? spellCard(hk) : '';
    $('slotCard').style.display = $('slotCard').innerHTML ? '' : 'none';
    // Over the hovered slot, not pinned at the bars' left end: pinned, a
    // slot on the right had no card above it, so moving straight up to
    // the card's + left both and the card closed (2026-12-15). Kept inside
    // the bars, so a slot at the far right gets the card ending above it.
    if (hk) {
      const sl = $('bar' + slotHover[0]).children[slotHover[1]], bx = $('bars').getBoundingClientRect();
      if (sl) $('slotCard').style.left = Math.max(0, Math.min((sl.getBoundingClientRect().left - bx.left) / zoom, bx.width / zoom - $('slotCard').offsetWidth)) + 'px';
    }

    // The sheet: at camp (everything moves) or mid-run (+ only).
    const showSheet = camp || sheet;
    $('sheet').style.display = showSheet ? '' : 'none';
    if (showSheet) {
      $('sheet').view = sheetHtml();
      // The banner's height varies (the line's row, a wrap): what stays put
      // beside a scrolling page is pinned right under it, so never moves.
      $('sheet').style.setProperty('--head', $('sheet').firstElementChild.getBoundingClientRect().height / zoom + 'px');
    }
    // The merchant, while you stand at his counter.
    const showShop = s.trading && !s.over && !camp && !sheet && !modal;
    $('shop').style.display = showShop ? '' : 'none';
    if (showShop) $('shop').view = shopHtml();
    // The item card goes when what it describes is no longer on screen.
    if (itemHover && !document.querySelector(`[data-item="${itemHover}"]`)) { itemHover = null; showItemCard(); }
    // The dialogs.
    $('modal').style.display = modal ? '' : 'none';
    if (modal === 'card') $('modal').view = cardHtml();
    if (modal === 'pick') $('modal').view = pickHtml();
    if (modal === 'confirm') $('modal').view = confirmHtml();
    if (modal === 'save') $('modal').view = saveHtml();
    if (modal === 'shrine') $('modal').view = shrineHtml();

    // The log: redrawn only when something was said, and then always at its
    // newest line (Tom, 2026-12-25: in a turn-based game a new line means the
    // player took a turn, and so is done reading back; a real-time game would
    // want the opposite). It used to stay put when scrolled up,
    // but a resize leaves it a little short of the end, which read as
    // "scrolled up", and it stopped following. The last entry itself is
    // compared, not its words: at the 500 lines kept, the same words twice
    // looked like nothing new, and the second was never drawn.
    const box = $('log'), last = log[log.length - 1];
    if (box.shown !== log.length || box.last !== last) {
      box.innerHTML = log.map((e) => `<div class="t-${e.t}">${e.msg}</div>`).join('');
      box.shown = log.length; box.last = last;
      box.scrollTop = box.scrollHeight;
    }
    fadeUnder();
  }
  // A panel on the map fades almost away while anything that matters is
  // under it: you, or a monster you can see or sense.
  // Tom was shot by a skeletal archer standing behind the health bars
  // (2026-12-14). Fading on hover was the other choice, but it needs the
  // player to suspect something is there first; this needs nothing.
  // The panels already let the mouse through, so hovering still works.
  // The health bars themselves then left the map (2026-12-15): fading
  // hid the numbers exactly when they mattered, and loot and stairs, which
  // do not trigger the fade, still hid behind them.
  function fadeUnder() {
    const c = cv.getBoundingClientRect(), tw = c.width / B.level.w, th = c.height / B.level.h;
    const things = camp || s.over ? [] : [s.hero, ...visible(), ...R.sensed(s)];
    for (const id of ['who', 'targetCard', 'buffs']) {
      const el = $(id), r = el.getBoundingClientRect();
      const under = r.width > 0 && things.some((t) => {
        const x = c.left + (t.x - cam.x + 0.5) * tw, y = c.top + (t.y - cam.y + 0.5) * th;
        return x > r.left - tw / 2 && x < r.right + tw / 2 && y > r.top - th / 2 && y < r.bottom + th / 2;
      });
      el.classList.toggle('under', under);
    }
  }

  function monCard(m, compact) {
    const t = R.MT(m), H = s.hero;
    const states = `${m.awake ? '<span class="t-bad">Awake.</span>' : '<span class="muted">Asleep.</span>'}${m.chill > 0 ? ` <span style="color:${B.spells.frost.color}">Chilled ${Math.ceil(m.chill)}.</span>` : ''}${m.crippled > 0 ? ` <span style="color:${B.spells.hamstring.color}">Crippled ${Math.ceil(m.crippled)}.</span>` : ''}${m.frozen > 0 ? ` <span style="color:#e0f8ff">Frozen ${Math.ceil(m.frozen)}.</span>` : ''}${m.burns && m.burns.length ? ` <span style="color:${B.spells.fireball.color}">Burning ${m.burns.reduce((a, b) => a + b.per, 0)} a turn.</span>` : ''}${m.kindled > 0 ? ` <span style="color:${B.spells.flame.color}">Kindled ${Math.ceil(m.kindled)}.</span>` : ''}${m.ward > 0 ? ` <span style="color:#bfeaff">Iced: ${m.ward} to break.</span>` : ''}`;
    // Tags (test 10): what the monster makes of each school, said plainly.
    // The words are guide.js's, shared with the bestiary.
    const col = (c) => `<b style="color:${B.schools[c].color}">${B.schools[c].name.toLowerCase()}</b>`, tags = GUIDE.tags(t);
    // Its leap, if it has one: when the next may come is what a Blink is
    // timed by.
    const El = (c) => `<b style="color:${B.schools[c].color}">${B.schools[c].name.toLowerCase()}</b>`, types = B.elements.types;
    const changes = t.shifts && m.awake ? ` Turns to ${El(types[(types.indexOf(m.wears) + 1) % 3])} after ${m.shiftT == null ? t.shifts.every : m.shiftT} more of its actions.`
      : t.mirror && m.mirror ? ` <span style="color:${t.color}">Mirrors ${m.mirror === 'staff' ? 'your staff' : `<b style="color:${B.schools[m.mirror].color}">${B.schools[m.mirror].name.toLowerCase()}</b>`}: ${Math.round(t.mirror * 100)}% less from it, until something else hits it.</span>`
      : t.adapts && Object.values(m.learnt || {}).some((v) => v > 0) ? ` Has learned ${Object.entries(m.learnt).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${El(c)} ${Math.round(v * 100)}%`).join(', ')}.`
      : t.casts && s.finale ? ' <span style="color:#e8e8f4">Drawing in its last spell: nothing hurts it until that is over.</span>'
      : t.casts && m.slack > 0 ? ` <span style="color:#70f090">Spent: x${t.casts.open} damage from everything.</span>` : '';
    const leapIn = changes || (t.dives && m.awake && m.upT > 0 ? ` <span style="color:${t.color}">Goes under in ${Math.max(1, Math.ceil(m.upT - 1e-9))}.</span>` : t.leap && m.awake ? ` <span style="color:${t.color}">${m.leapT > 1 ? `Leaps again in ${m.leapT} of its actions.` : 'Ready to leap.'}</span>` : '');
    if (m.guard) tags.unshift(`guards ${m.guard}'s pack: half again as hardy, twice the experience`);
    if (m.escort) tags.unshift('the boss\'s escort: half again as hardy, twice the experience');
    if (t.boss) tags.unshift('boss: its death opens the way out');
    if (m.elite) { const E = B.elites; tags.unshift(`<b style="color:${E.color}">elite</b>, ${E.traits[m.elite].name.toLowerCase()} (${E.traits[m.elite].text}): x${E.hp} health, x${E.dmg} its hit, x${E.xp} experience and gold, and it always drops an item`); }
    const kind = GUIDE.kindLine(t);
    const short = [m.elite ? `<b style="color:${B.elites.color}">elite</b>` : null, t.element ? col(t.element) : null, R.armourOf(m) ? `armour ${Math.round(R.armourOf(m) * 100)}%` : null].filter(Boolean).join(' · ');
    if (compact) return `<div class="row small"><b style="color:#8fa8ff">${t.name}</b><span>${m.hp} / ${m.max}</span></div>${bar(m.hp, m.max, '#e05a4a')}<div class="small">${short ? short + ' · ' : ''}${states}${leapIn}</div>`;
    return `<h3>${t.name} <span class="muted small">${kind}</span></h3>${bar(m.hp, m.max, '#e05a4a')}<div class="row"><span>Health</span><span>${m.hp} / ${m.max}</span></div>
      <div class="muted">Hits for ${m.dmg}${t.ai === 'ranged' ? `, from up to ${t.range} tiles` : ''}. ${GUIDE.pace(t)} Notices you within ${!m.awake && R.noticeOf(m, H) !== t.detect ? `${R.noticeOf(m, H)} (${m.hazed ? 'lost you in the mist' : H.buffs && H.buffs.stalk ? 'you are stalking' : 'your step is quiet'}; ${t.detect} otherwise)` : t.detect}.${castable().includes('exploit') && R.weaknesses(m).length ? ` <span style="color:${B.spells.exploit.color}">Weak: ${R.weaknesses(m).join(', ')}.</span>` : ''} Worth ${m.xp} experience.</div>
      ${tags.length ? `<div class="small">${tags.map((x) => x[0].toUpperCase() + x.slice(1)).join('. ')}.</div>` : ''}
      <div>${states}${leapIn}</div>`;
  }

  // ---- items (test 12) ----
  // One line for each thing an item does, in a fixed order.
  const pct = (v) => Math.round(v * 100) + '%';
  const GIFTS = {
    blowMana: (v) => `+${v} mana for each blow with it`,
    singleX: (v) => `+${pct(v)} to spells that strike one foe`,
    ambushX: (v) => `+${pct(v)} weapon hits on the unaware`,
    weaponX: (v) => `+${pct(v)} to all weapon hits`,
    reflect: (v) => `Throws back ${pct(v)} of shots that would hit you`,
    saveAll: (v) => `Spells and skills cost ${pct(v)} less mana`,
    riposteX: (v) => `+${pct(v)} on your next weapon hit after dodging a melee blow`,
    lampX: (v) => `+${pct(v)} damage to foes in your light`,
  };
  // What only an Artifact does (balance.js artifacts' `gives`). Said whole:
  // a piece has it or not, so a comparison says so and never "+1 of it".
  const POWERS = {
    quiet: (v) => `Sleeping monsters notice you ${v} tile${v === 1 ? '' : 's'} later (never a boss)`,
    drainCut: (v) => `Monsters drain ${pct(v)} less of your mana`,
    undeadX: (v) => `+${pct(v)} damage to the undead`,
    bigX: (v) => `+${pct(v)} damage to heavy monsters and bosses`,
    senses: (v) => `You always sense monsters within ${v} tiles, unseen ones too`,
    freeIce: (v) => `Casts Ice Armor 1 on you every ${v} turns, free`,
    freeLeap: (v) => `Lends you Shadow Leap, free, every ${v} turns`,
    chillCut: (v) => `Chills on you last ${v === 0.5 ? 'half as long' : `${pct(v)} less`}`,
    burnCut: (v) => `Burns on you end ${v} turn${v === 1 ? '' : 's'} sooner`,
    rouse: (v) => `Wakes everything within ${v} tiles, through walls, and they come for you (never a boss, nor behind a shut door)`,
    firstX: (v) => `+${pct(v)} on your first hit on each monster`,
    killX: (v) => `+${pct(v)} on your next hit after a kill`,
    chillGuard: (v) => `${pct(v)} less damage from every hit while you are chilled`,
    burnX: (v) => `+${pct(v)} damage while you are burning`,
    stride: (v) => `Your first step after a spell or skill takes half a turn, once every ${v} turns`,
    patienceX: (v) => `In a fight, each turn you neither move nor attack: +${pct(v)} on your next hit, up to ${pct(v * B.items.artifacts.patienceMax)}`,
    rootX: (v) => `What you kill leaves mould on the 3×3 round it for 3 turns: ${pct(v)} of its health in damage a turn to every monster there`,
    toad: () => 'Your health comes back even while you are poisoned',
    rustCut: (v) => `Rust eats ${v === 0.5 ? 'half as much' : `${pct(v)} less`} of your armour`,
  };
  const MOD = [
    ['armour', (v) => `Armour ${v}`], ['flat', (v) => `Blocks ${v} of every hit`], ['melee', (v) => `Weapon +${v} damage`], ['hp', (v) => `+${v} health`], ['mp', (v) => `+${v} mana`], ['allStats', (v) => `+${v} to every attribute`],
    // What a kind of weapon or off-hand does (balance.js bases' `gift`).
    ...Object.entries(GIFTS),
    // Wisdom says its mana: it is all Wisdom does, and beside an orb's
    // "+24 mana" a bare "+4 Wisdom" can't be compared.
    ...B.stats.order.map((k) => [k, (v) => `+${v} ${B.stats.names[k]}${k === 'wis' ? ` (${v * B.stats.per.wis.mp} mana)` : ''}`]),
    ['haste', (v) => `+${v} Haste (speed)`],
    ...B.schools.order.map((c) => [c + 'X', (v) => `+${pct(v)} ${B.schools[c].name.toLowerCase()} spell damage`]),
    ['meleeX', (v) => `+${pct(v)} weapon damage`],
    // An epic's signature (balance.js items.signatures), one school each.
    ...B.schools.order.flatMap((c) => { const n = B.schools[c].name; return [
      [c + 'Lv', (v) => `+${v} to ${n} spells (a point in each, beyond the pool)`],
      [c + 'Thrift', (v) => `${n} spells cost ${pct(v)} less mana`],
      [c + 'Drain', (v) => `${n} kills give back ${pct(v)} of your mana`],
      [c + 'Pierce', (v) => R.resType(c) === 'physical' ? `${n} ${B.schools[c].martial ? 'skills' : 'spells'} ignore ${pct(v)} of armour` : `${n} spells pierce ${pct(v)} of a ${n.toLowerCase()} monster's resistance (damage only)`]]; }),
    ['resFire', (v) => `Fire resistance ${pct(v)}`], ['resCold', (v) => `Cold resistance ${pct(v)}`], ['resStorm', (v) => `Storm resistance ${pct(v)}`],
    ['resAll', (v) => `Fire, cold and storm resistance ${pct(v)}`],
    ['hpRegen', (v) => `+${per(v)} health a turn`], ['mpRegen', (v) => `+${per(v)} mana a turn, in a fight too`], ['light', (v) => `Light +${v}`],
    ['spellCost', (v) => `Spells +${v} mana`], ['noDodge', () => 'No dodge while worn'],
    ...Object.entries(POWERS),
  ];
  const SIGK = /(Lv|Thrift|Drain|Pierce)$/;
  // An affix by what it gives, without a number: the forge's lists.
  const affixName = (a) => {
    const m = B.items.affixes[a].mod, x = m.match(/^(\w+)X$/);
    if (B.stats.names[m]) return B.stats.names[m];
    if (x) return x[1] === 'melee' ? 'weapon damage' : `${B.schools[x[1]].name.toLowerCase()} damage`;
    return { haste: 'Haste', resFire: 'fire resistance', resCold: 'cold resistance', resStorm: 'storm resistance', resAll: 'all three resistances', hpRegen: 'health regen', mpRegen: 'mana in a fight (Clarity)', light: 'light' }[m] || a;
  };
  const SLOTWORD = { weapon: 'weapon', offhand: 'off-hand', helm: 'helm', body: 'body armour', legs: 'leg piece', feet: 'pair of boots', ring: 'ring', amulet: 'amulet' };
  // One affix as a line, by what it does (the forge names affixes this way).
  const affixLine = (a, v) => { const f = MOD.find(([k]) => k === B.items.affixes[a].mod); return f ? f[1](v) : `${a} ${v}`; };
  // Costs read the other way: more is worse.
  const WORSE = { spellCost: true, noDodge: true };
  // The slot an item from the bag would go into (rings fill the empty one).
  const slotFor = (it) => it.slot !== 'ring' ? it.slot : !s.hero.gear.ring1 ? 'ring1' : !s.hero.gear.ring2 ? 'ring2' : 'ring1';
  // Armour as a reader needs it (Tom, 2026-12-15: nothing showed the total).
  // Its cut depends on the depth of the fight, so it is quoted for the depth
  // you are on, or in town for the one Go down leads to.
  const fightDepth = () => camp ? (canEnter(entry.d, entry.depth) ? entry.depth : 1) : s.depth;
  const cutPct = (A) => Math.round(R.armourCut(A, fightDepth()) * 100);
  function armourText(K) {
    const d = fightDepth();
    // Resistance totals, beside armour (Tom, 2026-12-15): cut before armour
    // from a fire or cold monster's hit, capped across all gear.
    const capPct = Math.round(B.items.resistCap * 100);
    const res = [['resFire', 'Fire'], ['resCold', 'Cold'], ['resStorm', 'Storm']].filter(([k]) => K[k]).map(([k, n]) => `${n} resistance <b>${Math.round(K[k] * 100)}%</b>${K[k] >= B.items.resistCap ? ' (the most)' : ''}`);
    const resLine = res.length ? `<br>${res.join(' · ')} <span class="muted">· from all gear together, ${capPct}% at most</span>` : '';
    if (!K.armour && !K.flat) return `<b>No armour</b>: every hit lands in full.${resLine}`;
    return `<b>Armour ${K.armour}</b>: cuts <b>${cutPct(K.armour)}%</b> of a hit on depth ${d}${K.flat ? `, then ${K.flat} off` : ''}. <span class="muted">The deeper the fight, the less a point of armour does; gear found deeper has more.</span>${resLine}`;
  }
  const devArts = () => !DEV ? '' : `<h3 style="margin-top:12px">Developer: put an Artifact in the bag</h3><div class="tools" style="flex-wrap:wrap">${Object.entries(B.items.artifacts.pieces).map(([k, P]) => `<button data-do="devArt" data-v="${k}" style="border-style:dashed" title="Developer only: not in the published game. From depth ${P.from}.">${P.name}</button>`).join('')}</div>`;
  // The hero as the pages should count them: the placed points as they stand
  // (at camp the hero's own copy is the last dive's until the next one
  // starts; found 2026-12-17: placing 8 Dexterity at camp left Totals at
  // Dexterity 0), and at camp with nobody alive, none of the fallen's gear.
  const me = () => camp && !alive() ? { stats: { ...stats }, gear: {}, bag: [], pack: {}, buffs: {} } : { ...s.hero, stats: { ...stats } };
  // Totals (Tom, 2026-12-16: "I want to know the total damage, dodge,
  // weapon damage bonus, etc"), and since 2026-12-25 this list, in this
  // order, always all of it (Tom's): one number a row, then the sum that
  // makes it. What a point of an attribute is made of is said beside the
  // attribute, not again here. Armour is in Defence above; a skill's own
  // damage is on its card.
  function totalsHtml() {
    const H = me(), D = R.heroD(H), K = R.kit(H), st = D.stats, P = B.stats.per, hx = B.hero, boon = B.shrine.boons;
    const row = (l, v, why, c) => `<div class="tot"><span${c ? ` style="color:${c}"` : ''}>${l}</span><b>${v}</b><span class="muted">${why}</span></div>`;
    // "30 base + 352 Constitution", the parts that are nothing left out.
    const sum = (xs) => xs.filter(([, v]) => v).map(([n, v], i) => `${v < 0 ? '− ' : i ? '+ ' : ''}${per(Math.abs(v))} ${n}`).join(' ');
    const at = (k, a) => (st[k] || 0) * (P[k][a] || 0);
    const might = R.boonOf(H, 'might') ? ` · x${per(1 + boon.might.x)} Might` : '', bf = H.buffs || {};
    const held = Math.round(D.mp - hx.mp - at('wis', 'mp') - (K.mp || 0));
    const out = [
      row('Health', Math.round(D.hp), sum([['base', hx.hp], ['Constitution', at('con', 'hp')], ['gear', K.hp]])),
      row('Health regen', per(D.hpRegen), `a turn: ${sum([['base', hx.hpRegen], ['Constitution', at('con', 'hpRegen')], ['gear', K.hpRegen]])}`),
      row('Mana', Math.round(D.mp), sum([['base', hx.mp], ['Wisdom', at('wis', 'mp')], ['gear', K.mp], [`held by ${[bf.aura && 'Mana Aura', bf.bridge && 'Whetted Mind'].filter(Boolean).join(' and ')}`, held]])),
      row('Mana regen', per(D.mpRegen), `a turn in a fight${K.mpRegen ? ', from gear' : ''} · ${per(D.mpRegen + hx.mpRest * D.mp)} out of one`),
      row('Speed', `x${per(D.speed)}`, `actions a turn: ${D.haste ? `${per(D.haste)} Haste from gear` : 'no Haste on your gear'}${R.boonOf(H, 'swift') ? ', and Swiftness' : ''} · x${per(B.stats.speedCap)} at most`),
      row('Dodge', K.noDodge ? 'none' : `${Math.round(R.dodgeOf(H) * 100)}%`, K.noDodge ? 'plate is worn' : `${st.dex || 0} Dexterity${bf.stalk ? ` · ${Math.round(bf.stalk.dodge * 100)}% of it Stalk` : ''} · each point adds a little less than the last`),
      row('Weapon damage', D.melee, `a hit: (${sum([['base', hx.melee], [R.weaponWord(H), K.melee]])}) x ${per(1 + D.meleeX)}${D.meleeX ? ` (${[st.str && `+${Math.round(at('str', 'meleeX') * 100)}% Strength`, K.meleeX && `+${Math.round(K.meleeX * 100)}% gear`].filter(Boolean).join(', ')})` : ''}${K.weaponX ? ` · x${per(1 + K.weaponX)} maul` : ''}${might}`),
    ];
    // All four schools, in use or not: the number is what a cast of it
    // multiplies by now, Mana Aura and Fire Heart too while they last, as on
    // the spell cards.
    for (const c of ['arcane', 'fire', 'cold', 'storm']) {
      const ax = R.auraX(H), heat = R.heatOf(H, c), S = B.schools[c], x = R.spellMult(H, c) * heat;
      const extra = [K[c + 'Lv'] && `+${K[c + 'Lv']} to its spells`, R.gearThrift(H, c) && `${pct(R.gearThrift(H, c))} cheaper`, K[c + 'Drain'] && `kills give back ${pct(K[c + 'Drain'])} mana`, K[c + 'Pierce'] && `pierces ${pct(K[c + 'Pierce'])}`].filter(Boolean);
      out.push(row(`${S.name} damage`, `x${per(x)}`, `${sum([['base', 1], ['Intelligence', at('int', 'spellX')], ['gear', K[c + 'X']]])}${ax > 1 ? ` · x${per(ax)} Mana Aura` : ''}${heat > 1 ? ` · x${per(heat)} Fire Heart` : ''}${might}${extra.length ? ` · ${extra.join(' · ')}` : ''}`, S.color));
    }
    const eye = R.boonOf(H, 'sight');
    out.push(row('Light', per(B.sight.torch + (K.light || 0) + (bf.light ? bf.light.plus : 0) + (eye ? eye.light : 0)), `tiles: ${sum([['torch', B.sight.torch], ['gear', K.light], ['Ember Light', bf.light && bf.light.plus], ['the shrine', eye && eye.light]])}${K.light >= B.items.lightCap ? ' (the most from gear)' : ''}`));
    // What has no number of its own above: what the hands do, a martial
    // school's gear, and the price of heavy armour.
    const also = Object.keys(GIFTS).filter((k) => K[k] && k !== 'weaponX' && k !== 'saveAll').map((k) => GIFTS[k](K[k]));
    for (const c of B.schools.order.filter((x) => B.schools[x].martial)) {
      if (K[c + 'Lv']) also.push(`+${K[c + 'Lv']} to ${B.schools[c].name} skills`);
      if (K[c + 'Pierce']) also.push(`${B.schools[c].name} skills ignore ${pct(K[c + 'Pierce'])} more armour`);
    }
    for (const k of Object.keys(POWERS)) if (K[k]) also.push(POWERS[k](K[k]));
    if (K.spellCost) also.push(`heavy armour adds ${K.spellCost} mana to every spell`);
    if (also.length) out.push(`<div class="tot"><span>Also</span><span class="muted" style="grid-column:2 / -1">${also.join(' · ')}</span></div>`);
    return out.join('');
  }
  // The sidebar (a player's request, 2026-12-25): what you are, wear and
  // carry, without opening the sheet. One line a thing; the hover card has
  // the rest. Changing gear takes no turn, so a click here is as safe as one
  // on the Items page, and does the same. It lies on top of the log, not in a
  // column of its own: beside the map it would have made the map smaller on
  // every screen but an ultrawide.
  function sideHtml() {
    const H = me(), D = R.heroD(H), K = R.kit(H), ok = gearOk();
    const stat = (l, v, tip, c) => `<div title="${tip}"><span${c ? ` style="color:${c}"` : ''}>${l}</span><b>${v}</b></div>`;
    const left = B.stats.order.map((k) => stat(B.stats.names[k].slice(0, 3), D.stats[k] || 0, `${B.stats.names[k]}: ${stats[k]} placed${K[k] ? `, ${K[k]} from gear` : ''}`));
    const right = [
      stat('Weapon', D.melee, 'Damage of a weapon hit, before armour'),
      ...schools.filter((c) => !B.schools[c].martial).map((c) => stat(B.schools[c].name, `x${per(+(R.spellMult(H, c) * R.heatOf(H, c)).toFixed(1))}`, `What your ${B.schools[c].name.toLowerCase()} spells' damage is multiplied by`, B.schools[c].color)),
      stat('Armour', `${cutPct(K.armour)}%`, `Armour ${K.armour}: the share it takes off a hit on depth ${fightDepth()}${K.flat ? `, then ${K.flat} off` : ''}`),
      stat('Dodge', K.noDodge ? 'none' : `${Math.round(R.dodgeOf(H) * 100)}%`, K.noDodge ? 'Plate is worn' : 'Your chance to dodge a hit'),
      stat('Speed', `x${per(D.speed)}`, 'Actions a turn'),
    ];
    const line = (it, ref, act, v, tag) => `<button ${ok ? `data-do="${act}" data-v="${v}"` : 'aria-disabled="true"'} data-item="${ref}"><span class="sl">${tag}</span><span style="color:${it.rarity === 'normal' ? '#c8ccd8' : B.items.rarity[it.rarity].color}">${it.heir ? '★ ' : ''}${it.name}</span></button>`;
    const tag = (it) => B.items.slotNames[it.slot === 'ring' ? 'ring1' : it.slot];
    const worn = B.items.slots.map((sl) => H.gear[sl] ? line(H.gear[sl], `worn:${sl}`, 'unequip', sl, B.items.slotNames[sl]) : `<div class="none"><span class="sl">${B.items.slotNames[sl]}</span></div>`).join('');
    const full = H.bag.length >= R.bagMax();
    return `<div><h3 data-do="open" data-v="stats" title="Open the Stats page">Stats</h3><div class="nums"><div>${left.join('')}</div><div>${right.join('')}</div></div>
      <h3 data-do="open" data-v="items" title="Open the Items page">Worn</h3><div class="list">${worn}</div></div>
      <div class="bagcol"><h3 data-do="open" data-v="items" title="Click a piece to wear it${camp ? '' : ', right-click to drop it'}. This line opens the Items page.">Bag <span class="${full ? 't-warn' : ''}">${H.bag.length} of ${R.bagMax()}</span></h3><div class="list">${H.bag.map((it, i) => line(it, `bag:${i}`, 'equip', i, tag(it))).join('') || '<div class="none">Empty.</div>'}</div></div>`;
  }
  function itemCardHtml(it, compare) {
    const col = B.items.rarity[it.rarity].color, b = B.items.bases[it.base];
    // An Artifact's gift last, in its colour, apart from a bonus of the same
    // kind; an Ancient's heavy bonus in it too, where it stands.
    const gift = R.givesOf(it), heavy = (it.affixes || []).filter((x) => x.heavy).map((x) => B.items.affixes[x.a].mod);
    const lines = MOD.map(([k, f]) => [k, f, +((it.mods[k] || 0) - (gift[k] || 0)).toFixed(2)]).filter(([, , v]) => v)
      .map(([k, f, v]) => `<div class="${WORSE[k] ? 't-bad' : heavy.includes(k) ? 't-r-artifact' : SIGK.test(k) ? 't-r-epic' : GIFTS[k] ? 't-good' : ''}">${f(v)}</div>`).join('')
      + MOD.filter(([k]) => gift[k]).map(([k, f]) => `<div class="t-r-artifact" style="margin-top:3px">${f(gift[k])}</div>`).join('');
    let cmp = '';
    if (compare) {
      const old = s.hero.gear[slotFor(it)], om = (old && old.mods) || {};
      const diff = MOD.map(([k, f]) => {
        if (k === 'noDodge') return !!it.mods[k] === !!om[k] ? null : it.mods[k] ? '<div class="t-bad">loses your dodge</div>' : '<div class="t-good">gives back your dodge</div>';
        const d = +((it.mods[k] || 0) - (om[k] || 0)).toFixed(2);
        if (!d) return null;
        if (POWERS[k]) return `<div class="${d > 0 ? 't-good' : 't-bad'}">${d > 0 ? 'gains' : 'loses'}: ${f(Math.abs(d))}</div>`;
        const good = WORSE[k] ? d < 0 : d > 0;
        // "+2 Wisdom" or "−2 Wisdom", "Armour +3" or "Armour −3".
        const txt = f(Math.abs(d)), sign = d > 0 ? '+' : '−';
        return `<div class="${good ? 't-good' : 't-bad'}">${/^\+/.test(txt) ? sign + txt.slice(1) : txt.replace(/\+?(\d)/, sign + '$1')}</div>`;
      }).filter(Boolean);
      // What the change does to the hit, not just the rating.
      if ((it.mods.armour || 0) !== (om.armour || 0)) {
        const now = R.kit(s.hero).armour, then = now - (om.armour || 0) + (it.mods.armour || 0);
        diff.push(`<div class="${then > now ? 't-good' : 't-bad'}">cut ${cutPct(now)}% → ${cutPct(then)}% on depth ${fightDepth()}</div>`);
      }
      cmp =`<div class="small muted" style="margin-top:6px">${old ? `Against your ${old.name}:` : 'Nothing worn there:'}</div>${diff.length ? diff.map((x) => x.replace('class="', 'class="small ')).join('') : '<div class="small muted">no change</div>'}`;
    }
    return `<div class="card" style="border-color:${col}88"><b style="color:${col}">${it.heir ? '★ ' : ''}${it.name}</b>
      <div class="small muted">${b.name} · ${B.items.slotNames[it.slot === 'ring' ? 'ring1' : it.slot]} · ${it.rarity} · found on depth ${it.depth}${it.heir ? ' · <span class="t-r-rare">heirloom</span>' : ''}</div>
      <div style="margin-top:4px">${lines || '<span class="muted">Nothing more.</span>'}</div>${cmp}
      <div class="small muted" style="margin-top:4px">Worth ${R.valueOf(it)} gold; the merchant pays ${R.sellPrice(it, s.hero)}.</div></div>`;
  }
  // The item a data-item reference names: bag:i, worn:slot, shop:base,
  // chest:i. At camp there is no hero to compare against.
  function itemOf(ref) {
    const [where, k] = (ref || '').split(':'), H = s.hero;
    if (where === 'bag') return { it: H.bag[+k], compare: !!gearOk(), where };
    if (where === 'worn') return { it: H.gear[k], compare: false, where };
    if (where === 'chest') return { it: chest[+k], compare: !!gearOk(), where };
    if (where === 'shop') return { it: R.makeItem(() => 0.5, 1, k, 'normal'), compare: true, where };
    return {};
  }
  function showItemCard() {
    const { it, compare } = itemOf(itemHover), el = $('itemCard');
    el.view = it ? itemCardHtml(it, compare) : '';
    el.style.display = it ? '' : 'none';
    if (it) placeItemCard();
  }
  function placeItemCard() {
    const el = $('itemCard'), w = el.offsetWidth, h = el.offsetHeight;
    // From the sidebar it opens over the map: by the pointer, at the window's
    // edge, it lay on the very list being read.
    const side = $('side').getBoundingClientRect(), from = mouse.x >= side.left;
    el.style.left = (from ? side.left / zoom - w - 8 : Math.min(mouse.x / zoom + 16, innerWidth / zoom - w - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(mouse.y / zoom + 16, innerHeight / zoom - h - 8)) + 'px';
  }
  // ---- the sheet's pages (the menu pass) ----
  // Test 14: Dungeons once there is a town (readable mid-run; entered from
  // town), and the freed merchant's page while in town.
  const pages = () => ['stats', 'spells', 'items', 'quests', ...(town() ? ['dungeons'] : []), ...(town() && camp ? ['merchant'] : []), ...(town() && camp && rescued('smith') ? ['forge'] : []), 'guide', 'news'];
  // Items: what is worn, the bag, and the chest, on one page (Tom: one
  // place for everything, sorted and filtered, not a screen each).
  const FILTERS = {
    all: ['All', () => true], heir: ['★ Heirlooms', (it) => it.heir], rare: ['Rare', (it) => R.RANK[it.rarity] >= R.RANK.rare],
    weapon: ['Weapons', (it) => it.slot === 'weapon' || it.slot === 'offhand'], armour: ['Armour', (it) => ['helm', 'body', 'legs', 'feet'].includes(it.slot)],
    jewel: ['Jewellery', (it) => it.slot === 'ring' || it.slot === 'amulet'],
  };
  const SORTS = { found: 'Found', rarity: 'Rarity', depth: 'Depth', slot: 'Slot' };
  const slotIx = (it) => B.items.slots.indexOf(it.slot === 'ring' ? 'ring1' : it.slot);
  function shown(list) {
    const f = FILTERS[itemFilter][1], by = {
      found: () => 0, rarity: (a, b) => R.RANK[b.rarity] - R.RANK[a.rarity] || b.depth - a.depth,
      depth: (a, b) => b.depth - a.depth || R.RANK[b.rarity] - R.RANK[a.rarity], slot: (a, b) => slotIx(a) - slotIx(b),
    }[itemSort];
    return list.map((it, i) => [it, i]).filter(([it]) => f(it)).sort(([a], [b]) => by(a, b));
  }
  // An item's cell. The ★ in its corner marks it an heirloom (click it);
  // the rest of the cell does `act`. `lock`: seen, not touched.
  function cell(it, ref, act, v, cls = '', lock = false) {
    const col = B.items.rarity[it.rarity].color;
    const star = quests.conquer || it.heir ? `<span class="star${it.heir ? ' on' : ''}" ${lock ? '' : `data-do="heir" data-v="${ref}"`} title="${it.heir ? 'Heirloom: click to take the mark off' : 'Click to make it an heirloom'}">★</span>` : '';
    return `<button ${act && !lock ? `data-do="${act}" data-v="${v}"` : 'aria-disabled="true"'} data-item="${ref}" class="${cls}${lock ? ' lock' : ''}" style="border-color:${col}66">${star}<span class="sl">${B.items.slotNames[it.slot === 'ring' ? 'ring1' : it.slot]}</span><span style="color:${col}">${it.name}</span></button>`;
  }
  function itemsPage() {
    packs();
    const live = gearOk(), H = s.hero, price = nextHeir(), cap = allowance();
    const heirRow = quests.conquer
      ? `<div class="row"><span>Heirlooms: <b>${marked()} of ${cap}</b> places · banked experience <b>${bank.xp}</b></span>${price === null ? `<span class="muted small">Your line can keep no more heirlooms${rescued('smith') && cleared('mines') && cleared('lowerMines') ? '' : ' for now'}.</span>` : `<button data-do="buyHeir" ${bank.xp >= price ? '' : 'disabled'}>Buy a place: ${price} experience</button>`}</div>`
      : `<div class="muted small">Heirlooms open to your line when the dungeon is first conquered (Quests). Until then, a death loses everything carried but the best rare piece and half the gold, left in a pack where you fell.</div>`;
    const tools = `<div class="tools"><span class="muted small">Show</span>${Object.entries(FILTERS).map(([k, [n]]) => `<button data-do="filter" data-v="${k}" class="${k === itemFilter ? 'on' : ''}">${n}</button>`).join('')}
      <span class="muted small" style="margin-left:10px">Sort</span>${Object.entries(SORTS).map(([k, n]) => `<button data-do="sort" data-v="${k}" class="${k === itemSort ? 'on' : ''}">${n}</button>`).join('')}
      <span class="muted small" style="margin-left:10px" title="Rarities switched off stay on the floor when you walk over them">Pick up</span>${['normal', 'magic', 'rare', 'epic'].map((k) => `<button data-do="pickup" data-v="${k}" class="${leave.includes(k) ? '' : 'on'}" title="${leave.includes(k) ? 'Left on the floor: click to pick up' : 'Picked up: click to leave on the floor'}" style="color:${k === 'normal' ? '#c8ccd8' : B.items.rarity[k].color}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`;
    const empty = (n) => Array.from({ length: n }, () => '<button class="empty" disabled></button>').join('');
    const chestList = shown(chest);
    const chestCells = chestList.map(([it, i]) => cell(it, `chest:${i}`, camp && it.heir ? 'take' : null, i, it.take ? 'take' : '', !camp)).join('');
    const chestNote = !chest.length ? 'Empty. An heirloom comes here when its owner\'s life ends.'
      : camp ? `Click an heirloom to take it down with ${alive() ? 'you' : 'the next hero'} (gold edge); the rest wait here, safe.` : `Locked until ${town() ? 'town' : 'camp'}: what is here cannot be reached mid-run.`;
    const chestHtml = `<h3 style="margin-top:12px">Chest · ${chest.length} ${chest.length === 1 ? 'heirloom' : 'heirlooms'} <span class="muted hint">· ${chestNote}</span></h3>
      ${chestCells ? `<div class="gear bag">${chestCells}</div>` : ''}${chest.length && !chestList.length ? '<div class="muted small">None shown: see the filter.</div>' : ''}`;
    if (!live) return `${heirRow}${tools}${chestHtml}`;
    const worn = B.items.slots.map((sl) => { const it = H.gear[sl]; return it
      ? cell(it, `worn:${sl}`, 'unequip', sl)
      : `<button class="empty" disabled><span class="sl">${B.items.slotNames[sl]}</span></button>`; }).join('');
    const bagList = shown(H.bag), hidden = H.bag.length - bagList.length;
    const bag = bagList.map(([it, i]) => cell(it, `bag:${i}`, 'equip', i)).join('') + (itemFilter === 'all' ? empty(R.bagMax() - H.bag.length) : '');
    return `${heirRow}${tools}<div class="itemcols"><div><h3>Worn</h3><div class="small" style="margin-bottom:6px">${armourText(R.kit(H))}</div><div class="gear worn">${worn}</div></div>
      <div><h3>Bag · ${H.bag.length} of ${R.bagMax()} <span class="muted hint">· click to wear, ${camp ? '' : 'right-click to drop, '}hover to compare${hidden ? ` · ${hidden} hidden by the filter` : ''}</span></h3><div class="gear bag">${bag}</div>${chestHtml}${devArts()}</div></div>`;
  }
  function questsPage() {
    const T1 = DG('trial'), q = [{ done: !!quests.conquer, name: `Conquer the ${T1.name}`, what: `Find the lost merchant on depth ${T1.bottom}, its bottom, and go through the portal he opens.`,
      reward: 'A town, where the merchant keeps shop; a second dungeon; and heirlooms: mark an item with ★ and it outlives its owner, waiting in the chest. One place to start; more for experience on the Items page.' }];
    // Every other open dungeon with a boss: conquered by killing it.
    for (const d of B.dungeons.order.filter((x) => x !== 'trial' && dungeonOpen(x) && DG(x).boss)) {
      const D = DG(d), bossT = B.monsters[D.boss.k], S = D.prize && B.schools[D.prize];
      for (const [dp, who] of Object.entries(D.captives || {})) if (who === 'smith') q.push({ done: rescued('smith'), name: 'Free the Blacksmith', what: `The ${D.name} hold him on depth ${dp}, forging their blades. Reach him.`,
        reward: `Five more heirloom places, bought with experience (${B.items.heirloom.smith.join(', ')}), and his forge in town: reforge the affixes of a rare, an epic or an Artifact, make a weapon or off-hand into another kind, and break epics into the ingots it takes.` });
      else if (who === 'alchemist') q.push({ done: rescued('alchemist'), name: 'Free the alchemist', what: `Held in a den on depth ${dp} of the ${D.name}, with its guards asleep all round. There is a door on either side.`,
        reward: `Potions in town that raise your fire, cold or storm resistance by ${Math.round(B.shop.wardFire.resist * 100)}% for as long as you stay on a floor.` });
      else if (who === 'master') q.push({ done: rescued('master'), name: 'Find the smith\'s old master', what: `Went down into the ${D.name} nineteen years ago to look at the ore. Somebody is still hammering on depth ${dp}.`,
        reward: `The last part of the smith's trade: change the signature of an epic at his forge, ${B.items.forge.sign} ingots a try.` });
      else if (who === 'miner') q.push({ done: rescued('miner'), name: 'Find the lost miner', what: `The smith knew a crew who never came up from the ${D.name}. One of them left a light on depth ${dp}.`,
        reward: `Bigger packs for every hero of your line: ${B.items.sack} more places in the bag.` });
      const he = bossT.they || 'he', El = D.bossDrop && D.bossDrop !== 'any' && B.schools[D.bossDrop].name.toLowerCase();
      q.push({ done: cleared(d), name: `Conquer the ${D.name}`, what: `${D.quest ? `${D.quest} ` : ''}Kill the ${bossT.name} on depth ${D.bottom}, its bottom. ${bossT.casts ? 'It fights with your own spells, in the order you would cast them: see what is coming, and don\'t be there; ' : bossT.throws ? `${he[0].toUpperCase() + he.slice(1)} hurls fire as far as ${bossT.throws} tiles, so running won't help: use walls; ` : bossT.mother ? 'She never moves and never has to: the ground round you goes bad, and what drops off her walks. Keep her in sight, or she heals; ' : bossT.dives ? `${he[0].toUpperCase() + he.slice(1)} spends half the fight under the floor, where nothing reaches ${he === 'it' ? 'it' : 'them'}, and comes up under you: strike while you can, and get off cracked ground; ` : bossT.opens ? `His room has four cells in it, and he opens them on you one after another. Open them yourself first, or be quick; ` : bossT.leap ? `${he[0].toUpperCase() + he.slice(1)} leaps to you from ${bossT.leap.range} tiles away and strikes as he lands, so distance won't help for long; ` : bossT.speed < 1 ? `${he[0].toUpperCase() + he.slice(1)} is slow enough to outrun, and hits very hard; ` : ''}${bossT.opens ? 'he notices late.' : bossT.mother ? 'fire burns the spores away.' : `${he} does not wait alone.`}`,
        reward: D.prize ? `${S ? S.book : 'A book'}: a taboo school, sold nowhere. The way out opens where he falls.` : D.frees === 'loremaster' ? 'The Loremaster, freed: books, and what your line was never told. The way out opens where he falls.'
          : D.bossDrop === 'any' ? `Every time ${he} falls, a piece against one of the three elements: resistance on a rare, or Pierce on an epic. The way out opens where ${he} falls.`
          : D.bossDrop ? `Every time ${he} falls, a piece against the ${El}: ${El} resistance on a rare, or ${El} Pierce on an epic. The way out opens where ${he} falls.` : d === 'lowerMines' ? `${B.items.heirloom.lower.length} more heirloom places, bought with experience (${B.items.heirloom.lower.join(', ')}), and ${B.items.deepSack} more places in every hero's bag. ${D.bossIngots} ingots every time ${he} falls. The way out opens where ${he} falls.` : d === 'mines' ? `${B.items.heirloom.mines.length} more heirloom places, bought with experience (${B.items.heirloom.mines.join(', ')}). ${D.bossIngots} ingots every time ${he} falls. The way out opens where ${he} falls.` : d === 'eastWing' ? `The key to the alchemist's cabinet: a potion for all three elements at once, sold in town once they are free. The way out opens where ${he} falls.` : `The way out opens where ${he} falls.` });
    }
    if (pack) {
      const T = B.monsters[pack.killer], P = pack;
      q.push({ done: false, name: `Reclaim ${P.owner}'s pack`, what: `It waits in the ${DG(P.dungeon).name} on depth ${P.depth}, marked on the map when you get there, guarded by ${T ? `${T.pack ? 'a pack of ' : 'a '}${T.name.toLowerCase()}${T.pack ? 's' : ''}` : 'what lives there'}: half again as hardy, worth twice the experience. Lost for good if ${life.name} dies first.`,
        reward: [P.item ? `<span style="color:${B.items.rarity[P.item.rarity].color}">${P.item.name}</span>` : '', P.gold ? `${P.gold} gold` : ''].filter(Boolean).join(' and ') });
    }
    return q.map((x) => `<div class="card quest${x.done ? ' done' : ''}"><b>${x.done ? '✓ ' : ''}${x.name}</b>${x.done ? ' <span class="muted small">done</span>' : ''}
      <div class="small">${x.what}</div><div class="small muted" style="margin-top:3px">Reward: ${x.reward}</div></div>`).join('');
  }
  // The Dungeons page (test 14, Tom): every dungeon open to the line, what
  // it is, how deep, and in town its entries: the top and every waystone
  // the line has touched.
  function dungeonsPage() {
    const cards = B.dungeons.order.filter(dungeonOpen).map((d) => {
      const D = DG(d), done = cleared(d), here = !camp && s.dungeon === d;
      const ents = entries(d).map((dp) => camp
        ? `<button data-do="enter" data-v="${d}:${dp}" class="${entry.d === d && entry.depth === dp ? 'on' : ''}">Enter at depth ${dp}${dp === D.top ? '' : ' (waystone)'}</button>`
        : `<span class="muted small">depth ${dp}</span>`).join(' ');
      const dev = camp && devEntry(d), boss = dev ? `<button data-do="enter" data-v="${d}:${dev}" class="${entry.d === d && entry.depth === dev ? 'on' : ''}" style="border-style:dashed" title="Developer only: not in the published game. A win or a death here counts.">Boss floor, depth ${dev} (dev)</button>` : '';
      const ways = D.waypoints.length ? D.waypoints.map((w) => (waypoints[d] || []).includes(w) ? `<span class="t-good">${w} ✓</span>` : `${w}`).join(', ') : 'none';
      return `<div class="card quest${done ? ' done' : ''}"><b>${done ? '✓ ' : ''}${D.name}</b> <span class="muted small">depths ${D.top}–${D.bottom} · ${D.theme}${here ? ' · you are here' : ''}</span>
        <div class="small">${D.blurb}</div>${done ? `<div class="small t-good">${D.done}</div>` : ''}
        <div class="small muted" style="margin-top:3px">Waystones on depth: ${ways}${D.merchant.length ? ` · merchant on depth ${D.merchant.join(', ')}` : ''}</div>
        <div class="tools">${camp ? '' : '<span class="muted small">Entries, from town:</span> '}${ents} ${boss}</div></div>`;
    }).join('');
    return `<div class="muted small" style="margin-bottom:8px">Depth makes every dungeon harder, and each new dungeon is harder than the last at the same depth. A waystone you touch stays an entry for your whole line.</div>${cards}${aheadList()}`;
  }
  // The dungeons still to be built (balance.js `ahead`): dim, no entries.
  const aheadList = () => !B.dungeons.order.some((d) => DG(d).after === 'warrens' && dungeonOpen(d)) ? '' : `<h3 style="margin:16px 0 4px">Still to come</h3>
    <div class="muted small" style="margin-bottom:8px">Not built yet. These arrive in later versions, and may change on the way.</div>${B.ahead.map((D) => `<div class="card quest ahead"><b>${D.name}</b> <span class="muted small">depths ${D.top}–${D.bottom} · ${D.after}</span>
        <div class="small">${D.blurb}</div></div>`).join('')}`;
  // The guide's page: the sections open to the line, one at a time.
  function guidePage() {
    const open = GUIDE.open(deeds()), book = guideAt === 'bestiary', x = book ? null : open.find((x) => x.k === guideAt) || open[0];
    const tabs = `<div class="tools">${[...open, { k: 'bestiary', title: 'Bestiary' }].map((o) => `<button data-do="guide" data-v="${o.k}" class="${o === x || (book && o.k === 'bestiary') ? 'on' : ''}">${o.title}</button>`).join('')}</div>`;
    if (book) return tabs + GUIDE.bestiary(beasts, B.dungeons.order.filter(dungeonOpen), beastAt);
    return `${tabs}
      <div class="guide"><h2>${x.title}</h2>${x.lead()}${GUIDE.first(x)}${x.more ? x.more() : ''}</div>
      ${open.length < GUIDE.SECTIONS.length ? '<div class="muted small" style="margin-top:14px">More pages open here as your line gets deeper.</div>' : ''}`;
  }
  // What's new: CHANGELOG.md, one version at a time, newest first. Fetched
  // when first looked at; past the browser's cache (no-cache asks the site
  // whether its copy is still good), so a new version's notes are there as
  // soon as it is. A page opened from a folder may not fetch: it says so.
  function newsPage() {
    if (seen !== B.version) { seen = B.version; save(); }
    if (news === null) {
      news = [];
      fetch('CHANGELOG.md', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then((t) => { news = GUIDE.notes(t); }).catch(() => { news = false; }).finally(() => draw());
    }
    if (!news) return '<div class="muted">The change notes did not load. They are in CHANGELOG.md, next to the game.</div>';
    if (!news.length) return '<div class="muted">Fetching the change notes…</div>';
    const x = news.find((n) => n.version === newsAt) || news[0];
    return `<div class="tools">${news.map((n) => `<button data-do="news" data-v="${n.version}" class="${n === x ? 'on' : ''}">${n.version}</button>`).join('')}</div>
      <div class="guide"><h2>Version ${x.version} <span class="muted small">${x.date}</span></h2>${x.html}</div>`;
  }
  function cardHtml() {
    const x = GUIDE.of(card);
    return `<h2 class="t-r-rare">${x.card}</h2><div class="guide">${x.lead()}${GUIDE.first(x)}</div>
      <div style="margin-top:12px"><button data-do="shutCard">Got it (Enter)</button> <button data-do="readCard">Read more in the guide</button> <span class="muted small" style="margin-left:8px">The Guide is a page on your character sheet.</span></div>`;
  }
  function saveHtml() {
    const I = incoming, close = '<button data-do="close">Close (Esc)</button>';
    if (I && !I.error) return `<h2>Load this save?</h2>
      <div style="margin:8px 0">From the file: <b>${I.name}, generation ${I.gen}</b>, ${I.where}, ${I.xp} exp banked.<br><span class="muted small">Exported${I.at ? ` ${I.at.toLocaleString()}` : ''} from version ${I.version}.</span></div>
      <div style="margin:8px 0 12px">It replaces what is here: <b>${life.name}, generation ${life.gen}</b>, ${bank.xp} exp banked. That cannot be undone unless you export it first.</div>
      <button data-do="replace" class="warn">Load it, replacing mine</button> <button data-do="export">Export mine first</button> <button data-do="cancel">Keep mine (Esc)</button>`;
    return `<h2>Save file</h2>
      <div style="margin:8px 0 12px">The game saves by itself, in this browser, for this address only. Export writes your save to a file: keep it as a backup, or import it where you play next, in another browser or from another address.</div>
      ${I ? `<div class="t-bad" style="margin:8px 0 12px">${I.error}</div>` : ''}
      <button data-do="export">Export to a file</button> <button data-do="import">Import from a file…</button> <span style="float:right">${close}</span>
      <div class="row" style="margin-top:14px"><span class="muted small">Descendant ${B.version}</span><button data-do="forget" class="muted small">Forget everything…</button></div>`;
  }
  function shrineHtml() {
    const row = (v, i, name, color, note) => `<button data-do="boon" data-v="${v}" style="display:block;width:100%;text-align:left;margin:6px 0;padding:8px 10px"><b style="color:${color}">${i}. ${name}</b><br><span class="muted">${note}</span></button>`;
    const offer = s.shrine.offer.map((k) => [k, B.shrine.boons[k]]), up = (t) => t[0].toUpperCase() + t.slice(1);
    return `<h2 style="color:#ffc8f4">A quiet shrine</h2><div style="margin:6px 0 10px">It will do one thing for you, once. A boon lasts for this floor and the next.</div>
      ${offer.map(([k, b], i) => row(k, i + 1, b.name, b.color, `${up(b.note)}.`)).join('')}${row('home', offer.length + 1, 'The way home', '#5ce0d0', 'To town, with everything you carry.')}
      <div style="margin-top:12px"><button data-do="cancel">Not yet (Esc)</button> <span class="muted small" style="margin-left:8px">It will wait while you are on this floor.</span></div>`;
  }
  function confirmHtml() {
    if (asking === 'dive') return `<h2>Go down as you are?</h2><ul style="margin:8px 0 12px;padding-left:18px">${unready().map((w) => `<li>${w}</li>`).join('')}</ul>
      <button data-do="confirm">Go down anyway (Enter)</button> <button data-do="cancel">Back to camp (Esc)</button>`;
    if (asking === 'retire') return `<h2>Retire ${life.name}?</h2><div style="margin:8px 0 12px">${life.name} hangs up the staff and the line goes on with an heir, inheriting ${Math.round(R.keepShare() * 100)}% of each spell's hits this life, as after a death. The run's gold, gear and potions are lost${R.heirlooms(s.hero).length ? '; heirlooms (★) go to the chest' : ''}. No pack is left behind.${pack ? ` ${pack.owner}'s pack is lost for good.` : ''}</div>
      <button data-do="confirm" class="warn">Retire ${life.name}</button> <button data-do="cancel">Keep going (Esc)</button>`;
    return `<h2>Forget everything?</h2><div style="margin:8px 0 12px">The whole line: every generation, every spell's mastery, attributes, banked experience, books, heirlooms and the chest. It cannot be undone.</div>
      <button data-do="confirm" class="warn">Forget everything</button> <button data-do="cancel">Keep it (Esc)</button>`;
  }

  function sheetHtml() {
    const open = canEdit(), left = budget() - R.placed(stats), price = R.statPrice(bank.bought);
    const does = {
      str: (v) => `+${Math.round(v * B.stats.per.str.meleeX * 100)}% weapon damage`,
      con: (v) => `+${v * B.stats.per.con.hp} health, +${per(v * B.stats.per.con.hpRegen)} regen`,
      int: (v) => `spells x${per(1 + v * B.stats.per.int.spellX)}`,
      wis: (v) => `+${v * B.stats.per.wis.mp} mana`,
      dex: (v) => `${Math.round(Math.min(B.stats.dodgeCap, R.curve('dodge', v * B.stats.per.dex.dodge)) * 100)}% dodge`,
    };
    // What an attribute does counts gear's points with the placed ones, and
    // the row says how many are gear's (Tom, 2026-12-25: "Int 8 (+80
    // gear)"). Counting the placed alone, a hero with 88 read "x1.64".
    const worn = R.kit(me()), lent = (k) => worn[k] || 0;
    const pre = (k, d) => { const v = stats[k] + d; return v < 0 ? '' : does[k](v + lent(k)); };
    const sb = (k, d, ok, label) => `<button data-do="stat" data-v="${k}" data-d="${d}" data-pre="${pre(k, d)}" ${ok ? '' : 'aria-disabled="true"'} class="pm${ok ? '' : ' off'}">${label}</button>`;
    const attrs = B.stats.order.map((k) => `<div class="row"><span class="lbl">${B.stats.names[k]}</span>
      <span>${sb(k, -1, open && stats[k] > 0, '−')}<b class="num">${stats[k]}</b>${sb(k, 1, left > 0, '+')}<span class="lent">${lent(k) ? `(+${lent(k)} gear)` : ''}</span></span>
      <span class="muted" style="text-align:right" data-pv>${does[k](stats[k] + lent(k))}</span></div>`).join('');
    const SC = B.schools, owned = SC.order.filter((c) => R.schoolSpells(c).some((k) => known.includes(k)));
    const schoolRows = SC.order.map((c) => {
      const S = SC[c], inUse = schools.includes(c), has = owned.includes(c), all = R.schoolSpells(c), nK = all.filter((k) => known.includes(k)).length;
      const btn = inUse ? `<button data-do="school" data-v="${c}" data-d="0" ${open ? '' : 'disabled'}>Set aside</button>`
        : has ? `<button data-do="school" data-v="${c}" data-d="1" ${schools.length < SC.max ? '' : 'disabled'}>Take up</button>` : '';
      return `<div class="row" style="${has ? '' : 'opacity:.45'}"><span><b style="color:${S.color}">${S.name}</b> <span class="muted">${has ? `${nK} of ${all.length} known${inUse ? ' · in use' : ''}` : S.price ? `${S.book} at the merchant` : `${S.book}: ${S.from}`}</span></span>${btn}</div>`;
    }).join('');
    const f = fell, place = town() ? 'Town' : 'Camp', free = 'Everything moves freely here: attributes, schools and spell points.';
    const head = camp && alive()
      ? `<h2>Town · ${life.name}, generation ${life.gen}</h2><div class="muted">Between dives, rested. New points go in; taking any back, or setting a school aside, waits for a new generation. Choose where to go on the Dungeons page.</div>`
      : camp
        ? (s.over === 'dead' && f ? `<h2>${place} · ${life.name}, generation ${life.gen}</h2><div class="muted">${f.name} fell on depth ${f.depth} after ${f.kills} kills. ${free}</div>`
          : s.over === 'retired' && f ? `<h2>${place} · ${life.name}, generation ${life.gen}</h2><div class="muted">${f.name} retired on depth ${f.depth} after ${f.kills} kills. ${free}</div>`
            : `<h2>${place} · ${life.name}, generation ${life.gen}</h2><div class="muted">Before the dive. ${free}</div>`)
        : `<h2>${life.name}, generation ${life.gen} · ${DG(s.dungeon).name}, depth ${s.depth}</h2><div class="muted">Mid-run: new points go in; taking any back, or setting a school aside, waits for a new generation.</div>`;
    const lastFew = line.slice(-3).reverse().map((x) => `${x.name} (gen ${x.gen}), ${x.retired ? 'retired' : 'fell'} on depth ${x.depth || x.deepest}`).join(' · ');
    // The way out sits top right in a header that stays put while the sheet
    // scrolls (Tom: Go down was below the fold). Retire sits there too, on
    // the Stats page only, set apart from Close and confirmed (the menu
    // pass: at the foot, nobody saw it).
    const ent = canEnter(entry.d, entry.depth) ? entry : { d: 'trial', depth: 1 };
    const out = camp ? `<button data-do="goDown" class="go" title="${DG(ent.d).name}, depth ${ent.depth}. Other entries: the Dungeons page.">Go down (Enter)${town() ? `: ${DG(ent.d).name}, ${ent.depth}` : ''}</button>` : `<button data-do="close">Close (Esc)</button>`;
    if (!pages().includes(page)) page = 'stats';
    const ret = (!camp || alive()) && page === 'stats' ? `<button data-do="retire" class="warn" title="End this character now: an heir starts ${town() ? 'in town' : 'at camp'}, free to respec, inheriting ${Math.round(R.keepShare() * 100)}% of the hits; gold, gear and potions are lost, heirlooms go to the chest.">Retire…</button>` : '';
    // The menu (Tom: Final Fantasy style, one page at a time, so nothing
    // fights for room). A page joins the menu once it has something on it.
    const spellPts = castable().some((k) => R.freePoints(mastery, k) > 0);
    const NAMES = { stats: 'Stats', spells: 'Spells', items: 'Items', quests: 'Quests', dungeons: 'Dungeons', merchant: 'Merchant', forge: 'Forge', guide: 'Guide', news: 'What\'s new' };
    const badge = { stats: left > 0 ? left : '', spells: spellPts ? '•' : '', items: '', quests: pack ? '!' : '', dungeons: '', merchant: '', forge: '', guide: '', news: seen === B.version ? '' : '•' };
    const menu = pages().map((p, i) => `<button data-do="page" data-v="${p}" class="${p === page ? 'on' : ''}"><span class="k">${i + 1}</span>${NAMES[p]}${badge[p] !== '' ? ` <b class="t-good">${badge[p]}</b>` : ''}</button>`).join('');
    // The purse, in the banner: the sheet covers the top bar, so gold and
    // experience were out of sight exactly where they are spent (the
    // merchant, the forge, bought points, the Loremaster). It was under the
    // menu first; with nine pages in town that pushed the menu's foot off
    // the sheet, and it had to scroll (Tom, 2026-12-22).
    const purse = `<div class="purse"><div style="color:#ffd84a" title="${life.name}'s gold">${s.hero.gold} gold</div>
      <div style="color:#9ad0ff" title="Banked experience: the line's, spent on attributes, heirloom places and the Loremaster's teaching">${bank.xp} exp</div>
      ${rescued('smith') || ingots ? `<div style="color:#d0d4dc" title="Ingots: the line's, kept by the smith for reforging">${ingots} ${ingots === 1 ? 'ingot' : 'ingots'}</div>` : ''}</div>`;
    const saveBox = `<div style="padding:4px 10px"><button data-do="saveFile" style="font-size:12px;padding:3px 8px" title="Export your save to a file, or import one">Save file…</button><div class="muted small" style="margin-top:4px">version ${B.version}</div></div>`;
    const body = page === 'spells'
      ? `<h3>Schools · ${schools.length} of ${SC.max} in use</h3>${schoolRows}
         <h3 style="margin-top:14px">Spells</h3><div class="spellgrid">${castable().map(spellCard).join('') || '<div class="muted">No school in use.</div>'}</div>`
      : page === 'items' ? itemsPage()
        : page === 'quests' ? questsPage()
        : page === 'dungeons' ? dungeonsPage()
        : page === 'guide' ? guidePage()
        : page === 'news' ? newsPage()
        : page === 'forge' ? (forgeOpen() ? forgeHtml() : `<div class="muted">The smith works for a hero who has been down: come back with ${life.name} after a dive.${ingots ? ` Your line's ${ingots === 1 ? 'ingot is' : `${ingots} ingots are`} safe with him.` : ''}</div>`)
        : page === 'merchant' ? (shopOpen() ? shopHtml() : `<div class="muted">The merchant trades with a hero who has been down: ${life.name} has nothing to sell and no gold yet. Come back after a dive.</div>`)
          : `<h3>Attributes · ${R.placed(stats)} of ${budget()} placed${left ? ` · <span class="t-good">${left} to place</span>` : ''}</h3><div class="attrs">${attrs}</div>
         <div class="row attrs" style="margin-top:6px"><span>Banked experience <b>${bank.xp}</b></span><button data-do="buyPoint" ${bank.xp >= price ? '' : 'disabled'}>Buy a point: ${price}</button></div>
         ${rescued('loremaster') ? `<h3 style="margin-top:14px;color:#c8a8ff">The Loremaster's teaching <span class="muted small">· the line's, for banked experience</span></h3>
         ${B.lineUps.order.map((k) => { const U = B.lineUps[k], lv = R.upLv(k), p = R.upPrice(k);
           return `<div class="row attrs"><span><b>${U.name}</b> ${lv} of ${B.lineUps.prices.length} <span class="muted small">· ${upSays(k)}</span></span>${p === null ? '<span class="muted small">learned</span>' : `<button data-do="buyUp" data-v="${k}" ${bank.xp >= p ? '' : 'disabled'}>${p} experience</button>`}</div>`; }).join('')}` : ''}
         <h3 style="margin-top:14px">Defence</h3><div class="small">${armourText(R.kit(me()))}</div>
         <h3 style="margin-top:14px">Totals <span class="muted small">· attributes and gear together</span></h3><div class="totals">${totalsHtml()}</div>`;
    return `<div class="sheethead"><div>${head}${line.length ? `<div class="muted small">The line: ${lastFew}${line.length > 3 ? ` and ${line.length - 3} more` : ''}</div>` : ''}</div><div class="outs">${purse}${ret}${out}</div></div>
      <div class="sheetbody"><nav class="menu">${menu}${saveBox}</nav><div class="page">${body}</div></div>`;
  }

  // The forge page: reforge anything rare or epic, worn, carried or in the
  // chest; salvage an epic from the bag. Heirlooms are never salvaged.
  function forgeHtml() {
    const H = s.hero, col = (it) => B.items.rarity[it.rarity].color, ing = (n) => `${n} ingot${n === 1 ? '' : 's'}`;
    const all = [...Object.entries(H.gear).filter(([, it]) => it).map(([k, it]) => [`worn:${k}`, it, 'worn']),
      ...H.bag.map((it, i) => [`bag:${i}`, it, 'bag']), ...chest.map((it, i) => [`chest:${i}`, it, 'chest'])];
    const salv = H.bag.map((it, i) => [it, i]).filter(([it]) => R.salvageOf(it) && !it.heir).map(([it, i]) =>
      `<div class="row"><span data-item="bag:${i}" class="shopitem" style="color:${col(it)}">${it.name}</span><span class="muted small">depth ${it.depth}</span>
        <button data-do="salvage" data-v="${i}" data-item="bag:${i}">Salvage: ${ing(R.salvageOf(it))}</button></div>`).join('');
    const S = B.items.forge.salvage, rc = B.items.forge.reforge;
    // Reforge rows: a pending try's offers first, then every rare and epic
    // with a button on each affix.
    // Each piece also lists what its slot can roll, the ones it lacks being
    // what a try's other offers come from, and marks (⚠) an affix the slot
    // no longer rolls (found before the slot rules of 2026-12-16): reforged
    // away, it never comes back (Tom, 2026-12-17).
    const forgeRows = all.filter(([, it]) => R.reforgeable(it)).map(([ref, it, where]) => {
      const head = `<div class="row"><span data-item="${ref}" class="shopitem" style="color:${col(it)}">${it.heir ? '★ ' : ''}${it.name}</span><span class="muted small">${where} · depth ${it.depth}</span></div>`;
      const can = R.slotAffixes(it), slot = SLOTWORD[it.slot] || it.slot, gone = (a) => !can.includes(a);
      const lacks = can.filter((a) => !it.affixes.some((x) => x.a === a)).map(affixName);
      const lost = (a) => `⚠ A ${slot} no longer rolls ${affixName(a)}: reforged into anything else, it cannot come back.`;
      if (it.reforge && it.reforge.a === 'sig') return head + `<div class="small" style="margin:2px 0 6px 12px">In place of <b>${sigLine(it.sig)}</b>:<br>`
        + it.reforge.offers.map((o, n) => `<button data-do="retake" data-v="${ref}|${n}">${sigLine(o)}</button>`).join(' ') + ` <button data-do="retake" data-v="${ref}|-1">Keep ${sigLine(it.sig)}</button></div>`;
      if (it.reforge) {
        const p = it.reforge, old = it.affixes.find((x) => x.a === p.a);
        return head + `<div class="small" style="margin:2px 0 6px 12px">In place of <b>${affixLine(old.a, old.v)}</b>:<br>`
          + p.offers.map((o, n) => `<button data-do="retake" data-v="${ref}|${n}">${affixLine(o.a, o.v)}${n === 0 ? ' (rerolled)' : ''}</button>`).join(' ')
          + ` <button data-do="retake" data-v="${ref}|-1">Keep ${affixLine(old.a, old.v)}</button>`
          + (gone(old.a) ? `<div style="color:#ffb060;margin-top:3px">${lost(old.a)} Only "rerolled" or "Keep" holds on to it.</div>` : '') + '</div>';
      }
      const tip = `A try offers this rerolled, and ${B.items.forge.offers} of: ${lacks.join(', ')}.`;
      return head + `<div class="small" style="margin:2px 0 6px 12px">` + it.affixes.map((x) => {
        const ok = R.canReforge(it, x.a), mark = gone(x.a) ? '⚠ ' : '';
        return ok ? `<button data-do="reforge" data-v="${ref}|${x.a}" title="${tip}${gone(x.a) ? ' ' + lost(x.a) : ''}" ${ingots >= rc ? '' : 'disabled'}>${mark}${affixLine(x.a, x.v)}</button>`
          : `<span class="muted" style="margin-right:8px">${mark}${affixLine(x.a, x.v)}</span>`;
      }).join(' ')
        + (rescued('master') && R.canSign(it) ? ` <button data-do="sign" data-v="${ref}" class="t-r-epic" title="The signature: a try offers ${B.items.forge.offers} others, of any kind and school. Take one, or keep this." ${ingots >= B.items.forge.sign ? '' : 'disabled'}>${sigLine(it.sig)} · ${ing(B.items.forge.sign)}</button>` : '')
        + `<div class="muted" style="margin-top:3px">A ${slot} can roll: ${can.map((a) => it.affixes.some((x) => x.a === a) ? `<b>${affixName(a)}</b>` : affixName(a)).join(', ')}. Bold: on it now; the rest are what a try can offer.</div>`
        + it.affixes.filter((x) => gone(x.a)).map((x) => `<div style="color:#ffb060">${lost(x.a)}</div>`).join('')
        + '</div>';
    }).join('');
    // Reshape rows: each other kind its slot has, by what it would do on
    // this piece (its depth decides). Armour is the tower shield's gift and
    // the buckler's own, so the line is every number the base itself has.
    const rs = B.items.forge.reshape, does = (it, base) => { const m = R.itemMods({ ...it, base, affixes: [], sig: null, glow: 0, art: null }); return MOD.filter(([k]) => m[k] && k !== 'melee').map(([k, f]) => f(m[k])).join(', '); };
    const shapeRows = all.filter(([, it]) => R.shapesOf(it).length).map(([ref, it, where]) =>
      `<div class="row"><span data-item="${ref}" class="shopitem" style="color:${col(it)}">${it.heir ? '★ ' : ''}${it.name}</span><span class="muted small">${B.items.bases[it.base].name.toLowerCase()} · ${where} · depth ${it.depth}</span></div>
       <div class="small" style="margin:2px 0 6px 12px">${it.reforge ? '<span class="muted">Settle its reforge first.</span>' : R.shapesOf(it).map((k) => `<button data-do="reshape" data-v="${ref}|${k}" ${ingots >= rs ? '' : 'disabled'}><b>${B.items.bases[k].name}</b>: ${does(it, k)}</button>`).join(' ')}</div>`).join('');
    return `<h3 style="color:#ffb060">The smith's forge</h3>
      <div class="muted">"Bring me something close to right and I'll make it right." Ingots <b>${ingots}</b> (the smith keeps them for your line).</div>
      <h3 style="color:#ffb060;margin-top:10px">Reforge · ${ing(B.items.forge.reforge)} a try</h3>
      <div class="muted small">Rares, epics and Artifacts. Click an affix to try it: you are offered it rerolled and ${B.items.forge.offers} others the piece lacks; take one or keep what was there. Any affix, as often as you have the ingots. It rolls at the depth the piece was found. ${rescued('master') ? `An epic's signature too, in violet: ${ing(B.items.forge.sign)} a try, for ${B.items.forge.offers} others of any kind and school. Never an Artifact's own gift` : 'Never an epic\'s signature, an Artifact\'s own gift'}, or an Ancient piece's great bonus.</div>
      ${forgeRows || '<div class="muted">No rare, epic or Artifact worn, carried or in the chest.</div>'}
      <h3 style="color:#ffb060;margin-top:10px">Reshape · ${ing(rs)}</h3>
      <div class="muted small">Rare, epic and Artifact weapons and off-hands. The smith makes one into another kind, and everything else on it stays: its affixes, an epic's signature, an Artifact's gift, the depth it was found. A named Artifact keeps to the kinds it is found as.</div>
      ${shapeRows || '<div class="muted">No rare, epic or Artifact weapon or off-hand worn, carried or in the chest.</div>'}
      <h3 style="color:#ffb060;margin-top:10px">Salvage · an epic or an Artifact, ${ing(S.epic)}</h3>
      ${salv || '<div class="muted">No epic or Artifact in your bag (heirlooms are never salvaged: take the ★ off first).</div>'}`;
  }
  function shopHtml() {
    const H = s.hero;
    let ware;
    // Gear sold is plain, depth 1: hover it to compare (data-item shop:).
    const sells = H.bag.map((it, i) => `<div class="row"><span data-item="bag:${i}" class="shopitem" style="color:${B.items.rarity[it.rarity].color}">${it.name}</span>
      <button data-do="sell" data-v="${i}" data-item="bag:${i}">Sell: ${R.sellPrice(it, H)}</button></div>`).join('');
    return `<h3 style="color:#7ce0a0">The merchant's wares</h3>
      ${Object.entries(B.shop).filter(([, it]) => it.sold !== false && !it.by && (!it.from || it.from <= deepest())).map(ware = ([key, it]) => {
        const p = R.priceOf(key, H), gear = it.kind === 'gear', b = gear && B.items.bases[key];
        const what = !gear ? `${it.note} (you have ${H.pack[key] || 0})`
          : `armour ${b.armour} (${cutPct(b.armour)}% alone on depth ${fightDepth()})${b.flat ? `, ${b.flat} off every hit` : ''}${b.spellCost ? `, spells +${b.spellCost} mana` : ''}${b.noDodge ? ', no dodge' : ''}; ${B.items.slotNames[b.slot].toLowerCase()}`;
        return `<div class="row"><span ${gear ? `data-item="shop:${key}" class="shopitem"` : ''}><b>${R.shopName(key)}</b><br><span class="muted">${what}</span></span>
          <button data-do="buy" data-v="${key}" ${gear ? `data-item="shop:${key}"` : ''} ${H.gold >= p ? '' : 'disabled'}>${p} gold</button></div>`;
      }).join('')}
      ${camp && rescued('alchemist') ? `<h3 style="color:#a0f0b8;margin-top:10px">The alchemist's bottles</h3>
      ${Object.entries(B.shop).filter(([, it]) => it.by === 'alchemist' && (!it.after || cleared(it.after))).map(ware).join('')}
      <div class="muted small">"Drink it before you need it, not after. It lasts until you leave the floor."</div>` : ''}
      <h3 style="color:#7ce0a0;margin-top:10px">He buys · ${B.items.sell * 100}% of worth</h3>
      ${sells || '<div class="muted">Your bag is empty.</div>'}
      <h3 style="color:#7ce0a0;margin-top:10px">Spell books</h3>
      ${B.schools.order.filter((c) => B.schools[c].price).map((c) => {
        const S = B.schools[c], done = bookDone(c), p = bookPrice(c);
        const teaches = S.spells.map((k) => known.includes(k) ? `<s>${B.spells[k].name}</s>` : B.spells[k].name).join(', ');
        return `<div class="row"><span><b style="color:${S.color}">${S.book}</b><br><span class="muted">${teaches}</span></span>
          <button data-do="book" data-v="${c}" ${!done && H.gold >= p ? '' : 'disabled'}>${done ? 'known' : `${p} gold`}</button></div>`;
      }).join('')}
      ${loreOpen() ? `<h3 style="color:#c8a8ff;margin-top:10px">The Loremaster's books</h3>
      ${(loreHas(3) ? [3, 2] : [2]).map((tier) => `${tier === 3 ? '<div class="muted small">"The deep books. Somebody copied these down by watching the Maelstrom from a long way off. I only had to finish the sentences."</div>' : ''}${B.schools.order.filter((c) => bookOf(c, tier)).map((c) => {
        const S = B.schools[c], bk = bookOf(c, tier), done = bookDone(c, tier), p = bookPrice(c, tier);
        const teaches = bk.spells.map((k) => known.includes(k) ? `<s>${B.spells[k].name}</s>` : B.spells[k].name).join(', ');
        return `<div class="row"><span><b style="color:${S.color}">${bk.book}</b><br><span class="muted">${teaches}</span></span>
          <button data-do="book" data-v="${c}:${tier}" ${!done && H.gold >= p ? '' : 'disabled'}>${done ? 'known' : `${p} gold`}</button></div>`;
      }).join('')}`).join('')}
      <div class="muted small">"A second book for each school. I have written them all out again from memory."</div>
      ${B.schools.tier2Test ? `<div class="small" style="color:#ffb070">Testing price: ${B.schools.tier2Test} gold, not ${B.schools.tier2Price} (balance.js schools.tier2Test).</div>` : ''}` : ''}
      <div class="muted" style="margin-top:6px">You have ${H.gold} gold. Bought gear goes on at once; what it replaces goes to your bag. A book is learned for good: your heirs keep it.${camp ? '' : ' Walk away (or Esc) to stop trading.'}</div>`;
  }

  function pickHtml() {
    const [b, i] = pickSlot, here = bars[b][i];
    return `<h2>Slot ${b ? '⇧' : ''}${(i + 1) % 10}</h2><div class="muted">Choose what goes in it. A spell may sit in more than one slot.</div>
      <div class="picks">${castable().filter((k) => B.spells[k].kind !== 'passive').map((k) => `<button data-do="put" data-v="${k}" style="border-color:${B.spells[k].color}${k === here ? '' : '55'}"><b style="color:${B.spells[k].color}">${B.spells[k].name}</b><br><span class="muted small">${B.schools[B.spells[k].school].name}</span></button>`).join('')}
      <button data-do="put" data-v="">Empty</button></div><div style="margin-top:10px"><button data-do="close">Cancel (Esc)</button></div>`;
  }

  // A saved run picks up where it stood; without one, the camp. A run that
  // fails to load (a save from before a change to the level's shape) is
  // dropped rather than left to break the page: the camp, and a new dive.
  (function resume() {
    try {
      const run = (JSON.parse(localStorage.getItem(KEY)) || {}).run;
      if (run) {
        s = R.unpackRun(run.s, mastery);
        log = run.log || []; banked = run.banked || 0;
        if (run.cur) cur = run.cur;
        // Only a hero who has set out saves a run, so any loaded run has
        // (saves from before run.out existed included).
        s.run.out = true;
        camp = !!run.town; arm();
        if (camp) page = 'dungeons';
        say([{ t: 'muted', msg: camp ? `${life.name} is in town, between dives.` : `${life.name} picks up where they left off: ${DG(s.dungeon).name}, depth ${s.depth}.` }]);
        return;
      }
    } catch (e) { console.warn('saved run not loaded:', e); }
    newRun();
  })();
  // An older save knows the monsters of the dungeons it has conquered.
  if (!beasts) beasts = Object.fromEntries(B.dungeons.order.filter(cleared).flatMap((d) => Object.keys(GUIDE.roster(d))).map((k) => [k, { n: 0, old: 1 }]));
  if (!cards) cards = Object.fromEntries(GUIDE.open(deeds()).filter((x) => x.card).map((x) => [x.k, 1]));
  // The page updates by itself, so say when it has. Until the notes are
  // looked at, but never twice in the log a reload brings back.
  if (seen !== B.version) {
    const msg = `The game has been updated to version ${B.version}: What's new, on your character sheet, says what changed.`;
    if (!log.some((e) => e.msg === msg)) say([{ t: 'tip', msg }]);
  }
  if (broken) say([{ t: 'bad', msg: `Your save did not load (${broken.message}). Saving is OFF so it is not overwritten: nothing you do now is kept. Report this before playing on.` }]);
  addEventListener('pagehide', () => save());
  draw();
  fitPage();
  window.__sw = { get s() { return s; }, get known() { return known; }, get schools() { return schools; }, get cur() { return cur; },
    get camp() { return camp; }, get bars() { return bars; }, get chest() { return chest; }, get quests() { return quests; }, get pack() { return pack; },
    get page() { return page; }, get bank() { return bank; }, get ingots() { return ingots; }, get beasts() { return beasts; }, toTown, castable, buyBook, setSchool, goDown, retire, mastery, R, act, newRun, draw, panels };
})();
