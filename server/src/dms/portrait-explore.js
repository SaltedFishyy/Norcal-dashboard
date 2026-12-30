import { responseShape, isExploreDetailPath } from './page-state.js';

const safety = error => ['NeedsLoginError', 'CircuitBreakerError', 'LoadLimitError', 'InterruptedError'].includes(error?.name);
const errorName = error => /^[A-Za-z]+Error$/.test(error?.name || '') ? error.name : 'Error';

async function collect(page, mode, arg) {
  return page.evaluate(({ mode, arg }) => {
    const terms = '\u8def\u533a \u753b\u50cf \u8be6\u60c5 \u96be\u6613 \u96be\u5ea6 \u5c5e\u6027 \u4ea7\u80fd \u4e1a\u52a1 \u57fa\u7840 \u90ae\u7f16 \u65e5\u671f \u6807\u7b7e \u5173\u95ed \u91cc\u7a0b \u4ef6\u91cf \u65f6\u6548 \u5730\u5740 \u7c7b\u578b \u5b89\u5168 \u98ce\u9669 \u9971\u548c \u6548\u7387 \u9608\u503c \u67e5\u770b \u66f4\u591a \u5c55\u5f00 \u6536\u8d77 \u6982\u89c8 \u660e\u7ec6 \u7ef4\u5ea6 \u6307\u6807 \u8d8b\u52bf \u540d\u79f0 \u7ad9\u70b9 \u7f16\u8f91 \u5386\u53f2 \u5168\u90e8 \u9001\u8fbe \u6d3e\u9001 \u59a5\u6295 \u5206\u62e3 \u6210\u672c \u697c\u5c42 \u6295\u8bc9 \u6ce2\u52a8 \u5206\u5e03 \u7b49\u7ea7 \u53d6\u6d88 \u786e\u5b9a \u5bfc\u51fa'.split(' ');
    const label = text => {
      const s = String(text || '').trim();
      if (!/[\u4e00-\u9fff]/.test(s) || /\d/.test(s) || s.length > 20) return null;
      const t = s.split('\uff1a', 1)[0] + (s.includes('\uff1a') ? '\uff1a' : '');
      return terms.some(x => t.includes(x)) ? t : null;
    };
    const visible = el => !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const cls = el => typeof el.className === 'string' ? el.className.replace(/[^a-zA-Z_\- ]/g, '').slice(0, 120) : '';
    const info = el => ({ tag: el.tagName, cls: cls(el) });
    const control = el => el.matches('button, a, [role="button"], [role="tab"], [class*="tabs-tab"], [class*="radio-button-wrapper"], [class*="segmented-item"]') || (getComputedStyle(el).cursor === 'pointer' && ![...el.querySelectorAll('*')].some(child => visible(child) && getComputedStyle(child).cursor === 'pointer'));
    const rawLabels = el => [el.innerText, el.getAttribute('aria-label'), el.getAttribute('title')].map(x => (x || '').trim());
    if (mode === 'actions') {
      const row = [...document.querySelectorAll('.vxe-table--main-wrapper .vxe-table--body-wrapper tr[rowid]')].find(el => (el.innerText || '').includes(arg));
      const fixed = row && [...document.querySelectorAll('.vxe-table--fixed-right-wrapper .vxe-table--body-wrapper tr[rowid]')].find(el => el.getAttribute('rowid') === row.getAttribute('rowid'));
      if (!fixed) return [];
      return [...fixed.querySelectorAll('button, a, [role="button"]')].filter(visible).map((el, i) => {
        el.setAttribute('data-probe-action', String(i));
        return { ...info(el), aria_label: label(el.getAttribute('aria-label')), exact: el.tagName === 'BUTTON' && el.getAttribute('aria-label') === '\u753b\u50cf\u8be6\u60c5' };
      });
    }
    const dialogSelector = '[role="dialog"], [class*="modal-content" i], [class*="drawer-content" i]';
    const dialogs = [...document.querySelectorAll(dialogSelector)].filter(visible).filter(el => ![...el.querySelectorAll(dialogSelector)].some(visible));
    const root = dialogs.at(-1) || [...document.querySelectorAll('.has-inline-detail')].find(visible);
    if (!root) return mode === 'match' ? { count: 0 } : null;
    const elements = [...root.querySelectorAll('*')].filter(visible);
    const controls = elements.filter(control);
    if (mode === 'match') {
      for (const el of document.querySelectorAll('[data-probe-click]')) el.removeAttribute('data-probe-click');
      const matches = controls.filter(el => rawLabels(el).includes(arg.label));
      const chosen = arg.index ? matches[arg.index - 1] : matches.length === 1 ? matches[0] : null;
      if (!chosen) return { count: matches.length };
      chosen.setAttribute('data-probe-click', 'yes');
      return { count: matches.length, disabled: chosen.matches(':disabled, [aria-disabled="true"]') };
    }
    const texts = elements.filter(el => !el.children.length).map(el => ({ text: label(el.innerText), ...info(el) })).filter(item => item.text).slice(0, 500);
    const grouped = new Map();
    for (const el of controls.slice(0, 200)) {
      const raw = rawLabels(el);
      const index = raw.findIndex(value => label(value));
      const item = { label: index < 0 ? null : label(raw[index]), source: index < 0 ? null : ['text', 'aria-label', 'title'][index], ...info(el), disabled: el.matches(':disabled, [aria-disabled="true"]'), in_table: !!el.closest('table, .vxe-table') };
      const key = JSON.stringify(item);
      if (grouped.has(key)) grouped.get(key).count++;
      else grouped.set(key, { ...item, count: 1 });
    }
    const tables = elements.filter(el => el.matches('table, .vxe-table') && !el.parentElement?.closest('table, .vxe-table')).map(el => ({ headers: [...el.querySelectorAll('thead th')].filter(visible).map(th => {
      const text = (th.innerText || '').trim();
      return label(text) || (text.length <= 12 && !/\d/.test(text) ? text : null);
    }).filter(Boolean), rows: [...el.querySelectorAll('tbody tr')].filter(visible).length }));
    const descendants = [];
    for (const el of elements) {
      let depth = 0;
      let parent = el;
      while (parent && parent !== root) { depth++; parent = parent.parentElement; }
      if (depth > 4) continue;
      const rect = el.getBoundingClientRect();
      descendants.push({ depth, ...info(el), id: (el.id || '').replace(/[^a-zA-Z_\-]/g, '').slice(0, 80), w: Math.round(rect.width), h: Math.round(rect.height) });
      if (descendants.length === 40) break;
    }
    return { texts, controls: [...grouped.values()], tables, root: { ...info(root), descendants } };
  }, { mode, arg });
}

