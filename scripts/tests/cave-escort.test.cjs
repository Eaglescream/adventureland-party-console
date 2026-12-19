const test = require('node:test'), assert = require('node:assert/strict');
const { decide, newMemory } = require('../../tools/eagle/cave-auto-service.ts');

const down = { id: 'r:0:door:1', map: 'z0', x: 3872, y: 1280, down: true, exit: false, locked: true };
const view = (travel) => ({ state: { phase: 'active', run: 'r', progress: { enabled: true }, travel, commands: {} },
  members: ['A', 'B'].map((name) => ({ name, fresh: true, observation: { alive: true, cave: { run: 'r', floor: 0, paused: false, gold: 0, points: [down], choice: null } } })) });
const withEscort = (now) => { const m = newMemory(); m.run = 'r'; m.escort = { run: 'r', floor: 0, since: now, room: 'r:0:room:5' }; return m; };

test('Escort: Wegpunkt zu den Treppen wird gesendet', () => {
  const m = withEscort(1000), p = decide(view(null), m, 20_000);
  assert.equal(p.kind, 'waypoint'); assert.equal(p.body.x, 3872);
});
test('Escort: lange Reise (137 s) ist kein Abbruch; die 30 s gelten ab dem Ende der Reise', () => {
  const m = withEscort(1000); decide(view(null), m, 20_000);                  // gesendet
  for (let t = 30_000; t <= 157_000; t += 10_000) assert.notEqual(decide(view({ id: 'x' }), m, t).note, 'Escort nicht abgeschlossen - bitte selbst pruefen', 'unterwegs bei ' + t);
  const arrived = decide(view(null), m, 158_000);                              // Reise gerade zu Ende, Auszahlung kommt erst kurz danach
  assert.notEqual(arrived.note, 'Escort nicht abgeschlossen - bitte selbst pruefen', 'direkt nach der Ankunft kein Fehlalarm');
  assert.ok(m.escort, 'Escort bleibt aktiv');
});
test('Escort: kommt nach 30 s Ruhe an den Treppen keine Auszahlung, meldet er es', () => {
  const m = withEscort(1000); decide(view(null), m, 20_000);
  decide(view({ id: 'x' }), m, 60_000);
  assert.notEqual(decide(view(null), m, 80_000).note, 'Escort nicht abgeschlossen - bitte selbst pruefen', 'erst 20 s nach der Ankunft');
  assert.equal(decide(view(null), m, 100_000).note, 'Escort nicht abgeschlossen - bitte selbst pruefen');
});
