const test = require('node:test'), assert = require('node:assert/strict');
const { createRouter } = require('../../runtime/gear-plan/sources.ts');
const { computeNeeds } = require('../../runtime/gear-plan/needs.ts');
const { chooseFarmTarget } = require('../../runtime/gear-plan/farm.ts');
const { planMerchant, stepRequest } = require('../../runtime/gear-plan/merchant.ts');

// Rezept: orb = 8 seashell + 2 reefglass. Seashell droppt beim Crab, Reef Glass beim Crabx.
const mon = (id, hp, attack) => ({ id, hp, definition: { hp, attack, respawn: 1 }, spawnRecords: [{ map: 'main', count: 8 }] });
const router = () => createRouter({
  drops: (item) => item === 'seashell' ? [{ monsterId: 'crab', rate: 0.5 }] : item === 'reefglass' ? [{ monsterId: 'crabx', rate: 0.4 }] : [],
  bestiary: new Map([['crab', mon('crab', 400, 24)], ['crabx', mon('crabx', 4200, 240)]]),
  craft: { orb: { items: [[8, 'seashell'], [2, 'reefglass']] }, staff2: { items: [[1, 'staff'], [1, 'ess', 2]] } },
  shopPrice: () => null, dps: 10000, luck: 100, rollers: 1, goldPerHour: 1e6,
});

test('Router: vorhandene Zutaten gehen vom Bedarf ab, Farmziele nur fuer den Rest', () => {
  const r = router();
  const none = r('orb', 2);
  assert.deepEqual(none.targets.map((t) => [t.item, t.qty]), [['seashell', 16], ['reefglass', 4]]);
  const some = r('orb', 2, { seashell: 16, reefglass: 1 });
  assert.deepEqual(some.targets.map((t) => [t.item, t.qty]), [['reefglass', 3]]);
  assert.deepEqual(some.uses, { seashell: 16, reefglass: 1 });
  assert.ok(some.hours < none.hours);
  assert.match(some.text, /vorhanden/);
});
test('Router: alles da = Craft sofort moeglich, keine Farmziele', () => {
  const r = router()('orb', 2, { seashell: 17, reefglass: 5 });
  assert.equal((r.targets || []).length, 0);
  assert.equal(r.craftNow, 2);
});
test('Router: craftNow ist durch die knappste Zutat begrenzt und braucht alle Zutaten', () => {
  const r = router();
  assert.equal(r('orb', 3, { seashell: 17, reefglass: 5 }).craftNow, 2);
  assert.equal(r('orb', 3, { seashell: 17 }).craftNow || 0, 0);
});
test('Router: ohne Bestand und Zutaten mit Stufe unveraendert', () => {
  const r = router();
  assert.equal(r('orb', 1, {}).hours, r('orb', 1).hours);
  assert.equal(r('staff2', 1, { staff: 1, ess: 1 }).craftNow || 0, 0);
});

const plan = { id: 'p', name: 'P', source: 'user', classKey: 'mage', level: 1, gear: { orb: { name: 'orb', level: 0 } } };
const chr = { name: 'M', ctype: 'mage', level: 60, slots: {} };
const run = (stock) => computeNeeds({ characters: [chr], plans: [plan], assignments: [{ character: 'M', planId: 'p' }], stock, route: router(), maxHoursPerItem: 24 });

test('computeNeeds zieht Zutaten aus Bank und Inventar ab und meldet craftNow', () => {
  const r = run([{ name: 'seashell', level: 0, count: 10, where: 'Bank items0' }, { name: 'reefglass', level: 0, count: 5, where: 'EagleSell' }]);
  const e = r.shopping.find((s) => s.item === 'orb');
  assert.equal(e.craftNow, 1);
  assert.equal((e.route.targets || []).length, 0);
  assert.deepEqual(e.needs, { seashell: 8, reefglass: 2 });
});
test('Zutaten werden nicht doppelt gezaehlt: Teile, die am Slot gebraucht werden, bleiben Bestand fuer den Slot', () => {
  const two = { ...chr, name: 'N' };
  const res = computeNeeds({ characters: [chr, two], plans: [plan], assignments: [{ character: 'M', planId: 'p' }, { character: 'N', planId: 'p' }],
    stock: [{ name: 'seashell', level: 0, count: 8, where: 'Bank' }, { name: 'reefglass', level: 0, count: 2, where: 'Bank' }], route: router(), maxHoursPerItem: 24 });
  const e = res.shopping.find((s) => s.item === 'orb');
  assert.equal(e.qty, 2);
  assert.equal(e.craftNow, 1);
  assert.deepEqual(e.route.targets.map((t) => [t.item, t.qty]), [['seashell', 8], ['reefglass', 2]]);
});

