import test from 'node:test';
import assert from 'node:assert/strict';
import { Element } from './route-map-web.test.js';
import { setLanguage } from '../../web/i18n.js';
import { createWarehousePanel } from '../../web/warehouse-panel.js';
import { createWarehouseLayer } from '../../web/warehouse-layer.js';
const nodes = node => [node, ...node.children.flatMap(nodes)];
const find = (node, tag, text) => nodes(node).find(n => n.tagName === tag && (text === undefined || n.textContent === text));
const response = data => ({ ok: true, json: async () => data });
test('warehouse panel switches cached list and preserves an unfinished form without requests', async t => {
  t.after(() => setLanguage('zh'));
  const entry = new Element(), pageNotice = new Element(), doc = { body: new Element(), getElementById: id => id === 'map-warehouse-notice' ? pageNotice : entry, createElement: tag => new Element(tag) };
  const calls = [], districts = [{ id: 'd', name_zh: '\u7247\u533a', name_en: 'District One', stations: [] }];
  const row = { id: '1', district_id: 'd', district_name_zh: '\u7247\u533a', address: '123 Main', station_id: null };
  const panel = createWarehousePanel({ document: doc, getDistricts: () => districts, getCurrentDistrict: () => 'd', fetch: async (url, options) => { calls.push({url, options}); return response(url === '/api/capabilities' ? {warehouse_write: true} : {warehouses: [row]}); } });
  await panel.open(); const dialog = doc.body.children[0];
  find(dialog, 'button', '\u6dfb\u52a0\u4ed3\u5e93').listeners.click();
  const address = nodes(dialog).find(n => n.name === 'address'); address.value = '123 Main';
  const before = calls.length;
  setLanguage('en'); panel.refreshLanguage();
  assert.equal(calls.length, before); assert.equal(address.value, '123 Main');
  assert.ok(nodes(dialog).some(n => n.textContent === 'District One'));
  assert.ok(find(dialog, 'button', 'Save'));
  setLanguage('zh'); panel.refreshLanguage();
  assert.ok(find(dialog, 'button', '\u6dfb\u52a0\u4ed3\u5e93')); assert.equal(address.value, '123 Main');
});
test('warehouse layer relabels an open popup without changing markers or requesting', async t => {
  t.after(() => setLanguage('zh'));
  const doc = {createElement: tag => new Element(tag)}, markers = [], controls = [], map = {createPane: () => ({style:{}}), removeLayer() {}};
  const L = {divIcon: () => ({createIcon: () => new Element()}), control: () => ({addTo() {controls.push(this.onAdd());}}), marker: (_point, options) => { const marker = {options, node: new Element(), bindPopup(p) {this.popup=p; return this;}, addTo() {markers.push(this); return this;}, getElement() {return this.node;}, setPopupContent(p) {this.popup=p;}}; return marker; }};
  let count = 0; const layer = createWarehouseLayer({leaflet:L, map, document:doc, getDistricts: () => [{id:'d', name_zh:'\u7247\u533a', name_en:'District One'}], fetch: async () => {count++; return response({warehouses:[{id:'1',district_id:'d',address:'123 Main',latitude:1,longitude:2}]});}});
  await layer.load('d'); const marker=markers[0], original=marker.options.title;
  setLanguage('en'); layer.refreshLanguage();
  assert.equal(count,1); assert.equal(markers.length,1); assert.ok(nodes(marker.popup).some(n => n.textContent === 'District One')); assert.notEqual(marker.options.title,original);
  setLanguage('zh'); layer.refreshLanguage(); assert.equal(marker.options.title,original);
});

