import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createPageEvents, readPageState, responseShape, writePageStateDiagnostic } from '../src/dms/page-state.js';
import { batchFixture, stationPage } from './multi-station-fixtures.js';
import { SelectorError, withPortraitPage } from '../src/dms/portrait-page.js';

test('detail shapes retain only short difficulty values', () => {
  for (const key of ['roadAreaDifficultyName', 'roadAreaDifficultyManualName', 'postalCodeDifficultyName', 'postalCodeDifficultyCode']) {
    for (const value of ['x'.repeat(20), 3]) assert.equal(responseShape({ [key]: value }, 0, '', true)[key], value);
    assert.equal(responseShape({ [key]: 'x'.repeat(21) }, 0, '', true)[key], 'string');
    assert.equal(responseShape({ [key]: 'private' }, 0, '', false)[key], 'string');
  }
});

test('page events sanitize and retain only the last entries, then detach', () => {
  const page = new EventEmitter(), events = createPageEvents({ limit: 2 });
  events.attach(page);
  const request = { url: () => `https://private.example/${'x'.repeat(40)}?token=secret`, method: () => 'GET' };
  page.emit('request', request);
  page.emit('request', request);
  page.emit('pageerror', new Error('failure https://private.example/a token=secret\nusername'));
  const output = JSON.stringify(events.snapshot());
  assert.equal(events.snapshot().length, 2);
  assert.doesNotMatch(output, /private|secret|username|x{33}|token=/);
  assert.match(output, /\*/);
  events.detach();
  for (const name of ['request', 'response', 'requestfailed', 'pageerror', 'console']) assert.equal(page.listenerCount(name), 0);
});

test('page state reports evaluation errors and timeouts', async () => {
  assert.deepEqual(await readPageState({ evaluate: () => { throw new TypeError(); } }), { error: 'TypeError' });
  assert.deepEqual(await readPageState({ evaluate: () => new Promise(() => {}) }, { timeout: 5 }), { error: 'TimeoutError' });
  assert.deepEqual(await readPageState({}), { error: 'TypeError' });
});

test('station batch writes page state without hiding the original error', async () => {
  const h = batchFixture(), writes = new Map();
  const diagnosticFileOps = { mkdir: async () => {}, rename: async (from, to) => writes.set(to, writes.get(from)), rm: async () => {},
    writeFile: async (filename, data) => writes.set(filename, JSON.parse(data)) };
  const code = await h.run({ capture: async () => { throw new SelectorError('portrait'); }, diagnosticFileOps });
  assert.equal(code, 1);
  assert.match(h.files.at(-1).record.stop_reason, /SelectorError/);
  const state = [...writes].find(([name]) => name.endsWith('station-batch-page-state.json'))?.[1];
  assert.ok(state);
  assert.equal(state.phase, 'capture');
  assert.ok(state.after_open);
  assert.ok(state.at_failure);
  assert.ok(Array.isArray(state.events));
});

test('failure before shared context saves events and preserves stop reason', async () => {
  const h = batchFixture(), writes = new Map();
  const diagnosticFileOps = { mkdir: async () => {}, rename: async (from, to) => writes.set(to, writes.get(from)), rm: async () => {},
    writeFile: async (filename, data) => writes.set(filename, JSON.parse(data)) };
  h.page.goto = async () => { h.page.emit('pageerror', new Error('open failed')); throw new Error('open failed'); };
  assert.equal(await h.run({ diagnosticFileOps }), 1);
  assert.match(h.files.at(-1).record.stop_reason, /capture:Error/);
  const state = [...writes].find(([name]) => name.endsWith('station-batch-page-state.json'))?.[1];
  assert.equal(state.after_open, null);
  assert.ok(state.events.some(entry => entry.kind === 'pageerror'));
});

test('diagnostics write failure leaves the original stop reason', async () => {
  const h = batchFixture();
  assert.equal(await h.run({ capture: async () => { throw new SelectorError('portrait'); },
    diagnosticFileOps: { mkdir: async () => { throw new Error('unavailable'); } } }), 1);
  assert.match(h.files.at(-1).record.stop_reason, /SelectorError/);
});


test('response shapes and asynchronous events retain only approved values', async () => {
  const page = new EventEmitter(), events = createPageEvents(); events.attach(page); events.mark('list');
  const request = { resourceType: () => 'xhr', method: () => 'POST', url: () => 'https://host.invalid/roadArea?token=secret',
    postDataJSON: () => ({ name: 'secret', pageNum: 2 }) };
  page.emit('request', request);
  page.emit('request', { ...request, resourceType: () => 'image' });
  page.emit('response', { request: () => request, url: request.url, status: () => 200,
    json: async () => ({ success: true, data: [{ name: 'secret', total: 3, nested: { token: 'secret' } }] }) });
  page.emit('response', { request: () => request, url: request.url, status: () => 200, json: async () => { throw new Error('bad JSON'); } });
  await events.settle();
  const entries = events.snapshot(); assert.equal(entries.length, 3);
  assert.deepEqual(entries[0].body_keys, ['name', 'pageNum']);
  assert.deepEqual(entries[1].shape, { success: true, data: { length: 1, first: { name: 'string', total: 3, nested: { token: 'string' } } } });
  assert.equal(entries[2].shape, undefined); assert.equal(entries[0].phase, 'list');
  assert.doesNotMatch(JSON.stringify(entries), /secret|host.invalid/);
  assert.equal(Object.keys(responseShape(Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`key${i}`, i])))).length, 60);
  assert.deepEqual(responseShape({ ['x'.repeat(41)]: 'private', code: 'secret' }), { '*': 'string', code: 'string' });
  events.detach();
});

