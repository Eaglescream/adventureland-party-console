const test = require('node:test'), assert = require('node:assert/strict');
const { addSample, goldPerHour, FALLBACK_GOLD_PER_HOUR } = require('../../runtime/gear-plan/rates.ts');
const H = 3600_000;
const build = (pairs) => pairs.reduce((l, [h, g]) => addSample(l, h * H, g), { samples: [] });

test('ohne genug Messung gilt der Rueckfallwert', () => {
  assert.deepEqual(goldPerHour(build([[0, 100]]), 0), { value: FALLBACK_GOLD_PER_HOUR, measured: false, spanHours: 0 });
  assert.equal(goldPerHour(build([[0, 0], [0.5, 1e6]]), 0.5 * H).measured, false);
});
test('gleichmaessiger Zuwachs ergibt die Rate', () => {
  const r = goldPerHour(build([[0, 0], [1, 4e6], [2, 8e6]]), 2 * H);
  assert.equal(r.measured, true);
  assert.ok(Math.abs(r.value - 4e6) < 1);
});
test('Ausgaben senken die Rate nicht', () => {
  const r = goldPerHour(build([[0, 0], [1, 4e6], [2, 1e6], [3, 5e6]]), 3 * H);
  assert.ok(Math.abs(r.value - 8e6 / 3) < 1);
});
test('Luecken von mehr als 3 h werden nicht hochgerechnet', () => {
  const r = goldPerHour(build([[0, 0], [1, 4e6], [10, 90e6], [11, 94e6]]), 11 * H);
  assert.ok(Math.abs(r.value - 4e6) < 1);
});
test('neuere Messungen zaehlen staerker', () => {
  const pairs = []; let g = 0;
  for (let h = 0; h <= 12; h++) { pairs.push([h, g]); g += h < 6 ? 2e6 : 6e6; }
  const r = goldPerHour(build(pairs), 12 * H);
  assert.ok(r.value > 4.2e6 && r.value < 6e6, String(r.value));
});
