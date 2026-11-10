const test = require('node:test'), assert = require('node:assert/strict');
const { computeNeeds } = require('../../runtime/gear-plan/needs.ts');
const { createRouter } = require('../../runtime/gear-plan/sources.ts');

const plan = { id: 'p', name: 'P', source: 'user', classKey: 'rogue', level: 1, gear: {
  ring1: { name: 'suckerpunch', level: 1 }, ring2: { name: 'suckerpunch', level: 1 },
  belt: { name: 'dexbelt', level: 2 }, cape: { name: 'cape', level: 4, any: [{ name: 'ecape', level: 4 }] },
  amulet: { name: 'dexamulet', level: 2, minCharLevel: 80 }, orb: { name: 'x', level: 0, ignore: true } } };
const chr = { name: 'R', ctype: 'rogue', level: 60, slots: { ring1: { name: 'suckerpunch', level: 1 }, belt: { name: 'dexbelt', level: 0 } } };
const route = (item, qty = 1) => item === 'cape' ? { kind: 'drop', hours: 5 * qty, text: 'c' } : item === 'suckerpunch' ? { kind: 'drop', hours: 40 * qty, text: 's' }
  : item === 'ecape' ? { kind: 'none', hours: Infinity, text: '-' } : { kind: 'none', hours: Infinity, text: '-' };
const run = (stock) => computeNeeds({ characters: [chr], plans: [plan], assignments: [{ character: 'R', planId: 'p' }], stock, route, maxHoursPerItem: 24 });
const row = (res, slot) => res.rows.find((r) => r.slot === slot);

test('getragenes ausreichendes Teil zaehlt als ok, ignorierte und spaete Slots werden nicht beschafft', () => {
  const r = run([]);
  assert.equal(row(r, 'ring1').status, 'ok');
  assert.equal(row(r, 'orb').status, 'ignored');
  assert.equal(row(r, 'amulet').status, 'later');
});
test('Bestand mit passender Stufe: anlegen, nichts farmen', () => {
  const r = run([{ name: 'suckerpunch', level: 1, count: 1, where: 'Bank' }]);
  assert.equal(row(r, 'ring2').status, 'have');
  assert.ok(!r.shopping.some((s) => s.item === 'suckerpunch'));
});
test('Bestand mit zu niedriger Stufe: upgrade statt neu farmen', () => {
  const r = run([{ name: 'suckerpunch', level: 0, count: 1, where: 'Bank' }, { name: 'dexbelt', level: 1, count: 1, where: 'Bank' }]);
  assert.equal(row(r, 'ring2').status, 'upgrade');
  assert.equal(row(r, 'belt').status, 'upgrade');
});
test('ein Bestandsteil wird nur einmal vergeben', () => {
  const two = { ...plan, gear: { ring1: { name: 'suckerpunch', level: 1 }, ring2: { name: 'suckerpunch', level: 1 } } };
  const r = computeNeeds({ characters: [{ ...chr, slots: {} }], plans: [two], assignments: [{ character: 'R', planId: 'p' }],
    stock: [{ name: 'suckerpunch', level: 1, count: 1, where: 'Bank' }], route, maxHoursPerItem: 24 });
  assert.deepEqual(r.rows.filter((x) => x.slot.startsWith('ring')).map((x) => x.status).sort(), ['farm', 'have']);
});
test('Alternativen: die schnellere Route gewinnt', () => {
  const r = run([]);
  assert.equal(row(r, 'cape').item, 'cape');
  assert.equal(row(r, 'cape').status, 'farm');
});
test('gleiche Teile werden zusammengefasst und lange Routen bleiben farm (keine Zeitgrenze)', () => {
  const r = run([]);
  const sp = r.shopping.find((s) => s.item === 'suckerpunch');
  assert.equal(sp.qty, 1); // ring1 getragen, ring2 fehlt
  assert.equal(sp.status, 'farm'); // 40 h: keine Zeitgrenze
  assert.equal(r.shopping.find((s) => s.item === 'dexbelt').status, 'manual');
  assert.equal(r.farmHours, 45); // alle Routen zaehlen, keine Zeitgrenze
});
test('Router: Craft summiert Zutaten, Laden schlaegt langsamen Drop', () => {
  const rt = createRouter({
    drops: (i) => i === 'ore' ? [{ monsterId: 'm', monsterName: 'M', rate: 0.01 }] : [],
    bestiary: new Map([['m', { id: 'm', hp: 100, definition: { respawn: 1, hp: 100 }, spawnRecords: [{ map: 'main', count: 5 }] }]]),
    craft: { sword: { cost: 1000, items: [[2, 'ore']] } }, shopPrice: (i) => i === 'rope' ? 100 : null,
    dps: 100, luck: 100, rollers: 1, goldPerHour: 1e6,
  });
  const s = rt('sword');
  assert.equal(s.kind, 'craft');
  assert.ok(s.hours > rt('ore', 2).hours);
  assert.equal(rt('rope').kind, 'npc');
  assert.equal(rt('unknown').kind, 'none');
});

