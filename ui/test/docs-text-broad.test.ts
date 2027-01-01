// One document of each kind holding many kinds of content, and every kind of edit the engine offers made to each.
// After every edit the file is compared with what it was: no tag, control word, word or part may go missing, except
// the few that the edit itself takes away.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, mount, plainText, format, insert, remove, split, join, joinAll, insertAfter, drop, listMarks, paragraph, newTable, addRow, addColumn, removeRow, removeColumn, DocModel, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const hexPng = [...PNG].map((x) => x.toString(16).padStart(2, '0')).join('');

/* ---------- the three documents ---------- */

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A = 'http://schemas.openxmlformats.org/drawingml/2006';
const run = (t: string, rPr = '') => `<w:r>${rPr}<w:t>${t}</w:t></w:r>`;
const WP = (t: string, pPr = '') => `<w:p>${pPr}${run(t)}</w:p>`;
const TC = (t: string, tcPr = '<w:tcPr><w:tcW w:w="100" w:type="dxa"/><w:shd w:val="clear" w:fill="EEEEEE"/></w:tcPr>') => `<w:tc>${tcPr}${WP(t)}</w:tc>`;
const SDT = (x: string, id: number) => `<w:sdt><w:sdtPr><w:id w:val="${id}"/></w:sdtPr><w:sdtContent>${x}</w:sdtContent></w:sdt>`;
const DRAWING = `<w:drawing><wp:inline distT="7" xmlns:wp="${A}/wordprocessingDrawing" xmlns:a="${A}/main" xmlns:r="${R}"><wp:extent cx="95250" cy="95250"/><wp:docPr id="1" name="p" descr="dot" title="kept"/><a:graphic><a:graphicData><a:blip r:embed="rId5"/></a:graphicData></a:graphic></wp:inline></w:drawing>`;
const DOCX_FIRST = `<w:p w14:paraId="0A"><w:pPr><w:keepNext/><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs><w:spacing w:before="120"/><w:jc w:val="both"/><w:rPr><w:i/></w:rPr></w:pPr><w:bookmarkStart w:id="9" w:name="top"/><w:r w:rsidR="00AA"><w:rPr><w:kern w:val="3"/><w:lang w:val="en-CA"/></w:rPr><w:t>alpha</w:t><w:tab/><w:br w:type="textWrapping" w:clear="all"/><w:t>beta</w:t></w:r><w:hyperlink w:anchor="top" w:tooltip="tip" w:history="1">${run('linked')}</w:hyperlink><w:bookmarkEnd w:id="9"/><w:commentRangeStart w:id="2"/>${run('noted')}<w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r><w:r><w:footnoteReference w:id="4"/></w:r><w:fldSimple w:instr=" PAGE ">${run('3')}</w:fldSimple><w:ins w:id="5">${run('added')}</w:ins><w:del w:id="6"><w:r><w:delText>struck</w:delText></w:r></w:del>${SDT(run('inside'), 20)}<w:r>${DRAWING}</w:r></w:p>`;
const DOCX_TABLE = `<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="100"/><w:gridCol w:w="100"/></w:tblGrid><w:tr w14:paraId="1A"><w:trPr><w:cantSplit/></w:trPr>${TC('h1')}${TC('h2')}${TC('h3')}</w:tr><w:bookmarkStart w:id="30" w:name="rows"/>${SDT(`<w:tr>${TC('a1')}${SDT(TC('a2'), 22)}${TC('a3')}</w:tr>`, 21)}<w:bookmarkEnd w:id="30"/><w:customXml w:element="e"><w:tr>${TC('b1')}${TC('wide', '<w:tcPr><w:gridSpan w:val="2"/><w:vAlign w:val="center"/></w:tcPr>')}</w:tr></w:customXml><w:tr>${TC('c1')}${TC('c2')}${TC('c3')}</w:tr></w:tbl>`;
// Content the page draws in a way of its own: a tall merged cell, a text box in its two forms, and raised letters.
const DOCX_TALL = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="100"/></w:tblGrid><w:tr>${TC('tall', '<w:tcPr><w:vMerge w:val="restart"/></w:tcPr>')}${TC('t1')}</w:tr><w:tr>${TC('', '<w:tcPr><w:vMerge/></w:tcPr>')}${TC('t2')}</w:tr></w:tbl>`;
const BOX = '<w:txbxContent><w:p><w:r><w:t>Call us</w:t></w:r></w:p></w:txbxContent>';
const DOCX_BOX = `<w:p><w:r><mc:AlternateContent xmlns:mc="urn:mc"><mc:Choice Requires="wps"><w:drawing><wps:txbx xmlns:wps="urn:wps">${BOX}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox xmlns:v="urn:v">${BOX}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`;
const DOCX_POWER = `<w:p>${run('power ')}${run('2', '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>')}${run(' and ')}${run('2', '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>')}</w:p>`;
const DOCX_MARKS = `<w:p><w:r><w:t>call 91</w:t><w:noBreakHyphen/><w:t>45</w:t><w:cr/><w:ptab w:alignment="right"/><w:softHyphen/><w:t>end</w:t></w:r>${run('H')}${run('2', '<w:rPr><w:vertAlign w:val="subscript"/></w:rPr>')}</w:p>`;
const DOCX_CLAUSE = WP('clause', '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>');
const DOCX_REST = [
  DOCX_MARKS,
  DOCX_CLAUSE,
  WP('second', '<w:pPr><w:pStyle w:val="Quote"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>'),
  WP('third'),
  DOCX_TABLE,
  DOCX_TALL,
  DOCX_BOX,
  DOCX_POWER,
  SDT(WP('boxed'), 23),
  WP('section end', '<w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr>'),
  WP('last'),
];
const docx = () => writeZip({
  '[Content_Types].xml': enc('<Types><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}" xmlns:w14="urn:w14" xmlns:r="${R}"><w:body>${DOCX_FIRST}${DOCX_REST.join('')}<w:sectPr><w:pgMar w:top="1"/></w:sectPr></w:body></w:document>`),
  'word/_rels/document.xml.rels': enc(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="${R}/image" Target="media/a.png"/></Relationships>`),
  'word/media/a.png': PNG,
  'word/numbering.xml': enc(`<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="(%1)"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="taiwaneseCountingThousand"/><w:lvlText w:val="%1、"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`),
  'word/footnotes.xml': enc(`<w:footnotes xmlns:w="${W}"/>`),
  'custom/item.bin': enc('opaque'),
});

const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:draw="${n('drawing:1.0')}" xmlns:svg="${n('svg-compatible:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}" xmlns:xlink="http://www.w3.org/1999/xlink"`;
const cell = (t: string, more = '') => `<table:table-cell table:style-name="ce1"${more}><text:p>${t}</text:p></table:table-cell>`;
const ODT_FIRST = '<text:p text:style-name="P1" text:class-names="cn" xml:id="p1"><text:bookmark-start text:name="top"/><text:span text:style-name="Emphasis">alpha <text:span text:style-name="T1" text:class-names="sc">bold</text:span> tail</text:span><text:tab text:tab-ref="2"/><text:line-break/>beta <text:a xlink:type="simple" xlink:href="https://example.org/" office:name="N" office:target-frame-name="_blank" text:style-name="L" text:visited-style-name="V">linked</text:a><text:bookmark-end text:name="top"/><office:annotation><text:p>note</text:p></office:annotation><text:note text:id="f1"><text:note-body><text:p>foot</text:p></text:note-body></text:note><text:page-number>3</text:page-number><draw:frame draw:name="pic" draw:z-index="4" svg:width="0.265cm" svg:height="0.265cm"><draw:image xlink:href="Pictures/a.png"/><svg:desc>dot</svg:desc></draw:frame></text:p>';
const ODT_REST = [
  '<text:p>call 91\u201145 H<text:span text:style-name="Sub">2</text:span></text:p>',
  '<text:list text:style-name="Han"><text:list-item><text:p>clause</text:p></text:list-item></text:list>',
  '<text:list text:style-name="L1" xml:id="l1"><text:list-item text:start-value="4"><text:p text:style-name="P2">second</text:p></text:list-item></text:list>',
  '<text:p text:style-name="P2">third</text:p>',
  `<table:table table:name="T" table:style-name="ta"><table:table-column table:style-name="co" table:number-columns-repeated="3"/><table:table-header-rows><table:table-row table:style-name="ro">${cell('h1')}${cell('h2')}${cell('h3')}</table:table-row></table:table-header-rows><table:table-row>${cell('a1')}${cell('a2')}${cell('a3')}</table:table-row><table:table-row>${cell('b1')}${cell('wide', ' table:number-columns-spanned="2"')}<table:covered-table-cell><text:p>hidden</text:p></table:covered-table-cell></table:table-row><table:table-row>${cell('c1')}${cell('c2')}${cell('c3')}</table:table-row></table:table>`,
  `<table:table><table:table-column table:number-columns-repeated="2"/><table:table-row>${cell('tall', ' table:number-rows-spanned="2"')}${cell('t1')}</table:table-row><table:table-row><table:covered-table-cell/>${cell('t2')}</table:table-row></table:table>`,
  '<text:p>power <text:span text:style-name="Sup">2</text:span> and <text:span text:style-name="Sup">2</text:span></text:p>',
  '<text:section text:name="S"><text:p>boxed</text:p></text:section>',
  '<text:p text:style-name="M">section end</text:p>',
  '<text:p>last</text:p>',
];
const style = (name: string, family: string, inside: string, more = '') => `<style:style style:name="${name}" style:family="${family}"${more}>${inside}</style:style>`;
const odt = () => writeZip({
  mimetype: enc('application/vnd.oasis.opendocument.text'),
  'content.xml': enc(`<office:document-content ${NS}><office:automatic-styles>${style('P1', 'paragraph', '<style:paragraph-properties fo:text-align="justify" fo:margin-left="1cm"><style:tab-stops><style:tab-stop style:position="2cm"/></style:tab-stops></style:paragraph-properties>')}${style('P2', 'paragraph', '<style:paragraph-properties fo:margin-top="1cm"/>')}${style('T1', 'text', '<style:text-properties fo:font-weight="bold" fo:letter-spacing="1pt"/>')}${style('M', 'paragraph', '', ' style:master-page-name="Landscape"')}${style('Sup', 'text', '<style:text-properties style:text-position="super 58%"/>')}${style('Sub', 'text', '<style:text-properties style:text-position="sub 58%"/>')}<text:list-style style:name="Han"><text:list-level-style-number text:level="1" style:num-format="一, 二, 三, ..." style:num-suffix="、"/></text:list-style></office:automatic-styles><office:body><office:text>${ODT_FIRST}${ODT_REST.join('')}</office:text></office:body></office:document-content>`),
  'styles.xml': enc(`<office:document-styles ${NS}><office:styles>${style('Emphasis', 'text', '<style:text-properties fo:font-style="italic"/>')}</office:styles></office:document-styles>`),
  'META-INF/manifest.xml': enc('<manifest:manifest xmlns:manifest="urn:m"><manifest:file-entry manifest:full-path="/"/></manifest:manifest>'),
  'Pictures/a.png': PNG,
  'Basic/macro.xml': enc('<macro/>'),
});

const PN = '{\\*\\pn\\pnlvlbody\\pnf0\\pnstart1\\pnlcltr{\\pntxta.}}';
const RTF_HEAD = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Calibri;}}{\\colortbl;\\red255\\green0\\blue0;}{\\*\\generator Made;}{\\header head\\par}\r\n\\viewkind4\\uc1\r\n';
const RTF_FIRST = `\\pard\\sb120\\qj\\tqr\\tx720\\tx1440\\brdrt\\brdrs\\brdrw10\\brdrb\\brdrdb\\wrapdefault\\faauto\\kerning3\\lang4105 {\\*\\bkmkstart top}alpha\\tab\\lbr3\\line beta {\\field\\flddirty{\\*\\fldinst{HYPERLINK "https://example.org/"}}{\\fldrslt\\ul linked}}{\\*\\bkmkend top}{\\*\\atnid AB}{\\*\\annotation note}{\\footnote foot}{\\field{\\*\\fldinst{PAGE}}{\\fldrslt 3}}{\\pict\\pngblip\\picscalex100\\piccropl0\\picwgoal150\\pichgoal150 ${hexPng}}\\par\r\n`;
const RTF_REST = [
  '\\pard call 91\\_45 {\\b bold {\\i both} bold} H{\\sub 2}\\par\r\n',
  "\\pard{\\pntext\\f0 1.\\tab}{\\*\\pn\\pnlvlbody\\pnzodiac{\\pntxta\\uc1\\u12289?}}\\fi-360\\li720 clause\\par\r\n",
  `\\pard{\\pntext\\f0 a.\\tab}${PN}\\fi-360\\li1440 second\\par\r\n`,
  '{\\pntext\\f0 b.\\tab}third\\par\r\n',
  '\\trowd\\trgaph70\\clbrdrt\\brdrs\\cellx1000\\pard\\intbl h1\\cell\\row\r\n',
  '\\pard\\tx200 boxed\\par\r\n',
  '\\pard power \\super 2\\nosupersub  and \\super 2\\nosupersub\\par\r\n',
  '\\sect\\sectd\\lndscpsxn\\pard section end\\par\r\n',
  'last\\par\r\n',
];
const rtf = () => enc(`${RTF_HEAD}${RTF_FIRST}${RTF_REST.join('')}}`);

