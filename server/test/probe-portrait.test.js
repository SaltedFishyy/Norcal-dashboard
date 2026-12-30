import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runProbe, parseProbeArgs } from '../bin/dms-probe-portrait.js';
import { withPortraitPage, SelectorError, LoadLimitError } from '../src/dms/portrait-page.js';
import { StationMismatchError } from '../src/dms/station-switch.js';
import { stationPage, record } from './multi-station-fixtures.js';
import { createPageEvents, readPageState } from '../src/dms/page-state.js';

function fixture() {
  let saved, started = false, restored = false;
  const row = { roadAreaId: 1, roadAreaName: 'R1', transitStationName: 'SFO01', roadAreaDifficulty: 3, roadAreaDifficultyManual: null, roadAreaDifficultyJumpCode: 'A', receiveAddressType: [{ typeCode: 1, private: 'secret' }] };
  const events = { mark() {}, settle: async () => {}, snapshot: () => [{ kind: 'request' }], requestsPerPhase: () => ({ open: 2, switch: 1, list: 1, capture: 2, restore: 1 }) };
  const list = { body: { success: true, data: { records: [row], total: 1, current: 1, size: 100 } }, stationFilterMatches: true, beginRoute() {} };
  const context = { page: {}, pageDiagnostics: { events }, beginStation() {}, setStationCap() {}, queryStation: async () => list, guarded: action => action() };
  const deps = { args: ['--station', 'SFO01'], env: { DMS_BASE_URL: 'https://example.invalid/areaDepiction' }, signals: new EventEmitter(), log() {}, errorLog() {}, sessionExists: async () => {}, acquireLock: async () => async () => {},
    session: async (_, callback) => { started = true; await callback(context); }, readOrigin: async () => ({ kind: 'station', value: 'SFO02' }), switchTo: async (_, station) => { if (station === 'SFO02') restored = true; }, readStation: async () => 'SFO02', assertStation: async () => {}, closeModals: async () => {}, readCells: async () => [], readState: async () => ({ dialogs: [] }),
    capture: async () => ({ contentBody: {}, headerBody: {}, capacityBody: {} }), write: async (_, record) => { saved = structuredClone(record); } };
  return { deps, get saved() { return saved; }, get started() { return started; }, get restored() { return restored; } };
}

test('probe writes one diagnostic and restores the station', async () => {
  const h = fixture(); assert.equal(await runProbe(h.deps), 0);
  assert.equal(h.saved.list.rows[0].roadAreaDifficulty, 3); assert.equal(h.saved.capture.ok, true);
  assert.equal(h.saved.requests_per_phase.capture, 2); assert.equal(h.saved.restored, true);
  assert.doesNotMatch(JSON.stringify(h.saved), /secret/);
});

test('atomic diagnostic leaves only the probe file', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'portrait-probe-test-'));
  try {
    const h = fixture(); h.deps.env.RUNTIME_DATA_DIR = dir; delete h.deps.write;
    assert.equal(await runProbe(h.deps), 0);
    assert.deepEqual(await fs.readdir(dir), ['portrait-probe.json']);
    assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'portrait-probe.json'), 'utf8')).restored, true);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('selector failure is recorded without stopping restoration', async () => {
  const h = fixture(); h.deps.capture = async () => { throw new SelectorError('portrait'); };
  assert.equal(await runProbe(h.deps), 0); assert.equal(h.saved.capture.error_name, 'SelectorError');
  assert.ok(h.saved.state); assert.ok(h.saved.events.length); assert.ok(h.restored);
});

test('safety and station mismatch stop and attempt restoration', async () => {
  for (const error of [new LoadLimitError(), new StationMismatchError()]) {
    const h = fixture(); h.deps.capture = async () => { throw error; };
    assert.equal(await runProbe(h.deps), 1); assert.match(h.saved.stop_reason, new RegExp(error.name)); assert.ok(h.restored);
  }
});

test('lock and arguments fail before browser starts', async () => {
  const h = fixture(); h.deps.acquireLock = async () => { throw Object.assign(new Error(), { name: 'LockedError' }); };
  assert.equal(await runProbe(h.deps), 1); assert.equal(h.started, false); assert.equal(h.saved, undefined);
  for (const args of [[], ['--station', 'SFO01', '--station', 'SFO02'], ['--station', 'SFO01', '--unknown']]) assert.throws(() => parseProbeArgs(args));
});

test('phase request counts include requests discarded from the event buffer', () => {
  const page = new EventEmitter(), events = createPageEvents({ limit: 1 });
  events.attach(page);
  const request = { url: () => 'https://example.invalid/prod-api/example?secret=x', method: () => 'GET', resourceType: () => 'image' };
  page.emit('request', request); events.mark('list'); page.emit('request', request); page.emit('request', request);
  assert.equal(events.requestsPerPhase().open, 1); assert.equal(events.requestsPerPhase().list, 2);
  assert.equal(events.snapshot().length, 0); events.detach();
});

