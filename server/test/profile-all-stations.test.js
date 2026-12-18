import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeProfiles, rowKey } from '../../web/profile-all-stations.js';

test('PAS-T1 merge preserves order, partial errors and oldest timestamp', () => {
  const data = mergeProfiles([
    { code: 'A', data: { rows: [{ station: 'A', route_id: 1 }], total: 1, fetched_at: '2026-12-02T00:00:00Z' } },
    { code: 'B' },
    { code: 'C', data: { rows: [], total: 0, empty: true, fetched_at: '2026-12-01T00:00:00Z' } },
  ]);
  assert.equal(data.fetched_at, '2026-12-01T00:00:00Z');
  assert.equal(data.total, 1); assert.equal(data.empty, false);
  assert.deepEqual(data.stations.map(s => s.status), ['ok', 'error', 'empty']);
  assert.equal(rowKey(data.rows[0], true), 'A:1'); assert.equal(rowKey(data.rows[0], false), '1');
  assert.equal(mergeProfiles([{ code: 'A', data: { rows: [], total: 0, empty: true } }]).empty, true);
  assert.equal(mergeProfiles([{ code: 'A' }]).empty, false);
});
import { profileGroups } from '../../web/profile-all-stations.js';
import { sortRows } from '../../web/format.js';

test('PAS-T2 groups in station order, sorts within groups and hides filtered statuses', () => {
  const stations = [{ code: 'B', status: 'ok' }, { code: 'A', status: 'ok' }, { code: 'C', status: 'empty' }, { code: 'D', status: 'error' }];
  const rows = [{ station: 'A', route_name: 'Z' }, { station: 'B', route_name: 'Z' }, { station: 'B', route_name: 'A' }];
  const groups = profileGroups(stations, rows, sortRows, { key: 'name', dir: 'asc' }, false);
  assert.deepEqual(groups.map(group => group.code), ['B', 'A', 'C', 'D']);
  assert.deepEqual(groups[0].rows.map(row => row.route_name), ['A', 'Z']);
  assert.deepEqual(profileGroups(stations, rows.filter(row => row.station === 'A'), sortRows, { key: 'name', dir: 'asc' }, true).map(group => group.code), ['A']);
});
