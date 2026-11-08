const test = require('node:test'), assert = require('node:assert/strict');
const { chooseFarmTarget } = require('../../runtime/gear-plan/farm.ts');
const t = (monsterId, attack, hp, item, hours = 1, qty = 1) => ({ monsterId, attack, hp, item, qty, hours });
const entry = (item, status, targets, kind = 'drop') => ({ item, qty: 1, characters: ['R'], status, hours: 1, maxLevel: 0, route: { kind, hours: 1, text: '', targets } });

test('das Ziel mit den wenigsten Stunden kommt zuerst, die Gefahrengrenze bleibt', () => {
  const d = chooseFarmTarget([entry('a', 'farm', [t('mid', 300, 9000, 'a', 0.5)]), entry('b', 'farm', [t('crab', 24, 400, 'b', 9)])], { maxHoursPerItem: 24 });
  assert.equal(d.choice.monsterId, 'mid');
  assert.deepEqual(d.candidates.map((c) => c.monsterId), ['mid', 'crab']);
});
test('mehrere Teile vom gleichen Monster werden zusammengefasst', () => {
  const d = chooseFarmTarget([entry('a', 'farm', [t('crab', 24, 400, 'a', 2)]), entry('b', 'farm', [t('crab', 24, 400, 'b', 3)])], { maxHoursPerItem: 24 });
  assert.equal(d.candidates.length, 1);
  assert.equal(d.choice.hours, 5);
  assert.equal(d.choice.items.length, 2);
});
test('slow ist nur Rueckfall: erst schnelle Ziele, ohne schnelles Ziel wird das langsame genommen; manual faellt weg', () => {
  const slow = entry('s', 'slow', [t('ghost', 200, 400, 's', 900)]);
  const quick = entry('q', 'farm', [t('crab', 24, 400, 'q', 2)]);
  const both = chooseFarmTarget([slow, quick], { maxHoursPerItem: 24 });
  assert.equal(both.choice.monsterId, 'crab');
  assert.deepEqual(both.candidates.map((c) => c.monsterId), ['crab', 'ghost']);
  assert.equal(chooseFarmTarget([slow], { maxHoursPerItem: 24 }).choice.monsterId, 'ghost');
  const manual = chooseFarmTarget([entry('m', 'manual', [])], { maxHoursPerItem: 24 });
  assert.equal(manual.choice, null);
  assert.equal(manual.skipped.length, 1);
});
test('Markt- und Ladenposten brauchen kein Monster', () => {
  const d = chooseFarmTarget([entry('x', 'farm', undefined, 'market')], { maxHoursPerItem: 24 });
  assert.equal(d.choice, null);
  assert.match(d.skipped[0], /Haendler/);
});
test('Gefahrengrenze schliesst starke Monster aus', () => {
  const d = chooseFarmTarget([entry('a', 'farm', [t('boss1', 500, 9e4, 'a')])], { maxHoursPerItem: 24, maxAttack: 300 });
  assert.equal(d.choice, null);
});

test('gesperrte Monster werden nicht gewaehlt, das naechste kommt dran',()=>{
 const {chooseFarmTarget}=require('../../runtime/gear-plan/farm.ts');
 const shop=[{item:'a',qty:1,characters:['x'],status:'farm',hours:1,maxLevel:0,scrollHours:0,route:{kind:'drop',hours:1,targets:[{monsterId:'mummy',attack:420,hp:12000,item:'a',qty:1,hours:1}]}},
  {item:'b',qty:1,characters:['x'],status:'farm',hours:1,maxLevel:0,scrollHours:0,route:{kind:'drop',hours:1,targets:[{monsterId:'wolf',attack:480,hp:48000,item:'b',qty:1,hours:1}]}}];
 assert.equal(chooseFarmTarget(shop,{maxHoursPerItem:24}).choice.monsterId,'mummy');
 const d=chooseFarmTarget(shop,{maxHoursPerItem:24,exclude:['mummy']});
 assert.equal(d.choice.monsterId,'wolf');assert.ok(d.skipped.some(x=>/gesperrt/.test(x)));
});
test('Ohne gesetzte Obergrenze wird auch ein sehr langes Ziel genommen, mit Obergrenze nicht', () => {
  const shop = (hours) => [{ item: 'a', qty: 1, characters: ['x'], status: 'farm', hours, maxLevel: 0, scrollHours: 0, route: { kind: 'drop', hours, targets: [t('ghost', 200, 12000, 'a', hours)] } }];
  assert.equal(chooseFarmTarget(shop(669), { maxHoursPerItem: 24 }).choice.monsterId, 'ghost');
  assert.equal(chooseFarmTarget(shop(669), { maxHoursPerItem: 24, maxTargetHours: 300 }).choice, null);
});

test('festes Ziel (pin) kommt zuerst, auch wenn ein anderes weniger Stunden braucht', () => {
  const list = [entry('a', 'farm', [t('cgoo', 320, 2400, 'a', 45)]), entry('b', 'farm', [t('crab', 24, 400, 'b', 357)])];
  assert.equal(chooseFarmTarget(list, { maxHoursPerItem: 24 }).choice.monsterId, 'cgoo');
  const d = chooseFarmTarget(list, { maxHoursPerItem: 24, pin: 'crab' });
  assert.equal(d.choice.monsterId, 'crab');
  assert.match(d.choice.reason, /festes Ziel/);
  assert.equal(chooseFarmTarget(list, { maxHoursPerItem: 24, pin: 'nichtda' }).choice.monsterId, 'cgoo');
});
