// Haendler-Routine des Gearplaners (Phase 6.2): aus den Bedarfszeilen werden Auftraege fuer den Haendler.
// Rein: liefert nur die Liste; ausgefuehrt wird sie von gear-service ueber die bestehenden Befehle (withdraw, give, auto-compound-mark).
import type { NeedRow, ShoppingEntry } from "./needs.ts";
import { betterThanWorn, stockOf } from "./equip.ts";
import type { Decision } from "./worth.ts";

type AnyObj = Record<string, any>;
export type MerchantStep =
  | { kind: "withdraw"; character: string; target: string; item: { name: string; level: number }; pack: string; slot: number; upgradeTiers?: number; why: string }
  | { kind: "give"; character: string; target: string; item: { name: string; level: number }; slot: number; why: string }
  | { kind: "compound"; character: string; target: string; item: { name: string; level: number }; targetTier: number; why: string }
  | { kind: "rule"; character: string; target: string; rule: { name: string; floor: number; ceiling: number; offering: string; required: boolean }; why: string }
  | { kind: "upgradeMark"; character: string; target: string; item: { name: string; level: number }; slot: number; tiers: number; why: string }
  | { kind: "upgradeRule"; character: string; target: string; item: { name: string; level: number }; tiers: number; quantity: number; why: string }
  | { kind: "upgradeRuleUpdate"; character: string; target: string; ruleKey: string; tiers: number; quantity?: number; why: string }
  | { kind: "buy"; character: string; target: string; item: { name: string }; count: number; why: string }
  | { kind: "collect"; character: string; target: string; item: { name: string; level: number }; why: string }
  | { kind: "unsell"; character: string; target: string; item: AnyObj; why: string }
  | { kind: "stat"; character: string; target: string; slot: number; item: AnyObj; statType: string; why: string }
  | { kind: "craft"; character: string; target: string; item: { name: string; level: number }; quantity: number; why: string }
  | { kind: "bid"; character: string; target: string; item: { name: string }; price: number; quantity: number; why: string }
  | { kind: "keep"; character: string; target: string; item: AnyObj; keep: number; why: string }
  | { kind: "note"; target: string; item: string; why: string };
/** Bewertet einen Schritt (Offering-Check); fehlt er, wird nicht geprueft. */
export type Decide = (item: string, level: number) => Decision | null;

const same = (it: AnyObj | null | undefined, name: string, level: number) => !!it && it.name === name && (it.level ?? 0) === level && !it.l && !it.b;
const MAX_UPGRADE = 13;
/** Hauptattribut je Klasse (Stat-Scroll vor der Auslieferung). */
/** Ab dieser Chance (ohne Offering) gilt ein Schritt als sicher und wird ohne Zwischentausch mitgenommen. */
export const SAFE_CHANCE = 0.9;
/** Bis zu dieser Stufe werden Laden-Upgrades in einem Zug gemacht. */
export const UPGRADE_BULK = 5;
export const PRIMARY_STAT: Record<string, string> = { warrior: "str", paladin: "str", rogue: "dex", ranger: "dex", mage: "int", priest: "int" };

function find(state: AnyObj, merchant: string, name: string, level: number, used: Set<string>): { where: "merchant"; slot: number } | { where: "bank"; pack: string; slot: number } | null {
  for (const e of (state.characters?.[merchant]?.items || []) as (AnyObj | null)[]) {
    if (e && same(e.item, name, level) && !used.has(`m:${e.slot}`)) return { where: "merchant", slot: e.slot };
  }
  const packs: AnyObj = state.bankSnapshot?.packs || state.bank?.packs || {};
  for (const [pack, list] of Object.entries(packs)) {
    for (const e of (list || []) as (AnyObj | null)[]) if (e && same(e.item, name, level) && !used.has(`${pack}:${e.slot}`)) return { where: "bank", pack, slot: e.slot };
  }
  return null;
}

