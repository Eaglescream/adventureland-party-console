// Datenmodell des Gearplaners (Phase 1). Reine Typen, keine Laufzeitabhaengigkeit.
export const SLOT_KEYS = [
  "helmet", "chest", "pants", "shoes", "gloves", "ring1", "ring2", "belt",
  "offhand", "mainhand", "earring1", "earring2", "amulet", "cape", "orb",
] as const;
export type SlotKey = (typeof SLOT_KEYS)[number];

export const CLASS_KEYS = ["warrior", "paladin", "rogue", "ranger", "mage", "priest", "merchant"] as const;
export type ClassKey = (typeof CLASS_KEYS)[number];

export interface ItemWish { name: string; level: number; stat_type?: string }

/** Wunsch fuer einen Slot. Alles ausser name/level ist optional und fuer den AL Data Explorer unsichtbar. */
export interface SlotWish extends ItemWish {
  /** Gleichwertige Alternativen; eine davon genuegt. */
  any?: ItemWish[];
  /** Slot nie anfassen und nie farmen. */
  ignore?: boolean;
  /** Wunsch gilt erst ab diesem Charakterlevel. */
  minCharLevel?: number;
  /** Zeitbudget in Stunden; darueber wird nur noch Kaufen/Markt vorgeschlagen. */
  maxHours?: number;
  /** Kaufen erlaubt (Standard: Einstellung des Plans/der Farm). */
  allowBuy?: boolean;
  note?: string;
}

export type PlanSource = "preset" | "user";

export interface GearPlan {
  id: string;
  name: string;
  source: PlanSource;
  presetId?: string;
  presetVersion?: number;
  classKey: ClassKey;
  level: number;
  gear: Partial<Record<SlotKey, SlotWish>>;
}

export interface Assignment {
  character: string;
  planId: string;
  /** null = Slot fuer diesen Charakter ignorieren. */
  overrides?: Partial<Record<SlotKey, SlotWish | null>>;
}

export interface FarmSettings {
  enabled: boolean;
  dryRun: boolean;
  allowRisky: boolean;
  allowBuy: boolean;
  autoEquip: boolean;
  /** Haendler-Routine: verteilen, upgraden, compounden fuer den Plan (nur mit Farm-Schalter an). */
  autoMerchant: boolean;
  maxHoursPerItem: number;
  /** Fest gewaehltes Farmziel (Monster-ID), z. B. "crab": wird genommen, solange es ein Plan-Teil liefert. Leer: der Planer waehlt. */
  pin?: string;
  characters: string[];
  /** Risikoklassen: ab so vielen Stunden Gruppen-Einnahmen gilt ein Teil als teuer (sicher), unter cheapHours als billig. */
  safeHours: number;
  cheapHours: number;
  /** Feste Klasse je Item-Name; schlaegt die automatische Einstufung. */
  riskOverrides: Record<string, "safe" | "normal" | "cheap">;
  /** Markt-Einkauf: Tagesbudget in Prozent des Bankgolds und hoechster Preis als Faktor des Marktmedians. */
  buyBudgetPct: number;
  buyPriceFactor: number;
  /** Spotwahl: automatisch nach Teilen pro Stunde, oder AOE/Single Target erzwingen. */
  spotMode: "auto" | "aoe" | "single";
}

export interface GearSettings {
  version: 1;
  plans: GearPlan[];
  assignments: Assignment[];
  farm: FarmSettings;
}

export interface Issue { slot?: SlotKey; severity: "error" | "warning"; message: string }
