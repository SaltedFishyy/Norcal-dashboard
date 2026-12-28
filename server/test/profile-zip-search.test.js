import '../../web/i18n.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setLanguage } from '../../web/i18n.js';

// Synthetic DOM/API doubles; never read operational snapshots or contact DMS.
class Element {
  constructor(tag = 'div') { this.tag = tag; this.children = []; this.listeners = {}; this.attributes = {}; this.style = {}; this.value = ''; this.className = ''; this.ownText = ''; }
  set textContent(value) { this.ownText = String(value); this.children = []; }
  get textContent() { return this.ownText + this.children.map(node => node.textContent).join(''); }
  append(...nodes) { this.children.push(...nodes.flatMap(node => node.fragment ? node.children : [node])); }
  replaceChildren(...nodes) { this.ownText = ''; this.children = []; this.append(...nodes); }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(key, fn) { this.listeners[key] = fn; }
  querySelector(tag) { return descendants(this).find(node => node.tag === tag); }
  showModal() { this.open = true; }
  close() { this.open = false; this.listeners.close?.(); }
  focus() { this.focused = true; }
  scrollIntoView(options) { this.scrolled = options; }
  getBoundingClientRect() { return this.rect || { top: 0, bottom: 60 }; }
}
const descendants = node => [node, ...node.children.flatMap(descendants)];
const tick = () => new Promise(resolve => setImmediate(resolve));
const reply = (data, status = 200) => ({ status, json: async () => data });

test('volume note follows visible marked rows and hides for an empty date', async t => {
  const f = await fixture(t, '?date=2026-11-08');
  const note = f.e['profile-volume-note'];
  assert.equal(note.hidden, true);
  f.state.rows = [
    { route_id: 1, route_name: 'Alpha', total_volume: 10, total_volume_source: 'dms' },
    { route_id: 2, route_name: 'Beta', total_volume: 20, total_volume_source: 'mixed' },
    { route_id: 3, route_name: 'Gamma', total_volume: 30, total_volume_source: 'daily_report' },
  ];
  await f.e.retry.listeners.click();
  assert.equal(note.hidden, false); assert.equal(note.children.length, 2);
  assert.equal(note.children[0].children[0].attributes['aria-hidden'], 'true');
  assert.match(note.textContent, /日报不可用，显示 DMS 领件量/);
  assert.match(note.textContent, /部分邮编日报中没有，用 DMS 领件量补足/);
  f.e['profile-zip'].value = 'Beta'; f.e['profile-zip'].listeners.input();
  assert.equal(note.children.length, 1); assert.match(note.textContent, /^部分邮编/);
  f.e['profile-zip'].value = 'Gamma'; f.e['profile-zip'].listeners.input(); assert.equal(note.hidden, true);
  f.state.profile = () => reply({ rows: [], total: 0, empty: true });
  await f.e.retry.listeners.click(); assert.equal(note.hidden, true);
});

test('PL list renders four columns and retains selection or returns to overview', async t => {
  const f = await fixture(t);
  f.state.rows = [
    { route_id: 2, route_name: 'Alpha', dsp_name: 'A', postal_codes: ['00123'], pickup_volume: 20, pph: 12.5, route_difficulty: 'B级 中', quoted_zip_count: 1, current_first_0_1lb_price_min: 1.75, current_first_0_1lb_price_max: 1.75 },
    { route_id: 3, route_name: 'Beta', dsp_name: 'B', postal_codes: ['00987'], pickup_volume: 10, route_difficulty: 'S级 极难' },
  ];
  await f.e['profile-station'].listeners.change();
  const list = () => f.e['profile-routes'].children;
  const selected = () => list().filter(row => row.attributes['aria-pressed'] === 'true').map(row => row.attributes['data-route-id']);
  assert.deepEqual(selected(), []);
  assert.equal(list()[0].tag, 'button');
  assert.equal(list()[0].children.length, 4);
  assert.equal(list()[0].children[0].textContent, 'AlphaA，1 个 ZIP');
  assert.equal(list()[0].children[1].textContent, '20');
  assert.equal(list()[0].children[2].textContent, '12.50');
  assert.equal(list()[0].children[3].textContent, 'B');
  assert.equal(list()[0].children[3].className, 'pc-grade pc-grade-b');
  assert.equal(list()[0].children[3].attributes['aria-label'], '难度 B');
  assert.equal(list()[0].children[3].title, 'B级 中');
  assert.equal(list()[1].children[3].className, 'pc-grade pc-grade-s');
  assert.doesNotMatch(list()[0].textContent, /\$|PPH|件/);
  assert.ok(!descendants(list()[0]).some(node => /swatch|profile-route-volume/.test(node.className)));
  await list()[1].listeners.click(); assert.deepEqual(selected(), ['3']);
  f.sort('pickup_volume:desc'); assert.deepEqual(selected(), ['3']);

  f.sort('route_difficulty:desc'); assert.equal(list()[0].attributes['data-route-id'], '3');
  assert.equal(f.e['profile-sort'].value, 'route_difficulty:desc');
  f.sort('name'); assert.deepEqual(list().map(row => row.attributes['data-route-id']), ['2', '3']);
  const filter = value => { f.e['profile-zip'].value = value; f.e['profile-zip'].listeners.input(); };
  filter('be'); assert.deepEqual(selected(), ['3']); assert.equal(list()[0].children[1].textContent, '10');
  filter('001'); assert.deepEqual(selected(), []);
  filter('missing'); assert.equal(list().length, 1); assert.equal(list()[0].textContent, '没有找到匹配的线路、DSP 或 ZIP');
  filter('Beta'); await f.submit();
  assert.equal(f.e['profile-zip'].value, ''); assert.equal(list().length, 2); assert.deepEqual(selected(), ['2']);
  assert.ok(descendants(f.e['detail-content']).some(node => node.className === 'zip-target'));
  f.e['profile-dsp'].value = 'B'; f.e['profile-dsp'].listeners.change(); assert.deepEqual(selected(), []);
  await f.e['profile-station'].listeners.change(); assert.deepEqual(selected(), []);
});

