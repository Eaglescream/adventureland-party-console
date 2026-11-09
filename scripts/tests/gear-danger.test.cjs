const test = require('node:test');
const assert = require('node:assert/strict');
const { observeDanger, dangerView, dangerousMonsters, resetDangerMemory } = require('../../runtime/gear-plan/danger.ts');

const snap = (hp, extra = {}) => ({ partyFarmingMonsterType: 'bat', monsterFocus: ['bat'], characters: {
  R: { ctype: 'rogue', map: 'cave', hp: hp.R, max_hp: 4000, rip: hp.R <= 0, ...extra.R },
  H: { ctype: 'priest', map: 'cave', hp: hp.H, max_hp: 5000, rip: hp.H <= 0 },
  S: { ctype: 'merchant', map: 'main', hp: 100, max_hp: 100 } } });
const run = (steps) => { resetDangerMemory(); let db = {}; let t = 1_000_000; for (const s of steps) { db = observeDanger(db, snap(s), t); t += 10_000; } return db; };

test('Verlust, groesster Einbruch und Tiefstwert je Figur und Monster', () => {
  const db = run([{ R: 4000, H: 5000 }, { R: 3000, H: 5000 }, { R: 2600, H: 4900 }, { R: 3600, H: 5000 }]);
  const r = db.bat.chars.R;
  assert.equal(r.loss, 1400); assert.equal(r.maxDrop, 1000); assert.equal(r.minPct, 65);
  assert.equal(db.bat.chars.H.loss, 100);
  assert.equal(db.bat.chars.S, undefined, 'Haendler zaehlt nicht');
  assert.equal(r.deaths, 0);
});

test('Tod zaehlt einmal und markiert den Monster als gefaehrlich', () => {
  const db = run([{ R: 4000, H: 5000 }, { R: 1500, H: 5000 }, { R: 0, H: 5000 }, { R: 0, H: 5000 }]);
  assert.equal(db.bat.chars.R.deaths, 1);
  assert.deepEqual(dangerousMonsters(db), ['bat']);
});

test('Lange Pause zwischen Messungen wird nicht als Schaden gezaehlt', () => {
  resetDangerMemory();
  let db = observeDanger({}, snap({ R: 4000, H: 5000 }), 1_000_000);
  db = observeDanger(db, snap({ R: 1000, H: 5000 }), 1_000_000 + 20 * 60_000);
  assert.equal(db.bat?.chars.R?.loss ?? 0, 0);
});

test('Ohne Farmziel wird nichts verbucht', () => {
  const s = { ...snap({ R: 4000, H: 5000 }), partyFarmingMonsterType: null, monsterFocus: [] };
  resetDangerMemory();
  assert.deepEqual(observeDanger({}, s, 1), {});
});

test('Ansicht: Schaden je Sekunde fuer Gruppe und Einzelne', () => {
  const db = run([{ R: 4000, H: 5000 }, { R: 3000, H: 5000 }, { R: 2000, H: 4500 }]);
  const v = dangerView(db).bat;
  assert.equal(Math.round(v.perChar.R.dps), 100); // 2000 in 20 s
  assert.equal(Math.round(v.group.dps), 125); // 2500 in 20 s
  assert.equal(v.dangerous, false);
});
