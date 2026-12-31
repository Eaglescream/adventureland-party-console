const test = require("node:test");
const assert = require("node:assert/strict");

const primling = { name: "offeringp", q: 8 };
const state = (extra = {}) => ({
  merchantCharacter: "Sell",
  statuses: { Sell: { items: [] }, Rogue: { items: [{ slot: 11, item: primling }] } },
  autoItemMarks: { Sell: { "offeringp@+0": "bank" } },
  autoUpgradeMarks: { Sell: { "firestaff@+0": { tiers: 9, quantity: 1 } } },
  upgradeOfferingRules: [{ name: "firestaff", floor: 7, ceiling: 8, offering: "offeringp" }],
  ...extra,
});
const load = () => import("../../runtime/coordinator/merchant/collection-pickups.ts");

test("Primling beim Kaempfer wird abgeholt, auch wenn ein Upgrade es braucht (dann behaelt es der Haendler)", async () => {
  const { collectionPickups } = await load();
  const { keep, bank } = collectionPickups(state(), "Rogue");
  assert.equal(bank.length, 0);
  assert.deepEqual(keep.map((m) => [m.slot, m.item.name, m.quantity, m.automaticPickup]), [[11, "offeringp", 8, true]]);
});

test("ohne Bedarf keine Sonderabholung, und der Haendler sammelt nicht bei sich selbst", async () => {
  const { collectionPickups } = await load();
  assert.equal(collectionPickups(state({ upgradeOfferingRules: [] }), "Rogue").keep.length, 0);
  assert.equal(collectionPickups(state(), "Sell").keep.length, 0);
});
