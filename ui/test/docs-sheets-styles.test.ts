// What a style, a number format or a name said must survive an edit: a new style is a copy of the
// old one with only the changed properties. Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, createWorkbook, formatValue, keyOf, open, save, parseRef, type Sheet, type Workbook } from '../src/docs/sheets';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const part = (bytes: Uint8Array, name = 'content.xml') => new TextDecoder().decode(unzipSync(bytes)[name]);
const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(parseRef(ref)!.r, parseRef(ref)!.c));
const range = (ref: string) => { const p = parseRef(ref)!; return { r1: p.r, c1: p.c, r2: p.r, c2: p.c }; };
const show = (wb: Workbook, ref: string) => { const cell = at(wb.sheets[0], ref)!; return formatValue(cell.v, wb.styles[cell.s].numFmt, false).text; };

const NS = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f" xmlns:of="of" xmlns:number="n"';
const ods = (automatic: string, body: string, common = '') => zip({
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'styles.xml': `<office:document-styles ${NS}><office:styles>${common}</office:styles></office:document-styles>`,
  'content.xml': `<office:document-content ${NS}><office:automatic-styles>${automatic}</office:automatic-styles><office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`,
});
const table = (inside: string, name = 'S') => `<table:table table:name="${name}">${inside}</table:table>`;
const row = (cells: string, attributes = '') => `<table:table-row${attributes}>${cells}</table:table-row>`;
const num = (v: number, extra = '', text = String(v)) => `<table:table-cell${extra} office:value-type="float" office:value="${v}"><text:p>${text}</text:p></table:table-cell>`;
const str = (s: string, extra = '') => `<table:table-cell${extra} office:value-type="string"><text:p>${s}</text:p></table:table-cell>`;
const styled = (name: string) => ` table:style-name="${name}"`;

const COMMON = '<style:style style:name="Default" style:family="table-cell"/>'
  + '<style:style style:name="Heading" style:family="table-cell"><style:text-properties fo:font-weight="bold" fo:color="#0000ff"/></style:style>'
  + '<style:style style:name="Good" style:family="table-cell"><style:table-cell-properties fo:background-color="#ccffcc"/></style:style>';

const CURRENCY = '<number:currency-style style:name="N2P0"><number:currency-symbol>$</number:currency-symbol><number:number number:decimal-places="2" number:min-integer-digits="1"/></number:currency-style>'
  + '<number:currency-style style:name="N2"><style:text-properties fo:color="#ff0000"/><number:text>-</number:text><number:currency-symbol>$</number:currency-symbol><number:number number:decimal-places="2" number:min-integer-digits="1"/><style:map style:condition="value()&gt;=0" style:apply-style-name="N2P0"/></number:currency-style>';
const FRACTION = '<number:number-style style:name="N3"><number:fraction number:min-integer-digits="0" number:min-numerator-digits="1" number:min-denominator-digits="1"/></number:number-style>';
const CELLS = '<style:style style:name="money" style:family="table-cell" style:data-style-name="N2"/>'
  + '<style:style style:name="frac" style:family="table-cell" style:parent-style-name="Default" style:data-style-name="N3"><style:table-cell-properties fo:border="0.75pt solid #111111" style:rotation-angle="90"/><style:text-properties style:font-name="Serif" style:text-underline-style="dotted"/><style:map style:condition="cell-content()&gt;1" style:apply-style-name="Good" style:base-cell-address="S.A1"/></style:style>';

