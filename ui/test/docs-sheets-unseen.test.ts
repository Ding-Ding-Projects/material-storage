// What nobody sees is not changed, hidden or added up without a word: rows out of sight, values under a joined cell,
// rows torn apart by sorting, and numbers of a text file that were taken for words. Every file is made up.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sheetEngine } from '../src/docs/sheet-engine';
import { CellError, Editor, createWorkbook, keyOf, open, openBeside, save, type Range, type Sheet, type Workbook } from '../src/docs/sheets';
import { editable } from '../src/docs/sheets/cell-text';
import { goneFrom, near, span, takingOut } from '../src/docs/sheets/lines';
import { sorting } from '../src/docs/sheets/screen/panels';
import { lasting, numberlike } from '../src/docs/sheets/typed';
import { newFinder, search } from '../src/docs/find';
import type { Editing } from '../src/docs/engine';
import { desk } from './docs-sheets-desk';

const range = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const book = (rows: (string | number | null)[][], format: 'xlsx' | 'ods' = 'xlsx'): Workbook => {
  const wb = createWorkbook(format);
  new Editor(wb).setCells(wb.sheets[0], rows.flatMap((line, r) => line.flatMap((v, c) => (v === null ? [] : [typeof v === 'string' ? { r, c, input: v } : { r, c, value: v }]))));
  return wb;
};
const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65));
const column = (sheet: Sheet, c: number, n = 8) => Array.from({ length: n }, (_, r) => { const v = sheet.cells.get(keyOf(r, c))?.v ?? null; return v instanceof CellError ? v.code : v; });
const csv = (text: string) => open(new TextEncoder().encode(text), 'Money.csv');
const back = (wb: Workbook) => new TextDecoder().decode(save(wb));

const CROPS = [['Crop', 'Side', 'Beds'], ['Mint', 'North', 3], ['Basil', 'South', 5], ['Choi sum', 'North', 2], ['Radish', 'South', 9], ['Ginger', 'North', 1]];
/** Only the rows of the north are shown: 2, 4 and 6. */
const north = (more: (string | number | null)[][] = [], format: 'xlsx' | 'ods' = 'xlsx') => {
  const wb = book([...CROPS, ...more], format), sheet = wb.sheets[0], editor = new Editor(wb);
  editor.filter(sheet, range(0, 0, 5, 2), 1, ['North']);
  return { wb, sheet, editor };
};

