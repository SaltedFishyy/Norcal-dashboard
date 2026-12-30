import test from 'node:test';
import assert from 'node:assert/strict';
import { transformRouteDetail } from '../src/transform/route-detail.js';
import { SchemaError } from '../src/transform/route-profile.js';

const metadata = { station: 'MOCK', routeId: 1, fetchedAt: '2026-12-10T12:00:00Z' };
const input = (rows, capacity) => ({
  contentBody: { data: rows }, headerBody: { data: { roadAreaName: 'MOCK-001', postalCodeNum: rows.length } },
  ...(capacity === undefined ? {} : { capacityBody: { data: capacity } }),
});
const transform = (rows, capacity) => transformRouteDetail(input(rows, capacity), metadata).route;
const throwsDuplicate = (fn, message) => assert.throws(fn, (error) => error instanceof SchemaError && error.message === message);

test('identical ZIP rows retain first raw row and order, including reordered nested keys', () => {
  const first = { postalCode: '00123', extra: { a: 1, b: [{ x: 2, y: 3 }] } };
  const duplicate = { extra: { b: [{ y: 3, x: 2 }], a: 1 }, postalCode: '00123' };
  const route = transform([first, { postalCode: '00456' }, duplicate, { postalCode: '00789' }]);
  assert.deepEqual(route.zips.map((zip) => zip.postal_code), ['00123', '00456', '00789']);
  assert.strictEqual(route.zips[0].raw, first);
  assert.deepEqual(route.parse_errors, [{ field: 'zip_count' }]);
});

test('different ZIP rows still fail, including nested values, keys and array order', () => {
  const first = { postalCode: '00123', extra: { values: [1, 2], flag: true } };
  for (const extra of [{ values: [1, 3], flag: true }, { values: [1, 2] },
    { values: [1, 2], flag: true, added: null }, { values: [2, 1], flag: true }]) {
    throwsDuplicate(() => transform([first, { postalCode: '00123', extra }]), 'Route 内 ZIP 重复');
  }
  const route = transform([{ postalCode: null }, { postalCode: null }, { postalCode: '' }, { postalCode: '' }]);
  assert.equal(route.zips.length, 4);
});

test('ZIP rows differing only in postalCodeTag retain first rows and match header count', () => {
  const first = ['00123', '00456', '00789', '00012'].map((postalCode) => ({ postalCode, postalCodeTag: '0', experiencedPph: 10 }));
  const rows = [...first, ...first.map((row) => ({ ...row, postalCodeTag: '1' }))];
  const data = input(rows);
  data.headerBody.data.postalCodeNum = 4;
  const { route, warnings } = transformRouteDetail(data, metadata);
  assert.deepEqual(route.zips.map((zip) => zip.postal_code), first.map((row) => row.postalCode));
  assert.deepEqual(route.zips.map((zip) => zip.postal_code_tag), ['0', '0', '0', '0']);
  route.zips.forEach((zip, index) => assert.strictEqual(zip.raw, first[index]));
  assert.equal(route.zip_count, 4);
  assert.equal(route.parse_errors.some(({ field }) => field === 'zip_count'), false);
  assert.equal(warnings.some(({ field }) => field === 'zip_count'), false);
});

test('ZIP rows with tag and other differences still fail', () => {
  const first = { postalCode: '00123', postalCodeTag: '0', experiencedPph: 10 };
  for (const duplicate of [{ ...first, postalCodeTag: '1', extra: null },
    { ...first, postalCodeTag: '1', experiencedPph: 11 }]) {
    throwsDuplicate(() => transform([first, duplicate]), 'Route 内 ZIP 重复');
  }
});

test('capacity duplicates merge for lookup while preserving raw rows and rejecting conflicts', () => {
  const first = { postalCode: '00123', receiptQty: 12.25, extra: { a: 1, b: 2 } };
  const duplicate = { extra: { b: 2, a: 1 }, receiptQty: 12.25, postalCode: '00123' };
  const capacity = [first, duplicate];
  const route = transform([{ postalCode: '00123' }], capacity);
  assert.equal(route.zips[0].pickup_volume_daily, 12.25);
  assert.strictEqual(route.capacity_raw, capacity);
  assert.deepEqual(route.capacity_raw, [first, duplicate]);
  throwsDuplicate(() => transform([{ postalCode: '00123' }], [first, { ...duplicate, receiptQty: 13 }]), '产能 ZIP 结构无效或重复');
  for (const invalid of [null, [], {}, { postalCode: '' }, { postalCode: 123 }]) {
    throwsDuplicate(() => transform([], [invalid]), '产能 ZIP 结构无效或重复');
  }
});
