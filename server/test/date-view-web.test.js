import test from 'node:test';
import assert from 'node:assert/strict';
import { readViewDate, withViewDate, withSelection, apiUrl, dateOptions, formatViewDate, syncNavLinks, pacificToday, pageLink } from '../../web/date-view.js';
import { createStaticReader, isStaticPath } from '../src/api/static-files.js';
import { fileURLToPath } from 'node:url';

test('DV shared dates validate calendar days and preserve URL context', async () => {
  assert.equal(pageLink('/map', { district: 'north cal', station: 'A', route: 12, date: '2026-11-08' }), '/map?district=north+cal&station=A&route=12&date=2026-11-08');
  assert.equal(pageLink('/map', { zip: '00001', station: null }), '/map?zip=00001');
  for (const value of ['', '?date=no', '?date=2026-02-29', '?date=2026-11-08&date=2026-11-09']) assert.equal(readViewDate(value), null);
  assert.equal(readViewDate('?date=2024-02-29'), '2024-02-29');
  assert.equal(withViewDate('/map?station=A&date=2026-11-08#zip', null), '/map?station=A#zip');
  assert.equal(withViewDate('/?district=x', '2026-11-08'), '/?district=x&date=2026-11-08');
  assert.equal(apiUrl('/api/route-profiles', { station: 'A' }, null), '/api/route-profiles?station=A');
  assert.equal(apiUrl('/api/route-details', { route_id: 1 }, '2026-11-08'), '/api/route-details?route_id=1&date=2026-11-08');
  assert.equal(formatViewDate('2026-11-08'), '11/08');
  const year = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric' }).format(new Date());
  assert.deepEqual(dateOptions([{ day: `${year}-11-08`, has_data: false }, { day: '2000-01-01', has_data: true }]), [
    { value: '', label: '最新（2000/01/01）' }, { value: '2000-01-01', label: '2000/01/01' }]);
  const link = { href: '/map?station=A', getAttribute() { return this.href; }, setAttribute(_, value) { this.href = value; } };
  syncNavLinks({ querySelectorAll: () => [link] }, '2026-11-08');
  assert.equal(link.href, '/map?station=A&date=2026-11-08');
  assert.ok(isStaticPath('/date-view.js'));
  const asset = await createStaticReader(fileURLToPath(new URL('../../web', import.meta.url)))('/date-view.js');
  assert.match(asset.contentType, /javascript/);
  assert.match(asset.body.toString(), /export function readViewDate/);
});


test('CH-T1 shared web Pacific today preserves day and year boundaries', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-01T05:00:00Z') });
  for (const [iso, expected] of [
    ['2027-01-01T05:00:00Z', '2026-12-31'],
    ['2027-01-01T08:00:00Z', '2027-01-01'],
    ['2026-11-16T07:30:00Z', '2026-11-15'],
    ['2026-07-01T06:30:00Z', '2026-06-30'],
    ['2026-07-01T07:00:00Z', '2026-07-01'],
  ]) {
    t.mock.timers.setTime(new Date(iso).getTime());
    assert.match(pacificToday(), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(pacificToday(), expected);
    const year = expected.slice(0, 4);
    assert.equal(dateOptions([{ day: `${year}-01-01` }])[1].label, '01/01');
    assert.equal(dateOptions([{ day: `${Number(year) - 1}-01-01` }])[1].label, `${Number(year) - 1}/01/01`);
  }
});

test('date options filter empty days and preserve only the selected empty date', t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-17T12:00:00Z') });
  const days = [
    { day: '2026-12-16', has_data: true }, { day: '2026-12-15', has_data: false },
    { day: '2026-12-14', has_data: true }, { day: '2025-12-31', has_data: true },
  ];
  assert.deepEqual(dateOptions(days), [
    { value: '', label: '最新（12/16）' }, { value: '2026-12-16', label: '12/16' },
    { value: '2026-12-14', label: '12/14' }, { value: '2025-12-31', label: '2025/12/31' },
  ]);
  assert.deepEqual(dateOptions(days, '2026-12-15').map(item => item.value), ['', '2026-12-16', '2026-12-15', '2026-12-14', '2025-12-31']);
  assert.equal(dateOptions(days, '2026-12-15')[2].label, '12/15（空）');
  assert.equal(dateOptions(days, '2026-12-14').filter(item => item.value === '2026-12-14').length, 1);
  assert.equal(dateOptions(days, '2027-01-01')[1].label, '2027/01/01（空）');
  assert.deepEqual(dateOptions([{ day: '2026-12-15', has_data: false }]), [{ value: '', label: '最新' }]);
  assert.equal(dateOptions([{ day: '2025-12-31', has_data: true }])[0].label, '最新（2025/12/31）');
});

test('selection URL preserves context and handles relative and absolute URLs', () => {
  assert.equal(withSelection('/map?district=old&station=A&date=2026-11-08#zip', { district: 'new', station: 'B' }), '/map?district=new&station=B&date=2026-11-08#zip');
  assert.equal(withSelection('https://example.com/?station=A&route=1#top', { district: 'new', station: null }), 'https://example.com/?route=1&district=new#top');
  assert.equal(withSelection('/map?district=x&station=A', { district: 'x', station: '' }), '/map?district=x');
});
