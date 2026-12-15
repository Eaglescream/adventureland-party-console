import type { SkillWorld, SkillId, SkillDefinition, SkillDecision } from './types.ts';
import { incomingDps } from './damage.ts';

export function cost(w: SkillWorld, id: SkillId): number {
  const mp = id === 'heal' ? w.actor.mp_cost : w.skills[id]?.mp;
  return Math.ceil(Math.max(0, Number(mp) || 0) * (1 - Math.min(100, Math.max(0, w.actor.mp_reduction || 0)) / 100));
}
function equipment(w: SkillWorld, s: SkillDefinition): boolean {
  const main = w.actor.slots.mainhand, off = w.actor.slots.offhand;
  const allowed: string[] = s.wtype ? [s.wtype].flat() : [];
  const weapon = main ? w.item(main.name)?.wtype : undefined;
  if (allowed.length && !allowed.includes(weapon || '')) return false;
  if (!offhandMatches(w, s, off?.name)) return false;
  return slotsMatch(w, s);
}
function offhandMatches(w: SkillWorld, s: SkillDefinition, name?: string): boolean {
  return !s.offhand_type || !!name && w.item(name)?.type === s.offhand_type;
}
function slotsMatch(w: SkillWorld, s: SkillDefinition): boolean {
  return !s.slot || s.slot.some(([slot, name]) => {
    const item = w.actor.slots[slot];
    if (item?.name !== name) return false;
    return (item.charges || 0) >= (w.item(name)?.charge || 0);
  });
}
export function unlocked(w: SkillWorld, id: SkillId): boolean {
  const s = w.skills[id];
  if (!s || s.type === 'passive' || s.consume) return false;
  if (s.class && !s.class.includes(w.actor.ctype)) return false;
  if (w.actor.level < (s.level || 0) || !equipment(w, s)) return false;
  return Object.entries(s.requirements || {}).every(([key, value]) =>
    Number(Reflect.get(w.actor, key)) >= Number(value));
}
export function reserve(w: SkillWorld): number {
  const availableCost = (id: SkillId) => unlocked(w, id) ? cost(w, id) : 0;
  const c = w.actor.ctype;
  if (c === 'paladin') return Math.max(w.actor.max_mp * .3, 2 * availableCost('selfheal') + availableCost('guardians_oath'));
  if (c === 'priest') return Math.max(w.actor.max_mp * .35, 2 * cost(w, 'heal') + availableCost('partyheal'));
  if (c === 'warrior') return (w.context.leader === w.actor.name ? availableCost('taunt') : 0) +
    Math.max(availableCost('stomp'), availableCost('hardshell'));
  return w.actor.max_mp * .2;
}
/** Urgent area damage may spend reserves, but never MP the actor does not have. */
export function unrestrictedCleave(w: SkillWorld, d: SkillDecision): boolean {
  if (d.skill !== 'cleave' || d.targets.length < 2) return false;
  if (w.context.mode === 'event' && w.context.event === 'franky') return true;
  const party = new Set(w.context.allies.map(a => a.name));
  party.add(w.actor.name);
  return (w.context.mode === 'grouped' || w.context.mode === 'event') && w.context.monsters.filter(t =>
    !t.dead && t.hp > 0 && !!t.target && party.has(t.target)).length >= 2;
}
function targetBlock(w: SkillWorld, d: SkillDecision): string | null {
  const s = w.skills[d.skill]!;
  for (const target of d.targets) {
    if (!living(target)) return 'target dead';
    if (s.no_self && target.name === w.actor.name) return 'cannot target self';
    if (!w.range(target, d.skill)) return 'out of range';
    if (s.hostile && !hostileAllowed(w, d, target)) return 'unauthorized or immune target';
  }
  return safePull(w, d) ? null : 'unsafe combined pull';
}
const living = (target: SkillDecision['targets'][number]) => !target.dead && !target.rip && target.hp > 0;
function hostileAllowed(w: SkillWorld, d: SkillDecision, target: SkillDecision['targets'][number]): boolean {
  return w.allowed(target, d.skill) && (!target.immune || !!w.skills[d.skill]?.pierces_immunity);
}
const PULL_RAW_SECONDS = 4;
// Gruppen-Rohschaden pro Sekunde (Angriff x Frequenz aller lebenden Mitglieder in 450 Reichweite). Heiler und Bewegung kosten Schaden,
// deshalb zaehlt nur ein Teil davon. Ein Ziel ist SCHWER, wenn die Gruppe laenger als HEAVY_SECONDS braucht, es allein zu toeten
// (Plantoid 120.000 HP: rund 30 s, Mummy 12.000 HP: rund 3 s).
const GROUP_EFFICIENCY = .6, HEAVY_SECONDS = 12;
export function groupDps(w: SkillWorld): number {
  const near = (a: SkillWorld['actor'] | SkillWorld['context']['allies'][number]) => !a.rip && a.hp > 0 &&
    (a.name === w.actor.name || Math.hypot(Number(a.x) - Number(w.actor.x), Number(a.y) - Number(w.actor.y)) <= 450);
  const members = [w.actor, ...w.context.allies.filter(a => a.name !== w.actor.name)].filter(near);
  const raw = members.reduce((sum, a) => sum + (Number(a.attack) || 0) * Math.max(1, Number(a.frequency) || 1), 0);
  return Math.max(1, raw) * GROUP_EFFICIENCY;
}
/** Schwere Ziele darf ein Flaechenangriff nicht zusaetzlich ziehen und nicht mitverteilen: der Schaden verpufft, und jedes weitere Monster bleibt lange am Leben. */
export const heavyLimit = (w: SkillWorld) => groupDps(w) * HEAVY_SECONDS;
function clearCostOk(w: SkillWorld, context: SkillWorld['context'], pulled: Set<string>): boolean {
  // Schaden, den der Akteur nimmt, bis ALLE Monster auf ihm tot sind (Bestehende zuerst, dann die gezogenen, kleine vor grossen).
  const onActor = context.monsters.filter(m => m.target === w.actor.name && !m.dead && m.hp > 0);
  const queue = [...onActor.filter(m => !pulled.has(m.id)), ...onActor.filter(m => pulled.has(m.id)).sort((a, b) => a.hp - b.hp)];
  const dps = groupDps(w);
  let elapsed = 0, damageTaken = 0;
  for (const m of queue) {
    elapsed += m.hp / dps;
    damageTaken += incomingDps({ ...w, context: { ...context, monsters: [m] } }, w.actor) * elapsed;
  }
  const net = Math.max(0, damageTaken - healSupport(w) * elapsed);
  return w.actor.hp - net > w.actor.max_hp * .3;
}
function safePull(w: SkillWorld, d: SkillDecision): boolean {
  if (w.context.mode === 'event' || w.context.mode === 'blocked' || !w.skills[d.skill]?.hostile) return true;
  const pulled = new Set(d.targets.filter(t => !t.target).map(t => t.id));
  if (!pulled.size) return true;
  const context = { ...w.context, monsters: w.context.monsters.map(m => pulled.has(m.id) ? { ...m, target: w.actor.name } : m) };
  const incoming = incomingDps({ ...w, context }, w.actor);
  // Heilung durch einen Priest in der Naehe zaehlt mit (die Haelfte seiner Heilleistung, er heilt auch andere). Spitzenschaden darf sie nicht ersetzen:
  // ohne Heilung muss der Rogue trotzdem zweieinhalb Sekunden Schaden ueberstehen.
  const net = Math.max(0, incoming - healSupport(w));
  // Ungeheilt muss der Rogue PULL_RAW_SECONDS ueberstehen: die geschaetzte Heilung kann ausfallen (Cooldown, Mana, der Priest heilt auch andere).
  // 2,5 s liessen vier Hawks (je ca. 420 Schaden/s) auf einmal zu; bei schwachen Gegnern (Bats, Krabben) greift die Grenze nie.
  // Zusaetzlich bei Mehrfachangriffen: den ganzen Kampf bis zum letzten gezogenen Monster ueberstehen, nicht nur die ersten Sekunden (4 s sagen bei 120.000 HP nichts). Einzelziele bleiben wie bisher.
  return w.actor.hp - net * 2 > w.actor.max_hp * .3 && w.actor.hp - incoming * PULL_RAW_SECONDS > 0 && (d.targets.length < 2 || clearCostOk(w, context, pulled));
}
/** Heilung pro Sekunde, mit der ein Priest in Reichweite den Akteur voraussichtlich versorgt (konservativ: halbe Leistung). */
export function healSupport(w: SkillWorld): number {
  return w.context.allies.filter(a => a.ctype === 'priest' && a.name !== w.actor.name && !a.rip && a.hp > 0 && a.mp >= cost(w, 'heal') &&
    Math.hypot(Number(a.x) - Number(w.actor.x), Number(a.y) - Number(w.actor.y)) <= 300)
    .reduce((sum, a) => sum + Number(a.attack || 0) * Math.max(1, Number(a.frequency) || 1) * .5, 0);
}
export function blocked(w: SkillWorld, d: SkillDecision, pending = 0): string | null {
  if (w.context.mode === 'blocked' || w.actor.rip) return 'combat activity blocked';
  if (!ownsAggro(w, d)) return 'leader owns aggro transfers';
  if (!unlocked(w, d.skill)) return 'level, equipment, or requirements';
  const s = w.skills[d.skill]!;
  if (w.cooldown(d.skill) || w.cooldown(s.share || d.skill)) return 'cooldown';
  return manaBlock(w, d, pending) || targetBlock(w, d);
}
function ownsAggro(w: SkillWorld, d: SkillDecision): boolean {
  return !['absorb', 'taunt', 'agitate'].includes(d.skill) || w.context.leader === w.actor.name;
}
function manaBlock(w: SkillWorld, d: SkillDecision, pending: number): string | null {
  const remaining = w.actor.mp - pending - cost(w, d.skill);
  if (remaining < 0) return 'insufficient MP';
  if (d.category !== 'survival' && !unrestrictedCleave(w, d) && remaining < reserve(w)) return 'survival MP reserved';
  return null;
}
