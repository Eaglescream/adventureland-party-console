// Gesperrte Monster fuer die Anzeige im Gearplaner: Tode beim Farmen (danger.ts) und die Sperrliste (gear-farm-black.json). Rein, ohne Netz.
import { isDangerous, recentDeaths, type DangerDb } from "./danger.ts";

export interface BlockedEntry {
  id: string; name: string;
  /** danger = jemand ist beim Farmen gestorben; blocked = Sperrliste (nicht erreichbar oder von Hand). */
  reason: "danger" | "blocked";
  detail: string;
  /** Ende der Sperre (ms), nur bei reason blocked. */
  until?: number;
}

export function blockedList(danger: DangerDb, black: Record<string, number>, names: Map<string, string>, now: number): BlockedEntry[] {
  const out: BlockedEntry[] = [];
  const seen = new Set<string>();
  for (const [id, rec] of Object.entries(danger)) {
    const dead = Object.entries(rec.chars).filter(([, c]) => c.deaths > 0);
    if (!dead.length || !isDangerous(rec, now)) continue;
    const total = dead.reduce((s, [, c]) => s + c.deaths, 0);
    out.push({ id, name: names.get(id) || id, reason: "danger", detail: `${rec.deathAt ? `${recentDeaths(rec, now)} deaths in the last hour, ${total} in total` : `${total} deaths`} (${dead.map(([n, c]) => `${n} ${c.deaths}`).join(", ")})` });
    seen.add(id);
  }
  for (const [id, until] of Object.entries(black)) {
    if (!(until > now) || seen.has(id)) continue;
    out.push({ id, name: names.get(id) || id, reason: "blocked", detail: "blocked (unreachable or blocked by hand)", until });
  }
  return out;
}

/** Entsperrt ein Monster: Todesverlauf und Sperrlisten-Eintrag verschwinden, die Messung faengt neu an. Gibt neue Kopien zurueck. */
export function unblockMonster(danger: DangerDb, black: Record<string, number>, id: string): { danger: DangerDb; black: Record<string, number> } {
  const d = { ...danger }; delete d[id];
  const b = { ...black }; delete b[id];
  return { danger: d, black: b };
}
