// Einstellungen des Gearplaners als reine Funktionen: laden/normalisieren und Aktionen anwenden.
// Presets liegen im Code (presets.ts) und werden nie gespeichert; gespeichert werden nur eigene Plaene.
import { exportExplorer, importExplorer } from "./explorer-format.ts";
import { PRESETS } from "./presets.ts";
import { validatePlan, type GameItems } from "./validate.ts";
import { CLASS_KEYS, SLOT_KEYS, type Assignment, type FarmSettings, type GearPlan, type GearSettings, type SlotKey, type SlotWish } from "./types.ts";

export const DEFAULT_FARM: FarmSettings = {
  enabled: false, dryRun: true, allowRisky: false, allowBuy: true, autoEquip: true, autoMerchant: false, maxHoursPerItem: 24, characters: [],
  safeHours: 8, cheapHours: 1, riskOverrides: {}, buyBudgetPct: 5, buyPriceFactor: 1.25, spotMode: "auto",
};

/** Was die Gear farm tun darf. Uebungsmodus (dryRun) heisst: nichts bewegen, nichts kaufen, nichts upgraden, nichts anlegen - nur anzeigen. */
export function farmGate(farm: FarmSettings): { drive: boolean; equip: boolean; merchant: boolean; show: boolean } {
  const live = farm.enabled && !farm.dryRun;
  return { drive: live, equip: live && farm.autoEquip, merchant: live && farm.autoMerchant, show: farm.enabled };
}

export function defaultSettings(): GearSettings {
  return { version: 1, plans: [], assignments: [], farm: { ...DEFAULT_FARM, riskOverrides: {} } };
}

function cleanWish(value: unknown): SlotWish | null {
  const v = value as Partial<SlotWish> | null;
  if (!v || typeof v.name !== "string" || !v.name) return null;
  const wish: SlotWish = { name: v.name, level: Number.isFinite(Number(v.level)) ? Number(v.level) : 0 };
  if (typeof v.stat_type === "string" && v.stat_type) wish.stat_type = v.stat_type;
  if (Array.isArray(v.any)) wish.any = v.any.filter((a) => a && typeof a.name === "string").map((a) => ({ name: a.name, level: Number(a.level) || 0, ...(a.stat_type ? { stat_type: a.stat_type } : {}) }));
  if (v.ignore === true) wish.ignore = true;
  if (Number.isFinite(Number(v.minCharLevel))) wish.minCharLevel = Number(v.minCharLevel);
  if (Number.isFinite(Number(v.maxHours))) wish.maxHours = Number(v.maxHours);
  if (typeof v.allowBuy === "boolean") wish.allowBuy = v.allowBuy;
  if (typeof v.note === "string") wish.note = v.note;
  return wish;
}

export function cleanPlan(raw: unknown, id: string): GearPlan | null {
  const p = raw as Partial<GearPlan> | null;
  if (!p || typeof p.name !== "string" || !p.name.trim() || !CLASS_KEYS.includes(p.classKey as never)) return null;
  const gear: GearPlan["gear"] = {};
  for (const slot of SLOT_KEYS) { const wish = cleanWish(p.gear?.[slot]); if (wish) gear[slot] = wish; }
  return { id, name: p.name.trim(), source: "user", classKey: p.classKey!, level: Number(p.level) || 1, gear };
}

