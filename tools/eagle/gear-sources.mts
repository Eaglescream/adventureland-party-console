// Phase 0 des Gearplaners: fuer jedes Teil der Vorlagen (Beginner/MidGame) die beste Beschaffungsroute
// samt Zeit. Nur lesend; aendert nichts am Spiel.
// Aufruf: node tools/eagle/gear-sources.mts [--base http://127.0.0.1:3010] [--preset Rogue_MidGame] [--json]
// Quellen: merchantCatalog.allItems[].meta.world.drops (Monster UND Karten-Tabellen samt Ketten wie
// "open statamulet"), bestiaryCatalog (Spawns, Respawn, definition), G.craft (Rezepte), G.npcs (Laeden).
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { PRESETS } from "../../runtime/gear-plan/presets.ts";
import { createRouter, type Bestiary as RBestiary, type DropRow, type Route } from "../../runtime/gear-plan/sources.ts";

const argv = process.argv.slice(2);
const arg = (name: string, fallback = "") => (argv.includes(name) ? argv[argv.indexOf(name) + 1] || fallback : fallback);
const base = (arg("--base") || "http://127.0.0.1:3010").replace(/\/$/, "");
const onlyPreset = arg("--preset");
const asJson = argv.includes("--json");
const DATA = process.env.AL_DATA_DIR || path.resolve("data");

// Spielversion nicht fest verdrahten: hoechste Nummer unter .caracal/game_files.
const gameRoot = path.resolve(".caracal/game_files");
const version = fs.readdirSync(gameRoot).filter(n => /^\d+$/.test(n)).sort((a, b) => Number(b) - Number(a))[0];
const sandbox: { G?: Record<string, any> } = { G: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(gameRoot, version!, "data.js"), "utf8"), sandbox);
const G = sandbox.G || {};

interface SpawnRecord { map: string; count: number; restrictions?: string[] }
interface Bestiary { id: string; name?: string; hp?: number; definition?: Record<string, any>; spawnRecords?: SpawnRecord[] }
interface CatalogItem { id: string; meta?: { world?: { drops?: DropRow[] } } }
interface Slot { name: string; level: number; stat_type?: string }
interface Preset { classKey: string; gear: Record<string, Slot> }
interface Character { name: string; ctype?: string; luck?: number; slots?: Record<string, { item?: { name: string; level?: number } }>; items?: ({ item?: { name: string; q?: number } } | null)[] }

const state = (await (await fetch(`${base}/party-api/state`)).json()) as Record<string, any>;
const catalog = new Map<string, CatalogItem>(((state.merchantCatalog?.allItems || []) as CatalogItem[]).map(entry => [entry.id, entry]));
const bestiary = new Map<string, Bestiary>(((state.bestiaryCatalog || []) as Bestiary[]).map(entry => [entry.id, entry]));
const presets: Record<string, Preset> = Object.fromEntries(PRESETS.map(p => [p.presetId || p.name, { classKey: p.classKey, gear: p.gear as Record<string, Slot> }]));

// Gemessene Gruppenwerte (Rueckfall: gleiche Annahmen wie craft-farm.mts).
let dps = 1871;
try { dps = Number(JSON.parse(fs.readFileSync(path.join(DATA, "xp-ranking.json"), "utf8")).dps) || dps; } catch { /* Rueckfall */ }
const fighters = (Object.values(state.characters || {}) as Character[]).filter(c => c.ctype && c.ctype !== "merchant");
const luckList = fighters.map(c => Number(c.luck) || 100).sort((a, b) => a - b);
const luck = luckList.length ? luckList[Math.floor(luckList.length / 2)]! : 100;
const rollers = Math.max(1, Math.min(3, fighters.length || 3));
const GOLD_PER_HOUR = Number(arg("--gold-per-hour")) || 3.8e6; // gemessen, siehe Skill eagle-console-fork
const KILLS_CEILING = 7000;

// Bestand ueber das ganze Konto (Inventare, getragen, Bank).
const owned = new Map<string, number>();
function own(name?: string, q = 1) { if (name) owned.set(name, (owned.get(name) || 0) + q); }
for (const c of Object.values(state.characters || {}) as Character[]) {
  for (const entry of c.items || []) own(entry?.item?.name, entry?.item?.q || 1);
  for (const slot of Object.values(c.slots || {})) own(slot?.item?.name);
}
for (const pack of Object.values((state.bank?.packs || {}) as Record<string, ({ item?: { name: string; q?: number } } | null)[]>))
  for (const entry of pack || []) own(entry?.item?.name, entry?.item?.q || 1);

function shopPrice(item: string): number | null {
  for (const npc of Object.values(G.npcs || {}) as any[]) {
    if (Array.isArray(npc?.items) && npc.items.includes(item) && Number(G.items?.[item]?.g) > 0) return Number(G.items[item].g);
  }
  return null;
}
const route = createRouter({
  drops: item => ((catalog.get(item)?.meta?.world?.drops || []) as DropRow[]),
  bestiary: bestiary as Map<string, RBestiary>,
  craft: G.craft || {},
  shopPrice, dps, luck, rollers, goldPerHour: GOLD_PER_HOUR,
});

interface Row { slot: string; item: string; level: number; have: number; route: Route; levelWork: string }
function analyse(name: string, preset: Preset): Row[] {
  const rows: Row[] = [];
  for (const [slot, wish] of Object.entries(preset.gear)) {
    const copies = slot === "ring2" || slot === "earring2" ? 1 : 1;
    const have = owned.get(wish.name) || 0;
    rows.push({
      slot, item: wish.name, level: wish.level, have,
      route: route(wish.name, copies),
      levelWork: wish.level > 0 ? `+${wish.level}: Compound/Upgrade ueber den Haendler` : "",
    });
  }
  void name;
  return rows;
}

const result: Record<string, Row[]> = {};
for (const [name, preset] of Object.entries(presets)) {
  if (onlyPreset && name !== onlyPreset) continue;
  result[name] = analyse(name, preset);
}
fs.writeFileSync(path.join(DATA, "gear-sources.json"), JSON.stringify({ at: new Date().toISOString(), version, luck, rollers, dps, goldPerHour: GOLD_PER_HOUR, result }, null, 2));

if (asJson) {
  console.log(JSON.stringify(result, null, 1));
} else {
  console.log(`Spielversion ${version} | Luck ${luck} | Wuerfler ${rollers} | Gruppen-DPS ${Math.round(dps)} | Gold/h ${(GOLD_PER_HOUR / 1e6).toFixed(1)} Mio.`);
  let total = 0, farmable = 0;
  for (const [name, rows] of Object.entries(result)) {
    console.log(`\n== ${name}`);
    for (const r of rows) {
      total += 1;
      const ok = r.route.kind !== "none";
      if (ok) farmable += 1;
      const h = r.route.hours;
      const time = !ok ? "-" : h < 0.05 ? "<3 min" : h < 100 ? h.toFixed(1) + " h" : h < 2000 ? Math.round(h) + " h (" + Math.round(h / 24) + " d)" : "unrealistisch";
      const mark = r.have ? `[Bestand ${r.have}] ` : "";
      console.log(`${r.slot.padEnd(9)} ${(r.item + "+" + r.level).padEnd(20)} ${mark}${time.padStart(15)}  ${r.route.text}${r.route.notes?.length ? " | " + r.route.notes.join("; ") : ""}`);
    }
  }
  console.log(`\nMit Quelle: ${farmable} von ${total} Slots (Ergebnis auch in data/gear-sources.json)`);
}
