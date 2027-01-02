// What a change must not lose or leave pointing at the wrong place, and what a hostile file must not
// be able to do. Every file here is made up.
import { describe, it, expect, afterEach } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, keyOf, open, save, parseRef, type Sheet } from '../src/docs/sheets';
import { settings } from '../src/settings';

const b = (s: string) => new TextEncoder().encode(s);
const t = (x: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(x);
const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(parseRef(ref)!.r, parseRef(ref)!.c));
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const part = (bytes: Uint8Array, name: string) => { const x = unzipSync(bytes)[name]; return x ? t(x) : undefined; };

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const sheetXml = (data: string, after = '') => `<worksheet ${NS}><sheetData>${data}</sheetData>${after}</worksheet>`;
const num = (ref: string, v: number) => `<c r="${ref}"><v>${v}</v></c>`;

/** A workbook from sheet parts given as XML, with any further parts and sheet relations. */
function book(sheets: { name: string; xml: string; rels?: [string, string, string][]; state?: string }[], extra: Record<string, string> = {}) {
  const parts: Record<string, string> = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook ${NS}><sheets>${sheets.map((s, i) => `<sheet name="${s.name}"${s.state ? ` state="${s.state}"` : ''} sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`])),
    ...extra,
  };
  sheets.forEach((s, i) => {
    parts[`xl/worksheets/sheet${i + 1}.xml`] = s.xml;
    if (s.rels) parts[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = rels(s.rels);
  });
  return zip(parts);
}

const ODS_NS = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f" xmlns:of="of" xmlns:number="n" xmlns:draw="d" xmlns:xlink="l" xmlns:chart="c"';
const odsFile = (tables: string, extra: Record<string, string> = {}, before = '', after = '') => zip({
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'content.xml': `<office:document-content ${ODS_NS}><office:automatic-styles/><office:body><office:spreadsheet>${before}${tables}${after}</office:spreadsheet></office:body></office:document-content>`,
  ...extra,
});

const MONEY = '<table:table-cell table:content-validation-name="val1" office:value-type="currency" office:currency="HKD" office:value="5"><text:p>HK$5</text:p></table:table-cell>';
const LINK = '<table:table-cell office:value-type="string"><text:p><text:a xlink:href="https://example.invalid/">link</text:a></text:p></table:table-cell>';
const money = () => odsFile(`<table:table table:name="S"><table:table-row>${MONEY}${LINK}</table:table-row><table:table-row><table:table-cell office:value-type="float" office:value="1"><text:p>1</text:p></table:table-cell></table:table-row></table:table>`);

const keeps = (content: string) => {
  expect(content).toContain('table:content-validation-name="val1"');
  expect(content).toContain('office:value-type="currency"');
  expect(content).toContain('office:currency="HKD"');
  expect(content).toContain('<text:p>HK$5</text:p>');
  expect(content).toContain('<text:a xlink:href="https://example.invalid/">link</text:a>');
};

describe('cells that move or are restyled keep what the file said about them', () => {
  it('ods: after rows and columns are inserted', () => {
    const wb = open(money(), 'a.ods');
    const editor = new Editor(wb);
    editor.insertRows(wb.sheets[0], 0);
    editor.insertColumns(wb.sheets[0], 0);
    keeps(part(save(wb), 'content.xml')!);
  });
  it('ods: after sorting and after making the text bold', () => {
    const wb = open(money(), 'a.ods');
    const editor = new Editor(wb);
    editor.sort(wb.sheets[0], { r1: 0, c1: 0, r2: 1, c2: 1 }, [{ col: 0 }]);
    expect(at(wb.sheets[0], 'A2')!.v).toBe(5);
    editor.setStyle(wb.sheets[0], { r1: 1, c1: 0, r2: 1, c2: 1 }, { bold: true });
    keeps(part(save(wb), 'content.xml')!);
  });
  it('ods: a new value keeps the validation and the currency, and emptying keeps the validation', () => {
    const wb = open(money(), 'a.ods');
    const editor = new Editor(wb);
    editor.setInput(wb.sheets[0], 0, 0, '9');
    let content = part(save(wb), 'content.xml')!;
    expect(content).toMatch(/table:content-validation-name="val1"[^>]*office:value="9"|office:value="9"[^>]*table:content-validation-name="val1"/);
    expect(content).toContain('office:currency="HKD"');
    expect(content).not.toContain('HK$5');
    editor.clear(wb.sheets[0], { r1: 0, c1: 0, r2: 0, c2: 0 });
    content = part(save(wb), 'content.xml')!;
    expect(content).toContain('table:content-validation-name="val1"');
    expect(content).not.toContain('office:currency');
  });
  it('xlsx: rich text written in the cell survives being moved', () => {
    const rich = '<is><r><rPr><b/></rPr><t>bold</t></r><r><t> plain</t></r></is>';
    const wb = open(book([{ name: 'S', xml: sheetXml(`<row r="1"><c r="A1" t="inlineStr">${rich}</c></row>`) }]), 'a.xlsx');
    new Editor(wb).insertRows(wb.sheets[0], 0);
    expect(part(save(wb), 'xl/worksheets/sheet1.xml')).toContain(`<c r="A2" t="inlineStr">${rich}</c>`);
  });
});

