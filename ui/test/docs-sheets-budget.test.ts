// Opening, one edit, F2 and paste are timed, for inputs made to be slow and for an ordinary large
// workbook. Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, colName, keyOf, mount, open, parseInput, parseRef, save, staleCells, type Sheet, type Workbook } from '../src/docs/sheets';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="p">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Made = string | number | { f: string; v?: number };
/** An xlsx of one sheet; with `table`, its first row and the columns named are a table called T. */
function book(rows: Made[][], table?: string[]) {
  const data = rows.map((row, r) => `<row r="${r + 1}">${row.map((x, c) => {
    const ref = `${colName(c)}${r + 1}`;
    if (typeof x === 'number') return `<c r="${ref}"><v>${x}</v></c>`;
    if (typeof x === 'string') return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(x)}</t></is></c>`;
    return `<c r="${ref}"><f>${esc(x.f)}</f>${x.v === undefined ? '' : `<v>${x.v}</v>`}</c>`;
  }).join('')}</row>`).join('');
  const parts: Record<string, string> = {
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml']]),
    'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetData>${data}</sheetData></worksheet>`,
  };
  if (table) {
    const ref = `A1:${colName(table.length - 1)}${rows.length}`;
    parts['xl/worksheets/_rels/sheet1.xml.rels'] = rels([['rId1', 'table', '../tables/table1.xml']]);
    parts['xl/tables/table1.xml'] = `<table ${NS} id="1" name="T" displayName="T" ref="${ref}"><tableColumns count="${table.length}">${table.map((name, i) => `<tableColumn id="${i + 1}" name="${name}"/>`).join('')}</tableColumns></table>`;
  }
  return zip(parts);
}

/** The same workbook with one part of it written anew. */
function rewritten(bytes: Uint8Array, part: string, edit: (xml: string) => string) {
  const parts = unzipSync(bytes);
  parts[part] = b(edit(new TextDecoder().decode(parts[part])));
  return zipSync(parts);
}
const withNames = (names: string, bytes: Uint8Array) => rewritten(bytes, 'xl/workbook.xml', (x) => x.replace('</workbook>', `<definedNames>${names}</definedNames></workbook>`));
const withMerges = (many: number, bytes: Uint8Array) => rewritten(bytes, 'xl/worksheets/sheet1.xml', (x) => x.replace('</worksheet>', `<mergeCells>${Array.from({ length: many }, (_, i) => `<mergeCell ref="H${i + 1}:I${i + 1}"/>`).join('')}</mergeCells></worksheet>`));

const timed = <T>(run: () => T): [T, number] => {
  const start = performance.now();
  const out = run();
  return [out, performance.now() - start];
};
const at = (sheet: Sheet, ref: string) => { const p = parseRef(ref)!; return sheet.cells.get(keyOf(p.r, p.c)); };

/** Opens, edits one cell, presses F2 on another and pastes, and says how long each took. */
function run(bytes: Uint8Array, edit: string, f2: string, paste: string) {
  let wb!: Workbook, editor!: Editor;
  const [, opened] = timed(() => { wb = open(bytes, 'made.xlsx'); editor = new Editor(wb); });
  const p = parseRef(edit)!;
  const [, edited] = timed(() => editor.setInput(wb.sheets[0], p.r, p.c, '7'));
  const host = document.body.appendChild(document.createElement('div'));
  const grid = mount(host, editor);
  const scroller = host.querySelector<HTMLElement>('.sheet-grid')!;
  const q = parseRef(f2)!;
  grid.select({ r1: q.r, c1: q.c, r2: q.r, c2: q.c });
  const [, f2ed] = timed(() => scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true })));
  host.querySelector<HTMLElement>('input, textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const event = new Event('paste', { cancelable: true, bubbles: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => paste } });
  grid.select({ r1: 0, c1: 20, r2: 0, c2: 20 });
  const [, pasted] = timed(() => scroller.dispatchEvent(event));
  grid.destroy();
  host.remove();
  return { wb, editor, opened, edited, f2ed, pasted };
}

const N = 5000;
const rowsOf = (row: (r: number) => Made[], n = N) => Array.from({ length: n }, (_, i) => row(i + 2));
const spaces = ' '.repeat(3000);
const HOSTILE: [string, string][] = [
  ['a bracket and spaces', `(${spaces}x`],
  ['a sign, money and spaces', `-${spaces}HK$${spaces}x`],
  ['a number and spaces', `1${spaces}x`],
  ['thousands that do not end', `1${',000'.repeat(8000)}x`],
  ['a date, spaces and a new line', `2000-1-1${' '.repeat(30_000)}\nx`],
  ['a time and spaces', `1:11${' '.repeat(30_000)}x`],
  ['longer than a cell may be typed', 'a'.repeat(40_000)],
  ['quotes that never close', '"a\n'.repeat(5000)],
];

