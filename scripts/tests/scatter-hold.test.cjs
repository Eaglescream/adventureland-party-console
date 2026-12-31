const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../characters/shared.js"), "utf8");
function body(start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to);
}
function load({ mode, hp, distance, inRange = true }) {
  const moves = [];
  const context = {
    farmingMode: mode, character: { name: "Mage", ctype: "mage", hp, max_hp: 1000, speed: 60, range: 200, x: 0, y: 0 },
    root: {}, parent: { entities: {} }, joinedEvent: null, eventCombatDetour: null, kiteState: { targetId: null },
    combatDistance: () => distance, desiredCombatRange: () => 190, is_in_range: () => inRange,
    combatApproachPoint: () => ({ x: 100, y: 0 }), safeCombatPoint: () => true, eventBossMovement: () => false,
    kiteWorthwhile: () => true, kiteLeashOk: () => true, eventKitePoint: () => true,
    sendCombatMove: (target, point, kind) => { moves.push(kind); return true; },
  };
  vm.createContext(context);
  vm.runInContext(body("  function scatterHolds(", "  async function kiteIfNeeded(") +
    body("  async function kiteIfNeeded(", "  function frankyMovementTick(") +
    body("  async function approachCombatTarget(", "  root.sharedRoutine = {"), context);
  return { context, moves };
}
const worm = { id: "1", type: "monster", target: "Mage", visible: true, x: 50, y: 0 };

test("Scatter mit genug Leben bleibt stehen: kein Kiten, kein Zurueckweichen", async () => {
  const { context, moves } = load({ mode: "scatter", hp: 900, distance: 50 });
  assert.equal(await context.kiteIfNeeded(worm), false);
  assert.equal(await context.approachCombatTarget(worm), false);
  assert.deepEqual(moves, []);
});

test("Scatter laeuft weiterhin hin, wenn das Ziel ausser Reichweite ist", async () => {
  const { context, moves } = load({ mode: "scatter", hp: 900, distance: 400, inRange: false });
  await context.approachCombatTarget(worm);
  assert.deepEqual(moves, ["approaching"]);
});

test("bei wenig Leben und ausserhalb von Scatter wird weiter ausgewichen", async () => {
  for (const setup of [{ mode: "scatter", hp: 500 }, { mode: "default", hp: 900 }]) {
    const { context, moves } = load({ ...setup, distance: 50 });
    assert.equal(await context.kiteIfNeeded(worm), true);
    await context.approachCombatTarget(worm);
    assert.deepEqual(moves, ["kiting", "retreating"]);
  }
});
