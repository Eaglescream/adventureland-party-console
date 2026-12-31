const test = require("node:test");
const assert = require("node:assert/strict");

const mob = (id, hp, extra = {}, count = 10) => ({ id, name: id, hp, definition: { hp, attack: 20, respawn: 1, achievements: [[10, "stat", "hp", 5], [100, "stat", "mp", 5]], ...extra },
  spawnRecords: [{ map: "main", x: 0, y: 0, boundary: [0, 0, 1, 1], count, restrictions: [] }] });
const power = { attack: 1000, hitsPerSecond: 3, members: 3, healPerSecond: 2000, defenders: [{ hp: 6000, armor: 200, resistance: 200 }] };

test("schnellste Stufe zuerst; Seltene auf Wache, Zaehe und Toedliche draussen", async () => {
  const { buildPlan } = await import("../../runtime/tracktrix/plan.ts");
  const plan = buildPlan([mob("tank", 20000), mob("goo", 100), mob("full", 100), mob("phoenix", 100, { respawn: 32, cooperative: true }),
    mob("frog", 100, { respawn: 960 }), mob("hitter", 100, { attack: 900 }), mob("brute", 100, { attack: 9000 }), mob("wall", 200000),
    mob("boss", 2000000, { respawn: 960 }), mob("snow", 1200, { "1hp": true, respawn: 3600 })], { full: { score: 500 } }, power);
  assert.deepEqual(plan.steps.map((s) => s.monsterId).sort(), ["goo", "hitter", "tank"]);
  assert.equal(plan.steps.at(-1).monsterId, "tank");
  assert.equal(plan.done, 1);
  assert.deepEqual(plan.rare.map((r) => r.monsterId).sort(), ["frog", "phoenix"]);
  assert.deepEqual(plan.risky, ["brute"]);
  assert.deepEqual(plan.slow, ["wall", "boss", "snow"]);
});

test("eigene Schalter der Seltene-Jagd bleiben unberuehrt, gesetzte werden zurueckgenommen", async () => {
  const { rarePatch } = await import("../../runtime/tracktrix/plan.ts");
  const rare = [{ monsterId: "phoenix" }, { monsterId: "frog" }];
  const on = rarePatch(rare, { phoenix: { enabled: true, priority: 100 } }, []);
  assert.deepEqual(Object.keys(on.rules), ["frog"]);
  assert.equal(on.rules.frog.enabled, true);
  assert.deepEqual(on.added, ["frog"]);
  const off = rarePatch([], { phoenix: { enabled: true }, frog: { enabled: true } }, on.added);
  assert.deepEqual(off.rules, { frog: { enabled: false } });
  assert.deepEqual(off.added, []);
});

test("beim Ziel bleiben, bis die Stufe voll ist, dann die naechstschnellste", async () => {
  const { buildPlan, pickTarget } = await import("../../runtime/tracktrix/plan.ts");
  const monsters = [mob("goo", 100), mob("tank", 3000)];
  const before = buildPlan(monsters, {}, power);
  assert.equal(pickTarget(before, { monsterId: "tank", next: 10 }).monsterId, "tank");
  const after = buildPlan(monsters, { tank: { score: 10 } }, power);
  assert.equal(pickTarget(after, { monsterId: "tank", next: 10 }).monsterId, "goo");
});

test("haengt der Anmarsch an einem Brocken, wird er erkannt", async () => {
  const { stuckOn } = await import("../../runtime/tracktrix/plan.ts");
  const convoy = (hp, label = "TrackTrix: Pom Pom") => ({ label, huntTravel: { defenseTargets: [{ mtype: "pinkgoblin", hp }] } });
  assert.equal(stuckOn(convoy(1_890_000), power), "pinkgoblin");
  assert.equal(stuckOn(convoy(2000), power), null);
  assert.equal(stuckOn(convoy(1_890_000, "monster-hunt"), power), null);
});
