import { test } from 'node:test';
import assert from 'node:assert/strict';
import { featureKey, routeKeys, createFilterIndex, matchesFeature } from '../../web/map-legend-filter.js';
import { clearSelection, selectRoute, polygonStyle, filteredRoutes, POLYGON_STYLE, hoverStyle } from '../../web/map-state.js';

const feature = (route_id, price, extra = {}) => ({ properties: { route_id, station: 'A', dsp_name: 'X',
  postal_code: '00001', current_first_0_1lb_price: price, route_difficulty: 'A级 难', ...extra } });
const filter = (...keys) => ({ mode: 'price', keys: new Set(keys) });

test('feature and route keys include missing data and only known price bins', () => {
  assert.equal(featureKey(feature(1, 1.6).properties, 'price'), '160');
  assert.equal(featureKey(feature(1, null).properties, 'price'), 'none');
  assert.equal(featureKey(feature(1, 1).properties, 'difficulty'), 'A');
  assert.equal(featureKey({}, 'difficulty'), 'none');
  const route = { current_first_0_1lb_price_min: 1.6, current_first_0_1lb_price_max: 2.2, unquoted_zip_count: 1 };
  assert.deepEqual(routeKeys(route, [feature(1, 1.8), feature(1, 1.9)], 'price'), new Set(['180', '190', '160', '220', 'none']));
  assert.deepEqual(routeKeys(route, [], 'price'), new Set(['160', '220', 'none']));
  assert.deepEqual(routeKeys({}, [], 'price'), new Set(['none']));
  assert.deepEqual(routeKeys({ route_difficulty: 'S级 极难' }, [], 'difficulty'), new Set(['S']));
  assert.equal(matchesFeature(feature(1, 1.6).properties, filter()), true);
  assert.equal(matchesFeature(feature(1, 1.6).properties, filter('220')), false);
});

test('index counts routes once per key within station and DSP scope', () => {
  const routes = [{ route_id: 1, station: 'A', dsp_name: 'X' }, { route_id: 2, station: 'A', dsp_name: 'Y' },
    { route_id: 3, station: 'B', dsp_name: 'X' }];
  const index = createFilterIndex(routes, [feature(1, 1.6), feature(1, 1.6), feature(1, 2.2), feature(2, null), feature(3, 2.2)], 'price');
  assert.deepEqual(index.counts({ station: 'A', dsp: 'X' }), new Map([['160', 1], ['220', 1]]));
  assert.deepEqual(index.counts({}), new Map([['160', 1], ['220', 2], ['none', 1]]));
  assert.equal(index.matchesRoute(routes[0], filter('220')), true);
  assert.equal(index.matchesRoute(routes[1], filter('220')), false);
  assert.equal(index.matchesRoute(routes[1], null), true);
});

test('polygon styles respect filters, selection, and scope without changing unfiltered behavior', () => {
  const p = feature(1, 1.6).properties, selection = selectRoute({ route_id: 2, station: 'A' });
  const style = (sel, station, dsp, f) => polygonStyle(p, sel, 'price', station, dsp, undefined, undefined, f);
  assert.equal(style(clearSelection(), null, null, null).fillOpacity, POLYGON_STYLE.normal.priceFillOpacity);
  assert.equal(style(clearSelection(), null, null, filter()).fillOpacity, POLYGON_STYLE.normal.priceFillOpacity);
  assert.equal(style(clearSelection(), null, null, filter('220')).fillOpacity, POLYGON_STYLE.filteredOut.fillOpacity);
  assert.equal(style(clearSelection(), null, null, filter('160')).fillOpacity, POLYGON_STYLE.normal.priceFillOpacity);
  for (const [key, expected] of [['160', POLYGON_STYLE.filterMatch], ['220', POLYGON_STYLE.filteredOut]]) {
    const result = style(clearSelection(), null, null, filter(key));
    assert.deepEqual({ color: result.color, opacity: result.opacity, weight: result.weight },
      { color: expected.color, opacity: expected.opacity, weight: expected.weight });
    assert.equal(hoverStyle(result).weight, POLYGON_STYLE.hover.weight);
    assert.equal(hoverStyle(result).color, POLYGON_STYLE.hover.color);
  }
  assert.equal(style(selection, null, null, filter('160')).fillOpacity, POLYGON_STYLE.siblings.fillOpacity);
  assert.equal(style(selection, null, null, filter('220')).fillOpacity, POLYGON_STYLE.filteredOut.fillOpacity);
  assert.equal(style(selection, null, 'Y', filter('160')).fillOpacity, POLYGON_STYLE.filteredOut.fillOpacity);
  assert.equal(style(selection, 'B', null, filter('160')).fillOpacity, POLYGON_STYLE.outside.fillOpacity);
  assert.equal(style(selectRoute({ route_id: 1, station: 'A' }), null, null, filter('220')).fillOpacity, POLYGON_STYLE.selectedRoute.fillOpacity);
});

test('filtered route searches stay within station only when a predicate is supplied', () => {
  const routes = [{ route_id: 1, station: 'A', route_name: '001', dsp_name: 'X' },
    { route_id: 2, station: 'B', route_name: '002', dsp_name: 'X' }];
  assert.deepEqual(filteredRoutes(routes, '002', 'A').matches.map(r => r.route_id), [2]);
  assert.deepEqual(filteredRoutes(routes, '002', 'A', null, () => true).matches, []);
  assert.deepEqual(filteredRoutes(routes, '', 'A', null, r => r.route_id === 2).matches, []);
});

test('filtered palette colors use focused and dimmed transforms', () => {
  const p = feature(1, 1.6).properties;
  for (const mode of ['route', 'dsp', 'station']) {
    const base = (selection, f) => polygonStyle(p, selection, mode, null, null, undefined, undefined, f);
    assert.equal(base(clearSelection(), filter('160')).fillColor, base(selectRoute(1), null).fillColor);
    assert.equal(base(clearSelection(), filter('220')).fillColor, base(selectRoute(2), null).fillColor);
  }
});

test('DSP and station keys count routes, preserve null separately from company names and apply scope', () => {
  const routes = [{ route_id: 1, station: 'A', dsp_name: 'A-none' },
    { route_id: 2, station: 'B', dsp_name: null }, { route_id: 3, station: 'B', dsp_name: 'B-none' }];
  const dsp = createFilterIndex(routes, [], 'dsp');
  assert.deepEqual(dsp.counts(), new Map([['none', 2], [null, 1]]));
  assert.deepEqual(dsp.counts({ station: 'B' }), new Map([[null, 1], ['none', 1]]));
  assert.equal(dsp.matchesRoute(routes[2], { mode: 'dsp', keys: new Set(['none']) }), true);
  assert.equal(matchesFeature(routes[1], { mode: 'dsp', keys: new Set(['none']) }), false);
  const station = createFilterIndex(routes, [], 'station');
  assert.deepEqual(station.counts(), new Map([['A', 1], ['B', 2]]));
  assert.equal(station.matchesRoute(routes[0], { mode: 'station', keys: new Set(['B']) }), false);
});
