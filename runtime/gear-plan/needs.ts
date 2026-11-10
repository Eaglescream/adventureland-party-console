// Bedarfsrechnung: was fehlt einem Charakter laut Plan, was liegt schon im Bestand, was muss beschafft werden.
// Reine Funktion; Routen kommen von aussen (sources.ts), damit Tests ohne Spieldaten laufen.
import { effectiveWish, slotState } from "./compare.ts";
import type { Route } from "./sources.ts";
import { SLOT_KEYS, type Assignment, type GearPlan, type SlotKey, type SlotWish } from "./types.ts";

export interface CharacterView {
  name: string; ctype: string; level: number;
  slots: Partial<Record<SlotKey, { name: string; level: number }>>;
}
/** Nicht getragene Teile: Bank und Inventare. */
export interface StockItem { name: string; level: number; count: number; where: string; /** Markiert, gesperrt oder gebunden: darf nicht als Craft-Zutat zaehlen. */ reserved?: boolean }

export type NeedStatus = "ok" | "ignored" | "later" | "have" | "upgrade" | "farm" | "slow" | "manual";

export interface NeedRow {
  character: string; slot: SlotKey; status: NeedStatus;
  /** Gewuenschtes Teil (bei Alternativen das gewaehlte). */
  item: string; level: number;
  stock?: StockItem;
  /** Was gerade im Slot getragen wird (fuer Tausch gegen ein besseres Teil). */
  worn?: { name: string; level: number };
  /** Stat-Scroll laut Plan (stat_type); sonst gilt das Hauptattribut der Klasse. */
  statType?: string;
  ctype?: string;
  /** Planziel, wenn die Zeile gerade nur den naechsten Schritt (naechste Stufe mit Mehrwert) verfolgt. */
  planLevel?: number;
  /** Uebergangsteil fuer einen leeren Slot: passt zum Slot und zur Klasse, ist aber nicht das geplante Teil. */
  interim?: StockItem;
  route?: Route;
  note?: string;
  /** Erwartete Zusatzkosten fuer die Stufe: Grundteile und Schriftrollen (in Stunden). */
  steps?: { copies: number; scrollHours: number; kind: string | null; feasible: boolean };
}
export interface ShoppingEntry {
  item: string; qty: number; characters: string[];
  status: "farm" | "slow" | "manual";
  route: Route; hours: number;
  /** Craft: so viele Stueck lassen sich sofort aus dem Bestand herstellen. */
  craftNow?: number;
  /** Craft: gesamter Zutatenbedarf der Route (Name -> Menge). */
  needs?: Record<string, number>;
  /** Hoechste gewuenschte Stufe unter den Bedarfen. */
  maxLevel: number;
  /** Stunden fuer Schriftrollen (Upgrade/Compound) in `hours` bereits enthalten. */
  scrollHours: number;
}
export interface NeedsResult { rows: NeedRow[]; shopping: ShoppingEntry[]; farmHours: number }

export interface NeedsInput {
  characters: CharacterView[];
  plans: GearPlan[];
  assignments: Assignment[];
  stock: StockItem[];
  route: (item: string, qty?: number, owned?: Record<string, number>) => Route;
  maxHoursPerItem: number;
  /** Stunden, die der Kauf am Markt kosten wuerde (Preis / Gold je Stunde); null = kein Marktpreis bekannt. */
  marketHours?: (item: string) => number | null;
  /** Erwartete Kosten fuer Stufen: Grundteile (copies) und Schriftrollen in Stunden. owned = ein Teil der Startstufe ist schon da. */
  /** Stunden, um das Teil direkt auf der Zielstufe (oder hoeher) am Markt zu kaufen; null = kein passendes Angebot. */
  directBuy?: (item: string, level: number) => { hours: number; gold: number; level: number; upgradeTo?: number; seller?: string } | null;
  /** Passt das Teil in den Slot und darf die Klasse es tragen? Nur dafuer wird ein Uebergangsteil gesucht (ohne Waffen). */
  fitsSlot?: (item: string, slot: SlotKey, ctype: string) => boolean;
  /** Naechste Stufe ab `from` (hoechstens `wish`), die gegenueber dem Stand im Slot Kampfwert bringt: das Ziel fuer den naechsten Schritt (Stufe fuer Stufe statt gleich Planziel). */
  usefulLevel?: (row: NeedRow, item: string, from: number, wish: number) => number;
  levelCost?: (item: string, from: number, to: number, owned: boolean) => { copies: number; scrollHours: number; kind: string | null; feasible: boolean } | null;
}

