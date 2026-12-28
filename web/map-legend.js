import { palette } from './route-colors.js';
import { difficultyColor } from './difficulty.js';
import { PRICE_COLORS, priceLegend } from './price-scale.js';
import { modeColor, dspColorKey, POLYGON_STYLE } from './map-state.js';
import { mapText as t } from './map-text.js';

export function createMapLegend({ document: doc, onLegendKeys }) {
  const legend = doc.getElementById('map-legend') || doc.createElement('div'), legendTitle = doc.createElement('strong');
  legend.className = 'map-legend'; legend.hidden = true; legend.append(legendTitle);
  const legendStates = [];
  function updateFills(fillPercent) {
    for (const { swatch, rgb, opacity } of legendStates) swatch.style.backgroundColor = `rgba(${rgb.join(', ')}, ${Math.min(1, opacity * fillPercent / 100)})`;
  }
  let focusAfterClear = false;
  function update({ layers, routes = [], colorMode, selection, focusStation, dsp, routeColors, groupColors, fillPercent, filter, counts = new Map() }) {
    const focusedKey = doc.activeElement?.legendKey;
    legendStates.length = 0;
    legend.hidden = layers.length === 0 || colorMode === 'route';
    legend.classList.toggle('map-legend--price', colorMode === 'price');
    legend.replaceChildren(legendTitle);
    if (['price', 'difficulty', 'dsp', 'station'].includes(colorMode)) {
      const keys = filter?.mode === colorMode ? filter.keys : new Set();
      const titleRow = doc.createElement('div'); titleRow.className = 'map-legend-title';
      legendTitle.textContent = colorMode === 'price' ? t.legendPrice : colorMode === 'difficulty' ? t.legendRoute : colorMode === 'dsp' ? t.byDsp : t.byStation;
      titleRow.append(legendTitle);
      if (keys.size) {
        const clear = doc.createElement('button'); clear.type = 'button'; clear.textContent = t.legendClear;
        clear.setAttribute('aria-label', t.legendClearLabel);
        clear.addEventListener('click', () => { focusAfterClear = true; onLegendKeys?.(new Set()); });
        titleRow.append(clear);
      }
      legend.replaceChildren(titleRow);
      if (colorMode === 'difficulty' && selection.route) {
        const note = doc.createElement('div'); note.className = 'map-legend-note';
        note.textContent = t.legendZipNote(selection.route.route_name); legend.append(note);
      }
      const scale = groupColors?.price;
      if (colorMode === 'price' && (!scale || scale.empty)) {
        const message = doc.createElement('div'); message.textContent = t.legendPriceEmpty; legend.append(message);
        focusAfterClear = false; return;
      }
      let items;
      if (colorMode === 'dsp' || colorMode === 'station') {
        const groups = new Map();
        for (const route of routes) {
          if ((focusStation !== null && route.station !== focusStation) || (dsp !== null && route.dsp_name !== dsp)) continue;
          const key = colorMode === 'dsp' ? dspColorKey(route.dsp_name) : route.station ?? null;
          if (!groups.has(key)) groups.set(key, { route, names: new Set() });
          if (route.dsp_name) groups.get(key).names.add(route.dsp_name);
        }
        items = [...groups].sort((a, b) => (counts.get(b[0]) ?? 0) - (counts.get(a[0]) ?? 0)
          || String(a[0] ?? '').localeCompare(String(b[0] ?? ''))).map(([key, group]) => ({ key,
          label: key ?? t.unassignedDsp, color: modeColor(group.route, colorMode, routeColors, groupColors),
          title: [...group.names].sort().join(', ') || t.unassignedDsp }));
      } else {
        items = colorMode === 'price'
          ? priceLegend([...new Set([...counts.keys(), ...keys])].filter(key => key !== 'none' && ((counts.get(key) ?? 0) > 0 || keys.has(key))).map(Number))
          : ['S', 'A', 'B', 'C', 'D'].map((key, index) => ({ key, color: difficultyColor(key), label: t.legendItems[index] }));
        if ((counts.get('none') ?? 0) > 0 || keys.has('none')) items.push({ key: 'none',
          color: colorMode === 'price' ? PRICE_COLORS.none : difficultyColor(null),
          label: colorMode === 'price' ? t.legendNoPrice : t.legendItems[5] });
      }
      const grid = doc.createElement('div'); grid.className = `map-legend-options map-legend-options--${colorMode}`; legend.append(grid);
      let focusTarget = null;
      for (const item of items) {
        const count = counts.get(item.key) ?? 0, selected = keys.has(item.key);
        const button = doc.createElement(colorMode === 'station' && focusStation !== null ? 'div' : 'button'), swatch = doc.createElement('span'), label = doc.createElement('span'), number = doc.createElement('span');
        const isButton = button.tagName.toLowerCase() === 'button';
        if (isButton) { button.type = 'button'; button.legendKey = item.key; button.disabled = !count && !selected; }
        if (item.title && (colorMode === 'dsp' || colorMode === 'price')) button.title = item.title;
        button.style.setProperty('--legend-color', item.color);
        if (isButton) { button.setAttribute('aria-pressed', String(selected)); button.setAttribute('aria-label', t.legendOption(item.label, count)); }
        swatch.className = 'map-swatch'; swatch.style.backgroundColor = item.color;
        label.textContent = item.label; number.className = 'map-legend-count'; number.textContent = String(count);
        button.append(swatch, label, number); grid.append(button);
        if (isButton) button.addEventListener('click', () => {
          const next = new Set(keys); if (next.has(item.key)) next.delete(item.key); else next.add(item.key);
          onLegendKeys?.(next);
        });
        if (isButton && ((!focusAfterClear && focusedKey === item.key && !button.disabled) || (focusAfterClear && !focusTarget && !button.disabled))) focusTarget = button;
      }
      focusTarget?.focus({ preventScroll: true });
      focusAfterClear = false;
      return;
    }
    legendTitle.textContent = t.byRoute;
    // Count mapped routes independently of sidebar search and the current selection.
    const mappedRoutes = new Set(layers.filter(p => (focusStation === null || p.station === focusStation) && (dsp === null || p.dsp_name === dsp))
      .map(p => p.route_id));
    const summary = doc.createElement('div');
    summary.textContent = t.legendRouteCount(mappedRoutes.size); legend.append(summary);
    const other = focusStation === null ? 'dimmed' : 'outside';
    ['selectedRoute', 'focused', other].forEach((state, index) => {
      const row = doc.createElement('div'), sample = doc.createElement('span'), swatch = doc.createElement('span'), label = doc.createElement('span');
      const style = POLYGON_STYLE[state];
      sample.className = 'map-legend-sample';
      row.className = 'map-legend-state'; swatch.className = 'map-swatch';
      // Separate fill and stroke alpha, as Leaflet does for the operational polygons.
      const fillRgb = palette[0].slice(1).match(/../g).map(value => parseInt(value, 16));
      legendStates.push({ swatch, rgb: fillRgb, opacity: style.fillOpacity });
      updateFills(fillPercent);
      const rgb = style.color.slice(1).match(/../g).map(value => parseInt(value, 16));
      swatch.style.border = `${style.weight}px solid rgba(${rgb.join(', ')}, ${style.opacity})`;
      sample.append(swatch);
      label.textContent = t.legendRouteStates[index]; row.append(sample, label); legend.append(row);
    });
  }
  return { update, updateFills };
}
