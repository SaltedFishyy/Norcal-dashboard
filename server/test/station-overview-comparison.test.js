import '../../web/i18n.js';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import { createOverviewComparison, renderStationOverview, updateStationComparison, summarizeRows } from '../../web/station-overview.js';

const days = [{ day: '2026-12-24', has_data: true }, { day: '2026-12-23', has_data: false }, { day: '2026-12-22', has_data: true }];
const row = (station, pickup_volume, pph, dsp_name = 'A') => ({ station, pickup_volume, total_volume: 9999, pph, dsp_name });
const selection = { district: 'N', station: 'A', date: null };
const data = { fetched_at: '2026-12-24T20:00:00Z', rows: [row('A', 120, 24), row('A', 80, 16)] };

test('latest uses pickup volumes and previous data day, reuses rows for DSP and return', async () => {
  let calls = 0;
  const cache = createOverviewComparison(async (station, day) => { calls++; assert.equal(station, 'A'); assert.equal(day, '2026-12-22'); return { rows: [row('A', 100, 20)] }; });
  await cache.load(selection, data, days);
  const result = cache.comparison(data, null);
  assert.equal(result.volume, 1); assert.equal(result.pph, 0); assert.equal(result.routes, 1);
  assert.equal(cache.comparison(data, 'missing'), null);
  await cache.load(selection, data, days); assert.equal(calls, 1);
  const original = globalThis.document;
  globalThis.document = { createElement: () => ({ children: [], style: {}, append(...nodes) { this.children.push(...nodes); }, replaceChildren(...nodes) { this.children = nodes; this.textContent = nodes.map(node => node.textContent || '').join(''); }, setAttribute() {} }) };
  try {
    const view = renderStationOverview({ summary: summarizeRows(data.rows) });
    updateStationComparison(view, result);
    assert.equal(view.notes.volume.textContent, 'DMS 领件量 ↑ 100.0% · 较 12/22');
    assert.equal(view.notes.pph.textContent, '持平 · 较 12/22');
    assert.equal(view.notes.routes.textContent, '较 12/22 +1 条');
  } finally { if (original === undefined) delete globalThis.document; else globalThis.document = original; }
});

test('all stations compare identical eligible station sets and list exclusions', async () => {
  const cache = createOverviewComparison(async code => ({ rows: code === 'A' ? [row('A', 100, 20)] : [] }));
  const all = { all: true, stations: [ { code: 'A', status: 'ok', fetched_at: data.fetched_at }, { code: 'B', status: 'ok', fetched_at: '2026-12-23T20:00:00Z' }, { code: 'C', status: 'ok', fetched_at: data.fetched_at } ], rows: [row('A', 200, 20), row('B', 900, 20), row('C', 800, 20)] };
  await cache.load({ ...selection, station: null }, all, days);
  assert.equal(cache.comparison(all, null).volume, 1);
  assert.deepEqual(cache.comparison(all, null).excluded, ['B', 'C']);
  const historical = { ...selection, station: null, date: '2026-12-24' };
  await cache.load(historical, all, days); assert.deepEqual(cache.comparison(all, null).excluded, ['B', 'C']);
});

test('late responses are ignored, failures can retry and stale latest is excluded', async () => {
  let resolve, calls = 0;
  const cache = createOverviewComparison(() => { calls++; if (calls === 1) return new Promise(r => { resolve = r; }); if (calls === 2) throw Error('offline'); return Promise.resolve({ rows: [row('A', 100, 20)] }); });
  const old = cache.load(selection, data, days);
  cache.reset();
  const failed = cache.load({ ...selection, station: 'B' }, data, days);
  resolve({ rows: [row('A', 100, 20)] });
  await old; await failed; assert.equal(cache.comparison(data, null), null);
  await cache.load({ ...selection, station: 'B' }, data, days); assert.ok(cache.comparison(data, null));
  cache.reset();
  await cache.load(selection, { ...data, fetched_at: '2026-12-23T20:00:00Z' }, days);
  assert.equal(cache.comparison(data, null), null);
});
