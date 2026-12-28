import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const script = readFileSync(new URL('../../web/theme.js', import.meta.url), 'utf8');
function setup(initial, throws = false) {
  const attrs = {}, handlers = {}, events = {}, button = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, fn) { handlers[k] = fn; } };
  const root = { setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; }, getAttribute(k) { return attrs[k] ?? null; } };
  let saved = initial;
  const localStorage = { getItem() { if (throws) throw Error(); return saved; }, setItem(k, v) { if (throws) throw Error(); saved = v; } };
  const document = { documentElement: root, addEventListener(k, fn) { events[k] = fn; }, getElementById() { return button; } };
  const window = { addEventListener(k, fn) { events[k] = fn; } };
  vm.runInNewContext(script, { document, window, localStorage });
  return { attrs, button, handlers, events, root, saved: () => saved };
}
test('theme initializes, toggles, persists and synchronizes', () => {
  for (const initial of [null, 'invalid']) assert.equal(setup(initial).attrs['data-theme'], undefined);
  const s = setup('light'); assert.equal(s.attrs['data-theme'], 'light');
  s.events.DOMContentLoaded(); assert.equal(s.button.attrs['aria-label'], '切换到深色');
  s.handlers.click(); assert.equal(s.attrs['data-theme'], undefined); assert.equal(s.saved(), 'dark'); assert.equal(s.button.title, '切换到浅色');
  s.handlers.click(); assert.equal(s.saved(), 'light');
  s.events.storage({ key: 'nc-ops-console.theme', newValue: 'dark' }); assert.equal(s.attrs['data-theme'], undefined); assert.equal(s.saved(), 'light');
  s.events.storage({ key: null }); assert.equal(s.attrs['data-theme'], undefined);
  const blocked = setup(null, true); blocked.events.DOMContentLoaded(); blocked.handlers.click(); assert.equal(blocked.attrs['data-theme'], 'light');
});
test('theme labels follow language changes', () => {
  const s = setup(null); s.events.DOMContentLoaded();
  s.root.lang = 'en'; s.events['nc-language']();
  assert.equal(s.button.title, 'Switch to light theme');
  s.handlers.click(); assert.equal(s.button.title, 'Switch to dark theme');
  s.root.lang = 'zh-CN'; s.events['nc-language']();
  assert.equal(s.button.title, '切换到深色');
});
test('pages load the classic theme script early and end actions with the toggle', () => {
  for (const name of ['index.html', 'map.html']) {
    const html = readFileSync(new URL(`../../web/${name}`, import.meta.url), 'utf8');
    assert.match(html, /<head>[\s\S]*<script src="\/theme.js"><\/script>[\s\S]*<link rel="stylesheet"/);
    assert.match(html, /id="theme-toggle"[\s\S]*?<\/button>\s*<\/div>\s*<\/header>/);
  }
  const panel = readFileSync(new URL('../../web/map-panel.js', import.meta.url), 'utf8');
  assert.match(panel, /\.snapshot'\)\.title = `DMS 快照，非实时数据 · \$\{element\('updated'\)\.textContent\}`/);
});
