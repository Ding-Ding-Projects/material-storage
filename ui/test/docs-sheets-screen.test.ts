// The sheet editor as a person drives it: the grid, what is typed, ranges, the clipboard, sort and filter, sheets, find, paper.
import { afterEach, describe, expect, it } from 'vitest';
import { emptyWorkbook, sheetEngine } from '../src/docs/sheet-engine';
import { createWorkbook, keyOf, open, save, Workbook } from '../src/docs/sheets';
import { newFinder, search } from '../src/docs/find';
import type { Editing } from '../src/docs/engine';

const said: string[] = [];
let made: Editing[] = [];
afterEach(() => { for (const d of made) d.destroy(); made = []; said.length = 0; document.body.replaceChildren(); });

function sheet(bytes: Uint8Array = emptyWorkbook(), name = 'n.xlsx', readOnly = false) {
  const host = document.createElement('div'); document.body.append(host);
  let changes = 0;
  const d = sheetEngine.open(bytes, name, host, { readOnly, onChange: () => { changes++; }, ask: { text: async () => null, picture: async () => null, say: (m) => { said.push(m); } } });
  made.push(d);
  const pen = host.querySelector<HTMLTextAreaElement>('.sx-pen')!, bar = host.querySelector<HTMLTextAreaElement>('.sx-fx textarea')!, where = host.querySelector<HTMLInputElement>('.sx-name')!;
  const key = (k: string, more: KeyboardEventInit = {}, at: Element = document.activeElement === bar ? bar : pen) => at.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
  const go = (ref: string) => { where.focus(); where.value = ref; key('Enter', {}, where); };
  const type = (text: string, at = pen) => { at.focus(); at.value += text; at.setSelectionRange(at.value.length, at.value.length); at.dispatchEvent(new InputEvent('input', { bubbles: true })); };
  const enter = (ref: string, text: string) => { go(ref); type(text); key('Enter'); };
  const cell = (ref: string) => host.querySelector<HTMLElement>(`[data-cell="${ref}"]`)?.textContent ?? '';
  const act = (id: string, v?: string) => { const a = d.actions().find((x) => x.id === id)!; expect(a, id).toBeTruthy(); expect(a.off, id).toBeFalsy(); a.run(v); };
  const clip = (kind: 'copy' | 'cut' | 'paste', put: Record<string, string> = {}) => { const e = new Event(kind, { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }; e.clipboardData = { getData: (t: string) => put[t] ?? '', setData: (t: string, v: string) => { put[t] = v; }, clearData: () => {} }; pen.dispatchEvent(e); return put; };
  const file = (): Workbook => open(new Uint8Array(d.bytes()), name);
  return { d, host, pen, bar, where, key, go, type, enter, cell, act, clip, file, changes: () => changes, at: () => where.value };
}
const made2 = (rows: (string | number)[][], more?: (wb: Workbook) => void) => { const wb = createWorkbook(); rows.forEach((line, r) => line.forEach((v, c) => wb.sheets[0].cells.set(keyOf(r, c), typeof v === 'string' && v.startsWith('=') ? { v: 28, f: v.slice(1), s: 0 } : { v, s: 0 }))); more?.(wb); return save(wb, 'xlsx', 0); };
const garden = () => made2([['Plant', 'Kilos'], ['Basil', 9], ['Mint', 12], ['Chilli', 7], ['All', '=SUM(B2:B4)']]);

describe('the grid', () => {
  it('draws only what is in view of 100,000 rows, and goes to the end of them', () => {
    const s = sheet(made2(Array.from({ length: 100_000 }, (_, i) => [i + 1])));
    expect(s.host.querySelectorAll('.sx-cell').length).toBeLessThan(500);
    expect([s.cell('A1'), s.cell('A100000')]).toEqual(['1', '']);
    s.go('A100000'); s.host.querySelector('.sx-scroll')!.dispatchEvent(new Event('scroll'));
    expect(s.cell('A100000')).toBe('100000');
    expect(s.host.querySelectorAll('.sx-cell').length).toBeLessThan(500);
  });
  it('shows the text of a file as text', () => {
    const s = sheet(made2([['<img src=x onerror=alert(1)>']]));
    expect(s.cell('A1')).toBe('<img src=x onerror=alert(1)>');
    expect(s.host.querySelector('img')).toBeNull();
  });
  it('goes back under the first column after a row that was filled in with Tab', () => {
    const s = sheet(); s.go('B1');
    for (const row of [['Month', 'Cakes', 'Price'], ['January', '12', '4']]) { s.type(row[0]); s.key('Tab'); s.type(row[1]); s.key('Tab'); s.type(row[2]); s.key('Enter'); }
    expect([s.cell('B2'), s.cell('C2'), s.cell('D2'), s.at()]).toEqual(['January', '12', '4', 'B3']);
    // Back with Shift and Tab is still the same row; an arrow or another cell begins a new one.
    s.key('Tab'); s.key('Tab', { shiftKey: true }); s.key('Tab'); s.key('Enter'); expect(s.at()).toBe('B4');
    s.key('Tab'); s.key('ArrowRight'); s.key('Enter'); expect(s.at()).toBe('D5');
  });
  it('changes nothing when it is only looked at', () => {
    const s = sheet(garden(), 'n.xlsx', true);
    s.go('B2'); s.type('5'); s.key('Enter'); s.key('Delete'); s.clip('paste', { 'text/plain': 'x' });
    expect([s.cell('B2'), s.changes()]).toEqual(['9', 0]);
  });
});

describe('typing', () => {
  it('takes values and formulas, works them out, and goes back step by step', () => {
    const s = sheet();
    s.enter('B2', '5'); expect(s.at()).toBe('B3');
    s.type('7'); s.key('Enter'); s.type('=SUM(B2:B3)'); s.key('Enter');
    expect(s.cell('B4')).toBe('12');
    s.enter('B2', '10'); expect(s.cell('B4')).toBe('17');
    s.d.undo(); expect([s.cell('B2'), s.cell('B4')]).toEqual(['5', '12']);
    s.d.redo(); expect(s.cell('B4')).toBe('17');
    expect(s.file().sheets[0].cells.get(keyOf(3, 1))).toMatchObject({ f: 'SUM(B2:B3)', v: 17 });
  });
  it('types in the formula bar, and Escape leaves the cell as it was', () => {
    const s = sheet(garden()); s.go('B2');
    expect(s.bar.value).toBe('9');
    s.bar.focus(); s.type('5', s.bar); s.key('Enter', {}, s.bar); expect(s.cell('B2')).toBe('95');
    s.go('B2'); s.type('1'); s.key('Escape'); expect(s.cell('B2')).toBe('95');
  });
  it('keeps words that are typed but not finished in every copy of the file', () => {
    const s = sheet(garden()), before = s.changes();
    s.go('A3'); s.type('half a wo');
    expect(s.changes()).toBeGreaterThan(before);
    expect(s.file().sheets[0].cells.get(keyOf(2, 0))!.v).toBe('half a wo');
    s.key('Escape'); expect(s.file().sheets[0].cells.get(keyOf(2, 0))!.v).toBe('Mint');
  });
  it('turns down a formula that is not finished with a reason, and keeps what is typed', () => {
    const s = sheet(); s.go('A1'); s.type('=SUM(('); s.key('Enter');
    expect(said.join()).toMatch(/not finished/);
    expect(s.pen.value).toBe('=SUM((');
  });
  it('lets an input method finish before a key ends the typing', () => {
    const s = sheet(); s.go('A1'); s.pen.focus();
    s.pen.dispatchEvent(new Event('compositionstart')); s.pen.value = 'ngo'; s.pen.dispatchEvent(new InputEvent('input', { bubbles: true }));
    s.key('Enter', { isComposing: true }); expect(s.at()).toBe('A1');
    s.pen.value = '我'; s.pen.dispatchEvent(new Event('compositionend')); s.key('Enter');
    expect([s.cell('A1'), s.at()]).toEqual(['我', 'A2']);
  });
});

describe('choosing, copying and filling', () => {
  it('chooses with Shift and the arrows, and says what the cells add up to', () => {
    const s = sheet(garden()); s.go('B2'); s.key('ArrowDown', { shiftKey: true }); s.key('ArrowDown', { shiftKey: true });
    expect(s.d.facts().join(' ')).toMatch(/Sum: 28.*Average: 9\.33.*Count: 3/);
    s.key('ArrowDown', { ctrlKey: true }); expect(s.at()).toBe('B5');
  });
  it('gives other programs rows and tabs, takes theirs, and moves formulas along', () => {
    const s = sheet(garden()); s.go('A2:B3');
    expect(s.clip('copy')['text/plain'].trimEnd()).toBe('Basil\t9\nMint\t12');
    s.go('D1'); s.clip('paste', { 'text/plain': '1\t2\r\n3\t"two\nlines"\r\n' });
    expect([s.cell('D1'), s.cell('E1'), s.cell('D2'), s.file().sheets[0].cells.get(keyOf(1, 4))!.v]).toEqual(['1', '2', '3', 'two\nlines']);
    s.go('B5'); const own = s.clip('copy'); s.go('D5'); s.clip('paste', own);
    expect(s.file().sheets[0].cells.get(keyOf(4, 3))!.f).toBe('SUM(D2:D4)');
  });
  it('copies the first of the chosen cells down, into empty rows too', () => {
    const s = sheet(made2([[1], [2]])); s.go('A1:B1'); s.go('B1'); s.type('x'); s.key('Enter'); s.go('B1:B4'); s.act('fill-down');
    expect(['B2', 'B3', 'B4'].map(s.cell)).toEqual(['x', 'x', 'x']);
    s.go('D1:E3'); s.type('7'); s.key('Enter', { ctrlKey: true });
    expect(['D1', 'E1', 'D3', 'E3'].map(s.cell)).toEqual(['7', '7', '7', '7']);
  });
});

describe('sorting, filtering and lines', () => {
  it('sorts the rows and leaves the heading and the row of totals where they are', () => {
    const s = sheet(garden()); s.go('B3'); s.act('sort-down');
    expect([1, 2, 3, 4, 5].map((r) => `${s.cell(`A${r}`)} ${s.cell(`B${r}`)}`)).toEqual(['Plant Kilos', 'Mint 12', 'Basil 9', 'Chilli 7', 'All 28']);
    s.d.undo(); expect(s.cell('A2')).toBe('Basil');
  });
  it('adds rows and takes them out, with the formulas following', () => {
    const s = sheet(garden()); s.go('A3'); s.act('row-above');
    expect([s.cell('A4'), s.cell('B6')]).toEqual(['Mint', '28']);
    expect(s.file().sheets[0].cells.get(keyOf(5, 1))!.f).toBe('SUM(B2:B5)');
    s.act('row-out'); expect(s.cell('B5')).toBe('28');
  });
  it('joins cells, and asks nothing when only the first is filled', () => {
    const s = sheet(made2([['Title', '', '']])); s.go('A1:C1'); s.act('join');
    expect(s.file().sheets[0].merges).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 2 }]);
  });
});

