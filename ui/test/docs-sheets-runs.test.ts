// An OpenDocument table that changed keeps the XML of everything that did not: repeated runs are
// split only where an edit falls into one. And no small file may keep the app busy or fill memory.
// Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, keyOf, open, save, parseRef, type Sheet } from '../src/docs/sheets';
import { tokenize } from '../src/docs/sheets/formula/tokens';
import { fromOdf } from '../src/docs/sheets/io/ods-formula';
import { isDateFormat } from '../src/docs/sheets/format';
import { relsOf } from '../src/docs/sheets/io/package';
import { append, parseXml, kids } from '../src/docs/sheets/xml';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const content = (bytes: Uint8Array) => new TextDecoder().decode(unzipSync(bytes)['content.xml']);
const at = (sheet: Sheet, ref: string) => sheet.cells.get(keyOf(parseRef(ref)!.r, parseRef(ref)!.c));
const quick = (run: () => void) => { const from = performance.now(); run(); expect(performance.now() - from).toBeLessThan(2000); };

const ODS_NS = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f" xmlns:of="of" xmlns:number="n"';
const STYLES = '<style:style style:name="ce1" style:family="table-cell"><style:text-properties fo:font-weight="bold"/></style:style>'
  + '<style:style style:name="ce2" style:family="table-cell"><style:text-properties fo:font-style="italic"/></style:style>'
  + '<style:style style:name="ro2" style:family="table-row"><style:table-row-properties style:row-height="1cm"/></style:style>'
  + '<style:style style:name="ro3" style:family="table-row"><style:table-row-properties style:row-height="2cm"/></style:style>';
const ods = (tables: string) => zip({
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'content.xml': `<office:document-content ${ODS_NS}><office:automatic-styles>${STYLES}</office:automatic-styles><office:body><office:spreadsheet>${tables}</office:spreadsheet></office:body></office:document-content>`,
});
const one = (body: string) => ods(`<table:table table:name="S">${body}</table:table>`);
const num = (v: number) => `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`;
const row = (cells: string, attributes = '') => `<table:table-row${attributes}>${cells}</table:table-row>`;
const VAL = 'table:content-validation-name="val1"';

/** The file after one edit, which must hold every one of `kept` as it was. */
function edited(body: string, change: (e: Editor, s: Sheet) => void) {
  const wb = open(one(body), 'a.ods');
  change(new Editor(wb), wb.sheets[0]);
  const bytes = save(wb);
  return { xml: content(bytes), again: open(bytes, 'a.ods').sheets[0] };
}

