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
// Origin = die Adresse, unter der wir die Konsole ansprechen (Same-Origin-Regel des Gateways, wie beim Dashboard).
const HEADERS = { "Content-Type": "application/json", Origin: new URL(BASE).origin };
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
  const stale = (x: any) => x && x.epoch && Date.now() - x.epoch > 20 * 60000;
  const busy = (s.activeConvoy && !stale(s.activeConvoy)) || lead.activeEvent || lead.activeEventId || s.monsterHunt || lead.dungeon?.cave || lead.rip || !(lead.map === 'main' || lead.map === 'winterland' || lead.map === 'desertland');
  if (busy) return log("skip", { why: "Anführer beschäftigt (Event/Konvoi/Hunt/Dungeon/tot)" });
  const ranked = rankMonsters(s.bestiaryCatalog || [], party, 40);
  const okSet = ranked.filter(r => r.verdict === "ok" || (ALLOW_RISKY && r.verdict === "risky"));
  if (!okSet.length) return log("skip", { why: "kein sicheres Ziel in der Rangliste" });
  const best = okSet[0];
  const currentId: string | undefined = (s.monsterFocus || [])[0];
  const cur = ranked.find(r => r.id === currentId);
  const top3 = okSet.slice(0, 3).map(r => ({ id: r.id, xph: +(r.xpPerHour / 1e6).toFixed(1), v: r.verdict, danger: +r.danger.toFixed(1) }));
  // Steht die Gruppe ueberhaupt dort, wo das Fokusziel spawnt? Der Fokus allein bewegt niemanden: ohne Reise stehen sie
  // nach einem Ziel-/Gebietswechsel oder einem Recovery oft in einem Gebiet ohne das Zielmonster und laufen leer.
  const recsOf = (id: string) => ((s.bestiaryCatalog || []).find((m: any) => m.id === id)?.spawnRecords || []).filter((r: any) => !r.restrictions?.length && r.boundary);
  const inside = (id: string, margin = 120) => recsOf(id).some((r: any) => r.map === lead.map && lead.x >= r.boundary[0] - margin && lead.x <= r.boundary[2] + margin && lead.y >= r.boundary[1] - margin && lead.y <= r.boundary[3] + margin);
  const idleS = lead.combat?.lastAttackAt ? (Date.now() - lead.combat.lastAttackAt) / 1000 : null;
  const misplaced = !!currentId && !inside(currentId);
  const sinceSwitch = (Date.now() - lastSwitch) / 1000;
  if (misplaced && best.id === currentId && (!lastSwitch || sinceSwitch > 300)) {
    log("relocate", { why: "Gruppe steht nicht im Spawngebiet des Fokusziels", id: currentId, at: { map: lead.map, x: Math.round(lead.x), y: Math.round(lead.y) }, idle_s: idleS === null ? null : Math.round(idleS), competition: lead.farmCompetition?.monsters });
    if (!APPLY) return;
    const rec0 = recsOf(currentId).sort((a: any, b: any) => (b.count || 0) - (a.count || 0))[0];
    const location0 = { id: `${rec0.map}:${rec0.x},${rec0.y}`, map: rec0.map, mapName: rec0.mapName, x: rec0.x, y: rec0.y, boundary: rec0.boundary, polygon: rec0.polygon, monsterIds: [currentId] };
    await post("/command", { character: leader, type: "party-monster-travel", location: location0, farmingMonsterIds: [currentId], label: `XP optimized: back to ${currentId} in ${rec0.mapName || rec0.map}` });
    lastSwitch = Date.now();
    return log("applied", { leader, to: currentId, relocate: true });
  }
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
// Zielwahl alle INTERVAL_S; dazwischen alle WATCH_S ein Leerlauf-Waechter: steht der Anfuehrer laenger als IDLE_S ohne Angriff
// (und ist nicht beschaeftigt), kommt die Gruppe sofort ins Spawngebiet des Fokusziels zurueck.
const WATCH_S = Number(arg("watch", "30")), IDLE_S = Number(arg("idle", "150"));
let lastCycle = 0, lastRelocate = 0;
async function watchdog() {
  const s = await get("/state");
  const leader: string | null = s.leader, lead = leader ? s.characters?.[leader] : null;
  if (!lead || lead.rip || (s.activeConvoy && !(s.activeConvoy.epoch && Date.now() - s.activeConvoy.epoch > 20 * 60000)) || s.monsterHunt || lead.activeEvent || lead.dungeon?.cave) return;
  const idle = lead.combat?.lastAttackAt ? (Date.now() - lead.combat.lastAttackAt) / 1000 : null;
  if (idle === null || idle < IDLE_S || Date.now() - lastRelocate < 300000) return;
  lastCycle = 0; // Zielwahl sofort neu rechnen; sie holt die Gruppe bei Bedarf zurueck
  lastRelocate = Date.now();
  log("idle", { idle_s: Math.round(idle), map: lead.map, x: Math.round(lead.x), y: Math.round(lead.y) });
}
for (;;) {
  try {
    await watchdog();
    if (Date.now() - lastCycle >= INTERVAL_S * 1000) { lastCycle = Date.now(); await cycle(); }
  } catch (e) { log("error", { error: String((e as Error).message || e) }); }
  if (ONCE) break;
  await new Promise(r => setTimeout(r, WATCH_S * 1000));
}