describe('a sheet added after one was deleted', () => {
  it('takes nothing from the deleted sheet', () => {
    const wb = open(book([{ name: 'Visible', xml: sheetXml('') }, { name: 'Secret', xml: sheetXml(''), state: 'hidden' }]), 'a.xlsx');
    const editor = new Editor(wb);
    editor.deleteSheet(wb.sheets[1]);
    editor.addSheet('Fresh');
    const workbook = part(save(wb), 'xl/workbook.xml')!;
    expect(workbook).toContain('name="Fresh"');
    expect(workbook).not.toContain('hidden');
  });
});

describe('csv rows and columns that are deleted or inserted', () => {
  const text = 'a,b,c\nd,e,f\ng,h,i\n';
  const after = (change: (e: Editor, s: Sheet) => void, from = text) => {
    const wb = open(b(from), 'a.csv');
    change(new Editor(wb), wb.sheets[0]);
    return t(save(wb));
  };
  it('leave no blank record and no empty field behind', () => {
    expect(after((e, s) => e.deleteRows(s, 1))).toBe('a,b,c\ng,h,i\n');
    expect(after((e, s) => e.deleteColumns(s, 1))).toBe('a,c\nd,f\ng,i\n');
    expect(after((e, s) => e.insertColumns(s, 1))).toBe('a,,b,c\nd,,e,f\ng,,h,i\n');
    expect(after((e, s) => { e.deleteRows(s, 0, 3); })).toBe('');
    expect(after((e, s) => { e.deleteRows(s, 1); e.undo(); })).toBe(text);
  });
  it('keep the ragged shape of the rows that stay', () => {
    expect(after((e, s) => e.deleteRows(s, 0), 'a,b,,\nc\nd,,\n')).toBe('c\nd,,\n');
  });
});

const RULES = '<conditionalFormatting sqref="C1:C4"><cfRule type="expression" priority="1"><formula>$A$1&gt;C1</formula></cfRule><cfRule type="colorScale" priority="2"><colorScale><cfvo type="formula" val="$A$2"/><cfvo type="max"/><color rgb="FF000000"/><color rgb="FFFFFFFF"/></colorScale></cfRule></conditionalFormatting>'
  + '<dataValidations count="1"><dataValidation type="list" sqref="C1"><formula1>$A$1:$A$3</formula1></dataValidation></dataValidations>'
  + '<hyperlinks><hyperlink ref="B1" location="Data!A3" display="go"/></hyperlinks>'
  + '<extLst><ext uri="x"><x14:dataValidations xmlns:x14="u" xmlns:xm="m" count="1"><x14:dataValidation type="list"><x14:formula1><xm:f>Data!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>D1</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>';
const ruled = () => book([
  { name: 'Data', xml: sheetXml(`<row r="1">${num('A1', 1)}${num('C1', 2)}</row><row r="2">${num('A2', 2)}</row><row r="3">${num('A3', 3)}</row>`, RULES) },
  { name: 'Other', xml: sheetXml('', '<dataValidations count="1"><dataValidation type="list" sqref="A1"><formula1>Data!$A$1:$A$3</formula1></dataValidation></dataValidations>') },
]);