describe('what was not edited in an OpenDocument table keeps its own XML', () => {
  const first = `<table:table-cell ${VAL}/><table:table-cell table:style-name="ce1"/><table:table-cell ${VAL} table:number-columns-repeated="3"/>${num(1)}`;
  const second = `<table:table-cell ${VAL}/>`;

  it('validation on empty cells stays when another cell is edited', () => {
    const { xml } = edited(row(first) + row(second) + row(num(2)), (e, s) => e.setInput(s, 2, 0, '3'));
    expect(xml).toContain(row(first) + row(second));
  });

  it('long styled runs, repeated rows, row styles, header rows and groups stay', () => {
    const wide = row('<table:table-cell table:style-name="ce1" table:number-columns-repeated="300"/>', ' table:style-name="ro2"');
    const many = row('<table:table-cell table:style-name="ce2"/>', ' table:style-name="ro3" table:number-rows-repeated="5000"');
    const head = `<table:table-header-rows>${wide}</table:table-header-rows>`;
    const group = `<table:table-row-group table:display="false">${many}</table:table-row-group>`;
    const { xml } = edited(head + group + row(num(2)), (e, s) => e.setInput(s, 5001, 0, '3'));
    expect(xml).toContain(head + group);
  });

  it('a repeated row is split only where the edit falls', () => {
    const run = row(`<table:table-cell ${VAL} table:number-columns-repeated="4"/>`, ' table:style-name="ro3" table:number-rows-repeated="5000"');
    const { xml, again } = edited(run + row(num(2)), (e, s) => e.setInput(s, 10, 2, '7'));
    expect(xml).toContain(row(`<table:table-cell ${VAL} table:number-columns-repeated="4"/>`, ' table:style-name="ro3" table:number-rows-repeated="10"'));
    expect(xml).toContain(row(`<table:table-cell ${VAL} table:number-columns-repeated="4"/>`, ' table:style-name="ro3" table:number-rows-repeated="4989"'));
    // The edited cell keeps the validation of the run it was in.
    expect(xml).toMatch(/<table:table-row table:style-name="ro3"><table:table-cell table:content-validation-name="val1" table:number-columns-repeated="2"\/><table:table-cell table:content-validation-name="val1" office:value-type="float" office:value="7"><text:p>7<\/text:p><\/table:table-cell><table:table-cell table:content-validation-name="val1"\/><\/table:table-row>/);
    expect([at(again, 'C11')!.v, at(again, 'A5001')!.v]).toEqual([7, 2]);
  });

  it('a repeated cell with a value is split only where the edit falls', () => {
    const cell = (extra: string) => `<table:table-cell ${VAL} office:value-type="float" office:value="5"${extra}><text:p>5</text:p></table:table-cell>`;
    const { xml } = edited(row(cell(' table:number-columns-repeated="6"')), (e, s) => e.setInput(s, 0, 3, '8'));
    expect(xml).toContain(cell(' table:number-columns-repeated="3"'));
    expect(xml).toContain(cell(' table:number-columns-repeated="2"'));
    expect(xml).toContain('office:value="8"');
  });

  it('inserted and deleted rows and columns cut the runs and keep the rest, columns and groups too', () => {
    const cols = '<table:table-column-group><table:table-column table:default-cell-style-name="ce2" table:number-columns-repeated="3"/></table:table-column-group><table:table-header-columns><table:table-column table:style-name="co9"/></table:table-header-columns>';
    const run = row(`<table:table-cell ${VAL} table:number-columns-repeated="4"/>`, ' table:number-rows-repeated="20"');
    const body = `${cols}<table:table-row-group>${run}</table:table-row-group>${row(num(1) + num(2))}`;
    const rows = edited(body, (e, s) => { e.insertRows(s, 5, 2); e.deleteRows(s, 0); });
    const rowRun = (n: number) => row(`<table:table-cell ${VAL} table:number-columns-repeated="4"/>`, ` table:number-rows-repeated="${n}"`);
    expect(rows.xml).toContain(`<table:table-row-group>${rowRun(4)}`);
    expect(rows.xml).toContain(`${rowRun(15)}</table:table-row-group>`);
    expect(rows.xml).toContain(cols);
    expect(at(rows.again, 'B22')!.v).toBe(2);

    const columns = edited(body, (e, s) => e.insertColumns(s, 1));
    expect(columns.xml).toContain(row(`<table:table-cell ${VAL}/><table:table-cell/><table:table-cell ${VAL} table:number-columns-repeated="3"/>`, ' table:number-rows-repeated="20"'));
    expect(columns.xml).toContain('<table:table-column-group><table:table-column table:default-cell-style-name="ce2"/><table:table-column/><table:table-column table:default-cell-style-name="ce2" table:number-columns-repeated="2"/></table:table-column-group><table:table-header-columns><table:table-column table:style-name="co9"/></table:table-header-columns>');
    expect([at(columns.again, 'A21')!.v, at(columns.again, 'C21')!.v]).toEqual([1, 2]);
  });

  it('undone edits give the table back as it was', () => {
    const body = row(first) + row(second, ' table:number-rows-repeated="30"');
    const { xml } = edited(body, (e, s) => { e.setInput(s, 3, 3, '1'); e.insertRows(s, 1); e.undo(); e.undo(); });
    expect(xml).toContain(body);
  });

  it('a row height that was set is saved, and a shown row loses only its visibility', () => {
    const hidden = row(num(1), ' table:visibility="collapse" table:style-name="ro2"');
    const { again } = edited(hidden + row(num(2), ' table:number-rows-repeated="3"'), (e, s) => e.setRowHeight(s, 2, 90));
    expect([again.rows.get(2)!.size, again.rows.get(0)!.hidden, again.rows.get(0)!.size, again.rows.get(1)?.size]).toEqual([90, true, 38, undefined]);
  });

  it('merging and unmerging rewrite only the cells of that area', () => {
    const rest = row(`<table:table-cell ${VAL} table:number-columns-repeated="5"/>`, ' table:number-rows-repeated="50"');
    const merged = edited(row(num(1)) + rest, (e, s) => e.merge(s, { r1: 3, c1: 1, r2: 4, c2: 2 }));
    expect(merged.again.merges).toEqual([{ r1: 3, c1: 1, r2: 4, c2: 2 }]);
    expect(merged.xml.match(/<table:covered-table-cell table:content-validation-name="val1"/g)).toHaveLength(3);
    expect(merged.xml).toContain(row(`<table:table-cell ${VAL} table:number-columns-repeated="5"/>`, ' table:number-rows-repeated="46"'));
    const empty = row('<table:table-cell table:number-columns-spanned="3"/><table:covered-table-cell table:number-columns-repeated="2"/>');
    expect(edited(empty + row(num(1)), (e, s) => e.setInput(s, 1, 0, '2')).xml).toContain(empty);
    expect(edited(empty + row(num(1)), (e, s) => e.unmerge(s, { r1: 0, c1: 0, r2: 0, c2: 0 })).xml).not.toContain('covered-table-cell');
  });
});