describe('named cell styles stay', () => {
  const body = table(row(str('Title', styled('Heading')) + num(1) + `<table:table-cell${styled('Good')} table:formula="of:=[.B1]*2" office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell>`));

  it('on an edited cell and on a formula whose result changed', () => {
    const wb = open(ods('', body, COMMON), 'a.ods');
    const e = new Editor(wb), s = wb.sheets[0];
    e.setInput(s, 0, 0, 'New title');
    e.setInput(s, 0, 1, '5');
    const xml = part(save(wb));
    expect(xml).toMatch(/<table:table-cell table:style-name="Heading"[^>]*><text:p>New title/);
    expect(xml).toMatch(/<table:table-cell table:style-name="Good" table:formula[^>]*office:value="10"/);
  });

  it('are read with their formatting and are the parent of a restyled cell', () => {
    const wb = open(ods('', body, COMMON), 'a.ods');
    const s = wb.sheets[0];
    expect(wb.styles[at(s, 'A1')!.s]).toMatchObject({ bold: true, color: '#0000ff' });
    new Editor(wb).setStyle(s, range('A1'), { italic: true });
    const xml = part(save(wb));
    const name = /<table:table-cell table:style-name="([^"]+)"[^>]*><text:p>Title/.exec(xml)![1];
    expect(xml).toContain(`<style:style style:name="${name}" style:family="table-cell" style:parent-style-name="Heading"><style:text-properties fo:font-style="italic"/></style:style>`);
  });
});

describe('number formats with style:map are read by the value', () => {
  const body = table(row(num(5, styled('money'), '$5.00') + num(-5, styled('money'), '-$5.00')));

  it('shows and writes positive and negative amounts', () => {
    const wb = open(ods(CURRENCY + CELLS, body), 'a.ods');
    expect([show(wb, 'A1'), show(wb, 'B1')]).toEqual(['$5.00', '-$5.00']);
    new Editor(wb).setInput(wb.sheets[0], 0, 0, '7');
    const xml = part(save(wb));
    expect(xml).toContain('<text:p>$7.00</text:p>');
    expect(xml).toContain(CURRENCY + CELLS);
  });

  it('conditions other than the sign', () => {
    const maps = '<number:number-style style:name="big"><number:number number:decimal-places="0" number:min-integer-digits="1"/><number:text> big</number:text></number:number-style>'
      + '<number:number-style style:name="N9"><number:number number:decimal-places="1" number:min-integer-digits="1"/><style:map style:condition="value()&gt;100" style:apply-style-name="big"/></number:number-style>'
      + '<style:style style:name="c" style:family="table-cell" style:data-style-name="N9"/>';
    const wb = open(ods(maps, table(row(num(500, styled('c')) + num(5, styled('c')) + num(-5, styled('c'))))), 'a.ods');
    expect([show(wb, 'A1'), show(wb, 'B1'), show(wb, 'C1')]).toEqual(['500 big', '5.0', '-5.0']);
  });
});

describe('named expressions and named ranges keep their XML', () => {
  const names = '<table:named-expressions><table:named-expression table:name="Rate" table:base-cell-address="$S.$A$1" table:expression="of:=0.13"/>'
    + '<table:named-range table:name="Area" table:base-cell-address="$S.$A$1" table:cell-range-address="$S.$A$1:$S.$A$3" table:range-usable-as="print-range"/>'
    + '<table:named-expression table:name="Near" table:base-cell-address="$S.$B$2" table:expression="of:=[.A1]+1"/></table:named-expressions>';
  const local = '<table:named-expressions><table:named-range table:name="Mine" table:base-cell-address="$S.$A$1" table:cell-range-address="$S.$A$2" table:range-usable-as="filter"/></table:named-expressions>';
  const file = () => ods('', table(row(num(1)) + row(num(2)) + local) + names);

  it('when a sheet is added or moved', () => {
    const wb = open(file(), 'a.ods');
    const e = new Editor(wb);
    e.moveSheet(e.addSheet('T'), 0);
    const xml = part(save(wb));
    expect(xml).toContain(names);
    expect(xml).toContain(local);
  });

  it('only the address changes when rows are inserted', () => {
    const wb = open(ods('', table(row(num(1)) + row(num(2))) + names.replace(/<table:named-expression table:name="Near"[^>]*\/>/, '')), 'a.ods');
    new Editor(wb).insertRows(wb.sheets[0], 0);
    const xml = part(save(wb));
    expect(xml).toContain('table:name="Rate" table:base-cell-address="$S.$A$1" table:expression="of:=0.13"');
    expect(xml).toMatch(/table:name="Area" table:base-cell-address="\$S\.\$A\$1" table:cell-range-address="\$S\.\$A\$2:\$S\.\$A\$4" table:range-usable-as="print-range"/);
  });

  it('a name of one sheet moves with its rows', () => {
    const wb = open(ods('', table(row(num(1)) + row(num(2)) + local)), 'a.ods');
    new Editor(wb).insertRows(wb.sheets[0], 0);
    const xml = part(save(wb));
    expect(xml).toMatch(/table:name="Mine" table:base-cell-address="\$S\.\$A\$1" table:cell-range-address="\$S\.\$A\$3" table:range-usable-as="filter"\/><\/table:named-expressions><\/table:table>/);
  });
});

