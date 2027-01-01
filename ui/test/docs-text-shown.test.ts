// What the page shows must be what the file says: merged cells in their own columns, list numbers as the word
// processor writes them, superscript that stays after an edit, and the words of a text box once only.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, mount, addRow, removeRow, split, DocModel, Paragraph, Table } from '../src/docs/text';

const enc = (s: string) => new TextEncoder().encode(s);
const latin = (x: Uint8Array) => String.fromCharCode(...x);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const docx = (body: string, numbering = '') => writeZip({
  '[Content_Types].xml': enc('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}" xmlns:mc="urn:mc" xmlns:wps="urn:wps" xmlns:v="urn:v"><w:body>${body}</w:body></w:document>`),
  ...(numbering && { 'word/numbering.xml': enc(`<w:numbering xmlns:w="${W}">${numbering}</w:numbering>`) }),
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}"`;
const odt = (body: string, autos = '') => writeZip({
  mimetype: enc('application/vnd.oasis.opendocument.text'),
  'content.xml': enc(`<office:document-content ${NS}><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});

const page = (m: DocModel) => {
  const host = document.body.appendChild(document.createElement('div'));
  const editor = mount(host, m);
  return { host, editor, done: () => { editor.destroy(); host.remove(); } };
};
/** The page's table as a grid: what is seen in each row and column. */
function grid(m: DocModel): string[][] {
  const { host, done } = page(m), out: string[][] = [];
  Array.from(host.querySelector('table')!.rows).forEach((tr, r) => {
    let x = 0;
    for (const td of Array.from(tr.cells)) {
      if (td.hidden) continue;
      while (out[r]?.[x] !== undefined) x++;
      for (let i = 0; i < td.rowSpan; i++) for (let j = 0; j < td.colSpan; j++) (out[r + i] ??= [])[x + j] = td.textContent!;
      x += td.colSpan;
    }
  });
  done();
  return out;
}
const marks = (m: DocModel) => {
  const { host, done } = page(m);
  const out = Array.from(host.querySelectorAll('p,h1,h2'), (p) => `${p.getAttribute('data-number') ?? ''}${p.textContent}`);
  done();
  return out;
};
const table = (m: DocModel) => m.blocks.find((b) => b.type === 'table') as Table;

const cell = (t: string, more = '') => `<table:table-cell${more}><text:p>${t}</text:p></table:table-cell>`;
const row = (...c: string[]) => `<table:table-row>${c.join('')}</table:table-row>`;
const COVERED = '<table:covered-table-cell/>';
const ODT_TABLE = `<table:table><table:table-column table:number-columns-repeated="3"/>${row(cell('TALL', ' table:number-rows-spanned="2"'), cell('B1'), cell('C1'))}${row(COVERED, cell('B2'), cell('C2'))}${row(cell('WIDE', ' table:number-columns-spanned="3"'), COVERED, COVERED)}</table:table>`;

describe('merged cells on the page', () => {
  it('stand in the columns the file gives them (odt)', () => {
    expect(grid(open(odt(ODT_TABLE), 'a.odt'))).toEqual([['TALL', 'B1', 'C1'], ['TALL', 'B2', 'C2'], ['WIDE', 'WIDE', 'WIDE']]);
  });
  it('follow rows that are added and removed', () => {
    const m = open(odt(ODT_TABLE), 'a.odt');
    addRow(m, table(m), 0);
    expect(grid(m)).toEqual([['TALL', 'B1', 'C1'], ['TALL', '', ''], ['TALL', 'B2', 'C2'], ['WIDE', 'WIDE', 'WIDE']]);
    removeRow(table(m), 0);
    expect(grid(m)).toEqual([['', '', ''], ['', 'B2', 'C2'], ['WIDE', 'WIDE', 'WIDE']]);
  });
  const tc = (t: string, tcPr = '') => `<w:tc>${tcPr && `<w:tcPr>${tcPr}</w:tcPr>`}<w:p>${t && `<w:r><w:t>${t}</w:t></w:r>`}</w:p></w:tc>`;
  const WORD = `<w:tbl><w:tr>${tc('TALL', '<w:vMerge w:val="restart"/>')}${tc('B1')}${tc('C1')}</w:tr><w:tr>${tc('', '<w:vMerge/>')}${tc('B2')}${tc('C2')}</w:tr><w:tr>${tc('WIDE', '<w:gridSpan w:val="3"/>')}</w:tr><w:tr><w:trPr><w:gridBefore w:val="2"/></w:trPr>${tc('END')}</w:tr></w:tbl>`;
  const SEEN = [['TALL', 'B1', 'C1'], ['TALL', 'B2', 'C2'], ['WIDE', 'WIDE', 'WIDE'], ['', '', 'END']];
  it('stand in their columns in Word too, with the empty columns in front of a row', () => {
    const m = open(docx(WORD), 'a.docx');
    expect(grid(m)).toEqual(SEEN);
    addRow(m, table(m), 0);
    const want = [SEEN[0], ['TALL', '', ''], ...SEEN.slice(1)];
    expect(grid(m)).toEqual(want);
    expect(grid(open(save(m), 'a.docx'))).toEqual(want);
  });
  it('never hide words a continued Word cell holds', () => {
    const m = open(docx(WORD.replace('<w:vMerge/></w:tcPr><w:p>', '<w:vMerge/></w:tcPr><w:p><w:r><w:t>own</w:t></w:r>')), 'a.docx');
    expect(grid(m)[1]).toEqual(['own', 'B2', 'C2']);
  });
});

const lvl = (i: number, fmt: string, text: string, more = '<w:start w:val="1"/>') => `<w:lvl w:ilvl="${i}">${more}<w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const item = (t: string, num = 1, level = 0) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
const plain = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
const NUMBERING = `<w:abstractNum w:abstractNumId="0">${lvl(0, 'lowerLetter', '(%1)')}${lvl(1, 'lowerRoman', '%1.%2')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl(0, 'upperRoman', 'Art. %1', '<w:start w:val="4"/>')}${lvl(1, 'decimal', '%1.%2', '<w:start w:val="1"/><w:isLgl/>')}</w:abstractNum><w:abstractNum w:abstractNumId="2">${lvl(0, 'bullet', '\uf0b7')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`;

describe('list numbers', () => {
  it('are those Word writes: on across plain paragraphs and cells, in the format of the level', () => {
    const body = item('first clause') + plain('explanation') + item('second clause') + item('inner', 1, 1) + item('inner two', 1, 1)
      + `<w:tbl><w:tr><w:tc>${item('in a cell')}</w:tc></w:tr></w:tbl>` + item('after') + item('inner again', 1, 1)
      + item('article', 2) + item('sub', 2, 1) + item('dot', 3) + item('restarted', 4) + item('on', 4);
    expect(marks(open(docx(body, NUMBERING), 'a.docx'))).toEqual(['(a) first clause', 'explanation', '(b) second clause', 'b.i inner', 'b.ii inner two', '(c) in a cell', '(d) after', 'd.i inner again',
      'Art. IV article', '4.1 sub', '• dot', '(a) restarted', '(b) on']);
  });
  it('go on after a split of a Word item', () => {
    const m = open(docx(item('onetwo') + plain('x') + item('three'), NUMBERING), 'a.docx');
    split(m, m.blocks[0].id, 3);
    expect(marks(m)).toEqual(['(a) one', '(b) two', 'x', '(c) three']);
    expect(marks(open(save(m), 'a.docx'))).toEqual(['(a) one', '(b) two', 'x', '(c) three']);
  });
  const LEVEL = (i: number, f: string, more = '') => `<text:list-level-style-number text:level="${i}" style:num-format="${f}"${more}/>`;
  const STYLE = `<text:list-style style:name="L1">${LEVEL(1, 'a', ' style:num-prefix="(" style:num-suffix=")"')}${LEVEL(2, 'i', ' text:display-levels="2" style:num-suffix="."')}</text:list-style>`;
  const li = (t: string, more = '') => `<text:list-item${more}><text:p>${t}</text:p></text:list-item>`;
  const list = (inner: string, more = '') => `<text:list text:style-name="L1"${more}>${inner}</text:list>`;
  it('are those an OpenDocument file says: continued, restarted or started anew', () => {
    const body = list(li('one') + `<text:list-item><text:p>two</text:p><text:p>more of two</text:p><text:list>${li('inner')}</text:list></text:list-item>`, ' xml:id="first"') + '<text:p>x</text:p>'
      + list(li('three'), ' text:continue-numbering="true"') + list(li('anew')) + list(li('four'), ' text:continue-list="first"') + list(li('seven', ' text:start-value="7"') + li('eight'));
    expect(marks(open(odt(body, STYLE), 'a.odt'))).toEqual(['(a) one', '(b) two', 'more of two', 'b.i. inner', 'x', '(c) three', '(a) anew', '(d) four', '(g) seven', '(h) eight']);
  });
  it('are those rich text says for a Word list', () => {
    const LEVELS = "{\\listlevel\\levelnfc4\\levelstartat1{\\leveltext\\'03(\\'00);}{\\levelnumbers\\'02;}}";
    const HEAD = `{\\rtf1\\ansi{\\*\\listtable{\\list${LEVELS}\\listid77}}{\\*\\listoverridetable{\\listoverride\\listid77\\ls1}}\r\n`;
    const body = '\\pard{\\listtext (a)\\tab}\\ls1 one\\par\\pard explanation\\par\\pard{\\listtext (b)\\tab}\\ls1 two\\par}';
    expect(marks(open(enc(HEAD + body), 'a.rtf'))).toEqual(['(a) one', 'explanation', '(b) two']);
  });
});

/** For each letter seen: raised, lowered or neither, as a rich text reader works it out. */
function raised(rtf: string): [string, string][] {
  const out: [string, string][] = [], stack: string[] = [];
  let at = '';
  for (const m of rtf.matchAll(/\\([a-z]+)(-?\d+)? ?|[{}]|[^\\{}\r\n]/g)) {
    if (m[0] === '{') stack.push(at);
    else if (m[0] === '}') at = stack.pop()!;
    else if (!m[1]) out.push([m[0], at]);
    else if (m[1] === 'super' || m[1] === 'up') at = m[2] === '0' ? '' : m[1];
    else if (m[1] === 'sub' || m[1] === 'dn') at = m[2] === '0' ? '' : m[1];
    else if (m[1] === 'nosupersub' || m[1] === 'plain') at = '';
  }
  return out;
}
describe('rich text words that switch one another off', () => {
  for (const [on, off] of [['\\super', '\\nosupersub'], ['\\sub', '\\nosupersub'], ['\\up6', '\\up0'], ['\\dn6', '\\dn0']]) {
    it(`keeps every ${on} after typing`, () => {
      const other = on === '\\up6' ? ['\\dn6', '\\dn0'] : on === '\\dn6' ? ['\\up6', '\\up0'] : [on === '\\sub' ? '\\super' : '\\sub', '\\nosupersub'];
      const src = `{\\rtf1\\ansi{\\fonttbl{\\f0 A;}}\\pard\\f0\\fs22 E=mc${on} 2${off}  and a${other[0]} 3${other[1]}  b${on} 2${off}  end\\par}`;
      const m = open(enc(src), 'a.rtf'), p = m.blocks[0] as Paragraph;
      (p.inlines[0] as { text: string }).text = 'F=mc';
      expect(raised(latin(save(m)))).toEqual(raised(src.replace('E=mc', 'F=mc')));
    });
  }
  it('keeps the kind of underline and the direction of a paragraph', () => {
    const src = '{\\rtf1\\ansi\\pard\\rtlpar a\\par\\ltrpar\\uldb b\\ulnone  c\\par\\rtlpar\\uldb d\\par}';
    const m = open(enc(src), 'a.rtf'), p = m.blocks[2] as Paragraph;
    (p.inlines[0] as { text: string }).text = 'D';
    const out = latin(save(m)), last = out.slice(out.lastIndexOf('{\\pard'));
    expect(last).not.toContain('\\ltrpar');
    expect(last).not.toContain('\\ulnone');
    expect(last).toContain('\\uldb');
  });
});

describe('a Word text box', () => {
  const box = (t: string) => `<w:txbxContent><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:txbxContent>`;
  const alternate = `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${box('Call us today')}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox>${box('Call us today')}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent>`;
  for (const [where, body] of [
    ['in a run', `<w:p><w:r>${alternate}</w:r></w:p>`],
    ['in a field', `<w:p><w:fldSimple w:instr="X"><w:r>${alternate}</w:r></w:fldSimple></w:p>`],
    ['in a content control', `<w:sdt><w:sdtContent><w:p><w:r>${alternate}</w:r></w:p></w:sdtContent></w:sdt>`],
  ]) {
    it(`says its words once, ${where}`, () => {
      const { host, done } = page(open(docx(body), 'a.docx'));
      expect(host.textContent).toBe('Call us today');
      done();
    });
  }
});
