import { pacificDate, pacificYear } from './date-view.js';
import { difficultyLevel } from './difficulty.js';
import { tr, onLanguageChange } from './i18n.js';

export function compareRouteName(a, b) {
  const valid = value => typeof value === 'string' && value.trim() !== '';
  if (valid(a) !== valid(b)) return valid(a) ? -1 : 1;
  return valid(a) ? a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) : 0;
}

// Preserve API order for ties and missing values without changing source rows.
export function sortRows(rows, sort) {
  if (sort.key === 'name') return [...rows].sort((a, b) => compareRouteName(a.route_name, b.route_name));
  if (!['pickup_volume', 'pph', 'price', 'route_difficulty'].includes(sort.key)) return [...rows];
  const field = sort.key === 'price' ? 'current_first_0_1lb_price_min' : sort.key;
  const valueOf = row => sort.key === 'route_difficulty'
    ? ({ S: 5, A: 4, B: 3, C: 2, D: 1 }[difficultyLevel(row.route_difficulty)] ?? null) : sort.key === 'pickup_volume' ? routeVolume(row) : row[field];
  const valid = value => typeof value === 'number' && Number.isFinite(value);
  return rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const av = valueOf(a.row), bv = valueOf(b.row);
    if (valid(av) !== valid(bv)) return valid(av) ? -1 : 1;
    if (!valid(av) || av === bv) return a.index - b.index;
    return (av < bv ? -1 : 1) * (sort.dir === 'asc' ? 1 : -1);
  }).map(item => item.row);
}

export let PRODUCT_NAME = tr('美西运营看板', 'West Region Ops Dashboard');

export function appendTechnical(container, technical) {
  if (!technical) return;
  const doc = container.ownerDocument || document;
  const details = doc.createElement('details'), summary = doc.createElement('summary'), code = doc.createElement('code');
  details.className = 'technical-info'; summary.textContent = tr('技术信息', 'Technical information'); code.textContent = technical;
  details.append(summary, code); container.append(details);
}

// Lightweight user-facing text shared by the profile page and detail panel.
const zhProfileText = {
  loading: '加载中…', networkError: '无法连接本地服务器。',
  empty: '该站点还没有数据，请联系管理员更新。',
  emptyTechnical: 'npm run dms:scrape',
  noMatchingRoutes: '没有匹配的线路',
  noSearchMatches: '没有找到匹配的线路、DSP 或 ZIP',
  loadError: () => '无法加载线路画像，请稍后重试。',
  volume: '总单量', pph: 'PPH', firstMile: '首公里距离 (mi)',
  manualDifficulty: '人工难度',
  profileUpdated: '线路数据更新时间', detailUpdated: 'ZIP 详情更新时间',
  zipDifficulty: 'ZIP 难度', experiencedPph: '熟手 PPH', pickupDaily: '总单量',
  zipTable: 'ZIP 画像表', firstPrice: '首票价格', currentQuote: '当前报价', recentTrend: '近 30 天趋势',
  zipCaption: '按总单量降序、同值 ZIP 升序显示的 ZIP 画像',
  noDetail: '该线路暂无详细数据',
  scrapeHint: 'ZIP 详情还未获取，请联系管理员更新。',
  scrapeHintTechnical: station => `npm run dms:scrape-route-details -- --station ${station || 'SFO01'}`,
  detailError: () => '无法加载线路详情，请稍后重试。',
  detailNetworkError: '无法连接本地服务器，请稍后重试。',
};
const enProfileText = {
  loading: 'Loading…', networkError: 'Unable to connect to the local server.',
  empty: 'This station has no data yet. Please contact an administrator to update it.',
  emptyTechnical: 'npm run dms:scrape',
  noMatchingRoutes: 'No matching routes', noSearchMatches: 'No matching routes, DSPs or ZIPs',
  loadError: () => 'Unable to load route profiles. Please try again later.',
  volume: 'Total Volume', pph: 'PPH', firstMile: 'First-Mile Distance (mi)',
  manualDifficulty: 'Manual Difficulty', profileUpdated: 'Route data updated', detailUpdated: 'ZIP details updated',
  zipDifficulty: 'ZIP Difficulty', experiencedPph: 'Experienced PPH', pickupDaily: 'Total Volume',
  zipTable: 'ZIP Profile Table', firstPrice: 'First Parcel Price', currentQuote: 'Current Quote', recentTrend: '30-Day Trend',
  zipCaption: 'ZIP profiles sorted by Total Volume descending, then ZIP ascending',
  noDetail: 'No details available for this route', scrapeHint: 'ZIP details have not been collected. Please contact an administrator to update them.',
  scrapeHintTechnical: station => `npm run dms:scrape-route-details -- --station ${station || 'SFO01'}`,
  detailError: () => 'Unable to load route details. Please try again later.',
  detailNetworkError: 'Unable to connect to the local server. Please try again later.',
};
const zhVolumeSourceTitles = { mixed: '部分邮编日报中没有，用 DMS 领件量补足', dms: '日报不可用，显示 DMS 领件量' };
const enVolumeSourceTitles = { mixed: 'Some ZIPs are missing from the daily report; Pickup Volume (DMS) fills the gaps', dms: 'Daily report unavailable; showing Pickup Volume (DMS)' };
export let profileText = tr(zhProfileText, enProfileText);
export let volumeSourceTitles = tr(zhVolumeSourceTitles, enVolumeSourceTitles);
onLanguageChange(() => {
  PRODUCT_NAME = tr('美西运营看板', 'West Region Ops Dashboard');
  profileText = tr(zhProfileText, enProfileText);
  volumeSourceTitles = tr(zhVolumeSourceTitles, enVolumeSourceTitles);
});

