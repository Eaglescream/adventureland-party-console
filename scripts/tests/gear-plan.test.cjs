const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const { PRESETS } = require('../../runtime/gear-plan/presets.ts');
const { validatePlan } = require('../../runtime/gear-plan/validate.ts');
const { importExplorer, exportExplorer } = require('../../runtime/gear-plan/explorer-format.ts');
const { apply, defaultSettings, normalizeSettings } = require('../../runtime/gear-plan/settings.ts');
const { createGearService } = require('../../tools/eagle/gear-service.ts');

const root = path.resolve(__dirname, '../..');
function realItems() {
  const base = path.join(root, '.caracal/game_files');
  if (!fs.existsSync(base)) return null;
  const v = fs.readdirSync(base).filter(n => /^\d+$/.test(n)).sort((a, b) => b - a)[0];
  if (!v) return null;
  const box = { G: {} }; vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(base, v, 'data.js'), 'utf8'), box);
  return box.G.items;
}
const items = realItems();
const fake = { helmet: { type: 'helmet' }, ring: { type: 'ring', upgrade: {}, class: ['rogue'] }, wbook: { type: 'source', compound: {} } };

test('es gibt zehn Vorlagen mit eindeutigen IDs', () => {
  assert.equal(PRESETS.length, 20);
  assert.equal(new Set(PRESETS.map(p => p.id)).size, 20);
  assert.ok(PRESETS.every(p => p.source === 'preset' && Object.keys(p.gear).length >= 13));
});

test('jede Vorlage besteht die Pruefung gegen die echten Spieldaten', { skip: !items }, () => {
  const all = PRESETS.flatMap(plan => validatePlan(plan, items).map(i => ({ ...i, text: plan.id + ': ' + i.message })));
  assert.deepEqual(all.filter(i => i.severity === 'error').map(i => i.text), []);
  // knifebelt hat im Spiel weder upgrade noch compound; die Vorlage verlangt deshalb +0.
  assert.deepEqual(all.filter(i => i.severity === 'warning').map(i => i.text), []);
});

test('validate meldet unbekanntes Item, falschen Slot, falsche Klasse und Namensabweichung', () => {
  const plan = { id: 'x', name: 'Mage Beginner', source: 'user', classKey: 'rogue', level: 1, gear: {
    helmet: { name: 'gibtsnicht', level: 0 }, chest: { name: 'helmet', level: 0 }, ring1: { name: 'ring', level: 2 },
    offhand: { name: 'wbook', level: 30 } } };
  const msgs = validatePlan(plan, fake);
  assert.ok(msgs.some(i => i.slot === 'helmet' && i.severity === 'error' && /unbekannt/.test(i.message)));
  assert.ok(msgs.some(i => i.slot === 'chest' && i.severity === 'error' && /passt nicht/.test(i.message)));
  assert.ok(msgs.some(i => i.slot === 'offhand' && i.severity === 'error' && /Level/.test(i.message)));
  assert.ok(msgs.some(i => !i.slot && i.severity === 'warning' && /mage/.test(i.message)));
  assert.equal(msgs.filter(i => i.slot === 'ring1').length, 0);
});

test('validate warnt bei falscher Klasse und nicht aufwertbarem Level, blockiert aber nicht', () => {
  const plan = { id: 'x', name: 'Eigener', source: 'user', classKey: 'mage', level: 1, gear: { ring1: { name: 'ring', level: 1 }, helmet: { name: 'helmet', level: 3 } } };
  const msgs = validatePlan(plan, fake);
  assert.ok(msgs.some(i => i.slot === 'ring1' && i.severity === 'warning' && /nicht fuer mage/.test(i.message)));
  assert.ok(msgs.some(i => i.slot === 'helmet' && i.severity === 'warning' && /aufwerten/.test(i.message)));
  assert.ok(msgs.every(i => i.severity === 'warning'));
});

