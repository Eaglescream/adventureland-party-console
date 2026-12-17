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
/** chance/chance_cap = Anzeige im Spiel (ohne Gluecksslot); evChance/evCap = Erwartungswert mit Gluecksslot (nur fuer Kosten). */
export interface Chance { chance: number; item_grace: number; chance_cap: number; evChance: number; evCap: number }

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
  // Der Gluecksslot veraendert die angezeigte Chance nicht, nur die erwarteten Versuche (etwa 60 % der Wuerfe sind verstaerkt).
  return { chance, item_grace, chance_cap: cap, evChance: f.luckySlot ? adjustForLuckySlot(chance) : chance, evCap: f.luckySlot ? adjustForLuckySlot(cap) : cap };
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
  return { chance, item_grace, chance_cap: cap, evChance: chance, evCap: cap };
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
  /** Chance wie im Spiel angezeigt; evChance = mit Gluecksslot (Grundlage der Kosten). */
  chance: number; evChance: number; cost: number; item_grace: number;
}
export interface PlanItem { grades: number[]; cost: number; stat?: boolean }
export interface PlanOpts { /** Bereits erreichte Stufe (Teil vorhanden, Wert = item.cost): geplant werden nur die Stufen darueber, Grace startet auf dem Grundwert. */ startLevel?: number; costs: Costs; luckySlot?: boolean; serverUgrace?: boolean; overrides?: Record<number, Partial<{ scroll_grade: number; offering_grade: number; failstack: number; primestack: number; priming: number }>> | null }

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
  for (let levelTo = (opts.startLevel ?? 0) + 1; levelTo <= target; levelTo++) {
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
        const cost = fixed + attempt / res.evChance;
        const bestState = p2.getSet(res.item_grace, cost, () => ({ parent, level_to: levelTo, ...o, chance: res.chance, evChance: res.evChance, cost, item_grace: res.item_grace }));
        const lower = fixed + attempt / res.evCap;
        if (lower >= bestState.cost) break;
        if (res.evChance >= res.evCap) break;
      }
    }
    last = p2.pareto();
  }
  const chain = unwind(last), from = opts.startLevel ?? 0;
  return chain.map((s, i) => ({ level_to: from + i, scroll_grade: Number(s.scroll_grade ?? 0), offering_grade: Number(s.offering_grade ?? 0), priming: Number(s.priming ?? 0), failstack: Number(s.failstack ?? 0), primestack: Number(s.primestack ?? 0), chance: Number(s.chance ?? 1), evChance: Number(s.evChance ?? s.chance ?? 1), cost: s.cost, item_grace: s.item_grace }));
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
  return unwind(last).map((s, i) => ({ level_to: i, scroll_grade: Number(s.scroll_grade ?? 0), offering_grade: Number(s.offering_grade ?? 0), priming: 0, failstack: 0, primestack: Number(s.primestack ?? 0), chance: Number(s.chance ?? 1), evChance: Number(s.chance ?? 1), cost: s.cost, item_grace: s.item_grace }));
}

// ---- Failstack / Primestack (Stapel aus fehlgeschlagenen Helmet-Upgrades) ----
// Failstack = personliche Ugrace (player.p.ugrace), Primestack = Ograce (player.p.ograce); beide kommen aus bewusst gescheiterten Helmet-Upgrades.
export interface StackRow { lucky_cost?: number; failstack_chance?: number; failstack_cost?: number; primestack_chance?: number; primestack_attempt_cost?: number }
export interface FailstackEntry { level: number | null; ugrace: number; attempts: number; cost: number; farms: { level: number; gain: number; failures: number; attempts: number }[] }
export interface PrimestackEntry { ograce: number; level: number | null; attempts: number; cost: number }
type Gains = Map<number, number>;

