// Beschaffungsrouten fuer ein Item: Monster-/Zonen-Drop, Craft (rekursiv), Laden. Reine Funktionen ohne Netzwerk.
// Datenquelle der Drops ist merchantCatalog.allItems[].meta.world.drops (Zonen- und Ketten-Drops inklusive),
// Spawns/Respawn/definition kommen aus dem bestiaryCatalog.

export interface DropRow {
  monsterId?: string; monsterName?: string; mapId?: string; mapName?: string; rate: number;
  sourceType?: string; acquisitionPath?: string[]; threat?: number;
}
export interface SpawnRecord { map: string; count: number; restrictions?: string[] }
export interface Bestiary { id: string; name?: string; hp?: number; definition?: Record<string, unknown>; spawnRecords?: SpawnRecord[] }
export interface Recipe { items?: [number, string, number?][]; cost?: number; quest?: string }

/** Ein Monster, das fuer diese Route gejagt werden muss (bei Crafts die Zutaten, rekursiv). */
export interface FarmTarget { monsterId: string; mapId?: string; item: string; qty: number; hours: number; attack: number; hp: number; /** Spielweise, mit der die Stunden gerechnet sind (nur mit AOE-Modell gesetzt). */ mode?: "aoe" | "single" }

export interface Route {
  kind: "drop" | "zone" | "craft" | "npc" | "market" | "exchange" | "dismantle" | "none";
  hours: number;
  text: string;
  gold?: number;
  notes?: string[];
  targets?: FarmTarget[];
  /** Craft: aus dem Bestand gedeckte Zutaten (Name -> Menge), vom Aufrufer vom Bestand abzuziehen. */
  uses?: Record<string, number>;
  /** Craft: gesamter Zutatenbedarf der Route (alle Ebenen), unabhaengig vom Bestand. */
  needs?: Record<string, number>;
  /** Craft: so viele Stueck lassen sich sofort aus dem Bestand herstellen (alle direkten Zutaten da, keine Zutat mit Stufe). */
  craftNow?: number;
}
/** Zufallstausch ist im Mittel richtig, im Einzelfall Glueck: Aufschlag auf die Stunden, damit ein sicherer Weg vorgeht. */
export const EXCHANGE_FACTOR = 1.5;
export const NO_ROUTE: Route = { kind: "none", hours: Infinity, text: "keine farmbare Quelle" };