test('Farm: Zutaten einer zu langen Craft-Route sind kein Farmziel', () => {
  const entry = (hours) => ({ item: 'orb', qty: 1, characters: ['M'], status: 'farm', maxLevel: 0, scrollHours: 0, hours,
    route: { kind: 'craft', hours, text: 'c', targets: [{ monsterId: 'crab', item: 'seashell', qty: 8, hours: 0.2, attack: 24, hp: 400 }] } });
  assert.equal(chooseFarmTarget([entry(572)], { maxHoursPerItem: 24, maxCraftRouteHours: 300 }).choice, null);
  assert.equal(chooseFarmTarget([entry(50)], { maxHoursPerItem: 24, maxCraftRouteHours: 300 }).choice.monsterId, 'crab');
  assert.equal(chooseFarmTarget([entry(572)], { maxHoursPerItem: 24 }).choice.monsterId, 'crab');
});

const st = (over = {}) => ({ merchantCharacter: 'S', characters: { S: { items: [] } }, bankSnapshot: { packs: {} }, autoCompounds: { S: [] }, roster: [{ name: 'M', online: true }], ...over });
const entry = (over = {}) => ({ item: 'orb', qty: 2, characters: ['M'], status: 'farm', maxLevel: 0, scrollHours: 0, hours: 5, craftNow: 2, needs: { seashell: 16, reefglass: 4 },
  route: { kind: 'craft', hours: 5, text: 'c' }, ...over });
test('Haendlerplan: Craft-Schritt, wenn alle Zutaten da sind, hoechstens 3 je Lauf', () => {
  const s = planMerchant([], st(), undefined, [entry({ craftNow: 7, qty: 9 })]);
  const c = s.filter((x) => x.kind === 'craft');
  assert.equal(c.length, 1); assert.equal(c[0].quantity, 3);
  const req = stepRequest(c[0]);
  assert.equal(req.path, '/party-api/merchant/order');
  assert.deepEqual(req.body, { crafts: [{ id: 'orb', quantity: 3, level: 0 }] });
});
test('Haendlerplan: kein Craft, wenn derselbe Auftrag schon laeuft oder kein Bedarf besteht', () => {
  assert.equal(planMerchant([], st({ merchantQueue: [{ order: { crafts: [{ id: 'orb', quantity: 1 }] } }] }), undefined, [entry()]).filter((x) => x.kind === 'craft').length, 0);
  assert.equal(planMerchant([], st({ merchantCurrent: { order: { crafts: [{ id: 'orb' }] } } }), undefined, [entry()]).filter((x) => x.kind === 'craft').length, 0);
  assert.equal(planMerchant([], st(), undefined, [entry({ craftNow: 0 })]).filter((x) => x.kind === 'craft').length, 0);
  assert.equal(planMerchant([], st(), undefined, [entry({ status: 'manual' })]).filter((x) => x.kind === 'craft').length, 0);
});
test('Haendlerplan: NPC-Verkauf von Zutaten wird auf den Bedarf begrenzt (keep), nie gesenkt', () => {
  const rule = { item: { name: 'reefglass', q: 5 }, createdAt: 1, keep: 0 };
  const s = planMerchant([], st({ autoNpcSales: { k: rule } }), undefined, [entry()]);
  const k = s.filter((x) => x.kind === 'keep');
  assert.equal(k.length, 1); assert.equal(k[0].keep, 4);
  assert.deepEqual(stepRequest(k[0]), { path: '/party-api/merchant/auto-npc-sale', body: { action: 'set', item: { name: 'reefglass', q: 5 }, keep: 4 } });
  assert.equal(planMerchant([], st({ autoNpcSales: { k: { ...rule, keep: 600 } } }), undefined, [entry()]).filter((x) => x.kind === 'keep').length, 0);
  assert.equal(planMerchant([], st({ autoNpcSales: { k: rule } }), undefined, [entry({ route: { kind: 'craft', hours: 900, text: 'c' }, hours: 900 })], { maxCraftRouteHours: 300 }).filter((x) => x.kind === 'keep').length, 0);
});

