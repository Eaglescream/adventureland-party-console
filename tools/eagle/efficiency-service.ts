// Kill-Effizienz-Protokoll: alle 5 min Kills je Monster (Konsolen-Metrik = echte Tode; zum Gegenpruefen die Deltas der Spiel-Zaehler monsterAchievementKills,
// die Anteils-Gutschriften je Charakter sind und deshalb ueber der echten Zahl liegen)
// gegen die rechnerische Obergrenze. Zeilen in data/kill-efficiency.jsonl, Abfrage unter GET /eagle/kill-efficiency?hours=24&monster=goo.
import { efficiencyRows, spawnTable, summarize, limitPerMin, type Line, type Sample, type SpawnTable } from "../../runtime/gear-plan/efficiency.ts";
import { gameData2 } from "./gear-live.ts";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

type AnyObj = Record<string, any>;
export const SAMPLE_MS = 300_000, MAX_BYTES = 8_000_000;

/** Summe der Kill-Zaehler-Deltas der Gruppe seit der letzten Messung (negative Deltas, z. B. nach Neustart, zaehlen nicht). */
export function killDeltas(previous: Record<string, Record<string, number>>, state: AnyObj, names: string[]): { kills: Record<string, number>; next: Record<string, Record<string, number>> } {
  const kills: Record<string, number> = {}, next: Record<string, Record<string, number>> = {};
  for (const name of names) {
    const counters: Record<string, number> = state.characters?.[name]?.monsterAchievementKills || {};
    next[name] = { ...counters };
    const before = previous[name]; if (!before) continue;
    for (const [monster, value] of Object.entries(counters)) {
      const delta = Number(value) - Number(before[monster] || 0);
      if (delta > 0 && delta < 1e6) kills[monster] = (kills[monster] || 0) + delta;
    }
  }
  return { kills, next };
}
export function movesFrom(state: AnyObj, names: string[]): NonNullable<Sample["moves"]> {
  const out: NonNullable<Sample["moves"]> = {};
  for (const name of names) {
    const stats: Record<string, { dist: number }> = state.characters?.[name]?.combatMoves?.stats || {};
    const entries = Object.entries(stats); if (!entries.length) continue;
    const top = entries.sort((a, b) => b[1].dist - a[1].dist)[0]!;
    out[name.replace(/^Eagle/, "")] = { dist: Math.round(entries.reduce((s, e) => s + e[1].dist, 0)), top: top[0] };
  }
  return out;
}

export function createEfficiencyService(root: string, data: string, port = 3010) {
  const file = path.join(data, "kill-efficiency.jsonl");
  let table: SpawnTable = {}, previous: Record<string, Record<string, number>> = {}, lastAt = 0, lastMessage = "noch keine Messung";
  try { table = spawnTable(gameData2(root)); } catch { /* Spieldaten spaeter */ }
  const origin = `http://127.0.0.1:${port}`;
  async function get(pathname: string): Promise<AnyObj> { return await (await fetch(origin + pathname)).json() as AnyObj; }
  function append(line: Line) {
    mkdirSync(data, { recursive: true });
    try { if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, file + ".1"); } catch { /* weiter */ }
    appendFileSync(file, JSON.stringify(line) + "\n");
  }
  function readLines(sinceMs: number): Line[] {
    const out: Line[] = [];
    for (const f of [file + ".1", file]) {
      if (!existsSync(f)) continue;
      for (const text of readFileSync(f, "utf8").split("\n")) { if (!text) continue; try { const l = JSON.parse(text) as Line; if (l.at >= sinceMs) out.push(l); } catch { /* defekte Zeile */ } }
    }
    return out;
  }
  async function tick() {
    try {
      if (!Object.keys(table).length) table = spawnTable(gameData2(root));
      const state = await get("/party-api/state"), now = Date.now();
      const leader = state.characters?.[state.leader || ""] ?? Object.values<AnyObj>(state.characters || {}).find((c) => Array.isArray(c.gameParty));
      const names: string[] = (Array.isArray(leader?.gameParty) ? leader.gameParty : []).filter((n: string) => state.characters?.[n]?.ctype !== "merchant");
      const { kills, next } = killDeltas(previous, state, names);
      const had = lastAt > 0 && Object.keys(previous).length > 0;
      const seconds = had ? (now - lastAt) / 1000 : 0;
      previous = next; lastAt = now;
      if (!had || seconds < 30) { lastMessage = "Erste Messung gespeichert"; return; }
      let metricKills: Record<string, number> | undefined;
      try {
        const m = await get(`/party-api/metrics/kills?from=${now - seconds * 1000}&to=${now}&dayFrom=${now - seconds * 1000}&dayTo=${now}`);
        metricKills = {}; for (const r of m.monsters || []) if (Number(r.count) > 0) metricKills[r.monster] = Number(r.count);
      } catch { /* optional */ }
      const hunt = state.farmingPolicy === "hunt" ? `hunt:${state.monsterHunt?.stage}:${state.monsterHunt?.target ?? ""}` : "";
      const ev = leader?.joinedEvent ? `event:${leader.joinedEvent}` : "";
      const primary = metricKills && Object.keys(metricKills).length ? metricKills : kills;
      const sample: Sample = { at: now, seconds, map: String(leader?.map || ""), mode: String(state.partyFarmingMode || "default"),
        ctx: ev || hunt || `farm:${state.farmingPolicy || "auto"}`, party: names.map((n) => n.replace(/^Eagle/, "")), kills: primary, creditKills: kills, moves: movesFrom(state, names) };
      const rows = efficiencyRows(table, sample);
      lastMessage = rows.length ? `${rows.length} Monster, ${sample.ctx}` : "keine Kills in der Spanne";
      if (rows.length) append({ t: new Date(now).toISOString(), at: now, seconds: Math.round(seconds), map: sample.map, mode: sample.mode, ctx: sample.ctx, party: sample.party, rows, moves: sample.moves });
    } catch (error) { lastMessage = `Fehler: ${error instanceof Error ? error.message : String(error)}`; }
  }
  let timer: ReturnType<typeof setInterval> | undefined, first: ReturnType<typeof setTimeout> | undefined;
  return {
    tick, readLines,
    boot() { first = setTimeout(() => void tick(), 90_000); first.unref?.(); timer = setInterval(() => void tick(), SAMPLE_MS); timer.unref?.(); },
    stop() { if (timer) clearInterval(timer); if (first) clearTimeout(first); },
    async handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/kill-efficiency") return false;
      const url = new URL(req.url || "", "http://localhost"), hours = Math.min(24 * 14, Math.max(0.1, Number(url.searchParams.get("hours")) || 24));
      const monster = url.searchParams.get("monster");
      const lines = readLines(Date.now() - hours * 3_600_000);
      const summary = summarize(lines, 0).filter((s) => !monster || s.monster === monster);
      const limits = monster ? { limit: limitPerMin(table, monster), maps: table[monster]?.maps ?? null, respawn: table[monster]?.respawn ?? null } : undefined;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ hours, message: lastMessage, lines: lines.length, summary, limits, recent: lines.slice(-(Number(url.searchParams.get("recent")) || 6)) }));
      return true;
    },
  };
}
