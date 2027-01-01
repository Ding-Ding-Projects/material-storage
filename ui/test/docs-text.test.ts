import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, format, split, join, remove, insert, insertAfter, newTable, paragraph, addRow, addColumn, removeRow, plainText, mount, DocModel, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const b = (s: string) => new TextEncoder().encode(s);
const str = (x: Uint8Array) => new TextDecoder().decode(x);
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P1 = '<w:p w14:paraId="00000001"><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>';
const P2 = '<w:p w14:paraId="00000002"><w:pPr><w:spacing w:after="7"/><w:jc w:val="both"/></w:pPr><w:commentRangeStart w:id="0"/><w:r w:rsidR="AA"><w:rPr><w:b/><w:lang w:val="en-GB"/><w14:glow w14:rad="1"/></w:rPr><w:t xml:space="preserve">Hello </w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:ins w:id="1" w:author="A"><w:r><w:t>added</w:t></w:r></w:ins><w:del w:id="2" w:author="A"><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>world</w:t></w:r></w:p>';
const P3 = '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>item &amp; one</w:t></w:r></w:p>';
const P4 = '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:hyperlink r:id="rId5" w:history="1"><w:r><w:t>site</w:t></w:r></w:hyperlink></w:p>';
const TBL = '<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="100" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
const SECT = '<w:sectPr><w:headerReference w:type="default" r:id="rId9"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>';
const doc = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:w14="x"><w:body>${body}</w:body></w:document>`;
const rel = (id: string, type: string, target: string, mode = '') => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"${mode}/>`;

