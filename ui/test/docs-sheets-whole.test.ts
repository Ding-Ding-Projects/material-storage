// One xlsx and one ods holding as many kinds of content as can be written by hand. Every kind of
// edit the engine offers is made to each, and everything the edit did not touch is looked for in the
// saved file: the same element, or, around a change, the same opening tag. Every file here is made up.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Editor, keyOf, open, save, type Sheet, type Workbook } from '../src/docs/sheets';
import { kids, parseXml, type XNode } from '../src/docs/sheets/xml';

const b = (s: string) => new TextEncoder().encode(s);
const text = (x: Uint8Array) => new TextDecoder().decode(x);
const zip = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, b(v)])));

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:x14="u"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string, string?][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;

const XLSX: Record<string, string> = {
  '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/x-made"/></Types>',
  '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
  'docProps/custom.xml': '<Properties><property name="Owner">made up</property></Properties>',
  'customXml/item1.xml': '<made><thing a="1">kept</thing></made>',
  'xl/media/image1.bin': 'not really a picture',
  'xl/workbook.xml': `<workbook ${NS}><fileVersion appName="xl"/><workbookPr defaultThemeVersion="1"/><bookViews><workbookView activeTab="0" xWindow="5"/></bookViews><sheets><sheet name="Main" sheetId="1" r:id="rId1"/><sheet name="Data" sheetId="2" r:id="rId2"/><sheet name="Hidden" state="hidden" sheetId="3" r:id="rId3"/></sheets><definedNames><definedName name="Rate" comment="the rate">Main!$B$2</definedName><definedName name="Far" hidden="1">Data!$A$1:$A$3</definedName></definedNames><calcPr calcId="1"/><extLst><ext uri="made"><x14:thing keep="1"/></ext></extLst></workbook>`,
  'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml'], ['rId3', 'worksheet', 'worksheets/sheet3.xml'], ['rId4', 'styles', 'styles.xml'], ['rId5', 'sharedStrings', 'sharedStrings.xml']]),
  'xl/styles.xml': `<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;HK$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="[&gt;=100]&quot;big &quot;0;0.0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/><scheme val="minor"/></font><font><b/><u val="double"/><sz val="14"/><color theme="4" tint="-0.25"/><name val="Serif"/><family val="1"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><gradientFill degree="90"><stop position="0"><color rgb="FF000000"/></stop></gradientFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border diagonalUp="1"><left style="hair"/><right/><top style="double"><color rgb="FFFF0000"/></top><bottom/><diagonal style="thin"/></border></borders><cellStyleXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="1" applyNumberFormat="1"><alignment horizontal="center" textRotation="45" indent="2"/><protection locked="0"/></xf><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1"/></cellXfs><cellStyles count="2"><cellStyle name="Normal" xfId="0" builtinId="0"/><cellStyle name="My Heading" xfId="1"/></cellStyles><dxfs count="1"><dxf><font><color rgb="FF9C0006"/></font></dxf></dxfs><tableStyles count="0" defaultTableStyle="x"/></styleSheet>`,
  'xl/sharedStrings.xml': `<sst ${NS} count="2" uniqueCount="2"><si><r><rPr><b/></rPr><t>Rich </t></r><r><t>text</t></r></si><si><t>漢字</t><rPh sb="0" eb="1"><t>kana</t></rPh><phoneticPr fontId="1"/></si></sst>`,
  'xl/worksheets/sheet1.xml': `<worksheet ${NS}><sheetPr codeName="One"><tabColor rgb="FF00FF00"/></sheetPr><dimension ref="A1:D6"/><sheetViews><sheetView workbookViewId="0" zoomScale="150"><selection activeCell="B2" sqref="B2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="20" style="1" customWidth="1" bestFit="1"/><col min="3" max="4" width="5" hidden="1" outlineLevel="1"/></cols><sheetData>`
    + '<row r="1" spans="1:4" ht="30" customHeight="1"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="b"><v>1</v></c><c r="D1" t="e"><v>#N/A</v></c></row>'
    + '<row r="2"><c r="A2" t="inlineStr"><is><r><rPr><i/></rPr><t>inline</t></r></is></c><c r="B2" s="2"><v>120</v></c><c r="C2" t="str"><f>CUBEVALUE("x","y")</f><v>cube</v></c><c r="D2" s="3"><v>45000</v></c></row>'
    + '<row r="3" outlineLevel="1"><c r="A3"><f t="shared" si="0" ref="A3:A4">B2*2</f><v>240</v></c><c r="B3"><f t="array" ref="B3">SUM(B2:B2*2)</f><v>240</v></c></row>'
    + '<row r="4" ht="12.8" customHeight="false"><c r="A4"><f t="shared" si="0"/><v>0</v></c><c r="B4" cm="1"><f>Rate+1</f><v>121</v></c></row>'
    + `</sheetData><sheetProtection sheet="0" objects="1"/><autoFilter ref="A1:D4"><filterColumn colId="0"><customFilters><customFilter operator="greaterThan" val="1"/></customFilters></filterColumn><filterColumn colId="1"><filters blank="1"><dateGroupItem year="2026" dateTimeGrouping="year"/></filters></filterColumn><filterColumn colId="2"><colorFilter dxfId="0"/></filterColumn><filterColumn colId="3" hiddenButton="1"><dynamicFilter type="aboveAverage"/></filterColumn><sortState ref="A2:D4"><sortCondition ref="B2:B4" descending="1"/></sortState></autoFilter><mergeCells count="1"><mergeCell ref="A5:B6"/></mergeCells><phoneticPr fontId="1"/><conditionalFormatting sqref="B2:B4"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>100</formula></cfRule></conditionalFormatting><dataValidations count="1"><dataValidation type="list" sqref="C4"><formula1>"a,b"</formula1></dataValidation></dataValidations><hyperlinks><hyperlink ref="A2" r:id="rId1" tooltip="tip"/></hyperlinks><printOptions gridLines="1"/><pageMargins left="1" right="1" top="1" bottom="1" header="0" footer="0"/><pageSetup paperSize="9" orientation="landscape"/><headerFooter><oddHeader>&amp;Ltop</oddHeader></headerFooter><rowBreaks count="1"><brk id="4"/></rowBreaks><legacyDrawing r:id="rId3"/><extLst><ext uri="spark"><x14:sparklines keep="yes"/></ext></extLst></worksheet>`,
  'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', 'hyperlink', 'https://example.invalid/', 'External'], ['rId2', 'comments', '../comments1.xml'], ['rId3', 'vmlDrawing', '../drawings/vml1.vml']]),
  'xl/comments1.xml': `<comments ${NS}><authors><author>made up</author></authors><commentList><comment ref="B2" authorId="0"><text><t>note</t></text></comment></commentList></comments>`,
  'xl/drawings/vml1.vml': '<xml xmlns:v="v" xmlns:x="x"><v:shape id="s1"><x:ClientData ObjectType="Note"><x:Anchor>2, 1, 1, 1, 4, 1, 4, 1</x:Anchor><x:Row>1</x:Row><x:Column>1</x:Column></x:ClientData></v:shape></xml>',
  'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData><row r="1"><c r="A1" s="2"><v>3</v></c><c r="B1" t="inlineStr"><is><t>b</t></is></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2" t="inlineStr"><is><t>a</t></is></c></row><row r="3"><c r="A3"><v>2</v></c><c r="B3"><f>Main!B2+A3</f><v>122</v></c></row></sheetData><pageSetup paperSize="1"/></worksheet>`,
  'xl/worksheets/sheet3.xml': `<worksheet ${NS}><sheetData><row r="1"><c r="A1"><f>Data!A1</f><v>3</v></c><c r="B1"><f>SUM(Main:Data!B2)</f><v>122</v></c></row></sheetData></worksheet>`,
};

