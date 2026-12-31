// TrackTrix fuellen: welches Monster bringt als Naechstes am schnellsten eine neue Stufe? Rein und testbar.
type AnyObj = Record<string, any>;
export interface Step { monsterId: string; name: string; mapId: string; score: number; next: number; stat: string; amount: number; killsPerHour: number; hours: number }
export interface Plan { steps: Step[]; rare: string[]; risky: string[]; done: number }
export interface PartyPower { attack: number; hitsPerSecond: number; members: number }

/** Langsamer nachwachsende Monster lohnen keine Dauerjagd (Bosse, Event- und Dungeon-Gegner). */
export const MAX_RESPAWN_S = 200;
export const MAX_ATTACK = 500;
/** Ein Kill darf hoechstens so lange dauern: zaehe Gegner sind auch bei nur 1 noetigen Kill nichts fuer den Automaten. */
export const MAX_KILL_SECONDS = 20;
const WALK_SECONDS = 0.4; // Weg zum naechsten Ziel je Kill

export function partyPower(chars: AnyObj[]): PartyPower {
  let damage = 0, hits = 0;
  for (const c of chars) {
    const f = Number(c.combatStats?.frequency ?? c.frequency) || 0.8, a = Number(c.combatStats?.attack ?? c.attack) || 0;
    damage += a * f; hits += f;
  }
  return { attack: hits ? damage / hits : 0, hitsPerSecond: hits, members: Math.max(1, chars.length) };
}

export function buildPlan(monsters: AnyObj[], scores: Record<string, { score: number }>, power: PartyPower, blocked: string[] = []): Plan {
  const plan: Plan = { steps: [], rare: [], risky: [], done: 0 };
  if (!power.attack || !power.hitsPerSecond) return plan;
  for (const m of monsters) {
    const d = (m.definition || {}) as AnyObj;
    const rewards = ((d.achievements || []) as [number, string, string, number][]).filter((a) => a[1] === "stat").sort((a, b) => a[0] - b[0]);
    if (!rewards.length) continue;
    const score = Number(scores[m.id]?.score) || 0;
    const next = rewards.find((a) => score < a[0]);
    if (!next) { plan.done++; continue; }
    const spawns = ((m.spawnRecords || []) as AnyObj[]).filter((r) => !(r.restrictions || []).length && r.boundary && r.x !== undefined)
      .sort((a, b) => (b.count || 0) - (a.count || 0));
    const respawn = Number(d.respawn);
    if (!spawns.length || !(respawn > 0) || respawn > MAX_RESPAWN_S || d.cooperative || d.special || d.stationary || d.global || d["1hp"]) { plan.rare.push(m.name || m.id); continue; }
    if ((Number(d.attack ?? m.attack) || 0) > MAX_ATTACK || blocked.includes(m.id)) { plan.risky.push(m.name || m.id); continue; }
    const hp = Number(m.hp ?? d.hp) || 1;
    const seconds = Math.ceil(hp / power.attack) / power.hitsPerSecond + WALK_SECONDS;
    if (seconds > MAX_KILL_SECONDS) { plan.risky.push(m.name || m.id); continue; }
    const killsPerHour = Math.min(3600 / seconds, ((spawns[0]!.count || 1) * 3600) / respawn);
    // Die Punkte teilen sich die Kaempfer; die Stufe zaehlt beim besten Charakter.
    const hours = ((next[0] - score) * power.members) / killsPerHour;
    plan.steps.push({ monsterId: m.id, name: m.name || m.id, mapId: spawns[0]!.map, score, next: next[0], stat: next[2], amount: next[3], killsPerHour, hours });
  }
  plan.steps.sort((a, b) => a.hours - b.hours);
  return plan;
}

/** Beim Ziel bleiben, bis seine Stufe voll ist; erst dann das naechstschnellste nehmen. */
export function pickTarget(plan: Plan, current: { monsterId: string; next: number } | null): Step | null {
  const same = current && plan.steps.find((s) => s.monsterId === current.monsterId && s.next === current.next);
  return same || plan.steps[0] || null;
}