test('Reservierte Teile (Markierung, gesperrt, gebunden) zaehlen nicht als Zutaten-Bestand', () => {
  const res = run([{ name: 'seashell', level: 0, count: 90, where: 'EagleSell', reserved: true }, { name: 'reefglass', level: 0, count: 5, where: 'Bank' }]);
  const e = res.shopping.find((s) => s.item === 'orb');
  assert.equal(e.craftNow || 0, 0);
  assert.deepEqual(e.route.targets.map((t) => [t.item, t.qty]), [['seashell', 8]]);
});
test('readParty markiert Teile mit m, l oder b als reserviert', () => {
  const { readParty } = require('../../tools/eagle/gear-live.ts');
  const it = (extra) => ({ slot: 0, item: { name: 'seashell', q: 5, ...extra } });
  const state = { roster: [{ name: 'S', online: true }], characters: { S: { ctype: 'merchant', slots: {}, items: [it({ m: 'R' }), it({ l: 'x' }), it({ b: 1 }), it({})] } },
    characterSnapshots: {}, bank: { packs: { items0: [it({ m: 'R' }), it({})] } } };
  assert.deepEqual(readParty(state, { skills: {} }).stock.map((s) => !!s.reserved), [true, true, true, false, true, false]);
});

test('Kooperatives Monster mit niedrigem Angriff (Phoenix) ist eine Quelle, ein gefaehrliches (hoher Angriff) bleibt Boss', () => {
  const m = (id, hp, attack, extra = {}) => ({ id, hp, definition: { hp, attack, respawn: 32, ...extra }, spawnRecords: [{ map: 'main', count: 1 }] });
  const route = (monster) => createRouter({
    drops: () => [{ monsterId: monster, rate: 0.12 }],
    bestiary: new Map([['softcoop', m('softcoop', 160000, 125, { cooperative: true })], ['hardcoop', m('hardcoop', 160000, 900, { cooperative: true })], ['boss', m('boss', 160000, 125, { special: true })]]),
    craft: {}, shopPrice: () => null, dps: 10000, luck: 100, rollers: 3, goldPerHour: 1e6,
  })('earring', 10);
  assert.equal(route('softcoop').kind, 'drop');
  assert.equal(route('softcoop').targets[0].monsterId, 'softcoop');
  assert.notEqual(route('hardcoop').kind, 'drop');
  assert.notEqual(route('boss').kind, 'drop');
});

test('WTB-Auftrag ist keine verlaessliche Quelle: eine machbare Craft-Route geht vor, ein echtes Angebot nicht', () => {
  const mk = (label) => createRouter({
    drops: (i) => i === 'feather' ? [{ monsterId: 'bird', rate: 0.5 }] : [],
    bestiary: new Map([['bird', mon('bird', 400, 24)]]),
    craft: { boots: { items: [[20, 'feather']], cost: 120000 } },
    shopPrice: () => null, dps: 10000, luck: 100, rollers: 1, goldPerHour: 1e6,
    marketPrice: (i) => i === 'boots' ? { gold: label ? 100000 : 20000, level: 0, ...(label ? { label: 'WTB-Auftrag:' } : {}) } : null,
  });
  assert.equal(mk(true)('boots', 3).kind, 'craft', 'WTB verliert gegen den Craft');
  assert.equal(mk(false)('boots', 3).kind, 'market', 'ein echtes Angebot bleibt billiger');
  const only = createRouter({ drops: () => [], bestiary: new Map(), craft: {}, shopPrice: () => null, dps: 1, luck: 100, rollers: 1, goldPerHour: 1e6, marketPrice: () => ({ gold: 5, level: 0, label: 'WTB-Auftrag:' }) });
  assert.equal(only('x', 1).kind, 'market', 'ohne Alternative bleibt der WTB');
});

