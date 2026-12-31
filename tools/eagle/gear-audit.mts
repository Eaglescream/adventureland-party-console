// Ausruestungs-Audit: liest die getragenen Teile aus dem Konsolenzustand, summiert die
// Kampfwerte und zeigt je Slot, welche Teile im Spiel ueberhaupt besser sind.
// Aufruf: node tools/eagle/gear-audit.mts [--base http://127.0.0.1:3010] [--character Eaglescream]
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const GAME = path.resolve(".caracal/game_files/18285/data.js");
const DATA = process.env.AL_DATA_DIR || path.resolve("data");
const argv = process.argv.slice(2);
const base = (argv.includes("--base") ? argv[argv.indexOf("--base") + 1] : "http://127.0.0.1:3010").replace(/\/$/, "");
const only = argv.includes("--character") ? argv[argv.indexOf("--character") + 1] : null;

const sandbox: { G?: Record<string, any> } = { G: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(GAME, "utf8"), sandbox);
const items: Record<string, any> = sandbox.G?.items || {};
const sets: Record<string, any> = sandbox.G?.sets || {};

const STATS = ["attack", "armor", "hp", "mp", "luck", "crit", "apiercing", "lifesteal", "dex", "str", "int", "vit", "evasion", "resistance", "mp_reduction"] as const;
type Stat = typeof STATS[number];

const SLOT_STAT: Record<string, Stat> = {
  weapon: "attack", offhand: "armor", helmet: "armor", chest: "armor", pants: "armor",
  gloves: "armor", boots: "armor", belt: "armor", ring: "crit", earring: "dex",
  amulet: "dex", orb: "lifesteal",
};

interface SlotEntry { item?: { name: string; level?: number }; meta?: { definition?: Record<string, any>; world?: { set?: string | null } } }
interface Character { name: string; level?: number; luck?: number; armor?: number; hp?: number; mp?: number; slots?: Record<string, SlotEntry> }

const state = (await (await fetch(`${base}/party-api/state`)).json()) as { characters: Record<string, Character> };
const names = only ? [only] : ["Eaglescream", "EagleRanger0", "EagleRanger1"];

function statsOf(definition: Record<string, any>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const stat of STATS) {
    const value = Number(definition[stat]);
    if (Number.isFinite(value) && value !== 0) out[stat] = value;
  }
  return out;
}

/** Beste Alternative je Slot: gleiche Art, mindestens ein Wert besser. */
function betterOptions(slotType: string, worn: Record<string, number>, level: number, wclass: string | null, wtype: string | null) {
  const primary = SLOT_STAT[slotType] || "armor";
  return Object.entries(items)
    .filter(([, def]) => def?.type === slotType)
    // Nur was die Klasse auch tragen darf (Boegen fuer Ranger, Staebe nicht).
    .filter(([, def]) => !wclass || !def.class || (Array.isArray(def.class) ? def.class.includes(wclass) : def.class === wclass))
    // Waffen nur gleicher Bauart vergleichen: ein Bogen ist nicht besser als ein Stab.
    .filter(([, def]) => !wtype || slotType !== "weapon" || def.wtype === wtype)
    .map(([id, def]) => ({ id, name: def.name, primary: Number(def[primary]) || 0, set: setsOfItem(id), stats: statsOf(def) }))
    .filter(candidate => candidate.primary > (worn[primary] || 0))
    .sort((a, b) => b.primary - a.primary)
    .slice(0, 3);
}
function setsOfItem(id: string) {
  for (const [name, set] of Object.entries(sets)) if (set.items && set.items[id]) return name;
  return null;
}

const report: any[] = [];
for (const name of names) {
  const character = state.characters?.[name];
  if (!character) continue;
  const slots = character.slots || {};
  const mainhand = Object.entries(slots).find(([k]) => k.startsWith("mainhand"))?.[1];
  const wornClass = mainhand?.meta?.definition?.class ?? (mainhand?.item?.name ? items[mainhand.item.name]?.class : undefined);
  const charClass: string | null = Array.isArray(wornClass) ? String(wornClass[0]) : (wornClass ? String(wornClass) : null);
  const wornType = mainhand?.meta?.definition?.wtype ?? (mainhand?.item?.name ? items[mainhand.item.name]?.wtype : undefined);
  const weaponType: string | null = wornType ? String(wornType) : null;
  const totals: Record<string, number> = {};
  const rows: any[] = [];
  const setCount: Record<string, number> = {};
  for (const [slotName, entry] of Object.entries(slots)) {
    const itemName = entry?.item?.name;
    if (!itemName) continue;
    const def = entry?.meta?.definition || items[itemName] || {};
    const stats = statsOf(def);
    for (const [stat, value] of Object.entries(stats)) totals[stat] = (totals[stat] || 0) + value;
    const rawSet = entry?.meta?.world?.set || setsOfItem(itemName);
    const setName = typeof rawSet === "object" && rawSet ? String((rawSet as any).name ?? "") || null : (rawSet as string | null);
    if (setName) setCount[setName] = (setCount[setName] || 0) + 1;
    const type = def.type || slotName.replace(/[0-9]+$/, "");
    rows.push({
      slot: slotName, item: itemName, name: def.name || itemName, level: entry?.item?.level ?? 0,
      type, stats, set: setName,
      alternatives: betterOptions(type, stats, character.level || 1, charClass, weaponType),
    });
  }
  report.push({
    character: name, level: character.level ?? null,
    luck: character.luck ?? null, armor: character.armor ?? null, hp: character.hp ?? null, mp: character.mp ?? null,
    totals, sets: setCount, slots: rows,
  });
}

fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, "gear-audit.json"), JSON.stringify({ at: new Date().toISOString(), report }, null, 1));

for (const sheet of report) {
  console.log(`\n=== ${sheet.character} (Level ${sheet.level}, Luck ${sheet.luck}%, Ruestung ${sheet.armor})`);
  console.log("  Summe der Ausruestung:", Object.entries(sheet.totals).map(([k, v]) => `${k} +${v}`).join(", ") || "keine Werte gefunden");
  if (Object.keys(sheet.sets).length) console.log("  Sets:", Object.entries(sheet.sets).map(([k, v]) => `${k} (${v} Teile)`).join(", "));
  for (const row of sheet.slots) {
    const worn = Object.entries(row.stats).map(([k, v]) => `${k}+${v}`).join(" ") || "keine Werte";
    console.log(`  ${row.slot.padEnd(9)} ${(row.name + (row.level ? ` +${row.level}` : "")).padEnd(28)} ${worn}${row.set ? ` [${row.set}]` : ""}`);
    for (const option of row.alternatives.slice(0, 2))
      console.log(`      besser: ${option.name} (${option.primary} ${SLOT_STAT[row.type] || "armor"})${option.set ? ` [${option.set}]` : ""}`);
  }
}
