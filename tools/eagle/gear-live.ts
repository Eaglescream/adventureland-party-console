// Live-Bedarf: holt den Dashboard-Zustand und die Spieldaten, baut den Router und rechnet computeNeeds.
// Ergebnis wird 60 s zwischengespeichert (der Zustand ist gross).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { computeNeeds, type CharacterView, type NeedsResult, type StockItem } from "../../runtime/gear-plan/needs.ts";
import { goldPerHour } from "../../runtime/gear-plan/rates.ts";
import { measuredKph, type KillLedger } from "../../runtime/gear-plan/kills.ts";
import { levelCost } from "../../runtime/gear-plan/levels.ts";
import { createMarketBuyer, type Listing } from "../../runtime/gear-plan/market-buy.ts";
import { bidOffer, massBidOffer } from "../../runtime/gear-plan/buy-guard.ts";
import { loadNative } from "./gear-power.ts";
import { score } from "../../runtime/gear-plan/rank.ts";
import { decideStep, stepChance, OFFERING_IDS, type Decision, type OfferingId } from "../../runtime/gear-plan/worth.ts";
import { createRouter, type Bestiary, type DropRow, type RouterFn } from "../../runtime/gear-plan/sources.ts";
import { exchangeIndex, dismantleIndex } from "../../runtime/gear-plan/acquisition.ts";
import { SLOT_KEYS, type Assignment, type GearPlan } from "../../runtime/gear-plan/types.ts";

type AnyObj = Record<string, any>;
/** Teile ohne berechenbaren Farmweg (Angaben des Nutzers). */
/** Tageslimits von Sonderwegen (Stueck je Tag): Cave Amber laut G.events.dreams.amber_limit. */
const SPECIAL_PER_DAY: Record<string, number> = { cave_amber: 36 };
const SPECIAL_ITEMS: Record<string, string> = {
  ecape: "Event (Ostern): Fluffy Blanket, Basket of Eggs",
  rabbitsfoot: "Exchange: 120 Lucky Coins (selten)",
  cring: "Dungeon (Crypt)", cearring: "Dungeon (Crypt)",
  mshield: "Event (Weihnachten)", supermittens: "Event (Weihnachten)",
  lmace: "Drop Dragold (Boss) oder Exchange-Belohnung",
  jacko: "Event (Halloween): Suessigkeiten-Tausch",
  // Taeglicher Cave-of-Many-Dreams-Lauf (Angabe E4gle); der Spielcode begrenzt die Tagesausbeute auf events.dreams.amber_limit (36).
  cave_amber: "Cave of Many Dreams (taeglicher Lauf), hoechstens 36 Amber je Tag",
};
let gameData: AnyObj | null = null;
function loadG(root: string): AnyObj {
  if (gameData) return gameData;
  const base = path.join(root, ".caracal/game_files");
  const version = readdirSync(base).filter((n) => /^\d+$/.test(n)).sort((a, b) => Number(b) - Number(a))[0]!;
  const box: { G?: AnyObj } = { G: {} };
  vm.createContext(box);
  vm.runInContext(readFileSync(path.join(base, version, "data.js"), "utf8"), box);
  return (gameData = box.G || {});
}

export interface Party { chars: CharacterView[]; stock: StockItem[]; fighters: CharacterView[]; luck: number; parallel: number }

