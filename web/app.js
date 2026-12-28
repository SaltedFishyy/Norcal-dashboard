import { tr, onLanguageChange } from './i18n.js';
import { readViewDate, withViewDate, withSelection, apiUrl, dateOptions, formatViewDate, syncNavLinks } from './date-view.js';
import { difficultyLevel, gradeClass, difficultyLabel } from './difficulty.js';
import { formatValue, formatNumber, formatUpdated, formatTopUpdated, pageState, profileText, sortRows, dspOptions, routeVolume, decorateVolume, renderVolumeNote, appendTechnical, PRODUCT_NAME } from './format.js';
import { openRouteDetail, clearRouteDetail } from './route-detail.js';
import { summarizeRows, renderStationOverview, updateStationComparison, createOverviewComparison } from './station-overview.js';
import { mergeProfiles, rowKey, profileGroups, stationUpdateTitle } from './profile-all-stations.js';
import { chooseSelection, readSelection, saveSelection, populateDistricts, populateStations, districtLabel } from './station-preference.js';

const pageDocument = document;
document.title = tr(`线路档案 · ${PRODUCT_NAME}`, `Route Profiles · ${PRODUCT_NAME}`);

const updated = document.getElementById('updated');
const snapshot = updated.closest?.('.snapshot');
const total = document.getElementById('total');
const listTitle = document.getElementById('profile-list-title');
const rows = document.getElementById('profile-routes');
const volumeNote = document.getElementById('profile-volume-note');
const message = document.getElementById('message');
const retry = document.getElementById('retry');
const profiles = document.getElementById('profiles');
const stationSelect = document.getElementById('profile-station');
const districtSelect = document.getElementById('profile-district');
const dspSelect = document.getElementById('profile-dsp');
const dateSelect = document.getElementById('profile-date');
const dateField = document.getElementById('profile-date-field');
let viewDate = readViewDate(globalThis.location?.search || '');
let daysSequence = 0;
let snapshotDays = [];
function updateDateView() {
  syncNavLinks(document, viewDate);
  const notice = document.getElementById('profile-date-notice');
  if (notice) notice.hidden = !viewDate;
  const text = document.getElementById('profile-date-text');
  if (text) text.textContent = viewDate ? tr(`正在查看 ${formatViewDate(viewDate)} 的数据`, `Viewing data for ${formatViewDate(viewDate)}`) : '';
  const price = document.getElementById('profile-sort');
  if (price) price.title = tr('首票价格 0–1(lb) / Quotation for the First Parcel 0–1(lb)', 'First Parcel Price 0–1(lb)') + (viewDate ? tr(' · 当前报价', ' · current quote') : '');
}
function setViewDate(date) {
  viewDate = date;
  if (globalThis.location && globalThis.history) history.replaceState(null, '', withViewDate(location.href, date));
  updateDateView();
}
function renderDateOptions() {
  if (!dateSelect) return;
  dateSelect.replaceChildren();
  for (const item of dateOptions(snapshotDays, viewDate)) {
    const option = document.createElement('option'); option.value = item.value; option.textContent = item.label; dateSelect.append(option);
  }
  dateSelect.value = viewDate || '';
}
async function loadDays() {
  if (!dateSelect) return;
  const current = ++daysSequence;
  snapshotDays = [];
  dateSelect.disabled = true; dateField.hidden = true;
  if (!selected.station) return;
  try {
    const response = await fetch(apiUrl('/api/snapshot-days', (allStations ? { district: selected.district } : { station: selected.station })), { cache: 'no-store' });
    const data = await response.json();
    if (current !== daysSequence) return;
    if (response.status !== 200 || data.available === false || !Array.isArray(data.days)) throw Error('unavailable');
    snapshotDays = data.days;
    if (viewDate && renderedData?.empty === true && !renderedData.all) showEmptyDate();
    renderDateOptions();
    dateSelect.disabled = false; dateField.hidden = false;
  } catch {
    if (current === daysSequence && viewDate) setViewDate(null);
  }
}
async function changeDate(date) {
  overviewComparison.reset();
  setViewDate(date); invalidateZip(); localFilter = ''; if (zipInput) zipInput.value = '';
  selectedRoute = null; overviewData = undefined; clearRouteDetail();
  renderDateOptions();
  return load();
}
dateSelect?.addEventListener('change', () => changeDate(dateSelect.value || null));
document.getElementById('profile-date-latest')?.addEventListener('click', () => changeDate(null));
updateDateView();
let dsp = null;
let districts = [], selected = {}, stationsLoaded = false, sequence = 0, allStations = false;
let renderedData, pendingLoad, renderedRows = new Map(), zipSequence = 0;
let lastRender, lastZipFeedback, refreshingLanguage = false;
let selectedRoute = null, localFilter = '', highlightedRoute = null;
let overviewData, overviewDsp, overviewView;
const overviewComparison = createOverviewComparison(async (station, day) => {
  const response = await fetch(apiUrl('/api/route-profiles', { station }, day), { cache: 'no-store' });
  const data = await response.json();
  if (response.status !== 200 || !Array.isArray(data?.rows)) throw Error('unavailable');
  return data;
});
let detailZip = null, detailNeedsRefresh = false, initialLinkPending = true;
const zipForm = document.getElementById('profile-zip-form');
const zipInput = document.getElementById('profile-zip');
const zipResult = document.getElementById('profile-zip-result');
const zipButton = zipForm?.querySelector('button');
let sort = { key: 'name', dir: 'asc' };
const sortSelect = document.getElementById('profile-sort');
sortSelect?.addEventListener('change', () => {
  const [key, dir] = sortSelect.value.split(':');
  sort = key === 'name' ? { key: 'name', dir: 'asc' } : { key, dir };
  if (renderedData) {
    render(() => pageState({ status: 200, data: renderedData }), renderedData);
  }
});
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function syncSelection() {
  for (const [id, { button }] of renderedRows) button.setAttribute('aria-pressed', String(id === selectedRoute));
}
function filterDspRows(data) {
  return data.rows.filter(row => dsp === null || (typeof row.dsp_name === 'string' && row.dsp_name.trim() === dsp));
}
function syncProfileScrollbar() {
  document.querySelector?.('.profile-list-columns')?.style.setProperty?.('--profile-scrollbar', `${rows.offsetWidth - rows.clientWidth}px`);
}
globalThis.addEventListener?.('resize', syncProfileScrollbar);
function selectRoute(id, options = {}) {
  const target = renderedRows.get(String(id));
  if (!target) return;
  const changed = selectedRoute !== String(id);
  selectedRoute = String(id); syncSelection();
  if (globalThis.matchMedia?.('(max-width: 750px)').matches) {
    // Keep automatic selections inside the list without moving the page.
    const listRect = rows.getBoundingClientRect(), rowRect = target.button.getBoundingClientRect();
    if (rowRect.top < listRect.top) rows.scrollTop += rowRect.top - listRect.top;
    else if (rowRect.bottom > listRect.bottom) rows.scrollTop += rowRect.bottom - listRect.bottom;
  } else target.button.scrollIntoView({ block: 'nearest' });
  if (changed || detailNeedsRefresh || options.highlightZip) {
    overviewData = undefined;
    detailNeedsRefresh = false; detailZip = options.highlightZip || null;
    const back = document.getElementById('detail-back'); if (back) back.hidden = false;
    return openRouteDetail(target.row, target.button, renderedData.fetched_at, { date: viewDate, district: selected.district, ...options });
  }
}
zipInput?.addEventListener('input', () => {
  localFilter = zipInput.value.trim().toLowerCase();
  invalidateZip(); clearZipHighlight();
  if (renderedData) render(() => pageState({ status: 200, data: renderedData }), renderedData);
});

