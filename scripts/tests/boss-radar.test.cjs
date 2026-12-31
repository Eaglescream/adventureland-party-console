const test = require("node:test");
const assert = require("node:assert/strict");

test("nur frische Sichtungen, fehlende Tracktrix-Stufen zuerst, eigener Server markiert", async () => {
  const { radar } = await import("../../runtime/radar/radar.ts");
  const now = Date.parse("2026-12-31T12:00:00Z");
  const seen = (type, extra) => ({ type, map: "cave", x: 1.4, y: 2.6, hp: 50, serverRegion: "EU", serverIdentifier: "I", lastSeen: "2026-12-31T11:59:00Z", ...extra });
  const monster = (id, hp) => ({ id, name: id, hp, definition: { achievements: [[1, "stat", "hp", 10]] } });
  const rows = radar([
    seen("franky"), seen("phoenix", { serverRegion: "US", serverIdentifier: "PVP" }),
    seen("mvampire", { lastSeen: "2026-12-31T11:00:00Z" }), seen("goo"),
  ], [monster("franky", 100), monster("phoenix", 50), monster("mvampire", 100)], { franky: { score: 5 } }, "EUI", now);
  assert.deepEqual(rows.map((r) => r.type), ["phoenix", "franky"]);
  assert.deepEqual([rows[0].pvp, rows[0].here, rows[1].here, rows[0].need.more, rows[1].need], [true, false, true, 1, null]);
  assert.deepEqual(radar({ error: "x" }, [], null, "EUI", now), []);
});
