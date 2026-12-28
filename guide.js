// The guide's words (Tom, 2026-12-22: a player asked for one). The Guide page
// on the sheet shows every section open to the line; a section with `card`
// also shows its `lead` once, in a dialog, the moment it opens.
//
// Two rules keep it true:
// - A thing is explained here once. The dialog and the page show the same
//   `lead`, so they cannot disagree.
// - A number that balance.js holds is read from it, never typed. The help
//   text this replaced said "one in fifty" of epics for two days after they
//   went to one in ten, and five heirloom places after the smith made it ten.
//
// Pure, like rules.js: it runs in Node (tests/tguide.js) and touches no page.
// `q` is what the line has done: { conquer, shadow, smith, lore }.
(function (root) {
  const B = typeof module !== 'undefined' ? require('./balance.js') : root.BAL;
  // What each kind of weapon and off-hand is for, in a line. The numbers are
  // on the item: they grow with the depth it was found on.
  const KINDS = {
    staff: 'Gives back a little mana each time you walk into something and hit it',
    wand: 'Spells that strike one foe hit harder: ones like Bolt and Fireball, not ones with a blast, a cone or a chain',
    dagger: 'Weapon hits land harder on what hasn\'t noticed you. Never a boss',
    maul: 'Every weapon hit lands harder, skills included',
    buckler: 'A little armour, and a few points off every hit: best against many small ones',
    tower: 'Far more armour: best against big hits',
    mirror: 'Every so many arrows and bolts, one goes back to whoever sent it. The top right says when',
    orb: 'More mana to start a fight with',
    book: 'Every spell and skill costs less: better than an orb in a long fight',
    parry: 'Dodge a melee blow, and your next weapon hit lands harder',
    lantern: 'You see further, and everything in your light takes more damage',
  };
  const I = B.items, F = I.forge, H = I.heirloom, S = B.schools, W = B.shop;
  const kind = (k) => [`<b>${I.bases[k].name}</b>`, KINDS[k]];
  const pct = (x) => `${Math.round(x * 100)}%`, num = (n) => n.toLocaleString('en-US');
  const col = (c, t) => `<b style="color:${c}">${t}</b>`, kb = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join(' ');
  const ul = (...li) => `<ul>${li.filter(Boolean).map((x) => `<li>${x}</li>`).join('')}</ul>`;
  const table = (rows) => `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
  const names = (ks) => ks.map((k) => B.spells[k].name).join(', ');
  const school = (c) => col(S[c].color, S[c].name);
  const rar = (k, t) => col(I.rarity[k].color, t);
  const share = (k) => pct(I.rarity[k].at1);
  const plain = () => pct(1 - I.artifacts.chance - ['magic', 'rare', 'epic'].reduce((t, k) => t + I.rarity[k].at1, 0));
  const share1 = () => `About 1 in ${Math.round(1 / I.artifacts.chance)}`;
  const span = ([a, b]) => a === b ? `${a}` : `${a} or ${b}`;
  const bookPrices = () => { const p = S.order.map((c) => S[c].price).filter(Boolean), lo = Math.min(...p), hi = Math.max(...p); return lo === hi ? `${lo}` : `${lo}–${hi}`; };
  const smithAt = () => Object.entries(B.dungeons.warrens.captives).find(([, who]) => who === 'smith')[0];

  const SECTIONS = [
    {
      k: 'moving', title: 'Moving and fighting', open: () => true,
      lead: () => ul(
        'Nothing moves until you do. Take all the time you like over a turn.',
        `The nearest monster you can see is your target (the blue square). A number key casts at it.`,
        `Monsters that are asleep show a "z" and a yellow circle: how close you can get before they wake. One that wakes also wakes the sleepers near it.`,
        `Mana comes back in about ${Math.round(1 / B.hero.mpRest)} steps once no awake monster can see you, and not while one can, unless your gear gives some. Out of mana? Break the line of sight, or hit with your staff, which costs nothing.`,
        `Health comes back slowly. ${kb('X')} rests until you are healed or something turns up. Your @ goes red below a quarter.`),
      more: () => `<h3>Keys</h3>${table([
        [kb('W', 'A', 'S', 'D'), 'Move (arrows and the numpad work too). Walk into a monster to hit it with your staff'],
        [kb('Q', 'E', 'Z', 'C'), 'Move diagonally'],
        [`${kb('Shift')} + a direction`, 'Run, until something interesting happens. Not while a monster is after you'],
        [`${kb('1')} to ${kb('0')}`, `Cast the spell in that slot. With ${kb('Shift')}, the second bar`],
        [kb('Tab'), 'Target the next monster'],
        [kb('F'), 'Cast the last spell again. A click on the map casts it there'],
        [kb('Space'), 'Wait one turn'],
        [kb('X'), 'Rest'],
        [kb('Enter'), 'Use what you stand on: stairs, a portal, a waystone, a shrine'],
        [kb(...['heal', 'mana', 'map'].map((k) => W[k].key.toUpperCase())), 'Drink a healing potion, drink a mana potion, read a scroll of mapping'],
        [kb('I'), 'Your character sheet. The number keys turn its pages'],
        [kb('Esc'), 'Close what is open, or open this guide'],
      ])}`,
    },
    {
      k: 'spells', title: 'Spells and schools', open: () => true,
      lead: () => ul(
        `You start with ${names(S.start)}. The merchant (${col('#7ce0a0', 'M')}, on depth ${B.dungeons.trial.merchant.join(' and ')} of the ${B.dungeons.trial.name}) sells a book for each school, ${bookPrices()} gold. <b>A book is learned for good</b>: every heir after you knows it.`,
        `You can use ${S.max} schools at a time. You can change them before a new hero's first step, and not again in that hero's life.`,
        `Spells get better with use. Every cast that hits counts, and at ${B.mastery.step} hits the spell earns its first point; each point after takes longer. The slot glows when one is waiting: hover it and press a +.`,
        `A spell holds ${B.mastery.pool} points at most, too few for everything, so choose what it is for. A new hero can move them all again.`),
      more: () => `<h3>The schools</h3>${table([
        [school('arcane'), `${names(S.arcane.spells)}. Straight damage to one target, and seeing monsters through walls`],
        [school('fire'), `${names(S.fire.spells)}. Hits groups and leaves them burning`],
        [school('cold'), `${names(S.cold.spells)}. Slows monsters, blocks their way, and a shield for you`],
        [school('storm'), `${names(S.storm.spells)}. Stuns, jumps from monster to monster, and moves you out of trouble`],
      ])}<h3>Good to know</h3>${ul(
        'Right-click a slot to choose what goes in it. Hover it to read the spell.',
        'Rings on a monster: ice-blue is chilled (half speed), rose is crippled, orange is burning, yellow is kindled.',
        `Spells ruin loot on the ground where they land: ${col('#ff8a4a', 'fire burns scrolls')} and ${col('#8fa8ff', 'arcane shatters potions')}.`)}`,
    },
    {
      k: 'gear', title: 'Gear', open: () => true,
      lead: () => ul(
        `Walk over an item to pick it up. ${kb('I')} then ${kb('3')} opens your items: click one to wear it, and hover it first to compare it with what you have on.`,
        '<b>Depth matters more than colour.</b> The deeper an item was found, the stronger its numbers, so a good find from early on is soon beaten by a plainer one from further down.',
        'Not sure what to look for? Constitution keeps you alive, and Intelligence makes every spell hit harder. Your own school\'s bonus beats Intelligence, but only for that school.'),
      more: () => `<h3>Colours</h3>${table([
        ['Plain', `${plain()} of finds. No bonuses`],
        [rar('magic', 'Magic'), `${share('magic')}. ${span(I.rarity.magic.affixes)} bonuses`],
        [rar('rare', 'Rare'), `${share('rare')}. ${span(I.rarity.rare.affixes)} bonuses`],
        [rar('epic', 'Epic'), `${share('epic')}. ${span(I.rarity.epic.affixes)} strong bonuses, and a gift to one school that nothing else has`],
        [rar('artifact', 'Artifact'), `${share1()} from depth ${I.artifacts.full} on, fewer before. Each does something no other piece does`],
      ])}<h3>Weapons</h3><p>All hit equally hard. Each is better at one thing, and more so the deeper it was found.</p>${table(['staff', 'wand', 'dagger', 'maul'].map(kind))}
      <h3>Off-hands</h3>${table(['buckler', 'tower', 'mirror', 'orb', 'book', 'parry', 'lantern'].map(kind))}
      <h3>Artifacts</h3>${ul(
        'Most have a name, bonuses that belong together, and one gift of their own. The bonuses are stronger the deeper you find it; the gift is the same at any depth.',
        'An <b>Ancient</b> piece has no gift. One of its bonuses is far bigger than it should be.',
        'The deeper you are, the more kinds there are to find. Lost or sold one? It can turn up again.',
        `<b>Every boss has one of their own</b>, and about 1 kill in ${Math.round(1 / I.artifacts.kill)} leaves one. It is usually theirs; the later bosses sometimes leave an earlier one's.`)}
      <h3>Good to know</h3>${ul(
        'Armour cuts a share off every hit, and fades as you go deeper: keep replacing it.',
        `${I.bases.chain.name} and ${I.bases.plate.name.toLowerCase()} protect best but add ${I.bases.plate.spellCost} mana to every spell. In ${I.bases.plate.name.toLowerCase()} you cannot dodge.`,
        `Your bag holds ${I.bag} items until somebody makes your line a bigger one. Right-click an item in it to drop it. The merchant buys what you don't want.`,
        'The Pick up buttons on the Items page choose which colours you walk past.')}`,
    },
    {
      k: 'heirs', title: 'Death and heirs', open: () => true,
      lead: () => ul(
        'You will die, and that is how the game goes on: an heir takes up the staff.',
        `<b>The heir keeps</b> your attributes, banked experience, every book learned, and ${pct(B.generations.keep)} of the practice you put into each spell.`,
        '<b>Lost:</b> gold, gear and potions.',
        `<b>Your pack</b> (${col('#ff9a4a', '&amp;')}) stays where you fell, with your best rare, epic or Artifact and ${I.pack.gold === 0.5 ? 'half' : pct(I.pack.gold)} your gold, guarded by whatever killed you. Your heir can win it back, but if they die first it is gone.`,
        `<b>Experience is never lost.</b> Spend it on the Stats page: every attribute point you buy is there for all your heirs.`),
      more: () => `<h3>Good to know</h3>${ul(
        'Before a new hero\'s first step you can move everything: attributes, schools and spell points. After it, new points still go in but nothing comes back out.',
        `<b>Retire…</b> on the Stats page ends a hero by choice, to change schools or points. It costs what a death costs, and leaves no pack.`)}`,
    },
    {
      k: 'town', title: 'The town', open: (q) => q.conquer, card: 'There is a town now',
      lead: () => ul(
        'The merchant you freed keeps shop here: the <b>Merchant</b> page. Between dives you are rested, and you keep your gold and gear.',
        `The <b>Dungeons</b> page is where you choose where to go. The ${B.dungeons.abyss.name} is open, from depth ${B.dungeons.abyss.top}.`,
        `<b>Heirlooms</b> are open: mark an item with ★ on the Items page and it outlives its owner, waiting in the chest for the next hero. You have one place, and can buy ${H.prices.length} more with experience (the first costs ${num(H.prices[0])}).`),
      first: 'Put a ★ on your best item before you go back down.',
      more: () => `<h3>Getting back to town</h3>${ul(
        `<b>Waystones</b> (${col('#5ce0d0', '*')}) stand on some levels. Touch one and your whole line can start from it. ${kb('Enter')} on it takes you to town.`,
        'The stairs up from a dungeon\'s top level lead to town too, and so does the portal at its bottom.')}<h3>Shrines</h3>${ul(
        `About half the floors past the ${B.dungeons.trial.name} hide a <b>shrine</b> (${col('#ffc8f4', '+')}), in a side room. Stand on it and press ${kb('Enter')}: it offers two boons or the way home, and you may take one.`,
        'A boon lasts for that floor and the next, however long you take. You can carry more than one kind. Going to town ends them.',
        `The boons: ${Object.values(B.shrine.boons).map((b) => `<b>${b.name}</b> (${b.note})`).join('; ')}.`,
        'It waits for as long as you are on its floor, so you can save it for when things go wrong.')}<h3>Heirlooms</h3>${ul(
        'When a hero dies or retires, their heirlooms go to the chest on the Items page.',
        'They stay there, safe, until you click one to send it down with the next hero. Each hero takes only the ones you clicked.')}`,
    },
    {
      k: 'monsters', title: 'Elites and resistances', open: (q) => q.conquer,
      lead: () => ul(
        `<b>Elites</b> are monsters with a trait in their name, like ${Object.values(B.elites.traits).slice(0, 3).map((t) => t.name).join(', ')}. ${B.elites.hp} times the health and a harder hit, but they always drop an item and give ${B.elites.xp} times the experience and gold. You may walk away from one.`,
        `<b>Fire, cold and storm monsters</b> take ${B.elements.own === 0.5 ? 'half' : pct(B.elements.own)} damage from their own element, and it won't burn, chill or shock them. Bring a second school.`,
        `<b>Their hits on you</b> are ${B.elements.split === 0.5 ? 'half their element and half physical' : `${pct(B.elements.split)} their element and the rest physical`}. Resistance on your gear stops the first part and armour the second, so you want both. Resistance stops at ${pct(I.resistCap)}.`),
    },
    {
      k: 'shadow', title: 'Shadow', open: (q) => q.shadow, card: `The ${S.assassination.book}`,
      lead: () => ul(
        `A new school, ${school('assassination')}, that no merchant sells: ${names(S.assassination.spells)}. Your line knows it for good.`,
        'It fights up close, with your <b>weapon and Strength</b>. Intelligence does nothing for it, so look for Strength and Keen on your gear.',
        `It takes one of your ${S.max} school places. If both are full, a new hero can take it up before their first step.`),
      first: `${B.spells.hamstring.name} a monster to cripple it, then ${B.spells.exploit.name}: it hits harder on anything with a weakness.`,
      more: () => `<h3>Weaknesses ${B.spells.exploit.name} looks for</h3>${ul(
        'Burning, chilled, crippled, frozen, kindled or shocked.',
        'Heavy monsters and bosses, always.',
        'Asleep, or only just awake: the move right after its "!".',
        `Up to ${B.spells.exploit.debuffMax} count, and more add nothing. A boss is always one of them, so give it one more: ${B.spells.hamstring.name} will do.`)}<h3>${B.spells.stalk.name}</h3>${ul(
        'It shrinks the yellow circles, so you can reach a sleeper before it wakes, and it helps you dodge.')}`,
    },
    {
      k: 'smith', title: 'The Blacksmith', open: (q) => q.smith, card: 'The Blacksmith is free',
      lead: () => ul(
        'He has set up a <b>Forge</b> in town. It has its own page on your sheet, and works between dives while your hero lives.',
        `<b>Salvage</b> an epic you don't want: it breaks into ${F.salvage.epic} ingots. The smith keeps them for your line, so a death doesn't take them.`,
        `<b>Reforge</b> any bonus on a rare, epic or Artifact: ${F.reforge} ingots a try. You are offered it again at a new strength, or one of ${F.offers} others. Take one, or keep what you had.`,
        `<b>Reshape</b> a rare, epic or Artifact weapon or off-hand into another kind: ${F.reshape} ingots. Everything else on it stays.`,
        `<b>${H.smith.length} more heirloom places</b> are for sale on the Items page, from ${num(H.smith[0])} experience.`),
      first: 'Look twice before you salvage a deep epic. If two of its bonuses are right, the forge can fix the others, a few ingots at a time.',
      more: () => `<h3>Good to know</h3>${ul(
        'You can reforge as many bonuses on a piece as you like, as often as you like. Ingots are the only limit.',
        'New bonuses are as strong as the depth the piece was found on, so the forge does most for your deepest finds.',
        'The smith cannot change an epic\'s gift to its school, nor an Artifact\'s gift, nor the great bonus of an Ancient piece. There was somebody who knew more than he does.',
        'Heirlooms can be reforged, even in the chest. They can\'t be salvaged until you take the ★ off.',
        'Ingots come from epics, and later from ore. Stop selling epics.')}`,
    },
    {
      k: 'lore', title: 'The Loremaster', open: (q) => q.lore, card: 'The Loremaster comes home',
      lead: () => ul(
        `<b>A second book for every school</b>, three new spells each: at the bottom of the Merchant page, ${num(S.tier2Price)} gold. Like the first books, it is learned for good.`,
        '<b>One hero has to carry all that gold.</b> A death leaves only part of it in the pack, and retiring loses it all. Once you have enough, go and buy.',
        `<b>His teaching</b> is at the bottom of the Stats page, for experience, from ${num(B.lineUps.prices[0])}. It is your line's for good.`,
        `<b>Three new dungeons</b>, the ${B.dungeons.vale.name}, the ${B.dungeons.cinder.name} and the ${B.dungeons.cliffs.name}: the Dungeons page. They are equally deep, so start with any of them.`),
      first: 'Buy the second book of the school you use most.',
      more: () => `<h3>What he teaches</h3>${table([
        [`<b>${B.lineUps.learn.name}</b>`, `Spells earn points faster: up to ${pct(B.lineUps.learn.per * B.lineUps.prices.length)} faster`],
        [`<b>${B.lineUps.keep.name}</b>`, `Heirs keep more of your practice: ${pct(B.generations.keep)}, up to ${pct(B.generations.keep + B.lineUps.keep.per * B.lineUps.prices.length)}`],
        [`<b>${B.lineUps.last.name}</b>`, `Spells you cast on yourself last longer: up to ${1 + B.lineUps.last.per * B.lineUps.prices.length} times as long`],
      ])}<h3>Before the ${B.dungeons.vale.name}</h3>${ul(
        'Everything there is made of cold: cold spells do half damage to it, and its hits chill you.',
        'Look for cold resistance on your gear, and take a school that isn\'t Cold.')}<h3>Before the ${B.dungeons.cinder.name}</h3>${ul(
        'Almost everything there is made of fire: fire spells do half damage to it, and its hits set you burning.',
        'Burning ground hurts for as long as you stand on it. Step off.',
        'Look for fire resistance on your gear, and take a school that isn\'t Fire.')}<h3>Before the ${B.dungeons.cliffs.name}</h3>${ul(
        `Almost everything there is made of storm: storm spells do half damage to it, and its hits go through ${B.elements.bare.storm === 0.5 ? 'half' : pct(1 - B.elements.bare.storm)} of your armour.`,
        'You won\'t keep your distance for long. Take something for a monster that is already beside you.',
        'Look for storm resistance on your gear, and take a school that isn\'t Storm.')}`,
    },
    {
      k: 'mines', title: `The ${B.dungeons.mines.name}`, open: (q) => q.mines, card: 'The Blacksmith wants his mines back',
      lead: () => ul(
        `<b>A new dungeon</b>, the ${B.dungeons.mines.name}, on the Dungeons page: as deep as the valley\'s three to start with, and ${B.dungeons.mines.bottom - B.dungeons.vale.bottom} levels deeper by the end. Go in any order.`,
        '<b>Walls don\'t hold there.</b> Kobolds dig through rock to get behind you, and their kegs blow it open. A corridor buys you a few turns, not a fight.',
        'Nothing in it is fire, cold or storm. <b>Wear armour</b> and leave the resistance at home.',
        `Down there, someone can sew your line a bigger bag, and clearing it opens ${H.mines.length} more heirloom places.`),
      first: 'When the ground cracks or a keg lands, move first and fight after.',
      more: () => `<h3>Ore</h3>${ul(
        `Some levels have a vein of ore in a wall, in copper-coloured spots. Walk into it ${B.vein.blows} times for ${B.vein.ingots === 1 ? 'an ingot' : `${B.vein.ingots} ingots`}.`,
        'The first blow is loud: it wakes whatever sleeps nearby. Clear the rooms around it first.')}<h3>Rust</h3>${ul(
        `A rust mite's bite takes ${pct(B.monsters.rustMite.rusts.per)} of your armour each time, up to ${pct(B.monsters.rustMite.rusts.max)}. It comes back once nothing is after you.`)}`,
    },
    {
      k: 'lower', title: `The ${B.dungeons.lowerMines.name}`, open: (q) => q.lower, card: 'There is a richer seam underneath',
      lead: () => ul(
        `<b>A new dungeon</b>, the ${B.dungeons.lowerMines.name}, on the Dungeons page: depths ${B.dungeons.lowerMines.top} to ${B.dungeons.lowerMines.bottom}. Expect monsters as tough as the ${B.dungeons.throne.name}'s.`,
        `<b>Lodes.</b> On most floors one room holds ore in ${B.lode.pays.length} layers. Dig one out and the rock rings: ${B.lode.warn} turns later a wave comes up the old shafts in the walls. Each layer brings a bigger one. <b>Stop whenever you like</b>, and keep what you have dug.`,
        'You hear what is in each shaft before it comes. <b>One charge of powder a wave</b>: walk into a shaft to bring it down, and what was in it arrives late.',
        '<b>Poison</b> stops your health coming back until it runs out. A healing potion ends it. Step off spores: they poison too.',
        'Nothing in it is fire, cold or storm. <b>Wear armour.</b>',
        `Clearing it opens ${H.lower.length} more heirloom places and makes your bag ${I.deepSack} places bigger.`),
      first: 'Before you dig, look where the three shafts are, and choose where you will stand.',
      more: () => `<h3>The waves</h3>${table([...B.lode.pays.map((n, i) => [`Layer ${i + 1}`, `${n} ingot${n > 1 ? 's' : ''}, then a wave of about ${B.lode.waves[i]}`])])}${ul(
        'A wave pays no experience, no gold and no items. The ore is the pay.',
        'The next layer waits until the last of a wave is dead.',
        `The swarm always comes, with two of these three: spitters, rotbacks, or a single ${B.monsters.gravecap.name.toLowerCase()}. It is never the same two twice running, so the shaft to bring down changes as well.`,
        `What you shut out is about ${B.lode.late} turns behind the rest.`)}<h3>Poison and spores</h3>${ul(
        `A poisoned bite does ${pct(B.poison.share)} of itself again each turn. Every bite adds ${B.poison.add} turns, ${B.poison.max} at most.`,
        `Spores are one tile, gone in ${B.spore.turns} turns. Fire burns them away.`,
        `A ${B.monsters.tender.name.toLowerCase()} gets dead sporelings up again, marked with an x while you can see it. Kill it first.`)}`,
    },
    {
      k: 'master', title: 'Signatures', open: (q) => q.master, card: 'The smith\'s old master is home',
      lead: () => ul(
        `The forge can change <b>an epic's signature</b>: the violet line that is always for one school. ${I.forge.sign} ingots a try.`,
        `A try offers ${I.forge.offers} others, of any kind and any school. Take one, or keep what was there.`,
        'Everything else on the piece stays as it is.'),
      first: 'Look for epics with the right bonuses and the wrong school. They were scrap until now.',
      more: () => `<h3>What a signature can be</h3>${table([
        ['A point', 'One more point in every spell of the school'],
        ['Thrift', `The school's spells cost ${pct(I.signatures.thrift.v)} less, ${pct(I.signatures.thrift.cap)} at most from all gear`],
        ['Drain', `Each kill by the school gives back ${pct(I.signatures.drain.v)} of your mana`],
        ['Pierce', `The school goes through ${pct(I.signatures.pierce.v)} of what resists it, ${pct(I.signatures.pierce.cap)} at most`],
      ])}<p>Four kinds and five schools: twenty in all, and you never get the one you have.</p>`,
    },
    {
      k: 'prison', title: 'The Iron Prison', open: (q) => q.prison, card: 'The merchant knows somebody in the Prison',
      lead: () => ul(
        `<b>A new dungeon</b>, the ${B.dungeons.eastWing.name}, on the Dungeons page: depths ${B.dungeons.eastWing.top} to ${B.dungeons.eastWing.bottom}, beside the valley and the Mines. Go in any order.`,
        '<b>Some doors are shut.</b> You can\'t see through one, and no noise gets through it either way. Walk into it to open it: that takes a turn.',
        `Pass within ${B.door.hear} tiles and you hear what is behind it. The door shows it from then on: a line for nothing, dots for sleepers, a red ${col('#ff7060', '!')} for something big.`,
        'Most of what is worth finding there lies behind the shut doors. Nothing makes you open one, except the gaolers, who will do it for you.',
        'Nothing in it is fire, cold or storm. <b>Wear armour.</b>'),
      first: 'If you see a gaoler, kill him before anything else.',
      more: () => `<h3>Dens</h3>${ul(
        'Some floors have a room inside a room, with a door on opposite sides and a dozen guards asleep. In the middle is a rare item and a heap of gold.',
        'You choose that fight. One shout wakes the whole den, and turnkeys come out of the far door and round behind you.',
        'Others are a room full of pillars. Few can reach you at once there, and few shots get through, but you can\'t see what is waiting between them.')}<h3>Halls</h3>${ul(
        'The halls are lit from end to end, so you can see who sleeps in them, and a crossbow can see you.')}`,
    },
    {
      k: 'throne', title: `The ${B.dungeons.throne.name}`, open: (q) => q.throne, card: 'All three ends of the valley are quiet',
      lead: () => ul(
        `<b>A new dungeon</b>, the ${B.dungeons.throne.name}, on the Dungeons page: depths ${B.dungeons.throne.top} to ${B.dungeons.throne.bottom}. Everything in it is tougher than in the valley.`,
        '<b>Fire, cold and storm are all here at once</b>, and they work together. The packs you know each have an <b>adept</b> behind them.',
        `A ${col(B.monsters.flameAdept.color, 'flame adept')} kindles you, and all fire hurts more. A ${col(B.monsters.frostAdept.color, 'frost adept')} raises ice behind you. A ${col(B.monsters.stormAdept.color, 'storm adept')} is gone when you reach it.`,
        'Most floors are <b>great lit halls full of pillars</b>. Two steps put one between you and almost anything that shoots.',
        `Some of those halls hold only a ${col(B.monsters.champion.color, 'court champion')}: one tough fighter that learns whichever school you hit it with. Switch schools, or walk past it.`),
      first: 'Before you cast, choose which one to stop first. It is seldom the nearest.',
      more: () => `<h3>Ice that isn't yours</h3>${ul(
        `Ice with a red edge stops you. Hit it ${B.monsters.frostAdept.walls.blows} times to break it, or walk round.`,
        `Cast ${B.spells.field.name} beside it and it becomes yours. ${B.spells.iceBurst.name} shatters it whoever it belongs to.`)}<h3>Changing elements</h3>${ul(
        'Colour tells you what a changing monster is made of now: orange for fire, blue for cold, yellow for storm. What it resists changes with it.',
        'All three hurt here, so resistance to all elements is worth more than a lot of one.')}`,
    },
    {
      k: 'deep', title: 'The deep books', open: (q) => q.deep, card: 'The Loremaster finishes the deep books',
      lead: () => ul(
        `<b>A third book for Arcane, Fire, Cold and Storm</b>, three spells each: at the bottom of the Merchant page, ${num(S.tier3Price)} gold. You do not need the second book first, and the second is still worth having: the third does new things more than bigger ones.`,
        `<b>Fire</b> strikes where nobody has seen you, and gets up again once a dive. <b>Arcane</b> decides where the monsters stand. <b>Cold</b> turns one hit of any size aside, and at last kills what it holds. <b>Storm</b> takes the first half of a monster's health, however much that is.`,
        `Read a spell's card before you use it: several have a rule of their own.`),
      first: `Buy for the school whose spells you have already mastered. A new spell learns from its own hits, but ${B.spells.blink2.name}, ${B.spells.ice3.name}, ${B.spells.glacier.name} and ${B.spells.door.name} learn from the rest of their school.`,
      more: () => `<h3>Together</h3>${ul(
        `<b>${B.spells.well.name}, then ${B.spells.mortar.name}.</b> The well packs them into one shell's reach.`,
        `<b>${B.spells.glacier.name}, then ${B.spells.iceBurst.name}.</b> Twice the damage beside a glacier's ice, from as far off as you can see it.`,
        `<b>${B.spells.firewall.name}, then ${B.spells.explosion.name}.</b> The fire runs away from you, and so does what you push: they burn going out, and again coming back.`,
        `<b>${B.spells.quicken.name} and ${B.spells.ball.name}.</b> Spend the cheap Storm attacks first, and let the free one be the ball.`,
        `<b>${B.spells.ball.name}, then ${B.spells.cloud.name}.</b> The balls bring a crowd down to half its health and no further; the cloud finishes it.`,
        `<b>${B.spells.meteor.name} on a sleeping crowd.</b> It lands two turns after you cast it. Be somewhere else.`)}`,
    },
    {
      k: 'alchemist', title: 'The alchemist', open: (q) => q.alchemist, card: 'The alchemist is free',
      lead: () => ul(
        `They sell <b>potions of resistance</b> on the Merchant page, ${num(W.wardFire.price)} gold each: fire, cold or storm, +${pct(W.wardFire.resist)} on top of your gear.`,
        '<b>One lasts until you leave the floor</b>, however long you take, and goes with you to no other. Going to town ends it too.',
        `Resistance still stops at ${pct(I.resistCap)}, and stops only the elemental half of a hit.`,
        `Killing the ${B.monsters.keymaster.name} gets them their cabinet back, and with it one for all three elements at once.`),
      first: 'Save one for a boss: drink it on the boss\'s floor, before you wake them.',
      more: () => `<h3>Keys</h3>${table(['wardFire', 'wardCold', 'wardStorm', 'wardAll'].map((k) => [kb(W[k].key.toUpperCase()), `Drink a ${W[k].name.toLowerCase()}. It shows beside your other potions while you carry one`]))}`,
    },
  ];

  // ---- the bestiary (Tom, 2026-12-22: "we should consider a beastiary in
  // the guide") ----
  // What each kind does, from its data: the card by the map and the bestiary
  // both say this, so they cannot disagree.
  const low = (c) => col(S[c].color, S[c].name.toLowerCase());
  const tags = (t) => [
    t.element ? `resists ${low(t.element)} (half damage, ${{ fire: 'no burn or kindle', cold: 'no chill or hold', storm: 'no shock or silence' }[t.element]})` : null,
    t.res ? `resists ${Object.entries(t.res).map(([c, v]) => `${low(c)} ${pct(v)}`).join(' and ')} too (damage only)` : null,
    t.armour ? `armour ${pct(t.armour)}: ${low('arcane')} and staff hits lose that share (Lance half of it, Exploit none)` : null,
    t.chills ? `its ${t.ai === 'ranged' ? 'bolt' : 'bite'} chills you (half speed, ${t.chills} moves)` : null,
    t.sears ? `its hits burn you: ${pct(B.elements.sear.share)} of the hit again over ${B.elements.sear.turns} turns, less your fire resistance (only the biggest burn counts)` : null,
    t.element && B.elements.bare[t.element] != null ? `its hits go through ${pct(1 - B.elements.bare[t.element])} of your armour` : null,
    t.throws ? `hurls ${t.element === 'fire' ? 'fire' : 'boulders'} ${t.throwX ? `at ${pct(t.throwX)} of its hit` : 'just as hard'} from up to ${t.throws} tiles: get out of its sight, not out of its reach` : null,
    t.shifts ? `wears one element at a time, and changes after every ${t.shifts.every} of its actions: fire, then cold, then storm. It resists what it wears by half, and hits with it` : null,
    t.mirror ? `takes ${pct(t.mirror)} less from the school that hit it last, any school or your staff, until another hits it` : null,
    t.adapts ? `learns: each turn a school hits it, it takes ${pct(t.adapts.step)} less from that school from then on, up to ${pct(t.adapts.max)}, and forgets as much about the others. A ${low('assassination')} blade ignores it` : null,
    t.prize ? 'always drops an item, magic or better, and pays what the crowd it stands for would have' : null,
    t.slowX ? `chills and cripples slow it by ${pct(1 - t.slowX)}, not half` : null,
    t.twin ? `made of two elements: it wears one, resists the other by ${pct(t.twin)} too, and changes over each time it breathes` : null,
    t.kindles ? `every ${t.kindles.every} of its actions, kindles you: the fire in every hit does ${pct(t.kindles.x)} more for ${t.kindles.moves} of your moves` : null,
    t.walls ? `every ${t.walls.every} of its actions, raises ${t.walls.n} blocks of ice on your far side, which stop you until they melt or you break them (${t.walls.blows} blows)` : null,
    t.blinks ? `blinks away when you come within ${t.blinks.near} tiles, at most every ${t.blinks.every} of its actions` : null,
    ...(t.casts ? [
      'wears one element, resisting it by half, and changes at each third of its health, in an order drawn anew each time you meet it',
      `opens each with a combo, and again every ${t.casts.every} of its actions. Fire: Flame, Fireball, then Ignite if it can see you. Cold: a ring of ice, open at two corners, that bursts ${t.casts.warn} turns later. Storm: a thundercloud on you, then lightning down a marked line`,
      'the end of a combo is about four times its bolt, and your dodge chance does nothing against it: be somewhere else',
      `if the end of a combo misses you, it is spent: ${t.casts.spent} turns of nothing, taking x${t.casts.open} damage`,
      `hide from it for ${t.casts.hide} turns and it blinks to you`,
      `at ${pct(t.casts.last.at)} of its health it stops, nothing hurts it, and it draws in one last great spell of the element it wears for ${t.casts.last.warn} turns. Fire: a meteor on the marked ground. Cold: a blizzard there, which stays. Storm: a ball of lightning that follows you until it meets stone or ice. Miss you with it and it is spent, as after a combo`,
    ] : []),
    t.spores ? `leaves a tile of spores where it dies, for ${B.spore.turns} turns: they hurt and poison whoever stands in them` : null,
    t.poisons ? `its ${t.boss ? 'blow' : 'bite'} poisons you: ${pct(B.poison.share)} of it again each turn, ${B.poison.add} turns a ${t.boss ? 'blow' : 'bite'}, ${B.poison.max} at most, and no health comes back meanwhile` : null,
    t.spits ? `every ${t.spits.every} of its actions, seeing you within ${t.range} tiles, makes the ${t.spits.radius ? '3×3 round you' : 'tile you stand on'} go bad with spores: you have a turn to leave${t.fixed ? '. It does nothing else' : ''}` : null,
    t.tends ? `every ${t.tends.every} of its actions, gets a dead sporeling within ${t.tends.range} tiles up again (worth nothing)` : null,
    t.shoves ? 'every hit that lands shoves you back a tile' : null,
    ...(t.mother ? [
      `every ${t.mother.rot} turns she sees you, the 3×3 round you goes bad with spores, a turn after you see it start, for ${t.mother.turns} turns`,
      `every ${t.mother.call} turns, ${t.mother.n} sporelings drop off her, ${t.mother.max} alive at most; they pay nothing, and fall when she does`,
      `strikes whoever stands beside her, every other turn`,
      `out of your sight for more than ${t.mother.lose} turns, she heals ${pct(t.mother.mends)} of her health a turn`,
    ] : []),
    t.fixed && t.ai === 'ranged' && !t.spits ? `strikes anything it sees within ${t.range} tiles: break the line, or get to it` : null,
    t.leap ? `leaps to your side from up to ${t.leap.range} tiles when it sees you${t.leap.strikes ? ', striking as it lands' : ''}, at most every ${t.leap.every} of its actions` : null,
    t.plants ? `every ${t.plants.every} of its actions, plants a conduit near you, ${t.plants.max} standing at most; they pay nothing, and go dark when it dies` : null,
    t.gust && !t.gust.chain ? `every ${t.gust.every} of its actions, its shot drags you ${t.gust.pull} tiles towards it` : null,
    t.gust && t.gust.chain ? `every ${t.gust.every} of its actions, throws a chain up to ${t.range} tiles: ${pct(t.gust.x)} of its hit, and it drags you ${t.gust.pull} tiles towards it` : null,
    t.rounds ? 'when the way to you is full of its friends, it goes round by another' : null,
    t.reload ? `its shots hit for x${t.reload.x}, and then it has to load: one shot every other action` : null,
    t.keys ? `every ${t.keys.every} of its actions, seeing you, unlocks the nearest shut cell within ${t.keys.range} tiles, and what is in it comes out awake; with none near, it wakes everything asleep within ${t.keys.rouse}, once` : null,
    t.culls ? `hits for x${t.culls.x} while you are below ${pct(t.culls.below)} of your health` : null,
    t.opens ? `every ${t.opens.every} of its actions, opens one of the cells in its room, wherever the two of you are, until they are all open` : null,
    t.glows ? `glows${t.glows === 'awake' ? ' once awake' : ''}: you see it in the dark, down any clear line` : null,
    t.ablaze ? `every ${t.ablaze.every}th attack instead sets the ground around you burning for ${t.ablaze.turns} turns` : null,
    t.burst ? `bursts when it dies: x${t.burst.x} its hit on you if you are beside it, and ${pct(t.burst.share)} of its health in damage to every monster that is` : null,
    t.trail ? 'leaves burning ground where it has been, and circles you as it bites' : null,
    t.skirmish ? `shoots, then backs away if you are within ${t.skirmish} tiles` : null,
    t.lurks ? 'unseen until it is beside you, or sensed, or hit; then seen for good' : null,
    t.aura ? `its cold chills you within ${t.aura.radius} tiles of it, while it sees you (half speed)` : null,
    t.ward ? `every ${t.ward.every} of its actions, wraps the monster nearest you within ${t.ward.range} tiles of it in ice that takes the next ${pct(t.ward.share)} of its health in damage` : null,
    t.charge ? `charges along a row, column or diagonal from 2-${t.charge.range} tiles: x${t.charge.x} its hit, and you are thrown back ${t.charge.push}; then not for ${t.charge.every} of its actions` : null,
    t.breath ? `breathes ${{ cold: 'frost', storm: 'lightning' }[t.element] || t.element || 'what it wears'} within ${t.breath.range} tiles every ${t.breath.every} of its actions: x${t.breath.x} its hit` : null,
    t.digs ? 'digs through rock when the way round is long, or when its own kind are in the way' : null,
    t.keg ? `every ${t.keg.every} of its actions, lobs a keg beside you that goes off a turn later: x${t.keg.x} its hit on you, damage to every monster near it, and the rock round it falls in` : null,
    t.rusts ? `each bite that lands eats ${pct(t.rusts.per)} of your armour, up to ${pct(t.rusts.max)}, back once nothing is after you` : null,
    t.drives ? `others of its family within ${t.drives.radius} tiles act x${t.drives.x} as fast` : null,
    t.mends ? `heals ${pct(t.mends)} of its health a turn unless it is burning` : null,
    t.dives ? `every ${t.dives.up} turns goes under the floor for ${t.dives.under}, where only burns it already has can hurt it, and comes up where you stood ${t.dives.warn} turns before: x${t.dives.x} its hit to anyone within ${t.dives.radius}` : null,
    t.split ? `splits into ${t.split} of its kind when it dies` : null,
    t.pack ? `hunts in packs of ${t.pack[0]}–${t.pack[1]}` : null,
    t.drain ? `every hit that lands also drains ${t.drain} of your mana` : null,
  ].filter(Boolean);
  const pace = (t) => t.fixed ? 'Never moves, and acts once a turn.' : t.speed > 1 ? `Fast: ${t.speed} moves a turn.` : t.speed <= 0.5 ? 'Slow: moves every other turn.' : t.speed < 1 ? `Slowish: ${Math.round(t.speed * 4)} moves in 4 turns.` : 'One move a turn.';
  const kindLine = (t) => [`${t.family} family`, t.living ? 'living' : 'not living', t.heavy ? 'heavy' : null].filter(Boolean).join(' · ');

  // [what you see on meeting it, how to fight it once you know it]. Words
  // only: a number here would be typed, and rot.
  const BEASTS = {
    rat: ['Small, quick and always hungry.', 'You can\'t outrun it, and its bite is tiny. Stand still, let it come, and don\'t waste much mana on it.'],
    archer: ['Bones, a bow and good eyes. It shoots further than you can.', 'Don\'t trade shots in the open. Step round a corner and it has to come to you.'],
    jackal: ['Weak alone, and never alone.', 'Fight in a doorway or a corridor, where only one can reach you at a time. Anything that hits a group does well.'],
    beetle: ['A shell on legs. It takes its time noticing you.', 'Your staff and arcane spells bounce off some of that shell. Fire, cold and storm go straight through it.'],
    brute: ['Huge and slow. One swing is most of a new hero.', 'Never stand next to it. Hit it, step back, and hit it again: it moves once for every two of your steps.'],
    warden: ['A dead soldier still walking its round, in what is left of its armour.', 'It only walks up and hits. Start early, and use something other than arcane if you can.'],
    ghoul: ['Quick, hungry, and in twos and threes.', 'As with jackals: find a corridor, or hit them all at once.'],
    wraith: ['Something cold that wants what is in your head more than your blood.', 'Every touch takes mana, so spend yours first. Kill it before it reaches you, and before anything else.'],
    colossus: ['A dozen skeletons that agreed on one shape.', 'It is slow, so keep your distance and take your time. Its armour blunts arcane.'],
    magister: ['A wizard who emptied himself out and kept going.', 'He is a little slower than you. Lead him round a loop of rooms: out of his sight your mana comes back.'],
    goblin: ['Small, loud, and never fewer than three.', 'Hold a doorway. A spell that hits the whole pack is worth its mana here.'],
    goblinArcher: ['It hides behind the others and shoots over them.', 'Break its line of sight, or kill it first while the pack is still on its way.'],
    hexer: ['A goblin with a grudge and a little learning.', 'It drains your mana from a distance. Put it at the top of the list, or a wall between you.'],
    orc: ['The Warrens\' ordinary soldier. There is nothing ordinary about being hit by one.', 'Its armour takes a share of arcane and staff hits. Slow it, and don\'t fight two at once.'],
    ogre: ['It has to turn sideways for most doors.', 'It is slow, and you are not. Hit it and step away, and don\'t let its friends pin you beside it. Shadow ignores its armour.'],
    warlord: ['The one the orcs are afraid of.', 'Half of every arcane hit is lost on his armour. Deal with his guards first, then keep him slowed or keep walking.'],
    frostJackal: ['A jackal with ice in its coat. The cold in its bite stays with you.', 'Chilled, you can\'t get away from the rest of the pack. Hold a corridor, and burn them.'],
    frostWisp: ['A cold light that keeps its distance.', 'Its bolts chill, so the ones behind it catch you. Take away its line of sight, or take it out first.'],
    snowLurker: ['There was nothing there a moment ago.', 'Sense Monsters shows it. So does any area spell on ground you don\'t trust.'],
    frostShaman: ['It does not fight much. It makes sure the others can.', 'Kill it first. If you can\'t reach it, switch to something that isn\'t wrapped in ice.'],
    glacierMammoth: ['It lowers its head when you stand in front of it.', 'It charges only along a straight line or a diagonal. Stay a step off its line, or right beside it.'],
    iceGolem: ['A walking piece of the glacier.', 'Very slow, very tough. Fire and storm hit it in full, and Shadow ignores its armour.'],
    frostWhelp: ['A dragon. A small one.', 'Everything does a little less to it. Fight it from further off than its breath, or stay out of its sight between breaths.'],
    rimeQueen: ['Wherever she walks, it is winter.', 'Near her you are at half speed, so don\'t be near her. She is slower than you: strike from range and keep backing off.'],
    cinderHound: ['A pack of embers with teeth.', 'Hold a corridor. If a flame wisp is among them, kill the wisp and let it do the work.'],
    fireImp: ['It shoots, giggles and hops back.', 'Don\'t chase it: that is the idea. Go round a corner, or slow it.'],
    slagBeetle: ['A furnace in a shell.', 'Its shell blunts arcane and its heat halves fire. Cold, storm and Shadow all work.'],
    flameWisp: ['It drifts towards you, looking pleased about something.', 'It explodes when it dies. Kill it at a distance, best of all next to its friends.'],
    magmaCrawler: ['The floor behind it is on fire.', 'It circles you as it bites, and closes a ring of fire. Move after every bite, or kill it on the way in.'],
    obsidianBrute: ['Black glass, all the way through.', 'The one thing here that isn\'t fire: fire works on it, and armour, not resistance, is what helps you. Slow enough to walk away from.'],
    fireWhelp: ['The frost whelp\'s cousin, with a worse temper.', 'Everything does a little less to it. Stay further off than its breath reaches.'],
    cinderKing: ['He has not moved. He doesn\'t have to.', 'You can\'t outrun what he throws. Use walls and corners, and step off burning ground at once. Bring fire resistance.'],
    sparkBat: ['A crackle in the dark, then five of them.', 'Nothing outruns them and no single bite matters much. Put your back in a corridor and hit them all at once.'],
    conduit: ['A spike of metal somebody left standing in the rock. It hums when you come near.', 'It will never come to you, so step out of its line and it can do nothing. Go round it, or rush it from a corner.'],
    stormElemental: ['It is over there. Then it isn\'t.', 'Running only gives it room to leap. Let it land and hit it there, or stay where it can\'t see you.'],
    galeWitch: ['She points, and the wind takes you by the collar.', 'Her gust pulls you out of doorways and into her friends. Kill her first, or fight from round a corner.'],
    galvanicGolem: ['Something wound it up a long time ago.', 'As slow as the others of its kind, and as hard to dent. Fire and cold hit it in full, and Shadow ignores its armour.'],
    cliffGiant: ['It picks up a rock, and looks at you, and weighs it.', 'The one thing here with no storm in it: lightning hurts it in full, and your armour works. Get out of its sight, not just away.'],
    stormWhelp: ['The clever one of the three.', 'Everything does a little less to it. Its breath goes through armour, so stay further off than it reaches.'],
    tempest: ['The storm has a middle, and the middle has noticed you.', 'Distance won\'t save you: he leaps. Move away just after he lands, not before, and break his conduits when they stand together with him.'],
    kobold: ['It has a pick, a lamp, and no respect for walls.', 'Hold a corridor and one of them will dig round to the other end of it. Kill the pack while they are still in a bunch.'],
    sapper: ['It is humming, and it is carrying something that fizzes.', 'One step away from the keg is enough. Better still, leave the keg to whoever was following you.'],
    rustMite: ['It licks your armour, and seems to like it.', 'Every bite makes everything else here hit harder. Kill it early, and get out of the fight now and then to let your armour recover.'],
    foreman: ['He does no digging himself. He mentions this often.', 'The kobolds near him are half again as quick. He stays at the back, so reach over them or go round.'],
    ironHusk: ['Mining armour, still working. There is nobody in it.', 'Slow, and the best armoured thing of its size. Use fire, cold, storm or Shadow, not arcane.'],
    caveTroll: ['The holes you put in it are already closing.', 'It heals while you catch your breath. Burn it, or save up and kill it in one go.'],
    rockWorm: ['The floor moves, and then it is a worm.', 'It goes under before it comes for you. Watch for the cracks, step off them, and hit it while it is up.'],
    convict: ['They have been in there a long time. They come out all at once.', 'A pack like any other: a doorway, or a spell that hits all of them. Behind a shut door they stay asleep until you want them.'],
    turnkey: ['Keys, a truncheon, and he knows every way round this place.', 'Hold a doorway and some of them will come in behind you. Fight with your back to a wall, or where there is only one way in.'],
    crossbow: ['You hear it wind before you hear it shoot.', 'It hits hard, then it has to load. Cross the open or step out of cover right after a shot, not before.'],
    gaoler: ['He could fight you himself. He would rather open a door.', 'Kill him first: every cell near him is a pack you were leaving alone. Out of his sight, he opens nothing.'],
    forgotten: ['An empty cell, with the door standing open. You thought.', 'Sense Monsters shows it, and so does any area spell. It is quick, so don\'t turn your back on an open cell in the middle of a fight.'],
    manacled: ['The chain is still round its wrist. The other end is not round anything.', 'It hooks you out of your doorway. Stay further off than the chain reaches, or let it come all the way to you.'],
    executioner: ['Patient. He looks at your neck, then at your health.', 'Drink before you are half dead, not after: that is when his axe starts to count. No armour on him at all, so everything works.'],
    keymaster: ['A ring of keys as big as a wheel, and four doors that only he is meant to open.', 'He sleeps deeply. Open his cells yourself first, one at a time from the far side of the room, and he has nobody to call. Wake him early and it is a race.'],
    flameAdept: ['It draws a small burning sign in the air, and the sign looks at you.', 'Its mark does nothing by itself: the hounds and everyone else do the rest. Stop it before they arrive, or put a pillar between you.'],
    frostAdept: ['It never seems to be aiming at you. It is looking just past your shoulder.', 'It shuts the way you came. Move sideways early, keep a second way out, and kill it before you need one.'],
    stormAdept: ['It lets you get almost close enough.', 'Walking up to it is what it wants. Strike it from range, or straight after it blinks, while it cannot do it again.'],
    shifter: ['It cannot decide what it is, and it is angry about it.', 'Watch its colour. Hold the spell it is resisting for a turn or two, and it will change into something that minds.'],
    mirrorGolem: ['You can see yourself in it. You look tired.', 'Take turns: one school, then the other. If you only have one, a tap of your staff clears the glass.'],
    champion: ['Each court sends one to keep its halls. They do not lose the same way twice.', 'It is alone, and it learns whatever you keep doing. Change schools when your numbers drop, or use a blade. Asleep, it lets you walk past.'],
    drake: ['A whelp that nobody stopped in time. It has learned a second trick.', 'It breathes one element and then the other, so one kind of resistance is not enough. Stay out of its reach between breaths.'],
    maelstrom: ['What the spirits call their king. Somebody watched it from far away once, and wrote down the first spell book.', 'You know these spells, so you know how they end. Keep a pillar near, get out of the way of the last one, and hit it while it is spent.'],
    sporeling: ['Knee high, and pleased to see you. It has nothing in it but dust.', 'It is slow, and the harm is in where it dies. Kill it over there, not beside you, or step away after.'],
    crawler: ['It comes along the wall, and then along the ceiling.', 'Two bites for every step you take, and each one keeps you poisoned longer. Thin them out before they reach you.'],
    spitter: ['It clears its throat like somebody about to make a speech.', 'It spits at where you are, so be somewhere else a moment later. In a long fight, go and get it.'],
    tender: ['It walks among the dead ones, humming, and some of them get up.', 'Nothing stays dead near it. Kill it before the sporelings, or you will be killing them again.'],
    rotback: ['Something big lay down here once, and got up as this.', 'It pushes you off your ground, often into something worse. Slow enough to walk away from, and it bursts into spores.'],
    puffcap: ['A mushroom the size of a cart. It breathes in as you come closer.', 'It never touches you; it only spoils wherever you stand. Break its line of sight, or get beside it and keep moving.'],
    gravecap: ['It wears the headstone it grew under.', 'As quick as you and twice as stubborn. Meet it fresh, one to one, or bring its shaft down and deal with the others first.'],
    sporemother: ['The miners thought she was a wall.', 'Keep her in sight and keep stepping off the bad ground, always round her and never far. Clear her young when they bunch up. Beside her, watch for the lash.'],
    undermaw: ['The miners dug until they reached the roof of its mouth.', 'Nothing reaches it underground, so spend your mana while it is up. Get off cracked ground at once: that is where it is going to be. A burn goes down with it.'],
  };
  // How many kills make a kind's page whole, and whether it is. An entry is
  // { n: kills, old }: old, a kind from a dungeon conquered before kills
  // were counted (game.js), known without them.
  const need = (k) => B.monsters[k].boss ? B.bestiary.boss : B.bestiary.full;
  const knows = (k, e) => !!e && (!!e.old || e.n >= need(k));
  // The kinds of a dungeon, in the order they are met, its boss last; and
  // the depths each is found on.
  function roster(d) {
    const D = B.dungeons[d], at = {};
    let from = D.top;
    for (const [to, w] of D.weights) { for (const k of Object.keys(w)) (at[k] = at[k] || [from, to])[1] = Math.min(to, D.bottom); from = to + 1; }
    // The Throne's champions, on every floor of halls: the last is a web.
    if (D.champions) at[D.champions.k] = [D.top, D.bottom - 1];
    // What comes up a lode's shafts comes on any floor but the last.
    if (D.lodes) for (const k of new Set(Object.values(B.lode.groups).flatMap((g) => g.kinds))) at[k] = [D.top, (at[k] || [0, D.bottom - 1])[1]];
    if (D.boss) at[D.boss.k] = [D.bottom, D.bottom];
    return at;
  }
  const letter = (t) => `<span class="glyph" style="color:${t.color}">${t.ch}</span>`;
  // The page. beasts: the line's entries by kind; open: the dungeons it may
  // enter (no other is named); at: the kind chosen.
  function bestiary(beasts, open, at) {
    const rosters = open.map((d) => [d, roster(d)]), all = rosters.flatMap(([, r]) => Object.keys(r));
    const pick = beasts[at] && all.includes(at) ? at : all.find((k) => beasts[k]);
    const list = rosters.map(([d, r]) => {
      const ks = Object.keys(r);
      return `<h3>${B.dungeons[d].name} <span class="muted small">${ks.filter((k) => beasts[k]).length} of ${ks.length} met</span></h3><div class="kinds">${ks.map((k) => beasts[k]
        ? `<button data-do="beast" data-v="${k}" class="${k === pick ? 'on' : ''}">${letter(B.monsters[k])} ${B.monsters[k].name}${knows(k, beasts[k]) ? '' : ' <span class="muted small">…</span>'}</button>`
        : '<button disabled><span class="glyph">?</span> ???</button>').join('')}</div>`;
    }).join('');
    return `<div class="beasts"><div>${list}</div><div>${pick ? entry(pick, beasts[pick], rosters) : '<div class="muted">Nothing met yet. Every monster you see gets a page here, and it is your whole line\'s to keep.</div>'}</div></div>`;
  }
  function entry(k, e, rosters) {
    const t = B.monsters[k], [what, how] = BEASTS[k], left = need(k) - e.n, grown = (v, d) => Math.round(v * (1 + B.spawn.depthGrow * (d - 1)));
    // Health is times the dungeon's gate as well (balance.js `hard`).
    const hard = (d) => (!t.boss && B.dungeons[d].hard) || 1;
    const upTo = (v, [a, b]) => { const x = grown(v, a), y = grown(v, b); return x === y ? `${x}` : `${x}–${y}`; };
    const where = rosters.filter(([, r]) => r[k]).map(([d, r]) => [d, r[k]]), depths = ([a, b]) => a === b ? `depth ${a}` : `depths ${a}–${b}`;
    const head = `<div class="card beast"><div class="big">${letter(t)}</div><div><b>${t.name}</b> <span class="muted small">${t.boss ? 'boss · ' : ''}${kindLine(t)}</span><div>${what}</div></div></div>
      <div class="muted small">${where.map(([d, r]) => `${B.dungeons[d].name}, ${depths(r)}`).join('; ')} · killed by your line: ${e.n}${e.old ? ' (counted since version 1.4)' : ''}</div>`;
    if (!knows(k, e)) return `<div class="guide">${head}<p class="muted">${left === 1 ? 'Kill it once' : `Kill ${left}`}${e.n ? ' more' : ''} to learn its health, its hit and how to fight it.</p></div>`;
    return `<div class="guide">${head}
      <table><tr><td></td><td class="muted">Health</td><td class="muted">Hits for</td></tr>${where.map(([d, r]) => `<tr><td>${depths(r)[0].toUpperCase()}${depths(r).slice(1)}</td><td>${upTo(t.hp * hard(d), r)}</td><td>${upTo(t.dmg, r)}</td></tr>`).join('')}</table>
      ${ul(`${pace(t)}${t.ai === 'ranged' && !(t.fixed && t.spits) ? ` Shoots from up to ${t.range} tiles.` : ''} Notices you within ${t.detect}.`, ...tags(t).map((x) => `${x[0].toUpperCase()}${x.slice(1)}.`))}
      <div class="first"><b>How to fight it:</b> ${how}</div></div>`;
  }

  // ---- the change notes ----
  // The What's new page is CHANGELOG.md itself, read by the page: written
  // for players already, and one file cannot disagree with itself. Only the
  // Markdown it uses is known here: ## a version, **a heading**, - bullets
  // (two spaces in: one under another), and **bold** inside a line. A
  // version with no date is not out yet, and is left off.
  function notes(md) {
    const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    return md.replace(/\r/g, '').split(/^## /m).slice(1).map((part) => {
      const lines = part.split('\n'), h = /^([\w.]+) \((\d.*)\)$/.exec(lines[0].trim());
      if (!h) return null;
      // Wrapped lines are joined to the one they carry on.
      const items = [];
      for (const l of lines.slice(1)) {
        const b = /^( *)- (.*)$/.exec(l), last = items[items.length - 1];
        if (!l.trim()) items.push(null);
        else if (b) items.push({ deep: b[1] ? 2 : 1, t: b[2] });
        else if (last) last.t += ` ${l.trim()}`;
        else items.push({ deep: 0, t: l.trim() });
      }
      let html = '', deep = 0;
      const to = (d) => { while (deep < d) { html += '<ul>'; deep++; } while (deep > d) { html += '</ul>'; deep--; } };
      for (const x of items) {
        if (!x) continue;
        to(x.deep);
        const head = !x.deep && /^\*\*([^*]+)\*\*$/.exec(x.t);
        html += head ? `<h3>${esc(head[1])}</h3>` : x.deep ? `<li>${inline(x.t)}</li>` : `<p>${inline(x.t)}</p>`;
      }
      to(0);
      return { version: h[1], date: h[2], html };
    }).filter(Boolean);
  }

  const GUIDE = {
    notes, tags, pace, kindLine, BEASTS, need, knows, roster, bestiary,
    SECTIONS,
    // The sections this line may read, in order.
    open: (q) => SECTIONS.filter((x) => x.open(q)),
    of: (k) => SECTIONS.find((x) => x.k === k),
    first: (x) => x.first ? `<div class="first"><b>First:</b> ${x.first}</div>` : '',
  };
  if (typeof module !== 'undefined') module.exports = GUIDE; else root.GUIDE = GUIDE;
})(this);
