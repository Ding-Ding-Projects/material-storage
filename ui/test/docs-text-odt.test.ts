import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, format, split, insertAfter, newTable, paragraph, addRow, plainText, DocModel, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const b = (s: string) => new TextEncoder().encode(s);
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const H = '<text:h text:outline-level="1">Title</text:h>';
const P = '<text:p text:style-name="P1">A<text:s text:c="2"/><text:span text:style-name="T1">bold</text:span><office:annotation><text:p>note</text:p></office:annotation> end</text:p>';
const LIST = '<text:list text:style-name="L1"><text:list-item><text:p>one</text:p></text:list-item><text:list-item><text:p>two</text:p><text:list><text:list-item><text:p>deep</text:p></text:list-item></text:list></text:list-item></text:list>';
const TABLE = '<table:table table:name="T"><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row></table:table>';
const TOC = '<text:table-of-content text:name="toc"><text:index-body/></text:table-of-content>';
const content = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}"><office:automatic-styles><style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="1cm"/></style:style><style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold" fo:letter-spacing="1pt"/></style:style><text:list-style style:name="L1"><text:list-level-style-bullet text:level="1"/><text:list-level-style-bullet text:level="2"/></text:list-style></office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
const odt = (body = H + P + LIST + TABLE + TOC) => writeZip({
  mimetype: b('application/vnd.oasis.opendocument.text'),
  'content.xml': b(content(body)),
  'styles.xml': b(`<office:document-styles xmlns:office="${n('office:1.0')}" xmlns:style="${n('style:1.0')}"><office:styles></office:styles></office:document-styles>`),
  'META-INF/manifest.xml': b('<!DOCTYPE manifest:manifest PUBLIC "-//OpenOffice.org//DTD Manifest 1.0//EN" "Manifest.dtd"><manifest:manifest xmlns:manifest="m"></manifest:manifest>'),
  'Basic/Standard/Module1.xml': b('<script:module xmlns:script="s">Sub Main</script:module>'),
});
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const part = (bytes: Uint8Array, name: string) => new TextDecoder().decode(readZip(bytes).entries.find((e) => e.name === name)!.data);

describe('OpenDocument text', () => {
  it('reads it, and saves the very same file when nothing changed', () => {
    const file = odt(), m = open(file, 'a.odt');
    const [h, p, one, two, deep] = paras(m);
    expect([h.heading, plainText(h)]).toEqual([1, 'Title']);
    expect(plainText(p)).toBe('A  bold end');
    expect(p.inlines.find((i) => i.type === 'kept')).toMatchObject({ label: 'Comment' });
    expect([one.list, two.list, deep.list]).toEqual([{ kind: 'bullet', level: 0 }, { kind: 'bullet', level: 0 }, { kind: 'bullet', level: 1 }]);
    expect(m.notes.join(' ')).toContain('Basic/Standard/Module1.xml');
    expect(Array.from(save(m))).toEqual(Array.from(file));
  });

  it('writes back only what changed and keeps unknown formatting', () => {
    const file = odt(), m = open(file, 'a.odt');
    format(m, paras(m)[1].id, 3, 7, { italic: true, color: '00FF00' });
    const out = save(m), xml = part(out, 'content.xml');
    for (const same of [H, LIST, TABLE, TOC]) expect(xml).toContain(same);
    expect(xml).toContain('<office:annotation><text:p>note</text:p></office:annotation>');
    expect(xml).toContain('fo:letter-spacing="1pt"');
    const old = new Map(readZip(file).entries.map((e) => [e.name, Array.from(e.packed)]));
    for (const e of readZip(out).entries) if (e.name !== 'content.xml') expect(Array.from(e.packed)).toEqual(old.get(e.name));
    const again = paras(open(out, 'a.odt'))[1];
    expect(plainText(again)).toBe('A  bold end');
    expect(again.inlines.find((i) => i.type === 'text' && i.text === 'bold')).toMatchObject({ bold: true, italic: true, color: '00FF00' });
  });

  it('edits lists, tables, headings, pictures, links and page breaks', () => {
    const m = open(odt(), 'a.odt');
    split(m, paras(m)[3].id, 1);
    addRow(m, m.blocks.find((x) => x.type === 'table') as Table, 0);
    const head = paragraph(m, 'Next  part', { heading: 2, align: 'right' });
    const rich = paragraph(m, [{ type: 'text', text: 'see', link: 'https://example.com/' }, { type: 'break', page: true }, { type: 'image', data: PNG, mime: 'image/png', width: 96, height: 96, alt: 'dot' }]);
    const table = newTable(m, 1, 2), numbered = paragraph(m, 'n1', { list: { kind: 'number', level: 0 } });
    let after = m.blocks[m.blocks.length - 1].id;
    for (const x of [head, rich, table, numbered]) { insertAfter(m, after, x); after = x.id; }
    const out = save(m), again = open(out, 'a.odt');
    const all = paras(again);
    expect(all.filter((p) => p.list).map((p) => [plainText(p), p.list!.kind, p.list!.level])).toEqual([['one', 'bullet', 0], ['t', 'bullet', 0], ['wo', 'bullet', 0], ['deep', 'bullet', 1], ['n1', 'number', 0]]);
    const h = all.find((p) => p.heading === 2)!;
    expect([plainText(h), h.align]).toEqual(['Next  part', 'right']);
    expect(all.find((p) => p.inlines[0]?.link)!.inlines[0].link).toBe('https://example.com/');
    const broken = all.find((p) => p.pageBreakBefore)!;
    expect(broken.inlines[0]).toMatchObject({ type: 'image', width: 96, height: 96, alt: 'dot' });
    expect((again.blocks.find((x) => x.type === 'table') as Table).rows.length).toBe(2);
    expect(part(out, 'META-INF/manifest.xml')).toContain('Pictures/ms1.png');
    expect(part(out, 'styles.xml')).toContain('Heading_20_2');
  });

  it('refuses a locked file and entity tricks', () => {
    const locked = writeZip({ mimetype: b('application/vnd.oasis.opendocument.text'), 'META-INF/manifest.xml': b('<manifest:manifest><manifest:encryption-data/></manifest:manifest>'), 'content.xml': b('<a/>') });
    expect(() => open(locked, 'a.odt')).toThrow(/password/);
    expect(() => open(odt('<!DOCTYPE x [<!ENTITY a "b">]>'), 'a.odt')).toThrow(/document type/);
  });
});