test('Router: Tiny Crab schlaegt Huge Crab fuer Suckerpunch (echte Werte)', () => {
  const sp = (id, hp, respawn, count, rate) => [id, { id, hp, definition: { hp, respawn }, spawnRecords: [{ map: 'main', count }] }];
  const rt = createRouter({
    drops: () => [{ monsterId: 'crab', monsterName: 'Tiny Crab', rate: 2e-7 }, { monsterId: 'crabx', monsterName: 'Huge Crab', rate: 4e-7 }],
    bestiary: new Map([sp('crab', 400, 0.64, 8), sp('crabx', 4200, 4, 5)]),
    craft: {}, shopPrice: () => null, dps: 3212, luck: 144, rollers: 3, goldPerHour: 3.8e6,
  });
  assert.match(rt('suckerpunch').text, /^Tiny Crab/);
});

test('Router: Markt schlaegt langsamen Drop, Saisonhinweis wird angehaengt', () => {
  const rt = createRouter({
    drops: () => [{ monsterId: 'm', monsterName: 'M', rate: 1e-9 }],
    bestiary: new Map([['m', { id: 'm', hp: 100, definition: { respawn: 1, hp: 100 }, spawnRecords: [{ map: 'main', count: 5 }] }]]),
    craft: {}, shopPrice: () => null, dps: 100, luck: 100, rollers: 1, goldPerHour: 1e6,
    marketPrice: (i) => i === 'ecape' ? { gold: 75e6, level: 7 } : null,
    seasonal: (i) => i === 'ecape' ? 'Saisonteil' : null,
  });
  const r = rt('ecape');
  assert.equal(r.kind, 'market');
  assert.equal(r.hours, 75);
  assert.ok(r.notes.includes('Saisonteil'));
});
test('Router: mehr gleichzeitige Ziele machen schwache Monster schneller, starke bleiben bei einem Ziel', () => {
  const mk = (parallel, hp = 100) => createRouter({
    drops: () => [{ monsterId: 'm', monsterName: 'M', rate: 0.001 }], parallel,
    bestiary: new Map([['m', { id: 'm', hp, definition: { respawn: 1, hp }, spawnRecords: [{ map: 'main', count: 8 }] }]]),
    craft: {}, shopPrice: () => null, dps: 2000, luck: 100, rollers: 1, goldPerHour: 1e6,
  });
  assert.ok(mk(8)('x').hours < mk(1)('x').hours);
  assert.equal(mk(8, 40000)('x').hours, mk(1, 40000)('x').hours);
});

test('Router: gemessene Rate ersetzt die Schaetzung und wird so benannt', () => {
  const mk = (measuredKph) => createRouter({
    drops: () => [{ monsterId: 'm', monsterName: 'M', rate: 0.001 }], measuredKph,
    bestiary: new Map([['m', { id: 'm', hp: 4000, definition: { respawn: 1, hp: 4000 }, spawnRecords: [{ map: 'main', count: 8 }] }]]),
    craft: {}, shopPrice: () => null, dps: 2000, luck: 100, rollers: 1, goldPerHour: 1e6,
  });
  const est = mk(undefined)('x'), real = mk(() => ({ perHour: 50000, kills: 900 }))('x');
  assert.match(est.text, /geschaetzt/);
  assert.match(real.text, /50\.000 Kills\/h \(gemessen\)/);
  assert.ok(real.hours < est.hours);
});

