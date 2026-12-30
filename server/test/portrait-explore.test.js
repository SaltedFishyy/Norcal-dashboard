import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explorePortrait } from '../src/dms/portrait-explore.js';
import { parseProbeArgs } from '../bin/dms-probe-portrait.js';

function fixture(actions, matches = []) {
  const clicks = [];
  const page = {
    on() {}, off() {},
    async evaluate(fn, { mode }) {
      if (mode === 'actions') return actions;
      if (mode === 'match') return matches.shift();
      return { texts: [], controls: [], tables: [], root: {} };
    },
    locator(selector) { return { async click() { clicks.push(selector); } }; },
    async waitForTimeout() { clock += 2000; }
  };
  return { clicks, context: { page, counts: () => ({ routeDetailRequestCount: 0 }), guarded: fn => fn() } };
}
let clock = 0;

test('matching inside a dialog clears an earlier mark outside it', async () => {
  const oldDocument = globalThis.document, oldStyle = globalThis.getComputedStyle;
  const old = { marked: true, removeAttribute() { this.marked = false; } };
  const current = { innerText: 'target', className: '', tagName: 'BUTTON', marked: false,
    getClientRects: () => [1], getAttribute: () => null, matches: selector => selector.startsWith('button'),
    setAttribute() { this.marked = true; }, removeAttribute() { this.marked = false; } };
  const dialog = { getClientRects: () => [1], querySelectorAll: selector => selector === '*' ? [current] : [] };
  globalThis.document = { querySelectorAll: selector => selector === '[data-probe-click]' ? [old, current].filter(el => el.marked) : selector.startsWith('[role="dialog"]') ? [dialog] : [] };
  globalThis.getComputedStyle = () => ({ visibility: 'visible' });
  const f = fixture([{ exact: true }]);
  f.context.page.evaluate = async (fn, args) => args.mode === 'actions' ? [{ exact: true }] : args.mode === 'match' ? fn(args) : {};
  const original = Date.now; Date.now = () => clock;
  try {
    const result = await explorePortrait(f.context, { routeName: 'x', mark() {}, maxDetailRequests: 10, labels: ['target'] });
    assert.equal(result.clicks[0].result, 'clicked'); assert.equal(old.marked, false); assert.equal(current.marked, true);
  } finally { Date.now = original; globalThis.document = oldDocument; globalThis.getComputedStyle = oldStyle; }
});

test('opening requires exactly one matching action', async () => {
  for (const actions of [[], [{ exact: true }, { exact: true }]]) {
    const f = fixture(actions);
    const result = await explorePortrait(f.context, { routeName: 'x', mark() {}, maxDetailRequests: 10 });
    assert.equal(result.stopped.step, 'open');
    assert.equal(f.clicks.length, 0);
  }
});

test('explicit clicks handle missing, ambiguity and indexed match', async () => {
  const f = fixture([{ exact: true }], [{ count: 0 }, { count: 2 }, { count: 2 }]);
  const original = Date.now;
  Date.now = () => clock;
  try {
    const result = await explorePortrait(f.context, { routeName: 'x', mark() {}, maxDetailRequests: 10, labels: ['missing', 'A', 'A#2'] });
    assert.deepEqual(result.clicks.map(x => x.result), ['missing', 'ambiguous', 'clicked']);
    assert.equal(f.clicks.length, 2);
  } finally { Date.now = original; }
});

test('detail request reserve stops opening', async () => {
  const f = fixture([{ exact: true }]);
  const result = await explorePortrait(f.context, { routeName: 'x', mark() {}, maxDetailRequests: 3 });
  assert.deepEqual(result.stopped, { step: 'limit' });
  assert.equal(f.clicks.length, 0);
});

test('click arguments require exploration and safe labels', () => {
  for (const args of [ ['--station', 'ABC01', '--click', 'A'], ['--station', 'ABC01', '--explore', '--click', '\u5220\u9664'], ['--station', 'ABC01', '--explore', '--click', 'a,b,c,d,e,f,g'] ]) assert.throws(() => parseProbeArgs(args));
});

test('opening without requested labels clicks only once', async () => {
  const f = fixture([{ exact: true }]);
  const original = Date.now;
  Date.now = () => clock;
  try {
    const result = await explorePortrait(f.context, { routeName: 'x', mark() {}, maxDetailRequests: 10 });
    assert.equal(f.clicks.length, 1);
    assert.deepEqual(result.clicks, []);
  } finally { Date.now = original; }
});

test('requests belong to the click that caused them', async () => {
  const listeners = {};
  const f = fixture([{ exact: true }], [{ count: 1 }, { count: 1 }]);
  f.context.page.on = (name, fn) => { listeners[name] = fn; };
  let number = 0;
  f.context.page.locator = () => ({ async click() {
    number++;
    if (number > 1) listeners.request({ url: () => `https://example.invalid/prod-api/test${number}`, method: () => 'GET', postDataJSON: () => null });
  } });
  const original = Date.now;
  Date.now = () => clock;
  try {
    const result = await explorePortrait(f.context, { routeName: 'x', mark() {}, maxDetailRequests: 10, labels: ['A', 'B'] });
    assert.deepEqual(result.clicks.map(entry => entry.requests.map(req => req.path)), [['/prod-api/test2'], ['/prod-api/test3']]);
  } finally { Date.now = original; }
});