test('list failure preserves failure diagnostic and counters if diagnostics fail', async () => {
  async function run(fail) {
    const h = batchFixture(), writes = new Map();
    const old = h.page.locator;
    h.page.locator = selector => { const value = old(selector); if (selector !== 'body') return value; return { ...value, locator: () => ({ filter: () => ({ count: async () => 1, click: async () => { throw new Error('query failed'); } }) }) }; };
    h.page.evaluate = async () => ({ path: '/safe' });
    const ops = { mkdir: async () => { if (fail) throw new Error('unavailable'); }, writeFile: async (name, data) => writes.set(name, JSON.parse(data)),
      rename: async (from, to) => writes.set(to, writes.get(from)), rm: async () => {} };
    const code = await h.run({ diagnosticFileOps: ops }); return { code, writes, record: h.files.at(-1).record };
  }
  const good = await run(false), bad = await run(true);
  assert.equal(good.code, bad.code); assert.equal(good.record.stop_reason, bad.record.stop_reason);
  assert.equal(good.record.request_count, bad.record.request_count);
  const state = [...good.writes].find(([name]) => name.endsWith('station-batch-page-state.json'))[1];
  assert.equal(state.phase, 'list'); assert.ok(state.after_open); assert.ok(state.at_failure);
  const failure = [...good.writes].find(([name]) => name.endsWith('station-batch-failure.json'))[1];
  assert.deepEqual(Object.keys(failure).sort(), ['at', 'error_type', 'message_first_line', 'phase', 'route_id', 'route_name', 'station', 'step'].sort());
});

test('old batch caller receives no failure callback before list load', async () => {
  const h = stationPage(); h.page.goto = async () => { throw new Error('open failed'); }; let called = false;
  await assert.rejects(withPortraitPage({ browserType: h.browserType, baseUrl: 'https://example.invalid/areaDepiction', batch: true,
    onPageFailure: () => { called = true; } }, async () => {}));
  assert.equal(called, false);
});

test('closed page still writes events and null failure state', async () => {
  let record; const events = createPageEvents();
  await writePageStateDiagnostic({ runtimeDir: 'test', page: { isClosed: () => true }, pageDiagnostics: { events }, phase: 'list', now: () => new Date(0),
    fileOps: { mkdir: async () => {}, writeFile: async (_, data) => { record = JSON.parse(data); }, rename: async () => {}, rm: async () => {} } });
  assert.equal(record.at_failure, null); assert.deepEqual(record.events, []);
});


test('page evaluation excludes header and sanitizes paths and token text', async () => {
  const previous = Object.fromEntries(['document', 'location', 'NodeFilter', 'getComputedStyle'].map(key => [key, globalThis[key]]));
  const content = { id: 'main', className: 'content', tagName: 'MAIN', children: [], matches: () => false,
    getBoundingClientRect: () => ({ width: 1, height: 1 }) };
  globalThis.location = { href: `https://private.example/${'x'.repeat(40)}?token=secret`, hash: '#/safe?token=secret' };
  globalThis.NodeFilter = { SHOW_TEXT: 4 }; globalThis.getComputedStyle = () => ({ visibility: 'visible' });
  globalThis.document = { readyState: 'complete', querySelector: () => content, querySelectorAll: () => [],
    createTreeWalker: () => ({ nextNode: () => false }) };
  try {
    const state = await readPageState({ evaluate: fn => fn() });
    assert.equal(state.path, '/*#/safe'); assert.equal(state.content_text, '');
    assert.doesNotMatch(JSON.stringify(state), /private|secret|username|token=/);
  } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } }
});

test('V2 request diagnostic describes station filter without values', () => {
  const page = new EventEmitter(), events = createPageEvents(); events.attach(page);
  for (const body of [{}, { transitStationCodeList: null }, { transitStationCodeList: ['SECRET'] }, { transitStationCodeList: 'SECRET' }]) {
    page.emit('request', { resourceType: () => 'xhr', method: () => 'POST', url: () => 'https://example.invalid/roadAreaPortraitV2/home/queryList/pagination', postDataJSON: () => body });
  }
  assert.deepEqual(events.snapshot().map(e => e.station_filter), [
    { type: 'absent', length: null, same_as_header: null }, { type: 'null', length: null, same_as_header: null },
    { type: 'array', length: 1, same_as_header: null }, { type: 'other', length: null, same_as_header: null },
  ]);
  assert.doesNotMatch(JSON.stringify(events.snapshot()), /SECRET/); events.detach();
});
