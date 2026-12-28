import { pageLink } from './date-view.js';
import { difficultyLevel, gradeClass } from './difficulty.js';
import { compareRouteName, formatNumber, formatUpdated, formatTopUpdated, formatValue, formatPrice, formatPriceRange, routeVolume, zipVolume, decorateVolume, renderVolumeNote } from './format.js';
import { openPriceDetail } from './price-detail.js';
import { modeColor, dspColorKey, filteredRoutes, classifyQuery, clearSelection } from './map-state.js';
import { routeDifficultyText, mapText as t } from './map-text.js';
import { tr } from './i18n.js';

// Compare instants before formatting; API order and timezone offsets need not match chronology.
export function mapUpdatedSummary(stations, fallback) {
  const times = stations.map(station => station.fetched_at).filter(value => value && Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  if (!times.length) return formatUpdated(fallback);
  return Date.parse(times[0]) === Date.parse(times.at(-1)) ? formatUpdated(times[0])
    : `${formatUpdated(times[0])} – ${formatUpdated(times.at(-1))}`;
}

export function createMapPanel({ document: doc, onRoute, onClear, onSearch, linkContext = () => ({}) }) {
  const element = id => doc.getElementById(`map-${id}`);
  const text = (tag, value, className) => {
    const node = doc.createElement(tag); node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  const entry = (label, value) => { const node = text('div', ''); node.append(text('dt', label), text('dd', formatValue(value))); return node; };
  const volumeEntry = (label, row, zip = false) => {
    const value = zip ? zipVolume(row) : routeVolume(row);
    const node = entry(label, formatNumber(value, 0));
    decorateVolume(node.children[1], value, zip ? row.zip_volume_source : row.total_volume_source, zip ? row.zip_volume_report_date : row.total_volume_report_date, zip);
    return node;
  };
  const difficultyEntry = (label, value) => {
    const node = entry(label, routeDifficultyText(value));
    const level = difficultyLevel(value);
    if (level) node.children[1].className = `difficulty system-difficulty pc-grade-${level.toLowerCase()}`;
    return node;
  };
  const profileLink = params => {
    const link = text('a', tr('查看档案', 'View Profile'), 'map-profile-link');
    link.setAttribute('href', pageLink('/', { ...linkContext(), ...params }));
    return link;
  };
  let data, routeColors, groupColors, selection = clearSelection(), colorMode = 'route', focusStation = null, dsp = null, legendFilter = null, legendIndex = null;
  const search = element('search');
  const coverageToggle = element('coverage-toggle'), coveragePanel = element('coverage-panel');
  function setCoverageOpen(open) {
    if (!coveragePanel) return;
    coveragePanel.hidden = !open;
    coverageToggle.setAttribute('aria-expanded', String(open));
  }
  coverageToggle?.addEventListener('click', () => setCoverageOpen(coveragePanel.hidden));
  function syncCoverageControl() {
    if (!coverageToggle) return;
    const value = element('coverage').textContent;
    const label = (!value || value === '—') ? t.coverageToggle : t.coverageToggleValue(value);
    coverageToggle.setAttribute('aria-label', label); coverageToggle.setAttribute('title', label);
    element('coverage-dot').hidden = element('conflicts-details').hidden;
  }
  // These overlays live outside Leaflet; keep wheel and pointer events local.
  for (const id of ['detail-card', 'coverage-control']) {
    const node = element(id);
    for (const type of ['wheel', 'click', 'dblclick', 'pointerdown'])
      node?.addEventListener(type, event => event.stopPropagation());
  }

  function renderRoutes() {
    const query = search.value || '', classified = classifyQuery(query);
    const { matches } = filteredRoutes(data?.routes || [], query, focusStation, dsp, legendFilter ? route => legendIndex.matchesRoute(route, legendFilter) : null);
    element('route-items').replaceChildren();
    element('no-match').hidden = matches.length !== 0;
    element('no-match').textContent = legendFilter ? t.filteredNoMatch : t.noMatch;
    element('search-hint').hidden = !classified.zipHint;
    const dspGroups = new Map();
    if (colorMode === 'dsp') for (const route of matches) {
      const key = dspColorKey(route.dsp_name);
      if (!dspGroups.has(key)) dspGroups.set(key, { routes: [], zips: 0 });
      const group = dspGroups.get(key); group.routes.push(route); group.zips += route.zip_count;
    }
    const sortedGroups = [...dspGroups].sort((a, b) => b[1].zips - a[1].zips || String(a[0]).localeCompare(String(b[0])));
    const groups = colorMode !== 'dsp' && !focusStation && data?.stations;
    const ordered = colorMode === 'dsp' ? sortedGroups.flatMap(([, group]) => group.routes.sort((a, b) => compareRouteName(a.route_name, b.route_name)))
      : groups ? data.stations.flatMap(station => matches.filter(route => route.station === station.code)) : matches;
    const scoped = (data?.routes || []).filter(route => (!focusStation || route.station === focusStation) && (!dsp || route.dsp_name === dsp));
    const volumes = ordered.map(routeVolume).filter(value => typeof value === 'number' && Number.isFinite(value));
    element('route-count').textContent = legendFilter ? t.filteredRouteCount(ordered.length, scoped.length, volumes.length ? formatNumber(volumes.reduce((sum, value) => sum + value, 0), 0) : '—') : t.routeCount(ordered.length);
    let previous;
    for (const route of ordered) {
      if (colorMode === 'dsp' && previous !== dspColorKey(route.dsp_name)) {
        previous = dspColorKey(route.dsp_name);
        const heading = text('h3', '', 'map-dsp-group');
        const swatch = text('span', '', 'map-swatch'); swatch.style.backgroundColor = modeColor(route, colorMode, routeColors, groupColors);
        heading.append(swatch, text('span', t.dspRouteGroup(previous ?? t.unassignedDsp, dspGroups.get(previous).routes.length)));
        element('route-items').append(heading);
      }
      if (groups && previous !== route.station) { element('route-items').append(text('h3', route.station)); previous = route.station; }
      const button = text('button', ''); button.type = 'button'; button.className = colorMode === 'price' ? 'map-route map-route--price' : 'map-route';
      button.setAttribute('aria-pressed', String(selection.route !== null && selection.route.route_id === route.route_id));
      const swatch = text('span', '', colorMode === 'price' ? 'map-swatch map-swatch--price' : 'map-swatch'); swatch.style.backgroundColor = modeColor(route, colorMode, routeColors, groupColors);
      const hasStationPrefix = route.station != null && route.route_name != null && String(route.route_name).startsWith(String(route.station));
      const name = query && !focusStation && !groups && !(colorMode === 'dsp' && hasStationPrefix)
        ? route.station + ' · ' + route.route_name : route.route_name;
      const owner = formatValue(route.dsp_name), pph = formatNumber(route.pph, 2, 2), volume = formatNumber(routeVolume(route), 0);
      const info = text('span', '', 'map-route-info');
      const ownerLine = text('span', owner + ' · ' + t.pph + ' ', 'map-route-owner');
      ownerLine.append(text('span', pph, 'map-route-pph'));
      info.append(text('span', name, 'map-route-title'), ownerLine);
      const metrics = text('span', '', 'map-route-values');
      const volumeValue = text('span', volume, 'map-route-pickup');
      decorateVolume(volumeValue, routeVolume(route), route.total_volume_source, route.total_volume_report_date);
      metrics.append(volumeValue, text('small', t.pieceUnit));
      const level = difficultyLevel(route.route_difficulty);
      const price = formatPriceRange(route.current_first_0_1lb_price_min, route.current_first_0_1lb_price_max).replace('–$', '–');
      const badge = colorMode === 'price' ? text('span', price, 'map-route-price') : text('span', level || '—', `map-route-difficulty ${gradeClass(level)}`);
      button.setAttribute('aria-label', name + ', DSP ' + owner + ', ' + route.zip_count + ' ZIP, ' + t.pph + ' ' + pph + ', ' + t.routePickupVolume + ' ' + volume + ' ' + t.pieceUnit + ', ' + (colorMode === 'price' ? t.firstPrice + ' ' + price : t.routeDifficulty + ' ' + (level || '—')));
      button.append(swatch, info, metrics, badge);
      button.addEventListener('click', () => onRoute(route.route_id)); element('route-items').append(button);
    }
    renderVolumeNote(element('volume-note'), ordered, row => row.total_volume_source);
  }
  search.addEventListener('input', () => { renderRoutes(); return onSearch(search.value || '', false); });
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault(); return onSearch(search.value || '', true);
  });
  element('clear').addEventListener('click', onClear);
  function applySelection(next) {
    selection = next; renderRoutes();
    if (element('detail-card')) element('detail-card').hidden = !next.route && !next.zip;
    if (next.route) [...element('route-items').children].find(row => row.getAttribute?.('aria-pressed') === 'true')?.scrollIntoView?.({ block: 'nearest' });
    element('clear').disabled = !next.route && !next.zip;
    element(next.zip ? 'zip-heading' : 'summary-heading').append(element('clear'));
    element('summary').replaceChildren();
    element('summary-panel').hidden = !next.route;
    const route = next.route && (data?.routes.find(row => row.route_id === next.route.route_id) || next.route);
    if (route) {
      const name = text('h3', formatValue(route.route_name), 'map-route-name');
      const owner = text('p', `${t.station} ${formatValue(route.station)} · ${t.dsp} ${formatValue(route.dsp_name)}`);
      const metrics = text('dl', '', 'map-summary-metrics');
      const count = entry(t.zipCount, formatNumber(route.zip_count, 0));
      count.append(text('small', t.mapped(formatValue(route.mapped_count))));
      metrics.append(count, volumeEntry(t.pickupVolume, route), entry(t.pph, formatNumber(route.pph, 2, 2)), difficultyEntry(t.routeDifficulty, route.route_difficulty));
      element('summary').append(name, owner, metrics);
      metrics.append(entry(t.firstPrice, formatPriceRange(route.current_first_0_1lb_price_min, route.current_first_0_1lb_price_max)));
      if (route.quoted_zip_count > 0) {
        const button = text('button', t.priceDetail, 'price-detail-button'); button.type = 'button';
        button.addEventListener('click', () => openPriceDetail(route, button, { highlightZip: next.zip?.postal_code }));
        element('summary').append(button);
      }
      element('summary').append(profileLink({ station: route.station, route: route.route_id }));
      if (route.mapped_count === 0) element('summary').append(text('p', t.noMapped));
      if (colorMode === 'difficulty') {
        element('summary').append(text('p', route.zip_detail?.status === 'available'
          ? t.detailAvailable(route.zip_detail.zip_count, route.zip_detail.fetched_at) : t.missingDetail));
      }
      element('summary').append(text('p', `${t.updated} ${formatUpdated(next.zip?.fetched_at || (data?.stations?.find(station => station.code === route.station)?.fetched_at || data?.fetched_at))}`, 'map-summary-updated'));
    }
    element('selection').replaceChildren();
    element('zip-panel').hidden = !next.zip;
    if (next.zip) {
      const zip = next.zip;
      const heading = text('div', '', 'map-zip-title');
      heading.append(text('strong', formatValue(zip.postal_code), 'map-zip-number'), text('span', t.statuses[zip.status], 'map-badge'));
      if (zip.status === 'covered_no_boundary') heading.append(text('span', t.statuses.no_boundary, 'map-badge'));
      const metrics = text('dl', '', 'map-zip-metrics');
      metrics.append(entry(t.experiencedPph, formatNumber(zip.experienced_pph, 2, 2)), volumeEntry(t.pickupDaily, zip, true), entry(t.dsp, zip.dsp_name), difficultyEntry(t.zipDifficulty, zip.zip_difficulty));
      const info = text('dl', '', 'map-zip-info');
      if (zip.status !== 'multi_station') metrics.append(entry(t.firstPrice, formatPrice(zip.current_first_0_1lb_price)));
      element('selection').append(heading, metrics);
      if (!next.route) { info.append(entry(t.station, zip.station)); element('selection').append(info); }
      if (zip.status === 'multi_station') {
        const owners = text('ul', '', 'map-zip-owners');
        for (const owner of zip.owners) owners.append(text('li', owner.station + ' · ' + owner.route_name + ' · ' + formatPrice(owner.current_first_0_1lb_price)));
        element('selection').append(owners);
      }
      if (zip.status !== 'multi_station' && next.route) element('selection').append(profileLink({ station: next.route.station, zip: zip.postal_code }));
      if (t.zipNotes[zip.status]) element('selection').append(text('p', t.zipNotes[zip.status], 'snapshot'));

    }
  }
  function searchStatus(state, value = '') {
    element('search-message').textContent = value;
    element('search-message').className = state === 'error' ? 'map-error' : 'snapshot';
    element('search-message').setAttribute('role', state === 'error' ? 'alert' : 'status');
  }
  function clear() {
    data = null; search.disabled = true;
    element('conflicts-details').hidden = true; element('conflicts-details').open = false; element('conflicts').replaceChildren();
    applySelection(clearSelection());
    element('no-match').hidden = true; searchStatus('success');
    element('coverage').textContent = '—'; element('coverage-count').textContent = '';
    element('missing').replaceChildren(); element('missing-details').open = false;
    element('missing-title').textContent = t.missingTitle(0);
    element('missing-empty').hidden = true; element('regenerate').hidden = true;
    if (element('station-times')) element('station-times').textContent = '';
    syncCoverageControl();
    element('source').textContent = ''; element('updated').textContent = '—'; element('updated').removeAttribute('title');
    if (element('updated').closest?.('.snapshot')) {
      element('updated').closest('.snapshot').title = `DMS 快照，非实时数据 · ${element('updated').textContent}`;
      if (tr(false, true)) element('updated').closest('.snapshot').title = `${t.snapshot} · ${element('updated').textContent}`;
    }
  }
  function render(next, { focusStation: focus = null, routeColors: colors, groupColors: groups } = {}) {
    routeColors = colors; groupColors = groups;
    data = next; focusStation = focus;
    const scoped = focus ? next.routes.filter(route => route.station === focus) : next.routes;
    const missing = focus ? next.missing.filter(row => row.station === focus) : next.missing;
    const coverage = focus ? { total: scoped.reduce((sum, row) => sum + row.zip_count, 0), mapped: scoped.reduce((sum, row) => sum + row.mapped_count, 0), missing: missing.length, missing_no_zcta: missing.filter(row => row.reason === 'no_zcta').length, missing_not_checked: missing.filter(row => row.reason === 'not_checked').length } : next.coverage; search.disabled = false;
    const conflicts = data.cross_station_conflicts || [];
    element('conflicts-details').hidden = conflicts.length === 0; element('conflicts-details').open = false;
    element('conflicts-title').textContent = t.crossStation; element('conflicts').replaceChildren();
    for (const conflict of conflicts) element('conflicts').append(text('li', `${conflict.postal_code} · ${conflict.stations.join(' / ')}`));
    const { total, mapped, missing_no_zcta, missing_not_checked } = coverage;
    element('coverage').textContent = total > 0 ? `${(mapped / total * 100).toFixed(2)}%` : '—';
    element('coverage-count').textContent = t.coverageCount(mapped, total);
    syncCoverageControl();
    element('regenerate').hidden = false;
    element('regenerate').textContent = t.missingCount(missing_no_zcta, missing_not_checked);
    element('regenerate').className = missing_not_checked > 0 ? 'map-warning' : '';
    element('source').textContent = t.boundaries(data.boundary_source.dataset, data.boundary_source.vintage);
    const times = data.stations?.filter(station => !focus || station.code === focus) || [];
    element('updated').textContent = formatTopUpdated(times.some(station => Number.isFinite(Date.parse(station.fetched_at))) ? times.map(station => station.fetched_at) : data.fetched_at);
    const detail = element('station-times');
    if (detail) detail.textContent = times.length ? times.map(station => station.code + ' ' + formatUpdated(station.fetched_at)).join(' · ') : formatUpdated(data.fetched_at);
    element('updated').removeAttribute('title');
    if (element('updated').closest?.('.snapshot')) { const snapshot = element('updated').closest('.snapshot'); snapshot.title = `${t.snapshot} · ${mapUpdatedSummary(times, data.fetched_at)}`; snapshot.setAttribute?.('aria-label', snapshot.title); }
    element('missing-title').textContent = t.missingTitle(coverage.missing);
    element('missing-details').open = false; element('missing').replaceChildren();
    for (const row of missing) {
      const tr = text('tr', ''); tr.append(text('td', row.postal_code), text('td', row.station), text('td', row.route_name),
        text('td', row.reason === 'no_zcta' ? t.noZcta : t.notChecked)); element('missing').append(tr);
    }
    element('missing-empty').hidden = missing.length !== 0; renderRoutes();
  }
  function setColorMode(mode) {
    const changed = colorMode !== mode; colorMode = mode; applySelection(selection);
    if (changed && !selection.route) doc.querySelector('.map-route-panel').scrollTop = 0;
  }
  function setLegendFilter(filter, index) { legendFilter = filter; legendIndex = index; renderRoutes(); }
  function setDsp(value) { dsp = value; renderRoutes(); }
  function closeCoverage() {
    if (!coveragePanel || coveragePanel.hidden) return false;
    setCoverageOpen(false); coverageToggle.focus(); return true;
  }
  function refreshLanguage() {
    const nodes = [doc.querySelector('.map-route-panel'), element('routes'), element('detail-card')].filter(Boolean);
    const positions = nodes.map(node => [node, node.scrollTop, node.scrollLeft]);
    const details = [element('conflicts-details'), element('missing-details')].map(node => [node, node.open, node.hidden]);
    const active = doc.activeElement;
    const routeIndex = [...element('route-items').children].indexOf(active);
    if (data) {
      render(data, { focusStation, routeColors, groupColors });
      applySelection(selection);
    } else clear();
    for (const [node, open, hidden] of details) { node.open = open; node.hidden = hidden; }
    for (const [node, top, left] of positions) { node.scrollTop = top; node.scrollLeft = left; }
    if (routeIndex >= 0) element('route-items').children[routeIndex]?.focus?.({ preventScroll: true });
    else if (active && doc.activeElement !== active && active.isConnected) active.focus?.({ preventScroll: true });
  }
  return { render, clear, applySelection, searchStatus, setColorMode, setDsp, setLegendFilter, closeCoverage, refreshLanguage };
}
