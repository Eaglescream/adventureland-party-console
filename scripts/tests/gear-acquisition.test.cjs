const test = require('node:test'), assert = require('node:assert/strict');
const { createRouter } = require('../../runtime/gear-plan/sources.ts');
const { exchangeIndex, dismantleIndex, tokenIndex, buildDossiers, monsterTable } = require('../../runtime/gear-plan/acquisition.ts');

const G = {
  items: { gem0: { name: 'Gem', type: 'gem', e: 2, g: 1000 }, ring: { name: 'Ring', type: 'ring', g: 5000 }, bone: { name: 'Bone', g: 10 }, relic: { name: 'Relic', g: 9999, type: 'weapon' }, cloth: { name: 'Cloth', g: 50 } },
  drops: { gem0: [[3, 'ring'], [1, 'gold', 100], [1, 'cloth', 10]], monsters: { rat: [[0.01, 'ring'], [0.5, 'bone']] }, maps: { main: [[0.001, 'cloth']] } },
  craft: { relic: { items: [[2, 'bone'], [1, 'cloth']], cost: 1000 } },
  dismantle: { relic: { items: [[3, 'bone']], cost: 40 } },
  tokens: { funtoken: { ring: 7 }, monstertoken: { relic: 12 } },
  npcs: { shop: { name: 'Shop', items: ['cloth'] }, hunter: { name: 'Daisy', role: 'monstertokens', token: 'monstertoken' } },
  monsters: { rat: { name: 'Rat', hp: 100, attack: 5, respawn: 2, xp: 10 } },
};

test('Exchange-Index: Wahrscheinlichkeit = Gewicht / Summe aller Gewichte, Stueckzahl je Tausch, benoetigte Kopien', () => {
  const ex = exchangeIndex(G);
  const ring = ex.ring[0];
  assert.equal(ring.via, 'gem0'); assert.equal(ring.need, 2);
  assert.ok(Math.abs(ring.p - 3 / 5) < 1e-9, 'p=' + ring.p);      // 3 von 5 (ring 3, gold 1, cloth 1)
  const cloth = ex.cloth[0]; assert.equal(cloth.qty, 10);
  assert.equal(ex.gold, undefined, 'Gold ist kein Item');
});
test('Zerlege-Index: Ausgabe -> Quelle mit Menge und Kosten', () => {
  const d = dismantleIndex(G); assert.deepEqual(d.bone[0], { from: 'relic', yield: 3, cost: 40 });
});
test('Token-Index: Preis je Token fuer Item', () => {
  const t = tokenIndex(G); assert.deepEqual(t.ring, [{ token: 'funtoken', price: 7 }]); assert.deepEqual(t.relic, [{ token: 'monstertoken', price: 12 }]);
});

const bestiary = new Map([['rat', { id: 'rat', hp: 100, definition: { attack: 5, hp: 100, respawn: 2 }, spawnRecords: [{ map: 'main', count: 10 }] }]]);
const input = (over = {}) => ({ drops: (i) => i === 'ring' ? [{ monsterId: 'rat', monsterName: 'Rat', rate: 0.01 }] : i === 'bone' ? [{ monsterId: 'rat', monsterName: 'Rat', rate: 0.5 }] : [], bestiary,
  craft: G.craft, shopPrice: (i) => i === 'cloth' ? 50 : null, dps: 1e6, luck: 100, rollers: 1, goldPerHour: 1e6, minKillsPerHour: 0, ...over });

test('alternatives: liefert je Quelle einen Weg, sortiert, der beste zuerst', () => {
  const r = createRouter(input({ drops: (i) => i === 'ring' ? [{ monsterId: 'rat', monsterName: 'Rat', rate: 0.01 }] : i === 'gem0' ? [{ monsterId: 'rat', monsterName: 'Rat', rate: 0.05 }] : [], exchange: (i) => i === 'ring' ? [{ via: 'gem0', p: 0.6, need: 2, qty: 1 }] : [] }));
  const alts = r.alternatives('ring', 1);
  assert.deepEqual(alts.map((a) => a.kind).sort(), ['drop', 'exchange']);
  assert.ok(alts[0].hours <= alts[1].hours);
});
test('Exchange: Stunden = benoetigte Kopien / Wahrscheinlichkeit * Stunden der Kopie; Zufallsfaktor 1,5', () => {
  const gem = createRouter(input({ drops: (i) => i === 'gem0' ? [{ monsterId: 'rat', monsterName: 'Rat', rate: 0.1 }] : [], exchange: (i) => i === 'ring' ? [{ via: 'gem0', p: 0.5, need: 2, qty: 1 }] : [] }));
  const gemH = gem('gem0', 1).hours, ex = gem.alternatives('ring', 1).find((a) => a.kind === 'exchange');
  assert.ok(Math.abs(ex.hours - (2 / 0.5) * gemH * 1.5) < 1e-6, ex.hours + ' vs ' + (2 / 0.5) * gemH * 1.5);
  assert.match(ex.text, /gem0/);
});
test('Zerlegen: Quelle zerlegen liefert mehrere Stueck; Kosten in Gold zaehlen', () => {
  const r = createRouter(input({ drops: (i) => i === 'bone' ? [] : [], dismantle: (i) => i === 'bone' ? [{ from: 'cloth', yield: 4, cost: 2_000_000 }] : [] }));
  const d = r.alternatives('bone', 4).find((a) => a.kind === 'dismantle');
  assert.ok(d, 'Zerlegen-Weg'); assert.ok(Math.abs(d.hours - (50 / 1e6 + 2)) < 1e-6, String(d.hours));
});
test('Dossier: alle Quellen eines Items an einem Ort', () => {
  const dos = buildDossiers(G, { drops: (i) => i === 'ring' ? [{ monsterId: 'rat', monsterName: 'Rat', rate: 0.01 }] : [] });
  const r = dos.ring;
  assert.equal(r.drops[0].monsterId, 'rat'); assert.equal(r.exchange[0].via, 'gem0'); assert.deepEqual(r.tokens, [{ token: 'funtoken', price: 7 }]);
  const rel = dos.relic; assert.equal(rel.craft.cost, 1000); assert.deepEqual(rel.craft.items.map((x) => x[1]), ['bone', 'cloth']); assert.equal(rel.dismantle.yields[0].item, 'bone');
  assert.deepEqual(dos.bone.usedIn, ['relic']); assert.equal(dos.bone.dismantledFrom[0].from, 'relic');
  assert.deepEqual(dos.cloth.shop, [{ npc: 'Shop', price: 50 }]);
});
test('Monstertabelle: was ein Monster droppt, mit Wert und Chance', () => {
  const t = monsterTable(G, { drops: (i) => i === 'ring' ? [{ monsterId: 'rat', rate: 0.01 }] : i === 'bone' ? [{ monsterId: 'rat', rate: 0.5 }] : [] });
  const rat = t.rat; assert.equal(rat.attack, 5); assert.deepEqual(rat.drops.map((d) => d.item), ['ring', 'bone']);
});