test('Keine Zeitgrenze: Status ist unabhaengig von Marktwert und Dauer', () => {
  const sp = { id: 'p', name: 'P', source: 'user', classKey: 'rogue', level: 1, gear: { ring1: { name: 'suckerpunch', level: 0 } } };
  const run = (marketHours) => computeNeeds({ characters: [{ name: 'R', ctype: 'rogue', level: 60, slots: {} }], plans: [sp], assignments: [{ character: 'R', planId: 'p' }],
    stock: [], route: () => ({ kind: 'drop', hours: 61, text: 't' }), maxHoursPerItem: 24, marketHours });
  assert.equal(run(undefined).rows.find((r) => r.slot === 'ring1').status, 'farm');
  assert.equal(run(() => null).rows.find((r) => r.slot === 'ring1').status, 'farm');
  assert.equal(run(() => 368).rows.find((r) => r.slot === 'ring1').status, 'farm');
});

const levelPlan = { id: 'p', name: 'P', source: 'user', classKey: 'rogue', level: 1, gear: { ring1: { name: 'suckerpunch', level: 1 } } };
// Der Ring wird schon getragen (Stufe 0): das gewollte Teil liegt im Slot, jetzt zaehlt die Stufe. (Bei leerem Slot kommt erst das Teil selbst.)
const levelRun = (extra) => computeNeeds({ characters: [{ name: 'R', ctype: 'rogue', level: 60, slots: { ring1: { name: 'suckerpunch', level: 0 } } }], plans: [levelPlan], assignments: [{ character: 'R', planId: 'p' }],
  stock: [], route: (item, qty = 1) => ({ kind: 'drop', hours: 10 * qty, text: 't' }), maxHoursPerItem: 1000, ...extra });
const ringRow = (r) => r.rows.find((x) => x.slot === 'ring1');

test('Stufen: erwartete Grundteile vervielfachen die Menge, Schriftrollen kommen als Stunden dazu', () => {
  const r = levelRun({ levelCost: () => ({ copies: 3.75, scrollHours: 2, kind: 'compound', feasible: true }) });
  const e = r.shopping.find((s) => s.item === 'suckerpunch');
  assert.equal(e.qty, 4);
  assert.equal(e.hours, 40 + 2);
  assert.equal(e.scrollHours, 2);
});
test('Stufe ohne Upgrade/Compound-Weg: manual', () => {
  const r = levelRun({ levelCost: () => ({ copies: Infinity, scrollHours: Infinity, kind: null, feasible: false }) });
  assert.equal(ringRow(r).status, 'manual');
});
test('Direktkauf auf Zielstufe schlaegt den Weg ueber viele Teile', () => {
  const r = levelRun({ levelCost: () => ({ copies: 50, scrollHours: 5, kind: 'compound', feasible: true }), directBuy: () => ({ hours: 100, gold: 3.8e8, level: 1 }) });
  const e = r.shopping.find((s) => s.item === 'suckerpunch');
  assert.equal(e.route.kind, 'market');
  assert.equal(e.hours, 100);
  const farm = levelRun({ levelCost: () => ({ copies: 5, scrollHours: 1, kind: 'compound', feasible: true }), directBuy: () => ({ hours: 100, gold: 3.8e8, level: 1 }) });
  assert.equal(farm.shopping.find((s) => s.item === 'suckerpunch').route.kind, 'drop');
});
test('Bestandsteil mit niedriger Stufe: nur die fehlenden Teile und Rollen werden beschafft', () => {
  const r = levelRun({ stock: [{ name: 'suckerpunch', level: 0, count: 1, where: 'Bank' }], levelCost: () => ({ copies: 2.75, scrollHours: 3, kind: 'compound', feasible: true }) });
  assert.equal(ringRow(r).status, 'upgrade');
  const e = r.shopping.find((s) => s.item === 'suckerpunch');
  assert.equal(e.qty, 3);
  assert.equal(e.scrollHours, 3);
});

