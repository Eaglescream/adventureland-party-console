// Crypt-Dienst: /eagle/crypt (GET = Stand, POST = Einstellungen/Aktion). Zaehlt Keys, bewertet die Mobs gegen die Live-Werte der Gruppe
// und startet Laeufe ueber POST /party-api/dungeon/crypt. Die Kampfentscheidungen (Rueckzug, Ziele) trifft der Charakter selbst.
import { CRYPT_MOBS, CRYPT_VBAT_CENTER, assessAll, mobsToAvoid, type Fighter } from "../../runtime/dungeons/crypt-assess.ts";
import { baseStats } from "../../runtime/dungeons/crypt-sim.ts";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

export interface CryptSettings { enabled: boolean; mobs: string[]; maxRuns: number; minHpPercent: number; scout: boolean }
export interface CryptRun { phase: "idle" | "entering" | "inside" | "leaving"; runsDone: number; startedAt: number; message: string; holder: string }
const DEFAULTS: CryptSettings = { enabled: false, mobs: ["vbat"], maxRuns: 1, minHpPercent: 50, scout: false };
const ENTER_TIMEOUT_MS = 5 * 60_000;
const RUN_TIMEOUT_MS = 25 * 60_000;
const SCOUT_TIMEOUT_MS = 6 * 60_000;

type AnyObj = Record<string, any>;
export function normalizeCrypt(value: unknown): CryptSettings {
  const v = (value && typeof value === "object" ? value : {}) as AnyObj;
  const known = new Set(CRYPT_MOBS.map((m) => m.id));
  const mobs = Array.isArray(v.mobs) ? [...new Set((v.mobs as unknown[]).filter((m): m is string => typeof m === "string" && known.has(m)))] : DEFAULTS.mobs;
  const maxRuns = Math.min(50, Math.max(1, Math.floor(Number(v.maxRuns) || DEFAULTS.maxRuns)));
  const minHpPercent = Math.min(90, Math.max(20, Math.floor(Number(v.minHpPercent) || DEFAULTS.minHpPercent)));
  return { enabled: v.enabled === true, mobs, maxRuns, minHpPercent, scout: v.scout === true };
}
/** Anzahl cryptkey in Inventaren (je Charakter) und Bank. */
export function countKeys(state: AnyObj): { total: number; holders: Record<string, number>; bank: number } {
  const holders: Record<string, number> = {}; let total = 0, bank = 0;
  for (const [name, c] of Object.entries<AnyObj>(state.characters || {})) {
    let n = 0;
    for (const s of c.items || []) if (s?.item?.name === "cryptkey") n += Number(s.item.q) || 1;
    if (n) { holders[name] = n; total += n; }
  }
  for (const pack of Object.values<AnyObj>(state.bank?.packs || {})) for (const s of (pack as unknown as AnyObj[]) || []) if (s?.item?.name === "cryptkey") bank += Number(s.item.q) || 1;
  return { total, holders, bank };
}
/** Kaempfer der aktuellen Gruppe mit ihren Live-Werten. */
export function fighters(state: AnyObj, now: number): (Fighter & { map: string; online: boolean; hpNow: number })[] {
  const leader = state.characters?.[state.leader || ""] ?? Object.values<AnyObj>(state.characters || {}).find((c) => Array.isArray(c.gameParty));
  const names: string[] = Array.isArray(leader?.gameParty) ? leader.gameParty : [];
  return names.map((name) => {
    const c = state.characters?.[name]; if (!c) return null;
    const s = (c.combatStats || {}) as AnyObj, base = baseStats(c);
    return { name, ctype: String(c.ctype), hp: Number(c.max_hp) || 0, hpNow: Number(c.hp) || 0, mp: Number(c.max_mp) || 0, ...base,
      mpCost: Number(s.mpCost) || 0, crit: Number(s.crit) || 0, critDamage: Number(s.critDamage) || 0, lifesteal: Number(s.lifesteal) || 0, manasteal: Number(s.manasteal) || 0,
      apiercing: Number(s.armorPiercing) || 0, rpiercing: Number(s.resistancePiercing) || 0, evasion: Number(s.evasion) || 0, reflection: Number(s.reflection) || 0, avoidance: Number(s.avoidance) || 0,
      courage: Number(s.courage) || 2, mcourage: Number(s.magicCourage) || 2, range: Number(c.range) || 0, speed: Number(c.speed) || 60,
      map: String(c.map), online: now - Number(c.seenAt || 0) < 15_000 };
  }).filter((f): f is NonNullable<typeof f> => !!f && f.ctype !== "merchant");
}