const pasted = {
  'Mage Beginner': { gear: { helmet: { name: 'helmet', level: 6 }, ring1: { name: 'intring', level: 2 } }, classKey: 'mage', level: 1 },
  Mage_Beginner: { gear: { helmet: { name: 'helmet', level: 6 }, ring1: { name: 'intring', level: 2 } }, classKey: 'mage', level: 1 },
  Priest_Beginner: { gear: { helmet: { name: 'wcap', level: 5 }, amulet: { name: 'intamulet', level: 2 } }, classKey: 'priest', level: 1 },
  Rogue_MidGame: { gear: { helmet: { name: 'fury', level: 4, stat_type: 'dex' }, bogus: { name: 'x', level: 1 } }, classKey: 'rogue', level: 1 },
  Kaputt: { gear: {}, classKey: 'ritter', level: 1 },
};

test('import: Duplikat wird erkannt, Klasse und Slots geprueft, stat_type bleibt', () => {
  const { plans, warnings } = importExplorer(pasted);
  assert.deepEqual(plans.map(p => p.name), ['Mage Beginner', 'Priest_Beginner', 'Rogue_MidGame']);
  assert.equal(importExplorer(pasted, plans).plans.length, 0);
  assert.ok(warnings.some(w => /Duplikat/.test(w)));
  assert.ok(warnings.some(w => /ritter/.test(w)));
  assert.ok(warnings.some(w => /bogus/.test(w)));
  assert.equal(plans[2].gear.helmet.stat_type, 'dex');
  assert.equal(plans[2].gear.bogus, undefined);
});

test('import: gleicher Name mit anderem Inhalt bekommt ein Suffix statt zu ueberschreiben', () => {
  const { plans } = importExplorer({ A: { gear: { helmet: { name: 'a', level: 1 } }, classKey: 'rogue' }, 'a ': { gear: { helmet: { name: 'b', level: 1 } }, classKey: 'rogue' } });
  assert.deepEqual(plans.map(p => p.name), ['A', 'a (2)']);
});

test('export(import(x)) liefert dieselben Slots (Rundlauf)', () => {
  const { plans } = importExplorer(pasted);
  const out = exportExplorer(plans);
  assert.deepEqual(JSON.parse(JSON.stringify(out.Priest_Beginner.gear)), pasted.Priest_Beginner.gear);
  assert.deepEqual(JSON.parse(JSON.stringify(out.Rogue_MidGame.gear.helmet)), pasted.Rogue_MidGame.gear.helmet);
  assert.equal(out.Priest_Beginner.classKey, 'priest');
});

test('Zusatzfelder bleiben mit extras erhalten und fehlen sonst im Export', () => {
  const plan = { id: 'u', name: 'P', source: 'user', classKey: 'rogue', level: 1, gear: { helmet: { name: 'fury', level: 4, any: [{ name: 'wcap', level: 6 }], ignore: true, maxHours: 5 } } };
  const clean = exportExplorer([plan]);
  assert.equal(clean.P.gear.helmet.x, undefined);
  const withX = exportExplorer([plan], { extras: true });
  const back = importExplorer(JSON.parse(JSON.stringify(withX))).plans[0].gear.helmet;
  assert.deepEqual(JSON.parse(JSON.stringify(back.any)), [{ name: 'wcap', level: 6 }]);
  assert.equal(back.ignore, true); assert.equal(back.maxHours, 5);
});

test('Vorlagen sind schreibgeschuetzt, Kopien nicht', () => {
  let s = defaultSettings();
  assert.match(apply(s, { action: 'savePlan', plan: { id: 'preset:Rogue_MidGame', name: 'x', classKey: 'rogue', gear: {} } }).error, /schreibgeschuetzt/);
  assert.match(apply(s, { action: 'deletePlan', id: 'preset:Rogue_MidGame' }).error, /nicht loeschen/);
  const copy = apply(s, { action: 'duplicate', id: 'preset:Rogue_MidGame', name: 'Mein Rogue' });
  assert.equal(copy.changed, true); s = copy.settings;
  assert.equal(s.plans.length, 1); assert.equal(s.plans[0].name, 'Mein Rogue'); assert.equal(s.plans[0].source, 'user');
  assert.equal(s.plans[0].gear.helmet.name, 'fury');
  const edited = JSON.parse(JSON.stringify(s.plans[0])); edited.gear.helmet = { name: 'wcap', level: 6 };
  s = apply(s, { action: 'savePlan', plan: edited }).settings;
  assert.equal(s.plans.length, 1); assert.equal(s.plans[0].gear.helmet.name, 'wcap');
  assert.equal(PRESETS.find(p => p.id === 'preset:Rogue_MidGame').gear.helmet.name, 'fury');
});

