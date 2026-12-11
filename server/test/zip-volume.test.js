import test from 'node:test';
import assert from 'node:assert/strict';
import { parseZipVolumeSheet } from '../src/zip-volume/parse.js';
import { upsertZipVolumes } from '../src/zip-volume/db.js';
import { createTestDb, dbSkip } from './db-helpers.js';

const header = ['报表日期','运行时间(PT)','签出中心','邮编','总票数','已妥投','异常件','妥投中','妥投率','异常率','主要DSP','主要DSP票数','DSP数'];
const example = ['2026-12-09','2026-12-09 17:41','ABQ01','87144','2751','1015','58','1678','0.368957','0.021083','ABQ-RWV','2751','1'];
test('ZV-T1 parse headers, values, validation and duplicates', () => {
  const input = [header.slice().reverse(), example.slice().reverse()];
  const copy = structuredClone(input), parsed = parseZipVolumeSheet(input);
  assert.deepEqual(input, copy);
  assert.equal(parsed.rows[0].total_pieces, 2751);
  assert.equal(parsed.rows[0].delivery_rate, 0.368957);
  assert.equal(parseZipVolumeSheet([header.slice(1)]).result, 'header_invalid');
  const invalid = [0, 2, 3, 4].map(index => { const row = example.slice(); row[index] = index === 0 ? '2026-02-30' : 'invalid'; return row; });
  const optional = example.slice(); optional[3] = '01234'; optional[5] = '-1';
  const conflict = example.slice(); conflict[4] = '1';
  const result = parseZipVolumeSheet([header, ...invalid, [], optional, example, example.slice(), conflict]);
  assert.equal(result.counts.blank, 1);
  assert.deepEqual(result.rejected.map(r => r.reason), ['report_date_invalid','station_code_invalid','postal_code_invalid','total_pieces_invalid','duplicate_conflict','duplicate_conflict','duplicate_conflict']);
  assert.equal(result.rows[0].delivered, null);
  assert.deepEqual(result.warnings, [{ sheetRow: 7, column: 'delivered' }]);
  assert.equal(parseZipVolumeSheet([header, example, example.slice()]).counts.duplicate, 1);
});

test('ZV-T1 migration permissions, latest view and transactional upsert', { skip: dbSkip }, async t => {
  const db = await createTestDb(t);
  const row = parseZipVolumeSheet([header, example]).rows[0];
  assert.deepEqual(await upsertZipVolumes(db.quotation, [row]), { inserted: 1, updated: 0, unchanged: 0 });
  assert.deepEqual(await upsertZipVolumes(db.quotation, [row]), { inserted: 0, updated: 0, unchanged: 1 });
  assert.deepEqual(await upsertZipVolumes(db.quotation, [{ ...row, total_pieces: 1 }]), { inserted: 0, updated: 1, unchanged: 0 });
  const before = (await db.quotation.query('SELECT * FROM zip_daily_volumes')).rows;
  await assert.rejects(upsertZipVolumes(db.quotation, [{ ...row, total_pieces: 3 }, { ...row, postal_code: '12345', total_pieces: -1 }]), { message: 'zip_volume_upsert_failed', code: '23514' });
  assert.deepEqual((await db.quotation.query('SELECT * FROM zip_daily_volumes')).rows, before);
  await upsertZipVolumes(db.quotation, [{ ...row, report_date: '2026-12-10' }]);
  assert.equal((await db.reader.query('SELECT * FROM v_zip_daily_volume_latest')).rows.length, 1);
  assert.equal((await db.reader.query('SELECT report_date::text FROM v_zip_daily_volume_latest')).rows[0].report_date, '2026-12-10');
  for (const sql of ['DELETE FROM zip_daily_volumes', 'TRUNCATE zip_daily_volumes']) await assert.rejects(db.quotation.query(sql), { code: '42501' });
  for (const role of ['reader','scraper','warehouse','district']) for (const sql of ['SELECT * FROM zip_daily_volumes', 'INSERT INTO zip_daily_volumes DEFAULT VALUES', 'UPDATE zip_daily_volumes SET total_pieces=1']) await assert.rejects(db[role].query(sql), { code: '42501' });
});