export const CRAFT_PER_RUN = 3;
/** Hoechstmenge fuer einen automatisch angelegten Kaufauftrag (WTB) auf ein Grundteil. */
export const BID_MAX_QTY = 10;
/** Massen-Posten: ab so vielen Stueck, je Auftrag, hoechstens so viele Auftraege auf einmal (Standplaetze sind knapp) und je Durchlauf neu. */
export const MASS_QTY = 100, MASS_BID_QTY = 20, MASS_BIDS_OPEN_MAX = 4, MASS_BIDS_PER_RUN = 2;
export function planMerchant(rows: NeedRow[], state: AnyObj, decide?: Decide, shopping: ShoppingEntry[] = [], opts: { maxCraftRouteHours?: number; shopSells?: (item: string) => boolean; bidPrice?: (item: string, qty?: number) => { price: number; why: string } | null; massBid?: (item: string, hoursPerPiece: number, qty: number) => { price: number; why: string } | null } = {}): MerchantStep[] {
  const merchant: string | undefined = state.merchantCharacter;
  if (!merchant) return [];
  const out: MerchantStep[] = [];
  const used = new Set<string>();
  const marked = new Set<string>();
  const autos: AnyObj[] = state.autoCompounds?.[merchant] || [];
  const buyMarked = new Set<string>();
  // Zeilen, fuer die eine Auto-Upgrade-Regel auf +0 gilt: Laden-Teile ohne Bestand, und +0-Reserve beim Haendler, die weit unter dem Getragenen liegt
  // (z. B. Wanderer-Gear: Markt-/Drop-Teile, die ohne Regel nie hochgestuft wuerden, weil der Einzelweg solche Teile ueberspringt).
  const farReserve = (r: NeedRow) => !!r.stock && r.stock.where === merchant && r.stock.level === 0 && r.worn?.name === r.item && r.worn.level - r.stock.level > 1;
  const ruleRow = (r: NeedRow) => r.character !== merchant && r.level > 0 && r.steps?.kind === "upgrade" && r.steps.feasible === true &&
    ((r.status === "farm" && r.route?.kind === "npc" && !r.stock) || (r.status === "upgrade" && farReserve(r)));
  for (const row of rows) {
    // Laden-Teile, die auf eine Stufe sollen: Auto-Upgrade-Regel auf +0, Zielstufe = getragene Stufe + 1 (hoechstens das Planziel), Menge = Zahl der Bedarfe.
    if (ruleRow(row)) {
      const key = `${row.item}@+0`;
      const sameWorn = row.worn && row.worn.name === row.item ? row.worn.level : null;
      // Sichere Stufen (Chance ohne Offering >= SAFE_CHANCE) in einem Zug mitnehmen: eine Stufe ueber dem Getragenen ist die Untergrenze, danach geht es weiter, solange der naechste Schritt sicher ist.
      const safe = (item: string, level: number): boolean => { const c = decide?.(item, level)?.options.find((o) => o.offering === null)?.chance; return c != null && c >= SAFE_CHANCE; };
      const tierOf = (r: NeedRow) => {
        const cap = Math.min(r.level, MAX_UPGRADE);
        let t = Math.max(1, Math.min(cap, r.worn && r.worn.name === r.item ? r.worn.level + 1 : 5));
        while (t < cap && safe(r.item, t)) t += 1;
        // Upgrades bis +5 in einem Zug (Fehlschlaege sind dort billig), darueber Stufe fuer Stufe; Compounds laufen ueber den Compound-Pfad stufenweise.
        return Math.max(t, Math.min(UPGRADE_BULK, cap));
      };
      // Mehrere Bedarfe fuer dasselbe Teil teilen sich eine Regel: es gilt die niedrigste Zielstufe. So bekommt zuerst der Charakter mit dem kleinsten Stand sein Teil, danach rueckt die Regel nach.
      const tiers = Math.min(...rows.filter((r) => r.item === row.item && ruleRow(r)).map(tierOf));
      const rule = (state.autoUpgradeMarks?.[merchant] || {})[key];
      const ruleTiers = Number(rule && typeof rule === "object" ? rule.tiers : rule);
      // Menge 0 = aufgebraucht: der Server lehnt Aenderungen daran ab, solange keine Menge >= 1 mitgeschickt wird.
      const ruleQty = rule && typeof rule === "object" && typeof rule.quantity === "number" ? rule.quantity : -1;
      const wanted = rows.filter((r) => r.item === row.item && ruleRow(r)).length;
      if (rule === undefined && !buyMarked.has(`r:${key}`)) {
        buyMarked.add(`r:${key}`);
        out.push({ kind: "upgradeRule", character: merchant, target: row.character, item: { name: row.item, level: 0 }, tiers, quantity: wanted, why: `${row.item}: Auto-Upgrade +0 -> +${tiers}, Menge ${wanted} (${row.character} ${row.slot}, getragen ${sameWorn != null ? "+" + sameWorn : "anderes Teil"})` });
      } else if (rule !== undefined && (ruleTiers !== tiers || ruleQty === 0) && !buyMarked.has(`u:${key}`)) {
        // Zielstufe folgt dem Getragenen; die Menge bleibt, wie du sie eingestellt hast.
        buyMarked.add(`u:${key}`);
        out.push({ kind: "upgradeRuleUpdate", character: merchant, target: row.character, ruleKey: key, tiers, ...(ruleQty === 0 ? { quantity: Math.max(1, wanted) } : {}), why: `${row.item}: Zielstufe der Regel +${ruleTiers} -> +${tiers} (getragen ${sameWorn != null ? "+" + sameWorn : "anderes Teil"})` });
      }
      // Offering je Stufe, wo es sich lohnt (billige Teile bekommen keins).
      const offeringRules: AnyObj[] = state.upgradeOfferingRules || [];
      for (let l = 0; l < tiers && decide; l++) {
        const verdict = decide(row.item, l);
        const covered = offeringRules.some((r) => r.name === row.item && Number(r.floor) <= l && Number(r.ceiling) >= l + 1) || buyMarked.has(`o:${row.item}@${l}`);
        if (!verdict?.ok || !verdict.offering || covered) continue;
        buyMarked.add(`o:${row.item}@${l}`);
        out.push({ kind: "rule", character: merchant, target: row.character, rule: { name: row.item, floor: l, ceiling: l + 1, offering: verdict.offering, required: verdict.risk === "safe" }, why: `Offering ${verdict.offering} fuer ${row.item} +${l} -> +${l + 1}${verdict.risk === "safe" ? " (sicher: Offering ist Pflicht)" : ""}` });
      }
      const pending = ((state.purchases?.[merchant] || []) as AnyObj[]).filter((x) => x.name === row.item).length;
      const have = ((state.characters?.[merchant]?.items || []) as AnyObj[]).filter((e) => e && e.item?.name === row.item && (e.item.level ?? 0) === 0).length;
      // Nur so viele Grundteile, wie die Regel Bedarfe hat (Menge), abzueglich dem, was schon da oder bestellt ist.
      const missing = Math.max(0, (Number(rule && typeof rule === "object" ? rule.quantity : 0) > 0 ? Number((rule as AnyObj).quantity) : wanted) - pending - have);
      if (missing > 0 && row.route?.kind === "npc" && !buyMarked.has(`b:${row.item}`)) {
        buyMarked.add(`b:${row.item}`);
        out.push({ kind: "buy", count: missing, character: merchant, target: row.character, item: { name: row.item }, why: `${row.item} im Laden kaufen fuer ${row.character} (${row.slot})` });
      }
      continue;
    }
    if (row.character === merchant) continue;
    const handout = stockOf(row);
    if (!row.stock && !handout) continue;
    const { name, level } = (handout || row.stock)!;
    if (handout && handout.where !== row.character) {
      const at = find(state, merchant, name, level, used);
      const item = { name, level };
      if (at?.where === "merchant") {
        // Vor der Auslieferung das Stat-Scroll des Plans (sonst Hauptattribut der Klasse) aufbringen, wenn das Teil Stats annimmt.
        const entry = ((state.characters?.[merchant]?.items || []) as AnyObj[]).find((e) => e && e.slot === at.slot);
        const want = row.statType || PRIMARY_STAT[row.ctype || ""];
        if (want && entry && Number(entry.meta?.definition?.stat) && !entry.item.stat_type) {
          used.add(`m:${at.slot}`);
          // Erst der Stat-Scroll, wenn das Teil nicht mehr hochgestuft wird: eine spaetere Stufe macht die Markierung ungueltig.
          const ruleTiers = Number(((state.autoUpgradeMarks?.[merchant] || {})[`${name}@+0`] || {}).tiers);
          const climbing = ((state.upgrades?.[merchant] || []) as AnyObj[]).some((m) => m.slot === at.slot) || (ruleTiers > level);
          if (climbing) continue;
          const pending = ((state.statScrolls?.[merchant] || []) as AnyObj[]).some((m) => m.slot === at.slot);
          if (!pending) out.push({ kind: "stat", character: merchant, target: row.character, slot: at.slot, item: entry.item, statType: want, why: `${name} +${level}: ${want}-Scroll vor der Auslieferung an ${row.character}` });
          continue;
        }
        used.add(`m:${at.slot}`); out.push({ kind: "give", character: merchant, target: row.character, item: (entry?.item as { name: string; level: number } | undefined) ?? item, slot: at.slot, why: `${name} +${level} liegt beim Haendler, ${row.character} braucht es (${row.slot})` }); }
      else if (at?.where === "bank") {
        // Das abgeholte Teil muss beim Haendler bleiben, bis es uebergeben ist: ohne Merchant-Markierung auf genau diese Stufe raeumen
        // Auto-Compound und Inventarbereinigung es wieder in die Bank.
        const mk: AnyObj = (state.autoItemMarks?.[merchant] as AnyObj) || {};
        if (mk[`${name}@+${level}`] === undefined && !marked.has(`c:${name}@+${level}`)) {
          marked.add(`c:${name}@+${level}`);
          out.push({ kind: "collect", character: merchant, target: row.character, item: { name, level }, why: `${name} +${level} beim Haendler halten, bis es an ${row.character} uebergeben ist` });
        }
        used.add(`${at.pack}:${at.slot}`); out.push({ kind: "withdraw", character: merchant, target: row.character, item, pack: at.pack, slot: at.slot, why: `${name} +${level} aus der Bank fuer ${row.character} (${row.slot})` }); }      else out.push({ kind: "note", target: row.character, item: name, why: `${name} +${level} liegt bei ${handout.where}, nicht beim Haendler oder in der Bank` });
    } else if (row.stock && row.status === "upgrade" && !betterThanWorn(row)) {
      const item = { name, level };
      if (row.steps?.kind === "upgrade") {
        const at = find(state, merchant, name, level, used);
        // Eine Stufe nach der anderen, immer ueber das Getragene hinaus: das getragene Teil wird nie riskiert, nach dem Erfolg wird getauscht.
        const worn = row.worn && row.worn.name === name ? row.worn.level : 0;
        const tiers = Math.min(row.level, MAX_UPGRADE, Math.max(worn, level) + 1) - level;
        const verdict = decide?.(name, level) ?? null;
        if (verdict && !verdict.ok) { out.push({ kind: "note", target: row.character, item: name, why: `${name} +${level} -> +${level + 1} lohnt nicht: ${verdict.reason}` }); continue; }
        const rules: AnyObj[] = state.upgradeOfferingRules || [];
        const covered = rules.some((r) => r.name === name && Number(r.floor) <= level && Number(r.ceiling) >= level + 1);
        if (verdict?.offering && !covered && at?.where === "bank" && tiers > 0)
          out.push({ kind: "rule", character: merchant, target: row.character, rule: { name, floor: level, ceiling: level + 1, offering: verdict.offering, required: verdict.risk === "safe" }, why: `Offering ${verdict.offering} fuer ${name} +${level} -> +${level + 1} (Chance ${Math.round((verdict.best?.chance ?? 0) * 100)} %, ~${Math.round(verdict.best?.cost ?? 0).toLocaleString("de-DE")} Gold je Stufe${verdict.risk === "safe" ? ", sicher: Pflicht" : ""})` });
        // Reserveteil liegt schon im Beutel des Haendlers: direkt zum Upgrade markieren (ohne den Umweg ueber die Bank).
        // Ein Teil, das weit unter dem Getragenen liegt (z. B. +0 gegen getragenes +7), wird nicht Stufe fuer Stufe bis dorthin hochgezogen:
        // die Versuche verbrauchen die Kaufteile, die der Laden-Pfad (Auto-Upgrade-Regel) fuer andere Charaktere braucht.
        const far = worn - level > 1;
        // Nur Laden-Teile werden geschont (Nachschub gibt es im Laden); ein Drop-Teil wie der Firestaff ist das einzige Exemplar und wird hochgezogen.
        if (far && at?.where === "merchant" && (!opts.shopSells || opts.shopSells(name))) continue;
        if (at?.where === "merchant" && tiers > 0) {
          const marked = ((state.upgrades?.[merchant] || []) as AnyObj[]).some((m) => m.slot === at.slot);
          used.add(`m:${at.slot}`);
          if (!marked) out.push({ kind: "upgradeMark", character: merchant, target: row.character, item, slot: at.slot, tiers, why: `${name} +${level} -> +${level + tiers} (Reserve beim Haendler, ${row.character} ${row.slot})` });
          continue;
        }
        if (at?.where === "bank" && tiers > 0) { used.add(`${at.pack}:${at.slot}`); out.push({ kind: "withdraw", character: merchant, target: row.character, item, pack: at.pack, slot: at.slot, upgradeTiers: tiers, why: `${name} +${level} -> +${level + tiers} (Upgrade, ${row.character} ${row.slot})` }); }
        else out.push({ kind: "note", target: row.character, item: name, why: `${name} +${level} soll auf +${row.level}, liegt aber nicht in der Bank` });
      } else if (row.steps?.kind === "compound") {
        const have = autos.find((a) => a.name === name);
        // Offering-Regeln je Stufe (der Compound selbst laeuft auch ohne Offering weiter, wenn es sich nicht lohnt).
        const rules: AnyObj[] = state.upgradeOfferingRules || [];
        for (let l = level; l < row.level && decide; l++) {
          const verdict = decide(name, l);
          const covered = rules.some((r) => r.name === name && Number(r.floor) <= l && Number(r.ceiling) >= l + 1) || marked.has(`${name}@${l}`);
          if (!verdict?.ok || !verdict.offering || covered) continue;
          marked.add(`${name}@${l}`);
          out.push({ kind: "rule", character: merchant, target: row.character, rule: { name, floor: l, ceiling: l + 1, offering: verdict.offering, required: verdict.risk === "safe" }, why: `Offering ${verdict.offering} fuer ${name} +${l} -> +${l + 1} (Chance ${Math.round((verdict.best?.chance ?? 0) * 100)} %, ~${Math.round(verdict.best?.cost ?? 0).toLocaleString("de-DE")} Gold je Stufe${verdict.risk === "safe" ? ", sicher: Pflicht" : ""})` });
        }
        if (!(have && Number(have.targetTier) >= row.level) && !marked.has(name)) {
          marked.add(name);
          out.push({ kind: "compound", character: merchant, target: row.character, item, targetTier: row.level, why: `${name} per Auto-Compound auf +${row.level} (${row.character} ${row.slot})` });
        }
      }
    }
  }
  // Gedroppte oder gecraftete Planteile in den Beuteln der Kaempfer, die noch unter der Zielstufe liegen und nicht gleich angelegt werden:
  // per Auto-Markierung zum Haendler holen, damit sie dort hochgestuft werden koennen.
  const wantedLevel = new Map<string, number>();
  for (const row of rows) if (row.item && row.status !== "ok" && row.status !== "ignored" && row.status !== "later") wantedLevel.set(row.item, Math.max(wantedLevel.get(row.item) || 0, row.level));
  const equipping = new Set(rows.filter((r) => { const x = stockOf(r); return !!x && x.where === r.character; }).map((r) => `${r.character}|${stockOf(r)!.name}|${stockOf(r)!.level}`));
  const collectMarks: AnyObj = (state.autoItemMarks?.[merchant] as AnyObj) || {};
  for (const [owner, ch] of Object.entries((state.characters || {}) as AnyObj)) {
    if (owner === merchant) continue;
    for (const e of (ch.items || []) as (AnyObj | null)[]) {
      const it = e?.item;
      if (!it || it.l || it.b || !wantedLevel.has(it.name)) continue;
      const lvl = Number(it.level) || 0;
      if (lvl >= (wantedLevel.get(it.name) ?? 0) || equipping.has(`${owner}|${it.name}|${lvl}`)) continue;
      // Ein Teil, das der Charakter erst anlegen soll (Slot leer oder niedrigere Stufe desselben Teils getragen), wird nicht abgeholt.
      if (rows.some((r) => r.character === owner && r.item === it.name && (!r.worn || (r.worn.name === it.name && (Number(r.worn.level) || 0) < lvl)))) continue;
      const key = `${it.name}@+${lvl}`;
      if (collectMarks[key] !== undefined || (lvl === 0 && collectMarks[it.name] !== undefined) || marked.has(`c:${key}`)) continue;
      marked.add(`c:${key}`);
      out.push({ kind: "collect", character: merchant, target: owner, item: { name: it.name, level: lvl }, why: `${it.name} +${lvl} bei ${owner}: automatisch zum Haendler holen (zum Hochstufen)` });
    }
  }
  // Verkaufsregeln werden nur entfernt, wenn das Teil im aktuellen Gearing gebraucht wird: Zeile eines aktuell online befindlichen Charakters,
  // Teil als Ziel oder Grundteil (Stufe nicht ueber der Zielstufe der Zeile). Regeln fuer andere Charaktere oder Stufen bleiben bestehen.
  const online = new Set(((state.roster || []) as AnyObj[]).filter((r) => r?.online).map((r) => String(r.name)));
  const needed = new Map<string, number>();
  for (const r of rows) {
    if (online.size && !online.has(r.character)) continue;
    for (const name of [r.item, r.stock?.name]) if (name) needed.set(name, Math.max(needed.get(name) ?? -1, Number(r.level) || 0));
  }
  for (const rule of Object.values((state.autoNpcSales || {}) as Record<string, AnyObj>)) {
    const it = rule?.item;
    if (it && needed.has(it.name) && (Number(it.level) || 0) <= (needed.get(it.name) ?? 0)) out.push({ kind: "unsell", character: merchant, target: merchant, item: it, why: `Verkaufsregel fuer ${it.name} +${it.level ?? 0} entfernt (Teil gehoert zum aktuellen Gearing)` });
  }
  // Craften: alle Zutaten eines gebrauchten Teils liegen schon vor (Bank, Haendler, Kaempfer), dann stellt der Haendler es selbst her.
  // Nur Teile mit Bedarf (Status farm), hoechstens CRAFT_PER_RUN je Lauf, nicht doppelt, solange derselbe Auftrag in der Warteschlange steht.
  const crafting = new Set<string>();
  for (const job of [state.merchantCurrent, ...((state.merchantQueue || []) as AnyObj[])] as AnyObj[])
    for (const line of (job?.order?.crafts || []) as AnyObj[]) crafting.add(String(line?.id));
  for (const e of shopping) {
    if (e.status !== "farm" || e.route.kind !== "craft" || !(Number(e.craftNow) > 0) || crafting.has(e.item)) continue;
    const quantity = Math.min(Number(e.craftNow), e.qty, CRAFT_PER_RUN);
    out.push({ kind: "craft", character: merchant, target: e.characters[0] || merchant, item: { name: e.item, level: 0 }, quantity, why: `${quantity}x ${e.item} craften: alle Zutaten sind vorhanden (${e.characters.join(", ")})` });
  }
  // Craft-Zutaten aus dem Laden: fehlt einer Craft-Route nur noch, was der NPC verkauft (z. B. Shoes fuer Winged Boots), kauft der Haendler es,
  // damit der Craft moeglich wird. Solange andere Zutaten fehlen, wird nichts gekauft; offene Kaeufe zaehlen mit.
  const pendingBuys = new Set<string>(((state.purchases || {})[merchant] || []).map((p: AnyObj) => String(p?.name)));
  for (const e of shopping) {
    if (e.status !== "farm" || e.route.kind !== "craft" || Number(e.craftNow) > 0 || !e.needs || !opts.shopSells) continue;
    const missing = Object.entries(e.needs).map(([id, n]) => [id, n - (e.route.uses?.[id] || 0)] as const).filter(([, n]) => n > 0);
    if (!missing.length || !missing.every(([id]) => opts.shopSells!(id))) continue;
    for (const [id, n] of missing) {
      if (pendingBuys.has(id) || buyMarked.has(`z:${id}`)) continue;
      buyMarked.add(`z:${id}`);
      out.push({ kind: "buy", character: merchant, target: e.characters[0] || merchant, item: { name: id }, count: Math.min(n, 10), why: `${id} im Laden kaufen: Zutat fuer ${e.item} (alle anderen Zutaten sind da)` });
    }
  }
  // Kaufauftrag (WTB) fuer Grundteile, die nur ueber den Markt kommen: nur ohne vorhandenen Auftrag, kleine Menge, mit begruendetem Preis (opts.bidPrice).
  for (const e of shopping) {
    if (e.status !== "farm" || e.route.kind !== "market" || /^WTB|Stufe \+/.test(e.route.text) || e.qty < 1 || e.qty > BID_MAX_QTY) continue;
    if ((state.standBids || {})[e.item]) continue;
    const offer = opts.bidPrice?.(e.item, e.qty);
    if (!offer) continue;
    out.push({ kind: "bid", character: merchant, target: e.characters[0] || merchant, item: { name: e.item }, price: offer.price, quantity: e.qty, why: `Kaufauftrag ${e.qty}x ${e.item} bis ${offer.price.toLocaleString("de-DE")} Gold (${offer.why})` });
  }
  // Massen-Posten (Drop/Zone, auch "slow"): das Farmen dauert Stunden, ein kleiner Dauerauftrag unter dem Farmwert faengt Verkaeufer ab (nimmt auch +1/+2).
  {
    const bids = state.standBids || {};
    let open = Object.keys(bids).length, added = 0;
    const mass = shopping.filter((e) => (e.status === "farm" || e.status === "slow") && (e.route.kind === "drop" || e.route.kind === "zone") && e.qty >= MASS_QTY && Number.isFinite(e.hours) && e.hours > 0).sort((a, b) => b.hours - a.hours);
    for (const e of mass) {
      if (open >= MASS_BIDS_OPEN_MAX || added >= MASS_BIDS_PER_RUN) break;
      if (bids[e.item]) continue;
      const qty = Math.min(MASS_BID_QTY, e.qty);
      const offer = opts.massBid?.(e.item, e.hours / e.qty, qty);
      if (!offer) continue;
      out.push({ kind: "bid", character: merchant, target: e.characters[0] || merchant, item: { name: e.item }, price: offer.price, quantity: qty, why: offer.why });
      open++; added++;
    }
  }
  // NPC-Verkaufsregeln fuer Zutaten werden nie unter den Bedarf der machbaren Craft-Routen gesenkt (keep = Bedarf), erst dann wird weiterverkauft.
  const demand = new Map<string, number>();
  for (const e of shopping) {
    if (e.status !== "farm" || e.route.kind !== "craft" || e.hours > (opts.maxCraftRouteHours ?? Infinity)) continue;
    for (const [name, n] of Object.entries(e.needs || {})) demand.set(name, (demand.get(name) || 0) + n);
  }
  for (const rule of Object.values((state.autoNpcSales || {}) as Record<string, AnyObj>)) {
    const it = rule?.item;
    if (!it || rule.character || (Number(it.level) || 0) !== 0) continue;
    const want = demand.get(it.name);
    if (!want || (Number(rule.keep) || 0) >= want) continue;
    out.push({ kind: "keep", character: merchant, target: merchant, item: it, keep: want, why: `Verkaufsregel fuer ${it.name}: ${want} Stueck behalten (Zutat fuer Craft, vorher ${Number(rule.keep) || 0})` });
  }
  return out;
}