describe('a restyled OpenDocument cell is a copy of its old style', () => {
  const body = table(row(num(0.5, styled('frac'), '1/2') + num(5, styled('money'), '$5.00')));

  it('keeps the data style, the conditions and every other property', () => {
    const wb = open(ods(CURRENCY + FRACTION + CELLS, body, COMMON), 'a.ods');
    expect(show(wb, 'A1')).toBe('1/2');
    new Editor(wb).setStyle(wb.sheets[0], { r1: 0, c1: 0, r2: 0, c2: 1 }, { bold: true });
    const xml = part(save(wb));
    expect(xml).toContain('<text:p>1/2</text:p>');
    expect(xml).toContain('<text:p>$5.00</text:p>');
    const names = [...xml.matchAll(/<table:table-cell table:style-name="([^"]+)"/g)].map((m) => m[1]);
    expect(xml).toContain(`<style:style style:name="${names[0]}" style:family="table-cell" style:parent-style-name="Default" style:data-style-name="N3"><style:table-cell-properties fo:border="0.75pt solid #111111" style:rotation-angle="90"/><style:text-properties style:font-name="Serif" style:text-underline-style="dotted" fo:font-weight="bold"/><style:map style:condition="cell-content()&gt;1" style:apply-style-name="Good" style:base-cell-address="S.A1"/></style:style>`);
    expect(xml).toContain(`<style:style style:name="${names[1]}" style:family="table-cell" style:data-style-name="N2"><style:text-properties fo:font-weight="bold"/></style:style>`);
  });

  it('a new number format is written with its negative part', () => {
    const wb = open(ods('', table(row(num(-5)))), 'a.ods');
    new Editor(wb).setStyle(wb.sheets[0], range('A1'), { numFmt: '0.0;[Red]-0.0' });
    const again = open(save(wb), 'a.ods');
    expect(show(again, 'A1')).toBe('-5.0');
    expect(again.styles[at(again.sheets[0], 'A1')!.s].numFmt).toContain('[Red]');
    expect(again.styles[at(again.sheets[0], 'A1')!.s].numFmt).toContain('[Red]');
    expect(formatValue(5, again.styles[at(again.sheets[0], 'A1')!.s].numFmt, false).text).toBe('5.0');
  });

  it('a new row height is a copy of the old row style', () => {
    const rows = '<style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="1cm" fo:break-before="page"/></style:style>';
    const wb = open(ods(rows, table(row(num(1), styled('ro1')))), 'a.ods');
    new Editor(wb).setRowHeight(wb.sheets[0], 0, 96);
    expect(part(save(wb))).toMatch(/style:row-height="2\.540cm" fo:break-before="page"/);
  });
});

