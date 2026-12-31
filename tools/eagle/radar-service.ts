// Boss-Radar: GET /eagle/radar. Fragt ALData hoechstens einmal je Minute und nur, wenn das Panel offen ist.
import type { IncomingMessage, ServerResponse } from "node:http";
import { radar, RADAR_TYPES } from "../../runtime/radar/radar.ts";

type AnyObj = Record<string, any>;
export function createRadarService(port = 3010) {
  let cache: { at: number; list: unknown } | null = null;
  let loading: Promise<unknown> | null = null;
  async function list(now: number): Promise<unknown> {
    if (cache && now - cache.at < 60_000) return cache.list;
    loading ??= (async () => {
      const response = await fetch(`https://aldata.earthiverse.ca/monsters/${RADAR_TYPES.join(",")}`, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`ALData HTTP ${response.status}`);
      const body = await response.json();
      cache = { at: Date.now(), list: body };
      return body;
    })().finally(() => { loading = null; });
    return loading;
  }
  return {
    async handle(_req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
      if (pathname !== "/eagle/radar") return false;
      res.setHeader("Content-Type", "application/json");
      try {
        const state = (await (await fetch(`http://127.0.0.1:${port}/party-api/state`)).json()) as AnyObj;
        const lead = (state.characters?.[state.leader || ""] || {}) as AnyObj;
        const reader = ((lead.gameParty || []) as string[]).map((n) => state.characters?.[n] as AnyObj).find((c) => c?.tracktrix?.active && c.monsterAchievements);
        const now = Date.now(), data = await list(now);
        res.end(JSON.stringify({ realm: lead.server || "", rows: radar(data, state.bestiaryCatalog || [], reader?.monsterAchievements || null, lead.server || "", now) }));
      } catch (error) { res.statusCode = 502; res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); }
      return true;
    },
  };
}
