import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('English desktop layout rules are scoped to English', async () => {
  const css = await readFile(new URL('../../web/styles.css', import.meta.url), 'utf8');
  const block = css.split('/* English desktop layout. */');
  assert.equal(block.length, 2);
  const rules = [...block[1].matchAll(/([^{}]+)\{[^{}]*\}/g)];
  assert.ok(rules.length > 0);
  for (const [, selectors] of rules) {
    for (const selector of selectors.trim().split(/,\s*(?![^()]*\))/)) {
      assert.match(selector.trim(), /^:root:lang\(en\)/);
    }
  }
});
