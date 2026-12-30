import test from 'node:test';
import assert from 'node:assert/strict';
import { isDetailOpen, waitForDetailSections, clickSectionControl, goBackToList, leaveRouteDetail } from '../src/dms/route-detail-inline.js';
import { SelectorError, LoadLimitError } from '../src/dms/portrait-page.js';

class Element {
  constructor(tag, cls = '', text = '', children = []) {
    Object.assign(this, { tag, cls, ownText: text, children, attrs: {}, shown: true });
    children.forEach(child => { child.parentElement = this; });
  }
  get textContent() { return this.ownText + this.children.map(child => child.textContent).join(''); }
  getClientRects() { return this.shown ? [1] : []; }
  contains(other) { return this === other || this.children.some(child => child.contains(other)); }
  matches(selector) { return selector.startsWith('.') && this.cls.split(' ').includes(selector.slice(1)); }
  closest(selector) { for (let e = this; e; e = e.parentElement) if (selector === 'button' ? e.tag === 'button' : e.matches(selector)) return e; return null; }
  querySelectorAll(selector) { const all = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]); return selector === '*' ? all : all.filter(e => e.matches(selector)); }
  setAttribute(name, value) { this.attrs[name] = value; }
  removeAttribute(name) { delete this.attrs[name]; }
}

function dom({ detail = true, dialog = false, stuck = false, buttons = 1, controls = 1, missing = false } = {}) {
  const label = new Element('span', '', '路区难易度');
  const link = () => new Element('button', '', '', [new Element('span', '', '详情')]);
  const section = new Element('div', '', '', [label, ...Array.from({ length: controls }, link)]);
  const capacity = new Element('div', '', '', [new Element('span', '', '业务属性-产能'), link()]);
  const main = new Element('div', 'rd-main', '', missing ? [capacity] : [section, capacity]);
  const backs = Array.from({ length: buttons }, () => new Element('button', 'rd-back-btn'));
  const detailEl = new Element('div', 'route-detail-page', '', [...backs, main]); detailEl.shown = detail;
  const title = new Element('div', 'dbuMicroSysApp-modal-title', '标签详情');
  const close = new Element('button', 'dbuMicroSysApp-modal-close');
  const modal = new Element('div', 'dbuMicroSysApp-modal-content', '', [title, close]); modal.shown = dialog;
  const table = new Element('div', 'vxe-table--body-wrapper'); table.shown = !detail;
  const root = new Element('div', '', '', [detailEl, modal, table]);
  const clicks = [], waits = [];
  const all = () => [root, ...root.querySelectorAll('*')];
  const document = { querySelectorAll: selector => all().filter(e => selector.split(', ').some(s => e.attrs[s.slice(1, -1)] !== undefined)) };
  const page = { locator(selector) { return {
    async evaluateAll(fn, arg) {
      let elements;
      if (selector.includes('button.rd-back-btn')) elements = backs;
      else if (selector.includes('.rd-main')) elements = [main].filter(() => detailEl.shown);
      else if (selector === '.dbuMicroSysApp-modal-content') elements = [modal];
      else if (selector === '[data-rd1-modal="closing"]') elements = [modal].filter(e => e.attrs['data-rd1-modal'] === 'closing');
      else if (selector.includes('.vxe-table--main-wrapper')) elements = [detailEl, table];
      else if (selector.includes('.dbuMicroSysApp-modal-content')) elements = [detailEl, modal];
      else elements = [detailEl];
      const oldDocument = globalThis.document, oldStyle = globalThis.getComputedStyle;
      globalThis.document = document; globalThis.getComputedStyle = () => ({ visibility: 'visible' });
      try { return fn(elements, arg); } finally { globalThis.document = oldDocument; globalThis.getComputedStyle = oldStyle; }
    },
    async click() {
      const name = selector.match(/\[([^=]+)=/)[1]; const target = all().find(e => e.attrs[name]); clicks.push(target);
      if (target === close && !stuck) modal.shown = false;
      if (backs.includes(target) && !stuck) { detailEl.shown = false; table.shown = true; }
    },
  }; }, async waitForTimeout(ms) { waits.push(ms); } };
  return { page, guarded: fn => fn(), clicks, waits, section, capacity, close, backs };
}

for (const [name, key] of [['路区难易度', 'section'], ['业务属性-产能', 'capacity']]) {
  test(`${name} waits for its own late control and stops at another section`, async () => {
    const late = dom();
    const section = late[key], control = section.children.pop();
    const wait = late.page.waitForTimeout;
    late.page.waitForTimeout = async ms => {
      await wait(ms);
      if (late.waits.length === 3) { section.children.push(control); control.parentElement = section; }
    };
    await clickSectionControl(late, name);
    assert.equal(late.waits.length, 3);
    assert.deepEqual(late.clicks, [control]);

    const mixed = dom();
    mixed[key].children.push(new Element('span', '', '基础属性'));
    await assert.rejects(clickSectionControl(mixed, name), { name: 'SelectorError', message: `页面控件不可用：${name}详情未加载` });
    assert.equal(mixed.waits.length, 100);
    assert.deepEqual(mixed.clicks, []);
  });
}

test('inline detail visibility and section selection', async () => {
  assert.equal(await isDetailOpen(dom({ detail: false })), false);
  assert.equal(await isDetailOpen(dom()), true);
  assert.equal(await isDetailOpen(dom({ detail: false, dialog: true })), true);
  const h = dom(); await waitForDetailSections(h); await clickSectionControl(h, '路区难易度');
  assert.equal(h.clicks[0], h.section.children[1]);
  const capacity = dom(); await clickSectionControl(capacity, '业务属性-产能');
  assert.equal(capacity.clicks[0], capacity.capacity.children[1]);
  await assert.rejects(clickSectionControl(dom({ controls: 2 }), '路区难易度'), SelectorError);
  const missing = dom({ missing: true }); await assert.rejects(clickSectionControl(missing, '路区难易度'), SelectorError);
  assert.equal(missing.waits.length, 100);
});

test('inline back requires one button and a restored list', async () => {
  for (const buttons of [0, 2]) await assert.rejects(goBackToList(dom({ buttons })), SelectorError);
  const h = dom(); await goBackToList(h); assert.deepEqual(h.clicks, h.backs);
  const stuck = dom({ stuck: true }); await assert.rejects(goBackToList(stuck), SelectorError); assert.equal(stuck.waits.length, 50);
});

test('inline cleanup closes only the dialog and detail and preserves fatal errors', async () => {
  const h = dom({ dialog: true }); assert.equal(await leaveRouteDetail(h), true); assert.deepEqual(h.clicks, [h.close, ...h.backs]);
  const clean = dom({ detail: false }); assert.equal(await leaveRouteDetail(clean), true); assert.deepEqual(clean.clicks, []);
  const stuck = dom({ dialog: true, stuck: true }); assert.equal(await leaveRouteDetail(stuck), false); assert.deepEqual(stuck.clicks, [stuck.close]);
  const fatal = dom(); fatal.guarded = () => { throw new LoadLimitError(); }; await assert.rejects(leaveRouteDetail(fatal), LoadLimitError);
});
