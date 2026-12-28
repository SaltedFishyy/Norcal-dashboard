import { readViewDate, withViewDate, withSelection, apiUrl, dateOptions, formatViewDate, syncNavLinks } from './date-view.js';
import { dspOptions, appendTechnical } from './format.js';
import { createMapView } from './map-view.js';
import { createFilterIndex } from './map-legend-filter.js';
import { createMapPanel } from './map-panel.js';
import { clearSelection, selectRoute, selectZip, classifyQuery, filteredRoutes, assignAllColors } from './map-state.js';
import { mapText as t, warehouseText, localizeMap } from './map-text.js';
import { chooseSelection, readSelection, saveSelection, readMapScope, saveMapScope, populateDistricts, populateStations, districtLabel } from './station-preference.js';
import { tr, onLanguageChange } from './i18n.js';

export const DISTRICT_CACHE_MS = 5 * 60 * 1000;
// Keep the basemap available even when startup stalls or start() is never called.
export const BASEMAP_START_FALLBACK_MS = 4000;
// Hidden pages may never run rAF, so bound the wait for a polygon paint.
export const BASEMAP_PAINT_YIELD_MS = 100;

const knownErrors = new Set(['district_config_invalid', 'district_not_found', 'invalid_district', 'invalid_station', 'snapshot_invalid', 'internal_error', 'postal_codes_missing',
  'route_zip_conflict', 'boundary_invalid', 'boundary_not_found', 'invalid_postal_code', 'snapshot_not_found', 'station_not_found']);

