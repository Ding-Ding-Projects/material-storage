import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { CellError, Editor, keyOf, open, save, createWorkbook, parseRef, type Sheet, type Workbook } from '../src/docs/sheets';

const b = (s: string) => new TextEncoder().encode(s);
const t = (x: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(x);
const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(parseRef(ref)!.r, parseRef(ref)!.c));
const value = (sheet: Sheet, ref: string) => { const v = at(sheet, ref)?.v ?? null; return v instanceof CellError ? v.code : v; };
const style = (wb: Workbook, ref: string, i = 0) => wb.styles[at(wb.sheets[i], ref)!.s];
const zip = (parts: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, typeof v === 'string' ? b(v) : v])));

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/** A workbook with things this editor does not understand: a chart, a macro, a pivot cache, a theme and conditional formats. */
function sample(extra: Record<string, string | Uint8Array> = {}, date1904 = false) {
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/><Override PartName="/xl/calcChain.xml" ContentType="x"/></Types>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<?xml version="1.0"?><workbook ${NS}><workbookPr${date1904 ? ' date1904="1"' : ''}/><bookViews><workbookView activeTab="1"/></bookViews><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Sum" sheetId="7" state="hidden" r:id="rId2"/></sheets><definedNames><definedName name="Numbers">Data!$B$2:$B$4</definedName></definedNames><pivotCaches><pivotCache cacheId="3" r:id="rId8"/></pivotCaches></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml'], ['rId3', 'styles', 'styles.xml'], ['rId4', 'sharedStrings', 'sharedStrings.xml'], ['rId5', 'theme', 'theme/theme1.xml'], ['rId6', 'calcChain', 'calcChain.xml'], ['rId7', 'vbaProject', 'vbaProject.bin'], ['rId8', 'pivotCacheDefinition', 'pivotCache/pivotCacheDefinition1.xml']]),
    'xl/styles.xml': `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Aptos"/></font><font><b/><sz val="14"/><color theme="4"/><name val="Aptos"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0"><protection locked="0"/></xf></cellXfs><dxfs count="1"><dxf><font><i/></font></dxf></dxfs></styleSheet>`,
    'xl/sharedStrings.xml': `<sst ${NS} count="3" uniqueCount="3"><si><t>item</t></si><si><r><rPr><b/></rPr><t>ri</t></r><r><t xml:space="preserve">ch </t></r></si><si><t>0042</t></si></sst>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet ${NS}><sheetPr><tabColor rgb="FFFF0000"/></sheetPr><dimension ref="A1:D4"/><sheetViews><sheetView workbookViewId="0"><selection activeCell="A1"/></sheetView></sheetViews><cols><col min="1" max="2" width="20" customWidth="1"/></cols><sheetData>`
      + '<row r="1"><c r="A1" t="s" s="2"><v>0</v></c><c r="B1" t="inlineStr"><is><t>n</t></is></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>'
      + '<row r="2" ht="30" customHeight="1"><c r="A2" s="1"><v>46023</v></c><c r="B2" s="3"><v>1.5</v></c><c r="C2"><f t="shared" ref="C2:C4" si="0">B2*2</f><v>3</v></c></row>'
      + '<row r="3"><c r="B3"><v>2</v></c><c r="C3"><f t="shared" si="0"/><v>4</v></c><c r="D3" t="str"><f>_xlfn.TEXTJOIN(",",TRUE,B2:B3)</f><v>1.5,2</v></c></row>'
      + '<row r="4"><c r="B4"><v>3</v></c><c r="C4"><f t="shared" si="0"/><v>6</v></c><c r="D4"><f>CUBEVALUE("m")</f><v>99</v></c></row>'
      + `</sheetData><mergeCells count="1"><mergeCell ref="A4:A5"/></mergeCells><conditionalFormatting sqref="B2:B4"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1</formula></cfRule></conditionalFormatting><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><drawing r:id="rId1"/><extLst><ext uri="{x}"><y:sparkline xmlns:y="urn:y">kept</y:sparkline></ext></extLst></worksheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData><row r="1"><c r="A1"><f>SUM(Numbers)</f><v>6.5</v></c></row></sheetData></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', 'drawing', '../drawings/drawing1.xml']]),
    'xl/drawings/drawing1.xml': '<xdr:wsDr xmlns:xdr="urn:d"><!-- a chart --></xdr:wsDr>',
    'xl/charts/chart1.xml': '<c:chartSpace xmlns:c="urn:c"/>',
    'xl/pivotCache/pivotCacheDefinition1.xml': '<pivotCacheDefinition/>',
    'xl/theme/theme1.xml': '<a:theme xmlns:a="urn:a"><a:themeElements><a:clrScheme name="n"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="111111"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme></a:themeElements></a:theme>',
    'xl/calcChain.xml': '<calcChain/>',
    'xl/vbaProject.bin': new Uint8Array([0xd0, 0xcf, 0, 1, 2, 3, 255]),
    ...extra,
  });
}
const UNTOUCHED = ['xl/drawings/drawing1.xml', 'xl/charts/chart1.xml', 'xl/pivotCache/pivotCacheDefinition1.xml', 'xl/theme/theme1.xml', 'xl/vbaProject.bin', 'xl/worksheets/_rels/sheet1.xml.rels'];

describe('xlsx', () => {
  it('reads values, styles, dates, shared and rich strings, merges, widths and formulas', () => {
    const wb = open(sample(), 'a.xlsm');
    const [data, sum] = wb.sheets;
    expect(wb.sheets.map((s) => s.name)).toEqual(['Data', 'Sum']);
    expect([value(data, 'A1'), value(data, 'C1'), value(data, 'D1'), value(data, 'A2'), value(sum, 'A1')]).toEqual(['item', 'rich ', '0042', 46023, 6.5]);
    expect(at(data, 'C3')!.f).toBe('B3*2');
    expect(at(data, 'D3')!.f).toBe('TEXTJOIN(",",TRUE,B2:B3)');
    expect(style(wb, 'A1')).toMatchObject({ bold: true, color: '#4472c4' });
    expect(new Editor(wb).text(data, 1, 0)).toBe('2026-01-01');
    expect([data.cols.get(1)!.size, data.rows.get(1)!.size, data.merges.length]).toEqual([145, 40, 1]);
    expect(wb.dirty).toBe(false);
  });

  it('gives back the same bytes when nothing changed', () => {
    const bytes = sample();
    const wb = open(bytes, 'a.xlsx');
    new Editor(wb);
    expect(save(wb)).toEqual(bytes);
  });

  it('writes a change and keeps every part it does not understand byte for byte', () => {
    const bytes = sample();
    const wb = open(bytes, 'a.xlsm');
    const editor = new Editor(wb);
    const [data] = wb.sheets;
    editor.setCells(data, [{ r: 1, c: 1, input: '10' }, { r: 6, c: 0, input: 'new <text> & _x0041_' }, { r: 6, c: 1, input: '007' }, { r: 6, c: 2, input: '=XLOOKUP(10,B2:B4,C2:C4)' }]);
    editor.setStyle(data, { r1: 1, c1: 1, r2: 1, c2: 1 }, { italic: true, fill: '#ffee00', border: { top: { style: 'medium', color: '#112233' } } });
    const saved = save(wb);
    const before = unzipSync(bytes), after = unzipSync(saved);
    for (const part of UNTOUCHED) expect(after[part], part).toEqual(before[part]);
    const sheet = t(after['xl/worksheets/sheet1.xml']);
    for (const kept of ['<sheetPr><tabColor rgb="FFFF0000"/></sheetPr>', '<conditionalFormatting sqref="B2:B4">', '<drawing r:id="rId1"/>', '<y:sparkline xmlns:y="urn:y">kept</y:sparkline>', '<c r="B1" t="inlineStr"><is><t>n</t></is></c>', '<selection activeCell="A1"/>']) expect(sheet).toContain(kept);
    expect(sheet).toContain('<f>_xlfn.XLOOKUP(10,B2:B4,C2:C4)</f>');
    expect(t(after['xl/styles.xml'])).toContain('<protection locked="0"/>');
    expect(t(after['xl/styles.xml'])).toContain('<dxfs count="1">');
    expect(after['xl/calcChain.xml']).toBeUndefined();
    expect(t(after['xl/workbook.xml'])).toContain('fullCalcOnLoad="1"');
    expect(t(after['xl/workbook.xml'])).toContain('<pivotCaches>');

    const again = open(saved, 'a.xlsm');
    const [d2, s2] = again.sheets;
    expect([value(d2, 'B2'), value(d2, 'C2'), value(d2, 'A7'), value(d2, 'B7'), value(d2, 'C7'), value(d2, 'D4'), value(s2, 'A1')]).toEqual([10, 20, 'new <text> & _x0041_', '007', 20, 99, 15]);
    expect(at(d2, 'D4')!.f).toBe('CUBEVALUE("m")');
    expect(style(again, 'B2')).toMatchObject({ numFmt: '0.000', italic: true, fill: '#ffee00', border: { top: { style: 'medium', color: '#112233' } } });
    expect(style(again, 'A1')).toMatchObject({ bold: true, color: '#4472c4' });
  });

  it('saves row, column, sheet, name, freeze, width and filter changes', () => {
    const wb = open(sample(), 'a.xlsx');
    const editor = new Editor(wb);
    const [data, sum] = wb.sheets;
    editor.insertRows(data, 0, 2);
    editor.renameSheet(data, 'Raw data');
    editor.addSheet('More', 0);
    editor.setInput(wb.sheets[0], 0, 0, "='Raw data'!B4*1");
    editor.freeze(data, 3, 1);
    editor.setColumnWidth(data, 3, 250);
    editor.filter(data, { r1: 2, c1: 0, r2: 5, c2: 3 }, 1, ['2']);
    editor.unmerge(data, { r1: 5, c1: 0, r2: 6, c2: 0 });
    const saved = save(wb);
    const parts = unzipSync(saved);
    expect(t(parts['xl/workbook.xml'])).toContain("'Raw data'!$B$4:$B$6");
    expect(t(parts['xl/worksheets/sheet1.xml'])).toContain('<conditionalFormatting sqref="B4:B6">');
    const again = open(saved, 'a.xlsx');
    expect(again.sheets.map((s) => s.name)).toEqual(['More', 'Raw data', 'Sum']);
    const [more, raw, total] = again.sheets;
    expect([value(more, 'A1'), at(total, 'A1')!.f, raw.frozen, raw.cols.get(3)!.size, raw.merges.length]).toEqual([1.5, 'SUM(Numbers)', { rows: 3, cols: 1 }, 250, 0]);
    expect([raw.rows.get(3)?.hidden, !!raw.rows.get(4)?.hidden, raw.filter?.columns.get(1)]).toEqual([true, false, ['2']]);
    expect(new Editor(again).report.circular).toEqual([]);
    const second = new Editor(again);
    second.deleteSheet(more);
    expect(open(save(again), 'a.xlsx').sheets.map((s) => s.name)).toEqual(['Raw data', 'Sum']);
  });

  it('keeps the 1904 date system', () => {
    const wb = open(sample({}, true), 'a.xlsx');
    const editor = new Editor(wb);
    expect(editor.text(wb.sheets[0], 1, 0)).toBe('2030-01-02');
    editor.setInput(wb.sheets[0], 8, 0, '2030-01-02');
    const again = open(save(wb), 'a.xlsx');
    expect([again.date1904, value(again.sheets[0], 'A9'), value(again.sheets[0], 'A2')]).toEqual([true, 46023, 46023]);
  });

  it('will not move rows through a table, which it cannot update', () => {
    const wb = open(sample({
      'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', 'drawing', '../drawings/drawing1.xml'], ['rId2', 'table', '../tables/table1.xml']]),
      'xl/tables/table1.xml': '<table ref="A1:D4"/>',
    }), 'a.xlsx');
    const editor = new Editor(wb);
    expect(() => editor.insertRows(wb.sheets[0], 1)).toThrow(/table/);
    editor.insertRows(wb.sheets[0], 10);
    expect(wb.sheets[0].cells.size).toBeGreaterThan(5);
  });

  it('writes a new workbook, and turns CSV into one', () => {
    const wb = createWorkbook('xlsx', ['One', 'Two']);
    const editor = new Editor(wb);
    editor.setInput(wb.sheets[0], 0, 0, 'text');
    editor.setInput(wb.sheets[0], 1, 0, '2026-03-09');
    editor.setInput(wb.sheets[1], 0, 0, "=One!A2+1");
    editor.setStyle(wb.sheets[0], { r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true, align: 'center' });
    const again = open(save(wb), 'new.xlsx');
    expect([value(again.sheets[0], 'A1'), value(again.sheets[1], 'A1')]).toEqual(['text', 46091]);
    expect(style(again, 'A1')).toMatchObject({ bold: true, align: 'center' });
    const fromCsv = open(save(open(b('a,007\n1,2\n'), 'x.csv'), 'xlsx'), 'x.xlsx');
    expect([value(fromCsv.sheets[0], 'B1'), value(fromCsv.sheets[0], 'A2')]).toEqual(['007', 1]);
  });
});

const ODS_NS = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f" xmlns:of="of" xmlns:number="n" xmlns:draw="d"';
const ods = () => zip({
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'content.xml': `<office:document-content ${ODS_NS}><office:automatic-styles><style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="1in"/></style:style><number:date-style style:name="N1"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/><number:text>-</number:text><number:day number:style="long"/></number:date-style><style:style style:name="ce1" style:family="table-cell" style:data-style-name="N1"><style:text-properties fo:font-weight="bold" style:font-name="Liberation"/></style:style></office:automatic-styles><office:body><office:spreadsheet>`
    + '<table:table table:name="First"><table:table-column table:style-name="co1" table:number-columns-repeated="2"/><table:table-column table:number-columns-repeated="16382"/>'
    + '<table:table-row><table:table-cell office:value-type="string"><text:p>a<text:s text:c="2"/>b</text:p></table:table-cell><table:table-cell table:style-name="ce1" office:value-type="date" office:date-value="2026-01-01"><text:p>2026-01-01</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16382"/></table:table-row>'
    + '<table:table-row><table:table-cell office:value-type="float" office:value="2"><office:annotation><text:p>note</text:p></office:annotation><text:p>2</text:p></table:table-cell><table:table-cell table:formula="of:=SUM([.A2:.A3];[$Second.A1])" office:value-type="float" office:value="10"><text:p>10</text:p></table:table-cell></table:table-row>'
    + '<table:table-row><table:table-cell office:value-type="float" office:value="3" table:number-columns-spanned="2" table:number-rows-spanned="1"><text:p>3</text:p></table:table-cell><table:covered-table-cell/></table:table-row>'
    + '<table:table-row table:number-rows-repeated="1048573"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table>'
    + '<table:table table:name="Second"><table:shapes><draw:frame draw:name="chart"/></table:shapes><table:table-column/><table:table-row><table:table-cell office:value-type="float" office:value="5"><text:p>5</text:p></table:table-cell></table:table-row></table:table>'
    + '</office:spreadsheet></office:body></office:document-content>',
  'Object 1/content.xml': '<chart/>',
});

describe('ods', () => {
  it('reads cells, styles, spans and formulas, and saves unchanged files as they were', () => {
    const bytes = ods();
    const wb = open(bytes, 'a.ods');
    const editor = new Editor(wb);
    const [first] = wb.sheets;
    expect([value(first, 'A1'), value(first, 'B1'), value(first, 'B2'), first.merges, first.cols.get(0)!.size]).toEqual(['a  b', 46023, 10, [{ r1: 2, c1: 0, r2: 2, c2: 1 }], 96]);
    expect(at(first, 'B2')!.f).toBe('SUM(A2:A3,Second!A1)');
    expect(editor.text(first, 0, 1)).toBe('2026-01-01');
    expect(style(wb, 'B1')).toMatchObject({ bold: true, numFmt: 'yyyy-mm-dd' });
    expect(save(wb)).toEqual(bytes);
  });

  it('writes changes, leaving the other table, comments and other parts alone', () => {
    const bytes = ods();
    const wb = open(bytes, 'a.ods');
    const editor = new Editor(wb);
    const [first] = wb.sheets;
    editor.setInput(first, 1, 0, '7');
    expect(at(first, 'A2')!.raw).toBeUndefined();
    editor.setInput(first, 4, 0, '=B2*2');
    editor.setStyle(first, { r1: 0, c1: 1, r2: 0, c2: 1 }, { color: '#ff0000' });
    editor.setColumnWidth(first, 0, 192);
    const saved = save(wb);
    const after = unzipSync(saved), content = t(after['content.xml']), was = t(unzipSync(bytes)['content.xml']);
    expect(after['Object 1/content.xml']).toEqual(unzipSync(bytes)['Object 1/content.xml']);
    expect(content).toContain(was.slice(was.indexOf('<table:table table:name="Second">'), was.indexOf('</office:spreadsheet>')));
    expect(content).toContain('<office:annotation><text:p>note</text:p></office:annotation>') ;
    expect(content).toContain('table:formula="of:=[.B2]*2"');
    const again = open(saved, 'a.ods');
    const one = again.sheets[0];
    expect([value(one, 'A2'), value(one, 'B2'), value(one, 'A5'), value(one, 'B1'), one.merges.length, one.cols.get(0)!.size]).toEqual([7, 15, 30, 46023, 1, 192]);
    expect(style(again, 'B1')).toMatchObject({ bold: true, color: '#ff0000', numFmt: 'yyyy-mm-dd' });
  });

  it('writes a workbook from xlsx as OpenDocument', () => {
    const again = open(save(open(sample(), 'a.xlsx'), 'ods'), 'a.ods');
    expect(again.sheets.map((s) => s.name)).toEqual(['Data', 'Sum']);
    expect([value(again.sheets[0], 'D1'), value(again.sheets[0], 'C3'), at(again.sheets[0], 'C3')!.f]).toEqual(['0042', 4, 'B3*2']);
    expect(style(again, 'A1')).toMatchObject({ bold: true });
    expect(again.names.map((n) => n.name)).toEqual(['Numbers']);
    const editor = new Editor(again);
    editor.setInput(again.sheets[0], 1, 1, '10');
    expect(value(again.sheets[1], 'A1')).toBe(15);
  });
});

describe('csv and tsv', () => {
  it('keeps every value as written, with its separator, line ends and mark', () => {
    for (const [name, text] of [['a.csv', '\ufeffid,n,when\r\n007,1.10,2026-01-01\r\n12345678901234567890,"a,b\nc",\r\n=1+1,TRUE,-3.5\r\n'], ['b.csv', 'a;b\n1;2'], ['c.tsv', 'a\t"q ""x"""\t\n\n1\t2\t3\n']]) {
      const bytes = b(text);
      const wb = open(bytes, name);
      expect(save(wb)).toEqual(bytes);
      wb.dirty = true;
      expect(t(save(wb))).toBe(text.replace('"q ""x"""', '"q ""x"""'));
    }
  });
  it('writes edits, with formulas as their values', () => {
    const wb = open(b('1,2\n3,4\n'), 'a.csv');
    const editor = new Editor(wb);
    editor.setInput(wb.sheets[0], 0, 2, '=A1+B1');
    editor.insertRows(wb.sheets[0], 1);
    expect(t(save(wb))).toBe('1,2,3\n,\n3,4\n');
    expect(() => editor.addSheet()).toThrow(/one sheet/);
  });
});

describe('hostile files', () => {
  const book = (sheet: string, extra: Record<string, string> = {}) => zip({
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="S" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['r1', 'worksheet', 'worksheets/s.xml']]),
    'xl/worksheets/s.xml': sheet,
    ...extra,
  });
  it('refuses document types and entities of the file’s own', () => {
    const external = '<?xml version="1.0"?><!DOCTYPE w [<!ENTITY x SYSTEM "file:///etc/passwd">]><worksheet><sheetData><row><c t="str"><v>&x;</v></c></row></sheetData></worksheet>';
    expect(() => open(book(external), 'a.xlsx')).toThrow(/document type/);
    expect(() => open(book('<worksheet><sheetData><row><c t="str"><v>&boom;</v></c></row></sheetData></worksheet>'), 'a.xlsx')).toThrow(/entity/);
    expect(() => open(book('<worksheet>' + '<a>'.repeat(5000)), 'a.xlsx')).toThrow(/deeply|broken/);
    expect(() => open(book('<worksheet><sheetData></worksheet>'), 'a.xlsx')).toThrow(/broken/);
  });
  it('refuses cells outside the sheet, locked files, climbing names and bombs', () => {
    expect(() => open(book('<worksheet><sheetData><row r="9999999"/></sheetData></worksheet>'), 'a.xlsx')).toThrow(/outside/);
    expect(() => open(book('<worksheet><sheetData><row><c r="ZZZ1"><v>1</v></c></row></sheetData></worksheet>'), 'a.xlsx')).toThrow(/outside/);
    expect(() => open(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'a.xlsx')).toThrow(/password/);
    expect(() => open(zip({ '../evil': 'x' }), 'a.xlsx')).toThrow(/unsafe/);
    expect(() => open(b('PK not really'), 'a.xlsx')).toThrow(/damaged/);
    expect(() => open(new Uint8Array([1, 2]), 'a.xls')).toThrow(/old/);
    expect(() => open(zip(Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`f${i}`, '']))), 'a.xlsx')).toThrow(/safely/);
    const bomb = zip({ big: new Uint8Array(1000) });
    // The list of the archive claims far more than the file could hold.
    const view = new DataView(bomb.buffer);
    for (let i = 0; i < bomb.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 0x20000000, true);
    expect(() => open(bomb, 'a.xlsx')).toThrow(/safely|damaged/);
    const odsLocked = zip({ 'META-INF/manifest.xml': '<manifest:manifest xmlns:manifest="m"><manifest:file-entry><manifest:encryption-data/></manifest:file-entry></manifest:manifest>', 'content.xml': '<a/>' });
    expect(() => open(odsLocked, 'a.ods')).toThrow(/password/);
    const flood = zip({ 'content.xml': `<office:document-content ${ODS_NS}><office:body><office:spreadsheet><table:table><table:table-row table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="16000" office:value-type="float" office:value="1"/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` });
    expect(() => open(flood, 'a.ods')).toThrow(/more cells/);
  });
  it('fetches nothing and runs nothing', () => {
    let asked = 0;
    const real = globalThis.fetch;
    globalThis.fetch = async () => { asked++; throw new TypeError('no'); };
    try {
      const wb = open(book('<worksheet><sheetData><row><c r="A1"><f>WEBSERVICE("http://example.invalid/")</f><v>0</v></c><c r="B1"><f>[1]Other!A1</f><v>3</v></c><c r="C1" t="str"><v>__proto__</v></c></row></sheetData></worksheet>', {
        'xl/externalLinks/externalLink1.xml': '<externalLink/>',
      }), 'a.xlsx');
      const editor = new Editor(wb);
      editor.setInput(wb.sheets[0], 0, 3, '=CALL("kernel32","x")');
      expect([value(wb.sheets[0], 'A1'), value(wb.sheets[0], 'B1'), value(wb.sheets[0], 'D1'), asked]).toEqual([0, 3, '#NAME?', 0]);
    } finally {
      globalThis.fetch = real;
    }
  });
});
