import '../../web/i18n.js';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sortRows, routeVolume, zipVolume, decorateVolume, profileText } from '../../web/format.js';
import { mapText } from '../../web/map-text.js';

const makeNode = () => {
  const doc = { createElement: () => ({ ownerDocument: doc, children: [], append(child) { this.children.push(child); } }) };
  return doc.createElement('span');
};
test('ZV-T4 volume fields, nulls and sorting preserve old API fallback', () => {
  assert.equal(routeVolume({ total_volume: null, pickup_volume: 9 }), null);
  assert.equal(routeVolume({ pickup_volume: 9 }), 9);
  assert.equal(zipVolume({ zip_volume: null, pickup_volume_daily: 5 }), null);
  assert.equal(zipVolume({ pickup_volume_daily: 5 }), 5);
  const rows = [{ total_volume: 1, pickup_volume: 100 }, { pickup_volume: 2 }, { total_volume: null, pickup_volume: 50 }];
  assert.deepEqual(sortRows(rows, { key: 'pickup_volume', dir: 'desc' }), [rows[1], rows[0], rows[2]]);
});
test('ZV-T4 source badges, report date and untrusted text', () => {
  const zip = makeNode(); decorateVolume(zip, 1, 'dms', null, true);
  assert.equal(zip.children[0].textContent, 'DMS'); assert.equal(zip.children[0].title, '日报中无此邮编，显示 DMS 领件量');
  const route = makeNode(); decorateVolume(route, 1, 'mixed');
  assert.equal(route.children[0].className, 'volume-source volume-source--mixed');
  assert.equal(route.children[0].textContent, '部分 DMS'); assert.equal(route.children[0].title, '部分邮编日报中没有，用 DMS 领件量补足');
  const dms = makeNode(); decorateVolume(dms, 1, 'dms'); assert.equal(dms.children[0].title, '日报不可用，显示 DMS 领件量');
  assert.equal(dms.children[0].className, 'volume-source volume-source--dms');
  const report = makeNode(); decorateVolume(report, 0, 'daily_report', '<img src=x>');
  assert.equal(report.title, '日报 <img src=x>'); assert.equal(report.children.length, 0);
  const unsafe = makeNode(); decorateVolume(unsafe, 1, '<img src=x>', '<img src=x>'); assert.equal(unsafe.children.length, 0);
  const empty = makeNode(); decorateVolume(empty, null, 'dms'); assert.equal(empty.children.length, 0);
});
test('ZV-T4 current labels and historical label', async () => {
  assert.equal(profileText.volume, '总单量'); assert.equal(profileText.pickupDaily, '总单量');
  assert.equal(mapText.pickupVolume, '总单量'); assert.equal(mapText.pickupDaily, '总单量');
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<option value="pickup_volume:desc"[^>]*>总单量 多→少<\/option>/);
  assert.match(html, /<option value="pickup_volume:asc"[^>]*>总单量 少→多<\/option>/);
  const detail = await readFile(new URL('../../web/route-detail.js', import.meta.url), 'utf8');
  assert.match(detail, /\['pickup_volume', '领件量（DMS）'\]/);
});