test('Dauer und Marktwert aendern den Status nicht', () => {
  const run = (marketHours) => levelRun({ levelCost: () => ({ copies: 7, scrollHours: 0, kind: 'compound', feasible: true }), maxHoursPerItem: 24, marketHours });
  assert.equal(run(() => 105).shopping.find((s) => s.item === 'suckerpunch').status, 'farm'); // 70 h <= 7 x 105 h
  assert.equal(run(() => 5).shopping.find((s) => s.item === 'suckerpunch').status, 'farm');
});
test('Uebergangsteil fuer leeren Slot aus dem Bestand, hoechste Stufe zuerst; belegter Slot bekommt keins',()=>{
 const {computeNeeds}=require('../../runtime/gear-plan/needs.ts');
 const plan={id:'p',name:'p',source:'user',classKey:'priest',level:1,gear:{earring1:{name:'cearring',level:3},earring2:{name:'cearring',level:3},amulet:{name:'intamulet',level:4}}};
 const r=computeNeeds({characters:[{name:'H',ctype:'priest',level:60,slots:{amulet:{name:'skullamulet',level:3}}}],plans:[plan],assignments:[{character:'H',planId:'p'}],
  stock:[{name:'intearring',level:1,count:1,where:'S'},{name:'intearring',level:2,count:1,where:'S'},{name:'intearring',level:0,count:1,where:'S'}],route:()=>({kind:'none',hours:0,text:''}),maxHoursPerItem:24,
  fitsSlot:(item)=>item==='intearring'});
 const e1=r.rows.find(x=>x.slot==='earring1'),e2=r.rows.find(x=>x.slot==='earring2'),am=r.rows.find(x=>x.slot==='amulet');
 assert.equal(e1.interim.level,2);assert.equal(e2.interim.level,1);assert.equal(am.interim,undefined);
});
test('Router: ohne ausdrueckliche Untergrenze ist auch ein langsames Monster eine Quelle, mit Untergrenze nicht', () => {
  const mk = (minKillsPerHour) => createRouter({
    drops: (i) => i === 'ore' ? [{ monsterId: 'slow', monsterName: 'Slow', rate: 0.5 }] : [],
    bestiary: new Map([['slow', { id: 'slow', hp: 100000, definition: { respawn: 1, hp: 100000 }, spawnRecords: [{ map: 'main', count: 5 }] }]]),
    craft: {}, shopPrice: () => null, dps: 100, luck: 100, rollers: 1, goldPerHour: 1e6, parallel: 1, minKillsPerHour,
  });
  assert.equal(mk(undefined)('ore').kind, 'drop');
  assert.equal(mk(1e9)('ore').kind, 'none');
  assert.match(mk(1e9)('ore').text, /Kills\/h/);
});

test('Bestand geht zuerst an den Charakter mit dem niedrigsten Getragenen, nicht an den mit dem hoechsten', () => {
  const p = { id: 'q', name: 'Q', source: 'user', classKey: 'rogue', level: 1, gear: { pants: { name: 'pants', level: 9 } } };
  const a = { name: 'HIGH', ctype: 'rogue', level: 60, slots: { pants: { name: 'pants', level: 8 } } };
  const b = { name: 'LOW', ctype: 'rogue', level: 60, slots: { pants: { name: 'pants', level: 6 } } };
  const r = computeNeeds({ characters: [a, b], plans: [p], assignments: [{ character: 'HIGH', planId: 'q' }, { character: 'LOW', planId: 'q' }],
    stock: [{ name: 'pants', level: 7, count: 1, where: 'M' }], route: () => ({ kind: 'none', hours: Infinity, text: '-' }), maxHoursPerItem: 24 });
  assert.equal(r.rows.find((x) => x.character === 'LOW' && x.slot === 'pants').stock?.level, 7);
  assert.equal(r.rows.find((x) => x.character === 'HIGH' && x.slot === 'pants').stock, undefined);
});

