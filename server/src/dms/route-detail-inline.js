import { SelectorError, NeedsLoginError, CircuitBreakerError, LoadLimitError, InterruptedError } from './portrait-page.js';

const detailSelector = '.inline-detail-host .route-detail-page';
const modalSelector = '.dbuMicroSysApp-modal-content';
const tableSelector = '.vxe-table--main-wrapper .vxe-table--body-wrapper';
const titles = ['标签详情', '业务属性（产能）- 详情'];

async function inspect({ page, guarded }) {
  return guarded(() => page.locator(`${detailSelector}, ${modalSelector}`).evaluateAll((elements, titles) => {
    const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    return elements.some(e => visible(e) && (e.matches('.route-detail-page') ||
      [...e.querySelectorAll('.dbuMicroSysApp-modal-title')].some(t => titles.includes(t.textContent.trim()))));
  }, titles));
}

export async function isDetailOpen(context) { return inspect(context); }

export async function waitForDetailSections({ page, guarded }) {
  for (let i = 0; i < 100; i++) {
    const ready = await guarded(() => page.locator(`${detailSelector} .rd-main`).evaluateAll(elements => {
      const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      const mains = elements.filter(visible);
      if (mains.length !== 1) return false;
      const leaves = [...mains[0].querySelectorAll('*')].filter(e => !e.children.length && visible(e));
      return leaves.some(e => e.textContent.trim() === '路区难易度') &&
        leaves.some(e => e.textContent.trim().startsWith('业务属性-产能'));
    }));
    if (ready) return;
    await guarded(() => page.waitForTimeout(200));
  }
  throw new SelectorError('路区详情栏目未加载');
}

export async function clickSectionControl({ page, guarded }, section) {
  if (!['路区难易度', '业务属性-产能'].includes(section)) throw new SelectorError('路区详情栏目无效');
  for (let i = 0; i < 100; i++) {
    const result = await guarded(() => page.locator(`${detailSelector} .rd-main`).evaluateAll((elements, section) => {
      const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      document.querySelectorAll('[data-rd1-target]').forEach(e => e.removeAttribute('data-rd1-target'));
      const mains = elements.filter(visible);
      if (mains.length !== 1) return null;
      const main = mains[0];
      const labels = [...main.querySelectorAll('*')].filter(e => !e.children.length && visible(e) &&
        (section === '路区难易度' ? e.textContent.trim() === section : e.textContent.trim().startsWith(section)));
      if (labels.length > 1) return false;
      if (!labels.length) return null;
      for (let parent = labels[0].parentElement; parent && main.contains(parent); parent = parent.parentElement) {
        if (parent === main) return null;
        const otherTitle = [...parent.querySelectorAll('*')].some(e => {
          if (e.children.length || !visible(e) || e === labels[0]) return false;
          const text = e.textContent.trim();
          return text === '路区难易度' || text === '基础属性' || text.startsWith('业务属性-');
        });
        if (otherTitle) return null;
        const matches = [...parent.querySelectorAll('*')].filter(e => visible(e) && /^详情\s*>?$/.test(e.textContent.trim()));
        const leaves = matches.filter(e => !matches.some(other => other !== e && e.contains(other)));
        const controls = [...new Set(leaves.map(e => {
          const button = e.closest('button');
          return button && parent.contains(button) && visible(button) ? button : e;
        }))];
        if (controls.length > 1) return false;
        if (controls.length === 1) { controls[0].setAttribute('data-rd1-target', 'inline'); return true; }
      }
      return null;
    }, section));
    if (result === false) throw new SelectorError(`${section}详情不唯一`);
    if (result === true) { await guarded(() => page.locator('[data-rd1-target="inline"]').click()); return; }
    await guarded(() => page.waitForTimeout(200));
  }
  throw new SelectorError(`${section}详情未加载`);
}

export async function goBackToList({ page, guarded }) {
  const selected = await guarded(() => page.locator(`${detailSelector} button.rd-back-btn`).evaluateAll(elements => {
    document.querySelectorAll('[data-rd1-back]').forEach(e => e.removeAttribute('data-rd1-back'));
    const buttons = elements.filter(e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
    if (buttons.length !== 1) return false;
    buttons[0].setAttribute('data-rd1-back', 'back'); return true;
  }));
  if (!selected) throw new SelectorError('返回列表按钮不唯一或缺失');
  await guarded(() => page.locator('[data-rd1-back="back"]').click());
  for (let i = 0; i < 50; i++) {
    const state = await guarded(() => page.locator(`.route-detail-page, ${tableSelector}`).evaluateAll(elements => {
      const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      return { details: elements.filter(e => e.matches('.route-detail-page') && visible(e)).length,
        tables: elements.filter(e => e.matches('.vxe-table--body-wrapper') && visible(e)).length };
    }));
    if (!state.details && state.tables === 1) return;
    await guarded(() => page.waitForTimeout(200));
  }
  throw new SelectorError('返回列表超时');
}

export async function leaveRouteDetail(context) {
  const { page, guarded } = context;
  try {
    for (let i = 0; i < 2; i++) {
      const selected = await guarded(() => page.locator(modalSelector).evaluateAll((elements, titles) => {
        const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
        document.querySelectorAll('[data-rd1-close], [data-rd1-modal]').forEach(e => {
          e.removeAttribute('data-rd1-close'); e.removeAttribute('data-rd1-modal');
        });
        const candidates = elements.filter(e => visible(e) && [...e.querySelectorAll('.dbuMicroSysApp-modal-title')]
          .some(t => titles.includes(t.textContent.trim())));
        if (!candidates.length) return 0;
        const modal = candidates[candidates.length - 1];
        const buttons = [...modal.querySelectorAll('.dbuMicroSysApp-modal-close')].filter(e => visible(e) && e.closest('.dbuMicroSysApp-modal-content') === modal);
        if (buttons.length !== 1) return -1;
        modal.setAttribute('data-rd1-modal', 'closing'); buttons[0].setAttribute('data-rd1-close', 'close'); return 1;
      }, titles));
      if (selected < 0) return false;
      if (!selected) break;
      await guarded(() => page.locator('[data-rd1-close="close"]').click());
      let closed = false;
      for (let j = 0; j < 15; j++) {
        closed = await guarded(() => page.locator('[data-rd1-modal="closing"]').evaluateAll(elements =>
          !elements.some(e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')));
        if (closed) break;
        await guarded(() => page.waitForTimeout(200));
      }
      if (!closed) return false;
    }
    const open = await isDetailOpen(context);
    if (!open) return true;
    const inline = await guarded(() => page.locator(detailSelector).evaluateAll(elements =>
      elements.some(e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')));
    if (!inline) return false;
    await goBackToList(context);
    return !(await isDetailOpen(context));
  } catch (error) {
    if ([NeedsLoginError, CircuitBreakerError, LoadLimitError, InterruptedError].some(type => error instanceof type)) throw error;
    return false;
  }
}
