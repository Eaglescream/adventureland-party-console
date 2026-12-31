// Import/Export im Format des AL Data Explorers (localStorage), damit Plaene in beide Richtungen wandern.
// Format: { "<Name>": { gear: { <slot>: { name, level, stat_type? } }, classKey, level } }
// Zusatzfelder (Alternativen, ignore, ...) liegen beim Export unter "x" je Slot und stoeren den Explorer nicht.
import { CLASS_KEYS, SLOT_KEYS, type ClassKey, type GearPlan, type SlotKey, type SlotWish } from "./types.ts";

export interface ImportResult { plans: GearPlan[]; warnings: string[] }

const norm = (name: string) => name.trim().toLowerCase().replace(/[\s_]+/g, " ");

function readSlot(value: unknown): SlotWish | null {
  const v = value as { name?: unknown; level?: unknown; stat_type?: unknown; x?: Record<string, unknown> } | null;
  if (!v || typeof v.name !== "string" || !v.name) return null;
  const wish: SlotWish = { name: v.name, level: Number.isFinite(Number(v.level)) ? Number(v.level) : 0 };
  if (typeof v.stat_type === "string" && v.stat_type) wish.stat_type = v.stat_type;
  const x = v.x;
  if (x && typeof x === "object") {
    if (Array.isArray(x.any)) wish.any = (x.any as unknown[]).map(readSlot).filter((a): a is SlotWish => !!a).map(({ name, level, stat_type }) => ({ name, level, ...(stat_type ? { stat_type } : {}) }));
    if (x.ignore === true) wish.ignore = true;
    if (Number.isFinite(Number(x.minCharLevel))) wish.minCharLevel = Number(x.minCharLevel);
    if (Number.isFinite(Number(x.maxHours))) wish.maxHours = Number(x.maxHours);
    if (typeof x.allowBuy === "boolean") wish.allowBuy = x.allowBuy;
    if (typeof x.note === "string") wish.note = x.note;
  }
  return wish;
}

export function importExplorer(input: unknown, existing: Pick<GearPlan, "name" | "classKey" | "gear">[] = []): ImportResult {
  const warnings: string[] = [];
  const plans: GearPlan[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { plans, warnings: ["Erwartet ein Objekt { Name: { gear, classKey } }"] };
  const seen = new Map<string, string>(); // vergebene Namen (normalisiert) -> Inhalt
  const original = new Map<string, string>(); // Name wie importiert (normalisiert) -> Inhalt, fuer Duplikate
  const signatureOf = (classKey: string, gear: unknown) => JSON.stringify([classKey, gear]);
  const known = new Map(existing.map((p) => [norm(p.name), signatureOf(p.classKey, p.gear)] as const));
  const taken = new Set(known.keys());
  for (const [name, raw] of Object.entries(input as Record<string, unknown>)) {
    const entry = raw as { gear?: Record<string, unknown>; classKey?: unknown; level?: unknown } | null;
    if (!entry || typeof entry !== "object" || !entry.gear || typeof entry.gear !== "object") { warnings.push(`"${name}": kein gear-Objekt, uebersprungen`); continue; }
    const classKey = String(entry.classKey ?? "") as ClassKey;
    if (!CLASS_KEYS.includes(classKey)) { warnings.push(`"${name}": unbekannte Klasse "${String(entry.classKey)}", uebersprungen`); continue; }
    const gear: Partial<Record<SlotKey, SlotWish>> = {};
    for (const [slot, value] of Object.entries(entry.gear)) {
      if (!SLOT_KEYS.includes(slot as SlotKey)) { warnings.push(`"${name}": Slot "${slot}" unbekannt, ignoriert`); continue; }
      const wish = readSlot(value);
      if (wish) gear[slot as SlotKey] = wish; else warnings.push(`"${name}": Slot "${slot}" ohne Item, ignoriert`);
    }
    const key = norm(name), signature = signatureOf(classKey, gear);
    if (original.get(key) === signature) { warnings.push(`"${name}": identisches Duplikat, uebersprungen`); continue; }
    if (known.get(key) === signature) { warnings.push(`"${name}": gibt es schon (gleicher Inhalt), uebersprungen`); original.set(key, signature); continue; }
    original.set(key, signature);
    let finalName = name.trim(), n = 2;
    while (taken.has(norm(finalName)) || seen.has(norm(finalName))) finalName = `${name.trim()} (${n++})`;
    if (finalName !== name.trim()) warnings.push(`"${name}": Name vergeben, importiert als "${finalName}"`);
    seen.set(norm(finalName), signature);
    plans.push({ id: "", name: finalName, source: "user", classKey, level: Number(entry.level) || 1, gear });
  }
  return { plans, warnings };
}

export interface ExportOptions { extras?: boolean }

export function exportExplorer(plans: GearPlan[], options: ExportOptions = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const plan of plans) {
    const gear: Record<string, unknown> = {};
    for (const slot of SLOT_KEYS) {
      const wish = plan.gear[slot];
      if (!wish) continue;
      const slotOut: Record<string, unknown> = { name: wish.name, level: wish.level };
      if (wish.stat_type) slotOut.stat_type = wish.stat_type;
      if (options.extras) {
        const x: Record<string, unknown> = {};
        for (const key of ["any", "ignore", "minCharLevel", "maxHours", "allowBuy", "note"] as const) if (wish[key] !== undefined) x[key] = wish[key];
        if (Object.keys(x).length) slotOut.x = x;
      }
      gear[slot] = slotOut;
    }
    out[plan.name.replace(/ /g, "_")] = { gear, classKey: plan.classKey, level: plan.level };
  }
  return out;
}
