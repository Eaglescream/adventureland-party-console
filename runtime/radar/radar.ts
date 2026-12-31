// Boss-Radar: ALData meldet, wo auf welchem Server welche seltenen Monster leben. Rein und testbar.
type AnyObj = Record<string, any>;
export const RADAR_TYPES = ["franky", "icegolem", "crabxx", "dragold", "grinch", "snowman", "phoenix", "mvampire", "fvampire", "jr", "greenjr",
  "goldenbat", "goldenbot", "cutebee", "mrgreen", "mrpumpkin", "slenderman", "rgoo", "bgoo", "skeletor", "stompy", "mimic", "tiger", "wabbit", "pinkgoo", "rharpy", "ligerx"];
export const MAX_AGE_MS = 5 * 60_000;
export interface Sighting { type: string; name: string; realm: string; pvp: boolean; here: boolean; map: string; x: number; y: number; hp: number; maxHp: number; ageSeconds: number; need: { more: number; stat: string; amount: number } | null }

export function radar(list: unknown, monsters: AnyObj[], scores: Record<string, { score: number }> | null, currentRealm: string, now: number): Sighting[] {
  const info = new Map(monsters.map((m) => [m.id, m]));
  const rows: Sighting[] = [];
  for (const m of Array.isArray(list) ? (list as AnyObj[]) : []) {
    const seen = Date.parse(String(m?.lastSeen));
    if (!m || !RADAR_TYPES.includes(m.type) || !(now - seen <= MAX_AGE_MS)) continue;
    const def = info.get(m.type), maxHp = Number(def?.hp ?? def?.definition?.hp) || 0;
    const rewards = ((def?.definition?.achievements || []) as [number, string, string, number][]).filter((a) => a[1] === "stat").sort((a, b) => a[0] - b[0]);
    const score = Number(scores?.[m.type]?.score) || 0;
    const next = scores ? rewards.find((a) => score < a[0]) : undefined;
    const realm = `${String(m.serverRegion)}${String(m.serverIdentifier)}`;
    rows.push({
      type: m.type, name: String(def?.name || m.type), realm, pvp: String(m.serverIdentifier) === "PVP", here: realm === currentRealm,
      map: String(m.map), x: Math.round(Number(m.x) || 0), y: Math.round(Number(m.y) || 0), hp: Number(m.hp) || maxHp, maxHp,
      ageSeconds: Math.max(0, Math.round((now - seen) / 1000)), need: next ? { more: Math.ceil(next[0] - score), stat: next[2], amount: next[3] } : null,
    });
  }
  // Fehlende Tracktrix-Stufen zuerst, dann die dicksten Brocken.
  return rows.sort((a, b) => Number(!!b.need) - Number(!!a.need) || b.maxHp - a.maxHp || a.ageSeconds - b.ageSeconds);
}