function docx(body = P1 + P2 + P3 + P4 + TBL + SECT, more: Record<string, Uint8Array> = {}) {
  return writeZip({
    '[Content_Types].xml': b('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': b(`<Relationships>${rel('rId1', 'officeDocument', 'word/document.xml')}</Relationships>`),
    'word/document.xml': b(doc(body)),
    'word/_rels/document.xml.rels': b(`<Relationships>${rel('rId5', 'hyperlink', 'https://example.org/', ' TargetMode="External"')}${rel('rId2', 'styles', 'styles.xml')}${rel('rId3', 'numbering', 'numbering.xml')}${rel('rId9', 'header', 'header1.xml')}</Relationships>`),
    'word/styles.xml': b(`<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`),
    'word/numbering.xml': b(`<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`),
    'word/header1.xml': b('<w:hdr xmlns:w="x">head</w:hdr>'),
    'word/theme/theme1.xml': b('<a:theme xmlns:a="x"/>'),
    'word/vbaProject.bin': Uint8Array.from({ length: 300 }, (_, i) => i % 251),
    'custom/unknown.dat': b('who knows'),
    ...more,
  });
}
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const main = (bytes: Uint8Array) => str(readZip(bytes).entries.find((e) => e.name === 'word/document.xml')!.data);
/** Every part but those named comes out with the very same packed bytes. */
function samePackage(before: Uint8Array, after: Uint8Array, ...changed: string[]) {
  const now = new Map(readZip(after).entries.map((e) => [e.name, e]));
  for (const e of readZip(before).entries) if (!changed.includes(e.name)) expect(Array.from(now.get(e.name)!.packed), e.name).toEqual(Array.from(e.packed));
}

describe('Word documents', () => {
  it('reads what it can edit and names what it only keeps', () => {
    const m = open(docx(), 'a.docx');
    const [h, p, item, link] = paras(m);
    expect([h.heading, plainText(h)]).toEqual([1, 'Title']);
    expect(p.align).toBe('justify');
    expect(p.inlines.filter((i) => i.type === 'kept').map((i: any) => i.label)).toEqual(['Comment', 'Comment', 'Comment', 'Tracked insertion', 'Tracked deletion']);
    expect(item.list).toEqual({ kind: 'bullet', level: 0 });
    expect(plainText(item)).toBe('item & one');
    expect(link.inlines.map((i) => i.type)).toEqual(['kept', 'text']);
    expect(link.inlines[1].link).toBe('https://example.org/');
    expect(m.blocks[4].type).toBe('table');
    expect(m.notes.join(' ')).toContain('vbaProject.bin');
  });

  it('saved with nothing changed is the very same file', () => {
    const file = docx();
    expect(Array.from(save(open(file, 'a.docx')))).toEqual(Array.from(file));
  });

  it('writes back only the edited paragraph, keeping its marks and properties', () => {
    const file = docx(), m = open(file, 'a.docx');
    const p = paras(m)[1];
    // A comment's mark takes one place in front of the words.
    format(m, p.id, 1, 6, { italic: true, color: 'FF0000', size: 14, font: 'Arial', highlight: 'FFFF00' });
    const out = save(m), xml = main(out);
    samePackage(file, out, 'word/document.xml');
    for (const same of [P1, P3, P4, TBL, SECT]) expect(xml).toContain(same);
    for (const mark of ['<w:commentRangeStart w:id="0"/>', '<w:commentReference w:id="0"/>', '<w:ins w:id="1" w:author="A"><w:r><w:t>added</w:t></w:r></w:ins>', '<w:delText>gone</w:delText>', '<w:spacing w:after="7"/>', '<w14:glow w14:rad="1"/>', '<w:lang w:val="en-GB"/>']) expect(xml).toContain(mark);
    expect(xml).toContain('<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:b/><w:i/><w:iCs/><w:color w:val="FF0000"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:highlight w:val="yellow"/><w:lang');
    const again = paras(open(out, 'a.docx'))[1];
    expect(again.inlines.find((i) => i.type === 'text')).toMatchObject({ text: 'Hello', bold: true, italic: true, color: 'FF0000', size: 14, font: 'Arial', highlight: 'FFFF00' });
    expect(plainText(again)).toBe(plainText(p));
  });

  it('turns bold and the like off, not only on', () => {
    const m = open(docx(), 'a.docx'), p = paras(m)[1];
    format(m, p.id, 0, 6, { bold: false, underline: true, strike: true });
    expect(paras(open(save(m), 'a.docx'))[1].inlines.find((i) => i.type === 'text')).toMatchObject({ bold: false, underline: true, strike: true });
  });

  it('adds headings, lists, alignment, links, page breaks, tables and pictures that open again', () => {
    const file = docx(), m = open(file, 'a.docx');
    const last = m.blocks[m.blocks.length - 1].id;
    const head = paragraph(m, 'Sub', { heading: 2, align: 'center' });
    const one = paragraph(m, 'first', { list: { kind: 'number', level: 0 } });
    const two = paragraph(m, 'second', { list: { kind: 'number', level: 1 }, pageBreakBefore: true });
    const rich = paragraph(m, [{ type: 'text', text: 'go', link: 'https://example.com/x?a=1&b=2' }, { type: 'break', page: true }, { type: 'tab' }, { type: 'image', data: PNG, mime: 'image/png', width: 20, height: 10, alt: 'dot' }]);
    const table = newTable(m, 2, 3);
    (table.rows[0].cells[0].blocks[0] as Paragraph).inlines = [{ type: 'text', text: 'cell' }];
    let after = last;
    for (const x of [head, one, two, rich, table]) { insertAfter(m, after, x); after = x.id; }
    const out = save(m);
    samePackage(file, out, 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml', '[Content_Types].xml');
    expect(main(out)).toContain(P2);
    expect(main(out).endsWith(`${SECT}</w:body></w:document>`)).toBe(true);
    const n = open(out, 'a.docx');
    const got = paras(n).slice(-4);
    expect([got[0].heading, got[0].align, plainText(got[0])]).toEqual([2, 'center', 'Sub']);
    expect(got[1].list).toEqual({ kind: 'number', level: 0 });
    expect([got[2].list, got[2].pageBreakBefore]).toEqual([{ kind: 'number', level: 1 }, true]);
    expect(got[3].inlines.map((i) => i.type)).toEqual(['text', 'break', 'tab', 'image']);
    expect(got[3].inlines[0].link).toBe('https://example.com/x?a=1&b=2');
    expect(got[3].inlines[3]).toMatchObject({ width: 20, height: 10, alt: 'dot', mime: 'image/png' });
    const t = n.blocks[n.blocks.length - 1] as Table;
    expect([t.rows.length, t.rows[0].cells.length]).toEqual([2, 3]);
    expect(Array.from(save(n))).toEqual(Array.from(out));
  });

  it('edits table cells, rows and columns and keeps the table properties', () => {
    const m = open(docx(), 'a.docx'), t = m.blocks[4] as Table;
    addRow(m, t, 0);
    addColumn(m, t, 1);
    (t.rows[1].cells[0].blocks[0] as Paragraph).inlines = [{ type: 'text', text: 'new' }];
    const out = save(m), xml = main(out);
    expect(xml).toContain('<w:tblStyle w:val="Grid"/>');
    expect(xml).toContain('<w:cantSplit/>');
    expect(xml.match(/<w:gridCol /g)).toHaveLength(3);
    const n = open(out, 'a.docx').blocks[4] as Table;
    expect(n.rows.map((r) => r.cells.map((c) => plainText(c.blocks[0] as Paragraph)))).toEqual([['a', 'b', ''], ['new', '', '']]);
    removeRow(n, 1);
    expect(n.rows.length).toBe(1);
  });

  it('splits and joins paragraphs without doubling an identity or a section', () => {
    const body = '<w:p w14:paraId="0000000A"><w:pPr><w:sectPr><w:type w:val="nextPage"/></w:sectPr></w:pPr><w:r><w:t>onetwo</w:t></w:r></w:p>' + P1 + SECT;
    const m = open(docx(body), 'a.docx');
    split(m, paras(m)[0].id, 3);
    const xml = main(save(m));
    expect(xml.match(/paraId="0000000A"/g)).toHaveLength(1);
    expect(xml.match(/<w:type w:val="nextPage"\/>/g)).toHaveLength(1);
    const n = open(save(m), 'a.docx');
    expect(paras(n).map(plainText)).toEqual(['one', 'two', 'Title']);
    join(n, paras(n)[1].id);
    expect(paras(open(save(n), 'a.docx')).map(plainText)).toEqual(['onetwo', 'Title']);
  });

  it('refuses a new link that would run something', () => {
    const m = open(docx(), 'a.docx'), p = paras(m)[1];
    format(m, p.id, 0, 5, { link: 'javascript:alert(1)' });
    expect(() => save(m)).toThrow(/not allowed/);
  });
});

describe('the plain editor', () => {
  const select = (el: Element, from: number, to = from) => {
    const text = el.querySelector('span[data-i]:not([data-atom])')!.firstChild!;
    const r = document.createRange(); r.setStart(text, from); r.setEnd(text, to);
    getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
  };
  const paraEl = (host: Element, m: DocModel, n: number) => host.querySelector<HTMLElement>(`[data-id="${paras(m)[n].id}"]`)!;

  it('shows the document, formats the selection, splits, types and undoes', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const m = open(docx(), 'a.docx');
    let changes = 0;
    const editor = mount(host, m, { onChange: () => changes++ });
    expect(host.querySelector('h1')!.textContent).toBe('Title');
    expect(host.querySelector('a[href]')).toBeNull();
    select(paraEl(host, m, 0), 0, 3);
    editor.toggle('italic');
    expect(paras(m)[0].inlines[0]).toMatchObject({ text: 'Tit', italic: true });
    select(paraEl(host, m, 0), 3);
    paraEl(host, m, 0).dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true }));
    expect(paras(m).map(plainText).slice(0, 2)).toEqual(['Tit', 'le']);
    const second = paraEl(host, m, 2);
    second.querySelector('span[data-i]:not([data-atom])')!.textContent = 'Howdy ';
    second.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(plainText(paras(m)[2])).toContain('Howdy ');
    expect(paras(m)[2].inlines.filter((i) => i.type === 'kept')).toHaveLength(5);
    editor.undo();
    editor.undo();
    expect(paras(m).map(plainText)[0]).toBe('Title');
    expect(changes).toBeGreaterThan(3);
    editor.destroy();
    expect(host.children.length).toBe(0);
  });

  it('cannot be typed into when read only, and loads nothing from elsewhere', () => {
    const drawing = '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="95250" cy="95250"/><a:blip r:link="rId7"/></wp:inline></w:drawing></w:r></w:p>';
    const file = docx(drawing, { 'word/_rels/document.xml.rels': b(`<Relationships>${rel('rId7', 'image', 'https://tracker.invalid/p.png', ' TargetMode="External"')}</Relationships>`) });
    const host = document.createElement('div');
    const m = open(file, 'a.docx');
    const editor = mount(host, m, { readOnly: true });
    expect(host.querySelector('[contenteditable="true"]')).toBeNull();
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('Picture not loaded');
    expect(m.notes.join(' ')).toContain('never loaded');
    editor.table(2, 2);
    expect(Array.from(save(m))).toEqual(Array.from(file));
  });
});

