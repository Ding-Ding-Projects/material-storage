// @vitest-environment jsdom
// What a document says stays in its place: nothing empty is reported as left out, comments and deleted words
// stay out of the text, guides over words keep their base, merged cells keep their columns, ticks and boxes
// are shown, and Chinese text in Big5 is read.
import { describe, expect, it } from 'vitest';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { draw } from '../src/files/preview/draw';
import { load } from '../src/files/preview/load';
import { textOf } from '../src/files/preview/sniff';
import { shows } from '../src/files/kinds';
import { docxToHtml, epubToHtml, odtToHtml, readXlsx, rtfToHtml, tidyToMarkdown, tidyToText } from '../src/tools/convert/office';
import { settings } from '../src/settings';
import { src, zip } from './preview-kit';

useDoor({ on: () => () => {}, call: async () => ({ value: undefined }) });
const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const drawn = (p: any) => { const at = document.createElement('div'); render(draw(p, { name: 'a', redraw() {}, onKey() {} }), at); return at.textContent!; };
const docx = (body: string, more: Record<string, string> = {}) => zip({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`, ...more });
const odt = (body: string) => zip({ 'content.xml': `<office:document-content><office:body><office:text>${body}</office:text></office:body></office:document-content>` });
const run = (inner: string, font = '') => `<w:r>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr>` : ''}${inner}</w:r>`;
const wt = (t: string) => run(`<w:t>${t}</w:t>`);
const wp = (inner: string) => `<w:p>${inner}</w:p>`;
const rels = (...list: [string, string, string][]) => `<Relationships>${list.map(([id, target, type]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join('')}</Relationships>`;

describe('a sheet with a drawing part', () => {
  const book = (data: string, anchors: string) => zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="S" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rels(['r1', 'worksheets/sheet1.xml', 'worksheet']),
    'xl/styles.xml': '<styleSheet/>',
    'xl/worksheets/sheet1.xml': `<worksheet>${data}<drawing r:id="rId1"/></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': rels(['rId1', '../drawings/drawing1.xml', 'drawing']),
    'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="x">${anchors}</xdr:wsDr>`,
  });
  const anchor = '<xdr:twoCellAnchor><xdr:from/><xdr:to/><xdr:pic/><xdr:clientData/></xdr:twoCellAnchor>';
  it('says nothing when the drawing is empty', async () => {
    const p = await open('a.xlsx', book('<sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>', ''));
    expect(p.note).toBeUndefined();
    const blank = await open('a.xlsx', book('<sheetData/>', ''));
    expect(drawn(blank)).toContain('This sheet is empty.');
  });
  it('still says so when something is in it', async () => {
    const p = await open('a.xlsx', book('<sheetData/>', anchor));
    expect(p.note).toContain('Charts, pictures and text boxes on sheets are not shown.');
    expect(drawn(p)).toContain('Nothing is in the part that is shown.');
  });
  it('says nothing of an empty frame or group on an OpenDocument sheet', async () => {
    const ods = (more: string) => zip({ 'content.xml': `<office:document-content><office:body><office:spreadsheet><table:table table:name="T"><table:shapes>${more}</table:shapes><table:table-row><table:table-cell><text:p>1</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` });
    expect((await open('a.ods', ods('<draw:frame/><draw:g></draw:g>'))).note).toBeUndefined();
    expect((await open('a.ods', ods('<draw:rect/>'))).note).toContain('not shown');
  });
});