const ONS = 'xmlns:office="o" xmlns:table="t" xmlns:text="x" xmlns:style="s" xmlns:fo="f" xmlns:of="of" xmlns:number="n" xmlns:draw="d" xmlns:xlink="l" xmlns:dc="dc" xmlns:calcext="c" xmlns:loext="lo"';
const cell = (attrs: string, inside = '') => `<table:table-cell${attrs}>${inside}</table:table-cell>`;
const float = (v: number, extra = '') => cell(`${extra} office:value-type="float" office:value="${v}"`, `<text:p>${v}</text:p>`);
const str = (s: string, extra = '') => cell(`${extra} office:value-type="string"`, `<text:p>${s}</text:p>`);

const ODS: Record<string, string> = {
  mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
  'META-INF/manifest.xml': '<manifest:manifest xmlns:manifest="m"><manifest:file-entry manifest:full-path="/"/></manifest:manifest>',
  'meta.xml': '<office:document-meta xmlns:office="o"><office:meta><generator>made up</generator></office:meta></office:document-meta>',
  'settings.xml': '<office:document-settings xmlns:office="o"><office:settings><item name="Zoom">150</item></office:settings></office:document-settings>',
  'Pictures/p.bin': 'not really a picture',
  'styles.xml': `<office:document-styles ${ONS}><office:styles><style:default-style style:family="table-cell"/><style:style style:name="Default" style:family="table-cell"/><style:style style:name="My_20_Heading" style:display-name="My Heading" style:family="table-cell"><style:text-properties fo:font-weight="bold"/></style:style><number:number-style style:name="N9"><number:number number:min-integer-digits="3"/></number:number-style></office:styles><office:master-styles><style:master-page style:name="Default"><style:header><text:p>top</text:p></style:header></style:master-page></office:master-styles></office:document-styles>`,
  'content.xml': `<office:document-content ${ONS} office:version="1.3"><office:scripts/><office:font-face-decls><style:font-face style:name="Serif"/></office:font-face-decls><office:automatic-styles>`
    + '<style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="3cm" fo:break-before="auto"/></style:style>'
    + '<style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="1cm"/></style:style>'
    + '<number:number-style style:name="N100P0" style:volatile="true"><number:text>big </number:text><number:number number:decimal-places="0" number:min-integer-digits="1"/></number:number-style>'
    + '<number:number-style style:name="N100"><number:number number:decimal-places="1" number:min-integer-digits="1"/><style:map style:condition="value()&gt;=100" style:apply-style-name="N100P0"/></number:number-style>'
    + '<number:date-style style:name="N36" number:language="en"><number:year number:style="long"/><number:text>-</number:text><number:month number:style="long"/></number:date-style>'
    + '<style:style style:name="ce1" style:family="table-cell" style:parent-style-name="My_20_Heading" style:data-style-name="N100"><style:table-cell-properties fo:border="0.06pt double #ff0000" style:rotation-angle="45" loext:hyphenation="true"/><style:paragraph-properties fo:margin-left="0.2cm"/><style:text-properties style:font-name="Serif" style:text-underline-style="double" fo:color="#123456"/><style:map style:condition="cell-content()&gt;1" style:apply-style-name="Default" style:base-cell-address="Main.A1"/></style:style>'
    + '<style:style style:name="ce2" style:family="table-cell" style:data-style-name="N36"/>'
    + '</office:automatic-styles><office:body><office:spreadsheet table:structure-protected="false">'
    + '<table:calculation-settings table:case-sensitive="false"/>'
    + '<table:content-validations><table:content-validation table:name="v1" table:condition="of:cell-content-is-in-list(&quot;a&quot;;&quot;b&quot;)"/></table:content-validations>'
    + '<table:table table:name="Main" table:style-name="ta1" table:print="false"><office:forms form:automatic-focus="false" xmlns:form="f"/><table:table-column-group><table:table-column table:style-name="co1" table:default-cell-style-name="Default"/></table:table-column-group><table:table-column table:visibility="collapse" table:number-columns-repeated="3"/>'
    + `<table:table-header-rows><table:table-row table:style-name="ro1">${cell(' table:style-name="ce1" office:value-type="string"', '<office:annotation><dc:creator>made up</dc:creator><text:p>note</text:p></office:annotation><text:p><text:span text:style-name="T1">Rich </text:span>text<text:s text:c="2"/><text:a xlink:href="https://example.invalid/">link</text:a></text:p>')}${cell(' office:value-type="boolean" office:boolean-value="true"', '<text:p>TRUE</text:p>')}${float(120, ' table:style-name="ce1"')}${cell(' office:value-type="date" office:date-value="2026-03-09" table:style-name="ce2"', '<text:p>2026-03</text:p>')}</table:table-row></table:table-header-rows>`
    + `<table:table-row-group table:display="true"><table:table-row>${cell(' office:value-type="currency" office:currency="HKD" office:value="5" table:content-validation-name="v1"', '<text:p>HK$5</text:p>')}${float(240, ' table:formula="of:=[.C1]*2"')}${cell(' table:formula="of:=ORG.OPENOFFICE.STYLE(&quot;x&quot;)" office:value-type="string"', '<text:p>kept</text:p>')}${cell(' table:formula="of:=SUM([.C1:.C1]*2)" table:number-matrix-columns-spanned="1" table:number-matrix-rows-spanned="1" office:value-type="float" office:value="240"', '<text:p>240</text:p>')}</table:table-row></table:table-row-group>`
    + `<table:table-row>${cell(' table:number-columns-spanned="2" office:value-type="string"', '<text:p>merged</text:p>')}<table:covered-table-cell/>${str('tail', ' table:protected="false"')}</table:table-row>`
    + '<table:table-row table:number-rows-repeated="40"><table:table-cell table:number-columns-repeated="16"/></table:table-row>'
    + '<table:shapes><draw:frame draw:name="chart" table:end-cell-address="Main.D4"><draw:object xlink:href="./Object 1"/></draw:frame></table:shapes>'
    + '<calcext:conditional-formats><calcext:conditional-format calcext:target-range-address="Main.B2:Main.B3"><calcext:condition calcext:value="&gt;100" calcext:base-cell-address="Main.B2" calcext:apply-style-name="Default"/></calcext:conditional-format></calcext:conditional-formats>'
    + '</table:table>'
    + `<table:table table:name="Data"><table:table-column table:number-columns-repeated="3"/><table:table-row>${float(3)}${str('b')}</table:table-row><table:table-row>${float(1)}${str('a', ' table:style-name="ce2"')}</table:table-row><table:table-row>${float(2)}${float(122, ' table:formula="of:=[$Main.C1]+[.A3]"')}</table:table-row><table:named-expressions><table:named-range table:name="Local" table:base-cell-address="$Data.$A$1" table:cell-range-address="$Data.$A$1:.$A$3" table:range-usable-as="print-range"/></table:named-expressions></table:table>`
    + `<table:table table:name="Hidden" table:style-name="ta2"><table:table-column/><table:table-row>${float(3, ' table:formula="of:=[$Data.A1]"')}</table:table-row></table:table>`
    + '<table:named-expressions><table:named-range table:name="Rate" table:base-cell-address="$Main.$A$1" table:cell-range-address="$Main.$C$1"/><table:named-expression table:name="Twice" table:expression="of:=[$Main.$C$1]*2" table:base-cell-address="$Main.$A$1"/></table:named-expressions>'
    + '<table:database-ranges><table:database-range table:name="db" table:target-range-address="Main.C5:Main.C6"/></table:database-ranges>'
    + '</office:spreadsheet></office:body></office:document-content>',
};

