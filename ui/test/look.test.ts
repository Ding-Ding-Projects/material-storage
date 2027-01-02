// The glass lets colour through, so the words are measured against what they can really lie on: a pane
// over the bare page and over each light at its brightest, for every shipped colour, by day and night.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SEEDS } from '../src/roles';
import { coloursFor, glassFor, middle } from '../src/glass';
import { SHAPES, shapeClip } from '../src/shapes';
import { sanitize } from '../src/settings';

type Rgba = [number, number, number, number];
const read = (v: string): Rgba => {
  if (v === 'transparent') return [0, 0, 0, 0];
  if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1) as Rgba;
  const n = v.match(/[\d.]+/g)!.map(Number);
  return [n[0], n[1], n[2], n[3] ?? 1];
};
const over = (a: Rgba, b: Rgba): Rgba => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as Rgba;
const bright = (c: Rgba) => { const [r, g, b] = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: Rgba, b: Rgba) => { const [x, y] = [bright(a), bright(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

describe('words on glass', () => {
  for (const seed of [...SEEDS.map((s) => s.hex), '#777777', '#00ff00', '#ff00aa']) for (const dark of [false, true]) for (const glass of ['little', 'full', 'light', 'solid'] as const) {
    it(`can be read: ${seed}, ${dark ? 'dark' : 'light'}, ${glass}`, () => {
      const r = coloursFor(seed, dark, glass), bad: string[] = [];
      const page = read(r.bg), grounds = [page, ...['l1', 'l2', 'l3', 'l4'].map((l) => over(read((r as any)[l]), page))];
      const check = (word: string, ground: Rgba, need: number, where: string) => { const c = contrast(over(read((r as any)[word]), ground), ground); if (c < need) bad.push(`${word} on ${where}: ${c.toFixed(2)}`); };
      grounds.forEach((g, i) => {
        const pane = over(read(r.s1), g), row = over(read(r.s2), pane), chip = over(read(r.s3), row);
        check('on', g, 4.5, `light ${i}`); check('on2', g, 4.5, `light ${i}`);
        for (const [name, ground] of [['pane', pane], ['row', row], ['chip', chip]] as const) check('on', ground, 4.5, `${name} ${i}`);
        check('on2', pane, 4.5, `pane ${i}`); check('on2', row, 4.5, `row ${i}`); check('p', pane, 4.5, `pane ${i}`); check('p', row, 3, `row ${i}`);
        check('on', over(read(r.pop), g), 4.5, `pop ${i}`);
      });
      for (const [a, b] of [['onp', 'p'], ['onpc', 'pc'], ['onsc', 'sc'], ['ontc', 'tc'], ['onec', 'ec'], ['onx', 'x'], ['o0', 'e']]) check(a, read((r as any)[b]), 4.5, b);
      expect(bad).toEqual([]);
    });
  }
});

describe('how much glass', () => {
  it('follows the person first, and thins by itself only for a reason', () => {
    expect(glassFor({ glass: 'auto', contrast: false })).toBe('little');
    expect(glassFor({ glass: 'light', contrast: false })).toBe('light');
    expect(glassFor({ glass: 'full', contrast: true })).toBe('solid');
    expect(middle([16, 16, 400, 17, 16])).toBe(16);
  });
  it('gives a person who never chose a colour the new one, and keeps a chosen one', () => {
    expect(sanitize({ seedColor: '#ffc53d' }).seedColor).toBe('#2b6bff');
    expect(sanitize({ seedColor: '#ffc53d', glass: 'auto' }).seedColor).toBe('#ffc53d');
    expect(sanitize({ seedColor: '#386a20' }).seedColor).toBe('#386a20');
  });
});

describe('a little glass', () => {
  // The only places that may let the page through. A new one is a decision, so it has to be written down here.
  const MAY = ['.context-menu', '.sheet', '.palette', '.super-confirm', '.onboarding', '.dim-sum', '.work-row', '.work-panel', '.guide-card', '.panel-float', '.mr-moment > div', '.mr-moment.is-failed > div'];
  const css = (name: string) => readFileSync(resolve(__dirname, '../src/styles', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = (text: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel: sel.trim(), blur: body.match(/(?:^|[ ;])backdrop-filter:\s*([^;]+)/)?.[1].trim() })).filter((r) => r.blur);
  const names = (sel: string) => sel.replace(':root[data-style="google"]', '').replace('.scrim ', '').trim().replace(/^:is\((.*)\)$/, '$1').split(',').map((x) => x.trim());
  it('is only on what floats for a while', () => {
    const lit = rules(css('google.css')).filter((r) => r.blur !== 'none').flatMap((r) => names(r.sel));
    expect(lit.length).toBeGreaterThan(5);
    expect(lit.filter((x) => !MAY.includes(x))).toEqual([]);
  });
  it('leaves no blur of the earlier look behind', () => {
    // Off for good, or the blur of this look, which goes off with the glass and under a dialog.
    const off = rules(css('google.css')).filter((r) => r.blur === 'none' || r.blur === 'var(--float-blur)').map((r) => r.sel).join(' ');
    expect(css('google.css')).toMatch(/--blur: none/);
    for (const r of rules(css('glass.css')).filter((r) => r.blur!.includes('blur('))) for (const x of names(r.sel)) expect(off, x).toContain(x);
  });
  it('has no rule that makes the browser look at every box of the page at each letter', () => {
    // A rule such as ":root:has(.scrim) .moment > div" is about any div, so a div put in anywhere has the browser
    // work out the look of all of them again. With 300 slides in the list that took 45 ms a letter.
    const wide = (sel: string) => {
      const at = sel.indexOf(':has('); if (at < 0) return false;
      let end = at + 4, open = 0;
      do { if (sel[end] === '(') open++; else if (sel[end] === ')') open--; end++; } while (open && end < sel.length);
      return /[\s>+~](?:div|span)(?![\w-])[\s)]*(?:,|$)/.test(sel.slice(end));
    };
    expect(wide(':root:has(.scrim) :is(.a, .b > div)')).toBe(true); expect(wide('.a:has(.b) li > div')).toBe(true);
    expect(wide('.a:has(> div)')).toBe(false); expect(wide('.a:has(.b) .c')).toBe(false);
    const all = readdirSync(resolve(__dirname, '../src/styles')).filter((f) => f.endsWith('.css')).flatMap((f) => [...css(f).matchAll(/([^{}]+)\{/g)].map(([, sel]) => `${f}: ${sel.trim()}`));
    expect(all.length).toBeGreaterThan(1000);
    expect(all.filter(wide)).toEqual([]);
  });
  it('can be read over anything that may lie under it', () => {
    for (const { hex: seed } of SEEDS) for (const dark of [false, true]) {
      const r = coloursFor(seed, dark, 'little') as unknown as Record<string, string>, pop = read(r.pop);
      for (const under of ['bg', 'o1', 'o2', 'o4', 'pc', 'sc', 'p', 'tc', 'ec']) {
        const face = over(pop, read(r[under]));
        for (const [ink, least] of [['on', 4.5], ['on2', 4.5], ['p', 3]] as const) expect(contrast(read(r[ink]), face), `${seed} ${dark ? 'dark' : 'light'}: ${ink} over ${under}`).toBeGreaterThanOrEqual(least);
      }
    }
  });
});

describe('shapes', () => {
  it('all have the same number of corners, so any can turn into any other', () => {
    expect(new Set(SHAPES.map((s) => shapeClip(s).split(',').length)).size).toBe(1);
  });
  it('lets a row of buttons go on in the next line, and the calendar button follow the theme of the app', () => {
    const hub = readFileSync(resolve(__dirname, '../src/styles/hub.css'), 'utf8'), rule = /\.row:has\(> :where\(([^)]*)\) ~ :where\(\1\)\)[^{]*\{ flex-wrap: wrap; \}/.exec(hub);
    expect(rule, 'the rule for rows with several buttons').toBeTruthy(); expect(rule!.index).toBeGreaterThan(hub.indexOf('flex-wrap: nowrap; } .row.wrap'));
    for (const b of ['md-text-button', 'md-filled-tonal-button', '.plain-btn', '.why']) expect(rule![1]).toContain(b);
    expect(readFileSync(resolve(__dirname, '../src/styles/records.css'), 'utf8')).not.toMatch(/date-field[^}]*color-scheme/);
    expect(readFileSync(resolve(__dirname, '../src/styles/workspace.css'), 'utf8')).toContain('.mr-dock.dockview-theme-light { color-scheme: inherit; }');
  });
  it('are only named where they exist', () => {
    const css = readFileSync(resolve(__dirname, '../src/styles/glass.css'), 'utf8');
    for (const [, name] of css.matchAll(/--shape-([a-z]+)/g)) expect(SHAPES).toContain(name);
  });
});