const COMMENT = '<office:annotation><dc:creator>Boss</dc:creator><dc:date>2026-01-02T10:00:00</dc:date><text:p>do not send this</text:p></office:annotation>';
describe('comments of OpenDocument', () => {
  const body = `<text:p>Total is ${COMMENT}500<office:annotation-end/> dollars.</text:p>`;
  it('are left out of a text, and of what it is converted to', async () => {
    expect(odtToHtml(odt(body))).toBe('<p>Total is 500 dollars.</p>\n');
    const p = await open('a.odt', odt(body));
    expect(p.note).toContain('comments, which are not shown');
    settings.set({ language: 'yue' });
    expect((await open('a.odt', odt(body))).note).toContain('註解');
    settings.set({ language: 'en' });
    expect((await open('a.odt', odt('<text:p>x</text:p>'))).note).toBeUndefined();
  });
  it('are told of on sheets and slides too, and those of Impress stay out', async () => {
    const ods = zip({ 'content.xml': `<office:document-content><office:body><office:spreadsheet><table:table table:name="T"><table:table-row><table:table-cell>${COMMENT}<text:p>5</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` });
    expect((await open('a.ods', ods)).note).toContain('comments');
    const note = COMMENT.replace(/office:annotation/g, 'officeooo:annotation');
    const odp = await open('a.odp', zip({ 'content.xml': `<office:document-content><office:body><office:presentation><draw:page>${note}<draw:frame><draw:text-box><text:p>Said</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document-content>` }));
    expect(odp.deck.slides[0].lines).toEqual(['Said']);
    expect(odp.note).toContain('comments');
  });
});

describe('a guide over words (ruby)', () => {
  const word = docx(wp(`${wt('A')}${run(`<w:ruby><w:rubyPr/><w:rt>${wt('hoeng1')}</w:rt><w:rubyBase>${wt('香')}</w:rubyBase></w:ruby>`)}${wt('B')}`));
  const text = odt('<text:p>A<text:ruby><text:ruby-base>香</text:ruby-base><text:ruby-text>hoeng1</text:ruby-text></text:ruby>B</text:p>');
  const AS = '<p>A<ruby>香<rt>hoeng1</rt></ruby>B</p>\n';
  it('keeps the base words, with the guide marked as one', async () => {
    expect(docxToHtml(word)).toBe(AS);
    expect(odtToHtml(text)).toBe(AS);
    expect((await open('a.docx', word)).html).toContain('<ruby>香<rt>hoeng1</rt></ruby>');
  });
  it('puts the guide in brackets in plain words', () => {
    expect(tidyToText(AS)).toBe('A香(hoeng1)B\n');
    expect(tidyToMarkdown(AS)).toBe('A香(hoeng1)B\n');
    expect(tidyToText('<p><ruby>漢<rp>(</rp><rt>kan</rt><rp>)</rp></ruby></p>')).toBe('漢(kan)\n');
  });
  it('is kept in e-books, sheets and slides', async () => {
    const book = zip({
      'META-INF/container.xml': '<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>',
      'b.opf': '<package><manifest><item id="c" href="c.html"/></manifest><spine><itemref idref="c"/></spine></package>',
      'c.html': '<html><body><p><ruby>漢<rt>kan</rt></ruby></p></body></html>',
    });
    expect(epubToHtml(book)).toContain('<ruby>漢<rt>kan</rt></ruby>');
    const odp = await open('a.odp', zip({ 'content.xml': '<office:document-content><office:body><office:presentation><draw:page><draw:frame><draw:text-box><text:p><text:ruby><text:ruby-base>香</text:ruby-base><text:ruby-text>hoeng1</text:ruby-text></text:ruby></text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document-content>' }));
    expect(odp.deck.slides[0].lines).toEqual(['香(hoeng1)']);
  });
});