function take(stock: StockItem[], accepted: { name: string; level: number }[], needLevel: "enough" | "lower"): { entry: StockItem; wished: { name: string; level: number } } | null {
  let best: { entry: StockItem; wished: { name: string; level: number } } | null = null;
  for (const wished of accepted) {
    for (const entry of stock) {
      if (entry.count <= 0 || entry.name !== wished.name) continue;
      const fits = needLevel === "enough" ? entry.level >= wished.level : entry.level < wished.level;
      if (!fits) continue;
      // Beim ausreichenden Teil das niedrigste passende Level, beim niedrigeren das hoechste vorhandene.
      const better = !best || (needLevel === "enough" ? entry.level < best.entry.level : entry.level > best.entry.level);
      if (better) best = { entry, wished };
    }
  }
  return best;
}

export function computeNeeds(input: NeedsInput): NeedsResult {
  /**
   * Zeitgrenze je Teil: ausdruecklich gesetzt (maxHours) > Marktwert > allgemeine Grenze.
   * Mit Marktpreis gilt: Farmen lohnt, solange es weniger Stunden kostet als Kaufen; der Router waehlt ohnehin die kuerzere
   * Route, also ist eine Route unterhalb des Marktes nie "zu langsam".
   */
  const limitFor = (item: string, explicit?: number): number => {
    if (explicit != null) return explicit;
    const market = input.marketHours?.(item);
    return market != null && Number.isFinite(market) ? Math.max(market, input.maxHoursPerItem) : input.maxHoursPerItem;
  };
  const stock = input.stock.map((s) => ({ ...s }));
  const rows: NeedRow[] = [];
  const open: { row: NeedRow; wish: SlotWish }[] = [];

  for (const assignment of input.assignments) {
    const character = input.characters.find((c) => c.name === assignment.character);
    const plan = input.plans.find((p) => p.id === assignment.planId);
    if (!character || !plan) continue;
    for (const slot of SLOT_KEYS) {
      const wish = effectiveWish(plan, assignment, slot);
      const state = slotState(wish, character.slots[slot], character.level);
      const worn = character.slots[slot];
      const base: NeedRow = { character: character.name, slot, status: "ok", item: wish?.name || "", level: wish?.level || 0, ...(worn ? { worn: { name: worn.name, level: worn.level } } : {}), ctype: character.ctype, ...(wish?.stat_type ? { statType: wish.stat_type } : {}) };
      if (state === "ok") { rows.push(base); continue; }
      if (state === "ignore") { rows.push({ ...base, status: "ignored" }); continue; }
      if (state === "later") { rows.push({ ...base, status: "later", note: `ab Charakterlevel ${wish!.minCharLevel}` }); continue; }
      open.push({ row: base, wish: wish! });
      rows.push(base);
    }
  }

  // Bestand verteilen: erst ausreichende Teile, dann niedrigere (Stufenarbeit).
  const unmet: { row: NeedRow; wish: SlotWish }[] = [];
  for (const entry of open) {
    const accepted = [entry.wish, ...(entry.wish.any || [])];
    const enough = take(stock, accepted, "enough");
    if (enough) {
      enough.entry.count -= 1;
      Object.assign(entry.row, { status: "have", item: enough.wished.name, level: enough.wished.level, stock: { ...enough.entry, count: 1 }, note: `liegt in ${enough.entry.where}, anlegen` });
      continue;
    }
    unmet.push(entry);
  }
  // Im Slot liegt (noch) nicht das gewollte Teil: leer oder ein anderes Teil.
  const wrongWorn = (row: NeedRow, item: string) => !(row.worn && row.worn.name === item);
  // Naechster Schritt: die kleinste Stufe ab `from` mit Mehrwert (nie ueber das Planziel, nie unter `from`).
  const stepGoal = (row: NeedRow, item: string, from: number, wish: number): number => {
    if (!input.usefulLevel || wish <= from) return wish;
    const goal = input.usefulLevel(row, item, from, wish);
    return Number.isFinite(goal) ? Math.max(from, Math.min(wish, Math.round(goal))) : wish;
  };
  const needBase: { row: NeedRow; wish: SlotWish }[] = [];
  const stepRows: { row: NeedRow; copies: number; scrollHours: number }[] = [];
  // Wer am wenigsten traegt, bekommt zuerst ein Stueck aus dem Bestand: ein +7 geht an den Charakter mit +6, nicht an den mit +8, der es nur als Rohling braeuchte.
  unmet.sort((a, b) => (a.row.worn?.level ?? -1) - (b.row.worn?.level ?? -1));
  for (const entry of unmet) {
    const accepted = [entry.wish, ...(entry.wish.any || [])];
    const lower = take(stock, accepted, "lower");
    if (lower) {
      lower.entry.count -= 1;
      // Falsches Getragenes: das richtige Teil wird sofort angelegt (Stufe des Bestands), das Hochstufen kommt erst danach.
      const goal = wrongWorn(entry.row, lower.wished.name) ? lower.entry.level : stepGoal(entry.row, lower.wished.name, lower.entry.level + 1, lower.wished.level);
      if (goal < lower.wished.level) entry.row.planLevel = lower.wished.level;
      const cost = input.levelCost?.(lower.wished.name, lower.entry.level, goal, true) ?? null;
      Object.assign(entry.row, { status: "upgrade", item: lower.wished.name, level: goal, stock: { ...lower.entry, count: 1 } });
      entry.row.note = `${lower.entry.name} +${lower.entry.level} in ${lower.entry.where}, braucht +${goal}${goal < lower.wished.level ? ` (Plan +${lower.wished.level})` : ""}`;
      if (cost) {
        entry.row.steps = cost;
        if (!cost.feasible) entry.row.note += " (Stufe nicht berechenbar)";
        else {
          entry.row.note += cost.kind === "compound" ? " (Compound)" : " (Upgrade)";
          stepRows.push({ row: entry.row, copies: cost.copies, scrollHours: cost.scrollHours });
        }
      }
      continue;
    }
    needBase.push(entry);
  }

  // Leere Slots: bis das geplante Teil da ist, wird ein passendes Uebergangsteil aus dem Bestand genommen (hoechste Stufe zuerst).
  if (input.fitsSlot) {
    for (const entry of needBase) {
      const row = entry.row;
      if (row.worn) continue;
      const ctype = input.characters.find((x) => x.name === row.character)?.ctype || "";
      let best: StockItem | null = null;
      for (const s of stock) {
        if (s.count <= 0 || !input.fitsSlot(s.name, row.slot, ctype)) continue;
        if (!best || s.level > best.level) best = s;
      }
      if (best) { best.count -= 1; row.interim = { ...best, count: 1 }; row.note = `${row.note ? row.note + "; " : ""}Uebergang: ${best.name} +${best.level} aus ${best.where}`; }
    }
  }

  // Zutaten-Bestand: was nach der Verteilung an die Slots uebrig ist (Stufe 0), deckt Craft-Zutaten. Wird je Route verbraucht, damit nichts doppelt zaehlt.
  const owned: Record<string, number> = {};
  for (const s of stock) if (s.count > 0 && s.level === 0 && !s.reserved) owned[s.name] = (owned[s.name] || 0) + s.count;
  // Rest beschaffen: je Bedarf die guenstigste Route unter den akzeptierten Teilen, danach je Item zusammenfassen.
  // Stufen kosten zusaetzlich Grundteile (Fehlversuche zerstoeren Teile) und Schriftrollen.
  const groups = new Map<string, { qty: number; pieces: number; scrollHours: number; characters: Set<string>; maxLevel: number; rows: NeedRow[]; limit: number; direct?: { hours: number; gold: number; level: number; upgradeTo?: number; seller?: string }; directHours?: number; directGold?: number }>();
  const groupOf = (item: string, limit: number) => groups.get(item) || { qty: 0, pieces: 0, scrollHours: 0, characters: new Set<string>(), maxLevel: 0, rows: [], limit };
  for (const entry of needBase) {
    const accepted = [entry.wish, ...(entry.wish.any || [])];
    let pick = accepted[0]!, route = input.route(pick.name, 1);
    for (const alt of accepted.slice(1)) {
      const r = input.route(alt.name, 1);
      if (r.hours < route.hours) { pick = alt; route = r; }
    }
    const goal = wrongWorn(entry.row, pick.name) ? 0 : stepGoal(entry.row, pick.name, entry.row.worn!.level + 1, pick.level);
    if (goal < pick.level) { entry.row.planLevel = pick.level; pick = { ...pick, level: goal }; }
    const cost = pick.level > 0 ? input.levelCost?.(pick.name, 0, pick.level, false) ?? null : null;
    Object.assign(entry.row, { item: pick.name, level: pick.level, route });
    if (cost) entry.row.steps = cost;
    if (pick.level > 0) entry.row.note = cost?.feasible ? `Stufe +${pick.level} per ${cost.kind === "compound" ? "Compound" : "Upgrade"}: ~${Math.ceil(cost.copies)} Grundteile` : `Stufe +${pick.level} nicht berechenbar (kein Upgrade/Compound bekannt)`;
    const limit = limitFor(pick.name, entry.wish.maxHours);
    const copies = cost?.feasible ? Math.max(1, Math.ceil(cost.copies)) : 1;
    // Direktkauf auf Zielstufe schlaegt den Weg ueber viele Grundteile, wenn er weniger Stunden kostet.
    const direct = pick.level > 0 ? input.directBuy?.(pick.name, pick.level) ?? null : null;
    if (direct && direct.hours < input.route(pick.name, copies).hours + (cost?.feasible ? cost.scrollHours : 0)) {
      const key = `${pick.name}@kauf`;
      const g = groupOf(key, limit);
      g.direct = g.direct ?? direct; g.directHours = (g.directHours ?? 0) + direct.hours; g.directGold = (g.directGold ?? 0) + direct.gold; g.pieces += 1; g.qty += 1; g.characters.add(entry.row.character); g.maxLevel = Math.max(g.maxLevel, pick.level); g.rows.push(entry.row); g.limit = Math.min(g.limit, limit);
      groups.set(key, g);
      entry.row.status = "farm";
      entry.row.note = `Direktkauf am Markt: Stufe +${direct.level} ab ${Math.round(direct.gold).toLocaleString("de-DE")} Gold${direct.upgradeTo ? `, danach Upgrade auf +${direct.upgradeTo}` : ""}`;
      continue;
    }
    entry.row.status = route.kind === "none" || (pick.level > 0 && cost && !cost.feasible) ? "manual" : "farm";
    const group = groupOf(pick.name, limit);
    group.qty += copies; group.pieces += 1; group.scrollHours += cost?.feasible ? cost.scrollHours : 0;
    group.characters.add(entry.row.character); group.maxLevel = Math.max(group.maxLevel, pick.level); group.rows.push(entry.row);
    group.limit = Math.min(group.limit, limit);
    groups.set(pick.name, group);
  }
  // Bestandsteile mit zu niedriger Stufe: fehlende Grundteile nachbeschaffen, Schriftrollen einrechnen.
  for (const step of stepRows) {
    const extra = Math.ceil(step.copies);
    const group = groupOf(step.row.item, input.maxHoursPerItem);
    group.qty += extra; group.scrollHours += step.scrollHours; group.characters.add(step.row.character);
    group.maxLevel = Math.max(group.maxLevel, step.row.level); group.pieces = Math.max(group.pieces, 1);
    groups.set(step.row.item, group);
  }
  const shopping: ShoppingEntry[] = [];
  for (const [key, group] of groups) {
    if (group.direct) {
      // Keine Zeitgrenze: was rechnerisch lange dauert, dauert eben lange (Reihenfolge entscheidet die Farm-Auswahl).
      const status = "farm";
      for (const r of group.rows) r.status = status;
      shopping.push({ item: key.replace("@kauf", ""), qty: group.qty, characters: [...group.characters], status, hours: group.directHours ?? group.direct.hours * group.qty, maxLevel: group.maxLevel, scrollHours: 0,
        route: { kind: "market", hours: group.directHours ?? group.direct.hours * group.qty, gold: group.directGold ?? group.direct.gold * group.qty, text: `Markt: Stufe +${group.direct.level}${group.direct.seller ? " von " + group.direct.seller : ""} ab ${Math.round(group.direct.gold).toLocaleString("de-DE")} Gold${group.direct.upgradeTo ? `, danach Upgrade auf +${group.direct.upgradeTo}` : ""}` } });
      continue;
    }
    const item = key;
    if (group.qty <= 0 && group.scrollHours <= 0) continue;
    const route = group.qty > 0 ? input.route(item, group.qty, owned) : { kind: "none" as const, hours: 0, text: "" };
    for (const [k, v] of Object.entries(route.uses || {})) owned[k] = Math.max(0, (owned[k] || 0) - v);
    const craftNow = route.kind === "craft" && route.craftNow ? Math.min(route.craftNow, group.qty) : 0;
    const total = route.hours + group.scrollHours;
    const manual = group.qty > 0 && route.kind === "none";
    // Erlaubt: die feste Grenze je Teil, oder was der Kauf aller Grundteile am Markt kosten wuerde (je Grundteil).
    const marketEach = input.marketHours?.(item);
    const allowed = Math.max(group.limit * Math.max(1, group.pieces), marketEach != null && Number.isFinite(marketEach) ? marketEach * group.qty : 0);
    const status = manual ? "manual" : "farm";
    for (const r of group.rows) if (r.status !== "manual") r.status = status;
    shopping.push({ item, qty: group.qty, characters: [...group.characters], status, route: group.qty > 0 ? route : { kind: "none", hours: 0, text: "nur Schriftrollen" }, hours: total, maxLevel: group.maxLevel, scrollHours: group.scrollHours, ...(craftNow ? { craftNow } : {}), ...(route.needs ? { needs: route.needs } : {}) });
  }
  shopping.sort((a, b) => a.hours - b.hours);
  const farmHours = shopping.filter((x) => x.status === "farm").reduce((sum, x) => sum + x.hours, 0);
  return { rows, shopping, farmHours };
}
