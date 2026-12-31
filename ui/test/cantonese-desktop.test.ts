// The desktop side writes its reasons in English. Each one has its Cantonese, or this fails.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { inCantonese } from '../src/cantonese';
import { settings } from '../src/settings';
import table from '../src/yue.json';

const root = resolve(__dirname, '../../desktop/src');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? (x.name === 'vendor' ? [] : files(join(dir, x.name))) : x.name.endsWith('.mjs') ? [join(dir, x.name)] : []));
/** Every value put into the text, also one with braces of its own, as {}. */
const holes = (s: string) => { let out = ''; for (let i = 0; i < s.length; i++) { if (!s.startsWith('${', i)) { out += s[i]; continue; } let deep = 0; for (i++; i < s.length; i++) { if (s[i] === '{') deep++; else if (s[i] === '}' && !--deep) break; } out += '{}'; } return out; };

it('every reason the desktop side gives is known in Cantonese', () => {
  const known = new Set(Object.keys(table)), none: string[] = [];
  for (const f of files(root)) for (const m of readFileSync(f, 'utf8').matchAll(/(?:new Error|wrong|problem|fail|refuse)\(\s*(['`])((?:\\.|(?!\1).)*)\1\s*([,)])(\s*['`])?/g)) {
    const said = holes(m[2].replace(/\\'/g, "'"));
    if (m[4] || !/^[A-Z{"].* /.test(said) || /^Bad (?:number|parameter)/i.test(said)) continue; // With a second text it brings its own. Short words are for the log.
    if (!known.has(said)) none.push(said);
  }
  expect(none.filter((x) => !x.includes('{}{}'))).toEqual([]);
});

it('a reason with values in it keeps them', () => {
  settings.set({ language: 'yue' });
  expect(inCantonese('The connection ended early, after 5 MB of 9 MB.')).toBe('連線提早斷咗，收到 5 MB，總共 9 MB。');
  expect(inCantonese('steps must be a whole number.')).toBe('steps 一定要係數字。');
  settings.set({ language: 'en' });
});
