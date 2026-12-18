const test = require('node:test'), assert = require('node:assert/strict');
const { observeEventAttendance, eventInstanceAllowed } = require('../../runtime/coordinator/events/attendance-limits.ts');

const mk = (limit) => ({ leader: 'L', followers: { M: true }, eventAttendance: {}, eventSelectionsByCharacter: { L: ['franky'] },
  eventLimitsByCharacter: { L: { franky: { deathLimit: limit, timeLimitMinutes: null } } } });
const report = (over) => ({ name: 'M', server: 'EUI', serverLiveEvents: [{ name: 'franky', id: 'f1' }], joinedEvent: 'franky', rip: false, eventFeedConnected: true, eventClockStale: false, ...over });
// Eine Runde: leben -> tot -> wieder lebendig (neuer Tod laut lastDeath mit Zeitpunkt)
function die(state, n, t) {
  observeEventAttendance(state, report({ rip: true, lastDeath: { at: t, eventTrip: { event: 'franky' } } }), t);
  observeEventAttendance(state, report({ rip: false, lastDeath: { at: t, eventTrip: { event: 'franky' } } }), t + 3000);
}
test('Todeslimit 3: nach dem dritten Tod ist Schluss (nicht erst nach dem vierten)', () => {
  const st = mk(3); observeEventAttendance(st, report(), 1000);
  die(st, 1, 10_000); die(st, 2, 20_000);
  assert.equal(st.eventAttendance.M.franky.deaths, 2); assert.equal(eventInstanceAllowed(st, 'M', 'franky'), true, 'zwei Tode: noch erlaubt');
  die(st, 3, 30_000);
  assert.equal(st.eventAttendance.M.franky.deaths, 3);
  assert.equal(st.eventAttendance.M.franky.ignored, 'death limit');
  assert.equal(eventInstanceAllowed(st, 'M', 'franky'), false);
});
test('Todeslimit 0 und 1: nach dem ersten Tod Schluss; ohne Limit nie', () => {
  for (const lim of [0, 1]) { const st = mk(lim); observeEventAttendance(st, report(), 1000); die(st, 1, 10_000); assert.equal(st.eventAttendance.M.franky.ignored, 'death limit', 'Limit ' + lim); }
  const st = mk(null); observeEventAttendance(st, report(), 1000); for (let i = 1; i <= 6; i++) die(st, i, i * 10_000);
  assert.equal(st.eventAttendance.M.franky.ignored, undefined);
});
