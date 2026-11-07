// XP/h-Schaetzung je Monstertyp fuer die Fokus-Auswahl "Best XP/h" (Eagle-Erweiterung).
//
// Modell (bewusst einfach, jede Annahme ist benannt):
//  - Gruppen-DPS = Summe attack * frequency * damage_multiplier(Verteidigung des Monsters), physisch gegen armor, magisch gegen resistance.
//  - Zeit pro Kill = hp / DPS + OVERHEAD_S (Zielwechsel, Laufwege).
//  - Kills/min = min(60 / Zeit pro Kill, Nachschub * SUPPLY_USE). Nachschub = Summe count * 60 / respawn je Spawnbereich.
//  - XP/h = Kills/min * 60 * xp * XPK. XPK wird NICHT geraten, sondern aus einer Live-Messung abgeleitet:
//    Referenzlauf croc (Eagle Guild, 20261031-111138-2c-party): 224.000 Gruppen-XP/min bei der Referenzgruppe unten.
//    XPK macht die Schaetzung fuer croc und diese Gruppe genau gleich der Messung. Fuer andere Monster ist das eine Extrapolation
//    des gleichen Modells, KEINE Messung.
//  - Gefahr = eingehender Schaden auf den Tank (hoechste max_hp) je Sekunde in % seiner HP, mit bis zu 3 gleichzeitigen Angreifern.
//    ok <= 2 %/s, riskant <= 4 %/s, darueber zu hart. Schwellen aus dem Betrieb: croc (1,2 %/s) lief ohne Abbruch, gscorpion (4,9 %/s) nicht.
/** Minimale Struktur, die BestiaryMonster erfuellt (haelt dieses Modul frei von Dashboard-Abhaengigkeiten, damit tools/ es nutzen kann). */
export interface BestiaryLike {
  id: string; name: string; hp: number; attack: number; xp: number;
  definition?: Record<string, unknown>;
  spawnRecords?: { map: string; mapName?: string; x?: number; y?: number; count?: number; restrictions?: string[] }[];
}

export interface PartyMember { name: string; ctype: string; level: number; attack: number; frequency: number; maxHp: number; armor: number; resistance: number }
export type Verdict = "ok" | "risky" | "too-hard";
export interface RankedMonster {
  id: string; name: string; map: string; mapName?: string; x?: number; y?: number; spawns: number;
  xpPerHour: number; killsPerMin: number; ttk: number; danger: number; verdict: Verdict; notes: string[];
  /** Gemessene XP/h aus der Konsole (nur wenn fuer diese Gruppe genug Messzeit vorliegt). */
  measuredXp?: number | null;
  /** Abzug fuer fremde Spieler im Gebiet (1 = frei, kleiner = umkaempft). */
  competition?: number;
  /** Bewertung nach Messung und Konkurrenz; danach wird sortiert. */
  score?: number;
}

const OVERHEAD_S = 1.2;
// Obergrenze fuer die Kills/min. XP pro Kill ist je Monster fest (bestiary.xp plus Levelbonus),
// also entscheidet allein die Killrate. Die Konsole misst fuer die Ranger-Gruppe ~6890 Kills/h,
// das sind ~115/min - schwache Monster mit Tripleshot sterben im Sekundentakt. Frueher stand hier 8
// (alte Warri/Mage/Heal-Messung an Croc); das war fuer die heutige Gruppe voellig daneben.
const KILLS_CEILING = 120;
const SUPPLY_USE = 0.5;
const MAX_ATTACKERS = 3;
const MAGICAL = new Set(["mage", "priest"]);

export function damageMultiplier(defense: number): number {
  const d = defense, c = (lo: number, hi: number) => Math.max(0, Math.min(hi, d - lo));
  const base = Math.max(0, Math.min(100, d)) * 0.001 + c(100, 100) * 0.001 + c(200, 100) * 0.00095 + c(300, 100) * 0.0009 + c(400, 100) * 0.00082 + c(500, 100) * 0.0007 + c(600, 100) * 0.0006 + c(700, 100) * 0.0005 + Math.max(0, d - 800) * 0.0004;
  const neg = Math.max(0, Math.min(50, 0 - d)) * 0.001 + Math.max(0, Math.min(50, -50 - d)) * 0.00075 + Math.max(0, Math.min(50, -100 - d)) * 0.0005 + Math.max(0, -150 - d) * 0.00025;
  return Math.min(1.32, Math.max(0.05, 1 - base + neg));
}

interface Mob { hp: number; xp: number; attack: number; frequency: number; armor: number; resistance: number; respawn: number; magical: boolean }

function groupDps(party: PartyMember[], mob: Mob): number {
  return party.reduce((sum, m) => sum + m.attack * m.frequency * damageMultiplier(MAGICAL.has(m.ctype) ? mob.resistance : mob.armor), 0);
}
export interface LiveRates {
  /** Gemessener Gruppenschaden pro Sekunde aus den Konsolen-Metriken. */
  dps?: number;
  /** Gemessene Kills pro Stunde je Monster-ID. */
  killsPerHour?: Record<string, number>;
}

