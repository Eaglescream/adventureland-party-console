// Beschaffungswissen zu jedem Item (alle Quellen und der schnellste Weg), live aus Spieldaten, Katalog, Markt und gemessenen Raten.
// Endpunkt: /eagle/item-sources?item=<id> | ?monster=<id> | ?search=<text> | ?all=1 (schreibt data/item-acquisition.json).
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { liveNeeds } from "./gear-live.ts";
import { buildDossiers, monsterTable, type ItemDossier } from "../../runtime/gear-plan/acquisition.ts";
import { isBoss, type Bestiary, type Route, type RouterFn } from "../../runtime/gear-plan/sources.ts";
import type { KillLedger } from "../../runtime/gear-plan/kills.ts";

type AnyObj = Record<string, any>;
export interface Option { kind: Route["kind"]; hours: number; gold?: number; text: string; notes?: string[] }
export interface ItemReport extends ItemDossier { best: Option | null; options: Option[] }
export interface MonsterReport { id: string; name?: string; hp: number; attack: number; respawn: number; spawns: number; maps: string[]; boss: boolean; coop: boolean; deathPerHour?: number; drops: { item: string; name: string; rate: number; killsPerItem: number; value: number }[] }
export interface Report { at: number; goldPerHour: number; items: Record<string, ItemReport>; monsters: Record<string, MonsterReport> }

/** Wege ueber 50.000 Stunden sind praktisch unerreichbar (z. B. Glitch-Ketten mit 1 zu 67 Mio.): sie bleiben aus Listen heraus. */
const REALISTIC_HOURS = 50_000;
const keep = (r: Route): Option => ({ kind: r.kind, hours: r.hours, ...(r.gold ? { gold: r.gold } : {}), text: r.text, ...(r.notes?.length ? { notes: r.notes } : {}) });

export async function buildReport(opts: { root: string; data: string; base: string; exclude?: string[]; ledger: { samples: { at: number; gold: number }[] }; kills: KillLedger; deathRate?: (id: string, attack: number) => number }): Promise<Report & { router: RouterFn }> {
  const live = await liveNeeds({ root: opts.root, data: opts.data, base: opts.base, plans: [], assignments: [], maxHoursPerItem: 1e9, exclude: opts.exclude, ledger: opts.ledger, kills: opts.kills });
  const { G, catalog, bestiary, router } = live;
  const drops = (item: string) => (catalog.get(item)?.meta?.world?.drops || []) as AnyObj[];
  const dossiers = buildDossiers(G, { drops: drops as any });
  const items: Record<string, ItemReport> = {};
  for (const [id, d] of Object.entries(dossiers)) {
    const hasSource = d.shop.length || d.drops.length || d.craft || d.exchange.length || d.dismantledFrom.length || d.tokens.length;
    let options: Option[] = [];
    if (hasSource) { try { options = router.alternatives(id, 1).filter((r) => r.hours <= REALISTIC_HOURS).map(keep); } catch { options = []; } }
    items[id] = { ...d, best: options[0] ?? null, options: options.slice(0, 8) };
  }
  const table = monsterTable(G, { drops: drops as any, spawnRecords: (id) => (bestiary.get(id)?.spawnRecords || []) as { map: string; count: number }[] });
  const monsters: Record<string, MonsterReport> = {};
  for (const [id, m] of Object.entries(table)) {
    const b = bestiary.get(id) as Bestiary | undefined;
    monsters[id] = { id, name: m.name, hp: m.hp, attack: m.attack, respawn: m.respawn, spawns: m.spawns, maps: [...new Set(m.maps)], boss: isBoss(b), coop: m.coop,
      ...(opts.deathRate ? { deathPerHour: Math.round(opts.deathRate(id, m.attack) * 100) / 100 } : {}),
      drops: m.drops.map((x) => ({ ...x, name: G.items?.[x.item]?.name || x.item })).sort((a, b2) => b2.rate * b2.value - a.rate * a.value) };
  }
  return { at: Date.now(), goldPerHour: live.goldPerHour, items, monsters, router };
}

const h = (x: number) => (!Number.isFinite(x) ? "unerreichbar" : x < 0.05 ? "<3 min" : x < 1 ? `${Math.round(x * 60)} min` : `${x.toLocaleString("de-DE", { maximumFractionDigits: 1 })} h`);
const pct = (p: number) => `${(p * 100).toLocaleString("de-DE", { maximumFractionDigits: p < 0.001 ? 4 : 2 })} %`;

