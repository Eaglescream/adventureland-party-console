const test = require('node:test'), assert = require('node:assert/strict');
const { levelCost, gradeAt } = require('../../runtime/gear-plan/levels.ts');
const tables = (kind, grades = [10, 11, 12, 13]) => ({
  upgrades: { 0: { 1: 0.5, 2: 0.25 } }, compounds: { 0: { 1: 0.5, 2: 0.25 } },
  grades: () => grades, kind: () => kind, scrollGold: () => 100,
});

test('gradeAt zaehlt erreichte Schwellen', () => {
  assert.equal(gradeAt([7, 9, 10, 12], 6), 0);
  assert.equal(gradeAt([7, 9, 10, 12], 7), 1);
  assert.equal(gradeAt([0, 0, 6, 7], 0), 2);
  assert.equal(gradeAt(undefined, 5), 0);
});
test('Upgrade +1: (Teil + Rolle) / Chance', () => {
  const r = levelCost(tables('upgrade'), 'x', 0, 1, 10, 100);
  assert.equal(r.hours, (10 + 1) / 0.5);
  assert.equal(r.copies, 2);
});
test('Upgrade +2 verkettet: (C1 + Rolle) / p2', () => {
  const r = levelCost(tables('upgrade'), 'x', 0, 2, 10, 100);
  assert.equal(r.hours, ((10 + 1) / 0.5 + 1) / 0.25);
  assert.equal(r.copies, 8);
});
test('Compound braucht drei Teile je Versuch', () => {
  const r = levelCost(tables('compound'), 'x', 0, 1, 10, 100);
  assert.equal(r.hours, (30 + 1) / 0.5);
  assert.equal(r.copies, 6);
});
test('vorhandenes Teil auf Stufe 0 spart Teile', () => {
  const t = tables('upgrade');
  const fresh = levelCost(t, 'x', 0, 1, 10, 100);
  const owned = levelCost(t, 'x', 0, 1, 10, 100, true);
  assert.equal(owned.hours, 1 + (0.5 * 11) / 0.5); // Rolle + (1-p)*(Teil+Rolle)/p
  assert.ok(owned.hours < fresh.hours);
  const own1 = levelCost(t, 'x', 1, 2, 10, 100, true);
  // F = Rolle + (1-p)*(C1+Rolle)/p ... = 1 + 0.75*(11/0.5 + 1)/0.25
  assert.ok(Math.abs(own1.hours - (1 + (0.75 * (11 / 0.5 + 1)) / 0.25)) < 1e-9, String(own1.hours));
  assert.ok(own1.hours < levelCost(t, 'x', 0, 2, 10, 100).hours);
});
test('ohne Tabelle, Rolle oder Art ist es nicht machbar', () => {
  assert.equal(levelCost(tables(null), 'x', 0, 2, 10, 100).feasible, false);
  assert.equal(levelCost({ ...tables('upgrade'), scrollGold: () => null }, 'x', 0, 1, 10, 100).feasible, false);
  assert.equal(levelCost(tables('upgrade'), 'x', 0, 5, 10, 100).feasible, false); // keine Chance fuer +3..+5
});
test('Stufe 0 als Ziel kostet nur das Grundteil', () => {
  const r = levelCost(tables('upgrade'), 'x', 0, 0, 10, 100);
  assert.deepEqual([r.hours, r.copies, r.feasible], [10, 1, true]);
  assert.equal(levelCost(tables('upgrade'), 'x', 2, 2, 10, 100, true).hours, 0);
});
