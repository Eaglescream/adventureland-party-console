// Erwartete Kosten fuer Stufen (Upgrade / Compound), gerechnet aus den Spieltabellen G.upgrades und G.compounds.
// Ein Versuch gelingt mit der Wahrscheinlichkeit p; beim Scheitern gehen Teil(e) und Schriftrolle verloren.
// Kosten sind in Stunden angegeben (Gold wird ueber Gold/h umgerechnet), dazu die erwartete Zahl Grundteile.

export interface LevelTables {
  upgrades: Record<string, Record<string, number>>;
  compounds: Record<string, Record<string, number>>;
  /** Teilstufen, ab denen das Teil die naechste Qualitaet hat (G.items[x].grades). */
  grades: (item: string) => number[] | undefined;
  /** Kann das Teil upgraded oder compounded werden? */
  kind: (item: string) => "upgrade" | "compound" | null;
  /** Preis einer Schriftrolle der Qualitaet grade in Gold. */
  scrollGold: (kind: "upgrade" | "compound", grade: number) => number | null;
}
export interface LevelCost { hours: number; copies: number; steps: { from: number; chance: number; grade: number; scrollGold: number }[]; feasible: boolean; kind: "upgrade" | "compound" | null }

/** Qualitaet des Teils auf Stufe level: Anzahl der Schwellen, die erreicht sind. */
export function gradeAt(thresholds: number[] | undefined, level: number): number {
  return (thresholds || []).filter((t) => level >= t).length;
}

/**
 * Kosten, um von `from` auf `to` zu kommen.
 * baseHours: Stunden fuer ein Grundteil (+0) der guenstigsten Quelle.
 * owned: ein vorhandenes Teil auf Stufe `from` (kostenlos in der Hand) statt von +0 zu beginnen.
 */
export function levelCost(tables: LevelTables, item: string, from: number, to: number, baseHours: number, goldPerHour: number, owned = false): LevelCost {
  const kind = tables.kind(item);
  const none: LevelCost = { hours: Infinity, copies: Infinity, steps: [], feasible: false, kind };
  if (to <= 0) return { hours: owned ? 0 : baseHours, copies: owned ? 0 : 1, steps: [], feasible: true, kind };
  if (owned && from >= to) return { hours: 0, copies: 0, steps: [], feasible: true, kind };
  if (!kind) return none;
  const m = kind === "compound" ? 3 : 1;
  const table = kind === "compound" ? tables.compounds : tables.upgrades;
  const grades = tables.grades(item);
  const steps: LevelCost["steps"] = [];
  // C/Cn: frisches Teil auf Stufe l; F/Fn: Teil mit Vorsprung (vorhanden auf Stufe from).
  const C: number[] = [baseHours], Cn: number[] = [1];
  for (let l = 0; l < to; l++) {
    const grade = gradeAt(grades, l);
    const chance = table[String(grade)]?.[String(l + 1)];
    const gold = tables.scrollGold(kind, grade);
    if (!chance || chance <= 0 || gold == null) return { ...none, steps };
    const s = gold / goldPerHour;
    C[l + 1] = (m * C[l]! + s) / chance;
    Cn[l + 1] = (m * Cn[l]!) / chance;
    steps.push({ from: l, chance, grade, scrollGold: gold });
  }
  if (!owned) return { hours: C[to]!, copies: Cn[to]!, steps, feasible: true, kind };
  let F = 0, Fn = 0;
  for (let l = from; l < to; l++) {
    const st = steps[l]!;
    const s = st.scrollGold / goldPerHour;
    const first = F + (m - 1) * C[l]! + s, firstN = Fn + (m - 1) * Cn[l]!;
    const next = m * C[l]! + s, nextN = m * Cn[l]!;
    F = first + ((1 - st.chance) * next) / st.chance;
    Fn = firstN + ((1 - st.chance) * nextN) / st.chance;
  }
  return { hours: F, copies: Fn, steps: steps.slice(from), feasible: true, kind };
}