test('Zuordnung ersetzt die alte, null hebt sie auf, Loeschen raeumt auf', () => {
  let s = apply(defaultSettings(), { action: 'duplicate', id: 'preset:Rogue_Beginner' }).settings;
  const id = s.plans[0].id;
  s = apply(s, { action: 'assign', character: 'EagleRogue', planId: id, overrides: { amulet: null, cape: { name: 'ecape', level: 7 } } }).settings;
  s = apply(s, { action: 'assign', character: 'EagleRogue', planId: 'preset:Rogue_MidGame' }).settings;
  assert.equal(s.assignments.length, 1); assert.equal(s.assignments[0].planId, 'preset:Rogue_MidGame');
  s = apply(s, { action: 'assign', character: 'EagleRogue', planId: id, overrides: { amulet: null } }).settings;
  assert.equal(s.assignments[0].overrides.amulet, null);
  s = apply(s, { action: 'deletePlan', id }).settings;
  assert.equal(s.assignments.length, 0);
  assert.match(apply(s, { action: 'assign', character: 'X', planId: 'gibtsnicht' }).error, /nicht gefunden/);
  s = apply(s, { action: 'assign', character: 'X', planId: 'preset:Mage_Beginner' }).settings;
  assert.equal(apply(s, { action: 'assign', character: 'X', planId: null }).settings.assignments.length, 0);
});

test('Import-Aktion nimmt Text und Objekt, meldet Warnungen, Export liefert nur eigene Plaene', () => {
  let r = apply(defaultSettings(), { action: 'import', json: JSON.stringify(pasted) });
  assert.equal(r.result.imported.length, 3); assert.ok(r.result.warnings.length >= 3);
  assert.match(apply(defaultSettings(), { action: 'import', json: '{kaputt' }).error, /JSON/);
  const out = apply(r.settings, { action: 'export' }).result;
  assert.equal(Object.keys(out).length, 3);
  assert.ok(Object.keys(out).some(k => /^Mage_Beginner/.test(k)));
  assert.equal(apply(r.settings, { action: 'export', ids: ['preset:Rogue_MidGame'] }).result.Rogue_MidGame.classKey, 'rogue');
});

test('Farm-Einstellungen werden normalisiert und starten sicher', () => {
  const s = defaultSettings();
  assert.equal(s.farm.enabled, false); assert.equal(s.farm.dryRun, true);
  const r = apply(s, { action: 'farm', patch: { enabled: true, maxHoursPerItem: -5, characters: ['A', 7], allowBuy: false } }).settings.farm;
  assert.equal(r.enabled, true); assert.equal(r.maxHoursPerItem, 24); assert.deepEqual(r.characters, ['A']); assert.equal(r.allowBuy, false);
});

test('normalizeSettings verkraftet Muell und alte Vorlagen-IDs', () => {
  assert.deepEqual(normalizeSettings(null), defaultSettings());
  assert.deepEqual(normalizeSettings('x'), defaultSettings());
  const s = normalizeSettings({ plans: [null, { id: 'preset:x', name: 'A', classKey: 'rogue', gear: {} }, { name: 'B', classKey: 'ritter' }], assignments: [{ character: 'C', planId: 'weg' }] });
  assert.equal(s.plans.length, 1); assert.ok(!s.plans[0].id.startsWith('preset:')); assert.equal(s.assignments.length, 0);
});

function call(service, method, payload) {
  return new Promise((resolve, reject) => {
    const req = { method, async *[Symbol.asyncIterator]() { if (payload !== undefined) yield JSON.stringify(payload); } };
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { resolve({ status: this.statusCode, body: JSON.parse(text) }); } };
    service.handle(req, res, '/eagle/gear-plan').then(handled => { if (!handled) reject(new Error('nicht behandelt')); }, reject);
  });
}

