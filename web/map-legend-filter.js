import { dspColorKey } from './route-colors.js';
import { difficultyLevel } from './difficulty.js';
import { priceStep } from './price-scale.js';

const priceKey = value => {
  const bin = priceStep(value);
  return bin === null ? 'none' : String(bin);
};
const active = filter => filter != null && filter.keys.size > 0;

export function featureKey(properties, mode) {
  if (mode === 'dsp') return dspColorKey(properties.dsp_name);
  if (mode === 'station') return properties.station ?? null;
  if (mode === 'difficulty') return difficultyLevel(properties.route_difficulty) ?? 'none';
  if (mode === 'price') return priceKey(properties.current_first_0_1lb_price);
  throw new Error(`Unsupported legend filter mode: ${mode}`);
}

export function routeKeys(route, routeFeatures, mode) {
  if (['difficulty', 'dsp', 'station'].includes(mode)) return new Set([featureKey(route, mode)]);
  if (mode !== 'price') throw new Error(`Unsupported legend filter mode: ${mode}`);
  const keys = new Set(routeFeatures.map(feature => featureKey(feature.properties, mode)));
  for (const value of [route.current_first_0_1lb_price_min, route.current_first_0_1lb_price_max]) {
    if (typeof value === 'number' && Number.isFinite(value)) keys.add(priceKey(value));
  }
  if (route.unquoted_zip_count > 0 || keys.size === 0) keys.add('none');
  return keys;
}

export function matchesFeature(properties, filter) {
  return !active(filter) || filter.keys.has(featureKey(properties, filter.mode));
}

export function createFilterIndex(routes, features, mode) {
  const byRoute = new Map();
  for (const feature of features) {
    const id = feature.properties.route_id;
    if (!byRoute.has(id)) byRoute.set(id, []);
    byRoute.get(id).push(feature);
  }
  const keys = new Map(routes.map(route => [route.route_id, routeKeys(route, byRoute.get(route.route_id) ?? [], mode)]));
  return {
    matchesRoute: (route, filter) => !active(filter) || (filter.mode === mode
      && [...(keys.get(route.route_id) ?? [])].some(key => filter.keys.has(key))),
    counts: ({ station = null, dsp = null } = {}) => {
      const counts = new Map();
      for (const route of routes) {
        if ((station !== null && route.station !== station) || (dsp !== null && route.dsp_name !== dsp)) continue;
        for (const key of keys.get(route.route_id)) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return counts;
    },
  };
}