function render(makeResult, data) {
  if (typeof makeResult !== 'function') throw new TypeError('render requires a result factory');
  lastRender = () => render(makeResult, data);
  let result = makeResult();
  if (volumeNote) { volumeNote.hidden = true; volumeNote.replaceChildren(); }
  if (data?.all && result.state === 'empty') result = { state: 'success', message: '' };
  const emptyDate = Boolean(viewDate && data?.empty === true && !data?.all);
  const columns = document.querySelector?.('.profile-list-columns');
  if (columns) columns.hidden = emptyDate;
  const title = document.getElementById('detail-title');
  if (title) title.hidden = emptyDate;
  if (listTitle) listTitle.textContent = data?.all || allStations ? tr('全部站点 线路', 'All Stations Routes') : stationSelect.value ? tr(`${stationSelect.value} 线路`, `${stationSelect.value} Routes`) : tr('线路', 'Routes');
  if (dspSelect) dspSelect.disabled = true;
  message.replaceChildren();
  message.textContent = viewDate && data?.empty === true ? tr('该日无数据', 'No data for this day') : result.message;
  if (!emptyDate) appendTechnical(message, result.technical);
  profiles.setAttribute('aria-busy', String(result.state === 'loading'));
  retry.hidden = result.state !== 'error' && !(result.state === 'empty' && !viewDate);
  rows.replaceChildren();
  renderedData = undefined; renderedRows = new Map();
  updated.textContent = result.state === 'loading' ? tr('加载中…', 'Loading…') : '—';
  if (snapshot) { snapshot.title = tr(`更新于 ${updated.textContent}`, `Updated ${updated.textContent}`); snapshot.setAttribute?.('aria-label', snapshot.title); }
  updated.removeAttribute('title');
  total.textContent = '—';
  if (result.state !== 'success') {
    selectedRoute = null; highlightedRoute = null; overviewData = undefined;
    const back = document.getElementById('detail-back'); if (back) back.hidden = true;
    clearRouteDetail(viewDate && data?.empty === true ? tr('该日无数据', 'No data for this day') : result.message);
    if (emptyDate) showEmptyDate();
    if (!(result.state === 'empty' && data?.rows) && !(data?.all && data?.rows)) return;
  }
  updated.textContent = formatTopUpdated(data.all ? data.stations.map(station => station.fetched_at) : data.fetched_at);
  if (snapshot) { snapshot.title = tr(`更新于 ${formatUpdated(data.fetched_at)}`, `Updated ${formatUpdated(data.fetched_at)}`); snapshot.setAttribute?.('aria-label', snapshot.title); }
  if (updated.textContent !== '—') {
    if (data.all) updated.title = stationUpdateTitle(data.stations, formatUpdated);
    else updated.title = data.fetched_at;
  }
  const options = dspOptions(data.rows);
  if (!options.includes(dsp)) dsp = null;
  if (dspSelect) {
    dspSelect.replaceChildren();
    for (const name of ['', ...options]) {
      const option = document.createElement('option');
      option.value = name; option.textContent = name || tr('全部 DSP', 'All DSPs');
      dspSelect.append(option);
    }
    dspSelect.value = dsp || ''; dspSelect.disabled = false;
  }
  const dspRows = filterDspRows(data);
  const visibleRows = dspRows.filter(row => !localFilter || String(row.route_name || '').toLowerCase().includes(localFilter)
    || String(row.dsp_name || '').toLowerCase().includes(localFilter)
    || row.postal_codes?.some(zip => String(zip).startsWith(localFilter)));
  total.textContent = (dsp === null && !localFilter ? formatNumber(data.total) : `${formatNumber(visibleRows.length)} / ${formatNumber(data.total)}`) + tr(' 条', data.total === 1 ? ' route' : ' routes');
  renderedData = data;
  if (result.state !== 'success' && !data.all) return;
  const fragment = document.createDocumentFragment();
  const groups = data.all ? profileGroups(data.stations, visibleRows, sortRows, sort, dsp !== null || Boolean(localFilter))
    : [{ rows: sortRows(visibleRows, sort) }];
  for (const group of groups) {
    if (data.all) {
      fragment.append(node('h3', group.code, 'profile-station-group'));
      if (!group.rows.length) {
        const status = node('p', group.status === 'empty' ? tr('该日无数据', 'No data for this day') : tr('加载失败', 'Failed to load'), 'profile-station-status');
        if (group.status === 'error') {
          const button = node('button', tr('重试', 'Retry')); button.type = 'button';
          button.addEventListener('click', () => load()); status.append(button);
        }
        fragment.append(status);
      }
    }
    for (const row of group.rows) {
      const id = rowKey(row, data.all);
      const button = node('button', undefined, 'profile-route'); button.type = 'button';
      button.setAttribute('data-route-id', String(row.route_id));
      const info = node('span', undefined, 'profile-route-info');
      const count = Array.isArray(row.postal_codes) ? row.postal_codes.length : null;
      const owner = tr(`${formatValue(row.dsp_name)}，${formatNumber(count)} 个 ZIP`, `${formatValue(row.dsp_name)}, ${formatNumber(count)} ${count === 1 ? 'ZIP' : 'ZIPs'}`);
      info.append(node('strong', formatValue(row.route_name), 'profile-route-title'), node('small', owner, 'profile-route-owner'));
      const volume = node('span', formatNumber(routeVolume(row), 0, 0), 'profile-route-pickup');
      decorateVolume(volume, routeVolume(row), row.total_volume_source, row.total_volume_report_date);
      const pph = node('span', formatNumber(row.pph, 2, 2), 'profile-route-pph');
      const level = difficultyLevel(row.route_difficulty), badge = node('span', level || '—', gradeClass(level));
      badge.title = difficultyLabel(formatValue(row.route_difficulty));
      badge.setAttribute('aria-label', tr(`难度 ${level || '—'}`, `Difficulty ${level || '—'}`));
      button.append(info, volume, pph, badge);
      if (id === highlightedRoute) button.className += ' zip-target-row';
      renderedRows.set(id, { row, button });
      button.addEventListener('click', () => {
        invalidateZip(); clearZipHighlight();
        const detail = selectRoute(id);
        if (globalThis.matchMedia?.('(max-width: 750px)').matches) {
          document.querySelector('.profile-detail-pane').scrollIntoView({
            block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          });
        }
        return detail;
      });
      fragment.append(button);
    }
  }
  rows.append(fragment);
  syncProfileScrollbar();
  renderVolumeNote(volumeNote, visibleRows, row => row.total_volume_source);
  if (selectedRoute && renderedRows.has(selectedRoute)) {
    if (refreshingLanguage) syncSelection();
    else selectRoute(selectedRoute);
  }
  else {
    selectedRoute = null; syncSelection();
    if (data.rows.length) showOverview(data, dspRows);
    else if (data.all) clearRouteDetail(result.message);
  }
  if (!renderedRows.size && (!data.all || !groups.length)) rows.append(node('p', localFilter && dspRows.length ? profileText.noSearchMatches : profileText.noMatchingRoutes));

}