describe('rules and links that point at cells', () => {
  it('follow inserted rows, on their own sheet and on others', () => {
    const wb = open(ruled(), 'a.xlsx');
    new Editor(wb).insertRows(wb.sheets[0], 0, 2);
    const saved = save(wb);
    const one = part(saved, 'xl/worksheets/sheet1.xml')!;
    expect(one).toContain('sqref="C3:C6"');
    expect(one).toContain('<formula>$A$3&gt;C3</formula>');
    expect(one).toContain('val="$A$4"');
    expect(one).toContain('<formula1>$A$3:$A$5</formula1>');
    expect(one).toContain('location="Data!A5"');
    expect(one).toContain('<xm:f>Data!$A$3:$A$5</xm:f>');
    expect(one).toContain('<xm:sqref>D3</xm:sqref>');
    expect(part(saved, 'xl/worksheets/sheet2.xml')).toContain('<formula1>Data!$A$3:$A$5</formula1>');
  });
  it('follow a renamed sheet', () => {
    const wb = open(ruled(), 'a.xlsx');
    new Editor(wb).renameSheet(wb.sheets[0], 'Raw data');
    const saved = save(wb);
    expect(part(saved, 'xl/worksheets/sheet2.xml')).toContain("<formula1>'Raw data'!$A$1:$A$3</formula1>");
    expect(part(saved, 'xl/worksheets/sheet1.xml')).toContain(`location="'Raw data'!A3"`);
    expect(part(saved, 'xl/worksheets/sheet1.xml')).toContain("<xm:f>'Raw data'!$A$1:$A$3</xm:f>");
  });
  it('keep a relative formula when the first row of its area is deleted', () => {
    const wb = open(book([{ name: 'S', xml: sheetXml('', '<conditionalFormatting sqref="A1:A9"><cfRule type="expression" priority="1"><formula>A1&gt;0</formula></cfRule></conditionalFormatting>') }]), 'a.xlsx');
    new Editor(wb).deleteRows(wb.sheets[0], 0);
    const xml = part(save(wb), 'xl/worksheets/sheet1.xml')!;
    expect(xml).toContain('sqref="A1:A8"');
    expect(xml).toContain('<formula>A1&gt;0</formula>');
  });
});

const marker = (tag: string, col: number, row: number) => `<xdr:${tag}><xdr:col>${col}</xdr:col><xdr:colOff>7</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>9</xdr:rowOff></xdr:${tag}>`;
const shape = (col: number, row: number) => `<v:shape id="s${row}"><x:ClientData ObjectType="Note"><x:Anchor>1, 15, ${row}, 2, 3, 15, ${row + 3}, 4</x:Anchor><x:Row>${row}</x:Row><x:Column>${col}</x:Column></x:ClientData></v:shape>`;
const anchored = () => book([{
  name: 'Data',
  xml: sheetXml(`<row r="1">${num('A1', 1)}</row><row r="2">${num('A2', 2)}</row><row r="3">${num('A3', 3)}</row><row r="6">${num('A6', 6)}</row>`, '<drawing r:id="rId1"/><legacyDrawing r:id="rId3"/>'),
  rels: [['rId1', 'drawing', '../drawings/drawing1.xml'], ['rId2', 'comments', '../comments1.xml'], ['rId3', 'vmlDrawing', '../drawings/vmlDrawing1.vml']],
}], {
  'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="d"><xdr:twoCellAnchor>${marker('from', 2, 2)}${marker('to', 6, 8)}<xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
  'xl/drawings/_rels/drawing1.xml.rels': rels([['rId1', 'chart', '../charts/chart1.xml']]),
  'xl/charts/chart1.xml': '<c:chartSpace xmlns:c="c"><c:ser><c:tx><c:strRef><c:f>Data!$A$1</c:f></c:strRef></c:tx><c:val><c:numRef><c:f>(Data!$A$2:$A$3,Data!$A$6)</c:f></c:numRef></c:val></c:ser></c:chartSpace>',
  'xl/comments1.xml': `<comments ${NS}><authors><author>a</author></authors><commentList><comment ref="A2" authorId="0"><text><t>two</t></text></comment><comment ref="A6" authorId="0"><text><t>six</t></text></comment></commentList></comments>`,
  'xl/drawings/vmlDrawing1.vml': `<xml xmlns:v="v" xmlns:x="x">${shape(0, 1)}${shape(0, 5)}</xml>`,
});