describe('empty cells keep the style they had from a run, a row or a column', () => {
  const blue = '<style:style style:name="blue" style:family="table-cell"><style:table-cell-properties fo:background-color="#0000ff" fo:border="0.75pt solid #000000"/></style:style>';
  const check = (body: string, ref: string) => {
    const wb = open(ods(blue, table(body)), 'a.ods');
    new Editor(wb).setStyle(wb.sheets[0], range(ref), { bold: true });
    const again = open(save(wb), 'a.ods');
    expect(again.styles[at(again.sheets[0], ref)!.s]).toMatchObject({ bold: true, fill: '#0000ff', border: { top: { style: 'thin' } } });
  };

  it('a run of more than 256 cells', () => check(row(`<table:table-cell${styled('blue')} table:number-columns-repeated="300"/>`), 'C1'));
  it('a row repeated more than 1000 times', () => check(row(`<table:table-cell${styled('blue')}/>`, ' table:number-rows-repeated="5000"'), 'A3000'));
  it('the default style of a column', () => check(`<table:table-column table:default-cell-style-name="blue" table:number-columns-repeated="3"/>${row(num(1))}`, 'B7'));
  it('the default style of a column, on a cell with a value and no style of its own', () => check(`<table:table-column table:default-cell-style-name="blue"/>${row(num(1))}`, 'A1'));

  it('typing there takes the format, and moving rows moves the run', () => {
    const wb = open(ods(CURRENCY + CELLS, table(row(num(1)) + row(`<table:table-cell${styled('money')} table:number-columns-repeated="300"/>`))), 'a.ods');
    const e = new Editor(wb), s = wb.sheets[0];
    e.insertRows(s, 1);
    e.setInput(s, 2, 1, '3');
    e.setInput(s, 1, 1, '3');
    expect([show(wb, 'B3'), show(wb, 'B2')]).toEqual(['$3.00', '3']);
  });
});

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="p">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const xlsx = (sheet: string) => zip({
  '[Content_Types].xml': '<Types/>',
  '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
  'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml']]),
  'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/></font><font><u val="double"/><strike/><color theme="4"/><sz val="11"/></font></fonts><fills count="1"><fill/></fills><borders count="2"><border/><border diagonalUp="1"><left style="thin"><color theme="4"/></left><right/><top/><bottom/><diagonal style="hair"/></border></borders><cellXfs count="3"><xf/><xf fontId="1" borderId="1" applyFont="1"><protection locked="0"/></xf><xf numFmtId="10" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}">${sheet}</worksheet>`,
});

describe('xlsx keeps what a style and a cell said', () => {
  it('a new style keeps the kind of underline and the untouched border sides', () => {
    const wb = open(xlsx('<sheetData><row r="1"><c r="A1" s="1"><v>1</v></c></row></sheetData>'), 'a.xlsx');
    new Editor(wb).setStyle(wb.sheets[0], range('A1'), { bold: true, border: { top: { style: 'thin' } } });
    const xml = part(save(wb), 'xl/styles.xml');
    expect(xml).toContain('<font><b/><u val="double"/><strike/><color theme="4"/><sz val="11"/></font>');
    expect(xml).toContain('<border diagonalUp="1"><left style="thin"><color theme="4"/></left><right/><top style="thin"/><bottom/><diagonal style="hair"/></border>');
  });

  it('rich text in a cell stays when the cell is restyled', () => {
    const inline = '<is><r><rPr><b/></rPr><t>bo</t></r><r><t>ld</t></r></is>';
    const wb = open(xlsx(`<sheetData><row r="1"><c r="A1" t="inlineStr">${inline}</c></row></sheetData>`), 'a.xlsx');
    new Editor(wb).setStyle(wb.sheets[0], range('A1'), { italic: true });
    expect(part(save(wb), 'xl/worksheets/sheet1.xml')).toMatch(new RegExp(`<c r="A1" t="inlineStr" s="\\d+">${inline}</c>`));
  });

  it('empty cells of a styled column or row take that style', () => {
    const wb = open(xlsx('<cols><col min="2" max="2" width="9" style="2"/></cols><sheetData><row r="3" s="2" customFormat="1"/></sheetData>'), 'a.xlsx');
    const e = new Editor(wb), s = wb.sheets[0];
    e.setInput(s, 0, 1, '0.5');
    e.setStyle(s, range('D3'), { bold: true });
    expect(wb.styles[at(s, 'B1')!.s].numFmt).toBe('0.00%');
    expect(wb.styles[at(s, 'D3')!.s]).toMatchObject({ numFmt: '0.00%', bold: true });
  });
});

