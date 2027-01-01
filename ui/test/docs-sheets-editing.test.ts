// What typing, cutting, copying, pasting and renaming a header do to a sheet. Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, formatValue, keyOf, mount, open, parseInput, parseRef, save, createWorkbook, type Sheet } from '../src/docs/sheets';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const part = (bytes: Uint8Array, name: string) => new TextDecoder().decode(unzipSync(bytes)[name]);
const key = (ref: string) => { const p = parseRef(ref)!; return keyOf(p.r, p.c); };
const at = (sheet: Sheet, ref: string) => sheet.cells.get(key(ref));
const range = (a: string, z = a) => { const x = parseRef(a)!, y = parseRef(z)!; return { r1: x.r, c1: x.c, r2: y.r, c2: y.c }; };

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="p">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
function book(data: string, extra: Record<string, string> = {}, sheetRels: [string, string, string][] = []) {
  return zip({
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml']]),
    'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetData>${data}</sheetData></worksheet>`,
    ...(sheetRels.length ? { 'xl/worksheets/_rels/sheet1.xml.rels': rels(sheetRels) } : {}),
    ...extra,
  });
}
const t = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
const n = (ref: string, v: number, s = '') => `<c r="${ref}"${s}><v>${v}</v></c>`;

function grid(wb = createWorkbook()) {
  const host = document.body.appendChild(document.createElement('div'));
  const g = mount(host, wb);
  const scroller = host.querySelector<HTMLElement>('.sheet-grid')!;
  let held = '';
  const clip = (type: 'copy' | 'cut' | 'paste', text = held) => {
    const e = new Event(type, { cancelable: true, bubbles: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => text, setData: (_: string, v: string) => { held = v; } } });
    scroller.dispatchEvent(e);
  };
  const press = (k: string, target: Element = scroller) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  return { host, g, sheet: g.sheet, wb, clip, press, held: () => held };
}

describe('cut, copy and paste inside the grid move the cells, not their shown text', () => {
  const made = () => {
    const x = grid();
    x.g.editor.setCells(x.sheet, [{ r: 0, c: 0, value: 1234.5678 }, { r: 0, c: 1, value: 88.125 }, { r: 0, c: 2, formula: 'A1*2' }, { r: 0, c: 3, formula: 'C1+1' }]);
    x.g.editor.setStyle(x.sheet, range('A1'), { numFmt: '"HK$"#,##0.00' });
    x.g.editor.setStyle(x.sheet, range('B1'), { numFmt: '0.00' });
    return x;
  };
  const fmt = (x: ReturnType<typeof made>, ref: string) => x.wb.styles[at(x.sheet, ref)!.s].numFmt;

  it('cut leaves the cells until they are pasted, then moves them whole', () => {
    const x = made();
    x.g.select(range('A1', 'C1'));
    x.clip('cut');
    expect(at(x.sheet, 'A1')!.v).toBe(1234.5678);
    x.g.select(range('A3'));
    x.clip('paste');
    expect([at(x.sheet, 'A3')!.v, at(x.sheet, 'B3')!.v, at(x.sheet, 'C3')!.f]).toEqual([1234.5678, 88.125, 'A3*2']);
    expect([fmt(x, 'A3'), fmt(x, 'B3')]).toEqual(['"HK$"#,##0.00', '0.00']);
    expect([at(x.sheet, 'A1'), at(x.sheet, 'B1'), at(x.sheet, 'C1')]).toEqual([undefined, undefined, undefined]);
    // A formula outside that read a moved cell follows it.
    expect(at(x.sheet, 'D1')!.f).toBe('C3+1');
    x.g.editor.undo();
    expect([at(x.sheet, 'A1')!.v, at(x.sheet, 'C1')!.f, at(x.sheet, 'D1')!.f, at(x.sheet, 'A3')]).toEqual([1234.5678, 'A1*2', 'C1+1', undefined]);
    x.g.destroy();
  });

  it('copy keeps numbers and formats, and moves relative references', () => {
    const x = made();
    x.g.select(range('A1', 'C1'));
    x.clip('copy');
    x.g.select(range('B3'));
    x.clip('paste');
    expect([at(x.sheet, 'B3')!.v, at(x.sheet, 'C3')!.v, at(x.sheet, 'D3')!.f]).toEqual([1234.5678, 88.125, 'B3*2']);
    expect(fmt(x, 'B3')).toBe('"HK$"#,##0.00');
    expect(at(x.sheet, 'A1')!.v).toBe(1234.5678);
    x.g.destroy();
  });

  it('text from elsewhere is still typed in, and a cell changed after cutting is not lost', () => {
    const x = made();
    x.g.select(range('A1'));
    x.clip('cut');
    x.g.editor.setInput(x.sheet, 0, 0, '7');
    x.g.select(range('A5'));
    x.clip('paste');
    expect([at(x.sheet, 'A1')!.v, at(x.sheet, 'A5')!.v]).toEqual([7, 1234.5678]);
    x.clip('paste', 'plain');
    expect(at(x.sheet, 'A5')!.v).toBe('plain');
    x.g.destroy();
  });
});

