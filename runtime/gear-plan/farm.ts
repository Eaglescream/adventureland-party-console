// Farm-Entscheidung: welches Monster soll als naechstes gejagt werden? Reine Funktion.
// Wertung (v2): Teile pro Stunde. Drops fallen parallel an, ein Ziel ist fertig, wenn sein langsamstes Teil da ist; mehrere Teile vom
// gleichen Monster zaehlen also zusammen (rate = Summe 1/Stunden je Teil). Jeder Tod der Gruppe kostet Zeit (DEATH_COST_HOURS), die
// erwartete Todesrate kommt aus der Messung (danger.ts), ohne Messung aus einer milden Schaetzung nach dem Angriff des Monsters.
import type { ShoppingEntry } from "./needs.ts";
import type { FarmTarget } from "./sources.ts";

/** Zeitkosten je Tod der Gruppe in Stunden (Wiederbelebung, Rueckweg, ausgefallene Kills): 15 Minuten. */
export const DEATH_COST_HOURS = 0.25;
/** Vorabschaetzung der Tode pro Stunde nach dem Angriff des Monsters, solange es keine Messung gibt (mild: ab 250 Angriff). */
export function priorDeathRate(attack: number): number { return Math.max(0, (attack - 250) / 1500); }
/** Mischt Messung und Schaetzung: Tode der letzten 24 h ueber die beobachteten Stunden, die Schaetzung zaehlt wie eine Stunde Beobachtung. */
export function blendedDeathRate(deaths: number, observedHours: number, attack: number): number {
  return (Math.max(0, deaths) + priorDeathRate(attack)) / (Math.max(0, observedHours) + 1);
}

/** Wertung eines Ziels: Teile pro Stunde, durch die Zeit der Tode gemindert. */
export const farmScore = (c: FarmChoice): number => (c.rate ?? 0) / (1 + (c.risk ?? 0) * DEATH_COST_HOURS);
/** Haftung am bisherigen Ziel gegen Hin und Her: hoechstens 90 Minuten, und nur solange kein Ziel mit mehr als 1,5-facher Wertung da ist. */
export const STICKY_MS = 90 * 60_000;
export const STICKY_SWITCH_FACTOR = 1.5;
export function shouldKeepSticky(sticky: FarmChoice | null | undefined, best: FarmChoice | null | undefined, sinceMs: number): boolean {
  if (!sticky || !best || sinceMs >= STICKY_MS) return false;
  return farmScore(sticky) * STICKY_SWITCH_FACTOR >= farmScore(best);
}

export interface FarmChoice {
  monsterId: string; mapId?: string;
  items: { item: string; qty: number; hours: number }[];
  attack: number; hp: number;
  /** Stunden bis alle Teile dieses Ziels da sind (das langsamste Teil, Drops fallen parallel an). */
  hours: number;
  /** Teile pro Stunde (Summe 1/Stunden je Teil), ohne Risiko. */
  rate?: number;
  /** Erwartete Tode der Gruppe pro Stunde (Messung oder Schaetzung). */
  risk?: number;
  /** Stunden inklusive der Zeit, die Tode kosten. */
  effHours?: number;
  reason: string;
}
export interface FarmDecision { choice: FarmChoice | null; candidates: FarmChoice[]; skipped: string[] }

