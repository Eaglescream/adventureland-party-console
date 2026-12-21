const test = require('node:test'), assert = require('node:assert/strict');
const { bidOffer } = require('../../runtime/gear-plan/buy-guard.ts');
const base = (o = {}) => ({ ref: { v: 100000, src: 'guenstigstes +0-Angebot' }, recent: 105000, goldPerHour: 3.8e6, qty: 2, bankGold: 1e9, committed: 0, budgetPct: 5, priceFactor: 1.25, ...o });

test('normaler Auftrag: Preis = Bezug +10 %, mit Begruendung', () => {
  const r = bidOffer(base());
  assert.equal(r.price, 110000); assert.match(r.why, /\+10 %/);
});
test('Preisgrenze: Bezug weit ueber dem letzten Marktpreis wird abgelehnt (Phantasiepreis)', () => {
  const r = bidOffer(base({ ref: { v: 400000, src: 'x' }, recent: 105000 }));
  assert.match(r.refused, /letzten Marktpreises/);
  assert.equal(bidOffer(base({ ref: { v: 400000, src: 'x' }, recent: null })).price, 440000); // ohne Median nur Stundengrenze
});
test('Preisfaktor aus den Einstellungen wirkt', () => {
  assert.ok(bidOffer(base({ ref: { v: 125000, src: 'x' }, priceFactor: 1.25 })).refused);   // 137500 > 131250
  assert.equal(bidOffer(base({ ref: { v: 125000, src: 'x' }, priceFactor: 1.5 })).price, 137500);
});
test('Stundengrenze: zu teuer im Verhaeltnis zum Einkommen', () => {
  assert.match(bidOffer(base({ ref: { v: 20e6, src: 'x' }, recent: null })).refused, /Einkommen/);
});
test('Budget: offene Auftraege plus neuer Auftrag duerfen den Anteil am Bankgold nicht ueberschreiten', () => {
  assert.ok(bidOffer(base({ bankGold: 1e9, committed: 0 })).price);               // 220k von 50M
  assert.match(bidOffer(base({ bankGold: 4e6, committed: 0 })).refused, /Budget/); // 5 % = 200k < 220k
  assert.match(bidOffer(base({ bankGold: 1e9, committed: 49.9e6 })).refused, /Budget/);
  assert.ok(bidOffer(base({ bankGold: 1e9, committed: 49.0e6 })).price);
  assert.ok(bidOffer(base({ bankGold: null, committed: 1e12 })).price);            // Bankgold unbekannt: nur Preis-/Stundengrenze
  assert.match(bidOffer(base({ budgetPct: 0 })).refused, /Budget/);
});
test('ohne Bezug oder Goldrate kein Auftrag', () => {
  assert.ok(bidOffer(base({ ref: null })).refused); assert.ok(bidOffer(base({ goldPerHour: 0 })).refused);
});

const { massBidOffer } = require('../../runtime/gear-plan/buy-guard.ts');
const mass = (o = {}) => ({ lowest0: 20520, lowestLevel: 0, worthGold: 311000, goldPerHour: 6_000_000, qty: 20, bankGold: null, committed: 0, budgetPct: 10, ...o });
test('Massen-Auftrag: Preis = doppelter niedrigster +0-Preis, nie ueber 60 % des Farmwerts', () => {
  assert.equal(massBidOffer(mass()).price, 41040);
  assert.equal(massBidOffer(mass({ worthGold: 30000 })).price, 18000, 'Farmwert 30.000 -> hoechstens 18.000');
});
test('Massen-Auftrag: ohne Sichtung einer Stufe 0 bis +2 gibt es keinen Auftrag (kein Beleg fuer Verkaeufer)', () => {
  assert.ok('refused' in massBidOffer(mass({ lowest0: null })));
  assert.ok('refused' in massBidOffer(mass({ lowestLevel: 4 })));
  assert.ok('price' in massBidOffer(mass({ lowestLevel: 2 })), '+2 zaehlt, der Auftrag nimmt hoehere Stufen an');
});
test('Massen-Auftrag: Budget (Prozent vom Bankgold, offene Auftraege zaehlen) und unrealistisch teure Farmwerte werden beachtet', () => {
  assert.ok('refused' in massBidOffer(mass({ bankGold: 1_000_000, budgetPct: 10 })), '41.040 x 20 = 820.800 ueber 100.000');
  assert.ok('price' in massBidOffer(mass({ bankGold: 100_000_000, budgetPct: 10 })));
  assert.ok('refused' in massBidOffer(mass({ bankGold: 100_000_000, committed: 9_500_000 })));
  assert.ok('refused' in massBidOffer(mass({ worthGold: 0 })), 'ohne Farmwert kein Vergleich');
});
