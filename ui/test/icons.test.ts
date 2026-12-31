// Every icon is a word that the icon font turns into a drawing. A word it does not know would show as text.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const known = new Set([...readFileSync(join(root, 'node_modules/material-symbols/index.d.ts'), 'utf8').matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]));
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });

describe('icons', () => {
  it('are all in the icon font', () => {
    expect(known.size).toBeGreaterThan(3000);
    const bad: string[] = [];
    for (const f of files(join(root, 'ui/src'))) {
      const code = readFileSync(f, 'utf8');
      for (const [, name] of code.matchAll(/(?<![\w.])(?:icon|iconBtn)\(\s*'([a-z0-9_]+)'/g)) if (!known.has(name)) bad.push(`${f}: ${name}`);
      // TinyMCE has icon names of its own for its toolbar.
      if (!f.split(sep).includes('rich')) for (const [, name] of code.matchAll(/\bicon:\s*'([a-z0-9_]+)'/g)) if (!known.has(name)) bad.push(`${f}: ${name}`);
    }
    expect(bad).toEqual([]);
  });
});
