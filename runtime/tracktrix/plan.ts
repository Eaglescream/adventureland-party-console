// TrackTrix fuellen: welches Monster bringt als Naechstes am schnellsten eine neue Stufe? Rein und testbar.
import { multiplier } from "../dungeons/crypt-assess.ts";
type AnyObj = Record<string, any>;
export interface Step { monsterId: string; name: string; mapId: string; score: number; next: number; stat: string; amount: number; killsPerHour: number; hours: number }
export interface Rare { monsterId: string; name: string; stat: string; amount: number; need: number; seconds: number }
export interface Plan { steps: Step[]; rare: Rare[]; risky: string[]; slow: string[]; done: number }
export interface Defender { hp: number; armor: number; resistance: number }
export interface PartyPower { attack: number; hitsPerSecond: number; members: number; healPerSecond: number; defenders: Defender[] }

/** Langsamer nachwachsende Monster lohnen keine Dauerjagd (Bosse, Event- und Dungeon-Gegner). */
export const MAX_RESPAWN_S = 200;
/** Ein Kill darf hoechstens so lange dauern: zaehe Gegner sind auch bei nur 1 noetigen Kill nichts fuer den Automaten. */
export const MAX_KILL_SECONDS = 20;
/** Ein seltener Spawn ist ein einmaliger Fang und darf laenger dauern. */
export const MAX_RARE_SECONDS = 180;
/** Ueberlebbar: kein Treffer ueber 30 % Leben, Dauerschaden hoechstens 60 % der Priester-Heilung. */
const MAX_HIT_SHARE = 0.3, MAX_HEAL_SHARE = 0.6;
const WALK_SECONDS = 0.4; // Weg zum naechsten Ziel je Kill

export function partyPower(chars: AnyObj[]): PartyPower {
  let damage = 0, hits = 0, healPerSecond = 0;
  for (const c of chars) {
    const f = Number(c.combatStats?.frequency ?? c.frequency) || 0.8, a = Number(c.combatStats?.attack ?? c.attack) || 0;
    damage += a * f; hits += f;
    healPerSecond += (Number(c.combatStats?.heal) || 0) * f;
  }
  return { attack: hits ? damage / hits : 0, hitsPerSecond: hits, members: Math.max(1, chars.length), healPerSecond,
    defenders: chars.map((c) => ({ hp: Number(c.max_hp) || 1, armor: Number(c.armor) || 0, resistance: Number(c.resistance) || 0 })) };
}

/** Haelt die Gruppe das aus? attackers = wie viele gleichzeitig zuschlagen. */
export function survives(d: AnyObj, power: PartyPower, seconds: number, attackers = 1): boolean {
  const attack = Number(d.attack) || 0, frequency = Number(d.frequency) || 1;
  return power.defenders.every((who) => {
    const defense = d.damage_type === "magical" ? who.resistance - (Number(d.rpiercing) || 0) : who.armor - (Number(d.apiercing) || 0);
    const hit = attack * (d.damage_type === "pure" ? 1 : multiplier(defense)), dps = hit * frequency * attackers;
    if (hit > who.hp * MAX_HIT_SHARE) return false;
    // Ohne Heiler muss das Leben fuer den ganzen Kampf reichen.
    return power.healPerSecond ? dps <= power.healPerSecond * MAX_HEAL_SHARE : dps * seconds <= who.hp * 0.5;
  });
}

