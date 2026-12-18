// Offering-Check: lohnt sich ein Upgrade-/Compound-Schritt, und mit welchem Offering ist er am guenstigsten?
// Chancen sind ein Modell (Grundtabelle G.upgrades/G.compounds mal Offering-Faktoren, an der Server-Vorschau geprueft:
// Sucker Punch +0 -> +1: 80,0 % / 93,35 % Primling / 100 % Essence). Reine Funktionen.
import { gradeAt, type LevelTables } from "./levels.ts";
import { igraceOf, upgradeChance } from "./upgrade-path.ts";

export type OfferingId = "offeringp" | "offering" | "offeringx";
export const OFFERING_GRADE: Record<OfferingId, number> = { offeringp: 1, offering: 2, offeringx: 3 };
export const OFFERING_IDS: OfferingId[] = ["offeringp", "offering", "offeringx"];

/** Chance fuer den Schritt level -> level+1. offering = null: ohne Offering. grace: Fehlschlag-Zaehler (0 = keine). */
export function stepChance(tables: Pick<LevelTables, "upgrades" | "compounds" | "grades" | "kind">, item: string, level: number, offering: OfferingId | null, grace = 0): number | null {
  const kind = tables.kind(item);
  if (!kind) return null;
  const grades = tables.grades(item);
  const itemGrade = gradeAt(grades, level);
  if (kind === "upgrade") {
    // Upgrade: Formel des Upgrade-Rechners, an der Server-Vorschau geprueft (Wshield +8 -> +9: 7,01 / 12,85 / 14,16 %).
    // Die Zeile der Grundtabelle ist die ANGEBORENE Qualitaet des Teils (bei +0), nicht die der aktuellen Stufe.
    // grace: wirksame Gesamt-Grace (Teil plus Spielerbank), falls bekannt; sonst (0) die angeborene Grundgrace des Teils (vorsichtig: der Server gibt meist mehr).
    const innate = gradeAt(grades, 0);
    const baseUp = tables.upgrades[String(innate)]?.[String(level + 1)];
    if (!baseUp || baseUp <= 0) return null;
    const res = upgradeChance({ level_to: level + 1, base_chance: baseUp, item_grade: itemGrade }, grace > 0 ? grace : Math.max(0, igraceOf(innate)),
      { scroll_grade: itemGrade, offering_grade: offering ? OFFERING_GRADE[offering] : 0, priming: 0, failstack: 0, primestack: 0 }, { luckySlot: false, serverUgrace: false });
    return res.chance;
  }
  const base = (kind === "compound" ? tables.compounds : tables.upgrades)[String(itemGrade)]?.[String(level + 1)];
  if (!base || base <= 0) return null;
  const scroll = itemGrade; // die passende Rolle der Qualitaet des Teils
  let chance = base, high = false;
  const bonus = 0.027 * (grace + 0.5);
  if (scroll > itemGrade) { chance = chance * 1.1 + 0.001; high = true; }
  if (offering) {
    const g = OFFERING_GRADE[offering];
    if (g > itemGrade + 1) { chance = chance * 1.64 + bonus * 2; high = true; }
    else if (g > itemGrade) { chance = chance * 1.48 + bonus; high = true; }
    else if (g === itemGrade) chance = chance * 1.36 + Math.min(0.81, bonus);
    else if (g === itemGrade - 1) chance = chance * 1.15 + Math.min(0.475, bonus) / Math.max(level - 2, 1);
    else chance = chance * 1.08 + Math.min(0.225, bonus) / Math.max(level - 1, 1);
  }
  const cap = Math.min(1, Math.min(base * (3 + (high ? 0.6 : 0)), base + 0.2 + (high ? 0.05 : 0)));
  return Math.min(chance, cap);
}

export interface Option { offering: OfferingId | null; chance: number; /** Erwartete Kosten je gelungener Stufe in Gold. */ cost: number }

/** Sicherheitsklasse eines Teils. sicher: teuer oder selten, die hoechste bezahlbare Chance zaehlt, das Offering ist Pflicht.
 *  normal: billigste Variante je Erfolg. billig: nie ein Offering, so guenstig wie moeglich. */
export type RiskClass = "safe" | "normal" | "cheap";
/** Wert in Stunden Goldeinnahmen: ab SAFE_HOURS gilt ein Teil als teuer, unter CHEAP_HOURS als billig. */
export const SAFE_HOURS = 8, CHEAP_HOURS = 1;
/** Ab dieser Chance meldet die Entscheidung `sure` (rein zur Anzeige; keine Ablehnung darunter, hohe Stufen erreichen sie nie). */
export const SURE_CHANCE = 0.95;
export function riskClass(value: number | null, goldPerHour: number, override?: RiskClass, limits: { safeHours?: number; cheapHours?: number } = {}): RiskClass {
  if (override) return override;
  if (value == null || !(goldPerHour > 0)) return "normal";
  const hours = value / goldPerHour;
  return hours >= (limits.safeHours ?? SAFE_HOURS) ? "safe" : hours < (limits.cheapHours ?? CHEAP_HOURS) ? "cheap" : "normal";
}

