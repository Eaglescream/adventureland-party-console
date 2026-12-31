const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("Reise: Hunt und TrackTrix pausieren, wechseln, hinlaufen, zurueck und wiederherstellen", async () => {
  const { createRadarService } = await import("../../tools/eagle/radar-service.ts");
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "radar-"));
  const posts = [];
  let server = "EUI";
  const fighter = () => ({ name: "Mage", ctype: "mage", server, seenAt: Date.now(), gameParty: ["Mage"], max_hp: 6000, attack: 1000, frequency: 1 });
  const fake = async (url, init) => {
    const address = String(url);
    if (init?.method === "POST") {
      const body = JSON.parse(init.body);
      posts.push([address.replace(/^.*:3010/, ""), body]);
      if (body.realm) server = body.realm.slice(3);
      return { ok: true, json: async () => ({}) };
    }
    if (address.includes("aldata")) return { ok: true, json: async () => [{ type: "phoenix", map: "cave", x: 1, y: 2, hp: 100, serverRegion: "US", serverIdentifier: "II", lastSeen: new Date().toISOString() }] };
    if (address.endsWith("/eagle/tracktrix")) return { ok: true, json: async () => ({ enabled: true }) };
    return { ok: true, json: async () => ({ leader: "Mage", farmingPolicy: "hunt", characters: { Mage: fighter() }, bestiaryCatalog: [{ id: "phoenix", name: "Phoenix", definition: { attack: 10 } }], realmControl: {} }) };
  };
  const service = createRadarService(data, 3010, fake, async () => {});
  await assert.rejects(service.go("US II", "franky"), /gone/);
  await service.go("USII", "phoenix");
  await service.settled();
  assert.deepEqual(posts.map((p) => p[0]), ["/eagle/tracktrix", "/party-api/farming-mode", "/party-api/merchant/realm-switch", "/party-api/command"]);
  assert.equal(posts[2][1].realm, "SR_USII");
  assert.deepEqual(posts[3][1].location, { map: "cave", x: 1, y: 2 });
  assert.ok(fs.existsSync(path.join(data, "radar-hold.json")));
  posts.length = 0;
  await service.home();
  await service.settled();
  assert.deepEqual(posts.map((p) => [p[0], p[1].realm || p[1].mode || p[1].enabled]), [["/party-api/merchant/realm-switch", "SR_EUI"], ["/eagle/tracktrix", true], ["/party-api/farming-mode", "hunt"]]);
  assert.ok(!fs.existsSync(path.join(data, "radar-hold.json")));
});
