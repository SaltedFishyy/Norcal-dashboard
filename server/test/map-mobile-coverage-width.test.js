import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('map coverage control uses available width on narrow screens', async () => {
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.map-page \.map-coverage-control \{ position: absolute;[^}]*left: 10px; bottom: 10px; width: 350px;/);
  assert.match(css, /@media \(max-width: 750px\)\s*\{[^]*?\.map-page \.map-coverage-control \{ position: static; order: 3; width: auto; max-width: none; \}/);
});
