import { infoTip } from './info-tip.js';
import { apiUrl, formatViewDate, pacificToday, pacificDate, pageLink } from './date-view.js';
import { openPriceDetail } from './price-detail.js';
import { element } from './dom.js';
import { hideChartTips, summarizeMetric, shortDay, dayNumber, OVERVIEW_FILL_MIN_DAYS, overviewWindow, sparkline, formatHistoryChange, renderTrend, trendTitle, sparseHistoryDayCount } from './route-chart.js';
import { difficultyLevel, difficultyLabel, gradeClass } from './difficulty.js';
import { tr, onLanguageChange } from './i18n.js';
import { formatValue, formatNumber, formatUpdated, formatPriceRange, difficultyTone, profileText as t, routeVolume, zipVolume, decorateVolume, appendTechnical } from './format.js';

let sequence = 0;
let repaintOpen = null;
onLanguageChange(() => { if (globalThis.document) repaintOpen?.(); });
const historyViews = new WeakMap();
const codes = new Set(['invalid_route_id', 'route_detail_invalid', 'internal_error', 'not_found', 'method_not_allowed']);
// Titles mirror decorateVolume in format.js:113–114.
const volumeSourceNotes = () => ({
  mixed: [tr('部分 ZIP 用 DMS 补足', 'Some ZIPs filled with DMS'), tr('部分邮编日报中没有，用 DMS 领件量补足', 'Some ZIPs are missing from the daily report and filled with DMS pickup volume')],
  dms: [tr('DMS 领件量', 'Pickup Volume (DMS)'), tr('日报不可用，显示 DMS 领件量', 'Daily report unavailable; showing DMS pickup volume')],
});
const columns = () => [
  ['ZIP', 'postal_code'], [t.pickupDaily, 'zip_volume', 'pickup'],
  [tr('占比', 'Share'), 'zip_volume', 'share'], [t.experiencedPph, 'experienced_pph', 'number'], [t.zipDifficulty, 'postal_code_difficulty', 'difficulty'],
];
const pickupExplanation = () => tr('来自 DMS 线路领件数，和上方“总单量”（ZIP 日报汇总）来源不同，数字可能不一致。', 'Pickup Volume (DMS) comes from the route pickup count in DMS. Total Volume above comes from the daily report by ZIP; the numbers may differ.');
function difficulty(value) {
  if (value === null || value === undefined || value === '') return element('span', '—');
  return element('span', formatValue(difficultyLabel(value)), `difficulty tone-${difficultyTone(value)}`);
}
export function zipShare(value, total) {
  return Number.isFinite(value) && total !== 0 ? `${Math.round(value / total * 100)}%` : '—';
}
function renderHeading(row, data, options) {
  document.getElementById('detail-title').textContent = formatValue(row.route_name);
  const zipCount = data ? data.zip_count : Array.isArray(row.postal_codes) ? row.postal_codes.length : null;
  const summary = document.getElementById('detail-summary');
  summary.replaceChildren();
  summary.textContent = `${formatValue(row.dsp_name)}　Route ID ${formatValue(row.route_id)}　${tr(`${formatNumber(zipCount, 0)} 个 ZIP`, `${formatNumber(zipCount, 0)} ${zipCount === 1 ? 'ZIP' : 'ZIPs'}`)}${options.date ? tr(`　${formatViewDate(options.date)} 的数据`, `　Data for ${formatViewDate(options.date)}`) : ''}`;
  const link = element('a', tr('在地图中查看', 'View on Map'), 'detail-map-link');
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
    const note = key === 'pickup_volume' && Number.isFinite(number) && volumeSourceNotes()[row.total_volume_source];
    if (note) { const source = element('small', note[0], 'pc-volume-source'); source.title = note[1]; item.append(source); }
    cards.append(item);
  }
  for (const [key, label] of [['distance', tr('首公里距离', 'First-Mile Distance')], ['price', t.firstPrice], ['grade', tr('难度级', 'Difficulty')], ['manual', t.manualDifficulty]]) {
    if (key === 'manual' && (row.route_difficulty_manual == null || row.route_difficulty_manual === '')) continue;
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
export function zipDetailAgeDays(fetchedAt, today) {
  const day = pacificDate(fetchedAt);
  if (!day || typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const current = new Date(`${today}T00:00:00Z`);
  if (!Number.isFinite(current.getTime()) || current.toISOString().slice(0, 10) !== today) return null;
  return (current.getTime() - Date.parse(`${day}T00:00:00Z`)) / 86400000;
}
function updatedFooter(fetchedAt, data) {
  const footer = element('footer', undefined, 'pl-updated');
  for (const [label, time, isDetail] of [[t.profileUpdated, fetchedAt, false], [t.detailUpdated, data?.fetched_at, true]]) {
    const node = element('span', `${label}${tr('：', ': ')}${formatUpdated(time)}`);
    if (formatUpdated(time) !== '—') node.title = time;
    if (isDetail && zipDetailAgeDays(time, pacificToday()) > ZIP_DETAIL_STALE_DAYS) {
      const badge = element('span', tr('数据较旧', 'Outdated'), 'pc-stale-badge');
      badge.title = tr(`熟手 PPH / ZIP 难度来自 ${formatViewDate(pacificDate(time))}，已超过 ${ZIP_DETAIL_STALE_DAYS} 天`, `Experienced PPH / ZIP Difficulty is from ${formatViewDate(pacificDate(time))}, over ${ZIP_DETAIL_STALE_DAYS} days ago`);
      node.append(badge);
    }
    footer.append(node);
  }
  return footer;
}
function renderDetail(content, data, highlightZip, heading, row, options, scrollToTarget = true) {
  let target;
  const scroll = element('div', undefined, 'detail-table-scroll');
  scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', t.zipTable);
  const table = element('table'), head = element('thead'), header = element('tr'), body = element('tbody');
  table.append(element('caption', t.zipCaption, 'sr-only'));
  for (const [label, , kind] of columns()) {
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
    const rowNode = element('tr');
    if (highlightZip !== undefined && zip.postal_code === highlightZip) {
      rowNode.className = 'zip-target'; target ??= rowNode;
    }
    for (const [, field, kind] of columns()) {
      const td = element('td');
      if (kind === 'difficulty') {
        const level = difficultyLevel(zip[field]);
        const badge = element('span', level || '—', gradeClass(level));
        if (level) { badge.setAttribute('aria-label', tr(`难度 ${level}`, `Difficulty ${level}`)); badge.title = String(difficultyLabel(zip[field])); }
        td.append(badge);
        if (/^\d{5}$/.test(zip.postal_code)) {
          const link = element('a', undefined, 'zip-map-link');
          link.setAttribute('href', pageLink('/map', { district: options.district, station: row.station, date: options.date, zip: zip.postal_code }));
          link.setAttribute('aria-label', tr(`在地图中查看 ZIP ${zip.postal_code}`, `View ZIP ${zip.postal_code} on Map`));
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
      rowNode.append(td);
    }
    body.append(rowNode);
  }
  table.append(head, body); scroll.append(table);
  const reportDate = data.total_volume_report_date || data.zips.find(zip => zip.zip_volume_report_date)?.zip_volume_report_date;
  heading.replaceChildren(element('h3', t.zipTable), element('span', reportDate ? tr(`日报 ${reportDate}`, `Daily Report ${reportDate}`) : tr('DMS 领件量', 'Pickup Volume (DMS)'), 'pc-source'));
  content.replaceChildren(scroll);
  if (scrollToTarget) target?.scrollIntoView({ block: 'center' });
  return { highlightFound: Boolean(target) };
}

// Invalidate both overview and history requests before clearing the persistent panel.
export function clearRouteDetail(message = t.empty) {
  repaintOpen = null;
  hideChartTips();
  sequence++;
  const panel = document.getElementById('route-detail');
  const view = historyViews.get(panel);
  if (view) {
    view.buttons.forEach(button => { button.onclick = null; button.onkeydown = null; });
    view.history.hidden = true;
    view.history.replaceChildren();
    view.buttons[0].parentNode?.setAttribute('hidden', '');
  }
  document.getElementById('detail-title').textContent = tr('线路详情', 'Route Details');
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
  let { cards, trends } = metricCards(row, options);
  let detailData;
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
  const history = setupHistory(panel, content, row, current, options, trendBody, () => trends, trendHeading);
  const showStatus = (...nodes) => zipBody.replaceChildren(...nodes);
  let paintZip = () => showStatus(element('p', t.loading, 'detail-status'));
  paintZip();
  repaintOpen = () => {
    if (current !== sequence || document.getElementById?.('route-detail') !== panel) return;
    hideChartTips();
    const pane = document.querySelector?.('.profile-detail-pane');
    const table = zipBody.querySelector?.('.detail-table-scroll');
    const paneScroll = pane?.scrollTop, tableTop = table?.scrollTop, tableLeft = table?.scrollLeft;
    renderHeading(row, detailData, options);
    const next = metricCards(row, options);
    cards.replaceWith(next.cards); cards = next.cards; trends = next.trends;
    trendHeading.replaceChildren(element('h3', t.recentTrend));
    zipHeading.replaceChildren(element('h3', t.zipTable));
    footer.replaceChildren(...Array.from(updatedFooter(fetchedAt, detailData).children));
    paintZip(false); history.repaint();
    const newTable = zipBody.querySelector?.('.detail-table-scroll');
    if (pane && paneScroll !== undefined) pane.scrollTop = paneScroll;
    if (newTable && tableTop !== undefined) { newTable.scrollTop = tableTop; newTable.scrollLeft = tableLeft; }
  };
  content.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(apiUrl('/api/route-details', { route_id: row.route_id }, options.date), { cache: 'no-store' });
    const data = await response.json();
    if (current !== sequence || options.isCurrent?.() === false) return;
    if (response.status === 200 && Array.isArray(data?.zips)) {
      detailData = data;
      renderHeading(row, data, options);
      footer.replaceChildren(...Array.from(updatedFooter(fetchedAt, data).children));
      paintZip = (scroll = true) => renderDetail(zipBody, data, options.highlightZip, zipHeading, row, options, scroll);
      return paintZip();
    }
    else if (response.status === 404 && data?.error === 'route_detail_not_found') {
      paintZip = () => { if (options.date) showStatus(element('p', tr('该日没有这条线路的详情', 'No details for this route on that date'), 'detail-status'));
      else {
        showStatus(element('p', t.noDetail, 'detail-status'), element('p', t.scrapeHint, 'detail-note'));
        appendTechnical(zipBody, t.scrapeHintTechnical(row.station));
      } }; paintZip();
    } else {
      const code = codes.has(data?.error) ? data.error : 'internal_error';
      paintZip = () => { showStatus(element('p', t.detailError(code), 'detail-status')); appendTechnical(zipBody, code); }; paintZip();
    }
  } catch {
    if (current === sequence && options.isCurrent?.() !== false) {
      paintZip = () => { showStatus(element('p', t.detailNetworkError, 'detail-status')); appendTechnical(zipBody, 'server_unreachable'); }; paintZip();
    }
  } finally {
    if (current === sequence) content.setAttribute('aria-busy', 'false');
  }
}

function renderHistory(target, data, days, end) {
  const points = data.points, changes = data.changes ?? [];
  const count = new Set(points.map(point => point.day)).size;
  target.replaceChildren(element('p', tr(`最近 ${days} 天中有 ${count} 天数据`, `Data for ${count} of the last ${days} days`), 'detail-note'));
  const start = dayNumber(end) - days + 1;
  if (data.first_seen && dayNumber(data.first_seen) >= start && dayNumber(data.first_seen) <= dayNumber(end))
    target.append(element('p', tr(`已有 ${points.length} 天数据`, `Data available for ${points.length} ${points.length === 1 ? 'day' : 'days'}`), 'detail-note'));
  if (data.last_seen && data.latest_day && data.last_seen < data.latest_day)
    target.append(element('p', tr(`最近一次出现：${shortDay(data.last_seen)}`, `Last seen: ${shortDay(data.last_seen)}`), 'detail-note'));
  if (data.former_names?.length) target.append(element('p', tr(`曾用名：${data.former_names.join('、')}`, `Former names: ${data.former_names.join(', ')}`), 'detail-note'));
  if (!points.length) { target.append(element('p', tr('暂无历史数据', 'No history data'), 'detail-status')); return; }
  const cards = element('div', undefined, 'rh-cards');
  for (const [key, label, digits] of [['pickup_volume', tr('领件量（DMS）', 'Pickup Volume (DMS)'), 0], ['pph', 'PPH', 2], ['first_mile_distance', tr('首公里距离 (mile)', 'First-Mile Distance (mile)'), 2], ['zip_count', tr('ZIP 数量', 'ZIPs'), 0]]) {
    const stats = summarizeMetric(points, key), card = element('section', undefined, 'rh-card');
    const heading = element('div', undefined, 'rh-heading'), sparse = sparseHistoryDayCount(points, key, days, end);
    heading.append(element('h3', label));
    if (key === 'pickup_volume') heading.append(infoTip(pickupExplanation(), tr('说明：领件量（DMS）', 'About Pickup Volume (DMS)')));
    if (sparse !== null) heading.append(element('span', tr(`仅 ${sparse} 天有数据`, `Data for only ${sparse} ${sparse === 1 ? 'day' : 'days'}`), 'rh-sparse'));
    card.append(heading, element('p', formatNumber(stats.current, digits), 'rh-current'),
      element('p', tr(`${shortDay(stats.current_day)} 的数据`, `Data for ${shortDay(stats.current_day)}`), 'rh-date'));
    const list = element('dl');
    for (const [name, value, places] of [[tr('平均', 'Average'), stats.avg, 1], [tr('最高', 'High'), stats.max, digits], [tr('最低', 'Low'), stats.min, digits]]) {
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
    section.append(element('h3', tr('变化记录', 'Change History')));
    for (const change of changes) list.append(element('li', `${shortDay(change.day)} ${formatHistoryChange(change)}`));
    section.append(list); target.append(section);
  }
}
function setupHistory(panel, overview, row, opening, options, trendBody, getTrends, trendHeading) {
  let view = historyViews.get(panel);
  if (!view) {
    const tabs = element('div', undefined, 'rh-tabs'), history = element('div');
    tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', tr('线路详情', 'Route Details'));
    const buttons = [tr('概况', 'Overview'), tr('历史', 'History')].map((label, i) => {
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
  view.buttons[0].parentNode?.setAttribute('aria-label', tr('线路详情', 'Route Details'));
  view.buttons[0].textContent = tr('概况', 'Overview'); view.buttons[1].textContent = tr('历史', 'History');
  let days = 7, loaded = false, request = 0, paintBody = null;
  const end = pacificToday(), { buttons, history } = view;
  const controls = element('div', undefined, 'rh-period'), body = element('div');
  controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', tr('历史时间窗口', 'History time window'));
  const periods = [7, 30].map(value => {
    const button = element('button', tr(`${value} 天`, `${value} days`)); button.type = 'button'; controls.append(button);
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
  let metricIndex = 0;
  let paintTrend = () => trendBody.replaceChildren(element('p', t.loading, 'detail-status'));
  void thirtyDays.then(({ data, failed }) => {
    if (opening !== sequence || options.isCurrent?.() === false) return;
    paintTrend = () => {
    if (failed || data.available === false) {
      trendBody.replaceChildren(element('p', failed ? tr('无法加载线路历史，请稍后重试。', 'Unable to load route history. Please try again later.') : tr('当前数据源不支持历史', 'The current data source does not support history'), 'detail-status'));
      if (failed) appendTechnical(trendBody, 'server_unreachable');
      return;
    }
    const controls = element('div', undefined, 'pc-trend-controls');
    controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', tr('趋势指标', 'Trend metric'));
    const metrics = [['pickup_volume', '领件量（DMS）'], ['pph', t.pph]]
      .map(([key, label]) => [key, key === 'pickup_volume' ? tr(label, 'Pickup Volume (DMS)') : label]);
    const buttons = metrics.map(([key, label], index) => {
      const button = element('button', label); button.type = 'button'; controls.append(button);
      button.addEventListener('click', () => selectMetric(index)); return button;
    });
    const info = infoTip(pickupExplanation(), tr('说明：领件量（DMS）', 'About Pickup Volume (DMS)'));
    trendHeading.replaceChildren(trendHeading.children[0], controls, info);
    function selectMetric(index) {
      metricIndex = index;
      hideChartTips();
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      const [key, label] = metrics[index];
      const { start, days, count } = overviewWindow(data.points, key, end);
      const notice = count < OVERVIEW_FILL_MIN_DAYS ? element('span', tr(`近 30 天仅 ${count} 天有数据`, `Data for only ${count} ${count === 1 ? 'day' : 'days'} in the last 30 days`), 'pc-trend-sparse') : null;
      trendHeading.replaceChildren(trendHeading.children[0], controls, info, ...(notice ? [notice] : []));
      const chart = sparkline(data.points, key, days, end, data.changes ?? [], label, { width: 800, height: 200, overview: true });
      const ticks = element('div', undefined, 'pc-trend-ticks');
      for (let i = 0; i < 5; i++) ticks.append(element('span', shortDay(new Date((start + Math.round(i * (days - 1) / 4)) * 86400000).toISOString().slice(0, 10))));
      trendBody.replaceChildren(chart, ticks);
    }
    for (const [key] of metrics) {
      const trend = getTrends().get(key), stats = summarizeMetric(data.points, key);
      renderTrend(trend, stats, { days: 30, prefix: key === 'pickup_volume' ? tr('DMS 领件量 ', 'Pickup Volume (DMS) ') : '' });
      trend.title = trendTitle(stats, data.points, key, 30, key === 'pickup_volume' ? 0 : 2); trend.hidden = false;
    }
    selectMetric(metricIndex);
    };
    paintTrend();
  });
  async function load() {
    hideChartTips();
    const token = ++request, selected = days;
    periods.forEach((button, i) => button.setAttribute('aria-pressed', String([7, 30][i] === days)));
    paintBody = () => body.replaceChildren(element('p', t.loading, 'detail-status')); paintBody(); body.setAttribute('aria-busy', 'true');
    try {
      const result = selected === 30 ? await thirtyDays : { data: await read(selected) };
      if (result.failed) throw new Error('server_unreachable');
      const data = result.data;
      if (!valid(token)) return;
      paintBody = data.available === false
        ? () => body.replaceChildren(element('p', tr('当前数据源不支持历史', 'The current data source does not support history'), 'detail-status'))
        : () => renderHistory(body, data, selected, end);
      paintBody();
      loaded = true;
    } catch {
      if (valid(token)) {
        paintBody = () => {
          body.replaceChildren(element('p', tr('无法加载线路历史，请稍后重试。', 'Unable to load route history. Please try again later.'), 'detail-status'));
          appendTechnical(body, 'server_unreachable');
        }; paintBody();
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
  return { repaint() {
    buttons[0].parentNode?.setAttribute('aria-label', tr('线路详情', 'Route Details'));
    buttons[0].textContent = tr('概况', 'Overview'); buttons[1].textContent = tr('历史', 'History');
    controls.setAttribute('aria-label', tr('历史时间窗口', 'History time window'));
    periods.forEach((button, i) => { const value = [7, 30][i]; button.textContent = tr(`${value} 天`, `${value} days`); });
    paintBody?.();
    paintTrend();
  } };
}
