// One OpenDocument and one xlsx file with as many kinds of content as the formats allow here, and
// every kind of edit the editor offers. After each, everything the edit did not touch is compared
// with what it was: the cells as they read again, and the XML the model does not understand.
// Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, colOf, formatValue, keyOf, open, rowOf, save, type Sheet, type Workbook } from '../src/docs/sheets';

const b = (s: string) => new TextEncoder().encode(s);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));
const parts = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, new TextDecoder().decode(v)]));

type Move = (r: number, c: number) => [number, number] | null;
interface Edit {
  name: string;
  run: (e: Editor, s: Sheet) => void;
  /** Cells of the first sheet (as they were) that the edit is meant to change. */
  touched?: (r: number, c: number) => boolean;
  /** Where a cell of the first sheet should be now. */
  move?: Move;
  /** Rows or columns move, or sheets change, so XML that holds an address or a list may differ. */
  addresses?: boolean;
}

const one = (r: number, c: number) => ({ r1: r, c1: c, r2: r, c2: c });
const at = (r: number, c: number) => (x: number, y: number) => x === r && y === c;
const EDITS: Edit[] = [
  { name: 'type a number', run: (e, s) => e.setInput(s, 1, 1, '42'), touched: (r, c) => (r === 1 && c === 1) || (r === 2 && c === 3) || (r === 2 && c === 4) },
  { name: 'type text over a styled cell', run: (e, s) => e.setInput(s, 0, 0, 'changed'), touched: at(0, 0) },
  { name: 'type a formula in an empty cell', run: (e, s) => e.setInput(s, 8, 5, '=B2+1'), touched: at(8, 5) },
  { name: 'type a date', run: (e, s) => e.setInput(s, 8, 5, '2026-03-09'), touched: at(8, 5) },
  { name: 'clear a cell', run: (e, s) => e.clear(s, one(1, 1)), touched: (r, c) => (r === 1 && c === 1) || (r === 2 && c === 3) || (r === 2 && c === 4) },
  { name: 'bold', run: (e, s) => e.setStyle(s, one(1, 2), { bold: true }), touched: at(1, 2) },
  { name: 'fill', run: (e, s) => e.setStyle(s, one(2, 0), { fill: '#ff8800' }), touched: at(2, 0) },
  { name: 'border', run: (e, s) => e.setStyle(s, one(1, 0), { border: { bottom: { style: 'thin', color: '#000000' } } }), touched: at(1, 0) },
  { name: 'number format', run: (e, s) => e.setStyle(s, one(1, 1), { numFmt: '0.000' }), touched: at(1, 1) },
  { name: 'column width', run: (e, s) => e.setColumnWidth(s, 1, 200) },
  { name: 'row height', run: (e, s) => e.setRowHeight(s, 2, 60) },
  { name: 'freeze', run: (e, s) => e.freeze(s, 1, 1) },
  { name: 'merge', run: (e, s) => e.merge(s, { r1: 5, c1: 3, r2: 5, c2: 4 }), touched: (r, c) => r === 5 && c === 4 },
  { name: 'unmerge', run: (e, s) => e.unmerge(s, one(4, 0)) },
  { name: 'insert rows', run: (e, s) => e.insertRows(s, 1, 2), move: (r, c) => [r >= 1 ? r + 2 : r, c], addresses: true },
  { name: 'delete a row', run: (e, s) => e.deleteRows(s, 6, 1), move: (r, c) => (r === 6 ? null : [r > 6 ? r - 1 : r, c]), addresses: true },
  { name: 'insert a column', run: (e, s) => e.insertColumns(s, 1, 1), move: (r, c) => [r, c >= 1 ? c + 1 : c], addresses: true },
  { name: 'delete a column', run: (e, s) => e.deleteColumns(s, 5, 1), move: (r, c) => (c === 5 ? null : [r, c > 5 ? c - 1 : c]), addresses: true },
  { name: 'add a sheet', run: (e) => void e.addSheet('Added'), addresses: true },
  { name: 'rename a sheet', run: (e, s) => e.renameSheet(s, 'Renamed'), addresses: true },
  { name: 'move a sheet', run: (e, s) => e.moveSheet(s, 1), addresses: true },
  { name: 'delete a sheet', run: (e) => e.deleteSheet(e.workbook.sheets[1]), addresses: true },
  { name: 'sort', run: (e, s) => e.sort(s, { r1: 9, c1: 0, r2: 11, c2: 1 }, [{ col: 0 }]), touched: (r, c) => r >= 9 && r <= 11 && c <= 1 },
  { name: 'filter and clear it', run: (e, s) => { e.filter(s, { r1: 8, c1: 0, r2: 11, c2: 1 }, 0, ['b']); e.clearFilter(s); } },
  { name: 'copy and paste', run: (e, s) => void e.paste(e.copy(s, { r1: 0, c1: 0, r2: 1, c2: 3 }), s, { r: 15, c: 0 }), touched: (r) => r === 15 || r === 16 },
  { name: 'cut and paste', run: (e, s) => void e.paste(e.copy(s, { r1: 9, c1: 0, r2: 11, c2: 1 }, true), s, { r: 15, c: 2 }), move: (r, c) => (r >= 9 && r <= 11 && c <= 1 ? [r + 6, c + 2] : [r, c]) },
  { name: 'type a long number and money', run: (e, s) => { e.setInput(s, 8, 5, '4891234567890'); e.setInput(s, 8, 6, 'HK$1,200'); }, touched: (r, c) => r === 8 && (c === 5 || c === 6) },
  { name: 'undo', run: (e, s) => { e.setInput(s, 1, 1, '42'); e.undo(); } },
];

