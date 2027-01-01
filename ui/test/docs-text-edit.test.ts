// Faults found by checking the engine: invisible things an edit must not destroy, merged table cells, ODT lists,
// messages in Cantonese, and the page as one editing surface.
import { describe, it, expect, afterEach } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { settings } from '../src/settings';
import { open, save, split, join, plainText, addRow, addColumn, removeRow, removeColumn, mount, DocModel, Editor, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const b = (s: string) => new TextEncoder().encode(s);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const docx = (body: string, more: Record<string, Uint8Array> = {}) => writeZip({
  '[Content_Types].xml': b('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': b(`<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
  ...more,
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const odt = (body: string, autos = '') => writeZip({
  mimetype: b('application/vnd.oasis.opendocument.text'),
  'content.xml': b(`<office:document-content xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}"><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
});
const part = (bytes: Uint8Array, name: string) => new TextDecoder().decode(readZip(bytes).entries.find((e) => e.name === name)!.data);
const main = (bytes: Uint8Array) => part(bytes, 'word/document.xml');
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const table = (m: DocModel) => m.blocks.find((x) => x.type === 'table') as Table;
const cells = (t: Table) => t.rows.map((r) => r.cells.map((c) => c.blocks.map((x) => plainText(x as Paragraph)).join('|')));

const WP = (text: string, pPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const SECT = '<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/></w:sectPr>';
const TC = (text: string, pr = '') => `<w:tc>${pr && `<w:tcPr>${pr}</w:tcPr>`}${WP(text)}</w:tc>`;
const WTBL = (rows: string, cols = 3) => `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(cols)}</w:tblGrid>${rows}</w:tbl>`;
const MERGED = WTBL(`<w:tr>${TC('AB', '<w:gridSpan w:val="2"/>')}${TC('C')}</w:tr><w:tr>${TC('a')}${TC('b')}${TC('c')}</w:tr>`);

describe('a section break is not lost by editing around it', () => {
  const file = () => docx(WP('onetwo', SECT) + WP('next'));

  it('Enter then Backspace', () => {
    const m = open(file(), 'a.docx');
    const second = split(m, paras(m)[0].id, 3);
    join(m, second.id);
    expect(main(save(m))).toContain(SECT);
    expect(paras(open(save(m), 'a.docx')).map(plainText)).toEqual(['onetwo', 'next']);
  });

  it('Backspace at the start of the next section keeps the break between them', () => {
    const m = open(file(), 'a.docx');
    expect(join(m, paras(m)[1].id)).toBeNull();
    expect(main(save(m))).toContain(SECT);
    expect(paras(m).map(plainText)).toEqual(['onetwo', 'next']);
  });

  it('joining the paragraph that carries the break to the one above moves the break with it', () => {
    const m = open(docx(WP('x') + WP('y', SECT) + WP('z')), 'a.docx');
    join(m, paras(m)[1].id);
    const xml = main(save(m));
    expect(xml).toContain(SECT);
    expect(xml.indexOf(SECT)).toBeLessThan(xml.indexOf('>z<'));
    expect(xml).toContain('>x<');
  });

  it('an ODT page style that starts a paragraph is kept, and Enter does not double it', () => {
    const autos = '<style:style style:name="M1" style:family="paragraph" style:parent-style-name="Standard" style:master-page-name="Wide"/>';
    const m = open(odt('<text:p>up</text:p><text:p text:style-name="M1">onetwo</text:p>', autos), 'a.odt');
    split(m, paras(m)[1].id, 3);
    expect(part(save(m), 'content.xml').match(/text:style-name="M1"/g)).toHaveLength(1);
    expect(join(m, paras(m)[1].id)).toBeNull();
  });
});

describe('merged table cells', () => {
  const rows = (m: DocModel) => cells(table(open(save(m), 'a.docx')));

  it('removing a column removes that grid column', () => {
    const m = open(docx(MERGED), 'a.docx');
    removeColumn(table(m), 1);
    expect(rows(m)).toEqual([['AB', 'C'], ['a', 'c']]);
    expect(main(save(m))).not.toContain('gridSpan');
    expect(main(save(m)).match(/<w:gridCol /g)).toHaveLength(2);
  });

  it('adding a column inside a merge widens it, and a new row has the same merges', () => {
    const m = open(docx(MERGED), 'a.docx');
    addColumn(m, table(m), 0);
    expect(rows(m)).toEqual([['AB', 'C'], ['a', '', 'b', 'c']]);
    expect(main(save(m))).toContain('<w:gridSpan w:val="3"/>');
    const k = open(docx(MERGED), 'a.docx');
    addRow(k, table(k), 0);
    expect(main(save(k)).match(/<w:gridSpan w:val="2"\/>/g)).toHaveLength(2);
    expect(rows(k)).toEqual([['AB', 'C'], ['', ''], ['a', 'b', 'c']]);
  });

  const COVER = '<table:covered-table-cell/>';
  const OC = (text: string, at = '') => `<table:table-cell${at}><text:p>${text}</text:p></table:table-cell>`;
  const OTBL = (rows: string) => `<table:table table:name="T"><table:table-column table:number-columns-repeated="3"/>${rows}</table:table>`;
  const OR = (x: string) => `<table:table-row>${x}</table:table-row>`;
  /** How many grid columns each written row holds. */
  const widths = (xml: string) => [...xml.matchAll(/<table:table-row>([\s\S]*?)<\/table:table-row>/g)].map((r) => r[1].match(/<table:(covered-)?table-cell\b/g)!.length);
  const wide = () => odt(OTBL(OR(OC('AB', ' table:number-columns-spanned="2"') + COVER + OC('C')) + OR(OC('a') + OC('b') + OC('c'))));
  const tall = () => odt(OTBL(OR(OC('T', ' table:number-rows-spanned="2"') + OC('B') + OC('C')) + OR(COVER + OC('b') + OC('c'))));

  it('ODT: removing a column by grid, with covered cells', () => {
    const m = open(wide(), 'a.odt');
    removeColumn(table(m), 1);
    expect(cells(table(open(save(m), 'a.odt')))).toEqual([['AB', 'C'], ['a', 'c']]);
    expect(widths(part(save(m), 'content.xml'))).toEqual([2, 2]);
    const k = open(tall(), 'a.odt');
    removeColumn(table(k), 1);
    expect(cells(table(open(save(k), 'a.odt')))).toEqual([['T', 'C'], ['c']]);
  });

  it('ODT: new rows and columns stay square, and a removed row shortens a tall cell', () => {
    for (const work of [(t: Table, m: DocModel) => addRow(m, t, 0), (t: Table, m: DocModel) => addColumn(m, t, 0)]) {
      for (const file of [wide(), tall()]) {
        const m = open(file, 'a.odt');
        work(table(m), m);
        const got = widths(part(save(m), 'content.xml'));
        expect(new Set(got).size, got.join()).toBe(1);
      }
    }
    for (const at of [0, 1]) {
      const m = open(tall(), 'a.odt');
      removeRow(table(m), at);
      const xml = part(save(m), 'content.xml');
      expect(widths(xml)).toEqual([3]);
      expect(xml).not.toContain('covered-table-cell');
      expect(xml).not.toContain('number-rows-spanned');
    }
  });
});

describe('editing one ODT list item', () => {
  const LIST = '<text:list xml:id="l1" text:continue-numbering="true"><text:list-item><text:p>one</text:p><text:p>continuation</text:p></text:list-item><text:list-item text:start-value="10"><text:p>ten</text:p></text:list-item></text:list>';
  const edit = (at: number, text: string) => { const m = open(odt(LIST), 'a.odt'); (paras(m)[at].inlines[0] as { text: string }).text = text; return { m, xml: part(save(m), 'content.xml') }; };

  it('keeps continuation paragraphs, start values and list attributes', () => {
    const { xml } = edit(2, 'TEN');
    expect(xml).toContain('<text:list-item><text:p>one</text:p><text:p>continuation</text:p></text:list-item>');
    expect(xml).toContain('<text:list-item text:start-value="10"><text:p>TEN</text:p></text:list-item>');
    expect(xml).toContain('text:continue-numbering="true"');
    expect(xml).toContain('xml:id="l1"');
  });

  it('Enter in an item with a start value makes a new item without it', () => {
    const { m } = edit(2, 'TEN');
    split(m, paras(m)[2].id, 1);
    const xml = part(save(m), 'content.xml');
    expect(xml.match(/text:start-value="10"/g)).toHaveLength(1);
    expect(xml.match(/<text:list-item[ >]/g)).toHaveLength(3);
  });

  it('keeps other attributes of an edited paragraph', () => {
    const m = open(odt('<text:p text:class-names="Note" text:id="p7">words</text:p>'), 'a.odt');
    (paras(m)[0].inlines[0] as { text: string }).text = 'other';
    expect(part(save(m), 'content.xml')).toContain('<text:p text:class-names="Note" text:id="p7">other</text:p>');
  });
});

describe('refusals in Cantonese carry no English sentence', () => {
  afterEach(() => settings.set({ language: 'en' }));
  const message = (bytes: Uint8Array) => { try { open(bytes, 'x'); return ''; } catch (e) { return (e as Error).message; } };
  const files = () => [
    new Uint8Array(100_000_001),
    writeZip({ mimetype: b('application/vnd.oasis.opendocument.text') }),
    writeZip({ '[Content_Types].xml': b('<Types/>') }),
    docx('<w:p><w:r></w:p>'),
    docx('<w:p><w:r><w:t>&secret;</w:t></w:r></w:p>'),
    docx(`${'<w:sdt>'.repeat(400)}${'</w:sdt>'.repeat(400)}`),
    docx('', { 'word/media/big.bin': new Uint8Array(20_000_000) }),
    docx('').slice(0, 300),
    b('{\\rtf1 {'),
    b('{\\rtf1 unclosed'),
    b('{\\rtf1 \\bin99999 }'),
  ];
  it('in yue', () => {
    settings.set({ language: 'yue' });
    for (const f of files()) {
      const got = message(f);
      expect(got).toMatch(/文件/);
      // What is left in English may only be a file name, a format name or an entity.
      expect(got.replace(/[\w/\[\]]+\.\w+|&\w+;|ZIP64|ZIP|XML|UTF-8/g, ''), got).not.toMatch(/[A-Za-z]{2,}/);
    }
  });
});

describe('one editing surface', () => {
  let editor: Editor, host: HTMLElement, m: DocModel;
  const start = (file = docx(WP('alpha') + WP('beta') + WP('gamma'))) => { host = document.body.appendChild(document.createElement('div')); m = open(file, 'a.docx'); editor = mount(host, m); };
  afterEach(() => { editor.destroy(); host.remove(); getSelection()!.removeAllRanges(); });
  const page = () => host.querySelector<HTMLElement>('.doc-text')!;
  const text = (i: number) => page().querySelector(`[data-id="${paras(m)[i].id}"] span[data-i]`)!.firstChild!;
  const select = (a: Node, ao: number, c: Node = a, co = ao) => { getSelection()!.removeAllRanges(); getSelection()!.setBaseAndExtent(a, ao, c, co); };
  const fire = (inputType: string, data?: string) => { const e = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }); page().dispatchEvent(e); return e.defaultPrevented; };

  it('the page is the only thing that can be edited', () => {
    start();
    expect(page().getAttribute('contenteditable')).toBe('true');
    expect(page().querySelector('[contenteditable="true"]')).toBeNull();
  });

  it('typing over a selection across paragraphs, then undo and typing again', () => {
    start();
    select(text(0), 2, text(2), 3);
    expect(fire('insertText', 'X')).toBe(true);
    expect(paras(m).map(plainText)).toEqual(['alXma']);
    fire('historyUndo');
    expect(paras(m).map(plainText)).toEqual(['alpha', 'beta', 'gamma']);
    fire('insertText', 'Y');
    expect(paras(m).map(plainText)).toEqual(['alYma']);
  });

  it('everything selected from the page itself can be typed over, tables and all', () => {
    start(docx(WP('alpha') + MERGED));
    select(page(), 0, page(), page().childNodes.length);
    fire('insertText', 'z');
    expect(m.blocks.map((x) => x.type)).toEqual(['paragraph']);
    expect(paras(m).map(plainText)).toEqual(['z']);
  });

  it('typed letters stay one piece, with the look of what they replace', () => {
    start(docx('<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>bold</w:t></w:r><w:r><w:t> plain</w:t></w:r></w:p>'));
    select(text(0), 0, text(0), 4);
    fire('insertText', 'B'); fire('insertText', 'C');
    expect(paras(m)[0].inlines.map((i: any) => [i.text, !!i.bold])).toEqual([['BC', true], [' plain', false]]);
  });

  it('Backspace and Delete step over a comment mark, and join at the edges', () => {
    start(docx('<w:p><w:r><w:t>ab</w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t>cd</w:t></w:r></w:p>' + WP('ef')));
    const second = page().querySelector(`[data-id="${paras(m)[0].id}"]`)!.querySelectorAll('span[data-i]')[2].firstChild!;
    select(second, 0);
    fire('deleteContentBackward');
    expect(plainText(paras(m)[0])).toBe('acd');
    expect(paras(m)[0].inlines.some((i) => i.type === 'kept')).toBe(true);
    select(page().querySelector('span[data-i]')!.firstChild!, 1);
    fire('deleteContentForward');
    expect(plainText(paras(m)[0])).toBe('ad');
    select(text(1), 0);
    fire('deleteContentBackward');
    expect(paras(m).map(plainText)).toEqual(['adef']);
  });

  it('copy takes the words of the selection and no list marks', () => {
    start();
    editor.destroy(); host.remove();
    start(docx(WP('alpha') + WP('beta')));
    select(text(0), 3, text(1), 2);
    let got = '';
    const e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (_: string, v: string) => { got = v; } } });
    page().dispatchEvent(e);
    expect(got).toBe('ha\nbe');
  });

  it('input method words are left to the browser and read back', () => {
    start();
    select(text(0), 1, text(1), 1);
    page().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    expect(paras(m).map(plainText)).toEqual(['aeta', 'gamma']);
    expect(fire('insertCompositionText', '你')).toBe(false);
    const at = getSelection()!.getRangeAt(0);
    (at.startContainer as Text).insertData(at.startOffset, '你好');
    page().dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '你好' }));
    expect(paras(m).map(plainText)).toEqual(['a你好eta', 'gamma']);
    fire('historyUndo');
    expect(paras(m).map(plainText)).toEqual(['alpha', 'beta', 'gamma']);
  });
});