export async function explorePortrait(context, { routeName, mark, maxDetailRequests, labels = [] }) {
  const page = context.page;
  const result = { row_actions: [], opened: null, level1: null, clicks: [], stopped: null };
  const requests = [];
  const pending = new Set();
  const byRequest = new Map();
  let last = Date.now();
  const onRequest = req => {
    let url;
    try { url = new URL(req.url()); } catch { return; }
    if (!url.pathname.startsWith('/prod-api/')) return;
    last = Date.now();
    const item = { method: req.method(), path: url.pathname.split('/').map(s => s.length > 32 ? '*' : s).join('/'), body_keys: [], shape: null, status: null };
    try {
      const body = req.postDataJSON();
      if (body && typeof body === 'object' && !Array.isArray(body)) item.body_keys = Object.keys(body).slice(0, 60).map(k => k.length > 40 ? '*' : k);
    } catch {}
    requests.push(item);
    byRequest.set(req, item);
  };
  const onResponse = response => {
    const item = byRequest.get(response.request());
    if (!item) return;
    last = Date.now();
    item.status = response.status();
    if (isExploreDetailPath(item.path)) {
      const promise = Promise.resolve().then(() => response.json()).then(body => { item.shape = responseShape(body, 0, '', true); }).catch(() => {});
      pending.add(promise);
      promise.finally(() => pending.delete(promise));
    }
  };
  const quiet = async () => {
    const start = Date.now();
    while (Date.now() - last < 1500 && Date.now() - start < 12000) await page.waitForTimeout(Math.min(100, 12000 - (Date.now() - start)));
    const remaining = Math.max(0, 12000 - (Date.now() - start));
    if (remaining) await Promise.race([Promise.all([...pending]), page.waitForTimeout(Math.min(1000, remaining))]);
  };
  const limited = () => maxDetailRequests - context.counts().routeDetailRequestCount < 4;
  const click = async selector => {
    await context.guarded(() => page.locator(selector).click());
    last = Date.now();
    await quiet();
  };
  page.on('request', onRequest);
  page.on('response', onResponse);
  try {
    result.row_actions = await collect(page, 'actions', routeName);
    const matches = result.row_actions.map((action, index) => action.exact ? index : -1).filter(index => index >= 0);
    if (matches.length !== 1) {
      result.stopped = { step: 'open', error_name: 'AmbiguousOrUnknownAction', count: matches.length };
      return result;
    }
    if (limited()) { result.stopped = { step: 'limit' }; return result; }
    mark('capture');
    await click(`[data-probe-action="${matches[0]}"]`);
    result.opened = matches[0];
    result.level1 = await collect(page, 'inventory');
    for (const label of labels) {
      if (limited()) { result.stopped = { step: 'limit' }; break; }
      const suffix = label.match(/^(.*)#([1-9]\d*)$/);
      const match = await collect(page, 'match', { label: suffix ? suffix[1] : label, index: suffix ? Number(suffix[2]) : null });
      let outcome = 'clicked';
      if (!match.count || (suffix && Number(suffix[2]) > match.count)) outcome = 'missing';
      else if (!suffix && match.count > 1) outcome = 'ambiguous';
      else if (match.disabled) outcome = 'disabled';
      const start = requests.length;
      if (outcome === 'clicked') await click('[data-probe-click="yes"]');
      const entry = { label, result: outcome, requests: requests.slice(start), state: await collect(page, 'inventory') };
      if (outcome === 'ambiguous') entry.count = match.count;
      result.clicks.push(entry);
    }
  } catch (error) {
    if (safety(error)) throw error;
    result.stopped = { step: 'explore', error_name: errorName(error) };
  } finally {
    page.off('request', onRequest);
    page.off('response', onResponse);
  }
  return result;
}