describe('the work and memory for a whole file are bounded', () => {
  const hiddenRows = `<table:table-row table:visibility="collapse" table:number-rows-repeated="10000"><table:table-cell/></table:table-row>`.repeat(105);
  it('hidden rows repeated over many sheets are refused, not held one by one', () => {
    const bytes = ods(Array.from({ length: 10 }, (_, i) => `<table:table table:name="S${i}">${hiddenRows}</table:table>`).join(''));
    quick(() => expect(() => open(bytes, 'a.ods')).toThrow(/hidden rows/));
  });
  it('merges are counted over all sheets', () => {
    const merged = '<table:table-row table:number-rows-repeated="1000"><table:table-cell table:number-columns-spanned="2" table:number-columns-repeated="60"/></table:table-row>';
    const bytes = ods(Array.from({ length: 3 }, (_, i) => `<table:table table:name="S${i}">${merged}</table:table>`).join(''));
    expect(() => open(bytes, 'a.ods')).toThrow(/merged/);
  });
  const NS = 'xmlns="m" xmlns:r="r"';
  const xlsx = (names: string[], targets: string[], sheets: Record<string, string>) => zip({
    '_rels/.rels': '<Relationships><Relationship Id="a" Type="x/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<workbook ${NS}><sheets>${names.map((n, i) => `<sheet name="${n}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${targets.map((t, i) => `<Relationship Id="r${i}" Type="x/worksheet" Target="${t}"/>`).join('')}</Relationships>`,
    ...sheets,
  });
  it('one xlsx sheet part is not read once for every name that points at it', () => {
    const bytes = xlsx(['a', 'b'], ['s.xml', 's.xml'], { 'xl/s.xml': '<worksheet><sheetData/></worksheet>' });
    expect(() => open(bytes, 'a.xlsx')).toThrow(/twice/);
  });
  it('xlsx merges are counted over all sheets', () => {
    const sheet = `<worksheet><sheetData/><mergeCells>${'<mergeCell ref="A1:B1"/>'.repeat(60_000)}</mergeCells></worksheet>`;
    const bytes = xlsx(['a', 'b'], ['s.xml', 't.xml'], { 'xl/s.xml': sheet, 'xl/t.xml': sheet });
    expect(() => open(bytes, 'a.xlsx')).toThrow(/merged/);
  });
  const sheetRels = (...list: [string, string][]) => `<Relationships>${list.map(([type, target], i) => `<Relationship Id="s${i}" Type="x/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  it('a comments part that two sheets point at is refused', () => {
    const bytes = xlsx(['a', 'b'], ['s.xml', 't.xml'], {
      'xl/s.xml': '<worksheet><sheetData/></worksheet>', 'xl/t.xml': '<worksheet><sheetData/></worksheet>',
      'xl/_rels/s.xml.rels': sheetRels(['comments', 'c.xml']), 'xl/_rels/t.xml.rels': sheetRels(['comments', 'c.xml']),
      'xl/c.xml': '<comments><commentList><comment ref="A1"/></commentList></comments>',
    });
    expect(() => open(bytes, 'a.xlsx')).toThrow(/twice/);
  });
  const styled = (styles: string, cells: string) => zip({
    '_rels/.rels': '<Relationships><Relationship Id="a" Type="x/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="a" r:id="r0"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r0" Type="x/worksheet" Target="s.xml"/><Relationship Id="r1" Type="x/styles" Target="st.xml"/></Relationships>',
    'xl/st.xml': `<styleSheet>${styles}</styleSheet>`,
    'xl/s.xml': `<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`,
  });
  it('date cells in many different styles are read one style at a time', () => {
    const count = 16_000;
    const column = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
    const bytes = styled(`<cellXfs>${'<xf/>'.repeat(count)}</cellXfs>`, Array.from({ length: count }, (_, i) => `<c r="${column(i)}1" s="${i}" t="d"><v>2026-01-02</v></c>`).join(''));
    quick(() => expect(open(bytes, 'a.xlsx').sheets[0].cells.size).toBe(count));
  });
  it('one very full font used by very many styles is read once', () => {
    const bytes = styled(`<fonts><font>${'<x/>'.repeat(100_000)}<b/></font></fonts><cellXfs>${'<xf fontId="0"/>'.repeat(20_000)}</cellXfs>`, '');
    quick(() => expect(open(bytes, 'a.xlsx').styles[19_999].bold).toBe(true));
  });
});

