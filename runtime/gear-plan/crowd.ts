// Andrang an Farmplaetzen (Trockenlauf): was die Kaempfer um sich herum sehen, plus Verlauf und Ausweichplaetze.
// Quelle ist `characters[].farmCompetition` (fremde Spieler und Monster im Suchradius, vom Charakter gemeldet).
type AnyObj = Record<string, any>;

export interface CrowdNow { areaId: string; map: string; radius: number; players: string[]; monsters: Record<string, number>; reporters: string[]; at: number }
export type CrowdLevel = "quiet" | "shared" | "crowded";
export interface CrowdSample { at: number; areaId: string; map: string; players: number; monsters: number }
export interface Alternative { map: string; x: number; y: number; spawns: number; avgPlayers: number | null; samples: number; level: CrowdLevel | "unknown" }

export const FRESH_MS = 15_000;
export const WINDOW_MS = 30 * 60_000;
export const HISTORY_MS = 6 * 3600_000;

/** Fremde Spieler im Radius, vereinigt ueber alle Kaempfer, die zur selben Zeit am selben Gebiet melden. */
export function observeCrowd(state: AnyObj, now: number): CrowdNow | null {
  const reports = Object.entries((state.characters || {}) as AnyObj).filter(([, c]) => c?.farmCompetition && !c.rip && now - Number(c.farmCompetition.at) <= FRESH_MS);
  if (!reports.length) return null;
  const first = reports[0]![1].farmCompetition;
  const same = reports.filter(([, c]) => c.farmCompetition.areaId === first.areaId);
  const mates = new Set<string>(Object.keys(state.characters || {}));
  const players = new Set<string>();
  const monsters: Record<string, number> = {};
  for (const [, c] of same) {
    for (const p of c.farmCompetition.players || []) if (!mates.has(p)) players.add(p);
    for (const [m, n] of Object.entries(c.farmCompetition.monsters || {})) monsters[m] = Math.max(monsters[m] || 0, Number(n) || 0);
  }
  return { areaId: first.areaId, map: first.map, radius: first.radius, players: [...players].sort(), monsters, reporters: same.map(([n]) => n), at: now };
}

export function crowdLevel(players: number): CrowdLevel { return players >= 3 ? "crowded" : players >= 1 ? "shared" : "quiet"; }

export function addCrowdSample(history: CrowdSample[], crowd: CrowdNow): CrowdSample[] {
  const monsters = Object.values(crowd.monsters).reduce((a, b) => a + b, 0);
  const next = [...history, { at: crowd.at, areaId: crowd.areaId, map: crowd.map, players: crowd.players.length, monsters }];
  return next.filter((s) => crowd.at - s.at <= HISTORY_MS).slice(-2000);
}

export function averagePlayers(history: CrowdSample[], areaId: string, now: number, windowMs = WINDOW_MS): { avg: number | null; samples: number } {
  const rows = history.filter((s) => s.areaId === areaId && now - s.at <= windowMs);
  return { avg: rows.length ? rows.reduce((a, s) => a + s.players, 0) / rows.length : null, samples: rows.length };
}

/** Spawngebiete eines Monsters (ohne Einschraenkungen) mit zuletzt beobachtetem Andrang; unbekannt vor "voll", aber nach "ruhig". */
export function alternatives(state: AnyObj, monsterId: string, history: CrowdSample[], now: number, currentAreaId?: string): Alternative[] {
  const monster = (state.bestiaryCatalog || []).find((m: AnyObj) => m.id === monsterId);
  const recs = ((monster?.spawnRecords || []) as AnyObj[]).filter((r) => !(r.restrictions || []).length && r.boundary && r.x !== undefined);
  const out: Alternative[] = recs.map((r) => {
    // Ein Beobachtungsgebiet gehoert zu einem Spawn, wenn seine Grenze (aus der areaId) mit der des Spawns uebereinstimmt.
    const mine = history.filter((s) => s.map === r.map && now - s.at <= WINDOW_MS && sameBoundary(s.areaId, r.boundary));
    const avg = mine.length ? mine.reduce((a, s) => a + s.players, 0) / mine.length : null;
    return { map: r.map, x: r.x, y: r.y, spawns: Number(r.count) || 0, avgPlayers: avg, samples: mine.length, level: avg === null ? "unknown" : crowdLevel(Math.round(avg)) };
  });
  const rank = (a: Alternative) => (a.level === "quiet" ? 0 : a.level === "unknown" ? 1 : a.level === "shared" ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b) || b.spawns - a.spawns).slice(0, 8);
}

function sameBoundary(areaId: string, boundary: number[]): boolean {
  try {
    const parsed = JSON.parse(areaId) as [string, { boundary?: number[] }[]];
    return (parsed[1] || []).some((shape) => Array.isArray(shape.boundary) && shape.boundary.length === boundary.length && shape.boundary.every((v, i) => v === boundary[i]));
  } catch { return false; }
}

export const LEAVE_AFTER_MS = 8 * 60_000;
export const MIN_SAMPLES = 12;
/** Anteil der Proben mit 3+ Fremden: die Zahl schwankt zwischen 2 und 4, "jede Probe" wurde nie erreicht. */
export const CROWDED_SHARE = 0.75;
/** Gebiet war in den letzten 8 Minuten ueberwiegend voll (mindestens 12 Proben, davon 75 % mit 3+ Fremden). */
export function crowdedLongEnough(history: CrowdSample[], areaId: string, now: number): boolean {
  const rows = history.filter((s) => s.areaId === areaId && now - s.at <= LEAVE_AFTER_MS);
  return rows.length >= MIN_SAMPLES && rows.filter((s) => s.players >= 3).length / rows.length >= CROWDED_SHARE;
}
/** Bester Ausweichplatz: nicht voll, nicht das aktuelle Gebiet; ruhig vor unbekannt. */
export function pickAlternative(state: AnyObj, monsterId: string, history: CrowdSample[], now: number, currentAreaId: string): Alternative | null {
  const pool = alternatives(state, monsterId, history, now, currentAreaId);
  return pool.find((a) => (a.level === "quiet" || a.level === "unknown") && !sameBoundaryArea(currentAreaId, a)) || null;
}
function sameBoundaryArea(areaId: string, alt: Alternative): boolean {
  try {
    const shapes = (JSON.parse(areaId) as [string, { boundary?: number[] }[]])[1] || [];
    return shapes.some((s) => Array.isArray(s.boundary) && s.boundary[0] <= alt.x && alt.x <= s.boundary[2] && s.boundary[1] <= alt.y && alt.y <= s.boundary[3]);
  } catch { return false; }
}
