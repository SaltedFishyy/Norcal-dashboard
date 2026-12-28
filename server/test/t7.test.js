import '../../web/i18n.js';
import { difficultyColor, difficultyLevel } from '../../web/difficulty.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { startApiServer } from '../src/api/server.js';
import { createRequestHandler } from '../src/api/app.js';
import { createStaticReader, isStaticPath } from '../src/api/static-files.js';
import { gunzipSync } from 'node:zlib';
import { formatValue, formatNumber, formatUpdated, formatTopUpdated, pageState, difficultyTone, appendTechnical, PRODUCT_NAME, profileText } from '../../web/format.js';

const webDir = fileURLToPath(new URL('../../web/', import.meta.url));
const assets = [['/', 'index.html', 'text/html'], ['/styles.css', 'styles.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'], ['/format.js', 'format.js', 'text/javascript'],
  ['/route-detail.js', 'route-detail.js', 'text/javascript'], ['/difficulty.js', 'difficulty.js', 'text/javascript'],
  ['/station-preference.js', 'station-preference.js', 'text/javascript']];

async function fixture(t, options = {}) {
  // A temporary directory ensures these tests never read the real runtime snapshot.
  const runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-t7-'));
  t.after(() => fs.rm(runtimeDir, { recursive: true, force: true }));
  const logs = [];
  const server = await startApiServer({ port: 0, runtimeDir, log: (line) => logs.push(line), ...options });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  return { server, logs, url: `http://127.0.0.1:${server.address().port}` };
}

test('T7 fixed assets serve exact files with security headers', async (t) => {
  const { url, logs } = await fixture(t);
  for (const [route, filename, type] of assets) {
    const response = await fetch(url + route, { headers: { Origin: 'https://example.invalid' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), `${type}; charset=utf-8`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('content-security-policy'), "default-src 'self'; frame-ancestors 'none'");
    assert.equal([...response.headers.keys()].some((key) => key.startsWith('access-control-')), false);
    assert.equal(await response.text(), await fs.readFile(path.join(webDir, filename), 'utf8'));
  }
  assert.deepEqual(logs, assets.map(() => 'HTTP 200'));
});

function rawRequest(server, pathname, method = 'GET') {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: server.address().port, path: pathname, method }, (res) => {
      let text = '';
      res.setEncoding('utf8'); res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    request.on('error', reject); request.end();
  });
}

test('T7 raw traversal and non-whitelisted paths are rejected', async (t) => {
  const { server } = await fixture(t);
  // http.request preserves dot segments that fetch would normalize before sending.
  for (const pathname of ['/../package.json', '/%2e%2e/package.json', '/web/app.js', '/index.html',
    '/legacy/', '/web/../app.js', '/%2e/', '/foo/../', '//', '/%61pp.js', '/app.js/']) {
    const response = await rawRequest(server, pathname);
    assert.equal(response.status, 404, pathname);
    assert.deepEqual(JSON.parse(response.text), { error: 'not_found' });
  }
});

test('T7 static assets reject non-GET methods', async (t) => {
  const { server } = await fixture(t);
  for (const [route] of assets) {
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD']) {
      const response = await rawRequest(server, route, method);
      assert.equal(response.status, 405);
      assert.equal(response.headers.allow, 'GET');
      if (method === 'HEAD') assert.equal(response.text, '');
      else assert.deepEqual(JSON.parse(response.text), { error: 'method_not_allowed' });
    }
  }
});

test('T7 webDir override and missing asset errors are sanitized', async (t) => {
  const alternate = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-t7-web-'));
  t.after(() => fs.rm(alternate, { recursive: true, force: true }));
  await fs.writeFile(path.join(alternate, 'index.html'), '<p>Mock web root</p>');
  const { url, logs } = await fixture(t, { webDir: alternate });
  assert.equal(await (await fetch(url + '/')).text(), '<p>Mock web root</p>');
  const response = await fetch(url + '/styles.css?secret=private');
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'not_found' });
  assert.deepEqual(logs, ['HTTP 200', 'HTTP 404']);
  const health = await fetch(url + '/api/health');
  assert.equal(health.headers.get('content-security-policy'), null);
  assert.deepEqual(await health.json(), { ok: true });
});

