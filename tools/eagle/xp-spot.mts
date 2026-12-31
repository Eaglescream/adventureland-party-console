// Eagle XP-Optimizer v2: rechnet die Gruppe bei jedem Durchlauf aus dem Live-Zustand, misst die tatsaechliche XP/h je Ziel
// aus den Konsolen-Metriken, zieht fremde Spieler im Gebiet ab und waehlt danach den Spot.
// Laeuft ausserhalb des Coordinators und nutzt nur /party-api/state, /party-api/metrics, /focus und /command.
//
//   node tools/eagle/xp-spot.mts [--apply] [--base ...] [--interval 600] [--gain 1.15] [--cooldown 1800] [--allow-risky]
//
// Ohne --apply nur Trockenlauf. Protokoll: data/xp-auto.jsonl, Messwerte: data/xp-measure.json
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { rankMonsters, type PartyMember, type RankedMonster } from "../../dashboard/lib/xp-rank.ts";

const arg = (name: string, d?: string) => { const i = process.argv.indexOf("--" + name); return i < 0 ? d : (process.argv[i + 1]?.startsWith("--") ? "true" : process.argv[i + 1] ?? "true"); };
const BASE = arg("base", "http://127.0.0.1:3010")!;
const APPLY = process.argv.includes("--apply");
const ALLOW_RISKY = process.argv.includes("--allow-risky");
const INTERVAL_S = Number(arg("interval", "600"));
const GAIN = Number(arg("gain", "1.15"));
const COOLDOWN_S = Number(arg("cooldown", "1800"));
const ONCE = process.argv.includes("--once");
const MEASURE_ONLY = process.argv.includes("--measure-only"); // nur Messwerte fortschreiben, keine Befehle senden
const MEASURE_MIN_S = Number(arg("measure-min", "900"));
const DATA = process.env.AL_DATA_DIR || path.resolve(import.meta.dirname, "../../data");
mkdirSync(DATA, { recursive: true });
const LOG = path.join(DATA, "xp-auto.jsonl");
const STORE = path.join(DATA, "xp-measure.json");
// Ergebnis der Gruppenrechnung fuer die Oberflaeche: die aktuelle Top-Liste, unabhaengig vom --apply.
const RANKING = path.join(DATA, "xp-ranking.json");
const log = (evt: string, extra: Record<string, unknown> = {}) => {
  const row = { t: new Date().toISOString(), evt, apply: APPLY, ...extra };
  appendFileSync(LOG, JSON.stringify(row) + "\n");
  console.log(row.t.slice(11, 19), evt, JSON.stringify(extra).slice(0, 600));
};
const HEADERS = { "Content-Type": "application/json", Origin: new URL(BASE).origin };
async function get(p: string) { const r = await fetch(BASE + "/party-api" + p); if (!r.ok) throw new Error(p + " " + r.status); return r.json() as Promise<any>; }
async function post(p: string, body: unknown) {
  const r = await fetch(BASE + "/party-api" + p, { method: "POST", headers: HEADERS, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(p + " " + r.status + " " + text.slice(0, 200));
  return text;
}

/** Gruppe aus dem Live-Zustand: gameParty des Anfuehrers, sonst alle Kaempferklassen mit kaempfbaren Werten. */
function fightersOf(s: any): { leader: string | null; party: PartyMember[]; members: string[] } {
  const leader: string | null = s.leader || null;
  const chars = s.characters || {}, snaps = s.characterSnapshots || {};
  const norm = (n: string) => ({ ...(snaps[n] || {}), ...(chars[n] || {}) });
  let members: string[] = leader ? (chars[leader]?.gameParty || []) : [];
  if (!members.length) members = Object.keys(chars).filter(n => chars[n]?.ctype !== "merchant");
  const party: PartyMember[] = [];
  for (const name of members) {
    const c = norm(name);
    if (c.ctype === "merchant" || !c.attack || !c.frequency || !c.max_hp) continue;
    party.push({ name, ctype: c.ctype, level: c.level || 1, attack: c.attack, frequency: c.frequency, maxHp: c.max_hp, armor: c.armor || 0, resistance: c.resistance || 0 });
  }
  return { leader, party, members };
}

/** Gemessene XP/h je Monster aus den Konsolen-Metriken; XP eines Fensters wird nach Kill-Anteil verteilt. */
async function measure(members: string[]): Promise<Record<string, { xp: number; seconds: number; kills: number; at: number }>> {
  const out: Record<string, { xp: number; seconds: number; kills: number; at: number }> = {};
  const to = Date.now(), from = to - 3 * 3600 * 1000;
  let d: any;
  try { d = await get(`/metrics?from=${from}&to=${to}`); } catch { return out; }
  for (const point of d.points || []) {
    for (const v of point.values || []) {
      // Nur Fenster der aktuellen Gruppe zaehlen: Messungen fremder/alter Gruppen (z. B. Warri-Trio) sagen hier nichts.
      if (!members.includes(v.character)) continue;
      const credits: { monster: string; count: number }[] = (v.credits || []).filter((q: any) => q?.monster);
      const total = credits.reduce((a, q) => a + (q.count || 0), 0);
      if (!total) continue;
      const xpGain = Math.max(0, (v.last?.xp ?? 0) - (v.first?.xp ?? 0));
      const secs = Math.max(0, ((v.last?.at ?? 0) - (v.first?.at ?? 0)) / 1000);
      if (!secs || !xpGain) continue;
      for (const q of credits) {
        const share = (q.count || 0) / total;
        const e = (out[q.monster] ||= { xp: 0, seconds: 0, kills: 0, at: to });
        e.xp += xpGain * share; e.seconds += secs * share; e.kills += q.count || 0; e.at = to;
      }
    }
  }
  return out;
}
function loadStore(): Record<string, any> { try { return JSON.parse(readFileSync(STORE, "utf8")); } catch { return {}; } }
/** Kumuliert Messungen; aeltere zaehlen mit weniger Gewicht, damit ein kurzer Lauf nicht sofort als Wahrheit gilt. */
function mergeStore(store: Record<string, any>, fresh: Record<string, { xp: number; seconds: number; kills: number; at: number }>, sig: string) {
  for (const [mob, e] of Object.entries(fresh)) {
    const key = `${sig}|${mob}`;
    const old = store[key] || { xp: 0, seconds: 0, kills: 0, samples: 0 };
    const decay = 0.7;
    store[key] = { xp: old.xp * decay + e.xp, seconds: old.seconds * decay + e.seconds, kills: old.kills * decay + e.kills, samples: (old.samples || 0) + 1, at: e.at };
  }
  return store;
}
const xph = (e: any) => (e && e.seconds > 0 ? (e.xp / e.seconds) * 3600 : 0);
/** Messungen gelten nur fuer dieselbe Gruppe: Klassen + Levelstufe (5er-Bloecke). Eine Croc-Messung der Warri-Gruppe
 *  sagt nichts ueber eine Ranger-Gruppe, deshalb wird sie nicht uebertragen. */
function groupKey(party: PartyMember[]) {
  const ctypes = party.map(p => p.ctype).sort().join("+");
  const avg = party.reduce((a, p) => a + p.level, 0) / Math.max(1, party.length);
  return `${ctypes}@${Math.round(avg / 5) * 5}`;
}

/** Fremde Spieler im Gebiet: Faktor auf die Kill-Rate (1 = frei, kleiner = umkaempft). */
function competitionFactor(lead: any, monsterId: string) {
  const fc = lead?.farmCompetition;
  if (!fc) return { factor: 1, mobs: null as number | null, players: 0 };
  const players = Array.isArray(fc.players) ? fc.players.length : 0;
  // Die Belegung ist ortsbezogen: sie gilt nur fuer Monster, die im aktuellen Gebiet stehen. Fuer andere Ziele gibt es
  // keine Information, dort wird NICHT abgezogen (sonst wird Konkurrenz an einem Ort auf alle Ziele uebertragen).
  const here = fc.monsters?.[monsterId];
  if (here === undefined) return { factor: 1, mobs: null, players };
  const mobs = Number(here) || 0;
  if (!mobs) return { factor: 1, mobs: 0, players };
  return { factor: Math.max(0.2, Math.min(1, 1 - (players * 0.5) / mobs)), mobs, players };
}

// Gear farm hat Vorrang: solange data/gear-farm-hold.json gilt, wird nichts umgeschaltet.
function gearHold(): string | null {
  // TrackTrix-Modus hat denselben Vorrang (tracktrix-hold.json).
  for (const file of ["gear-farm-hold.json", "tracktrix-hold.json", "radar-hold.json"]) {
    try {
      const h = JSON.parse(readFileSync(path.join(DATA, file), "utf8"));
      if (Number(h.until) > Date.now()) return String(h.monsterId);
    } catch { /* kein Halt */ }
  }
  return null;
}

let lastSwitch = 0;
async function cycle() {
  const held = gearHold();
  if (held) return log("skip", { why: "Gear farm hat Vorrang", monster: held });
  const s = await get("/state");
  const { leader, party, members } = fightersOf(s);
  if (!leader) return log("skip", { why: "kein Anfuehrer" });
  if (party.length < 2) return log("skip", { why: "weniger als 2 Kaempfer in der Gruppe", members, fighters: party.length });
  const lead = s.characters?.[leader] || {};
  const stale = (x: any) => x && x.epoch && Date.now() - x.epoch > 20 * 60000;
  const busy = (s.activeConvoy && !stale(s.activeConvoy)) || lead.activeEvent || lead.activeEventId || s.monsterHunt || lead.dungeon?.cave || lead.rip;
  if (busy) return log("skip", { why: "Anfuehrer beschaeftigt (Event/Konvoi/Hunt/Dungeon/tot)" });

  const sig = groupKey(party);
  const store = mergeStore(loadStore(), await measure(members), sig);
  if (APPLY || MEASURE_ONLY) writeFileSync(STORE, JSON.stringify(store, null, 1));
  if (MEASURE_ONLY) return log("measured", { group: sig, values: Object.fromEntries(Object.entries(store).map(([k, v]: any) => [k, { xph_mio: +(xph(v) / 1e6).toFixed(2), minutes: Math.round(v.seconds / 60), kills: Math.round(v.kills) }])) });

  // Echte Raten der Konsole: Schaden pro Charakter und Kills pro Monster, beides aus dem letzten Messfenster.
  const liveKills: Record<string, number> = {};
  let liveDps = 0;
  try {
    const now = Date.now(), day = new Date(); day.setHours(0, 0, 0, 0);
    const q = `from=${now - 3600000}&to=${now}&dayFrom=${day.getTime()}&dayTo=${now}`;
    const kills = await get("/metrics/kills?" + q);
    const span = Number(kills.elapsedMs) > 0 ? Number(kills.elapsedMs) : 3600000;
    for (const row of kills.monsters || []) if (Number(row.count) > 0) liveKills[row.monster] = (Number(row.count) * 3600000) / span;
    const damage = await get("/metrics/bars?metric=damage&by=character&" + q);
    const mine = new Set(members.map((m: string) => m));
    const amount = (damage.rows || []).filter((row: any) => mine.has(row.id)).reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
    liveDps = (amount * 1000) / span;
    log("metrics", { dps: +liveDps.toFixed(0), kills: Object.keys(liveKills).length });
  } catch (error) {
    log("metrics", { error: String(error) });
  }
  const ranked = rankMonsters(s.bestiaryCatalog || [], party, 40, { dps: liveDps, killsPerHour: liveKills }).map((r: RankedMonster) => {
    const m = store[`${sig}|${r.id}`];
    const measured = m && m.seconds >= MEASURE_MIN_S ? xph(m) : null;
    const comp = competitionFactor(lead, r.id);
    const base = measured ?? r.xpPerHour;
    return { ...r, modelXp: r.xpPerHour, measuredXp: measured, comp: comp.factor, mobs: comp.mobs, players: comp.players, score: base * comp.factor };
  });
  // Monster mit Schadensrueckstoss (definition.dreturn) verlangen koerperliche Angriffe aus Reichweite >= 75.
  // Fehlt einem Kaempfer die Reichweite (kein/zu kurzer Bogen), blockiert die Konsole den Angriff - solche Ziele fliegen raus.
  const rangeOf = (n: string) => Number((s.characters?.[n] || s.characterSnapshots?.[n] || {}).range || 0);
  const minRange = Math.min(...party.map(p => rangeOf(p.name) || 0));
  const catalog = s.bestiaryCatalog || [];
  const hasReturn = (id: string) => Number(catalog.find((m: any) => m.id === id)?.definition?.dreturn || 0) > 0;
  const blockedReturn = ranked.filter(r => hasReturn(r.id) && minRange < 75).map(r => r.id);
  if (blockedReturn.length) log("filter", { why: "Schadensrueckstoss, Reichweite zu kurz", min_range: minRange, excluded: blockedReturn.slice(0, 6) });
  const okSet = ranked
    .filter(r => !(hasReturn(r.id) && minRange < 75))
    .filter(r => r.verdict === "ok" || (ALLOW_RISKY && r.verdict === "risky"))
    .sort((a, b) => b.score - a.score);
  try {
    writeFileSync(RANKING, JSON.stringify({
      at: new Date().toISOString(), group: sig,
      fighters: party.map((p: PartyMember) => `${p.name}:${p.ctype}${p.level}`),
      minRange,
      dps: +liveDps.toFixed(0),
      killsPerHour: Object.fromEntries(Object.entries(liveKills).map(([k, v]) => [k, Math.round(v as number)])),
      list: okSet.slice(0, 10).map((r: any) => ({
        id: r.id, name: r.name, map: r.map, mapName: r.mapName || r.map,
        killsPerMin: +(r.killsPerMin || 0).toFixed(1),
        liveKills: liveKills[r.id] ? Math.round(liveKills[r.id]) : null,
        score: +(r.score / 1e6).toFixed(1),
        model: +(r.modelXp / 1e6).toFixed(1),
        measured: r.measuredXp === null || r.measuredXp === undefined ? null : +(r.measuredXp / 1e6).toFixed(1),
        verdict: r.verdict, comp: +(r.comp || 1).toFixed(2),
      })),
    }, null, 1));
  } catch { /* Anzeige darf die Regelung nicht stoppen */ }
  if (!okSet.length) return log("skip", { why: "kein sicheres Ziel in der Rangliste" });
  const best = okSet[0];
  const currentId: string | undefined = (s.monsterFocus || [])[0];
  const cur = ranked.find(r => r.id === currentId);
  const brief = (r: any) => ({ id: r.id, score: +(r.score / 1e6).toFixed(1), model: +(r.modelXp / 1e6).toFixed(1), measured: r.measuredXp === null ? null : +(r.measuredXp / 1e6).toFixed(1), comp: +r.comp.toFixed(2), mobs: r.mobs, players: r.players, v: r.verdict });
  const top3 = okSet.slice(0, 3).map(brief);
  log("group", { leader, sig, members, fighters: party.map(p => `${p.name}:${p.ctype}${p.level}`) });

  const recsOf = (id: string) => ((s.bestiaryCatalog || []).find((m: any) => m.id === id)?.spawnRecords || []).filter((r: any) => !r.restrictions?.length && r.boundary);
  const inside = (id: string, margin = 120) => recsOf(id).some((r: any) => r.map === lead.map && lead.x >= r.boundary[0] - margin && lead.x <= r.boundary[2] + margin && lead.y >= r.boundary[1] - margin && lead.y <= r.boundary[3] + margin);
  const idleS = lead.combat?.lastAttackAt ? (Date.now() - lead.combat.lastAttackAt) / 1000 : null;
  const misplaced = !!currentId && !inside(currentId);
  const sinceSwitch = (Date.now() - lastSwitch) / 1000;
  if (misplaced && best.id === currentId && (!lastSwitch || sinceSwitch > 300)) {
    log("relocate", { why: "Gruppe steht nicht im Spawngebiet des Fokusziels", id: currentId, at: { map: lead.map, x: Math.round(lead.x), y: Math.round(lead.y) }, idle_s: idleS === null ? null : Math.round(idleS) });
    if (!APPLY) return;
    const rec0 = recsOf(currentId).sort((a: any, b: any) => (b.count || 0) - (a.count || 0))[0];
    if (!rec0) return log("abort", { why: "kein Spawngebiet", id: currentId });
    const location0 = { id: `${rec0.map}:${rec0.x},${rec0.y}`, map: rec0.map, mapName: rec0.mapName, x: rec0.x, y: rec0.y, boundary: rec0.boundary, polygon: rec0.polygon, monsterIds: [currentId] };
    await post("/command", { character: leader, type: "party-monster-travel", location: location0, farmingMonsterIds: [currentId], label: `XP optimized: back to ${currentId} in ${rec0.mapName || rec0.map}` });
    lastSwitch = Date.now();
    return log("applied", { leader, to: currentId, relocate: true });
  }
  const better = !cur || cur.verdict === "too-hard" || best.score >= cur.score * GAIN;
  if (best.id === currentId || !better) return log("stay", { cur: currentId, detail: cur ? brief(cur) : null, top3 });
  if (lastSwitch && sinceSwitch < COOLDOWN_S) return log("hold", { why: "Abkuehlzeit", since_s: Math.round(sinceSwitch), wanted: best.id, top3 });
  log("switch", { from: currentId || null, to: best.id, from_score: cur ? +(cur.score / 1e6).toFixed(1) : null, to_score: +(best.score / 1e6).toFixed(1), basis: best.measuredXp === null ? "Modell" : "Messung", map: best.map, top3 });
  if (!APPLY) return;
  const rec = recsOf(best.id).filter((r: any) => r.map === best.map).sort((a: any, b: any) => (b.count || 0) - (a.count || 0))[0];
  if (!rec || rec.x === undefined) return log("abort", { why: "keine Spawn-Position", id: best.id });
  const location = { id: `${rec.map}:${rec.x},${rec.y}`, map: rec.map, mapName: rec.mapName, x: rec.x, y: rec.y, boundary: rec.boundary, polygon: rec.polygon, monsterIds: [best.id] };
  await post("/focus", { character: leader, monsterFocus: [best.id] });
  await post("/command", { character: leader, type: "party-monster-travel", location, farmingMonsterIds: [best.id], label: `XP optimized: ${best.name} in ${rec.mapName || rec.map}` });
  lastSwitch = Date.now();
  log("applied", { leader, to: best.id });
}

log("start", { base: BASE, interval_s: INTERVAL_S, gain: GAIN, cooldown_s: COOLDOWN_S, allow_risky: ALLOW_RISKY, measure_min_s: MEASURE_MIN_S });
const WATCH_S = Number(arg("watch", "30")), IDLE_S = Number(arg("idle", "150"));
let lastCycle = 0, lastRelocate = 0;
async function watchdog() {
  if (gearHold()) return;
  const s = await get("/state");
  const leader: string | null = s.leader, lead = leader ? s.characters?.[leader] : null;
  if (!lead || lead.rip || (s.activeConvoy && !(s.activeConvoy.epoch && Date.now() - s.activeConvoy.epoch > 20 * 60000)) || s.monsterHunt || lead.activeEvent || lead.dungeon?.cave) return;
  const idle = lead.combat?.lastAttackAt ? (Date.now() - lead.combat.lastAttackAt) / 1000 : null;
  if (idle === null || idle < IDLE_S || Date.now() - lastRelocate < 300000) return;
  lastCycle = 0;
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
