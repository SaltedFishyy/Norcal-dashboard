(() => {
  const key = 'nc-ops-console.theme';
  const root = document.documentElement;
  let button;
  function apply(value) {
    if (value === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    if (button) {
      const english = root.lang === 'en';
      const label = value === 'light' ? (english ? 'Switch to dark theme' : '切换到深色') : (english ? 'Switch to light theme' : '切换到浅色');
      button.setAttribute('aria-label', label);
      button.title = label;
    }
  }
  try { apply(localStorage.getItem(key)); } catch { apply(null); }
  document.addEventListener('DOMContentLoaded', () => {
    button = document.getElementById('theme-toggle');
    if (!button) return;
    apply(root.getAttribute('data-theme'));
    button.addEventListener('click', () => {
      const value = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      apply(value);
      try { localStorage.setItem(key, value); } catch { /* The current page can still switch. */ }
    });
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) apply(event.key === null ? null : event.newValue);
  });
  document.addEventListener('nc-language', () => apply(root.getAttribute('data-theme')));
})();