/** Lesbarer Steckbrief eines Items. */
export function describeItem(r: ItemReport, monsters: Record<string, MonsterReport>): string {
  const L: string[] = [`${r.name} (${r.item})${r.type ? ` - ${r.type}` : ""}${r.flags.length ? ` [${r.flags.join(", ")}]` : ""}, Wert ${r.value.toLocaleString("de-DE")} Gold`];
  if (r.best) L.push(`SCHNELLSTER WEG: ${r.best.kind} ~${h(r.best.hours)} - ${r.best.text}`); else L.push("SCHNELLSTER WEG: keiner automatisch berechenbar");
  if (r.options.length > 1) L.push("Alternativen: " + r.options.slice(1, 5).map((o) => `${o.kind} ~${h(o.hours)}`).join("; "));
  if (r.shop.length) L.push("Laden: " + r.shop.map((s) => `${s.npc} ${s.price.toLocaleString("de-DE")}`).join(", "));
  if (r.drops.length) L.push("Drops: " + r.drops.slice(0, 8).map((d) => { const m = monsters[d.monsterId]; return `${d.monsterName || d.monsterId} 1 je ${Math.round(d.killsPerItem).toLocaleString("de-DE")} Kills (${pct(d.rate)})${m ? `, HP ${Math.round(m.hp / 1000)}k, Atk ${m.attack}, Respawn ${m.respawn}s, ${m.spawns} Spawns${m.boss ? ", Boss/Sondermonster" : ""}` : ""}${d.via ? `, ueber ${d.via}` : ""}`; }).join(" | "));
  if (r.craft) L.push(`Craft: ${r.craft.items.map(([n, id, lvl]) => `${n}x ${id}${lvl ? ` +${lvl}` : ""}`).join(", ")}, ${r.craft.cost.toLocaleString("de-DE")} Gold${r.craft.quest ? ` (Quest ${r.craft.quest})` : ""}`);
  if (r.usedIn.length) L.push("Zutat fuer: " + r.usedIn.join(", "));
  if (r.dismantle) L.push(`Zerlegen liefert: ${r.dismantle.yields.map((y) => `${y.qty}x ${y.item}`).join(", ")} (${r.dismantle.cost.toLocaleString("de-DE")} Gold)`);
  if (r.dismantledFrom.length) L.push("Durch Zerlegen von: " + r.dismantledFrom.map((x) => `${x.from} (${x.yield} je)`).join(", "));
  if (r.exchange.length) L.push("Tausch (Zufall): " + r.exchange.map((x) => `${x.need}x ${x.via} -> ${pct(x.p)}${x.qty > 1 ? `, ${x.qty} Stueck` : ""}`).join("; "));
  if (r.exchangeOutcomes.length) L.push("Tausch liefert: " + r.exchangeOutcomes.slice(0, 10).map((o) => `${o.item} ${o.percent.toLocaleString("de-DE", { maximumFractionDigits: 2 })} %`).join(", "));
  if (r.tokens.length) L.push("Token-Shop: " + r.tokens.map((t) => `${t.price} ${t.token}`).join(", "));
  if (r.quest) L.push(`Quest: ${r.quest}`);
  return L.join("\n");
}

export function createAcquisition(opts: { root: string; data: string; port: number; exclude: () => string[]; ledger: () => { samples: { at: number; gold: number }[] }; kills: () => KillLedger; deathRate?: (id: string, attack: number) => number }) {
  let cache: { at: number; value: Report & { router: RouterFn } } | null = null;
  async function report(force = false): Promise<Report & { router: RouterFn }> {
    if (!force && cache && Date.now() - cache.at < 600_000) return cache.value;
    const value = await buildReport({ root: opts.root, data: opts.data, base: `http://127.0.0.1:${opts.port}`, exclude: opts.exclude(), ledger: opts.ledger(), kills: opts.kills(), deathRate: opts.deathRate });
    cache = { at: Date.now(), value };
    return value;
  }
  function persist(value: Report) {
    const { router: _router, ...plain } = value as Report & { router?: unknown };
    value = plain as Report;
    mkdirSync(opts.data, { recursive: true });
    const file = path.join(opts.data, "item-acquisition.json"), tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify(value)); renameSync(tmp, file);
    return file;
  }
  /** Wege fuer eine bestimmte Menge (der beste Weg haengt von der Menge ab: 1 Stueck ist ein anderes Problem als 1.899). */
  async function options(item: string, qty: number): Promise<Option[]> { const rep = await report(); return rep.router.alternatives(item, Math.max(1, Math.floor(qty))).filter((r) => r.hours <= REALISTIC_HOURS).map(keep).slice(0, 8); }
  return { report, persist, options };
}