function rawXpPerHour(mob: Mob, party: PartyMember[], spawns: number, measuredDps?: number): { xph: number; kills: number; ttk: number } {
  // Gemessener Schaden geht vor Modellschaetzung: der echte Wert enthaelt Buffs, Skillrotation,
  // Trefferquote und Ruestung des aktuellen Ziels und ist damit naeher an der Realitaet.
  const dps = measuredDps && measuredDps > 0 ? measuredDps : groupDps(party, mob);
  if (dps <= 0 || mob.hp <= 0) return { xph: 0, kills: 0, ttk: Infinity };
  const ttk = mob.hp / dps + OVERHEAD_S;
  const supply = mob.respawn > 0 ? (spawns * 60) / mob.respawn : 0;
  const kills = Math.min(60 / ttk, supply * SUPPLY_USE, KILLS_CEILING);
  return { xph: kills * 60 * mob.xp, kills, ttk };
}

// Referenz: Messung croc (Warri/Mage/Heal wie im Messlauf), siehe Kopfkommentar.
const REF_PARTY: PartyMember[] = [
  { name: "w", ctype: "warrior", level: 55, attack: 367, frequency: 0.815, maxHp: 4790, armor: 168, resistance: 64 },
  { name: "m", ctype: "mage", level: 51, attack: 148, frequency: 0.735, maxHp: 2451, armor: 26, resistance: 135 },
  { name: "h", ctype: "priest", level: 48, attack: 89, frequency: 0.709, maxHp: 2388, armor: 24, resistance: 83 },
];
const REF_CROC: Mob = { hp: 3200, xp: 3600, attack: 48, frequency: 0.5, armor: 40, resistance: 0, respawn: 6, magical: false };
const REF_XP_PER_HOUR = 224000 * 60;
export const XPK = REF_XP_PER_HOUR / rawXpPerHour(REF_CROC, REF_PARTY, 6).xph;

function num(x: unknown, d = 0): number { return typeof x === "number" && Number.isFinite(x) ? x : d; }

export function rankMonsters(monsters: BestiaryLike[], party: PartyMember[], limit = 8, live?: LiveRates): RankedMonster[] {
  const active = party.filter(m => m.attack > 0 && m.frequency > 0);
  if (!active.length) return [];
  const tank = active.slice().sort((a, b) => b.maxHp - a.maxHp)[0];
  const out: RankedMonster[] = [];
  for (const m of monsters) {
    const def = (m.definition || {}) as Record<string, unknown>;
    if (def.unlist || def.cooperative || def.special || def.stationary || def.passive || def.announce || def.global) continue;
    if (!(m.hp > 0) || m.hp > 60000 || !(m.xp > 0) || !(m.attack > 0)) continue;
    const recs = (m.spawnRecords || []).filter(r => !r.restrictions?.length && num(r.count) > 0);
    if (!recs.length) continue;
    const best = recs.slice().sort((a, b) => num(b.count) - num(a.count))[0];
    const spawns = recs.filter(r => r.map === best.map).reduce((s, r) => s + num(r.count), 0);
    const mob: Mob = { hp: m.hp, xp: m.xp, attack: m.attack, frequency: num(def.frequency, 1), armor: num(def.armor), resistance: num(def.resistance), respawn: num(def.respawn), magical: def.damage_type === "magical" };
    const r = rawXpPerHour(mob, active, spawns, live?.dps);
    // Gemessene Killrate ist die Wahrheit fuer dieses Monster: sie ersetzt die Schaetzung komplett.
    const measuredKills = live?.killsPerHour?.[m.id];
    const killsMeasured = typeof measuredKills === "number" && measuredKills > 0;
    if (killsMeasured) {
      r.kills = measuredKills / 60;
      r.ttk = r.kills > 0 ? 60 / r.kills : Infinity;
      r.xph = r.kills * 60 * mob.xp;
    }
    if (!(r.xph > 0)) continue;
    const incoming = mob.attack * mob.frequency * damageMultiplier(mob.magical ? tank.resistance : tank.armor) * MAX_ATTACKERS;
    const danger = (incoming / tank.maxHp) * 100;
    const notes: string[] = [];
    if (def.evasion || def.reflection || def.immune) notes.push("Sonderfaehigkeiten (Ausweichen/Reflexion/Immunitaet)");
    if (def.abilities) notes.push("Faehigkeiten: " + Object.keys(def.abilities as object).join(", "));
    if (r.kills < 60 / r.ttk - 0.01) notes.push("Nachschub begrenzt Kills");
    if (killsMeasured) notes.push("Killrate gemessen");
    else if (r.kills >= KILLS_CEILING - 0.01 && 60 / r.ttk > KILLS_CEILING) notes.push("Killrate gedeckelt");
    out.push({ id: m.id, name: m.name, map: best.map, mapName: best.mapName, x: best.x, y: best.y, spawns, xpPerHour: r.xph * XPK, killsPerMin: r.kills, ttk: r.ttk, danger, verdict: danger <= 2 ? "ok" : danger <= 4 ? "risky" : "too-hard", notes });
  }
  // Nur machbare (ok/riskant) nach XP/h; zu harte ganz ans Ende der Liste (nicht empfohlen).
  const rank = (v: Verdict) => (v === "too-hard" ? 1 : 0);
  out.sort((a, b) => rank(a.verdict) - rank(b.verdict) || b.xpPerHour - a.xpPerHour);
  return out.slice(0, limit);
}