export function failUgraceGains(levelTo: number): Gains {
  const gain: Gains = new Map();
  const add = (level: number, n: number) => { if (level >= 0) gain.set(level, (gain.get(level) || 0) + n); };
  add(levelTo, 1); add(levelTo - 1, 1);
  if (levelTo >= 8 && levelTo <= 15) { add(levelTo - 1, 1); add(levelTo - 2, 2); add(levelTo - 3, 2); }
  return gain;
}
export function streakAttempts(failChance: number, failures: number): number {
  if (failures <= 0) return 0;
  if (failChance >= 1) return failures;
  if (!(failChance > 0)) return Infinity;
  const p = failChance;
  return (1 - Math.pow(p, failures)) / ((1 - p) * Math.pow(p, failures));
}
interface Action { level: number; gain: number; q: number; attemptCost: number }
function splashPlans(sources: Action[], maxUGrace: number): ({ cost: number; counts: Record<number, number> } | null)[] {
  const plans: ({ cost: number; counts: Record<number, number> } | null)[] = new Array(maxUGrace + 1).fill(null);
  if (!sources.length) return plans;
  const maxGain = sources.reduce((m, x) => Math.max(m, x.gain), 0), limit = maxUGrace + maxGain;
  const dp: ({ cost: number; counts: Record<number, number> } | null)[] = new Array(limit + 1).fill(null);
  dp[0] = { cost: 0, counts: {} };
  for (let g = 0; g <= limit; g++) {
    const cur = dp[g]; if (!cur) continue;
    for (const src of sources) {
      const next = g + src.gain; if (next > limit) continue;
      const cost = cur.cost + src.attemptCost / src.q;
      if (!dp[next] || cost < dp[next]!.cost) { const counts = { ...cur.counts }; counts[src.level] = (counts[src.level] || 0) + 1; dp[next] = { cost, counts }; }
    }
  }
  let best: { cost: number; counts: Record<number, number> } | null = null;
  for (let g = limit; g >= 1; g--) { if (dp[g] && (!best || dp[g]!.cost < best.cost)) best = dp[g]; if (g <= maxUGrace) plans[g] = best; }
  return plans;
}
export function stackingFailstack(rows: StackRow[], maxUGrace = MAX_FAILSTACK): FailstackEntry[][] {
  const farmLevels: { level: number; q: number; attemptCost: number; gains: Gains }[] = [];
  for (let level = 1; level < rows.length; level++) {
    const row = rows[level]!, q = 1 - (row.failstack_chance ?? 1);
    if (!(q > 0) || !Number.isFinite(row.failstack_cost ?? Infinity)) continue;
    farmLevels.push({ level, q, attemptCost: row.failstack_cost!, gains: failUgraceGains(level) });
  }
  const results: FailstackEntry[][] = [[]];
  for (let target = 1; target < rows.length; target++) {
    const splash: Action[] = [], byLevel: Record<number, Action> = {};
    let direct: Action | null = null;
    for (const farm of farmLevels) {
      const gain = farm.gains.get(target) || 0; if (!gain) continue;
      const action = { level: farm.level, gain, q: farm.q, attemptCost: farm.attemptCost };
      byLevel[farm.level] = action;
      if (farm.level === target) direct = action; else splash.push(action);
    }
    const table = splashPlans(splash, maxUGrace);
    const list: FailstackEntry[] = [{ level: target, ugrace: 0, attempts: 0, cost: 0, farms: [] }];
    for (let j = 1; j <= maxUGrace; j++) {
      let farms: FailstackEntry["farms"] | null = null, best = Infinity;
      const sp = table[j];
      if (sp && Number.isFinite(sp.cost)) {
        best = sp.cost;
        farms = Object.keys(sp.counts).map(Number).sort((a, b) => a - b).map((lv) => ({ level: lv, gain: byLevel[lv]!.gain, failures: sp.counts[lv]!, attempts: sp.counts[lv]! / byLevel[lv]!.q }));
      }
      if (direct) {
        const failures = Math.ceil(j / direct.gain), attempts = streakAttempts(direct.q, failures), cost = attempts * direct.attemptCost;
        if (Number.isFinite(cost) && cost < best) { best = cost; farms = [{ level: direct.level, gain: direct.gain, failures, attempts }]; }
      }
      if (!farms) { list.push({ level: null, ugrace: j, attempts: Infinity, cost: Infinity, farms: [] }); continue; }
      let attempts = 0, level: number | null = null, most = -1;
      for (const f of farms) { attempts += f.attempts; if (f.attempts > most) { most = f.attempts; level = f.level; } }
      list.push({ level, ugrace: j, attempts, cost: best, farms });
    }
    results.push(list);
  }
  return results;
}
export function stackingPrimestack(rows: StackRow[], maxOGrace = MAX_PRIMESTACK): PrimestackEntry[] {
  const step = 0.6;
  let actions = rows.map((x, level) => ({ level, chance: x?.primestack_chance ?? 1, attemptCost: x?.primestack_attempt_cost ?? Infinity })).filter((x) => x.level >= 1 && x.chance < 1 && Number.isFinite(x.attemptCost));
  actions = actions.filter((a) => !actions.some((b) => b !== a && b.attemptCost <= a.attemptCost && b.chance <= a.chance && (b.attemptCost < a.attemptCost || b.chance < a.chance)));
  function expectedAttempts(target: number, p: number): number {
    if (target <= 0) return 0;
    const resolution = 0.05, n = Math.ceil(target / resolution), v = new Float64Array(n);
    const q = 1 - p, failures = Math.ceil(target / step);
    v.fill((1 - Math.pow(q, failures)) / (p * Math.pow(q, failures)));
    const get = (g: number): number => {
      if (g >= target) return 0;
      const x = g / resolution, lo = Math.min(Math.floor(x), n - 1), hi = Math.min(lo + 1, n - 1), f = x - lo;
      return v[lo]! * (1 - f) + v[hi]! * f;
    };
    for (let it = 0; it < 300; it++) {
      let maxChange = 0;
      for (let i = n - 1; i >= 0; i--) {
        const g = i * resolution, old = v[i]!, next = 1 + p * get(g * 0.25) + (1 - p) * get(g + step);
        v[i] = next; const ch = Math.abs(next - old); if (ch > maxChange) maxChange = ch;
      }
      if (maxChange < 1e-5) break;
    }
    return v[0]!;
  }
  const count = Math.floor(maxOGrace / step);
  const result: PrimestackEntry[] = [{ ograce: 0, level: null, attempts: 0, cost: 0 }];
  for (let i = 1; i <= count; i++) {
    const ograce = i * step; let best: PrimestackEntry | null = null;
    for (const a of actions) { const attempts = expectedAttempts(ograce, a.chance), cost = attempts * a.attemptCost; if (!best || cost < best.cost) best = { ograce, level: a.level, attempts, cost }; }
    result.push(best ?? { ograce, level: null, attempts: Infinity, cost: Infinity });
  }
  return result;
}

