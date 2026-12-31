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
function load(names, map = "main") {
  const items = Array.from({ length: 42 }, (_, i) => names[i] ? { name: names[i] } : null);
  const context = {
    root: {}, character: { map, items, isize: 42 },
    sleep: async () => {},
    runtimeCurrent: () => true, banking: false, bankQueued: false, upgrading: false, stocking: false,
    anniversaryBusy: false, gatheringActive: false, luckyUpgradeService: null,
    swap: async (a, b) => { const t = items[a]; items[a] = items[b]; items[b] = t; },
  };
  vm.createContext(context);
  vm.runInContext(body("  function cleanoutProtected(", "  function cleanoutPriority(") +
    body("  function computerReach(", "  async function merchantVisitBank("), context);
  const layout = () => items.map((item, i) => item && i + ":" + item.name).filter(Boolean);
  return { context, layout };
}

test("mit Computer entfaellt der Weg zum NPC, ausser aus der Bank heraus", async () => {
  for (const name of ["computer", "supercomputer"]) {
    const { context } = load({ 3: name });
    assert.equal(context.computerReach(), true);
  }
  for (const [items, map] of [[{}, "main"], [{ 3: "computer" }, "bank"], [{ 3: "computer" }, "bank_b"]]) {
    const { context } = load(items, map);
    assert.equal(context.computerReach(), false);
  }
});

test("Computer ist geschuetzt wie die Tracktrix", () => {
  const { context } = load({});
  assert.ok(context.isPersonalTracker({ name: "computer" }));
  assert.ok(context.cleanoutProtected({ name: "computer" }));
});

test("Tracktrix liegt ganz hinten, der Computer davor; einer allein liegt ganz hinten", async () => {
  const both = load({ 0: "computer", 1: "tracker", 2: "staff" });
  await both.context.keepTracktrixLast();
  await both.context.keepTracktrixLast();
  assert.deepEqual(both.layout(), ["2:staff", "40:computer", "41:tracker"]);
  const alone = load({ 5: "computer" });
  await alone.context.keepTracktrixLast();
  assert.deepEqual(alone.layout(), ["41:computer"]);
});

test("Abholung nimmt einem Kaempfer den Computer nie weg", async () => {
  const { collectionPickups } = await import("../../runtime/coordinator/merchant/collection-pickups.ts");
  const state = { merchantCharacter: "Sell", statuses: { Sell: { items: [] }, Rogue: { items: [{ slot: 3, item: { name: "computer" } }] } },
    autoItemMarks: { Sell: { "computer@+0": "bank" } } };
  const { keep, bank } = collectionPickups(state, "Rogue");
  assert.equal(keep.length + bank.length, 0);
});
