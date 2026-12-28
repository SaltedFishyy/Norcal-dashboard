import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as shared from '../../web/format.js';
import { dateOptions, pageLink, syncNavLinks } from '../../web/date-view.js';
import { districtLabel, populateStations } from '../../web/station-preference.js';
import { difficultyLabel } from '../../web/difficulty.js';

test('i18n imports without browser globals and isolates listener failures', async () => {
  const i18n = await import('../../web/i18n.js');
  assert.equal(i18n.getLanguage(), 'zh');
  let called = false;
  const unsubscribe = i18n.onLanguageChange(() => { throw new Error('listener'); });
  const unsubscribe2 = i18n.onLanguageChange(() => { called = true; });
  i18n.setLanguage('en');
  assert.equal(i18n.tr('中', 'English'), 'English');
  assert.equal(called, true);
  unsubscribe(); unsubscribe2();
  i18n.setLanguage('zh');
});

test('shared text switches through live imports and preserves Chinese', async () => {
  const { setLanguage } = await import('../../web/i18n.js');
  setLanguage('zh');
  const zh = shared.profileText;
  assert.equal(districtLabel({ name_zh: '湾区', name_en: 'Bay Area' }), '湾区');
  assert.equal(difficultyLabel('A级 难'), 'A级 难');
  assert.equal(dateOptions([], null)[0].label, '最新');
  assert.equal(shared.pageState({ loading: true }).message, '加载中…');
  setLanguage('en');
  const en = shared.profileText;
  assert.deepEqual(Object.keys(en), Object.keys(zh));
  for (const key of Object.keys(zh)) {
    assert.equal(typeof en[key], typeof zh[key]);
    assert.doesNotMatch(typeof en[key] === 'function' ? en[key]() : en[key], /[\u3400-\u9fff]/);
  }
  assert.equal(en.volume, 'Total Volume');
  assert.equal(districtLabel({ name_zh: '湾区', name_en: 'Bay Area' }), 'Bay Area');
  assert.equal(districtLabel({ name_zh: '湾区' }), '湾区');
  assert.equal(difficultyLabel('A级 难'), 'A Hard');
  assert.equal(dateOptions([], '2020-01-01')[1].label, '2020/01/01 (empty)');
  assert.equal(shared.pageState({ loading: true }).message, 'Loading…');
  assert.match(shared.volumeSourceTitles.dms, /Pickup Volume \(DMS\)/);
  const doc = { createElement: () => ({ append(...children) { this.children = children; } }) };
  const container = { ownerDocument: doc, append(child) { this.child = child; } };
  shared.appendTechnical(container, 'code');
  assert.equal(container.child.children[0].textContent, 'Technical information');
  const select = { replaceChildren() { this.children = []; }, append(child) { this.children.push(child); } };
  populateStations(doc, select, { stations: [{ code: 'ABC', has_snapshot: false }] }, true);
  assert.equal(select.children[0].textContent, 'All Stations');
  assert.equal(select.children[1].textContent, 'ABC (no data)');
  setLanguage('zh');
});

test('page links preserve an explicit language only', () => {
  const original = globalThis.window;
  try {
    globalThis.window = { location: { search: '?lang=en' } };
    assert.equal(new URL(pageLink('/map', { station: 'SFO' }), 'http://localhost').searchParams.get('lang'), 'en');
    const link = { href: '/map?lang=zh', getAttribute() { return this.href; }, setAttribute(_, value) { this.href = value; } };
    const doc = { querySelectorAll: () => [link], defaultView: globalThis.window };
    syncNavLinks(doc, null); assert.match(link.href, /lang=en/);
    globalThis.window.location.search = '';
    syncNavLinks(doc, null); assert.doesNotMatch(link.href, /lang=/);
    assert.doesNotMatch(pageLink('/map'), /lang=/);
  } finally { if (original === undefined) delete globalThis.window; else globalThis.window = original; }
});

test('both pages expose language controls and translated titles', async () => {
  for (const file of ['index.html', 'map.html']) {
    const html = await readFile(new URL(`../../web/${file}`, import.meta.url), 'utf8');
    assert.match(html, /<title data-en=/);
    assert.match(html, /id="language-toggle"[^>]*>EN<\/button>\s*<button id="theme-toggle"/);
    assert.match(html, /src="\/i18n\.js"/);
  }
});