export function chooseFarmTarget(shopping: ShoppingEntry[], opts: { maxAttack?: number; maxHoursPerItem: number; allowSlow?: boolean; exclude?: string[]; maxTargetHours?: number; pin?: string; maxCraftRouteHours?: number; deathRate?: (monsterId: string, attack: number) => number }): FarmDecision {
  const byMonster = new Map<string, FarmChoice>();
  const slowBy = new Map<string, FarmChoice>();
  const skipped: string[] = [];
  // Zwei Klassen: sofort lohnende Ziele und solche ueber der Zeitgrenze. Letztere werden erst genommen, wenn kein schnelles Ziel da ist:
  // ist ein Teil gar nicht anders zu beschaffen, wird es trotzdem gefarmt.
  for (const entry of shopping) {
    if (entry.status !== "farm" && entry.status !== "slow") { skipped.push(`${entry.item}: ${entry.status === "manual" ? "keine automatische Quelle" : entry.status}`); continue; }
    // Zutaten einer Craft-Route, deren Gesamtdauer unsinnig lang ist (z. B. ein Teil, das hunderte Stunden Material braucht), sind kein Farmziel.
    if (entry.route.kind === "craft" && entry.hours > (opts.maxCraftRouteHours ?? Infinity)) { skipped.push(`${entry.item}: Craft-Route braucht ${Math.round(entry.hours).toLocaleString("de-DE")} h`); continue; }
    const targets: FarmTarget[] = entry.route.targets || [];
    if (!targets.length) { skipped.push(`${entry.item}: ${entry.route.kind === "market" ? "kauft der Haendler" : entry.route.kind === "npc" ? "Laden" : "kein Monster noetig"}`); continue; }
    for (const t of targets) {
      // Unsinnig lange Wege (tausende Grundteile fuer eine Stufe) sind kein Farmziel, auch wenn der Markt sie rechnerisch erlaubt.
      if (t.hours > (opts.maxTargetHours ?? Infinity)) { skipped.push(`${entry.item}: ${t.monsterId} braucht ${Math.round(t.hours).toLocaleString("de-DE")} h`); continue; }
      if (opts.exclude?.includes(t.monsterId)) { skipped.push(`${entry.item}: ${t.monsterId} gesperrt (nicht erreichbar)`); continue; }
      if (opts.maxAttack != null && t.attack > opts.maxAttack) { skipped.push(`${entry.item}: ${t.monsterId} zu gefaehrlich (Angriff ${t.attack})`); continue; }
      const key = `${t.monsterId}@${t.mapId || ""}`;
      const bucket = entry.status === "slow" ? slowBy : byMonster;
      const row = bucket.get(key) || { monsterId: t.monsterId, mapId: t.mapId, items: [], attack: t.attack, hp: t.hp, hours: 0, reason: "" };
      row.items.push({ item: t.item, qty: t.qty, hours: t.hours });
      row.hours = Math.max(row.hours, t.hours);
      bucket.set(key, row);
    }
  }
  for (const row of [...byMonster.values(), ...slowBy.values()]) {
    const risk = opts.deathRate ? opts.deathRate(row.monsterId, row.attack) : priorDeathRate(row.attack);
    // Teile je Stunde bis ALLES da ist (Reihenfolge nach Smith: Gewicht = Teile, Dauer = langsamstes Teil). Ein nebenbei schnell fertiges Teil zaehlt nicht doppelt.
    row.rate = row.items.length / Math.max(row.hours, 1e-6);
    row.risk = risk;
    row.effHours = row.hours * (1 + risk * DEATH_COST_HOURS);
  }
  // Reihenfolge: die beste Ausbeute je Stunde zuerst (Teile pro Stunde, durch die Zeit der Tode gemindert); bei Gleichstand das schwaechere Monster.
  const score = farmScore;
  const quick = [...byMonster.values()].sort((a, b) => score(b) - score(a) || a.attack - b.attack || a.hp - b.hp);
  const slow = [...slowBy.values()].sort((a, b) => a.attack - b.attack || a.hours - b.hours);
  let candidates = [...quick, ...slow];
  // Festes Ziel des Nutzers: zuerst, solange es ein Plan-Teil liefert (die Gefahrengrenze gilt weiterhin).
  const pinned = opts.pin ? candidates.find((c) => c.monsterId === opts.pin) : undefined;
  if (pinned) candidates = [pinned, ...candidates.filter((c) => c !== pinned)];
  candidates.forEach((c, i) => {
    c.reason = i === 0 && pinned
      ? `festes Ziel ${c.monsterId} (vom Nutzer gewaehlt) fuer ${c.items.map((x) => `${x.qty}x ${x.item}`).join(", ")}`
      : i === 0
      ? `beste Ausbeute: ${c.items.length} Teil${c.items.length === 1 ? "" : "e"} in ${c.hours < 10 ? c.hours.toFixed(1) : Math.round(c.hours)} h (${(c.rate ?? 0).toFixed(2)} Teile/h), erwartet ${(c.risk ?? 0).toFixed(2)} Tode/h, Angriff ${c.attack}, HP ${Math.round(c.hp / 1000)}k: ${c.items.map((x) => `${x.qty}x ${x.item}`).join(", ")}`
      : `danach: Angriff ${c.attack}`;
  });
  return { choice: candidates[0] ?? null, candidates, skipped };
}