describe('long values are read in time that grows with their length', () => {
  const addressed = (value: string) => one(`<table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row><table:named-thing table:print-ranges="${value}"/>`);
  it.each([['letters', 'a'.repeat(100_000)], ['apostrophes', "'".repeat(100_000)], ['dollars', '$a'.repeat(50_000)]])('an addressed attribute of %s', (_, value) => {
    const bytes = addressed(value);
    quick(() => expect(open(bytes, 'a.ods').sheets[0].pinned).toEqual([]));
  });
  it('still finds the addresses in one', () => {
    const wb = open(addressed("$'it''s.x'.A1:.B2 S.$C$9"), 'a.ods');
    expect(wb.sheets[0].pinned).toEqual([{ r1: 8, c1: 2, r2: 8, c2: 2 }]);
    expect(open(addressed('S.$C$9:.D12'), 'a.ods').sheets[0].pinned).toEqual([{ r1: 8, c1: 2, r2: 11, c2: 3 }]);
  });
  it('an OpenDocument formula or named range', () => {
    quick(() => { fromOdf(`of:=${"['''".repeat(30_000)}`); fromOdf(`of:=[${'['.repeat(100_000)}`); });
    expect(fromOdf("of:=SUM([$'a[1]'.A1:.B2];\"x\"\"y\")")).toBe("SUM('a[1]'!A1:B2,\"x\"\"y\")");
  });
  it('a formula and a number format', () => {
    quick(() => { tokenize('['.repeat(100_000)); tokenize("'".repeat(100_000)); tokenize('.'.repeat(100_000)); });
    quick(() => isDateFormat('['.repeat(100_000)));
  });
  it('a part name and a tag with much space in it', () => {
    quick(() => expect(relsOf(`${'a'.repeat(100_000)}/b.xml`).endsWith('/_rels/b.xml.rels')).toBe(true));
    const text = `<r><a ${' '.repeat(100_000)}x="1"/></r>`;
    const node = kids(kids(parseXml(text))[0])[0];
    quick(() => append(text, node, '<b/>'));
  });
});
