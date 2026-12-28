const test = require("node:test");
const assert = require("node:assert/strict");

const quest = (id, count = 1) => ({ monsterHunt: { id, count, remainingMs: 60_000 } });
const hunt = () => ({ participants: ["Heal", "Rogue"], owner: "Rogue", stage: "farming" });

test("Harpy (springt bei Treffern weg) wird nicht gejagt, die naechste Hunt kommt dran", async () => {
  const policy = await import("../../runtime/hunt/policy.ts");
  const statuses = { Heal: quest("crabx", 74), Rogue: quest("harpy") };
  assert.equal(policy.selection(hunt(), "Heal", statuses, {}).quest.id, "crabx");
  assert.deepEqual(policy.missions(hunt(), "Heal", statuses, {}).map((m) => m.target), ["crabx"]);
  assert.equal(policy.selection(hunt(), "Heal", { Heal: quest("harpy"), Rogue: quest("harpy") }, {}), null);
});

test("eine fertige Harpy-Hunt wird weiter abgegeben", async () => {
  const policy = await import("../../runtime/hunt/policy.ts");
  const selected = policy.selection(hunt(), "Heal", { Heal: quest("harpy"), Rogue: quest("harpy", 0) }, {});
  assert.equal(selected.action, "claim");
});
