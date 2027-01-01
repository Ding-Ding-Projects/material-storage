import { describe, it, expect } from 'vitest';
import { open, save, format, insert, split, insertAfter, newTable, paragraph, plainText, DocModel, Paragraph } from '../src/docs/text';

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

describe('rich text from programs that say less than they could', () => {
  const add = (text: string, line: number, sign = '!') => {
    const m = open(b(text), 'a.rtf'), p = paras(m)[line];
    insert(m, p.id, plainText(p).length, { type: 'text', text: sign });
    const out = str(save(m));
    return { out, again: open(b(out), 'a.rtf') };
  };
  const kinds = (m: DocModel) => m.blocks.map((x) => (x.type === 'paragraph' ? plainText(x) : x.type));
  const TABLE = '\\trowd\\trgaph70\\cellx4000\\pard\\intbl one\\cell\\row\r\n';
  const WORDPAD = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fnil Arial;}}\\pard\\f0\\fs24 before\\par\r\n${TABLE}\\pard after\\par\r\nlast\\par\r\n}`;

  it('does not write a table again in front of the words behind it', () => {
    for (const [line, now] of [[1, ['before', 'kept', 'after!', 'last']], [2, ['before', 'kept', 'after', 'last!']]] as const) {
      const { out, again } = add(WORDPAD, line);
      expect(kinds(again)).toEqual(now);
      expect([out.split('\\trowd').length, out.split('\\cellx').length, out.split('\\row').length, out.split('\\cell\\').length]).toEqual([2, 2, 2, 2]);
    }
  });

  it('does not begin a section again with a changed paragraph', () => {
    const { out, again } = add('{\\rtf1\\ansi one\\par\\sect\\sectd\\pard two\\par three\\par}', 1);
    expect(out.match(/\\sect(?![a-z])/g)).toHaveLength(1);
    expect(kinds(again)).toEqual(['one', 'kept', 'two!', 'three']);
  });

  it('keeps the settings and notes at the head of a file out of its first paragraph', () => {
    const head = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fnil Arial;}}{\\mmathPr\\mmathFont34}{\\info{\\title t}}{\\*\\xmlnstbl {\\xmlns1 u;}}\\paperw11907\\paperh16839\\margl1440\\deftab720\\viewkind1{\\*\\ftnsep \\pard\\plain \\chftnsep \\par }{\\*\\pnseclvl1\\pnucrm}\\sectd\\linex0';
    const { out, again } = add(`${head}\\pard\\plain\\f0 first\\par second\\par}`, 0);
    expect(kinds(again)).toEqual(['first!', 'second']);
    expect(out.startsWith(head)).toBe(true);
    for (const once of ['\\paperw', '\\sectd', '{\\info', '\\viewkind', '\\ftnsep']) expect(out.split(once)).toHaveLength(2);
  });

  it('writes a sign of its own once, not in front of every stretch of letters', () => {
    const { out, again } = add('{\\rtf1\\ansi\\pard a\\rtlmark b\\zwj c{\\b d}\\par}', 0);
    expect(kinds(again)).toEqual(['a\u200fb\u200dcd!']);
    expect(out).not.toMatch(/\\(rtlmark|zwj)/);
  });
});
