// Preis- und Budgetpruefung fuer Kaufauftraege (WTB) des Gear-Farms: nie ueber einen plausiblen Marktpreis, nie ueber das Budget.
export interface BidInput {
  /** Bezugspreis: guenstigstes aktuelles +0-Angebot, sonst letzter/niedrigster +0-Preis. */
  ref: { v: number; src: string } | null;
  /** Letzter bekannter +0-Marktpreis (Median-Ersatz) fuer die Preisgrenze; fehlt er, gibt es nur die Stundengrenze. */
  recent?: number | null;
  goldPerHour: number;
  qty: number;
  /** Bankgold; unbekannt (null) = nur Preis- und Stundengrenze. */
  bankGold: number | null;
  /** Gold, das schon in offenen Kaufauftraegen steckt (Preis x Menge). */
  committed: number;
  budgetPct: number;
  priceFactor: number;
  /** Aufschlag auf den Bezugspreis, damit der Auftrag zieht. */
  markup?: number;
  maxHours?: number;
}
export interface BidOffer { price: number; why: string }
export interface BidRefusal { refused: string }

export function bidOffer(i: BidInput): BidOffer | BidRefusal {
  const markup = i.markup ?? 1.1, maxHours = i.maxHours ?? 4;
  if (!i.ref || !(i.goldPerHour > 0)) return { refused: "kein Preisbezug oder keine Goldrate" };
  const price = Math.ceil(i.ref.v * markup - 1e-6); // Gleitkomma: 100000 * 1.1 ist 110000.00000000001
  const hours = price / i.goldPerHour;
  if (hours > maxHours) return { refused: `${hours.toFixed(1)} h Einkommen je Stueck, erlaubt ${maxHours} h` };
  if (i.recent && i.recent > 0 && price > i.recent * i.priceFactor) return { refused: `Preis ${price.toLocaleString("de-DE")} liegt ueber ${i.priceFactor}x des letzten Marktpreises ${Math.round(i.recent).toLocaleString("de-DE")}` };
  const total = price * Math.max(1, i.qty);
  if (i.bankGold != null && i.bankGold >= 0) {
    const budget = i.bankGold * (i.budgetPct / 100);
    if (i.committed + total > budget) return { refused: `Budget: offene Auftraege ${Math.round(i.committed).toLocaleString("de-DE")} + ${Math.round(total).toLocaleString("de-DE")} ueber ${Math.round(budget).toLocaleString("de-DE")} (${i.budgetPct} % Bankgold)` };
  }
  const f = (n: number) => Math.round(n).toLocaleString("de-DE");
  return { price, why: `${i.ref.src} ${f(i.ref.v)} +${Math.round((markup - 1) * 100)} %, ${hours.toFixed(1)} h Einkommen` };
}
