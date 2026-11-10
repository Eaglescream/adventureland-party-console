const test = require('node:test');
const assert = require('node:assert/strict');
const { blockedList, unblockMonster } = require('../../runtime/gear-plan/blocked.ts');

const NOW = 1_000_000;
const danger = { mummy: { seconds: 900, lastAt: 1, chars: { EagleRogue: { loss: 1, maxDrop: 1, minPct: 19, deaths: 4, seconds: 900 }, EagleHeal: { loss: 1, maxDrop: 1, minPct: 71, deaths: 2, seconds: 900 }, EagleMage: { loss: 1, maxDrop: 1, minPct: 87, deaths: 0, seconds: 900 } } },
  two: { seconds: 5, lastAt: 1, chars: { EagleRogue: { loss: 1, maxDrop: 1, minPct: 50, deaths: 2, seconds: 5 } } },
  bat: { seconds: 5000, lastAt: 1, chars: { EagleRogue: { loss: 9, maxDrop: 9, minPct: 80, deaths: 0, seconds: 5000 } } } };
const black = { fireroamer: NOW + 3 * 86_400_000, phoenix: NOW - 1000 };
const names = new Map([['mummy', 'Mummy'], ['fireroamer', 'Fire Spirit']]);

test('Liste: Monster mit Toden und aktive Sperren, abgelaufene und unauffaellige nicht', () => {
  const list = blockedList(danger, black, names, NOW);
  assert.deepEqual(list.map((e) => e.id).sort(), ['fireroamer', 'mummy'], 'zwei Tode (two) und unauffaellige (bat) stehen nicht in der Liste');
  const m = list.find((e) => e.id === 'mummy');
  assert.equal(m.reason, 'danger'); assert.equal(m.name, 'Mummy'); assert.match(m.detail, /6 deaths/); assert.match(m.detail, /EagleRogue 4/);
  const f = list.find((e) => e.id === 'fireroamer');
  assert.equal(f.reason, 'blocked'); assert.equal(f.name, 'Fire Spirit'); assert.ok(f.until > NOW);
});
test('Name faellt auf die Kennung zurueck', () => {
  assert.equal(blockedList({}, { zzz: NOW + 1 }, new Map(), NOW)[0].name, 'zzz');
});
test('Entsperren loescht Todesverlauf und Sperrliste, andere Eintraege bleiben', () => {
  const r = unblockMonster(danger, black, 'mummy');
  assert.equal(r.danger.mummy, undefined); assert.ok(r.danger.bat); assert.equal(r.black.fireroamer, black.fireroamer);
  const r2 = unblockMonster(danger, black, 'fireroamer');
  assert.equal(r2.black.fireroamer, undefined); assert.ok(r2.danger.mummy);
  assert.equal(danger.mummy.chars.EagleRogue.deaths, 4, 'Eingabe bleibt unveraendert');
});
