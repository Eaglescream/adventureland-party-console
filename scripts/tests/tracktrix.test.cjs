const test = require("node:test");
const assert = require("node:assert/strict");

const mob = (id, hp, extra = {}, count = 10) => ({ id, name: id, hp, definition: { hp, attack: 20, respawn: 1, achievements: [[10, "stat", "hp", 5], [100, "stat", "mp", 5]], ...extra },
  spawnRecords: [{ map: "main", x: 0, y: 0, boundary: [0, 0, 1, 1], count, restrictions: [] }] });
const power = { attack: 1000, hitsPerSecond: 3, members: 3 };

test("schnellste Stufe zuerst; Bosse, Seltene und Gefaehrliche bleiben draussen", async () => {
  const { buildPlan } = await import("../../runtime/tracktrix/plan.ts");
  const plan = buildPlan([mob("tank", 20000), mob("goo", 100), mob("full", 100), mob("phoenix", 100, { respawn: 32, cooperative: true }),
    mob("frog", 100, { respawn: 960 }), mob("brute", 100, { attack: 900 }), mob("wall", 200000)], { full: { score: 500 } }, power);
  assert.deepEqual(plan.steps.map((s) => s.monsterId), ["goo", "tank"]);
  assert.equal(plan.done, 1);
  assert.deepEqual(plan.rare, ["phoenix", "frog"]);
  assert.deepEqual(plan.risky, ["brute", "wall"]);
});

test("beim Ziel bleiben, bis die Stufe voll ist, dann die naechstschnellste", async () => {
  const { buildPlan, pickTarget } = await import("../../runtime/tracktrix/plan.ts");
  const monsters = [mob("goo", 100), mob("tank", 3000)];
  const before = buildPlan(monsters, {}, power);
  assert.equal(pickTarget(before, { monsterId: "tank", next: 10 }).monsterId, "tank");
  const after = buildPlan(monsters, { tank: { score: 10 } }, power);
  assert.equal(pickTarget(after, { monsterId: "tank", next: 10 }).monsterId, "goo");
});
