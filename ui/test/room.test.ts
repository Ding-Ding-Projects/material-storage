// Room for the words, and time for the drawing: names beside the details, long labels on a narrow phone, large text, and a list of thousands.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startShell } from '../src/shell';
import { redraw } from '../src/load';
import { settings } from '../src/settings';
import { formatTime } from '../src/ui';
import { applyVocabulary, clearVocabulary, saveVocabulary } from '../src/vocab';

const css = readFileSync('src/styles/files.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), plain = readFileSync('public/plain.css', 'utf8');
/** What a selector is given, wherever it stands in the sheet. */
const of = (name: string, from = css): string => { const out: string[] = []; for (let i = from.indexOf(name); i >= 0; i = from.indexOf(name, i + 1)) { if (/[};{]\s*$/.test(from.slice(Math.max(0, i - 3), i)) || i < 3) out.push(from.slice(i + name.length, from.indexOf('}', i))); } return out.join(';'); };

describe('the words have room', () => {
  // Measured in Chrome with the built app: with the details open the names were 0 px wide at 1200, 1280 and 1360 px, now they are 110, 190 and 225 px.
  it('the column with the copies goes by the width of the list, not by that of the page with the details in it', () => {
    expect(of('.f-sheet {')).toMatch(/container: f-sheet \/ inline-size/); const rule = [...css.matchAll(/@container ([^{]*)\{([^}]*\}){0,6}/g)].find((m) => m[0].includes('.f-table .f-copies'))!; expect(rule[1]).toMatch(/^f-sheet \(max-width: (\d+)px\)/); expect(Number(/(\d+)px/.exec(rule[1])![1]), 'the three other columns, the copies and a name of 300 px').toBeGreaterThanOrEqual(190 + 110 + 52 + 270 + 300);
  });
  it('a long button goes on in the next line: signing out and the question whether the app can go', () => {
    const rule = of(':is(md-dialog > [slot=actions], .f-question) > * {'); expect(rule).toContain('max-width: 100%'); expect(rule).toContain('text-wrap: wrap'); for (const f of ['places-page', 'details']) expect(readFileSync(`src/files/${f}.ts`, 'utf8')).toContain('<p class="f-question">${btn(question()');
  });
  it('a name and the sentence after it stand in lines of their own', () => { expect(of('.leave-list li > div > span {')).toContain('display: block'); expect(of('.leave-list li > div > :is(b, span) {', plain)).toContain('display: block'); });
  it('what says whether a file is safe grows with the size of the text', () => { for (const name of ['.up-text > span {', '.f-st {', '.f-st small {', '.f-under > a {', '.up-go strong {']) { const sizes = [...of(name).matchAll(/font-size: ([\d.]+)(\w+)/g)]; expect(sizes.length, name).toBeGreaterThan(0); for (const s of sizes) expect(s[2], name).toBe('rem'); } });
  it('a long fact breaks, and never lies over its own name', () => { expect(of('.f-fact > span {')).toContain('min-width: min-content'); const v = of('.f-fact > small {'); expect(v).toContain('min-width: 0'); expect(v).toContain('overflow-wrap: anywhere'); });
});

// Thousands of files that turn safe together made an open list stand still for a second and more. None of it was the dots.
describe('a long list is drawn again without a pause', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('the language of the page is only written when it is another one, because that works out every style again', async () => {
    document.body.innerHTML = '<div id="app"></div>'; settings.set({ onboarded: true, language: 'en' } as any); startShell(document.getElementById('app')!); await new Promise((r) => setTimeout(r, 50)); const seen: string[] = [], o = new MutationObserver((l) => { for (const m of l) seen.push(m.attributeName!); }); o.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    redraw(); redraw(); await new Promise((r) => setTimeout(r, 20)); expect(seen).toEqual([]); settings.set({ language: 'yue' } as any); redraw(); await new Promise((r) => setTimeout(r, 20)); expect(document.documentElement.lang).toBe('zh-HK'); expect(seen).toEqual(['lang']); o.disconnect(); settings.set({ language: 'en' } as any);
  });
  it('a clock is made once for all rows, and again after a minute or for another zone', () => {
    const was = Intl.DateTimeFormat; let made = 0; Intl.DateTimeFormat = class extends was { constructor(...o: any[]) { super(...o); made++; } } as any; const at = Date.UTC(2026, 0, 5, 12); let now = Date.now() + 3_600_000; vi.spyOn(Date, 'now').mockImplementation(() => now); settings.set({ timeZone: 'America/Toronto', clock: '24' } as any); made = 0;
    try { for (let i = 0; i < 600; i++) formatTime(at + i * 60_000, { zone: false }); expect(made).toBe(1); expect(formatTime(at, { zone: false })).toBe('2026-01-05 07:00'); now += 61_000; formatTime(at); expect(made).toBe(2); settings.set({ timeZone: 'Asia/Hong_Kong' } as any); made = 0; for (let i = 0; i < 600; i++) expect(formatTime(at, { zone: false })).toBe('2026-01-05 20:00'); expect(made).toBeLessThanOrEqual(1); } finally { Intl.DateTimeFormat = was; settings.set({ timeZone: 'device' } as any); }
  });
  it('the settings are not read from their text again for every word', () => {
    expect(saveVocabulary(JSON.stringify({ version: 1, name: 'Mine', entries: { word: 'saying' } })).ok).toBe(true); expect(applyVocabulary('a word')).toBe('a saying'); const read = vi.spyOn(JSON, 'parse'), parsed = () => read.mock.calls.filter(([t]) => String(t) === localStorage.getItem('material-storage.settings.v1')).length; for (let i = 0; i < 50; i++) applyVocabulary(`word ${i}`); expect(parsed()).toBe(0);
    settings.set({ schoolMode: true } as any); for (let i = 0; i < 50; i++) applyVocabulary(`word ${i}`); expect(parsed(), 'once, and not for every word').toBeLessThan(10); expect(applyVocabulary('a word'), 'and school mode counts at once').toBe('a word'); settings.set({ schoolMode: false } as any); clearVocabulary();
  });
});
