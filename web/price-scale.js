export const PRICE_RAMP = Object.freeze(['#ffffcc', '#ffeda1', '#fed977', '#fec25d', '#fea948', '#fd913e', '#fd7836', '#fc5c2e', '#f64026', '#e8241f', '#d40f20', '#bd0026', '#a10025', '#860023', '#6b0022']);
export const PRICE_COLORS = Object.freeze({ none: '#9ca3af' });
export const priceCents = value => typeof value === 'number' && Number.isFinite(value)
  ? Math.round(value * 100) : null;
export function priceStep(value) {
  const cents = priceCents(value);
  return cents === null ? null : Math.floor(cents / 5) * 5;
}
export function priceScale(features) {
  return Object.freeze({ empty: !features.some(f => priceCents(f?.properties?.current_first_0_1lb_price) !== null) });
}
export function priceColor(value, scale) {
  const step = priceStep(value);
  return step === null || !scale || scale.empty ? PRICE_COLORS.none : PRICE_RAMP[(Math.max(155, Math.min(225, step)) - 155) / 5];
}
export function priceLegend(steps) {
  const format = cents => `$${(cents / 100).toFixed(2)}`;
  return [...new Set(steps)].sort((a, b) => a - b).map(step => ({
    key: String(step), color: priceColor(step / 100, { empty: false }),
    label: format(step), title: `${format(step)}–${format(step + 4)}`,
  }));
}