export interface RouterInput {
  drops: (item: string) => DropRow[];
  bestiary: Map<string, Bestiary>;
  craft: Record<string, Recipe | undefined>;
  shopPrice: (item: string) => number | null;
  dps: number;
  luck: number;
  rollers: number;
  goldPerHour: number;
  killsCeiling?: number;
  /** Gemessene Kills/h (Konsolen-Metrik) oder null, dann gilt das Modell. */
  /** Mindest-Kills je Stunde: ein Monster, das die Gruppe nur etwa einmal pro Minute legt, bringt nichts (Standard 120). */
  minKillsPerHour?: number;
  measuredKph?: (monsterId: string) => { perHour: number; kills: number } | null;
  /** Marktkauf: guenstigstes aktuelles Angebot (Gold, Stufe) oder null. */
  marketPrice?: (item: string) => { gold: number; level: number; label?: string } | null;
  /** Echte Angebote (Stufe 0, aufsteigend nach Preis): je Preisstufe Gold je Stueck und Stueckzahl. Mit Tiefe gilt der Marktpreis fuer die ganze Menge als
   *  Staffel (erst die billigen Stuecke, dann die teureren); reicht der Vorrat nicht, ist der Markt keine Quelle. Ohne Tiefe gilt `marketPrice` mal Menge. */
  marketDepth?: (item: string) => { gold: number; qty: number }[] | null;
  /** Saisonteile: Hinweis, wenn das Teil nur zeitweise erhaeltlich ist (z. B. Weihnachten), sonst null. */
  seasonal?: (item: string) => string | null;
  /** Teile, die es nur ueber Event, Dungeon, Exchange oder Hunt gibt: kein berechneter Farmweg, der Weg steht als Text. */
  special?: (item: string) => { text: string; /** Tageslimit des Sonderwegs (Stueck je Tag): daraus folgen die Tage fuer den Bedarf. */ perDay?: number } | null;
  /** Gesperrte Monster (Tod beim Farmen, Sperrliste): sie zaehlen nicht als Quelle, die Route weicht auf das naechstbeste aus. */
  exclude?: (monsterId: string) => boolean;
  /** Zufallstausch: Boxen/Edelsteine (`via`), `need` Kopien je Tausch, Trefferchance `p` je Tausch (Gewicht / Summe der Gewichte aus G.drops), `qty` Stueck je Treffer. */
  exchange?: (item: string) => { via: string; p: number; need: number; qty?: number }[];
  /** Zerlegen: das Teil `from` liefert beim Zerlegen `yield` Stueck dieses Items und kostet `cost` Gold je Zerlegung. */
  dismantle?: (item: string) => { from: string; yield: number; cost: number }[];
  /** Wie viele Ziele die Gruppe gleichzeitig trifft (Flaechenschaden, mehrere Kaempfer). Standard 3. */
  parallel?: number;
  /** Anteil der theoretischen Respawn-Rate, der real erreicht wird. Standard 0,48 (gemessen: Tiny Crab 5,75 von 12 Kills/s). */
  respawnEfficiency?: number;
  /** Flaechenschaden der Gruppe: wie viele Ziele ein Treffer im Mittel erfasst, wie viel Schaden je Ziel bleibt (0-1) und bis zu welcher
   *  Kampfdauer (Sekunden Gruppenschaden je Ziel) AOE gezogen wird. Schwere Ziele nie (Fan-of-Knives-Regel). Fehlt es, rechnet nur Einzelziel. */
  aoe?: { targets: number; damage: number; maxSeconds: number } | null;
  /** auto: das Schnellere, aoe/single: erzwingen (AOE nur wo moeglich). */
  spotMode?: "auto" | "aoe" | "single";
}

/** Hoechster Angriff, bis zu dem ein kooperatives Monster als normale Quelle gilt. */
export const COOP_MAX_ATTACK = 300;
/** Ein eigener Kaufauftrag (WTB) wartet auf Fremde: seine Stunden zaehlen mehrfach, damit eine machbare Craft-/Drop-Route vorgeht. */
export const WTB_FACTOR = 20;
/** Die Konsole nimmt diese Monster nicht als Farmziel an (Befehl endet mit HTTP 400): nie als Quelle rechnen. Der Phoenix laeuft ueber die Patrouille (navigate-to-monster), nicht ueber den Farm-Befehl. */
export const UNFARMABLE = new Set(["tinyp"]);
export function isBoss(m?: Bestiary): boolean {
  const d = (m?.definition || {}) as Record<string, unknown>;
  // Kooperative Monster (z. B. Phoenix, Angriff 125) sind nur dann Bosse, wenn sie hart zuschlagen: ein schwacher Koop-Gegner bleibt eine Quelle.
  const hardCoop = !!d.cooperative && (Number(d.attack) || 0) > COOP_MAX_ATTACK;
  if (m?.id && UNFARMABLE.has(m.id)) return true;
  return !!(d.special || hardCoop || d.stationary) || (Number(m?.hp ?? d.hp) || 0) > 200_000;
}

/** Zwischenschritte, die ein zufaelliges Teil liefern (Kisten und Edelsteine zum Eintauschen). */
const RANDOM_EXCHANGE = /(^|_)(weaponbox|armorbox|jewellerybox|gem[0-3]|gemfragment)$/;

