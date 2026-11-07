// Farm-Entscheidung: welches Monster soll als naechstes gejagt werden? Reine Funktion.
// Regel des Nutzers: die schwaechsten Monster zuerst. Schwach = wenig Angriff, dann wenig HP; erst bei Gleichstand zaehlt die Zeit.
import type { ShoppingEntry } from "./needs.ts";
import type { FarmTarget } from "./sources.ts";

export interface FarmChoice {
  monsterId: string; mapId?: string;
  items: { item: string; qty: number; hours: number }[];
  attack: number; hp: number; hours: number;
  reason: string;
}
export interface FarmDecision { choice: FarmChoice | null; candidates: FarmChoice[]; skipped: string[] }

export function chooseFarmTarget(shopping: ShoppingEntry[], opts: { maxAttack?: number; maxHoursPerItem: number; allowSlow?: boolean; exclude?: string[]; maxTargetHours?: number }): FarmDecision {
  const byMonster = new Map<string, FarmChoice>();
  const skipped: string[] = [];
  for (const entry of shopping) {
    const usable = entry.status === "farm" || (opts.allowSlow && entry.status === "slow");
    if (!usable) { skipped.push(`${entry.item}: ${entry.status === "manual" ? "keine automatische Quelle" : "zu langsam"}`); continue; }
    const targets: FarmTarget[] = entry.route.targets || [];
    if (!targets.length) { skipped.push(`${entry.item}: ${entry.route.kind === "market" ? "kauft der Haendler" : entry.route.kind === "npc" ? "Laden" : "kein Monster noetig"}`); continue; }
    for (const t of targets) {
      // Unsinnig lange Wege (tausende Grundteile fuer eine Stufe) sind kein Farmziel, auch wenn der Markt sie rechnerisch erlaubt.
      if (t.hours > (opts.maxTargetHours ?? 300)) { skipped.push(`${entry.item}: ${t.monsterId} braucht ${Math.round(t.hours).toLocaleString("de-DE")} h`); continue; }
      if (opts.exclude?.includes(t.monsterId)) { skipped.push(`${entry.item}: ${t.monsterId} gesperrt (nicht erreichbar)`); continue; }
      if (opts.maxAttack != null && t.attack > opts.maxAttack) { skipped.push(`${entry.item}: ${t.monsterId} zu gefaehrlich (Angriff ${t.attack})`); continue; }
      const key = `${t.monsterId}@${t.mapId || ""}`;
      const row = byMonster.get(key) || { monsterId: t.monsterId, mapId: t.mapId, items: [], attack: t.attack, hp: t.hp, hours: 0, reason: "" };
      row.items.push({ item: t.item, qty: t.qty, hours: t.hours });
      row.hours += t.hours;
      byMonster.set(key, row);
    }
  }
  const candidates = [...byMonster.values()].sort((a, b) => a.attack - b.attack || a.hp - b.hp || a.hours - b.hours);
  candidates.forEach((c, i) => {
    c.reason = i === 0
      ? `schwaechstes Ziel (Angriff ${c.attack}, HP ${Math.round(c.hp / 1000)}k) fuer ${c.items.map((x) => `${x.qty}x ${x.item}`).join(", ")}`
      : `danach: Angriff ${c.attack}`;
  });
  return { choice: candidates[0] ?? null, candidates, skipped };
}
