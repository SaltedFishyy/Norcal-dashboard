import { setLanguage } from '../../web/i18n.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarizeRows, compareSummaries, changeText, renderStationOverview, updateStationComparison } from '../../web/station-overview.js';

test('back button styling preserves its hidden state', () => {
  const css = readFileSync(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.profile-page #detail-back \{[^}]*height: 36px;[^}]*border: 1px solid var\(--pc-accent\)/);
  assert.match(css, /\.profile-page #detail-back\[hidden\] \{\s*display: none;/);
});

class Node {
  constructor(tag) { this.tagName = tag; this.children = []; this.style = {}; this.attributes = {}; this.textContent = ''; this.hidden = false; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; this.textContent = nodes.map(node => node.textContent).join(''); }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener() {}
}
const flatten = node => [node, ...node.children.flatMap(flatten)];
const rows = [
  { total_volume: 100, pickup_volume: 90, pph: 20, postal_codes: ['94001', '94002'], route_difficulty: 'A级 难', total_volume_source: 'dms' },
  { total_volume: 300, pickup_volume: 200, pph: 30, postal_codes: ['94002'], route_difficulty: 'B级 中', total_volume_source: 'mixed' },
  { total_volume: null, pph: 0, postal_codes: [], route_difficulty: null },
  { total_volume: 0, pph: null, postal_codes: [], route_difficulty: 'unknown' },
];
test('summaries handle missing values, weighted PPH, levels and ZIPs', () => {
  const result = summarizeRows(rows);
  assert.equal(result.routes, 4); assert.equal(result.zips, 2); assert.equal(result.volume, 400);
  assert.equal(result.pph, 400 / 15); assert.deepEqual(result.sources, { dms: 1, mixed: 1 });
  assert.equal(result.grades.reduce((sum, grade) => sum + grade.routes, 0), result.routes);
  assert.equal(result.grades.at(-1).routes, 2); assert.equal(result.grades[0].volume, null);
  const empty = summarizeRows([]); assert.equal(empty.volume, null); assert.equal(empty.pph, null); assert.equal(empty.grades[0].share, null);
  assert.equal(summarizeRows([{ total_volume: null, pph: 10 }]).volume, null);
  assert.equal(summarizeRows([{ total_volume: 4, pph: 0 }]).pph, null);
});
test('comparison and rounded change text', () => {
  const current = summarizeRows(rows, row => row.pickup_volume), previous = summarizeRows([rows[0]], row => row.pickup_volume);
  assert.equal(compareSummaries(current, previous).routes, 3);
  assert.equal(compareSummaries(current, previous).volume, 290 / 90 - 1);
  assert.equal(compareSummaries(current, { volume: 0, pph: null, routes: 0 }).volume, null);
  assert.equal(changeText(0.007), '↑ 0.7%'); assert.equal(changeText(-0.032), '↓ 3.2%');
  assert.equal(changeText(-0.0001), '持平'); assert.equal(changeText(null), null);
});
test('overview renders English and retains distinct volume labels', t => {
  const original = globalThis.document;
  globalThis.document = { createElement: tag => new Node(tag) };
  t.after(() => { setLanguage('zh'); if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  setLanguage('en');
  const view = renderStationOverview({ summary: summarizeRows([rows[0]]) });
  updateStationComparison(view, { day: '2026-12-22', volume: 0, pph: 0, routes: 1 });
  const nodes = flatten(view.content);
  assert.ok(nodes.some(node => node.textContent === 'Total Volume'));
  assert.ok(nodes.some(node => node.textContent.includes('1 route shows Pickup Volume (DMS)')));
  assert.equal(view.notes.routes.textContent, '+1 route · vs 12/22');
  updateStationComparison(view, { day: '2026-12-24', volume: 0, pph: 0, routes: 0 });
  assert.equal(view.notes.routes.textContent, 'No change · vs 12/24');
  assert.doesNotMatch(flatten(view.content).map(node => node.textContent).join(''), /[：，。；（）、]/u);
  assert.equal(changeText(0), 'No change');
  setLanguage('zh');
  updateStationComparison(view, { day: '2026-12-24', volume: 0, pph: 0, routes: 0 });
  assert.equal(view.notes.routes.textContent, '较 12/24 不变');
});
test('render and update comparison without rebuilding content', t => {
  const original = globalThis.document;
  globalThis.document = { createElement: tag => new Node(tag) };
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  const view = renderStationOverview({ title: '站点', subtitle: 'DSP', summary: summarizeRows(rows), fetchedAt: null });
  const nodes = flatten(view.content);
  assert.ok(nodes.some(node => node.textContent === '2 条线路的日报不完整，用 DMS 领件量补足。'));
  assert.ok(nodes.some(node => node.attributes['aria-label'] === '说明：总单量'));
  assert.ok(!nodes.some(node => node.className === 'so-source'));
  assert.deepEqual(nodes.filter(node => node.className === 'pl-zip-bar').map(node => node.style.width), ['0%', '25%', '25%', '0%', '0%', '50%']);
  assert.ok(nodes.some(node => node.textContent === '未评级'));
  assert.ok(nodes.some(node => node.textContent === '26.67'));
  updateStationComparison(view, { day: '2026-12-22', volume: 0.007, pph: -0.002, routes: 1, excluded: ['OAR01'] });
  assert.equal(view.notes.volume.textContent, 'DMS 领件量 ↑ 0.7% · 较 12/22');
  assert.equal(view.notes.volume.children[0].textContent, 'DMS 领件量 ↑ 0.7% ·');
  assert.equal(view.notes.volume.children[1].tagName, 'wbr');
  assert.equal(view.notes.volume.children[2].textContent, ' 较 12/22');
  assert.equal(view.notes.pph.textContent, '↓ 0.2% · 较 12/22');
  assert.equal(view.notes.routes.textContent, '较 12/22 +1 条');
  assert.match(view.notes.volume.title, /不含 OAR01/);
  updateStationComparison(view, { day: '2026-12-22', volume: 0, pph: null, routes: 0 });
  assert.match(view.notes.volume.textContent, /持平/); assert.equal(view.notes.pph.hidden, true);
  assert.equal(view.notes.routes.textContent, '较 12/22 不变');
  updateStationComparison(view, null); assert.equal(view.notes.volume.hidden, true);
  const dms = renderStationOverview({ summary: summarizeRows([rows[0], rows[2]]) });
  assert.ok(flatten(dms.content).some(node => node.textContent === '日报不可用，1 条线路显示 DMS 领件量。'));
  const fractional = renderStationOverview({ summary: summarizeRows(rows.slice(0, 3)) });
  assert.equal(flatten(fractional.content).filter(node => node.className === 'pl-zip-bar')[1].style.width, `${(1 / 3) * 100}%`);
  const none = renderStationOverview({ summary: summarizeRows([]) });
  assert.ok(!flatten(none.content).some(node => node.className === 'pc-info'));
  assert.ok(flatten(none.content).filter(node => node.className === 'pl-zip-bar').every(node => node.style.width === '0%'));
});


test('overview layout uses its own container width', () => {
  const css = readFileSync(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.station-overview\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(css, /@container\s*\(max-width:\s*680px\)\s*\{\s*\.profile-page\s+\.so-metrics\s*\{\s*grid-template-columns:\s*repeat\(2,/);
});
