// @vitest-environment jsdom
// Nothing a file says is dropped without a word: text boxes and other wrapped words are read, names in a
// local code page are read as written, a locked file is called locked, and what is cut says so.
import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { draw } from '../src/files/preview/draw';
import { load } from '../src/files/preview/load';
import { openZip } from '../src/files/preview/zip';
import { shows } from '../src/files/kinds';
import { docxToHtml, odtToHtml } from '../src/tools/convert/office';
import { settings } from '../src/settings';
import { b, PNG, src } from './preview-kit';

useDoor({ on: () => () => {}, call: async () => ({ value: undefined }) });
const packed = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? b(v) : v])), { level: 1 });
const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const drawn = (p: any) => { const at = document.createElement('div'); render(draw(p, { name: 'a', redraw() {}, onKey() {} }), at); return at.textContent!; };
const words = (html: string) => new DOMParser().parseFromString(html.replace(/<\/?(p|td|li|h\d)\b/g, ' $&'), 'text/html').body.textContent!.replace(/\s+/g, ' ').trim();

const docx = (body: string, more: Record<string, string | Uint8Array> = {}) => packed({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`, ...more });
const odt = (body: string, more: Record<string, string | Uint8Array> = {}) => packed({ 'content.xml': `<office:document-content><office:body><office:text>${body}</office:text></office:body></office:document-content>`, ...more });
const wp = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
// A text box the way Word writes it: once for new readers and once more for old ones.
const box = (inside: string) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>${inside}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${inside}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;

describe('words in text boxes', () => {
  it('are shown for a Word file, once', async () => {
    const p = await open('a.docx', docx(`<w:p>${box(wp('PRICE 500'))}</w:p>`));
    expect(words(p.html)).toBe('PRICE 500');
    expect(drawn(p)).not.toMatch(/no words/);
  });
  it('are shown beside the rest, in tables, lists and boxes inside boxes', () => {
    const inner = `<w:p>${box(wp('INNER'))}</w:p>`;
    const html = docxToHtml(docx(`<w:p><w:r><w:t>Intro</w:t></w:r>${box(wp('PRICE 500') + inner)}</w:p><w:tbl><w:tr><w:tc><w:p>${box(wp('CELL'))}</w:p></w:tc></w:tr></w:tbl><w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>item</w:t></w:r>${box(wp('ASIDE'))}</w:p>`));
    expect(words(html)).toBe('Intro PRICE 500 INNER CELL item ASIDE');
  });
  it('and in the other places Word wraps words in', () => {
    const r = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
    const html = docxToHtml(docx(
      `<w:p><w:moveTo>${r('moved ')}</w:moveTo><w:customXml>${r('custom ')}</w:customXml><w:dir>${r('dir ')}</w:dir><m:oMath><m:r><m:t>E=mc2</m:t></m:r></m:oMath></w:p>`
      + `<w:tbl><w:sdt><w:sdtContent><w:tr><w:sdt><w:sdtContent><w:tc>${wp('ROWCELL')}</w:tc></w:sdtContent></w:sdt></w:tr></w:sdtContent></w:sdt></w:tbl>`
      + `<w:customXml>${wp('block')}</w:customXml><mc:AlternateContent><mc:Fallback>${wp('fallback')}</mc:Fallback></mc:AlternateContent>`));
    expect(words(html)).toBe('moved custom dir E=mc2 ROWCELL block fallback');
  });
  it('and footnotes are shown at the end', () => {
    const html = docxToHtml(docx(wp('Body'), { 'word/footnotes.xml': `<w:footnotes><w:footnote w:type="separator">${wp('')}</w:footnote><w:footnote w:id="1">${wp('NOTE ONE')}</w:footnote></w:footnotes>` }));
    expect(words(html)).toBe('Body NOTE ONE');
  });
  it('are shown for OpenDocument, framed or in a shape', async () => {
    const p = await open('a.odt', odt('<text:p><draw:frame><draw:text-box><text:p>PRICE 500</text:p></draw:text-box></draw:frame></text:p>'));
    expect(words(p.html)).toBe('PRICE 500');
    const html = odtToHtml(odt('<text:p>Intro<draw:custom-shape><text:p>SHAPE</text:p></draw:custom-shape></text:p><draw:frame><draw:text-box><text:p>PAGE BOX</text:p></draw:text-box></draw:frame><draw:g><draw:rect><text:p>GROUPED</text:p></draw:rect></draw:g>'
      + '<text:list><text:list-header><text:p>HEADER</text:p></text:list-header><text:list-item><text:p>one</text:p></text:list-item></text:list><text:alphabetical-index><text:index-body><text:p>INDEXED</text:p></text:index-body></text:alphabetical-index><text:p>x<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>FOOT</text:p></text:note-body></text:note></text:p>'));
    expect(words(html)).toBe('Intro SHAPE PAGE BOX GROUPED HEADER one INDEXED x FOOT');
  });
  it('is what an empty page says truthfully', async () => {
    expect(drawn(await open('a.docx', docx('')))).toContain('There are no words here that can be shown.');
    settings.set({ language: 'yue' });
    expect(drawn(await open('a.docx', docx('')))).toContain('呢度冇可以顯示嘅字。');
    settings.set({ language: 'en' });
  });
});

/** A ZIP of empty files with these very bytes as names and no UTF-8 flag. */
function zipNamed(names: Uint8Array[], extra: Uint8Array[] = []): Uint8Array {
  const le = (n: number, w: number) => Array.from({ length: w }, (_, i) => (n >>> (8 * i)) & 255);
  const parts: number[] = [], list: number[] = [];
  names.forEach((n, i) => {
    const more = extra[i] ?? new Uint8Array(0), at = parts.length;
    parts.push(...le(0x04034b50, 4), ...le(20, 2), ...le(0, 20), ...le(n.length, 2), ...le(0, 2), ...n);
    list.push(...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 20), ...le(n.length, 2), ...le(more.length, 2), ...le(0, 10), ...le(at, 4), ...n, ...more);
  });
  return Uint8Array.from([...parts, ...list, ...le(0x06054b50, 4), ...le(0, 4), ...le(names.length, 2), ...le(names.length, 2), ...le(list.length, 4), ...le(parts.length, 4), ...le(0, 2)]);
}
const names = async (data: Uint8Array) => (await openZip(src('a.zip', data))).entries.map((e) => e.name);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('names in a ZIP without the UTF-8 mark', () => {
  it('are read as Big5', async () => {
    expect(await names(zipNamed([Uint8Array.from([0xa4, 0xa4, 0xa4, 0xe5, ...ascii('.txt')])]))).toEqual(['中文.txt']);
    // 香港 and 報告, with one name that has a low second byte.
    expect(await names(zipNamed([Uint8Array.from([0xad, 0xbb, 0xb4, 0xe4, 0x2f]), Uint8Array.from([0xb3, 0xf8, 0xa7, 0x69, ...ascii('.doc')])]))).toEqual(['香港/', '報告.doc']);
  });
  it('are read as GBK when that is what they are', async () => {
    // 报告文件, simplified.
    expect(await names(zipNamed([Uint8Array.from([0xb1, 0xa8, 0xb8, 0xe6, 0xce, 0xc4, 0xbc, 0xfe])]))).toEqual(['报告文件']);
  });
  it('leave western names as they were', async () => {
    const western = ['été.txt', 'café menu.txt', 'éléphant', 'Réne.doc', 'naïve', 'créée'];
    const read = await names(zipNamed(western.map((w) => Uint8Array.from([...w].map((c) => c.charCodeAt(0))))));
    expect(read).toEqual(western);
  });
  it('are taken from the Unicode name some programs add', async () => {
    const old = Uint8Array.from([0xa4, 0xa4]), real = b('中文.txt');
    const field = Uint8Array.from([0x75, 0x70, (real.length + 5) & 255, 0, 1, 0, 0, 0, 0, ...real]);
    expect(await names(zipNamed([old], [field]))).toEqual(['中文.txt']);
  });
});

/** The start of an OLE container with a list of what is in it. */
function ole(...inside: string[]): Uint8Array {
  const out = new Uint8Array(2048), v = new DataView(out.buffer);
  out.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  v.setUint16(30, 9, true); v.setUint32(48, 1, true);
  inside.forEach((name, i) => [...name].forEach((c, j) => v.setUint16(1024 + i * 128 + j * 2, c.charCodeAt(0), true)));
  return out;
}

describe('a file locked with a password', () => {
  const locked = ole('Root Entry', 'EncryptionInfo', 'EncryptedPackage');
  it.each(['a.docx', 'a.xlsx', 'a.pptx', 'a.odt', 'a.ods', 'a.odp'])('is said to be locked: %s', async (name) => {
    await expect(open(name, locked)).rejects.toThrow(/locked with a password/);
  });
  it('is not what an old Office file under a new name is', async () => {
    await expect(open('a.docx', ole('Root Entry', 'WordDocument'))).rejects.toThrow(/damaged/);
    await expect(open('a.docx', b('nonsense'))).rejects.toThrow(/damaged/);
  });
  it.each(['a.odt', 'a.ods', 'a.odp'])('is said to be locked when OpenDocument did it: %s', async (name) => {
    const data = packed({ 'content.xml': new Uint8Array([9, 8, 7]), 'META-INF/manifest.xml': '<manifest:manifest><manifest:file-entry manifest:full-path="content.xml"><manifest:encryption-data/></manifest:file-entry></manifest:manifest>' });
    await expect(open(name, data)).rejects.toThrow(/locked with a password/);
  });
});

describe('what lies past the rows shown', () => {
  const sheet = (cell: string) => packed({ 'xl/workbook.xml': '<workbook><sheets><sheet name="s" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="a.xml"/></Relationships>', 'xl/a.xml': `<worksheet><sheetData>${cell}</sheetData></worksheet>` });
  it.each([['row 300', '<row r="300"><c r="A300"><v>1</v></c></row>'], ['column 60', '<row r="1"><c r="BH1"><v>1</v></c></row>']])('is not called empty: %s', async (_n, cell) => {
    const p = await open('a.xlsx', sheet(cell)), said = drawn(p);
    expect(said).not.toContain('This sheet is empty');
    expect(said).toContain('Nothing is in the part that is shown.');
  });
  it('still calls an empty sheet empty', async () => {
    expect(drawn(await open('a.xlsx', sheet('')))).toContain('This sheet is empty.');
  });
});

describe('a long e-mail heading', () => {
  const mail = (to: string, more = '') => b(`From: a@example.com\r\nTo: ${to}\r\n${more}\r\nhello\r\n`);
  const many = (n: number) => [...Array.from({ length: n }, (_, i) => `person${i}@example.com`), 'LAST@example.com'].join(', ');
  const to = (p: any) => p.mail.head.find((h: any) => h[0] === 'To')[1];
  it('is shown whole when it fits', async () => {
    const p = await open('a.eml', mail(many(200)));
    expect(to(p)).toContain('LAST@example.com');
  });
  it('is marked and told when it does not', async () => {
    for (const n of [600, 2000]) {
      const p = await open('a.eml', mail(many(n)));
      expect(to(p).endsWith('…')).toBe(true);
      expect(p.note).toMatch(/too long/);
    }
  });
  it('says so for attachments and parts that are not listed, and keeps a second run of words', async () => {
    const part = (head: string, body: string) => `--x\r\n${head}\r\n\r\n${body}\r\n`;
    const many = b(`From: a@example.com\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n${Array.from({ length: 120 }, (_, i) => part(`Content-Type: application/pdf; name=f${i}.pdf`, 'x')).join('')}--x--\r\n`);
    expect((await open('a.eml', many)).note).toMatch(/too long|left out/);
    const two = b(`From: a@example.com\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n${part('Content-Type: text/plain', 'first')}${part('Content-Type: text/plain', 'second')}--x--\r\n`);
    expect((await open('a.eml', two)).mail.text).toMatch(/first\s+second/);
    const long = await open('a.eml', b(`From: a@example.com\r\nContent-Type: multipart/mixed; boundary=x\r\n\r\n${part(`Content-Type: application/pdf; name="${'n'.repeat(900)}.pdf"`, 'x')}--x--\r\n`));
    expect(long.mail.files[0].name).toMatch(/….*\.pdf$/);
  });
});

describe('pictures left out of a document', () => {
  it('are counted in rich text', async () => {
    const p = await open('a.rtf', b('{\\rtf1 hello {\\pict\\pngblip 89504e47}\\par}'));
    expect(p.note).toContain('Pictures not drawn: 1.');
  });
  it('once each for the forms Word writes, and not those of a header', async () => {
    const p = await open('a.rtf', b('{\\rtf1 {\\header {\\pict 00}} {\\*\\shppict{\\pict\\pngblip 89}}{\\nonshppict{\\pict\\wmetafile8 01}} {\\shp{\\*\\shpinst{\\sp{\\sn pib}{\\sv {\\pict\\pngblip 89}}}}{\\shprslt{\\pict\\wmetafile8 01}}}\\par}'));
    expect(p.note).toContain('Pictures not drawn: 2.');
  });
  it('and words in rich text boxes are shown once', async () => {
    const p = await open('a.rtf', b('{\\rtf1 Intro{\\shp{\\*\\shpinst{\\sp{\\sn a}{\\sv 1}}{\\shptxt PRICE 500\\par}}}{\\shprslt PRICE 500\\par}}\\par}'));
    expect(words(p.html)).toBe('Intro PRICE 500');
  });
  it('are counted in Word and OpenDocument when they are of a kind that cannot be drawn', async () => {
    const d = docx('<w:p><w:r><w:drawing><a:blip r:embed="p"/></w:drawing></w:r><w:r><w:drawing><a:blip r:embed="q"/></w:drawing></w:r></w:p>', {
      'word/_rels/document.xml.rels': '<Relationships><Relationship Id="p" Target="media/a.emf"/><Relationship Id="q" Target="media/a.png"/></Relationships>', 'word/media/a.emf': b('x'), 'word/media/a.png': PNG });
    const p = await open('a.docx', d);
    expect(p.note).toContain('Pictures not drawn: 1.');
    expect(p.html).toContain('data:image/png');
    const o = await open('a.odt', odt('<text:p>hi<draw:frame><draw:image xlink:href="Pictures/a.wmf"/></draw:frame></text:p>', { 'Pictures/a.wmf': b('x') }));
    expect(o.note).toContain('Pictures not drawn: 1.');
  });
});

describe('what floats over a sheet or sits in a slide equation', () => {
  const book = (after: string) => packed({ 'xl/workbook.xml': '<workbook><sheets><sheet name="s" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="a.xml"/></Relationships>', 'xl/a.xml': `<worksheet><sheetData/>${after}</worksheet>` });
  const calc = (inside: string) => packed({ 'content.xml': `<office:document-content><office:body><office:spreadsheet><table:table table:name="s">${inside}<table:table-row><table:table-cell/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>` });
  it.each([['a.xlsx', () => book('<drawing r:id="d1"/>')], ['a.ods', () => calc('<table:shapes><draw:frame><draw:text-box><text:p>PRICE</text:p></draw:text-box></draw:frame></table:shapes>')]] as const)('is told of in %s, which is not called empty', async (name, make) => {
    const p = await open(name, make());
    expect(p.note).toContain('Charts, pictures and text boxes on sheets are not shown.');
    expect(drawn(p)).toContain('Nothing is in the part that is shown.');
  });
  it('is not claimed where there is none', async () => {
    expect((await open('a.xlsx', book('<legacyDrawing r:id="d1"/>'))).note).toBeUndefined();
  });
  it('keeps the letters of an equation on a slide', async () => {
    const p = await open('a.pptx', packed({ 'ppt/presentation.xml': '<p:presentation><p:sldId r:id="r1"/></p:presentation>', 'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="r1" Target="s.xml"/></Relationships>', 'ppt/s.xml': '<p:sld><a:p><a:r><a:t>Area </a:t></a:r><a14:m><m:oMath><m:r><m:t>A=r2</m:t></m:r></m:oMath></a14:m></a:p></p:sld>' }));
    expect(p.deck.slides[0].lines).toEqual(['Area A=r2']);
  });
});
