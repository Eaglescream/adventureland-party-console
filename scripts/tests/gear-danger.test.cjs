const test = require('node:test');
const assert = require('node:assert/strict');
const { observeDanger, dangerView, dangerousMonsters, dangerTarget, resetDangerMemory } = require('../../runtime/gear-plan/danger.ts');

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

test('Tod zaehlt einmal; gesperrt wird erst ab 3 Toden innerhalb einer Stunde', () => {
  const dead = { R: 0, H: 5000 }, alive = { R: 4000, H: 5000 };
  resetDangerMemory(); let db = {}; let t = 1_000_000;
  const feed = (s) => { db = observeDanger(db, snap(s), t); t += 10_000; };
  feed(alive); feed({ R: 1500, H: 5000 }); feed(dead); feed(dead);
  assert.equal(db.bat.chars.R.deaths, 1);
  assert.deepEqual(dangerousMonsters(db, t), [], 'ein Tod sperrt nicht');
  feed(alive); feed(dead); feed(alive); feed(dead);
  assert.equal(db.bat.chars.R.deaths, 3);
  assert.deepEqual(dangerousMonsters(db, t), ['bat']);
});

test('Die Sperre verfaellt, wenn die Tode aelter als eine Stunde sind', () => {
  const db = { bat: { seconds: 1, lastAt: 1, chars: { R: { loss: 0, maxDrop: 0, minPct: 10, deaths: 3, seconds: 1 } }, deathAt: [1_000, 2_000, 3_000] } };
  assert.deepEqual(dangerousMonsters(db, 10_000), ['bat']);
  assert.deepEqual(dangerousMonsters(db, 3_700_000), []);
  assert.deepEqual(dangerousMonsters(db, 1_000 + 3_600_000 - 1), ['bat']);
});

test('Altbestand ohne Zeitpunkte: ab 3 Toden insgesamt gesperrt, darunter frei', () => {
  const mk = (n) => ({ seconds: 1, lastAt: 1, chars: { R: { loss: 0, maxDrop: 0, minPct: 10, deaths: n, seconds: 1 } } });
  assert.deepEqual(dangerousMonsters({ a: mk(2), b: mk(3), c: mk(13) }, 5), ['b', 'c']);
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

test('Ziel der Messung: Farmziel der Gruppe, sonst erstes Fokus-Monster (auch bei der Patrouille)', () => {
  assert.equal(dangerTarget({ partyFarmingMonsterType: 'phoenix', monsterFocus: ['x'] }), 'phoenix');
  assert.equal(dangerTarget({ monsterFocus: ['phoenix'] }), 'phoenix');
  assert.equal(dangerTarget({}), '');
});

test('Tode in einem Event (Franky, Ice Golem ...) zaehlen nicht beim Farmziel', () => {
  for (const ev of [{ joinedEvent: 'franky' }, { activeEventId: 'franky-1' }, { eventTeam: 'a' }, { eventRecovery: { phase: 'walking' } }]) {
    resetDangerMemory(); let db = {}; let t = 1_000_000;
    const feed = (hp) => { db = observeDanger(db, snap(hp, { R: ev }), t); t += 10_000; };
    feed({ R: 4000, H: 5000 }); feed({ R: 1000, H: 5000 }); feed({ R: 0, H: 5000 }); feed({ R: 4000, H: 5000 });
    assert.equal(db.bat?.chars.R?.deaths ?? 0, 0, JSON.stringify(ev));
    assert.equal(db.bat?.chars.R?.loss ?? 0, 0, JSON.stringify(ev));
  }
  resetDangerMemory(); let db = {}; let t = 1_000_000;
  for (const hp of [4000, 1000, 0]) { db = observeDanger(db, snap({ R: hp, H: 5000 }, { R: { eventRecovery: { phase: 'idle' } } }), t); t += 10_000; }
  assert.equal(db.bat.chars.R.deaths, 1, 'ohne Event zaehlt der Tod weiterhin');
});

test('Todesrate je Monster: Tode der letzten 24 h ueber die beobachteten Stunden, gemischt mit der Schaetzung nach Angriff', () => {
  const { monsterDeathRate } = require('../../runtime/gear-plan/danger.ts');
  const { priorDeathRate } = require('../../runtime/gear-plan/farm.ts');
  const now = 100 * 3600_000;
  assert.equal(monsterDeathRate({}, 'x', 600, now), priorDeathRate(600), 'unbekanntes Monster: nur Schaetzung');
  const calm = { x: { seconds: 20 * 3600, chars: {}, lastAt: now, deathAt: [] } };
  assert.ok(monsterDeathRate(calm, 'x', 600, now) < priorDeathRate(600) / 5, '20 ruhige Stunden druecken die Schaetzung');
  const bad = { x: { seconds: 2 * 3600, chars: {}, lastAt: now, deathAt: [now - 3600_000, now - 1800_000, now - 600_000, now - 100_000, now - 50_000, now - 10_000] } };
  assert.ok(monsterDeathRate(bad, 'x', 600, now) > 1.5);
  const old = { x: { seconds: 2 * 3600, chars: {}, lastAt: now, deathAt: [now - 30 * 3600_000] } };
  assert.ok(monsterDeathRate(old, 'x', 600, now) <= priorDeathRate(600), 'Tode aelter als 24 h zaehlen nicht');
});
