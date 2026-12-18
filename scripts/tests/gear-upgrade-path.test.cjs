const test = require('node:test'), assert = require('node:assert/strict');
const U = require('../../runtime/gear-plan/upgrade-path.ts');
const { stepChance } = require('../../runtime/gear-plan/worth.ts');
const close = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('Grundtabellen sind die Spieldaten (Stichprobe)', () => {
  assert.equal(U.UPGRADE_BASE[0][8], 0.15); assert.equal(U.UPGRADE_BASE[2][10], 0.015);
  assert.equal(U.COMPOUND_BASE[2][1], 0.8); assert.equal(U.COMPOUND_BASE[0][10], 0.05);
});
test('Compound Sucker Punch +0 -> +1: 80 % / 93,35 % Primling / 100 % Essence (Server-Vorschau)', () => {
  const s = { level_to: 1, base_chance: 0.8, item_grade: 2 };
  close(U.compoundChance(s, 0, { scroll_grade: 2, offering_grade: 0, primestack: 0 }).chance, 0.8);
  close(U.compoundChance(s, 0, { scroll_grade: 2, offering_grade: 1, primestack: 0 }).chance, 0.9335);
  close(U.compoundChance(s, 0, { scroll_grade: 2, offering_grade: 3, primestack: 0 }).chance, 1);
});
test('unser stepChance (worth.ts) und der Pfadrechner stimmen beim Compound mit Offering ueberein; ohne Offering kennt unser Modell keinen Grace-Bonus', () => {
  const tables = { kind: () => 'compound', grades: () => [0, 0, 6, 7], upgrades: {}, compounds: U.COMPOUND_BASE };
  const names = [null, 'offeringp', 'offering', 'offeringx'];
  for (const level of [0, 1, 2]) for (const og of [0, 1, 2, 3]) for (const grace of [0, 3, 6]) {
    const base = U.COMPOUND_BASE[2][level + 1]; // Teil mit Grenzen [0,0,6,7]: Qualitaet 2
    const mine = stepChance(tables, 'x', level, names[og], grace);
    const theirs = U.compoundChance({ level_to: level + 1, base_chance: base, item_grade: 2 }, grace / 3, { scroll_grade: 2, offering_grade: og, primestack: 0 }).chance;
    if (og > 0 || grace === 0) close(mine, theirs, 1e-9);
    else assert.ok(theirs > mine, `ohne Offering gibt der Rechner mit Grace mehr (${theirs} > ${mine})`);
  }
});
test('Plan: je Stufe ein Eintrag, Kosten wachsen, Gluecksslot ist nie teurer', () => {
  const costs = { priming: 5e6, scroll: [1000, 40000, 1.6e6, 3e8, 1e15], offering: [0, 5e6, 27.42e6, 6.5e8] };
  const item = { grades: [9, 10, 11, 12], cost: 3200 };
  const a = U.upgradePlan(item, 5, { costs, luckySlot: false }), b = U.upgradePlan(item, 5, { costs, luckySlot: true });
  assert.equal(a.length, 6);
  for (let i = 1; i < a.length; i++) assert.ok(a[i].cost >= a[i - 1].cost);
  assert.ok(b[5].cost <= a[5].cost + 1e-6, `${b[5].cost} <= ${a[5].cost}`);
  assert.equal(a[0].cost, 3200);
});
test('teure Stufen bekommen ein Offering, billige keines (guenstigster Weg)', () => {
  const costs = { priming: 5e6, scroll: [1000, 40000, 1.6e6, 3e8, 1e15], offering: [0, 5e6, 27.42e6, 6.5e8] };
  const cheap = U.upgradePlan({ grades: [7, 9, 10, 12], cost: 3200 }, 9, { costs, luckySlot: true });
  assert.ok(cheap.every((s) => s.offering_grade === 0), 'billiges Teil: nie ein Offering ' + JSON.stringify(cheap.map((s) => s.offering_grade)));
  const dear = U.upgradePlan({ grades: [7, 9, 10, 12], cost: 2e9 }, 9, { costs, luckySlot: true });
  assert.ok(dear.slice(5).some((s) => s.offering_grade > 0), 'teures Teil: Offering auf hohen Stufen ' + JSON.stringify(dear.map((s) => s.offering_grade)));
});
test('Ultimate-Rolle zerstoert das Teil nicht: Grundteil zaehlt nur einmal', () => {
  const costs = { priming: 1e15, scroll: [1e15, 1e15, 1e15, 1e15, 1000], offering: [0, 1e15, 1e15, 1e15] };
  const item = { grades: [0, 1, 2, 3], cost: 5e6 };
  const plan = U.upgradePlan(item, 2, { costs, luckySlot: false });
  assert.equal(plan[2].scroll_grade, 4);
  assert.ok(plan[2].cost < 5e6 + 1e6, `Kosten ${plan[2].cost}`);
});
test('Compound-Pfad: drei Teile je Klick, Kosten wachsen mit der Stufe', () => {
  const costs = { priming: 5e6, scroll: [6400, 240000, 9200000, 1840000000, 1e15], offering: [0, 5e6, 27.42e6, 6.5e8] };
  const plan = U.compoundPlan({ grades: [3, 5, 6, 7], cost: 1000 }, 3, { costs });
  assert.equal(plan.length, 4);
  assert.ok(plan[3].cost > plan[2].cost && plan[2].cost > plan[1].cost);
  assert.ok(plan[1].cost >= 3 * 1000, 'mindestens drei Grundteile');
});