/** Charaktere aus dem Dashboard-Zustand. Kaempfer sind nur die aktuell laufenden Charaktere (alte Abbilder liefern nur Bestand). */
/** Namen der aktuell online befindlichen Charaktere (leer/unbekannt: null = kein Filter). */
export function onlineNames(state: AnyObj): Set<string> | null {
  const names = ((state.roster || []) as AnyObj[]).filter((r) => r?.online).map((r) => String(r.name));
  return names.length ? new Set(names) : null;
}
/** Der Gearplan gilt nur fuer die Charaktere, die gerade wirklich mitspielen. */
export function activeAssignments<T extends { character: string }>(assignments: T[], state: AnyObj): T[] {
  const online = onlineNames(state);
  return online ? assignments.filter((a) => online.has(a.character)) : assignments;
}
export function readParty(state: AnyObj, G: AnyObj): Party {
  const snaps: AnyObj = state.characterSnapshots || {};
  const live: AnyObj = state.characters || {};
  const chars: CharacterView[] = [];
  const stock: StockItem[] = [];
  const luckList: number[] = [];
  // Snapshots von Charakteren, die es nicht mehr gibt (kein Roster-Eintrag, z. B. geloeschte BankBois), sind veraltete Daten und liefern weder Bestand noch Zeilen.
  const known = new Set(((state.roster || []) as AnyObj[]).map((r) => String(r?.name)));
  for (const name of new Set([...Object.keys(snaps), ...Object.keys(live)])) {
    if (known.size && !known.has(name) && !live[name]) continue;
    const c = (live[name]?.slots && Object.keys(live[name].slots).length ? live[name] : snaps[name]) || live[name];
    const src = snaps[name] || c;
    const ctype = c?.ctype || src?.ctype;
    if (!ctype) continue;
    const slots: CharacterView["slots"] = {};
    for (const key of SLOT_KEYS) { const it = c?.slots?.[key]?.item; if (it?.name) slots[key] = { name: it.name, level: it.level ?? 0 }; }
    chars.push({ name, ctype, level: c?.level || src?.level || 1, slots });
    if (live[name] && ctype !== "merchant" && Number(c?.luck)) luckList.push(Number(c.luck));
    for (const entry of (src?.items || c?.items || []) as AnyObj[]) {
      const it = entry?.item; if (it?.name) stock.push({ name: it.name, level: it.level ?? 0, count: it.q || 1, where: name, ...(it.m || it.l || it.b ? { reserved: true } : {}) });
    }
  }
  for (const [pack, list] of Object.entries((state.bank?.packs || {}) as AnyObj))
    for (const entry of (list || []) as AnyObj[]) { const it = entry?.item; if (it?.name) stock.push({ name: it.name, level: it.level ?? 0, count: it.q || 1, where: `Bank ${pack}`, ...(it.m || it.l || it.b ? { reserved: true } : {}) }); }
  luckList.sort((a, b) => a - b);
  const online = onlineNames(state);
  const fighters = chars.filter((c) => c.ctype !== "merchant" && live[c.name] && (!online || online.has(c.name)));
  // Gleichzeitig getroffene Ziele je Kaempfer aus den Faehigkeiten, die er schon hat (Level, bei Rogue zusaetzlich Knife Belt).
  const skills: AnyObj = G.skills || {};
  const worn = (c: CharacterView, name: string) => Object.values(c.slots).some((s) => s?.name === name);
  const targetsOf = (c: CharacterView): number => {
    const has = (id: string) => Number(skills[id]?.level) <= c.level;
    if (c.ctype === "ranger") return has("5shot") ? 5 : has("3shot") ? 3 : 1;
    if (c.ctype === "rogue") return has("fanofknives") && worn(c, "knifebelt") ? 5 : 1;
    if (c.ctype === "mage") return has("cburst") ? 3 : 1;
    return 1;
  };
  return {
    chars, stock, fighters,
    luck: luckList.length ? luckList[Math.floor(luckList.length / 2)]! : 100,
    parallel: Math.max(1, fighters.reduce((sum, c) => sum + targetsOf(c), 0)),
  };
}

export function gameData2(root: string): AnyObj { return loadG(root); }