/** Zielroute und Koerper eines Schritts: Befehle gehen an /party-api/command, Craft an den Haendlerauftrag, Verkaufsregeln an die NPC-Verkaeufe. */
export function stepRequest(step: MerchantStep): { path: string; body: AnyObj } | null {
  if (step.kind === "craft") return { path: "/party-api/merchant/order", body: { crafts: [{ id: step.item.name, quantity: step.quantity, level: 0 }] } };
  if (step.kind === "bid") return { path: "/party-api/merchant/bid", body: { itemId: step.item.name, price: step.price, quantity: step.quantity, minimumQuality: 0, useStandSlot: true, acceptHigherLevels: true } };
  if (step.kind === "keep") return { path: "/party-api/merchant/auto-npc-sale", body: { action: "set", item: step.item, keep: step.keep } };
  if (step.kind === "unsell") return { path: "/party-api/merchant/auto-npc-sale", body: { action: "remove", item: step.item } };
  const body = stepCommand(step);
  return body ? { path: "/party-api/command", body } : null;
}

/** Schritte, die automatische Regeln oder Markierungen eines Teils umschreiben. Der Koordinator bricht dabei einen laufenden Haendlerauftrag ab
 *  (z. B. eine Zerlegung: HTTP 409 "Item marks cleared"), die Markierung bleibt dann blockiert. Deshalb nur bei freiem Haendler senden. */