/** What each cell of a sheet reads as, by position. */
function cells(wb: Workbook, sheet: Sheet, move: Move, skip: (r: number, c: number) => boolean) {
  const out = new Map<string, string>();
  for (const [key, cell] of sheet.cells) {
    const r = rowOf(key), c = colOf(key);
    if (skip(r, c)) continue;
    const to = move(r, c);
    if (!to) continue;
    const { base: _, ...style } = wb.styles[cell.s];
    const value = String(cell.v);
    // A formula is worked out again and may name moved cells, so only its presence is compared then.
    const formula = cell.f === undefined ? '' : 'f';
    out.set(`${to}`, JSON.stringify([formula, value, formula ? '' : formatValue(cell.v, style.numFmt, false).text, style]));
  }
  return out;
}

function check(bytes: Uint8Array, name: string, edit: Edit, kept: string[], addressed: string[], rewritten: string[]) {
  const before = open(bytes, name);
  const wb = open(bytes, name);
  const e = new Editor(wb);
  edit.run(e, wb.sheets[0]);
  const saved = save(wb);
  const again = open(saved, name);
  const was = parts(bytes), now = parts(saved);

  // Parts the edit has no business with are the same to the byte.
  for (const part of Object.keys(was)) if (!rewritten.includes(part) && !(edit.addresses && now[part] === undefined)) {
    if (!edit.addresses) expect(now[part], part).toBe(was[part]);
    else expect(now[part], part).toBeDefined();
  }
  const all = Object.values(now).join('\n');
  expect(kept.filter((x) => !all.includes(x)), `lost XML: ${kept.filter((x) => !all.includes(x)).join(' | ')}`).toEqual([]);
  if (!edit.addresses) expect(addressed.filter((x) => !all.includes(x)), 'lost XML').toEqual([]);

  // The first sheet: every cell the edit was not about reads as before, where it should be now.
  const index = edit.name === 'move a sheet' ? 1 : 0;
  const move: Move = edit.move ?? ((r, c) => [r, c]);
  const skip = edit.touched ?? (() => false);
  const expected = cells(before, before.sheets[0], move, skip);
  const got = cells(again, again.sheets[index], (r, c) => [r, c], () => false);
  for (const [position, value] of expected) expect(got.get(position), `${edit.name} at ${position}`).toBe(value);
  // The second sheet is not edited at all.
  if (edit.name !== 'delete a sheet') {
    const other = edit.name === 'move a sheet' ? 0 : 1;
    const same = (wb2: Workbook, s: Sheet) => cells(wb2, s, (r, c) => [r, c], () => false);
    expect(same(again, again.sheets[other])).toEqual(same(before, before.sheets[1]));
  }
  expect(again.names.map((d) => d.name).sort()).toEqual(before.names.map((d) => d.name).sort());
}

const NS = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f" xmlns:of="of" xmlns:number="n" xmlns:draw="d" xmlns:xlink="l" xmlns:dc="c"';