describe('pasting quoted cells', () => {
  it('keeps a line break inside its cell', () => {
    const x = grid();
    x.clip('paste', 'Name\tAddress\r\nChan\t"Flat 3\nKing Road"\r\nLee\tX\r\n');
    expect([...x.sheet.cells.values()].map((c) => c.v)).toEqual(['Name', 'Address', 'Chan', 'Flat 3\nKing Road', 'Lee', 'X']);
    x.g.select(range('A10'));
    x.clip('paste', 'say "hi"\t5" pipe\t"a""b"\t"open\t"c" d');
    expect(['A10', 'B10', 'C10', 'D10', 'E10'].map((r) => at(x.sheet, r)?.v)).toEqual(['say "hi"', '5" pipe', 'a"b', '"open', '"c" d']);
    x.g.destroy();
  });
  it('copies such a cell out quoted', () => {
    const x = grid();
    x.g.editor.setCells(x.sheet, [{ r: 0, c: 0, value: 'one\ntwo' }, { r: 0, c: 1, value: '"q"' }]);
    x.g.select(range('A1', 'B1'));
    x.clip('copy');
    expect(x.held()).toBe('"one\ntwo"\t"""q"""');
    x.g.destroy();
  });
});

describe('the field for editing a cell holds the stored number', () => {
  it('in full, and typing it back changes nothing', () => {
    const x = grid();
    const values = [4891234567890, 1234567.891234, 0.000123456789012345, 1e21, -0.1];
    x.g.editor.setCells(x.sheet, values.map((value, r) => ({ r, c: 0, value })));
    const shown = values.map((_, r) => {
      x.g.select({ r1: r, c1: 0, r2: r, c2: 0 });
      x.press('F2');
      const field = x.host.querySelector('input')!;
      const text = field.value;
      x.press('Escape', field);
      return text;
    });
    expect(shown.slice(0, 2)).toEqual(['4891234567890', '1234567.891234']);
    expect(shown.map((s) => parseInput(s, false).v)).toEqual(values);
    x.g.destroy();
  });
});

describe('typed text Excel reads as a number', () => {
  it.each([['.5', 0.5], ['+5', 5], ['1,200.', 1200], ['$1,200', 1200], ['HK$1,234.50', 1234.5], ['-$5', -5], ['($5.00)', -5], ['45 %', 0.45], ['-.5%', -0.005]])('%s', (text, v) => {
    expect(parseInput(text, false).v).toBeCloseTo(v, 12);
  });
  it.each(['007', '00.5', '1,20', '$', '.', '+', '(852)', '1234567890123456', '$1e3'])('%s stays text', (text) => {
    expect(parseInput(text, false).v).toBe(text);
  });
  it('keeps the money sign in the format', () => {
    expect(formatValue(1234.5, parseInput('HK$1,234.50', false).fmt!, false).text).toBe('HK$1,234.50');
    expect(formatValue(1200, parseInput('$1,200', false).fmt!, false).text).toBe('$1,200');
  });
});

describe('built-in East Asian date formats', () => {
  const ids = [27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58];
  const styles = `<styleSheet xmlns="x"><cellXfs count="${ids.length + 3}"><xf numFmtId="0"/>${[...ids, 32, 33].map((id) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs></styleSheet>`;
  it('show dates as dates and times as times', () => {
    const data = `<row r="1">${ids.map((_, i) => n(`${String.fromCharCode(65 + i)}1`, 46090, ` s="${i + 1}"`)).join('')}</row><row r="2">${n('A2', 0.5, ` s="${ids.length + 1}"`)}${n('B2', 0.5, ` s="${ids.length + 2}"`)}</row>`;
    const wb = open(book(data, { 'xl/styles.xml': styles }), 'a.xlsx');
    const text = (ref: string) => { const c = at(wb.sheets[0], ref)!; return formatValue(c.v, wb.styles[c.s].numFmt, false).text; };
    expect(ids.map((_, i) => text(`${String.fromCharCode(65 + i)}1`))).toEqual(ids.map(() => '2026-03-09'));
    expect([text('A2'), text('B2')]).toEqual(['12:00', '12:00:00']);
    expect(new TextDecoder().decode(save(wb, 'csv'))).toContain('2026-03-09');
  });
  it('a new date style is not given a locale id', () => {
    const wb = open(book(`<row r="1">${n('A1', 46090)}</row>`, { 'xl/styles.xml': styles }), 'a.xlsx');
    new Editor(wb).setStyle(wb.sheets[0], range('A1'), { numFmt: 'yyyy-mm-dd' });
    expect(part(save(wb), 'xl/styles.xml')).toMatch(/<xf numFmtId="14"[^>]*applyNumberFormat="1"/);
  });
});