/** Stapelkosten (Failstack/Primestack) aus dem Preis der Helmet-Kette; Vorstufe jeder Planung mit Failstack. */
export function stacksCalculate(costs: Pick<Costs, "priming" | "scroll" | "offering" | "statScroll">): Costs {
  const grades = HELMET_GRADES, igrade = innateIgrade(grades), igrace = igraceOf(igrade), maxLevel = grades[3]!;
  const rows: StackRow[] = [{ lucky_cost: HELMET_BASE_COST }];
  const full = costs as Costs;
  for (let i = 1; i <= maxLevel; i++) {
    const prev = rows[i - 1]!, grade = itemGrade(grades, i - 1);
    const st = { level_to: i, base_chance: UPGRADE_BASE[igrade]![i]!, item_grade: grade };
    const o = { scroll_grade: grade, offering_grade: 0, priming: 0, failstack: 0, primestack: 0 };
    const unlucky = upgradeChance(st, igrace, o, { luckySlot: false, serverUgrace: false });
    const prime = upgradeChance(st, igrace, { ...o, offering_grade: 1 }, { luckySlot: false, serverUgrace: false });
    rows.push({ lucky_cost: prev.lucky_cost, failstack_chance: unlucky.chance, failstack_cost: (prev.lucky_cost ?? 0) + full.scroll[grade]!, primestack_chance: prime.chance, primestack_attempt_cost: (prev.lucky_cost ?? 0) + full.scroll[grade]! + full.offering[1]! });
  }
  const seed: Costs = { ...full, failstack: stackingFailstack(rows), primestack: stackingPrimestack(rows) };
  const plan = upgradePlan({ grades, cost: HELMET_BASE_COST }, maxLevel, { costs: seed, luckySlot: true, serverUgrace: false });
  // Die Chancen bleiben auf dem Klick mit passender Rolle ohne Gluecksslot; der Plan ersetzt den dabei zerstoerten Helm.
  for (let i = 1; i < rows.length; i++) {
    const grade = itemGrade(grades, i - 1), copy = plan[i - 1]!.cost;
    rows[i]!.lucky_cost = plan[i]!.cost;
    rows[i]!.failstack_cost = copy + full.scroll[grade]!;
    rows[i]!.primestack_attempt_cost = copy + full.scroll[grade]! + full.offering[1]!;
  }
  return { ...full, failstack: stackingFailstack(rows), primestack: stackingPrimestack(rows) };
}

/** Kleinster Verkaufspreis, der die erwarteten Kosten nach Steuer (Stats tax, Standard 2,5 %) wieder einbringt. */
export function breakEvenAsk(ev: number, tax = 0.025): number { return Math.ceil(ev / (1 - tax)); }
