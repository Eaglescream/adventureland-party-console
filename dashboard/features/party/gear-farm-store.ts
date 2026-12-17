"use client";
import { useSyncExternalStore } from "react";
import { callGear, type FarmConfig } from "./gear-planner-model";

export type Choice = { monsterId: string; mapId?: string; attack: number; hp: number; hours: number; reason: string; items: { item: string; qty: number; hours: number }[] };
export type MerchantStep = { kind: string; target: string; why: string };
export type NeedsPayload = { merchant?: MerchantStep[]; decision: { choice: Choice | null; candidates: Choice[]; skipped: string[] }; farmHours: number; shopping?: { status: string }[] };
export type GearSnapshot = { farm: FarmConfig | null; needs: NeedsPayload | null; error: string };

// Gemeinsamer Zustand fuer Modus-Knopf, Statusfeld und Dialog: ein Abruf, alle sehen dasselbe.
let snap: GearSnapshot = { farm: null, needs: null, error: "" };
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
function publish(next: Partial<GearSnapshot>) { snap = { ...snap, ...next }; subs.forEach((f) => f()); }

export async function refreshGear(): Promise<void> {
  try {
    const plan = await callGear();
    let needs: NeedsPayload | null = null;
    if (plan.assignments.length) { const r = await fetch("/eagle/gear-needs"); if (r.ok) needs = (await r.json()) as NeedsPayload; }
    publish({ farm: plan.farm, needs, error: "" });
  } catch (e) { publish({ error: e instanceof Error ? e.message : String(e) }); }
}
export async function patchGearFarm(change: Partial<FarmConfig>): Promise<void> {
  try { const next = await callGear({ action: "farm", patch: change }); publish({ farm: next.farm, error: "" }); void refreshGear(); }
  catch (e) { publish({ error: e instanceof Error ? e.message : String(e) }); }
}
/** Anderen Farming-Modus gewaehlt: die Gear farm wird ausgeschaltet (sie ist ein eigener Modus). */
export function gearOff(): void { if (snap.farm?.enabled) void patchGearFarm({ enabled: false }); }

function subscribe(fn: () => void) {
  subs.add(fn);
  if (subs.size === 1) { void refreshGear(); timer = setInterval(() => void refreshGear(), 30000); }
  return () => { subs.delete(fn); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
}
const serverSnap: GearSnapshot = { farm: null, needs: null, error: "" };
export function useGearFarm(): GearSnapshot { return useSyncExternalStore(subscribe, () => snap, () => serverSnap); }