export function buildPlan(monsters: AnyObj[], scores: Record<string, { score: number }>, power: PartyPower, blocked: string[] = []): Plan {
  const plan: Plan = { steps: [], rare: [], risky: [], slow: [], done: 0 };
  if (!power.attack || !power.hitsPerSecond) return plan;
  for (const m of monsters) {
    const d = (m.definition || {}) as AnyObj;
    if (String(m.id).startsWith("target")) continue; // Uebungsziele
    const rewards = ((d.achievements || []) as [number, string, string, number][]).filter((a) => a[1] === "stat").sort((a, b) => a[0] - b[0]);
    if (!rewards.length) continue;
    const score = Number(scores[m.id]?.score) || 0;
    const next = rewards.find((a) => score < a[0]);
    if (!next) { plan.done++; continue; }
    const spawns = ((m.spawnRecords || []) as AnyObj[]).filter((r) => !(r.restrictions || []).length && r.boundary && r.x !== undefined)
      .sort((a, b) => (b.count || 0) - (a.count || 0));
    const respawn = Number(d.respawn), name = m.name || m.id;
    const rare = !spawns.length || !(respawn > 0) || respawn > MAX_RESPAWN_S || !!(d.cooperative || d.special || d.stationary || d.global);
    const hp = Number(m.hp ?? d.hp) || 1;
    // "1hp"-Monster verlieren je Treffer nur einen Lebenspunkt.
    const hitsNeeded = d["1hp"] ? hp : Math.ceil(hp / power.attack);
    const seconds = hitsNeeded / power.hitsPerSecond + WALK_SECONDS;
    if (seconds > (rare ? MAX_RARE_SECONDS : MAX_KILL_SECONDS)) { plan.slow.push(name); continue; }
    // Aggressive Farmziele haengen zu mehreren an der Gruppe.
    if (blocked.includes(m.id) || !survives({ ...d, attack: d.attack ?? m.attack }, power, seconds, !rare && Number(d.aggro) >= 0.5 ? 2 : 1)) { plan.risky.push(name); continue; }
    if (rare) { plan.rare.push({ monsterId: m.id, name, stat: next[2], amount: next[3], need: next[0] - score, seconds }); continue; }
    const killsPerHour = Math.min(3600 / seconds, ((spawns[0]!.count || 1) * 3600) / respawn);
    // Die Punkte teilen sich die Kaempfer; die Stufe zaehlt beim besten Charakter.
    const hours = ((next[0] - score) * power.members) / killsPerHour;
    plan.steps.push({ monsterId: m.id, name, mapId: spawns[0]!.map, score, next: next[0], stat: next[2], amount: next[3], killsPerHour, hours });
  }
  plan.steps.sort((a, b) => a.hours - b.hours);
  plan.rare.sort((a, b) => a.need * a.seconds - b.need * b.seconds);
  return plan;
}

/** Beim Ziel bleiben, bis seine Stufe voll ist; erst dann das naechstschnellste nehmen. */
/** Regeln der Seltene-Jagd: nur dazuschalten, was der Nutzer nicht selbst an hat; eigene wieder zuruecknehmen. */
export function rarePatch(rare: Rare[], rules: AnyObj, added: string[]): { rules: AnyObj; added: string[] } {
  const patch: AnyObj = {}, keep: string[] = [];
  rare.forEach((r, index) => {
    if (added.includes(r.monsterId)) { keep.push(r.monsterId); if (!rules[r.monsterId]?.enabled) patch[r.monsterId] = null; }
    else if (!rules[r.monsterId]?.enabled) { keep.push(r.monsterId); patch[r.monsterId] = null; }
    if (patch[r.monsterId] === null) patch[r.monsterId] = { enabled: true, keepMoving: false, priority: Math.max(10, 90 - index), maxLevel: -1 };
  });
  for (const id of added) if (!keep.includes(id) && rules[id]?.enabled) patch[id] = { enabled: false };
  return { rules: patch, added: keep };
}

/** Haengt der Anmarsch an einem Gegner, den die Gruppe nicht in vertretbarer Zeit umlegt? Liefert dessen Typ. */
export function stuckOn(convoy: AnyObj | null | undefined, power: PartyPower): string | null {
  if (!convoy || !String(convoy.label || "").startsWith("TrackTrix")) return null;
  const dps = power.attack * power.hitsPerSecond;
  const wall = ((convoy.huntTravel?.defenseTargets || []) as AnyObj[]).find((t) => !dps || Number(t.hp) / dps > 60);
  return wall ? String(wall.mtype) : null;
}

export function pickTarget(plan: Plan, current: { monsterId: string; next: number } | null): Step | null {
  const same = current && plan.steps.find((s) => s.monsterId === current.monsterId && s.next === current.next);
  return same || plan.steps[0] || null;
}