export function createCryptService(_root: string, data: string, port = 3010) {
  const file = path.join(data, "crypt.json");
  let settings: CryptSettings = (() => { try { return normalizeCrypt(JSON.parse(readFileSync(file, "utf8")).settings); } catch { return { ...DEFAULTS }; } })();
  let run: CryptRun = { phase: "idle", runsDone: 0, startedAt: 0, message: "Aus", holder: "" };
  try { const saved = JSON.parse(readFileSync(file, "utf8")); if (Number(saved.runsDone) > 0) run.runsDone = Number(saved.runsDone); } catch { /* neu */ }
  function save() {
    mkdirSync(data, { recursive: true });
    const tmp = file + ".tmp"; writeFileSync(tmp, JSON.stringify({ settings, runsDone: run.runsDone }, null, 1)); renameSync(tmp, file);
  }
  let cached: { key: string; ratings: ReturnType<typeof assessAll> } | null = null;
  function rate(party: Fighter[], retreat: number) {
    const key = JSON.stringify([retreat, party.map((f) => [f.name, f.hp, f.mp, f.armor, f.resistance, f.attack, Math.round(f.frequency * 10), f.mpCost, f.crit, f.lifesteal, f.apiercing, f.rpiercing, f.range])]);
    if (cached?.key !== key) cached = { key, ratings: assessAll(party, { retreat }) };
    return cached.ratings;
  }
  async function api(pathname: string, body?: unknown): Promise<AnyObj> {
    const response = await fetch(`http://127.0.0.1:${port}${pathname}`, body === undefined ? undefined
      : { method: "POST", headers: { "Content-Type": "application/json", Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({})) as AnyObj;
    if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
    return json;
  }
  const readState = async () => (await api("/party-api/state")) as AnyObj;
  async function view() {
    const state = await readState(), now = Date.now(), party = fighters(state, now), keys = countKeys(state), ratings = rate(party, settings.minHpPercent / 100);
    return { settings, run, keys, party: party.map((f) => ({ name: f.name, ctype: f.ctype, hp: f.hp, map: f.map, online: f.online })),
      mobs: CRYPT_MOBS.map((m) => ({ ...m, assessment: ratings.find((r) => r.id === m.id) })), selectedSafe: settings.mobs.length > 0 && settings.mobs.every((id) => ratings.find((r) => r.id === id)?.rating !== "red") };
  }
  function set(phase: CryptRun["phase"], message: string) { run = { ...run, phase, message }; }
  let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try {
      // Aus und kein Lauf aktiv: den 30-MB-Zustand gar nicht erst holen (spart dauerhaft CPU).
      if (run.phase === "idle" && !settings.enabled) { run.message = "Aus"; return; }
      const state = await readState(), now = Date.now(), party = fighters(state, now);
      const inside = party.length > 0 && party.every((f) => f.map === "crypt");
      const anyInside = party.some((f) => f.map === "crypt");
      if (run.phase === "idle") {
        if (!settings.enabled) { run.message = "Aus"; return; }
        const keys = countKeys(state), ratings = rate(party, settings.minHpPercent / 100);
        if (run.runsDone >= settings.maxRuns) { set("idle", `Fertig: ${run.runsDone} Lauf/Laeufe`); return; }
        if (!keys.total) { set("idle", "Keine Keys mehr"); return; }
        if (party.length < 2 || party.some((f) => !f.online)) { set("idle", "Warte auf die Gruppe"); return; }
        // Scout kaempft nicht: dort zaehlt nur, dass die Kaempfer vollstaendig sind.
        if (!settings.scout && !settings.mobs.length) { set("idle", "Keine Mobs gewaehlt"); return; }
        const unsafe = settings.scout ? [] : settings.mobs.map((id) => ratings.find((r) => r.id === id)).filter((r) => r && r.rating === "red");
        if (unsafe.length) { set("idle", `Nicht sicher: ${unsafe.map((r) => `${r!.id} (${r!.reason})`).join("; ")}`); return; }
        if (party.some((f) => f.hpNow < f.hp * 0.9)) { set("idle", "Warte auf volle HP"); return; }
        if (state.eventReturn?.phase || state.activeConvoy) { set("idle", "Gruppe ist anderweitig beschaeftigt"); return; }
        const holder = Object.keys(keys.holders).find((n) => party.some((f) => f.name === n));
        if (!holder) { set("idle", "Kein Key beim Kaempfer (liegt in Bank oder beim Haendler)"); return; }
        await api("/party-api/dungeon/crypt", { holder, mobs: settings.scout ? [] : settings.mobs, scout: settings.scout, avoid: mobsToAvoid(settings.mobs),
          center: CRYPT_VBAT_CENTER, minHp: settings.minHpPercent / 100, huntSeconds: 900 });
        run = { ...run, phase: "entering", startedAt: now, holder, message: `Lauf ${run.runsDone + 1}/${settings.maxRuns}: gehe zur Tuer` };
        return;
      }
      if (run.phase === "entering") {
        if (inside) { set("inside", "Drinnen"); return; }
        if (now - run.startedAt > ENTER_TIMEOUT_MS) { await api("/party-api/town-party", {}); set("leaving", "Eintritt dauerte zu lange, Rueckzug"); }
        return;
      }
      if (run.phase === "inside") {
        if (!anyInside) { run.runsDone++; save(); set("idle", `Lauf ${run.runsDone} beendet`); return; }
        if (now - run.startedAt > (settings.scout ? SCOUT_TIMEOUT_MS : RUN_TIMEOUT_MS)) { await api("/party-api/town-party", {}); set("leaving", "Zeitlimit, Rueckzug"); }
        return;
      }
      if (run.phase === "leaving") { if (!anyInside) { run.runsDone++; save(); set("idle", "Zurueck"); } }
    } catch (error) { run.message = `Fehler: ${error instanceof Error ? error.message : String(error)}`; }
    finally { busy = false; }
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    tick,
    boot() { timer = setInterval(() => void tick(), 5000); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); },
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/crypt") return false;
      res.setHeader("Content-Type", "application/json");
      try {
        if (req.method === "POST") {
          let text = ""; for await (const chunk of req) text += chunk;
          const body = JSON.parse(text || "{}") as AnyObj;
          if (body.resetRuns === true) { run.runsDone = 0; }
          if (body.settings) {
            const next = normalizeCrypt({ ...settings, ...body.settings });
            if (settings.enabled && !next.enabled) set("idle", "Aus");
            settings = next;
          }
          save();
        }
        res.end(JSON.stringify(await view()));
      } catch (error) { res.statusCode = 500; res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); }
      return true;
    },
  };
}
