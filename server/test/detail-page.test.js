import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDetailHeader, normalizeDetailContent, normalizeCapacityContent } from '../src/transform/detail-page.js';
import { transformRouteDetail } from '../src/transform/route-detail.js';
import { SchemaError, transformRoutePortrait } from '../src/transform/route-profile.js';

const name = '\u0042\u7ea7 \u4e2d';
const header = () => ({ data: { roadAreaName: 'Route', postalCodeNum: 1, roadAreaDifficultyName: name, roadAreaDifficultyCode: 2 } });
const content = () => ({ data: [{ postalCode: '94005', postalCodeTag: 0, postalCodeDifficultyName: name, postalCodeDifficultyCode: 2, experiencedDeliveredPph: 12, deliveryFailRate: 0.1, dnrRate: 0.2 }] });
const capacity = () => ({ data: [{ postalCode: '94005', receiptQty: '123.5' }] });

test('V2 detail bodies normalize without mutation and transform correctly', () => {
  const h = header(), c = content(), p = capacity();
  c.data.push({ ...c.data[0], postalCodeTag: 1 });
  const original = structuredClone([h, c, p]);
  const { route, warnings } = transformRouteDetail({ headerBody: normalizeDetailHeader(h), contentBody: normalizeDetailContent(c), capacityBody: normalizeCapacityContent(p) }, { station: 'S', routeId: 1, fetchedAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual([h, c, p], original);
  assert.deepEqual(warnings, []);
  assert.equal(route.zip_count, 1);
  assert.equal(route.route_difficulty, name);
  assert.equal(route.route_difficulty_code, '2');
  assert.equal(route.zips[0].postal_code_difficulty, name);
  assert.equal(route.zips[0].postal_code_tag, '0');
  assert.equal(route.zips[0].pickup_volume_daily, 123.5);
});

test('detail pair validation rejects mismatches, missing values and unknown codes', () => {
  for (const [n, code] of [[name, 1], [null, 2], [name, null], [undefined, 2], [name, undefined], [name, 7]]) {
    const h = header(); h.data.roadAreaDifficultyName = n; h.data.roadAreaDifficultyCode = code;
    const c = content(); c.data[0].postalCodeDifficultyName = n; c.data[0].postalCodeDifficultyCode = code;
    for (const fn of [() => normalizeDetailHeader(h), () => normalizeDetailContent(c)]) assert.throws(fn, (e) => e instanceof SchemaError && e.message === '\u96be\u5ea6\u540d\u79f0\u4e0e\u4ee3\u7801\u4e0d\u4e00\u81f4');
  }
  const h = header(); h.data.roadAreaDifficultyName = null; h.data.roadAreaDifficultyCode = null;
  assert.equal(normalizeDetailHeader(h).data.roadAreaDifficulty, null);
  const c = content(); c.data[0].postalCodeDifficultyName = null; c.data[0].postalCodeDifficultyCode = null;
  assert.equal(normalizeDetailContent(c).data[0].postalCodeDifficulty, null);
  delete c.data[0].experiencedDeliveredPph;
  assert.throws(() => normalizeDetailContent(c), SchemaError);
  c.data[0].experiencedDeliveredPph = null;
  assert.equal(normalizeDetailContent(c).data[0].experiencedPph, null);
});

test('old shapes and invalid rows pass through; capacity converts decimal strings only', () => {
  const oldHeader = { data: { roadAreaDifficulty: name, roadAreaDifficultyCode: '2' } };
  const oldContent = { data: [{ postalCodeDifficulty: name }, null, 3] };
  assert.equal(normalizeDetailHeader(oldHeader), oldHeader);
  assert.equal(normalizeDetailContent(oldContent), oldContent);
  const input = { data: [null, 3, { receiptQty: null }, { receiptQty: '-1' }, { receiptQty: '1e2' }, { receiptQty: '10' }] };
  const result = normalizeCapacityContent(input);
  assert.deepEqual(result.data, [null, 3, { receiptQty: null }, { receiptQty: '-1' }, { receiptQty: '1e2' }, { receiptQty: 10 }]);
  assert.equal(input.data[5].receiptQty, '10');
});

test('V2 list missing difficulty fields do not produce missing-source errors; old rows still do', () => {
  const base = { roadAreaId: 1, roadAreaName: 'R', transitStationName: 'S', postalCodeList: null, postalCodeNum: 0, roadAreaDifficultyManual: null };
  const run = (row) => transformRoutePortrait({ success: true, data: { records: [row], total: 1 } }, { station: 'S', fetchedAt: '2026-01-01T00:00:00Z' }).stationSnapshot.rows[0];
  for (const extra of [{ roadAreaDifficulty: 2 }, { roadAreaDifficulty: null, roadAreaDifficultyManual: 2 }, { roadAreaDifficulty: null, roadAreaDifficultyJumpCode: null }]) {
    const errors = run({ ...base, ...extra }).parse_errors;
    assert.ok(!errors.some((e) => ['route_difficulty_code', 'route_difficulty_manual'].includes(e.field) && e.reason === '\u6765\u6e90\u5b57\u6bb5\u7f3a\u5931'));
  }
  const errors = run({ ...base, roadAreaDifficulty: null }).parse_errors;
  assert.ok(errors.some((e) => e.field === 'route_difficulty_code'));
  assert.ok(errors.some((e) => e.field === 'route_difficulty_manual'));
});
