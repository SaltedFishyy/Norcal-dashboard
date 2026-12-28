const key = 'nc-ops-console.language';
const valid = value => value === 'zh' || value === 'en';
const doc = typeof document === 'undefined' ? null : document;
const win = typeof window === 'undefined' ? null : window;
const params = win ? new URL(win.location.href).searchParams : new URLSearchParams();
const values = params.getAll('lang');
const urlLanguage = values.length === 1 && valid(values[0]);
let language = urlLanguage ? values[0] : 'zh';
if (!urlLanguage && win) {
  try { const saved = win.localStorage.getItem(key); if (valid(saved)) language = saved; } catch { /* Storage is optional. */ }
}
const listeners = new Set();
const originals = new WeakMap();

export function getLanguage() { return language; }
export function tr(zh, en) { return language === 'en' ? en : zh; }
export function onLanguageChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function localize(root) {
  if (!root) return;
  const selector = '[data-en], [data-en-title], [data-en-placeholder], [data-en-aria-label]';
  const elements = [...(root.matches?.(selector) ? [root] : []), ...root.querySelectorAll(selector)];
  for (const element of elements) {
    let original = originals.get(element);
    if (!original) { original = {}; originals.set(element, original); }
    for (const [data, attribute] of [['data-en', null], ['data-en-title', 'title'], ['data-en-placeholder', 'placeholder'], ['data-en-aria-label', 'aria-label']]) {
      if (!element.hasAttribute(data)) continue;
      const name = attribute || 'textContent';
      if (!(name in original)) original[name] = attribute ? element.getAttribute(attribute) : element.textContent;
      const value = language === 'en' ? element.getAttribute(data) : original[name];
      if (attribute) element.setAttribute(attribute, value); else element.textContent = value;
    }
  }
}
function apply(notify = true) {
  if (doc) {
    doc.documentElement.lang = language === 'en' ? 'en' : 'zh-CN';
    localize(doc);
    if (win && new URL(win.location.href).searchParams.has('lang')) {
      for (const link of doc.querySelectorAll('.page-nav a')) {
        const target = new URL(link.href, win.location.href);
        target.searchParams.set('lang', language);
        link.href = target.href;
      }
    }
    const button = doc.getElementById('language-toggle');
    if (button) {
      button.textContent = tr('EN', '中');
      button.title = tr('Switch to English', '切换到中文');
      button.setAttribute('aria-label', button.title);
    }
    doc.dispatchEvent(new Event('nc-language'));
  }
  if (notify) for (const fn of listeners) { try { fn(language); } catch (error) { console.error('Language change listener failed:', error); } }
}
export function setLanguage(lang) {
  if (!valid(lang)) return;
  language = lang;
  if (win) {
    try { win.localStorage.setItem(key, lang); } catch { /* Storage is optional. */ }
    const url = new URL(win.location.href);
    if (url.searchParams.has('lang')) { url.searchParams.set('lang', lang); win.history.replaceState(win.history.state, '', url); }
  }
  apply();
}
if (doc) {
  const start = () => {
    apply(false);
    doc.getElementById('language-toggle')?.addEventListener('click', () => setLanguage(language === 'zh' ? 'en' : 'zh'));
  };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
}
if (win) win.addEventListener('storage', event => {
  if (urlLanguage || (event.key !== key && event.key !== null)) return;
  language = valid(event.newValue) && event.key !== null ? event.newValue : 'zh';
  apply();
});