describe('charts, drawing anchors and comments', () => {
  it('move with inserted rows', () => {
    const wb = open(anchored(), 'a.xlsx');
    new Editor(wb).insertRows(wb.sheets[0], 0, 2);
    const saved = save(wb);
    expect(part(saved, 'xl/drawings/drawing1.xml')).toContain(marker('from', 2, 4) + marker('to', 6, 10));
    expect(part(saved, 'xl/charts/chart1.xml')).toContain('<c:f>(Data!$A$4:$A$5,Data!$A$8)</c:f>');
    expect(part(saved, 'xl/charts/chart1.xml')).toContain('<c:f>Data!$A$3</c:f>');
    expect(part(saved, 'xl/comments1.xml')).toContain('ref="A4"');
    expect(part(saved, 'xl/comments1.xml')).toContain('ref="A8"');
    const vml = part(saved, 'xl/drawings/vmlDrawing1.vml')!;
    expect(vml).toContain('<x:Row>3</x:Row>');
    expect(vml).toContain('<x:Row>7</x:Row>');
    expect(vml).toContain('<x:Anchor>1, 15, 3, 2, 3, 15, 6, 4</x:Anchor>');
  });
  it('a comment on a deleted row goes with it', () => {
    const wb = open(anchored(), 'a.xlsx');
    new Editor(wb).deleteRows(wb.sheets[0], 1);
    const saved = save(wb);
    const comments = part(saved, 'xl/comments1.xml')!;
    expect(comments).not.toContain('two');
    expect(comments).toContain('ref="A5"');
    const vml = part(saved, 'xl/drawings/vmlDrawing1.vml')!;
    expect(vml).not.toContain('id="s1"');
    expect(vml).toContain('<x:Row>4</x:Row>');
    expect(part(saved, 'xl/drawings/drawing1.xml')).toContain('<xdr:row>1</xdr:row>');
  });
  it('sorting across a comment is refused before anything changes', () => {
    const wb = open(anchored(), 'a.xlsx');
    const editor = new Editor(wb);
    expect(() => editor.sort(wb.sheets[0], { r1: 0, c1: 0, r2: 5, c2: 0 }, [{ col: 0, descending: true }])).toThrow(/comment/);
    expect(wb.dirty).toBe(false);
  });
  it('a pivot table elsewhere keeps reading the rows it read', () => {
    const wb = open(book([{ name: 'Data', xml: sheetXml(`<row r="1">${num('A1', 1)}</row>`) }, { name: 'P', xml: sheetXml(''), rels: [['rId1', 'pivotTable', '../pivotTables/pivotTable1.xml']] }], {
      'xl/pivotTables/pivotTable1.xml': '<pivotTableDefinition><location ref="A1:B2"/></pivotTableDefinition>',
      'xl/pivotTables/_rels/pivotTable1.xml.rels': rels([['rId1', 'pivotCacheDefinition', '../pivotCache/pivotCacheDefinition1.xml']]),
      'xl/pivotCache/pivotCacheDefinition1.xml': '<pivotCacheDefinition><cacheSource type="worksheet"><worksheetSource ref="A1:B5" sheet="Data"/></cacheSource></pivotCacheDefinition>',
    }), 'a.xlsx');
    const editor = new Editor(wb);
    editor.insertRows(wb.sheets[0], 0);
    editor.renameSheet(wb.sheets[0], 'Raw');
    expect(part(save(wb), 'xl/pivotCache/pivotCacheDefinition1.xml')).toContain('<worksheetSource ref="A2:B6" sheet="Raw"/>');
  });
});

describe('OpenDocument ranges this editor cannot move', () => {
  const table = '<table:table table:name="Data"><table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row><table:table-row table:number-rows-repeated="3"><table:table-cell/></table:table-row>'
    + '<table:table-row><table:table-cell><draw:frame table:end-cell-address="Data.C9"><draw:object draw:notify-on-update-of-ranges="Data.A1:Data.A5"/></draw:frame></table:table-cell></table:table-row></table:table>';
  const files: [string, Uint8Array][] = [
    ['an anchored chart', odsFile(table)],
    ['a chart in its own part', odsFile('<table:table table:name="Data"><table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row></table:table>', { 'Object 1/content.xml': `<office:document-content ${ODS_NS}><chart:series chart:values-cell-range-address="Data.A1:Data.A5"/></office:document-content>` })],
    ['a validation list', odsFile('<table:table table:name="Data"><table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row></table:table>', {}, '<table:content-validations><table:content-validation table:name="v" table:condition="of:cell-content-is-in-list([$Data.$A$1:.$A$5])" table:base-cell-address="Data.B1"/></table:content-validations>')],
  ];
  it.each(files)('refuses to move rows under %s, with nothing changed', (_, bytes) => {
    const wb = open(bytes, 'a.ods');
    const editor = new Editor(wb);
    expect(() => editor.insertRows(wb.sheets[0], 0)).toThrow(/cannot be moved/);
    expect(() => editor.deleteRows(wb.sheets[0], 0)).toThrow(/cannot be moved/);
    expect(() => editor.renameSheet(wb.sheets[0], 'New')).toThrow(/cannot be renamed/);
    expect([wb.dirty, editor.canUndo, wb.sheets[0].name]).toEqual([false, false, 'Data']);
    editor.insertRows(wb.sheets[0], 100);
  });
});

