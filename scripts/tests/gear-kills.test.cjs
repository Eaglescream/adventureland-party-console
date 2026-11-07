const test = require('node:test'), assert = require('node:assert/strict');
const { addWindow, measuredKph } = require('../../runtime/gear-plan/kills.ts');
const M = 600_000, H = 3600_000;
const build = (list) => list.reduce((l, [i, par, counts]) => addWindow(l, i * M, M, par, counts), { windows: [] });

test('ohne Messung kein Wert', () => {
  assert.equal(measuredKph({ windows: [] }, 'crab', 5, 0), null);
  assert.equal(measuredKph(build([[1, 5, { crab: 10 }]]), 'crab', 5, M), null); // unter der Mindestmenge
});
test('Rate = Kills je Stunde im aktiven Fenster', () => {
  const l = build([[1, 5, { crab: 3000 }], [2, 5, { crab: 3000 }]]);
  const m = measuredKph(l, 'crab', 5, 2 * M);
  assert.ok(Math.abs(m.perHour - 18000) < 1);
});
test('An- und Auslauf einer Jagd verwaessern den Wert nicht', () => {
  const l = build([[1, 5, { crab: 400 }], [2, 5, { crab: 3000 }], [3, 5, { crab: 3000 }], [4, 5, { crab: 3000 }], [5, 5, { crab: 500 }]]);
  const m = measuredKph(l, 'crab', 5, 5 * M);
  assert.ok(Math.abs(m.perHour - 18000) < 1, String(m.perHour));
});
test('neue Gruppenstaerke gilt, sobald zwei Fenster vorliegen; sonst die alte', () => {
  const old = [[1, 3, { crab: 1000 }], [2, 3, { crab: 1000 }]];
  let l = build([...old, [3, 13, { crab: 3000 }]]);
  assert.ok(measuredKph(l, 'crab', 13, 3 * M).perHour < 17000); // nur 1 Fenster mit 13: Mischung
  l = build([...old, [3, 13, { crab: 3000 }], [4, 13, { crab: 3000 }]]);
  assert.ok(Math.abs(measuredKph(l, 'crab', 13, 4 * M).perHour - 18000) < 1);
});
test('aeltere Fenster zaehlen weniger', () => {
  const l = { windows: [{ at: 0, ms: M, parallel: 5, counts: { crab: 1000 } }, { at: 48 * H, ms: M, parallel: 5, counts: { crab: 3000 } }] };
  const m = measuredKph(l, 'crab', 5, 48 * H);
  assert.ok(m.perHour > 15000, String(m.perHour));
});
