// The Crypt (Instanz, Key "cryptkey"): Mob-Tabelle aus G.monsters (Spielstand 18285) und Sicherheitsbewertung gegen die LIVE-Werte der Gruppe.
// Bewertet wird nach Schaden pro SEKUNDE und Kampfdauer, nicht nach Prozent je Treffer: ein vbat trifft nur mit 18 %, aber 1,5-mal pro Sekunde.
export interface CryptMob {
  id: string; name: string; hp: number; attack: number; frequency: number; damage: "physical" | "magical";
  armor: number; resistance: number; range: number; count: number; roams: boolean; xp: number; drops: string;
}
export const CRYPT_DOOR = { map: "cave", x: -193.41, y: -1295.83 };
/** Mittelpunkt des vbat-Spawnbereichs (Karte crypt, boundary 903,-465 .. 1479,-304). */
export const CRYPT_VBAT_CENTER = { map: "crypt", x: 1191, y: -385 };
export const CRYPT_MOBS: CryptMob[] = [
  { id: "vbat", name: "Vampire Bat", hp: 156000, attack: 1240, frequency: 1.56, damage: "physical", armor: 0, resistance: 0, range: 35, count: 7, roams: false, xp: 720000, drops: "cearring, cring (50 %)" },
  { id: "a2", name: "Crypt boss a2", hp: 420000, attack: 2240, frequency: 1.4, damage: "physical", armor: 220, resistance: 160, range: 35, count: 1, roams: true, xp: 1200000, drops: "vring, vdagger, cxjar" },
  { id: "a3", name: "Crypt boss a3", hp: 342000, attack: 1520, frequency: 1.2, damage: "physical", armor: 220, resistance: 160, range: 35, count: 1, roams: true, xp: 9600000, drops: "vgloves (10 %), vhammer" },
  { id: "a4", name: "Crypt boss a4", hp: 560000, attack: 720, frequency: 1.5, damage: "physical", armor: 320, resistance: 160, range: 35, count: 1, roams: true, xp: 1600000, drops: "vorb, cyber" },
  { id: "a5", name: "Crypt boss a5", hp: 230000, attack: 240, frequency: 0.3, damage: "magical", armor: 60, resistance: 240, range: 135, count: 1, roams: true, xp: 1200000, drops: "vboots (10 %), sbelt" },
  { id: "a6", name: "Crypt boss a6", hp: 320000, attack: 8960, frequency: 2, damage: "physical", armor: 220, resistance: 120, range: 35, count: 1, roams: true, xp: 880000, drops: "mbelt (10 %), cyber" },
  { id: "a7", name: "Crypt boss a7", hp: 720000, attack: 910, frequency: 1.2, damage: "magical", armor: 50, resistance: 200, range: 135, count: 1, roams: true, xp: 1200000, drops: "fieldgen0, oozingterror" },
  { id: "a8", name: "Crypt boss a8", hp: 560000, attack: 2680, frequency: 4, damage: "physical", armor: 220, resistance: 220, range: 35, count: 1, roams: true, xp: 1200000, drops: "vgloves (10 %), vstaff" },
  { id: "a1", name: "Crypt boss a1", hp: 18700000, attack: 4240, frequency: 1.2, damage: "magical", armor: 120, resistance: 260, range: 147, count: 1, roams: false, xp: 32000000, drops: "vattire (10 %), vcape, vorb" },
];
export interface Fighter { name: string; ctype: string; hp: number; armor: number; resistance: number; attack: number; frequency: number }
export type Rating = "green" | "yellow" | "red";
export interface Assessment { id: string; rating: Rating; reason: string; killSeconds: number; incomingDps: number; netDps: number; survivalSeconds: number; biggestHit: number }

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
const MAGIC_CLASSES = ["mage", "priest", "paladin"];
/**
 * Einzelnes Ziel: der Priest haelt die Aufmerksamkeit (hoechste Verteidigung), seine Heilung entspricht seinem Angriff je Treffer.
 * rot = ein Treffer toetet ein Gruppenmitglied, ODER der Tank ueberlebt die Kampfdauer nicht; gelb = Reserve unter dem Faktor 2; gruen sonst.
 */
export function assessMob(mob: CryptMob, party: Fighter[]): Assessment {
  const fighters = party.filter((f) => f.hp > 0);
  if (!fighters.length) return { id: mob.id, rating: "red", reason: "Keine Kaempfer online", killSeconds: Infinity, incomingDps: 0, netDps: 0, survivalSeconds: 0, biggestHit: 0 };
  const dps = fighters.reduce((sum, f) => {
    const magic = MAGIC_CLASSES.includes(f.ctype);
    return sum + f.attack * f.frequency * multiplier(magic ? mob.resistance : mob.armor);
  }, 0);
  const killSeconds = dps > 0 ? mob.hp / dps : Infinity;
  const defense = (f: Fighter) => (mob.damage === "physical" ? f.armor : f.resistance);
  const hit = (f: Fighter) => mob.attack * multiplier(defense(f));
  const tank = fighters.slice().sort((a, b) => defense(b) - defense(a))[0]!;
  const priest = fighters.find((f) => f.ctype === "priest");
  const incomingDps = hit(tank) * mob.frequency;
  const heal = priest ? priest.attack * priest.frequency : 0;
  const netDps = Math.max(0, incomingDps - heal);
  const survivalSeconds = netDps > 0 ? tank.hp / netDps : Infinity;
  const biggestHit = Math.max(...fighters.map(hit));
  const oneShot = fighters.find((f) => hit(f) >= f.hp);
  const base = { id: mob.id, killSeconds, incomingDps, netDps, survivalSeconds, biggestHit };
  if (oneShot) return { ...base, rating: "red", reason: `Ein Treffer toetet ${oneShot.name} (${Math.round(hit(oneShot))} gegen ${oneShot.hp} HP)` };
  if (survivalSeconds < killSeconds) return { ...base, rating: "red", reason: `${tank.name} haelt ${Math.round(survivalSeconds)} s aus, der Kampf dauert ${Math.round(killSeconds)} s` };
  if (survivalSeconds < killSeconds * 2) return { ...base, rating: "yellow", reason: `Knapp: ${Math.round(survivalSeconds)} s Ausdauer gegen ${Math.round(killSeconds)} s Kampfzeit` };
  return { ...base, rating: "green", reason: `${Math.round(killSeconds)} s Kampfzeit, Tank verliert netto ${Math.round(netDps)} HP/s` };
}
export function assessAll(party: Fighter[]): Assessment[] { return CRYPT_MOBS.map((mob) => assessMob(mob, party)); }
/** Wandernde Bosse, die der Lauf meiden muss, wenn sie nicht ausgewaehlt sind. */
export function mobsToAvoid(selected: string[]): string[] { return CRYPT_MOBS.filter((m) => m.roams && !selected.includes(m.id)).map((m) => m.id); }
