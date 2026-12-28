import test from 'node:test';
import assert from 'node:assert/strict';
import { PRICE_RAMP, PRICE_COLORS, priceCents, priceScale, priceStep, priceColor, priceLegend } from '../../web/price-scale.js';
const features = values => values.map(value => ({ properties: { current_first_0_1lb_price: value } }));
test('MPC fixed price steps, colours and legend', () => {
  assert.deepEqual(PRICE_RAMP, ['#ffffcc', '#ffeda1', '#fed977', '#fec25d', '#fea948', '#fd913e', '#fd7836', '#fc5c2e', '#f64026', '#e8241f', '#d40f20', '#bd0026', '#a10025', '#860023', '#6b0022']);
  const luminance = color => {
    const channels = [1, 3, 5].map(offset => {
      const channel = parseInt(color.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  for (let i = 1; i < PRICE_RAMP.length; i++) {
    assert.ok(luminance(PRICE_RAMP[i]) < luminance(PRICE_RAMP[i - 1]), `luminance must decrease at step ${i}`);
  }
  const a = priceScale(features([1.68, 2.15])), b = priceScale(features([1.85, 4]));
  for (let i = 0; i < 15; i++) {
    const value = (155 + i * 5) / 100;
    assert.equal(priceStep(value), 155 + i * 5);
    assert.equal(priceColor(value, a), PRICE_RAMP[i]);
    assert.equal(priceColor(value, b), PRICE_RAMP[i]);
  }
  for (const [value, step, index] of [[1.62,160,1], [1.68,165,2], [0.95,95,0], [2.30,230,14], [2.80,280,14], [3.05,305,14]]) {
    assert.equal(priceStep(value), step); assert.equal(priceColor(value, a), PRICE_RAMP[index]);
  }
  assert.deepEqual([1.15, 2.05, 2.15, 2.2].map(priceStep), [115, 205, 215, 220]);
  assert.deepEqual(priceLegend([305, 160, 95, 160]), [
    { key: '95', color: PRICE_RAMP[0], label: '$0.95', title: '$0.95–$0.99' },
    { key: '160', color: PRICE_RAMP[1], label: '$1.60', title: '$1.60–$1.64' },
    { key: '305', color: PRICE_RAMP[14], label: '$3.05', title: '$3.05–$3.09' },
  ]);
  for (const value of [null, undefined, '2', NaN, Infinity, -Infinity]) { assert.equal(priceCents(value), null); assert.equal(priceStep(value), null); assert.equal(priceColor(value, a), PRICE_COLORS.none); }
  assert.deepEqual([1.15, 0.1 + 0.2, 0, -1.5].map(priceCents), [115, 30, 0, -150]);
  assert.equal(priceScale(features([null])).empty, true);
  assert.equal(priceScale(features([1])).empty, false);
  assert.equal(priceColor(1, null), PRICE_COLORS.none);
  assert.equal(priceColor(1, undefined), PRICE_COLORS.none);
  assert.equal(priceColor(1, priceScale([])), PRICE_COLORS.none);
  assert.ok(Object.isFrozen(a)); assert.ok(Object.isFrozen(PRICE_RAMP)); assert.ok(Object.isFrozen(PRICE_COLORS));
});
