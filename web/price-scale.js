export const PRICE_RAMP = Object.freeze(['#a5e0d8', '#56bdb2', '#1f938b', '#0d6665', '#083b40']);
export const PRICE_COLORS = Object.freeze({ none: '#9ca3af' });
const labels = ['< $1.70', '$1.70–1.84', '$1.85–1.99', '$2.00–2.14', '≥ $2.15'];
export const priceCents = value => typeof value === 'number' && Number.isFinite(value)
  ? Math.round(value * 100) : null;
export function priceBin(value, scale) {
  const cents = priceCents(value);
  if (cents === null || !scale || scale.empty) return null;
  return cents < 170 ? 0 : cents < 185 ? 1 : cents < 200 ? 2 : cents < 215 ? 3 : 4;
}
export function priceScale(features) {
  return Object.freeze({ empty: !features.some(f => priceCents(f?.properties?.current_first_0_1lb_price) !== null) });
}
export function priceColor(value, scale) {
  const index = priceBin(value, scale);
  return index === null ? PRICE_COLORS.none : PRICE_RAMP[index];
}
export function priceLegend(scale) {
  return scale ? PRICE_RAMP.map((color, index) => ({ index, color, label: labels[index] })) : [];
}