function showOverview(data, dspRows, focus = false) {
  if (overviewData !== data || overviewDsp !== dsp) {
    clearRouteDetail();
    const district = districts.find(item => item.id === selected.district);
    const title = tr(`${data.all ? district?.name_zh : selected.station} 总览`, `${data.all ? districtLabel(district) : selected.station} Overview`);
    const subtitle = [dsp, viewDate ? tr(`${formatViewDate(viewDate)} 的数据`, `Data for ${formatViewDate(viewDate)}`) : null].filter(Boolean).join(' · ');
    const overview = renderStationOverview({ title, subtitle, summary: summarizeRows(dspRows), fetchedAt: data.fetched_at });
    const heading = document.getElementById('detail-title');
    heading.textContent = overview.title; heading.setAttribute('tabindex', '-1');
    document.getElementById('detail-summary').textContent = overview.subtitle;
    document.getElementById('detail-content').replaceChildren(overview.content);
    overviewData = data; overviewDsp = dsp; overviewView = overview;
  }
  updateStationComparison(overviewView, overviewComparison.comparison(data, dsp));
  const selection = { district: selected.district, station: data.all ? null : selected.station, date: viewDate };
  if (!refreshingLanguage) overviewComparison.load(selection, data, snapshotDays).then(() => {
    if (overviewData === data && !selectedRoute) updateStationComparison(overviewView, overviewComparison.comparison(data, dsp));
  });
  const back = document.getElementById('detail-back'); if (back) back.hidden = true;
  if (focus) document.getElementById('detail-title').focus();
}
document.getElementById('detail-back')?.addEventListener('click', () => {
  selectedRoute = null; syncSelection(); invalidateZip(); clearZipHighlight();
  if (renderedData) showOverview(renderedData, filterDspRows(renderedData), true);
});