export type RouterFn = ((item: string, qty?: number, owned?: Record<string, number>) => Route) & {
  /** Alle Wege zu einem Item (je Monster, Laden, Markt, Craft, Tausch, Zerlegen), schnellster zuerst. */
  alternatives: (item: string, qty?: number) => Route[];
};
export function createRouter(input: RouterInput): RouterFn {
  const ceiling = input.killsCeiling ?? Infinity;
  const parallel = input.parallel ?? 3;
  const efficiency = input.respawnEfficiency ?? 0.48;
  const memo = new Map<string, Route>();
  let collector: Route[] | null = null, collectItem = "";
  const collect = (item: string, cand: Route) => { if (collector && item === collectItem) collector.push(cand); };

  function killsPerHourMode(monsterId: string, mapId?: string): { kph: number; mode?: "aoe" | "single" } {
    const m = input.bestiary.get(monsterId);
    if (!m) return { kph: 0 };
    const measured = input.measuredKph?.(monsterId);
    if (measured && measured.perHour > 0) return { kph: measured.perHour };
    const spawns = (m.spawnRecords || []).filter((s) => s.count > 0 && !(s.restrictions || []).includes("ignore") && (!mapId || s.map === mapId));
    const count = spawns.reduce((sum, s) => sum + s.count, 0);
    if (!count) return { kph: 0 };
    const hp = Number(m.hp ?? (m.definition as { hp?: number } | undefined)?.hp) || 1;
    const respawn = Number((m.definition as { respawn?: number } | undefined)?.respawn) || 5;
    const respawnCap = ((count * 3600) / respawn) * efficiency;
    // Schaden begrenzt (mehrere Ziele gleichzeitig), Respawn begrenzt (nie die volle Rate erreichbar).
    // Die Konsole verteilt die Gruppe nur auf Monster, die ein einzelner Kaempfer in einem Zug toetet (scatter); alle anderen werden gemeinsam
    // bekaempft, also nur ein Ziel auf einmal mit dem vollen Gruppenschaden. Naeherung: ein Drittel des Gruppenschadens je Kaempfer.
    const spread = hp <= input.dps / Math.max(1, parallel) ? Math.min(count, parallel) : 1;
    const single = Math.min(ceiling, (3600 / (hp / input.dps + 1.2)) * spread, respawnCap);
    const aoe = input.aoe, mode = input.spotMode ?? "auto";
    if (!aoe || mode === "single") return { kph: single, mode: aoe ? "single" : undefined };
    // AOE: nur bei mehreren gleichzeitigen Zielen und nicht gegen schwere Ziele (zieht sonst Adds in einen verlorenen Kampf).
    const hit = Math.min(Math.max(1, aoe.targets), count);
    const seconds = hp / Math.max(1, input.dps * aoe.damage);
    if (hit < 2 || seconds > aoe.maxSeconds) return { kph: single, mode: "single" };
    const aoeKph = Math.min(ceiling, (3600 / (seconds + 1.2)) * hit, respawnCap);
    return mode === "aoe" || aoeKph > single ? { kph: aoeKph, mode: "aoe" } : { kph: single, mode: "single" };
  }
  const killsPerHour = (monsterId: string, mapId?: string): number => killsPerHourMode(monsterId, mapId).kph;

  function bestDrop(item: string, qty: number): Route {
    const rows = input.drops(item).filter((d) => d.rate > 0 && d.monsterId);
    let best: Route = NO_ROUTE;
    let excluded: { rate: number; text: string } | null = null;
    for (const d of rows) {
      if (d.monsterId && input.exclude?.(d.monsterId)) continue;
      const m = input.bestiary.get(d.monsterId!);
      const km = m && !isBoss(m) ? killsPerHourMode(d.monsterId!, d.sourceType === "zone" ? d.mapId : undefined) : { kph: 0 as number, mode: undefined as "aoe" | "single" | undefined };
        const kph = km.kph;
      const perKill = Math.min(1, d.rate * (input.luck / 100) * input.rollers); // jeder Kaempfer wuerfelt selbst
      // Zufalls-Tauschwege (Edelstein oder Kiste wird gegen ein zufaelliges Teil getauscht) sind keine verlaessliche Quelle fuer ein bestimmtes Teil.
      if ((d.acquisitionPath || []).slice(0, -1).some((step) => RANDOM_EXCHANGE.test(String(step)))) {
        if (!excluded || d.rate > excluded.rate) excluded = { rate: d.rate, text: `${d.monsterName || d.monsterId} (nur ueber Zufallstausch ${(d.acquisitionPath || []).join(" > ")})` };
        continue;
      }
      if (kph <= 0) {
        const why = !m ? "ohne Eintrag im Katalog" : isBoss(m) ? "Boss/Sondermonster" : "ohne aktiven Spawn (Instanz/Event)";
        if (!excluded || d.rate > excluded.rate) excluded = { rate: d.rate, text: `${d.monsterName || d.monsterId}${d.mapName ? " in " + d.mapName : ""} (${why}): 1 je ${Math.round(1 / perKill).toLocaleString("de-DE")} Kills` };
        continue;
      }
      const minKph = input.minKillsPerHour ?? 0; // keine Untergrenze: langsame Monster sind nur langsam
      if (kph < minKph) {
        if (!excluded || d.rate > excluded.rate) excluded = { rate: d.rate, text: `${d.monsterName || d.monsterId}${d.mapName ? " in " + d.mapName : ""} (nur ${Math.round(kph)} Kills/h, unter ${minKph}): 1 je ${Math.round(1 / perKill).toLocaleString("de-DE")} Kills` };
        continue;
      }
      const hours = qty / (perKill * kph);
      {
        const via = (d.acquisitionPath || []).slice(0, -1).join(" > ");
        const def = (m!.definition || {}) as { attack?: number; hp?: number };
        const cand: Route = {
          kind: d.sourceType === "zone" ? "zone" : "drop", hours,
          text: `${d.monsterName || d.monsterId}${d.mapName ? " in " + d.mapName : ""}: 1 je ${Math.round(1 / perKill).toLocaleString("de-DE")} Kills, ${Math.round(kph).toLocaleString("de-DE")} Kills/h${input.measuredKph?.(d.monsterId!) ? " (gemessen)" : km.mode === "aoe" ? " (geschaetzt, AOE)" : " (geschaetzt)"}, HP ${Math.round((Number(m!.hp ?? def.hp) || 0) / 1000)}k, Atk ${Number(def.attack) || "?"}${via ? ", ueber " + via : ""}`,
          notes: [],
          targets: [{ monsterId: d.monsterId!, mapId: d.sourceType === "zone" ? d.mapId : undefined, item, qty, hours, attack: Number(def.attack) || 0, hp: Number(m!.hp ?? def.hp) || 0, ...(km.mode ? { mode: km.mode } : {}) }],
        };
        collect(item, cand);
        if (hours < best.hours) best = cand;
      }
    }
    if (excluded) {
      if (best.kind === "none") best = { ...NO_ROUTE, text: `nur ${excluded.text}` };
      else best.notes = [...(best.notes || []), `Alternative nicht automatisch: ${excluded.text}`];
    }
    return best;
  }

  // owned: Bestand an Zutaten (Name -> Menge, Stufe 0). Mit Bestand wird nicht zwischengespeichert (das Ergebnis haengt vom Bestand ab);
  // die Rekursion ist durch die Tiefe begrenzt. Verbrauch meldet die Route in `uses`, der Aufrufer zieht ihn ab.
  function route(item: string, qty = 1, depth = 0, owned?: Record<string, number>): Route {
    const useOwned = !!owned && Object.values(owned).some((v) => v > 0);
    const key = `${item}x${qty}`;
    const cached = useOwned ? undefined : memo.get(key);
    if (cached) return cached;
    if (!useOwned) memo.set(key, NO_ROUTE); // Zyklenschutz
    const special = input.special?.(item) ?? null;
    let best: Route = special ? NO_ROUTE : bestDrop(item, qty);
    const price = input.shopPrice(item);
    if (price != null) {
      const hours = (price * qty) / input.goldPerHour;
      const cand: Route = { kind: "npc", hours, gold: price * qty, text: `Laden: ${price.toLocaleString("de-DE")} Gold je Stueck` };
      collect(item, cand);
      if (hours < best.hours) best = cand;
    }
    const depthRows = input.marketDepth?.(item);
    if (depthRows && depthRows.length) {
      // Staffelpreis fuer die ganze Menge aus den echten Angeboten.
      let left = qty, cost = 0, taken = 0;
      for (const row of depthRows) { if (left <= 0) break; const n = Math.min(left, Math.max(0, row.qty)); cost += n * row.gold; taken += n; left -= n; }
      if (left <= 0 && qty > 0) {
        const hours = cost / input.goldPerHour;
        const cand: Route = { kind: "market", hours, gold: cost, text: `Markt: ${qty} Stueck, Durchschnitt ${Math.round(cost / qty).toLocaleString("de-DE")} Gold (ab ${Math.round(depthRows[0]!.gold).toLocaleString("de-DE")})`, notes: [] };
        collect(item, cand);
        if (hours < best.hours) best = cand;
      }
    }
    let offer = input.marketPrice?.(item);
    // Mit echter Tiefe gilt nur sie (kein Phantasiepreis mal Menge); ein eigener Kaufauftrag (label) bleibt ein Weg.
    if (depthRows && depthRows.length && !offer?.label) offer = null;
    if (offer && offer.gold > 0) {
      const hours = (offer.gold * qty) / input.goldPerHour;
      const cand: Route = { kind: "market", hours, gold: offer.gold * qty, text: `${offer.label || "Markt: ab"} ${Math.round(offer.gold).toLocaleString("de-DE")} Gold${offer.level ? ` (Stufe +${offer.level})` : ""}`, notes: [] };
      collect(item, cand);
      if ((offer.label ? hours * WTB_FACTOR : hours) < best.hours) best = cand;
    }
    const recipe = input.craft[item];
    if (recipe && depth < 4 && !special) {
      let hours = ((Number(recipe.cost) || 0) * qty) / input.goldPerHour;
      const parts: string[] = [];
      const notes: string[] = [];
      const targets: FarmTarget[] = [];
      const left: Record<string, number> = { ...(owned || {}) };
      const uses: Record<string, number> = {};
      const needs: Record<string, number> = {};
      let craftNow = (recipe.items || []).length ? Infinity : 0;
      let feasible = true;
      const missing: string[] = [];
      for (const [n, id, lvl] of recipe.items || []) {
        const need = n * qty;
        needs[id] = (needs[id] || 0) + need;
        // Zutaten mit Stufe zaehlen nie aus dem Bestand (hoehere Teile werden nicht verbraucht).
        const have = lvl ? 0 : Math.min(need, left[id] || 0);
        if (have > 0) { left[id]! -= have; uses[id] = (uses[id] || 0) + have; }
        if (lvl || !((owned?.[id] || 0) >= n)) craftNow = 0; else craftNow = Math.min(craftNow, Math.floor((owned![id] || 0) / n));
        const rest = need - have;
        if (rest <= 0) { parts.push(`${n}x ${id} (vorhanden)`); continue; }
        const sub = route(id, rest, depth + 1, left);
        if (sub.kind === "none") { feasible = false; const sp = input.special?.(id); const days = sp?.perDay ? ` - Bedarf ${rest} Stueck = ${Math.ceil(rest / sp.perDay)} ${Math.ceil(rest / sp.perDay) === 1 ? "Tag" : "Tage"}` : ""; const part = `${n}x ${id}: ${sp ? sp.text + days : "?"}`; parts.push(part); missing.push(part); continue; }
        for (const [k, v] of Object.entries(sub.uses || {})) { left[k] = (left[k] || 0) - v; uses[k] = (uses[k] || 0) + v; }
        for (const [k, v] of Object.entries(sub.needs || {})) needs[k] = (needs[k] || 0) + v;
        hours += sub.hours;
        targets.push(...(sub.targets || []));
        parts.push(`${n}x ${id} (${have > 0 ? `${have} von ${need} vorhanden, Rest ` : ""}${sub.hours < 0.05 ? "<3 min" : sub.hours.toFixed(1) + " h"})`);
        if (lvl) notes.push(`${id} wird auf Stufe +${lvl} gebraucht (Compound/Upgrade)`);
      }
      if (recipe.quest) notes.push(`Quest-Rezept (${recipe.quest}), nur ueber den NPC`);
      const craftCand: Route = { kind: "craft", hours, text: `Craft: ${parts.join(", ")}`, notes, targets, ...(Object.keys(uses).length ? { uses } : {}), needs, ...(Number.isFinite(craftNow) && craftNow > 0 ? { craftNow: Math.min(craftNow, qty) } : {}) };
      if (feasible) collect(item, craftCand);
      if (feasible && hours < (best.kind === "market" && /^WTB/.test(best.text) ? best.hours * WTB_FACTOR : best.hours)) best = craftCand;
      else if (!feasible && best.kind === "none") best = { ...NO_ROUTE, text: `Craft moeglich, aber Zutat nicht farmbar: ${missing.join(", ")}` };
    }
    if (!special && depth < 3) {
      for (const ex of input.exchange?.(item) ?? []) {
        if (!(ex.p > 0) || !(ex.need > 0)) continue;
        const copy = route(ex.via, 1, depth + 1);
        if (copy.kind === "none" || !Number.isFinite(copy.hours)) continue;
        const tries = qty / (ex.p * (ex.qty || 1)), copies = tries * ex.need;
        const hours = copies * copy.hours * EXCHANGE_FACTOR;
        const cand: Route = { kind: "exchange", hours, ...(copy.gold ? { gold: copy.gold * copies } : {}),
          text: `Zufallstausch: ${ex.need}x ${ex.via} je Tausch, ${(ex.p * 100).toLocaleString("de-DE", { maximumFractionDigits: 2 })} % Treffer, im Mittel ${Math.ceil(tries).toLocaleString("de-DE")} Tausche = ${Math.ceil(copies).toLocaleString("de-DE")}x ${ex.via} (Kopie: ${copy.text})`,
          notes: ["Zufall: nur im Mittel planbar"], targets: (copy.targets || []).map((t) => ({ ...t, item: ex.via, qty: t.qty * copies, hours: t.hours * copies })) };
        collect(item, cand);
        if (hours < best.hours) best = cand;
      }
      for (const dm of input.dismantle?.(item) ?? []) {
        if (!(dm.yield > 0)) continue;
        const piece = route(dm.from, 1, depth + 1);
        if (piece.kind === "none" || !Number.isFinite(piece.hours)) continue;
        const runs = Math.ceil(qty / dm.yield);
        const hours = runs * (piece.hours + (Number(dm.cost) || 0) / input.goldPerHour);
        const cand: Route = { kind: "dismantle", hours, text: `Zerlegen: ${runs}x ${dm.from} (liefert ${dm.yield} je Zerlegung, ${(Number(dm.cost) || 0).toLocaleString("de-DE")} Gold; ${dm.from}: ${piece.text})`, notes: [],
          targets: (piece.targets || []).map((t) => ({ ...t, item: dm.from, qty: t.qty * runs, hours: t.hours * runs })) };
        collect(item, cand);
        if (hours < best.hours) best = cand;
      }
    }
    if (special && best.kind === "none") best = { ...NO_ROUTE, text: special.text };
    const season = input.seasonal?.(item);
    if (season) best = { ...best, notes: [...(best.notes || []), season] };
    memo.set(key, best);
    return best;
  }
  const fn = ((item: string, qty = 1, owned?: Record<string, number>) => route(item, qty, 0, owned)) as RouterFn;
  fn.alternatives = (item, qty = 1) => {
    memo.delete(`${item}x${qty}`);
    collector = []; collectItem = item;
    try { route(item, qty, 0); return collector.filter((r) => r.kind !== "none" && Number.isFinite(r.hours)).sort((a, b) => a.hours - b.hours); }
    finally { collector = null; collectItem = ""; memo.delete(`${item}x${qty}`); }
  };
  return fn;
}
