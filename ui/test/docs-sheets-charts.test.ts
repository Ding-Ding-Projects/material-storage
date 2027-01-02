// Charts, filling, and what is typed but not finished: the parts of the sheet engine the screen needs.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { CellError, Editor, createWorkbook, keyOf, open, parseRef, save, type Sheet, type Workbook } from '../src/docs/sheets';

const at = (sheet: Sheet, ref: string) => { const p = parseRef(ref)!; return sheet.cells.get(keyOf(p.r, p.c)); };
const read = (sheet: Sheet, ref: string) => at(sheet, ref)?.v;
function fruit() {
  const wb = createWorkbook(), ed = new Editor(wb), sheet = wb.sheets[0];
  ed.setCells(sheet, [['', 'Sold', 'Left'], ['Apples', '3', '10'], ['Pears', '5', '4'], ['Plums', '=B2+B3', '1']].flatMap((row, r) => row.map((input, c) => ({ r, c, input }))));
  return { wb, ed, sheet };
}
const bars = (wb: Workbook) => ({ sheet: wb.sheets[0].id, title: 'Fruit & more', alt: 'Bars of fruit', kind: 'bar' as const, labels: true, at: { r: 5, c: 1, x: 4, y: 6 }, size: { w: 440, h: 300 }, series: [{ name: '', nameRef: 'Sheet1!$B$1', cats: 'Sheet1!$A$2:$A$4', vals: 'Sheet1!$B$2:$B$4', kind: 'bar' as const }] });
const parts = (wb: Workbook) => unzipSync(save(wb, 'xlsx'));
const text = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name] ?? new Uint8Array());

describe('a chart made here', () => {
  it('is in the file with its values, and comes back as it was', () => {
    for (const kind of ['bar', 'column', 'line', 'area', 'scatter', 'pie'] as const) {
      const { wb, ed } = fruit();
      ed.addChart({ ...bars(wb), kind });
      const files = parts(wb), back = open(zipSync(files), 'a.xlsx');
      expect(text(files, '[Content_Types].xml')).toContain('/xl/charts/chart1.xml');
      expect(text(files, 'xl/worksheets/sheet1.xml')).toMatch(/<drawing [^>]*r:id="rId\d+"/);
      expect(text(files, 'xl/charts/chart1.xml')).toContain('<c:v>8</c:v>');
      const c = back.charts[0];
      expect([back.charts.length, c.kind, c.title, c.alt, c.labels, c.at, c.size, c.fixed]).toEqual([1, kind, 'Fruit & more', 'Bars of fruit', true, { r: 5, c: 1, x: 4, y: 6 }, { w: 440, h: 300 }, undefined]);
      expect(c.series[0]).toMatchObject({ nameRef: 'Sheet1!$B$1', cats: 'Sheet1!$A$2:$A$4', vals: 'Sheet1!$B$2:$B$4' });
    }
  });
  it('can be changed and taken out again, leaving nothing behind', () => {
    const { wb, ed } = fruit();
    ed.addChart(bars(wb)); ed.addChart({ ...bars(wb), title: 'Second' });
    const next = open(zipSync(parts(wb)), 'a.xlsx'), edit = new Editor(next);
    edit.changeChart(1, { kind: 'line', title: 'Changed' });
    edit.removeChart(2);
    expect(next.dirty).toBe(true);
    const files = parts(next), last = open(zipSync(files), 'a.xlsx');
    expect(last.charts.map((c) => [c.title, c.kind, c.fixed])).toEqual([['Changed', 'line', undefined]]);
    expect(Object.keys(files).filter((f) => f.includes('charts/'))).toEqual(['xl/charts/chart1.xml']);
    expect(text(files, '[Content_Types].xml')).not.toContain('chart2');
    edit.undo(); edit.undo();
    expect(open(zipSync(parts(next)), 'a.xlsx').charts.map((c) => c.title)).toEqual(['Fruit & more', 'Second']);
  });
  it('follows its cells when rows are added and the sheet is renamed', () => {
    const { wb, ed, sheet } = fruit();
    ed.addChart(bars(wb));
    const next = open(zipSync(parts(wb)), 'a.xlsx'), edit = new Editor(next);
    edit.insertRows(next.sheets[0], 1, 2);
    edit.renameSheet(next.sheets[0], 'My fruit');
    const c = open(zipSync(parts(next)), 'a.xlsx').charts[0];
    expect([c.at.r, c.series[0].vals, c.fixed]).toEqual([7, "'My fruit'!$B$4:$B$6", undefined]);
    ed.addSheet('Other'); ed.deleteSheet(sheet);
    expect(wb.charts).toEqual([]);
    ed.undo();
    expect(wb.charts).toHaveLength(1);
  });
});

