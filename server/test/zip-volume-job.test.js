import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readZipVolumeConfig } from '../src/zip-volume/config.js';
import { runZipVolumeSync } from '../src/zip-volume/job.js';
import { createLarkClient, LarkError } from '../src/quotations/lark-client.js';
import { runZipVolumeCommand } from '../bin/zip-volume-sync.js';
import { runWorker } from '../bin/worker.js';
import { EventEmitter } from 'node:events';
import { createTestDb, dbSkip } from './db-helpers.js';

const env = { LARK_ZIP_VOLUME_WIKI_TOKEN: 'abcdefghij', LARK_ZIP_VOLUME_SHEET_ID: 'abc',
  LARK_APP_ID: 'id', LARK_APP_SECRET: 'SECRET-SENTINEL', LARK_QUOTATION_SPREADSHEET_TOKEN: 'quote',
  LARK_QUOTATION_SHEET_ID: 'sheet', NC_DB_QUOTATION_URL: 'SECRET-SENTINEL' };
const values = [['报表日期', '签出中心', '邮编', '总票数'], ['2026-12-09', 'ABQ01', '87144', '10']];
const fake = overrides => ({ getWikiNode: async () => ({ objToken: 'object', objType: 'sheet' }),
  querySheets: async () => [{ sheetId: 'abc', rowCount: 2, columnCount: 4 }],
  readValues: async () => ({ values }), ...overrides });

test('zip volume config and wiki client', async () => {
  assert.deepEqual(readZipVolumeConfig({}), { enabled: false });
  assert.deepEqual(readZipVolumeConfig({ LARK_ZIP_VOLUME_WIKI_TOKEN: 'x' }), { enabled: false });
  assert.throws(() => readZipVolumeConfig({ ...env, LARK_ZIP_VOLUME_WIKI_TOKEN: 'bad!' }), /^Error: Invalid LARK_ZIP_VOLUME_WIKI_TOKEN$/);
  assert.equal(JSON.stringify(readZipVolumeConfig(env)).includes('SECRET-SENTINEL'), false);
  let calls = 0;
  const client = createLarkClient({ apiBase: 'https://example.test', appId: 'id', appSecret: 'secret', fetchImpl: async url => {
    calls++;
    const body = url.includes('/auth/') ? { code: 0, tenant_access_token: 'token', expire: 3600 }
      : calls === 2 ? { code: 99991661 } : { code: 0, data: { node: { obj_token: 'obj', obj_type: 'sheet', title: 'title' } } };
    return { ok: true, status: 200, json: async () => body };
  } });
  assert.deepEqual(await client.getWikiNode('token'), { objToken: 'obj', objType: 'sheet', title: 'title' });
  assert.equal(calls, 4);
  const bad = createLarkClient({ apiBase: '', appId: '', appSecret: '', fetchImpl: async url => ({ ok: true, status: 200,
    json: async () => url.includes('/auth/') ? { code: 0, tenant_access_token: 'x', expire: 3600 } : { code: 0, data: {} } }) });
  await assert.rejects(bad.getWikiNode('x'), error => error.kind === 'unexpected');
});