function odsFile() {
  const common = [
    '<style:style style:name="Default" style:family="table-cell"/>',
    '<style:style style:name="Heading" style:family="table-cell" style:parent-style-name="Default"><style:text-properties fo:font-weight="bold" fo:font-size="16pt"/></style:style>',
    '<number:percentage-style style:name="N10"><number:number number:decimal-places="1" number:min-integer-digits="1"/><number:text>%</number:text></number:percentage-style>',
  ];
  const automatic = [
    '<style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="3cm" fo:break-before="auto"/></style:style>',
    '<style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="0.6cm" fo:break-before="page"/></style:style>',
    '<style:style style:name="ta1" style:family="table" style:master-page-name="Default"><style:table-properties table:display="true"/></style:style>',
    '<number:currency-style style:name="N2P0"><number:currency-symbol>$</number:currency-symbol><number:number number:decimal-places="2" number:min-integer-digits="1" number:grouping="true"/></number:currency-style>',
    '<number:currency-style style:name="N2"><style:text-properties fo:color="#ff0000"/><number:text>-</number:text><number:currency-symbol>$</number:currency-symbol><number:number number:decimal-places="2" number:min-integer-digits="1" number:grouping="true"/><style:map style:condition="value()&gt;=0" style:apply-style-name="N2P0"/></number:currency-style>',
    '<number:number-style style:name="N3"><number:fraction number:min-integer-digits="0" number:min-numerator-digits="1" number:min-denominator-digits="1"/></number:number-style>',
    '<number:date-style style:name="N4"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/><number:text>-</number:text><number:day number:style="long"/></number:date-style>',
    '<number:time-style style:name="N5"><number:hours/><number:text>:</number:text><number:minutes number:style="long"/></number:time-style>',
    '<style:style style:name="money" style:family="table-cell" style:data-style-name="N2"><style:text-properties style:font-name="Serif"/></style:style>',
    '<style:style style:name="frac" style:family="table-cell" style:data-style-name="N3"/>',
    '<style:style style:name="day" style:family="table-cell" style:data-style-name="N4"/>',
    '<style:style style:name="time" style:family="table-cell" style:data-style-name="N5"/>',
    '<style:style style:name="pct" style:family="table-cell" style:parent-style-name="Default" style:data-style-name="N10"><style:table-cell-properties style:rotation-angle="45"/><style:map style:condition="cell-content()&gt;1" style:apply-style-name="Heading" style:base-cell-address="Data.A1"/></style:style>',
    '<style:style style:name="T1" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>',
  ];
  const s = (text: string, style = '', extra = '') => `<table:table-cell${style && ` table:style-name="${style}"`}${extra} office:value-type="string"><text:p>${text}</text:p></table:table-cell>`;
  const n = (v: number, text: string, style = '', type = 'float', extra = '') => `<table:table-cell${style && ` table:style-name="${style}"`}${extra} office:value-type="${type}" office:value="${v}"><text:p>${text}</text:p></table:table-cell>`;
  const row = (inside: string, attributes = '') => `<table:table-row${attributes}>${inside}</table:table-row>`;
  const empty = '<table:table-cell/>';
  const odd = {
    rich: '<table:table-cell office:value-type="string"><text:p>plain <text:span text:style-name="T1">italic</text:span> <text:a xlink:href="https://example.invalid/">link</text:a></text:p></table:table-cell>',
    noted: '<table:table-cell office:value-type="string"><office:annotation draw:style-name="gr1"><dc:creator>Nobody</dc:creator><text:p>a remark</text:p></office:annotation><text:p>noted</text:p></table:table-cell>',
    checked: '<table:table-cell table:content-validation-name="val1" table:number-columns-repeated="3"/>',
    shape: '<table:table-cell><draw:rect draw:name="box" draw:style-name="gr1"><text:p/></draw:rect></table:table-cell>',
  };
  const columns = '<table:table-column-group><table:table-column table:style-name="co1" table:default-cell-style-name="Default"/><table:table-column table:style-name="co1" table:number-columns-repeated="2"/></table:table-column-group>'
    + '<table:table-column table:default-cell-style-name="money" table:number-columns-repeated="3"/><table:table-column table:visibility="collapse"/>';
  const rows = [
    `<table:table-header-rows>${row(s('Title', 'Heading') + s('Other head', 'Heading') + odd.rich + odd.noted, ' table:style-name="ro1"')}</table:table-header-rows>`,
    row(n(5, '$5.00', 'money', 'currency', ' office:currency="USD"') + n(12, '12') + n(0.5, '1/2', 'frac') + n(-7, '-$7.00', 'money') + odd.checked),
    row('<table:table-cell table:style-name="day" office:value-type="date" office:date-value="2026-02-01"><text:p>2026-02-01</text:p></table:table-cell><table:table-cell table:style-name="time" office:value-type="time" office:time-value="PT09H05M00S"><text:p>9:05</text:p></table:table-cell>'
      + '<table:table-cell office:value-type="boolean" office:boolean-value="true"><text:p>TRUE</text:p></table:table-cell><table:table-cell table:formula="of:=[.B2]*2" office:value-type="float" office:value="24"><text:p>24</text:p></table:table-cell>'),
    row(n(1.5, '150.0%', 'pct', 'percentage') + odd.shape),
    row(s('merged', '', ' table:number-columns-spanned="3" table:number-rows-spanned="1"') + '<table:covered-table-cell table:number-columns-repeated="2"/>'),
    `<table:table-row-group>${row(empty + '<table:table-cell table:style-name="pct" table:number-columns-repeated="300"/>')}</table:table-row-group>`,
    row(s('goes')),
    row(s('hidden'), ' table:visibility="collapse"'),
    row(s('key') + s('val')),
    row(s('c') + n(3, '3')),
    row(s('a') + n(1, '1')),
    row(s('b') + n(2, '2')),
    row(empty, ' table:number-rows-repeated="50"'),
    row(odd.checked),
  ];
  const local = '<table:named-expressions><table:named-range table:name="Local" table:base-cell-address="$Data.$A$1" table:cell-range-address="$Data.$A$10" table:range-usable-as="filter"/></table:named-expressions>';
  const names = '<table:named-expressions><table:named-expression table:name="Rate" table:base-cell-address="$Data.$A$1" table:expression="of:=0.13"/>'
    + '<table:named-range table:name="Area" table:base-cell-address="$Data.$A$1" table:cell-range-address="$Data.$A$2:$Data.$B$3" table:range-usable-as="print-range"/></table:named-expressions>';
  const head = '<table:calculation-settings table:case-sensitive="false"/>'
    + '<table:content-validations><table:content-validation table:name="val1" table:condition="of:cell-content-is-whole-number()"/></table:content-validations>';
  const content = `<office:document-content ${NS}><office:scripts/><office:font-face-decls><style:font-face style:name="Serif"/></office:font-face-decls><office:automatic-styles>${automatic.join('')}</office:automatic-styles><office:body><office:spreadsheet>${head}`
    + `<table:table table:name="Data" table:style-name="ta1"><office:forms form:automatic-focus="false" xmlns:form="m"/>${columns}${rows.join('')}${local}</table:table>`
    + `<table:table table:name="Other">${row(s('stays') + n(9, '9'))}</table:table>${names}</office:spreadsheet></office:body></office:document-content>`;
  return {
    bytes: zip({
      mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
      'META-INF/manifest.xml': '<manifest:manifest xmlns:manifest="m"/>',
      'styles.xml': `<office:document-styles ${NS}><office:styles>${common.join('')}</office:styles></office:document-styles>`,
      'settings.xml': '<office:document-settings xmlns:office="o"/>',
      'meta.xml': '<office:document-meta xmlns:office="o"/>',
      'Pictures/p.png': 'not really a picture',
      'content.xml': content,
    }),
    kept: [...automatic, head, '<office:forms form:automatic-focus="false" xmlns:form="m"/>', odd.rich, '<dc:creator>Nobody</dc:creator>', '<draw:rect draw:name="box"', 'table:content-validation-name="val1"', 'table:currency="USD"'.replace('table:', 'office:'),
      '<table:named-expression table:name="Rate"', 'table:range-usable-as="print-range"', 'table:range-usable-as="filter"', '<table:table-row-group>', '<table:table-header-rows>', '<table:table-column-group>', 'table:visibility="collapse"'],
    addressed: [names, local, columns],
  };
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string, string?][]) => `<Relationships xmlns="p">${list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;

function xlsxFile(withTable = false) {
  const styleBits = [
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="[Red][&lt;0]-0.0;[&gt;=100]0&quot; big&quot;;0.0"/></numFmts>',
    '<font><u val="double"/><strike/><color theme="4"/><sz val="14"/><name val="Serif"/><family val="1"/></font>',
    '<fill><gradientFill degree="90"/></fill>',
    '<border diagonalDown="1"><left style="hair"><color theme="2"/></left><right/><top/><bottom/><diagonal style="thin"/></border>',
    '<cellStyleXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellStyles count="2"><cellStyle name="Normal" xfId="0" builtinId="0"/><cellStyle name="Fancy" xfId="1"/></cellStyles><dxfs count="1"><dxf><font><b/></font></dxf></dxfs>',
  ];
  const styles = `<styleSheet xmlns="${MAIN}">${styleBits[0]}<fonts count="2"><font><sz val="11"/></font>${styleBits[1]}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill>${styleBits[2]}</fills>`
    + `<borders count="2"><border/>${styleBits[3]}</borders>${styleBits[4]}<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="1" xfId="1"><alignment textRotation="45"/><protection locked="0"/></xf>`
    + `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="31" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>${styleBits[5]}</styleSheet>`;
  const fixed = [
    '<sheetPr codeName="One"><tabColor rgb="FF00FF00"/></sheetPr>',
    '<sheetFormatPr defaultRowHeight="15"/>',
    '<sheetProtection sheet="0" objects="1"/>',
    '<printOptions gridLines="1"/><pageMargins left="1" right="1" top="1" bottom="1" header="0" footer="0"/><pageSetup paperSize="9" orientation="landscape"/><headerFooter><oddHeader>&amp;CHead</oddHeader></headerFooter>',
    '<extLst><ext uri="{made-up}"><thing/></ext></extLst>',
    '<phoneticPr fontId="1"/>',
  ];

  const ranged = [
    '<conditionalFormatting sqref="A2:B3"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1</formula></cfRule></conditionalFormatting>',
    '<dataValidations count="1"><dataValidation type="whole" sqref="E2:F2"><formula1>1</formula1><formula2>9</formula2></dataValidation></dataValidations>',
    '<hyperlinks><hyperlink ref="C1" r:id="rId3"/></hyperlinks>',
  ];
  const t = (ref: string, text: string, s = '') => `<c r="${ref}"${s} t="inlineStr"><is><t>${text}</t></is></c>`;
  const v = (ref: string, value: number | string, s = '') => `<c r="${ref}"${s}><v>${value}</v></c>`;
  const rich = '<c r="C1" t="inlineStr"><is><r><rPr><b/></rPr><t>ri</t></r><r><t>ch</t></r><rPh sb="0" eb="1"><t>x</t></rPh></is></c>';
  // Column names that look like cells, which no edit may move.
  const tabled = '<c r="J2"><f>SUM(Sales[Q1])+Sales[[#Totals],[FY24]]</f><v>1</v></c>';
  const data = [
    `<row r="1" ht="24" customHeight="1">${t('A1', 'Title', ' s="1"')}<c r="B1" t="s"><v>0</v></c>${rich}${t('D1', 'noted')}</row>`,
    `<row r="2">${v('A2', 5, ' s="2"')}${v('B2', 12)}${v('C2', 0.5, ' s="4"')}${v('D2', -7, ' s="2"')}${tabled}</row>`,
    `<row r="3">${v('A3', 46054, ' s="3"')}<c r="B3" t="b"><v>1</v></c><c r="C3" t="e"><v>#N/A</v></c><c r="D3"><f>B2*2</f><v>24</v></c><c r="E3"><f t="array" ref="E3">B2+1</f><v>13</v></c></row>`,
    `<row r="4">${v('A4', 150, ' s="2"')}${v('F4', 46090, ' s="5"')}</row>`,
    `<row r="5">${t('A5', 'merged')}</row>`,
    '<row r="6" s="4" customFormat="1"/>',
    `<row r="7">${t('A7', 'goes')}</row>`,
    `<row r="8" hidden="1">${t('A8', 'hidden')}</row>`,
    `<row r="9">${t('A9', 'key')}${t('B9', 'val')}</row>`,
    `<row r="10">${t('A10', 'c')}${v('B10', 3)}</row>`,
    `<row r="11">${t('A11', 'a')}${v('B11', 1)}</row>`,
    `<row r="12">${t('A12', 'b')}${v('B12', 2)}</row>`,
  ];
  const sheet = `<worksheet xmlns="${MAIN}" xmlns:r="${R}">${fixed[0]}<dimension ref="A1:E12"/><sheetViews><sheetView workbookViewId="0" zoomScale="80"/></sheetViews>${fixed[1]}<cols><col min="1" max="3" width="12" customWidth="1" outlineLevel="1"/><col min="7" max="8" width="9" style="2"/></cols>`
    + `<sheetData>${data.join('')}</sheetData>${fixed[2]}<mergeCells count="1"><mergeCell ref="A5:C5"/></mergeCells>${fixed[5]}${ranged.join('')}${fixed[3]}<legacyDrawing r:id="rId2"/>${fixed[4]}</worksheet>`;
  const book = [
    '<fileVersion appName="xl"/>',
    '<workbookProtection lockStructure="0"/>',
    '<definedName name="Rate">0.13</definedName>',
    '<definedName name="Local" localSheetId="0" hidden="1">',
  ];
  const workbook = `<workbook xmlns="${MAIN}" xmlns:r="${R}">${book[0]}<workbookPr/>${book[1]}<bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2" state="hidden"/></sheets>`
    + `<definedNames>${book[2]}${book[3]}Data!$A$10</definedName></definedNames></workbook>`;
  const files = {
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml'], ['rId3', 'styles', 'styles.xml'], ['rId4', 'sharedStrings', 'sharedStrings.xml'], ['rId5', 'theme', 'theme/theme1.xml']]),
    'xl/styles.xml': styles,
    'xl/sharedStrings.xml': `<sst xmlns="${MAIN}" uniqueCount="1"><si><r><rPr><i/></rPr><t>shared </t></r><r><t>rich</t></r></si></sst>`,
    'xl/theme/theme1.xml': '<a:theme xmlns:a="a"><a:themeElements/></a:theme>',
    'xl/worksheets/sheet1.xml': sheet,
    'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', 'comments', '../comments1.xml'], ['rId2', 'vmlDrawing', '../drawings/vmlDrawing1.vml'], ['rId3', 'hyperlink', 'https://example.invalid/', 'External']]),
    'xl/comments1.xml': `<comments xmlns="${MAIN}"><authors><author>Nobody</author></authors><commentList><comment ref="D1" authorId="0"><text><t>a remark</t></text></comment></commentList></comments>`,
    'xl/drawings/vmlDrawing1.vml': '<xml xmlns:v="v" xmlns:x="x"><v:shape id="s1"><x:ClientData><x:Row>0</x:Row><x:Column>3</x:Column></x:ClientData></v:shape></xml>',
    'xl/worksheets/sheet2.xml': `<worksheet xmlns="${MAIN}"><sheetData><row r="1">${t('A1', 'stays')}${v('B1', 9)}</row></sheetData></worksheet>`,
    'docProps/app.xml': '<Properties/>',
    'customXml/item1.xml': '<made up="yes"/>',
  } as Record<string, string>;
  const column = '<tableColumn id="2" name="FY24" totalsRowFunction="sum" dataDxfId="0"/>';
  if (withTable) {
    files['xl/tables/table1.xml'] = `<table xmlns="${MAIN}" id="1" name="Sales" displayName="Sales" ref="A20:B22" totalsRowCount="1"><autoFilter ref="A20:B21"/><tableColumns count="2"><tableColumn id="1" name="Q1" totalsRowLabel="Total"/>${column}</tableColumns><tableStyleInfo name="TableStyleMedium2"/></table>`;
    files['xl/worksheets/_rels/sheet1.xml.rels'] = files['xl/worksheets/_rels/sheet1.xml.rels'].replace('</Relationships>', `<Relationship Id="rId9" Type="${R}/table" Target="../tables/table1.xml"/></Relationships>`);
    files['xl/worksheets/sheet1.xml'] = sheet.replace('</sheetData>', `<row r="20">${t('A20', 'Q1')}${t('B20', 'FY24')}</row><row r="21">${v('A21', 1)}${v('B21', 2)}</row><row r="22">${t('A22', 'Total')}<c r="B22"><f>SUBTOTAL(109,Sales[FY24])</f><v>2</v></c></row></sheetData>`).replace('<legacyDrawing r:id="rId2"/>', '<legacyDrawing r:id="rId2"/><tableParts count="1"><tablePart r:id="rId9"/></tableParts>');
  }
  return {
    bytes: zip(files),
    kept: [...styleBits.slice(1, 4), styleBits[5], '<cellStyle name="Fancy" xfId="1"/>', ...fixed, book[0], book[1], book[2], '<definedName name="Local" localSheetId="', '" hidden="1">', rich.slice(rich.indexOf('<is>')), 'codeName="One"', 'zoomScale="80"', 'outlineLevel="1"', '<protection locked="0"/>', 'textRotation="45"', '<f>SUM(Sales[Q1])+Sales[[#Totals],[FY24]]</f>',
      '<dataValidation type="whole"', '<cfRule type="cellIs"', '<hyperlink ', '<author>Nobody</author>', '<v:shape id="s1">', '<rPr><i/></rPr>', 'state="hidden"'],
    addressed: [...ranged, '<mergeCell ref="A5:C5"/>'].filter((x) => !x.startsWith('<mergeCells')),
  };
}