test('Dienst: speichert atomar, ueberlebt Neustart, legt Sicherung an, lehnt Fehler mit 400 ab', async () => {
  const data = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'gear-'));
  const svc = createGearService(root, data);
  assert.equal(await svc.handle({ method: 'GET' }, {}, '/anderer/pfad'), false);
  const first = await call(svc, 'GET');
  assert.equal(first.body.presets.length, 20); assert.equal(first.body.plans.length, 0);
  const imp = await call(svc, 'POST', { action: 'import', json: pasted });
  assert.equal(imp.body.result.imported.length, 3);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'gear-plans.json'), 'utf8')).plans.length, 3);
  assert.equal(fs.existsSync(path.join(data, 'gear-plans.json.bak')), false);
  await call(svc, 'POST', { action: 'farm', patch: { dryRun: false } });
  assert.equal(fs.existsSync(path.join(data, 'gear-plans.json.bak')), true);
  const again = await call(createGearService(root, data), 'GET');
  assert.equal(again.body.plans.length, 3); assert.equal(again.body.farm.dryRun, false);
  const bad = await call(svc, 'POST', { action: 'deletePlan', id: 'preset:Rogue_MidGame' });
  assert.equal(bad.status, 400);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'gear-plans.json'), 'utf8')).plans.length, 3);
  fs.rmSync(data, { recursive: true, force: true });
});

test('Farm-Einstellungen v2: Standardwerte, Grenzen und Muell (Risiko, Markt-Budget, Spotmodus)', () => {
  const d = defaultSettings().farm;
  assert.equal(d.safeHours, 8); assert.equal(d.cheapHours, 1); assert.deepEqual(d.riskOverrides, {});
  assert.equal(d.buyBudgetPct, 5); assert.equal(d.buyPriceFactor, 1.25); assert.equal(d.spotMode, 'auto');
  const r = apply(defaultSettings(), { action: 'farm', patch: { safeHours: 12, cheapHours: 0.5, buyBudgetPct: 10, buyPriceFactor: 1.1, spotMode: 'aoe', riskOverrides: { fury: 'safe', coat: 'cheap', x: 'boese' } } }).settings.farm;
  assert.equal(r.safeHours, 12); assert.equal(r.cheapHours, 0.5); assert.equal(r.buyBudgetPct, 10); assert.equal(r.buyPriceFactor, 1.1); assert.equal(r.spotMode, 'aoe');
  assert.deepEqual(r.riskOverrides, { fury: 'safe', coat: 'cheap' });
  const bad = apply(defaultSettings(), { action: 'farm', patch: { safeHours: -1, cheapHours: 99, buyBudgetPct: 500, buyPriceFactor: 0.5, spotMode: 'x', riskOverrides: 'x' } }).settings.farm;
  assert.equal(bad.safeHours, 8); assert.equal(bad.cheapHours, 1); assert.equal(bad.buyBudgetPct, 5); assert.equal(bad.buyPriceFactor, 1.25); assert.equal(bad.spotMode, 'auto'); assert.deepEqual(bad.riskOverrides, {});
  // cheapHours muss unter safeHours bleiben
  const mix = apply(defaultSettings(), { action: 'farm', patch: { safeHours: 2, cheapHours: 3 } }).settings.farm;
  assert.ok(mix.cheapHours < mix.safeHours);
});

test('Uebungsmodus (dryRun): Farm, Ausruesten UND Haendler rueren nichts an', () => {
  const { farmGate } = require('../../runtime/gear-plan/settings.ts');
  const f = (o) => ({ ...defaultSettings().farm, enabled: true, autoMerchant: true, autoEquip: true, ...o });
  assert.deepEqual(farmGate(f({ dryRun: true })), { drive: false, equip: false, merchant: false, show: true });
  assert.deepEqual(farmGate(f({ dryRun: false })), { drive: true, equip: true, merchant: true, show: true });
  assert.deepEqual(farmGate(f({ dryRun: false, autoMerchant: false, autoEquip: false })), { drive: true, equip: false, merchant: false, show: true });
  assert.deepEqual(farmGate(f({ enabled: false, dryRun: false })), { drive: false, equip: false, merchant: false, show: false });
});
