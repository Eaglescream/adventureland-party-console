// Vergleich Wunsch gegen getragenes Teil. Identisch zu dashboard/features/party/gear-planner-model.ts
// (dort als Kopie); scripts/tests/gear-plan-dashboard.test.cjs prueft beide gegeneinander.
import type { Assignment, GearPlan, SlotKey, SlotWish } from "./types.ts";

export type SlotState = "ok" | "level" | "other" | "missing" | "ignore" | "later";

/** Wunsch eines Charakters fuer einen Slot: Override schlaegt Plan, null = ignorieren. */
export function effectiveWish(plan: GearPlan, assignment: Assignment | undefined, slot: SlotKey): SlotWish | null {
  const override = assignment?.overrides?.[slot];
  if (override === null) return { name: "", level: 0, ignore: true };
  return override ?? plan.gear[slot] ?? null;
}

export function slotState(wish: SlotWish | null, worn: { name: string; level: number } | undefined, charLevel: number): SlotState {
  if (!wish) return "ignore";
  if (wish.ignore) return "ignore";
  if (wish.minCharLevel && charLevel < wish.minCharLevel) return "later";
  if (!worn) return "missing";
  const same = [wish, ...(wish.any || [])].find((a) => a.name === worn.name);
  if (!same) return "other";
  return worn.level >= same.level ? "ok" : "level";
}