const COUNTS = /^(count|uniqueCount|table:number-(rows|columns)-repeated)$/;
// What a save may say differently: counts, the hint of a row's span, the used range, the order to
// recalculate on opening, and a shared formula, which is written out in full in each cell.
const OWN = (n: XNode, k: string) => !COUNTS.test(k) && k !== 'fullCalcOnLoad' && !(n.local === 'row' && k === 'spans') && !(n.local === 'dimension' && k === 'ref');
const name = (n: XNode) => n.local === 'f' && n.attrs.t === 'shared' ? 'f ' : `${n.name} ${Object.entries(n.attrs).filter(([k]) => OWN(n, k)).map(([k, v]) => `${k}=${v}`).sort().join(' ')}`;

/** What of the part `was` is not in `now`: whole elements, or opening tags around a change. */
function lost(was: string, now: string): string[] {
  const held = new Map<string, number>();
  const note = (n: XNode) => { held.set(name(n), (held.get(name(n)) ?? 0) + 1); kids(n).forEach(note); };
  kids(parseXml(now)).forEach(note);
  // A formula is counted as shared or not, since either may stand for the other.
  const plain = held.get('f ') ?? 0;
  held.set('f ', plain);
  const out: string[] = [];
  const look = (n: XNode) => {
    const slice = was.slice(n.start, n.end);
    if (now.includes(slice)) return;
    if (!held.get(name(n))) { out.push(slice); return; }
    const inside = kids(n);
    // The words of an element that has no elements inside have to be there too.
    if (!inside.length && n.close !== n.end && n.close > n.inner && !/^(v|c|f|row|dimension)$/.test(n.local)) out.push(slice);
    inside.forEach(look);
  };
  kids(parseXml(was)).forEach(look);
  return out;
}

