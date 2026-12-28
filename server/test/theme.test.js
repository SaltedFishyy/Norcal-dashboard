import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolvedStyles, themeValues } from './css-theme.js';

const read = name => readFileSync(new URL(`../../web/${name}`, import.meta.url), 'utf8');
test('theme colours are defined once, used, and separated by role', () => {
  const css = read('styles.css');
  const theme = read('theme.css');
  const blocks = [...theme.matchAll(/:root(?:\[data-theme="light"\])?\s*\{([^}]*)\}/g)];
  assert.equal(blocks.length, 2);
  const declarations = [...blocks[0][1].matchAll(/(--c-[\w-]+):\s*([^;]+);/g)].map(m => m[1]);
  const used = [...css.matchAll(/var\((--c-[\w-]+)\)/g)].map(m => m[1]);
  assert.equal(new Set(declarations).size, declarations.length);
  assert.deepEqual(new Set(used), new Set(declarations));
  const light = [...blocks[1][1].matchAll(/(--c-[\w-]+):\s*([^;]+);/g)].map(m => m[1]);
  assert.equal(new Set(light).size, light.length);
  assert.deepEqual(new Set(light), new Set(declarations.filter(name => !name.startsWith('--c-map-'))));
  assert.doesNotMatch(theme + css, /--c-[a-z-]+-\d+/);
  assert.ok(resolvedStyles('light').includes('stroke: #dde4ed'));
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|(?<![\w-])(?:white|black)(?![\w-])/i);
  const text = new Set([...css.matchAll(/(?:^|[;{])\s*color:\s*var\((--c-[\w-]+)\)/gm)].map(m => m[1]));
  const backgrounds = [...css.matchAll(/(?:^|[;{])\s*background(?:-color)?:\s*var\((--c-[\w-]+)\)/gm)].map(m => m[1]);
  for (const name of backgrounds) assert.ok(!text.has(name), name);
  assert.ok(resolvedStyles().includes('stroke: #1F2A3A'));
});
test('both pages load theme before styles', () => {
  for (const page of ['index.html', 'map.html']) assert.match(read(page), /href="\/theme\.css"[^>]*>\s*<link[^>]*href="\/styles\.css"/);
});

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const rgb = hex.match(/[0-9a-f]{2}/gi).map(v => parseInt(v, 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
test('light theme contrast', () => {
  const values = themeValues('light');
  const check = (foreground, background, minimum = 4.5) => {
    const a = luminance(values.get('--c-' + foreground));
    const b = luminance(values.get('--c-' + background));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert.ok(ratio >= minimum, `${foreground} on ${background}: ${ratio.toFixed(2)}`);
  };
  const grades = ['grade-s', 'grade-a', 'grade-b', 'grade-c', 'grade-d'];
  const common = ['text-default', 'text-body', 'text-strong', 'text-secondary', 'text-muted', 'text-faint', 'text-soft', 'text-accent', 'text-link', 'text-error', 'text-warning', 'text-stale', ...grades];
  for (const bg of ['surface-page', 'surface-panel', 'surface-sidebar', 'surface-dialog', 'surface-row-hover']) for (const fg of common) check(fg, bg);
  for (const bg of ['surface-row-selected', 'surface-selected']) for (const fg of ['text-accent', 'text-muted', 'text-body', ...grades]) check(fg, bg);
  check('text-faint', 'surface-filter');
  for (const [fg, bg] of [['text-tone-easy','surface-tone-easy'], ['text-warning','surface-tone-medium'], ['text-error','surface-tone-hard'], ['text-tone-unknown','surface-tone-unknown'], ['text-chip','surface-chip'], ['text-chip-completed','surface-chip-completed'], ['text-chip-running','surface-chip-running'], ['text-chip-stopped','surface-chip-stopped'], ['text-legend-option','surface-legend-option'], ['text-legend-option','surface-legend-option-hover'], ['text-legend-option-selected','surface-legend-option-selected']]) check(fg,bg);
  for (const fg of ['border-control', 'border-chevron', 'border-focus', 'dot-warning', 'dot-error', 'dot-volume-source-map', 'dot-slider-tick', 'dot-volume-source-profile']) check(fg, 'surface-panel', 3);
});
