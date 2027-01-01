// Made-up hostile files. Each one is small, and each made some step take time that grew with the square of its size
// or worse. The limit is generous: a linear step needs a small part of it.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, format, split, addRow, addColumn, removeRow, mount, DocError, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const b = (s: string) => new TextEncoder().encode(s);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const docx = (body: string, more: Record<string, Uint8Array> = {}) => writeZip({
  '[Content_Types].xml': b('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': b(`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`),
  ...more,
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const odt = (body: string, autos = '', more: Record<string, Uint8Array> = {}) => writeZip({
  mimetype: b('application/vnd.oasis.opendocument.text'),
  'content.xml': b(`<office:document-content xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}" xmlns:draw="${n('drawing:1.0')}" xmlns:svg="s" xmlns:xlink="x"><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  ...more,
});
const rtf = (body: string) => b(`{\\rtf1\\ansi ${body}}`);
const WP = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const paras = (m: ReturnType<typeof open>) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const table = (m: ReturnType<typeof open>) => m.blocks.find((x) => x.type === 'table') as Table;
const quick = (work: () => void, ms = 2500) => { const at = performance.now(); work(); expect(performance.now() - at).toBeLessThan(ms); };
/** Opens, or is refused with a reason: both are fine, hanging and crashing are not. */
const opens = (bytes: Uint8Array, name: string) => { try { return open(bytes, name); } catch (e) { if (e instanceof DocError) return null; throw e; } };

describe('reading is linear', () => {
  it('field starts that are never closed', () => {
    const file = docx(`<w:p>${'<w:r><w:fldChar w:fldCharType="begin"/></w:r>'.repeat(6000)}</w:p>`);
    quick(() => open(file, 'a.docx'));
  });

  it('many document type words with no subset', () => {
    const file = docx(WP('a'), { 'word/x.xml': b(`<a><!--${'<!DOCTYPE'.repeat(40000)}--></a>`) });
    quick(() => open(file, 'a.docx'));
    expect(() => open(docx(WP('a'), { 'word/x.xml': b('<!DOCTYPE a [<!ELEMENT a ANY>]><a/>') }), 'a.docx')).toThrow(DocError);
  });

  it('a very long name for the main part', () => {
    const file = docx(WP('a'), { '_rels/.rels': b(`<Relationships><Relationship Id="r" Type="x/officeDocument" Target="${'a'.repeat(150_000)}/b.xml"/></Relationships>`) });
    quick(() => opens(file, 'a.docx'));
  });

  it('a picture place in a comment of an OpenDocument', () => {
    const file = odt(`<text:p>a<!--${'<draw:image '.repeat(20000)}--></text:p>`);
    quick(() => open(file, 'a.odt'));
  });

  it('huge cell and grid spans', () => {
    const big = '<w:tc><w:tcPr><w:gridSpan w:val="1000000000"/></w:tcPr><w:p/></w:tc>';
    for (const file of [docx(`<w:tbl><w:tr>${big}</w:tr></w:tbl>`), odt('<table:table><table:table-row>' + '<table:table-cell table:number-columns-spanned="1000"/><table:covered-table-cell table:number-columns-repeated="1000"/>'.repeat(3000) + '</table:table-row></table:table>')]) {
      quick(() => {
        const m = open(file, 'a.docx');
        for (const t of m.blocks.filter((x): x is Table => x.type === 'table')) { addRow(m, t, 0); addColumn(m, t, 0); save(m); }
      });
    }
  });

  it('many spaces asked for in one tag each', () => {
    const file = odt(`<text:p>${'<text:s text:c="1000"/>'.repeat(20000)}</text:p>`);
    quick(() => opens(file, 'a.odt'));
    expect(() => open(file, 'a.odt')).toThrow(DocError);
  });

  it('many pictures that point at one large file', () => {
    const png = new Uint8Array(3_000_000);
    png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1]);
    for (let i = 24; i < png.length; i++) png[i] = (i * 7919) % 251;
    const drawing = '<w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r>';
    const file = docx(`<w:p>${drawing.repeat(1500)}</w:p>`, { 'word/media/a.png': png, 'word/_rels/document.xml.rels': b('<Relationships><Relationship Id="rId1" Type="x/image" Target="media/a.png"/></Relationships>') });
    quick(() => open(file, 'a.docx'));
  });

  it('a very long link used by many words', () => {
    const file = docx(`<w:p><w:hyperlink r:id="rId1">${'<w:r><w:t>a</w:t></w:r>'.repeat(3000)}</w:hyperlink></w:p>`, { 'word/_rels/document.xml.rels': b(`<Relationships><Relationship Id="rId1" Type="x/hyperlink" Target="https://e.org/${'a'.repeat(300_000)}" TargetMode="External"/></Relationships>`) });
    quick(() => open(file, 'a.docx'));
  });

  it('rich text with very many different control words', () => {
    let words = '';
    for (let i = 0; i < 20000; i++) words += `\\z${[...String(i)].map((d) => 'abcdefghij'[+d]).join('')} `;
    const file = rtf(`${words}${'{x}'.repeat(5000)}\\par`);
    quick(() => opens(file, 'a.rtf'));
  });
});

describe('saving and changing are linear', () => {
  it('rich text with very many paragraphs', () => {
    const m = open(rtf('word\\par '.repeat(30000)), 'a.rtf');
    paras(m)[0].align = 'center';
    quick(() => save(m));
  });

  it('a heading given to very many rich text paragraphs', () => {
    const styles = Array.from({ length: 3000 }, (_, i) => `{\\s${i + 1} s;}`).join('');
    const m = open(rtf(`{\\stylesheet${styles}}${'w\\par '.repeat(20000)}`), 'a.rtf');
    for (const p of paras(m)) p.heading = 1;
    quick(() => save(m));
  });

  it('a new picture in a document with picture names in a comment', () => {
    const m = open(docx(`<w:p><!--${'<wp:docPr '.repeat(20000)}--><w:r><w:t>a</w:t></w:r></w:p>`), 'a.docx');
    paras(m)[0].inlines = [{ type: 'text', text: 'b' }];
    quick(() => save(m));
  });

  it('a resized picture whose XML holds unfinished tags', () => {
    const d = `<w:drawing><wp:extent cx="9525" cy="9525"/><!--${'<a:ext '.repeat(20000)}--><wp:docPr id="1" descr="a>b"/><a:blip r:embed="x"/></w:drawing>`;
    const m = open(docx(`<w:p><w:r>${d}</w:r></w:p>`), 'a.docx');
    const pic = paras(m)[0].inlines[0] as { width: number; alt: string };
    pic.width = 20; pic.alt = 'new';
    let out = '';
    quick(() => { out = new TextDecoder().decode(readZip(save(m)).entries.find((e) => e.name === 'word/document.xml')!.data); });
    expect(out).toContain('cx="190500"');
    expect(out).toContain('<wp:docPr id="1" descr="new"/>');
  });

  it('a resized ODT picture whose XML holds unfinished tags', () => {
    const frame = `<draw:frame svg:width="1cm" svg:height="1cm"><draw:image xlink:href="p.png"/><!--${'<svg:desc>'.repeat(20000)}--><svg:desc>a</svg:desc></draw:frame>`;
    const m = open(odt(`<text:p>${frame}</text:p>`), 'a.odt');
    (paras(m)[0].inlines[0] as { alt: string }).alt = 'new';
    quick(() => save(m));
  });

  it('a row added under many merged cells', () => {
    const cell = '<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>';
    const m = open(docx(`<w:tbl><w:tr>${cell.repeat(900)}</w:tr><w:tr>${cell.repeat(900)}</w:tr></w:tbl>`), 'a.docx');
    quick(() => { addRow(m, table(m), 0); save(m); });
  });

  it('a column added to very many short rows', () => {
    const wide = `<w:tr>${'<w:tc><w:p/></w:tc>'.repeat(9)}</w:tr>`;
    const m = open(docx(`<w:tbl>${wide}${'<w:tr><w:tc><w:p/></w:tc></w:tr>'.repeat(15000)}</w:tbl>`), 'a.docx');
    quick(() => addColumn(m, table(m), 5));
    quick(() => removeRow(table(m), 3));
  });

  it('a changed paragraph with very many links', () => {
    const links = Array.from({ length: 3000 }, (_, i) => `<text:a xlink:href="ftp://e.org/${i}">a</text:a> `).join('');
    const m = open(odt(`<text:p>${links}</text:p>`, '', { 'Pictures/x': new Uint8Array(1) }), 'a.odt');
    const big = `<!--${'xlink:href="ftp://e.org/'.repeat(150_000)}-->`;
    const k = open(odt(`${big}<text:p>${links}</text:p>`), 'a.odt');
    for (const x of [m, k]) { paras(x)[0].inlines.push({ type: 'text', text: 'z' }); quick(() => save(x)); }
  });

  it('many pieces from one run with large properties stay one run', () => {
    const rPr = `<w:rPr><w:lang w:val="${'x'.repeat(20000)}"/></w:rPr>`;
    const m = open(docx(`<w:p><w:r>${rPr}${'<w:t>a</w:t><w:sym w:char="1"/>'.repeat(1000)}</w:r></w:p>`), 'a.docx');
    paras(m)[0].inlines.push({ type: 'text', text: 'z' });
    let size = 0;
    quick(() => { size = readZip(save(m)).entries.find((e) => e.name === 'word/document.xml')!.data.length; });
    expect(size).toBeLessThan(300_000);
  });
});

describe('the page stays linear', () => {
  const host = () => document.body.appendChild(document.createElement('div'));
  const key = (page: Element, inputType: string) => page.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));

  it('select all over very many paragraphs, then bold and delete', () => {
    const m = open(docx(WP('a').repeat(3000)), 'a.docx');
    const box = host(), editor = mount(box, m), page = box.firstChild as HTMLElement;
    getSelection()!.selectAllChildren(page);
    quick(() => editor.toggle('bold'), 6000);
    getSelection()!.selectAllChildren(page);
    quick(() => key(page, 'deleteContentBackward'), 6000);
    editor.destroy(); box.remove();
  });

  it('Backspace over very many marks, and reading a paragraph back', () => {
    const marks = '<w:commentRangeStart w:id="1"/>'.repeat(5000);
    const m = open(docx(`<w:p><w:r><w:t>a</w:t></w:r>${marks}<w:r><w:t>b</w:t></w:r></w:p>`), 'a.docx');
    const box = host(), editor = mount(box, m), page = box.firstChild as HTMLElement;
    const last = page.querySelector('p')!.querySelector('span[data-i]:last-of-type')!.firstChild!;
    getSelection()!.setBaseAndExtent(last, 0, last, 0);
    quick(() => key(page, 'deleteContentBackward'));
    quick(() => page.querySelector('p')!.dispatchEvent(new Event('input', { bubbles: true })));
    editor.destroy(); box.remove();
  });
});
