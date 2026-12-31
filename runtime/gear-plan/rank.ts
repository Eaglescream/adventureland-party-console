// Rangfolge der Bedarfe nach Nutzen: Zuwachs an Kampfwert je Gold, je nach Rolle gewichtet.
// Reine Funktionen; der echte Stat-Zuwachs kommt von aussen (tools/eagle/gear-power.ts, Spielformeln).
import type { NeedRow } from "./needs.ts";

export interface Stats { attack?: number; frequency?: number; hp?: number; mp?: number; armor?: number; resistance?: number; int?: number }
export type Role = "dps" | "healer" | "tank";

export const ROLE_OF: Record<string, Role> = { rogue: "dps", ranger: "dps", mage: "dps", priest: "healer", warrior: "tank", paladin: "tank" };

/** Kampfwert einer Rolle. Gewichte sind Schaetzungen: Schaden/Heilung je Sekunde zaehlt voll, HP und Ruestung je nach Rolle. */
export function score(stats: Stats, ctype: string): number {
  const dps = (stats.attack || 0) * (stats.frequency || 0), hp = stats.hp || 0, armor = stats.armor || 0, mp = stats.mp || 0;
  switch (ROLE_OF[ctype] || "dps") {
    case "healer": return dps + hp / 25 + mp / 400;
    case "tank": return dps * 0.6 + hp / 10 + armor * 0.5;
    default: return dps + hp / 50;
  }
}

export interface Ranked { row: NeedRow; gain: number; cost: number | null; priority: number }

/** Sortiert Bedarfe nach Zuwachs je Gold (absteigend). Ohne berechenbaren Zuwachs oder Preis geht die Zeile ans Ende; die Reihenfolge bleibt dort stabil. */
export function rankRows(rows: NeedRow[], gainOf: (row: NeedRow) => number | null, costOf: (row: NeedRow) => number | null): Ranked[] {
  const ranked = rows.map((row, i) => {
    const gain = gainOf(row), cost = costOf(row);
    const priority = gain != null && gain > 0 && cost != null && cost > 0 ? gain / cost : cost === 0 && gain != null && gain > 0 ? Number.MAX_SAFE_INTEGER : -1;
    return { row, gain: gain ?? 0, cost, priority, i };
  });
  ranked.sort((a, b) => b.priority - a.priority || a.i - b.i);
  return ranked.map(({ i: _i, ...r }) => r);
}