test('CH-T4 new root JS and CSS files load without recreating the handler', async t => {
  const alternate = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-ch-t4-'));
  t.after(() => fs.rm(alternate, { recursive: true, force: true }));
  const read = createStaticReader(alternate);
  const server = http.createServer(createRequestHandler({ getStaticFile: read }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const body = '/* public fixture */\n'.repeat(100);
  await fs.writeFile(path.join(alternate, 'app.js'), body);
  const baseline = await rawRequest(server, '/app.js');
  for (const [filename, type] of [['new-module.js', 'text/javascript'], ['new-style.css', 'text/css']]) {
    assert.equal(isStaticPath(`/${filename}`), true);
    assert.equal((await rawRequest(server, `/${filename}`)).status, 404);
    await fs.writeFile(path.join(alternate, filename), body);
    const response = await rawRequest(server, `/${filename}?secret=private`);
    assert.equal(response.status, 200);
    assert.equal(response.text, body);
    assert.equal(response.headers['content-type'], `${type}; charset=utf-8`);
    for (const [header, expected] of [['cache-control', 'no-store'],
      ['content-security-policy', "default-src 'self'; frame-ancestors 'none'"],
      ['x-content-type-options', 'nosniff']]) {
      assert.equal(response.headers[header], expected);
      assert.equal(response.headers[header], baseline.headers[header]);
    }
    const compressed = await new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port: server.address().port,
        path: `/${filename}`, headers: { 'Accept-Encoding': 'gzip' } }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
      });
      request.on('error', reject);
    });
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers['content-encoding'], 'gzip');
    assert.equal(compressed.headers.vary, 'Accept-Encoding');
    assert.equal(gunzipSync(compressed.body).toString(), body);
  }
  const missing = await rawRequest(server, '/nope.js');
  assert.equal(missing.status, 404);
  assert.deepEqual(JSON.parse(missing.text), { error: 'not_found' });
});