describe('the header cells of an Excel table', () => {
  const table = '<table xmlns="x" id="1" name="Sales" displayName="Sales" ref="A1:B3" totalsRowCount="0"><autoFilter ref="A1:B3"/><tableColumns count="2"><tableColumn id="1" name="Price" dataDxfId="3"/><tableColumn id="2" name="Twice"><calculatedColumnFormula>Sales[[#This Row],[Price]]*2</calculatedColumnFormula></tableColumn></tableColumns><tableStyleInfo name="T"/></table>';
  const made = () => {
    const wb = open(book(`<row r="1">${t('A1', 'Price')}${t('B1', 'Twice')}</row><row r="2">${n('A2', 5)}<c r="B2"><f>Sales[[#This Row],[Price]]*2</f><v>10</v></c></row><row r="3">${n('A3', 6)}${t('B3', 'x')}</row><row r="5"><c r="A5"><f>SUM(Sales[Price])</f><v>11</v></c></row>`, { 'xl/tables/t.xml': table }, [['rId1', 'table', '../tables/t.xml']]), 'a.xlsx');
    return { wb, e: new Editor(wb), s: wb.sheets[0] };
  };
  const names = (wb: ReturnType<typeof made>['wb']) => [...part(save(wb), 'xl/tables/t.xml').matchAll(/<tableColumn [^>]*?name="([^"]*)"/g)].map((m) => m[1]);

  it('rename the column, and the formulas that name it', () => {
    const { wb, e, s } = made();
    e.setInput(s, 0, 0, 'Cost (HK)');
    expect(names(wb)).toEqual(['Cost (HK)', 'Twice']);
    expect(at(s, 'A5')!.f).toBe('SUM(Sales[Cost (HK)])');
    expect(at(s, 'B2')!.f).toBe('Sales[[#This Row],[Cost (HK)]]*2');
    expect(part(save(wb), 'xl/tables/t.xml')).toContain('<calculatedColumnFormula>Sales[[#This Row],[Cost (HK)]]*2</calculatedColumnFormula>');
    expect(part(save(wb), 'xl/tables/t.xml')).toContain('<tableStyleInfo name="T"/>');
    e.undo();
    expect([at(s, 'A5')!.f, names(wb)]).toEqual(['SUM(Sales[Price])', ['Price', 'Twice']]);
  });
  it('stay text, never empty and never twice the same', () => {
    const { wb, e, s } = made();
    e.setInput(s, 0, 0, '2026-03-09');
    expect([at(s, 'A1')!.v, names(wb)[0]]).toEqual(['2026-03-09', '2026-03-09']);
    e.clear(s, range('A1'));
    expect([at(s, 'A1')!.v, names(wb)[0]]).toEqual(['Column1', 'Column1']);
    e.setInput(s, 0, 0, 'twice');
    expect([at(s, 'A1')!.v, names(wb)[0]]).toEqual(['twice2', 'twice2']);
    e.setCells(s, [{ r: 0, c: 0, value: 12 }]);
    expect([at(s, 'A1')!.v, names(wb)[0]]).toEqual(['12', '12']);
    expect(() => e.setInput(s, 0, 0, '=A2')).toThrow();
  });
  it('are not moved by sorting or cutting', () => {
    const { e, s } = made();
    expect(() => e.sort(s, range('A1', 'B3'), [{ col: 0 }])).toThrow();
    expect(() => e.paste(e.copy(s, range('A1', 'A2'), true), s, { r: 7, c: 0 })).toThrow();
  });
  it('leave the table part alone when no header changed', () => {
    const { wb, e, s } = made();
    e.setInput(s, 1, 0, '9');
    expect(part(save(wb), 'xl/tables/t.xml')).toBe(table);
  });
});

