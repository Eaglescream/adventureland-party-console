// The Crypt (Instanz, Key "cryptkey"): Mob-Tabelle aus G.monsters (Spielstand 18285) und Sicherheitsbewertung gegen die LIVE-Werte der Gruppe.
// Bewertet wird per Kampfsimulation (crypt-sim.ts) mit den Server-Formeln.
import { simulate } from "./crypt-sim.ts";
export interface CryptMob {
  id: string; name: string; hp: number; attack: number; frequency: number; damage: "physical" | "magical";
  armor: number; resistance: number; range: number; count: number; roams: boolean; xp: number; drops: string;
  charge?: number; poisonous?: boolean; explosion?: number; avoidance?: number; reflection?: number;
  abilities?: Record<string, { cooldown?: number; radius?: number; heal?: number }>; spawns?: { kind: "zapper" | "bat"; every: number };
}
export const CRYPT_DOOR = { map: "cave", x: -193.41, y: -1295.83 };
/** Mittelpunkt des vbat-Spawnbereichs (Karte crypt, boundary 903,-465 .. 1479,-304). */
export const CRYPT_VBAT_CENTER = { map: "crypt", x: 1191, y: -385 };
export const CRYPT_MOBS: CryptMob[] = [
  { id: "vbat", name: "Vampire Bat", hp: 156000, attack: 1240, frequency: 1.56, damage: "physical", armor: 0, resistance: 0, range: 35, count: 7, roams: false, xp: 720000, drops: "cearring, cring (50 %)", charge: 84 },
  { id: "a2", name: "Crypt boss a2", hp: 420000, attack: 2240, frequency: 1.4, damage: "physical", armor: 220, resistance: 160, range: 35, count: 1, roams: true, xp: 1200000, drops: "vring, vdagger, cxjar", charge: 96, poisonous: true, abilities: { anger: { cooldown: 8000, radius: 300 } } },
  { id: "a3", name: "Crypt boss a3", hp: 342000, attack: 1520, frequency: 1.2, damage: "physical", armor: 220, resistance: 160, range: 35, count: 1, roams: true, xp: 9600000, drops: "vgloves (10 %), vhammer", charge: 80, explosion: 20, abilities: { anger: { cooldown: 8000, radius: 300 } } },
  { id: "a4", name: "Crypt boss a4", hp: 560000, attack: 720, frequency: 1.5, damage: "physical", armor: 320, resistance: 160, range: 35, count: 1, roams: true, xp: 1600000, drops: "vorb, cyber", charge: 86, spawns: { kind: "zapper", every: 1600 } },
  { id: "a5", name: "Crypt boss a5", hp: 230000, attack: 240, frequency: 0.3, damage: "magical", armor: 60, resistance: 240, range: 135, count: 1, roams: true, xp: 1200000, drops: "vboots (10 %), sbelt", charge: 76, abilities: { healing: { heal: 66000, cooldown: 800 } } },
  { id: "a6", name: "Crypt boss a6", hp: 320000, attack: 8960, frequency: 2, damage: "physical", armor: 220, resistance: 120, range: 35, count: 1, roams: true, xp: 880000, drops: "mbelt (10 %), cyber", charge: 86, abilities: { weakness_aura: { radius: 100, cooldown: 4000 } } },
  { id: "a7", name: "Crypt boss a7", hp: 720000, attack: 910, frequency: 1.2, damage: "magical", armor: 50, resistance: 200, range: 135, count: 1, roams: true, xp: 1200000, drops: "fieldgen0, oozingterror", charge: 72 },
  { id: "a8", name: "Crypt boss a8", hp: 560000, attack: 2680, frequency: 4, damage: "physical", armor: 220, resistance: 220, range: 35, count: 1, roams: true, xp: 1200000, drops: "vgloves (10 %), vstaff", charge: 76, abilities: { curse_aura: { radius: 300, cooldown: 4000 } } },
  { id: "a1", name: "Crypt boss a1", hp: 18700000, attack: 4240, frequency: 1.2, damage: "magical", armor: 120, resistance: 260, range: 147, count: 1, roams: false, xp: 32000000, drops: "vattire (10 %), vcape, vorb", charge: 67, spawns: { kind: "bat", every: 200 } },
];
export interface Fighter {
  name: string; ctype: string; hp: number; armor: number; resistance: number; attack: number; frequency: number;
  mp?: number; mpCost?: number; heal?: number; range?: number; speed?: number; crit?: number; critDamage?: number; lifesteal?: number; manasteal?: number;
  apiercing?: number; rpiercing?: number; evasion?: number; reflection?: number; avoidance?: number; courage?: number; mcourage?: number;
}
export type Rating = "green" | "yellow" | "red";
export interface Assessment { id: string; rating: Rating; reason: string; killSeconds: number; winRate: number; deathRate: number; safeRate: number; minHpPercent: number }
/** Ruestungs-/Resistenzwirkung wie im Spiel (damage_multiplier, Stufen mit sinkender Wirkung). */
export function multiplier(defense: number): number {
  const rates = [0.001, 0.001, 0.00095, 0.0009, 0.00082, 0.0007, 0.0006, 0.0005];
  let reduction = 0;
  for (let i = 0; i < rates.length; i++) reduction += Math.max(0, Math.min(100, defense - i * 100)) * rates[i]!;
  reduction += Math.max(0, defense - 800) * 0.0004;
  let piercing = 0; const pr = [0.001, 0.00075, 0.0005];
  for (let i = 0; i < pr.length; i++) piercing += Math.max(0, Math.min(50, -defense - i * 50)) * pr[i]!;
  piercing += Math.max(0, -defense - 150) * 0.00025;
  return Math.min(1.32, Math.max(0.05, 1 - reduction + piercing));
}
/** Bewertung aller Mobs per Kampfsimulation (crypt-sim.ts). */
export function assessMob(mob: CryptMob, party: Fighter[], options: { retreat?: number; skills?: boolean } = {}): Assessment { return simulate(mob, party, options); }
export function assessAll(party: Fighter[], options: { retreat?: number; skills?: boolean } = {}): Assessment[] { return CRYPT_MOBS.map((mob) => simulate(mob, party, options)); }
/** Wandernde Bosse, die der Lauf meiden muss, wenn sie nicht ausgewaehlt sind. */
export function mobsToAvoid(selected: string[]): string[] { return CRYPT_MOBS.filter((m) => m.roams && !selected.includes(m.id)).map((m) => m.id); }