export async function liveNeeds(opts: { root: string; data: string; base: string; plans: GearPlan[]; assignments: Assignment[]; maxHoursPerItem: number; buyBudgetPct?: number; buyPriceFactor?: number; spotMode?: "auto" | "aoe" | "single"; exclude?: string[]; ledger: { samples: { at: number; gold: number }[] }; kills: KillLedger }): Promise<NeedsResult & { bidPrice: (item: string, qty?: number) => { price: number; why: string } | null; massBid: (item: string, hoursPerPiece: number, qty: number) => { price: number; why: string } | null; shopSells: (item: string) => boolean; dps: number; luck: number; parallel: number; goldPerHour: number; goldMeasured: boolean; goldSpanHours: number; killsMeasured: number; router: RouterFn; G: AnyObj; catalog: Map<string, AnyObj>; bestiary: Map<string, Bestiary> }> {
  const G = loadG(opts.root);
  const state = (await (await fetch(`${opts.base}/party-api/state`)).json()) as AnyObj;
  const { chars, stock, fighters, luck, parallel } = readParty(state, G);
  let dps = 1871;
  try { dps = Number(JSON.parse(readFileSync(path.join(opts.data, "xp-ranking.json"), "utf8")).dps) || dps; } catch { /* Rueckfall */ }
  const catalog = new Map<string, AnyObj>(((state.merchantCatalog?.allItems || []) as AnyObj[]).map((e) => [e.id, e]));
  const bestiary = new Map<string, Bestiary>(((state.bestiaryCatalog || []) as Bestiary[]).map((e) => [e.id, e]));
  const gold = goldPerHour(opts.ledger, Date.now());
  const history: AnyObj = state.standPriceHistory || {};
  // Echte Angebote der Haendlerstaende (alle Stufen), nicht nur das billigste je Teil.
  let listings: Listing[] = [];
  try {
    const market = (await (await fetch(`${opts.base}/party-api/aldata/market`)).json()) as AnyObj;
    listings = ((market.listings || []) as AnyObj[]).filter((l) => l?.item?.name && Number(l.price) > 0).map((l) => ({ item: String(l.item.name), level: Number(l.item.level) || 0, price: Number(l.price), quantity: Number(l.quantity) || 1, seller: l.seller ? `${l.seller} (${l.map} ${Math.round(l.x)},${Math.round(l.y)})` : undefined }));
  } catch { /* Marktdaten nicht erreichbar: nur der billigste Eintrag aus dem Preisverlauf */ }
  const scrollPrice = (id: string): number | null => {
    const vendor = Number(G.items?.[id]?.g) > 0 && Object.values(G.npcs || {}).some((n: any) => Array.isArray(n?.items) && n.items.includes(id)) ? Number(G.items[id].g) : null;
    const market = Number(history[id]?.marketLow) > 0 ? Number(history[id].marketLow) : null;
    const prices = [vendor, market].filter((x): x is number => x != null);
    return prices.length ? Math.min(...prices) : null;
  };
  // Offering-Preise (Primling steht nominal viel zu niedrig in den Spieldaten): billigstes echtes +0-Angebot, sonst Preisverlauf.
  const offeringGold = (id: OfferingId): number | null => {
    const asks = listings.filter((l) => l.item === id && l.level === 0 && l.price < 1e10).map((l) => l.price);
    if (asks.length) return Math.min(...asks);
    const h = Number(history[id]?.marketLow);
    return h > 0 ? h : id === "offeringp" ? 5_000_000 : Number(G.items?.[id]?.g) || null;
  };
  const levelTables = {
    upgrades: G.upgrades || {}, compounds: G.compounds || {},
    grades: (item: string) => G.items?.[item]?.grades as number[] | undefined,
    kind: (item: string) => (G.items?.[item]?.compound ? "compound" as const : G.items?.[item]?.upgrade ? "upgrade" as const : null),
    scrollGold: (kind: "upgrade" | "compound", grade: number) => scrollPrice(kind === "compound" ? `cscroll${grade}` : `scroll${grade}`),
    // Der Haendler nimmt je Stufe das Offering, das je Erfolg am billigsten ist; die Planung rechnet genauso (sonst waeren Compounds viel zu teuer).
    options: (item: string, level: number) => OFFERING_IDS.flatMap((id) => {
      const chance = stepChance(levelTables, item, level, id), gold = offeringGold(id);
      return chance && gold != null ? [{ chance, gold, id }] : [];
    }),
  };
  const now = Date.now();
  const exchangeBy = exchangeIndex(G), dismantleBy = dismantleIndex(G);
  const route = createRouter({
    parallel,
    // Zufallstausch (Boxen/Edelsteine) und Zerlegen als zusaetzliche Wege (Erwartungswert, mit Zufallsaufschlag).
    exchange: (item) => exchangeBy[item] ?? [],
    dismantle: (item) => dismantleBy[item] ?? [],
    measuredKph: (monster) => { const m = measuredKph(opts.kills, monster, parallel, now); return m ? { perHour: m.perHour, kills: m.kills } : null; },
    // Echte Angebote (Stufe 0) mit Stueckzahl: Staffelpreis statt "billigster Preis mal beliebige Menge". Phantasiepreise (>= 1e10) zaehlen nicht.
    marketDepth: (item) => {
      const asks = listings.filter((l) => l.item === item && l.level === 0 && l.price > 0 && l.price < 1e10).sort((a, b) => a.price - b.price);
      return asks.length ? asks.map((l) => ({ gold: l.price, qty: Math.max(1, l.quantity ?? 1) })) : null;
    },
    // Marktpreis als Quelle fuer Grundteile nur, wenn das guenstigste Angebot Stufe 0 ist (sonst waere es ein anderes Teil).
    marketPrice: (item) => {
      const h = history[item]; const price = Number(h?.marketLow);
      if (price > 0 && !(Number(h.marketLowLevel) > 0)) return { gold: price, level: 0 };
      // Kein aktives Angebot: der eigene Kaufauftrag (WTB) am Stand ist der Weg, wie das Teil tatsaechlich beschafft wird.
      const bid = (state.standBids as AnyObj | undefined)?.[item];
      const bidPrice = Number(bid?.price);
      return bid && !bid.standSuppressed && bidPrice > 0 && Number(bid.quantity) > 0 ? { gold: bidPrice, level: 0, label: "WTB-Auftrag:" } : null;
    },
    // Nur ueber Event, Dungeon, Exchange oder Token zu bekommen (Angaben des Nutzers, Token-Kosten aus G.tokens): wird angezeigt, nicht als Farmweg gerechnet.
    exclude: (id) => (opts.exclude || []).includes(id),
    special: (item) => {
      const fixed = SPECIAL_ITEMS[item];
      const tokens: string[] = [];
      for (const [token, list] of Object.entries((G.tokens || {}) as Record<string, Record<string, number>>)) {
        const n = list?.[item]; if (!(n > 0)) continue;
        const npc = G.npcs?.[G.items?.[token]?.npc]?.name;
        tokens.push(`${n} ${G.items?.[token]?.name || token}${npc ? ` (${npc})` : ""}`);
      }
      if (!fixed && !tokens.length) return null;
      return { text: [fixed, tokens.length ? `Tausch: ${tokens.join(", ")}` : null].filter(Boolean).join("; "), ...(SPECIAL_PER_DAY[item] ? { perDay: SPECIAL_PER_DAY[item] } : {}) };
    },
    seasonal: (item) => (G.items?.[item]?.set === "holidays" ? "Saisonteil: nur zur Weihnachtszeit regulaer erhaeltlich, sonst Markt" : null),
    drops: (item) => (catalog.get(item)?.meta?.world?.drops || []) as DropRow[],
    bestiary, craft: G.craft || {}, dps, luck, rollers: Math.max(1, Math.min(3, fighters.length || 3)), goldPerHour: gold.value,
    // Flaechenschaden: Naeherung, bis gemessene AOE-Raten vorliegen (Mage-Kette, Ranger-Pouchbow, Fan, Cleave treffen im Mittel ~4 Ziele mit ~60 % Schaden).
    aoe: { targets: 4, damage: 0.6, maxSeconds: 12 }, spotMode: opts.spotMode,
    shopPrice: (item) => {
      for (const npc of Object.values(G.npcs || {}) as AnyObj[]) if (Array.isArray(npc?.items) && npc.items.includes(item) && Number(G.items?.[item]?.g) > 0) return Number(G.items[item].g);
      return null;
    },
  });
  // Teiletyp je Slot (ohne Waffen): nur dafuer gibt es Uebergangsteile fuer leere Slots.
  const SLOT_TYPE: Record<string, string> = { helmet: "helmet", chest: "chest", pants: "pants", shoes: "shoes", gloves: "gloves", ring1: "ring", ring2: "ring", belt: "belt", earring1: "earring", earring2: "earring", amulet: "amulet", cape: "cape", orb: "orb" };
  const fitsSlot = (item: string, slot: string, ctype: string): boolean => {
    const def = G.items?.[item];
    if (!def || !SLOT_TYPE[slot] || def.type !== SLOT_TYPE[slot]) return false;
    if (Array.isArray(def.class) && !def.class.includes(ctype)) return false;
    // Ein Uebergangsteil mit einem fremden Hauptattribut (Dex-Ohrring fuer einen Int-Heiler) hilft nicht und blockiert nur den Slot.
    const main = ({ warrior: "str", paladin: "str", rogue: "dex", ranger: "dex", mage: "int", priest: "int" } as Record<string, string>)[ctype];
    const attrs = ["str", "dex", "int"].filter((a) => Number(def[a]) > 0);
    return !main || !attrs.length || attrs.includes(main);
  };
  // Niedrigeres Angebot + Upgrade: Schriftrollen-Stunden plus die erwarteten Ersatz-Grundteile bei Fehlschlaegen.
  // Grundstunden eines Teils (billigste Quelle): Grundlage dafuer, ob sich ein Offering lohnt. Stufenkosten = Rollen/Offerings + Grundteile * Grundstunden.
  const baseHoursOf = (item: string): number => { const h = route(item, 1).hours; return Number.isFinite(h) ? h : 0; };
  const stepCost = (item: string, from: number, to: number, owned: boolean) => {
    const bh = baseHoursOf(item);
    const r = levelCost(levelTables, item, from, to, bh, gold.value, owned);
    return { ...r, scrollHours: Math.max(0, r.hours - bh * r.copies) };
  };
  const marketBuyer = createMarketBuyer(listings, gold.value, (item, from, to) => {
    const r = stepCost(item, from, to, true);
    if (!r.feasible || !Number.isFinite(r.hours) || !Number.isFinite(r.copies)) return null;
    const base = r.copies > 0 ? route(item, Math.ceil(r.copies)).hours : 0;
    return Number.isFinite(base) ? r.scrollHours + base : null;
  });
  // Spielformeln fuer Kampfwert-Vergleiche (Tausch nach Wert, naechste Stufe mit Mehrwert).
  let native: ReturnType<typeof loadNative> | null = null;
  try { const gameBase = path.join(opts.root, ".caracal/game_files"); native = loadNative(path.join(gameBase, readdirSync(gameBase).filter((n) => /^\d+$/.test(n)).sort((a, b) => Number(b) - Number(a))[0]!)); } catch { native = null; }
  const MAIN_STAT: Record<string, string> = { warrior: "str", paladin: "str", rogue: "dex", ranger: "dex", mage: "int", priest: "int" };
  /** Kampfwert-Aenderung, wenn im Slot der Zeile `item` auf `level` steht (mit Stat-Scroll, wie es vor dem Anlegen passiert). null = nicht berechenbar. */
  const valueGain = (row: { character: string; slot: string; ctype?: string; statType?: string }, item: string, level: number): number | null => {
    const ch = (state.characters as AnyObj | undefined)?.[row.character];
    if (!native || !ch?.slots) return null;
    try {
      const slots: AnyObj = {};
      for (const [k, v] of Object.entries(ch.slots as AnyObj)) slots[k] = v && (v as AnyObj).item ? JSON.parse(JSON.stringify((v as AnyObj).item)) : null;
      const ctype: string = ch.ctype || row.ctype || "", lvl = Number(ch.level) || 1, map = ch.map || "main";
      const before = score(native.project(ctype, lvl, slots, map), ctype);
      const def = G.items?.[item] || {};
      const stat = row.statType || MAIN_STAT[ctype];
      slots[row.slot] = { name: item, level, ...(Number(def.upgrade?.stat) > 0 || Number(def.compound?.stat) > 0 ? (stat ? { stat_type: stat } : {}) : {}) };
      return score(native.project(ctype, lvl, slots, map), ctype) - before;
    } catch { return null; }
  };
  const result = computeNeeds({ characters: chars, plans: opts.plans, assignments: activeAssignments(opts.assignments, state), stock, route, fitsSlot, maxHoursPerItem: opts.maxHoursPerItem,
    levelCost: (item, from, to, owned) => {
      // Hochrechnung ist in Stunden linear im Preis des Grundteils: mit Grundpreis 0 bleibt nur der Anteil der Schriftrollen.
      const r = stepCost(item, from, to, owned);
      return { copies: r.copies, scrollHours: r.scrollHours, kind: r.kind, feasible: r.feasible };
    },
    usefulLevel: (row, item, from, wish) => {
      for (let l = from; l <= wish; l++) { const g = valueGain(row, item, l); if (g != null && g > 0.05) return l; }
      return wish;
    },
    directBuy: (item, level) => {
      const real = marketBuyer(item, level);
      if (real) return real;
      const h = history[item]; const price = Number(h?.marketLow); const got = Number(h?.marketLowLevel) || 0; return price > 0 && got >= level ? { hours: price / gold.value, gold: price, level: got } : null;
    },
    marketHours: (item) => { const h = Number(history[item]?.marketLow); return h > 0 ? h / gold.value : null; } });
  const seen = new Set(opts.kills.windows.flatMap((w) => Object.keys(w.counts)));
  // Preis fuer einen Kaufauftrag (WTB) auf ein Grundteil: nur mit Bezug (guenstigstes aktuelles +0-Angebot, sonst letzter +0-Preis), +10 %, und hoechstens BID_MAX_HOURS Einkommen je Stueck.
  const BID_MAX_HOURS = 4;
  const bidPrice = (item: string, qty = 1): { price: number; why: string } | null => {
    const asks = listings.filter((l) => l.item === item && l.level === 0 && l.price > 0 && l.price < 1e10).map((l) => l.price);
    const h = history[item] || {};
    const ref = asks.length ? { v: Math.min(...asks), src: "guenstigstes +0-Angebot" }
      : Number(h.recent) > 0 && !(Number(h.recentLevel) > 0) ? { v: Number(h.recent), src: "letzter +0-Preis" }
      : Number(h.lowest) > 0 && !(Number(h.lowestLevel) > 0) ? { v: Number(h.lowest), src: "niedrigster +0-Preis" } : null;
    // Offene Kaufauftraege zaehlen gegen das Budget; Bankgold unbekannt = nur Preis- und Stundengrenze.
    const committed = Object.values((state.standBids || {}) as Record<string, AnyObj | undefined>).reduce((sum, b) => sum + (b && Number(b.quantity) > 0 ? Number(b.price) * Number(b.quantity) : 0), 0);
    const bank = Number((state.bankSnapshot as AnyObj | null | undefined)?.gold);
    const recent = Number(h.recent) > 0 && !(Number(h.recentLevel) > 0) ? Number(h.recent) : null;
    const offer = bidOffer({ ref, recent, goldPerHour: gold.value, qty, bankGold: Number.isFinite(bank) ? bank : null, committed, budgetPct: opts.buyBudgetPct ?? 5, priceFactor: opts.buyPriceFactor ?? 1.25, maxHours: BID_MAX_HOURS });
    return "price" in offer ? offer : null;
  };
  // Massen-Posten: Dauerauftrag mit Belegpreis (billigste je gesehene Stufe 0 bis +2) und Deckel unter dem Farmwert.
  const massBid = (item: string, hoursPerPiece: number, qty: number): { price: number; why: string } | null => {
    const h = history[item] || {};
    const committed = Object.values((state.standBids || {}) as Record<string, AnyObj | undefined>).reduce((sum, b) => sum + (b && Number(b.quantity) > 0 ? Number(b.price) * Number(b.quantity) : 0), 0);
    const bank = Number((state.bankSnapshot as AnyObj | null | undefined)?.gold);
    const offer = massBidOffer({ lowest0: Number(h.lowest) > 0 ? Number(h.lowest) : null, lowestLevel: Number(h.lowestLevel) || 0, worthGold: hoursPerPiece * gold.value, goldPerHour: gold.value, qty,
      bankGold: Number.isFinite(bank) ? bank : null, committed, budgetPct: opts.buyBudgetPct ?? 5 });
    return "price" in offer ? offer : null;
  };
  const shopSells = (item: string): boolean => (Object.values(G.npcs || {}) as AnyObj[]).some((n) => Array.isArray(n?.items) && n.items.includes(item) && Number(G.items?.[item]?.g) > 0);
  return { ...result, bidPrice, massBid, shopSells, dps, luck, parallel, goldPerHour: gold.value, goldMeasured: gold.measured, goldSpanHours: gold.spanHours, killsMeasured: seen.size, router: route, G, catalog, bestiary };
}

