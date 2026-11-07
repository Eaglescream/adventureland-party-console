// Loest ein craftbares Item in seine Zutaten auf und sagt fuer jede Zutat,
// welches Monster sie mit welcher Rate droppt und wie viele Kills dafuer noetig sind.
// Aufruf: node tools/eagle/craft-farm.mts knifebelt [--base http://127.0.0.1:3010] [--count 2]
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const DATA = process.env.AL_DATA_DIR || path.resolve("data");
const GAME = path.resolve(".caracal/game_files/18285/data.js");

const argv = process.argv.slice(2);
const wanted = argv.find(a => !a.startsWith("--")) || "knifebelt";
const base = (argv.includes("--base") ? argv[argv.indexOf("--base") + 1] : "http://127.0.0.1:3010").replace(/\/$/, "");
const countIndex = argv.indexOf("--count");
const count = countIndex >= 0 ? Math.max(1, Number(argv[countIndex + 1]) || 1) : 1;

interface Drop { id: string; name?: string; rate: number; quantity?: number }
// definition/respawn/special stehen NICHT im Client-Itemschema, wohl aber im bestiaryCatalog
// der Party-API. Die Felder hier deklarieren, statt am Typ vorbei zu greifen (der Build
// laeuft mit tsc --noEmit und bricht sonst den gesamten Console-Kandidaten ab).
interface MonsterDefinition { respawn?: number; special?: boolean; cooperative?: boolean; stationary?: boolean }
interface SpawnRecord { map: string; mapName?: string; x: number; y: number; count: number; restrictions?: string[] }
interface Monster { id: string; name?: string; hp?: number; level?: number; drops?: Drop[]; spawnRecords?: SpawnRecord[]; definition?: MonsterDefinition }
interface CraftEntry { items?: [number, string, number?][]; cost?: number }

const sandbox: { G?: Record<string, any> } = { G: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(GAME, "utf8"), sandbox);
const G = sandbox.G || {};
const items: Record<string, any> = G.items || {};
const craft: Record<string, CraftEntry> = G.craft || {};

async function bestiary(): Promise<Monster[]> {
  const response = await fetch(`${base}/party-api/state`);
  if (!response.ok) throw new Error(`state ${response.status}`);
  const state = (await response.json()) as { bestiaryCatalog?: Monster[] };
  return state.bestiaryCatalog || [];
}

/** Rezept eines Items: craft-Eintrag oder null. */
function recipeOf(id: string): { qty: number; part: string; level?: number }[] | null {
  const entry = craft[id];
  if (!entry || !Array.isArray(entry.items)) return null;
  // Format: [Anzahl, itemId, Item-Level?]
  return entry.items.map(([qty, part, level]) => ({ qty: Number(qty) || 1, part, level }));
}

interface Node { id: string; name: string; qty: number; kind: "craft" | "base"; cost: number; parts?: Node[] }

function expand(id: string, qty: number): Node {
  const name = items[id]?.name || id;
  const parts = recipeOf(id);
  if (!parts) return { id, name, qty, kind: "base", cost: 0 };
  const entry = craft[id];
  return {
    id, name, qty, kind: "craft",
    cost: (Number(entry?.cost) || 0) * qty,
    parts: parts.map(p => expand(p.part, p.qty * qty)),
  };
}

function baseNodes(node: Node, acc: Node[] = []): Node[] {
  if (node.kind === "base") acc.push(node);
  else for (const part of node.parts || []) baseNodes(part, acc);
  return acc;
}

function mergeBy(nodes: Node[]): Node[] {
  const map = new Map<string, Node>();
  for (const node of nodes) {
    const existing = map.get(node.id);
    if (existing) existing.qty += node.qty;
    else map.set(node.id, { ...node });
  }
  return [...map.values()].sort((a, b) => a.id.localeCompare(b.id));
}

// Gemessener Gruppenschaden und Grenzen fuer die Farmbarkeit.
let GROUP_DPS = 1871;
try {
  const ranking = JSON.parse(fs.readFileSync(path.join(DATA, "xp-ranking.json"), "utf8"));
  if (Number(ranking.dps) > 0) GROUP_DPS = Number(ranking.dps);
} catch { /* ohne Ranking bleibt der zuletzt gemessene Wert */ }
const OVERHEAD_S = 1.2;
const KILLS_PER_HOUR_CEILING = 7000;  // gemessene Obergrenze der Gruppe an schwachen Monstern
const HP_CEILING = 200000;            // darueber ist ein Gegner fuer diese Gruppe kein Farmziel

