// The names that come from lists instead of templates: every one has its Cantonese.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { ARTICLES } from '../src/records/articles';
import table from '../src/yue.json';

it('has Cantonese for the built-in extensions and the titles of the help articles', () => {
  const source = readFileSync(resolve(__dirname, '../../desktop/src/local/extension-builtins.mjs'), 'utf8'), texts = [...source.matchAll(/manifest: \{[^\n]*? name: '([^']+)'[^\n]*? description: '([^']+)'/g)].flatMap((m) => [m[1], m[2]]);
  expect(texts.length).toBeGreaterThanOrEqual(8);
  const known = table as Record<string, string>; for (const x of [...texts, ...ARTICLES.filter((a) => !a.titleYue && !/[\u4e00-\u9fff]/.test(a.title)).map((a) => a.title)]) expect(known[x], x).toBeTruthy();
});