test('Router: Zufallstausch ueber Kiste oder Edelstein ist keine Quelle, ein echter Drop schon', () => {
  const bestiary = new Map([['m', { id: 'm', hp: 100, definition: { respawn: 1, hp: 100 }, spawnRecords: [{ map: 'main', count: 5 }] }]]);
  const mk = (path) => createRouter({
    drops: () => [{ monsterId: 'm', monsterName: 'M', rate: 0.01, acquisitionPath: path }],
    bestiary, craft: {}, shopPrice: () => null, dps: 100, luck: 100, rollers: 1, goldPerHour: 1e6,
  });
  assert.equal(mk(['gem1', 'weaponbox', 'firestaff'])('firestaff').kind, 'none');
  assert.notEqual(mk(['open', 'statbelt', 'intbelt'])('intbelt').kind, 'none');
  assert.notEqual(mk(['firestaff'])('firestaff').kind, 'none');
});

test('Router: ohne aktives Angebot zaehlt der eigene Kaufauftrag (WTB) als Markt-Route', () => {
  const rt = createRouter({ drops: () => [], bestiary: new Map(), craft: { firestaff: { cost: 20000, items: [[1, 'essenceoffire']] } }, shopPrice: () => null,
    marketPrice: (i) => i === 'firestaff' ? { gold: 606375, level: 0, label: 'WTB-Auftrag:' } : null, dps: 100, luck: 100, rollers: 1, goldPerHour: 3.8e6 });
  const r = rt('firestaff');
  assert.equal(r.kind, 'market');
  assert.match(r.text, /^WTB-Auftrag: 606\.375/);
});

// Vorrang: erst das gewollte Teil beschaffen und anlegen (egal welche Stufe), dann Stufe fuer Stufe (naechster Wert-Sprung).
const stepPlan = { id: 'p', name: 'P', source: 'user', classKey: 'rogue', level: 1, gear: { shoes: { name: 'wingedboots', level: 9 } } };
const stepRun = (worn, extra) => computeNeeds({ characters: [{ name: 'R', ctype: 'rogue', level: 60, slots: { shoes: worn } }], plans: [stepPlan], assignments: [{ character: 'R', planId: 'p' }],
  stock: [], route: (item, qty = 1) => ({ kind: 'drop', hours: qty, text: 't' }), maxHoursPerItem: 1000,
  levelCost: (item, from, to) => ({ copies: Math.pow(3, to - from), scrollHours: 0, kind: 'upgrade', feasible: true }), ...extra });
const shoeRow = (r) => r.rows.find((x) => x.slot === 'shoes');
test('Ohne Wertfunktion und mit falschem Getragenen: erst das Teil selbst beschaffen (Stufe 0), Planziel bleibt sichtbar', () => {
  const r = stepRun({ name: 'shoes', level: 7 }, {});
  assert.equal(shoeRow(r).level, 0); assert.equal(shoeRow(r).planLevel, 9);
  assert.equal(r.shopping.find((s) => s.item === 'wingedboots').qty, 1);
});
test('Richtiges Teil getragen: Ziel ist die erste Stufe mit Mehrwert, das Planziel bleibt sichtbar', () => {
  const calls = [];
  const r = stepRun({ name: 'wingedboots', level: 0 }, { usefulLevel: (row, item, from, wish) => { calls.push([item, from, wish]); return 4; } });
  assert.equal(shoeRow(r).level, 4); assert.equal(shoeRow(r).planLevel, 9);
  assert.deepEqual(calls[0], ['wingedboots', 1, 9]);
});
test('Bestand des richtigen Teils unter dem Ziel, falsches Getragenes: Bestand wird angelegt, ohne vorher hochzustufen', () => {
  const r = stepRun({ name: 'shoes', level: 7 }, { stock: [{ name: 'wingedboots', level: 1, count: 1, where: 'M' }], usefulLevel: () => 4 });
  const row = shoeRow(r);
  assert.equal(row.status, 'upgrade'); assert.equal(row.level, 1); assert.equal(row.planLevel, 9);
});
test('Bestand des richtigen Teils, richtiges Getragenes: Stufe fuer Stufe bis zum naechsten Mehrwert', () => {
  const r = stepRun({ name: 'wingedboots', level: 1 }, { stock: [{ name: 'wingedboots', level: 2, count: 1, where: 'M' }], usefulLevel: (row, item, from) => (from <= 4 ? 4 : 9) });
  const row = shoeRow(r);
  assert.equal(row.level, 4); assert.equal(row.planLevel, 9);
});