function showEmptyDate() {
  const earlier = snapshotDays.filter(item => item.has_data && item.day < viewDate)
    .map(item => item.day).sort().at(-1);
  const content = document.getElementById('detail-content');
  const box = node('div', undefined, 'profile-empty-date');
  box.append(node('p', tr(`${formatViewDate(viewDate)} 没有数据`, `No data for ${formatViewDate(viewDate)}`), 'profile-empty-date-main'));
  box.append(node('p', earlier ? tr(`最近有数据的是 ${formatViewDate(earlier)}`, `The latest day with data is ${formatViewDate(earlier)}`) : tr('这个站点在此之前没有数据', 'This station has no earlier data'), 'profile-empty-date-secondary'));
  if (earlier) {
    const button = node('button', tr(`查看 ${formatViewDate(earlier)}`, `View ${formatViewDate(earlier)}`));
    button.type = 'button'; button.addEventListener('click', () => changeDate(earlier)); box.append(button);
  }
  content.replaceChildren(box);
}

function load() {
  pendingLoad = loadProfiles();
  return pendingLoad;
}
function loadStation(onProfilesStart) {
  const current = ++sequence;
  render(() => pageState({ loading: true }));
  pendingLoad = (async () => {
    await loadDays();
    if (current === sequence) return loadProfiles(onProfilesStart);
  })();
  return pendingLoad;
}
async function loadProfiles(onStart) {
  const current = ++sequence;
  onStart?.(current);
  render(() => pageState({ loading: true }));
  if (!selected.station) { render(() => ({ state: 'empty', message: tr('暂无数据：该片区没有站点快照。', 'No data: this district has no station snapshots.') })); return; }
  try {
    let status, data;
    if (allStations) {
      const stations = districts.find(item => item.id === selected.district).stations.filter(item => item.has_snapshot);
      const results = await Promise.all(stations.map(async station => {
        try {
          const response = await fetch(apiUrl('/api/route-profiles', { station: station.code }, viewDate), { cache: 'no-store' });
          const payload = await response.json();
          if (response.status !== 200 || !Array.isArray(payload?.rows)) throw Error('unavailable');
          return { code: station.code, data: payload };
        } catch { return { code: station.code }; }
      }));
      data = mergeProfiles(results);
      status = data.stations.every(station => station.status === 'error') ? 500 : 200;
    } else {
      const response = await fetch(apiUrl('/api/route-profiles', { station: selected.station }, viewDate), { cache: 'no-store' });
      data = await response.json(); status = response.status;
    }
    if (current === sequence) {
      render(() => pageState({ status, data }), data);
      return renderedData;
    }
  } catch {
    if (current === sequence) render(() => pageState({ failed: true }));
  }
}

