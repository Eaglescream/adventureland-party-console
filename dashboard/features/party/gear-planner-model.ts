// Typen und kleine Hilfsfunktionen fuer den Gearplaner-Dialog (Spiegel von runtime/gear-plan/types.ts).
// Absichtlich eine Kopie: das Dashboard importiert nichts aus runtime/. scripts/tests/gear-plan-dashboard.test.cjs
// prueft, dass Slots und Slot-Typen mit der Laufzeit uebereinstimmen.
export const SLOT_KEYS = [
  "helmet", "chest", "pants", "shoes", "gloves", "ring1", "ring2", "belt",
  "offhand", "mainhand", "earring1", "earring2", "amulet", "cape", "orb",
] as const;
export type SlotKey = (typeof SLOT_KEYS)[number];

/** Anordnung wie eine Ausruestungspuppe (3 Spalten); jede Zelle ein Slot, zusammen genau die 15. */
export const DOLL_ORDER: readonly SlotKey[] = [
  "earring1", "helmet", "earring2",
  "amulet", "chest", "cape",
  "ring1", "pants", "ring2",
  "gloves", "shoes", "belt",
  "mainhand", "orb", "offhand",
];

export const SLOT_LABEL: Record<SlotKey, string> = {
  helmet: "Helmet", chest: "Chest", pants: "Pants", shoes: "Shoes", gloves: "Gloves", ring1: "Ring 1", ring2: "Ring 2",
  belt: "Belt", offhand: "Offhand", mainhand: "Mainhand", earring1: "Earring 1", earring2: "Earring 2", amulet: "Amulet",
  cape: "Cape", orb: "Orb",
};

export const SLOT_TYPES: Record<SlotKey, readonly string[]> = {
  helmet: ["helmet"], chest: ["chest"], pants: ["pants"], shoes: ["shoes"], gloves: ["gloves"],
  ring1: ["ring"], ring2: ["ring"], belt: ["belt"], earring1: ["earring"], earring2: ["earring"],
  amulet: ["amulet"], cape: ["cape"], orb: ["orb"], mainhand: ["weapon"],
  offhand: ["shield", "source", "quiver", "misc_offhand", "weapon"],
};

export interface ItemWish { name: string; level: number; stat_type?: string }
export interface SlotWish extends ItemWish { any?: ItemWish[]; ignore?: boolean; minCharLevel?: number; maxHours?: number; allowBuy?: boolean; note?: string }
export interface GearPlan {
  id: string; name: string; source: "preset" | "user"; presetId?: string; presetVersion?: number;
  classKey: string; level: number; gear: Partial<Record<SlotKey, SlotWish>>;
}
export interface Issue { slot?: SlotKey; severity: "error" | "warning"; message: string }
export interface Assignment { character: string; planId: string; overrides?: Partial<Record<SlotKey, SlotWish | null>> }
export interface PlanEntry { plan: GearPlan; issues: Issue[] }
export type RiskClass = "safe" | "normal" | "cheap";
export interface FarmConfig {
  enabled: boolean; dryRun: boolean; allowRisky: boolean; allowBuy: boolean; autoEquip: boolean; autoMerchant: boolean;
  maxHoursPerItem: number; safeHours: number; cheapHours: number; riskOverrides: Record<string, RiskClass>;
  buyBudgetPct: number; buyPriceFactor: number; spotMode: "auto" | "aoe" | "single"; pin?: string;
}
export interface GearData {
  presets: PlanEntry[]; plans: PlanEntry[]; assignments: Assignment[];
  farm: FarmConfig;
  result?: unknown;
}
export interface CharacterInfo { name: string; ctype: string; level: number; slots: Partial<Record<SlotKey, { name: string; level: number }>> }
export interface CatalogEntry { id: string; name: string; type: string; classes: string[]; sprite: import("./sprite").Sprite | null }

export type SlotState = "ok" | "level" | "other" | "missing" | "ignore" | "later";

/** Wunsch eines Charakters fuer einen Slot: Override schlaegt Plan, null = ignorieren. */
export function effectiveWish(plan: GearPlan, assignment: Assignment | undefined, slot: SlotKey): SlotWish | null {
  const override = assignment?.overrides?.[slot];
  if (override === null) return { name: "", level: 0, ignore: true };
  return override ?? plan.gear[slot] ?? null;
}

export function slotState(wish: SlotWish | null, worn: CharacterInfo["slots"][SlotKey], charLevel: number): SlotState {
  if (!wish) return "ignore";
  if (wish.ignore) return "ignore";
  if (wish.minCharLevel && charLevel < wish.minCharLevel) return "later";
  if (!worn) return "missing";
  const accepted = [wish, ...(wish.any || [])];
  const same = accepted.find((a) => a.name === worn.name);
  if (!same) return "other";
  return worn.level >= same.level ? "ok" : "level";
}

export async function callGear(body?: Record<string, unknown>): Promise<GearData> {
  const response = await fetch("/eagle/gear-plan", body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : undefined);
  const json = (await response.json()) as GearData & { error?: string };
  if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
  return json;
}

export interface NeedRoute { kind: string; hours: number | null; text: string; notes?: string[] }
export interface ShoppingEntry { item: string; qty: number; characters: string[]; status: "farm" | "slow" | "manual"; route: NeedRoute; hours: number | null; maxLevel: number; scrollHours?: number }
export interface NeedRow { character: string; slot: SlotKey; status: string; item: string; level: number; note?: string; steps?: { copies: number; scrollHours: number; kind: string | null; feasible: boolean }; stock?: { where: string; level: number } }
export interface NeedsData { rows: NeedRow[]; shopping: ShoppingEntry[]; farmHours: number; dps: number; luck: number; parallel?: number; goldPerHour?: number; goldMeasured?: boolean; goldSpanHours?: number; error?: string }

export async function fetchNeeds(): Promise<NeedsData> {
  const response = await fetch("/eagle/gear-needs");
  const json = (await response.json()) as NeedsData;
  if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
  return json;
}

export function formatHours(hours: number | null): string {
  if (hours == null) return "—";
  if (hours < 1 / 12) return "<5 min";
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  if (hours < 100) return `${hours.toFixed(1)} h`;
  return `${Math.round(hours).toLocaleString("en-US")} h`;
}

export interface BlockedMob { id: string; name: string; reason: "danger" | "blocked"; detail: string; until?: number }
export async function fetchBlocked(unblock?: string): Promise<BlockedMob[]> {
  const response = await fetch("/eagle/gear-blocked", unblock
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: unblock }) }
    : undefined);
  const json = (await response.json()) as { blocked?: BlockedMob[]; error?: string };
  if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
  return json.blocked || [];
}