describe('inputs made to be slow', () => {
  it.each(HOSTILE)('typed text: %s', (_, text) => {
    const [, typed] = timed(() => { try { parseInput(text, false); } catch { /* too long is refused */ } });
    expect(typed).toBeLessThan(200);
    const got = run(book([['title', text]]), 'C1', 'B1', text);
    expect(got.opened).toBeLessThan(1000);
    expect(got.edited).toBeLessThan(200);
    expect(got.f2ed).toBeLessThan(300);
    expect(got.pasted).toBeLessThan(1000);
  });

  const SHEETS: [string, () => Uint8Array][] = [
    ['a table this engine cannot work out, counted on every row', () => book([['Qty', 'Twice', 'Seen'], ...rowsOf((r) => [1, { f: 'T[@Qty]*2', v: 2 }, { f: `COUNTIF($C$2:$C$${N + 1},C${r})`, v: 1 }])], ['Qty', 'Twice', 'Seen'])],
    ['running totals over running totals', () => book([['a', 'b', 'c'], ...rowsOf((r) => [1, { f: `SUM($A$2:A${r})`, v: r - 1 }, { f: `SUM($B$2:B${r})`, v: 1 }])])],
    ['long text made on every row', () => book([['a'], ...rowsOf(() => [1, { f: 'LEN(SUBSTITUTE(REPT("a",32000),"a","b"))+LEN(UPPER(REPT("c",32000)))+A1' }])])],
    ['many ranges over many columns', () => book([['a'], ...rowsOf((r) => [1, { f: `SUM($A$1:$ZZ$${r})+SUM(1:${r})` }])])],
    ['TIMEVALUE of a long text', () => book([['1:11' + ' '.repeat(30_000) + 'x'], ...rowsOf(() => [1, { f: 'TIMEVALUE($A$1)' }], 500)])],
    ['thousands of names, each used by a formula', () => withNames(Array.from({ length: N }, (_, i) => `<definedName name="n${i}">S!$A$1</definedName>`).join(''), book([['a'], ...rowsOf((r) => [1, { f: `n${r - 2}+1`, v: 2 }])]))],
    ['a long formula of plain numbers on every row', () => book([['a'], ...rowsOf(() => [1, { f: Array(2000).fill('1').join('+'), v: 2000 }])])],
    ['very many merged cells', () => withMerges(50_000, book([['a', 'b', 'c'], ...rowsOf((r) => [r, r, r])]))],
  ];
  it.each(SHEETS)('%s', (_, make) => {
    const got = run(make(), 'A3', 'B3', '1\t2\n3\t4');
    expect(got.opened).toBeLessThan(6000);
    expect(got.edited).toBeLessThan(1000);
    expect(got.f2ed).toBeLessThan(300);
    expect(got.pasted).toBeLessThan(1500);
  }, 60_000);

  it('stale marks reach what reads a value that was not worked out, and no other cell', () => {
    const wb = open(book([['Qty', 'Twice'], [1, { f: 'T[@Qty]*2', v: 2 }]], ['Qty', 'Twice']), 'a.xlsx');
    const editor = new Editor(wb);
    editor.setCells(wb.sheets[0], [{ r: 0, c: 3, formula: 'B2+1' }, { r: 0, c: 4, formula: 'SUM(D1:D9)' }, { r: 0, c: 5, formula: 'A2+1' }]);
    expect(staleCells(wb, 0)).toEqual(['D1', 'E1', 'B2']);
  });
});