async function start() {
  const current = ++sequence;
  const firstStart = initialLinkPending;
  initialLinkPending = false;
  const params = new URLSearchParams(globalThis.location?.search || '');
  render(() => pageState({ loading: true })); stationSelect.disabled = true; districtSelect.disabled = true;
  try {
    const response = await fetch('/api/districts', { cache: 'no-store' });
    const data = await response.json();
    if (current !== sequence) return;
    if (response.status !== 200) { render(() => pageState({ status: response.status, data })); return; }
    districts = data.districts;
    selected = chooseSelection({ districts, urlDistrict: params.get('district'), urlStation: params.get('station'), saved: readSelection(undefined, districts) });
    populateDistricts(document, districtSelect, districts); districtSelect.value = selected.district;
    populateProfileStations();
    stationsLoaded = true;
    const routeParam = params.get('route'), zipParam = params.get('zip');
    const route = /^[1-9]\d*$/.test(routeParam || '') && Number.isSafeInteger(Number(routeParam)) ? routeParam : null;
    const zip = /^\d{5}$/.test(zipParam || '') ? zipParam : null;
    let loadSequence;
    const loadZipSequence = zipSequence;
    const loadedData = await loadStation(current => { loadSequence = current; });
    // Only apply the link if no newer station load or ZIP search superseded it.
    if (!firstStart || !loadedData || sequence !== loadSequence || zipSequence !== loadZipSequence || (viewDate && loadedData.empty === true)) return;
    if (zip) {
      zipInput.value = zip;
      await searchZip();
    } else if (route) {
      if (renderedRows.has(route)) await selectRoute(route);
      else zipFeedback(() => viewDate ? tr('该日数据中找不到该线路', 'Route not found in the data for this day') : tr('当前快照中找不到该线路', 'Route not found in the current snapshot'));
    }
  } catch { if (current === sequence) render(() => pageState({ failed: true })); }
  finally {
    if (firstStart && globalThis.location && globalThis.history && (params.has('route') || params.has('zip'))) {
      const url = new URL(location.href);
      url.searchParams.delete('route'); url.searchParams.delete('zip');
      history.replaceState(null, '', url.href);
    }
  }
}
function populateProfileStations() {
  const district = districts.find(item => item.id === selected.district);
  populateStations(document, stationSelect, district, Boolean(district?.stations.some(station => station.has_snapshot)));
  stationSelect.value = allStations ? '' : selected.station || '';
}
async function switchTo({ district, station }) {
  overviewComparison.reset();
  const previousRow = allStations && station ? renderedRows.get(selectedRoute)?.row : null;
  localFilter = ''; if (zipInput) zipInput.value = '';
  allStations = station === '';
  selected = allStations ? selected : station === undefined
    ? chooseSelection({ districts, urlDistrict: district, saved: selected })
    : { district, station };
  districtSelect.value = selected.district;
  populateProfileStations();
  saveSelection(undefined, selected);
  if (globalThis.location && globalThis.history) history.replaceState(null, '', withSelection(location.href, { district: selected.district, station: allStations ? null : selected.station }));
  selectedRoute = null; overviewData = undefined; clearRouteDetail();
  const loaded = await loadStation();
  if (loaded && previousRow?.station === station && selected.district === district && selected.station === station && !allStations) {
    await selectRoute(String(previousRow.route_id));
  }
  return loaded;
}
function invalidateZip() {
  zipSequence++;
  if (detailZip) { detailNeedsRefresh = true; detailZip = null; }
  if (zipButton) zipButton.disabled = false;
  lastZipFeedback = undefined;
  if (zipResult) { zipResult.replaceChildren(); zipResult.className = ''; }
}
stationSelect.addEventListener('change', () => {
  invalidateZip();
  return switchTo({ district: selected.district, station: stationSelect.value });
});
districtSelect.addEventListener('change', () => {
  invalidateZip();
  return switchTo({ district: districtSelect.value });
});

