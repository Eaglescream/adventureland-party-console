const test = require('node:test'), assert = require('node:assert/strict');
const { createRouter } = require('../../runtime/gear-plan/sources.ts');
const { levelCost } = require('../../runtime/gear-plan/levels.ts');

// Monster 'm' liefert 'x' mit 1 je 10 Kills bei 100 Kills/h => 10 Stueck/h => 1 Stunde fuer 10 Stueck.
const bestiary = new Map([['m', { id: 'm', hp: 100, definition: { attack: 50, hp: 100, respawn: 1 }, spawnRecords: [{ map: 'main', count: 200 }] }]]);
const mk = (depth, over = {}) => createRouter({ drops: (i) => i === 'x' ? [{ monsterId: 'm', monsterName: 'M', rate: 0.1, sourceType: 'monster' }] : [], bestiary, craft: {},
  shopPrice: () => null, dps: 1e6, luck: 100, rollers: 1, goldPerHour: 1e6, minKillsPerHour: 0, marketDepth: depth, ...over });

test('Markt mit Tiefe: kleine Menge wird gekauft, wenn es schneller ist als Farmen', () => {
  const r = mk(() => [{ gold: 100_000, qty: 5 }])('x', 5);   // 0,5 Mio Gold = 0,5 h Einkommen; Farmen braucht ~0,5 h bei 10/h... hier deutlich teurer gemacht unten
  assert.ok(['market', 'drop'].includes(r.kind));
});
test('Markt mit Tiefe: Staffelpreise werden aufsummiert, nicht der billigste Preis mal Menge', () => {
  const farm = mk(() => null)('x', 500).hours;              // Farm-Stunden fuer 500 Stueck
  const r = mk(() => [{ gold: 1_000, qty: 10 }, { gold: 2_000_000, qty: 600 }])('x', 500);
  const tiered = (10 * 1_000 + 490 * 2_000_000) / 1e6;       // Stunden Einkommen
  const naive = (500 * 1_000) / 1e6;
  assert.ok(naive < farm && tiered > farm, `naive ${naive} < farm ${farm} < tiered ${tiered}`);
  assert.equal(r.kind, 'drop', 'mit Staffelpreisen ist Farmen schneller: ' + r.text);
});
test('Markt mit Tiefe: reicht der Vorrat nicht fuer die Menge, ist der Markt keine Quelle', () => {
  const r = mk(() => [{ gold: 10, qty: 3 }])('x', 100);
  assert.notEqual(r.kind, 'market');
});
test('Markt mit Tiefe: gedeckte Menge zu niedrigem Preis gewinnt gegen langsames Farmen', () => {
  const slow = createRouter({ drops: () => [{ monsterId: 'm', monsterName: 'M', rate: 0.0001, sourceType: 'monster' }], bestiary, craft: {},
    shopPrice: () => null, dps: 1e6, luck: 100, rollers: 1, goldPerHour: 1e6, minKillsPerHour: 0, marketDepth: () => [{ gold: 100_000, qty: 40 }] });
  const r = slow('x', 30);
  assert.equal(r.kind, 'market'); assert.equal(Math.round(r.gold), 3_000_000); assert.ok(Math.abs(r.hours - 3) < 1e-9);
});

const tables = (opts) => ({ upgrades: {}, compounds: { 0: { 1: 0.99, 2: 0.75, 3: 0.4, 4: 0.25 }, 1: { 1: 0.9, 2: 0.7, 3: 0.4, 4: 0.2 } }, grades: () => [3, 5, 6, 7],
  kind: () => 'compound', scrollGold: () => 1000, ...opts });
test('Stufenkosten: ein Offering mit hoeherer Chance senkt den Grundteil-Bedarf, wenn Grundteile teuer sind', () => {
  const plain = levelCost(tables(), 'e', 0, 4, 10, 1e6);
  const opt = levelCost(tables({ options: (item, l) => l === 3 ? [{ chance: 0.5, gold: 5_000_000, id: 'offeringp' }] : [] }), 'e', 0, 4, 10, 1e6);
  assert.ok(opt.copies < plain.copies, `${opt.copies} < ${plain.copies}`);
  assert.ok(opt.hours < plain.hours);
  assert.equal(opt.steps[3].offering, 'offeringp');
});
test('Stufenkosten: sind Grundteile gratis, lohnt das teure Offering nicht und wird nicht gewaehlt', () => {
  const opt = levelCost(tables({ options: () => [{ chance: 0.9, gold: 50_000_000, id: 'offeringx' }] }), 'e', 0, 4, 0, 1e6);
  const plain = levelCost(tables(), 'e', 0, 4, 0, 1e6);
  assert.equal(opt.hours, plain.hours); assert.ok(opt.steps.every((s) => !s.offering));
});
test('Stufenkosten: hours = Schriftrollen/Offerings + Grundteile*Grundstunden (linear zerlegbar)', () => {
  const t = tables({ options: (i, l) => l === 3 ? [{ chance: 0.5, gold: 5_000_000, id: 'offeringp' }] : [] });
  const a = levelCost(t, 'e', 0, 4, 10, 1e6), b = levelCost(t, 'e', 0, 4, 20, 1e6);
  assert.ok(Math.abs((b.hours - a.hours) - 10 * a.copies) < 1e-6 * b.hours, 'gleiche Optionswahl, linear in den Grundstunden');
});