test('zip volume job isolates failures and writes status', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zip-job-'));
  try {
    assert.deepEqual(await runZipVolumeSync({ env: {}, runtimeDir: dir }), { result: 'disabled' });
    await assert.rejects(readFile(path.join(dir, 'zip-volume-sync-status.json')));
    for (const override of [
      { getWikiNode: async () => ({ objType: 'doc' }) }, { querySheets: async () => [] },
      { querySheets: async () => [{ sheetId: 'abc', rowCount: 10001 }] },
      { getWikiNode: async () => { throw new LarkError('wiki_node', 'permission', 401); } },
    ]) {
      const result = await runZipVolumeSync({ env, runtimeDir: dir, larkClientFactory: () => fake(override), connect: () => { throw Error('should not connect'); } });
      assert.equal(result.result, 'fetch_failed');
    }
    const invalid = await runZipVolumeSync({ env, runtimeDir: dir, larkClientFactory: () => fake({ readValues: async () => ({ values: [[]] }) }) });
    assert.equal(invalid.result, 'header_invalid');
    let written = false;
    const connect = async () => ({ query: async sql => sql.startsWith('INSERT') ? { rows: written ? [] : [{ inserted: true }], rowCount: written ? 0 : (written = true, 1) } : {}, end: async () => {} });
    const run = () => runZipVolumeSync({ env, runtimeDir: dir, connect, larkClientFactory: () => fake() });
    assert.equal((await run()).counts.inserted, 1);
    assert.equal((await run()).counts.unchanged, 1);
    const failed = await runZipVolumeSync({ env, runtimeDir: dir, larkClientFactory: () => fake(), connect: async () => { throw Error('SECRET-SENTINEL'); } });
    assert.equal(failed.result, 'db_failed');
    const status = await readFile(path.join(dir, 'zip-volume-sync-status.json'), 'utf8');
    assert.equal(status.includes('SECRET-SENTINEL'), false);
    assert.equal(JSON.parse(status).last_success.result, 'completed');
    const dry = await runZipVolumeSync({ env, runtimeDir: dir, dryRun: true, larkClientFactory: () => fake(), connect: () => { throw Error('connected'); } });
    assert.equal(dry.counts.accepted, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('zip volume CLI validates arguments and exit codes', async () => {
  const lines = [];
  assert.equal(await runZipVolumeCommand({ args: ['--bad'], log: line => lines.push(line) }), 1);
  assert.equal(JSON.parse(lines[0]).result, 'invalid_arguments');
  assert.equal(await runZipVolumeCommand({ args: ['--dry-run'], log: () => {}, job: async ({ dryRun }) => ({ result: dryRun ? 'completed' : 'failed' }) }), 0);
});

test('zip volume Worker scheduling follows quotation and isolates exceptions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zip-worker-'));
  try {
    for (const interval of ['0', '5']) {
      const calls = [], logs = [], server = new EventEmitter();
      let runOnce;
      const code = await runWorker({ env: { DATA_SOURCE: 'db', RUNTIME_DATA_DIR: dir, NC_DB_READER_URL: 'postgres://mock@localhost/mock',
        LARK_QUOTATION_SYNC_MINUTES: interval }, log: line => logs.push(line), errorLog: () => {},
      setup: async () => ({ close: async () => {} }), start: async () => server,
      makeScheduler: options => { runOnce = options.runOnce; return { start() {}, stop() {} }; },
      syncJob: async () => { calls.push('quotation'); return { result: 'completed' }; },
      zipVolumeJob: async () => { calls.push('zip'); throw Error('SECRET-SENTINEL'); } });
      assert.equal(code, 0);
      if (interval === '0') assert.equal(runOnce, undefined);
      else {
        assert.deepEqual(await runOnce(), { result: 'completed' });
        assert.deepEqual(calls, ['quotation', 'zip']);
        assert.ok(logs.includes('{"zip_volume_sync":"failed"}'));
      }
      server.emit('close');
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('zip volume job writes and repeats against test database', { skip: dbSkip }, async t => {
  const db = await createTestDb(t);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zip-db-job-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const connect = async () => ({ query: (...args) => db.quotation.query(...args), end: async () => {} });
  const run = overrides => runZipVolumeSync({ env, runtimeDir: dir, connect, larkClientFactory: () => fake(overrides) });
  assert.equal((await run({ getWikiNode: async () => ({ objType: 'doc' }) })).result, 'fetch_failed');
  assert.equal((await db.quotation.query('SELECT count(*)::int AS n FROM zip_daily_volumes')).rows[0].n, 0);
  assert.equal((await run()).counts.inserted, 1);
  assert.equal((await run()).counts.unchanged, 1);
  assert.equal((await db.quotation.query('SELECT count(*)::int AS n FROM zip_daily_volumes')).rows[0].n, 1);
});
