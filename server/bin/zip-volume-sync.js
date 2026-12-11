import path from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { resolveRuntimeDir, checkRuntimeDir } from '../src/config.js';
import { runZipVolumeSync } from '../src/zip-volume/job.js';

export async function runZipVolumeCommand({ args = [], env = process.env, log = console.log, job = runZipVolumeSync } = {}) {
  if (args.some(arg => arg !== '--dry-run') || args.length > 1) {
    log(JSON.stringify({ result: 'invalid_arguments' })); return 1;
  }
  try {
    const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
    const runtimeDir = checkRuntimeDir(resolveRuntimeDir({ env, platform: process.platform, homedir: homedir(), repoRoot }), repoRoot).path;
    const summary = await job({ env, runtimeDir, dryRun: args.includes('--dry-run') });
    log(JSON.stringify({ result: summary.result, counts: summary.counts ?? {}, report_dates: summary.report_dates ?? [],
      rejected: (summary.rejected ?? []).slice(0, 10).map(({ sheetRow, reason }) => ({ sheetRow, reason })) }));
    return ['completed', 'partial', 'disabled'].includes(summary.result) ? 0 : 1;
  } catch { log(JSON.stringify({ result: 'sync_failed' })); return 1; }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await runZipVolumeCommand({ args: process.argv.slice(2) });
}
