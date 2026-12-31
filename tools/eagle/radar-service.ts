// Boss-Radar: GET /eagle/radar (Sichtungen), POST {realm,type} hinreisen, POST {home:true} zurueck.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { radar, RADAR_TYPES, type Sighting } from "../../runtime/radar/radar.ts";
import { partyPower, survives } from "../../runtime/tracktrix/plan.ts";

type AnyObj = Record<string, any>;
interface Trip { from: string; realm: string; hunt: boolean; tracktrix: boolean }

export function createRadarService(data: string, port = 3010, request: typeof fetch = fetch, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
  const base = `http://127.0.0.1:${port}`, file = path.join(data, "radar-trip.json"), hold = path.join(data, "radar-hold.json");
  let cache: { at: number; list: unknown } | null = null;
  let loading: Promise<unknown> | null = null;
  let trip: Trip | null = null, message = "", moving: Promise<void> | null = null;
  try { trip = JSON.parse(readFileSync(file, "utf8")) as Trip; } catch { /* keine Reise */ }
  function save() {
    if (!trip) { rmSync(file, { force: true }); rmSync(hold, { force: true }); return; }
    mkdirSync(data, { recursive: true });
    writeFileSync(file + ".tmp", JSON.stringify(trip)); renameSync(file + ".tmp", file);
  }
  async function get(pathname: string): Promise<AnyObj> { return (await (await request(base + pathname)).json()) as AnyObj; }
  async function post(pathname: string, body: unknown): Promise<void> {
    const response = await request(base + pathname, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as AnyObj).error || `HTTP ${response.status}`);
  }
  async function list(now: number): Promise<unknown> {
    if (cache && now - cache.at < 60_000) return cache.list;
    loading ??= (async () => {
      const response = await request(`https://aldata.earthiverse.ca/monsters/${RADAR_TYPES.join(",")}`, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`ALData HTTP ${response.status}`);
      const body = await response.json();
      cache = { at: Date.now(), list: body };
      return body;
    })().finally(() => { loading = null; });
    return loading;
  }
  function group(state: AnyObj): AnyObj[] {
    const lead = (state.characters?.[state.leader || ""] || {}) as AnyObj;
    return ((lead.gameParty || []) as string[]).map((n) => state.characters?.[n] as AnyObj).filter((c) => c && c.ctype !== "merchant");
  }
  async function view() {
    const state = await get("/party-api/state"), fighters = group(state), realm = String((state.characters?.[state.leader || ""] || {}).server || "");
    const reader = fighters.find((c) => c.tracktrix?.active && c.monsterAchievements), power = partyPower(fighters);
    const rows = radar(await list(Date.now()), state.bestiaryCatalog || [], reader?.monsterAchievements || null, realm, Date.now()).map((row) => {
      const def = ((state.bestiaryCatalog || []) as AnyObj[]).find((m) => m.id === row.type)?.definition || {};
      const seconds = power.attack && power.hitsPerSecond ? row.hp / (power.attack * power.hitsPerSecond) : Infinity;
      return { ...row, deadly: !power.attack || !survives(def, power, seconds) };
    });
    return { realm, rows, away: trip ? trip.from : null, message };
  }
  function busy(state: AnyObj): string | null {
    if (moving) return "Already travelling";
    for (const c of Object.values(state.characters || {}) as AnyObj[]) {
      if (c.dungeon?.cave) return "Not while in the Cave of Many Dreams";
      if (c.activeEvent) return "Not while an event is running";
    }
    return null;
  }
  async function arrive(realm: string, fighters: string[]): Promise<void> {
    for (let i = 0; i < 90; i++) {
      await wait(2000);
      const state = await get("/party-api/state"), operation = state.realmControl?.operation;
      if (operation?.phase === "failed") throw new Error(operation.error || "Server switch failed");
      if (operation?.phase !== "switching" && fighters.every((n) => state.characters?.[n]?.server === realm && Date.now() - state.characters[n].seenAt < 10_000)) return;
    }
    throw new Error("Server switch did not finish in time");
  }
  async function travel(state: AnyObj, target: Sighting): Promise<void> {
    await post("/party-api/command", { character: state.leader, type: "party-monster-travel", location: { map: target.map, x: target.x, y: target.y }, farmingMonsterIds: [target.type], label: `Radar: ${target.name}` });
  }
  /** Zum Fundort; bei anderem Server vorher wechseln und Stoerendes (Hunt, TrackTrix) pausieren. */
  async function go(realmName: string, type: string): Promise<void> {
    const state = await get("/party-api/state"), blocked = busy(state);
    if (blocked) throw new Error(blocked);
    const current = await view(), target = current.rows.find((r) => r.realm === realmName && r.type === type);
    if (!target) throw new Error("That sighting is gone");
    if (target.pvp) throw new Error("PvP servers are disabled");
    if (realmName === current.realm) { await travel(state, target); message = `Heading to ${target.name}`; return; }
    const fighters = group(state).map((c) => c.name as string);
    const tracktrix = (await get("/eagle/tracktrix")).enabled === true, hunt = state.farmingPolicy === "hunt";
    const first = !trip;
    trip = trip ? { ...trip, realm: realmName, hunt: trip.hunt || hunt, tracktrix: trip.tracktrix || tracktrix } : { from: current.realm, realm: realmName, hunt, tracktrix };
    save();
    writeFileSync(hold, JSON.stringify({ until: Date.now() + 60 * 60_000, monsterId: type }));
    try {
      if (tracktrix) await post("/eagle/tracktrix", { enabled: false });
      if (hunt) await post("/party-api/farming-mode", { mode: "auto" });
      await post("/party-api/merchant/realm-switch", { realm: "SR_" + realmName });
    } catch (error) {
      if (first) await restore().catch(() => {});
      throw error;
    }
    message = `Switching to ${realmName}...`;
    moving = arrive(realmName, fighters)
      .then(async () => { await wait(10_000); await travel(await get("/party-api/state"), target); message = `On ${realmName}, heading to ${target.name}`; })
      .catch((error) => { message = error instanceof Error ? error.message : String(error); })
      .finally(() => { moving = null; });
  }
  async function restore(): Promise<void> {
    if (!trip) return;
    if (trip.tracktrix) await post("/eagle/tracktrix", { enabled: true });
    if (trip.hunt) await post("/party-api/farming-mode", { mode: "hunt" });
    trip = null; save();
  }
  async function home(): Promise<void> {
    if (!trip) throw new Error("Not travelling");
    const state = await get("/party-api/state"), blocked = busy(state);
    if (blocked) throw new Error(blocked);
    const from = trip.from, fighters = group(state).map((c) => c.name as string);
    await post("/party-api/merchant/realm-switch", { realm: "SR_" + from });
    message = `Returning to ${from}...`;
    moving = arrive(from, fighters)
      .then(async () => { await wait(10_000); await restore(); message = `Back on ${from}`; })
      .catch((error) => { message = error instanceof Error ? error.message : String(error); })
      .finally(() => { moving = null; });
  }
  return {
    go, home, view,
    settled: () => moving || Promise.resolve(),
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/radar") return false;
      res.setHeader("Content-Type", "application/json");
      try {
        if (req.method === "POST") {
          let text = ""; for await (const chunk of req) text += chunk;
          const body = JSON.parse(text || "{}") as AnyObj;
          if (body.home === true) await home(); else await go(String(body.realm || ""), String(body.type || ""));
        }
        res.end(JSON.stringify(await view()));
      } catch (error) { res.statusCode = 409; res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); }
      return true;
    },
    stop() { if (!trip && existsSync(hold)) rmSync(hold, { force: true }); },
  };
}