test('static Chinese text and attributes have English translations or script owners', async () => {
  const chinese = /[\u3400-\u9fff]/;
  const ownedIds = new Set(['theme-toggle', 'profile-list-title', 'message', 'detail-title', 'map-route-count', 'map-missing-title']);
  const mapTextKeys = new Set(['title', 'profiles', 'station', 'snapshot', 'topUpdated', 'route', 'routes', 'search', 'zipHint', 'noMatch', 'loadingStations', 'retry', 'currentZip', 'clear', 'summary', 'coverage', 'reason', 'noMissing', 'boundaryNote', 'noscript']);
  const voidTags = new Set(['input', 'meta', 'link', 'img', 'br', 'hr', 'path', 'circle']);
  for (const file of ['index.html', 'map.html']) {
    const html = await readFile(new URL(`../../web/${file}`, import.meta.url), 'utf8');
    const stack = [];
    for (const token of html.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g) || []) {
      if (token.startsWith('<!--') || /^<!/i.test(token)) continue;
      if (token.startsWith('</')) { stack.pop(); continue; }
      if (token.startsWith('<')) {
        const match = token.match(/^<([\w-]+)/); if (!match) continue;
        const tag = match[1].toLowerCase();
        const attrs = Object.fromEntries([...token.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map(m => [m[1], m[2]]));
        const owned = ownedIds.has(attrs.id) || mapTextKeys.has(attrs['data-map-text']) || attrs.class === 'snapshot-text' || (tag === 'span' && attrs.class === 'snapshot');
        for (const [key, value] of Object.entries(attrs)) {
          if (key.startsWith('data-en')) assert.doesNotMatch(value, chinese, `${file}: ${key}`);
          if (['title', 'placeholder', 'aria-label'].includes(key) && chinese.test(value) && !owned) assert.ok(Object.hasOwn(attrs, `data-en-${key}`), `${file}: ${tag} ${key}`);
        }
        if (!voidTags.has(tag) && !token.endsWith('/>')) stack.push({ tag, attrs, owned });
      } else if (chinese.test(token) && stack.length) {
        const element = stack.at(-1);
        if (!['script', 'style'].includes(element.tag) && !element.owned) assert.ok(Object.hasOwn(element.attrs, 'data-en'), `${file}: ${element.tag} ${element.attrs.id || ''}`);
      }
    }
  }
});

test('URL priority, persistence, storage events and static text restoration', async () => {
  const handlers = {};
  const attrs = new Map([['data-en', 'Route']]);
  const element = { textContent: '线路', hasAttribute: key => attrs.has(key), getAttribute: key => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value) };
  const doc = { readyState: 'complete', documentElement: {}, querySelectorAll: selector => selector.startsWith('[data-en]') ? [element] : [], getElementById: () => null, dispatchEvent() {} };
  let stored = 'zh';
  const win = { location: { href: 'http://localhost/?lang=en' }, localStorage: { getItem: () => stored, setItem: (_, value) => { stored = value; } }, history: { state: null, replaceState: (_, __, url) => { win.location.href = url.href; } }, addEventListener: (name, fn) => { handlers[name] = fn; } };
  globalThis.document = doc; globalThis.window = win;
  try {
    const i18n = await import('../../web/i18n.js?browser-test');
    assert.equal(i18n.getLanguage(), 'en'); assert.equal(element.textContent, 'Route'); assert.equal(stored, 'zh');
    handlers.storage({ key: 'nc-ops-console.language', newValue: 'zh' });
    assert.equal(i18n.getLanguage(), 'en');
    i18n.setLanguage('zh');
    assert.equal(stored, 'zh'); assert.equal(element.textContent, '线路'); assert.equal(new URL(win.location.href).searchParams.get('lang'), 'zh');
  } finally { delete globalThis.document; delete globalThis.window; }
});

test('storage fallback, invalid values, blocked storage and cross-tab updates', async () => {
  let sequence = 0;
  async function load(href, saved, blocked = false) {
    const handlers = {};
    const win = { location: { href }, history: { replaceState() { assert.fail('URL without lang must not change'); } }, localStorage: { getItem() { if (blocked) throw Error('blocked'); return saved; }, setItem() { if (blocked) throw Error('blocked'); } }, addEventListener: (name, fn) => { handlers[name] = fn; } };
    globalThis.window = win;
    const module = await import(`../../web/i18n.js?fallback=${++sequence}`);
    delete globalThis.window;
    return { module, handlers };
  }
  try {
    assert.equal((await load('http://localhost/', 'en')).module.getLanguage(), 'en');
    assert.equal((await load('http://localhost/?lang=bad', 'en')).module.getLanguage(), 'en');
    assert.equal((await load('http://localhost/?lang=en&lang=zh', 'bad')).module.getLanguage(), 'zh');
    const blocked = await load('http://localhost/', 'en', true);
    assert.equal(blocked.module.getLanguage(), 'zh'); blocked.module.setLanguage('en');
    blocked.handlers.storage({ key: 'nc-ops-console.language', newValue: 'zh' });
    assert.equal(blocked.module.getLanguage(), 'zh');
  } finally { delete globalThis.window; }
});