test('PL ZIP pending, uncovered and failed queries preserve selection and detail', async t => {
  const f = await fixture(t);
  await f.e['profile-routes'].children[0].listeners.click(); await tick();
  const content = f.e['detail-content'].textContent, title = f.e[ 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary'].textContent;
  const row = f.e['profile-routes'].children[0];
  const unchanged = () => {
    assert.equal(row.attributes['aria-pressed'], 'true');
    assert.equal(f.e['detail-content'].textContent, content);
    assert.equal(f.e[ 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary'].textContent, title);
  };
  let release;
  f.state.zip = () => new Promise(resolve => { release = resolve; });
  const pending = f.submit(); unchanged();
  release(reply({ status: 'uncovered' })); await pending; unchanged();
  for (const status of ['no_boundary', 'out_of_range', 'multi_station']) {
    f.state.zip = { status, owners: [] }; await f.submit(); unchanged();
  }
  f.state.zip = Error('synthetic failure'); await f.submit(); unchanged();
  assert.equal(f.result(), 'ZIP 查询失败，请稍后重试');
});

test('PL empty local or DSP filters preserve detail and distinguish an empty station', async t => {
  const f = await fixture(t);
  const content = f.e['detail-content'].textContent;
  const filter = value => { f.e['profile-zip'].value = value; f.e['profile-zip'].listeners.input(); };
  for (const value of ['abc', '99999']) {
    filter(value);
    assert.equal(f.e['profile-routes'].textContent, '没有找到匹配的线路、DSP 或 ZIP');
    assert.equal(f.e['detail-content'].textContent, content);
    assert.doesNotMatch(f.e['profile-routes'].textContent + f.e['detail-content'].textContent + f.e.message.textContent, /dms:scrape/);
  }
  filter('');
  assert.equal(f.e['profile-routes'].children[0].attributes['aria-pressed'], 'false');
  f.state.rows = [{ route_id: 2, dsp_name: 'A' }, { route_id: 3, dsp_name: 'B' }];
  await f.e['profile-station'].listeners.change();
  f.e['profile-dsp'].value = 'B'; f.e['profile-dsp'].listeners.change(); await tick();
  const dspDetail = f.e['detail-content'].textContent;
  filter('abc');
  assert.equal(f.e['profile-routes'].textContent, '没有找到匹配的线路、DSP 或 ZIP');
  assert.equal(f.e['detail-content'].textContent, dspDetail);
  assert.doesNotMatch(f.e['profile-routes'].textContent + dspDetail, /dms:scrape/);
  f.state.rows = []; await f.e.retry.listeners.click();
  assert.match(f.e['detail-content'].textContent, /该站点还没有数据，请联系管理员更新/);
});

test('PL page has persistent containers and scoped viewport/list CSS', async () => {
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  for (const name of ['profile-topbar', 'profile-layout', 'profile-sidebar', 'profile-list-columns', 'profile-detail-pane', 'profile-banners']) assert.ok(html.includes(`class="${name}"`));
  assert.match(html, /<section id="route-detail"/);
  assert.doesNotMatch(html, /<dialog|<table|id="rows"|id="table-container"|id="detail-close"/);
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\/\* PL \*\//);
  assert.match(css, /\.profile-page \{[^}]*height: 100vh; height: 100dvh; overflow: hidden/);
  assert.match(css, /\.profile-page \.profile-sidebar \{[^}]*flex-basis: 440px/);
  assert.match(css, /\.profile-page #profile-routes \{[^}]*flex: 1; min-height: 0; overflow-y: auto/);
  assert.match(css, /\.profile-page \.profile-detail-pane \{[^}]*min-width: 0;[^}]*overflow-y: auto/);
});
test('PL narrow scrolling follows row clicks only and respects reduced motion', async t => {
  let narrow = true, reduced = false;
  const f = await fixture(t, '', undefined, query => ({ matches: query.includes('max-width') ? narrow : reduced }));
  assert.equal(f.e.pane.scrolled, undefined, 'initial selection must not scroll the page');
  const click = () => f.e['profile-routes'].children[0].listeners.click();
  await click(); assert.deepEqual(f.e.pane.scrolled, { block: 'start', behavior: 'smooth' });
  reduced = true;
  await click(); assert.deepEqual(f.e.pane.scrolled, { block: 'start', behavior: 'instant' });
  delete f.e.pane.scrolled;
  f.sort('pickup_volume:desc');
  f.e['profile-zip'].value = 'Mock'; f.e['profile-zip'].listeners.input();
  await f.submit();
  assert.equal(f.e.pane.scrolled, undefined, 'sort, filter and ZIP selection must not scroll the page');
  const list = f.e['profile-routes'], row = list.children[0];
  list.scrollTop = 0; list.rect = { top: 100, bottom: 200 }; row.rect = { top: 210, bottom: 270 };
  await click(); assert.equal(list.scrollTop, 70, 'selected row remains visible inside the list');
  delete f.e.pane.scrolled; narrow = false;
  await click(); assert.equal(f.e.pane.scrolled, undefined);
  assert.deepEqual(row.scrolled, { block: 'nearest' });
});

test('PL narrow CSS and banners retain contained scrolling after legacy cleanup', async () => {
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  const narrow = css.slice(css.indexOf('@media (max-width: 750px)', css.indexOf('/* PL */')), css.indexOf('/* PC */'));
  assert.match(narrow, /\.profile-page \{[^}]*height: auto;[^}]*overflow: visible/);
  assert.match(narrow, /#profile-routes \{[^}]*max-height: 60vh; max-height: 60dvh/);
  assert.match(css, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.pl-overview-trend \.pl-chart-container \{[^}]*height: 280px/);
  assert.match(css, /@media \(max-width: 750px\) \{ \.profile-page \.pl-overview-trend \.pl-chart-container \{ height: 220px;/);
  assert.match(narrow, /\.profile-detail-pane \{[^}]*min-height: 100vh; min-height: 100dvh/, 'short/loading detail can still align with the viewport top');
  assert.match(css, /#profile-date-notice \{[^}]*font-size: var\(--fs-14\); border: 0/);
  assert.match(css, /#profile-date-latest \{[^}]*font-size: inherit; padding: 2px 6px/);
  assert.doesNotMatch(css, /#profiles (?:thead|th|\.sort-)|\.route-link\s*\{|\.zip-target-row > td/);
  assert.match(css, /\.detail-table-scroll \{ overflow: auto/);
  assert.match(css, /\.detail-metrics \{/, 'price dialog still uses this shared rule');
});

test('DV profile date drives profiles, ZIP, detail, empty state and DSP rebuilding', async t => {
  const f = await fixture(t, '?station=MOCKA&date=2026-11-08');
  assert.ok(f.calls.includes('/api/route-profiles?station=MOCKA&date=2026-11-08'));
  assert.match(f.e['profile-date-text'].textContent, /正在查看 11\/08 的数据/);
  assert.equal(f.e['profile-date-notice'].hidden, false);
  f.state.rows = [{ route_id: 2, dsp_name: 'Old' }]; await f.e.retry.listeners.click();
  f.e['profile-dsp'].value = 'Old'; f.e['profile-dsp'].listeners.change();
  f.state.rows = [{ route_id: 2, dsp_name: 'New' }]; await f.e.retry.listeners.click();
  assert.equal(f.e['profile-dsp'].value, '');
  f.state.detailStatus = 404; await f.submit();
  assert.ok(f.calls.includes('/api/route-map/zip?postal_code=00123&date=2026-11-08'));
  assert.ok(f.calls.includes('/api/route-details?route_id=2&date=2026-11-08'));
  assert.match(f.e['detail-summary'].textContent, /11\/08 的数据/);
  assert.match(f.e['detail-content'].textContent, /该日没有这条线路的详情/);
  assert.doesNotMatch(f.e['detail-content'].textContent, /抓取/);
  f.state.profile = () => reply({ rows: [], total: 0, fetched_at: null, empty: true });
  await f.e.retry.listeners.click(); assert.equal(f.e.message.textContent, '该日无数据'); assert.equal(f.e.total.textContent, '0 \u6761');
  await f.e['profile-date-latest'].listeners.click();
  assert.equal(new URL(globalThis.location.href).searchParams.has('date'), false);
  assert.equal(f.calls.at(-1), '/api/route-profiles?station=MOCKB');
});
test('DV unavailable history hides selector and restores latest while retaining other URL parameters', async t => {
  const f = await fixture(t, '?station=MOCKA&date=2026-11-08', { available: false });
  assert.equal(f.e['profile-date-field'].hidden, true);
  assert.ok(f.calls.includes('/api/route-profiles?station=MOCKA'));
  assert.equal(new URL(globalThis.location.href).searchParams.get('station'), 'MOCKA');
});
test('DV station change retains a selected day absent from its options', async t => {
  const f = await fixture(t, '?date=2026-11-06', { days: [] });
  f.e['profile-station'].value = 'MOCKB'; await f.e['profile-station'].listeners.change();
  assert.equal(f.e['profile-date'].value, '2026-11-06');
  assert.ok(f.calls.includes('/api/snapshot-days?station=MOCKB'));
  assert.ok(f.calls.includes('/api/route-profiles?station=MOCKB&date=2026-11-06'));
  assert.equal(f.calls.some(url => url.includes('/api/route-details')), false);
  assert.match(f.e['profile-date'].children.at(-1).textContent, /（空）/);
  f.e['profile-date'].value = ''; await f.e['profile-date'].listeners.change();
  assert.equal(f.e['profile-date'].children.some(option => option.value === '2026-11-06'), false);
});
let counter = 0;
const fixtureCleanup = new WeakSet();
async function fixture(t, search = '', days = { days: [{ day: '2026-11-08', has_data: true }] }, media, options = {}) {
  const previous = { document: globalThis.document, fetch: globalThis.fetch, localStorage: globalThis.localStorage, location: globalThis.location, history: globalThis.history, matchMedia: globalThis.matchMedia };
  if (media) globalThis.matchMedia = media;
  globalThis.location = { search, href: 'http://localhost/' + search };
  globalThis.history = { replaceState: (_, __, href) => { globalThis.location.href = href; globalThis.location.search = new URL(href).search; } };
  if (!fixtureCleanup.has(t)) {
    fixtureCleanup.add(t);
    t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  }
  const ids = ['updated', 'total', 'profile-list-title', 'profile-list-columns', 'profile-routes', 'profile-volume-note', 'message', 'retry', 'profiles', 'profile-station', 'profile-district', 'profile-dsp', 'profile-zip-form', 'profile-zip', 'profile-zip-result', 'route-detail', 'detail-content', 'detail-close', 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary'];
  ids.push('detail-back', 'profile-date', 'profile-date-field', 'profile-date-notice', 'profile-date-text', 'profile-date-latest');
  const e = Object.fromEntries(ids.map(id => [id, new Element()]));
  e['profile-sort'] = new Element('select'); e['profile-sort'].value = 'name';
  const button = new Element('button'); e['profile-zip-form'].append(button);
  e.pane = new Element();
  globalThis.document = { getElementById: id => e[id], querySelector: selector => selector === '.profile-detail-pane' ? e.pane : selector === '.profile-list-columns' ? e['profile-list-columns'] : null, createElement: tag => Object.assign(new Element(tag), { ownerDocument: globalThis.document }), createElementNS: (_, tag) => new Element(tag), createDocumentFragment: () => Object.assign(new Element(), { fragment: true }) };
  const saved = [], calls = [];
  globalThis.localStorage = { getItem: () => null, setItem: (key, value) => saved.push({ key, value: JSON.parse(value) }) };
  const districts = options.districts || ['first', 'second', 'unassigned'].map((id, i) => ({ id, name_zh: id, stations: [{ code: ['MOCKA', 'MOCKB', 'MOCKC'][i], has_snapshot: true }] }));
  const state = { zip: { status: 'covered', station: 'MOCKB', route_id: 2, route_name: 'Mock B', route: { dsp_name: 'Mock DSP' }, dsp_name: 'Fallback' },
    rows: [{ route_id: 2, route_name: 'Mock B', station: 'MOCKB' }], zips: [{ postal_code: '00123' }], detailStatus: 200, ...options.state };
  globalThis.fetch = async url => {
    calls.push(url);
    if (url.startsWith('/api/route-history')) return reply({ available: false });
    if (url === '/api/districts') return reply({ districts });
    if (url.startsWith('/api/snapshot-days')) return reply(days);
    if (url.startsWith('/api/route-profiles')) return state.profile ? state.profile(url) : reply({ total: state.rows.length, rows: state.rows, fetched_at: '2026-10-08T12:00:00Z' });
    if (url.startsWith('/api/route-details')) return state.detail ? state.detail() : reply(state.detailStatus === 404 ? { error: 'route_detail_not_found' } : { zips: state.zips }, state.detailStatus);
    if (state.zip instanceof Error) throw state.zip;
    return typeof state.zip === 'function' ? state.zip(url) : reply(state.zip, state.zipStatus || 200);
  };
  const { startup } = await import(`../../web/app.js?pz1=${++counter}`);
  if (options.beforeStartupCompletes) await options.beforeStartupCompletes({ e, state, calls });
  await startup;
  const submit = async (value = '00123') => { e['profile-zip'].value = value; return e['profile-zip-form'].listeners.submit({ preventDefault() {} }); };
  const sort = value => { e['profile-sort'].value = value; e['profile-sort'].listeners.change(); };
  return { e, state, calls, saved, button, submit, sort, result: () => e['profile-zip-result'].textContent };
}

test('language switch redraws selected list and ZIP choices without requests', async t => {
  const f = await fixture(t, '', undefined, undefined, { state: { rows: [
    { route_id: 2, route_name: 'Alpha', dsp_name: 'Carrier', postal_codes: ['00123'] },
    { route_id: 3, route_name: 'Beta', dsp_name: 'Other', postal_codes: ['00123'] },
  ] } });
  f.e['profile-dsp'].value = 'Carrier'; f.e['profile-dsp'].listeners.change();
  f.sort('pickup_volume:desc');
  f.e['profile-zip'].value = 'Alpha'; f.e['profile-zip'].listeners.input();
  await f.e['profile-routes'].children[0].listeners.click();
  f.e['profile-routes'].scrollTop = 42;
  const original = f.e['profile-routes'].textContent, calls = f.calls.length;
  setLanguage('en');
  assert.equal(f.calls.length, calls);
  assert.equal(f.e['profile-routes'].scrollTop, 42);
  assert.equal(f.e['profile-routes'].children[0].attributes['aria-pressed'], 'true');
  assert.equal(f.e['profile-routes'].children[0].scrolled, undefined);
  assert.equal(f.e['profile-dsp'].value, 'Carrier');
  assert.equal(f.e['profile-sort'].value, 'pickup_volume:desc');
  assert.equal(f.e['profile-zip'].value, 'Alpha');
  assert.doesNotMatch(f.e['profile-routes'].textContent, /[\u3400-\u9fff]/u);
  setLanguage('zh'); assert.equal(f.e['profile-routes'].textContent, original);
  f.state.zip = { status: 'multi_station', owners: [{ station: 'MOCKB', route_id: 2, route_name: 'Alpha' }] };
  await f.submit(); const before = f.calls.length;
  setLanguage('en'); assert.equal(f.calls.length, before);
  assert.match(f.result(), /Choose a station and route/);
  await f.e['profile-zip-result'].children[0].listeners.click();
  assert.ok(f.calls.length > before);
  setLanguage('zh');
});

test('language switch redraws overview, all stations, empty, error and loading without fetching', async t => {
  const f = await fixture(t, '?date=2026-11-08');
  const check = element => {
    const original = element.textContent, calls = f.calls.length;
    setLanguage('en');
    assert.equal(f.calls.length, calls);
    assert.doesNotMatch(element.textContent, /[\u3400-\u9fff]/u);
    setLanguage('zh');
    assert.equal(element.textContent, original);
    assert.equal(f.calls.length, calls);
  };
  check(f.e['detail-title']);
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change();
  check(f.e['profile-list-title']);
  f.e['profile-station'].value = 'MOCKA'; await f.e['profile-station'].listeners.change();
  f.state.profile = () => reply({ rows: [], total: 0, empty: true });
  await f.e.retry.listeners.click(); check(f.e.message);
  f.state.profile = () => reply({}, 500);
  await f.e.retry.listeners.click(); check(f.e.message);
  let release;
  f.state.profile = () => new Promise(resolve => { release = resolve; });
  const pending = f.e.retry.listeners.click();
  check(f.e.message);
  release(reply({ rows: [], total: 0, empty: true })); await pending;
  assert.equal(f.e.message.textContent, '该日无数据');
});

test('language switch never retries overview comparisons, including failures', async t => {
  const days = { days: [{ day: '2026-11-08', has_data: true }, { day: '2026-11-07', has_data: true }] };
  const f = await fixture(t, '?date=2026-11-08', days);
  await tick();
  let count = f.calls.length;
  setLanguage('en'); setLanguage('zh'); assert.equal(f.calls.length, count);
  f.state.profile = url => url.includes('2026-11-07') ? reply({}, 500) : reply({ rows: f.state.rows, total: f.state.rows.length });
  await f.e['profile-station'].listeners.change(); await tick();
  count = f.calls.length;
  setLanguage('en'); setLanguage('zh'); assert.equal(f.calls.length, count);
});

test('English profile list, overview, date and ZIP feedback', async t => {
  setLanguage('en'); t.after(() => setLanguage('zh'));
  const districts = [{ id: 'first', name_zh: '测试片区', name_en: 'Test District', stations: [{ code: 'MOCKA', has_snapshot: true }] }];
  const f = await fixture(t, '?date=2026-12-15', { days: [{ day: '2026-12-14', has_data: true }] }, undefined, { districts,
    state: { rows: [{ route_id: 2, route_name: 'Alpha', dsp_name: 'Carrier', postal_codes: ['00123'], route_difficulty: 'A级 难' }] } });
  const clean = (...elements) => {
    for (const element of elements) for (const item of descendants(element)) {
      assert.doesNotMatch(item.ownText + (item.title || '') + (item.attributes['aria-label'] || ''), /[\u3400-\u9fff]/u);
    }
  };
  assert.equal(f.e.total.textContent, '1 route');
  assert.equal(f.e['profile-routes'].children[0].children[0].textContent, 'AlphaCarrier, 1 ZIP');
  assert.equal(f.e['profile-routes'].children[0].children[3].title, 'A Hard');
  clean(f.e['profile-routes'], f.e['detail-title'], f.e['detail-summary']);
  f.state.rows.push({ route_id: 3, route_name: 'Beta', postal_codes: ['00123', '00124'] });
  await f.e.retry.listeners.click(); assert.equal(f.e.total.textContent, '2 routes');
  f.e['profile-zip'].value = 'Alpha'; f.e['profile-zip'].listeners.input(); assert.equal(f.e.total.textContent, '1 / 2 routes');
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change();
  assert.equal(f.e['detail-title'].textContent, 'Test District Overview'); clean(f.e['profile-routes']);
  f.e['profile-station'].value = 'MOCKA'; await f.e['profile-station'].listeners.change();
  for (const status of ['uncovered', 'no_boundary', 'out_of_range', 'multi_station']) {
    f.state.zip = { status, owners: [] }; await f.submit(); clean(f.e['profile-zip-result']);
  }
  f.state.zip = { status: 'covered', station: 'UNKNOWN', route_id: 2 }; await f.submit(); clean(f.e['profile-zip-result']);
  f.state.zip = { status: 'covered', station: 'MOCKA', route_id: 999 }; await f.submit(); clean(f.e['profile-zip-result']);
  f.state.zip = { status: 'covered_no_boundary', station: 'MOCKA', route_id: 2, route_name: 'Alpha' };
  f.e['profile-dsp'].value = 'Carrier'; f.e['profile-dsp'].listeners.change();
  f.state.zip.route_id = 3; await f.submit(); clean(f.e['profile-zip-result']);
  assert.match(f.result(), /Show Route/);
  await f.e['profile-zip-result'].children[0].listeners.click(); clean(f.e['profile-zip-result']);
  f.state.zip = Error('failure'); await f.submit(); clean(f.e['profile-zip-result']);
  f.state.profile = () => reply({ rows: [], total: 0, empty: true });
  f.e['profile-station'].value = 'MOCKA'; await f.e['profile-station'].listeners.change();
  clean(f.e['detail-content'], f.e.message);
  f.state.profile = () => reply({}, 500); await f.e.retry.listeners.click(); clean(f.e.message);
});

test('PC-T11 dated empty state selects the nearest earlier day and preserves latest retry', async t => {
  const f = await fixture(t, '?date=2026-12-15', { days: [
    { day: '2026-12-13', has_data: true }, { day: '2026-12-14', has_data: true },
    { day: '2026-12-15', has_data: false }, { day: '2026-12-16', has_data: true },
  ] });
  f.state.profile = url => url.includes('date=2026-12-15') ? reply({ empty: true, total: 0, rows: [] }) : reply({ total: 0, rows: [] });
  await f.e.retry.listeners.click();
  let box = f.e['detail-content'].children[0];
  assert.deepEqual(box.children.map(child => child.textContent), ['12/15 没有数据', '最近有数据的是 12/14', '查看 12/14']);
  assert.equal(f.e.retry.hidden, true); assert.equal(f.e['profile-list-columns'].hidden, true);
  assert.equal(f.e['detail-title'].hidden, true); assert.equal(f.e.total.textContent, '0 条');
  await box.children[2].listeners.click();
  assert.match(globalThis.location.search, /date=2026-12-14/);
  assert.equal(f.e['profile-date'].value, '2026-12-14');
  assert.equal(f.e['detail-title'].hidden, false); assert.equal(f.e['profile-list-columns'].hidden, false);
  await f.e['profile-date-latest'].listeners.click();
  assert.equal(f.e.retry.hidden, false);
  f.state.profile = () => reply({ error: 'internal_error' }, 500);
  await f.e.retry.listeners.click(); assert.equal(f.e.retry.hidden, false);
});

test('PC-T11 dated empty state without earlier data has no button', async t => {
  const f = await fixture(t, '?date=2026-12-15', { days: [{ day: '2026-12-16', has_data: true }] });
  f.state.profile = () => reply({ empty: true, total: 0, rows: [] });
  await f.e.retry.listeners.click();
  assert.deepEqual(f.e['detail-content'].children[0].children.map(child => child.textContent), ['12/15 没有数据', '这个站点在此之前没有数据']);
});

test('PD1 options, filtering before sorting, totals, source preservation and selection retention', async t => {
  const f = await fixture(t), select = f.e['profile-dsp'];
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<label for="profile-dsp">DSP<\/label>/);
  assert.match(html, /<select id="profile-dsp" disabled>/);
  f.state.rows = Object.freeze([
    Object.freeze({ route_id: 1, dsp_name: ' Z ', pickup_volume: 0 }),
    Object.freeze({ route_id: 2, dsp_name: 'A', pickup_volume: 4 }),
    Object.freeze({ route_id: 3, dsp_name: 'Z', pickup_volume: 8 }),
    Object.freeze({ route_id: 4, dsp_name: ' ' }),
    Object.freeze({ route_id: 5 }),
  ]);
  const before = structuredClone(f.state.rows);
  await f.e['profile-station'].listeners.change();
  assert.deepEqual(select.children.map(option => option.value), ['', 'A', 'Z']);
  assert.equal(select.children[0].textContent, '全部 DSP'); assert.equal(select.disabled, false);
  assert.equal(f.e.total.textContent, '5 \u6761');
  select.value = 'Z'; select.listeners.change();
  const order = () => f.e['profile-routes'].children.map(row => row.attributes['data-route-id']);
  assert.deepEqual(order(), ['1', '3']); assert.equal(f.e.total.textContent, '2 / 5 \u6761');
  f.sort('pickup_volume:desc'); assert.deepEqual(order(), ['3', '1']);
  f.sort('pickup_volume:asc'); assert.deepEqual(order(), ['1', '3']);
  select.value = ''; select.listeners.change(); assert.deepEqual(order(), ['1', '2', '3', '4', '5']);
  assert.deepEqual(f.state.rows, before);
  select.value = 'Z'; select.listeners.change();
  f.e['profile-district'].value = 'second'; await f.e['profile-district'].listeners.change();
  assert.equal(select.value, 'Z');
  f.state.rows = [{ route_id: 6, dsp_name: 'B' }];
  await f.e['profile-station'].listeners.change();
  assert.equal(select.value, ''); assert.deepEqual(select.children.map(option => option.value), ['', 'B']);
  f.state.rows = []; await f.e.retry.listeners.click();
  assert.deepEqual(select.children.map(option => option.value), ['']); assert.equal(select.disabled, false);
  assert.equal(f.e.total.textContent, '0 \u6761');
  let release; f.state.profile = () => new Promise(resolve => { release = resolve; });
  const pending = f.e.retry.listeners.click(); assert.equal(select.disabled, true);
  release(reply({ error: 'internal_error' }, 500)); await pending; assert.equal(select.disabled, true);
  assert.ok(f.saved.every(write => !Object.hasOwn(write.value, 'dsp')));
});

test('PD1 DSP change clears ZIP feedback and highlight while keeping a persistent panel and invalidates pending queries', async t => {
  const f = await fixture(t);
  f.state.rows = [{ route_id: 2, dsp_name: 'A' }, { route_id: 3, dsp_name: 'B' }];
  await f.e['profile-station'].listeners.change();
  await f.submit(); assert.equal(f.e['route-detail'].open, undefined);
  const oldRow = f.e['profile-routes'].children[0];
  f.e['profile-dsp'].value = 'A'; f.e['profile-dsp'].listeners.change();
  assert.equal(f.result(), ''); assert.equal(oldRow.className, 'profile-route');
  assert.equal(f.e['profile-routes'].children[0].className, 'profile-route'); assert.equal(f.e['route-detail'].open, undefined);
  assert.equal(f.e['profile-zip'].value, '');
  let release; f.state.zip = () => new Promise(resolve => { release = resolve; });
  const pending = f.submit();
  f.e['profile-dsp'].value = 'B'; f.e['profile-dsp'].listeners.change();
  release(reply({ status: 'covered', station: 'MOCKB', route_id: 2 })); await pending;
  assert.equal(f.result(), ''); assert.equal(f.e['profile-dsp'].value, 'B');
  assert.equal(f.e['route-detail'].open, undefined);
});

test('PD1 excluded ZIP offers explicit reveal; stale buttons cannot change filters; multi-station uses same path', async t => {
  const f = await fixture(t), select = f.e['profile-dsp'];
  f.state.rows = [{ route_id: 2, dsp_name: 'B' }, { route_id: 3, dsp_name: 'A' }];
  await f.e['profile-station'].listeners.change();
  select.value = 'A'; select.listeners.change();
  await f.submit();
  assert.equal(select.value, 'A'); assert.equal(f.e['profile-routes'].children[0].attributes['data-route-id'], '3');
  assert.match(f.result(), /ZIP 00123 · 站点 MOCKB · 线路 Mock B · DSP Mock DSP · 不在当前 DSP 筛选（A）中/);
  const stale = f.e['profile-zip-result'].children[0]; assert.equal(stale.textContent, '显示该线路');
  f.state.zip = { status: 'uncovered' }; await f.submit('00987');
  await stale.listeners.click(); assert.equal(select.value, 'A'); assert.match(f.result(), /未找到/);
  f.state.zip = { status: 'multi_station', owners: [{ station: 'MOCKC', route_id: 2, route_name: 'Mock C' }] };
  await f.submit(); await f.e['profile-zip-result'].children[0].listeners.click();
  assert.equal(select.value, 'A'); assert.match(f.result(), /不在当前 DSP 筛选/);
  await f.e['profile-zip-result'].children[0].listeners.click();
  assert.equal(select.value, ''); assert.equal(f.e.total.textContent, '2 \u6761');
  assert.equal(f.e['profile-routes'].children[0].className, 'profile-route zip-target-row'); assert.equal(f.e['route-detail'].open, undefined);
  assert.ok(descendants(f.e['detail-content']).some(node => node.className === 'zip-target'));
  select.value = 'B'; select.listeners.change();
  f.state.zip = { status: 'covered', station: 'MOCKC', route_id: 2 }; await f.submit();
  assert.equal(select.value, 'B'); assert.equal(f.e['profile-routes'].children[0].className, 'profile-route zip-target-row');
});

test('NAV1 shared navigation, active state and larger click targets', async () => {
  for (const [name, active] of [['index', '/'], ['map', '/map']]) {
    const html = await readFile(new URL(`../../web/${name}.html`, import.meta.url), 'utf8');
    const nav = html.match(/<nav class="page-nav" aria-label="页面"[^>]*>(.*?)<\/nav>/s)?.[1];
    assert.ok(nav); assert.match(nav, /href="\/"/); assert.match(nav, /href="\/map"/);
    assert.equal((nav.match(/aria-current="page"/g) || []).length, 1);
    assert.ok(nav.includes(`href="${active}" aria-current="page"`));
    if (name === 'map') { assert.match(nav, /data-map-text="profiles"/); assert.match(nav, /data-map-text="title"/); }
  }
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.page-nav a \{[^}]*font-size: var\(--fs-16\);[^}]*padding: 8px 12px/);
  assert.match(css, /\.page-nav a\[aria-current="page"\]/);
  assert.match(css, /\.page-nav a:focus-visible/);
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="profile-zip-form">.*<button type="submit" aria-label="搜索"[^>]*>.*<\/button><\/form>/);
});

test('PZ1 form validation never requests invalid ZIPs; pending query disables submit', async t => {
  const f = await fixture(t), initial = f.calls.length;
  for (const input of ['', '1234', '123456', 'abcde', '１２３４５']) { await f.submit(input); assert.equal(f.result(), ''); }
  assert.equal(f.calls.length, initial);
  let release; f.state.zip = () => new Promise(resolve => { release = resolve; });
  const pending = f.submit(' 00123 '); assert.equal(f.button.disabled, true); assert.equal(f.result(), '查询中…');
  release(reply({ status: 'uncovered' })); await pending;
  assert.equal(f.calls.at(-1), '/api/route-map/zip?postal_code=00123'); assert.equal(f.button.disabled, false);
});

test('PZ1 covered ZIP crosses district through shared selection, highlights and scrolls both rows', async t => {
  const f = await fixture(t); await f.submit();
  assert.equal(f.e['profile-district'].value, 'second'); assert.equal(f.e['profile-station'].value, 'MOCKB');
  assert.deepEqual(f.saved.at(-1).value, { district: 'second', station: 'MOCKB' });
  const row = f.e['profile-routes'].children[0]; assert.equal(row.className, 'profile-route zip-target-row'); assert.deepEqual(row.scrolled, { block: 'nearest' });
  assert.equal(f.e['route-detail'].open, undefined);
  const zip = descendants(f.e['detail-content']).find(node => node.className === 'zip-target');
  assert.ok(zip); assert.deepEqual(zip.scrolled, { block: 'center' });
  assert.equal(f.result(), 'ZIP 00123 · 站点 MOCKB · 线路 Mock B · DSP Mock DSP');
  assert.equal(row.attributes['aria-pressed'], 'true');
  f.state.zip.station = 'MOCKC'; await f.submit(); assert.equal(f.e['profile-district'].value, 'unassigned');
});

test('PZ1 multi_station waits for explicit owner choice', async t => {
  const f = await fixture(t);
  f.state.zip = { status: 'multi_station', owners: [{ station: 'MOCKB', route_id: 2, route_name: 'Mock B' }, { station: 'MOCKC', route_id: 2, route_name: 'Mock C' }] };
  await f.submit(); assert.equal(f.e['profile-station'].value, 'MOCKA'); assert.equal(f.saved.length, 0);
  assert.equal(f.e['profile-zip-result'].children.length, 2);
  await f.e['profile-zip-result'].children[1].listeners.click();
  assert.equal(f.e['profile-station'].value, 'MOCKC'); assert.equal(f.e['profile-routes'].children[0].className, 'profile-route zip-target-row');
});

test('PZ1 distinct statuses and fixed errors, with omitted empty fields and DSP fallback', async t => {
  const f = await fixture(t); f.state.zip.status = 'covered_no_boundary'; await f.submit();
  assert.match(f.result(), /有线路归属，但无地图边界/);
  f.state.zip = { status: 'covered', station: 'MOCKB', route_id: 2, route_name: '', dsp_name: 'Fallback' }; await f.submit();
  assert.equal(f.result(), 'ZIP 00123 · 站点 MOCKB · DSP Fallback');
  delete f.state.zip.dsp_name; await f.submit(); assert.equal(f.result(), 'ZIP 00123 · 站点 MOCKB');
  for (const [status, text] of [['uncovered', '当前数据中未找到该 ZIP 的线路归属'], ['no_boundary', '当前数据中未找到该 ZIP 的线路归属（该 ZIP 也没有地图边界）'], ['out_of_range', '该 ZIP 不在当前数据覆盖的州范围内，未找到线路归属']]) {
    f.state.zip = { status }; await f.submit(); assert.equal(f.result(), text); assert.equal(f.e['profile-zip-result'].className, '');
  }
  for (const status of [400, 500]) { f.state.zipStatus = status; await f.submit(); assert.equal(f.result(), 'ZIP 查询失败，请稍后重试'); assert.equal(f.e['profile-zip-result'].className, 'zip-error'); }
  f.state.zipStatus = 200; f.state.zip = Error('private response'); await f.submit(); assert.equal(f.result(), 'ZIP 查询失败，请稍后重试');
});

test('PZ1 missing station, missing route, absent ZIP and absent detail keep real empty states', async t => {
  const f = await fixture(t); f.state.zip.station = 'UNKNOWN'; await f.submit();
  assert.equal(f.result(), '该 ZIP 属于 UNKNOWN，但当前片区配置中没有这个站点');
  f.state.zip.station = 'MOCKB'; f.state.rows = []; await f.submit(); assert.equal(f.result(), '当前快照中找不到该线路');
  f.state.rows = [{ route_id: 2, route_name: 'Mock B' }]; await f.e.retry.listeners.click();
  f.state.zips = [{ postal_code: '00987' }]; await f.submit(); assert.match(f.result(), /该线路的 ZIP 明细中没有这个 ZIP/);
  f.state.detailStatus = 404; await f.submit(); assert.doesNotMatch(f.result(), /该线路的 ZIP 明细中没有这个 ZIP/);
  assert.match(f.e['detail-content'].textContent, /该线路暂无详细数据/);
});

test('PZ1 newer query wins; manual selectors invalidate pending searches and clear highlights', async t => {
  const f = await fixture(t); let release;
  f.state.zip = () => new Promise(resolve => { release = resolve; }); const old = f.submit();
  f.state.zip = { status: 'out_of_range' }; await f.submit('99999');
  release(reply({ status: 'covered', station: 'MOCKB', route_id: 2 })); await old;
  assert.equal(f.e['profile-station'].value, 'MOCKA'); assert.match(f.result(), /不在当前数据覆盖/);
  f.state.zip = { status: 'covered', station: 'MOCKB', route_id: 2 }; await f.submit();
  f.e['profile-station'].value = 'MOCKB'; await f.e['profile-station'].listeners.change();
  assert.equal(f.e['profile-routes'].children[0].className, 'profile-route'); assert.equal(f.e['route-detail'].open, undefined); assert.equal(f.e['profile-zip'].value, '');
  f.state.zip = () => new Promise(resolve => { release = resolve; }); const pending = f.submit();
  f.e['profile-district'].value = 'first'; await f.e['profile-district'].listeners.change();
  release(reply({ status: 'covered', station: 'MOCKC', route_id: 2 })); await pending;
  assert.equal(f.e['profile-district'].value, 'first'); assert.equal(f.e['profile-routes'].children[0].className, 'profile-route');
});

test('PZ1 a new query during profile or detail loading blocks stale highlight and feedback', async t => {
  const f = await fixture(t); let release;
  f.state.profile = () => new Promise(resolve => { release = resolve; });
  const old = f.submit(); await tick();
  f.state.zip = { status: 'uncovered' }; await f.submit('00987');
  release(reply({ rows: f.state.rows, total: 1 })); await old;
  assert.equal(f.e['profile-routes'].children[0].className, 'profile-route'); assert.match(f.result(), /未找到/);
  delete f.state.profile; f.state.zip = { status: 'covered', station: 'MOCKB', route_id: 2 };
  f.state.detail = () => new Promise(resolve => { release = resolve; });
  const detail = f.submit(); await tick();
  f.state.zip = { status: 'out_of_range' }; await f.submit('99999');
  release(reply({ zips: f.state.zips })); await detail;
  assert.equal(f.e['route-detail'].open, undefined); assert.match(f.result(), /不在当前数据覆盖/);
  assert.equal(descendants(f.e['detail-content']).filter(node => node.className === 'zip-target').length, 0);
});

test('PZ1 latest covered query waits for an already loading target station', async t => {
  const f = await fixture(t); let release;
  f.state.profile = () => new Promise(resolve => { release = resolve; });
  const old = f.submit('00987'); await tick();
  const latest = f.submit('00123'); await tick();
  assert.equal(f.e['profile-station'].value, 'MOCKB');
  release(reply({ rows: f.state.rows, total: 1 })); await Promise.all([old, latest]);
  assert.match(f.result(), /^ZIP 00123/); assert.equal(f.e['profile-routes'].children[0].className, 'profile-route zip-target-row');
  // Only the latest ZIP highlight opens a route.
  assert.equal(f.calls.filter(url => url.includes('/api/route-details')).length, 1);
  assert.equal(f.calls.at(-1), '/api/route-details?route_id=2');
  assert.ok(descendants(f.e['detail-content']).some(node => node.className === 'zip-target'));
});

 test('PS1 header cycle, exclusive sort, no requests, selector retention and ZIP target by ID', async t => {
  const f = await fixture(t);
  f.state.rows = [{ route_id: 2, route_name: 'Target', pickup_volume: 0, pph: 5 }, { route_id: 3, route_name: 'Other', pickup_volume: 10, pph: 1 }];
  await f.e['profile-station'].listeners.change();
  const select = f.e['profile-sort'];
  const order = () => f.e['profile-routes'].children.map(row => row.attributes['data-route-id']);
  const initial = f.calls.length, writes = f.saved.length;
  assert.equal(select.value, 'name');
  f.sort('pickup_volume:desc'); assert.deepEqual(order(), ['3', '2']); assert.equal(select.value, 'pickup_volume:desc');
  f.sort('pickup_volume:asc'); assert.deepEqual(order(), ['2', '3']);
  f.sort('name'); assert.deepEqual(order(), ['3', '2']);
  f.sort('pickup_volume:desc'); f.sort('pph:desc'); assert.deepEqual(order(), ['2', '3']); assert.equal(select.value, 'pph:desc');
  assert.equal(f.calls.length, initial); assert.equal(f.saved.length, writes);
  f.sort('pickup_volume:desc');
  await f.e['profile-station'].listeners.change(); assert.deepEqual(order(), ['3', '2']);
  f.e['profile-district'].value = 'second'; await f.e['profile-district'].listeners.change(); assert.deepEqual(order(), ['3', '2']);
  f.e['profile-district'].value = 'first'; await f.e['profile-district'].listeners.change();
  await f.submit(); assert.deepEqual(order(), ['3', '2']);
  assert.equal(f.e['profile-routes'].children[1].className, 'profile-route zip-target-row'); assert.equal(select.value, 'pickup_volume:desc');

});

test('PS1 fresh page defaults to name order with the name option active', async t => {
  const f = await fixture(t);
  assert.equal(f.e['profile-sort'].value, 'name');
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  const options = [...html.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)].filter(([, value]) => value === 'name' || value.includes(':'));
  assert.deepEqual(options.map(([, value]) => value), ['name', 'pickup_volume:desc', 'pickup_volume:asc', 'pph:desc', 'pph:asc', 'price:desc', 'price:asc', 'route_difficulty:desc', 'route_difficulty:asc']);
});

test('RM13c profile presentation retains metric values and filter totals', async t => {
  const f = await fixture(t);
  const { formatUpdated, formatTopUpdated } = await import('../../web/format.js');
  assert.equal(f.e.updated.textContent, formatTopUpdated('2026-10-08T12:00:00Z'));
  assert.equal(f.e.updated.title, '2026-10-08T12:00:00Z');
  f.state.rows = [{ route_id: 1, dsp_name: 'A' }, { route_id: 2, dsp_name: 'B' }];
  await f.e['profile-station'].listeners.change();
  assert.equal(f.e.total.textContent, '2 \u6761');
  f.e['profile-dsp'].value = 'A'; f.e['profile-dsp'].listeners.change();
  assert.equal(f.e.total.textContent, '1 / 2 \u6761');
  assert.equal(f.e.updated.textContent, formatTopUpdated('2026-10-08T12:00:00Z'));
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /href="\/" aria-current="page"[^>]*>线路档案/);
  assert.match(html, /id="profile-data-summary"/);
  assert.match(html, /<select id="profile-sort" aria-label="排序"/);
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.profile-page #profile-sort'));
});

test('profile local search matches DSP, route and ZIP alongside the DSP filter', async t => {
  const f = await fixture(t);
  f.state.rows = [
    { route_id: 1, route_name: 'Alpha', dsp_name: 'SFO-UNS', postal_codes: ['00123'] },
    { route_id: 2, route_name: 'UNS route', dsp_name: null, postal_codes: ['00987'] },
    { route_id: 3, route_name: 'Beta', dsp_name: 'Other', postal_codes: ['12345'] },
    { route_id: 4, route_name: 'Gamma', postal_codes: ['55555'] },
  ];
  await f.e.retry.listeners.click();
  const filter = value => { f.e['profile-zip'].value = value; f.e['profile-zip'].listeners.input(); };
  const ids = () => f.e['profile-routes'].children.filter(row => row.attributes['data-route-id']).map(row => row.attributes['data-route-id']).sort();
  filter('uNs'); assert.deepEqual(ids(), ['1', '2']); assert.equal(f.e.total.textContent, '2 / 4 条');
  f.e['profile-dsp'].value = 'SFO-UNS'; f.e['profile-dsp'].listeners.change();
  assert.deepEqual(ids(), ['1']); assert.equal(f.e.total.textContent, '1 / 4 条');
  f.e['profile-dsp'].value = ''; f.e['profile-dsp'].listeners.change();
  filter('001'); assert.deepEqual(ids(), ['1']);
  filter('234'); assert.deepEqual(ids(), []);
  filter('gamma'); assert.deepEqual(ids(), ['4']);
  await tick();
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<label for="profile-zip" class="sr-only"[^>]*>搜索线路、DSP 或 ZIP<\/label>/);
  assert.match(html, /id="profile-zip" placeholder="搜索线路、DSP 或 ZIP"/);
});

test('profile count reflects search and DSP filters together', async t => {
  const f = await fixture(t);
  f.state.rows = [
    { route_id: 1, route_name: 'Route 10', dsp_name: 'A' },
    { route_id: 2, route_name: 'Route 9', dsp_name: 'A' },
    { route_id: 3, route_name: 'Route 9B', dsp_name: 'B' },
  ];
  await f.e.retry.listeners.click();
  const filter = value => { f.e['profile-zip'].value = value; f.e['profile-zip'].listeners.input(); };
  assert.equal(f.e.total.textContent, '3 \u6761');
  filter('9'); assert.equal(f.e.total.textContent, '2 / 3 \u6761');
  f.e['profile-dsp'].value = 'A'; f.e['profile-dsp'].listeners.change();
  assert.equal(f.e.total.textContent, '1 / 3 \u6761');
  filter('missing'); assert.equal(f.e.total.textContent, '0 / 3 \u6761');
  assert.equal(f.e['profile-routes'].textContent, '\u6ca1\u6709\u627e\u5230\u5339\u914d\u7684\u7ebf\u8def\u3001DSP \u6216 ZIP');
  f.e['profile-dsp'].value = ''; f.e['profile-dsp'].listeners.change();
  filter(''); assert.equal(f.e.total.textContent, '3 \u6761');
});

test('UX3 profile URL selects route, reports missing route and removes one-shot parameters', async t => {
  const f = await fixture(t, '?district=first&station=MOCKA&date=2026-11-08&route=2');
  assert.equal(f.e['profile-routes'].children[0].attributes['aria-pressed'], 'true');
  assert.equal(globalThis.location.search, '?district=first&station=MOCKA&date=2026-11-08');
  const g = await fixture(t, '?route=999');
  assert.equal(g.result(), '当前快照中找不到该线路');
  assert.equal(globalThis.location.search, '');
});

test('UX3 ZIP URL takes priority and follows cross-station lookup once', async t => {
  const f = await fixture(t, '?district=first&station=MOCKA&route=999&zip=00123');
  assert.equal(f.e['profile-station'].value, 'MOCKB');
  assert.match(f.result(), /ZIP 00123/);
  assert.ok(descendants(f.e['detail-content']).some(node => node.className === 'zip-target'));
  assert.equal(globalThis.location.search, '?district=second&station=MOCKB');
  const count = f.calls.filter(url => url.startsWith('/api/route-map/zip')).length;
  await f.e['profile-station'].listeners.change();
  assert.equal(f.calls.filter(url => url.startsWith('/api/route-map/zip')).length, count);
});


test('UX3 profile URL clears ignored parameters on empty date, failed load and invalid values', async t => {
  for (const [search, state] of [
    ['?district=first&station=MOCKA&date=2026-11-08&zip=00123', { profile: () => reply({ empty: true, rows: [], total: 0 }) }],
    ['?district=first&station=MOCKA&date=2026-11-08&zip=00123', { profile: () => reply({ error: 'internal_error' }, 500) }],
    ['?district=first&station=MOCKA&date=2026-11-08&route=abc&zip=123', {}],
  ]) {
    const f = await fixture(t, search, undefined, undefined, { state });
    assert.equal(f.calls.filter(url => url.startsWith('/api/route-map/zip')).length, 0);
    assert.equal(globalThis.location.search, '?district=first&station=MOCKA&date=2026-11-08');
  }
});

test('UX3 profile URL yields to a newer station change or ZIP search', async t => {
  for (const action of ['station', 'zip']) {
    let release, started;
    const waiting = new Promise(resolve => { started = resolve; });
    let first = true;
    const f = await fixture(t, '?district=first&station=MOCKA&route=999&zip=00123', undefined, undefined, {
      state: { profile: () => {
        if (!first) return reply({ rows: [{ route_id: 2 }], total: 1 });
        first = false; started(); return new Promise(resolve => { release = resolve; });
      }, zip: { status: 'uncovered' } },
      beforeStartupCompletes: async ({ e }) => {
        await waiting;
        if (action === 'station') { e['profile-station'].value = 'MOCKA'; await e['profile-station'].listeners.change(); }
        else { e['profile-zip'].value = '00987'; await e['profile-zip-form'].listeners.submit({ preventDefault() {} }); }
        release(reply({ rows: [{ route_id: 2 }], total: 1 }));
      },
    });
    assert.equal(f.calls.filter(url => url.includes('postal_code=00123')).length, 0);
    assert.equal(globalThis.location.search, '?district=first&station=MOCKA');
  }
});


test('PAS-T1 all stations load concurrently, preserve identities and reject stale responses', async t => {
  const districts = [{ id: 'first', stations: [{ code: 'MOCKA', has_snapshot: true }, { code: 'MOCKB', has_snapshot: true }, { code: 'OFF', has_snapshot: false }] }];
  const f = await fixture(t, '', undefined, undefined, { districts });
  assert.equal(f.e['profile-station'].children[0].value, '');
  assert.match(f.e['profile-station'].children[0].textContent, /\u5168\u90e8\u7ad9\u70b9/);
  const releases = [];
  f.state.profile = url => new Promise(resolve => releases.push({ url, resolve }));
  f.e['profile-station'].value = '';
  const pending = f.e['profile-station'].listeners.change();
  await tick();
  assert.equal(releases.length, 2);
  assert.ok(f.calls.includes('/api/snapshot-days?district=first'));
  for (const item of releases) {
    const station = item.url.includes('MOCKA') ? 'MOCKA' : 'MOCKB';
    item.resolve(reply({ rows: [{ station, route_id: 2, route_name: station }], total: 1 }));
  }
  await pending; await tick();
  assert.equal(f.e.total.textContent, '2 \u6761');
  const list = f.e['profile-routes'].children.filter(row => row.attributes['data-route-id']);
  assert.equal(list.length, 2);
  await list[1].listeners.click();
  assert.equal(list[0].attributes['aria-pressed'], 'false');
  assert.equal(list[1].attributes['aria-pressed'], 'true');
  assert.ok(f.saved.every(item => item.value.station));
  releases.length = 0;
  const old = f.e.retry.listeners.click(); await tick();
  f.state.profile = () => reply({ rows: [{ station: 'MOCKA', route_id: 7 }], total: 1 });
  f.e['profile-station'].value = 'MOCKA'; await f.e['profile-station'].listeners.change();
  for (const item of releases) item.resolve(reply({ rows: [{ station: 'MOCKB', route_id: 9 }], total: 1 }));
  await old; await tick();
  assert.equal(f.e['profile-routes'].children[0].attributes['data-route-id'], '7');
});

test('PAS-T1 all stations tolerate failures and use selected date', async t => {
  const districts = [{ id: 'first', stations: [{ code: 'MOCKA', has_snapshot: true }, { code: 'MOCKB', has_snapshot: true }] }];
  const f = await fixture(t, '?date=2026-11-08', undefined, undefined, { districts });
  f.state.profile = url => url.includes('MOCKA') ? reply({ rows: [{ station: 'MOCKA', route_id: 1 }], total: 1 }) : reply({}, 500);
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change(); await tick();
  assert.equal(f.e.total.textContent, '1 \u6761');
  assert.equal(f.calls.filter(url => url.includes('/api/route-profiles') && url.includes('date=2026-11-08')).length, 3);
  f.state.profile = () => reply({}, 500); await f.e.retry.listeners.click();
  assert.equal(f.e.retry.hidden, false);
});


test('PAS-T2 all-station rendering, status retry, filters and update tooltip', async t => {
  const codes = ['SFO01', 'OAR01', 'EMPTY', 'ERROR'];
  const districts = [{ id: 'first', stations: codes.map(code => ({ code, has_snapshot: true })) }];
  const f = await fixture(t, '?date=2026-11-08', undefined, undefined, { districts });
  const times = ['2026-12-01T12:00:00Z', '2026-12-02T12:00:00Z'];
  f.state.profile = url => {
    if (url.includes('EMPTY')) return reply({ rows: [], total: 0, empty: true });
    if (url.includes('ERROR')) return reply({}, 500);
    const first = url.includes('SFO01');
    return reply({ rows: [{ station: first ? 'SFO01' : 'OAR01', route_id: first ? 1 : 2, route_name: first ? 'Alpha' : 'Beta', dsp_name: first ? 'One' : 'Two', postal_codes: [first ? '00123' : '00987'] }], total: 1, fetched_at: times[first ? 0 : 1] });
  };
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change(); await tick();
  const list = () => f.e['profile-routes'].children;
  const headings = () => list().filter(node => node.className === 'profile-station-group').map(node => node.textContent);
  assert.equal(f.e['profile-list-title'].textContent, '全部站点 线路');
  assert.deepEqual(headings(), codes);
  const statuses = list().filter(node => node.className === 'profile-station-status');
  assert.equal(statuses[0].textContent, '该日无数据');
  assert.equal(statuses[1].ownText, '加载失败');
  assert.equal(statuses[1].children[0].textContent, '重试');
  const { formatUpdated } = await import('../../web/format.js');
  assert.equal(f.e.updated.title, `SFO01 ${formatUpdated(times[0])} · OAR01 ${formatUpdated(times[1])}`);
  const before = f.calls.filter(url => url.startsWith('/api/route-profiles')).length;
  await statuses[1].children[0].listeners.click(); await tick();
  assert.equal(f.calls.filter(url => url.startsWith('/api/route-profiles')).length, before + 4);
  f.e['profile-dsp'].value = 'One'; f.e['profile-dsp'].listeners.change(); await tick();
  assert.deepEqual(headings(), ['SFO01']); assert.equal(f.e.total.textContent, '1 / 2 条');
  f.e['profile-dsp'].value = ''; f.e['profile-dsp'].listeners.change(); await tick();
  f.e['profile-zip'].value = 'beta'; f.e['profile-zip'].listeners.input(); await tick();
  assert.deepEqual(headings(), ['OAR01']); assert.equal(f.e.total.textContent, '1 / 2 条');
});

test('profile header uses the measured list gutter after rendering', async t => {
  const f = await fixture(t);
  const list = f.e['profile-routes'], header = f.e['profile-list-columns'];
  header.style.setProperty = (name, value) => { header.style[name] = value; };
  list.offsetWidth = 400; list.clientWidth = 390;
  f.e['profile-zip'].listeners.input();
  assert.equal(header.style['--profile-scrollbar'], '10px');
  list.clientWidth = 400;
  f.e['profile-zip'].listeners.input();
  assert.equal(header.style['--profile-scrollbar'], '0px');
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  const app = await readFile(new URL('../../web/app.js', import.meta.url), 'utf8');
  assert.match(css, /#profile-routes \{[^}]*scrollbar-gutter: stable/);
  assert.match(css, /\.profile-list-columns \{[^}]*padding-right: calc\(12px \+ var\(--profile-scrollbar, 0px\)\)/);
  assert.match(app, /addEventListener\?\.\('resize', syncProfileScrollbar\)/);
});

test('PAS-T3 ZIP and owner choices stay in all stations, including DSP mismatch', async t => {
  const districts = [{ id: 'first', stations: ['MOCKA', 'MOCKB'].map(code => ({ code, has_snapshot: true })) }];
  const f = await fixture(t, '', undefined, undefined, { districts });
  f.state.profile = url => {
    const station = url.includes('MOCKA') ? 'MOCKA' : 'MOCKB';
    return reply({ rows: [{ station, route_id: 2, route_name: station, dsp_name: station }], total: 1 });
  };
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change(); await tick();
  const count = f.calls.filter(url => url.startsWith('/api/route-profiles')).length;
  await f.submit();
  assert.equal(f.e['profile-station'].value, '');
  assert.equal(f.e['profile-list-title'].textContent, '全部站点 线路');
  assert.equal(f.calls.filter(url => url.startsWith('/api/route-profiles')).length, count);
  assert.equal(f.e['profile-routes'].children.filter(row => row.className.includes('zip-target-row'))[0].children[0].children[0].textContent, 'MOCKB');
  assert.equal(f.calls.at(-1), '/api/route-details?route_id=2');
  assert.match(f.e['detail-summary'].children[0].attributes.href, /station=MOCKB/);
  f.e['profile-dsp'].value = 'MOCKA'; f.e['profile-dsp'].listeners.change(); await tick();
  f.state.zip = { status: 'multi_station', owners: [{ station: 'MOCKB', route_id: 2, route_name: 'MOCKB' }] };
  await f.submit(); await f.e['profile-zip-result'].children[0].listeners.click();
  assert.match(f.result(), /不在当前 DSP 筛选/);
  await f.e['profile-zip-result'].children[0].listeners.click();
  assert.equal(f.e['profile-station'].value, '');
  assert.ok(f.e['profile-routes'].children.some(row => row.className.includes('zip-target-row')));
  assert.equal(f.calls.filter(url => url.startsWith('/api/route-profiles')).length, count);
});

test('PAS-T3 cross-district ZIP switches and returning to a station retains its route', async t => {
  const districts = [{ id: 'first', stations: ['MOCKA', 'MOCKB'].map(code => ({ code, has_snapshot: true })) },
    { id: 'second', stations: [{ code: 'MOCKC', has_snapshot: true }] }];
  const f = await fixture(t, '', undefined, undefined, { districts });
  f.state.profile = url => {
    const station = url.includes('MOCKB') ? 'MOCKB' : url.includes('MOCKC') ? 'MOCKC' : 'MOCKA';
    return reply({ rows: [{ station, route_id: 1, route_name: 'Alpha' }, { station, route_id: 2, route_name: 'Beta' }], total: 2 });
  };
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change(); await tick();
  const target = f.e['profile-routes'].children.filter(row => row.attributes['data-route-id'] === '2')[1];
  await target.listeners.click();
  assert.match(f.e['detail-summary'].children[0].attributes.href, /station=MOCKB/);
  f.e['profile-station'].value = 'MOCKB'; await f.e['profile-station'].listeners.change();
  assert.equal(f.e['profile-routes'].children[1].attributes['aria-pressed'], 'true');
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change(); await tick();
  f.state.zip = { status: 'covered', station: 'MOCKC', route_id: 2 };
  await f.submit();
  assert.equal(f.e['profile-district'].value, 'second');
  assert.equal(f.e['profile-station'].value, 'MOCKC');
  assert.ok(f.calls.includes('/api/route-profiles?station=MOCKC'));
});

test('selection changes replace profile URL while preserving the date', async t => {
  const f = await fixture(t, '?district=first&station=MOCKA&date=2026-11-08');
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change();
  assert.equal(globalThis.location.search, '?district=first&date=2026-11-08');
  f.e['profile-district'].value = 'second'; await f.e['profile-district'].listeners.change();
  assert.equal(new URL(globalThis.location.href).searchParams.get('district'), 'second');
  assert.equal(new URL(globalThis.location.href).searchParams.get('station'), 'MOCKB');
  assert.equal(new URL(globalThis.location.href).searchParams.get('date'), '2026-11-08');
});


test('SO overview starts unselected and DSP changes totals while search does not rebuild', async t => {
  const f = await fixture(t);
  assert.equal(f.e['profile-routes'].children[0].attributes['aria-pressed'], 'false');
  assert.match(f.e['detail-title'].textContent, /总览/);
  assert.equal(f.calls.some(url => /route-details|route-history/.test(url)), false);
  f.state.rows = [{ route_id: 2, route_name: 'Alpha', dsp_name: 'A', pickup_volume: 10 }, { route_id: 3, route_name: 'Beta', dsp_name: 'B', pickup_volume: 20 }];
  await f.e.retry.listeners.click();
  const before = f.e['detail-content'].children[0];
  f.e['profile-zip'].value = 'Alpha'; f.e['profile-zip'].listeners.input();
  assert.equal(f.e['detail-content'].children[0], before);
  f.e['profile-dsp'].value = 'B'; f.e['profile-dsp'].listeners.change();
  assert.notEqual(f.e['detail-content'].children[0], before);
  assert.match(f.e['detail-content'].textContent, /20/);
});


test('SO returning to overview invalidates a late detail response', async t => {
  const f = await fixture(t); let release;
  f.state.detail = () => new Promise(resolve => { release = resolve; });
  const list = f.e['profile-routes']; list.scrollTop = 42;
  const opening = list.children[0].listeners.click();
  assert.equal(f.e['detail-back'].hidden, false);
  f.e['detail-back'].listeners.click();
  assert.equal(list.children[0].attributes['aria-pressed'], 'false');
  assert.equal(list.scrollTop, 42);
  assert.equal(f.e['detail-title'].focused, true);
  const overview = f.e['detail-content'].children[0];
  release(reply({ zips: [{ postal_code: '99999' }] })); await opening; await tick();
  assert.equal(f.e['detail-content'].children[0], overview);
  assert.equal(f.e['detail-back'].hidden, true);
});

test('SO typing after ZIP search refreshes the visible route without its ZIP highlight', async t => {
  const f = await fixture(t);
  await f.submit();
  assert.ok(descendants(f.e['detail-content']).some(node => node.className === 'zip-target'));
  const count = f.calls.filter(url => url.startsWith('/api/route-details')).length;
  f.e['profile-zip'].value = 'Mock'; f.e['profile-zip'].listeners.input();
  await tick();
  assert.equal(f.calls.filter(url => url.startsWith('/api/route-details')).length, count + 1);
  assert.equal(descendants(f.e['detail-content']).some(node => node.className === 'zip-target'), false);
  assert.equal(f.e['profile-routes'].children[0].attributes['aria-pressed'], 'true');
});

test('SO overview handles partial all-station data, dates, empty and error states', async t => {
  const districts = [{ id: 'first', name_zh: '测试片区', stations: ['MOCKA', 'MOCKB', 'MOCKC'].map(code => ({ code, has_snapshot: true })) }];
  const f = await fixture(t, '?date=2026-11-08', undefined, undefined, { districts });
  f.state.profile = url => url.includes('MOCKA') ? reply({ rows: [{ station: 'MOCKA', route_id: 1, pickup_volume: 123 }], total: 1 })
    : url.includes('MOCKB') ? reply({ rows: [], total: 0, empty: true }) : reply({}, 500);
  f.e['profile-station'].value = ''; await f.e['profile-station'].listeners.change();
  assert.equal(f.e['detail-title'].textContent, '测试片区 总览');
  assert.equal(f.e['detail-summary'].textContent, '11/08 的数据');
  assert.match(f.e['detail-content'].textContent, /123/);
  assert.equal(f.e['detail-back'].hidden, true);
  f.state.profile = () => reply({}, 500); await f.e.retry.listeners.click();
  assert.equal(f.e.retry.hidden, false);
  assert.doesNotMatch(f.e['detail-title'].textContent, /总览/);
  assert.equal(f.e['detail-back'].hidden, true);
  f.state.profile = () => reply({ rows: [], total: 0, empty: true });
  f.e['profile-station'].value = 'MOCKA'; await f.e['profile-station'].listeners.change();
  assert.match(f.e['detail-content'].textContent, /没有数据/);
  assert.doesNotMatch(f.e['detail-content'].textContent, /难度分布/);
  assert.equal(f.e['detail-back'].hidden, true);
});

test('SO back button handles non-string DSP values under an active filter', async t => {
  const f = await fixture(t);
  f.state.rows = [{ route_id: 1, dsp_name: 'A' }, { route_id: 2, dsp_name: 42 }];
  await f.e.retry.listeners.click();
  f.e['profile-dsp'].value = 'A'; f.e['profile-dsp'].listeners.change();
  await f.e['profile-routes'].children[0].listeners.click();
  f.e['detail-back'].listeners.click();
  assert.match(f.e['detail-title'].textContent, /总览/);
  assert.equal(f.e['detail-back'].hidden, true);
});

 test('UX4 search submit preserves filtered results and cancels pending ZIP', async t => {
  const f = await fixture(t);
  f.state.rows = [{ route_id: 2, route_name: 'Alpha', dsp_name: 'Carrier', postal_codes: ['00123'] }];
  await f.e['profile-station'].listeners.change();
  const filter = value => { f.e['profile-zip'].value = value; f.e['profile-zip'].listeners.input(); };
  const count = f.calls.length;
  for (const value of ['Alpha', 'Carrier', '001']) {
    filter(value); await f.submit(value);
    assert.equal(f.result(), ''); assert.equal(f.e['profile-routes'].children[0].attributes['data-route-id'], '2');
  }
  filter('missing'); await f.submit('missing');
  assert.equal(f.result(), ''); assert.equal(f.e['profile-routes'].children[0].textContent, '没有找到匹配的线路、DSP 或 ZIP');
  filter(''); await f.submit(''); assert.equal(f.result(), ''); assert.equal(f.calls.length, count);
  let release; f.state.zip = () => new Promise(resolve => { release = resolve; });
  const pending = f.submit('00123'); filter('Alpha'); await f.submit('Alpha');
  assert.equal(f.button.disabled, false); release(reply({ status: 'uncovered' })); await pending; assert.equal(f.result(), '');
});
