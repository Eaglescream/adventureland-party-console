const test = require('node:test');
const assert = require('node:assert/strict');
const { convoyPace } = require('../../runtime/coordinator/navigation/convoy.ts');

test('Konvoi-Tempo nimmt die ungedeckelte Geschwindigkeit, nicht die gebremste (cruise)', () => {
  const st = { R: { speed: 5, unrestrictedSpeed: 64.3 }, M: { speed: 5, unrestrictedSpeed: 58.1 }, H: { speed: 5, unrestrictedSpeed: 61 } };
  const p = convoyPace(st, ['R', 'M', 'H'], 'R');
  assert.equal(p.slowestSpeed, 58.1); assert.equal(p.paceCharacter, 'M');
});
test('Ohne ungedeckelten Wert (alter Worker) gilt wie bisher die gemeldete Geschwindigkeit', () => {
  const p = convoyPace({ R: { speed: 64 }, H: { speed: 55 }, M: { speed: 0 } }, ['R', 'H', 'M'], 'R');
  assert.equal(p.slowestSpeed, 55); assert.equal(p.paceCharacter, 'H');
});
test('Gemischt: ein Charakter ohne ungedeckelten Wert zaehlt mit seiner gemeldeten Geschwindigkeit', () => {
  const p = convoyPace({ R: { speed: 5, unrestrictedSpeed: 64 }, H: { speed: 55 } }, ['R', 'H'], 'R');
  assert.equal(p.slowestSpeed, 55);
});
test('Keine verwertbare Geschwindigkeit: 0 und Ausweichcharakter', () => {
  const p = convoyPace({}, ['R'], 'R'); assert.equal(p.slowestSpeed, 0); assert.equal(p.paceCharacter, 'R');
});