describe('what may still be moved or sorted', () => {
  it('a list of fixed words does not hold the rows of an OpenDocument file still', () => {
    const wb = open(odsFile('<table:table table:name="Data"><table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row></table:table>', {}, '<table:content-validations><table:content-validation table:name="v" table:condition="of:cell-content-is-in-list(&quot;a&quot;;&quot;b&quot;)" table:base-cell-address="Data.B1"/></table:content-validations>'), 'a.ods');
    new Editor(wb).insertRows(wb.sheets[0], 0);
    expect(at(wb.sheets[0], 'A2')!.v).toBe(1);
  });
  it('rows under an array formula are not sorted', () => {
    const wb = open(book([{ name: 'S', xml: sheetXml(`<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t="array" ref="B1:B2">A1:A2*2</f><v>2</v></c></row><row r="2"><c r="A2"><v>2</v></c><c r="B2"><v>4</v></c></row>`) }]), 'a.xlsx');
    expect(() => new Editor(wb).sort(wb.sheets[0], { r1: 0, c1: 0, r2: 1, c2: 1 }, [{ col: 0, descending: true }])).toThrow(/array/);
    expect(wb.dirty).toBe(false);
  });
});

describe('a small hostile file', () => {
  const quick = (run: () => void) => { const from = performance.now(); run(); expect(performance.now() - from).toBeLessThan(2000); };
  it('ods: repeated cells that hold nothing do not keep the app busy', () => {
    const row = `<table:table-row table:number-rows-repeated="1000">${'<table:table-cell table:style-name="none" table:number-columns-repeated="256"/>'.repeat(60)}</table:table-row>`;
    const bytes = odsFile(`<table:table table:name="S">${row.repeat(8)}</table:table>`);
    quick(() => expect(open(bytes, 'a.ods').sheets[0].cells.size).toBe(0));
  });
  it('ods: spaces written as a count are not spelled out without limit', () => {
    const cell = '<table:table-cell office:value-type="string"><text:p><text:s text:c="32767"/></text:p></table:table-cell>';
    const bytes = odsFile(`<table:table table:name="S"><table:table-row>${cell.repeat(2000)}</table:table-row></table:table>`);
    expect(() => open(bytes, 'a.ods')).toThrow(/too much text/);
  });
  it('xlsx: column spans written over and over are refused', () => {
    const bytes = book([{ name: 'S', xml: `<worksheet ${NS}><cols>${'<col min="1" max="16384" width="9"/>'.repeat(3000)}</cols><sheetData/></worksheet>` }]);
    quick(() => expect(() => open(bytes, 'a.xlsx')).toThrow(/column/));
  });
  it('xlsx: one long formula shared by very many cells is refused', () => {
    const long = `A1${'+A1'.repeat(2700)}`;
    const rows = Array.from({ length: 8000 }, (_, i) => `<row r="${i + 2}"><c r="A${i + 2}"><f t="shared" si="0"/></c></row>`).join('');
    const bytes = book([{ name: 'S', xml: sheetXml(`<row r="1"><c r="A1"><f t="shared" ref="A1:A9000" si="0">${long}</f></c></row>${rows}`) }]);
    expect(() => open(bytes, 'a.xlsx')).toThrow(/formula/);
  });
});

describe('messages in both languages', () => {
  afterEach(() => settings.set({ language: 'en' }));
  const message = (run: () => unknown) => { try { run(); } catch (e) { return (e as Error).message; } return ''; };
  it('are given in Cantonese when Cantonese is chosen', () => {
    settings.set({ language: 'yue' });
    const wb = open(book([{ name: 'S', xml: sheetXml('') }]), 'a.xlsx');
    const editor = new Editor(wb);
    for (const said of [
      message(() => open(b('PK not really'), 'a.xlsx')),
      message(() => open(new Uint8Array([1, 2]), 'a.xls')),
      message(() => open(zip({ '../evil': 'x' }), 'a.xlsx')),
      message(() => open(b('a,"b'), 'a.csv')),
      message(() => open(book([{ name: 'S', xml: '<worksheet><sheetData></worksheet>' }]), 'a.xlsx')),
      message(() => editor.deleteSheet(wb.sheets[0])),
      message(() => editor.renameSheet(wb.sheets[0], 'a:b')),
    ]) {
      expect(said).toMatch(/\p{Script=Han}/u);
      expect(said).not.toMatch(/\b(the|this|file|sheet)\b/i);
    }
  });
});
