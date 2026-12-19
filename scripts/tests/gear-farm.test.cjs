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
  assert.equal(d.choice.hours, 3, 'Drops fallen parallel an: fertig ist, wenn das langsamste Teil da ist (nicht die Summe)');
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

test('Spotwahl v2: ein Ziel mit zwei Teilen schlaegt ein Einzelziel mit knapp kuerzerer Einzeldauer (Teile pro Stunde)', () => {
  const list = [entry('a', 'farm', [t('twin', 300, 5000, 'a', 2)]), entry('b', 'farm', [t('twin', 300, 5000, 'b', 2)]), entry('c', 'farm', [t('solo', 300, 5000, 'c', 3)])];
  const d = chooseFarmTarget(list, { maxHoursPerItem: 24 });
  assert.equal(d.choice.monsterId, 'twin');
  assert.equal(d.choice.hours, 2);
  assert.ok(Math.abs(d.choice.rate - 1) < 1e-9, 'rate ' + d.choice.rate);
});
test('Spotwahl v2: gemessene Tode verteuern ein Ziel (jeder Tod kostet Zeit), ohne Messung nur ein kleiner Aufschlag nach Angriff', () => {
  const list = [entry('a', 'farm', [t('risky', 300, 5000, 'a', 1)]), entry('b', 'farm', [t('calm', 300, 5000, 'b', 2)])];
  assert.equal(chooseFarmTarget(list, { maxHoursPerItem: 24 }).choice.monsterId, 'risky', 'ohne Messung gewinnt das schnellere Ziel');
  const d = chooseFarmTarget(list, { maxHoursPerItem: 24, deathRate: (id) => (id === 'risky' ? 5 : 0) });
  assert.equal(d.choice.monsterId, 'calm');
  const risky = d.candidates.find((c) => c.monsterId === 'risky');
  assert.equal(risky.risk, 5);
  assert.ok(risky.effHours > 2, 'effHours ' + risky.effHours);
  assert.match(d.choice.reason, /Tode/);
});
test('Spotwahl v2: Vorabschaetzung steigt mit dem Angriff, Messung ersetzt sie', () => {
  const { priorDeathRate, blendedDeathRate } = require('../../runtime/gear-plan/farm.ts');
  assert.equal(priorDeathRate(100), 0);
  assert.ok(priorDeathRate(1200) > priorDeathRate(500));
  assert.equal(blendedDeathRate(0, 0, 1000), priorDeathRate(1000), 'ohne Messung: nur die Vorabschaetzung');
  assert.ok(blendedDeathRate(0, 20, 1000) < priorDeathRate(1000), 'viele sichere Stunden senken sie');
  assert.ok(blendedDeathRate(6, 2, 100) > 1.5, 'viele Tode in kurzer Zeit heben sie stark');
});

test('Haftung am bisherigen Ziel: nur 90 Minuten und nur, solange kein deutlich besseres Ziel da ist (Faktor 1,5)', () => {
  const { shouldKeepSticky, farmScore } = require('../../runtime/gear-plan/farm.ts');
  const mk = (id, rate, risk = 0) => ({ monsterId: id, items: [], attack: 100, hp: 1000, hours: 1, rate, risk, effHours: 1, reason: '' });
  const old = mk('phoenix', 0.87), better = mk('booboo', 3.16), slightlyBetter = mk('bigbird', 1.2);
  assert.ok(farmScore(better) > farmScore(old));
  assert.equal(shouldKeepSticky(old, better, 10 * 60_000), false, 'ein 3,6-mal besseres Ziel loest die Haftung');
  assert.equal(shouldKeepSticky(old, slightlyBetter, 10 * 60_000), true, 'ein nur wenig besseres Ziel nicht (kein Hin und Her)');
  assert.equal(shouldKeepSticky(old, old, 10 * 60_000), true);
  assert.equal(shouldKeepSticky(old, slightlyBetter, 91 * 60_000), false, 'nach 90 Minuten faellt die Haftung');
  assert.equal(shouldKeepSticky(null, better, 0), false);
});

test('Wertung: ein nebenbei schnell fertiges Teil macht ein langes Ziel nicht attraktiv (Teile je Stunde bis ALLES da ist)', () => {
  const phoenix = entry('dex', 'farm', [t('phoenix', 125, 160000, 'dex', 79, 1899)]);
  const phoenix2 = entry('int', 'farm', [t('phoenix', 125, 160000, 'int', 1.2, 22)]);
  const bigbird = entry('feather', 'farm', [t('bigbird', 480, 32000, 'feather', 14, 1548)]);
  const d = chooseFarmTarget([phoenix, phoenix2, bigbird], { maxHoursPerItem: 24 });
  assert.equal(d.choice.monsterId, 'bigbird', d.candidates.map((c) => `${c.monsterId} ${c.rate}`).join(' | '));
  const p = d.candidates.find((c) => c.monsterId === 'phoenix');
  assert.ok(Math.abs(p.rate - 2 / 79) < 1e-9, 'rate = Teile / Stunden bis zum letzten Teil: ' + p.rate);
});
