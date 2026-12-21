// Beschaffungswissen zu jedem Item: Laden, Monster-Drops (mit Chancen), Craft (Zutaten), Zerlegen, Zufallstausch (Boxen/Edelsteine),
// Token-Shops, Quests und Event-Hinweise. Alles aus den Spieldaten (G); nur die Drop-Ketten kommen optional aus dem Katalog der Konsole.
// Reine Funktionen ohne Netzwerk. Die Bewertung (schnellster Weg) macht der Router (sources.ts).
import type { DropRow } from "./sources.ts";

type AnyObj = Record<string, any>;

export interface ExchangeSource { via: string; p: number; need: number; qty: number }
export interface DismantleSource { from: string; yield: number; cost: number }
export interface TokenSource { token: string; price: number }

/** Je Ergebnis-Item: welche Box/welcher Edelstein es beim Tausch liefern kann. Chance = Gewicht / Summe der Gewichte der Box (Annahme: die Tabellen sind Gewichte). */
export function exchangeIndex(G: AnyObj): Record<string, ExchangeSource[]> {
  const out: Record<string, ExchangeSource[]> = {};
  const skip = new Set(["monsters", "monsters_home_server", "maps"]);
  for (const [via, table] of Object.entries((G.drops || {}) as Record<string, unknown>)) {
    if (skip.has(via) || !Array.isArray(table) || !G.items?.[via]) continue;
    const rows = (table as unknown[][]).filter((r) => Array.isArray(r) && typeof r[0] === "number");
    const total = rows.reduce((s, r) => s + (r[0] as number), 0);
    if (!(total > 0)) continue;
    const need = Math.max(1, Number(G.items[via].e) || 1);
    for (const r of rows) {
      const item = String(r[1]);
      if (!G.items[item]) continue; // Gold, "open" usw. sind keine Items
      const qty = typeof r[2] === "number" ? (r[2] as number) : 1;
      (out[item] ||= []).push({ via, p: (r[0] as number) / total, need, qty });
    }
  }
  return out;
}

/** Ausgabe-Item -> Teile, die man dafuer zerlegt. */
export function dismantleIndex(G: AnyObj): Record<string, DismantleSource[]> {
  const out: Record<string, DismantleSource[]> = {};
  for (const [from, r] of Object.entries((G.dismantle || {}) as Record<string, AnyObj>)) {
    for (const [qty, item] of (r.items || []) as [number, string][]) (out[item] ||= []).push({ from, yield: Number(qty) || 1, cost: Number(r.cost) || 0 });
  }
  return out;
}

export function tokenIndex(G: AnyObj): Record<string, TokenSource[]> {
  const out: Record<string, TokenSource[]> = {};
  for (const [token, list] of Object.entries((G.tokens || {}) as Record<string, Record<string, number>>)) {
    for (const [item, price] of Object.entries(list || {})) if (Number(price) > 0) (out[item] ||= []).push({ token, price: Number(price) });
  }
  return out;
}

export interface MonsterFacts { id: string; name?: string; hp: number; attack: number; respawn: number; xp?: number; spawns: number; maps: string[]; special: boolean; coop: boolean; stationary: boolean; damageType?: string; resistance?: number }
export interface ItemDrop { monsterId: string; monsterName?: string; rate: number; mapId?: string; via?: string; killsPerItem: number }
export interface ItemDossier {
  item: string; name: string; type?: string; grade?: number; value: number;
  shop: { npc: string; price: number }[];
  drops: ItemDrop[];
  craft: { items: [number, string, number?][]; cost: number; quest?: string } | null;
  usedIn: string[];
  dismantle: { yields: { item: string; qty: number }[]; cost: number } | null;
  dismantledFrom: DismantleSource[];
  exchange: ExchangeSource[];
  /** Was diese Box/dieser Edelstein beim Tausch liefern kann (Gewicht in Prozent). */
  exchangeOutcomes: { item: string; percent: number; qty: number }[];
  tokens: TokenSource[];
  quest?: string; flags: string[];
}

export function monsterFacts(G: AnyObj, id: string, spawnRecords?: { map: string; count: number }[]): MonsterFacts | null {
  const m = G.monsters?.[id]; if (!m) return null;
  const records = spawnRecords || [];
  return { id, name: m.name, hp: Number(m.hp) || 0, attack: Number(m.attack) || 0, respawn: Number(m.respawn) || 0, xp: Number(m.xp) || undefined,
    spawns: records.reduce((s, r) => s + (r.count || 0), 0), maps: records.map((r) => r.map), special: !!m.special, coop: !!m.cooperative, stationary: !!m.stationary,
    damageType: m.damage_type, resistance: Number(m.resistance) || undefined };
}