describe('a chart from another program', () => {
  /** A file of this editor whose chart part holds something this editor never writes. */
  function foreign() {
    const { wb, ed } = fruit();
    ed.addChart(bars(wb));
    const files = parts(wb);
    files['xl/charts/chart1.xml'] = strToU8(text(files, 'xl/charts/chart1.xml').replace('<c:gapWidth val="60"/>', '<c:gapWidth val="60"/><c:overlap val="35"/>'));
    return open(zipSync(files), 'a.xlsx');
  }
  it('is shown, kept to the byte and not changed', () => {
    const wb = foreign(), ed = new Editor(wb), before = text(wb.source!.files!, 'xl/charts/chart1.xml');
    expect(wb.charts[0].fixed).toBe(true);
    expect(() => ed.changeChart(1, { title: 'x' })).toThrow('kept as it is');
    expect(() => ed.removeChart(1)).toThrow('kept as it is');
    ed.setCells(wb.sheets[0], [{ r: 1, c: 1, input: '9' }]);
    expect(text(parts(wb), 'xl/charts/chart1.xml')).toBe(before);
  });
  it('still follows its cells, and nothing else in it moves', () => {
    const wb = foreign(), ed = new Editor(wb), before = text(wb.source!.files!, 'xl/charts/chart1.xml');
    ed.renameSheet(wb.sheets[0], 'Trees');
    expect(text(parts(wb), 'xl/charts/chart1.xml')).toBe(before.replaceAll('Sheet1!', 'Trees!'));
  });
});

describe('filling', () => {
  it('counts on, repeats, and copies formulas', () => {
    const wb = createWorkbook(), ed = new Editor(wb), s = wb.sheets[0];
    ed.setCells(s, [{ r: 0, c: 0, input: '2' }, { r: 1, c: 0, input: '4' }, { r: 0, c: 1, input: 'Room 09' }, { r: 0, c: 2, input: 'tea' }, { r: 0, c: 3, input: '=A1*2' }, { r: 0, c: 4, input: '2026-01-30' }, { r: 0, c: 5, input: '7' }]);
    ed.fill(s, { r1: 0, c1: 0, r2: 1, c2: 0 }, { r1: 0, c1: 0, r2: 3, c2: 0 });
    ed.fill(s, { r1: 0, c1: 1, r2: 0, c2: 5 }, { r1: 0, c1: 1, r2: 2, c2: 5 });
    expect([read(s, 'A3'), read(s, 'A4'), read(s, 'B2'), read(s, 'B3'), read(s, 'C3'), read(s, 'D2'), read(s, 'D3'), read(s, 'F3')]).toEqual([6, 8, 'Room 10', 'Room 11', 'tea', 8, 12, 7]);
    expect((read(s, 'E3') as number) - (read(s, 'E1') as number)).toBe(2);
    ed.fill(s, { r1: 2, c1: 0, r2: 3, c2: 0 }, { r1: 1, c1: 0, r2: 3, c2: 0 });
    expect(read(s, 'A2')).toBe(4);
    ed.undo(); ed.undo();
    expect(ed.changed).toMatchObject({ range: { r1: 1, r2: 2 } });
    expect(at(s, 'B2')).toBeUndefined();
  });
});

describe('what is being typed', () => {
  it('is in a copy of the file, and nowhere else', () => {
    const { wb, ed, sheet } = fruit();
    ed.undo(); ed.redo(); wb.dirty = false;
    let heard = 0;
    ed.subscribe(() => heard++);
    const inside = ed.pending(sheet, 1, 1, '100', () => open(save(wb, 'xlsx'), 'a.xlsx').sheets[0]);
    expect([read(inside, 'B2'), read(inside, 'B4')]).toEqual([100, 105]);
    expect([read(sheet, 'B2'), read(sheet, 'B4'), heard, wb.dirty, ed.canRedo]).toEqual([3, 8, 0, false, false]);
    // A formula that is not finished is kept as the words it is so far.
    expect(ed.pending(sheet, 1, 1, '=SUM((', () => read(sheet, 'B2'))).toBe('=SUM((');
    expect(read(sheet, 'B4')).not.toBeInstanceOf(CellError);
  });
});
