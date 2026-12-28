import { readFileSync } from 'node:fs';

export function themeValues(mode = 'dark') {
  const theme = readFileSync(new URL('../../web/theme.css', import.meta.url), 'utf8');
  const blocks = [...theme.matchAll(/:root(?:\[data-theme="light"\])?\s*\{([^}]*)\}/g)];
  const values = new Map([...blocks[0][1].matchAll(/(--c-[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
  if (mode === 'light') for (const [, name, value] of blocks[1][1].matchAll(/(--c-[\w-]+):\s*([^;]+);/g)) values.set(name, value);
  return values;
}

export function resolvedStyles(mode = 'dark') {
  const styles = readFileSync(new URL('../../web/styles.css', import.meta.url), 'utf8');
  const values = themeValues(mode);
  return styles.replace(/var\((--c-[\w-]+)\)/g, (_, name) => {
    if (!values.has(name)) throw new Error(`Missing colour ${name}`);
    return values.get(name);
  });
}