export function createMapPage({ leaflet = globalThis.L, protomaps = globalThis.protomapsL,
  document: doc = document, fetch: request = fetch, search = location.search, storage, history: navigation = globalThis.history,
  loadWarehouseModules = () => Promise.all([import('./warehouse-layer.js'), import('./warehouse-panel.js')]) } = {}) {
  const element = id => doc.getElementById(`map-${id}`);
  localizeMap(doc);
  const districtSelect = element('district'), stationSelect = element('station'), message = element('message'), retry = element('retry');
  let selection = clearSelection(), sequence = 0, zipSequence = 0, stationsLoaded = false, stationData, colorMode = 'route';
  let districtCache = null, legendFilter = null, legendIndex = null;
  let districts = [], selected = {}, scope = readMapScope(storage), dsp = null;
  const dspSelect = element('dsp');
  const dateSelect = element('date');
  let viewDate = readViewDate(search), days = [], daysSequence = 0;
  let pageUrl = '/map' + search + (globalThis.location?.hash || '');
  dspSelect.disabled = true;
  const focus = () => scope === 'station' ? stationSelect.value || null : null;
  const currentDistrict = () => districts.find(item => item.id === districtSelect.value);
  function updateDateView() {
    syncNavLinks(doc, viewDate);
    if (element('date-notice')) element('date-notice').hidden = !viewDate;
    if (element('date-text')) element('date-text').textContent = viewDate ? tr(`正在查看 ${formatViewDate(viewDate)} 的数据`, `Viewing data for ${formatViewDate(viewDate)}`) : '';
    const available = days.find(item => item.day === viewDate)?.stations_with_data || [];
    const missing = (currentDistrict()?.stations || []).filter(station => !available.includes(station.code));
    if (element('date-missing')) element('date-missing').textContent = viewDate && !focus() && missing.length
      ? tr(` · 当天无数据的站点：${missing.map(station => station.code).join('、')}`, ` · Stations without data on this date: ${missing.map(station => station.code).join(', ')}`) : '';
  }
  function setViewDate(date) {
    viewDate = date;
    pageUrl = withViewDate(pageUrl, date);
    navigation?.replaceState(null, '', pageUrl);
    updateDateView();
  }
  function renderDateOptions() {
    if (!dateSelect) return;
    dateSelect.replaceChildren();
    for (const item of dateOptions(days, viewDate)) {
      const option = doc.createElement('option'); option.value = item.value; option.textContent = item.label; dateSelect.append(option);
    }
    dateSelect.value = viewDate || '';
  }
  async function loadDays() {
    if (!dateSelect) return;
    const current = ++daysSequence;
    days = []; dateSelect.disabled = true; element('date-field').hidden = true;
    try {
      const response = await request(apiUrl('/api/snapshot-days', { district: districtSelect.value }), { cache: 'no-store' });
      const data = await response.json();
      if (current !== daysSequence) return;
      if (response.status !== 200 || data.available === false || !Array.isArray(data.days)) throw Error('unavailable');
      days = data.days;
      renderDateOptions();
      dateSelect.disabled = false; element('date-field').hidden = false;
      updateDateView();
    } catch {
      if (current === daysSequence && viewDate) setViewDate(null);
    }
  }
  async function changeDate(date) {
    districtCache = null;
    setViewDate(date);
    renderDateOptions();
    return loadStation();
  }
  dateSelect?.addEventListener('change', () => changeDate(dateSelect.value || null));
  element('date-latest')?.addEventListener('click', () => changeDate(null));
  updateDateView();
  let previousView = null;
  const updateSelection = next => {
    if (!selection.route && !selection.zip && (next.route || next.zip))
      previousView = { center: view.map.getCenter(), zoom: view.map.getZoom() };
    selection = next; view.applySelection(selection); panel.applySelection(selection);
  };
  const deselect = (restore = false) => {
    zipSequence++; searchStatus('success'); updateSelection(clearSelection(focus()));
    if (restore && previousView) view.map.setView(previousView.center, previousView.zoom);
    previousView = null;
  };
  function rebuildLegendIndex() {
    legendIndex = stationData && ['difficulty', 'price', 'dsp', 'station'].includes(colorMode)
      ? createFilterIndex(stationData.routes, stationData.features.features, colorMode) : null;
  }
  function updateLegendFilter() {
    const counts = legendIndex?.counts({ station: focus(), dsp }) ?? new Map();
    if (legendFilter && ['dsp', 'station', 'price'].includes(colorMode)) {
      const keys = new Set([...legendFilter.keys].filter(key => counts.has(key)));
      legendFilter = keys.size && !(colorMode === 'station' && focus() !== null) ? { mode: colorMode, keys } : null;
    }
    view.setLegendFilter(legendFilter, counts);
    panel.setLegendFilter(legendFilter, legendIndex);
  }
  function setLegendKeys(keys) {
    const selectedKeys = new Set(keys);
    legendFilter = legendIndex && selectedKeys.size ? { mode: colorMode, keys: selectedKeys } : null;
    if (selection.route && legendFilter && !legendIndex.matchesRoute(selection.route, legendFilter)) deselect();
    updateLegendFilter();
    previousView = null;
    view.fitLegend();
  }
  const view = createMapView({ leaflet, protomaps, document: doc, fetch: request,
    onLegendKeys: setLegendKeys,
    onColorMode: mode => { if (mode !== colorMode) legendFilter = null; colorMode = mode; rebuildLegendIndex(); view.setColorMode(colorMode); panel.setColorMode(colorMode); updateLegendFilter(); },
    onZip: properties => {
      zipSequence++; searchStatus('success');
      const route = stationData?.routes.find(row => row.route_id === properties.route_id);
      updateSelection(selectZip({ ...properties, route, fetched_at: stationData?.stations?.find(station => station.code === properties.station)?.fetched_at }, properties.station));
    }, onClear: () => deselect(),
    onBasemapError: () => {
      element('basemap-message').hidden = false;
      basemapMessage(() => t.basemapError);
    } });
  const chooseRoute = async routeId => {
    zipSequence++; searchStatus('success');
    const route = stationData.routes.find(row => row.route_id === routeId);
    if (scope === 'station' && route.station !== focus()
      && currentDistrict()?.stations.some(station => station.code === route.station)) {
      stationSelect.value = route.station;
      const switching = changeStation(), switchSequence = zipSequence;
      if (!await switching || switchSequence !== zipSequence) return;
    }
    updateSelection(selectRoute(route));
    view.fitRoute(routeId);
  };
  const panel = createMapPanel({ document: doc, onClear: () => deselect(true), onRoute: chooseRoute, onSearch: searchQuery, linkContext: () => ({ district: districtSelect.value, date: viewDate }) });
  let lastSearch = ['success', () => ''], lastBasemap = () => '', lastWarehouse = () => '';
  function searchStatus(state, makeText = () => '') { lastSearch = [state, makeText]; panel.searchStatus(state, makeText()); }
  function basemapMessage(makeText) { lastBasemap = makeText; element('basemap-message').textContent = makeText(); }
  function warehouseMessage(makeText) { lastWarehouse = makeText; element('warehouse-message').textContent = makeText(); }
  let basemapStarted = false, startupCalled = false;
  let resolveBasemap, rejectBasemap;
  const basemapReady = new Promise((resolve, reject) => { resolveBasemap = resolve; rejectBasemap = reject; });
  const basemapFallback = setTimeout(() => startBasemaps(false), BASEMAP_START_FALLBACK_MS);
  function startBasemaps(afterPaint = true) {
    if (basemapStarted) return;
    basemapStarted = true;
    clearTimeout(basemapFallback);
    let loading = false, paintFallback;
    const load = () => {
      if (loading) return;
      loading = true;
      clearTimeout(paintFallback);
      return Promise.resolve().then(() => view.loadBasemaps()).then(resolveBasemap, rejectBasemap);
    };
    if (!afterPaint) { void load(); return; }
    // rAF runs before paint; defer work to the next task so polygons can be painted first.
    if (typeof globalThis.requestAnimationFrame === 'function') {
      paintFallback = setTimeout(load, BASEMAP_PAINT_YIELD_MS);
      globalThis.requestAnimationFrame(() => setTimeout(load, 0));
    }
    else setTimeout(load, 0);
  }
  let warehouseDistrict, warehouseSequence = 0, warehouseLoading = Promise.resolve(false);
  const noopWarehouse = { load: () => Promise.resolve(false), clear() {}, focus() {}, isOpen: () => false };
  let warehouseLayer = noopWarehouse, warehousePanel = noopWarehouse;
  element('warehouses').hidden = true;
  element('warehouses').disabled = true;
  function loadWarehouses(district) {
    const current = ++warehouseSequence;
    warehouseLoading = Promise.resolve().then(() => warehouseLayer.load(district)).then(loaded => {
      if (current !== warehouseSequence || districtSelect.value !== district) return false;
      if (loaded) warehouseDistrict = district;
      return loaded;
    }).catch(() => {
      if (current === warehouseSequence && districtSelect.value === district)
        warehouseMessage(() => warehouseText.loadError);
      return false;
    });
    return warehouseLoading;
  }
  async function initializeWarehouses() {
    let layer, initializationFailed = false;
    try {
      const [{ createWarehouseLayer }, { createWarehousePanel }] = await loadWarehouseModules();
      layer = createWarehouseLayer({ leaflet, map: view.map, document: doc, fetch: request, getDistricts: () => districts,
        onError: value => { if (!initializationFailed) warehouseMessage(value ? () => warehouseText.loadError : () => ''); } });
      warehouseLayer = layer;
      if (stationData) void loadWarehouses(districtSelect.value);
      let writable = false;
      try {
        const response = await request('/api/capabilities');
        writable = response.ok && (await response.json()).warehouse_write === true;
      } catch { /* Read-only is normal when capabilities are unavailable. */ }
      if (!writable) return;
      const management = createWarehousePanel({ document: doc, fetch: request,
        getDistricts: () => districts, getCurrentDistrict: () => districtSelect.value,
        onSaved: async ({ warehouse }) => {
          const district = districtSelect.value;
          await loadWarehouses(district);
          if (warehouse?.district_id === district && districtSelect.value === district) warehouseLayer.focus(warehouse.id);
        },
        onDeleted: () => loadWarehouses(districtSelect.value),
        onView: async warehouse => {
          if (!districts.some(d => d.id === warehouse.district_id)) return;
          districtSelect.value = warehouse.district_id;
          await changeDistrict();
          await warehouseLoading;
          if (districtSelect.value === warehouse.district_id) warehouseLayer.focus(warehouse.id);
        } });
      warehousePanel = management;
      element('warehouses').hidden = false;
      element('warehouses').disabled = false;
    } catch {
      initializationFailed = true;
      warehouseLayer = noopWarehouse;
      try { layer?.clear(); } catch { /* Optional cleanup must not affect the route map. */ }
      element('warehouses').hidden = true;
      warehouseMessage(() => warehouseText.loadError);
    }
  }
  function clear() { previousView = null; districtCache = null; dspSelect.disabled = true; zipSequence++; stationData = null; selection = clearSelection(focus()); view.clear(); panel.clear(); }
  let lastStatus;
  function status(state, makeText, makeTechnical = () => '') {
    lastStatus = [state, makeText, makeTechnical];
    message.replaceChildren();
    message.textContent = makeText();
    appendTechnical(message, makeTechnical());
    message.className = state === 'error' ? 'map-error' : '';
    element('content').setAttribute('aria-busy', String(state === 'loading'));
    retry.hidden = state === 'loading' || state === 'success';
  }
  function showError(code, station) {
    if (['snapshot_not_found', 'station_not_found'].includes(code)) {
      status('empty', () => viewDate ? historicalEmpty(station) : t.noData(station, code)); return;
    }
    const safeCode = knownErrors.has(code) ? code : 'internal_error';
    status('error', () => t.loadError(safeCode), () => t.loadErrorTechnical(safeCode, station));
  }
  function historicalEmpty(station) {
    return station ? tr(`该站点在 ${formatViewDate(viewDate)} 没有数据`, `No data for this station on ${formatViewDate(viewDate)}`) : tr('该日无数据', 'No data for this date');
  }
  async function searchQuery(query, enter) {
    const current = ++zipSequence, classified = classifyQuery(query);
    searchStatus('success');
    if (classified.kind !== 'zip') {
      if (enter) {
        const { exact, matches } = filteredRoutes(stationData?.routes || [], query, focus(), dsp, legendFilter ? route => legendIndex.matchesRoute(route, legendFilter) : null);
        const route = exact || (matches.length === 1 ? matches[0] : undefined);
        if (route) await chooseRoute(route.route_id);
      }
      return;
    }
    searchStatus('loading', () => t.zipLoading(query.trim()));
    try {
      const response = await request(apiUrl('/api/route-map/zip', { postal_code: query.trim() }, viewDate), { cache: 'no-store' });
      const data = await response.json();
      if (current !== zipSequence) return;
      if (response.status !== 200) {
        searchStatus('error', () => t.zipError(knownErrors.has(data?.error) ? data.error : 'internal_error')); return;
      }
      if (data.status !== 'multi_station' && data.station && !currentDistrict()?.stations.some(station => station.code === data.station)) {
        const owner = districts.find(district => district.stations.some(station => station.code === data.station));
        searchStatus('success', () => tr('该 ZIP 属于 ', 'This ZIP belongs to ') + (owner ? districtLabel(owner) : tr('未分配站点', 'Unassigned station')) + '/' + data.station); return;
      }
      if (scope === 'station' && data.status !== 'multi_station' && data.station && data.station !== focus()
        && currentDistrict()?.stations.some(station => station.code === data.station)) {
        stationSelect.value = data.station;
        const switching = changeStation(), switchSequence = zipSequence;
        if (!await switching || switchSequence !== zipSequence) return;
      }
      updateSelection(selectZip(data, data.station || focus()));
      if (data.geometry) view.fitZip(data.geometry);
      searchStatus('success');
    } catch {
      if (current === zipSequence) searchStatus('error', () => t.zipError('network_error'));
    }
  }
  function applyStation({ data, routeColors, groupColors }, station, district, reuse = false) {
    stationData = data; rebuildLegendIndex(); panel.render(data, { focusStation: station, routeColors, groupColors });
    if (reuse) view.setFocusStation(station, { fit: true });
    else view.render(data, { fitToStation: true, focusStation: station, routeColors, groupColors });
    updateSelection(clearSelection(station));
    const options = dspOptions(data.routes, station);
    if (!options.includes(dsp)) dsp = null;
    renderDspOptions(options);
    dspSelect.disabled = false;
    view.setDsp(dsp); panel.setDsp(dsp); updateLegendFilter();
    retainedZipHint();
    const routes = station ? data.routes.filter(route => route.station === station) : data.routes;
    const day = days.find(item => item.day === viewDate);
    const empty = viewDate && (data.empty === true || routes.length === 0 || (station
      ? day ? !day.stations_with_data?.includes(station) : routes.length === 0
      : !day || day.has_data === false));
    status(empty ? 'empty' : 'success', () => (empty ? historicalEmpty(station) : routes.length === 0 ? t.noRoutes
      : routes.reduce((sum, route) => sum + route.mapped_count, 0) === 0 ? t.noBoundaries : t.loaded(station || (currentDistrict() && districtLabel(currentDistrict())))) + (data.details_status === 'invalid' ? ` ${t.invalidDetail}` : ''));
    if (!empty && routes.some(route => route.mapped_count > 0)) message.className = 'sr-only';
    if (data.details_status === 'invalid') message.className = 'map-warning';
    if (warehouseDistrict !== district) {
      void loadWarehouses(district);
    }
  }
  function renderDspOptions(options) {
    dspSelect.replaceChildren();
    for (const name of ['', ...options]) {
      const option = doc.createElement('option'); option.value = name; option.textContent = name || t.allDsp;
      dspSelect.append(option);
    }
    dspSelect.value = dsp || '';
  }
  async function loadStation({ reuseCache = false } = {}) {
    previousView = null;
    const current = ++sequence, station = focus(), district = districtSelect.value;
    if (warehouseDistrict !== district) { warehouseSequence++; warehouseLayer.clear(); warehouseDistrict = undefined; }
    const cached = districtCache;
    const reuse = reuseCache && cached && cached.district === district && cached.viewDate === viewDate
      && (viewDate || Date.now() - cached.loadedAt <= DISTRICT_CACHE_MS);
    if (reuse) {
      zipSequence++;
      updateDateView();
      try { applyStation(cached, station, district, true); return true; }
      catch { clear(); status('error', () => t.networkError); return; }
    }
    clear();
    updateDateView();
    status('loading', () => t.loadingStation(station || (currentDistrict() && districtLabel(currentDistrict()))));
    try {
      const response = await request(apiUrl('/api/route-map/district', { district }, viewDate), { cache: 'no-store' });
      const data = await response.json();
      if (current !== sequence) return;
      if (response.status !== 200) { showError(data?.error, station); return; }
      const { routeColors, groupColors } = assignAllColors(data.features.features);
      applyStation({ data, routeColors, groupColors }, station, district);
      districtCache = { district, viewDate, data, routeColors, groupColors, loadedAt: Date.now() };
      return true;
    } catch {
      if (current === sequence) { clear(); status('error', () => t.networkError); }
    }
  }
  async function start() {
    const firstStart = !startupCalled;
    startupCalled = true;
    const current = ++sequence;
    clear(); status('loading', () => t.loadingStations); stationSelect.disabled = true; districtSelect.disabled = true;
    try {
      const response = await request('/api/districts', { cache: 'no-store' });
      const data = await response.json();
      if (current !== sequence) return;
      if (response.status !== 200) { showError(data?.error); return; }
      districts = data.districts;
      const params = new URLSearchParams(search);
      const routeParam = params.get('route'), zipParam = params.get('zip');
      const route = /^[1-9]\d*$/.test(routeParam || '') && Number.isSafeInteger(Number(routeParam)) ? routeParam : null;
      const zip = /^\d{5}$/.test(zipParam || '') ? zipParam : null;
      selected = chooseSelection({ districts, urlDistrict: params.get('district'), urlStation: params.get('station'), saved: readSelection(storage, districts) });
      if ((params.has('station') || params.has('route') || params.has('zip')) && selected.station) scope = 'station';
      populateDistricts(doc, districtSelect, districts); districtSelect.value = selected.district;
      populateStations(doc, stationSelect, currentDistrict(), true);
      stationSelect.value = scope === 'district' ? '' : selected.station || '';
      if (!selected.station) scope = 'district';
      stationsLoaded = true;
      await loadDays();
      if (current !== sequence) return;
      const loading = loadStation(), loadSequence = sequence, loadZipSequence = zipSequence;
      const loaded = await loading;
      if (!loaded || sequence !== loadSequence || zipSequence !== loadZipSequence || !firstStart) return;
      const stationRoutes = stationData.routes.filter(row => row.station === focus());
      const day = days.find(item => item.day === viewDate);
      const empty = viewDate && (stationData.empty === true || !stationRoutes.length || (day && !day.stations_with_data?.includes(focus())));
      if (empty) return;
      if (zip) {
        element('search').value = zip;
        await searchQuery(zip, true);
      } else if (route) {
        const match = stationRoutes.find(row => String(row.route_id) === route);
        if (match) await chooseRoute(match.route_id);
        else searchStatus('error', () => tr('该日数据中找不到该线路', 'Route not found in the data for this date'));
      }
    } catch { status('error', () => t.stationsError); }
    finally {
      if (firstStart) {
        const params = new URLSearchParams(search);
        if (params.has('route') || params.has('zip')) {
          const url = new URL(pageUrl, 'http:' + '//map.local');
          url.searchParams.delete('route'); url.searchParams.delete('zip');
          pageUrl = url.pathname + url.search + url.hash;
          navigation?.replaceState(null, '', pageUrl);
        }
        startBasemaps();
      }
    }
  }
  function retainedZipHint() {
    const query = element('search').value || '';
    if (classifyQuery(query).kind === 'zip') searchStatus('success', () => t.retainedZip(query.trim()));
  }
  function changeDsp(value) {
    zipSequence++;
    dsp = value || null;
    dspSelect.value = dsp || '';
    const route = selection.route && stationData?.routes.find(row => row.route_id === selection.route.route_id);
    if (dsp !== null && selection.route && route?.dsp_name !== dsp) deselect();
    view.setDsp(dsp); panel.setDsp(dsp); updateLegendFilter();
    retainedZipHint();
  }
  dspSelect.addEventListener('change', () => changeDsp(dspSelect.value));
  function changeStation() {
    scope = stationSelect.value ? 'station' : 'district';
    if (stationSelect.value) selected.station = stationSelect.value;
    saveSelection(storage, selected); saveMapScope(storage, scope);
    pageUrl = withSelection(pageUrl, { district: selected.district, station: focus() });
    navigation?.replaceState(null, '', pageUrl);
    return loadStation({ reuseCache: true });
  }
  stationSelect.addEventListener('change', changeStation);
  async function changeDistrict() {
    const current = ++sequence;
    legendFilter = null; legendIndex = null;
    clear();
    updateLegendFilter();
    element('warehouse-notice').replaceChildren();
    selected = chooseSelection({ districts, urlDistrict: districtSelect.value, saved: selected });
    populateStations(doc, stationSelect, currentDistrict(), true);
    if (!selected.station) scope = 'district';
    stationSelect.value = scope === 'district' ? '' : selected.station || '';
    saveSelection(storage, selected); saveMapScope(storage, scope);
    pageUrl = withSelection(pageUrl, { district: selected.district, station: focus() });
    navigation?.replaceState(null, '', pageUrl);
    if (warehousePanel.isOpen()) void warehousePanel.load();
    await loadDays();
    if (current !== sequence) return;
    return loadStation();
  }
  districtSelect.addEventListener('change', changeDistrict);
  retry.addEventListener('click', () => { districtCache = null; return stationsLoaded ? loadStation() : start(); });
  doc.addEventListener('keydown', event => { if (event.key === 'Escape' && !warehousePanel.isOpen() && !panel.closeCoverage()) deselect(); });
  function refreshLanguage() {
    localizeMap(doc); updateDateView();
    if (districts.length) {
      const districtValue = districtSelect.value, stationValue = stationSelect.value;
      const districtDisabled = districtSelect.disabled, stationDisabled = stationSelect.disabled;
      populateDistricts(doc, districtSelect, districts); districtSelect.value = districtValue; districtSelect.disabled = districtDisabled;
      populateStations(doc, stationSelect, currentDistrict(), true); stationSelect.value = stationValue; stationSelect.disabled = stationDisabled;
      renderDateOptions();
      if (stationData) renderDspOptions(dspOptions(stationData.routes, focus()));
    }
    if (lastStatus) { const className = message.className; status(...lastStatus); message.className = className; }
    searchStatus(...lastSearch); basemapMessage(lastBasemap); warehouseMessage(lastWarehouse);
    panel.refreshLanguage?.(); view.refreshLanguage?.(); warehouseLayer.refreshLanguage?.(); warehousePanel.refreshLanguage?.();
  }
  onLanguageChange(refreshLanguage);
  void initializeWarehouses();
  return { start, loadStation, searchQuery, setLegendKeys, map: view.map, basemapReady };
}

if (typeof document !== 'undefined') void createMapPage().start();