const BASE = { priming: 5e6, scroll: [1000, 40000, 1.6e6, 3e8, 1e15], offering: [0, 5e6, 27.42e6, 6.5e8] };
test('Gluecksslot veraendert die angezeigte Chance nicht, nur die erwartete (EV)', () => {
  const costs = { priming: 5e6, scroll: [1000, 40000, 1.6e6, 3e8, 1e15], offering: [0, 5e6, 27.42e6, 6.5e8] };
  const item = { grades: [9, 10, 11, 12], cost: 3200 };
  const a = U.upgradePlan(item, 6, { costs, luckySlot: false }), b = U.upgradePlan(item, 6, { costs, luckySlot: true });
  for (let i = 1; i < a.length; i++) { close(a[i].chance, b[i].chance, 1e-9); assert.ok(b[i].evChance >= b[i].chance - 1e-12); }
});
test('Failstack-/Primestack-Tabellen: endlich, Kosten wachsen mit dem Stapel', () => {
  const c = U.stacksCalculate(BASE);
  assert.ok(c.failstack.length > 10 && c.primestack.length > 10);
  const fs = c.failstack[8]; // Stufe 8
  assert.equal(fs[0].cost, 0);
  for (let j = 1; j <= 6; j++) assert.ok(fs[j].cost >= fs[j - 1].cost && Number.isFinite(fs[j].cost), `j=${j} ${fs[j].cost}`);
  for (let i = 1; i < 6; i++) assert.ok(c.primestack[i].cost >= c.primestack[i - 1].cost);
});
test('mit Stapeln wird ein teures Teil nicht teurer (Pfadsuche waehlt Stapel nur, wenn sie sich lohnen)', () => {
  const item = { grades: [7, 9, 10, 12], cost: 2e9 };
  const plain = U.upgradePlan(item, 9, { costs: BASE, luckySlot: true });
  const stacked = U.upgradePlan(item, 9, { costs: U.stacksCalculate(BASE), luckySlot: true });
  assert.ok(stacked[9].cost <= plain[9].cost + 1e-6, `${stacked[9].cost} <= ${plain[9].cost}`);
});
test('Start mitten im Pfad: nur die Stufen darueber werden geplant, Stufenzaehlung stimmt', () => {
  const item = { grades: [9, 10, 11, 12], cost: 40e6 };
  const plan = U.upgradePlan(item, 9, { costs: BASE, luckySlot: true, startLevel: 7 });
  assert.equal(plan.length, 3); assert.equal(plan[0].level_to, 7); assert.equal(plan[2].level_to, 9); assert.equal(plan[0].cost, 40e6);
});
test('Break-even-Preis: Kosten nach Steuer', () => {
  assert.equal(U.breakEvenAsk(1000), 1026); assert.equal(U.breakEvenAsk(1000, 0), 1000);
});

// Server-Wahrheit (Merchant-Vorschau am 18.12.2026, `upgrade` mit calculate): wshield +8 -> +9, Rolle scroll1, Teil-Grace 1,8.
// Die Vorschau enthaelt auch die persoenliche Grace des Spielers; gefittet ergibt sich eine wirksame Grace von 3,478.
const SERVER = { none: 0.07011084735810798, offeringp: 0.12852456872493395, offering: 0.14162948246992074 };
test('Upgrade-Chance stimmt mit der Server-Vorschau ueberein (Wshield +8 -> +9)', () => {
  const st = { level_to: 9, base_chance: U.UPGRADE_BASE[0][9], item_grade: 1 };
  for (const [name, og] of [['none', 0], ['offeringp', 1], ['offering', 2]]) {
    const r = U.upgradeChance(st, 3.478, { scroll_grade: 1, offering_grade: og, priming: 0, failstack: 0, primestack: 0 }, { luckySlot: false, serverUgrace: false });
    close(r.chance, SERVER[name], 2e-4);
  }
});
test('stepChance (Haendlerentscheidung) nutzt dieselbe Formel und die angeborene Zeile der Tabelle', () => {
  const { stepChance } = require('../../runtime/gear-plan/worth.ts');
  const tables = { kind: () => 'upgrade', grades: () => [7, 9, 10, 12], upgrades: U.UPGRADE_BASE, compounds: U.COMPOUND_BASE };
  // Ohne bekannte Grace: Zeile 0 (angeboren), nicht Zeile 1 (Qualitaet der aktuellen Stufe): 7,0 % statt 6,6 %
  const p = stepChance(tables, 'wshield', 8, null);
  close(p, 0.07, 1e-3); assert.ok(p > 0.0695, 'angeborene Zeile 0 (7 %), nicht Zeile 1 (6,6 %): ' + p);
  // Mit der wirksamen Grace trifft es den Server auch mit Offering
  close(stepChance(tables, 'wshield', 8, 'offeringp', 3.478), SERVER.offeringp, 2e-4);
  close(stepChance(tables, 'wshield', 8, 'offering', 3.478), SERVER.offering, 2e-4);
});