export function formatValue(value) {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

export function formatPrice(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `$${value.toFixed(2)}` : '—';
}

export function formatPriceRange(min, max) {
  const low = formatPrice(min), high = formatPrice(max);
  if (low === '—') return high;
  return high === '—' || min === max ? low : `${low}–${high}`;
}

export function formatPercent(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
}

export function difficultyTone(text) {
  return { D: 'easy', C: 'easy', B: 'medium', A: 'hard', S: 'hard' }[difficultyLevel(text)] ?? 'unknown';
}

const numberFormatters = new Map();
let updatedFormatter;

export function formatNumber(value, maximumFractionDigits = 2, minimumFractionDigits = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  // Non-numeric options retain Intl's coercion and validation on every call.
  const cacheable = typeof maximumFractionDigits === 'number' && typeof minimumFractionDigits === 'number';
  const key = cacheable ? `${maximumFractionDigits}:${minimumFractionDigits}` : undefined;
  let formatter = cacheable ? numberFormatters.get(key) : undefined;
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits, minimumFractionDigits });
    if (cacheable) numberFormatters.set(key, formatter);
  }
  return formatter.format(value);
}

export function formatUpdated(value) {
  if (typeof value !== 'string' || value === '') return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  updatedFormatter ??= new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', timeZoneName: 'short',
  });
  const parts = updatedFormatter.formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${fields.year}-${fields.month}-${fields.day} ${fields.hour}:${fields.minute} ${fields.timeZoneName}`;
}

// Compact Pacific timestamps for the top bars; other displays keep formatUpdated.
export function formatTopUpdated(values, nowYear = pacificYear()) {
  const times = (Array.isArray(values) ? values : [values]).filter(v => typeof v === 'string' && v && Number.isFinite(Date.parse(v)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  if (!times.length) return '\u2014';
  const first = times[0], last = times.at(-1);
  const day = value => { const d = pacificDate(value); return (d.slice(0, 4) === nowYear ? d.slice(5) : d).replaceAll('-', '/'); };
  if (Date.parse(first) !== Date.parse(last)) return day(first) === day(last) ? day(first) : `${day(first)}\u2013${day(last)}`;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(first));
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${day(first)} ${fields.hour}:${fields.minute}`;
}

// Only stable API codes are shown; unexpected response text may contain private paths.
const errorCodes = new Set(['district_config_invalid', 'district_not_found', 'invalid_district', 'invalid_station', 'snapshot_invalid', 'internal_error', 'not_found', 'method_not_allowed']);
export function pageState({ loading = false, status, data, failed = false } = {}) {
  if (loading) return { state: 'loading', message: profileText.loading };
  if (failed) return { state: 'error', message: profileText.networkError };
  if ((status === 404 && ['snapshot_not_found', 'station_not_found'].includes(data?.error)) ||
      (status === 200 && Array.isArray(data?.rows) && data.rows.length === 0)) {
    return { state: 'empty', message: profileText.empty, technical: profileText.emptyTechnical };
  }
  if (status === 200 && Array.isArray(data?.rows)) return { state: 'success', message: '' };
  const code = errorCodes.has(data?.error) ? data.error : 'internal_error';
  return { state: 'error', message: profileText.loadError(code), technical: code };
}

export function dspOptions(routes, focusStation = null) {
  return [...new Set(routes.filter(route => !focusStation || route.station === focusStation)
    .map(route => typeof route.dsp_name === 'string' ? route.dsp_name.trim() : '')
    .filter(Boolean))].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

export const routeVolume = row => 'total_volume' in row ? row.total_volume : row.pickup_volume;
export const zipVolume = row => 'zip_volume' in row ? row.zip_volume : row.pickup_volume_daily;

export function renderVolumeNote(container, rows, sourceOf) {
  if (!container) return false;
  container.replaceChildren();
  const doc = container.ownerDocument || document;
  for (const source of ['dms', 'mixed']) {
    if (!rows.some(row => sourceOf(row) === source && Number.isFinite(routeVolume(row)))) continue;
    const item = doc.createElement('span'), marker = doc.createElement('span'), label = doc.createElement('span');
    item.className = 'profile-volume-note-item'; marker.className = `volume-source volume-source--${source}`;
    marker.setAttribute('aria-hidden', 'true'); label.textContent = volumeSourceTitles[source];
    item.append(marker, label); container.append(item);
  }
  container.hidden = !container.children.length;
  return !container.hidden;
}

export function decorateVolume(node, value, source, reportDate, zip = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return;
  if (source === 'daily_report') node.title = `${tr('日报', 'Daily report')} ${reportDate ?? ''}`;
  const title = source === 'mixed' ? volumeSourceTitles.mixed
    : source === 'dms' ? (zip ? tr('日报中无此邮编，显示 DMS 领件量', 'ZIP missing from daily report; showing Pickup Volume (DMS)') : volumeSourceTitles.dms) : null;
  if (title) {
    const badge = node.ownerDocument.createElement('span');
    badge.className = `volume-source volume-source--${source}`; badge.textContent = source === 'mixed' ? tr('部分 DMS', 'Partial DMS') : 'DMS'; badge.title = title;
    node.append(badge);
  }
}
