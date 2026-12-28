import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../../web/i18n.js';
import { buildRouteMap } from '../src/route-map/route-map.js';
import { profiles, boundaries } from './route-map-fixtures.js';
class Element {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.textContent = ''; this.listeners = {}; this.attributes = {}; this.style = { setProperty(name, value) { this[name] = value; } }; }
  get classList() {
    if (this._classList) return this._classList;
    return { toggle: (name, force) => {
      const classes = new Set((this.className || '').split(/\s+/).filter(Boolean));
      if (force) classes.add(name); else classes.delete(name);
      this.className = [...classes].join(' ');
    } };
  }
  set classList(value) { this._classList = value; }
  append(...children) {
    for (const child of children) {
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter(node => node !== child);
      child.parentNode = this; this.children.push(child);
    }
  }
  replaceChildren(...children) { this.children = children; this.textContent = ''; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; delete this[name]; }
  getAttribute(name) { return this.attributes[name]; }
  scrollIntoView(options) { this.scrolled = options; }
  addEventListener(name, handler) { this.listeners[name] = handler; }
  focus() { this.focused = true; }
  showModal() { this.open = true; }
  close() { this.open = false; }
}

export async function fixture(search = '', basemapStatus = 206, storage = null, warehouseOptions = {}, basemapTile = async () => { throw new Error('mock archive unavailable'); }, deferBasemap = false) {
  const { createMapPage, BASEMAP_START_FALLBACK_MS } = await import('../../web/map.js');
  const warehouseModules = await Promise.all([import('../../web/warehouse-layer.js'), import('../../web/warehouse-panel.js')]);
  const ids = ['route-map', ...['district', 'station', 'dsp', 'message', 'retry', 'content', 'selection', 'coverage',
    'missing', 'missing-empty', 'regenerate', 'source', 'updated', 'search', 'route-count', 'routes', 'no-match', 'clear', 'summary', 'zip-panel', 'coverage-count', 'missing-details', 'missing-title', 'basemap-message', 'zip-heading', 'summary-heading', 'search-hint', 'search-message', 'summary-panel', 'conflicts-details', 'conflicts-title', 'conflicts'].map(id => `map-${id}`)];
  ids.push(...['date', 'date-field', 'date-notice', 'date-text', 'date-missing', 'date-latest'].map(id => `map-${id}`));
  ids.push(...['detail-card', 'coverage-toggle', 'coverage-label', 'coverage-dot', 'coverage-panel', 'coverage-control'].map(id => `map-${id}`));
  ids.push('map-warehouses', 'map-warehouse-message', 'map-warehouse-notice', 'map-legend', 'map-volume-note');
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  elements['map-route-items'] = elements['map-routes'];
  elements['map-coverage-panel'].hidden = true;
  elements['map-route-panel'] = new Element();
  const doc = { querySelector: selector => selector === '.map-route-panel' ? elements['map-route-panel'] : null, querySelectorAll: () => [], listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; }, getElementById: id => elements[id], createElement: tag => Object.assign(new Element(tag), { ownerDocument: doc }), createElementNS: (_, tag) => new Element(tag) };
  for (const element of Object.values(elements)) element.ownerDocument = doc;
  elements['route-map'].getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 });
  elements['route-map'].querySelectorAll = () => [];
  doc.body = new Element('body');
  const map = { panes: {}, createPane(name) { const values = new Set(); return this.panes[name] = { style: {}, classList: { add: name => values.add(name), remove: name => values.delete(name), contains: name => values.has(name) } }; }, listeners: {}, fits: [], removed: [], attributionControl: {
    setPrefix(value) { this.prefix = value; }, addAttribution(value) { this.text = value; },
  }, setView() {}, on(name, fn) { this.listeners[name] = fn; }, removeLayer(layer) { this.removed.push(layer); },
  fitBounds(bounds, options) { this.fits.push({ bounds, options }); } };
  map.zoom = 11;
  map.center = { lat: 1, lng: 2 };
  map.setViews = [];
  map.setView = (center, zoom) => { map.setViews.push({ center, zoom }); };
  map.getCenter = () => map.center;
  map.getZoom = () => map.zoom;
  map.getContainer = () => elements['route-map'];
  map.projections = 0;
  map.latLngToContainerPoint = ([lat, lng]) => { map.projections++; return { x: 200 + lng * 10, y: 200 + lat * 10 }; };
  const groups = [];
  const controls = [], baselayers = [], renderers = [];
  const leaflet = { svg: options => { const renderer = { options }; renderers.push(renderer); return renderer; }, control: () => ({ addTo() { controls.push(this.onAdd()); } }),
    featureGroup: layers => ({ getBounds: () => ({ isValid: () => layers.length > 0, layers: [...layers] }) }),
    map: (element, options) => { map.options = options; return map; }, DomEvent: { disableClickPropagation() {}, stopPropagation(event) { event.stopped = true; } },
    geoJSON(features, options = {}) {
      if (features.type === 'Feature') features = { type: 'FeatureCollection', features: [features] };
      const group = { options, layers: [], addTo() { return this; },
        addLayer(layer) { if (!this.layers.includes(layer)) this.layers.push(layer); },
        removeLayer(layer) { this.layers = this.layers.filter(item => item !== layer); },
        bringToFront() { this.front = true; }, getBounds: () => ({ isValid: () => features.features.length > 0 }) };
      for (const feature of features.features) {
        const layer = { feature, options: { ...options }, styles: [options.style?.(feature)],
          setStyle(value) { this.styles.push(value); },
          closeTooltip() { this.tooltipOpen = false; this.tooltipCloses = (this.tooltipCloses || 0) + 1; },
          openTooltip() { this.tooltipOpen = true; this.listeners.tooltipopen?.(); },
          bindTooltip(value, options) { this.tooltipContent = value; this.tooltipOptions = options; },
          get tooltip() { this.tooltipCalls = (this.tooltipCalls || 0) + 1; return typeof this.tooltipContent === 'function' ? this.tooltipContent() : this.tooltipContent; },
          on(listeners) { this.listeners = listeners; } };
        options.onEachFeature?.(feature, layer); group.layers.push(layer);
      }
      groups.push(group); return group;
    } };
  leaflet.control.zoom = options => ({ addTo() { map.zoomTitles = options; } });
  let initialCapabilities = true;
  const requests = [], replies = [], warehouseRequests = [], warehouseReplies = [], markers = [], routeMarkers = [];
  map.flyTo = (point, zoom) => { map.flight = { point, zoom }; };
  leaflet.divIcon = options => ({ ...options, createIcon: () => new Element() });
  leaflet.marker = (point, options) => {
    const node = new Element();
    node.className = options.icon.className + ' leaflet-marker-icon leaflet-zoom-animated';
    const classes = () => new Set(node.className.split(/\s+/));
    node.classList = {
      add(name) { const values = classes(); values.add(name); node.className = [...values].join(' '); },
      remove(name) { const values = classes(); values.delete(name); node.className = [...values].join(' '); },
      contains: name => classes().has(name),
      toggle(name, enabled) { this[enabled ? 'add' : 'remove'](name); },
    };
    const marker = { point, options, node, bindPopup(value) { this.popup = value; return this; },
      addTo() { (options.pane === 'route-labels' ? routeMarkers : markers).push(this); return this; }, getLatLng: () => point, getElement: () => node,
      openPopup() { this.popupOpen = true; } };
    return marker;
  };
  // Existing view tests need installed baselayers without waiting four real seconds.
  const originalTimeout = globalThis.setTimeout;
  let fallback;
  if (!deferBasemap) globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay === BASEMAP_START_FALLBACK_MS) { fallback = callback; return undefined; }
    return originalTimeout(callback, delay, ...args);
  };
  let page;
  try { page = createMapPage({ document: doc, leaflet, search, storage,
    loadWarehouseModules: () => Promise.resolve(warehouseModules), ...warehouseOptions, protomaps: {
    LineSymbolizer: class {}, CenteredTextSymbolizer: class {}, LineLabelSymbolizer: class {},
    paintRules: flavor => [{ flavor }], labelRules: (flavor, lang) => [{ flavor, lang }],
    PmtilesSource: class { constructor(url) { this.p = { url, getZxy: (...args) => basemapTile(url, ...args) }; } },
    leafletLayer(options) {
    const layer = { options, on(name, fn) { this.error = fn; }, addTo() { baselayers.push(this); return this; } }; return layer;
  } }, fetch: async (url, options) => {
    if (url.startsWith('/basemap/')) {
      await warehouseOptions.onBasemapRequest?.(url, groups);
      return { status: typeof basemapStatus === 'function' ? basemapStatus(url) : basemapStatus, arrayBuffer: async () => Uint8Array.from([80,77,84,105,108,101,115,3]).buffer };
    }
    if (url === '/api/capabilities' && initialCapabilities) {
      initialCapabilities = false;
      const reply = warehouseOptions.capabilityReply;
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply() : reply ?? { ok: true, status: 200, json: async () => ({ warehouse_write: true }) };
    }
    if (url.startsWith('/api/warehouses') || url === '/api/capabilities') {
      warehouseRequests.push({ url, options });
      const response = warehouseReplies.shift();
      if (response instanceof Error) throw response;
      return typeof response === 'function' ? response() : response || { ok: true, status: 200, json: async () => url === '/api/capabilities' ? { warehouse_write: true } : { warehouses: [] } };
    }
    if (url.startsWith('/api/snapshot-days')) return warehouseOptions.daysReply ? warehouseOptions.daysReply(url) : { status: 200, json: async () => ({ available: false }) };
    requests.push({ url, options });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return typeof reply === 'function' ? reply() : reply;
  } }); } finally { globalThis.setTimeout = originalTimeout; }
  const reply = (status, data) => ({ status, json: async () => {
    if (data?.stations && !data.routes && typeof data.stations[0] !== 'object') return { districts: [{ id: 'mock', name_zh: '测试片区', name_en: 'Mock District', stations: data.stations.map(code => ({ code, has_snapshot: true })) }] };
    if (data?.routes && !data.stations) return { ...data, routes: data.routes.map(route => ({ ...route, station: data.station })), district: 'mock', stations: [{ code: data.station, fetched_at: data.fetched_at, route_count: data.routes.length }], missing: data.missing.map(row => ({ ...row, station: data.station })) };
    return data;
  } });
  if (!deferBasemap) { fallback(); await page.basemapReady; }
  return { doc, leaflet, controls, baselayers, renderers, elements, map, groups, page, requests, replies, reply, warehouseRequests, warehouseReplies, markers, routeMarkers };
}
const payload = () => buildRouteMap({ profiles: profiles(), station: 'MOCKA', boundaries: boundaries() });