test('Phoenix ist eine Quelle (Patrouille ueber die Konsole)', () => {
  const r = createRouter({ drops: () => [{ monsterId: 'phoenix', rate: 0.12 }], bestiary: new Map([['phoenix', { id: 'phoenix', hp: 160000, definition: { hp: 160000, attack: 125, respawn: 32, cooperative: true }, spawnRecords: [{ map: 'main', count: 1 }] }]]),
    craft: {}, shopPrice: () => null, dps: 10000, luck: 100, rollers: 3, goldPerHour: 1e6 })('earring', 10);
  assert.equal(r.kind, 'drop');
});
test('Tinyp (Fairy) ist nie Quelle: kein regulaerer Farmweg, nur passive Jagd; Phoenix schon (Patrouille)', () => {
  for (const id of ['tinyp']) {
    const r = createRouter({ drops: () => [{ monsterId: id, rate: 0.12 }], bestiary: new Map([[id, { id, hp: 160000, definition: { hp: 160000, attack: 125, respawn: 32 }, spawnRecords: [{ map: 'main', count: 1 }] }]]),
      craft: {}, shopPrice: () => null, dps: 10000, luck: 100, rollers: 3, goldPerHour: 1e6 })('earring', 10);
    assert.notEqual(r.kind, 'drop', id);
  }
});

test('Tinyp (Fairy) ist nie Quelle: kein regulaerer Farmweg, nur passive Jagd; Phoenix schon (Patrouille)', () => {
  for (const id of ['tinyp']) {
    const r = createRouter({ drops: () => [{ monsterId: id, rate: 0.12 }], bestiary: new Map([[id, { id, hp: 160000, definition: { hp: 160000, attack: 125, respawn: 32 }, spawnRecords: [{ map: 'main', count: 1 }] }]]),
      craft: {}, shopPrice: () => null, dps: 10000, luck: 100, rollers: 3, goldPerHour: 1e6 })('earring', 10);
    assert.notEqual(r.kind, 'drop', id);
  }
});

test('Event-/Dungeon-/Exchange-Teile: kein erfundener Farmweg, der Weg steht als Text, Markt und Laden bleiben moeglich', () => {
  const mk = (extra = {}) => createRouter({
    drops: () => [{ monsterId: 'm', rate: 1e-9 }], bestiary: new Map([['m', mon('m', 400, 24)]]), craft: {}, shopPrice: () => null,
    dps: 10000, luck: 100, rollers: 3, goldPerHour: 1e6,
    special: (i) => i === 'ecape' ? { text: 'Event (Ostern): Fluffy Blanket' } : null, ...extra });
  const r = mk()('ecape', 1);
  assert.equal(r.kind, 'none'); assert.match(r.text, /Ostern/);
  assert.equal(mk()('other', 1).kind, 'drop', 'normale Teile bleiben unveraendert');
  assert.equal(mk({ marketPrice: () => ({ gold: 5e6, level: 0 }) })('ecape', 1).kind, 'market', 'ein Marktangebot bleibt ein Weg');
});

test('Gesperrte Monster (Tod, Sperrliste) fallen aus der Routenwahl: der Belt weicht auf das naechstbeste Monster aus', () => {
  const mk = (exclude) => createRouter({
    drops: () => [{ monsterId: 'mummy', rate: 0.0028, mapId: 'town', sourceType: 'zone' }, { monsterId: 'worm', rate: 0.00002, mapId: 'town', sourceType: 'zone' }],
    bestiary: new Map([['mummy', { ...mon('mummy', 12000, 420), spawnRecords: [{ map: 'town', count: 8 }] }], ['worm', { ...mon('worm', 2200, 360), spawnRecords: [{ map: 'town', count: 8 }] }]]),
    craft: {}, shopPrice: () => null, dps: 3668, luck: 338, rollers: 3, goldPerHour: 1e6, ...(exclude ? { exclude } : {}),
  })('belt', 10);
  assert.equal(mk().targets[0].monsterId, 'mummy');
  const r = mk((id) => id === 'mummy');
  assert.equal(r.kind, 'zone'); assert.equal(r.targets[0].monsterId, 'worm');
  assert.equal(mk(() => true).kind, 'none', 'ohne zulaessiges Monster keine Route');
});