test('dialog labels suppress names, values, digits and long text', async () => {
  const keys = ['document', 'location', 'NodeFilter', 'getComputedStyle'];
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]));
  const leaf = text => ({ children: [], innerText: text, textContent: text, className: '', tagName: 'SPAN', getClientRects: () => [1], matches: () => false });
  const dialog = { tagName: 'DIV', className: '', getClientRects: () => [1], querySelector: () => ({ innerText: '\u8d1f\u8d23\u4eba\uff1a\u5f20\u4e09' }),
    querySelectorAll: () => ['\u5f20\u4e09', '\u8d1f\u8d23\u4eba\uff1a\u5f20\u4e09', '\u8def\u533a\u8be6\u60c5', '\u8def\u533a123', '\u8def\u533a'.repeat(11)].map(leaf) };
  globalThis.location = { href: 'https://example.invalid/', hash: '' }; globalThis.NodeFilter = { SHOW_TEXT: 4 };
  globalThis.getComputedStyle = () => ({ visibility: 'visible', cursor: 'auto' });
  globalThis.document = { readyState: 'complete', querySelector: () => null, querySelectorAll: selector => selector.startsWith('[role="dialog"]') ? [dialog] : [], createTreeWalker: () => ({ nextNode: () => false }) };
  try {
    const state = await readPageState({ evaluate: (fn, arg) => fn(arg) });
    assert.deepEqual(state.dialogs[0].labels.map(label => label.text), [null, null, '\u8def\u533a\u8be6\u60c5']);
    assert.equal(state.dialogs[0].title, null); assert.doesNotMatch(JSON.stringify(state), /\u5f20\u4e09/);
  } finally { for (const key of keys) if (old[key] === undefined) delete globalThis[key]; else globalThis[key] = old[key]; }
});


test('probe runs through V2 page with station id filter', async () => {
  const page = stationPage({ v2: true, stationFilter: ['123'], lists: { SFO01: [{ ...record('SFO01', '1'), stationId: '123' }] } });
  const h = fixture();
  h.deps.session = (options, callback) => withPortraitPage({ ...options, browserType: page.browserType }, callback);
  assert.equal(await runProbe(h.deps), 0);
  assert.deepEqual(h.saved.list.station_filter, { kind: 'station_id', value: '123' });
  assert.equal(h.saved.list.station_id, '123');
});

test('probe preserves list error when restore also fails', async () => {
  const h = fixture(); h.deps.readCells = async () => { throw new SelectorError('list failure'); };
  h.deps.switchTo = async (_, station) => { if (station === 'SFO02') throw new Error('restore failure'); };
  assert.equal(await runProbe(h.deps), 1);
  assert.equal(h.saved.stop_reason, 'list:SelectorError');
  assert.match(h.saved.stop_message, /list failure/);
  assert.equal(h.saved.restore_reason, 'restore:Error');
  assert.ok(h.saved.list);
});

test('diagnostics omit noisy paths but count their requests', () => {
  const page = new EventEmitter(), events = createPageEvents(); events.attach(page);
  for (const path of ['/prod-api/a.js', '/prod-api/a.css', '/prod-api/a.json', '/prod-api/monitor_web/a', '/prod-api/list', '/prod-api/keep']) {
    page.emit('request', { url: () => `https://example.invalid${path}`, method: () => 'GET', resourceType: () => 'fetch' });
  }
  assert.equal(events.requestsPerPhase().open, 6);
  assert.deepEqual(events.snapshot().map(e => e.path), ['/prod-api/keep']); events.detach();
});


test('explore option replaces capture and retains restoration', async () => {
  const h = fixture(); h.deps.args.push('--explore');
  h.deps.capture = () => { throw new Error('unexpected capture'); };
  h.deps.explore = async () => ({ row_actions: [], opened: null, level1: null, clicks: [], stopped: { step: 'close', error_name: 'SelectorError' } });
  assert.equal(await runProbe(h.deps), 0); assert.equal(h.saved.explore.stopped.step, 'close'); assert.ok(h.restored);
  const limit = fixture(); limit.deps.args.push('--explore'); limit.deps.explore = async () => { throw new LoadLimitError(); };
  assert.equal(await runProbe(limit.deps), 1); assert.match(limit.saved.stop_reason, /LoadLimitError/); assert.ok(limit.restored);
  const normal = fixture(); await runProbe(normal.deps); assert.equal('explore' in normal.saved, false);
});

test('detail shapes retain only approved values to depth six', async () => {
  const { responseShape } = await import('../src/dms/page-state.js');
  const shape = responseShape({ data: { rows: [{ postalCodeNum: 4, roadAreaDifficulty: 'A', name: 'private', postalCodeTag: 'x'.repeat(21) }] } }, 0, '', true);
  assert.equal(shape.data.rows.first.postalCodeNum, 4); assert.equal(shape.data.rows.first.roadAreaDifficulty, 'A');
  assert.equal(shape.data.rows.first.name, 'string'); assert.equal(shape.data.rows.first.postalCodeTag, 'string');
});


test('probe leaves detail before restoration and keeps the original safety error', async () => {
  for (const outcome of ['closed', 'false', 'limit']) {
    const h = fixture(), calls = [];
    h.deps.capture = async () => { throw new LoadLimitError(); };
    h.deps.leaveDetail = async () => { calls.push('leave'); if (outcome === 'limit') throw new LoadLimitError(); return outcome !== 'false'; };
    h.deps.switchTo = async (_, station) => { calls.push(`switch:${station}`); };
    assert.equal(await runProbe(h.deps), 1);
    assert.equal(h.saved.stop_reason, 'capture:LoadLimitError');
    assert.deepEqual(calls, outcome === 'limit' ? ['switch:SFO01', 'leave'] : ['switch:SFO01', 'leave', 'switch:SFO02']);
    assert.equal(h.saved.restored, outcome !== 'limit');
  }
});
