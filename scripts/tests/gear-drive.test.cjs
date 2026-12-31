const test = require('node:test'), assert = require('node:assert/strict');
const { planMove } = require('../../tools/eagle/gear-drive.ts');
const NOW = 10_000_000;
const rec = { map: 'main', x: -900, y: 1700, boundary: [-1256, 1520, -712, 2004], count: 5, restrictions: [], mapName: 'Main' };
const base = (extra = {}, lead = {}) => ({ leader: 'L', monsterFocus: ['snake'], bestiaryCatalog: [{ id: 'crab', spawnRecords: [rec, { ...rec, map: 'cave', count: 9 }] }],
  characters: { L: { gameParty: ['L', 'A', 'B'], map: 'halloween', x: 0, y: 0, ...lead } }, ...extra });
const choice = { monsterId: 'crab' };

test('ohne Ziel passiert nichts', () => assert.equal(planMove(base(), null, NOW, 0).kind, 'none'));
test('wechselt zum Ziel: groesstes Spawngebiet, ausser die Zielkarte ist vorgegeben', () => {
  const p = planMove(base(), choice, NOW, 0);
  assert.equal(p.kind, 'move');
  assert.equal(p.location.map, 'cave');
  assert.equal(planMove(base(), { monsterId: 'crab', mapId: 'main' }, NOW, 0).location.map, 'main');
});
test('Event, Konvoi, Hunt, Dungeon oder Tod blockieren', () => {
  for (const extra of [{ monsterHunt: { id: 1 } }, { activeConvoy: { epoch: NOW } }]) assert.equal(planMove(base(extra), choice, NOW, 0).kind, 'busy');
  for (const lead of [{ activeEvent: 'x' }, { dungeon: { cave: true } }, { rip: true }]) assert.equal(planMove(base({}, lead), choice, NOW, 0).kind, 'busy');
});
test('alter Konvoi (ueber 20 min) blockiert nicht', () => assert.equal(planMove(base({ activeConvoy: { epoch: NOW - 25 * 60_000 } }), choice, NOW, 0).kind, 'move'));
test('weniger als zwei Kaempfer: nichts tun', () => assert.equal(planMove(base({}, { gameParty: ['L'] }), choice, NOW, 0).kind, 'tooFew'));
test('Abkuehlzeit verhindert schnelles Hin und Her', () => {
  assert.equal(planMove(base(), choice, NOW, NOW - 60_000).kind, 'cooldown');
  assert.equal(planMove(base(), choice, NOW, NOW - 11 * 60_000).kind, 'move');
});
test('steht die Gruppe im Ziel: bleiben; steht sie daneben: zurueckholen', () => {
  const at = base({ monsterFocus: ['crab'] }, { map: 'cave', x: -900, y: 1700 });
  assert.equal(planMove(at, choice, NOW, 0).kind, 'stay');
  const away = base({ monsterFocus: ['crab'] });
  assert.equal(planMove(away, choice, NOW, NOW - 60_000).kind, 'stay');
  assert.equal(planMove(away, choice, NOW, NOW - 6 * 60_000).kind, 'relocate');
});
test('ohne Spawngebiet wird nichts gesendet', () => assert.equal(planMove(base(), { monsterId: 'unknown' }, NOW, 0).kind, 'nospawn'));
test('Andrang: Ausweichplatz wird angesteuert, auch wenn das Ziel schon gejagt wird; Abkuehlzeit gilt', () => {
  const st = base({ monsterFocus: ['crab'] }, { map: 'cave', x: -900, y: 1700 });
  const alt = { map: 'cave', x: 5, y: 6 };
  st.bestiaryCatalog[0].spawnRecords.push({ map: 'cave', x: 5, y: 6, boundary: [0, 0, 10, 10], count: 3, restrictions: [], mapName: 'Cave' });
  const p = planMove(st, choice, NOW, NOW - 20 * 60_000, alt);
  assert.equal(p.kind, 'relocate'); assert.equal(p.location.x, 5);
  assert.equal(planMove(st, choice, NOW, NOW - 60_000, alt).kind, 'cooldown');
  assert.equal(planMove(st, choice, NOW, NOW - 20 * 60_000, null).kind, 'stay');
});

const fireroamer = { id: 'fireroamer', name: 'Fire Spirit',
  locations: [{ map: 'desertland', mapName: 'Desertland', x: 222, y: -827, boundary: [91, -952, 353, -702] }, { map: 'desertland', mapName: 'Desertland', x: 307, y: -782, boundary: [161, -868, 453, -697] }],
  spawnRecords: [{ sourceMap: 'desertland', count: 4, restrictions: [], map: 'desertland', mapName: 'Desertland', x: 222, y: -827, boundary: [91, -952, 353, -702] },
    { sourceMap: 'desertland', count: 2, restrictions: [], map: 'desertland', mapName: 'Desertland', x: 307, y: -782, boundary: [161, -868, 453, -697] }] };
