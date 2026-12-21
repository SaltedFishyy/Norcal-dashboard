import { apiUrl, formatViewDate, pacificToday, pageLink } from './date-view.js';
import { openPriceDetail } from './price-detail.js';
import { difficultyLevel, gradeClass } from './difficulty.js';
import { formatValue, formatNumber, formatUpdated, formatPriceRange, difficultyTone, profileText as t, routeVolume, zipVolume, decorateVolume, appendTechnical } from './format.js';

let sequence = 0;
const historyViews = new WeakMap();
const visibleCharts = new Set();
const hideChartTips = () => { for (const hide of visibleCharts) hide(); };
const codes = new Set(['invalid_route_id', 'route_detail_invalid', 'internal_error', 'not_found', 'method_not_allowed']);
// Titles mirror decorateVolume in format.js:113–114.
const volumeSourceNotes = {
  mixed: ['部分 ZIP 用 DMS 补足', '部分邮编日报中没有，用 DMS 领件量补足'],
  dms: ['DMS 领件量', '日报不可用，显示 DMS 领件量'],
};
const columns = [
  ['ZIP', 'postal_code'], [t.pickupDaily, 'zip_volume', 'pickup'],
  ['占比', 'zip_volume', 'share'], [t.experiencedPph, 'experienced_pph', 'number'], [t.zipDifficulty, 'postal_code_difficulty', 'difficulty'],
];
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const pickupExplanation = '来自 DMS 线路领件数，和上方“总单量”（ZIP 日报汇总）来源不同，数字可能不一致。';
let closeInfoTip = () => {};
export function infoTipOffset(left, right, viewportWidth) {
  return Math.max(8 - left, Math.min(0, viewportWidth - 8 - right));
}
function infoTip() {
  const wrapper = element('span', undefined, 'pc-info-wrap');
  const button = element('button', 'ⓘ', 'pc-info'), tip = element('span', pickupExplanation, 'pc-info-tip');
  const id = `pc-info-${++infoTip.id}`;
  button.type = 'button'; button.title = pickupExplanation;
  button.setAttribute('aria-label', '说明：领件量（DMS）');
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
function difficulty(value) {
  if (value === null || value === undefined || value === '') return element('span', '—');
  return element('span', formatValue(value), `difficulty tone-${difficultyTone(value)}`);
}
export function zipShare(value, total) {
  return Number.isFinite(value) && total !== 0 ? `${Math.round(value / total * 100)}%` : '—';
}
function renderHeading(row, data, options) {
  document.getElementById('detail-title').textContent = formatValue(row.route_name);
  const zipCount = data ? data.zip_count : Array.isArray(row.postal_codes) ? row.postal_codes.length : null;
  const summary = document.getElementById('detail-summary');
  summary.replaceChildren();
  summary.textContent = `${formatValue(row.dsp_name)}　Route ID ${formatValue(row.route_id)}　${formatNumber(zipCount, 0)} 个 ZIP${options.date ? `　${formatViewDate(options.date)} 的数据` : ''}`;
  const link = element('a', '在地图中查看', 'detail-map-link');
  link.setAttribute('href', pageLink('/map', { district: options.district, station: row.station, date: options.date, route: row.route_id }));
  summary.append(link);
}
function metricCards(row, options) {
  const cards = element('dl', undefined, 'pc-metrics');
  const trends = new Map();
  for (const [key, label, digits] of [['pickup_volume', t.volume, 0], ['pph', t.pph, 2]]) {
    const item = element('div', undefined, 'pc-metric pc-metric-key'), value = element('dd');
    const number = key === 'pickup_volume' ? routeVolume(row) : row[key];
    value.textContent = formatNumber(number, digits, digits);
    const trend = element('small', '', 'rh-trend');
    trend.hidden = true; trends.set(key, trend);
    item.append(element('dt', label), value, trend);
    const note = key === 'pickup_volume' && Number.isFinite(number) && volumeSourceNotes[row.total_volume_source];
    if (note) { const source = element('small', note[0], 'pc-volume-source'); source.title = note[1]; item.append(source); }
    cards.append(item);
  }
  for (const [key, label] of [['distance', '首公里距离'], ['price', t.firstPrice], ['grade', '难度级'], ['manual', t.manualDifficulty]]) {
    const item = element('div', undefined, 'pc-metric'), value = element('dd');
    if (key === 'distance') value.textContent = Number.isFinite(row.first_mile_distance) ? `${formatNumber(row.first_mile_distance, 2, 2)} mi` : '—';
    if (key === 'grade') value.textContent = difficultyLevel(row.route_difficulty) || '—';
    if (key === 'manual') value.append(difficulty(row.route_difficulty_manual));
    if (key === 'price') {
      if (row.quoted_zip_count > 0) {
        const button = element('button', formatPriceRange(row.current_first_0_1lb_price_min, row.current_first_0_1lb_price_max), 'price-link');
        button.type = 'button'; button.addEventListener('click', () => openPriceDetail(row, button)); value.append(button);
      } else value.textContent = '—';
      if (options.date) value.append(element('small', t.currentQuote, 'detail-note'));
    }
    item.append(element('dt', label), value); cards.append(item);
  }
  return { cards, trends };
}
export const ZIP_DETAIL_STALE_DAYS = 30;
const pacificDate = value => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};
export function zipDetailAgeDays(fetchedAt, today) {
  const day = pacificDate(fetchedAt);
  if (!day || typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const current = new Date(`${today}T00:00:00Z`);
  if (!Number.isFinite(current.getTime()) || current.toISOString().slice(0, 10) !== today) return null;
  return (current.getTime() - Date.parse(`${day}T00:00:00Z`)) / 86400000;
}
function updatedFooter(fetchedAt, data) {
  const footer = element('footer', undefined, 'pl-updated');
  for (const [label, time] of [[t.profileUpdated, fetchedAt], [t.detailUpdated, data?.fetched_at]]) {
    const node = element('span', `${label}：${formatUpdated(time)}`);
    if (formatUpdated(time) !== '—') node.title = time;
    if (label === t.detailUpdated && zipDetailAgeDays(time, pacificToday()) > ZIP_DETAIL_STALE_DAYS) {
      const badge = element('span', '数据较旧', 'pc-stale-badge');
      badge.title = `熟手 PPH / ZIP 难度来自 ${formatViewDate(pacificDate(time))}，已超过 ${ZIP_DETAIL_STALE_DAYS} 天`;
      node.append(badge);
    }
    footer.append(node);
  }
  return footer;
}
function renderDetail(content, data, highlightZip, heading, row, options) {
  let target;
  const scroll = element('div', undefined, 'detail-table-scroll');
  scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', t.zipTable);
  const table = element('table'), head = element('thead'), header = element('tr'), body = element('tbody');
  table.append(element('caption', t.zipCaption, 'sr-only'));
  for (const [label, , kind] of columns) {
    const th = element('th', label, kind === 'number' || kind === 'pickup' || kind === 'share' ? 'numeric' : undefined);
    th.setAttribute('scope', 'col'); header.append(th);
  }
  head.append(header);
  const maximum = Math.max(0, ...data.zips.map(zip => Number.isFinite(zipVolume(zip)) ? zipVolume(zip) : 0));
  const total = data.zips.reduce((sum, zip) => sum + (Number.isFinite(zipVolume(zip)) ? zipVolume(zip) : 0), 0);
  const sortedZips = [...data.zips].sort((a, b) => {
    const av = zipVolume(a), bv = zipVolume(b);
    if (Number.isFinite(av) !== Number.isFinite(bv)) return Number.isFinite(av) ? -1 : 1;
    if (Number.isFinite(av) && av !== bv) return bv - av;
    const aValid = typeof a.postal_code === 'string' && a.postal_code !== '';
    const bValid = typeof b.postal_code === 'string' && b.postal_code !== '';
    if (!aValid || !bValid) return Number(bValid) - Number(aValid);
    return a.postal_code < b.postal_code ? -1 : a.postal_code > b.postal_code ? 1 : 0;
  });
  for (const zip of sortedZips) {
    const tr = element('tr');
    if (highlightZip !== undefined && zip.postal_code === highlightZip) {
      tr.className = 'zip-target'; target ??= tr;
    }
    for (const [, field, kind] of columns) {
      const td = element('td');
      if (kind === 'difficulty') {
        const level = difficultyLevel(zip[field]);
        const badge = element('span', level || '—', gradeClass(level));
        if (level) { badge.setAttribute('aria-label', `难度 ${level}`); badge.title = String(zip[field]); }
        td.append(badge);
        if (/^\d{5}$/.test(zip.postal_code)) {
          const link = element('a', undefined, 'zip-map-link');
          link.setAttribute('href', pageLink('/map', { district: options.district, station: row.station, date: options.date, zip: zip.postal_code }));
          link.setAttribute('aria-label', `在地图中查看 ZIP ${zip.postal_code}`);
          const svg = document.createElementNS('http:' + '//www.w3.org/2000/svg', 'svg');
          svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
          const path = document.createElementNS('http:' + '//www.w3.org/2000/svg', 'path');
          path.setAttribute('d', 'M9 18l-6 3V6l6-3m0 15 6 3m-6-3V3m6 18 6-3V3l-6 3m0 15V6M9 3l6 3');
          svg.append(path); link.append(svg); td.append(link);
        }
      } else if (kind === 'share') {
        td.className = 'numeric'; td.textContent = zipShare(zipVolume(zip), total);
      } else {
        const number = kind === 'pickup' ? zipVolume(zip) : zip[field];
        td.textContent = kind === 'pickup' ? formatNumber(number, 0, 0) : kind === 'number' ? formatNumber(zip[field], 2, 2) : formatValue(zip[field]);
        if (kind === 'number' || kind === 'pickup') td.className = 'numeric';
        if (kind === 'pickup' && Number.isFinite(number)) {
          const track = element('span', undefined, 'pl-zip-bar-track'), bar = element('span', undefined, 'pl-zip-bar');
          bar.style.width = `${maximum > 0 ? number / maximum * 100 : 0}%`;
          track.setAttribute('aria-hidden', 'true'); track.append(bar);
          const value = element('span', td.textContent); decorateVolume(value, number, zip.zip_volume_source, zip.zip_volume_report_date, true);
          td.replaceChildren(value, track);
        }
      }
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(head, body); scroll.append(table);
  const reportDate = data.total_volume_report_date || data.zips.find(zip => zip.zip_volume_report_date)?.zip_volume_report_date;
  heading.replaceChildren(element('h3', t.zipTable), element('span', reportDate ? `日报 ${reportDate}` : 'DMS 领件量', 'pc-source'));
  content.replaceChildren(scroll);
  target?.scrollIntoView({ block: 'center' });
  return { highlightFound: Boolean(target) };
}

// Invalidate both overview and history requests before clearing the persistent panel.
export function clearRouteDetail(message = t.empty) {
  hideChartTips();
  sequence++;
  const panel = document.getElementById('route-detail');
  const view = historyViews.get(panel);
  if (view) {
    view.buttons.forEach(button => { button.onclick = null; button.onkeydown = null; });
    view.history.hidden = true;
    view.buttons[0].parentNode?.setAttribute('hidden', '');
  }
  document.getElementById('detail-title').textContent = '线路详情';
  document.getElementById('detail-summary').replaceChildren();
  document.getElementById('detail-summary').textContent = '';
  const content = document.getElementById('detail-content');
  content.hidden = false;
  content.setAttribute('aria-busy', 'false');
  content.replaceChildren(element('p', message, 'detail-status'));
}

export async function openRouteDetail(row, source = document.activeElement, fetchedAt, options = {}) {
  hideChartTips();
  const panel = document.getElementById('route-detail');
  const content = document.getElementById('detail-content');
  const current = ++sequence;
  renderHeading(row, undefined, options);
  const { cards, trends } = metricCards(row, options);
  const trendSection = element('section', undefined, 'pl-overview-trend');
  const trendBody = element('div');
  trendBody.replaceChildren(element('p', t.loading, 'detail-status'));
  const trendHeading = element('div', undefined, 'pc-trend-heading');
  const footer = updatedFooter(fetchedAt);
  trendHeading.append(element('h3', t.recentTrend));
  trendSection.append(trendHeading, trendBody, footer);
  const zipSection = element('section', undefined, 'pl-zips'), zipBody = element('div');
  const zipHeading = element('div', undefined, 'pc-zip-heading'); zipHeading.append(element('h3', t.zipTable)); zipSection.append(zipHeading, zipBody);
  const grid = element('div', undefined, 'pl-overview-grid'); grid.append(zipSection, trendSection);
  content.replaceChildren(cards, grid);
  setupHistory(panel, content, row, current, options, trendBody, trends, trendHeading);
  const showStatus = (...nodes) => zipBody.replaceChildren(...nodes);
  showStatus(element('p', t.loading, 'detail-status'));
  content.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(apiUrl('/api/route-details', { route_id: row.route_id }, options.date), { cache: 'no-store' });
    const data = await response.json();
    if (current !== sequence || options.isCurrent?.() === false) return;
    if (response.status === 200 && Array.isArray(data?.zips)) {
      renderHeading(row, data, options);
      footer.replaceChildren(...Array.from(updatedFooter(fetchedAt, data).children));
      const result = renderDetail(zipBody, data, options.highlightZip, zipHeading, row, options);
      return result;
    }
    else if (response.status === 404 && data?.error === 'route_detail_not_found') {
      if (options.date) showStatus(element('p', '该日没有这条线路的详情', 'detail-status'));
      else {
        showStatus(element('p', t.noDetail, 'detail-status'), element('p', t.scrapeHint, 'detail-note'));
        appendTechnical(zipBody, t.scrapeHintTechnical(row.station));
      }
    } else {
      const code = codes.has(data?.error) ? data.error : 'internal_error';
      showStatus(element('p', t.detailError(code), 'detail-status'));
      appendTechnical(zipBody, code);
    }
  } catch {
    if (current === sequence && options.isCurrent?.() !== false) {
      showStatus(element('p', t.detailNetworkError, 'detail-status'));
      appendTechnical(zipBody, 'server_unreachable');
    }
  } finally {
    if (current === sequence) content.setAttribute('aria-busy', 'false');
  }
}

export function summarizeMetric(points, key) {
  const known = points.filter(point => typeof point[key] === 'number' && Number.isFinite(point[key]))
    .slice().sort((a, b) => a.day.localeCompare(b.day));
  if (!known.length) return { current: null, current_day: null, avg: null, max: null, min: null, trend: null };
  const values = known.map(point => point[key]), current = values.at(-1);
  const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  const pct = avg === 0 ? null : (current - avg) / avg;
  const trend = values.length < 3 ? 'insufficient' : avg === 0 ? (current === 0 ? 'flat' : 'insufficient')
    : Math.abs(pct) <= .05 + Number.EPSILON ? 'flat' : { direction: pct > 0 ? 'up' : 'down', pct };
  return { current, current_day: known.at(-1).day, avg, max: Math.max(...values), min: Math.min(...values), trend };
}
const shortDay = day => day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : '—';
const dayNumber = day => Date.parse(`${day}T00:00:00Z`) / 86400000;
export function yDomain(values) {
  const valid = values.filter(Number.isFinite);
  if (valid.length < 2) return null;
  let min = Math.min(...valid), max = Math.max(...valid);
  if (min === 0 && max === 0) return { min: 0, max: 1, ticks: [0, 0.5, 1] };
  const minimumSpan = 0.1 * Math.max(Math.abs(min), Math.abs(max));
  if (max - min < minimumSpan) {
    const center = (min + max) / 2;
    min = center - minimumSpan / 2;
    max = center + minimumSpan / 2;
  }
  const rawStep = (max - min) / 2;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 5, 10].find(value => value * magnitude >= rawStep) * magnitude;
  let lower = Math.floor(min / step) * step;
  if (valid.every(value => value >= 0)) lower = Math.max(0, lower);
  let upper = lower + 2 * step;
  if (upper < max - step * 1e-10) upper = Math.ceil(max / step) * step;
  // Keep both grid intervals equal and on a 1/2/5 step.
  while (upper - lower > 2 * step + step * 1e-10) {
    return niceDomain(min, max, valid.every(value => value >= 0), step);
  }
  return { min: lower, max: upper, ticks: [lower, lower + (upper - lower) / 2, upper] };
}
function niceDomain(min, max, nonnegative, step) {
  let lower = Math.floor(min / step) * step;
  if (nonnegative) lower = Math.max(0, lower);
  if (lower + 2 * step < max - step * 1e-10) {
    const magnitude = 10 ** Math.floor(Math.log10(step));
    const next = [2, 5, 10].find(value => value * magnitude > step + step * 1e-10) * magnitude;
    return niceDomain(min, max, nonnegative, next);
  }
  return { min: lower, max: lower + 2 * step, ticks: [lower, lower + step, lower + 2 * step] };
}
export function overviewYDomain(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  let min = Math.min(...valid), max = Math.max(...valid);
  if (min === 0 && max === 0) return { min: 0, max: 5, ticks: [0, 1, 2, 3, 4, 5] };
  const minimumSpan = 0.03 * Math.max(Math.abs(min), Math.abs(max));
  if (max - min < minimumSpan) {
    const center = min / 2 + max / 2;
    min = center - minimumSpan / 2;
    max = center + minimumSpan / 2;
  }
  const nonnegative = valid.every(value => value >= 0);
  const magnitude = 10 ** Math.floor(Math.log10((max - min) / 5));
  let best;
  for (const factor of [1, 2, 2.5, 5, 10, 20, 25, 50, 100]) {
    const step = factor * magnitude;
    let lower = Math.floor(min / step + 1e-10) * step;
    if (nonnegative) lower = Math.max(0, lower);
    for (let intervals = 3; intervals <= 5; intervals++) {
      const upper = lower + intervals * step;
      if (upper < max - step * 1e-10) continue;
      if (!best || intervals * step < best.span - step * 1e-10) {
        const ticks = Array.from({ length: intervals + 1 }, (_, i) => Number((lower + i * step).toPrecision(14)));
        best = { min: ticks[0], max: ticks.at(-1), ticks, span: intervals * step };
      }
    }
  }
  const { span, ...domain } = best;
  return domain;
}
// PC-G display rule: sparse overview charts omit the area fill.
const OVERVIEW_FILL_MIN_DAYS = 15;
export function overviewWindow(points, key, end) {
  const last = dayNumber(end), start = last - 29;
  const byDay = new Map(points.map(point => [dayNumber(point.day), point[key]]));
  const valid = [...byDay].filter(([day, value]) => day >= start && day <= last && Number.isFinite(value)).map(([day]) => day);
  const first = valid.length && valid.length < OVERVIEW_FILL_MIN_DAYS ? Math.min(...valid, last - 6) : start;
  return { start: first, days: last - first + 1, count: valid.length };
}
function sparkline(points, key, days, end, changes, label, { width = 300, height = 88, overview = false } = {}) {
  const container = element('div', undefined, 'pl-chart-container');
  const tooltip = element('div', '', 'pl-chart-tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('aria-live', 'polite');
  tooltip.setAttribute('aria-atomic', 'true');
  const svg = document.createElementNS('http:' + '//www.w3.org/2000/svg', 'svg');
  svg.setAttribute('tabindex', '0');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('role', 'img');
  if (overview) svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-label', `${label}，最近 ${days} 天；缺失日期以虚线连接`);
  svg.setAttribute('class', 'rh-chart');
  const start = dayNumber(end) - days + 1, known = points.filter(p => dayNumber(p.day) >= start && dayNumber(p.day) < start + days && Number.isFinite(p[key]));
  const values = known.map(p => p[key]), domain = overview ? overviewYDomain(values) : yDomain(values);
  const { min, max } = domain ?? { min: 0, max: 0 };
  const leftPad = width * 8 / 300, span = width * 284 / 300;
  const x = day => leftPad + (dayNumber(day) - start) / (days - 1) * span;
  const y = value => max === min ? height / 2 : height * 76 / 88 - (value - min) / (max - min) * height * 64 / 88;
  const shape = (tag, attributes) => {
    const node = document.createElementNS('http:' + '//www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    svg.append(node);
    return node;
  };
  const yLabels = [];
  if (domain) {
    const labels = overview ? [...domain.ticks].reverse() : [domain.max, domain.min];
    const fractions = labels.map((_, index) => (12 + 64 * index / (labels.length - 1)) / 88);
    labels.forEach((value, index) => {
      const tick = element('span', formatNumber(value, chartMetrics[key].digits, chartMetrics[key].digits), 'pl-chart-y-label');
      tick.setAttribute('aria-hidden', 'true');
      tick.style.top = `${fractions[index] * 100}%`;
      yLabels.push(tick);
    });
    container.setAttribute('data-y-labels', '');
  }
  if (overview && domain) for (let i = 0; i < domain.ticks.length; i++) {
    const fraction = (12 + 64 * i / (domain.ticks.length - 1)) / 88;
    shape('line', { x1: leftPad, x2: width - leftPad, y1: height * fraction, y2: height * fraction, stroke: '#1F2A3A', 'vector-effect': 'non-scaling-stroke' });
  }
  for (const day of new Set(changes.map(change => change.day))) {
    if (dayNumber(day) >= start && dayNumber(day) <= dayNumber(end))
      shape('line', { x1: x(day), x2: x(day), y1: height * 6 / 88, y2: height * 82 / 88, class: 'rh-change-marker' });
  }
  const byDay = new Map(points.map(p => [dayNumber(p.day), p[key]]));
  let segment = [], previous;
  const circles = new Map();
  const flush = () => {
    if (segment.length > 1) {
      if (overview && validDayCount >= OVERVIEW_FILL_MIN_DAYS) shape('polygon', { points: `${segment[0].split(',')[0]},${height * 76 / 88} ${segment.join(' ')} ${segment.at(-1).split(',')[0]},${height * 76 / 88}`, fill: 'currentColor', opacity: .08 });
      shape('polyline', { points: segment.join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': 2, ...(overview ? { 'vector-effect': 'non-scaling-stroke' } : {}) });
    }
    segment = [];
  };
  const validDayCount = [...byDay].filter(([day, value]) => day >= start && day < start + days && Number.isFinite(value)).length;
  for (let day = start; day < start + days; day++) {
    const value = byDay.get(day), px = leftPad + (day - start) / (days - 1) * span;
    if (!Number.isFinite(value)) { flush(); continue; }
    if (previous && day > previous.day + 1) shape('line', { x1: previous.x, y1: previous.y, x2: px, y2: y(value), stroke: 'currentColor', 'stroke-opacity': .4, 'stroke-dasharray': '4 4', 'stroke-width': 2, 'pointer-events': 'none', ...(overview ? { 'vector-effect': 'non-scaling-stroke' } : {}) });
    segment.push(`${px},${y(value)}`);
    circles.set(day, shape('circle', { cx: px, cy: y(value), r: 3, fill: 'currentColor' }));
    previous = { day, x: px, y: y(value) };
  }
  flush();
  const guide = shape('line', { y1: height * 6 / 88, y2: height * 82 / 88, class: 'pl-chart-guide', visibility: 'hidden' });
  // Reuse the plotted circles: missing-day segments and their coordinates stay intact.
  const validDays = [...byDay.keys()].filter(day => day >= start && day < start + days && Number.isFinite(byDay.get(day))).sort((a, b) => a - b);
  let selected = null, highlighted;
  const hide = () => {
    tooltip.hidden = true; tooltip.textContent = '';
    guide.setAttribute('visibility', 'hidden'); highlighted?.setAttribute('r', '3');
    highlighted = undefined; selected = null;
    document.removeEventListener('pointerdown', outside, true);
    visibleCharts.delete(hide);
  };
  const outside = event => { if (!container.contains(event.target)) hide(); };
  const geometry = () => {
    const rect = svg.getBoundingClientRect(), scale = Math.min(rect.width / width, rect.height / height);
    return overview ? { rect, scaleX: rect.width / width, scaleY: rect.height / height, left: 0, top: 0 }
      : { rect, scaleX: scale, scaleY: scale, left: (rect.width - width * scale) / 2, top: (rect.height - height * scale) / 2 };
  };
  const show = day => {
    if (!Number.isFinite(byDay.get(day))) { hide(); return; }
    const date = new Date(day * 86400000).toISOString().slice(0, 10), px = x(date);
    highlighted?.setAttribute('r', '3');
    highlighted = circles.get(day); highlighted?.setAttribute('r', '5');
    selected = day;
    guide.setAttribute('x1', px); guide.setAttribute('x2', px); guide.setAttribute('visibility', 'visible');
    const metric = chartMetrics[key];
    tooltip.replaceChildren(element('div', shortDay(date)), element('div', `${metric.prefix}${formatNumber(byDay.get(day), metric.digits)}${metric.suffix}`));
    const dailyChanges = changes.filter(change => change.day === date);
    if (dailyChanges.length) tooltip.append(element('div', dailyChanges.map(formatHistoryChange).join('；')));
    tooltip.hidden = false;
    const { rect, scaleX, scaleY, left, top } = geometry();
    const bounds = container.getBoundingClientRect();
    const pointX = rect.left - bounds.left + left + px * scaleX, pointY = rect.top - bounds.top + top + y(byDay.get(day)) * scaleY;
    tooltip.style.left = `${Math.max(0, Math.min(pointX + 10, bounds.width - tooltip.offsetWidth))}px`;
    tooltip.style.top = `${Math.max(0, Math.min(pointY + 10, bounds.height - tooltip.offsetHeight))}px`;
    visibleCharts.add(hide);
    document.addEventListener('pointerdown', outside, true);
  };
  const atPointer = event => {
    const { rect, scaleX, left } = geometry();
    if (scaleX <= 0) return;
    const px = (event.clientX - rect.left - left) / scaleX;
    show(start + Math.max(0, Math.min(days - 1, Math.round((px - leftPad) / span * (days - 1)))));
  };
  svg.addEventListener('pointermove', atPointer);
  svg.addEventListener('pointerdown', event => { if (['touch', 'pen'].includes(event.pointerType)) atPointer(event); });
  svg.addEventListener('pointerleave', event => { if (!['touch', 'pen'].includes(event.pointerType)) hide(); });
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', event => {
    if (event.key === 'Escape') { hide(); return; }
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !validDays.length) return;
    event.preventDefault();
    const index = selected === null ? (event.key === 'ArrowRight' ? 0 : validDays.length - 1)
      : Math.max(0, Math.min(validDays.length - 1, validDays.indexOf(selected) + (event.key === 'ArrowRight' ? 1 : -1)));
    show(validDays[index]);
  });
  container.append(svg, tooltip, ...yLabels);
  return container;
}
const chartMetrics = {
  pickup_volume: { digits: 0, prefix: '', suffix: ' 件' },
  pph: { digits: 2, prefix: 'PPH ', suffix: '' },
  first_mile_distance: { digits: 2, prefix: '', suffix: ' mi' },
  zip_count: { digits: 0, prefix: '', suffix: ' 个 ZIP' },
};
function formatHistoryChange(change) {
  return change.field === 'zip_set' ? `ZIP +${change.added} / −${change.removed}`
    : `${change.field === 'dsp_name' ? 'DSP' : '难度'} ${formatValue(change.from)} → ${formatValue(change.to)}`;
}
function trendText(trend) {
  return trend === 'flat' ? '持平' : !trend || trend === 'insufficient' ? '数据不足'
    : `${trend.direction === 'up' ? '↑' : '↓'} ${formatNumber(Math.abs(trend.pct) * 100, 0)}%`;
}
export function trendLabel(stats, { days, prefix = '' }) {
  const text = trendText(stats.trend);
  return `${prefix}${text}${text === '数据不足' ? '' : ` · 较 ${days} 天均值`}`;
}
function renderTrend(node, stats, options) {
  const label = trendLabel(stats, options), separator = label.indexOf(' · ');
  if (separator < 0) { node.textContent = label; return; }
  node.replaceChildren(element('span', label.slice(0, separator)), element('wbr'), element('span', label.slice(separator)));
}
function trendTitle(stats, points, key, days, digits) {
  const count = points.filter(point => typeof point[key] === 'number' && Number.isFinite(point[key])).length;
  const prefix = key === 'pickup_volume' ? '来自 DMS 领件量历史。' : '';
  return `${prefix}最新 ${shortDay(stats.current_day)}：${formatNumber(stats.current, digits, digits)}；近 ${days} 天 ${count} 天有数据，均值 ${formatNumber(stats.avg, digits, digits)}；±5% 内算持平`;
}
// PC-K3: a metric is sparse when fewer than half of the selected days have values.
function sparseHistoryDayCount(points, key, days, end) {
  const start = dayNumber(end) - days + 1;
  const count = new Set(points.filter(point => dayNumber(point.day) >= start && dayNumber(point.day) <= dayNumber(end) && Number.isFinite(point[key])).map(point => point.day)).size;
  return count < days / 2 ? count : null;
}
function renderHistory(target, data, days, end) {
  const points = data.points, changes = data.changes ?? [];
  target.replaceChildren(element('p', `最近 ${days} 天中有 ${new Set(points.map(point => point.day)).size} 天数据`, 'detail-note'));
  const start = dayNumber(end) - days + 1;
  if (data.first_seen && dayNumber(data.first_seen) >= start && dayNumber(data.first_seen) <= dayNumber(end))
    target.append(element('p', `已有 ${points.length} 天数据`, 'detail-note'));
  if (data.last_seen && data.latest_day && data.last_seen < data.latest_day)
    target.append(element('p', `最近一次出现：${shortDay(data.last_seen)}`, 'detail-note'));
  if (data.former_names?.length) target.append(element('p', `曾用名：${data.former_names.join('、')}`, 'detail-note'));
  if (!points.length) { target.append(element('p', '暂无历史数据', 'detail-status')); return; }
  const cards = element('div', undefined, 'rh-cards');
  for (const [key, label, digits] of [['pickup_volume', '领件量（DMS）', 0], ['pph', 'PPH', 2], ['first_mile_distance', '首公里距离 (mile)', 2], ['zip_count', 'ZIP 数量', 0]]) {
    const stats = summarizeMetric(points, key), card = element('section', undefined, 'rh-card');
    const heading = element('div', undefined, 'rh-heading'), sparse = sparseHistoryDayCount(points, key, days, end);
    heading.append(element('h3', label));
    if (key === 'pickup_volume') heading.append(infoTip());
    if (sparse !== null) heading.append(element('span', `仅 ${sparse} 天有数据`, 'rh-sparse'));
    card.append(heading, element('p', formatNumber(stats.current, digits), 'rh-current'),
      element('p', `${shortDay(stats.current_day)} 的数据`, 'rh-date'));
    const list = element('dl');
    for (const [name, value, places] of [['平均', stats.avg, 1], ['最高', stats.max, digits], ['最低', stats.min, digits]]) {
      const item = element('div'); item.append(element('dt', name), element('dd', formatNumber(value, places, places))); list.append(item);
    }
    const trend = element('p', undefined, 'rh-trend');
    renderTrend(trend, stats, { days });
    trend.title = trendTitle(stats, points, key, days, digits);
    card.append(list, trend, sparkline(points, key, days, end, changes, label));
    cards.append(card);
  }
  target.append(cards);
  if (changes.length) {
    const section = element('section', undefined, 'rh-changes'), list = element('ul');
    section.append(element('h3', '变化记录'));
    for (const change of changes) list.append(element('li', `${shortDay(change.day)} ${formatHistoryChange(change)}`));
    section.append(list); target.append(section);
  }
}
function setupHistory(panel, overview, row, opening, options, trendBody, trends, trendHeading) {
  let view = historyViews.get(panel);
  if (!view) {
    const tabs = element('div', undefined, 'rh-tabs'), history = element('div');
    tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '线路详情');
    const buttons = ['概况', '历史'].map((label, i) => {
      const button = element('button', label); button.type = 'button'; button.id = `detail-tab-${i}`;
      button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', i ? 'detail-history' : 'detail-content'); tabs.append(button); return button;
    });
    history.id = 'detail-history'; history.setAttribute('aria-live', 'polite');
    for (const [panel, i] of [[overview, 0], [history, 1]]) {
      panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', `detail-tab-${i}`);
    }
    // Keep the existing overview subtree intact, including its scroll and highlight state.
    if (panel.insertBefore) panel.insertBefore(tabs, overview); else panel.append(tabs);
    panel.append(history);
    view = { buttons, history }; historyViews.set(panel, view);
  }
  view.buttons[0].parentNode?.removeAttribute('hidden');
  let days = 7, loaded = false, request = 0;
  const end = pacificToday(), { buttons, history } = view;
  const controls = element('div', undefined, 'rh-period'), body = element('div');
  controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', '历史时间窗口');
  const periods = [7, 30].map(value => {
    const button = element('button', `${value} 天`); button.type = 'button'; controls.append(button);
    button.addEventListener('click', () => { days = value; return load(); }); return button;
  });
  history.replaceChildren(controls, body);
  const valid = token => opening === sequence && token === request && options.isCurrent?.() !== false;
  async function read(value) {
    const response = await fetch(`/api/route-history?route_id=${encodeURIComponent(row.route_id)}&days=${value}`, { cache: 'no-store' });
    const data = await response.json();
    if (response.status !== 200 || (data.available !== false && !Array.isArray(data.points))) throw new Error('internal_error');
    return data;
  }
  // A per-selection promise shares even an in-flight 30-day request. Errors are
  // retained for this selection too, so switching tabs cannot duplicate it.
  const thirtyDays = read(30).then(data => ({ data }), () => ({ failed: true }));
  void thirtyDays.then(({ data, failed }) => {
    if (opening !== sequence || options.isCurrent?.() === false) return;
    if (failed || data.available === false) {
      trendBody.replaceChildren(element('p', failed ? '无法加载线路历史，请稍后重试。' : '当前数据源不支持历史', 'detail-status'));
      if (failed) appendTechnical(trendBody, 'server_unreachable');
      return;
    }
    const controls = element('div', undefined, 'pc-trend-controls');
    controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', '趋势指标');
    const metrics = [['pickup_volume', '领件量（DMS）'], ['pph', t.pph]];
    const buttons = metrics.map(([key, label], index) => {
      const button = element('button', label); button.type = 'button'; controls.append(button);
      button.addEventListener('click', () => selectMetric(index)); return button;
    });
    const info = infoTip();
    trendHeading.replaceChildren(trendHeading.children[0], controls, info);
    function selectMetric(index) {
      hideChartTips();
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      const [key, label] = metrics[index];
      const { start, days, count } = overviewWindow(data.points, key, end);
      const notice = count < OVERVIEW_FILL_MIN_DAYS ? element('span', `近 30 天仅 ${count} 天有数据`, 'pc-trend-sparse') : null;
      trendHeading.replaceChildren(trendHeading.children[0], controls, info, ...(notice ? [notice] : []));
      const chart = sparkline(data.points, key, days, end, data.changes ?? [], label, { width: 800, height: 200, overview: true });
      const ticks = element('div', undefined, 'pc-trend-ticks');
      for (let i = 0; i < 5; i++) ticks.append(element('span', shortDay(new Date((start + Math.round(i * (days - 1) / 4)) * 86400000).toISOString().slice(0, 10))));
      trendBody.replaceChildren(chart, ticks);
    }
    for (const [key] of metrics) {
      const trend = trends.get(key), stats = summarizeMetric(data.points, key);
      renderTrend(trend, stats, { days: 30, prefix: key === 'pickup_volume' ? 'DMS 领件量 ' : '' });
      trend.title = trendTitle(stats, data.points, key, 30, key === 'pickup_volume' ? 0 : 2); trend.hidden = false;
    }
    selectMetric(0);
  });
  async function load() {
    hideChartTips();
    const token = ++request, selected = days;
    periods.forEach((button, i) => button.setAttribute('aria-pressed', String([7, 30][i] === days)));
    body.replaceChildren(element('p', t.loading, 'detail-status')); body.setAttribute('aria-busy', 'true');
    try {
      const result = selected === 30 ? await thirtyDays : { data: await read(selected) };
      if (result.failed) throw new Error('server_unreachable');
      const data = result.data;
      if (!valid(token)) return;
      if (data.available === false) body.replaceChildren(element('p', '当前数据源不支持历史', 'detail-status'));
      else renderHistory(body, data, selected, end);
      loaded = true;
    } catch {
      if (valid(token)) {
        body.replaceChildren(element('p', '无法加载线路历史，请稍后重试。', 'detail-status'));
        appendTechnical(body, 'server_unreachable');
      }
    } finally { if (valid(token)) body.setAttribute('aria-busy', 'false'); }
  }
  function select(index) {
    hideChartTips();
    overview.hidden = index !== 0; history.hidden = index !== 1;
    buttons.forEach((button, i) => { button.setAttribute('aria-selected', String(i === index)); button.tabIndex = i === index ? 0 : -1; });
    if (index === 1 && !loaded) return load();
  }
  buttons.forEach((button, index) => {
    button.onclick = () => select(index);
    button.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault(); const next = 1 - index; buttons[next].focus(); return select(next);
    };
  });
  select(0);
}