/** Gelesene Datei -> gueltige Einstellungen (kaputte Eintraege fallen weg, nichts wirft). */
export function normalizeSettings(raw: unknown): GearSettings {
  const base = defaultSettings();
  const r = raw as Partial<GearSettings> | null;
  if (!r || typeof r !== "object") return base;
  const ids = new Set<string>();
  for (const entry of Array.isArray(r.plans) ? r.plans : []) {
    const id = typeof entry?.id === "string" && entry.id && !entry.id.startsWith("preset:") && !ids.has(entry.id) ? entry.id : nextId(ids);
    const plan = cleanPlan(entry, id);
    if (plan) { base.plans.push(plan); ids.add(id); }
  }
  const known = new Set([...base.plans.map((p) => p.id), ...PRESETS.map((p) => p.id)]);
  for (const entry of Array.isArray(r.assignments) ? r.assignments : []) {
    if (typeof entry?.character !== "string" || !known.has(entry.planId)) continue;
    const overrides: Assignment["overrides"] = {};
    for (const slot of SLOT_KEYS) {
      const o = entry.overrides?.[slot];
      if (o === null) overrides[slot] = null; else { const wish = cleanWish(o); if (wish) overrides[slot] = wish; }
    }
    base.assignments.push({ character: entry.character, planId: entry.planId, ...(Object.keys(overrides).length ? { overrides } : {}) });
  }
  const f = r.farm as Partial<FarmSettings> | undefined;
  if (f && typeof f === "object") {
    for (const key of ["enabled", "dryRun", "allowRisky", "allowBuy", "autoEquip", "autoMerchant"] as const) if (typeof f[key] === "boolean") base.farm[key] = f[key]!;
    if (Number.isFinite(Number(f.maxHoursPerItem)) && Number(f.maxHoursPerItem) > 0) base.farm.maxHoursPerItem = Number(f.maxHoursPerItem);
    if (typeof f.pin === "string") { const pin = f.pin.trim(); if (pin) base.farm.pin = pin; else delete base.farm.pin; }
    if (Array.isArray(f.characters)) base.farm.characters = f.characters.filter((c): c is string => typeof c === "string");
    const inRange = (v: unknown, lo: number, hi: number) => Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi;
    if (inRange(f.safeHours, 0.5, 1000)) base.farm.safeHours = Number(f.safeHours);
    if (inRange(f.cheapHours, 0, 1000)) base.farm.cheapHours = Number(f.cheapHours);
    if (base.farm.cheapHours >= base.farm.safeHours) base.farm.cheapHours = Math.max(0, Math.min(DEFAULT_FARM.cheapHours, base.farm.safeHours / 2));
    if (inRange(f.buyBudgetPct, 0, 50)) base.farm.buyBudgetPct = Number(f.buyBudgetPct);
    if (inRange(f.buyPriceFactor, 1, 5)) base.farm.buyPriceFactor = Number(f.buyPriceFactor);
    if (f.spotMode === "auto" || f.spotMode === "aoe" || f.spotMode === "single") base.farm.spotMode = f.spotMode;
    if (f.riskOverrides && typeof f.riskOverrides === "object" && !Array.isArray(f.riskOverrides)) {
      for (const [name, cls] of Object.entries(f.riskOverrides)) if (name && (cls === "safe" || cls === "normal" || cls === "cheap")) base.farm.riskOverrides[name] = cls;
    }
  }
  return base;
}

let counter = 0;
export function nextId(taken: Set<string>): string {
  let id: string;
  do { id = "user-" + Date.now().toString(36) + "-" + (counter++).toString(36); } while (taken.has(id));
  return id;
}

export interface Context { items: GameItems }
export type Action =
  | { action: "savePlan"; plan: unknown }
  | { action: "deletePlan"; id: string }
  | { action: "duplicate"; id: string; name?: string }
  | { action: "assign"; character: string; planId: string | null; overrides?: Assignment["overrides"] }
  | { action: "import"; json: unknown }
  | { action: "export"; ids?: string[]; extras?: boolean }
  | { action: "farm"; patch: Partial<FarmSettings> };

export interface Outcome { settings: GearSettings; changed: boolean; result?: unknown; error?: string }

const allPlans = (s: GearSettings) => [...PRESETS, ...s.plans];
const taken = (s: GearSettings) => new Set(s.plans.map((p) => p.id));