describe('sheets, finding and paper', () => {
  it('adds a sheet and shows it', () => {
    const s = sheet(); s.host.querySelector<HTMLElement>('.sx-tabs button')!.click();
    expect(s.file().sheets.map((x) => x.name)).toEqual(['Sheet1', 'Sheet2']);
    expect(s.host.querySelector('.sx-tab[aria-pressed="true"]')!.textContent).toBe('Sheet2');
  });
  it('finds and replaces across cells in one step, and leaves formulas and cells out of sight alone', async () => {
    const s = sheet(made2([['stall', 'a stall'], ['Stalls', '="stall"'], ['stall', 'kept']], (wb) => wb.sheets[0].rows.set(2, { hidden: true })));
    const f = newFinder(); f.query.text = 'stall'; f.put = 'stand';
    const { hits } = await search(s.d.find.pieces(), f); s.d.find.replace(hits);
    const v = s.file().sheets[0].cells;
    expect([v.get(keyOf(0, 0))!.v, v.get(keyOf(0, 1))!.v, v.get(keyOf(1, 0))!.v, v.get(keyOf(1, 1))!.f, v.get(keyOf(2, 0))!.v]).toEqual(['stand', 'a stand', 'stands', '"stall"', 'stall']);
    s.d.undo(); expect(s.cell('A1')).toBe('stall');
  });
  it('puts the sheet on paper as a table', () => {
    const s = sheet(garden()), p = s.d.printable!();
    expect([...p.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent).join(' '))).toEqual(['Plant Kilos', 'Basil 9', 'Mint 12', 'Chilli 7', 'All 28']);
  });
});