describe('styles do not let a small file keep the app busy', () => {
  const quick = (run: () => void) => { const from = performance.now(); run(); expect(performance.now() - from).toBeLessThan(4000); };
  const many = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i)).join('');
  const attributes = many(20_000, (i) => ` fo:a${i}="1"`);

  it('one huge parent style shared by very many styles', () => {
    const common = `<style:style style:name="big" style:family="table-cell"><style:text-properties${attributes}/></style:style>`;
    const automatic = many(4000, (i) => `<style:style style:name="s${i}" style:family="table-cell" style:parent-style-name="big"/>`);
    const bytes = ods(automatic, table(row(many(4000, (i) => num(1, styled(`s${i}`))))), common);
    quick(() => open(bytes, 'a.ods'));
  });

  it('one huge number style picked by very many others', () => {
    const big = `<number:number-style style:name="big">${many(20_000, () => '<number:text>x</number:text>')}</number:number-style>`;
    const data = many(4000, (i) => `<number:number-style style:name="d${i}"><number:number/><style:map style:condition="value()&gt;=0" style:apply-style-name="big"/></number:number-style><style:style style:name="s${i}" style:family="table-cell" style:data-style-name="d${i}"/>`);
    const bytes = ods(big + data, table(row(many(4000, (i) => num(1, styled(`s${i}`))))));
    quick(() => open(bytes, 'a.ods'));
  });

  it('very many column defaults and very many cells', () => {
    const columns = many(8000, (i) => `<table:table-column table:default-cell-style-name="${i % 2 ? 'a' : 'b'}"/>`);
    const bytes = ods('', table(columns + row('<table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="8000"/>', ' table:number-rows-repeated="100"')));
    quick(() => open(bytes, 'a.ods'));
  });

  it('a style change over many rows with very many styled areas', () => {
    const rows = many(9000, (i) => row(`<table:table-cell table:style-name="${i % 2 ? 'a' : 'b'}" table:number-columns-repeated="300"/>`));
    const wb = open(ods('', table(rows)), 'a.ods');
    quick(() => new Editor(wb).setStyle(wb.sheets[0], { r1: 0, c1: 0, r2: 8999, c2: 19 }, { bold: true }));
  });
});

describe('fractions', () => {
  it.each([[1.5, '# ?/?', '1 1/2'], [0.999, '# ?/?', '1'], [2, '# ??/??', '2'], [0, '# ?/?', '0'], [-0.25, '?/?', '-1/4'], [0.3, '?/8', '2/8']])('%s as %s', (value, code, text) => {
    expect(formatValue(value, code, false).text).toBe(text);
  });
});

describe('cell fonts', () => {
  it.each(['xlsx', 'ods'] as const)('preserves family, size and other formatting after reopening %s', format => {
    const book = createWorkbook(format), sheet = book.sheets[0], editor = new Editor(book);
    editor.setInput(sheet, 0, 0, 'Heading');
    editor.setStyle(sheet, range('A1'), { fontName: 'Times New Roman', fontSize: 18, bold: true });
    editor.setStyle(sheet, range('A1'), { italic: true });
    const read = open(save(book), 'book.' + format);
    expect(read.styles[at(read.sheets[0], 'A1')!.s]).toMatchObject({ fontName: 'Times New Roman', fontSize: 18, bold: true, italic: true });
    const edit = new Editor(read);
    edit.setStyle(read.sheets[0], range('A1'), { fontName: 'Georgia', fontSize: 12 });
    edit.undo();
    expect(read.styles[at(read.sheets[0], 'A1')!.s].fontSize).toBe(18);
    edit.redo();
    const final = open(save(read), 'book.' + format);
    expect(final.styles[at(final.sheets[0], 'A1')!.s]).toMatchObject({ fontName: 'Georgia', fontSize: 12, bold: true, italic: true });
  });
});
