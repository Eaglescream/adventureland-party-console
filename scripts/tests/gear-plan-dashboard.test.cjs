// Das Dashboard importiert nichts aus runtime/ und fuehrt deshalb eine Kopie von Slots und Slot-Typen.
// Dieser Test haelt beide Seiten zusammen.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs');
const { SLOT_KEYS } = require('../../runtime/gear-plan/types.ts');
const { SLOT_TYPES } = require('../../runtime/gear-plan/validate.ts');

const model = fs.readFileSync('dashboard/features/party/gear-planner-model.ts', 'utf8').replace(/\r\n/g, '\n');

// Liest das Literal hinter "export const NAME ... = " bis zur schliessenden Klammer in einer eigenen Zeile.
function block(name) {
  const start = model.indexOf('export const ' + name);
  assert.ok(start >= 0, name + ' nicht gefunden');
  const open = model.indexOf('= ', start) + 2;
  const closer = model[open] === '[' ? '\n]' : '\n}';
  const end = model.indexOf(closer, open) + 2;
  return model.slice(open, end);
}
const evalLiteral = (text) => new Function('return (' + text + ')')();

test('Dashboard-Slots entsprechen der Laufzeit', () => {
  assert.deepEqual([...evalLiteral(block('SLOT_KEYS'))], [...SLOT_KEYS]);
});
test('Dashboard-Slot-Typen entsprechen der Laufzeit', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(evalLiteral(block('SLOT_TYPES')))), JSON.parse(JSON.stringify(SLOT_TYPES)));
});
test('jeder Slot hat eine Beschriftung', () => {
  const labels = evalLiteral(block('SLOT_LABEL'));
  for (const key of SLOT_KEYS) assert.ok(labels[key], key);
});