describe('every edit leaves the rest of an OpenDocument file as it was', () => {
  const file = odsFile();
  it.each(EDITS)('$name', (edit) => check(file.bytes, 'a.ods', edit, file.kept, edit.name === 'unmerge' || edit.name === 'column width' ? []
    // A name that points at cells which were cut away follows them.
    : file.addressed.filter((x) => edit.name !== 'cut and paste' || !x.includes('table:name="Local"')), edit.name === 'freeze' ? ['content.xml', 'settings.xml', 'META-INF/manifest.xml'] : ['content.xml']));
});

describe('a name pointing at cells that are cut and pasted', () => {
  it.each([['a.ods', odsFile, 'content.xml', 'table:name="Local" table:base-cell-address="$Data.$A$1" table:cell-range-address="$Data.$C$16" table:range-usable-as="filter"'], ['a.xlsx', xlsxFile, 'xl/workbook.xml', 'hidden="1">Data!$C$16</definedName>']] as const)('follows them in %s', (name, make, part, expected) => {
    const wb = open(make().bytes, name);
    const e = new Editor(wb);
    e.paste(e.copy(wb.sheets[0], { r1: 9, c1: 0, r2: 11, c2: 1 }, true), wb.sheets[0], { r: 15, c: 2 });
    expect(parts(save(wb))[part].replace(/'/g, '')).toContain(expected);
  });
});

describe('every edit leaves the rest of an xlsx file as it was', () => {
  const file = xlsxFile();
  const rewritten = ['[Content_Types].xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/comments1.xml', 'xl/drawings/vmlDrawing1.vml'];
  it.each(EDITS)('$name', (edit) => check(file.bytes, 'a.xlsx', edit, edit.name === 'delete a sheet' ? file.kept.filter((x) => x !== 'state="hidden"') : file.kept, edit.name === 'unmerge' || edit.name === 'merge' ? file.addressed.filter((x) => !x.startsWith('<mergeCell ')) : file.addressed, rewritten));
});

describe('every edit leaves the table of an xlsx file as it was', () => {
  const file = xlsxFile(true);
  const table = 'xl/tables/table1.xml';
  const rewritten = ['[Content_Types].xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/comments1.xml', 'xl/drawings/vmlDrawing1.vml'];
  const kept = file.kept.filter((x) => !x.startsWith('<f>SUM(Sales'));
  // Rows and columns cannot be moved through a table, and sheet edits are covered above.
  const edits = EDITS.filter((e) => !/rows?$|column$|sheet$/.test(e.name));
  it.each(edits)('$name', (edit) => check(file.bytes, 'a.xlsx', edit, file.kept, edit.name === 'unmerge' || edit.name === 'merge' ? file.addressed.filter((x) => !x.startsWith('<mergeCell ')) : file.addressed, rewritten));

  it('rename a table column', () => {
    const edit: Edit = { name: 'rename a table column', run: (e, s) => e.setInput(s, 19, 1, 'FY25'), touched: at(19, 1) };
    check(file.bytes, 'a.xlsx', edit, kept, file.addressed, [...rewritten, table]);
    const wb = open(file.bytes, 'a.xlsx');
    edit.run(new Editor(wb), wb.sheets[0]);
    const saved = parts(save(wb));
    expect(saved[table]).toBe(parts(file.bytes)[table].replace('name="FY24"', 'name="FY25"'));
    expect(saved['xl/worksheets/sheet1.xml']).toContain('SUM(Sales[Q1])+Sales[[#Totals],[FY25]]');
    expect(saved['xl/worksheets/sheet1.xml']).toContain('SUBTOTAL(109,Sales[FY25])');
  });
});
