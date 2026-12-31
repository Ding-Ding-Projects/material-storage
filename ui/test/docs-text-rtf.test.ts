import { describe, it, expect } from 'vitest';
import { open, save, format, split, insertAfter, newTable, paragraph, plainText, DocModel, Paragraph } from '../src/docs/text';

const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const str = (x: Uint8Array) => String.fromCharCode(...x);
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const HEAD = "{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Arial;}}{\\colortbl;\\red255\\green0\\blue0;}{\\stylesheet{\\s1 heading 1;}}{\\*\\generator X;}{\\header head\\par}\r\n";
const P1 = '\\pard\\s1\\outlinelevel0\\b\\fs32 Title\\par\r\n';
const P2 = "\\pard\\plain\\qc\\kerning1\\i Caf\\'e9 {\\b bold} \\u39321? {\\*\\bkmkstart x}{\\footnote a note}end\\par\r\n";
const P3 = 'still italic\\i0\\par\r\n';
const ROW = '\\trowd\\cellx1000\\pard\\intbl cell\\cell\\row\r\n';
const P4 = '\\pard {\\field{\\*\\fldinst{HYPERLINK "https://example.org/"}}{\\fldrslt site}}\\par\r\n';
const rtf = () => b(`${HEAD}${P1}${P2}${P3}${ROW}${P4}}`);
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');

describe('rich text', () => {
  it('reads it, and saves the very same file when nothing changed', () => {
    const m = open(rtf(), 'a.rtf');
    const [t, p, q, link] = paras(m);
    expect([t.heading, plainText(t)]).toEqual([1, 'Title']);
    expect([p.align, plainText(p)]).toEqual(['center', 'Café bold 香 end']);
    expect(q.inlines[0]).toMatchObject({ text: 'still italic', italic: true });
    expect(link.inlines[0]).toMatchObject({ text: 'site', link: 'https://example.org/' });
    expect(m.blocks.find((x) => x.type === 'kept')).toMatchObject({ label: 'Table' });
    expect(Array.from(save(m))).toEqual(Array.from(rtf()));
  });

  it('writes back only the edited paragraph and leaves what follows looking as it did', () => {
    const m = open(rtf(), 'a.rtf');
    format(m, paras(m)[1].id, 0, 4, { underline: true, color: '0000FF', font: 'Courier' });
    const out = str(save(m));
    for (const same of [P1.trim(), P3.trim(), ROW.trim(), P4.trim(), '{\\header head\\par}', '{\\footnote a note}', '{\\*\\bkmkstart x}', '\\kerning1']) expect(out).toContain(same);
    const again = paras(open(b(out), 'a.rtf'));
    expect(again[1].inlines[0]).toMatchObject({ text: 'Café', italic: true, underline: true, color: '0000FF', font: 'Courier' });
    expect(plainText(again[1])).toBe('Café bold 香 end');
    expect(again[2].inlines[0]).toMatchObject({ italic: true });
  });

  it('keeps the formatting that a removed paragraph carried on', () => {
    const m = open(rtf(), 'a.rtf');
    m.blocks.splice(1, 1);
    const again = paras(open(save(m), 'a.rtf'));
    expect(again.map(plainText)).toEqual(['Title', 'still italic', 'site']);
    expect(again[1]).toMatchObject({ align: 'center' });
    expect(again[1].inlines[0]).toMatchObject({ italic: true });
  });

  it('adds headings, lists, links, breaks, pictures and tables', () => {
    const m = open(rtf(), 'a.rtf');
    split(m, paras(m)[0].id, 2);
    const item = paragraph(m, 'dot {1}', { list: { kind: 'bullet', level: 0 } });
    const rich = paragraph(m, [{ type: 'text', text: 'go', link: 'https://example.com/' }, { type: 'break', page: true }, { type: 'image', data: PNG, mime: 'image/png', width: 10, height: 10, alt: '' }]);
    const table = newTable(m, 1, 2);
    let after = m.blocks[m.blocks.length - 1].id;
    for (const x of [item, rich, table]) { insertAfter(m, after, x); after = x.id; }
    const again = open(save(m), 'a.rtf'), all = paras(again);
    expect(all.slice(0, 2).map(plainText)).toEqual(['Ti', 'tle']);
    expect(all.find((p) => p.list)).toMatchObject({ list: { kind: 'bullet', level: 0 } });
    expect(plainText(all.find((p) => p.list)!)).toBe('dot {1}');
    const last = all[all.length - 1];
    expect(last.inlines.map((i) => i.type)).toEqual(['text', 'break', 'image']);
    expect(last.inlines[0].link).toBe('https://example.com/');
    expect(again.blocks[again.blocks.length - 1]).toMatchObject({ type: 'kept', label: 'Table' });
  });

  it('names what is never run and refuses hostile files', () => {
    expect(open(b('{\\rtf1 {\\object\\objupdate{\\*\\objdata 00}} INCLUDEPICTURE\\par}'), 'a.rtf').notes).toHaveLength(2);
    expect(() => open(b(`{\\rtf1 ${'{'.repeat(400)}${'}'.repeat(400)}}`), 'a.rtf')).toThrow(/deeply/);
    expect(() => open(b('{\\rtf1 \\bin999999999 x}'), 'a.rtf')).toThrow(/more data/);
    expect(() => open(b('{\\rtf1 {open'), 'a.rtf')).toThrow(/complete/);
  });
});

describe('rich text fields', () => {
  it('shows a kept field by its last result and writes it back as it was', () => {
    const field = '{\\field{\\*\\fldinst{DATE}}{\\fldrslt today}}';
    const m = open(b(`{\\rtf1 on ${field}\\par}`), 'a.rtf');
    expect(paras(m)[0].inlines[1]).toMatchObject({ type: 'kept', label: 'Field', text: 'today' });
    format(m, paras(m)[0].id, 0, 2, { bold: true });
    expect(str(save(m))).toContain(field);
  });
});
