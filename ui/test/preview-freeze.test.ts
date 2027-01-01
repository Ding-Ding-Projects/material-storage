// @vitest-environment jsdom
// Sheets and slides: a small file cannot keep the window busy, what is left out is said, and a broken part
// is reported in the app's own words.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { zipSync } from 'fflate';
import { load } from '../src/files/preview/load';
import { shows } from '../src/files/kinds';
import { settings } from '../src/settings';
import { rtfToHtml } from '../src/tools/convert/office';
import { b, blobAddresses, src, zip } from './preview-kit';

blobAddresses();
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); settings.set({ language: 'en' }); });

const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const quickly = async <T>(ms: number, work: () => T | Promise<T>): Promise<T> => { const from = performance.now(), r = await work(); expect(performance.now() - from).toBeLessThan(ms); return r; };
const packed = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, b(v)])), { level: 9 });
const rels = (id: string, target: string) => `<Relationships><Relationship Id="${id}" Target="${target}"/></Relationships>`;

const oneSheetNamedOften = () => packed({
  'xl/workbook.xml': `<workbook><sheets>${Array.from({ length: 20 }, (_, i) => `<sheet name="s${i}" r:id="r1"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels('r1', 'worksheets/a.xml'),
  'xl/worksheets/a.xml': `<worksheet><sheetData><row>${'<c/>'.repeat(520_000)}</row></sheetData></worksheet>`,
});
const oneSlideNamedOften = () => packed({
  'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${'<p:sldId r:id="r1"/>'.repeat(8)}</p:sldIdLst></p:presentation>`,
  'ppt/_rels/presentation.xml.rels': rels('r1', 'slides/s.xml'),
  'ppt/slides/s.xml': `<p:sld>${'<b/>'.repeat(1_040_000)}</p:sld>`,
});

describe('one part named many times', () => {
  it('is parsed once for a workbook', async () => {
    const p = await quickly(8000, () => open('a.xlsx', oneSheetNamedOften()));
    expect(p.sheets.length).toBe(20);
    expect(p.sheets[19].name).toBe('s19');
  }, 60_000);
  it('is parsed once for a deck', async () => {
    const p = await quickly(8000, () => open('a.pptx', oneSlideNamedOften()));
    expect(p.deck.slides.length).toBe(8);
  }, 60_000);
});

const table = (name: string, rows: number, cells = 1) => `<table:table table:name="${name}">${`<table:table-row>${'<table:table-cell table:style-name="ce1" office:value-type="string"><text:p>some words here</text:p></table:table-cell>'.repeat(cells)}</table:table-row>`.repeat(rows)}</table:table>`;
const ods = (tables: string) => zip({ 'content.xml': `<office:document-content><office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body></office:document-content>` });
const deck = (files: Record<string, string>) => zip({ 'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>', 'ppt/_rels/presentation.xml.rels': rels('r1', 'slides/s.xml'), ...files });
const xlsx = (n: number) => zip({ 'xl/workbook.xml': `<workbook><sheets>${Array.from({ length: n }, (_, i) => `<sheet name="s${i}" r:id="r1"/>`).join('')}</sheets></workbook>` });

// Every kind that reads XML, with a small file of each.
const small: [string, () => Uint8Array][] = [['a.xlsx', () => xlsx(1)], ['a.ods', () => ods(table('T', 2))], ['a.pptx', () => deck({ 'ppt/slides/s.xml': '<p:sld/>' })], ['a.odp', () => zip({ 'content.xml': '<a><draw:page/></a>' })]];

describe('reading XML happens where it can be ended', () => {
  it.each(small)('ends the reading of %s when its time is up', async (name, make) => {
    const end = vi.fn();
    vi.stubGlobal('Worker', class { postMessage() {} terminate() { end(); } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const told = expect(open(name, make())).rejects.toThrow(/too long/);
    await vi.advanceTimersByTimeAsync(60_000);
    await told;
    expect(end).toHaveBeenCalled();
  });
});

describe('sheets that are left out are told', () => {
  it('says so when a large OpenDocument workbook was read only in part', async () => {
    const p = await open('a.ods', ods(table('Data', 6000, 12) + table('Summary', 2)));
    expect(p.sheets.map((s: any) => s.name)).toEqual(['Data']);
    expect(p.note).toMatch(/later sheets/i);
  }, 60_000);
  it.each([['a.xlsx', () => xlsx(25)], ['a.ods', () => ods(Array.from({ length: 25 }, (_, i) => table(`s${i}`, 1)).join(''))]] as const)('says so past twenty sheets in %s', async (name, make) => {
    const p = await open(name, make());
    expect(p.sheets.length).toBe(20);
    expect(p.note).toMatch(/later sheets/i);
    settings.set({ language: 'yue' });
    expect((await open(name, make())).note).toMatch(/之後嘅工作表/);
  });
  it('calls a workbook whose first row is past the part read too large, not damaged', async () => {
    await expect(open('a.ods', ods(table('T', 1, 80_000)))).rejects.toThrow(/too large/);
  }, 60_000);
  it('says nothing about sheets when all are there', async () => {
    expect((await open('a.ods', ods(table('T', 2)))).note).toBeUndefined();
  });
});

const deep = `${'<a>'.repeat(200)}${'</a>'.repeat(200)}`;
const broken: [string, () => Uint8Array][] = [['a.xlsx', () => zip({ 'xl/workbook.xml': deep })], ['a.ods', () => zip({ 'content.xml': deep })], ['a.pptx', () => deck({ 'ppt/slides/s.xml': deep })], ['a.odp', () => zip({ 'content.xml': deep })]];

describe('a part the XML reader gives up on', () => {
  it.each(broken)('is called damaged in both languages for %s', async (name, make) => {
    await expect(open(name, make())).rejects.toThrow(/damaged/);
    settings.set({ language: 'yue' });
    await expect(open(name, make())).rejects.toThrow(/壞咗/);
  });
});

describe('rich text in a Chinese code page', () => {
  it('reads a Symbol bullet as a dot, not as half a Chinese letter', () => {
    const rtf = "{\\rtf1\\ansi\\ansicpg950\\deff0{\\fonttbl{\\f0\\fnil\\fcharset136 x;}{\\f1\\fnil\\fcharset2 Symbol;}}{\\pntext\\f1\\'B7\\tab}\\f0\\'a4\\'a4\\par}";
    expect(rtfToHtml(rtf).trim()).toBe('<p>·\t中</p>');
  });
  it('reads a long run of half-plain letters in one pass', async () => {
    const html = await quickly(3000, () => rtfToHtml(`{\\rtf1\\ansi\\ansicpg950 ${"\\'a4@".repeat(100_000)}}`));
    expect(html.match(/一/g)!.length).toBe(100_000);
  }, 60_000);
});
