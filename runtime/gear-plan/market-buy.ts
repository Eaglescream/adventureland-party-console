// Markt-Direktkauf aus den echten Angeboten (Haendlerstaende): je Teil das guenstigste Angebot auf Zielstufe oder darueber, oder ein niedrigeres
// Angebot plus Upgrade auf die Zielstufe. Jedes Angebot wird nur einmal vergeben (es gibt oft nur ein oder zwei Stueck).
// Der Planer kauft nicht selbst an fremden Staenden: die Route zeigt, was es kostet und wo es steht.
export interface Listing { item: string; level: number; price: number; quantity?: number; seller?: string }
export interface DirectBuy { hours: number; gold: number; level: number; upgradeTo?: number; seller?: string }
/** Zusatzstunden, um ein Teil von `from` auf `to` zu bringen (Schriftrollen und Ersatzteile bei Fehlschlag); null = nicht machbar. */
export type UpgradeHours = (item: string, from: number, to: number) => number | null;

/** Angebote mit Phantasiepreisen (Platzhalter wie 99.999.999.999) zaehlen nicht. */
export const MAX_REAL_PRICE = 1e10;

export function createMarketBuyer(listings: Listing[], goldPerHour: number, upgradeHours: UpgradeHours) {
  const byItem = new Map<string, { l: Listing; left: number }[]>();
  for (const l of listings) {
    if (!(l.price > 0) || l.price >= MAX_REAL_PRICE) continue;
    const q = Math.max(1, Math.floor(l.quantity ?? 1));
    (byItem.get(l.item) ?? byItem.set(l.item, []).get(l.item)!).push({ l, left: q });
  }
  return (item: string, level: number): DirectBuy | null => {
    if (!(goldPerHour > 0)) return null;
    let best: { e: { l: Listing; left: number }; hours: number } | null = null;
    for (const e of byItem.get(item) ?? []) {
      if (e.left <= 0) continue;
      let hours = e.l.price / goldPerHour;
      if (e.l.level < level) {
        if (e.l.level < 1) continue; // +0 ist ein Grundteil, kein Direktkauf
        const up = upgradeHours(item, e.l.level, level);
        if (up == null || !Number.isFinite(up)) continue;
        hours += up;
      }
      if (!best || hours < best.hours) best = { e, hours };
    }
    if (!best) return null;
    best.e.left--;
    const l = best.e.l;
    return { hours: best.hours, gold: l.price, level: l.level, upgradeTo: l.level < level ? level : undefined, seller: l.seller };
  };
}
