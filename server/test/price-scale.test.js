import test from 'node:test';
import assert from 'node:assert/strict';
import { PRICE_RAMP, PRICE_COLORS, priceCents, priceScale, priceBin, priceColor, priceLegend } from '../../web/price-scale.js';
const features = values => values.map(value => ({ properties: { current_first_0_1lb_price: value } }));
test('UX4 fixed price bins and legend', () => {
  assert.deepEqual(PRICE_RAMP, ['#a5e0d8', '#56bdb2', '#1f938b', '#0d6665', '#083b40']);
  const a = priceScale(features([1.68, 2.15])), b = priceScale(features([1.85, 4]));
  for (const [value, index] of [[1.68,0],[1.69,0],[1.70,1],[1.84,1],[1.85,2],[1.99,2],[2.00,3],[2.14,3],[2.15,4]]) {
    assert.equal(priceBin(value, a), index);
    assert.equal(priceColor(value, a), PRICE_RAMP[index]);
    assert.equal(priceColor(value, b), PRICE_RAMP[index]);
  }
  assert.deepEqual(priceLegend(a), PRICE_RAMP.map((color, index) => ({ index, color, label: ['< $1.70', '$1.70–1.84', '$1.85–1.99', '$2.00–2.14', '≥ $2.15'][index] })));
  assert.equal(priceCents(1.68), 168);
  for (const value of [null, undefined, '2', NaN]) { assert.equal(priceCents(value), null); assert.equal(priceColor(value, a), PRICE_COLORS.none); }
  assert.equal(priceScale(features([null])).empty, true);
  assert.equal(priceScale(features([1])).empty, false);
  assert.equal(priceColor(1, null), PRICE_COLORS.none);
  assert.equal(priceColor(1, undefined), PRICE_COLORS.none);
  assert.equal(priceLegend(priceScale([])).length, 5);
});


test('priceCents rounds finite prices to integer cents', () => {
  assert.deepEqual([1.15, 0.1 + 0.2, 0, -1.5].map(priceCents), [115, 30, 0, -150]);
});

test('priceCents rejects infinite values', () => {
  assert.deepEqual([Infinity, -Infinity].map(priceCents), [null, null]);
});

test('price scale and color constants are frozen', () => {
  assert.ok(Object.isFrozen(priceScale(features([1.15]))));
  assert.ok(Object.isFrozen(PRICE_RAMP));
  assert.ok(Object.isFrozen(PRICE_COLORS));
});

test('empty scale has no price bin', () => {
  assert.equal(priceBin(1.15, priceScale([])), null);
});

test('empty scale uses the neutral price color', () => {
  assert.equal(priceColor(1.15, priceScale([])), PRICE_COLORS.none);
});

test('missing scale has no price legend', () => {
  assert.deepEqual(priceLegend(null), []);
});
