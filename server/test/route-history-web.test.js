import '../../web/i18n.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { infoTipOffset } from '../../web/info-tip.js';
import { openRouteDetail, clearRouteDetail, zipDetailAgeDays, ZIP_DETAIL_STALE_DAYS } from '../../web/route-detail.js';
import { summarizeMetric, trendLabel, yDomain, overviewYDomain, overviewWindow } from '../../web/route-chart.js';
import { isStaticPath } from '../src/api/static-files.js';
import { setLanguage } from '../../web/i18n.js';

test('chart and DOM modules are static paths', () => {
  assert.equal(isStaticPath('/route-chart.js'), true);
  assert.equal(isStaticPath('/dom.js'), true);
});

const points = values => values.map((v, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, pph: v }));
const tickDate = ms => { const date = new Date(ms); return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`; };
test('overview window fits sparse days, enforces seven days and retains dense or empty windows', () => {
  const end = '2026-11-30', last = Date.parse(`${end}T00:00:00Z`) / 86400000;
  assert.deepEqual(overviewWindow(points(Array(25).fill(null).concat([1, 2, 3, 4, 5])), 'pph', end), { start: last - 6, days: 7, count: 5 });
  assert.deepEqual(overviewWindow(points([...Array(19).fill(null), 1, null, 2, null, 3, null, 4, null, 5, null, 6]), 'pph', end), { start: last - 10, days: 11, count: 6 });
  assert.deepEqual(overviewWindow(points([1, ...Array(29).fill(null)]), 'pph', end), { start: last - 29, days: 30, count: 1 });
  assert.deepEqual(overviewWindow(points(Array(15).fill(1)), 'pph', end), { start: last - 29, days: 30, count: 15 });
  assert.deepEqual(overviewWindow([], 'pph', end), { start: last - 29, days: 30, count: 0 });
});
test('RH-T2 metric summary skips null, uses latest known day, boundaries and zero', () => {
  assert.deepEqual(summarizeMetric(points([null]), 'pph'), { current: null, current_day: null, avg: null, max: null, min: null, trend: null });
  assert.equal(summarizeMetric(points([1, 2, null]), 'pph').current, 2);
  assert.equal(summarizeMetric(points([1, 2, null]), 'pph').current_day, '2026-11-02');
  for (const values of [[100, 95, 105], [100, 105, 95]]) assert.equal(summarizeMetric(points(values), 'pph').trend, 'flat');
  assert.equal(summarizeMetric(points([1, 2]), 'pph').trend, 'insufficient');
  assert.equal(summarizeMetric(points([0, 0, 0]), 'pph').trend, 'flat');
  assert.equal(summarizeMetric(points([-1, 0, 1]), 'pph').trend, 'insufficient');
  assert.deepEqual(summarizeMetric(points([1, 2, 3]), 'pph'), { current: 3, current_day: '2026-11-03', avg: 2, max: 3, min: 1, trend: { direction: 'up', pct: .5 } });
  assert.equal(summarizeMetric(points([3, 2, 1]), 'pph').trend.direction, 'down');
});
class Element {
  constructor(tag = 'div') { this.tag = tag; this.children = []; this.attributes = {}; this.listeners = {}; this.style = {}; this.textContent = ''; }
  get textContent() { return this._textContent + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this._textContent = value; this.children = []; }
  append(...nodes) { this.children.push(...nodes); for (const node of nodes) node.parentNode = this; }
  replaceChildren(...nodes) { this._textContent = ''; this.children = nodes; for (const node of nodes) node.parentNode = this; }
  replaceWith(node) { const i = this.parentNode.children.indexOf(this); this.parentNode.children[i] = node; node.parentNode = this.parentNode; }
  removeAttribute(key) { delete this.attributes[key]; }
  scrollIntoView() { this.scrolled = true; }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(key, fn) { this.listeners[key] = fn; }
  showModal() { this.open = true; }
  close() { this.open = false; this.listeners.close?.(); }
  focus() { this.focused = true; }
  getBoundingClientRect() { return { left: 100, right: 400, top: 0, width: 300, height: 88 }; }
  get offsetWidth() { return 100; }
  get offsetHeight() { return 50; }
  contains(node) { return all(this).includes(node); }
}
const all = node => [node, ...node.children.flatMap(all)];
const text = node => all(node).map(n => n.textContent).join(' ');
const tick = () => new Promise(resolve => setImmediate(resolve));
const reply = data => ({ status: 200, json: async () => data });
test('info tooltip offset keeps either edge within the viewport', () => {
  assert.equal(infoTipOffset(-212, 48, 375), 220);
  assert.equal(infoTipOffset(250, 510, 320), -198);
  assert.equal(infoTipOffset(500, 760, 1440), 0);
});
function harness(t) {
  const oldDocument = globalThis.document, oldFetch = globalThis.fetch, oldWindow = globalThis.window;
  globalThis.window = { innerWidth: 1440 };
  const nodes = Object.fromEntries(['route-detail', 'detail-content', 'detail-title', 'detail-swatch', 'detail-difficulty', 'detail-summary', 'detail-close'].map(id => [id, new Element()]));
  const listeners = new Map();
  globalThis.document = { getElementById: id => nodes[id], createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    addEventListener: (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn) };
  const calls = []; let history = () => reply({ available: false });
  globalThis.fetch = async url => { calls.push(url); return url.includes('route-details?') ? reply({ zips: [] }) : history(url); };
  t.after(() => { clearRouteDetail(); setLanguage('zh'); globalThis.document = oldDocument; globalThis.fetch = oldFetch; globalThis.window = oldWindow; });
  return { nodes, calls, listeners, setHistory: fn => { history = fn; }, tabs: () => all(nodes['route-detail']).filter(n => n.attributes.role === 'tab'),
    history: () => all(nodes['route-detail']).find(n => n.id === 'detail-history') };
}
const route = { route_id: 900101, route_name: 'MOCK' };
test('EN-T3b2 history repaints states without requests and preserves the period', async t => {
  const h = harness(t); h.setHistory(() => reply(fixture()));
  await openRouteDetail(route); await tick();
  let count = h.calls.length; setLanguage('en'); assert.equal(h.calls.length, count);
  await h.tabs()[1].onclick(); assert.equal(h.calls.length, count + 1);
  await h.history().children[0].children[1].listeners.click();
  const original = h.history().textContent; count = h.calls.length;
  setLanguage('zh'); const chinese = h.history().textContent; setLanguage('en');
  assert.equal(h.history().textContent, original); assert.doesNotMatch(original, /\p{Script=Han}/u);
  assert.equal(h.calls.length, count); assert.equal(h.history().children[0].children[1].attributes['aria-pressed'], 'true');
  setLanguage('zh'); assert.equal(h.history().textContent, chinese);
  clearRouteDetail(); assert.equal(h.history().textContent, '');
});
test('EN-T3b2 history pending, error and unsupported states repaint', async t => {
  const h = harness(t); let release;
  h.setHistory(url => url.includes('days=7') ? new Promise(resolve => { release = resolve; }) : reply(fixture()));
  await openRouteDetail(route); const pending = h.tabs()[1].onclick();
  for (const finish of [() => release(reply({ available: false }))]) {
    const before = h.history().textContent, count = h.calls.length; setLanguage('en');
    assert.doesNotMatch(h.history().textContent, /\p{Script=Han}/u); assert.equal(h.calls.length, count);
    setLanguage('zh'); assert.equal(h.history().textContent, before); finish(); await pending;
  }
  let before = h.history().textContent; setLanguage('en'); assert.doesNotMatch(h.history().textContent, /\p{Script=Han}/u); setLanguage('zh'); assert.equal(h.history().textContent, before);
  h.setHistory(() => Promise.reject(new Error('offline'))); await h.history().children[0].children[0].listeners.click();
  before = h.history().textContent; const count = h.calls.length; setLanguage('en'); assert.doesNotMatch(h.history().textContent, /\p{Script=Han}/u); assert.equal(h.calls.length, count); setLanguage('zh'); assert.equal(h.history().textContent, before);
});
test('EN-T3b1 repaints loaded overview without requests and preserves selection and ZIP', async t => {
  const h = harness(t); h.setHistory(() => reply(fixture()));
  globalThis.fetch = async url => { h.calls.push(url); return url.includes('route-details?') ? reply({ zips: [{ postal_code: '00123' }] }) : reply(fixture()); };
  await openRouteDetail(route, undefined, undefined, { highlightZip: '00123' }); await tick();
  const controls = () => all(h.nodes['detail-content']).find(n => n.className === 'pc-trend-controls');
  controls().children[1].listeners.click();
  const roots = () => [h.nodes['detail-title'], h.nodes['detail-summary'], h.nodes['detail-content'], ...h.tabs()];
  const original = roots().map(n => n.textContent), count = h.calls.length;
  setLanguage('en');
  for (const node of roots()) assert.doesNotMatch(node.textContent, /\p{Script=Han}/u);
  assert.equal(controls().children[1].attributes['aria-pressed'], 'true');
  const highlighted = all(h.nodes['detail-content']).find(n => n.className === 'zip-target');
  assert.ok(highlighted); assert.equal(highlighted.scrolled, undefined); assert.equal(h.calls.length, count);
  setLanguage('zh'); assert.deepEqual(roots().map(n => n.textContent), original);
});
test('EN-T3b1 pending requests, 404, clear and consecutive routes', async t => {
  const h = harness(t); let detail, history;
  globalThis.fetch = url => new Promise(resolve => { if (url.includes('route-details?')) detail = resolve; else history = resolve; });
  const pending = openRouteDetail(route); setLanguage('en');
  detail(reply({ zips: [] })); history(reply(fixture())); await pending; await tick();
  assert.doesNotMatch(h.nodes['detail-content'].textContent, /\p{Script=Han}/u);
  globalThis.fetch = async url => url.includes('route-details?') ? { status: 404, json: async () => ({ error: 'route_detail_not_found' }) } : reply({ available: false });
  await openRouteDetail(route); setLanguage('zh'); setLanguage('en');
  assert.match(h.nodes['detail-content'].textContent, /No/);
  clearRouteDetail(); const cleared = h.nodes['detail-content'].textContent; setLanguage('zh'); assert.equal(h.nodes['detail-content'].textContent, cleared);
  let first; globalThis.fetch = url => url.includes('route-details?') && url.includes('900101') ? new Promise(resolve => { first = resolve; }) : Promise.resolve(url.includes('route-details?') ? reply({ zips: [] }) : reply({ available: false }));
  const old = openRouteDetail(route); await openRouteDetail({ ...route, route_id: 900102, route_name: 'SECOND' });
  first(reply({ zips: [] })); await old; setLanguage('en'); assert.equal(h.nodes['detail-title'].textContent, 'SECOND');
});
test('English route details and history render translated text and attributes', async t => {
  const h = harness(t); setLanguage('en'); t.after(() => setLanguage('zh'));
  const data = fixture(); data.changes[0].from = 'A级 难'; data.changes[0].to = 'B级 中';
  h.setHistory(() => reply(data));
  await openRouteDetail(route, undefined, undefined, { date: '2026-11-08' }); await tick();
  await h.tabs()[1].onclick();
  const nodes = [...all(h.nodes['route-detail']), ...all(h.nodes['detail-content']), ...all(h.nodes['detail-summary'])];
  for (const node of nodes) for (const value of [node.textContent, node.title, node.attributes.title, node.attributes['aria-label']])
    if (value) assert.doesNotMatch(value, /\p{Script=Han}/u);
  assert.match(text(h.history()), /Difficulty A Hard → B Medium/);
  assert.match(text(h.history()), /Pickup Volume \(DMS\)/);
  const chart = all(h.history()).find(n => n.className === 'pl-chart-container');
  chart.children[0].listeners.keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.doesNotMatch(text(chart.children[1]), /\p{Script=Han}/u);
  assert.match(text(chart.children[1]), /pcs/);
  assert.equal(trendLabel({ trend: 'insufficient' }, { days: 30 }), 'Not enough data');
  assert.equal(trendLabel({ trend: 'flat' }, { days: 30 }), 'No change · vs 30-day average');
});
test('English detail handles outdated ZIPs, historical 404 and errors', async t => {
  const h = harness(t); setLanguage('en'); t.after(() => setLanguage('zh'));
  const assertEnglish = () => {
    for (const node of [...all(h.nodes['detail-content']), ...all(h.nodes['detail-summary'])])
      for (const value of [node.textContent, node.title, node.attributes['aria-label']])
        if (value) assert.doesNotMatch(value, /\p{Script=Han}/u);
  };
  globalThis.fetch = async url => url.includes('route-history?') ? reply({ available: false }) : reply({ fetched_at: '2020-01-01T12:00:00Z', zips: [{ postal_code: '00123', postal_code_difficulty: 'A级 难' }] });
  await openRouteDetail(route, undefined, undefined, { date: '2026-11-08' }); await tick();
  assertEnglish(); assert.match(text(h.nodes['detail-content']), /Outdated/);
  globalThis.fetch = async url => url.includes('route-history?') ? reply({ available: false }) : { status: 404, json: async () => ({ error: 'route_detail_not_found' }) };
  await openRouteDetail(route, undefined, undefined, { date: '2026-11-08' }); await tick(); assertEnglish();
  assert.match(text(h.nodes['detail-content']), /No details for this route/);
  globalThis.fetch = async url => url.includes('route-history?') ? reply({ available: false }) : { status: 500, json: async () => ({ error: 'internal_error' }) };
  await openRouteDetail(route); await tick(); assertEnglish();
});
test('DV selected overview date leaves the shared overview history window unchanged', async t => {
  const h = harness(t);
  await openRouteDetail(route, undefined, undefined, { date: '2026-11-08' });
  assert.ok(h.calls.includes('/api/route-details?route_id=900101&date=2026-11-08'));
  assert.match(text(h.nodes['detail-summary']), /11\/08 的数据/);
  await h.tabs()[1].onclick();
  assert.equal(h.calls.at(-1), '/api/route-history?route_id=900101&days=7');
});
function fixture() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const day = n => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  return { available: true, points: [4, 2, 1].map((n, i) => ({ day: day(n), pickup_volume: i * 100, pph: 20, first_mile_distance: i ? null : 3, zip_count: 2 })),
    changes: [{ day: day(2), field: 'route_difficulty', from: '3', to: '4' }, { day: day(1), field: 'dsp_name', from: '<A>', to: 'B' }, { day: day(1), field: 'zip_set', added: 1, removed: 0 }],
    first_seen: day(4), last_seen: day(1), latest_day: today, former_names: ['OLD-A', 'OLD-B'] };
}
test('RH-T2 lazy history, tabs and keyboard aria, periods, cards, SVG gaps and statuses', async t => {
  const h = harness(t), data = fixture(); h.setHistory(() => reply(data));
  await openRouteDetail(route);
  const tabs = h.tabs(); assert.equal(tabs[0].attributes['aria-selected'], 'true'); assert.equal(h.calls.length, 2);
  await tabs[0].onkeydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(tabs[1].focused, true); assert.equal(tabs[1].attributes['aria-selected'], 'true');
  assert.equal(h.nodes['detail-content'].hidden, true);
  assert.match(h.calls[2], /days=7$/); assert.equal(h.calls.length, 3);
  const panel = h.history();
  for (const word of ['最近 7 天中有 3 天数据', '已有 3 天数据', '最近一次出现：', '曾用名：OLD-A、OLD-B', '领件量（DMS）', '首公里距离 (mile)', 'ZIP 数量', '难度 3 → 4', 'DSP <A> → B', 'ZIP +1 / −0']) assert.ok(text(panel).includes(word), word);
  assert.equal(all(panel).filter(n => n.className === 'rh-card').length, 4);
  // PC-K3 separates the value and its date into distinct elements.
  const firstCard = all(panel).find(n => n.className === 'rh-card');
  assert.equal(firstCard.children[1].className, 'rh-current');
  assert.equal(firstCard.children[1].textContent, '200');
  assert.equal(firstCard.children[2].className, 'rh-date');
  assert.match(firstCard.children[2].textContent, /^\d+\/\d+ 的数据$/);
  const charts = all(panel).filter(n => n.tag === 'svg'); assert.equal(charts.length, 4);
  assert.equal(all(charts[0]).filter(n => n.tag === 'polyline').length, 1); // day -4 isolated; -2/-1 connected
  assert.equal(all(charts[2]).filter(n => n.tag === 'circle').length, 1);
  assert.ok(all(charts[0]).some(n => n.attributes.class === 'rh-change-marker'));
  const periods = panel.children[0].children;
  await periods[1].listeners.click(); assert.equal(h.calls.filter(url => url.endsWith('days=30')).length, 1); assert.equal(periods[1].attributes['aria-pressed'], 'true');
  assert.equal(h.calls.length, 3); assert.match(text(panel), /最近 30 天中有 3 天数据/);
  h.setHistory(() => reply({ ...data, points: [...data.points, data.points[0]] }));
  await periods[0].listeners.click(); assert.match(h.calls.at(-1), /days=7$/);
  assert.equal(h.calls.length, 4); assert.match(text(panel), /最近 7 天中有 3 天数据/);
  const calls = h.calls.length; await tabs[0].onclick(); assert.equal(h.calls.length, calls);
  await tabs[1].onclick(); assert.equal(h.calls.length, calls);
  h.setHistory(() => reply({ ...data, points: [], changes: [] })); await periods[0].listeners.click(); assert.match(text(panel), /暂无历史数据/); assert.doesNotMatch(text(panel), /变化记录/);
  h.setHistory(() => reply({ available: false })); await periods[0].listeners.click(); assert.match(text(panel), /当前数据源不支持历史/);
  h.setHistory(() => { throw new Error('private'); }); await periods[0].listeners.click(); assert.match(text(panel), /无法加载线路历史/); assert.doesNotMatch(text(panel), /private/);
  await openRouteDetail(route); assert.equal(tabs[0].attributes['aria-selected'], 'true'); assert.equal(h.nodes['detail-content'].hidden, false);
});
test('RH-T2 stale period and clear/reselect responses cannot overwrite new view', async t => {
  const h = harness(t); await openRouteDetail(route);
  let release; h.setHistory(() => new Promise(resolve => { release = resolve; }));
  const pending = h.tabs()[1].onclick(); await tick(); assert.match(text(h.history()), /加载中/);
  h.setHistory(() => reply({ available: false })); await h.history().children[0].children[1].listeners.click();
  release(reply(fixture())); await pending; assert.match(text(h.history()), /当前数据源不支持历史/);
  h.setHistory(() => new Promise(resolve => { release = resolve; }));
  const next = h.history().children[0].children[0].listeners.click(); await tick();
  clearRouteDetail(); h.setHistory(() => reply({ available: false })); await openRouteDetail({ ...route, route_id: 900102 });
  h.setHistory(() => reply({ available: false })); await h.tabs()[1].onclick();
  release(reply(fixture())); await next; assert.match(text(h.history()), /当前数据源不支持历史/);
});
test('PC-K3 sparse history threshold follows the selected period', async t => {
  const h = harness(t), today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  let count7 = 3, count30 = 14;
  h.setHistory(url => reply({ available: true, points: Array.from({ length: url.endsWith('days=7') ? count7 : count30 }, (_, i) => ({ day: new Date(Date.parse(`${today}T00:00:00Z`) - i * 86400000).toISOString().slice(0, 10), pph: 1 })) }));
  await openRouteDetail(route); await h.tabs()[1].onclick();
  const sparse = () => all(h.history()).find(n => n.className === 'rh-card' && text(n).includes('PPH')).children[0].children.find(n => n.className === 'rh-sparse');
  assert.equal(sparse().textContent, '仅 3 天有数据');
  count7 = 4; await h.history().children[0].children[0].listeners.click(); assert.equal(sparse(), undefined);
  await h.history().children[0].children[1].listeners.click(); assert.equal(sparse().textContent, '仅 14 天有数据');
  count30 = 15; await openRouteDetail(route); await h.tabs()[1].onclick();
  await h.history().children[0].children[1].listeners.click(); assert.equal(sparse(), undefined);
});
test('PC-K3 history layout uses a borderless two-column grid', () => {
  const css = readFileSync(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.profile-page \.rh-cards\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.profile-page \.rh-card\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent/);
});

test('PL overview trends share summary rules and a single 30-day request with history', async t => {
  const h = harness(t);
  for (const [values, expected] of [[[100, 100, 100], '持平'], [[1, 2], '数据不足'], [[1, 2, 3], '↑ 50%'], [[3, 2, 1], '↓ 50%'], [[], '数据不足']]) {
    const data = { available: true, points: points(values).map(p => ({ ...p, pickup_volume: p.pph })), changes: [] };
    h.setHistory(() => reply(data)); await openRouteDetail(route); await tick();
    const overview = all(h.nodes['detail-content']);
    assert.deepEqual(overview.filter(n => n.className === 'rh-trend').map(n => [n.textContent, n.hidden]), [[`DMS 领件量 ${expected === '数据不足' ? expected : `${expected} · 较 30 天均值`}`, false], [expected === '数据不足' ? expected : `${expected} · 较 30 天均值`, false]]);
    assert.equal(overview.filter(n => n.tag === 'svg').length, 1);
    const controls = overview.find(n => n.className === 'pc-trend-controls');
    assert.deepEqual(controls.children.map(n => n.attributes['aria-pressed']), ['true', 'false']);
    const beforeSwitch = h.calls.length;
    controls.children[1].listeners.click();
    assert.equal(h.calls.length, beforeSwitch);
    assert.deepEqual(controls.children.map(n => n.attributes['aria-pressed']), ['false', 'true']);
    assert.match(all(h.nodes['detail-content']).find(n => n.tag === 'svg').attributes['aria-label'], /^PPH/);
    assert.equal(all(h.nodes['detail-content']).find(n => n.className === 'pc-trend-ticks').children.length, 5);
    const before = h.calls.length;
    await h.tabs()[1].onclick();
    await h.history().children[0].children[1].listeners.click();
    assert.equal(h.calls.length, before + 1, 'only 7-day history adds a request');
    if (values.length) assert.deepEqual(all(h.history()).filter(n => n.className === 'rh-trend').slice(0, 2).map(n => n.textContent), [expected === '数据不足' ? expected : `${expected} · 较 30 天均值`, expected === '数据不足' ? expected : `${expected} · 较 30 天均值`]);
    else assert.match(text(h.history()), /暂无历史数据/);
  }
});

test('PC overview chart keeps gaps, geometry and pointer snapping when stretched', async t => {
  const h = harness(t), data = fixture(); h.setHistory(() => reply(data));
  await openRouteDetail(route); await tick();
  const overview = all(h.nodes['detail-content']);
  const svg = overview.find(n => n.tag === 'svg');
  assert.equal(svg.attributes.viewBox, '0 0 800 200');
  assert.equal(all(svg).filter(n => n.tag === 'polygon').length, 0); // PC-G omits sparse fills.
  assert.equal(all(svg).filter(n => n.tag === 'polyline').length, 1);
  const circles = all(svg).filter(n => n.tag === 'circle');
  assert.deepEqual(circles.map(n => Number(n.attributes.cx)), [4, 2, 1].map(n => 800 * 8 / 300 + (6 - n) / 6 * (800 * 284 / 300)));
  assert.match(svg.attributes['aria-label'], /最近 7 天/);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const date = n => tickDate(Date.parse(`${today}T00:00:00Z`) - n * 86400000);
  assert.deepEqual(overview.find(n => n.className === 'pc-trend-ticks').children.map(n => n.textContent), [6, 4, 3, 1, 0].map(date));
  assert.deepEqual(circles.map(n => Number(n.attributes.cy)), [0, 100, 200].map(v => 200 * 76 / 88 - v / 200 * 200 * 64 / 88));
  assert.ok(Math.abs(Number(circles[2].attributes.cy) - 200 * 12 / 88) < 1e-10);
  svg.getBoundingClientRect = () => ({ left: 100, top: 0, width: 400, height: 140 });
  svg.listeners.pointermove({ clientX: 100 + Number(circles[2].attributes.cx) / 2 });
  const tip = overview.find(n => n.className === 'pl-chart-tooltip');
  assert.equal(tip.hidden, false);
  assert.match(text(tip), /200 件/);
});

test('PC historical chart preserves 300 by 88 coordinates', async t => {
  const h = harness(t); h.setHistory(() => reply(fixture()));
  await openRouteDetail(route); await h.tabs()[1].onclick();
  const svg = all(h.history()).find(n => n.tag === 'svg');
  const xs = [2, 4, 5].map(i => 8 + i / 6 * 284);
  const ys = [0, 100, 200].map(v => 76 - v / 200 * 64);
  assert.equal(svg.attributes.viewBox, '0 0 300 88');
  assert.deepEqual(all(svg).filter(n => n.tag === 'circle').map(n => [Number(n.attributes.cx), Number(n.attributes.cy)]), xs.map((x, i) => [x, ys[i]]));
  assert.equal(all(svg).find(n => n.tag === 'polyline').attributes.points, `${xs[1]},${ys[1]} ${xs[2]},${ys[2]}`);
  assert.deepEqual(all(svg).filter(n => n.attributes.class === 'rh-change-marker').map(n => [Number(n.attributes.x1), Number(n.attributes.x2), Number(n.attributes.y1), Number(n.attributes.y2)]), [xs[1], xs[2]].map(x => [x, x, 6, 82]));
});

test('UX3 gaps connect only known points without filling or extending gaps', async t => {
  const h = harness(t);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const day = n => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  const data = { available: true, latest_day: today, changes: [], points: Array.from({ length: 18 }, (_, i) => ({ day: day(27 - i), pickup_volume: i + 1 })) };
  data.points = data.points.filter((_, i) => ![3, 4, 10].includes(i));
  h.setHistory(() => reply(data)); await openRouteDetail(route); await tick();
  const check = (svg, overview) => {
    const circles = all(svg).filter(n => n.tag === 'circle');
    const dashed = all(svg).filter(n => n.attributes['stroke-dasharray']);
    assert.equal(dashed.length, 2);
    for (const [line, indices] of dashed.map((line, i) => [line, [[2, 3], [7, 8]][i]])) {
      assert.deepEqual([line.attributes.x1, line.attributes.y1, line.attributes.x2, line.attributes.y2], indices.flatMap(i => [circles[i].attributes.cx, circles[i].attributes.cy]));
      assert.equal(line.attributes.stroke, 'currentColor'); assert.equal(line.attributes['stroke-opacity'], '0.4');
      assert.equal(line.attributes['stroke-dasharray'], '4 4'); assert.equal(line.attributes['stroke-width'], '2');
      assert.equal(line.attributes['pointer-events'], 'none');
      assert.equal(line.attributes['vector-effect'], overview ? 'non-scaling-stroke' : undefined);
    }
    assert.equal(all(svg).filter(n => n.tag === 'polyline').length, 3);
    if (overview) {
      const polygons = all(svg).filter(n => n.tag === 'polygon');
      assert.equal(polygons.length, 3);
      for (const polygon of polygons) {
        const xs = polygon.attributes.points.split(' ').map(p => Number(p.split(',')[0]));
        for (const line of dashed) assert.ok(Math.max(...xs) <= Number(line.attributes.x1) || Math.min(...xs) >= Number(line.attributes.x2));
      }
    }
  };
  check(all(h.nodes['detail-content']).find(n => n.tag === 'svg'), true);
  await h.tabs()[1].onclick(); await h.history().children[0].children[1].listeners.click();
  check(all(h.history()).find(n => n.tag === 'svg'), false);
  data.points = [data.points[0]]; await h.history().children[0].children[1].listeners.click();
  assert.equal(all(h.history()).filter(n => n.attributes['stroke-dasharray']).length, 0);
});

test('PC-G overview fill starts at fifteen known days', async t => {
  const h = harness(t);
  for (const count of [14, 15]) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    const data = { available: true, latest_day: today, points: Array.from({ length: count }, (_, i) => ({ day: new Date(Date.parse(`${today}T00:00:00Z`) - i * 86400000).toISOString().slice(0, 10), pickup_volume: i + 1, pph: i + 1 })), changes: [] };
    h.setHistory(() => reply(data));
    await openRouteDetail(route); await tick();
    const svg = all(h.nodes['detail-content']).find(n => n.tag === 'svg');
    assert.match(svg.attributes['aria-label'], new RegExp(`最近 ${count === 15 ? 30 : 14} 天`));
    if (count === 15) {
      const last = Date.parse(`${today}T00:00:00Z`);
      const expected = Array.from({ length: 5 }, (_, i) => tickDate(last - (29 - Math.round(i * 29 / 4)) * 86400000));
      assert.deepEqual(all(h.nodes['detail-content']).find(n => n.className === 'pc-trend-ticks').children.map(n => n.textContent), expected);
    }
    assert.equal(all(svg).filter(n => n.tag === 'polygon').length, count === 15 ? 1 : 0);
    assert.equal(all(svg).filter(n => n.tag === 'circle').length, count);
    let notices = all(h.nodes['detail-content']).filter(n => n.className === 'pc-trend-sparse');
    assert.deepEqual(notices.map(n => n.textContent), count === 14 ? ['近 30 天仅 14 天有数据'] : []);
    const controls = all(h.nodes['detail-content']).find(n => n.className === 'pc-trend-controls');
    data.points[0].pph = null;
    controls.children[1].listeners.click();
    notices = all(h.nodes['detail-content']).filter(n => n.className === 'pc-trend-sparse');
    assert.deepEqual(notices.map(n => n.textContent), [`近 30 天仅 ${count - 1} 天有数据`]);
    controls.children[0].listeners.click();
    assert.equal(all(h.nodes['detail-content']).filter(n => n.className === 'pc-trend-sparse').length, count === 14 ? 1 : 0);
  }
});

test('PL pending 30-day request is shared, and stale routes or isCurrent cannot publish trends', async t => {
  const h = harness(t); let release;
  h.setHistory(url => url.endsWith('days=30') ? new Promise(resolve => { release = resolve; }) : reply({ available: false }));
  await openRouteDetail(route);
  assert.ok(all(h.nodes['detail-content']).filter(n => n.className === 'rh-trend').every(n => n.hidden));
  await h.tabs()[1].onclick();
  const pending = h.history().children[0].children[1].listeners.click();
  assert.equal(h.calls.filter(url => url.endsWith('days=30')).length, 1);
  const finishOld = release;
  h.setHistory(() => reply({ available: false }));
  await openRouteDetail({ ...route, route_id: 900102, route_name: 'NEW' });
  finishOld(reply(fixture())); await pending; await tick();
  assert.equal(h.nodes['detail-title'].textContent, 'NEW');
  assert.equal(h.tabs()[0].attributes['aria-selected'], 'true');
  assert.match(text(h.nodes['detail-content']), /当前数据源不支持历史/);
  assert.equal(all(h.nodes['detail-content']).filter(n => n.tag === 'svg').length, 0);
  let current = true;
  h.setHistory(() => new Promise(resolve => { release = resolve; }));
  await openRouteDetail(route, undefined, undefined, { isCurrent: () => current }); current = false;
  release(reply(fixture())); await tick();
  assert.ok(all(h.nodes['detail-content']).filter(n => n.className === 'rh-trend').every(n => n.hidden));
});

test('PL overview unavailable and network failure hide metric trends and use existing RH messages', async t => {
  const h = harness(t);
  for (const [read, message] of [[() => reply({ available: false }), '当前数据源不支持历史'], [() => { throw Error('private'); }, '无法加载线路历史，请稍后重试。']]) {
    h.setHistory(read); await openRouteDetail(route); await tick();
    assert.ok(text(h.nodes['detail-content']).includes(message));
    assert.ok(all(h.nodes['detail-content']).filter(n => n.className === 'rh-trend').every(n => n.hidden));
    assert.doesNotMatch(text(h.nodes['detail-content']), /private/);
    await h.tabs()[1].onclick(); const before = h.calls.length;
    await h.history().children[0].children[1].listeners.click();
    assert.equal(h.calls.length, before); assert.ok(text(h.history()).includes(message));
    if (message.startsWith('无法')) {
      assert.equal(all(h.history()).filter(n => n.className === 'technical-info').length, 1);
      assert.ok(text(h.history()).includes('server_unreachable'));
    }
  }
});

test('PL-T4 pointer snaps to calendar days, gaps hide, units and change text match history', async t => {
  const h = harness(t), data = fixture();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const day = n => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  data.points = [6, 3, 0].map(n => ({ day: day(n), pickup_volume: 1478, pph: 23.41, first_mile_distance: 19.98, zip_count: 8 }));
  data.changes = [{ day: day(3), field: 'dsp_name', from: '<A>', to: 'B' }, { day: day(3), field: 'zip_set', added: 1, removed: 0 }];
  h.setHistory(() => reply(data)); await openRouteDetail(route); await h.tabs()[1].onclick();
  const charts = all(h.history()).filter(n => n.className === 'pl-chart-container');
  for (const [i, expected] of ['1,478 件', 'PPH 23.41', '19.98 mi', '8 个 ZIP'].entries()) {
    const [svg, tip] = charts[i].children;
    assert.equal(svg.attributes.tabindex, '0'); assert.match(svg.attributes['aria-label'], /缺失日期以虚线连接/);
    assert.equal(tip.attributes['aria-live'], 'polite');
    for (const px of [-100, 8, 150, 292, 500]) {
      svg.listeners.pointermove({ clientX: 100 + px });
      assert.equal(tip.hidden, false); assert.equal(tip.children[1].textContent, expected);
      assert.equal(tip.children[0].textContent, `${Number(day(px < 100 ? 6 : px < 292 ? 3 : 0).slice(5, 7))}/${Number(day(px < 100 ? 6 : px < 292 ? 3 : 0).slice(8))}`);
      assert.ok(Number.parseFloat(tip.style.left) >= 0 && Number.parseFloat(tip.style.left) <= 200);
    }
    svg.listeners.pointermove({ clientX: 250 });
    assert.equal(tip.children[2].textContent, 'DSP <A> → B；ZIP +1 / −0');
    for (const line of tip.children[2].textContent.split('；')) assert.ok(text(h.history()).includes(line));
    const circles = all(svg).filter(n => n.tag === 'circle');
    assert.equal(circles[1].attributes.r, '5');
    svg.listeners.pointermove({ clientX: 100 + 8 + 284 / 6 });
    assert.equal(tip.hidden, true); assert.equal(circles[1].attributes.r, '3');
    assert.equal(h.listeners.get('pointerdown').size, 0);
    svg.listeners.pointermove({ clientX: 250 }); svg.listeners.pointerleave({ pointerType: 'mouse' });
    assert.equal(tip.hidden, true);
  }
});

test('PL-T4 keyboard skips gaps, touch outside, blur, tab/period/route cleanup remove live tips', async t => {
  const h = harness(t); h.setHistory(() => reply(fixture()));
  await openRouteDetail(route); await h.tabs()[1].onclick();
  const chart = () => all(h.history()).find(n => n.className === 'pl-chart-container');
  let [svg, tip] = chart().children;
  const key = key => svg.listeners.keydown({ key, preventDefault() {} });
  key('ArrowRight'); const first = tip.children[0].textContent;
  key('ArrowRight'); const second = tip.children[0].textContent;
  assert.notEqual(first, second); key('ArrowLeft'); assert.equal(tip.children[0].textContent, first);
  key('ArrowLeft'); assert.equal(tip.children[0].textContent, first);
  key('Escape'); assert.equal(tip.hidden, true); assert.equal(h.listeners.get('pointerdown').size, 0);
  key('ArrowLeft'); assert.notEqual(tip.children[0].textContent, first);
  svg.listeners.blur(); assert.equal(tip.hidden, true);
  const px = 100 + 8 + 2 / 6 * 284;
  for (const pointerType of ['touch', 'pen']) {
    svg.listeners.pointerdown({ clientX: px, pointerType }); assert.equal(tip.hidden, false);
    svg.listeners.pointerleave({ pointerType }); assert.equal(tip.hidden, false);
    for (const listener of h.listeners.get('pointerdown')) listener({ target: svg });
    assert.equal(tip.hidden, false);
    for (const listener of h.listeners.get('pointerdown')) listener({ target: new Element() });
    assert.equal(tip.hidden, true); assert.equal(h.listeners.get('pointerdown').size, 0);
  }
  key('ArrowRight'); await h.history().children[0].children[1].listeners.click();
  assert.equal(tip.hidden, true); assert.equal(h.listeners.get('pointerdown').size, 0);
  assert.ok(!all(h.history()).includes(tip));
  [svg, tip] = chart().children; key('ArrowRight'); await h.tabs()[0].onclick();
  assert.equal(tip.hidden, true); assert.equal(h.listeners.get('pointerdown').size, 0);
  await h.tabs()[1].onclick(); key('ArrowRight'); await openRouteDetail({ ...route, route_id: 900102 });
  assert.equal(tip.hidden, true); assert.equal(h.listeners.get('pointerdown').size, 0);
  assert.ok(!all(h.history()).includes(tip));
});


test('UX3 y domain provides a minimum span and nice equal tick steps', () => {
  assert.equal(yDomain([1]), null);
  assert.equal(yDomain([]), null);
  assert.deepEqual(yDomain([0, 0]), { min: 0, max: 1, ticks: [0, 0.5, 1] });
  const domain = yDomain([1094, 1118, 1100]);
  assert.ok(domain.min <= 1094 && domain.max >= 1118);
  assert.ok((1118 - 1094) / (domain.max - domain.min) * 64 / 88 <= 0.25);
  assert.ok(yDomain([0, 1]).min >= 0);
  assert.ok(yDomain([-2, -1]).min <= -2);
  for (const values of [[1094, 1118], [1, 3], [0.01, 0.012], [-2, 3]]) {
    const { ticks } = yDomain(values), step = ticks[1] - ticks[0];
    assert.ok(Math.abs((ticks[2] - ticks[1]) - step) < step * 1e-9);
    const normalized = step / 10 ** Math.floor(Math.log10(step));
    assert.ok([1, 2, 5, 10].some(n => Math.abs(n - normalized) < 1e-9));
  }
});

test('overview domains use tight finite nice ticks and preserve the minimum span', () => {
  const examples = [
    [[252, 264, 260, 271, 272, 288], [250, 260, 270, 280, 290]],
    [[1886, 1903, 1971, 1966, 1965, 1952], [1880, 1900, 1920, 1940, 1960, 1980]],
    [[22.81, 22.94, 23.4, 23.78, 24.05, 24.66], [22.5, 23, 23.5, 24, 24.5, 25]],
  ];
  for (const [values, expected] of examples) {
    const domain = overviewYDomain(values);
    assert.deepEqual(domain.ticks, expected);
    assert.ok((Math.max(...values) - Math.min(...values)) / (domain.max - domain.min) >= 0.7);
  }
  assert.equal(overviewYDomain([]), null);
  for (const values of [[0], [100], [100, 100.01], [-5], [0, 0.01]]) {
    const domain = overviewYDomain(values);
    assert.ok(domain.ticks.length >= 4 && domain.ticks.length <= 6);
    assert.ok(domain.ticks.every(Number.isFinite));
    assert.ok(domain.max - domain.min >= 0.03 * Math.max(...values.map(Math.abs)) - 1e-10);
    if (values.every(value => value >= 0)) assert.ok(domain.min >= 0);
  }
});

test('history domains remain finite when the step crosses a magnitude', () => {
  for (const values of [[1886, 1903, 1971, 1966, 1965, 1952], [90, 99], [900, 990], ...Array.from({ length: 400 }, (_, i) => [i * 3 - 600, i * 3 - 600 + (i % 31)])]) {
    const domain = yDomain(values);
    assert.ok(domain.ticks.every(Number.isFinite));
    assert.ok(domain.min <= Math.min(...values) && domain.max >= Math.max(...values));
  }
});

test('UX3 axis labels and footer remain in place across metric switches', async t => {
  const h = harness(t); h.setHistory(() => reply(fixture()));
  await openRouteDetail(route); await tick();
  const overview = () => all(h.nodes['detail-content']);
  const section = overview().find(n => n.className === 'pl-overview-trend');
  const heading = section.children[0], footer = section.children[2];
  assert.equal(footer.className, 'pl-updated');
  assert.ok(!all(heading).includes(footer));
  const labels = () => overview().filter(n => n.className === 'pl-chart-y-label');
  assert.deepEqual(labels().map(n => n.textContent), ['200', '150', '100', '50', '0']);
  const svg = overview().find(n => n.tag === 'svg');
  assert.equal(all(svg).filter(n => n.attributes.class === 'rh-grid-line').length, labels().length);
  assert.ok(labels().every(n => n.attributes['aria-hidden'] === 'true'));
  const controls = overview().find(n => n.className === 'pc-trend-controls');
  controls.children[1].listeners.click();
  assert.deepEqual(labels().map(n => n.textContent), ['20.40', '20.20', '20.00', '19.80', '19.60']);
  controls.children[0].listeners.click();
  assert.equal(overview().filter(n => n.className === 'pl-updated').length, 1);
  await h.tabs()[1].onclick();
  const charts = all(h.history()).filter(n => n.className === 'pl-chart-container');
  assert.deepEqual(charts.map(chart => all(chart).filter(n => n.className === 'pl-chart-y-label').length), [2, 2, 0, 2]);
  assert.deepEqual(all(charts[0]).filter(n => n.className === 'pl-chart-y-label').map(n => n.textContent), ['200', '0']);
});

test('UX2 trend labels and accessible pickup explanations', async t => {
  for (const [trend, expected] of [[{ direction: 'up', pct: .06 }, '↑ 6%'], [{ direction: 'down', pct: -.06 }, '↓ 6%'], ['flat', '持平'], ['insufficient', '数据不足'], [null, '数据不足']]) {
    for (const days of [7, 30]) assert.equal(trendLabel({ trend }, { days, prefix: 'DMS 领件量 ' }), `DMS 领件量 ${expected}${expected === '数据不足' ? '' : ` · 较 ${days} 天均值`}`);
  }
  const h = harness(t); h.setHistory(() => reply(fixture()));
  await openRouteDetail(route); await tick();
  const overview = all(h.nodes['detail-content']);
  const controls = overview.find(n => n.className === 'pc-trend-controls');
  assert.equal(controls.children[0].textContent, '领件量（DMS）');
  assert.ok(overview.find(n => n.tag === 'svg').attributes['aria-label'].startsWith('领件量（DMS）'));
  const info = overview.find(n => n.className === 'pc-info');
  assert.equal(info.type, 'button'); assert.equal(info.attributes['aria-label'], '说明：领件量（DMS）');
  assert.match(info.title, /ZIP 日报汇总/);
  const tip = overview.find(n => n.id === info.attributes['aria-describedby']);
  assert.equal(tip.attributes.role, 'tooltip'); assert.equal(tip.hidden, true);
  info.listeners.click(); assert.equal(tip.hidden, false); assert.equal(info.attributes['aria-expanded'], 'true');
  info.listeners.click(); assert.equal(tip.hidden, true);
  info.listeners.click(); info.listeners.keydown({ key: 'Escape', stopPropagation() {} }); assert.equal(tip.hidden, true);
  const chips = overview.filter(n => n.className === 'rh-trend');
  assert.match(chips[0].title, /近 30 天 3 天有数据，均值 100；±5% 内算持平$/);
  assert.match(chips[1].title, /均值 20\.00；±5% 内算持平$/);
  await h.tabs()[1].onclick();
  let history = all(h.history());
  assert.ok(history.some(n => n.tag === 'h3' && n.textContent === '领件量（DMS）'));
  assert.ok(history.some(n => n.className === 'pc-info' && n.attributes['aria-label'] === '说明：领件量（DMS）'));
  assert.match(history.find(n => n.className === 'rh-trend').textContent, /较 7 天均值/);
  await h.history().children[0].children[1].listeners.click();
  history = all(h.history()); assert.match(history.find(n => n.className === 'rh-trend').textContent, /较 30 天均值/);
});


test('UX2 ZIP detail age uses Pacific calendar days and validates input', () => {
  for (const [date, age] of [['2026-11-19T20:00:00Z', 29], ['2026-11-18T20:00:00Z', 30], ['2026-11-17T20:00:00Z', 31]]) {
    assert.equal(zipDetailAgeDays(date, '2026-12-18'), age);
  }
  assert.equal(ZIP_DETAIL_STALE_DAYS, 30);
  assert.equal(zipDetailAgeDays('2026-11-18T00:30:00Z', '2026-12-18'), 31);
  for (const value of [null, undefined, '', 'invalid']) assert.equal(zipDetailAgeDays(value, '2026-12-18'), null);
  for (const day of [null, 'invalid', '2026-02-30']) assert.equal(zipDetailAgeDays('2026-11-18T20:00:00Z', day), null);
});

test('UX2 stale badge appears only on old ZIP detail timestamps', async t => {
  const h = harness(t);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
  const timestamp = days => new Date(Date.parse(`${today}T12:00:00Z`) - days * 86400000).toISOString();
  for (const [detail, expected] of [[timestamp(31), true], [timestamp(30), false], [null, false]]) {
    globalThis.fetch = async url => url.includes('route-details?') ? reply({ zips: [], fetched_at: detail }) : reply({ available: false });
    await openRouteDetail(route, timestamp(100), undefined, { date: '2026-01-01' });
    const footer = all(h.nodes['detail-content']).find(n => n.className === 'pl-updated');
    assert.equal(all(footer.children[0]).some(n => n.className === 'pc-stale-badge'), false);
    const badge = all(footer.children[1]).find(n => n.className === 'pc-stale-badge');
    assert.equal(Boolean(badge), expected);
    if (badge) {
      assert.equal(badge.textContent, '数据较旧');
      const date = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: '2-digit', day: '2-digit' }).format(new Date(detail));
      assert.equal(badge.title, `熟手 PPH / ZIP 难度来自 ${date}，已超过 30 天`);
    }
    if (!detail) assert.match(footer.children[1].textContent, /—/);
  }
});

test('UX4 manual difficulty metrics and trend separators', async t => {
  const h = harness(t); h.setHistory(() => reply(fixture()));
  for (const value of [undefined, null, '', 'B']) {
    await openRouteDetail({ ...route, route_difficulty_manual: value }); await tick();
    const metrics = all(h.nodes['detail-content']).find(n => n.className === 'pc-metrics');
    assert.equal(metrics.children.length, value === 'B' ? 6 : 5);
    if (value === 'B') assert.ok(metrics.textContent.includes('B'));
  }
  const check = root => {
    const trend = all(root).find(n => n.className === 'rh-trend' && n.children.length);
    assert.ok(trend); assert.ok(trend.children[0].textContent.endsWith('\u00b7'));
    assert.equal(trend.children[1].tag, 'wbr'); assert.ok(!trend.children[2].textContent.trimStart().startsWith('\u00b7'));
  };
  check(h.nodes['detail-content']); await h.tabs()[1].onclick(); check(h.history());
});
