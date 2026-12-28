import { tr } from './i18n.js';
// Shared URL and presentation helpers for Pacific snapshot days.
export function pageLink(path, { district, station, date, route, zip } = {}) {
  const params = new URLSearchParams();
  const current = new URLSearchParams(globalThis.window?.location?.search ?? '');
  if (current.has('lang')) params.set('lang', current.get('lang'));
  for (const [key, value] of Object.entries({ district, station, route, zip, date })) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  return path + (params.size ? `?${params}` : '');
}
export function readViewDate(search) {
  const values = new URLSearchParams(search).getAll('date');
  const day = values[0];
  if (values.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}
export function withViewDate(href, date) {
  const url = new URL(href, 'http:' + '//date-view.local');
  url.searchParams.delete('date');
  if (date) url.searchParams.set('date', date);
  return /^https?:/.test(href) ? url.href : url.pathname + url.search + url.hash;
}
export function withSelection(href, { district, station }) {
  const url = new URL(href, 'http:' + '//date-view.local');
  url.searchParams.set('district', district);
  if (station) url.searchParams.set('station', station);
  else url.searchParams.delete('station');
  return /^https?:/.test(href) ? url.href : url.pathname + url.search + url.hash;
}
export function apiUrl(path, params, date) {
  const search = new URLSearchParams(params);
  search.delete('date');
  if (date) search.set('date', date);
  return path + (search.size ? `?${search}` : '');
}
export const formatViewDate = day => day.slice(5).replace('-', '/');
export function pacificToday() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}
export const pacificYear = () => pacificToday().slice(0, 4);
export function dateOptions(days, viewDate) {
  const year = pacificYear();
  const label = day => day.slice(0, 4) === year ? formatViewDate(day) : day.replaceAll('-', '/');
  const available = days.filter(item => item.has_data !== false);
  const latest = days.find(item => item.has_data);
  const options = available.map(({ day }) => ({ value: day, label: label(day) }));
  if (viewDate && !available.some(item => item.day === viewDate)) {
    const index = options.findIndex(item => item.value < viewDate);
    options.splice(index < 0 ? options.length : index, 0, { value: viewDate, label: label(viewDate) + tr('（空）', ' (empty)') });
  }
  return [{ value: '', label: latest ? tr(`最新（${label(latest.day)}）`, `Latest (${label(latest.day)})`) : tr('最新', 'Latest') }, ...options];
}
export function syncNavLinks(document, date) {
  for (const link of document.querySelectorAll?.('.page-nav a') ?? []) {
    const href = link.getAttribute('href');
    const url = new URL(withViewDate(href, date), 'http:' + '//date-view.local');
    const current = new URLSearchParams(document.defaultView?.location?.search ?? globalThis.window?.location?.search ?? '');
    if (current.has('lang')) url.searchParams.set('lang', current.get('lang')); else url.searchParams.delete('lang');
    link.setAttribute('href', /^https?:/.test(href) ? url.href : url.pathname + url.search + url.hash);
  }
}

export const pacificDate = value => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};
