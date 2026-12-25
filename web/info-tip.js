import { element } from './dom.js';

let closeInfoTip = () => {};
export function infoTipOffset(left, right, viewportWidth) {
  return Math.max(8 - left, Math.min(0, viewportWidth - 8 - right));
}
export function infoTip(text, label) {
  const wrapper = element('span', undefined, 'pc-info-wrap');
  const button = element('button', 'ⓘ', 'pc-info'), tip = element('span', text, 'pc-info-tip');
  const id = `pc-info-${++infoTip.id}`;
  button.type = 'button'; button.title = text;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-describedby', id); button.setAttribute('aria-expanded', 'false');
  tip.id = id; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  const close = () => { tip.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  const show = () => {
    tip.style.transform = '';
    tip.hidden = false;
    const bounds = tip.getBoundingClientRect();
    tip.style.transform = `translateX(${infoTipOffset(bounds.left, bounds.right, window.innerWidth)}px)`;
    button.setAttribute('aria-expanded', 'true'); closeInfoTip = close;
  };
  button.addEventListener('click', () => {
    const open = tip.hidden; closeInfoTip();
    if (open) show();
  });
  button.addEventListener('focus', () => {
    if (button.matches(':focus-visible')) { closeInfoTip(); show(); }
  });
  button.addEventListener('blur', close);
  button.addEventListener('keydown', event => { if (event.key === 'Escape') { close(); event.stopPropagation(); } });
  wrapper.append(button, tip); return wrapper;
}
infoTip.id = 0;
