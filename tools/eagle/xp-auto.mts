// Eagle XP-Optimizer: waehlt periodisch das Farmziel mit der besten XP/h und schickt die Gruppe dorthin.
// Laeuft ausserhalb des Coordinators und nutzt nur dessen oeffentliche HTTP-Schnittstelle (/party-api/state, /focus, /command),
// genau wie das Dashboard. Der Kern der Konsole bleibt unveraendert.
//
//   node tools/eagle/xp-auto.mts [--apply] [--base http://127.0.0.1:3010] [--interval 600] [--gain 1.15] [--cooldown 1800] [--allow-risky]
//
// Ohne --apply wird nur protokolliert, was getan wuerde (Trockenlauf). Protokoll: data/xp-auto.jsonl
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { rankMonsters, type PartyMember, type RankedMonster } from "../../dashboard/lib/xp-rank.ts";

const arg = (name: string, d?: string) => { const i = process.argv.indexOf("--" + name); return i < 0 ? d : (process.argv[i + 1]?.startsWith("--") ? "true" : process.argv[i + 1] ?? "true"); };
const BASE = arg("base", "http://127.0.0.1:3010")!;
const APPLY = process.argv.includes("--apply");
const ALLOW_RISKY = process.argv.includes("--allow-risky");
const INTERVAL_S = Number(arg("interval", "600"));
const GAIN = Number(arg("gain", "1.15"));         // neues Ziel muss mindestens so viel besser sein
const COOLDOWN_S = Number(arg("cooldown", "1800")); // nach einem Wechsel mindestens so lange bleiben
const ONCE = process.argv.includes("--once");
const DATA = process.env.AL_DATA_DIR || path.resolve(import.meta.dirname, "../../data");
mkdirSync(DATA, { recursive: true });
const LOG = path.join(DATA, "xp-auto.jsonl");
const log = (evt: string, extra: Record<string, unknown> = {}) => {
  const row = { t: new Date().toISOString(), evt, apply: APPLY, ...extra };
  appendFileSync(LOG, JSON.stringify(row) + "\n");
  console.log(row.t.slice(11, 19), evt, JSON.stringify(extra).slice(0, 400));
};
const HEADERS = { "Content-Type": "application/json", Origin: BASE.replace("127.0.0.1", "localhost"), Host: new URL(BASE).host.replace("127.0.0.1", "localhost") };
async function get(p: string) { const r = await fetch(BASE + "/party-api" + p); if (!r.ok) throw new Error(p + " " + r.status); return r.json() as Promise<any>; }
async function post(p: string, body: unknown) {
  const r = await fetch(BASE + "/party-api" + p, { method: "POST", headers: HEADERS, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(p + " " + r.status + " " + text.slice(0, 200));
  return text;
}

let lastSwitch = 0;
async function cycle() {
  const s = await get("/state");
  const leader: string | null = s.leader;
  if (!leader) return log("skip", { why: "kein Anführer" });
  const snaps = s.characterSnapshots || {}, chars = s.characters || {};
  const party: PartyMember[] = [];
  for (const name of new Set([...Object.keys(chars), ...Object.keys(snaps)])) {
    const c = { ...snaps[name], ...chars[name] };
    if (c.ctype === "merchant" || !c.attack || !c.frequency || !c.max_hp) continue;
    party.push({ name, ctype: c.ctype, level: c.level || 1, attack: c.attack, frequency: c.frequency, maxHp: c.max_hp, armor: c.armor || 0, resistance: c.resistance || 0 });
  }
  if (party.length < 2) return log("skip", { why: "weniger als 2 Kämpfer mit Werten", fighters: party.length });
  const lead = chars[leader] || {};
  // Nicht eingreifen, solange Events, Rückkehr/Konvoi, Dungeons oder Monster-Hunt das Steuer haben.
  const busy = lead.activeEvent || lead.activeEventId || s.eventReturn || s.activeConvoy || s.monsterHunt || lead.dungeon?.cave || lead.rip || !(lead.map === 'main' || lead.map === 'winterland' || lead.map === 'desertland');
  if (busy) return log("skip", { why: "Anführer beschäftigt (Event/Konvoi/Hunt/Dungeon/tot)" });
  const ranked = rankMonsters(s.bestiaryCatalog || [], party, 40);
  const okSet = ranked.filter(r => r.verdict === "ok" || (ALLOW_RISKY && r.verdict === "risky"));
  if (!okSet.length) return log("skip", { why: "kein sicheres Ziel in der Rangliste" });
  const best = okSet[0];
  const currentId: string | undefined = (s.monsterFocus || [])[0];
  const cur = ranked.find(r => r.id === currentId);
  const top3 = okSet.slice(0, 3).map(r => ({ id: r.id, xph: +(r.xpPerHour / 1e6).toFixed(1), v: r.verdict, danger: +r.danger.toFixed(1) }));
  const sinceSwitch = (Date.now() - lastSwitch) / 1000;
  const better = !cur || cur.verdict === "too-hard" || best.xpPerHour >= cur.xpPerHour * GAIN;
  if (best.id === currentId || !better) return log("stay", { current: currentId, current_xph: cur ? +(cur.xpPerHour / 1e6).toFixed(1) : null, top3 });
  if (lastSwitch && sinceSwitch < COOLDOWN_S) return log("hold", { why: "Abkühlzeit", seit_s: Math.round(sinceSwitch), wanted: best.id, top3 });
  log("switch", { from: currentId || null, to: best.id, from_xph: cur ? +(cur.xpPerHour / 1e6).toFixed(1) : null, to_xph: +(best.xpPerHour / 1e6).toFixed(1), map: best.map, danger: +best.danger.toFixed(1), verdict: best.verdict, top3 });
  if (!APPLY) return;
  const rec = (s.bestiaryCatalog || []).find((m: any) => m.id === best.id)?.spawnRecords?.filter((r: any) => r.map === best.map && !r.restrictions?.length).sort((a: any, b: any) => (b.count || 0) - (a.count || 0))[0];
  if (!rec || rec.x === undefined || rec.y === undefined) return log("abort", { why: "keine Spawn-Position", id: best.id });
  const location = { id: `${rec.map}:${rec.x},${rec.y}`, map: rec.map, mapName: rec.mapName, x: rec.x, y: rec.y, boundary: rec.boundary, polygon: rec.polygon, monsterIds: [best.id] };
  await post("/focus", { character: leader, monsterFocus: [best.id] });
  await post("/command", { character: leader, type: "party-monster-travel", location, farmingMonsterIds: [best.id], label: `XP optimized: ${best.name} in ${rec.mapName || rec.map}` });
  lastSwitch = Date.now();
  log("applied", { leader, to: best.id });
}

log("start", { base: BASE, interval_s: INTERVAL_S, gain: GAIN, cooldown_s: COOLDOWN_S, allow_risky: ALLOW_RISKY });
for (;;) {
  try { await cycle(); } catch (e) { log("error", { error: String((e as Error).message || e) }); }
  if (ONCE) break;
  await new Promise(r => setTimeout(r, INTERVAL_S * 1000));
}
