// Prueft Plaene gegen die Spieldaten. Fehler blockieren nichts: sie werden je Slot angezeigt.
import { CLASS_KEYS, SLOT_KEYS, type GearPlan, type Issue, type ItemWish, type SlotKey } from "./types.ts";

export interface GameItem { name?: string; type?: string; class?: string[]; upgrade?: unknown; compound?: unknown }
export type GameItems = Record<string, GameItem | undefined>;

/** Welche Item-Typen ein Slot aufnimmt (G.items[x].type). */
export const SLOT_TYPES: Record<SlotKey, readonly string[]> = {
  helmet: ["helmet"], chest: ["chest"], pants: ["pants"], shoes: ["shoes"], gloves: ["gloves"],
  ring1: ["ring"], ring2: ["ring"], belt: ["belt"], earring1: ["earring"], earring2: ["earring"],
  amulet: ["amulet"], cape: ["cape"], orb: ["orb"], mainhand: ["weapon"],
  // Zweihaender-Klassen ohne Offhand-Item, Kaempfer mit zweiter Waffe, Buecher, Koecher, Schilde.
  offhand: ["shield", "source", "quiver", "misc_offhand", "weapon"],
};
const MAX_LEVEL = 12;

function checkItem(wish: ItemWish, slot: SlotKey, classKey: string, items: GameItems, label: string, out: Issue[]): void {
  const def = items[wish.name];
  if (!def) { out.push({ slot, severity: "error", message: `${label}: unbekanntes Item "${wish.name}"` }); return; }
  if (def.type && !SLOT_TYPES[slot].includes(def.type))
    out.push({ slot, severity: "error", message: `${label}: ${wish.name} (Typ ${def.type}) passt nicht in ${slot}` });
  if (!Number.isInteger(wish.level) || wish.level < 0 || wish.level > MAX_LEVEL)
    out.push({ slot, severity: "error", message: `${label}: Level ${wish.level} ausserhalb 0-${MAX_LEVEL}` });
  else if (wish.level > 0 && !def.upgrade && !def.compound)
    out.push({ slot, severity: "warning", message: `${label}: ${wish.name} laesst sich nicht aufwerten, Level +${wish.level} ist nicht erreichbar` });
  if (Array.isArray(def.class) && def.class.length && !def.class.includes(classKey))
    out.push({ slot, severity: "warning", message: `${label}: ${wish.name} ist nicht fuer ${classKey} (nur ${def.class.join(", ")})` });
}

export function validatePlan(plan: GearPlan, items: GameItems): Issue[] {
  const out: Issue[] = [];
  if (!CLASS_KEYS.includes(plan.classKey)) out.push({ severity: "error", message: `Unbekannte Klasse "${plan.classKey}"` });
  const hint = plan.name.toLowerCase().split(/[\s_]+/)[0] ?? "";
  if (CLASS_KEYS.includes(hint as never) && hint !== plan.classKey)
    out.push({ severity: "warning", message: `Name nennt ${hint}, die Klasse ist aber ${plan.classKey}` });
  for (const slot of Object.keys(plan.gear) as SlotKey[]) {
    if (!SLOT_KEYS.includes(slot)) { out.push({ severity: "error", message: `Unbekannter Slot "${slot}"` }); continue; }
    const wish = plan.gear[slot]!;
    checkItem(wish, slot, plan.classKey, items, slot, out);
    for (const alt of wish.any || []) checkItem(alt, slot, plan.classKey, items, `${slot} (Alternative)`, out);
  }
  return out;
}