describe('nothing is changed that was not asked for', () => {
  it('bold with only a caret leaves the file as it was', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const file = docx(WP('alpha')), m = open(file, 'a.docx'), editor = mount(host, m);
    getSelection()!.setBaseAndExtent(host.querySelector('span[data-i]')!.firstChild!, 2, host.querySelector('span[data-i]')!.firstChild!, 2);
    editor.toggle('bold');
    expect(Array.from(save(m))).toEqual(Array.from(file));
    editor.destroy();
    host.remove();
  });

  it('cut takes the words to the clipboard and out of the page', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const m = open(docx(WP('alpha') + WP('beta')), 'a.docx'), editor = mount(host, m);
    const [x, y] = Array.from(host.querySelectorAll('span[data-i]'), (e) => e.firstChild!);
    getSelection()!.setBaseAndExtent(x, 3, y, 2);
    let got = '';
    const e = new Event('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (_: string, v: string) => { got = v; } } });
    x.parentElement!.dispatchEvent(e);
    expect(got).toBe('ha\nbe');
    expect(paras(m).map(plainText)).toEqual(['alpta']);
    editor.destroy();
    host.remove();
  });

  it('an ODT row made from a merged one does not copy the words hidden under the merge', () => {
    const row = '<table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>AB</text:p></table:table-cell><table:covered-table-cell><text:p>hidden</text:p></table:covered-table-cell></table:table-row>';
    const m = open(odt(`<table:table>${'<table:table-column table:number-columns-repeated="2"/>'}${row}</table:table>`), 'a.odt');
    addRow(m, table(m), 0);
    expect(part(save(m), 'content.xml').match(/hidden/g)).toHaveLength(1);
  });

  it('a DOCX row added inside a tall merged cell stays part of the merge', () => {
    const tc = (t: string, pr = '') => `<w:tc><w:tcPr>${pr}</w:tcPr>${WP(t)}</w:tc>`;
    const m = open(docx(`<w:tbl><w:tr>${tc('tall', '<w:vMerge w:val="restart"/>')}${tc('a')}</w:tr><w:tr>${tc('', '<w:vMerge/>')}${tc('b')}</w:tr></w:tbl>`), 'a.docx');
    addRow(m, table(m), 0);
    const rows = part(save(m), 'word/document.xml').split('<w:tr>').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain('<w:vMerge/>');
    expect(rows[1]).not.toContain('restart');
    expect(rows[2]).toContain('<w:vMerge/>');
    expect(rows[2]).not.toContain('restart');
  });
});
