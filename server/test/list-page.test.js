import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { normalizeListPage } from '../src/transform/list-page.js';
import { transformRoutePortrait } from '../src/transform/route-profile.js';
import { validateStationList } from '../bin/dms-scrape-stations.js';
import { CaptureError } from '../src/dms/portrait-page.js';
import { record } from './multi-station-fixtures.js';

test('normalizes only safe decimal strings without mutating the input', () => {
  const body = { data: { total: '8', size: '100', current: '1', pages: '0', records: [] } };
  const result = normalizeListPage(body);
  assert.deepEqual(result.data, { total: 8, size: 100, current: 1, pages: '0', records: [] });
  assert.notEqual(result, body); assert.notEqual(result.data, body.data);
  assert.equal(body.data.total, '8');
  for (const value of [8, -1, 1.5, 'abc', '-1', '1.5', ' 8', '', null, '9007199254740993']) {
    assert.equal(normalizeListPage({ data: { total: value } }).data.total, value);
  }
  for (const value of [null, undefined, 1, 'body', [], { data: null }, { data: [] }]) {
    assert.equal(normalizeListPage(value), value);
  }
});

test('station validation stays strict after normalization', () => {
  const body = { success: true, data: { records: [record('SFO01', 1)], total: '1', current: '1', size: '100' } };
  assert.doesNotThrow(() => validateStationList(normalizeListPage(body), 'SFO01', { pageNumber: 1 }));
  assert.throws(() => validateStationList(normalizeListPage({ ...body, data: { ...body.data, total: 'abc' } }), 'SFO01', { pageNumber: 1 }), CaptureError);
});

test('route portrait transform accepts normalized pagination', async () => {
  const body = JSON.parse(await fs.readFile(new URL('./fixtures/route-portrait-pagination.json', import.meta.url), 'utf8'));
  body.data.total = String(body.data.total);
  const result = transformRoutePortrait(normalizeListPage(body), { station: 'SFO01', fetchedAt: '2026-09-30T12:00:00Z' });
  assert.equal(result.stationSnapshot.rows.length, 3);
});

test('V2 list normalizes rows without overwriting records', () => {
  assert.deepEqual(normalizeListPage({ data: { list: [1] } }).data, { records: [1] });
  assert.deepEqual(normalizeListPage({ data: { records: [2], list: [1] } }).data, { records: [2] });
});
