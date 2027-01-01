// A second round of what an edit must not lose: the numbering of WordPad lists, paragraph settings of rich text,
// what stands beside a removed row or cell, link and break attributes, and limits that count the whole document.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, split, plainText, removeRow, removeColumn, drop, format, mount, DocModel, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const enc = (s: string) => new TextEncoder().encode(s);
const latin = (x: Uint8Array) => String.fromCharCode(...x);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const docx = (body: string) => writeZip({
  '[Content_Types].xml': enc('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}" xmlns:xlink="http://www.w3.org/1999/xlink"`;
const odt = (body: string, autos = '') => writeZip({
  mimetype: enc('application/vnd.oasis.opendocument.text'),
  'content.xml': enc(`<office:document-content ${NS}><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});
const part = (bytes: Uint8Array, name: string) => new TextDecoder().decode(readZip(bytes).entries.find((e) => e.name === name)!.data);
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const tables = (m: DocModel) => m.blocks.filter((x): x is Table => x.type === 'table');
const retype = (p: Paragraph, text: string) => { (p.inlines[0] as { text: string }).text = text; };

const PN = '{\\*\\pn\\pnlvlbody\\pnf0\\pnindent0\\pnstart1\\pnlcltr{\\pntxta.}}';
const LIST = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Calibri;}}\r\n\\viewkind4\\uc1 \r\n\\pard{\\pntext\\f0 a.\\tab}${PN}\r\n\\fi-360\\li1440 one\\par\r\n{\\pntext\\f0 b.\\tab}two\\par\r\n{\\pntext\\f0 c.\\tab}three\\par\r\n\\pard after\\par\r\n}`;
const list = () => open(enc(LIST), 'a.rtf');
const MARK = { as: 'lcltr', before: '', after: '.', start: 1 };

describe('a WordPad list, whose numbering is given on its first item only', () => {
  const same = (bytes: Uint8Array, words: string[]) => {
    const again = paras(open(bytes, 'a.rtf'));
    expect(again.map(plainText)).toEqual(words);
    for (const p of again.slice(0, -1)) expect(p.list).toMatchObject({ kind: 'number', level: 0, mark: MARK, indent: 1440 });
    expect(again[again.length - 1].list).toBeNull();
  };
  it('reads every item as one, until \\pard', () => same(enc(LIST), ['one', 'two', 'three', 'after']));
  for (const at of [0, 1, 2]) it(`keeps the numbering when item ${at + 1} is typed in`, () => {
    const m = list(), words = ['one', 'two', 'three', 'after'];
    retype(paras(m)[at], words[at] = 'CHANGED');
    const out = latin(save(m));
    same(enc(out), words);
    expect(out).not.toContain('\\pndec');
    expect(out).toContain(`{\\pntext\\f0 ${'abc'[at]}.\\tab}`);
    expect(out.slice(out.indexOf('{\\uc1'), out.indexOf('CHANGED'))).not.toMatch(/\\rtf1|\\ansi|\\deff0|\\viewkind/);
  });
  it('keeps the numbering of the items after a split and after the first item goes', () => {
    const m = list();
    split(m, paras(m)[1].id, 2);
    const out = latin(save(m));
    same(enc(out), ['one', 'tw', 'o', 'three', 'after']);
    expect(out).toContain('{\\pntext c.\\tab}');
    const gone = list();
    drop(gone, gone.blocks, 0);
    same(save(gone), ['two', 'three', 'after']);
  });
  it('shows the letters on the page', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const editor = mount(host, list());
    const items = [...host.querySelectorAll<HTMLElement>('[data-number]')];
    expect(items.map((x) => x.getAttribute('data-number'))).toEqual(['a. ', 'b. ', 'c. ']);
    expect(items[0].style.marginInlineStart).toBe('96px');
    editor.destroy();
    host.remove();
  });
});

describe('rich text paragraph settings that come more than once', () => {
  const P = '\\pard\\tqr\\tx720\\tqc\\tx1440\\brdrt\\brdrs\\brdrw10\\brdrb\\brdrdb\\brdrw30\\cbpat1\\wrapdefault\\faauto words\\par';
  it('all stay on the paragraph that is typed in', () => {
    const m = open(enc(`{\\rtf1\\ansi ${P}\r\n}`), 'a.rtf');
    retype(paras(m)[0], 'other');
    const out = latin(save(m));
    // Written on the paragraph itself, outside the group of the words.
    expect(out.slice(out.indexOf('{\\pard'), out.indexOf('{\\uc1'))).toContain('\\tqr\\tx720\\tqc\\tx1440\\brdrt\\brdrs\\brdrw10\\brdrb\\brdrdb\\brdrw30\\cbpat1\\wrapdefault\\faauto');
  });
  it('keeps what else a link field says', () => {
    const FIELD = '{\\field\\flddirty{\\*\\fldinst{\\ul HYPERLINK "https://example.org/"}}{\\fldrslt site}}';
    const m = open(enc(`{\\rtf1\\ansi \\pard ${FIELD} tail\\par\r\n}`), 'a.rtf');
    retype(paras(m)[0], 'SITE');
    expect(latin(save(m))).toContain('{\\field\\flddirty{\\*\\fldinst{\\ul HYPERLINK "https://example.org/"}}{\\fldrslt ');
  });
});

const WP = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const TC = (text: string) => `<w:tc>${WP(text)}</w:tc>`;
const TR = (x: string) => `<w:tr>${x}</w:tr>`;
const SDT = (x: string, id = 1) => `<w:sdt><w:sdtPr><w:id w:val="${id}"/></w:sdtPr><w:sdtContent>${x}</w:sdtContent></w:sdt>`;
const WTBL = (rows: string, cols = 2) => `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(cols)}</w:tblGrid>${rows}</w:tbl>`;
const BM = (id: number) => `<w:bookmarkStart w:id="${id}" w:name="B${id}"/>`, END = (id: number) => `<w:bookmarkEnd w:id="${id}"/>`;
const LOOSE = SDT('<w:r><w:t>LOOSE</w:t></w:r>', 7);
const main = (m: DocModel) => part(save(m), 'word/document.xml');

describe('what stood beside a removed row or cell stays', () => {
  const KEPT = ['LOOSE', BM(1), END(1), 'head', 'last'];
  it('around the only row inside a wrapper', () => {
    const m = open(docx(WTBL(TR(TC('head')) + LOOSE + BM(1) + SDT(TR(TC('gone')) + END(1), 2) + TR(TC('last')), 1)), 'a.docx');
    removeRow(tables(m)[0], 1);
    const xml = main(m);
    for (const x of KEPT) expect(xml).toContain(x);
    expect(xml).not.toContain('gone');
  });
  it('around the only row inside a wrapper at the end, and inside a wrapper that keeps other rows', () => {
    const m = open(docx(WTBL(TR(TC('head')) + SDT(TR(TC('last')) + LOOSE + BM(1) + SDT(TR(TC('gone')) + END(1), 3), 2), 1)), 'a.docx');
    removeRow(tables(m)[0], 2);
    const xml = main(m);
    for (const x of KEPT) expect(xml).toContain(x);
    expect(xml.indexOf(END(1))).toBeLessThan(xml.indexOf('</w:sdtContent></w:sdt></w:tbl>'));
  });
  it('before a wrapper that follows', () => {
    const m = open(docx(WTBL(TR(TC('head')) + LOOSE + SDT(TR(TC('gone')), 2) + SDT(TR(TC('last')), 3), 1)), 'a.docx');
    removeRow(tables(m)[0], 1);
    const xml = main(m);
    expect(xml.indexOf('LOOSE')).toBeLessThan(xml.indexOf('w:val="3"'));
  });
  it('around the only cell inside a wrapper', () => {
    const m = open(docx(WTBL(TR(TC('head') + LOOSE + BM(1) + SDT(TC('gone') + END(1), 2) + TC('last')), 3)), 'a.docx');
    removeColumn(tables(m)[0], 1);
    const xml = main(m);
    for (const x of KEPT) expect(xml).toContain(x);
    expect(xml).not.toContain('gone');
  });
  it('in a row that loses its last cell', () => {
    const GAP = (x: string) => `<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>${x}</w:tr>`;
    const m = open(docx(WTBL(TR(TC('head') + TC('x')) + BM(1) + GAP(TC('gone') + END(1)) + TR(TC('last') + TC('y')))), 'a.docx');
    removeColumn(tables(m)[0], 1);
    for (const x of [BM(1), END(1)]) expect(main(m)).toContain(x);
  });
  it('when the block removed was the only one in its cell', () => {
    const inner = WTBL(TR(TC('gone')), 1);
    const m = open(docx(WTBL(TR(`<w:tc>${BM(1)}${inner}${END(1)}</w:tc>`), 1)), 'a.docx');
    drop(m, tables(m)[0].rows[0].cells[0].blocks, 0);
    const xml = main(m);
    for (const x of [BM(1), END(1)]) expect(xml).toContain(x);
    expect(xml).toContain('<w:p></w:p></w:tc>');
  });
});

describe('links and breaks keep what else they say', () => {
  const A = (more: string) => `<text:a xlink:type="simple" xlink:href="https://example.org/" ${more}>`;
  const MORE = 'office:name="N" office:target-frame-name="_blank" xlink:show="new" text:style-name="L" text:visited-style-name="V"';
  const content = (m: DocModel) => part(save(m), 'content.xml');
  it('ODT link attributes, also of two links to one place', () => {
    const m = open(odt(`<text:p>see ${A(MORE)}here</text:a>${A('office:name="M"')}there</text:a> now</text:p>`), 'a.odt');
    retype(paras(m)[0], 'See ');
    expect(content(m)).toContain(`${A(MORE)}here</text:a>${A('office:name="M"')}there</text:a>`);
  });
  it('ODT link attributes when only the address changes', () => {
    const m = open(odt(`<text:p>${A(MORE)}here</text:a></text:p>`), 'a.odt');
    format(m, paras(m)[0].id, 0, 4, { link: 'https://example.com/' });
    expect(content(m)).toContain(A(MORE).replace('example.org', 'example.com'));
  });
  it('ODT outer spans, span attributes and tab attributes', () => {
    const m = open(odt('<text:p><text:span text:style-name="Emphasis">one <text:span text:style-name="T1" text:class-names="c">two</text:span> three</text:span><text:tab text:tab-ref="2"/>end</text:p>',
      '<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>'), 'a.odt');
    const p = paras(m)[0];
    (p.inlines.at(-1) as { text: string }).text = 'END';
    expect(content(m)).toContain('<text:span text:style-name="Emphasis">one <text:span text:style-name="T1" text:class-names="c">two</text:span> three</text:span><text:tab text:tab-ref="2"/>END');
  });
  it('DOCX break and run attributes', () => {
    const m = open(docx('<w:p><w:r w:rsidR="00A1"><w:t>a</w:t><w:br w:type="textWrapping" w:clear="all"/><w:t>b</w:t></w:r></w:p>'), 'a.docx');
    retype(paras(m)[0], 'A');
    const xml = main(m);
    expect(xml).toContain('<w:br w:type="textWrapping" w:clear="all"/>');
    expect(xml).toContain('<w:r w:rsidR="00A1">');
  });
  it('DOCX link attributes when only the address changes, and two links to one place', () => {
    const H = (tip: string, text: string) => `<w:hyperlink w:anchor="x" w:tooltip="${tip}" w:history="1"><w:r><w:t>${text}</w:t></w:r></w:hyperlink>`;
    const m = open(docx(`<w:p>${H('one', 'aa')}${H('two', 'bb')}<w:r><w:t>z</w:t></w:r></w:p>`), 'a.docx');
    (paras(m)[0].inlines.at(-1) as { text: string }).text = 'Z';
    for (const x of ['w:tooltip="one"', 'w:tooltip="two"']) expect(main(m)).toContain(x);
    format(m, paras(m)[0].id, 0, 2, { link: '#y' });
    expect(main(m)).toContain('<w:hyperlink w:anchor="y" w:tooltip="one" w:history="1">');
  });
});

describe('limits count the whole document', () => {
  const REP = (rows: number, cols: number, words = '') => `<table:table><table:table-row table:number-rows-repeated="${rows}"><table:table-cell table:number-columns-repeated="${cols}"><text:p>${words}</text:p></table:table-cell></table:table-row></table:table>`;
  const slots = (m: DocModel) => tables(m).reduce((s, t) => s + t.rows.length * t.rows[0].cells.length, 0);
  it('the cells of all ODT tables together', () => {
    const m = open(odt(REP(1000, 90).repeat(3)), 'a.odt');
    expect(slots(m)).toBeLessThanOrEqual(200_000);
    expect(tables(m).length).toBe(2);
    expect(m.blocks[2]).toMatchObject({ type: 'kept', label: 'Table' });
  });
  it('the repeated content of all ODT tables together', () => {
    const m = open(odt(REP(1, 500, 'x'.repeat(100)).repeat(40)), 'a.odt');
    const written = tables(m).reduce((s, t) => s + JSON.stringify(t.rows[0].cells.map(() => 'x'.repeat(100))).length, 0);
    expect(written).toBeLessThan(1_100_000);
    expect(tables(m).length).toBeLessThan(40);
  });
  it('the cells of all DOCX tables together', () => {
    const wide = WTBL(TR(`<w:tc><w:tcPr><w:gridSpan w:val="1000"/></w:tcPr>${WP('a')}</w:tc>`).repeat(60), 1);
    const m = open(docx(wide.repeat(5)), 'a.docx');
    expect(tables(m).length).toBe(3);
  });
});