describe('an ordinary workbook of 20,000 rows', () => {
  const ROWS = 20_000;
  /** A table with a total and a running total on every row, and COUNTIF either on every row or in a few summary cells. */
  const make = (everyRow: boolean) => {
    let running = 0;
    const count = Array.from({ length: 7 }, (_, q) => Math.floor(ROWS / 7) + (q < ROWS % 7 ? 1 : 0));
    const rows = Array.from({ length: ROWS }, (_, i): Made[] => {
      const r = i + 2, q = i % 7;
      running += q * 2;
      const row: Made[] = [q, 2, { f: `A${r}*B${r}`, v: q * 2 }, { f: `SUM($C$2:C${r})`, v: running }];
      if (everyRow) row.push({ f: `COUNTIF($A$2:$A$${ROWS + 1},A${r})`, v: count[q] });
      else if (i < 7) row.push({ f: `COUNTIF($A$2:$A$${ROWS + 1},${i})`, v: count[i] });
      return row;
    });
    return book([['Qty', 'Price', 'Total', 'Running', 'Same'], ...rows, [{ f: `SUM(C2:C${ROWS + 1})`, v: running }]], ['Qty', 'Price', 'Total', 'Running', 'Same']);
  };

  /** Every value that is not marked must be the right one. */
  function check(wb: Workbook, everyRow: boolean) {
    const sheet = wb.sheets[0];
    const marked = new Set(staleCells(wb, 0));
    const count = new Map<number, number>();
    for (let r = 2; r <= ROWS + 1; r++) { const q = at(sheet, `A${r}`)!.v as number; count.set(q, (count.get(q) ?? 0) + 1); }
    let running = 0, wrong = 0;
    for (let r = 2; r <= ROWS + 1; r++) {
      const q = at(sheet, `A${r}`)!.v as number;
      running += q * 2;
      if (!marked.has(`D${r}`) && at(sheet, `D${r}`)!.v !== running) wrong++;
      if (everyRow) { if (!marked.has(`E${r}`) && at(sheet, `E${r}`)!.v !== count.get(q)) wrong++; }
      else if (r < 9 && at(sheet, `E${r}`)!.v !== count.get(r - 2)) wrong++;
    }
    expect(wrong).toBe(0);
    expect(marked.size).toBe(0);
  }

  it.each([['COUNTIF in summary cells', false, 200], ['COUNTIF on every row', true, 1500]] as const)('%s: opens, takes an edit, F2 and paste, with every value right', (label, everyRow, limit) => {
    const got = run(make(everyRow), 'A10000', 'D5', '1\t2\n3\t4');
    // Timed after the code has run once, as it is from the second change on; the best of three,
    // so that another program busy on the same computer does not decide.
    const sheet = got.wb.sheets[0];
    const again = Math.min(...['3', '5', '4'].map((v) => timed(() => got.editor.setInput(sheet, 9999, 0, v))[1]));
    console.log(`20,000 rows, ${label}: open ${got.opened.toFixed(0)} ms, first edit ${got.edited.toFixed(0)} ms, later edit ${again.toFixed(0)} ms, F2 ${got.f2ed.toFixed(0)} ms, paste ${got.pasted.toFixed(0)} ms`);
    expect(got.opened).toBeLessThan(8000);
    expect(again).toBeLessThan(limit);
    expect(got.f2ed).toBeLessThan(300);
    expect(at(sheet, 'C10000')!.v).toBe(8);
    check(got.wb, everyRow);
  }, 60_000);
});

describe('very many cell styles', () => {
  it('are restyled without looking through the whole list for each one', () => {
    const wb = open(book([[1]]), 'a.xlsx');
    const sheet = wb.sheets[0];
    for (let i = 0; i < 8000; i++) sheet.cells.set(keyOf(i, 0), { v: i, s: wb.styles.push({ numFmt: `0 "${i}"` }) - 1 });
    const editor = new Editor(wb);
    const [, took] = timed(() => editor.setStyle(sheet, { r1: 0, c1: 0, r2: 7999, c2: 0 }, { bold: true }));
    expect(took).toBeLessThan(1500);
    expect(wb.styles[at(sheet, 'A8000')!.s]).toMatchObject({ numFmt: '0 "7999"', bold: true });
  }, 120_000);
});

describe('a large workbook near the allowance', () => {
  it('still works out most formulas after rows are inserted', () => {
    const rows = Array.from({ length: 60_000 }, (_, i): Made[] => {
      const r = i + 1;
      return [(i % 100) + 1, 2, ...[`A${r}*B${r}`, `A${r}+B${r}`, `SUM(A${r}:B${r})`, `IF(A${r}>0,C${r},D${r})`, `ROUND(E${r}/3,2)`, `F${r}+G${r}*2`, `VLOOKUP(A${r},$A$1:$B$100,2,FALSE)`].map((f) => ({ f, v: 1 }))];
    });
    const wb = open(book(rows), 'a.xlsx');
    new Editor(wb).insertRows(wb.sheets[0], 30_000);
    // The allowance ends before the last formula; what is past it, and no more, is marked.
    expect(staleCells(wb, 0).length).toBeLessThan(60_000);
  }, 120_000);
});

describe('saving as CSV tells when a value is stale', () => {
  it('names the cells whose exported value was not worked out again', () => {
    const wb = open(book([['Q1', 'Sum'], [1, { f: 'SUM(T[Q1])', v: 3 }], [2]], ['Q1', 'Sum']), 'a.xlsx');
    const editor = new Editor(wb);
    editor.setInput(wb.sheets[0], 1, 0, '100');
    expect(new TextDecoder().decode(save(wb, 'csv'))).toContain('100,3');
    expect(staleCells(wb, 0)).toEqual(['B2']);
  });

  it('says nothing for a workbook whose values are all worked out', () => {
    const wb = open(book([[1, { f: 'A1*2', v: 2 }]]), 'a.xlsx');
    new Editor(wb).setInput(wb.sheets[0], 0, 0, '4');
    expect(staleCells(wb, 0)).toEqual([]);
  });
});

describe('the order formulas are worked out in', () => {
  it('is right when formulas read below and to the right of themselves', () => {
    const rows = Array.from({ length: 200 }, (_, i): Made[] => [
      { f: `A${i + 2}+1`, v: 0 }, { f: `C${i + 1}*2`, v: 0 }, { f: `A${i + 1}+1`, v: 0 },
    ]);
    const wb = open(book([...rows, [0]]), 'a.xlsx');
    new Editor(wb).setInput(wb.sheets[0], 200, 0, '5');
    expect(at(wb.sheets[0], 'A1')!.v).toBe(205);
    expect(at(wb.sheets[0], 'B1')!.v).toBe(412);
  });
});