describe('merged cells', () => {
  const cell = (t: string, more = '') => `<table:table-cell${more}><text:p>${t}</text:p></table:table-cell>`;
  const table = (...rows: string[]) => odt(`<table:table>${rows.map((r) => `<table:table-row>${r}</table:table-row>`).join('')}</table:table>`);
  const file = table(`${cell('wide', ' table:number-columns-spanned="2"')}<table:covered-table-cell/>${cell('C')}`, `${cell('tall', ' table:number-rows-spanned="2"')}${cell('b')}${cell('c')}`, `<table:covered-table-cell/>${cell('e', ' table:number-columns-repeated="2"')}`);
  it('keep their width and height in an OpenDocument table, and repeated cells are all there', () => {
    expect(odtToHtml(file)).toBe('<table><tr><td colspan="2">wide</td><td>C</td></tr><tr><td rowspan="2">tall</td><td>b</td><td>c</td></tr><tr><td>e</td><td>e</td></tr></table>\n');
  });
  it('keep later values in their column in Markdown and plain text', () => {
    const html = odtToHtml(file);
    expect(tidyToMarkdown(html)).toBe('| wide |  | C |\n| --- | --- | --- |\n| tall | b | c |\n|  | e | e |\n');
    expect(tidyToText(html)).toBe('wide\t\tC\ntall\tb\tc\n\te\te\n');
  });
  it('are kept in e-books, and a Word row that starts late keeps its place', () => {
    const book = zip({
      'META-INF/container.xml': '<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>',
      'b.opf': '<package><manifest><item id="c" href="c.html"/></manifest><spine><itemref idref="c"/></spine></package>',
      'c.html': '<html><body><table><tr><td colspan="2" rowspan="3" onclick="x">w</td></tr></table></body></html>',
    });
    expect(epubToHtml(book)).toContain('<td colspan="2" rowspan="3">w</td>');
    const tc = (t: string) => `<w:tc>${wp(wt(t))}</w:tc>`;
    expect(docxToHtml(docx(`<w:tbl><w:tr><w:trPr><w:gridBefore w:val="2"/></w:trPr>${tc('c')}</w:tr></w:tbl>`))).toBe('<table><tr><td></td><td></td><td>c</td></tr></table>\n');
  });
});

describe('deleted words', () => {
  const inside = `<w:drawing><w:txbxContent>${wp(wt('OLD DELETED'))}</w:txbxContent></w:drawing>`;
  it('do not come back through a text box', () => {
    for (const tag of ['w:del', 'w:moveFrom']) expect(docxToHtml(docx(wp(`<${tag}>${run(inside)}</${tag}>${wt('kept')}`)))).toBe('<p>kept</p>\n');
  });
});

describe('symbols', () => {
  const sym = (font: string, char: string) => run(`<w:sym w:font="${font}" w:char="${char}"/>`);
  it('of Wingdings and Symbol for ticks, boxes, bullets and arrows are shown', () => {
    const chars = ['F0FE', 'F0A8', 'F0FC', 'F0FB', 'F0FD', 'F06E', 'F06F', 'F09F', 'F0D8', 'F0E0', 'F0DF'];
    expect(docxToHtml(docx(wp(chars.map((c) => sym('Wingdings', c)).join(''))))).toBe('<p>☑◻✔✗☒■□•➢→←</p>\n');
    expect(docxToHtml(docx(wp([['F0B7'], ['F0D6'], ['F0AE'], ['00AC'], ['F0DE'], ['F061']].map(([c]) => sym('Symbol', c)).join(''))))).toBe('<p>•√→←⇒α</p>\n');
    expect(docxToHtml(docx(wp(sym('Wingdings 2', 'F052') + sym('Wingdings 2', 'F0A3') + sym('Segoe UI Symbol', '2610'))))).toBe('<p>☑☐☐</p>\n');
  });
  it('typed as letters of such a font, or as a field, are shown too', () => {
    expect(docxToHtml(docx(wp(run('<w:t>\uf0fe</w:t>', 'Wingdings') + wt(' a') + run('<w:t>þ</w:t>', 'Wingdings'))))).toBe('<p>☑ a☑</p>\n');
    expect(docxToHtml(docx(wp(run('<w:fldChar w:fldCharType="begin"/>') + run('<w:instrText> SYMBOL 254 \\f "Wingdings" \\s 12 </w:instrText>') + run('<w:fldChar w:fldCharType="end"/>'))))).toBe('<p>☑</p>\n');
  });
  it('that are not known show a mark, which the note explains', async () => {
    const file = docx(wp(sym('Wingdings', 'F021') + sym('Webdings', 'F041') + wt(' Yes')));
    const p = await open('a.docx', file);
    expect(p.html).toContain('[?][?] Yes');
    expect(p.note).toContain('[?]');
    settings.set({ language: 'yue' });
    expect((await open('a.docx', file)).note).toMatch(/符號/);
    settings.set({ language: 'en' });
    expect((await open('a.docx', docx(wp(sym('Wingdings', 'F0FE'))))).note).toBeUndefined();
  });
  it('in rich text, as letters of a symbol font or as a field', () => {
    const head = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fnil Calibri;}{\\f1\\fnil\\fcharset2 Wingdings;}}';
    expect(rtfToHtml(`${head}\\f1\\'fe\\'a8\\f0  Yes\\par}`)).toBe('<p>☑◻ Yes</p>\n');
    expect(rtfToHtml(`${head}{\\field{\\*\\fldinst SYMBOL 252 \\\\f "Wingdings" \\\\s 11}{\\fldrslt\\f1\\fs22}} done\\par}`)).toBe('<p>✔ done</p>\n');
  });
});

