const test = require('node:test'), assert = require('node:assert/strict');
const { createRouter } = require('../../runtime/gear-plan/sources.ts');

// Rudel: viele kleine Monster, die gemeinsam spawnen. Einzelziel: dps/hp begrenzt; AOE trifft mehrere gleichzeitig.
const mon = (id, hp, count, respawn = 5) => [id, { id, hp, definition: { respawn, hp, attack: 10 }, spawnRecords: [{ map: 'main', count }] }];
const mk = (extra = {}, bestiary = [mon('pack', 20000, 12), mon('lone', 20000, 1), mon('heavy', 100000, 12)]) => createRouter({
  drops: (i) => i === 'ore' ? [{ monsterId: 'pack', monsterName: 'Pack', rate: 0.01 }] : i === 'gem' ? [{ monsterId: 'lone', monsterName: 'Lone', rate: 0.01 }] : i === 'big' ? [{ monsterId: 'heavy', monsterName: 'Heavy', rate: 0.01 }] : [],
  bestiary: new Map(bestiary), craft: {}, shopPrice: () => null, dps: 4000, luck: 100, rollers: 1, goldPerHour: 1e6, parallel: 1, respawnEfficiency: 1, ...extra });
const AOE = { targets: 4, damage: 0.6, maxSeconds: 12 };

test('ohne AOE-Modell bleibt alles beim Einzelziel (rueckwaertskompatibel)', () => {
  const r = mk()('ore', 1); assert.equal(r.targets[0].mode, undefined); assert.doesNotMatch(r.text, /AOE/);
});
test('Rudel: AOE ist schneller als Einzelziel und wird im Modus auto gewaehlt', () => {
  const single = mk({ aoe: AOE, spotMode: 'single' })('ore', 1), auto = mk({ aoe: AOE, spotMode: 'auto' })('ore', 1);
  assert.ok(auto.hours < single.hours, `${auto.hours} < ${single.hours}`);
  assert.equal(auto.targets[0].mode, 'aoe'); assert.equal(single.targets[0].mode, 'single'); assert.match(auto.text, /AOE/);
});
test('einzelnes Monster: AOE bringt nichts, Einzelziel bleibt', () => {
  const r = mk({ aoe: AOE, spotMode: 'auto' })('gem', 1); assert.equal(r.targets[0].mode, 'single');
});
test('schweres Ziel (ueber maxSeconds Gruppenschaden): kein AOE, auch nicht im erzwungenen Modus', () => {
  assert.equal(mk({ aoe: AOE, spotMode: 'auto' })('big', 1).targets[0].mode, 'single');
  assert.equal(mk({ aoe: AOE, spotMode: 'aoe' })('big', 1).targets[0].mode, 'single');
});
test('erzwungenes AOE beim Rudel wirkt; Einzelziel erzwingt Einzelziel', () => {
  assert.equal(mk({ aoe: AOE, spotMode: 'aoe' })('ore', 1).targets[0].mode, 'aoe');
  assert.ok(mk({ aoe: AOE, spotMode: 'aoe' })('ore', 1).hours < mk({ aoe: AOE, spotMode: 'single' })('ore', 1).hours);
});
test('AOE ist durch den Respawn begrenzt (nie mehr als die Spawnrate)', () => {
  const slow = mk({ aoe: { ...AOE, targets: 50 }, spotMode: 'auto' }, [mon('pack', 20000, 12, 600)])('ore', 1);
  const capped = (12 * 3600) / 600; // Kills/h
  assert.ok(1 / (0.01 * capped) <= slow.hours + 1e-9, 'Stunden nie unter dem Respawn-Limit');
});
