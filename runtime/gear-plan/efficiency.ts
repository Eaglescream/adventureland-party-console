// Kill-Effizienz: gemessene Kills/min gegen die rechnerische Obergrenze aus Spawns und Respawn (G.maps / G.monsters).
// Obergrenze je Karte = Spawns auf der Karte x 60 / Respawn-Sekunden (Dauerbetrieb ohne Wege, ohne Kampfzeit). Rein und testbar.
type AnyObj = Record<string, any>;
export interface SpawnInfo { respawn: number; maps: Record<string, number> }
export type SpawnTable = Record<string, SpawnInfo>;

export function spawnTable(G: AnyObj): SpawnTable {
  const out: SpawnTable = {};
  for (const [map, m] of Object.entries<AnyObj>(G.maps || {})) {
    if (!m || !Array.isArray(m.monsters) || m.instance) continue;
    for (const spawn of m.monsters) {
      const def = G.monsters?.[spawn?.type]; if (!def) continue;
      const entry = (out[spawn.type] ||= { respawn: Number(def.respawn), maps: {} });
      entry.maps[map] = (entry.maps[map] || 0) + (Number(spawn.count) || 1);
    }
  }
  return out;
}
export interface Limit { perMin: number; map: string; spawns: number }
/** Obergrenze auf einer Karte (oder der besten, wenn keine/unbekannte Karte). null = kein Respawn oder unbekannt. */
export function limitPerMin(table: SpawnTable, monster: string, map?: string): Limit | null {
  const info = table[monster]; if (!info || !(info.respawn > 0)) return null;
  const pick = map && info.maps[map] ? [map, info.maps[map]] as const : Object.entries(info.maps).sort((a, b) => b[1] - a[1])[0];
  if (!pick) return null;
  return { perMin: pick[1] * 60 / info.respawn, map: pick[0], spawns: pick[1] };
}
export interface Sample {
  at: number; seconds: number; map: string; mode: string; ctx: string; party: string[];
  kills: Record<string, number>; creditKills?: Record<string, number>;
  moves?: Record<string, { dist: number; top: string }>;
}
export interface Row { monster: string; kills: number; creditKills: number | null; perMin: number; map: string; spawns: number | null; respawn: number | null;
  limitPerMin: number | null; bestMapLimit: number | null; pct: number | null }
export const MIN_KILLS = 5;
export function efficiencyRows(table: SpawnTable, sample: Sample): Row[] {
  const rows: Row[] = [];
  for (const [monster, kills] of Object.entries(sample.kills)) {
    if (!(kills >= MIN_KILLS) || !(sample.seconds > 0)) continue;
    const here = limitPerMin(table, monster, sample.map), best = limitPerMin(table, monster);
    const perMin = kills * 60 / sample.seconds;
    rows.push({ monster, kills: Math.round(kills * 10) / 10, creditKills: sample.creditKills && monster in sample.creditKills ? Math.round(sample.creditKills[monster]! * 10) / 10 : null,
      perMin: Math.round(perMin * 10) / 10, map: sample.map, spawns: here ? here.spawns : null, respawn: table[monster]?.respawn ?? null,
      limitPerMin: here ? Math.round(here.perMin * 10) / 10 : null, bestMapLimit: best ? Math.round(best.perMin * 10) / 10 : null,
      pct: here ? Math.round(100 * perMin / here.perMin) : null });
  }
  return rows.sort((a, b) => b.kills - a.kills);
}
export interface Line { t: string; at: number; seconds: number; map: string; mode: string; ctx: string; party: string[]; rows: Row[]; moves?: Sample['moves'] }
export interface Summary { monster: string; mode: string; minutes: number; kills: number; perMin: number; limitPerMin: number | null; pct: number | null; samples: number }
/** Verdichtung ueber viele Zeilen: je Monster und Modus (scatter/default), nach Zeit gewichtet. */
export function summarize(lines: Line[], sinceMs: number): Summary[] {
  const acc = new Map<string, { monster: string; mode: string; seconds: number; kills: number; limitSeconds: number; limitKills: number; n: number }>();
  for (const line of lines) {
    if (line.at < sinceMs) continue;
    for (const row of line.rows) {
      const key = row.monster + "|" + line.mode;
      const a = acc.get(key) ?? { monster: row.monster, mode: line.mode, seconds: 0, kills: 0, limitSeconds: 0, limitKills: 0, n: 0 };
      a.seconds += line.seconds; a.kills += row.kills; a.n++;
      if (row.limitPerMin != null) { a.limitSeconds += line.seconds; a.limitKills += row.limitPerMin * line.seconds / 60; }
      acc.set(key, a);
    }
  }
  return [...acc.values()].map((a) => {
    const perMin = a.kills * 60 / a.seconds, limit = a.limitSeconds > 0 ? a.limitKills * 60 / a.limitSeconds : null;
    return { monster: a.monster, mode: a.mode, minutes: Math.round(a.seconds / 6) / 10, kills: Math.round(a.kills), perMin: Math.round(perMin * 10) / 10,
      limitPerMin: limit == null ? null : Math.round(limit * 10) / 10, pct: limit == null ? null : Math.round(100 * perMin / limit), samples: a.n };
  }).sort((a, b) => (a.pct ?? 999) - (b.pct ?? 999));
}