describe('hostile files are refused and say why', () => {
  const refuses = (bytes: Uint8Array, why: RegExp) => expect(() => open(bytes, 'x.docx')).toThrow(why);
  const patch = (zip: Uint8Array, at: (v: DataView, central: number) => void) => {
    const out = zip.slice(), v = new DataView(out.buffer);
    let i = 0;
    while (v.getUint32(i, true) !== 0x02014b50) i++;
    at(v, i);
    return out;
  };

  it('external entities, in the text or in a part that is only carried', () => {
    const xxe = '<?xml version="1.0"?><!DOCTYPE w:document [<!ENTITY x SYSTEM "file:///etc/passwd">]><w:document/>';
    refuses(docx(undefined, { 'word/document.xml': b(xxe) }), /document type/);
    refuses(docx(undefined, { 'customXml/item1.xml': b(xxe) }), /document type/);
    refuses(docx('<w:p><w:r><w:t>&secret;</w:t></w:r></w:p>'), /entity/);
  });
  it('packages that grow without end', () => {
    refuses(docx(undefined, { 'word/media/big.bin': new Uint8Array(20_000_000) }), /over the limit/);
    refuses(patch(docx(), (v, c) => v.setUint32(c + 24, 3, true)), /larger than it says/);
    refuses(patch(docx(), (v, c) => v.setUint32(c + 24, 2_000_000_000, true)), /over the limit/);
  });
  it('depth, unsafe names, overlapping files, passwords and damage', () => {
    refuses(docx(`${'<w:sdt>'.repeat(400)}${'</w:sdt>'.repeat(400)}`), /deeply/);
    refuses(writeZip({ '../evil.xml': b('<a/>') }), /unsafe file name/);
    refuses(patch(docx(), (v, c) => { const second = c + 46 + v.getUint16(c + 28, true) + v.getUint16(c + 30, true) + v.getUint16(c + 32, true); v.setUint32(second + 42, v.getUint32(c + 42, true), true); }), /overlap|checksum|damaged|cut short/);
    refuses(patch(docx(), (v, c) => v.setUint16(c + 8, 1, true)), /password/);
    refuses(docx().slice(0, 500), /damaged/);
    refuses(docx('<w:p><w:r></w:p>'), /do not match/);
    refuses(docx(undefined, { 'word/extra.xml': Uint8Array.from([0xff, 0xfe, ...Array.from('<!ENTITY a "b">').flatMap((c) => [c.charCodeAt(0), 0])]) }), /document type/);
    refuses(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), /old Word file/);
    refuses(b('just text'), /not a Word/);
  });
});