test('language switching retains map state and translates loading, errors and ZIP hints', async () => {
  try {
    const f = await fixture();
    f.replies.push(f.reply(200, { stations: ['MOCKA', 'MOCKB'] }), f.reply(200, payload()));
    await f.page.start();
    const e = f.elements;
    const original = e['map-message'].textContent, fits = f.map.fits.length, requests = f.requests.length;
    const station = e['map-station'].value;
    setLanguage('en');
    assert.doesNotMatch(e['map-message'].textContent, /[\p{Script=Han}]/u);
    assert.equal(e['map-station'].value, station);
    assert.equal(f.map.fits.length, fits); assert.equal(f.requests.length, requests);
    setLanguage('zh'); assert.equal(e['map-message'].textContent, original);
    let release; f.replies.push(() => new Promise(resolve => { release = resolve; }));
    const pending = f.page.loadStation(); const loading = e['map-message'].textContent;
    setLanguage('en'); assert.doesNotMatch(e['map-message'].textContent, /[\p{Script=Han}]/u);
    setLanguage('zh'); assert.equal(e['map-message'].textContent, loading);
    release(f.reply(500, { error: 'boundary_invalid' })); await pending;
    const error = e['map-message'].textContent; setLanguage('en');
    assert.doesNotMatch(e['map-message'].textContent, /[\p{Script=Han}]/u);
    setLanguage('zh'); assert.equal(e['map-message'].textContent, error);
    f.replies.push(f.reply(200, payload())); await f.page.loadStation();
    e['map-search'].value = '12345'; e['map-dsp'].listeners.change();
    const hint = e['map-search-message'].textContent; setLanguage('en');
    assert.doesNotMatch(e['map-search-message'].textContent, /[\p{Script=Han}]/u);
    setLanguage('zh'); assert.equal(e['map-search-message'].textContent, hint);
    f.replies.push(f.reply(500, { error: 'boundary_invalid' }));
    await f.page.searchQuery('12345', true);
    const zipError = e['map-search-message'].textContent;
    setLanguage('en'); assert.doesNotMatch(e['map-search-message'].textContent, /[\p{Script=Han}]/u);
    setLanguage('zh'); assert.equal(e['map-search-message'].textContent, zipError);
    f.replies.push(f.reply(404, { error: 'snapshot_not_found' })); await f.page.loadStation();
    const empty = e['map-message'].textContent;
    setLanguage('en'); assert.doesNotMatch(e['map-message'].textContent, /[\p{Script=Han}]/u);
    setLanguage('zh'); assert.equal(e['map-message'].textContent, empty);
  } finally { setLanguage('zh'); }
});