const withAreas = (extra = {}) => base({ monsterChoices: [fireroamer], bestiaryCatalog: [{ id: 'fireroamer', spawnRecords: fireroamer.spawnRecords }], ...extra });
test('Umzug nutzt nur Orte, die die Konsole als Farm-Area kennt (sonst HTTP 400 "area no longer available")', () => {
  const { farmingAreas } = require('../../dashboard/lib/farming-areas.ts');
  const valid = farmingAreas([fireroamer], ['fireroamer']).map((a) => `${a.map}:${a.x},${a.y}`);
  const p = planMove(withAreas(), { monsterId: 'fireroamer' }, NOW, 0);
  assert.equal(p.kind, 'move');
  assert.ok(valid.includes(`${p.location.map}:${p.location.x},${p.location.y}`), `Ort ${p.location.x},${p.location.y} nicht in ${valid}`);
});
test('Ausweichplatz ohne passende Farm-Area wird ignoriert statt abgelehnt zu werden', () => {
  const { farmingAreas } = require('../../dashboard/lib/farming-areas.ts');
  const valid = farmingAreas([fireroamer], ['fireroamer']).map((a) => `${a.map}:${a.x},${a.y}`);
  const p = planMove(withAreas(), { monsterId: 'fireroamer' }, NOW, 0, { map: 'desertland', x: 222, y: -827 });
  assert.ok(valid.includes(`${p.location.map}:${p.location.x},${p.location.y}`));
});
test('Monster ohne Farm-Area in der Konsole: kein Befehl, klare Meldung', () => {
  const p = planMove(base({ monsterChoices: [{ id: 'other', locations: [], spawnRecords: [] }] }), choice, NOW, 0);
  assert.equal(p.kind, 'nospawn');
});

test('Rueckzug aus Gefahr (urgent) ignoriert die Abkuehlzeit, ein normaler Wechsel nicht', () => {
  const normal = planMove(base(), choice, NOW, NOW - 60_000);
  assert.equal(normal.kind, 'cooldown');
  const urgent = planMove(base(), choice, NOW, NOW - 60_000, null, { urgent: true });
  assert.ok(['move', 'relocate'].includes(urgent.kind), urgent.kind);
});

test('Phoenix: Patrouille ueber navigate-to-monster mit der gespeicherten Route, laeuft sie schon, bleibt die Gruppe', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];
  const p = planMove(base({ phoenixRouteOrder: order }), { monsterId: 'phoenix' }, NOW, 0);
  assert.equal(p.kind, 'move'); assert.equal(p.navigate, true); assert.deepEqual(p.order, order);
  assert.equal(planMove(base({ phoenixRouteOrder: order, phoenixPatrolActive: true, monsterFocus: ['phoenix'] }), { monsterId: 'phoenix' }, NOW, 0).kind, 'stay');
  const noRoute = planMove(base({ phoenixRouteOrder: [] }), { monsterId: 'phoenix' }, NOW, 0);
  assert.equal(noRoute.kind, 'nospawn');
});
test('Wechsel weg vom Phoenix beendet die Patrouille (navigate-to-monster stoppt sie selbst)', () => {
  const p = planMove(base({ phoenixPatrolActive: true, monsterFocus: ['phoenix'] }), choice, NOW, 0);
  assert.equal(p.kind, 'move'); assert.equal(p.navigate, true);
  assert.equal(planMove(base({ monsterFocus: ['snake'] }), choice, NOW, 0).navigate, undefined);
});

test('Phoenix-Patrouille haelt den Treiber nicht fest: anderes Ziel darf wechseln, bei Phoenix bleibt er', () => {
  const patrolState = (extra = {}) => ({ ...base({ activeConvoy: { epoch: NOW, purpose: 'phoenix-patrol' }, phoenixRouteOrder: ['a', 'b', 'c', 'd', 'e'], ...extra }) });
  assert.notEqual(planMove(patrolState(), choice, NOW, 0).kind, 'busy');
  assert.equal(planMove(patrolState(), { monsterId: 'phoenix' }, NOW, 0).kind, 'stay');
  assert.equal(planMove(base({ activeConvoy: { epoch: NOW, purpose: 'hunt' } }), choice, NOW, 0).kind, 'busy');
});