export interface Decision { ok: boolean; offering: OfferingId | null; options: Option[]; best: Option | null; limit: number | null; reason: string; risk: RiskClass; sure: boolean }

export interface WorthInput {
  tables: Pick<LevelTables, "upgrades" | "compounds" | "grades" | "kind" | "scrollGold">;
  item: string; level: number;
  /** Preis des Offerings in Gold; fehlt er, wird die Variante nicht betrachtet. */
  offeringPrice: (id: OfferingId) => number | null;
  /** Wert des Teils auf Stufe level (Markt oder Herstellkosten). */
  value: (level: number) => number | null;
  /** Echter Marktpreis des Teils auf genau dieser Stufe (nur wenn es ein Angebot gibt). Nur damit wird die Stufe gegen den Markt verglichen. */
  marketValue?: (level: number) => number | null;
  /** Wie viele Offerings hat die Gruppe noch? Fehlende Varianten fallen weg. */
  stock?: Partial<Record<OfferingId, number>>;
  /** Gold, das eine Stufe hoechstens kosten darf, wenn kein Marktvergleich besteht. */
  budget: number;
  /** Gruppen-Einnahmen in Gold je Stunde: damit wird der Wert des Teils in die Risikoklasse uebersetzt. Fehlt sie, gilt "normal". */
  goldPerHour?: number;
  /** Feste Risikoklasse (Einstellung je Teil/Slot); schlaegt die automatische Einstufung. */
  risk?: RiskClass;
  /** Teilnamen mit fester Klasse (Einstellung) und die Schwellen in Stunden. */
  overrides?: Record<string, RiskClass>;
  safeHours?: number;
  cheapHours?: number;
}

/** Erwartete Kosten je Erfolg: (Rolle + Offering) / p + (1 - p) / p * Wert der verlorenen Teile. */
export function decideStep(input: WorthInput): Decision {
  const { tables, item, level } = input;
  const kind = tables.kind(item);
  if (!kind) return { ok: false, offering: null, options: [], best: null, limit: null, reason: "Teil ist weder upgrade- noch compoundbar", risk: "normal", sure: false };
  const m = kind === "compound" ? 3 : 1;
  const scroll = tables.scrollGold(kind, gradeAt(tables.grades(item), level));
  const from = input.value(level);
  if (scroll == null || from == null) return { ok: false, offering: null, options: [], best: null, limit: null, reason: "Kein Preis fuer Rolle oder Teil bekannt", risk: input.risk ?? "normal", sure: false };
  const options: Option[] = [];
  for (const offering of [null, ...OFFERING_IDS] as (OfferingId | null)[]) {
    if (offering && (input.stock?.[offering] ?? 1) <= 0) continue;
    const price = offering ? input.offeringPrice(offering) : 0;
    const p = stepChance(tables, item, level, offering);
    if (price == null || !p) continue;
    options.push({ offering, chance: p, cost: (scroll + price) / p + ((1 - p) / p) * m * from });
  }
  const risk = riskClass(from, input.goldPerHour ?? 0, input.risk ?? input.overrides?.[item], { safeHours: input.safeHours, cheapHours: input.cheapHours });
  if (!options.length) return { ok: false, offering: null, options, best: null, limit: null, reason: "Keine Chance berechenbar", risk, sure: false };
  const cheapest = (list: Option[]) => list.reduce((a, b) => (b.cost < a.cost ? b : a));
  // Marktvergleich nur mit echten Preisen beider Stufen; ein aus Herstellkosten gerechneter Wert wuerde sich selbst vergleichen.
  const mFrom = input.marketValue?.(level) ?? null, mTo = input.marketValue?.(level + 1) ?? null;
  const market = mFrom != null && mTo != null ? mTo - mFrom : null;
  const limit = market != null && market > 0 ? Math.min(market, input.budget) : input.budget;
  let best: Option;
  if (risk === "cheap") {
    // Billige Teile bekommen nie ein Offering (sofern es die Variante ohne gibt): ein Fehlschlag kostet fast nichts.
    const plain = options.filter((o) => o.offering === null);
    best = cheapest(plain.length ? plain : options);
  } else if (risk === "safe") {
    // Teure/seltene Teile: unter den bezahlbaren Varianten gewinnt die hoechste Chance (bei Gleichstand die billigere).
    // Ist keine bezahlbar, gilt die billigste und damit dieselbe Ablehnung wie bei "normal".
    const affordable = options.filter((o) => o.cost <= limit);
    best = affordable.length ? affordable.reduce((a, b) => (b.chance > a.chance || (b.chance === a.chance && b.cost < a.cost) ? b : a)) : cheapest(options);
  } else best = cheapest(options);
  const ok = best.cost <= limit;
  const sure = best.chance >= SURE_CHANCE;
  const pct = Math.round(best.chance * 100);
  return { ok, offering: best.offering, options, best, limit, risk, sure, reason: ok ? (risk === "safe" ? `lohnt sich (sicher, Chance ${pct} %)` : "lohnt sich") : `Erwartete Kosten ${Math.round(best.cost).toLocaleString("de-DE")} Gold liegen ueber ${Math.round(limit).toLocaleString("de-DE")}` };
}
