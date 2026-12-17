// Upgrade-/Compound-Pfadsuche: guenstigster Weg von +0 auf die Zielstufe (Rolle, Offering, Priming, Failstack, Primestack, Gluecksslot je Stufe).
// Nachbau der Rechenlogik von Kora Dereva (Upgrade-Rechner, https://pastebin.com/jBMKeLfd, Anzeige im AL Data Explorer unter /upgrade);
// Formeln und Grundtabellen (G.upgrades/G.compounds) stammen von dort bzw. aus den Spieldaten. Nachgepruefte Stichprobe: Sucker Punch
// +0 -> +1 per Compound mit Primling ergibt 93,35 % wie die Server-Vorschau. Reine Funktionen, keine Abhaengigkeiten.

export const UPGRADE_BASE: Record<number, Record<number, number>> = {
  0: { 1: 0.9999999, 2: 0.98, 3: 0.95, 4: 0.7, 5: 0.6, 6: 0.4, 7: 0.25, 8: 0.15, 9: 0.07, 10: 0.024, 11: 0.14, 12: 0.11 },
  1: { 1: 0.99998, 2: 0.97, 3: 0.94, 4: 0.68, 5: 0.58, 6: 0.38, 7: 0.24, 8: 0.14, 9: 0.066, 10: 0.018, 11: 0.13, 12: 0.10 },
  2: { 1: 0.97, 2: 0.94, 3: 0.92, 4: 0.64, 5: 0.52, 6: 0.32, 7: 0.232, 8: 0.13, 9: 0.062, 10: 0.015, 11: 0.12, 12: 0.09 },
};
export const COMPOUND_BASE: Record<number, Record<number, number>> = {
  0: { 1: 0.99, 2: 0.75, 3: 0.40, 4: 0.25, 5: 0.20, 6: 0.10, 7: 0.08, 8: 0.05, 9: 0.05, 10: 0.05 },
  1: { 1: 0.90, 2: 0.70, 3: 0.40, 4: 0.20, 5: 0.15, 6: 0.08, 7: 0.05, 8: 0.05, 9: 0.05, 10: 0.03 },
  2: { 1: 0.80, 2: 0.60, 3: 0.32, 4: 0.16, 5: 0.10, 6: 0.05, 7: 0.03, 8: 0.03, 9: 0.03, 10: 0.02 },
};
export const DEFAULT_GRADES = [9, 10, 11, 12];
export const HELMET_GRADES = [7, 9, 10, 12];
export const HELMET_BASE_COST = 3200;
export const MAX_FAILSTACK = 18;
export const MAX_PRIMESTACK = 30;
const STAT_SCROLL_QTY = [1, 10, 100, 1000, 9999, 9999, 9999];

/** Item-Qualitaet (0-4) einer Stufe aus den vier Grenzen `grades`. */
export function itemGrade(grades: number[] | undefined, level: number): number {
  const g = grades || DEFAULT_GRADES;
  if (level >= g[3]!) return 4;
  if (level >= g[2]!) return 3;
  if (level >= g[1]!) return 2;
  if (level >= g[0]!) return 1;
  return 0;
}
export const innateIgrade = (grades: number[] | undefined): number => itemGrade(grades, 0);
export const igraceOf = (igrade: number): number => (igrade === 0 ? 1 : igrade === 1 ? -1 : igrade === 2 ? -2 : 0);

export interface Costs {
  /** Preise in Gold: Primling (Priming), Rollen 0-4, Offerings 0-3 (Index 0 = keins = 0), Stat-Rolle je Stueck. */
  priming: number; scroll: number[]; offering: number[]; statScroll?: number;
  failstack?: { cost: number }[][]; primestack?: { cost: number }[];
}
export interface StepOptions { scroll_grade: number; offering_grade: number; priming: number; failstack: number; primestack: number }
export interface Chance { chance: number; item_grace: number; chance_cap: number }

function adjustForLuckySlot(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let transformed: number;
  if (p < 0.0001) transformed = p * 10000 * ((p + 0.012) / 0.975);
  else if (p < 0.963) transformed = (p + 0.012) / 0.975;
  else transformed = 1;
  return 0.4 * p + 0.6 * transformed;
}

