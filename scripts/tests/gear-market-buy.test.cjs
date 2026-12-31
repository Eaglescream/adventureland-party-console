const test = require('node:test');
const assert = require('node:assert/strict');
const { createMarketBuyer } = require('../../runtime/gear-plan/market-buy.ts');

const L = (item, level, price, seller = 'S', quantity = 1) => ({ item, level, price, seller, quantity });
const noUp = () => null;

test('guenstigstes Angebot auf Zielstufe oder hoeher', () => {
  const buy = createMarketBuyer([L('helmet', 9, 5e6), L('helmet', 10, 2e6), L('helmet', 9, 9e6)], 1e6, noUp);
  const a = buy('helmet', 9);
  assert.deepEqual([a.level, a.gold, a.hours], [10, 2e6, 2]);
  assert.equal(a.upgradeTo, undefined);
});

test('jedes Angebot wird nur einmal vergeben, danach das naechste', () => {
  const buy = createMarketBuyer([L('helmet', 9, 5e6), L('helmet', 9, 9e6)], 1e6, noUp);
  assert.equal(buy('helmet', 9).gold, 5e6);
  assert.equal(buy('helmet', 9).gold, 9e6);
  assert.equal(buy('helmet', 9), null);
});

test('niedrigeres Angebot plus Upgrade, wenn das billiger ist als die Zielstufe', () => {
  const buy = createMarketBuyer([L('coat', 8, 887e3, 'A'), L('coat', 9, 305e6, 'B')], 1e6, (item, from, to) => (from === 8 && to === 9 ? 3 : null));
  const d = buy('coat', 9);
  assert.equal(d.level, 8); assert.equal(d.upgradeTo, 9); assert.equal(d.seller, 'A');
  assert.ok(Math.abs(d.hours - (0.887 + 3)) < 1e-9);
});

test('Angebot ohne machbares Upgrade und +0-Angebote zaehlen nicht, Phantasiepreise auch nicht', () => {
  const buy = createMarketBuyer([L('x', 5, 1e5), L('x', 0, 1e3), L('x', 9, 99999999999)], 1e6, noUp);
  assert.equal(buy('x', 9), null);
});

test('Menge im Angebot wird heruntergezaehlt', () => {
  const buy = createMarketBuyer([L('scroll', 1, 10, 'S', 2)], 1, noUp);
  assert.ok(buy('scroll', 1)); assert.ok(buy('scroll', 1)); assert.equal(buy('scroll', 1), null);
});