type Edit = (e: Editor, sheet: (n: string) => Sheet, wb: Workbook) => void;
const range = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const fill = (e: Editor, s: Sheet) => e.setCells(s, [{ r: 20, c: 6, input: '2' }, { r: 21, c: 6, input: '1' }, { r: 20, c: 7, input: 'x' }, { r: 21, c: 7, formula: 'G21*3' }]);

/** Edits away from what the file holds, on "Main": nothing at all may be lost. */
const AWAY: [string, Edit][] = [
  ['typing values, text, a date and a formula', (e, s) => { fill(e, s('Main')); e.setInput(s('Main'), 22, 6, '2026-01-02'); e.setInput(s('Main'), 22, 7, 'words'); }],
  ['clearing', (e, s) => { fill(e, s('Main')); e.clear(s('Main'), range(20, 6, 21, 7)); }],
  ['copy and paste', (e, s) => { fill(e, s('Main')); e.paste(e.copy(s('Main'), range(20, 6, 21, 7)), s('Main'), { r: 24, c: 6 }); }],
  ['cut and paste', (e, s) => { fill(e, s('Main')); e.paste(e.copy(s('Main'), range(20, 6, 21, 7), true), s('Main'), { r: 24, c: 6 }); }],
  ['every style property', (e, s) => { fill(e, s('Main')); e.setStyle(s('Main'), range(20, 6, 21, 7), { bold: true, italic: true, underline: true, color: '#ff0000', fill: '#00ff00', align: 'right', wrap: true, numFmt: '0.000', border: { top: { style: 'thin' } } }); }],
  ['column width and row height', (e, s) => { e.setColumnWidth(s('Main'), 7, 150); e.setRowHeight(s('Main'), 20, 40); }],
  ['merging and unmerging', (e, s) => { e.merge(s('Main'), range(30, 6, 31, 7)); e.unmerge(s('Main'), range(30, 6)); e.merge(s('Main'), range(33, 6, 33, 7)); }],
  ['sorting', (e, s) => { fill(e, s('Main')); e.sort(s('Main'), range(20, 6, 21, 7), [{ col: 6 }]); }],
  ['undo and redo', (e, s) => { fill(e, s('Main')); e.undo(); e.redo(); e.undo(); }],
];