/** Chance eines Upgrade-Klicks von level_to-1 auf level_to. */
export function upgradeChance(s: { level_to: number; base_chance: number; item_grade: number }, itemGraceIn: number,
  o: { scroll_grade: number; offering_grade: number; priming: number; failstack: number; primestack: number }, f: { luckySlot: boolean; serverUgrace: boolean }): Chance {
  const { level_to, base_chance, item_grade } = s;
  let item_grace = itemGraceIn + o.priming * 0.5;
  const itemGraceCap = level_to + 1;
  const rawUgrace = Math.min(3, o.failstack / 4.5);
  const rawServer = f.serverUgrace ? Math.min(6, o.failstack / 3.0) : 0;
  const rawOgrace = (o.primestack * 0.6) / 3.2;
  let chance = base_chance;
  let grace = Math.max(0, Math.min(itemGraceCap, item_grace + rawUgrace) + rawServer + rawOgrace);
  grace = (chance * grace) / level_to + grace / 1000.0;
  if (o.scroll_grade > item_grade && level_to <= 10) { chance = chance * 1.2 + 0.01; item_grace += 0.4; }
  if (o.offering_grade) {
    if (o.offering_grade > item_grade + 1) { chance = chance * 1.7 + grace * 4; item_grace += 3; }
    else if (o.offering_grade > item_grade) { chance = chance * 1.5 + grace * 1.2; item_grace += 1; }
    else if (o.offering_grade === item_grade) { chance = chance * 1.4 + grace; item_grace += 0.4; }
    else if (o.offering_grade === item_grade - 1) { chance = chance * 1.15 + grace / 3.2; item_grace += 0.2; }
    else { chance = chance * 1.08 + grace / 4; item_grace += 0.1; }
  } else {
    grace = Math.max(0, grace / 4.8 - 0.4 / ((level_to - 0.999) * (level_to - 0.999)));
    chance += grace;
  }
  let cap = (o.scroll_grade > item_grade && level_to <= 10) || o.offering_grade > item_grade
    ? Math.min(base_chance + 0.36, base_chance * 3) : Math.min(base_chance + 0.24, base_chance * 2);
  cap = Math.min(cap, 1);
  chance = Math.min(chance, cap);
  if (f.luckySlot) { chance = adjustForLuckySlot(chance); cap = adjustForLuckySlot(cap); }
  return { chance, item_grace, chance_cap: cap };
}

/** Chance eines Compound-Klicks (drei gleiche Teile) von level_to-1 auf level_to. */
export function compoundChance(s: { level_to: number; base_chance: number; item_grade: number }, itemGraceIn: number,
  o: { scroll_grade: number; offering_grade: number; primestack: number }): Chance {
  const { level_to, base_chance, item_grade } = s;
  const level = level_to - 1;
  const ograce = o.primestack * 0.6;
  const graceSum = itemGraceIn * 3;
  let chance = base_chance, high: number | boolean = false;
  let item_grace = (o.offering_grade ? graceSum : itemGraceIn) / 6.4;
  if (o.scroll_grade > item_grade) { chance = chance * 1.1 + 0.001; item_grace += 0.4; high = o.scroll_grade - item_grade; }
  if (o.offering_grade) {
    const grace = 0.027 * (graceSum + 0.5 + ograce);
    if (o.offering_grade > item_grade + 1) { chance = chance * 1.64 + grace * 2; high = true; item_grace += 3; }
    else if (o.offering_grade > item_grade) { chance = chance * 1.48 + grace; high = true; item_grace += 1; }
    else if (o.offering_grade === item_grade) { chance = chance * 1.36 + Math.min(30 * 0.027, grace); item_grace += 0.5; }
    else if (o.offering_grade === item_grade - 1) { chance = chance * 1.15 + Math.min(25 * 0.019, grace) / Math.max(level - 2, 1); item_grace += 0.2; }
    else { chance = chance * 1.08 + Math.min(15 * 0.015, grace) / Math.max(level - 1, 1); item_grace += 0.1; }
  } else {
    const raw = 0.007 * (graceSum + ograce);
    chance = chance + Math.min(25 * 0.007, raw) / Math.max(level - 1, 1);
  }
  const hv = typeof high === "number" ? high : high ? 1 : 0;
  let cap = Math.min(base_chance * (3 + (hv ? hv * 0.6 : 0)), base_chance + 0.2 + (hv ? hv * 0.05 : 0));
  cap = Math.min(cap, 1);
  chance = Math.min(chance, cap);
  return { chance, item_grace, chance_cap: cap };
}

