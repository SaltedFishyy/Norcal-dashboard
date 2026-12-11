import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVolumeIndex, zipVolume, routeVolume } from '../src/zip-volume/index.js';

test('ZV-T3 volume freshness, station isolation and route sources', () => {
  const rows = [{ report_date: '2026-12-08', station_code: 'ABC01', postal_code: '12345', total_pieces: 10 },
    { report_date: '2026-12-08', station_code: 'ABC01', postal_code: '12346', total_pieces: 0 }];
  const index = buildVolumeIndex(rows, { today: '2026-12-10' });
  assert.ok(buildVolumeIndex(rows, { today: '2026-12-08' }));
  assert.equal(buildVolumeIndex(rows, { today: '2026-12-11' }), null);
  assert.equal(buildVolumeIndex([], { today: '2026-12-10' }), null);
  assert.deepEqual(zipVolume(index, 'ABC01', '12345', 3), { zip_volume: 10, zip_volume_source: 'daily_report', zip_volume_report_date: '2026-12-08' });
  assert.equal(zipVolume(index, 'XYZ01', '12345', 3).zip_volume, 3);
  assert.equal(zipVolume(index, 'XYZ01', '12345', null).zip_volume, null);
  const zips = [{ postal_code: '12347', pickup_volume_daily: 4 }];
  assert.deepEqual(routeVolume(index, 'ABC01', ['12345', '12346'], zips, 99), { total_volume: 10, total_volume_source: 'daily_report', total_volume_report_date: '2026-12-08' });
  assert.deepEqual(routeVolume(index, 'ABC01', ['12345', '12347'], zips, 99), { total_volume: 14, total_volume_source: 'mixed', total_volume_report_date: '2026-12-08' });
  assert.deepEqual(routeVolume(null, 'ABC01', ['12347'], zips, 99), { total_volume: 4, total_volume_source: 'dms', total_volume_report_date: null });
  assert.equal(routeVolume(null, 'ABC01', [], [], 99).total_volume, 99);
  assert.deepEqual(routeVolume(null, 'ABC01', [], [], null), { total_volume: null, total_volume_source: null, total_volume_report_date: null });
});
import { centralFixture } from './central-db-fixtures.js';
import { createJsonDataSource } from '../src/store/data-source.js';
import { openDateApi } from './date-view-api.test.js';

test('ZV-T3 API current report, history and read failure', async t => {
  const fixture = await centralFixture(t), json = createJsonDataSource(fixture);
  const source = { ...json, source: 'db', atDay: () => json,
    readCurrentFirstPrices: async () => [],
    readZipDailyVolumes: async () => [{ report_date: '2026-11-11', station_code: 'AAA01', postal_code: '00123', total_pieces: 321 }, { report_date: '2026-11-11', station_code: 'AAA01', postal_code: '00002', total_pieces: 100 }] };
  const get = await openDateApi(t, { ...fixture, dataSource: source });
  for (const path of ['/api/route-profiles?station=AAA01', '/api/route-details?route_id=1',
    '/api/route-map?station=AAA01', '/api/route-map/zip?postal_code=00123', '/api/route-map/district?district=mock']) {
    const current = await get(path), history = await get(`${path}&date=2026-11-10`);
    assert.equal(current.status, 200); assert.equal(history.status, 200);
    assert.match(JSON.stringify(current.body), /daily_report/);
    assert.doesNotMatch(JSON.stringify(history.body), /daily_report|mixed/);
  }
  const failed = await openDateApi(t, { ...fixture, dataSource: { ...source, readZipDailyVolumes: async () => { throw Error('private'); } } });
  const result = await failed('/api/route-map?station=AAA01');
  assert.equal(result.status, 200); assert.doesNotMatch(JSON.stringify(result.body), /daily_report|private/);
});

test('ZV-T3 profiles remain available when route details fail', async t => {
  const fixture = await centralFixture(t), json = createJsonDataSource(fixture);
  const source = { ...json, source: 'db', readCurrentFirstPrices: async () => [],
    readZipDailyVolumes: async () => [{ report_date: '2026-11-11', station_code: 'AAA01', postal_code: '00123', total_pieces: 321 }],
    readRouteDetailsForMap: async () => { throw new Error('private detail failure'); } };
  const get = await openDateApi(t, { ...fixture, dataSource: source });
  const result = await get('/api/route-profiles?station=AAA01');
  const snapshot = await json.getStationSnapshot('AAA01');
  assert.equal(result.status, 200);
  assert.doesNotMatch(JSON.stringify(result.body), /private detail failure/);
  for (const row of result.body.rows) {
    const original = snapshot.rows.find(item => item.route_id === row.route_id);
    for (const [key, value] of Object.entries(original)) {
      if (key !== 'raw') assert.deepEqual(row[key], value);
    }
    assert.equal(row.total_volume, row.postal_codes.includes('00123') ? 321 : row.pickup_volume);
  }
});

import { createTestDb, dbSkip } from './db-helpers.js';
import { createDbDataSource } from '../src/db/db-data-source.js';

test('ZV-T3 reader returns report date and volume with stable types', { skip: dbSkip }, async t => {
  const db = await createTestDb(t);
  await db.quotation.query("INSERT INTO zip_daily_volumes (report_date, station_code, postal_code, total_pieces) VALUES ('2026-12-09', 'ABC01', '00123', 42)");
  const source = createDbDataSource({ schema: db.schema, env: { NC_DB_READER_URL: process.env.NC_TEST_DB_READER_URL } });
  t.after(() => source.close());
  assert.deepEqual(await source.readZipDailyVolumes(), [{ report_date: '2026-12-09', station_code: 'ABC01', postal_code: '00123', total_pieces: 42 }]);
});