/** Edits that must change something: what they may take away is named. */
const CHANGING: [string, Edit, RegExp][] = [
  ['freezing panes', (e, s) => e.freeze(s('Main'), 1, 1), /^<(x:)?(selection|pane)\b|config/],
  ['filtering and clearing the filter', (e, s) => { fill(e, s('Data')); e.filter(s('Data'), range(0, 0, 2, 1), 0, ['3']); e.clearFilter(s('Data')); }, /(?!)/],
  ['adding a sheet', (e) => { const added = e.addSheet('Added'); e.setInput(added, 0, 0, '1'); }, /(?!)/],
  ['moving a sheet', (e, s) => e.moveSheet(s('Data'), 0), /(?!)/],
  // Only what says the old name is written anew.
  ['renaming a sheet', (e, s) => e.renameSheet(s('Data'), 'Facts'), /Data/],
  ['inserting rows and columns', (e, s) => { e.insertRows(s('Data'), 0, 2); e.insertColumns(s('Data'), 0); }, /Data|<c |<row |table:table-cell|table:table-column/],
  ['deleting rows and columns', (e, s) => { e.deleteRows(s('Data'), 1); e.deleteColumns(s('Data'), 1); }, /Data|<c |<row |table:table-cell|table:table-row|table:table-column|<text:p>|<is>|<t>/],
  ['sorting what the file holds', (e, s) => e.sort(s('Data'), range(0, 0, 1, 1), [{ col: 0 }]), /<c |<v>|<is>|<t>|table:table-cell|<text:p>/],
  ['deleting a sheet', (e, s) => e.deleteSheet(s('Hidden')), /Hidden|worksheet|sheet3|Data!A1|\$Data\.A1|<c |<v>/],
];