export function apply(settings: GearSettings, input: Action, _ctx?: Context): Outcome {
  const s: GearSettings = JSON.parse(JSON.stringify(settings));
  switch (input.action) {
    case "savePlan": {
      const incoming = input.plan as Partial<GearPlan> | null;
      const id = incoming?.id;
      if (typeof id === "string" && id.startsWith("preset:")) return { settings, changed: false, error: "Vorlagen sind schreibgeschuetzt, bitte zuerst duplizieren" };
      const existing = s.plans.findIndex((p) => p.id === id);
      const plan = cleanPlan(incoming, existing >= 0 ? id! : nextId(taken(s)));
      if (!plan) return { settings, changed: false, error: "Plan ungueltig (Name und Klasse noetig)" };
      if (existing >= 0) s.plans[existing] = plan; else s.plans.push(plan);
      return { settings: s, changed: true, result: { id: plan.id } };
    }
    case "deletePlan": {
      if (input.id.startsWith("preset:")) return { settings, changed: false, error: "Vorlagen lassen sich nicht loeschen" };
      if (!s.plans.some((p) => p.id === input.id)) return { settings, changed: false, error: "Plan nicht gefunden" };
      s.plans = s.plans.filter((p) => p.id !== input.id);
      s.assignments = s.assignments.filter((a) => a.planId !== input.id);
      return { settings: s, changed: true };
    }
    case "duplicate": {
      const source = allPlans(s).find((p) => p.id === input.id);
      if (!source) return { settings, changed: false, error: "Plan nicht gefunden" };
      const copy = cleanPlan({ ...JSON.parse(JSON.stringify(source)), name: input.name?.trim() || source.name + " (Kopie)" }, nextId(taken(s)))!;
      s.plans.push(copy);
      return { settings: s, changed: true, result: { id: copy.id } };
    }
    case "assign": {
      s.assignments = s.assignments.filter((a) => a.character !== input.character);
      if (input.planId === null) return { settings: s, changed: true };
      if (!allPlans(s).some((p) => p.id === input.planId)) return { settings, changed: false, error: "Plan nicht gefunden" };
      const overrides: Assignment["overrides"] = {};
      for (const slot of SLOT_KEYS) {
        const o = input.overrides?.[slot as SlotKey];
        if (o === null) overrides[slot] = null; else { const wish = cleanWish(o); if (wish) overrides[slot] = wish; }
      }
      s.assignments.push({ character: input.character, planId: input.planId, ...(Object.keys(overrides).length ? { overrides } : {}) });
      return { settings: s, changed: true };
    }
    case "import": {
      let json = input.json;
      if (typeof json === "string") { try { json = JSON.parse(json); } catch { return { settings, changed: false, error: "Kein gueltiges JSON" }; } }
      const { plans, warnings } = importExplorer(json, allPlans(s));
      for (const plan of plans) { plan.id = nextId(taken(s)); s.plans.push(plan); }
      return { settings: s, changed: plans.length > 0, result: { imported: plans.map((p) => ({ id: p.id, name: p.name })), warnings } };
    }
    case "export": {
      const wanted = input.ids?.length ? allPlans(s).filter((p) => input.ids!.includes(p.id)) : s.plans;
      return { settings, changed: false, result: exportExplorer(wanted, { extras: input.extras === true }) };
    }
    case "farm": {
      const merged = normalizeSettings({ ...s, farm: { ...s.farm, ...input.patch } });
      return { settings: { ...s, farm: merged.farm }, changed: true };
    }
    default:
      return { settings, changed: false, error: "Unbekannte Aktion" };
  }
}

/** Fuer die Anzeige: alle Plaene (Vorlagen + eigene) mit Pruefmeldungen. */
export function describe(settings: GearSettings, ctx: Context) {
  return {
    presets: PRESETS.map((plan) => ({ plan, issues: validatePlan(plan, ctx.items) })),
    plans: settings.plans.map((plan) => ({ plan, issues: validatePlan(plan, ctx.items) })),
    assignments: settings.assignments,
    farm: settings.farm,
  };
}
