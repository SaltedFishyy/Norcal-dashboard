import path from 'node:path';
import { isDetailRequestPath } from './portrait-endpoints.js';
import * as fs from 'node:fs/promises';
import { writeFileAtomic } from '../store/atomic-file.js';

export async function writeProbeDiagnostic(runtimeDir, record, fileOps = fs) {
  await fileOps.mkdir(runtimeDir, { recursive: true });
  await writeFileAtomic(path.join(runtimeDir, 'portrait-probe.json'), JSON.stringify(record, null, 2) + '\n', { fileOps });
}

const cleanPath = value => {
  try {
    const url = new URL(value, 'http://local.invalid');
    return url.pathname.split('/').map(s => s.length > 32 ? '*' : s).join('/');
  } catch { return ''; }
};
const cleanMessage = value => String(value || '').split(/[\r\n]/, 1)[0]
  .replace(/https?:\/\/\S+/gi, '').replace(/\b(?:token\s*=|bearer\b).*$/i, '')
  .split(/[?#]/, 1)[0].slice(0, 200);

const interfaceTerms = '\u8def\u533a \u753b\u50cf \u8be6\u60c5 \u96be\u6613 \u96be\u5ea6 \u5c5e\u6027 \u4ea7\u80fd \u4e1a\u52a1 \u57fa\u7840 \u90ae\u7f16 \u65e5\u671f \u6807\u7b7e \u5173\u95ed \u91cc\u7a0b \u4ef6\u91cf \u65f6\u6548 \u5730\u5740 \u7c7b\u578b \u5b89\u5168 \u98ce\u9669 \u9971\u548c \u6548\u7387 \u9608\u503c \u67e5\u770b \u66f4\u591a \u5c55\u5f00 \u6536\u8d77 \u6982\u89c8 \u660e\u7ec6 \u7ef4\u5ea6 \u6307\u6807 \u8d8b\u52bf \u540d\u79f0 \u7ad9\u70b9 \u7f16\u8f91 \u5386\u53f2 \u5168\u90e8 \u9001\u8fbe \u6d3e\u9001 \u59a5\u6295 \u5206\u62e3 \u6210\u672c \u697c\u5c42 \u6295\u8bc9 \u6ce2\u52a8 \u5206\u5e03 \u7b49\u7ea7 \u53d6\u6d88 \u786e\u5b9a \u5bfc\u51fa'.split(' ');

const pagingKeys = new Set(['pageNum', 'pageSize', 'current', 'size', 'total', 'code', 'success']);
const safeKey = key => key.length > 40 ? '*' : key;
const detailKeys = new Set(['postalCodeNum', 'roadAreaDifficulty', 'roadAreaDifficultyCode', 'roadAreaDifficultyName', 'roadAreaDifficultyManual', 'roadAreaDifficultyManualName', 'postalCodeDifficulty', 'postalCodeDifficultyName', 'postalCodeDifficultyCode', 'postalCodeTag']);
export const isExploreDetailPath = path => isDetailRequestPath(path) || path.includes('/roadAreaPortrait/home/roadAreaPortraitDetails/');
export function responseShape(value, depth = 0, key = '', detail = false) {
  if (value === null) return 'null';
  if (detail && detailKeys.has(key) && (typeof value === 'number' || typeof value === 'string' && value.length <= 20)) return value;
  if (typeof value !== 'object') return pagingKeys.has(key) && ['number', 'boolean'].includes(typeof value) ? value : typeof value;
  if (depth >= (detail ? 6 : 4)) return Array.isArray(value) ? 'array' : 'object';
  if (Array.isArray(value)) return { length: value.length, first: value.length ? responseShape(value[0], depth + 1, '', detail) : null };
  return Object.fromEntries(Object.keys(value).slice(0, 60).map(k => [safeKey(k), responseShape(value[k], depth + 1, k, detail)]));
}
export async function bestEffortWithin(action, timeout) {
  let timer;
  try { return await Promise.race([Promise.resolve().then(action), new Promise(resolve => { timer = setTimeout(resolve, timeout); })]); }
  catch { /* Diagnostics cannot affect the run. */ }
  finally { clearTimeout(timer); }
}
export function createPageEvents({ limit = 400 } = {}) {
  const start = Date.now(), entries = [], listeners = [], pending = new Set();
  let phase = 'open';
  const requestsPerPhase = { open: 0, switch: 0, list: 0, capture: 0, restore: 0 };
  const add = entry => { const item = { t: Date.now() - start, phase, ...entry }; entries.push(item); if (entries.length > limit) entries.shift(); return item; };
  const allowed = r => { const path = cleanPath(r.url()); return !/\.(?:js|css|json)$/i.test(path) && !path.includes('/monitor_web/') && !path.endsWith('/list') && (!r.resourceType || ['document', 'xhr', 'fetch'].includes(r.resourceType())); };
  const relevant = r => ['xhr', 'fetch'].includes(r.resourceType?.()) && r.method() === 'POST' && /portrait|roadArea/i.test(cleanPath(r.url()));
  return {
    mark(name) { phase = name; },
    attach(page) {
      const handlers = {
        request: r => { if (cleanPath(r.url()).startsWith('/prod-api/') && Object.hasOwn(requestsPerPhase, phase)) requestsPerPhase[phase]++; if (!allowed(r)) return; const entry = add({ kind: 'request', method: r.method(), path: cleanPath(r.url()) });
          if (relevant(r)) { try { const body = r.postDataJSON(); if (body && typeof body === 'object' && !Array.isArray(body)) { entry.body_keys = Object.keys(body).slice(0, 60).map(safeKey); if (cleanPath(r.url()).endsWith('/roadAreaPortraitV2/home/queryList/pagination')) { const v = body.transitStationCodeList; entry.station_filter = { type: !Object.hasOwn(body, 'transitStationCodeList') ? 'absent' : v === null ? 'null' : Array.isArray(v) ? 'array' : 'other', length: Array.isArray(v) ? v.length : null, same_as_header: null }; } } } catch {} } },
        response: r => { const request = r.request(); if (!allowed(request)) return; const entry = add({ kind: 'response', method: request.method(), path: cleanPath(r.url()), status: r.status() });
          if (relevant(request)) { const read = Promise.resolve().then(() => r.json()).then(body => { entry.shape = responseShape(body, 0, '', isExploreDetailPath(cleanPath(r.url()))); }).catch(() => {}); pending.add(read); read.finally(() => pending.delete(read)); } },
        requestfailed: r => { if (allowed(r)) add({ kind: 'requestfailed', method: r.method(), path: cleanPath(r.url()), message: cleanMessage(r.failure()?.errorText) }); },
        pageerror: e => add({ kind: 'pageerror', message: cleanMessage(e.message) }),
        console: m => { if (m.type() === 'error') add({ kind: 'console', message: cleanMessage(m.text()) }); },
      };
      for (const [name, handler] of Object.entries(handlers)) {
        const fn = (...args) => { try { handler(...args); } catch {} };
        page.on(name, fn); listeners.push([page, name, fn]);
      }
    },
    detach() { for (const [page, name, fn] of listeners.splice(0)) page.off(name, fn); },
    snapshot() { return entries.slice(); },
    requestsPerPhase() { return { ...requestsPerPhase }; },
    async settle() { await bestEffortWithin(() => Promise.all([...pending]), 1000); },
  };
}

export async function readPageState(page, { timeout = 3000 } = {}) {
  let timer;
  try {
    return await Promise.race([page.evaluate((terms) => {
      const pathOf = value => { try { return new URL(value, location.href).pathname.split('/').map(s => s.length > 32 ? '*' : s).join('/'); } catch { return ''; } };
      const visible = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const safeText = value => String(value || '').split(/[\r\n]/, 1)[0].replace(/https?:\/\/\S+/gi, '').replace(/\b(?:token\s*=|bearer\b).*$/i, '').split(/[?#]/, 1)[0].slice(0, 200);
      const excluded = 'header, aside, nav, [role="banner"], [role="navigation"], [class*="header"], [class*="Header"], [class*="sidebar"], [class*="Sidebar"], [class*="sider"], [class*="Sider"], [class*="menu"], [class*="Menu"]';
      const content = document.querySelector('main, [role="main"], .ant-layout-content, [class*="layout-content"], [class*="main-content"]');
      const menu = [...document.querySelectorAll('body *')].filter(el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() === '\u8def\u533a\u753b\u50cf');
      const containers = [];
      function visit(el, depth) {
        if (!el || depth > 4 || el.matches(excluded)) return;
        const cls = typeof el.className === 'string' ? el.className : '';
        if (/micro|qiankun|wujie|app|content|main/i.test(`${el.id} ${cls}`) && containers.length < 30) {
          const rect = el.getBoundingClientRect();
          containers.push({ tag: el.tagName, id: safeText(el.id), cls: safeText(cls), children: el.children.length, w: rect.width, h: rect.height });
        }
        for (const child of el.children) visit(child, depth + 1);
      }
      visit(content, 0);
      const textParts = [];
      if (content) {
        const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) { const node = walker.currentNode, el = node.parentElement; if (el && !el.closest(excluded) && visible(el)) textParts.push(node.textContent); }
      }
      const count = selector => document.querySelectorAll(selector).length;
      const cls = el => safeText(typeof el.className === 'string' ? el.className : '');
      const queryButtons = [...document.querySelectorAll('button')].filter(el => (el.textContent || '').replace(/\s/g, '') === '\u67e5\u8be2').slice(0, 10).map(el => {
        const ancestors = []; let parent = el.parentElement;
        while (parent && ancestors.length < 10) { ancestors.push({ tag: parent.tagName, id: safeText(parent.id), cls: cls(parent) }); parent = parent.parentElement; }
        return { visible: visible(el), disabled: !!el.disabled, class: cls(el), type: el.getAttribute('type'), ancestors,
          in_modal: !!el.closest('[role="dialog"], [class*="modal" i], [class*="drawer" i]') };
      });
      const labelText = text => { const original = String(text || '').trim(); if (!/[\u4e00-\u9fff]/.test(original) || /\d/.test(original) || original.length > 20) return null; const part = original.split('\uff1a', 1)[0] + (original.includes('\uff1a') ? '\uff1a' : ''); return terms.some(term => part.includes(term)) ? part : null; };
      const dialogs = [...document.querySelectorAll('[role="dialog"], [class*="modal-content" i], [class*="drawer" i], [class*="drawer-content" i]')].filter(visible).sort((a, b) => a.contains?.(b) ? 1 : b.contains?.(a) ? -1 : 0).slice(0, 5).map((el, index) => ({
        tag: el.tagName, cls: cls(el), title: labelText(el.querySelector('[class*="title" i], [role="heading"]')?.innerText),
        labels: [...el.querySelectorAll('*')].filter(child => !child.children.length && visible(child)).map(child => ({ child, text: (child.innerText || child.textContent || '').trim() })).filter(item => /[\u4e00-\u9fff]/.test(item.text) && !/\d/.test(item.text) && item.text.length <= 20).slice(0, 250).map(({ child, text }) => ({ text: labelText(text), tag: child.tagName, cls: cls(child), clickable: child.matches('button, a, [role="button"], [role="tab"]') || getComputedStyle(child).cursor === 'pointer' })),
        ...(index === 0 ? { sections: [...el.querySelectorAll('*')].filter(child => visible(child) && (/^H[1-6]$/.test(child.tagName) || /title|label|tab|header/i.test(cls(child)))).map(child => ({ child, text: labelText([...child.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()) })).filter(item => item.text).map(({ child, text }) => ({ text, tag: child.tagName, cls: cls(child), clickable: child.matches('button, a, [role=button], [role=tab]') || getComputedStyle(child).cursor === 'pointer' })) } : {}) }));
      const hash = location.hash.slice(1).split('?')[0];
      return { path: pathOf(location.href) + (hash ? '#' + pathOf(hash) : ''), ready_state: document.readyState,
        tabs: [...document.querySelectorAll('[role="tab"], [class*="tabs-tab"], [class*="tab-item"]')].filter(visible).slice(0, 20).map(el => safeText(el.innerText)),
        portrait_menu: { count: menu.length, visible: menu.filter(visible).length, elements: menu.map(el => ({ tag: el.tagName, path: el.closest('a[href]') ? pathOf(el.closest('a[href]').href) : null })) },
        counts: { iframe: count('iframe'), button: count('button'), input: count('input'), vxe_table: count('.vxe-table'), vxe_pager_sizes: count('.vxe-pager--sizes'), password: count('input[type="password"]') },
        query_buttons: queryButtons, dialogs,
        iframes: [...document.querySelectorAll('iframe')].slice(0, 5).map(el => pathOf(el.src)), containers,
        content_text: safeText(textParts.join(' ').replace(/\s+/g, ' ').trim()) };
    }, interfaceTerms), new Promise((_, reject) => { timer = setTimeout(() => { const e = new Error(); e.name = 'TimeoutError'; reject(e); }, timeout); })]);
  } catch (error) { return { error: /^[A-Za-z]+Error$/.test(error?.name || '') ? error.name : 'Error' }; }
  finally { clearTimeout(timer); }
}

export async function writePageStateDiagnostic({ runtimeDir, page, pageDiagnostics, station, phase, now, fileOps = fs }) {
  try {
    let state = page && !page.isClosed?.() ? await readPageState(page) : null;
    if (page?.isClosed?.()) state = null;
    await pageDiagnostics?.events?.settle?.();
    const record = { at: now().toISOString(), station: station ?? null, phase, after_open: pageDiagnostics?.afterOpen ?? null,
      at_failure: state, events: pageDiagnostics?.events?.snapshot() ?? [] };
    await fileOps.mkdir(runtimeDir, { recursive: true });
    await writeFileAtomic(path.join(runtimeDir, 'station-batch-page-state.json'), JSON.stringify(record, null, 2) + '\n', { fileOps });
  } catch { /* Best effort only. */ }
}