describe.each([['xlsx', XLSX], ['ods', ODS]] as const)('%s keeps everything an edit did not touch', (format, parts) => {
  const bytes = zip(parts);

  const saved = (edit: Edit) => {
    const wb = open(bytes, `made.${format}`);
    const editor = new Editor(wb);
    edit(editor, (n) => wb.sheets.find((s) => s.name === n)!, wb);
    wb.dirty = true;
    return unzipSync(save(wb));
  };
  const missing = (out: Record<string, Uint8Array>) => Object.entries(parts).flatMap(([path, was]) => {
    if (!out[path]) return [`no part ${path}`];
    const now = text(out[path]);
    if (now === was) return [];
    return /\.(xml|vml|rels)$/.test(path) ? lost(was, now).map((x) => `${path}: ${x}`) : [`changed ${path}`];
  });

  it('saving with nothing changed gives every part back', () => {
    expect(missing(saved(() => {}))).toEqual([]);
  });
  it.each(AWAY)('%s', (_, edit) => {
    expect(missing(saved(edit))).toEqual([]);
  });
  it.each(CHANGING)('%s', (_, edit, may) => {
    const out = saved(edit);
    expect(missing(out).filter((x) => !may.test(x.slice(x.indexOf(': ') + 2)))).toEqual([]);
    // What was written is read again as a workbook.
    const again = open(zipSync(out), `again.${format}`);
    expect(again.sheets.length).toBeGreaterThan(1);
  });
  it('restyling cells the file holds copies their style with only that changed', () => {
    const out = saved((e, s) => e.setStyle(s('Main'), range(0, 0), { italic: true }));
    const styles = text(out[format === 'xlsx' ? 'xl/styles.xml' : 'content.xml']);
    if (format === 'xlsx') {
      expect(styles).toContain('<u val="double"/>');
      expect(styles.match(/textRotation="45"/g)).toHaveLength(2);
      expect(styles.match(/<protection locked="0"\/>/g)).toHaveLength(2);
    } else {
      expect(styles.match(/style:rotation-angle="45"/g)).toHaveLength(2);
      expect(styles.match(/style:text-underline-style="double"/g)).toHaveLength(2);
      expect(styles.match(/style:condition="cell-content\(\)&gt;1"/g)).toHaveLength(2);
    }
  });
  it('a value typed into a named or mapped style keeps the style', () => {
    const wb = open(bytes, `made.${format}`);
    new Editor(wb).setInput(wb.sheets[0], 0, 0, '250');
    const held = wb.sheets[0].cells.get(keyOf(0, 0))!;
    const again = open(save(wb), `again.${format}`).sheets[0].cells.get(keyOf(0, 0))!;
    expect(again.v).toBe(250);
    expect(again.s).toBe(held.s);
  });
});
