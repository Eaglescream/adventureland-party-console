const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../characters/shared.js"), "utf8");
const from = source.indexOf("  var lastBurstPull"), to = source.indexOf("  async function kiteIfNeeded(", from);
const goo = (id, extra) => Object.assign({ id, type: "monster", mtype: "goo", visible: true, target: null, attack: 10 }, extra);

function load({ monsters, mp = 5000, mode = "scatter", definition = {} }) {
  const casts = [];
  const context = {
    farmingMode: mode, partyFarmingMonsterType: "goo", joinedEvent: null, scatterHolds: () => mode === "scatter",
    character: { ctype: "mage", name: "Mage", mp, max_mp: 5000, max_hp: 6000 },
    G: { skills: { cburst: { mp: 80 } }, monsters: { goo: Object.assign({ attack: 10, frequency: 1, hp: 100 }, definition) } },
    parent: { entities: Object.fromEntries(monsters.map((m) => [m.id, m])) },
    can_use: () => true, is_on_cooldown: () => false, is_in_range: (m) => !m.far,
    use_skill: async (name, targets) => casts.push([name, targets]),
    Date,
  };
  vm.createContext(context);
  vm.runInContext(source.slice(from, to), context);
  return { context, casts };
}

test("zieht freie Farm-Monster mit je 1 Mana, hoechstens 16 und nicht im Dauerfeuer", async () => {
  const monsters = Array.from({ length: 20 }, (_, i) => goo("g" + i));
  const { context, casts } = load({ monsters });
  assert.equal(await context.burstPull(), true);
  assert.equal(casts[0][0], "cburst");
  assert.equal(casts[0][1].length, 16);
  assert.ok(casts[0][1].every((t) => t[1] === 1));
  assert.equal(await context.burstPull(), false);
});

test("zieht nicht bei Gefahr, wenig Mana, falschem Modus oder zu wenigen freien Zielen", async () => {
  const four = [goo("a"), goo("b"), goo("c"), goo("d")];
  for (const setup of [
    { monsters: four, mode: "default" },
    { monsters: four, mp: 1500 },
    { monsters: four, definition: { attack: 360 } },
    { monsters: four, definition: { reflection: 10 } },
    { monsters: [goo("a"), goo("b", { target: "Other" }), goo("c", { far: true }), goo("d", { mtype: "bee" })] },
  ]) assert.equal(await load(setup).context.burstPull(), false);
});

test("Angreifer, die schon dran sind, zaehlen auf das Schadensbudget", async () => {
  // Budget 5 % von 6000 = 300/s, je Goo 10/s: 30 Angreifer moeglich, 28 sind schon dran.
  const monsters = [...Array.from({ length: 28 }, (_, i) => goo("on" + i, { target: "Mage" })), goo("a"), goo("b"), goo("c"), goo("d")];
  assert.equal(await load({ monsters }).context.burstPull(), false);
});
