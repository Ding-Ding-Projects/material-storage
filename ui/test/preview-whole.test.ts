// @vitest-environment jsdom
// Conversions lose no words: table cells far down, captions and other words outside rows. Symbols, check
// boxes, comments and deleted boxes come out as the document has them, and what the window does with the
// answer of a worker stays small.
import { describe, expect, it } from 'vitest';
import { useDoor } from '../src/files/client';
import { load } from '../src/files/preview/load';
import { bounded, MOST } from '../src/files/preview/limit';
import { textOf } from '../src/files/preview/sniff';
import { shows } from '../src/files/kinds';
import { docxToHtml, epubToHtml, odtToHtml, rtfToHtml, tidyToMarkdown, tidyToText } from '../src/tools/convert/office';
import { b, src, zip } from './preview-kit';

useDoor({ on: () => () => {}, call: async () => ({ value: undefined }) });
const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const odt = (body: string) => zip({ 'content.xml': `<office:document-content><office:body><office:text>${body}</office:text></office:body></office:document-content>` });
const docx = (body: string, more: Record<string, string> = {}) => zip({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`, ...more });
const epub = (body: string) => zip({ 'META-INF/container.xml': '<container><rootfiles><rootfile full-path="b.opf"/></rootfiles></container>', 'b.opf': '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>', 'a.xhtml': `<html><body>${body}</body></html>` });
const cell = (t: string, more = '') => `<table:table-cell${more}><text:p>${t}</text:p></table:table-cell>`;
const row = (cells: string, more = '') => `<table:table-row${more}>${cells}</table:table-row>`;
const count = (s: string, what: string) => s.split(what).length - 1;

describe('a very table-heavy OpenDocument text', () => {
  const rows = Array.from({ length: 6000 }, (_, y) => row(Array.from({ length: 10 }, (_, x) => cell(`r${y}c${x}`)).join(''))).join('');
  it('keeps every cell of every table', () => {
    const html = odtToHtml(odt(`<table:table>${rows}</table:table><text:p>BETWEEN</text:p><table:table>${row(cell('SECOND-TABLE-TOTAL'))}</table:table>`));
    const text = tidyToText(html);
    for (const word of ['r4999c9', 'r5999c9', 'BETWEEN', 'SECOND-TABLE-TOTAL']) expect(text).toContain(word);
    expect(html).not.toContain('<tr></tr>');
  }, 60_000);
  it('limits only the copies that repeats make, also of tables inside tables', () => {
    const many = ' table:number-columns-repeated="100"', rowsOf = ' table:number-rows-repeated="100"';
    let inside = '<text:p>deep</text:p>';
    for (let i = 0; i < 4; i++) inside = `<table:table>${row(`<table:table-cell${many}>${inside}</table:table-cell>`, rowsOf)}</table:table>`;
    const html = odtToHtml(odt(`${inside}<table:table>${row(cell('AFTER-ONE') + cell('AFTER-TWO', many))}</table:table>`));
    expect(html.length).toBeLessThan(20 << 20);
    expect(html).toContain('AFTER-ONE');
    expect(html).toContain('AFTER-TWO');
  }, 60_000);
  it('does not run out of room over a huge count of spaces', () => {
    expect(odtToHtml(odt('<text:p>a<text:s text:c="2000000000"/>b</text:p>')).length).toBeLessThan(20_000);
  });
});

describe('words of a table that are outside its rows', () => {
  const book = epub('<p>before</p><table><caption>Table 3: doses per day</caption><tbody><tr><td>adult</td><td>2</td></tr></tbody></table><p>after</p>');
  it('stay in plain text, before the rows', () => {
    expect(tidyToText(epubToHtml(book))).toBe('before\nTable 3: doses per day\nadult\t2\nafter\n');
  });
  it('stay in Markdown', () => {
    expect(tidyToMarkdown(epubToHtml(book))).toBe('before\n\nTable 3: doses per day\n\n| adult | 2 |\n| --- | --- |\n\nafter\n');
  });
  it('and so do words between cells and rows, and of lists outside their items', () => {
    const html = '<table><tr>LOOSE<td>a</td></tr>TAIL</table><ul>STRAY<li>one</li><ul><li>two</li></ul></ul>';
    for (const out of [tidyToText(html), tidyToMarkdown(html)]) for (const word of ['LOOSE', 'TAIL', 'STRAY', 'one', 'two', 'a']) expect(out).toContain(word);
  });
});

describe('symbols and check boxes', () => {
  const run = (inner: string, font = '') => `<w:r>${font ? `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr>` : ''}${inner}</w:r>`;
  it('shows the faces typed in Wingdings', () => {
    expect(docxToHtml(docx(`<w:p>${run('<w:t>JKL</w:t>', 'Wingdings')}</w:p>`))).toBe('<p>☺😐☹</p>\n');
  });
  it('shows the other arrows and bullets of Wingdings', () => {
    const sym = [0xeb, 0xec, 0xed, 0xee, 0xf5, 0xf6, 0xf7, 0xf8, 0x9e, 0xa2].map((c) => run(`<w:sym w:font="Wingdings" w:char="F0${c.toString(16)}"/>`)).join('');
    expect(docxToHtml(docx(`<w:p>${sym}</w:p>`))).not.toContain('[?]');
  });
  const box = (data: string) => `<w:p>${run(`<w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox>${data}</w:checkBox></w:ffData></w:fldChar>`)}${run('<w:instrText> FORMCHECKBOX </w:instrText>')}${run('<w:fldChar w:fldCharType="separate"/>')}${run('<w:fldChar w:fldCharType="end"/>')}${run('<w:t> agree</w:t>')}</w:p>`;
  it('shows the check boxes of a Word form, ticked or not', () => {
    expect(docxToHtml(docx(box('<w:default w:val="0"/><w:checked/>') + box('<w:default w:val="0"/>') + box('<w:default w:val="1"/>') + box('<w:default w:val="1"/><w:checked w:val="0"/>'))))
      .toBe('<p>☒ agree</p>\n<p>☐ agree</p>\n<p>☒ agree</p>\n<p>☐ agree</p>\n');
  });
  it('shows those of rich text', () => {
    const f = (res: number, def: number) => `{\\field{\\*\\fldinst {FORMCHECKBOX }{\\*\\formfield{\\fftype1\\ffres${res}\\ffhps20\\ffdefres${def}}}}{\\fldrslt }} agree\\par `;
    expect(rtfToHtml(`{\\rtf1 ${f(1, 0)}${f(25, 0)}${f(25, 1)}${f(0, 1)}}`)).toBe('<p>☒ agree</p>\n<p>☐ agree</p>\n<p>☒ agree</p>\n<p>☐ agree</p>\n');
  });
  it('shows shapes typed on a slide', async () => {
    const p = await open('a.pptx', zip({ 'ppt/presentation.xml': '<p:presentation><p:sldId r:id="r1"/></p:presentation>', 'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="r1" Target="s.xml"/></Relationships>',
      'ppt/s.xml': '<p:sld><a:p><a:r><a:rPr><a:sym typeface="Wingdings"/></a:rPr><a:t>\uf0fe</a:t></a:r><a:r><a:t> done</a:t></a:r></a:p></p:sld>' }));
    expect(p.deck.slides[0].lines).toEqual(['☑ done']);
  });
});

describe('what is deleted, and what is commented', () => {
  it('keeps a deleted box of rich text out, also when its words reset their looks', () => {
    const html = rtfToHtml('{\\rtf1 Intro{\\deleted {\\shp{\\*\\shpinst{\\shptxt \\pard\\plain GONE\\par}}}} kept\\par}');
    expect(html).not.toContain('GONE');
    expect(html).toContain('Intro kept');
  });
  it('says there are comments of OpenDocument wherever they are pinned', async () => {
    const note = '<office:annotation><text:p>private</text:p></office:annotation>';
    for (const body of [`${note}<text:p>words</text:p>`, `<table:table>${row(`<table:table-cell>${note}<text:p>words</text:p></table:table-cell>`)}</table:table>`]) {
      const p = await open('a.odt', odt(body));
      expect(p.html).not.toContain('private');
      expect(p.note).toContain('comments, which are not shown');
    }
  });
});

describe('a drawing counts only when something is in it', () => {
  it('says nothing of a folder or of the looks of a diagram', async () => {
    const p = await open('a.docx', docx('<w:p><w:r><w:t>hi</w:t></w:r></w:p>', { 'word/charts/': '', 'word/diagrams/colors1.xml': '<a/>' }));
    expect(p.note).toBeUndefined();
    expect((await open('a.docx', docx('<w:p/>', { 'word/charts/chart1.xml': '<c/>' }))).note).toContain('charts and diagrams');
    expect((await open('a.docx', docx('<w:p/>', { 'word/diagrams/data1.xml': '<d/>' }))).note).toContain('charts and diagrams');
  });
  it('says nothing of an empty frame on a slide', async () => {
    const deck = (frame: string) => zip({ 'ppt/presentation.xml': '<p:presentation><p:sldId r:id="r1"/></p:presentation>', 'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="r1" Target="s.xml"/></Relationships>', 'ppt/s.xml': `<p:sld>${frame}<a:p><a:t>x</a:t></a:p></p:sld>` });
    expect((await open('a.pptx', deck('<p:graphicFrame><a:graphic><a:graphicData/></a:graphic></p:graphicFrame>'))).deck.slides[0].unread).toBeFalsy();
    expect((await open('a.pptx', deck('<p:graphicFrame><a:graphic><a:graphicData><p:oleObj/></a:graphicData></a:graphic></p:graphicFrame>'))).deck.slides[0].unread).toBe(true);
  });
});

describe('Big5 text whose first Chinese words come late', () => {
  it('is still read as Big5', () => {
    const data = new Uint8Array([...b('plain line\n'.repeat(8000)), 0xa4, 0xa4, 0xa4, 0xe5, 0xa4, 0xa4, 0xa4, 0xe5]);
    expect(textOf(data)!.text.endsWith('中文中文')).toBe(true);
  });
});

describe('colours a worker hands to the window', () => {
  it('are dropped when lines would open them again and again', () => {
    const deep = `${'<span class="a">'.repeat(200)}${'x\n'.repeat(5000)}${'</span>'.repeat(200)}`;
    expect(bounded('highlight', deep)).toBe('');
    const many = 'x\n<span class="a">y</span>'.repeat(1000);
    expect(bounded('highlight', many)).toBe(many);
    expect(bounded('highlight', '<span class="a">y</span>'.repeat(MOST.elements + 1))).toBe('');
  });
});

describe('a text that holds more than the size told of it', () => {
  it('is not opened cut off', async () => {
    const s = src('a.txt', b('the first words, and then the rest'));
    await expect(load({ name: s.name, size: 9, read: s.read }, 'text')).rejects.toThrow(/damaged/);
  });
});
