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

export function chooseFarmTarget(shopping: ShoppingEntry[], opts: { maxAttack?: number; maxHoursPerItem: number; allowSlow?: boolean; exclude?: string[]; maxTargetHours?: number; pin?: string; maxCraftRouteHours?: number }): FarmDecision {
  const byMonster = new Map<string, FarmChoice>();
  const skipped: string[] = [];
  // Zwei Klassen: sofort lohnende Ziele und solche ueber der Zeitgrenze. Letztere werden erst genommen, wenn kein schnelles Ziel da ist:
  // ist ein Teil gar nicht anders zu beschaffen, wird es trotzdem gefarmt.
  const slow: FarmChoice[] = [];
  for (const entry of shopping) {
    if (entry.status !== "farm" && entry.status !== "slow") { skipped.push(`${entry.item}: ${entry.status === "manual" ? "keine automatische Quelle" : entry.status}`); continue; }
    // Zutaten einer Craft-Route, deren Gesamtdauer unsinnig lang ist (z. B. ein Teil, das hunderte Stunden Material braucht), sind kein Farmziel.
    if (entry.route.kind === "craft" && entry.hours > (opts.maxCraftRouteHours ?? Infinity)) { skipped.push(`${entry.item}: Craft-Route braucht ${Math.round(entry.hours).toLocaleString("de-DE")} h`); continue; }
    const usable = true;
    const targets: FarmTarget[] = entry.route.targets || [];
    if (!targets.length) { skipped.push(`${entry.item}: ${entry.route.kind === "market" ? "kauft der Haendler" : entry.route.kind === "npc" ? "Laden" : "kein Monster noetig"}`); continue; }
    for (const t of targets) {
      // Unsinnig lange Wege (tausende Grundteile fuer eine Stufe) sind kein Farmziel, auch wenn der Markt sie rechnerisch erlaubt.
      if (t.hours > (opts.maxTargetHours ?? Infinity)) { skipped.push(`${entry.item}: ${t.monsterId} braucht ${Math.round(t.hours).toLocaleString("de-DE")} h`); continue; }
      if (opts.exclude?.includes(t.monsterId)) { skipped.push(`${entry.item}: ${t.monsterId} gesperrt (nicht erreichbar)`); continue; }
      if (opts.maxAttack != null && t.attack > opts.maxAttack) { skipped.push(`${entry.item}: ${t.monsterId} zu gefaehrlich (Angriff ${t.attack})`); continue; }
      const key = `${t.monsterId}@${t.mapId || ""}`;
      const target = entry.status === "slow" ? null : byMonster;
      const bucket = target || slow;
      const row = (target ? target.get(key) : undefined) || { monsterId: t.monsterId, mapId: t.mapId, items: [], attack: t.attack, hp: t.hp, hours: 0, reason: "" };
      row.items.push({ item: t.item, qty: t.qty, hours: t.hours });
      row.hours += t.hours;
      if (target) target.set(key, row); else if (!slow.some((x) => x.monsterId === row.monsterId && x.mapId === row.mapId)) slow.push(row);
      else { const found = slow.find((x) => x.monsterId === row.monsterId && x.mapId === row.mapId)!; if (found !== row) { found.items = row.items; found.hours = row.hours; } }
    }
  }
  // Reihenfolge nach Aufwand: das Ziel mit den wenigsten Stunden zuerst (schwaechere Monster sterben schneller und sind darin schon eingerechnet).
  const quick = [...byMonster.values()].sort((a, b) => a.hours - b.hours || a.attack - b.attack || a.hp - b.hp);
  slow.sort((a, b) => a.attack - b.attack || a.hours - b.hours);
  let candidates = [...quick, ...slow];
  // Festes Ziel des Nutzers: zuerst, solange es ein Plan-Teil liefert (die Gefahrengrenze gilt weiterhin).
  const pinned = opts.pin ? candidates.find((c) => c.monsterId === opts.pin) : undefined;
  if (pinned) candidates = [pinned, ...candidates.filter((c) => c !== pinned)];
  candidates.forEach((c, i) => {
    c.reason = i === 0 && pinned
      ? `festes Ziel ${c.monsterId} (vom Nutzer gewaehlt) fuer ${c.items.map((x) => `${x.qty}x ${x.item}`).join(", ")}`
      : i === 0
      ? `kuerzeste Dauer (${Math.round(c.hours)} h, Angriff ${c.attack}, HP ${Math.round(c.hp / 1000)}k) fuer (Angriff ${c.attack}, HP ${Math.round(c.hp / 1000)}k) fuer ${c.items.map((x) => `${x.qty}x ${x.item}`).join(", ")}`
      : `danach: Angriff ${c.attack}`;
  });
  return { choice: candidates[0] ?? null, candidates, skipped };
}