describe('Big5 text', () => {
  // 中文 (A4 A4 A4 E5), and 香港嘅嘢, which needs the Hong Kong additions to Big5.
  const PLAIN = [0xa4, 0xa4, 0xa4, 0xe5];
  it('is read, and still not offered for changing', async () => {
    const p = await open('a.txt', new Uint8Array(PLAIN));
    expect(p).toMatchObject({ text: '中文', editable: false });
    expect((await open('a.csv', new Uint8Array([...PLAIN, 0x2c, 0x31, 0x0d, 0x0a]))).text).toBe('中文,1\r\n');
  });
  it('with the Hong Kong letters is read', () => {
    const bytes = new Uint8Array([0xad, 0xbb, 0xb4, 0xe4, 0x9d, 0xde]);
    const meant = new TextDecoder('big5').decode(bytes);
    expect(textOf(bytes)!.text).toBe(meant);
  });
  it('leaves western text as it was', () => {
    for (const western of ['caf\xe9 au lait, na\xefve \xe0 c\xf4t\xe9', '\x93quoted\x94 \x96 dashed', 'D\xdcSSELDORF \xdcBER']) {
      const bytes = Uint8Array.from(western, (c) => c.charCodeAt(0));
      expect(textOf(bytes)!.text).toBe(new TextDecoder('windows-1252').decode(bytes));
    }
  });
  it('is recognised when only the first part of a large file is looked at', () => {
    const many = new Uint8Array(200_001);
    for (let i = 0; i < many.length - 1; i += 4) many.set(PLAIN, i);
    many[many.length - 1] = 0xa4;
    expect(textOf(many, true)!.text.startsWith('中文中文')).toBe(true);
  });
});

describe('the same kinds of fault elsewhere', () => {
  it('leaves words deleted in rich text out', () => {
    expect(rtfToHtml('{\\rtf1 kept {\\deleted gone }\\deleted also\\deleted0  here\\par}')).toBe('<p>kept  here</p>\n');
  });
  it('shows a symbol written as a simple field', () => {
    expect(docxToHtml(docx(wp('<w:fldSimple w:instr=" SYMBOL 252 \\f &quot;Wingdings&quot; "/>')))).toBe('<p>✔</p>\n');
  });
  it('does not add the reading guide of a cell to its words when converting', () => {
    const book = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="S" r:id="r1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': rels(['r1', 'a.xml', 'worksheet']),
      'xl/sharedStrings.xml': '<sst><si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si></sst>',
      'xl/a.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
    });
    expect(readXlsx(book)[0].rows).toEqual([['東京']]);
  });
});

describe('a very long run in a symbol font', () => {
  it('in rich text is read', () => {
    const html = rtfToHtml(`{\\rtf1{\\fonttbl{\\f1\\fcharset2 Wingdings;}}\\f1 ${"\\'fe".repeat(200_000)}\\par}`);
    expect(html.length).toBeGreaterThan(200_000);
  });
});
