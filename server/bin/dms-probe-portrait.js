import { leaveRouteDetail } from '../src/dms/route-detail-inline.js';
import path from 'node:path';
import { homedir } from 'node:os';
import * as fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseStationBatchConfig, stationRequestCap, stationListAllowance, resolveRuntimeDir, checkRuntimeDir, resolveStatePath, checkStatePath, parseBaseUrl } from '../src/config.js';
import { withPortraitPage, InterruptedError } from '../src/dms/portrait-page.js';
import { readCurrentStation, readHeaderOrigin, restoreHeaderOrigin, assertCurrentStation, switchStation } from '../src/dms/station-switch.js';
import { captureRouteDetailOnPage, closeRouteDetailModals } from '../src/dms/route-detail-page.js';
import { isListRequestPath } from '../src/dms/portrait-endpoints.js';
import { readPageState, responseShape, writeProbeDiagnostic } from '../src/dms/page-state.js';
import { validateStationList, guardRouteNameQuery } from '../src/batch/station-list.js';
import { explorePortrait } from '../src/dms/portrait-explore.js';
import { acquireScrapeLock } from '../src/batch/scrape-lock.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const safeError = error => ['NeedsLoginError', 'CircuitBreakerError', 'LoadLimitError', 'InterruptedError', 'StationSwitchError', 'StationMismatchError', 'CaptureError', 'SelectorError', 'DmsLanguageError', 'LockedError'].includes(error?.name) ? error.name : 'Error';
const safeIdentifier = value => value === undefined ? 'undefined' : value === null ? 'null' : ['string', 'number'].includes(typeof value) && /^(?:\d{1,8}|[A-Z]{3}\d{2})$/.test(String(value)) ? value : typeof value;
const commonStationId = rows => safeIdentifier(rows.length && rows.every(row => row.stationId != null && String(row.stationId) === String(rows[0].stationId)) ? rows[0].stationId : undefined);
const safeMessage = error => String(error?.message || '').split(/[\r\n]/, 1)[0].replace(/https?:\/\/\S+/gi, '').replace(/\b(?:token\s*=|bearer\b).*$/i, '').split(/[?#]/, 1)[0].slice(0, 100);
const safeValue = value => value === null || typeof value === 'number' || typeof value === 'string' && value.length <= 20 ? value : typeof value;

export function parseProbeArgs(args) {
  let station, click, headless = false, explore = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--station' && !station) station = args[++i];
    else if (args[i] === '--explore' && !explore) explore = true;
    else if (args[i] === '--click' && click === undefined) click = args[++i];
    else if (args[i] === '--headless' && !headless) headless = true;
    else throw new Error('Invalid arguments');
  }
  if (!/^[A-Z]{3}\d{2}$/.test(station || '')) throw new Error('Invalid station');
  if (click !== undefined) {
    const labels = click.split(',');
    const forbidden = /\u7f16\u8f91|\u5220\u9664|\u65b0\u589e|\u5bfc\u5165|\u5bfc\u51fa|\u8bbe\u7f6e|\u4fdd\u5b58|\u63d0\u4ea4|\u8def\u533a\u753b\u50cf|\u8fd4\u56de|\u5173\u95ed|\u53d6\u6d88|\u786e\u5b9a/;
    if (!explore || labels.length > 6 || labels.some(label => !label.trim() || label.length > 20 || forbidden.test(label))) throw new Error('Invalid arguments');
    click = labels;
  } else if (args.includes('--click')) throw new Error('Invalid arguments');
  return explore ? { station, headless, explore, ...(click ? { click } : {}) } : { station, headless };
}

export async function readDifficultyCells(page) {
  return page.evaluate(() => {
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const result = [];
    const seen = new Set();
    for (const table of document.querySelectorAll('.vxe-table, table')) {
      if (!visible(table)) continue;
      if (table.tagName === 'TABLE' && table.closest('.vxe-table')) continue;
      if (seen.has(table)) continue;
      seen.add(table);
      const headers = [...table.querySelectorAll('thead th')];
      const columns = headers.map((el, i) => (el.innerText || '').includes('\u96be') ? i : -1).filter(i => i >= 0);
      const nameIndex = headers.findIndex(el => (el.innerText || '').includes('\u8def\u533a'));
      for (const row of table.querySelectorAll('tbody tr')) {
        if (!visible(row)) continue;
        const cells = [...row.children];
        for (const index of columns) if (cells[index] && result.length < 100) result.push({ route_name: nameIndex < 0 ? null : (cells[nameIndex]?.innerText || '').trim().slice(0, 64), text: (cells[index].innerText || '').trim().slice(0, 40) });
      }
    }
    return result;
  });
}

export async function runProbe({ args = process.argv.slice(2), env = process.env, log = console.log, errorLog = console.error,
  sessionExists = fs.access, session = withPortraitPage, acquireLock = acquireScrapeLock, capture = captureRouteDetailOnPage,
  closeModals = closeRouteDetailModals, leaveDetail = leaveRouteDetail, switchTo = switchStation, readStation = readCurrentStation, readOrigin = readHeaderOrigin,
  restoreOrigin = restoreHeaderOrigin, assertStation = assertCurrentStation, readState = readPageState, readCells = readDifficultyCells,
  explore = explorePortrait, write = writeProbeDiagnostic, fileOps = fs, now = () => new Date(), signals = process } = {}) {
  let options, runtimeDir, release, context, origin, phase = 'config', stopReason = null, written = false;
  const controller = new AbortController(), interrupt = () => controller.abort();
  const record = { at: now().toISOString(), station: null, list: null, difficulty_cells: [], capture: null, state: null, events: [], requests_per_phase: { open: 0, switch: 0, list: 0, capture: 0, restore: 0 }, restored: false, stop_reason: null, stop_message: null, restore_reason: null };
  const mark = value => { phase = value; context?.pageDiagnostics?.events.mark(value); log(value); };
  const earlyFailure = async ({ page, pageDiagnostics }) => {
    if (context) return;
    record.state = page && !page.isClosed?.() ? await readState(page) : null;
    if (record.state) { delete record.state.content_text; delete record.state.tabs; }
    await pageDiagnostics?.events?.settle?.();
    record.events = (pageDiagnostics?.events?.snapshot() ?? []).map(({ message, ...event }) => event);
    record.requests_per_phase = pageDiagnostics?.events?.requestsPerPhase?.() ?? record.requests_per_phase;
  };
  signals.on('SIGINT', interrupt);
  try {
    options = parseProbeArgs(args); record.station = options.station;
    const config = parseStationBatchConfig(env), paths = { env, platform: process.platform, homedir: homedir(), repoRoot };
    runtimeDir = checkRuntimeDir(resolveRuntimeDir(paths), repoRoot).path;
    const auth = checkStatePath(resolveStatePath(paths), repoRoot).path, baseUrl = parseBaseUrl(env.DMS_BASE_URL).href;
    release = await acquireLock({ runtimeDir, trigger: 'cli', startedAt: record.at });
    await sessionExists(auth);
    mark('open');
    await session({ statePath: auth, baseUrl, globalStationMode: true, batch: true, strictStationFilter: false, headless: options.headless,
      maxListRequests: config.maxListRequests, maxDetailRequests: config.maxDetailRequests, maxProdApiRequests: config.batchMax,
      listRequestPath: isListRequestPath, needsLoginOn401: true, signal: controller.signal, log: () => {}, onEarlyFailure: earlyFailure }, async shared => {
      context = shared;
      try {
        origin = await readOrigin(context); context.beginStation(config.stationBase);
        mark('switch'); await switchTo(context, options.station); await assertStation(context, options.station);
        mark('list'); const listContext = await context.queryStation(options.station);
        let body = listContext.body; validateStationList(body, options.station, { pageNumber: 1 }); await assertStation(context, options.station);
        const total = body.data.total; context.setStationCap(stationRequestCap(total, config), { listAllowance: stationListAllowance(total) }); log(`list ${total}`);
        const rows = [...body.data.records];
        const address = rows[0]?.receiveAddressType?.[0];
        record.list = { total, rows: rows.map(row => ({ route_id: row.roadAreaId, roadAreaDifficulty: safeValue(row.roadAreaDifficulty), roadAreaDifficultyManual: safeValue(row.roadAreaDifficultyManual), roadAreaDifficultyJumpCode: safeValue(row.roadAreaDifficultyJumpCode) })), station_filter: { kind: listContext.stationFilter?.kind ?? 'other', value: safeIdentifier(listContext.stationFilter?.value) }, station_id: commonStationId(rows),
          receiveAddressType: address && typeof address === 'object' && !Array.isArray(address) ? Object.fromEntries(Object.keys(address).slice(0, 60).map(key => [key, ['typeCode', 'typeName'].includes(key) ? safeValue(address[key]) : address[key] === null ? 'null' : typeof address[key]])) : null };
        record.difficulty_cells = await readCells(context.page);
        let restoreList;
        if (rows.length) {
          const queryName = listContext.queryRouteName;
          listContext.queryRouteName = guardRouteNameQuery({ queryName, pageNumber: 1, station: options.station, body, total, assertStation, context });
          mark('capture');
          if (!options.explore) listContext.beginRoute();
          listContext.location = null;
          try {
            if (options.explore) {
              const route = rows.slice(0, 10).reduce((best, row) => Number(row.postalCodeNum || 0) > Number(best.postalCodeNum || 0) ? row : best);
              record.explore = await explore(context, { routeName: route.roadAreaName, maxDetailRequests: config.maxDetailRequests, labels: options.click || [], mark });
              record.explore.route = { postal_code_num: route.postalCodeNum != null && String(route.postalCodeNum).trim() !== '' && Number.isFinite(Number(route.postalCodeNum)) ? Number(route.postalCodeNum) : null };
            } else {
            const result = await context.guarded(() => capture(listContext, { routeName: rows[0].roadAreaName, routeId: Number(rows[0].roadAreaId) }));
            record.capture = { ok: true, error_name: null, step: null, contentBody: responseShape(result.contentBody), headerBody: responseShape(result.headerBody), capacityBody: responseShape(result.capacityBody) };
            if (result.restorationError) throw result.restorationError;
            restoreList = result.restoreList;
            }
          } catch (error) {
            if (error.name !== 'SelectorError') throw error;
            record.capture = { ok: false, error_name: 'SelectorError', step: String(error.message || '').replace(/^\u9875\u9762\u63a7\u4ef6\u4e0d\u53ef\u7528\uff1a/, '').split(/[?#\r\n]/, 1)[0].slice(0, 100) };
          }
        }
        record.state = await readState(context.page);
        if (record.state) { delete record.state.content_text; delete record.state.tabs; }
        if (total > 100 && !options.explore) {
          await context.guarded(() => closeModals(listContext));
          if (restoreList) await context.guarded(restoreList);
          mark('list');
        for (let pageNumber = 2; pageNumber <= Math.max(1, Math.ceil(total / 100)); pageNumber++) {
          body = await listContext.nextPage(pageNumber - 1); validateStationList(body, options.station, { pageNumber, total });
          await assertStation(context, options.station); rows.push(...body.data.records);
        }
          record.list.station_id = commonStationId(rows);
          record.list.rows = rows.map(row => ({ route_id: row.roadAreaId, roadAreaDifficulty: safeValue(row.roadAreaDifficulty), roadAreaDifficultyManual: safeValue(row.roadAreaDifficultyManual), roadAreaDifficultyJumpCode: safeValue(row.roadAreaDifficultyJumpCode) }));
        }
      } catch (error) {
        stopReason = `${phase}:${safeError(error)}`; record.stop_message = safeMessage(error);
        throw error;
      } finally {
        if (context && origin) {
          mark('restore');
          try { await leaveDetail(context); record.restored = origin.kind === 'label' ? await restoreOrigin(context, origin) : (await switchTo(context, origin.value), await readStation(context) === origin.value); if (!record.restored) throw new Error('Station restoration failed'); }
          catch (error) { record.restored = false; record.restore_reason = `restore:${safeError(error)}`; if (!stopReason) { stopReason = record.restore_reason; record.stop_message = safeMessage(error); } }
        }
        await context?.pageDiagnostics?.events?.settle?.();
        record.events = (context?.pageDiagnostics?.events?.snapshot() ?? []).map(({ message, ...event }) => event);
        record.requests_per_phase = context?.pageDiagnostics?.events?.requestsPerPhase?.() ?? record.requests_per_phase;
        log(`requests ${Object.values(record.requests_per_phase).reduce((sum, count) => sum + count, 0)}`);
      }
    });
    if (controller.signal.aborted) throw new InterruptedError();
  } catch (error) { if (!stopReason) { stopReason = `${phase}:${safeError(error)}`; record.stop_message = safeMessage(error); } errorLog(stopReason); }
  finally {
    if (release) {
      record.stop_reason = stopReason;
      try { await write(runtimeDir, record, fileOps); written = true; log(`restored ${record.restored}; portrait-probe.json`); }
      catch { errorLog('portrait-probe.json write failed'); }
      try { await release(); } catch { written = false; }
    }
    signals.off('SIGINT', interrupt);
  }
  return written && record.restored && !stopReason ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exitCode = await runProbe();
