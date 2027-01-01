// What an edit must never lose: the rest of a paragraph style, content controls around rows and cells, marks between
// paragraphs, and the other copies of a repeated cell.
import { describe, it, expect } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, split, join, plainText, addRow, addColumn, removeRow, removeColumn, mount, DocModel, Paragraph, Table } from '../src/docs/text';
import { readZip } from '../src/docs/text/zip';

const b = (s: string) => new TextEncoder().encode(s);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const docx = (body: string) => writeZip({
  '[Content_Types].xml': b('<Types><Default Extension="xml" ContentType="application/xml"/></Types>'),
  'word/document.xml': b(`<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
});
const n = (x: string) => `urn:oasis:names:tc:opendocument:xmlns:${x}`;
const NS = `xmlns:office="${n('office:1.0')}" xmlns:text="${n('text:1.0')}" xmlns:style="${n('style:1.0')}" xmlns:table="${n('table:1.0')}" xmlns:fo="${n('xsl-fo-compatible:1.0')}"`;
const odt = (body: string, autos = '', styles = '') => writeZip({
  mimetype: b('application/vnd.oasis.opendocument.text'),
  'content.xml': b(`<office:document-content ${NS}><office:automatic-styles>${autos}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  ...(styles && { 'styles.xml': b(`<office:document-styles ${NS}><office:styles>${styles}</office:styles></office:document-styles>`) }),
});
const part = (bytes: Uint8Array, name: string) => new TextDecoder().decode(readZip(bytes).entries.find((e) => e.name === name)!.data);
const main = (bytes: Uint8Array) => part(bytes, 'word/document.xml');
const content = (m: DocModel) => part(save(m), 'content.xml');
const paras = (m: DocModel) => m.blocks.filter((x): x is Paragraph => x.type === 'paragraph');
const table = (m: DocModel) => m.blocks.find((x) => x.type === 'table') as Table;
const cells = (t: Table) => t.rows.map((r) => r.cells.map((c) => c.blocks.map((x) => (x.type === 'paragraph' ? plainText(x) : x.type === 'kept' ? x.text : '')).join('|')));
const type = (t: Table, row: number, cell: number, text: string) => { (t.rows[row].cells[cell].blocks[0] as Paragraph).inlines = [{ type: 'text', text }]; };

describe('a restyled ODT paragraph keeps the rest of its style', () => {
  const TABS = '<style:tab-stops><style:tab-stop style:position="5cm"/></style:tab-stops>';
  const M1 = `<style:style style:name="M1" style:family="paragraph" style:parent-style-name="Standard" style:master-page-name="Landscape" style:list-style-name="L9"><style:paragraph-properties fo:margin-left="1cm">${TABS}</style:paragraph-properties><style:text-properties fo:color="#ff0000"/><style:map style:condition="x" style:apply-style-name="y"/></style:style>`;
  const file = () => odt('<text:p>up</text:p><text:p text:style-name="M1">onetwo</text:p>', M1);
  /** The style the paragraph with `words` points at after saving. */
  const styleOf = (xml: string, words: string) => {
    const name = new RegExp(`<text:[ph] text:style-name="([^"]+)"[^<>]*>${words}<`).exec(xml)![1];
    return new RegExp(`<style:style style:name="${name}"[^<>]*?(/>|>[\\s\\S]*?</style:style>)`).exec(xml)![0];
  };
  const whole = (style: string) => {
    for (const x of ['style:master-page-name="Landscape"', 'style:list-style-name="L9"', 'fo:margin-left="1cm"', TABS, 'fo:color="#ff0000"', '<style:map style:condition="x" style:apply-style-name="y"/>']) expect(style).toContain(x);
  };

  for (const [what, change] of [['alignment', { align: 'center' }], ['a page break before', { pageBreakBefore: true }], ['a heading', { heading: 2 }]] as const) {
    it(`when ${what} changes`, () => {
      const m = open(file(), 'a.odt');
      Object.assign(paras(m)[1], change);
      whole(styleOf(content(m), 'onetwo'));
    });
  }

  it('the second half of a split does not start the page style again but keeps the tab stops', () => {
    const m = open(file(), 'a.odt');
    split(m, paras(m)[1].id, 3);
    const style = styleOf(content(m), 'two');
    expect(style).not.toContain('master-page-name');
    expect(style).toContain(TABS);
  });

  it('a page style named by a common style stays when the paragraph becomes a heading', () => {
    const m = open(odt('<text:p text:style-name="Cover">t</text:p>', '', '<style:style style:name="Cover" style:family="paragraph" style:master-page-name="First"/>'), 'a.odt');
    paras(m)[0].heading = 1;
    expect(styleOf(content(m), 't')).toContain('style:master-page-name="First"');
  });

  it('a column break before is not removed by an alignment change', () => {
    const m = open(odt('<text:p text:style-name="C">t</text:p>', '<style:style style:name="C" style:family="paragraph"><style:paragraph-properties fo:break-before="column"/></style:style>'), 'a.odt');
    paras(m)[0].align = 'right';
    expect(styleOf(content(m), 't')).toContain('fo:break-before="column"');
  });
});

const WP = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const TC = (text: string) => `<w:tc>${WP(text)}</w:tc>`;
const TR = (x: string) => `<w:tr>${x}</w:tr>`;
const SDT = (x: string, id = 1) => `<w:sdt><w:sdtPr><w:id w:val="${id}"/></w:sdtPr><w:sdtContent>${x}</w:sdtContent></w:sdt>`;
const WTBL = (rows: string, cols = 2) => `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(cols)}</w:tblGrid>${rows}</w:tbl>`;
const CUSTOM = (x: string) => `<w:customXml w:element="e"><w:customXmlPr/>${x}</w:customXml>`;

describe('content controls are kept at every level', () => {
  const ROWS = SDT(TR(SDT(TC('SECRETROW'), 2) + SDT(TC('second'), 3)), 1);
  const CELLS = TR(SDT(TC('SECRETCELL'), 4) + SDT(TC('other'), 5));
  const DEEP = SDT(SDT(TR(TC('deepa') + TC('deepb')), 7), 6);
  const CUST = CUSTOM(TR(CUSTOM(TC('custa')) + TC('custb')));
  const file = () => docx(WTBL(TR(TC('x') + TC('y')) + ROWS + CELLS + DEEP + CUST) + WP('end'));
  const all = [ROWS, CELLS, DEEP, CUST];

  it('around rows and cells, when another cell is edited', () => {
    const m = open(file(), 'a.docx');
    expect(cells(table(m))).toEqual([['x', 'y'], ['SECRETROW', 'second'], ['SECRETCELL', 'other'], ['deepa', 'deepb'], ['custa', 'custb']]);
    type(table(m), 0, 0, 'changed');
    const xml = main(save(m));
    expect(xml).toContain('changed');
    for (const x of all) expect(xml).toContain(x);
  });

  it('when the words inside one are edited', () => {
    const m = open(file(), 'a.docx');
    type(table(m), 1, 0, 'NEW');
    const xml = main(save(m));
    expect(xml).toContain(ROWS.replace('<w:r><w:t>SECRETROW</w:t></w:r>', '<w:r><w:t xml:space="preserve">NEW</w:t></w:r>'));
    for (const x of [CELLS, DEEP, CUST]) expect(xml).toContain(x);
  });

  it('when rows and columns are added and removed elsewhere', () => {
    for (const work of [(t: Table, m: DocModel) => addRow(m, t, 0), (t: Table, m: DocModel) => addRow(m, t, 2), (t: Table) => removeRow(t, 0)]) {
      const m = open(file(), 'a.docx');
      work(table(m), m);
      const xml = main(save(m));
      for (const x of all) expect(xml).toContain(x);
    }
    for (const work of [(t: Table, m: DocModel) => addColumn(m, t, 0), (t: Table, m: DocModel) => addColumn(m, t, 1)]) {
      const m = open(file(), 'a.docx');
      work(table(m), m);
      const xml = main(save(m));
      for (const words of ['SECRETROW', 'SECRETCELL', 'deepa', 'custa']) expect(xml).toContain(words);
      expect(xml.match(/<w:sdt>/g)).toHaveLength(7);
      expect(xml.match(/<w:customXml /g)).toHaveLength(2);
    }
    const m = open(file(), 'a.docx');
    removeColumn(table(m), 1);
    expect(cells(table(open(save(m), 'a.docx'))).map((r) => r[0])).toEqual(['x', 'SECRETROW', 'SECRETCELL', 'deepa', 'custa']);
  });

  it('a row holding only something this editor cannot read is not dropped', () => {
    const odd = TR(`<mc:AlternateContent xmlns:mc="m">${TC('HIDDEN')}</mc:AlternateContent>`);
    const m = open(docx(WTBL(TR(TC('x') + TC('y')) + odd)), 'a.docx');
    type(table(m), 0, 0, 'changed');
    expect(main(save(m))).toContain(odd);
  });

  it('around a whole table, a paragraph and the last paragraph of a cell', () => {
    const inner = SDT(WP('in cell'), 8);
    const outer = SDT(WTBL(TR(TC('a') + TC('b'))), 9);
    const m = open(docx(outer + SDT(WP('para'), 10) + WTBL(TR(`<w:tc>${inner}</w:tc>` + TC('n')), 2)), 'a.docx');
    type(table(m), 0, 1, 'changed');
    const xml = main(save(m));
    expect(xml).toContain(outer + SDT(WP('para'), 10));
    expect(xml).toContain(`<w:tc>${inner}</w:tc>`);
  });

  it('selecting everything and typing does not take a table with a control away', () => {
    const m = open(docx(WP('a') + WTBL(CELLS) + WP('z')), 'a.docx');
    const host = document.body.appendChild(document.createElement('div'));
    const editor = mount(host, m), page = host.firstChild as HTMLElement;
    getSelection()!.selectAllChildren(page);
    page.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
    expect(main(save(m)).match(/<w:sdt>/g)).toHaveLength(2);
    editor.destroy();
    host.remove();
  });
});

describe('marks between paragraphs', () => {
  const END = '<w:bookmarkEnd w:id="0"/>';
  const file = () => docx(`<w:p><w:bookmarkStart w:id="0" w:name="b"/><w:r><w:t>one</w:t></w:r></w:p>${END}${WP('two')}`);

  it('do not stop Backspace, and are kept', () => {
    const m = open(file(), 'a.docx');
    expect(join(m, paras(m)[1].id)).not.toBeNull();
    expect(paras(m).map(plainText)).toEqual(['onetwo']);
    expect(main(save(m))).toContain(END);
  });

  it('are kept when an empty paragraph above is taken away, and after Enter', () => {
    const m = open(docx(`${END}<w:p/>${END.replace('0', '1')}${WP('two')}`), 'a.docx');
    join(m, paras(m)[1].id);
    expect(main(save(m))).toContain(END + END.replace('0', '1'));
    const k = open(file(), 'a.docx');
    split(k, paras(k)[1].id, 1);
    expect(main(save(k)).indexOf(END)).toBeLessThan(main(save(k)).indexOf('>t<'));
  });

  it('at the end of a cell are kept', () => {
    const m = open(docx(WTBL(TR(`<w:tc>${WP('a')}${END}</w:tc>` + TC('b')))), 'a.docx');
    type(table(m), 0, 0, 'changed');
    expect(main(save(m))).toContain(END);
  });
});

describe('repeated ODT cells and rows', () => {
  const OC = (text: string, at = '') => `<table:table-cell${at}><text:p>${text}</text:p></table:table-cell>`;
  const OTBL = (rows: string) => `<table:table table:name="T"><table:table-column table:number-columns-repeated="3"/>${rows}</table:table>`;
  const OR = (x: string, at = '') => `<table:table-row${at}>${x}</table:table-row>`;

  it('typing in one repeat of a cell writes only that one', () => {
    const file = odt(OTBL(OR(OC('', ' table:number-columns-repeated="3"'))));
    const m = open(file, 'a.odt');
    expect(table(m).rows[0].cells).toHaveLength(3);
    type(table(m), 0, 1, 'hi');
    expect(cells(table(open(save(m), 'a.odt')))).toEqual([['', 'hi', '']]);
  });

  it('typing in one repeat of a row writes only that one', () => {
    const m = open(odt(OTBL(OR(OC('r') + OC('s') + OC('t'), ' table:number-rows-repeated="3"'))), 'a.odt');
    expect(table(m).rows).toHaveLength(3);
    type(table(m), 1, 0, 'hi');
    expect(cells(table(open(save(m), 'a.odt'))).map((r) => r[0])).toEqual(['r', 'hi', 'r']);
  });

  it('a row repeated more often than can be written out keeps its count', () => {
    const many = ' table:number-rows-repeated="1048576"';
    const m = open(odt('<text:p>up</text:p>' + OTBL(OR(OC('r'), many))), 'a.odt');
    paras(m)[0].inlines = [{ type: 'text', text: 'changed' }];
    expect(table(m)).toBeUndefined();
    expect(content(m)).toContain(many);
  });
});

describe('selecting across a table in the page', () => {
  const drop = (inside: string) => {
    const m = open(docx(WP('up') + WTBL(TR(`<w:tc><w:p>${inside}<w:r><w:t>x</w:t></w:r></w:p></w:tc>`)) + WP('down')), 'a.docx');
    const box = document.body.appendChild(document.createElement('div')), editor = mount(box, m), page = box.firstChild as HTMLElement;
    getSelection()!.selectAllChildren(page);
    page.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
    editor.destroy(); box.remove();
    return main(save(m));
  };

  it('takes a table away even when it holds a bookmark', () => {
    expect(drop('<w:bookmarkStart w:id="3" w:name="_x"/><w:bookmarkEnd w:id="3"/>')).not.toContain('<w:tbl>');
  });

  it('empties a table that holds a content control and keeps the control', () => {
    const out = drop('<w:sdt><w:sdtContent><w:r><w:t>held</w:t></w:r></w:sdtContent></w:sdt>');
    expect(out).toContain('<w:tbl>');
    expect(out).toContain('<w:sdt>');
  });
});

describe('a press on a part that cannot be changed', () => {
  const COMMENT = '<w:r><w:t>ab</w:t></w:r><w:r><w:commentReference w:id="1"/></w:r><w:r><w:t>cd</w:t></w:r>';
  const DATE = '<w:r><w:t>ab</w:t></w:r><w:sdt><w:sdtPr><w:date/></w:sdtPr><w:sdtContent><w:r><w:t>2026-12-31</w:t></w:r></w:sdtContent></w:sdt><w:r><w:t>cd</w:t></w:r>';
  const press = (body: string, pick: string, x: number, y: number) => {
    const host = document.body.appendChild(document.createElement('div')), m = open(docx(body), 'a.docx'), ed = mount(host, m), page = host.querySelector<HTMLElement>('.doc-text')!;
    const kept = page.querySelector<HTMLElement>(pick)!, r = { left: 100, right: 200, top: 10, bottom: 30, width: 100, height: 20 } as DOMRect;
    kept.getClientRects = () => [r] as unknown as DOMRectList; kept.getBoundingClientRect = () => r;
    page.focus(); getSelection()!.setBaseAndExtent(kept.firstChild ?? kept, 0, kept.firstChild ?? kept, 0);
    kept.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
    // A browser tells the page of typing only where its caret can stand.
    const at = getSelection()!.anchorNode!, held = (at.nodeType === 3 ? at.parentElement! : at as HTMLElement).closest('[contenteditable]')!.getAttribute('contenteditable') === 'false';
    if (!held) page.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'Z', bubbles: true, cancelable: true }));
    const out = paras(m).map((p) => p.inlines.map((i) => (i.type === 'text' ? i.text : '#')).join('')); ed.destroy(); host.remove();
    return out;
  };
  it.each([['a comment', COMMENT], ['a date', DATE]])('puts the caret at the nearer side of %s', (_, inner) => {
    expect(press(`<w:p>${inner}</w:p>`, '[data-atom]', 110, 20)).toEqual(['abZ#cd']);
    expect(press(`<w:p>${inner}</w:p>`, '[data-atom]', 190, 20)).toEqual(['ab#Zcd']);
  });
  it('goes to the line before or after one that is a block of its own', () => {
    const body = '<w:p><w:r><w:t>up</w:t></w:r></w:p><w:customXml w:element="x"><w:p><w:r><w:t>kept</w:t></w:r></w:p></w:customXml><w:p><w:r><w:t>down</w:t></w:r></w:p>';
    expect(press(body, 'div.doc-kept', 150, 12)).toEqual(['upZ', 'down']);
    expect(press(body, 'div.doc-kept', 150, 28)).toEqual(['up', 'Zdown']);
  });
});