test('language refresh keeps route selection, coverage and map position', async () => {
  try {
    const f = await fixture();
    f.replies.push(f.reply(200, { stations: ['MOCKA'] }), f.reply(200, payload()));
    await f.page.start();
    const e = f.elements;
    e['map-route-items'].children.find(node => node.listeners.click)?.listeners.click();
    e['map-coverage-toggle'].listeners.click();
    e['map-missing-details'].open = true;
    e['map-route-panel'].scrollTop = 42;
    const original = e['map-route-count'].textContent;
    const fits = f.map.fits.length, views = f.map.setViews.length, requests = f.requests.length;
    setLanguage('en');
    assert.doesNotMatch(e['map-route-count'].textContent, /[\p{Script=Han}]/u);
    assert.equal(e['map-coverage-panel'].hidden, false);
    assert.equal(e['map-missing-details'].open, true);
    assert.equal(e['map-route-panel'].scrollTop, 42);
    assert.equal(f.map.fits.length, fits);
    assert.equal(f.map.setViews.length, views);
    assert.equal(f.requests.length, requests);
    setLanguage('zh');
    assert.equal(e['map-route-count'].textContent, original);
  } finally { setLanguage('zh'); }
});


test('EN-T6b legend modes preserve the open layers panel and close tooltips', async t => {
  t.after(() => setLanguage('zh'));
  const f = await fixture();
  f.replies.push(f.reply(200, { stations: ['MOCKA'] }), f.reply(200, payload()));
  await f.page.start();
  const mode = f.controls.find(control => control.className === 'leaflet-bar map-mode');
  mode.children[5].listeners.click();
  const panel = mode.children[6]; assert.equal(panel.hidden, false);
  const languageButton = { id: 'language-button' }; f.doc.activeElement = languageButton;
  for (let i = 0; i < 5; i++) {
    mode.children[i].listeners.click();
    const layer = f.groups.at(-1).layers[0]; layer.openTooltip();
    const requests = f.requests.length, fits = f.map.fits.length, views = f.map.setViews.length, layers = f.groups.reduce((n, group) => n + group.layers.length, 0);
    f.map.flight = null;
    setLanguage('en');
    assert.equal(panel.hidden, false); assert.equal(layer.tooltipOpen, false); assert.equal(f.doc.activeElement, languageButton);
    assert.equal(f.requests.length, requests); assert.equal(f.map.fits.length, fits); assert.equal(f.map.setViews.length, views);
    assert.equal(f.map.flight, null); assert.equal(f.groups.reduce((n, group) => n + group.layers.length, 0), layers);
    setLanguage('zh');
  }
});


