import { infoTip } from './info-tip.js';
import { tr } from './i18n.js';
import { routeVolume, formatNumber, formatUpdated, profileText } from './format.js';
import { difficultyLevel, gradeClass } from './difficulty.js';
import { element } from './dom.js';
import { formatViewDate, pacificDate } from './date-view.js';

const levels = ['S', 'A', 'B', 'C', 'D'];
const finite = value => typeof value === 'number' && Number.isFinite(value);

export function summarizeRows(rows, volumeOf = routeVolume) {
  const calculate = group => {
    const volumes = group.map(volumeOf).filter(finite);
    const eligible = group.filter(row => finite(volumeOf(row)) && volumeOf(row) > 0 && finite(row.pph) && row.pph > 0);
    const weightedVolume = eligible.reduce((sum, row) => sum + volumeOf(row), 0);
    const hours = eligible.reduce((sum, row) => sum + volumeOf(row) / row.pph, 0);
    return { volume: volumes.length ? volumes.reduce((sum, value) => sum + value, 0) : null, pph: hours ? weightedVolume / hours : null };
  };
  const groups = [...levels, ...(rows.some(row => !difficultyLevel(row.route_difficulty)) ? [null] : [])];
  return {
    routes: rows.length,
    zips: new Set(rows.flatMap(row => Array.isArray(row.postal_codes) ? row.postal_codes : []).filter(code => typeof code === 'string' && code !== '')).size,
    ...calculate(rows),
    grades: groups.map(level => {
      const group = rows.filter(row => difficultyLevel(row.route_difficulty) === level);
      return { level, routes: group.length, share: rows.length ? group.length / rows.length : null, ...calculate(group) };
    }),
    volumeRows: rows.filter(row => finite(volumeOf(row))).length,
    sources: Object.fromEntries(['dms', 'mixed'].map(source => [source, rows.filter(row => finite(volumeOf(row)) && row.total_volume_source === source).length])),
  };
}

export function compareSummaries(current, previous) {
  const change = (a, b) => finite(a) && finite(b) && b !== 0 ? a / b - 1 : null;
  return { volume: change(current.volume, previous.volume), pph: change(current.pph, previous.pph), routes: current.routes - previous.routes };
}

export function changeText(change) {
  if (!finite(change)) return null;
  const amount = (Math.abs(change) * 100).toFixed(1);
  return Number(amount) === 0 ? tr('持平', 'No change') : `${change > 0 ? '↑' : '↓'} ${amount}%`;
}

// The caller places title and subtitle in the panel headings and content in #detail-content.
export function renderStationOverview({ title, subtitle, summary, fetchedAt, comparison }) {
  const content = element('div', undefined, 'station-overview');
  const cards = element('dl', undefined, 'pc-metrics so-metrics');
  const notes = {};
  for (const [key, label, value, digits] of [
    ['volume', profileText.volume, summary.volume, 0], ['pph', tr('平均 PPH', 'Average PPH'), summary.pph, 2],
    ['routes', tr('线路数', 'Routes'), summary.routes, 0], ['zips', tr('ZIP 数', 'ZIPs'), summary.zips, 0],
  ]) {
    const card = element('div', undefined, `pc-metric${key === 'volume' || key === 'pph' ? ' pc-metric-key' : ''}`);
    const term = element('dt', label), data = element('dd', formatNumber(value, digits, digits));
    if (key === 'pph') term.title = tr('总单量 ÷ 总工时（按单量加权），缺单量或 PPH 的线路不计入', 'Total Volume ÷ total hours (volume-weighted); routes missing volume or PPH are excluded');
    if (key === 'volume') {
      const count = summary.sources.dms + summary.sources.mixed;
      if (count) {
        const allDms = summary.sources.dms === summary.volumeRows;
        const text = allDms ? tr(`日报不可用，${count} 条线路显示 DMS 领件量。`, `Daily Report unavailable; ${count} ${count === 1 ? 'route shows' : 'routes show'} Pickup Volume (DMS).`) : tr(`${count} 条线路的日报不完整，用 DMS 领件量补足。`, `Daily Report data is incomplete for ${count} ${count === 1 ? 'route' : 'routes'}; Pickup Volume (DMS) fills the gaps.`);
        term.append(infoTip(text, tr('说明：总单量', 'About: Total Volume')));
      }
    }
    card.append(term, data);
    if (key !== 'zips') { notes[key] = element('small', undefined, 'rh-trend'); notes[key].hidden = true; card.append(notes[key]); }
    cards.append(card);
  }
  const section = element('section', undefined, 'pl-zips so-grades');
  section.append(element('h3', tr('难度分布', 'Difficulty Breakdown')));
  const table = element('table'), head = element('thead'), header = element('tr'), body = element('tbody');
  table.append(element('caption', tr('按难度级汇总的线路分布', 'Route distribution by difficulty'), 'sr-only'));
  for (const [label, english] of [['难度级', 'Difficulty'], ['线路数', 'Routes'], ['占比', 'Share'], ['总单量', 'Total Volume'], ['平均 PPH', 'Average PPH']]) {
    const th = element('th', label === '线路数' ? undefined : tr(label, english));
    if (label === '线路数') th.append(element('span', tr(label, english)));
    th.setAttribute('scope', 'col'); header.append(th);
  }
  head.append(header);
  for (const grade of summary.grades) {
    const row = element('tr'), badgeCell = element('td');
    badgeCell.append(element('span', grade.level || tr('未评级', 'Unrated'), gradeClass(grade.level))); row.append(badgeCell);
    const count = element('td'), track = element('span', undefined, 'pl-zip-bar-track'), bar = element('span', undefined, 'pl-zip-bar');
    bar.style.width = `${grade.share === null ? 0 : grade.share * 100}%`; track.setAttribute('aria-hidden', 'true'); track.append(bar);
    count.append(element('span', formatNumber(grade.routes, 0)), track); row.append(count);
    row.append(element('td', grade.share === null ? '—' : `${(grade.share * 100).toFixed(0)}%`), element('td', formatNumber(grade.volume, 0)), element('td', formatNumber(grade.pph, 2, 2)));
    body.append(row);
  }
  table.append(head, body); section.append(table);
  const footer = element('footer', `${profileText.profileUpdated}${tr('：', ': ')}${formatUpdated(fetchedAt)}`, 'pl-updated');
  if (formatUpdated(fetchedAt) !== '—') footer.title = fetchedAt;
  content.append(cards, section, footer);
  const result = { title, subtitle, content, notes };
  updateStationComparison(result, comparison);
  return result;
}

