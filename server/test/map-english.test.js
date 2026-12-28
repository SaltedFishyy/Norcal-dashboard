import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../../web/i18n.js';
import { mapText, warehouseText, routeDifficultyText } from '../../web/map-text.js';
import { readFileSync } from 'node:fs';

test('map list heading is plural in English and column remains singular', () => {
  try {
    const html = readFileSync(new URL('../../web/map.html', import.meta.url), 'utf8');
    assert.match(html, /<h2 data-map-text="routes">线路<\/h2>/);
    assert.match(html, /<th scope="col" data-map-text="route">线路<\/th>/);
    setLanguage('zh'); assert.equal(mapText.routes, '线路'); assert.equal(mapText.route, '线路');
    setLanguage('en'); assert.equal(mapText.routes, 'Routes'); assert.equal(mapText.route, 'Route');
  } finally { setLanguage('zh'); }
});

test('map and warehouse translations preserve structure and produce English', () => {
  try {
    setLanguage('zh');
    const chinese = [mapText, warehouseText];
    setLanguage('en');
    const english = [mapText, warehouseText];
    function compare(zh, en) {
      assert.equal(typeof en, typeof zh);
      if (typeof zh === 'function') {
        for (const n of [1, 2]) {
          const args = zh === chinese[1].invalid ? [['Address', 'Station']] : [n, n, n];
          assert.doesNotMatch(String(en(...args)), /[\p{Script=Han}]/u);
        }
      } else if (zh && typeof zh === 'object') {
        assert.deepEqual(Object.keys(en), Object.keys(zh));
        for (const key of Object.keys(zh)) compare(zh[key], en[key]);
      } else if (typeof en === 'string') assert.doesNotMatch(en, /[\p{Script=Han}]/u);
    }
    chinese.forEach((value, index) => compare(value, english[index]));
    assert.equal(mapText.routeCount(1), '1 route');
    assert.equal(mapText.routeCount(2), '2 routes');
    assert.equal(mapText.filteredRouteCount(3, 40, 900), 'Showing 3 / 40 routes · 900 pcs');
    assert.equal(routeDifficultyText('A级 难'), 'A Hard');
    assert.equal(routeDifficultyText(null), '—');
  } finally { setLanguage('zh'); }
});