test('CH-T4 invalid raw asset paths never call the static reader', async t => {
  const calls = [];
  const server = http.createServer(createRequestHandler({ getStaticFile: async pathname => {
    calls.push(pathname);
    throw new Error('Must not read invalid paths');
  } }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  for (const pathname of ['/../x.js', '/%2e%2e/x.js', '/a/b.js', '/X.js', '/.x.js',
    '/x.json', '/x.js.map', '/x.mjs', '/%78.js', '/x.js/']) {
    assert.equal(isStaticPath(pathname), false, pathname);
    const response = await rawRequest(server, pathname);
    assert.equal(response.status, 404, pathname);
    assert.deepEqual(JSON.parse(response.text), { error: 'not_found' });
  }
  assert.deepEqual(calls, []);
});

test('T7 handler uses injected asset reader and only logs status', async (t) => {
  const logs = [];
  const calls = [];
  const server = http.createServer(createRequestHandler({
    getSnapshot: async () => { assert.fail('Static requests must not read snapshots'); },
    getStaticFile: async (pathname) => {
      calls.push(pathname);
      if (pathname !== '/') throw new Error('C:/private/path secret stack');
      return { body: 'injected', contentType: 'text/html; charset=utf-8' };
    }, log: (line) => logs.push(line),
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  assert.equal((await rawRequest(server, '/?secret=value')).text, 'injected');
  const response = await rawRequest(server, '/app.js');
  assert.equal(response.status, 500);
  assert.deepEqual(JSON.parse(response.text), { error: 'internal_error' });
  assert.deepEqual(calls, ['/', '/app.js']);
  assert.deepEqual(logs, ['HTTP 200', 'HTTP 500']);
});

test('T7 formatting preserves values and handles missing or invalid numbers', () => {
  for (const value of [null, undefined, '']) assert.equal(formatValue(value), '—');
  for (const value of [null, undefined, '', NaN, Infinity]) assert.equal(formatNumber(value), '—');
  assert.equal(formatValue(0), '0');
  assert.equal(formatValue('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
  assert.equal(formatValue('S'), 'S');
  assert.equal(formatNumber(12345), '12,345');
  assert.equal(formatNumber(12.345), '12.35');
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber(1.2), '1.2');
});

test('T7 column formats use integer volume and fixed two decimal metrics', () => {
  assert.equal(formatNumber(1150, 0, 0), '1,150');
  assert.equal(formatNumber(1150.4, 0, 0), '1,150');
  for (const [value, expected] of [[30, '30.00'], [22.5, '22.50'], [21.37, '21.37'],
    [3.9, '3.90'], [55.7, '55.70'], [0, '0.00']]) {
    assert.equal(formatNumber(value, 2, 2), expected);
  }
  for (const digits of [0, 2]) {
    for (const value of [null, undefined, '', NaN, Infinity, -Infinity]) {
      assert.equal(formatNumber(value, digits, digits), '—');
    }
  }
});

test('T7 Last Updated shows local minutes and timezone, invalid dates are empty', () => {
  for (const value of [null, undefined, '', 'invalid', '2026-99-99', 0]) assert.equal(formatUpdated(value), '—');
  const iso = '2026-10-01T18:20:35Z';
  const date = new Date(iso);
  const formatted = formatUpdated(iso);
  assert.match(formatted, /^2026-10-\d{2} \d{2}:\d{2} .+$/);
  const hour = String(date.getHours()).padStart(2, '0');
  assert.ok(formatted.includes(`${hour}:20`));
  const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(date)
    .find((part) => part.type === 'timeZoneName').value;
  assert.ok(formatted.endsWith(zone));
});

test('T7 page states cover loading, success, no data and sanitized errors', () => {
  assert.equal(pageState({ loading: true }).state, 'loading');
  assert.equal(pageState({ status: 200, data: { rows: [{}] } }).state, 'success');
  assert.equal(pageState({ status: 200, data: { rows: [] } }).state, 'empty');
  for (const error of ['snapshot_not_found', 'station_not_found']) {
    assert.equal(pageState({ status: 404, data: { error } }).state, 'empty');
    assert.equal(pageState({ status: 500, data: { error } }).state, 'error');
  }
  for (const [status, error] of [[400, 'invalid_station'], [500, 'snapshot_invalid'], [500, 'internal_error']]) {
    const result = pageState({ status, data: { error } });
    assert.equal(result.state, 'error'); assert.ok(!result.message.includes(error)); assert.equal(result.technical, error);
  }
  assert.equal(pageState({ failed: true }).message, '无法连接本地服务器。');
  assert.equal(pageState({ loading: true }).message, '加载中…');
  assert.equal(pageState({ status: 200, data: { rows: [] } }).message, '该站点还没有数据，请联系管理员更新。');
  assert.equal(pageState({ status: 500, data: { error: 'snapshot_invalid' } }).message, '无法加载线路画像，请稍后重试。');
  assert.equal(pageState({ status: 200, data: {} }).state, 'error');
  assert.doesNotMatch(pageState({ status: 500, data: { error: 'C:/private/path stack' } }).message, /private|stack|C:/);
});

test('T7 frontend structure and safe rendering use no external resources', async () => {
  const sources = await Promise.all(assets.map(([, filename]) => fs.readFile(path.join(webDir, filename), 'utf8')));
  const [html, css, app] = sources;
  assert.match(html, /<title\b[^>]*>线路档案 · 美西运营看板<\/title>/);
  assert.match(html, /<h1 class="sr-only"[^>]*>线路档案<\/h1>/);
  assert.match(html, /lang="zh-CN"/);
  for (const id of ['profile-station', 'profile-district', 'updated', 'total', 'profile-dsp', 'profile-zip-form', 'profile-zip-result', 'profile-routes', 'route-detail', 'detail-content']) assert.ok(html.includes(`id="${id}"`));
  assert.doesNotMatch(html, /<table>|<dialog id="route-detail"/);
  assert.match(html, /<script type="module" src="\/app.js"><\/script>/);
  assert.doesNotMatch(html, /style=|<script(?![^>]*src=)/);
  for (const source of sources) assert.doesNotMatch(source, /https?:\/\/|Daily Volume/);
  assert.doesNotMatch(app, /innerHTML|address_type_distribution|parse_errors/);
  assert.match(app, /apiUrl\('\/api\/route-profiles', \{ station: selected.station \}, viewDate\)/);
  assert.doesNotMatch(app, /station=SFO01/);
  assert.match(app, /updated.title = data.fetched_at/);
  assert.match(css, /overflow-x: auto/);
});

test('T7 app renders name order and text safely, and handles retries and failures', async (t) => {
  // Minimal DOM doubles exercise the actual app module without a browser or DOM dependency.
  class Element {
    constructor() { this.style = {}; this.children = []; this.textContent = ''; this.attributes = {}; this.listeners = {}; }
    append(...children) {
      for (const child of children) {
        if (child.fragment) this.children.push(...child.children);
        else this.children.push(child);
      }
    }
    replaceChildren() { this.children = []; }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; if (name === 'title') delete this.title; }
    addEventListener(name, handler) { this.listeners[name] = handler; }
    scrollIntoView() {}
  }
  const elements = Object.fromEntries(['updated', 'total', 'profile-routes', 'route-detail', 'detail-content', 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary', 'message', 'retry', 'profiles', 'profile-station', 'profile-district']
    .map((id) => [id, new Element()]));
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousFetch = globalThis.fetch;
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    globalThis.fetch = previousFetch;
  });
  globalThis.document = {
    getElementById: (id) => elements[id], createElement: () => new Element(),
    createDocumentFragment: () => Object.assign(new Element(), { fragment: true }),
  };
  let reply;
  const requestedStations = [];
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  let requests = 0;
  globalThis.fetch = async (url, options) => {
    if (url.startsWith('/api/route-history')) return { status: 200, json: async () => ({ available: false }) };
    if (url.startsWith('/api/route-details')) return { status: 200, json: async () => ({ zips: [] }) };
    if (url !== '/api/districts') requests++;
    if (url === '/api/districts') return { status: 200, json: async () => (districtReply(['MOCKA', 'MOCKB'])) };
    assert.equal(url, `/api/route-profiles?station=${elements['profile-station'].value}`);
    requestedStations.push(elements['profile-station'].value);
    assert.equal(options.cache, 'no-store');
    if (requests === 1) await pending;
    if (reply instanceof Error) throw reply;
    return reply;
  };
  await import('../../web/app.js');
  assert.equal(elements.message.textContent, '加载中…');
  assert.equal(elements.profiles.attributes['aria-busy'], 'true');
  const iso = '2026-10-01T18:20:35Z';
  const malicious = '<img src=x onerror=alert(1)>';
  reply = { status: 200, json: async () => ({ fetched_at: iso, total: 2, rows: [
    { route_id: 1, route_name: 'Mock Z', dsp_name: malicious, pickup_volume: 12345, pph: 2.345,
      first_mile_distance: 1.2, route_difficulty: 'S级 极难', route_difficulty_manual: null },
    { route_id: 2, route_name: 'Mock A', dsp_name: '', pickup_volume: null, pph: null },
  ] }) };
  release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(elements.profiles.attributes['aria-busy'], 'false');
  assert.equal(elements.updated.title, iso);
  assert.equal(elements.updated.textContent, formatTopUpdated(iso));
  assert.equal(elements.total.textContent, '2 \u6761');
  const rendered = elements['profile-routes'].children;
  assert.equal(rendered.length, 2);
  assert.equal(rendered[1].children[0].children[0].textContent, 'Mock Z');
  assert.ok(rendered[1].children[0].children[1].textContent.startsWith(malicious));
  assert.deepEqual(rendered[1].children.slice(1, 3).map(cell => cell.textContent), ['12,345', '2.35']);
  assert.equal(rendered[1].children[3].textContent, 'S');
  assert.equal(rendered[1].children.length, 4);
  assert.equal(rendered[0].children[0].children[0].textContent, 'Mock A');
  for (const value of [null, undefined, '']) {
    reply = { status: 200, json: async () => ({ total: 1, rows: [{
      route_name: 'SFO02-042', pickup_volume: 1150, pph: 30, first_mile_distance: 3.9,
      route_difficulty: value, route_difficulty_manual: value,
    }] }) };
    await elements.retry.listeners.click();
    const cells = elements['profile-routes'].children[0].children;
    assert.equal(cells[0].children[0].textContent, 'SFO02-042');
    assert.deepEqual(cells.slice(1, 3).map(cell => cell.textContent), ['1,150', '30.00']);
    assert.equal(cells[3].textContent, '\u2014');
    assert.equal(cells[3].children.length, 0);
  }
  reply = { status: 200, json: async () => ({ total: 1, rows: [{
    pickup_volume: null, pph: null, first_mile_distance: null,
    route_difficulty: 'A级 难', route_difficulty_manual: 'B级 中',
  }] }) };
  await elements.retry.listeners.click();
  const cells = elements['profile-routes'].children[0].children;
  assert.deepEqual(cells.slice(1, 3).map(cell => cell.textContent), ['\u2014', '\u2014']);
  assert.equal(cells[3].textContent, 'A');
  assert.equal(cells[3].className, 'pc-grade pc-grade-a');
  for (const [value, tone] of [['D级 极易', 'easy'], ['C级 易', 'easy'], ['B级 中', 'medium'],
    ['A级 难', 'hard'], ['S级 极难', 'hard'], ['unknown', 'unknown']]) {
    reply = { status: 200, json: async () => ({ total: 1, rows: [{
      route_difficulty: value, route_difficulty_manual: value,
    }] }) };
    await elements.retry.listeners.click();
    const cell = elements['profile-routes'].children[0].children[3];
    assert.equal(cell.children.length, 0);
    const level = difficultyLevel(value);
    assert.equal(cell.className, level ? `pc-grade pc-grade-${level.toLowerCase()}` : 'pc-grade-empty');
    assert.equal(cell.attributes['aria-label'], `难度 ${level || '—'}`);
    assert.equal(cell.title, value);
    assert.equal(cell.textContent, difficultyLevel(value) || '\u2014');
  }
  for (const failure of [
    { status: 404, json: async () => ({ error: 'snapshot_not_found' }) },
    { status: 500, json: async () => ({ error: 'snapshot_invalid' }) },
    new Error('C:/secret/path stack'),
    { status: 200, json: async () => { throw new SyntaxError('private-path'); } },
  ]) {
    reply = failure;
    await elements.retry.listeners.click();
    assert.equal(elements.profiles.attributes['aria-busy'], 'false');
    assert.equal(elements.retry.hidden, false);
    assert.equal(elements['profile-routes'].children.length, 0);
    assert.doesNotMatch(elements.message.textContent, /secret|stack|private-path/);
  }
  assert.equal(requests, 15);
  assert.equal(elements['profile-station'].value, 'MOCKA');
  assert.deepEqual(elements['profile-station'].children.map(option => option.value), ['', 'MOCKA', 'MOCKB']);
  elements['profile-station'].value = 'MOCKB';
  reply = { status: 200, json: async () => ({ total: 0, rows: [] }) };
  await elements['profile-station'].listeners.change();
  assert.equal(requestedStations.at(-1), 'MOCKB'); assert.equal(elements['profile-routes'].children.length, 0);
  assert.equal(elements.total.textContent, '0 \u6761'); assert.equal(elements.retry.hidden, false);
});

test('MS-T2 Profile URL priority, first Station fallback and Station-list retry states', async t => {
  const saved = { document: globalThis.document, fetch: globalThis.fetch, location: globalThis.location };
  t.after(() => { for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  class Element {
    constructor() { this.children = []; this.listeners = {}; this.style = {}; }
    append(...children) { this.children.push(...children); }
    replaceChildren() { this.children = []; }
    setAttribute() {} removeAttribute() {}
    addEventListener(name, fn) { this.listeners[name] = fn; }
  }
  let run = 0;
  for (const [search, stations, failure, expected] of [
    ['?station=MOCKB', ['MOCKA', 'MOCKB'], false, 'MOCKB'],
    ['?station=ABSENT', ['MOCKA', 'MOCKB'], false, 'MOCKA'],
    ['', [], false, null], ['', [], true, null],
  ]) {
    const elements = Object.fromEntries(['updated','total','profile-routes','route-detail','detail-content', 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary','message','retry','profiles','profile-station', 'profile-district'].map(id => [id,new Element()]));
    globalThis.document = { getElementById: id => elements[id], createElement: () => new Element(), createDocumentFragment: () => new Element() };
    globalThis.location = { search }; const urls = [];
    globalThis.fetch = async url => { urls.push(url); if (failure) throw new Error('private');
      return { status: 200, json: async () => url.includes('/districts') ? districtReply(stations) : { total: 0, rows: [] } }; };
    await import(`../../web/app.js?multi-station=${run++}`); await new Promise(resolve => setImmediate(resolve));
    if (expected) { assert.equal(elements['profile-station'].value, expected); assert.equal(urls[1], `/api/route-profiles?station=${expected}`); }
    else { assert.equal(urls.length, 1); assert.equal(elements['profile-station'].disabled, true); assert.equal(elements.retry.hidden, false);
      await elements.retry.listeners.click(); assert.equal(urls.length, 2); }
  }
});

test('MS-T2b Profile restores shared preference and saves only manual Station changes', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const savedGlobals = { document: globalThis.document, fetch: globalThis.fetch, location: globalThis.location };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage;
    for (const [key, value] of Object.entries(savedGlobals)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  });
  class Element {
    constructor() { this.children = []; this.listeners = {}; this.style = {}; }
    append(...children) { this.children.push(...children); }
    replaceChildren() { this.children = []; }
    setAttribute() {} removeAttribute() {}
    addEventListener(name, fn) { this.listeners[name] = fn; }
  }
  let preference = JSON.stringify({ district: 'mock', station: 'SMF01' }); const writes = [], requests = [];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => key === 'nc-ops-console.selection' ? preference : null, setItem: (key, value) => { preference = value; writes.push([key, value]); },
  } });
  globalThis.fetch = async url => {
    requests.push(url);
    return { status: 200, json: async () => url.endsWith('/districts')
      ? districtReply(['SMF01', 'SFO01', 'RNO01']) : { total: 0, rows: [] } };
  };
  let run = 0;
  for (const [search, expected] of [['', 'SMF01'], ['', 'RNO01'], ['?station=SFO01', 'SFO01']]) {
    const elements = Object.fromEntries(['updated', 'total', 'profile-routes', 'route-detail', 'detail-content', 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary', 'message', 'retry', 'profiles', 'profile-station', 'profile-district'].map(id => [id, new Element()]));
    globalThis.document = { getElementById: id => elements[id], createElement: () => new Element(), createDocumentFragment: () => new Element() };
    globalThis.location = { search };
    await import(`../../web/app.js?station-preference=${run++}`);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements['profile-station'].value, expected);
    assert.equal(requests.at(-1), `/api/route-profiles?station=${expected}`);
    if (run === 1) {
      assert.deepEqual(writes, []);
      elements['profile-station'].value = 'RNO01'; await elements['profile-station'].listeners.change();
    }
    assert.deepEqual(writes, [['nc-ops-console.selection', JSON.stringify({ district: 'mock', station: 'RNO01' })]]);
  }
});

function districtReply(stations) { return { districts: [{ id: 'mock', name_zh: '测试片区', name_en: 'Mock District', stations: stations.map(code => ({ code, has_snapshot: true })) }] }; }

test('DS Profile district changes filter stations, disable missing snapshots and save shared selection', async t => {
  const originals = { document: globalThis.document, location: globalThis.location, fetch: globalThis.fetch };
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => { for (const [key, value] of Object.entries(originals)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } if (savedStorage) Object.defineProperty(globalThis, 'localStorage', savedStorage); else delete globalThis.localStorage; });
  class Element { constructor() { this.children = []; this.listeners = {}; this.style = {}; } append(...children) { this.children.push(...children); } replaceChildren() { this.children = []; } setAttribute() {} removeAttribute() {} addEventListener(name, handler) { this.listeners[name] = handler; } }
  const elements = Object.fromEntries(['updated', 'total', 'profile-routes', 'route-detail', 'detail-content', 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary', 'message', 'retry', 'profiles', 'profile-station', 'profile-district'].map(id => [id, new Element()]));
  globalThis.document = { getElementById: id => elements[id], createElement: () => new Element() };
  globalThis.location = { search: '' };
  const values = new Map([['nc-ops-console.selection', JSON.stringify({ district: 'one', station: 'SFO01' })], ['nc-ops-console.map-scope', 'district']]), writes = [], requests = [];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values.get(key), setItem: (key, value) => { values.set(key, value); writes.push(key); } } });
  const districts = [{ id: 'one', name_zh: '测试一', name_en: 'One', stations: [{ code: 'SFO01', has_snapshot: true }, { code: 'OAR01', has_snapshot: false }] }, { id: 'two', name_zh: '测试二', name_en: 'Two', stations: [{ code: 'LAX01', has_snapshot: true }] }];
  globalThis.fetch = async url => { requests.push(url); return { status: 200, json: async () => url === '/api/districts' ? { districts } : { total: 0, rows: [] } }; };
  await import('../../web/app.js?district-change'); await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['profile-district'].children.length, 2); assert.equal(elements['profile-station'].value, 'SFO01');
  assert.equal(elements['profile-station'].children[2].disabled, true); assert.equal(writes.length, 0);
  elements['profile-district'].value = 'two'; await elements['profile-district'].listeners.change();
  assert.equal(elements['profile-station'].value, 'LAX01'); assert.deepEqual(elements['profile-station'].children.map(node => node.value), ['', 'LAX01']);
  assert.equal(requests.at(-1), '/api/route-profiles?station=LAX01'); assert.deepEqual(writes, ['nc-ops-console.selection']);
  assert.deepEqual(JSON.parse(values.get('nc-ops-console.selection')), { district: 'two', station: 'LAX01' });
});


test('technical information uses text nodes and titles share the product name', async () => {
  const doc = { createElement: tag => ({ tag, children: [], append(...nodes) { this.children.push(...nodes); },
    set innerHTML(_) { throw new Error('innerHTML is forbidden'); } }) };
  const container = { ownerDocument: doc, children: [], append(node) { this.children.push(node); } };
  appendTechnical(container, '<img src=x>');
  const details = container.children[0];
  assert.equal(details.tag, 'details'); assert.equal(details.open, undefined);
  assert.equal(details.children[0].textContent, '技术信息');
  assert.equal(details.children[1].textContent, '<img src=x>');
  const state = pageState({ status: 200, data: { rows: [] } });
  assert.doesNotMatch(state.message, /npm|--station/); assert.equal(state.technical, 'npm run dms:scrape');
  assert.doesNotMatch(profileText.scrapeHint, /npm|--station/);
  const html = await fs.readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  const mapHtml = await fs.readFile(new URL('../../web/map.html', import.meta.url), 'utf8');
  assert.ok(html.includes(`>线路档案 · ${PRODUCT_NAME}</title>`));
  assert.ok(mapHtml.includes(`>线路地图 · ${PRODUCT_NAME}</title>`));
});