export function updateStationComparison(overview, comparison) {
  const notes = overview.notes;
  for (const note of Object.values(notes)) { note.textContent = ''; note.title = ''; note.hidden = true; }
  if (!comparison) return;
  const date = formatViewDate(comparison.day);
  const title = tr(`两边均使用 DMS 领件量${comparison.excluded?.length ? `；不含 ${comparison.excluded.join('、')}` : ''}`, `Both use Pickup Volume (DMS)${comparison.excluded?.length ? `; excludes ${comparison.excluded.join(', ')}` : ''}`);
  for (const key of ['volume', 'pph']) {
    const change = changeText(comparison[key]);
    if (change === null) continue;
    notes[key].replaceChildren(element('span', `${key === 'volume' ? tr('DMS 领件量 ', 'Pickup Volume (DMS) ') : ''}${change} ·`), element('wbr'), element('span', tr(` 较 ${date}`, ` vs ${date}`)));
    notes[key].title = title; notes[key].hidden = false;
  }
  if (finite(comparison.routes)) {
    const change = comparison.routes === 0 ? tr('不变', 'No change') : tr(`${comparison.routes > 0 ? '+' : ''}${comparison.routes} 条`, `${comparison.routes > 0 ? '+' : ''}${comparison.routes} ${Math.abs(comparison.routes) === 1 ? 'route' : 'routes'}`);
    notes.routes.textContent = tr(`较 ${date} ${change}`, `${change} · vs ${date}`); notes.routes.title = title; notes.routes.hidden = false;
  }
}

// One selection owns the pending request and its cached previous-day rows.
export function createOverviewComparison(fetchProfiles) {
  let key, entry, generation = 0;
  function reset() { key = undefined; entry = undefined; generation++; }
  function load(selection, data, days) {
    const nextKey = JSON.stringify(selection);
    if (key !== nextKey) { reset(); key = nextKey; }
    if (entry) return entry.promise;
    const currentDay = selection.date || days.filter(item => item.has_data).map(item => item.day).sort().at(-1);
    const day = days.filter(item => item.has_data && item.day < currentDay).map(item => item.day).sort().at(-1);
    if (!day) return Promise.resolve(null);
    const stations = data.all ? data.stations : [{ code: selection.station, status: 'ok', fetched_at: data.fetched_at }];
    const eligible = stations.filter(station => station.status === 'ok' && (selection.date || pacificDate(station.fetched_at) === currentDay));
    const token = generation;
    const current = { promise: null, result: null };
    entry = current;
    current.promise = Promise.all(eligible.map(async station => ({ code: station.code, data: await fetchProfiles(station.code, day) })))
      .then(results => {
        if (token !== generation) return null;
        const comparable = results.filter(item => !item.data.empty && item.data.rows.length);
        const codes = new Set(comparable.map(item => item.code));
        current.result = { day, codes, previous: comparable.flatMap(item => item.data.rows), excluded: stations.filter(station => !codes.has(station.code)).map(station => station.code) };
        return current.result;
      }).catch(() => { if (token === generation) entry = undefined; return null; });
    return current.promise;
  }
  function comparison(data, dsp) {
    const result = entry?.result;
    if (!result || !result.codes.size) return null;
    const filter = row => dsp === null || (typeof row.dsp_name === 'string' && row.dsp_name.trim() === dsp);
    const previous = result.previous.filter(filter);
    if (!previous.length) return null;
    const current = data.rows.filter(row => (!data.all || result.codes.has(row.station)) && filter(row));
    const volume = row => row.pickup_volume;
    return { day: result.day, excluded: result.excluded, ...compareSummaries(summarizeRows(current, volume), summarizeRows(previous, volume)) };
  }
  return { reset, load, comparison };
}
