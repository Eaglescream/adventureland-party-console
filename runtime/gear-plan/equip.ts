// Auto-Equip (Phase 6.1): aus den Bedarfszeilen wird eine Liste "anlegen" bzw. "holen". Rein, ohne Netz.
import type { NeedRow } from "./needs.ts";
import type { SlotKey } from "./types.ts";

export interface EquipAction {
  character: string; slot: SlotKey; item: string; level: number;
  /** equip: Teil liegt im Inventar des Charakters. fetch: liegt in Bank oder bei jemand anderem (nur Hinweis). */
  kind: "equip" | "fetch"; where: string;
}
export interface EquipPlanState { activeConvoy?: { epoch?: number } | null; characters?: Record<string, { rip?: boolean; moving?: boolean; activeEvent?: unknown; activeEventId?: unknown; dungeon?: { cave?: unknown } }> }

/** Die Zeile liefert ein Teil zum Anlegen: das geplante (have), ein besseres als das Getragene (upgrade) oder ein Uebergangsteil fuer einen leeren Slot. */
export function stockOf(row: NeedRow): NeedRow["stock"] {
  if (row.stock && (row.status === "have" || betterThanWorn(row))) return row.stock;
  return row.interim;
}

export function planEquips(rows: NeedRow[]): EquipAction[] {
  const out: EquipAction[] = [];
  // Ein Stueck darf nicht zwei Slots fuellen (z. B. ring1 und ring2).
  const used = new Map<string, number>();
  for (const row of rows) {
    const stock = stockOf(row);
    if (!stock) continue;
    const key = `${stock.where}|${stock.name}|${stock.level}`;
    const taken = used.get(key) || 0;
    if (taken >= stock.count) continue;
    used.set(key, taken + 1);
    out.push({ character: row.character, slot: row.slot, item: stock.name, level: stock.level, kind: stock.where === row.character ? "equip" : "fetch", where: stock.where });
  }
  return out;
}

/**
 * Nur anlegen, wenn der Charakter nicht in Event, Cave oder tot ist UND die Gruppe nicht gerade reist: ein equip-Befehl ersetzt die
 * Reise des Charakters und bricht den ganzen Konvoi ab ("travel replaced by equip").
 */
export function safeToEquip(state: EquipPlanState, character: string, now = Date.now()): boolean {
  const c = state.characters?.[character];
  if (!c) return false;
  const convoy = state.activeConvoy;
  if (convoy && !(convoy.epoch && now - convoy.epoch > 20 * 60_000)) return false;
  return !(c.rip || c.activeEvent || c.activeEventId || c.dungeon?.cave);
}

/** Erst die hoechste vorhandene Stufe anlegen: ein Stueck, das hoeher ist als das Getragene, wird getauscht, auch wenn es das Ziel noch nicht erreicht. */
export function betterThanWorn(row: NeedRow): boolean {
  if (row.status !== "upgrade" || !row.stock) return false;
  const worn = row.worn;
  // Ein leerer Slot wird immer gefuellt.
  if (!worn) return true;
  // Compounds: ein hoeher gestuftes Stueck desselben Teils wird ebenfalls angelegt; das abgelegte Stueck geht danach als Zutat zurueck zum Haendler.
  if (row.steps?.kind === "compound") return worn.name === row.stock.name && row.stock.level > worn.level;
  // Anderes Teil: nach echtem Kampfwert (swapGain aus den Spielformeln), eine niedrigere Stufe genuegt, wenn sie mehr bringt.
  // Ohne Wert gilt der Stufenvergleich (ein +0-Teil ersetzt kein getragenes +6). Gleiches Teil nur bei hoeherer Stufe.
  if (worn.name !== row.stock.name) return typeof row.swapGain === "number" ? row.swapGain > 0 : row.stock.level >= worn.level;
  return row.stock.level > worn.level;
}
