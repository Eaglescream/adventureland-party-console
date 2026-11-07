const test = require('node:test'), assert = require('node:assert/strict');
const { chooseFarmTarget } = require('../../runtime/gear-plan/farm.ts');
const t = (monsterId, attack, hp, item, hours = 1, qty = 1) => ({ monsterId, attack, hp, item, qty, hours });
const entry = (item, status, targets, kind = 'drop') => ({ item, qty: 1, characters: ['R'], status, hours: 1, maxLevel: 0, route: { kind, hours: 1, text: '', targets } });

test('das schwaechste Monster kommt zuerst, auch wenn ein staerkeres schneller waere', () => {
  const d = chooseFarmTarget([entry('a', 'farm', [t('boss1', 500, 90000, 'a', 0.5)]), entry('b', 'farm', [t('crab', 24, 400, 'b', 9)])], { maxHoursPerItem: 24 });
  assert.equal(d.choice.monsterId, 'crab');
  assert.deepEqual(d.candidates.map((c) => c.monsterId), ['crab', 'boss1']);
});
test('mehrere Teile vom gleichen Monster werden zusammengefasst', () => {
  const d = chooseFarmTarget([entry('a', 'farm', [t('crab', 24, 400, 'a', 2)]), entry('b', 'farm', [t('crab', 24, 400, 'b', 3)])], { maxHoursPerItem: 24 });
  assert.equal(d.candidates.length, 1);
  assert.equal(d.choice.hours, 5);
  assert.equal(d.choice.items.length, 2);
});
test('slow und manual werden uebersprungen und begruendet; slow nur auf Wunsch', () => {
  const list = [entry('s', 'slow', [t('crab', 24, 400, 's', 99)]), entry('m', 'manual', [])];
  const d = chooseFarmTarget(list, { maxHoursPerItem: 24 });
  assert.equal(d.choice, null);
  assert.equal(d.skipped.length, 2);
  assert.equal(chooseFarmTarget(list, { maxHoursPerItem: 24, allowSlow: true }).choice.monsterId, 'crab');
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
test('Ziele mit unsinnig langer Dauer werden nicht gewaehlt', () => {
  const shop = (hours) => [{ item: 'a', qty: 1, characters: ['x'], status: 'farm', hours, maxLevel: 0, scrollHours: 0, route: { kind: 'drop', hours, targets: [t('ghost', 200, 12000, 'a', hours)] } }];
  assert.equal(chooseFarmTarget(shop(669), { maxHoursPerItem: 24 }).choice, null);
  assert.equal(chooseFarmTarget(shop(142), { maxHoursPerItem: 24 }).choice.monsterId, 'ghost');
});