test('EN-T6b historical missing stations and ZIP cards translate back to the same Chinese', async t => {
  t.after(() => setLanguage('zh'));
  const daysReply = () => ({ status: 200, json: async () => ({ available: true, days: [{ day: '2026-11-08', has_data: true, stations_with_data: ['MOCKA'] }] }) });
  const storage = { getItem: key => key === 'nc-ops-console.map-scope' ? 'district' : null };
  const f = await fixture('?date=2026-11-08', 206, storage, { daysReply });
  f.replies.push(f.reply(200, { stations: ['MOCKA', 'MOCKB'] }), f.reply(200, payload())); await f.page.start();
  const missing = f.elements['map-date-missing'], original = missing.textContent;
  assert.match(original, /MOCKB/); setLanguage('en'); assert.match(missing.textContent, /Stations without data.*MOCKB/);
  setLanguage('zh'); assert.equal(missing.textContent, original);
  for (const status of ['uncovered', 'multi_station']) {
    f.replies.push(f.reply(200, { postal_code: '99999', status, owners: [] }));
    await f.page.searchQuery('99999', true);
    const card = f.elements['map-selection'];
    const chinese = card.children.map(n => n.textContent).join('');
    assert.equal(f.elements['map-zip-panel'].hidden, false);
    setLanguage('en'); assert.equal(f.elements['map-zip-panel'].hidden, false);
    setLanguage('zh'); assert.equal(card.children.map(n => n.textContent).join(''), chinese);
  }
});


