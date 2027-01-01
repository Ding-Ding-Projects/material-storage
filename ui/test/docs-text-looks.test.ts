// Kept parts must read line by line on the page, and new words must look like the words beside them, not like a link.
import { describe, it, expect, afterEach } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { readZip } from '../src/docs/text/zip';
import { open, save, mount, DocModel, Paragraph } from '../src/docs/text';

const enc = (s: string) => new TextEncoder().encode(s);
const latin = (x: Uint8Array) => String.fromCharCode(...x);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const docx = (body: string) => writeZip({
  '[Content_Types].xml': enc('<Types/>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}" xmlns:xlink="http://www.w3.org/1999/xlink"`;
const odt = (body: string, autos = '') => writeZip({
  mimetype: enc('application/vnd.oasis.opendocument.text'),
  'content.xml': enc(`<office:document-content ${NS}><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});
const rtf = (body: string) => enc(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fnil Arial;}{\\f1\\fnil Kai;}}{\\colortbl;\\red0\\green0\\blue255;}${body}}`);
const part = (file: Uint8Array, name: string) => new TextDecoder().decode(readZip(file).entries.find((e) => e.name === name)!.data);

afterEach(() => { document.body.replaceChildren(); });
const page = (m: DocModel) => {
  const host = document.body.appendChild(document.createElement('div'));
  mount(host, m);
  return host;
};
/** What each kept block shows on the page. */
const kept = (m: DocModel) => Array.from(page(m).querySelectorAll<HTMLElement>('.doc-kept'), (e) => [e.textContent, e.style.whiteSpace]);

const send = (inputType: string, data = '') => document.querySelector('.doc-text')!.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
/** Puts the caret at the very end of the page's paragraph number `at`. */
const toEnd = (at = 0) => {
  const box = document.querySelectorAll('.doc-text p')[at];
  getSelection()!.setBaseAndExtent(box, box.childNodes.length, box, box.childNodes.length);
};
const typed = (file: Uint8Array, name: string, ...steps: string[]) => {
  const m = open(file, name);
  page(m);
  toEnd();
  for (const s of steps) if (s === '\n') send('insertParagraph'); else if (s === '\v') send('insertLineBreak'); else send('insertText', s);
  return { m, out: save(m) };
};
const pieces = (m: DocModel) => m.blocks.filter((b): b is Paragraph => b.type === 'paragraph').flatMap((p) => p.inlines).filter((i) => i.type === 'text') as any[];
const look = (m: DocModel, text: string) => {
  const { type, keep, ...rest } = pieces(m).find((i) => i.text.includes(text)) ?? {};
  return rest;
};

const WP = (t: string, pPr = '') => `<w:p>${pPr}<w:r><w:t>${t}</w:t></w:r></w:p>`;

describe('kept blocks read line by line', () => {
  it('a Word table of contents', () => {
    const line = (t: string, no: string) => `<w:p><w:r><w:t>${t}</w:t><w:tab/><w:t>${no}</w:t></w:r></w:p>`;
    const body = `<w:sdt><w:sdtPr/><w:sdtContent>${WP('Contents')}${line('Introduction', '1')}${line('Budget', '2')}<w:p/></w:sdtContent></w:sdt>`;
    expect(kept(open(docx(body), 'a.docx'))).toEqual([['Contents\nIntroduction\t1\nBudget\t2', 'pre-wrap']]);
  });

  it('a Word content control with a list and a table in it', () => {
    const item = WP('milk', '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>');
    const cell = (t: string) => `<w:tc>${WP(t)}</w:tc>`;
    const body = `<w:sdt><w:sdtContent>${item}<w:tbl><w:tr>${cell('a')}${cell('b')}</w:tr><w:tr>${cell('c')}${cell('d')}</w:tr></w:tbl>${WP('after')}</w:sdtContent></w:sdt>`;
    expect(kept(open(docx(body), 'a.docx'))[0][0]).toBe('• milk\na\tb\nc\td\nafter');
  });

  it('a list inside an ODT table cell', () => {
    const li = (t: string) => `<text:list-item><text:p>${t}</text:p></text:list-item>`;
    const body = `<table:table><table:table-column/><table:table-row><table:table-cell><text:list>${li('牛奶')}${li('雞蛋')}<text:list-item><text:p>麵包</text:p><text:list>${li('全麥')}</text:list></text:list-item></text:list></table:table-cell></table:table-row></table:table>`;
    expect(kept(open(odt(body), 'a.odt'))).toEqual([['• 牛奶\n• 雞蛋\n• 麵包\n• 全麥', 'pre-wrap']]);
  });

  it('a LibreOffice table of contents shows its title once', () => {
    const line = (t: string, no: string) => `<text:p>${t}<text:tab/>${no}</text:p>`;
    const body = `<text:table-of-content text:name="c">
  <text:table-of-content-source>
    <text:index-title-template>Table of Contents</text:index-title-template>
  </text:table-of-content-source>
  <text:index-body>
    <text:index-title text:name="h"><text:p>Table of Contents</text:p></text:index-title>
    ${line('Introduction', '1')}
    <text:p>Budget<text:s text:c="3"/>plan<text:line-break/>more<text:tab/>2</text:p>
  </text:index-body>
</text:table-of-content>`;
    expect(kept(open(odt(body), 'a.odt'))).toEqual([['Table of Contents\nIntroduction\t1\nBudget   plan\nmore\t2', 'pre-wrap']]);
  });
});

const HYPER = '<w:rPr><w:rStyle w:val="Hyperlink"/><w:b/><w:color w:val="0000FF"/><w:u w:val="single"/></w:rPr>';
const linked = (after = '') => docx(`<w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:hyperlink w:anchor="a"><w:r>${HYPER}<w:t>our site</w:t></w:r></w:hyperlink>${after}</w:p>`);

describe('words typed just past a link do not look like one', () => {
  it('in Word text, at the end of the paragraph', () => {
    const { out } = typed(linked(), 'a.docx', ' for more');
    const xml = part(out, 'word/document.xml');
    expect(xml).toContain('</w:hyperlink><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"> for more</w:t></w:r>');
  });

  it('in Word text, with ordinary words after it: they take the look of those', () => {
    const m = open(linked('<w:r><w:rPr><w:i/></w:rPr><w:t>, then</w:t></w:r>'), 'a.docx');
    page(m);
    const words = document.querySelector('.doc-text p')!.childNodes[1].firstChild!;
    getSelection()!.setBaseAndExtent(words, words.textContent!.length, words, words.textContent!.length);
    send('insertText', ' today');
    expect(part(save(m), 'word/document.xml')).toContain('</w:hyperlink><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve"> today, then</w:t></w:r>');
  });

  it('in rich text', () => {
    const file = rtf('\\pard See {\\field{\\*\\fldinst{HYPERLINK "https://example.org/"}}{\\fldrslt\\cs15\\ul\\cf1\\b our site}}\\par');
    const { m, out } = typed(file, 'a.rtf', ' more');
    expect(look(m, ' more')).toEqual({ text: ' more', bold: true });
    expect(look(open(out, 'a.rtf'), ' more')).toEqual({ text: ' more', bold: true });
    // The word that opens a field's result is not a setting of its letters.
    expect(latin(out).match(/\\fldrslt/g)).toHaveLength(1);
  });

  it('in OpenDocument text, inside a span around the link', () => {
    const autos = '<style:style style:name="O" style:family="text"><style:text-properties fo:font-size="16pt"/></style:style><style:style style:name="L" style:family="text"><style:text-properties style:text-underline-style="solid" fo:color="#0000ff" fo:font-weight="bold"/></style:style>';
    const body = '<text:p><text:span text:style-name="O">See <text:a xlink:href="https://example.org/"><text:span text:style-name="L">our site</text:span></text:a></text:span></text:p>';
    const { out } = typed(odt(body, autos), 'a.odt', ' more');
    expect(look(open(out, 'a.odt'), ' more')).toEqual({ text: ' more', bold: true, size: 16 });
  });
});

const KAI = '<w:rPr><w:rFonts w:ascii="Kai" w:eastAsia="Kai"/><w:sz w:val="32"/></w:rPr>';
const form = (last: string) => docx(`<w:p><w:r>${KAI}<w:t>姓名：</w:t></w:r>${last}</w:p>`);
const SET = { font: 'Kai', size: 16 };

describe('words typed where no words stand beside the caret keep the look of the line', () => {
  it.each([
    ['after a tab', `<w:r>${KAI}<w:tab/></w:r>`, []],
    ['after a line break', `<w:r>${KAI}<w:br/></w:r>`, []],
    ['after a picture or drawing', '<w:r><w:drawing/></w:r>', []],
    ['after a footnote mark', '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>', []],
    ['after a line break that was just typed', '', ['\v']],
    ['in the paragraph Enter made', '', ['\n']],
  ])('%s', (_, last, steps) => {
    const { out } = typed(form(last), 'a.docx', ...steps, '陳大文');
    const xml = part(out, 'word/document.xml');
    expect(xml).not.toContain('FootnoteReference"/><w:vertAlign w:val="superscript"/></w:rPr><w:t');
    expect(look(open(out, 'a.docx'), '陳大文')).toMatchObject(SET);
  });

  it('in the paragraph Enter made at the start', () => {
    const m = open(form(''), 'a.docx');
    page(m);
    const p = document.querySelector('.doc-text p')!;
    getSelection()!.setBaseAndExtent(p.firstChild!.firstChild!, 0, p.firstChild!.firstChild!, 0);
    send('insertParagraph');
    getSelection()!.setBaseAndExtent(document.querySelector('.doc-text p')!, 0, document.querySelector('.doc-text p')!, 0);
    send('insertText', '表格');
    expect(look(open(save(m), 'a.docx'), '表格')).toMatchObject(SET);
  });

  it.each([
    ['rich text', 'a.rtf', rtf('\\pard\\plain\\f1\\fs32 name\\par'), { font: 'Kai', size: 16 }],
    ['OpenDocument', 'a.odt', odt('<text:p><text:span text:style-name="K">name</text:span></text:p>', '<style:style style:name="K" style:family="text"><style:text-properties style:font-name="Kai" fo:font-size="16pt"/></style:style>'), SET],
  ])('in the paragraph Enter made, %s', (_, name, file, want) => {
    const { out } = typed(file, name, '\n', 'typed');
    expect(look(open(out, name), 'typed')).toMatchObject(want);
  });
});

describe('very long kept parts', () => {
  it('very many lines in one are read in good time', () => {
    const empty = '<w:p/>'.repeat(100_000), text = '<text:p/>'.repeat(100_000);
    for (const [name, file] of [
      ['a.docx', docx(`<w:sdt><w:sdtContent>${empty}${WP('last')}${empty}</w:sdtContent></w:sdt>`)],
      ['a.odt', odt(`<text:table-of-content><text:index-body>${text}<text:p>last</text:p>${text}</text:index-body></text:table-of-content>`)],
    ] as const) {
      const at = performance.now(), m = open(file, name);
      expect((m.blocks[0] as unknown as { text: string }).text.endsWith('last'), name).toBe(true);
      expect(performance.now() - at, name).toBeLessThan(5000);
    }
  });
});