interface State { parent?: State; cost: number; item_grace: number; [k: string]: unknown }
function pruner() {
  const best = new Map<number, State>();
  return {
    getSet(grace: number, cost: number, make: () => State): State {
      const key = Math.round(grace * 10);
      const old = best.get(key);
      if (!old || cost < old.cost) { const v = make(); best.set(key, v); return v; }
      return old;
    },
    pareto(): State[] {
      const list = [...best.values()].sort((a, b) => b.item_grace - a.item_grace);
      let bestCost = Infinity; const frontier: State[] = [];
      for (const st of list) if (st.cost < bestCost) { frontier.push(st); bestCost = st.cost; }
      return frontier;
    },
  };
}

function primingSpend(units: number, grade: number, costs: Costs, canStat: boolean) {
  const single = costs.priming, scroll = costs.statScroll ?? Infinity;
  let statClicks = 0, normal = units, each = 0;
  if (canStat && units >= 2 && Number.isFinite(single) && Number.isFinite(scroll) && scroll >= 0) {
    const qty = STAT_SCROLL_QTY[grade] || 9999;
    if (single + qty * scroll <= single * 2) { each = qty; statClicks = Math.floor(units / 2); normal = units % 2; }
  }
  const cost = !units ? 0 : !Number.isFinite(single) ? Infinity : statClicks * (single + each * scroll) + normal * single;
  return { statClicks, normalPrimes: normal, statScrollEach: statClicks ? each : 0, cost };
}

export interface PlanStep {
  level_to: number; scroll_grade: number; offering_grade: number; priming: number; failstack: number; primestack: number;
  chance: number; cost: number; item_grace: number;
}
export interface PlanItem { grades: number[]; cost: number; stat?: boolean }
export interface PlanOpts { costs: Costs; luckySlot?: boolean; serverUgrace?: boolean; overrides?: Record<number, Partial<{ scroll_grade: number; offering_grade: number; failstack: number; primestack: number; priming: number }>> | null }

function unwind(last: State[]): State[] {
  const sorted = [...last].sort((a, b) => a.cost - b.cost);
  const out: State[] = [];
  let cur: State | undefined = sorted[0];
  while (cur) { const p: State | undefined = cur.parent; out.push(cur); cur = p; }
  return out.reverse();
}

/** Guenstigster Upgrade-Pfad von +0 bis targetLevel: ein Eintrag je Stufe (Index 0 = +0), Kosten kumuliert. */
export function upgradePlan(item: PlanItem, targetLevel: number, opts: PlanOpts): PlanStep[] {
  const { costs } = opts; const luckySlot = opts.luckySlot ?? true, serverUgrace = opts.serverUgrace ?? false;
  const igrade = innateIgrade(item.grades), igrace = igraceOf(igrade);
  const target = Math.min(targetLevel, item.grades[3]!);
  const cap = target + 1;
  const failstackTable = costs.failstack, primestackTable = costs.primestack ?? [{ cost: 0 }];
  let last: State[] = [{ item_grace: igrace, cost: item.cost }];
  for (let levelTo = 1; levelTo <= target; levelTo++) {
    const base = UPGRADE_BASE[igrade]![levelTo]!;
    const grade = itemGrade(item.grades, levelTo - 1);
    const stat = { level_to: levelTo, base_chance: base, item_grade: grade };
    const ov = opts.overrides?.[levelTo] ?? {};
    const p1 = pruner();
    for (const parent of last) {
      const minP = ov.priming ?? 0, maxP = ov.priming ?? Math.max(0, Math.ceil(2 * (cap - parent.item_grace) - 1e-9));
      for (let priming = minP; priming <= maxP; priming++) {
        const sp = primingSpend(priming, grade, costs, !!item.stat);
        const g = Math.min(cap, parent.item_grace + priming * 0.5), cost = parent.cost + sp.cost;
        p1.getSet(g, cost, () => ({ parent, priming, primingCost: sp.cost, cost, item_grace: g }));
      }
    }
    const primed = p1.pareto();
    const sMin = ov.scroll_grade ?? grade, sMax = ov.scroll_grade ?? 4;
    const oMin = ov.offering_grade ?? 0, oMax = ov.offering_grade ?? 3;
    const fMin = ov.failstack ?? 0, fMax = ov.failstack ?? (failstackTable ? MAX_FAILSTACK : 0);
    const pMin = ov.primestack ?? 0, pMax = ov.primestack ?? primestackTable.length - 1;
    const p2 = pruner();
    for (const pr of primed) {
      const parent = pr.parent as State, priming = pr.priming as number, primingCost = pr.primingCost as number;
      for (let sg = sMin; sg <= sMax; sg++) for (let og = oMin; og <= oMax; og++) for (let fs = fMin; fs <= fMax; fs++) for (let ps = pMin; ps <= pMax; ps++) {
        const o = { scroll_grade: sg, offering_grade: og, priming, failstack: fs, primestack: ps };
        const res = upgradeChance(stat, parent.item_grace, o, { luckySlot, serverUgrace });
        res.item_grace = Math.min(res.item_grace, cap);
        const base_cost = parent.cost + primingCost;
        const scrollCost = costs.scroll[sg]!, offCost = costs.offering[og]!;
        const fsCost = fs ? (failstackTable?.[levelTo]?.[fs]?.cost ?? Infinity) : 0;
        const psCost = ps ? (primestackTable[ps]?.cost ?? Infinity) : 0;
        let attempt: number, fixed: number;
        if (sg === 4) { attempt = scrollCost + offCost; fixed = base_cost + fsCost + psCost; }  // Ultimate-Rolle zerstoert das Teil nicht
        else { attempt = base_cost + scrollCost + offCost; fixed = fsCost + psCost; }
        const cost = fixed + attempt / res.chance;
        const bestState = p2.getSet(res.item_grace, cost, () => ({ parent, level_to: levelTo, ...o, chance: res.chance, cost, item_grace: res.item_grace }));
        const lower = fixed + attempt / res.chance_cap;
        if (lower >= bestState.cost) break;
        if (res.chance >= res.chance_cap) break;
      }
    }
    last = p2.pareto();
  }
  const chain = unwind(last);
  return chain.map((s, i) => ({ level_to: i, scroll_grade: Number(s.scroll_grade ?? 0), offering_grade: Number(s.offering_grade ?? 0), priming: Number(s.priming ?? 0), failstack: Number(s.failstack ?? 0), primestack: Number(s.primestack ?? 0), chance: Number(s.chance ?? 1), cost: s.cost, item_grace: s.item_grace }));
}

