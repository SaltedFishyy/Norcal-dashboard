import { resolvedStyles } from './css-theme.js';
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = name => name === 'styles.css' ? resolvedStyles() : readFile(new URL('../../web/' + name, import.meta.url), 'utf8');
test('profile list metric columns are centered with symmetric marker space', async () => {
  const css = await source('styles.css');
  assert.match(css, /\.profile-page \.profile-list-columns span:nth-child\(2\), \.profile-page \.profile-list-columns span:nth-child\(3\) \{ text-align: center; \}/);
  assert.match(css, /\.profile-page \.profile-list-columns span:last-child \{ text-align: center; \}/);
  assert.match(css, /\.profile-page \.profile-route-pickup, \.profile-page \.profile-route-pph \{ text-align: center; font-variant-numeric: tabular-nums; \}/);
  assert.match(css, /\.profile-page \.profile-route-pickup \{ padding-left: 14px; \}/);
  assert.match(css, /\.profile-list-columns \{[^}]*padding-right: calc\(12px \+ var\(--profile-scrollbar, 0px\)\)/);
  assert.match(css, /#profile-routes \{[^}]*scrollbar-gutter: stable/);
  assert.match(css, /@media \(max-width: 750px\) \{\s*\.profile-page \.profile-route-pickup \{ padding-left: 0; padding-right: 0; \}\s*\.profile-page \.profile-route-pickup > \.volume-source \{ top: -10px; transform: none; \}\s*\}/);
});
test('ZIP map links stay in the cell layout with a fixed click target', async () => {
  const css = await source('styles.css');
  assert.match(css, /\.profile-page \.pl-zips td:last-child \{ display: flex; align-items: center; justify-content: center; gap: 6px; \}/);
  const link = css.match(/\.profile-page \.zip-map-link \{([^}]+)\}/)[1];
  assert.doesNotMatch(link, /position:\s*absolute/);
  assert.match(link, /flex: none;[^}]*width: 24px; height: 24px/);
  assert.match(css, /@media \(max-width: 750px\)[^\n]*\.profile-page \.zip-map-link \{ width: 32px; height: 32px; \}/);
});
test('MC-T1b shared difficulty grades and map overlay rules', async () => {
  const { gradeClass } = await import('../../web/difficulty.js');
  for (const [level, color] of [['S', '#C084FC'], ['A', '#F87171'], ['B', '#FACC15'], ['C', '#4ADE80'], ['D', '#4ADE80']]) {
    const suffix = level.toLowerCase();
    assert.equal(gradeClass(level), `pc-grade pc-grade-${suffix}`);
    assert.ok((await source('styles.css')).includes(`.profile-page .pc-grade-${suffix}, .map-page .pc-grade-${suffix} { border-color: ${color}; color: ${color}; font-weight: 600; }`));
  }
  assert.equal(gradeClass(null), 'pc-grade-empty');
  for (const file of ['app.js', 'route-detail.js', 'map-panel.js']) assert.match(await source(file), /gradeClass\(level\)/);
  const css = await source('styles.css');
  assert.match(css, /\.map-page \.map-detail-card #map-summary-panel, \.map-page \.map-detail-card #map-zip-panel \{ background: transparent; border: 0; border-radius: 0; \}/);
  assert.deepEqual(css.split(/\r?\n/).filter(line => line.startsWith('.map-page .map-display-fill')), [
    '.map-page .map-display-fill { display: grid; grid-template-columns: auto minmax(0, 110px) auto; align-items: center; gap: 6px; max-width: 100%; }',
    '.map-page .map-display-fill input { grid-column: 2; grid-row: 1; width: 100%; min-width: 0; margin: 0; }',
    '.map-page .map-display-fill-tick { grid-column: 2; grid-row: 1; justify-self: center; width: 4px; height: 4px; border-radius: 50%; background: #cbd5e1; pointer-events: none; }',
    '.map-page .map-display-fill output { grid-column: 3; grid-row: 1; min-width: 4ch; text-align: right; font-variant-numeric: tabular-nums; }',
  ]);
});
test('PC-T9 volume source and ZIP header styles', async () => {
  const css = await source('styles.css');
  assert.match(css, /\.profile-page \.pc-metric \.pc-volume-source \{ display: block; margin-top: 4px; font-size: 14px; color: var\(--pc-muted\); white-space: nowrap; \}/);
  assert.doesNotMatch(css, /\.profile-page \.pc-metric \.rh-trend:not\(\[hidden\]\) \+ \.pc-volume-source/);
  assert.match(css, /\.profile-page \.pl-zips th:nth-child\(2\) \{ text-align: left; \}/);
});
test('PC-T8 ZIP typography and list header boundaries', async () => {
  const css = await source('styles.css');
  for (const rule of [
    /\.profile-page \.profile-list-columns \{[^}]*background: var\(--pc-panel\); border-bottom: 1px solid var\(--pc-list-divider\)/,
    /\.profile-page #profile-routes \{[^}]*scroll-snap-type: y proximity;/,
    /\.profile-page \.profile-route \{[^}]*scroll-snap-align: start;/,
    /\.profile-page \.pl-zips td \{ height: 56px;/,
    /\.profile-page \.pl-zips td:first-child \{ font-size: var\(--pc-fs-section\); font-weight: 400;/,
    /\.profile-page \.pl-zips td:nth-child\(2\) > span:first-child \{[^}]*font-size: var\(--pc-fs-row\); font-weight: 600; font-variant-numeric: tabular-nums;/,
    /\.profile-page \.pl-zips td:nth-child\(3\), \.profile-page \.pl-zips td:nth-child\(4\) \{ font-size: var\(--pc-fs-section\);/,
    /\.profile-page \.pl-zips \.pl-zip-bar-track \{ height: 8px; border-radius: 4px;/,
    /\.profile-page \.pc-grade, \.map-page \.pc-grade \{[^}]*width: 28px; height: 28px;/,
    /\.profile-page \.pc-grade, [^}]*font-size: var\(--pc-fs-body\);/,
  ]) assert.match(css, rule);
});
test('profile typography keeps title, metrics and station headings distinct', async () => {
  const css = await source('styles.css');
  for (const rule of [
    /\.profile-page #detail-title \{ font-size: var\(--pc-fs-title\); font-weight: 600;/,
    /\.profile-page \.pc-metric dd \{[^}]*font-size: var\(--fs-22\); font-weight: 600;/,
    /\.profile-page \.pc-metric-key dd \{ font-size: var\(--pc-fs-key\);/,
    /\.profile-page \.pc-metric \.price-link \{[^}]*font: inherit;/,
    /\.profile-page \.profile-station-group \{[^}]*font-size: var\(--pc-fs-section\); font-weight: 600;/,
    /\.profile-page \.pl-zips h3, \.profile-page \.pl-overview-trend h3 \{ font-size: var\(--pc-fs-section\); font-weight: 600;/,
  ]) assert.match(css, rule);
});
test('PC-T7 status and snapshot styles stay scoped to profile', async () => {
  const css = await source('styles.css');
  assert.match(css, /\.profile-page #data-status > p:not\(:empty\) \{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis/);
  assert.match(css, /\.profile-page #data-status > p:not\(:empty\)::before \{[^}]*width: 8px; height: 8px;[^}]*#F5B544/);
  assert.match(css, /#data-status:hover > p, \.profile-page #data-status:focus-within > p/);
  assert.match(css, /@container \(max-width: 310px\)/);
  assert.match(css, /\.profile-toolbar label, \.map-toolbar > label > span\) \{ position: absolute;[^}]*clip: rect\(0, 0, 0, 0\)/);
  assert.match(css, /field-sizing: content/);
});
test('PL-T5 explicit metric classes and scheme B rules', async () => {
  const css = await source('styles.css');
  const app = await source('app.js');
  assert.doesNotMatch(app, /difficultyColor/);
  const pc = css.split('/* PC */')[1];
  // PC-I replaces PC-H row and grade dimensions and PC-G font sizes.
  for (const value of ['height: 76px', 'width: 28px; height: 28px', '--pc-fs-small: 14px', '--pc-fs-body: 15px', '--pc-fs-section: 17px', '--pc-fs-row: 19px', '--pc-fs-title: 26px', '--pc-fs-key: 52px', '--pc-list-divider: #253244', '--pc-row-text: #f1f4f8', '--pc-row-pph: #b4bfcd', '--pc-row-selected: #12302f', 'inset 3px 0 var(--pc-accent)', 'grid-template-columns: 1.25fr 1.25fr 1fr 1fr 1fr 1fr', 'table-layout: fixed', 'max-width: 1280px']) assert.ok(pc.includes(value), value);
  assert.match(pc, /\.profile-route \{[^}]*border-bottom: 1px solid var\(--pc-list-divider\)/);
  assert.match(pc, /\.profile-route\.zip-target-row \{[^}]*border-bottom-color: transparent; border-radius: 8px/);
  assert.doesNotMatch(css.split('\n').filter(line => line.startsWith('.profile-page')).join('\n'), /13px/);
  const detail = await source('route-detail.js');
  assert.doesNotMatch(detail, /difficultyColor|pl-metric-key/);
  assert.match(pc, /font-size: var\(--pc-fs-key\)/); // PC-G replaces 56px.
  assert.match(pc, /--pc-metric-border: #243041/);
  // PC-I replaces PC-H's fixed list font sizes with the new scale.
  for (const rule of [/\.profile-route-title \{[^}]*font-size: var\(--pc-fs-row\); font-weight: 600/, /\.profile-route-owner \{[^}]*var\(--pc-faint\); font-size: var\(--pc-fs-body\)/, /\.profile-route-pph \{[^}]*font-size: var\(--pc-fs-section\); font-weight: 400/, /\.profile-route:focus-visible/, /th:nth-child\(1\) \{ width: 16%/, /th:nth-child\(3\) \{ width: 12%/, /th:nth-child\(4\) \{ width: 14%/, /th:nth-child\(5\) \{ width: 12%/]) assert.match(pc, rule);
  assert.doesNotMatch(css, /\.pl-metric:nth-child|\.profile-route-values > span:(?:first|last)-child/);
  assert.doesNotMatch(css, /\.pl-metric|\.pl-card\b|\.pl-trend-charts|\.profile-route-(?:swatch|volume|values)\b|\.profile-sort button|#detail-swatch|width:\s*52px/);
});
test('PC-T1a both pages share the subdued switch and retain accessible headings', async () => {
  const css = await source('styles.css');
  for (const suffix of ['', ' a', ' a[aria-current="page"]', ' a:not([aria-current]):hover']) {
    const selector = '.profile-page .page-nav' + suffix + ', .map-page .page-nav' + suffix + ' {';
    assert.equal(css.split(selector).length, 2, 'one shared rule: ' + suffix);
    const start = css.indexOf(selector), rule = css.slice(start, css.indexOf('}', start));
    if (suffix === ' a[aria-current="page"]') {
      for (const value of ['background: #2a3647', 'color: #f1f4f8', 'font-weight: 600', 'box-shadow: none']) assert.ok(rule.includes(value));
    }
  }
  for (const file of ['index.html', 'map.html']) assert.match(await source(file), /<h1 class="sr-only"[^>]*>线路(?:档案|地图)<\/h1>/);
  assert.match(await source('map.html'), /<h1 class="sr-only" data-map-text="title">/);
});


test('ML-T4 scheme B list values have one rule shared by both pages', async () => {
  const css = await source('styles.css');
  for (const suffix of ['title', 'owner', 'pph', 'pickup']) {
    assert.match(css, new RegExp('\\.map-page \\.map-route-' + suffix));
  }
  assert.match(css, /\.map-page \.map-route \.map-route-difficulty/);
  // PC-H separates the shared rule to keep map styling unchanged.
  assert.match(css, /\.map-page \.map-route \{[^}]*min-height: 76px/);
  const panel = await source('map-panel.js');
  assert.ok(panel.includes("text('span', pph, 'map-route-pph')"));
  assert.ok(panel.includes("text('span', volume, 'map-route-pickup')"));
  assert.match(panel, /ownerLine\.append\(text\('span', pph, 'map-route-pph'\)\)/);
  assert.match(panel, /decorateVolume\(volumeValue,[\s\S]*?metrics\.append\(volumeValue, text\('small', t\.pieceUnit\)\)/);
  assert.doesNotMatch(panel, /map-route-metric/);
  assert.match(css, /\.map-page \.map-route-pickup \{ font-size: 26px; font-weight: 700/);
  assert.match(css, /\.route-labels--disabled \{ visibility: hidden; \}/);
});

test('PC-T1a profile palette, panels and toolbar use the approved dimensions', async () => {
  const css = (await source('styles.css')).split('/* PC */')[1].split('/* ML-P2')[0];
  // PC-G replaces the previous text, number, secondary and label colors.
  for (const value of ['--pc-page: #111824', '--pc-panel: #161f2d', '--pc-filter: #172131', '--pc-text: #e6eaf0', '--pc-muted: #97a3b4', '--pc-faint: #8e9bae', '--pc-row-border: #1f2a3a', '--pc-divider: #2e3b52', '--pc-selected: #1e2b3c', '--pc-selected-text: #5eead4', '--pc-accent: #2dd4bf', 'margin: 4px 28px 28px', 'gap: 20px', 'flex-basis: 440px', 'padding: 24px 28px']) assert.ok(css.includes(value), value);
});

test('MC-T1c shared topbar groups visible filters', async () => {
  const css = await source('styles.css');
  assert.match(css, /:is\(\.profile-page \.profile-topbar, \.map-page \.map-heading\) \{[^}]*min-height: 64px/);
  assert.match(css, /:is\(\.profile-toolbar > div, \.map-toolbar > label\):not\(\[hidden\]\) \{[^}]*height: 36px;[^}]*inset 1px 0 #243041/);
  assert.match(css, /:not\(\[hidden\]\):not\(:has\(~ :not\(\[hidden\]\)\)\) \{ border-radius: 0 10px 10px 0/);
  assert.match(css, /@supports not \(field-sizing: content\)/);
  assert.doesNotMatch(css, /data:image/i);
  assert.match(css, /:is\(\.profile-toolbar > div, \.map-toolbar > label\)::after \{[^}]*border-right: 1\.5px solid #8e9bae;[^}]*border-bottom: 1\.5px solid #8e9bae;[^}]*pointer-events: none/);
});

test('PC-T4 profile dot and controls retain accessible text and typography', async () => {
  const css = await source('styles.css');
  const overrides = css.split('/* PC-G typography overrides for the profile page. */')[1];
  const rule = selector => overrides.split(selector + ' {')[1].split('}')[0];
  const dot = rule('.profile-page .volume-source');
  for (const value of ['width: 10px', 'height: 10px', 'overflow: hidden', 'white-space: nowrap', 'text-indent: 100%', 'font-size: var(--pc-fs-small)']) assert.ok(dot.includes(value), value);
  assert.doesNotMatch(dot, /font-size:\s*0|display:\s*none|visibility:\s*hidden/);
  assert.match(rule('.profile-page .volume-source::after'), /position: absolute/);
  assert.match(css, /\.profile-page \.pl-zips td:nth-child\(2\) > span:first-child \{ display: inline-block; width: 62px; text-align: right; \}/);
  assert.match(css, /\.profile-page \.pl-zips td:nth-child\(2\) \.pl-zip-bar-track \{ width: calc\(100% - 70px\); margin: 0 0 0 8px; \}/);
  for (const page of ['profile', 'map']) assert.match(css, new RegExp(`\\.${page}-page \\.volume-source--mixed::after \\{[^}]*border: 1\\.5px solid [^;]+; background: transparent`));
  for (const container of ['.profile-page .profile-route-pickup', '.profile-page .pl-zips td:nth-child(2) > span:first-child', '.map-page .map-route-pickup']) {
    assert.ok(css.includes(`${container} { position: relative; padding-right: 14px; }`) || css.includes(`${container},`) && css.includes('position: relative; padding-right: 14px;'));
    assert.ok(css.includes(`${container} > .volume-source`));
  }
  assert.match(css, /\.map-page \.map-route-pickup > \.volume-source \{ position: absolute; right: 0; top: 50%; margin-left: 0; transform: translateY\(-50%\); \}/);
  assert.match(overrides, /\.profile-page \.pl-zips th:first-child[^{}]*\{ font-weight: 400;/);
  assert.match(overrides, /\.profile-page \.pc-trend-controls button\[aria-pressed\] \{ font-size: var\(--pc-fs-body\);/);
});