let host: HTMLElement, made: { destroy(): void }[] = [];
const said: string[] = [];
beforeEach(() => { host = document.createElement('div'); document.body.append(host); said.length = 0; });
afterEach(() => { for (const d of made) d.destroy(); made = []; document.body.replaceChildren(); });
const place = (of: Workbook | Editor) => { const d = desk(host, of); made.push(d); return d; };
const key = (pen: HTMLElement, k: string, more: KeyboardEventInit = {}) => pen.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
const clip = (pen: HTMLElement, kind: 'copy' | 'cut' | 'paste', put: Record<string, string> = {}) => { const e = new Event(kind, { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }; e.clipboardData = { getData: (t: string) => put[t] ?? '', setData: (t: string, v: string) => { put[t] = v; }, clearData: () => {} }; pen.dispatchEvent(e); return put; };
/** The editor as a person has it. */
function screen(bytes: Uint8Array, name = 'n.xlsx') {
  const d: Editing = sheetEngine.open(bytes, name, host, { readOnly: false, onChange: () => {}, ask: { text: async () => null, picture: async () => null, say: (m) => { said.push(m); } } });
  made.push(d);
  const pen = host.querySelector<HTMLTextAreaElement>('.sx-pen')!, where = host.querySelector<HTMLInputElement>('.sx-name')!;
  const go = (ref: string) => { where.focus(); where.value = ref; key(where, 'Enter'); pen.focus(); };
  return { d, pen, go, act: (id: string) => d.actions().find((x) => x.id === id)!.run(undefined), sheet: () => open(new Uint8Array(d.bytes()), name).sheets[0], facts: () => d.facts!().join(' | ') };
}

describe('rows that a filter hides', () => {
  it('stay when the cells around them are emptied', () => {
    const { sheet, editor } = north();
    editor.clear(sheet, range(1, 0, 5, 2));
    expect([column(sheet, 0, 6), column(sheet, 2, 6)]).toEqual([['Crop', null, 'Basil', null, 'Radish', null], ['Beds', null, 5, null, 9, null]]);
    editor.undo(); expect(column(sheet, 0, 6)).toEqual(CROPS.map((x) => x[0]));
  });
  it('stay when the rows around them are taken out, in the file too', () => {
    for (const format of ['xlsx', 'ods'] as const) {
      const { wb, sheet, editor } = north([['All', null, '=SUM(C2:C6)'], ['Basil again', null, '=C3'], ['Mint again', null, '=C2']], format);
      const was = open(save(wb), `a.${format}`), then = new Editor(was), first = was.sheets[0];
      for (const [s, e] of [[sheet, editor], [first, then]] as const) {
        e.deleteRows(s, 1, 3);
        expect(column(s, 0, 7), format).toEqual(['Crop', 'Basil', 'Radish', 'Ginger', 'All', 'Basil again', 'Mint again']);
        expect([at(s, 'C5')!.f, at(s, 'C5')!.v, at(s, 'C6')!.f, at(s, 'C7')!.v instanceof CellError]).toEqual(['SUM(C2:C4)', 15, 'C2', true]);
        expect([1, 2, 3].map((r) => !!s.rows.get(r)?.hidden)).toEqual([true, true, false]);
        expect(s.filter?.range ?? range(0, 0, 3, 2)).toEqual(range(0, 0, 3, 2));
      }
      const again = open(save(was), `a.${format}`).sheets[0];
      expect([column(again, 0, 7), at(again, 'C5')!.f, at(again, 'C5')!.v, !!again.rows.get(1)?.hidden, !!again.rows.get(3)?.hidden], format).toEqual([['Crop', 'Basil', 'Radish', 'Ginger', 'All', 'Basil again', 'Mint again'], 'SUM(C2:C4)', 15, true, false]);
      then.undo(); expect([column(first, 0, 7), at(first, 'C7')!.f], format).toEqual([[...CROPS.map((x) => x[0]), 'All'], 'SUM(C2:C6)']);
    }
  });
  it('stay when the rows around them are taken out of a csv', () => {
    const wb = csv('Crop,Side\nMint,North\nBasil,South,x\nRadish,North\nGinger,South\n'), sheet = wb.sheets[0], editor = new Editor(wb);
    editor.filter(sheet, range(0, 0, 4, 1), 1, ['North']); editor.deleteRows(sheet, 1, 4);
    expect(back(wb)).toBe('Crop,Side\nBasil,South,x\nGinger,South\n');
  });
  it('stay when what is around them is cut, and keep their place', () => {
    const { sheet, editor } = north([[null], ['Mint bed', null, '=C2']]), { grid, pen } = place(editor);
    grid.choose(range(1, 0, 3, 2)); const put = clip(pen, 'cut');
    expect(put['text/plain']).toBe('Mint\tNorth\t3\nChoi sum\tNorth\t2');
    grid.choose(range(9, 0)); clip(pen, 'paste', put);
    expect(column(sheet, 0, 11)).toEqual(['Crop', null, 'Basil', null, 'Radish', 'Ginger', null, 'Mint bed', null, 'Mint', 'Choi sum']);
    expect([at(sheet, 'C8')!.f, at(sheet, 'C8')!.v]).toEqual(['C10', 3]);
  });
  it('are passed over by what is pasted, from here and from another program', () => {
    for (const own of [true, false]) {
      const { sheet, editor } = north([[null], ['one'], ['two'], ['three']]), { grid, pen } = place(editor);
      let put: Record<string, string> = { 'text/plain': 'one\ntwo\nthree' };
      if (own) { grid.choose(range(7, 0, 9, 0)); put = clip(pen, 'copy'); }
      grid.choose(range(1, 0)); clip(pen, 'paste', put);
      expect(column(sheet, 0, 7)).toEqual(['Crop', 'one', 'Basil', 'two', 'Radish', 'three', null]);
      expect(grid.range).toEqual(range(1, 0, 5, 0));
      host.replaceChildren();
    }
  });
  it('are passed over by Ctrl+Enter, by Copy down and by the filling handle', () => {
    const { sheet, editor } = north(), { grid, pen } = place(editor);
    grid.choose(range(1, 3, 5, 3)); pen.value = 'ok'; pen.dispatchEvent(new InputEvent('input', { bubbles: true })); key(pen, 'Enter', { ctrlKey: true });
    expect(column(sheet, 3, 7)).toEqual([null, 'ok', null, 'ok', null, 'ok', null]);
    grid.choose(range(1, 0, 5, 0)); key(pen, 'd', { ctrlKey: true });
    expect(column(sheet, 0, 6)).toEqual(['Crop', 'Mint', 'Basil', 'Mint', 'Radish', 'Mint']);
    // One row chosen takes the row in sight above it.
    grid.choose(range(3, 2)); key(pen, 'd', { ctrlKey: true });
    expect(column(sheet, 2, 6)).toEqual(['Beds', 3, 5, 3, 9, 1]);
    editor.fill(sheet, range(1, 2), range(1, 2, 5, 2));
    expect(column(sheet, 2, 6).filter((_, i) => i === 2 || i === 4)).toEqual([5, 9]);
  });
  it('keep their look', () => {
    const { wb, sheet, editor } = north();
    editor.setStyle(sheet, range(1, 0, 5, 0), { bold: true });
    expect([1, 2, 3, 4, 5].map((r) => !!wb.styles[sheet.cells.get(keyOf(r, 0))!.s].bold)).toEqual([true, false, true, false, true]);
  });
  it('are the only ones chosen: then it is said, and nothing changes', () => {
    const { sheet, editor } = north();
    for (const run of [() => editor.clear(sheet, range(2, 0, 2, 2)), () => editor.deleteRows(sheet, 2, 1), () => editor.copy(sheet, range(2, 0)), () => editor.setStyle(sheet, range(2, 0), { bold: true })]) expect(run).toThrow(/out of sight/);
    expect(column(sheet, 0, 6)).toEqual(CROPS.map((x) => x[0]));
  });
  it('and columns hidden by hand are left alone as well', () => {
    const wb = book([['a', 'b', 'c'], [1, 2, 3]]), sheet = wb.sheets[0], editor = new Editor(wb);
    sheet.cols.set(1, { hidden: true });
    editor.clear(sheet, range(1, 0, 1, 2)); expect([0, 1, 2].map((c) => sheet.cells.get(keyOf(1, c))?.v ?? null)).toEqual([null, 2, null]);
    editor.deleteColumns(sheet, 0, 3); expect([column(sheet, 0, 2), column(sheet, 1, 2)]).toEqual([['b', 2], [null, null]]);
  });
  it('stay with the buttons and keys a person uses', () => {
    const { wb } = north(), { d, act, go, pen, sheet } = screen(save(wb));
    go('A2:C6'); key(pen, 'Delete');
    expect(column(sheet(), 0, 6)).toEqual(['Crop', null, 'Basil', null, 'Radish', null]);
    d.undo(); go('A2:A4'); act('row-out');
    expect(column(sheet(), 0, 5)).toEqual(['Crop', 'Basil', 'Radish', 'Ginger', null]);
  });
  it('are quick to work around in a long list', () => {
    const wb = createWorkbook('xlsx'), sheet = wb.sheets[0], n = 100_000;
    for (let r = 0; r < n; r++) { sheet.cells.set(keyOf(r, 0), { v: r, s: 0 }); if (r % 2) sheet.rows.set(r, { hidden: true }); }
    sheet.cells.set(keyOf(0, 2), { v: null, f: `SUM(A1:A${n})`, s: 0 });
    const editor = new Editor(wb), from = performance.now();
    editor.deleteRows(sheet, 1, n - 1);
    expect([sheet.cells.size, at(sheet, 'A2')!.v, at(sheet, 'C1')!.f]).toEqual([n / 2 + 2, 1, `SUM(A1:A${n / 2 + 1})`]);
    expect(column(open(save(wb), 'a.xlsx').sheets[0], 0, 4)).toEqual([0, 1, 3, 5]);
    expect(performance.now() - from).toBeLessThan(15_000);
  });
  it('lines taken out in several places are counted right', () => {
    const s = takingOut('r', [2, 3, 6, 9, 10]), left = [...Array(14).keys()].filter((i) => ![2, 3, 6, 9, 10].includes(i));
    left.forEach((i, to) => expect([near(s, i), goneFrom(s, i)]).toEqual([to, 0]));
    expect([2, 3, 6, 9, 10].map((i) => goneFrom(s, i))).toEqual([2, 1, 1, 2, 1]);
    for (let a = 0; a < 14; a++) for (let b = a; b < 14; b++) { const in_ = left.flatMap((i, to) => (i >= a && i <= b ? [to] : [])); expect(span(s, a, b)).toEqual(in_.length ? [in_[0], in_[in_.length - 1]] : null); }
  });
});

describe('numbers of a text file with decimals of their own', () => {
  const money = 'What,Price\nSoil,12.50\nPots,8\nTwine,6.75\nSeed,100.00\nLabels,9.5\n';
  it('count, are sorted as numbers and come back as they were written', () => {
    const wb = csv(money), sheet = wb.sheets[0], editor = new Editor(wb);
    expect(column(sheet, 1, 6)).toEqual(['Price', 12.5, 8, 6.75, 100, 9.5]);
    editor.setInput(sheet, 6, 1, '=SUM(B2:B6)'); expect(at(sheet, 'B7')!.v).toBe(136.75);
    expect(back(wb)).toBe(`${money},136.75\n`);
    editor.sort(sheet, range(1, 0, 5, 1), [{ col: 1 }]);
    expect(back(wb)).toBe('What,Price\nTwine,6.75\nPots,8\nLabels,9.5\nSoil,12.50\nSeed,100.00\n,136.75\n');
  });
  it('are added up below the sheet, and the Sum button finds them', () => {
    const { act, go, pen, facts, sheet } = screen(new TextEncoder().encode(money), 'Money.csv');
    go('B2:B6'); expect(facts()).toMatch(/Sum: 136\.75 \| Average: 27\.35 \| Count: 5/); expect(facts()).not.toMatch(/looks? like/);
    go('B7'); act('sum'); key(pen, 'Enter');
    expect(at(sheet(), 'B7')!.v).toBe(136.75);
  });
  it('are kept to the letter when nothing but another cell changes', () => {
    const odd = ['1.10', '-0.50', '.50', '1,234.50', '$5.00', '-$5.00', '12.0%', '007', '+5', '1e3', '12345678901234567890', '0.1000000000000000055', ' 12', '1.', '-0', '-0.00', '0.00', 'HK$1,200.00', '1,2.5', '(5.00)', '2026-01-01'];
    const text = odd.map((x) => (/[," ]/.test(x) ? `"${x}"` : x)).join('\n') + '\n', wb = csv(text), sheet = wb.sheets[0];
    new Editor(wb).setInput(sheet, 30, 1, 'x');
    const read = open(save(wb), 'a.csv').sheets[0], was = open(new TextEncoder().encode(text), 'a.csv').sheets[0];
    expect(column(read, 0, 22)).toEqual(column(was, 0, 22));
    expect(back(wb).split('\n').slice(0, odd.length).map((x) => x.replace(/,+$/, '').replace(/^"(.*)"$/, '$1'))).toEqual(odd);
    expect([column(was, 0, 8), at(was, 'A11')!.v]).toEqual([[1.1, -0.5, 0.5, 1234.5, 5, -5, 0.12, '007'], '12345678901234567890']);
  });
  it('show their decimals in the edit field, and typing another number gives that number its own', () => {
    const wb = csv('12.50\n'), sheet = wb.sheets[0], editor = new Editor(wb);
    expect(editable(wb, sheet, 0, 0)).toBe('12.50');
    editor.setInput(sheet, 0, 0, '3.125'); expect(back(wb)).toBe('3.125\n');
    editor.setInput(sheet, 0, 0, '7.00'); expect([at(sheet, 'A1')!.v, back(wb)]).toEqual([7, '7.00\n']);
    editor.setInput(sheet, 0, 0, '7'); expect(back(wb)).toBe('7\n');
  });
  it('words that only look like numbers are told of below the sheet', () => {
    const { go, facts } = screen(new TextEncoder().encode('Price;Code\n12,50;007\n8;008\nfree;x\n'), 'a.csv');
    go('A2:A4'); expect(facts()).toMatch(/1 cell looks like a number but holds words, so it is not added up/);
    go('B2:B4'); expect(facts()).toMatch(/2 cells look like numbers but hold words/);
    expect([numberlike('12,50'), numberlike(' 12 '), numberlike('$5'), numberlike('A12'), numberlike('.'), numberlike('')]).toEqual([true, true, true, false, false, false]);
    expect([lasting('12.50'), lasting('1,234.50'), lasting('8'), lasting('007'), lasting('soil')]).toEqual(['0.00', '#,##0.00', undefined, undefined, undefined]);
  });
});

describe('words from another program on joined cells', () => {
  const joinedBook = () => { const wb = book([['a'], ['b']]), sheet = wb.sheets[0], editor = new Editor(wb); editor.merge(sheet, range(0, 0, 0, 1)); return { sheet, editor }; };
  it('are all to be seen: the joined cell under them is split', () => {
    const { sheet, editor } = joinedBook(), { grid, pen } = place(editor);
    grid.choose(range(0, 0, 0, 1)); clip(pen, 'paste', { 'text/plain': 'one\ttwo\tthree\nfour\tfive\tsix' });
    expect([0, 1, 2].map((c) => sheet.cells.get(keyOf(0, c))?.v)).toEqual(['one', 'two', 'three']);
    expect(sheet.merges).toEqual([]);
    editor.undo(); expect([sheet.merges.length, at(sheet, 'A1')!.v, at(sheet, 'B1')]).toEqual([1, 'a', undefined]);
  });
  it('one word goes in the joined cell, and half a joined cell is refused', () => {
    const { sheet, editor } = joinedBook(), { grid, pen } = place(editor);
    grid.choose(range(0, 0, 0, 1)); clip(pen, 'paste', { 'text/plain': 'one' });
    expect([at(sheet, 'A1')!.v, at(sheet, 'B1'), sheet.merges.length]).toEqual(['one', undefined, 1]);
    expect(() => editor.write(sheet, { r: 0, c: 1 }, [[{ input: 'x' }, { input: 'y' }]])).toThrow(/merged/);
    expect(() => editor.setCells(sheet, [{ r: 0, c: 1, input: 'x' }])).toThrow(/under a joined cell/);
    expect(at(sheet, 'B1')).toBeUndefined();
  });
  it('what an older file holds under a joined cell is not found by the finder', async () => {
    const wb = createWorkbook('xlsx'), sheet = wb.sheets[0];
    sheet.cells.set(keyOf(0, 0), { v: 'pots', s: 0 }); sheet.cells.set(keyOf(0, 1), { v: 'pots', s: 0 }); sheet.merges.push(range(0, 0, 0, 1)); sheet.dirty = wb.dirty = true;
    const { d } = screen(save(wb)), finder = newFinder(); finder.query.text = 'pots';
    expect((await search(d.find.pieces(), finder)).hits.length).toBe(1);
  });
});

describe('sorting with part of a table chosen', () => {
  const choose = (g: Range, rows: (string | number | null)[][] = CROPS) => { const d = place(book(rows)); d.grid.choose(g); return { ...d, s: sorting(d.grid) }; };
  it('keeps every row whole', () => {
    expect(choose(range(1, 2, 5, 2)).s.range).toEqual(range(1, 0, 5, 2));
    host.replaceChildren();
    const { go, act, sheet } = screen(save(book(CROPS)));
    go('C2:C6'); act('sort-up');
    expect([column(sheet(), 0, 6), column(sheet(), 2, 6)]).toEqual([['Crop', 'Ginger', 'Choi sum', 'Mint', 'Basil', 'Radish'], ['Beds', 1, 2, 3, 5, 9]]);
  });
  it('takes in only the rows that are chosen, and not a table beside an empty column', () => {
    expect(choose(range(1, 1, 3, 1)).s.range).toEqual(range(1, 0, 3, 2));
    host.replaceChildren();
    expect(choose(range(1, 0, 3, 0), CROPS.map((x) => [...x, null, 'note'])).s.range).toEqual(range(1, 0, 3, 2));
  });
});

describe('opening a large file', () => {
  const big = (format: 'xlsx' | 'ods' | 'csv', n = 20_000) => { const wb = createWorkbook(format), s = wb.sheets[0]; for (let r = 0; r < n; r++) { s.cells.set(keyOf(r, 0), { v: r, s: 0 }); s.cells.set(keyOf(r, 1), { v: `Row ${r}`, s: 0 }); } s.dirty = wb.dirty = true; return save(wb); };
  it('lets other work in between, and reads the same', async () => {
    for (const format of ['xlsx', 'ods', 'csv'] as const) {
      const bytes = big(format), name = `a.${format}`;
      let turns = 0, going = true;
      const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { turns++; if (going) port2.postMessage(0); }; port2.postMessage(0);
      const wb = await openBeside(bytes, name); going = false; port1.close();
      expect(turns, format).toBeGreaterThan(3);
      const whole = open(bytes, name);
      expect([...wb.sheets[0].cells], format).toEqual([...whole.sheets[0].cells]);
    }
  });
  it('shows what was read beforehand, and tells of a file that is broken', async () => {
    const bytes = big('xlsx', 50); await sheetEngine.ready!(bytes, 'n.xlsx');
    const { sheet } = screen(bytes); expect(column(sheet(), 1, 2)).toEqual(['Row 0', 'Row 1']);
    await expect(sheetEngine.ready!(new Uint8Array([0x50, 0x4b, 3, 4, 9]), 'n.xlsx')).rejects.toThrow(/damaged/);
  });
});