/** Guenstigster Compound-Pfad; je Klick werden drei gleiche Teile der Vorstufe verbraucht. */
export function compoundPlan(item: PlanItem & { igrade?: number }, targetLevel: number, opts: { costs: Costs; overrides?: PlanOpts["overrides"] }): PlanStep[] {
  const { costs } = opts;
  const innate = item.igrade ?? innateIgrade(item.grades);
  const target = Math.min(targetLevel, Math.min(item.grades[3]!, 10));
  const primestackTable = costs.primestack ?? [{ cost: 0 }];
  let last: State[] = [{ item_grace: 0, cost: item.cost }];
  for (let levelTo = 1; levelTo <= target; levelTo++) {
    const level = levelTo - 1;
    const row = level >= 3 ? itemGrade(item.grades, level - 2) : innate;
    const base = (COMPOUND_BASE[row] || COMPOUND_BASE[2]!)[levelTo]!;
    const grade = itemGrade(item.grades, level);
    const stat = { level_to: levelTo, base_chance: base, item_grade: grade };
    const ov = opts.overrides?.[levelTo] ?? {};
    const sMin = ov.scroll_grade ?? grade, sMax = ov.scroll_grade ?? 3, oMin = ov.offering_grade ?? 0, oMax = ov.offering_grade ?? 3;
    const pMin = ov.primestack ?? 0, pMax = ov.primestack ?? primestackTable.length - 1;
    const p2 = pruner();
    for (const parent of last) for (let sg = sMin; sg <= sMax; sg++) for (let og = oMin; og <= oMax; og++) for (let ps = pMin; ps <= pMax; ps++) {
      const o = { scroll_grade: sg, offering_grade: og, primestack: ps };
      const res = compoundChance(stat, parent.item_grace, o);
      const psCost = ps ? (primestackTable[ps]?.cost ?? Infinity) : 0;
      const attempt = 3 * parent.cost + costs.scroll[sg]! + costs.offering[og]!;
      const cost = psCost + attempt / res.chance;
      const bestState = p2.getSet(res.item_grace, cost, () => ({ parent, level_to: levelTo, ...o, priming: 0, failstack: 0, chance: res.chance, cost, item_grace: res.item_grace }));
      if (psCost + attempt / res.chance_cap >= bestState.cost) break;
      if (res.chance >= res.chance_cap) break;
    }
    last = p2.pareto();
  }
  return unwind(last).map((s, i) => ({ level_to: i, scroll_grade: Number(s.scroll_grade ?? 0), offering_grade: Number(s.offering_grade ?? 0), priming: 0, failstack: 0, primestack: Number(s.primestack ?? 0), chance: Number(s.chance ?? 1), cost: s.cost, item_grace: s.item_grace }));
}