/* ---------- what is in a file ---------- */

const count = (list: string[]) => list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
/** What was there before and is not there now. */
const lost = (before: string[], after: string[]) => { const left = count(after); return before.filter((x) => { const c = left.get(x) ?? 0; left.set(x, c - 1); return c <= 0; }); };
// The order of a tag's attributes says nothing, so they are sorted.
const sorted = (tag: string) => tag.replace(/( [\w:.-]+="[^"]*")+/, (all) => all.match(/ [\w:.-]+="[^"]*"/g)!.sort().join(''));
const xmlItems = (xml: string) => [...(xml.match(/<[^>]+>/g) ?? []).map((t) => sorted(t.replace(' xml:space="preserve"', ''))), ...xml.replace(/<[^>]+>/g, ' ').split(/\s+/).join('').split('')];
const rtfItems = (s: string) => [...(s.match(/\\\*|\\[a-z]+-?\d*/g) ?? []), ...s.replace(/\\'[0-9a-f]{2}|\\[a-z]+-?\d* ?|[{}\\\r\n ]/g, '').split('')];
function inventory(kind: string, bytes: Uint8Array): { items: string[]; parts: Map<string, string> } {
  if (kind === 'rtf') return { items: rtfItems(String.fromCharCode(...bytes)), parts: new Map() };
  const main = kind === 'docx' ? 'word/document.xml' : 'content.xml';
  const parts = new Map(readZip(bytes).entries.map((e) => [e.name, new TextDecoder().decode(e.data)]));
  const items = xmlItems(parts.get(main)!);
  parts.delete(main);
  return { items, parts };
}

/* ---------- the edits ---------- */

const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const named = (m: DocModel, words: string) => paras(m).find((p) => plainText(p).startsWith(words))!;
const table = (m: DocModel) => m.blocks.find((x) => x.type === 'table') as Table;
const firstWords = (p: Paragraph) => p.inlines.find((i) => i.type === 'text') as { type: 'text'; text: string };
const picture = (m: DocModel) => named(m, 'alpha').inlines.find((i) => i.type === 'image') as { width: number; height: number };

/** An edit, and for each kind of file what it is allowed to take away. */
/** For each letter, whether rich text shows it raised. */
const raised = (rtf: string) => {
  const stack: boolean[] = [], out: string[] = [];
  let up = false;
  for (const m of rtf.slice(rtf.search(/power/i) - 60).matchAll(/\\(super|nosupersub|plain)(?![a-z])|\\[a-z]+-?\d* ?|[{}]|[^\\{}\r\n]/g)) {
    if (m[1]) up = m[1] === 'super';
    else if (m[0] === '{') stack.push(up);
    else if (m[0] === '}') up = stack.pop() ?? false;
    else if (m[0].length === 1) out.push(`${m[0]}${up ? '^' : ''}`);
  }
  const all = out.join('').toLowerCase();
  return all.slice(all.indexOf('power'), all.indexOf('power') + 16);
};
/** Edits made on the page itself, with the caret at the end of one paragraph. */
const onPage = (m: DocModel, words: string, ...types: string[]) => {
  const host = document.body.appendChild(document.createElement('div')), editor = mount(host, m);
  const box = host.querySelector(`[data-id="${named(m, words).id}"]`)!;
  getSelection()!.setBaseAndExtent(box, box.childNodes.length, box, box.childNodes.length);
  for (const t of types) host.querySelector('.doc-text')!.dispatchEvent(new InputEvent('beforeinput', { inputType: t ? 'insertText' : 'insertParagraph', data: t, bubbles: true, cancelable: true }));
  editor.destroy();
  host.remove();
};
interface Edit { does: (m: DocModel) => void; table?: boolean; docx?: RegExp; odt?: RegExp; rtf?: RegExp }
const LETTERS = /^[^<\\]$/;
const EDITS: Record<string, Edit> = {
  'typing in the first paragraph': { does: (m) => { firstWords(named(m, 'alpha')).text += '!'; } },
  'typing beside raised letters': { does: (m) => { firstWords(named(m, 'power')).text = 'Power '; }, docx: /^p$/, odt: /^p$/, rtf: /^p$/ },
  'typing beside a Word hyphen': { does: (m) => { firstWords(named(m, 'call')).text += '!'; } },
  'raised letters typed after': { does: (m) => { const p = named(m, 'power'); insert(m, p.id, plainText(p).length, { type: 'text', text: '3', script: 'super' }); } },
  'letters put on the line again': { does: (m) => { const p = named(m, 'power'); format(m, p.id, 0, plainText(p).length, { script: 'none' }); }, docx: /vertAlign w:val="superscript"/, odt: /style-name="Sup"/, rtf: /^\\(super|nosupersub)$/ },
  'typing in a list item': { does: (m) => { firstWords(named(m, 'third')).text += '!'; } },
  'typing in a table cell': { does: (m) => { firstWords(table(m).rows[1].cells[0].blocks[0] as Paragraph).text += '!'; }, table: true },
  'bold on some words': { does: (m) => format(m, named(m, 'alpha').id, 0, 3, { bold: true }) },
  'colour, size and font': { does: (m) => format(m, named(m, 'alpha').id, 1, 4, { color: '00FF00', size: 20, font: 'Courier' }) },
  'a picture put in': { does: (m) => insert(m, named(m, 'last').id, 0, { type: 'image', data: PNG, mime: 'image/png', width: 20, height: 20, alt: 'new' }) },
  'words taken out': { does: (m) => remove(m, named(m, 'alpha').id, 0, 3), docx: LETTERS, odt: LETTERS, rtf: LETTERS },
  'Enter': { does: (m) => { split(m, named(m, 'alpha').id, 3); } },
  'Backspace joining two paragraphs': { does: (m) => { join(m, named(m, 'third').id); }, docx: /^<\/?w:p[ >\/]|^<\/?w:pPr>|^<w:pStyle|numPr|ilvl|numId|^<w:r>$|^<\/w:r>$/, odt: /text:p\b|text:list|P2/, rtf: /^\\(par|pard|plain|fi-360|li1440|pn.*|\*|f0|tab)$|^[b.]$/ },
  'several paragraphs joined': { does: (m) => joinAll(m, new Set([named(m, 'section end').id, named(m, 'last').id]), null), docx: /^<\/?w:p>/, odt: /^<\/?text:p>/, rtf: /^\\(par|pard)$/ },
  'a paragraph put in': { does: (m) => insertAfter(m, named(m, 'third').id, paragraph(m, 'fresh')) },
  'a table put in': { does: (m) => insertAfter(m, named(m, 'third').id, newTable(m, 2, 2)) },
  'a block taken out': { does: (m) => { const p = named(m, 'last'); drop(m, m.blocks, m.blocks.indexOf(p)); }, docx: /^<\/?w:(p|r|t)>|^[last]$/, odt: /^<\/?text:p>|^[last]$/, rtf: /^\\par$|^[last]$/ },
  'a row added': { does: (m) => addRow(m, table(m), 1), table: true },
  'a column added': { does: (m) => addColumn(m, table(m), 0), table: true, docx: /gridCol|gridSpan/, odt: /number-columns-(repeated|spanned)/ },
  'the last row removed': { does: (m) => removeRow(table(m), 3), table: true, docx: /^<\/?w:(tr|tc|tcPr|p|r|t)>|tcW|w:shd|^[c123]$/, odt: /table:table-(row|cell)|^<\/?text:p>|^[c123]$/ },
  'the wrapped row removed': { does: (m) => removeRow(table(m), 1), table: true, docx: /^<\/?w:(tr|tc|tcPr|p|r|t|sdt|sdtPr|sdtContent)>|w:id w:val="2[12]"|tcW|w:shd|^[a123]$/, odt: /table:table-(row|cell)|^<\/?text:p>|^[a123]$/ },
  // The cell of the content control that goes takes its control with it. In OpenDocument the merged cell gets one column
  // narrower, so the covered cell of that column goes, with any words hidden in it.
  'the middle column removed': { does: (m) => removeColumn(table(m), 1), table: true, docx: /^<\/?w:(tc|tcPr|p|r|t|sdt|sdtPr|sdtContent)>|w:id w:val="22"|gridCol|gridSpan|tcW|w:shd|^[h2ac]$/, odt: /table:(covered-)?table-cell|^<\/?text:p>|number-columns-(repeated|spanned)|^[h2achiden]$/ },
  'a heading': { does: (m) => { named(m, 'third').heading = 2; }, docx: /^<\/?w:p>/, odt: /text:p\b|"P2"/ },
  'alignment': { does: (m) => { named(m, 'alpha').align = 'center'; }, docx: /^<w:jc/, odt: /style-name="P1"/, rtf: /^\\qj$/ },
  'a page break before': { does: (m) => { named(m, 'alpha').pageBreakBefore = true; }, odt: /style-name="P1"/ },
  'a list turned on': { does: (m) => { named(m, 'last').list = { kind: 'bullet', level: 0 }; } },
  'a list turned off': { does: (m) => { named(m, 'third').list = null; }, docx: /numPr|ilvl|numId|^<\/?w:pPr>/, odt: /text:list/, rtf: /^\\(fi-360|li1440|pn.*|\*|f0|tab)$|^[b.]$/ },
  'a link sent elsewhere': { does: (m) => { const p = named(m, 'alpha'); const at = plainText(p).indexOf('linked'); format(m, p.id, at, at + 6, { link: 'https://example.com/' }); }, docx: /w:anchor="top"/, odt: /xlink:href="https:\/\/example.org\/"/, rtf: /^[.org]$/ },
  'italic, underline, strike and highlight': { does: (m) => format(m, named(m, 'alpha').id, 0, 5, { italic: true, underline: true, strike: true, highlight: 'FFFF00' }) },
  'a link taken off': { does: (m) => { const p = named(m, 'alpha'); const at = plainText(p).indexOf('linked'); format(m, p.id, at, at + 6, { link: '' }); } },
  'a picture described anew': { does: (m) => { (picture(m) as unknown as { alt: string }).alt = 'a new description'; }, docx: /docPr/ },
  'a list level deeper': { does: (m) => { const p = named(m, 'third'); p.list = { ...p.list!, level: 1 }; delete p.list.indent; } },
  'a list of the other kind': { does: (m) => { const p = named(m, 'third'); p.list = { kind: 'bullet', level: 0 }; }, rtf: /^\\(f0|pn.*|\*)$|^[b.]$/ },
  'a line break and a tab put in': { does: (m) => { const p = named(m, 'last'); insert(m, p.id, 2, { type: 'break', page: false }); insert(m, p.id, 1, { type: 'tab' }); } },
  'a page break in the middle': { does: (m) => { split(m, named(m, 'alpha').id, 3).pageBreakBefore = true; } },
  'words typed on the page': { does: (m) => onPage(m, 'third', ' more') },
  'Enter on the page and words typed': { does: (m) => onPage(m, 'third', '', 'fresh') },
  'a picture made larger': { does: (m) => { picture(m).width = 40; picture(m).height = 40; }, docx: /extent/, odt: /draw:frame/, rtf: /^\\pic[wh]goal150$/ },
};

const DOCS = { docx: { make: docx, rest: DOCX_REST }, odt: { make: odt, rest: ODT_REST }, rtf: { make: rtf, rest: RTF_REST } };

for (const [kind, { make, rest }] of Object.entries(DOCS) as [keyof typeof DOCS, (typeof DOCS)['docx']][]) {
  describe(`a full ${kind} keeps everything an edit does not touch`, () => {
    it('saves the very same file with nothing changed', () => {
      // One made file: a package is stamped with the time it was made, so two makings of it may differ.
      const file = make();
      expect(Array.from(save(open(file, `a.${kind}`)))).toEqual(Array.from(file));
    });
    for (const [what, edit] of Object.entries(EDITS)) {
      // Rich text tables are kept as they are and have no rows or cells to edit.
      if (kind === 'rtf' && edit.table) continue;
      it(what, () => {
        const m = open(make(), `a.${kind}`);
        edit.does(m);
        const out = save(m), before = inventory(kind, make()), after = inventory(kind, out);
        const allowed = edit[kind];
        expect(lost(before.items, after.items).filter((x) => !allowed?.test(x))).toEqual([]);
        for (const [name, text] of before.parts) {
          // Lists of what is in the package may only grow.
          if (/Content_Types|\.rels$|manifest\.xml$|styles\.xml$|numbering\.xml$/.test(name)) expect(lost(xmlItems(text), xmlItems(after.parts.get(name)!))).toEqual([]);
          else expect(after.parts.get(name), name).toBe(text);
        }
        // It opens again, and both draw: the text box says its words once.
        for (const drawn of [m, open(out, `a.${kind}`)]) {
          const host = document.createElement('div'), editor = mount(host, drawn);
          if (kind === 'docx') expect(host.textContent!.split('Call us').length).toBe(2);
          editor.destroy();
        }
        if (kind === 'rtf' && !/raised letters typed|on the line again/.test(what)) expect(raised(String.fromCharCode(...out))).toBe(raised(String.fromCharCode(...make())));
        // Numbers stay of the file's own kind after the edit.
        const marks = listMarks(open(out, `a.${kind}`).blocks, m.kind);
        const clause = paras(open(out, `a.${kind}`)).find((p) => plainText(p) === 'clause')!;
        expect(marks.get(clause.id)).toBe(kind === 'rtf' ? '甲、 ' : '一、 ');
        // The blocks no edit of this one reaches are the very same text.
        if (what === 'typing in the first paragraph') {
          const text = kind === 'rtf' ? String.fromCharCode(...out) : new TextDecoder().decode(readZip(out).entries.find((e) => e.name === (kind === 'docx' ? 'word/document.xml' : 'content.xml'))!.data);
          for (const block of rest) expect(text).toContain(block.trim());
        }
      });
    }
  });
}