describe('a formula this engine cannot work out', () => {
  it('is marked, with what reads it', () => {
    const wb = open(book(`<row r="1">${n('A1', 10)}<c r="B1"><f>SUM(Table1[Q1])</f><v>10</v></c><c r="C1"><f>B1+1</f><v>11</v></c><c r="D1"><f>A1+1</f><v>11</v></c></row>`), 'a.xlsx');
    const x = grid(wb);
    x.g.editor.setInput(x.sheet, 0, 0, '99');
    const marked = (ref: string) => x.host.querySelector<HTMLElement>(`[data-cell="${ref}"]`)!;
    expect(['A1', 'B1', 'C1', 'D1'].map((r) => marked(r).classList.contains('sheet-stale'))).toEqual([false, true, true, false]);
    expect(marked('B1').title).not.toBe('');
    x.g.destroy();
  });
});

describe('a Big5 table with Chinese straight after Latin letters', () => {
  it('reads as Chinese', () => {
    // A座,B房 and T恤 as Big5.
    const bytes = new Uint8Array([0x41, 0xae, 0x79, 0x2c, 0x42, 0xa9, 0xd0, 0x0a, 0x54, 0xab, 0xf2]);
    const wb = open(bytes, 'a.csv');
    expect([...wb.sheets[0].cells.values()].map((c) => c.v)).toEqual(['A座', 'B房', 'T恤']);
  });
});

describe('the same faults elsewhere', () => {
  it('a cell of several lines is not flattened by opening and leaving its field', () => {
    const x = grid();
    x.g.editor.setCells(x.sheet, [{ r: 0, c: 0, value: 'one\ntwo' }]);
    x.press('F2');
    const field = x.host.querySelector<HTMLTextAreaElement>('textarea, input[aria-label]')!;
    expect(field.value).toBe('one\ntwo');
    x.press('Enter', field);
    expect(at(x.sheet, 'A1')!.v).toBe('one\ntwo');
    x.g.destroy();
  });
  it('a long number is copied out in full', () => {
    const x = grid();
    x.g.editor.setCells(x.sheet, [{ r: 0, c: 0, value: 4891234567890 }]);
    x.clip('copy');
    expect(x.held()).toBe('4891234567890');
    x.g.destroy();
  });
  it('money, accounting and Thai built-in ids are not plain serial numbers', () => {
    const ids = [5, 7, 42, 44, 61, 71, 75];
    const styles = `<styleSheet xmlns="x"><cellXfs count="${ids.length + 1}"><xf numFmtId="0"/>${ids.map((id) => `<xf numFmtId="${id}"/>`).join('')}</cellXfs></styleSheet>`;
    const wb = open(book(`<row r="1">${ids.map((_, i) => n(`${String.fromCharCode(65 + i)}1`, 46090, ` s="${i + 1}"`)).join('')}</row>`, { 'xl/styles.xml': styles }), 'a.xlsx');
    const shown = ids.map((_, i) => { const c = at(wb.sheets[0], `${String.fromCharCode(65 + i)}1`)!; return formatValue(c.v, wb.styles[c.s].numFmt, false).text.trim().replace(/\s+/g, ' '); });
    expect(shown).toEqual(['$46,090', '$46,090.00', '$46,090', '$46,090.00', '46,090', '2026-03-09', '0:00']);
  });
});

describe('a plain cell moved into a column with a default style in an OpenDocument file', () => {
  it('stays plain', () => {
    const ns = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:number="n"';
    const content = `<office:document-content ${ns}><office:automatic-styles><number:percentage-style style:name="N1"><number:number number:decimal-places="0" number:min-integer-digits="1"/><number:text>%</number:text></number:percentage-style><style:style style:name="pct" style:family="table-cell" style:data-style-name="N1"/></office:automatic-styles><office:body><office:spreadsheet><table:table table:name="S"><table:table-column/><table:table-column table:default-cell-style-name="pct"/><table:table-row><table:table-cell office:value-type="float" office:value="3"><text:p>3</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`;
    const file = zip({ mimetype: 'application/vnd.oasis.opendocument.spreadsheet', 'content.xml': content });
    for (const cut of [true, false]) {
      const wb = open(file, 'a.ods');
      const e = new Editor(wb);
      e.paste(e.copy(wb.sheets[0], range('A1'), cut), wb.sheets[0], { r: 0, c: 1 });
      const again = open(save(wb), 'a.ods');
      const cell = at(again.sheets[0], 'B1')!;
      expect([cell.v, again.styles[cell.s].numFmt]).toEqual([3, 'General']);
    }
  });
});