describe('what each kind of file can hold', () => {
  it('a csv keeps what the cells say, and says plainly what it cannot keep', () => {
    const s = sheet(new TextEncoder().encode('a,007\n2,3\n'), 'n.csv');
    const off = (id: string) => s.d.actions().find((a) => a.id === id)!.off;
    expect([off('bold'), off('chart')].every((x) => /CSV|csv/.test(x ?? ''))).toBe(true);
    s.enter('A3', '=A2*2');
    expect(new TextDecoder().decode(s.d.bytes()).replace(/\r/g, '')).toBe('a,007\n2,3\n4\n');
  });
  it('makes a chart from the cells around the caret and writes it into an xlsx file, but not into an ods file', () => {
    const s = sheet(garden()); s.go('A1:B4'); s.act('chart');
    const again = s.file(); expect(again.charts.length).toBe(1); expect(again.charts[0].title).toBe('Kilos');
    expect(s.host.querySelector('.sx-chart svg')).toBeTruthy();
    const ods = sheet(save(createWorkbook('ods'), 'ods', 0), 'n.ods');
    expect(ods.d.actions().find((a) => a.id === 'chart')!.off).toBeTruthy();
  });
  it('refuses a damaged file with a plain reason', () => {
    expect(() => sheet(new Uint8Array([80, 75, 3, 4, 0, 0]))).toThrow(/damaged|cannot/i);
  });
});