/** Direkte Drops je Monster aus den Spieldaten (ohne Ketten): Fallback, wenn kein Katalog der Konsole vorliegt. */
function directDrops(G: AnyObj, item: string): DropRow[] {
  const rows: DropRow[] = [];
  for (const [mon, table] of Object.entries((G.drops?.monsters || {}) as Record<string, unknown[][]>))
    for (const r of table || []) if (r[1] === item && typeof r[0] === "number") rows.push({ monsterId: mon, monsterName: G.monsters?.[mon]?.name, rate: r[0] as number });
  return rows;
}

export interface DossierDeps { drops?: (item: string) => DropRow[] }

export function buildDossiers(G: AnyObj, deps: DossierDeps = {}): Record<string, ItemDossier> {
  const exch = exchangeIndex(G), dism = dismantleIndex(G), tok = tokenIndex(G);
  const shops: Record<string, { npc: string; price: number }[]> = {};
  for (const n of Object.values((G.npcs || {}) as Record<string, AnyObj>))
    if (Array.isArray(n?.items)) for (const it of n.items) if (typeof it === "string" && Number(G.items?.[it]?.g) > 0) (shops[it] ||= []).push({ npc: String(n.name || n.id), price: Number(G.items[it].g) });
  const usedIn: Record<string, string[]> = {};
  for (const [out, r] of Object.entries((G.craft || {}) as Record<string, AnyObj>)) for (const [, id] of (r.items || []) as [number, string][]) (usedIn[id] ||= []).push(out);
  const out: Record<string, ItemDossier> = {};
  for (const [item, def] of Object.entries((G.items || {}) as Record<string, AnyObj>)) {
    const rows = (deps.drops ? deps.drops(item) : directDrops(G, item)).filter((d) => d.monsterId && d.rate > 0);
    const rec = (G.craft as AnyObj | undefined)?.[item], dis = (G.dismantle as AnyObj | undefined)?.[item];
    const box = G.drops?.[item];
    const total = Array.isArray(box) ? (box as unknown[][]).filter((r) => typeof r[0] === "number").reduce((s, r) => s + (r[0] as number), 0) : 0;
    const flags = [def.exclusive && "exklusiv (Event/Dungeon/Quest)", def.event && "Event", def.cave && "Cave", def.crypt && "Crypt", def.halloween && "Halloween", def.winterland && "Winterland", def.legacy && "Legacy", def.rare && "selten", def.set === "holidays" && "Saison (Weihnachten)"].filter(Boolean) as string[];
    out[item] = {
      item, name: def.name || item, type: def.type, grade: def.grade, value: Number(def.g) || 0,
      shop: shops[item] || [],
      drops: rows.map((d) => ({ monsterId: d.monsterId!, monsterName: d.monsterName, rate: d.rate, mapId: d.mapId, via: (d.acquisitionPath || []).slice(0, -1).join(" > ") || undefined, killsPerItem: 1 / d.rate })).sort((a, b) => a.killsPerItem - b.killsPerItem),
      craft: rec ? { items: rec.items || [], cost: Number(rec.cost) || 0, ...(rec.quest ? { quest: rec.quest } : {}) } : null,
      usedIn: usedIn[item] || [],
      dismantle: dis ? { yields: (dis.items || []).map(([qty, it]: [number, string]) => ({ item: it, qty })), cost: Number(dis.cost) || 0 } : null,
      dismantledFrom: dism[item] || [],
      exchange: exch[item] || [],
      exchangeOutcomes: total > 0 ? (box as unknown[][]).filter((r) => typeof r[0] === "number" && G.items?.[String(r[1])]).map((r) => ({ item: String(r[1]), percent: ((r[0] as number) / total) * 100, qty: typeof r[2] === "number" ? (r[2] as number) : 1 })).sort((a, b) => b.percent - a.percent) : [],
      tokens: tok[item] || [],
      ...(def.quest ? { quest: String(def.quest) } : {}), flags,
    };
  }
  return out;
}

/** Was ein Monster droppt: Chance, Kills je Item und Wert (Verkaufswert des Items). */
export function monsterTable(G: AnyObj, deps: { drops: (item: string) => DropRow[]; spawnRecords?: (id: string) => { map: string; count: number }[] }): Record<string, MonsterFacts & { drops: { item: string; rate: number; killsPerItem: number; value: number }[] }> {
  const by: Record<string, { item: string; rate: number; killsPerItem: number; value: number }[]> = {};
  for (const item of Object.keys(G.items || {})) for (const d of deps.drops(item)) {
    if (!d.monsterId || !(d.rate > 0)) continue;
    (by[d.monsterId] ||= []).push({ item, rate: d.rate, killsPerItem: 1 / d.rate, value: Number(G.items[item]?.g) || 0 });
  }
  const out: Record<string, MonsterFacts & { drops: { item: string; rate: number; killsPerItem: number; value: number }[] }> = {};
  for (const [id, drops] of Object.entries(by)) { const f = monsterFacts(G, id, deps.spawnRecords?.(id)); if (f) out[id] = { ...f, drops }; }
  return out;
}
