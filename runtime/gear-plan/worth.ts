// Offering-Check: lohnt sich ein Upgrade-/Compound-Schritt, und mit welchem Offering ist er am guenstigsten?
// Chancen sind ein Modell (Grundtabelle G.upgrades/G.compounds mal Offering-Faktoren, an der Server-Vorschau geprueft:
// Sucker Punch +0 -> +1: 80,0 % / 93,35 % Primling / 100 % Essence). Reine Funktionen.
import { gradeAt, type LevelTables } from "./levels.ts";

export type OfferingId = "offeringp" | "offering" | "offeringx";
export const OFFERING_GRADE: Record<OfferingId, number> = { offeringp: 1, offering: 2, offeringx: 3 };
export const OFFERING_IDS: OfferingId[] = ["offeringp", "offering", "offeringx"];

/** Chance fuer den Schritt level -> level+1. offering = null: ohne Offering. grace: Fehlschlag-Zaehler (0 = keine). */
export function stepChance(tables: Pick<LevelTables, "upgrades" | "compounds" | "grades" | "kind">, item: string, level: number, offering: OfferingId | null, grace = 0): number | null {
  const kind = tables.kind(item);
  if (!kind) return null;
  const grades = tables.grades(item);
  const itemGrade = gradeAt(grades, level);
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
export interface Decision { ok: boolean; offering: OfferingId | null; options: Option[]; best: Option | null; limit: number | null; reason: string }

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
}

/** Erwartete Kosten je Erfolg: (Rolle + Offering) / p + (1 - p) / p * Wert der verlorenen Teile. */
export function decideStep(input: WorthInput): Decision {
  const { tables, item, level } = input;
  const kind = tables.kind(item);
  if (!kind) return { ok: false, offering: null, options: [], best: null, limit: null, reason: "Teil ist weder upgrade- noch compoundbar" };
  const m = kind === "compound" ? 3 : 1;
  const scroll = tables.scrollGold(kind, gradeAt(tables.grades(item), level));
  const from = input.value(level);
  if (scroll == null || from == null) return { ok: false, offering: null, options: [], best: null, limit: null, reason: "Kein Preis fuer Rolle oder Teil bekannt" };
  const options: Option[] = [];
  for (const offering of [null, ...OFFERING_IDS] as (OfferingId | null)[]) {
    if (offering && (input.stock?.[offering] ?? 1) <= 0) continue;
    const price = offering ? input.offeringPrice(offering) : 0;
    const p = stepChance(tables, item, level, offering);
    if (price == null || !p) continue;
    options.push({ offering, chance: p, cost: (scroll + price) / p + ((1 - p) / p) * m * from });
  }
  if (!options.length) return { ok: false, offering: null, options, best: null, limit: null, reason: "Keine Chance berechenbar" };
  const best = options.reduce((a, b) => (b.cost < a.cost ? b : a));
  // Marktvergleich nur mit echten Preisen beider Stufen; ein aus Herstellkosten gerechneter Wert wuerde sich selbst vergleichen.
  const mFrom = input.marketValue?.(level) ?? null, mTo = input.marketValue?.(level + 1) ?? null;
  const market = mFrom != null && mTo != null ? mTo - mFrom : null;
  const limit = market != null && market > 0 ? Math.min(market, input.budget) : input.budget;
  const ok = best.cost <= limit;
  return { ok, offering: best.offering, options, best, limit, reason: ok ? "lohnt sich" : `Erwartete Kosten ${Math.round(best.cost).toLocaleString("de-DE")} Gold liegen ueber ${Math.round(limit).toLocaleString("de-DE")}` };
}