const MARK_REWRITING = new Set(["collect", "upgradeRule", "upgradeRuleUpdate", "upgradeMark", "compound", "stat", "keep", "unsell"]);
export function deferWhileMerchantWorks(kind: string, merchantCurrent: unknown): boolean { return !!merchantCurrent && MARK_REWRITING.has(kind); }

/** Befehlskoerper fuer POST /party-api/command. */
export function stepCommand(step: MerchantStep): AnyObj | null {
  switch (step.kind) {
    case "withdraw": return { character: step.character, type: "withdraw", item: step.item, pack: step.pack, slot: step.slot, removeAutoBankMark: true, ...(step.upgradeTiers ? { upgradeTiers: step.upgradeTiers } : {}) };
    case "give": return { character: step.character, type: "give", item: step.item, slot: step.slot, target: step.target, equipOnDelivery: true };
    case "upgradeMark": return { character: step.character, type: "upgrade-mark", slot: step.slot, item: step.item, tiers: step.tiers };
    case "upgradeRuleUpdate": return { character: step.character, type: "update-auto-upgrade-rule", ruleKey: step.ruleKey, tiers: step.tiers, ...(step.quantity ? { quantity: step.quantity } : {}) };
    case "upgradeRule": return { character: step.character, type: "auto-upgrade-mark", item: step.item, slot: -1, tiers: step.tiers };
    case "buy": return { character: step.character, type: "buy-copy", item: step.item };
    case "collect": return { character: step.character, type: "auto-item-mark", item: step.item, mode: "merchant", action: "set" }
    case "unsell": return null;
    case "stat": return { character: step.character, type: "stat-scroll-mark", slot: step.slot, item: step.item, statType: step.statType };
    case "rule": return { character: step.character, type: "upgrade-offering-rule", rule: step.rule };
    case "compound": return { character: step.character, type: "auto-compound-mark", item: step.item, targetTier: step.targetTier };
    default: return null;
  }
}
