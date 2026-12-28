import { element } from './dom.js';
import { formatNumber, formatValue } from './format.js';
import { tr } from './i18n.js';
import { difficultyLabel } from './difficulty.js';

const visibleCharts = new Set();
export const hideChartTips = () => { for (const hide of visibleCharts) hide(); };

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
export const shortDay = day => day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : '—';
export const dayNumber = day => Date.parse(`${day}T00:00:00Z`) / 86400000;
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
export const OVERVIEW_FILL_MIN_DAYS = 15;
export function overviewWindow(points, key, end) {
  const last = dayNumber(end), start = last - 29;
  const byDay = new Map(points.map(point => [dayNumber(point.day), point[key]]));
  const valid = [...byDay].filter(([day, value]) => day >= start && day <= last && Number.isFinite(value)).map(([day]) => day);
  const first = valid.length && valid.length < OVERVIEW_FILL_MIN_DAYS ? Math.min(...valid, last - 6) : start;
  return { start: first, days: last - first + 1, count: valid.length };
}
export function sparkline(points, key, days, end, changes, label, { width = 300, height = 88, overview = false } = {}) {
  const container = element('div', undefined, 'pl-chart-container');
  const tooltip = element('div', '', 'pl-chart-tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('aria-live', 'polite');
  tooltip.setAttribute('aria-atomic', 'true');
  const svg = document.createElementNS('http:' + '//www.w3.org/2000/svg', 'svg');
  svg.setAttribute('tabindex', '0');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('role', 'img');
  if (overview) svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-label', tr(`${label}，最近 ${days} 天；缺失日期以虚线连接`, `${label}, last ${days} days; missing dates connected by dashed lines`));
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
      const tick = element('span', formatNumber(value, chartMetrics()[key].digits, chartMetrics()[key].digits), 'pl-chart-y-label');
      tick.setAttribute('aria-hidden', 'true');
      tick.style.top = `${fractions[index] * 100}%`;
      yLabels.push(tick);
    });
    container.setAttribute('data-y-labels', '');
  }
  if (overview && domain) for (let i = 0; i < domain.ticks.length; i++) {
    const fraction = (12 + 64 * i / (domain.ticks.length - 1)) / 88;
    shape('line', { x1: leftPad, x2: width - leftPad, y1: height * fraction, y2: height * fraction, class: 'rh-grid-line', 'vector-effect': 'non-scaling-stroke' });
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
    const metric = chartMetrics()[key];
    const suffix = key === 'zip_count' && byDay.get(day) === 1 ? tr(' 个 ZIP', ' ZIP') : metric.suffix;
    tooltip.replaceChildren(element('div', shortDay(date)), element('div', `${metric.prefix}${formatNumber(byDay.get(day), metric.digits)}${suffix}`));
    const dailyChanges = changes.filter(change => change.day === date);
    if (dailyChanges.length) tooltip.append(element('div', dailyChanges.map(formatHistoryChange).join(tr('；', '; '))));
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
const chartMetrics = () => ({
  pickup_volume: { digits: 0, prefix: '', suffix: tr(' 件', ' pcs') },
  pph: { digits: 2, prefix: 'PPH ', suffix: '' },
  first_mile_distance: { digits: 2, prefix: '', suffix: ' mi' },
  zip_count: { digits: 0, prefix: '', suffix: tr(' 个 ZIP', ' ZIPs') },
});
export function formatHistoryChange(change) {
  return change.field === 'zip_set' ? `ZIP +${change.added} / −${change.removed}`
    : `${change.field === 'dsp_name' ? 'DSP' : tr('难度', 'Difficulty')} ${formatValue(change.field === 'dsp_name' ? change.from : difficultyLabel(change.from))} → ${formatValue(change.field === 'dsp_name' ? change.to : difficultyLabel(change.to))}`;
}
function trendText(trend) {
  return trend === 'flat' ? tr('持平', 'No change') : !trend || trend === 'insufficient' ? tr('数据不足', 'Not enough data')
    : `${trend.direction === 'up' ? '↑' : '↓'} ${formatNumber(Math.abs(trend.pct) * 100, 0)}%`;
}
export function trendLabel(stats, { days, prefix = '' }) {
  const text = trendText(stats.trend);
  return `${prefix}${text}${!stats.trend || stats.trend === 'insufficient' ? '' : tr(` · 较 ${days} 天均值`, ` · vs ${days}-day average`)}`;
}
export function renderTrend(node, stats, options) {
  const label = trendLabel(stats, options), separator = label.indexOf(' · ');
  if (separator < 0) { node.textContent = label; return; }
  node.replaceChildren(element('span', label.slice(0, separator + 2)), element('wbr'), element('span', label.slice(separator + 2)));
}
export function trendTitle(stats, points, key, days, digits) {
  const count = points.filter(point => typeof point[key] === 'number' && Number.isFinite(point[key])).length;
  const prefix = key === 'pickup_volume' ? tr('来自 DMS 领件量历史。', 'From DMS pickup volume history. ') : '';
  return prefix + tr(`最新 ${shortDay(stats.current_day)}：${formatNumber(stats.current, digits, digits)}；近 ${days} 天 ${count} 天有数据，均值 ${formatNumber(stats.avg, digits, digits)}；±5% 内算持平`, `Latest ${shortDay(stats.current_day)}: ${formatNumber(stats.current, digits, digits)}; data for ${count} of the last ${days} days, average ${formatNumber(stats.avg, digits, digits)}; within ±5% is no change`);
}
// PC-K3: a metric is sparse when fewer than half of the selected days have values.
export function sparseHistoryDayCount(points, key, days, end) {
  const start = dayNumber(end) - days + 1;
  const count = new Set(points.filter(point => dayNumber(point.day) >= start && dayNumber(point.day) <= dayNumber(end) && Number.isFinite(point[key])).map(point => point.day)).size;
  return count < days / 2 ? count : null;
}