/** Offering-Check fuer die Haendler-Routine: Preise vom Markt (sonst Spieldaten), Vorrat aus dem Zustand. */
export async function liveDecider(opts: { root: string; base: string; ledger: { samples: { at: number; gold: number }[] }; maxHoursPerItem: number; safeHours?: number; cheapHours?: number; riskOverrides?: Record<string, "safe" | "normal" | "cheap"> }): Promise<(item: string, level: number) => Decision | null> {
  const G = loadG(opts.root);
  const state = (await (await fetch(`${opts.base}/party-api/state`)).json()) as AnyObj;
  const history: AnyObj = state.standPriceHistory || {};
  const gold = goldPerHour(opts.ledger, Date.now());
  const vendor = (id: string): number | null => (Number(G.items?.[id]?.g) > 0 && Object.values(G.npcs || {}).some((n: any) => Array.isArray(n?.items) && n.items.includes(id)) ? Number(G.items[id].g) : null);
  const market = (id: string): number | null => (Number(history[id]?.marketLow) > 0 ? Number(history[id].marketLow) : null);
  const scrollGold = (kind: "upgrade" | "compound", grade: number) => { const id = kind === "compound" ? `cscroll${grade}` : `scroll${grade}`; const prices = [vendor(id), market(id)].filter((x): x is number => x != null); return prices.length ? Math.min(...prices) : null; };
  const tables = { upgrades: G.upgrades || {}, compounds: G.compounds || {}, grades: (i: string) => G.items?.[i]?.grades as number[] | undefined,
    kind: (i: string) => (G.items?.[i]?.compound ? "compound" as const : G.items?.[i]?.upgrade ? "upgrade" as const : null), scrollGold };
  // Primling steht nominal viel zu niedrig in den Spieldaten (480.000); am Markt kostet er rund 5 Mio.
  const offeringPrice = (id: OfferingId): number | null => market(id) ?? (id === "offeringp" ? 5_000_000 : Number(G.items?.[id]?.g) || null);
  // Echter Marktpreis auf genau dieser Stufe (ein Angebot).
  const listed = (item: string) => (level: number): number | null => { const h = history[item]; return Number(h?.marketLow) > 0 && Number(h.marketLowLevel) === level ? Number(h.marketLow) : null; };
  const chain = (item: string) => (level: number): number | null => {
    // Marktpreis nur als Grundpreis, wenn das guenstigste Angebot Stufe 0 ist (sonst ein hoeher gestuftes Teil); sonst Laden/Nominalwert.
    const h0 = history[item];
    const prices = [Number(h0?.marketLow) > 0 && !(Number(h0.marketLowLevel) > 0) ? Number(h0.marketLow) : null, vendor(item), Number(G.items?.[item]?.g) || null].filter((x): x is number => x != null && x > 0);
    const base = prices.length ? Math.min(...prices) : null;
    if (base == null) return null;
    if (level <= 0) return base;
    const r = levelCost(tables, item, 0, level, base / gold.value, gold.value, false);
    return r.feasible ? r.hours * gold.value : null;
  };
  // Wert = billigere von Angebot und Herstellkosten: ein absurd hohes Angebot zaehlt nicht.
  const value = (item: string) => (level: number): number | null => {
    const m = listed(item)(level), k = chain(item)(level);
    return m != null && k != null ? Math.min(m, k) : m ?? k;
  };
  const stock = (state.upgradeOfferingStock || {}) as Partial<Record<OfferingId, number>>;
  return (item, level) => decideStep({ tables, item, level, offeringPrice, value: value(item), marketValue: listed(item), stock, budget: gold.value * opts.maxHoursPerItem, goldPerHour: gold.value, safeHours: opts.safeHours, cheapHours: opts.cheapHours, overrides: opts.riskOverrides });
}