test('warehouse errors, confirmation, selections and saved notice follow language switches', async t => {
  t.after(() => setLanguage('zh'));
  const entry = new Element(), pageNotice = new Element();
  const doc = { body: new Element(), getElementById: id => id === 'map-warehouse-notice' ? pageNotice : entry, createElement: tag => new Element(tag) };
  const districts = [{ id: 'd', name_zh: '\u7247\u533a', name_en: 'District One', stations: [{ code: 'S1' }] },
    { id: 'other', name_zh: '\u53e6\u4e00\u7247\u533a', name_en: 'District Two', stations: [{ code: 'S2' }] }];
  const calls = [], replies = [];
  const panel = createWarehousePanel({ document: doc, getDistricts: () => districts, getCurrentDistrict: () => 'd',
    fetch: async (url, options) => { calls.push({ url, options }); return replies.shift() || response(url === '/api/capabilities' ? { warehouse_write: true } : { warehouses: [] }); } });
  await panel.open(); const dialog = doc.body.children[0];
  find(dialog, 'button', '\u6dfb\u52a0\u4ed3\u5e93').listeners.click();
  const field = name => nodes(dialog).find(n => n.name === name);
  field('address').value = '123 Main'; field('district_id').value = 'other'; field('district_id').listeners.change(); field('station_id').value = 'S2';
  const save = () => find(dialog, 'form').listeners.submit({ preventDefault() {} });
  const fail = data => ({ ok: false, status: 422, json: async () => data });
  const switchTo = language => { const count = calls.length; setLanguage(language); panel.refreshLanguage(); assert.equal(calls.length, count); };
  replies.push(fail({ error: 'invalid_warehouse', fields: ['address'] })); await save();
  const error = nodes(dialog).find(n => n.className === 'warehouse-error');
  assert.equal(error.textContent, '\u8bf7\u68c0\u67e5\u5b57\u6bb5\uff1aAddress');
  switchTo('en'); assert.equal(error.textContent, 'Check fields: Address');
  assert.equal(field('district_id').value, 'other'); assert.equal(field('station_id').value, 'S2');
  switchTo('zh'); assert.equal(error.textContent, '\u8bf7\u68c0\u67e5\u5b57\u6bb5\uff1aAddress');
  replies.push(fail({ error: 'geocode_unavailable' })); await save(); const chineseError = error.textContent;
  switchTo('en'); assert.equal(error.textContent, 'Location service is temporarily unavailable');
  switchTo('zh'); assert.equal(error.textContent, chineseError);
  const conflict = { error: 'confirmation_required', reasons: ['duplicate_address', 'far_from_district'],
    duplicates: [{ address: '123 Main', district_id: 'other' }], distance_km: 70 };
  replies.push({ ok: false, status: 409, json: async () => conflict }); await save();
  const confirmation = nodes(dialog).find(n => n.className === 'warehouse-confirmation');
  const original = nodes(confirmation).map(n => n.textContent);
  switchTo('en'); assert.ok(find(confirmation, 'button', 'Confirm Save'));
  assert.ok(nodes(confirmation).some(n => n.textContent.includes('70 km')));
  switchTo('zh'); assert.deepEqual(nodes(confirmation).map(n => n.textContent), original);
  switchTo('en');
  replies.push(response({ warehouse: { district_id: 'other' }, warnings: [] }));
  const count = calls.length; await find(confirmation, 'button', 'Confirm Save').listeners.click();
  const writes = calls.slice(count).filter(c => c.options?.method);
  assert.equal(writes.length, 1); assert.equal(writes[0].url, '/api/warehouses'); assert.equal(writes[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(writes[0].options.body), { address: '123 Main', district_id: 'other', station_id: 'S2', confirm: conflict.reasons });
  assert.ok(nodes(dialog).some(n => n.textContent === 'Saved to District Two'));
  switchTo('zh'); assert.ok(nodes(dialog).some(n => n.textContent === '\u5df2\u4fdd\u5b58\u5230 \u53e6\u4e00\u7247\u533a'));
});

test('readonly message switches without requesting', async t => {
  t.after(() => setLanguage('zh'));
  const entry = new Element(), doc = { body: new Element(), getElementById: () => entry, createElement: tag => new Element(tag) };
  let count = 0;
  const panel = createWarehousePanel({ document: doc, getDistricts: () => [], getCurrentDistrict: () => 'd',
    fetch: async url => { count++; return response(url === '/api/capabilities' ? { warehouse_write: false } : { warehouses: [] }); } });
  await panel.open(); const dialog = doc.body.children[0], readonly = nodes(dialog).find(n => n.textContent.includes('\u5f53\u524d\u670d\u52a1\u672a\u5f00\u542f'));
  const original = readonly.textContent, before = count;
  setLanguage('en'); panel.refreshLanguage(); assert.notEqual(readonly.textContent, original); assert.equal(count, before);
  setLanguage('zh'); panel.refreshLanguage(); assert.equal(readonly.textContent, original); assert.equal(count, before);
});

test('language refresh leaves existing focus alone and restores replaced focus without scrolling', async t => {
  t.after(() => setLanguage('zh'));
  const entry = new Element(), doc = { body: new Element(), getElementById: () => entry, createElement: tag => new Element(tag) };
  let focusCalls = 0; entry.focus = () => { focusCalls++; doc.activeElement = entry; }; doc.activeElement = entry;
  const panel = createWarehousePanel({ document: doc, getDistricts: () => [], getCurrentDistrict: () => 'd',
    fetch: async url => response(url === '/api/capabilities' ? { warehouse_write: true } : { warehouses: [{ id: '1', district_id: 'd', address: '123 Main' }] }) });
  assert.equal(focusCalls, 0); await panel.open();
  const dialog = doc.body.children[0], oldButton = find(dialog, 'button', '\u7f16\u8f91');
  doc.activeElement = oldButton;
  const body = find(dialog, 'tbody'), replace = body.replaceChildren.bind(body);
  body.replaceChildren = (...args) => { replace(...args); doc.activeElement = doc.body; };
  const originalCreate = doc.createElement;
  doc.createElement = tag => { const node = originalCreate(tag); node.focus = options => { node.focusOptions = options; doc.activeElement = node; }; return node; };
  setLanguage('en'); panel.refreshLanguage();
  assert.deepEqual(doc.activeElement.focusOptions, { preventScroll: true });
  doc.activeElement = entry; const before = focusCalls; panel.refreshLanguage(); assert.equal(focusCalls, before);
});
