const test = require('node:test'), assert = require('node:assert/strict');
const { createRouter } = require('../../runtime/gear-plan/sources.ts');
const mk = (special) => createRouter({ drops: () => [], bestiary: new Map(), craft: { die: { cost: 16000, items: [[10, 'amber'], [8, 'shell']] } },
  shopPrice: () => null, dps: 100, luck: 100, rollers: 1, goldPerHour: 1e6, special });

test('Zutat mit bekanntem Sonderweg: der Routentext nennt ihn statt eines Fragezeichens', () => {
  const r = mk((i) => i === 'amber' ? { text: 'Cave of Many Dreams (taeglicher Lauf)' } : null)('die', 1);
  assert.equal(r.kind, 'none');
  assert.match(r.text, /amber: Cave of Many Dreams \(taeglicher Lauf\)/);
  assert.doesNotMatch(r.text, /amber: \?/);
});
test('Zutat ohne jede Quelle bleibt ein Fragezeichen', () => {
  const r = mk(() => null)('die', 1);
  assert.match(r.text, /10x amber: \?/);
});
test('ein Sonderweg macht die Route nicht machbar (kein erfundener Farmweg)', () => {
  const r = mk((i) => i === 'amber' ? { text: 'Cave' } : null)('die', 1);
  assert.equal(r.kind, 'none'); assert.equal(r.targets, undefined);
});
test('Sonderweg mit Tageslimit: der Text nennt Bedarf und Tage', () => {
  const r = mk((i) => i === 'amber' ? { text: 'Cave (taeglich)', perDay: 36 } : null)('die', 19);
  assert.match(r.text, /190 Stueck/); assert.match(r.text, /6 Tage/);
  const one = mk((i) => i === 'amber' ? { text: 'Cave (taeglich)', perDay: 36 } : null)('die', 1);
  assert.match(one.text, /10 Stueck/); assert.match(one.text, /1 Tag/);
});