test('EN-T6b route, DSP and legend filters survive a language change together', async t => {
  t.after(() => setLanguage('zh'));
  const f = await fixture('?station=MOCKA'); const data = payload();
  data.routes.forEach(route => { route.dsp_name = 'Synthetic DSP'; route.current_first_0_1lb_price_min = 1.6; route.current_first_0_1lb_price_max = 1.6; });
  data.features.features.forEach(feature => { feature.properties.dsp_name = 'Synthetic DSP'; feature.properties.current_first_0_1lb_price = 1.6; });
  f.replies.push(f.reply(200, { stations: ['MOCKA'] }), f.reply(200, data)); await f.page.start();
  const e = f.elements, mode = f.controls.find(control => control.className === 'leaflet-bar map-mode');
  e['map-dsp'].value = data.routes[0].dsp_name; e['map-dsp'].listeners.change();
  mode.children[4].listeners.click(); f.page.setLegendKeys(new Set(['160']));
  e['map-route-items'].children.find(node => node.listeners.click).listeners.click();
  const selection = e['map-selection'].children.map(node => node.textContent).join('');
  const requests = f.requests.length, fits = f.map.fits.length, views = f.map.setViews.length;
  const layers = f.groups.reduce((n, group) => n + group.layers.length, 0); f.map.flight = null;
  setLanguage('en');
  assert.equal(e['map-dsp'].value, data.routes[0].dsp_name);
  assert.ok(e['map-route-items'].children.some(node => node.attributes['aria-pressed'] === 'true'));
  assert.ok(e['map-legend'].children.flatMap(node => node.children).some(node => node.legendKey === '160' && node.attributes['aria-pressed'] === 'true'));
  assert.equal(f.requests.length, requests); assert.equal(f.map.fits.length, fits); assert.equal(f.map.setViews.length, views);
  assert.equal(f.map.flight, null); assert.equal(f.groups.reduce((n, group) => n + group.layers.length, 0), layers);
  setLanguage('zh'); assert.equal(e['map-selection'].children.map(node => node.textContent).join(''), selection);
});


test('EN-T6b map started in English renders controls and cards in English', async t => {
  setLanguage('en'); t.after(() => setLanguage('zh'));
  const f = await fixture(); f.replies.push(f.reply(200, { stations: ['MOCKA'] }), f.reply(200, payload())); await f.page.start();
  const mode = f.controls.find(control => control.className === 'leaflet-bar map-mode');
  const scan = root => {
    for (const value of [root.textContent, root.title, root.attributes?.title, root.attributes?.['aria-label']])
      if (typeof value === 'string') assert.doesNotMatch(value, /[\u4e00-\u9fff]/u);
    for (const child of root.children || []) scan(child);
  };
  scan(f.elements['map-route-items']);
  for (let i = 0; i < 5; i++) { mode.children[i].listeners.click(); scan(f.elements['map-legend']); }
  f.elements['map-route-items'].children.find(node => node.listeners.click).listeners.click();
  scan(f.elements['map-selection']);
  f.elements['map-coverage-toggle'].listeners.click(); scan(f.elements['map-coverage-panel']);
  f.replies.push(f.reply(200, { postal_code: '99999', status: 'uncovered', owners: [] }));
  await f.page.searchQuery('99999', true); scan(f.elements['map-selection']);
});