dspSelect?.addEventListener('change', () => {
  dsp = dspSelect.value || null;
  invalidateZip();
  clearZipHighlight();
  if (renderedData) render(() => pageState({ status: 200, data: renderedData }), renderedData);
});

function zipFeedback(makeText, error = false) {
  lastZipFeedback = () => zipFeedback(makeText, error);
  zipResult.textContent = makeText();
  zipResult.className = error ? 'zip-error' : '';
}
function clearZipHighlight() {
  highlightedRoute = null;
  for (const { button } of renderedRows.values()) button.className = 'profile-route';
}
async function locateZip(owner, data, zip, current) {
  if (current !== zipSequence) return;
  const district = districts.find(item => item.stations.some(item => item.code === owner.station));
  if (!district) { zipFeedback(() => tr(`该 ZIP 属于 ${owner.station}，但当前片区配置中没有这个站点`, `This ZIP belongs to ${owner.station}, but that station is not in the current district configuration`)); return; }
  if (selected.district !== district.id || (!allStations && selected.station !== owner.station)) {
    await switchTo({ district: district.id, station: owner.station });
  } else await pendingLoad;
  if (current !== zipSequence) return;
  const row = renderedData?.rows.find(row => String(row.route_id) === String(owner.route_id) && (!allStations || row.station === owner.station));
  if (!row) { zipFeedback(() => viewDate ? tr('该日数据中找不到该线路', 'Route not found in the data for this day') : tr('当前快照中找不到该线路', 'Route not found in the current snapshot')); return; }
  localFilter = ''; zipInput.value = '';
  render(() => pageState({ status: 200, data: renderedData }), renderedData);
  const makeParts = () => {
  const parts = [`ZIP ${zip}`];
  for (const [label, value] of [[tr('站点', 'Station'), owner.station], [tr('线路', 'Route'), owner.route_name], ['DSP', data.route?.dsp_name || data.dsp_name]]) {
    if (value !== null && value !== undefined && value !== '') parts.push(`${label} ${value}`);
  }
  if (data.status === 'covered_no_boundary') parts.push(tr('有线路归属，但无地图边界', 'assigned to a route, but has no map boundary'));
  return parts;
  };
  if (dsp !== null && (typeof row.dsp_name !== 'string' || row.dsp_name.trim() !== dsp)) {
    const showFeedback = () => {
    zipFeedback(() => tr(`${makeParts().join(' · ')} · 不在当前 DSP 筛选（${dsp}）中`, `${makeParts().join(' · ')} · not in the current DSP filter (${dsp})`));
    const button = document.createElement('button'); button.type = 'button'; button.textContent = tr('显示该线路', 'Show Route');
    button.addEventListener('click', async () => {
      if (current !== zipSequence) return;
      dsp = null; if (dspSelect) dspSelect.value = '';
      render(() => pageState({ status: 200, data: renderedData }), renderedData);
      await highlightZipRoute(rowKey(row, allStations), makeParts, zip, current);
    });
    zipResult.append(button);
    lastZipFeedback = showFeedback;
    };
    showFeedback();
    return;
  }
  await highlightZipRoute(rowKey(row, allStations), makeParts, zip, current);
}
async function highlightZipRoute(routeId, makeParts, zip, current) {
  if (current !== zipSequence) return;
  const target = renderedRows.get(String(routeId));
  if (!target) { zipFeedback(() => viewDate ? tr('该日数据中找不到该线路', 'Route not found in the data for this day') : tr('当前快照中找不到该线路', 'Route not found in the current snapshot')); return; }
  clearZipHighlight();
  highlightedRoute = String(routeId);
  target.button.className = 'profile-route zip-target-row';
  zipFeedback(() => makeParts().join(' · '));
  const detail = await selectRoute(routeId, {
    date: viewDate, highlightZip: zip, isCurrent: () => current === zipSequence,
  });
  if (current === zipSequence && detail?.highlightFound === false) {
    zipFeedback(() => tr(`${makeParts().join(' · ')} · 该线路的 ZIP 明细中没有这个 ZIP`, `${makeParts().join(' · ')} · This ZIP is not in the ZIP details of the route`));
  }
}
async function searchZip() {
  const current = ++zipSequence, zip = zipInput.value.trim();
  clearZipHighlight();
  zipButton.disabled = false;
  if (!/^\d{5}$/.test(zip)) { zipFeedback(() => ''); return; }
  zipButton.disabled = true; zipFeedback(() => tr('查询中…', 'Searching…'));
  try {
    const response = await fetch(apiUrl('/api/route-map/zip', { postal_code: zip }, viewDate), { cache: 'no-store' });
    if (current !== zipSequence) return;
    if (response.status !== 200) throw new Error('zip_query_failed');
    const data = await response.json();
    if (current !== zipSequence) return;
    if (data.status === 'covered' || data.status === 'covered_no_boundary') await locateZip(data, data, zip, current);
    else if (data.status === 'multi_station') {
      const showFeedback = () => {
      zipFeedback(() => tr('请选择站点和线路：', 'Choose a station and route:'));
      for (const owner of data.owners) {
        const button = document.createElement('button'); button.type = 'button';
        button.textContent = [owner.station, owner.route_name].filter(value => value !== null && value !== undefined && value !== '').join(' · ');
        button.addEventListener('click', async () => {
          if (current !== zipSequence) return;
          // Selecting an owner is a new intent; older in-flight locations cannot win.
          const choice = ++zipSequence;
          try { await locateZip(owner, data, zip, choice); }
          catch { if (choice === zipSequence) zipFeedback(() => tr('ZIP 查询失败，请稍后重试', 'ZIP search failed. Please try again later.'), true); }
        });
        zipResult.append(button);
      }
      lastZipFeedback = showFeedback;
      };
      showFeedback();
    } else {
      const notices = () => ({
        uncovered: tr('当前数据中未找到该 ZIP 的线路归属', 'No route assignment found for this ZIP in the current data'),
        no_boundary: tr('当前数据中未找到该 ZIP 的线路归属（该 ZIP 也没有地图边界）', 'No route assignment found for this ZIP in the current data (this ZIP also has no map boundary)'),
        out_of_range: tr('该 ZIP 不在当前数据覆盖的州范围内，未找到线路归属', 'This ZIP is outside the states covered by the current data; no route assignment found'),
      });
      if (!Object.hasOwn(notices(), data.status)) throw new Error('zip_query_failed');
      zipFeedback(() => notices()[data.status]);
    }
  } catch { if (current === zipSequence) zipFeedback(() => tr('ZIP 查询失败，请稍后重试', 'ZIP search failed. Please try again later.'), true); }
  finally { if (current === zipSequence) zipButton.disabled = false; }
}
zipForm?.addEventListener('submit', event => { event.preventDefault(); return searchZip(); });
function refreshLanguage() {
  if (globalThis.document !== pageDocument) return;
  document.title = tr(`线路档案 · ${PRODUCT_NAME}`, `Route Profiles · ${PRODUCT_NAME}`);
  updateDateView();
  if (districts.length) {
    const controls = [districtSelect, stationSelect, dateSelect, dateField].filter(Boolean);
    const states = controls.map(control => ({ value: control.value, disabled: control.disabled, hidden: control.hidden }));
    populateDistricts(document, districtSelect, districts);
    populateProfileStations();
    renderDateOptions();
    controls.forEach((control, i) => Object.assign(control, states[i]));
  }
  const scrollTop = rows.scrollTop;
  refreshingLanguage = true;
  try {
    if (!selectedRoute) overviewData = undefined;
    lastRender?.();
    lastZipFeedback?.();
    rows.scrollTop = scrollTop;
  } finally { refreshingLanguage = false; }
}
onLanguageChange(refreshLanguage);
retry.addEventListener('click', () => stationsLoaded && selected.station ? load() : start());
export const startup = start();