function farmPlan(monsters: Monster[], nodes: Node[]) {
  return nodes.map(node => {
    const sources = monsters
      .map(monster => {
        const drop = (monster.drops || []).find(d => d.id === node.id);
        if (!drop || !(drop.rate > 0)) return null;
        const def = monster.definition || {};
        const perKill = drop.rate * (Number(drop.quantity) || 1);
        const kills = perKill > 0 ? Math.ceil(node.qty / perKill) : Infinity;
        const open = (monster.spawnRecords || []).filter(s => s.count > 0 && !(s.restrictions || []).includes("ignore"));
        const bestSpot = open.slice().sort((a, b) => b.count - a.count)[0];
        const respawn = Number(def.respawn);
        const hp = Number(monster.hp) || 0;

        // Farmbarkeit: kann die Gruppe dieses Monster ueberhaupt regelmaessig legen?
        let farmable = true, reason = "";
        if (def.special || def.cooperative) { farmable = false; reason = "Weltboss oder Gemeinschaftsgegner"; }
        else if (def.stationary) { farmable = false; reason = "ortsfest, nur in einer Instanz"; }
        else if (!open.length) { farmable = false; reason = "kein offener Spawn (Instanz oder nicht aktiv)"; }
        else if (!(respawn > 0)) { farmable = false; reason = "kein normaler Respawn"; }
        // Zu viel HP heisst nicht "unmoeglich", nur "teuer": Zeit pro Kill explodiert.
        const heavy = hp > HP_CEILING;
        if (farmable && heavy) reason = `sehr zaeh (${Math.round(hp / 1000)}k HP), nur mit staerkerer Gruppe sinnvoll`;

        let killsPerHour: number | null = null, hours: number | null = null;
        if (farmable && bestSpot) {
          const supply = (bestSpot.count * 3600) / respawn;
          const byDamage = 3600 / (hp / GROUP_DPS + OVERHEAD_S);
          killsPerHour = Math.max(1, Math.min(supply, byDamage, KILLS_PER_HOUR_CEILING));
          if (Number.isFinite(kills)) hours = +(kills / killsPerHour).toFixed(1);
        }
        return {
          monster: monster.id, farmable, heavy, reason,
          level: monster.level ?? null, hp: monster.hp ?? null,
          chance: drop.rate, quantity: drop.quantity ?? 1,
          kills_needed: Number.isFinite(kills) ? kills : 0,
          map: bestSpot?.map ?? null, spawns: bestSpot?.count ?? 0,
          kills_per_hour: killsPerHour === null ? null : Math.round(killsPerHour),
          hours,
        };
      })
      .filter(Boolean)
      // Wichtig: erst was farmbar ist, dann die schnellste Quelle. Eine schlechtere Chance bei
      // einem Gegner, den die Gruppe wirklich legt, schlaegt jede Droprate bei einem Weltboss.
      .sort((a: any, b: any) => Number(b.farmable) - Number(a.farmable) || Number(a.heavy) - Number(b.heavy) || (a.hours ?? 1e9) - (b.hours ?? 1e9));
    return { id: node.id, name: node.name, qty: node.qty, buy: items[node.id]?.g ?? null, sources };
  });
}

const report: any = { at: new Date().toISOString(), item: wanted, count, tree: null, bases: [], plan: [] };
try {
  const monsters = await bestiary();
  report.tree = expand(wanted, count);
  report.bases = mergeBy(baseNodes(report.tree));
  report.plan = farmPlan(monsters, report.bases);
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, `craft-${wanted}.json`), JSON.stringify(report, null, 1));
  print(report);
} catch (error) {
  console.error("craft-farm error", String(error));
  process.exit(1);
}

function print(data: any) {
  const g = (n: number) => `${Math.round(n).toLocaleString("de-DE")} g`;
  const value = (id: string) => Number(items[id]?.g) || 0;
  console.log(`\n${data.tree.name} (${data.tree.id}) x${data.count}`);
  const walk = (node: any, depth = 0) => {
    const pad = "  ".repeat(depth);
    if (node.kind === "craft") {
      console.log(`${pad}${node.qty}x ${node.name} — craften, ${g(node.cost)} Herstellkosten`);
      for (const part of node.parts) walk(part, depth + 1);
    } else {
      console.log(`${pad}${node.qty}x ${node.name}${value(node.id) ? ` — Marktwert ${g(value(node.id))}/Stueck` : ""}`);
    }
  };
  walk(data.tree);
  console.log("\nBeschaffung, sortiert nach Farmbarkeit:");
  for (const row of data.plan) {
    const good = row.sources.filter((s: any) => s.farmable);
    const bad = row.sources.filter((s: any) => !s.farmable);
    if (!good.length) {
      console.log(`  ${row.qty}x ${row.name}: nichts farmbar${row.buy ? `, Marktwert ${g(row.buy)}/Stueck` : ""}`);
      for (const s of bad.slice(0, 2)) console.log(`      ${s.monster}: ${s.reason}`);
      continue;
    }
    for (const s of good.slice(0, 3)) {
      const pct = (s.chance * 100).toFixed(s.chance < 0.01 ? 4 : 2);
      console.log(`  ${row.qty}x ${row.name}: ${s.monster} auf ${s.map} — ${pct}% Chance, ca. ${s.kills_needed.toLocaleString("de-DE")} Kills` +
        `${s.kills_per_hour ? `, ~${s.kills_per_hour}/h` : ""}${s.hours !== null ? `, also ${s.hours} h` : ""}${s.heavy ? " [zaeh]" : ""}`);
    }
    if (bad.length) console.log(`      nicht nutzbar: ${bad.slice(0, 2).map((s: any) => `${s.monster} (${s.reason})`).join(", ")}`);
  }
}
