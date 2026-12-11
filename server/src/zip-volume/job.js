import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { connectDb } from '../db/connection.js';
import { writeFileAtomic } from '../store/atomic-file.js';
import { createLarkClient, LarkError } from '../quotations/lark-client.js';
import { columnLetters } from '../quotations/lark-sync.js';
import { readZipVolumeConfig } from './config.js';
import { parseZipVolumeSheet } from './parse.js';
import { upsertZipVolumes } from './db.js';

export async function fetchZipVolumeSheet({ config, larkClient }) {
  const node = await larkClient.getWikiNode(config.wikiToken);
  if (node.objType !== 'sheet') throw new LarkError('wiki_node', 'not_sheet');
  const sheet = (await larkClient.querySheets(node.objToken)).find(item => item.sheetId === config.sheetId);
  if (!sheet) throw new LarkError('sheet_query', 'not_found');
  if (sheet.rowCount > 10000) throw new LarkError('sheet_query', 'sheet_too_large');
  if (!Number.isSafeInteger(sheet.rowCount) || sheet.rowCount < 1) throw new LarkError('sheet_query', 'unexpected');
  const { values } = await larkClient.readValues(node.objToken,
    `${config.sheetId}!A1:${columnLetters(sheet.columnCount)}${sheet.rowCount}`);
  return parseZipVolumeSheet(values);
}

export async function runZipVolumeSync({ env = process.env, runtimeDir, connect = connectDb,
  larkClientFactory = createLarkClient, now = () => new Date(), dryRun = false } = {}) {
  const started_at = new Date(now()).toISOString();
  let config, summary, parsed, client;
  try { config = readZipVolumeConfig(env); }
  catch { summary = { result: 'config_invalid', stage: 'config' }; }
  if (config && !config.enabled) return { result: 'disabled' };
  if (!summary && !dryRun && !env.NC_DB_QUOTATION_URL) summary = { result: 'write_role_missing', stage: 'config' };
  if (!summary) {
    try {
      parsed = await fetchZipVolumeSheet({ config, larkClient: larkClientFactory({ apiBase: config.apiBase,
        appId: config.appId, appSecret: config.appSecret }) });
      summary = { result: parsed.result === 'header_invalid' ? 'header_invalid' : 'completed',
        stage: parsed.result === 'header_invalid' ? 'parse' : null, counts: { ...parsed.counts },
        rejected: parsed.rejected, warning_count: parsed.warnings.length,
        report_dates: [...new Set(parsed.rows.map(row => row.report_date))].slice(0, 10) };
    } catch (error) {
      summary = { result: 'fetch_failed', stage: error instanceof LarkError ? error.stage : 'fetch',
        errorKind: error instanceof LarkError ? error.kind : 'unexpected',
        httpStatus: error instanceof LarkError ? error.httpStatus ?? null : null,
        larkCode: error instanceof LarkError ? error.larkCode ?? null : null };
    }
  }
  if (summary.result === 'completed' && !dryRun) {
    try {
      client = await connect('NC_DB_QUOTATION_URL', { env });
      Object.assign(summary.counts, await upsertZipVolumes(client, parsed.rows));
      if (parsed.rejected.length) summary.result = 'partial';
    } catch (error) {
      summary.result = 'db_failed'; summary.stage = 'database';
      summary.db_code = /^[A-Z0-9]{5}$/.test(error?.code ?? '') ? error.code : null;
    } finally { await client?.end().catch(() => {}); }
  }
  if (!dryRun) {
    const filename = path.join(runtimeDir, 'zip-volume-sync-status.json');
    let previous;
    try { previous = JSON.parse(await readFile(filename, 'utf8')); } catch { previous = null; }
    const attempt = { started_at, finished_at: new Date(now()).toISOString(), result: summary.result,
      stage: summary.stage ?? null, error_kind: summary.errorKind ?? null, http_status: summary.httpStatus ?? null,
      lark_code: summary.larkCode ?? null, db_code: summary.db_code ?? null, report_dates: summary.report_dates ?? [],
      counts: summary.counts ?? {}, rejected_count: summary.rejected?.length ?? 0, warning_count: summary.warning_count ?? 0 };
    await writeFileAtomic(filename, JSON.stringify({ schema_version: 1, last_attempt: attempt,
      last_success: ['completed', 'partial'].includes(summary.result) ? attempt : previous?.last_success ?? null }));
  }
  return summary;
}
