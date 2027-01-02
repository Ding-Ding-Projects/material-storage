import { describe, it, expect, afterEach } from 'vitest';
import { settings } from '../src/settings';
import { open, draw, save, mount, plainText, type Deck, type Item } from '../src/docs/slides';
import { readZip } from '../src/tools/convert/archive';
import { parseXml, writeXml } from '../src/docs/slides/xml';
import { b, t, PNG, pptx, pptxParts, odp, odpParts } from './docs-slides-fixtures';

const box = (deck: Deck, id: string, slide = 0) => deck.slide(slide).items.find((i) => i.id === id)!;
const where = (i: Item) => [i.x, i.y, i.w, i.h].map((v) => Math.round(v * 10) / 10);
/** Every part but the named ones is the same, byte for byte. */
function same(before: Record<string, Uint8Array>, deck: Deck, except: string[] = []) {
  const after = readZip(save(deck));
  for (const [name, data] of Object.entries(before)) if (!except.includes(name)) expect(Array.from(after[name] ?? []), name).toEqual(Array.from(data));
  return after;
}

describe('the XML reader', () => {
  it('writes back exactly what it read', () => {
    const s = '\ufeff<?xml version="1.0"?>\r\n<!-- a --><r xmlns="u" a = "1&amp;2"\n b=\'"\'><e /><f></f ><![CDATA[<x>]]> t &lt; &#x4F60;</r>\n';
    expect(writeXml(parseXml(s))).toBe(s);
  });
  it('refuses document types, entities of its own, bad nesting and depth', () => {
    expect(() => parseXml('<!DOCTYPE r [<!ENTITY a "aaaa">]><r>&a;</r>')).toThrow(/document type/);
    expect(() => parseXml('<r>&nope;</r>')).toThrow(/entity/);
    expect(() => parseXml('<r><a></r></a>')).toThrow(/pair/);
    expect(() => parseXml('<a>'.repeat(500) + '</a>'.repeat(500))).toThrow(/deeply/);
  });
});

describe('pptx', () => {
  it('takes places and looks from the layout, the master and the theme', () => {
    const deck = open(pptx(), 'a.pptx');
    expect([deck.kind, deck.count, deck.width, deck.height, deck.hasMacros]).toEqual(['pptx', 2, 720, 540, true]);
    const slide = deck.slide(0);
    const title = box(deck, '2'), body = box(deck, '3');
    expect(where(title)).toEqual([40, 20, 640, 80]);
    expect(where(body)).toEqual([60, 140, 600, 300]);
    expect(title.text![0]).toMatchObject({ align: 'center' });
    expect(title.text![0].runs[1]).toMatchObject({ text: 'World', bold: true, size: 40, color: '#336699', font: 'Head Face' });
    expect(body.text![0]).toMatchObject({ bullet: '•' });
    expect(body.text![1].runs[0]).toMatchObject({ text: 'Second & last', size: 24, color: '#111111', font: 'Body Face' });
    expect(slide.background).toEqual({ color: '#fefefe' });
    expect(slide.behind.map((i) => i.name)).toEqual(['Stripe']);
    expect(slide.behind[0].fill).toEqual({ color: '#993366' });
    expect(slide.items.map((i) => i.kind)).toEqual(['text', 'text', 'picture', 'unknown', 'table']);
    expect(box(deck, '5')).toMatchObject({ label: 'chart', name: 'Sales' });
    expect(slide.extras).toEqual(['transition']);
    expect(deck.layouts().map((l) => l.name)).toEqual(['Title and Content']);
  });

  it('draws without loading or running anything', () => {
    const deck = open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(t(p['ppt/slides/slide1.xml']).replace('Hello ', '&lt;img src=x onerror=alert(1)&gt;')); }));
    const svg = draw(deck, 0);
    expect(svg.querySelector('img, script, a')).toBeNull();
    expect(svg.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(svg.textContent).toContain('Chart: Sales');
    for (const e of svg.querySelectorAll('[href]')) expect(e.getAttribute('href')).toMatch(/^(data:image\/png;base64,|#ms-slide-)/);
    expect(svg.querySelectorAll('[data-id]')).toHaveLength(5);
  });

  it('saves an unopened and an undone deck with every part as it was', () => {
    const parts = pptxParts();
    const deck = open(pptx());
    same(parts, deck);
    deck.run({ type: 'move', slide: 0, id: '2', x: 1, y: 2 });
    deck.run({ type: 'deleteSlide', slide: 1 });
    deck.run({ type: 'notes', slide: 0, text: 'Remember' });
    while (deck.undo());
    expect(Object.keys(same(parts, deck)).sort()).toEqual(Object.keys(parts).sort());
    expect(deck.canRedo).toBe(true);
    while (deck.redo());
    expect([deck.count, deck.slide(0).notes, box(deck, '2').x]).toEqual([1, 'Remember', 1]);
  });

  it('edits text and keeps the look of what was not touched', () => {
    const parts = pptxParts();
    const deck = open(pptx());
    deck.run({ type: 'text', slide: 0, id: '2', text: 'Hello brave World' });
    deck.run({ type: 'format', slide: 0, id: '2', format: { italic: true, color: '#ff0000', size: 30, font: 'Mono "x"' }, range: [6, 11] });
    deck.run({ type: 'text', slide: 0, id: '3', text: 'First\nMiddle <&>\nSecond & last' });
    deck.run({ type: 'paragraph', slide: 0, id: '3', align: 'right', range: [0, 2] });
    const again = open(save(deck));
    const runs = box(again, '2').text![0].runs;
    expect(runs.map((r) => r.text)).toEqual(['Hello ', 'brave', ' ', 'World']);
    expect(runs[1]).toMatchObject({ italic: true, color: '#ff0000', size: 30 });
    expect(runs[3]).toMatchObject({ bold: true, italic: false, size: 40 });
    expect(plainText(box(again, '3').text)).toBe('First\nMiddle <&>\nSecond & last');
    expect(box(again, '3').text!.map((p) => p.align)).toEqual(['right', 'left', 'left']);
    const after = same(parts, deck, ['ppt/slides/slide1.xml']);
    // Inside the edited slide, what nobody touched is still written the same way.
    expect(t(after['ppt/slides/slide1.xml'])).toContain('<p:transition spd="slow"><p:fade/></p:transition>');
    deck.run({ type: 'text', slide: 0, id: '6', cell: [0, 1], text: 'B1' });
    expect(plainText(box(deck, '6').cells![0][1].text)).toBe('B1');
  });

  it('moves, sizes, turns and orders boxes, and adds and deletes them', () => {
    const deck = open(pptx());
    deck.run({ type: 'move', slide: 0, id: '2', x: 100, y: 50 });
    deck.run({ type: 'resize', slide: 0, id: '6', w: 400, h: 80 });
    deck.run({ type: 'rotate', slide: 0, id: '4', angle: -90 });
    const text = deck.run({ type: 'addText', slide: 0, box: { x: 1, y: 2, w: 100, h: 30 }, text: 'New\nbox' }).id!;
    const shape = deck.run({ type: 'addShape', slide: 0, shape: 'ellipse', box: { x: 5, y: 5, w: 50, h: 50 }, fill: '#00ff00' }).id!;
    const pic = deck.run({ type: 'addPicture', slide: 0, box: { x: 9, y: 9, w: 10, h: 10 }, bytes: PNG }).id!;
    deck.run({ type: 'order', slide: 0, id: pic, to: 'back' });
    deck.run({ type: 'delete', slide: 0, id: '5' });
    const again = open(save(deck));
    expect(where(box(again, '2'))).toEqual([100, 50, 640, 80]);
    expect(box(again, '6').cols).toEqual([200, 200]);
    expect(box(again, '4').rot).toBe(270);
    expect(plainText(box(again, text).text)).toBe('New\nbox');
    expect(box(again, shape)).toMatchObject({ shape: 'ellipse', fill: { color: '#00ff00' } });
    expect(again.slide(0).items[0].id).toBe(pic);
    expect(again.picture(box(again, pic).picture!)).toMatch(/^data:image\/png/);
    // The deleted chart left the file with its box.
    expect(readZip(save(deck))['ppt/charts/chart1.xml']).toBeUndefined();
    expect(() => deck.run({ type: 'addPicture', slide: 0, box: { x: 0, y: 0, w: 1, h: 1 }, bytes: b('<svg/>') })).toThrow(/Only/);
    expect(() => deck.run({ type: 'move', slide: 0, id: 'nothing', x: 0, y: 0 })).toThrow(/not on the slide/);
  });

  it('adds, copies, moves and deletes slides, writes notes and backgrounds', () => {
    const parts = pptxParts();
    const deck = open(pptx());
    expect(deck.run({ type: 'addSlide', at: 2 }).slide).toBe(2);
    expect(deck.slide(2).items.map((i) => [i.placeholder, i.x])).toEqual([['title', 40], ['obj', 60]]);
    deck.run({ type: 'notes', slide: 0, text: 'One\nTwo' });
    deck.run({ type: 'copySlide', slide: 0 });
    deck.run({ type: 'notes', slide: 1, text: 'Changed' });
    deck.run({ type: 'background', slide: 1, color: '#123456' });
    deck.run({ type: 'background', slide: 3, picture: PNG });
    deck.run({ type: 'moveSlide', slide: 3, to: 0 });
    let again = open(save(deck));
    expect(again.count).toBe(4);
    expect(again.slide(0).background).toHaveProperty('picture');
    expect([again.slide(1).notes, again.slide(2).notes]).toEqual(['One\nTwo', 'Changed']);
    expect(again.slide(2).background).toEqual({ color: '#123456' });
    expect(again.slide(3).name).toBe('Untouched');
    const files = same(parts, deck, ['[Content_Types].xml', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels', 'ppt/slides/_rels/slide1.xml.rels']);
    // The copied chart is a part of its own.
    expect(t(files['ppt/charts/chart2.xml'])).toBe(t(parts['ppt/charts/chart1.xml']));
    deck.run({ type: 'deleteSlide', slide: 2 });
    deck.run({ type: 'background', slide: 1 });
    again = open(save(deck));
    expect(again.count).toBe(3);
    expect(Object.keys(readZip(save(deck))).filter((n) => /chart\d\.xml$|notesSlide\d\.xml$/.test(n)).sort()).toEqual(['ppt/charts/chart1.xml', 'ppt/notesSlides/notesSlide1.xml']);
  });
});

describe('odp', () => {
  it('reads places, looks, notes and the master', () => {
    const deck = open(odp(), 'a.odp');
    expect([deck.kind, deck.count, Math.round(deck.width), Math.round(deck.height)]).toEqual(['odp', 2, 794, 595]);
    const s = deck.slide(0);
    expect(s.items.map((i) => i.kind)).toEqual(['text', 'shape', 'picture']);
    expect(where(s.items[0])).toEqual([56.7, 28.3, 680.3, 85]);
    expect(s.items[0].text![0].runs).toMatchObject([{ text: 'Hello ', size: 36, color: '#336699' }, { text: 'World', bold: true }]);
    expect(s.items[1].shape).toBe('ellipse');
    expect(s.notes).toBe('Say  hi');
    expect(s.background).toEqual({ color: '#eeeeee' });
    expect(s.behind).toHaveLength(1);
    expect(draw(deck, 0).textContent).toContain('Hello World');
  });

  it('edits, saves and keeps the other slide as it was written', () => {
    const parts = odpParts();
    const deck = open(odp());
    same(parts, deck);
    const [title, shape, picture] = deck.slide(0).items.map((i) => i.id);
    deck.run({ type: 'text', slide: 0, id: title, text: 'Hello big World\n  two' });
    deck.run({ type: 'format', slide: 0, id: title, format: { italic: true }, range: [6, 9] });
    deck.run({ type: 'paragraph', slide: 0, id: title, align: 'center' });
    deck.run({ type: 'move', slide: 0, id: shape, x: 100, y: 120 });
    deck.run({ type: 'rotate', slide: 0, id: shape, angle: 30 });
    deck.run({ type: 'order', slide: 0, id: picture, to: 'back' });
    deck.run({ type: 'notes', slide: 0, text: 'New notes' });
    const added = deck.run({ type: 'addShape', slide: 0, shape: 'diamond', box: { x: 10, y: 10, w: 20, h: 20 }, fill: '#ff0000' }).id!;
    deck.run({ type: 'background', slide: 0, color: '#000080' });
    let again = open(save(deck));
    const s = again.slide(0);
    expect(plainText(box(again, title).text)).toBe('Hello big World\n  two');
    expect(box(again, title).text![0].runs.map((r) => [r.text, !!r.italic, !!r.bold])).toEqual([['Hello ', false, false], ['big', true, false], [' ', false, false], ['World', false, true]]);
    expect(box(again, title).text![0].align).toBe('center');
    expect(where(box(again, shape))).toEqual([100, 120, 113.4, 56.7]);
    expect(Math.round(box(again, shape).rot)).toBe(30);
    expect(s.items[0].id).toBe(picture);
    expect(box(again, added)).toMatchObject({ shape: 'diamond', fill: { color: '#ff0000' } });
    expect([s.notes, s.background]).toEqual(['New notes', { color: '#000080' }]);
    const content = t(same(parts, deck, ['content.xml'])['content.xml']);
    const untouched = t(parts['content.xml']).match(/<draw:page draw:name="two".*?<\/draw:page>/)![0];
    expect(content).toContain(untouched);

    deck.run({ type: 'copySlide', slide: 0 });
    deck.run({ type: 'addSlide', at: 3 });
    deck.run({ type: 'moveSlide', slide: 3, to: 0 });
    deck.run({ type: 'delete', slide: 1, id: picture });
    again = open(save(deck));
    expect(again.count).toBe(4);
    expect(again.slide(0).items.map((i) => i.placeholder)).toEqual(['title']);
    // The copy still shows the picture, so it stays.
    expect(Array.from(readZip(save(deck))['Pictures/a.png'])).toEqual(Array.from(PNG));
    deck.run({ type: 'deleteSlide', slide: 2 });
    expect(readZip(save(deck))['Pictures/a.png']).toBeUndefined();
    while (deck.undo());
    same(parts, deck);
  });
});

describe('hostile files', () => {
  it('are refused', () => {
    expect(() => open(b('not a file'))).toThrow();
    expect(() => open(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/password/);
    expect(() => open(pptx((p) => { p['../evil.xml'] = b('<a/>'); }))).toThrow(/unsafe/);
    const bomb = '<?xml version="1.0"?><!DOCTYPE p [<!ENTITY x SYSTEM "file:///etc/passwd">]><p>&x;</p>';
    expect(() => open(pptx((p) => { p['ppt/presentation.xml'] = b(bomb); }))).toThrow(/document type/);
    expect(() => open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(bomb); }))).toThrow(/document type/);
    expect(() => open(odp((p) => { p['content.xml'] = b(bomb); }))).toThrow(/document type/);
    expect(() => open(odp((p) => { p['META-INF/manifest.xml'] = b('<m:manifest xmlns:m="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><m:file-entry><m:encryption-data/></m:file-entry></m:manifest>'); }))).toThrow(/password/);
    expect(() => open(odp((p) => { p.mimetype = b('application/vnd.oasis.opendocument.text'); }))).toThrow(/not a presentation/);
    // A list of files that claims far more than it holds is refused before anything is unpacked.
    const zip = pptx();
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = 0; i + 4 < zip.length; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 600_000_000, true); break; }
    expect(() => open(zip)).toThrow(/damaged/);
  });
});

describe('odd names', () => {
  it('are not taken for names of the program itself', () => {
    const deck = open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(t(p['ppt/slides/slide1.xml']).replace('</a:xfrm></p:spPr></p:pic>', '</a:xfrm><a:prstGeom prst="constructor"/></p:spPr></p:pic><p:sp><p:nvSpPr><p:cNvPr id="20" name="x"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:prstGeom prst="constructor"/></p:spPr></p:sp>')); }));
    expect(() => draw(deck, 0)).not.toThrow();
  });
});

describe('the stage', () => {
  it('shows a slide, drags, types and undoes, and does nothing when read only', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const deck = open(pptx());
    let changes = 0;
    const stage = mount(host, deck, { onChange: () => changes++ });
    const root = host.firstElementChild as HTMLElement;
    const point = (type: string, target: Element | Window, x: number, y: number) => target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
    const press = (key: string, more: KeyboardEventInit = {}) => root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
    point('pointerdown', host.querySelector('[data-id="2"] rect')!, 100, 40);
    expect(stage.selected).toBe('2');
    expect(root.querySelector('[data-kept]')!.textContent).toContain('Transition');
    point('pointermove', window, 130, 60);
    point('pointerup', window, 130, 60);
    expect([box(deck, '2').x, box(deck, '2').y]).toEqual([70, 40]);
    press('F2');
    const area = host.querySelector('textarea')!;
    area.value = 'Typed';
    area.dispatchEvent(new FocusEvent('blur'));
    expect(plainText(box(deck, '2').text)).toBe('Typed');
    press('z', { ctrlKey: true });
    press('Delete');
    expect(deck.slide(0).items).toHaveLength(4);
    expect(changes).toBe(4);
    press('PageDown');
    expect(stage.index).toBe(1);
    stage.destroy();
    expect(host.children).toHaveLength(0);

    const locked = mount(host, deck, { readOnly: true });
    const before = save(deck).length;
    point('pointerdown', host.querySelector('[data-id="3"] rect')!, 0, 0);
    (host.firstElementChild as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(host.querySelector('[data-handle]')).toBeNull();
    expect(locked.run({ type: 'deleteSlide', slide: 0 })).toBeUndefined();
    expect(save(deck).length).toBe(before);
    locked.destroy();
    host.remove();
  });
});

describe('groups, tables and animations', () => {
  it('moves a pptx group as a whole and takes a deleted box out of the animations', () => {
    const extra = '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="30" name="Pair"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2540000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="1270000"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="31" name="In"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/></a:xfrm></p:spPr></p:sp></p:grpSp></p:spTree>';
    const effect = (id: number) => `<p:par><p:cTn id="${id}" presetClass="entr"><p:childTnLst><p:set><p:cBhvr><p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par>`;
    const deck = open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(t(p['ppt/slides/slide1.xml']).replace('</p:spTree>', extra).replace('</p:sld>', `<p:timing><p:tnLst><p:par><p:cTn id="1"><p:childTnLst>${effect(30)}${effect(4)}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`)); }));
    expect(box(deck, '30').children![0]).toMatchObject({ w: 200, h: 100 });
    deck.run({ type: 'move', slide: 0, id: '30', x: 10, y: 10 });
    expect(box(deck, '30').children![0]).toMatchObject({ x: 10, y: 10, w: 200 });
    expect(() => deck.run({ type: 'move', slide: 0, id: '31', x: 0, y: 0 })).toThrow(/group/);
    deck.run({ type: 'delete', slide: 0, id: '30' });
    let xml = t(readZip(save(deck))['ppt/slides/slide1.xml']);
    expect(xml).not.toContain('spid="30"');
    expect(xml).toContain('spid="4"');
    deck.run({ type: 'delete', slide: 0, id: '4' });
    xml = t(readZip(save(deck))['ppt/slides/slide1.xml']);
    expect(xml).not.toContain('<p:timing');
    expect(readZip(save(deck))['ppt/media/image1.png']).toBeUndefined();
  });

  it('reads and edits an odp table, names a chart and moves a group', () => {
    const extra = '<draw:frame svg:x="1cm" svg:y="1cm" svg:width="8cm" svg:height="2cm"><table:table><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell/></table:table-row></table:table></draw:frame><draw:frame draw:name="Totals" svg:x="1cm" svg:y="1cm" svg:width="2cm" svg:height="2cm"><draw:object xlink:href="./Object 1"/></draw:frame><draw:g><draw:rect svg:x="1cm" svg:y="1cm" svg:width="2cm" svg:height="2cm"/><draw:line svg:x1="3cm" svg:y1="3cm" svg:x2="5cm" svg:y2="2cm"/></draw:g>';
    const chart = b('<o:document-content xmlns:o="urn:oasis:names:tc:opendocument:xmlns:office:1.0"><o:body><o:chart/></o:body></o:document-content>');
    const deck = open(odp((p) => { p['content.xml'] = b(t(p['content.xml']).replace('<presentation:notes>', `${extra}<presentation:notes>`)); p['Object 1/content.xml'] = chart; }));
    const items = deck.slide(0).items.slice(-3);
    expect(items.map((i) => i.kind)).toEqual(['table', 'unknown', 'group']);
    expect(items[1].label).toBe('chart');
    expect(draw(deck, 0).textContent).toContain('Chart: Totals');
    deck.run({ type: 'text', slide: 0, id: items[0].id, cell: [0, 1], text: 'B' });
    deck.run({ type: 'move', slide: 0, id: items[2].id, x: 100, y: 100 });
    const again = open(save(deck));
    expect(again.slide(0).items.slice(-3)[0].cells![0].map((c) => plainText(c.text))).toEqual(['A', 'B']);
    expect(where(box(again, items[2].id))).toEqual([100, 100, 113.4, 56.7]);
    deck.run({ type: 'delete', slide: 0, id: items[1].id });
    expect(readZip(save(deck))['Object 1/content.xml']).toBeUndefined();
  });
});

const MATH = '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14"><a14:m><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x</m:t></m:r></m:oMath></a14:m></mc:Choice></mc:AlternateContent>';

describe('what a line holds besides words', () => {
  const first = `<a:p><a:r><a:t>First</a:t></a:r>${MATH}</a:p>`;
  const deckWith = (paras: string) => open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(t(p['ppt/slides/slide1.xml']).replace('<a:p><a:r><a:t>First</a:t></a:r></a:p><a:p><a:r><a:t>Second &amp; last</a:t></a:r></a:p>', paras)); }));
  const slide = (deck: Deck) => t(readZip(save(deck))['ppt/slides/slide1.xml']);

  it('keeps an equation in a line nobody touched, byte for byte', () => {
    const paras = `${first}<a:p><a:r><a:t>Second</a:t></a:r></a:p>`;
    const typed = deckWith(paras);
    typed.run({ type: 'text', slide: 0, id: '3', text: 'First\nSecond changed' });
    expect(slide(typed)).toContain(first);
    expect(plainText(box(typed, '3').text)).toBe('First\nSecond changed');
    const bold = deckWith(paras);
    bold.run({ type: 'format', slide: 0, id: '3', format: { bold: true }, range: [6, 12] });
    expect(slide(bold)).toContain(first);
    expect(box(bold, '3').text![1].runs[0].bold).toBe(true);
  });

  it('keeps it in its place when its own line is edited, formatted or split', () => {
    const paras = `<a:p><a:r><a:t>ab</a:t></a:r>${MATH}<a:r><a:t>cd</a:t></a:r><a:extLst/></a:p>`;
    const order = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>|<m:oMath|<a:extLst\/>|<\/a:p>/g)].map((m) => m[1] ?? m[0]);
    const after = (change: (deck: Deck) => void) => { const d = deckWith(paras); change(d); const x = slide(d); return order(x.slice(x.indexOf('<a:t>', x.indexOf('<a:t>World')  + 5))); };
    const run = (text: string) => after((d) => d.run({ type: 'text', slide: 0, id: '3', text })).slice(0, 8);
    expect(run('aXb' + 'cdY').slice(0, 5)).toEqual(['aXb', '<m:oMath', 'cdY', '<a:extLst/>', '</a:p>']);
    expect(run('ab\ncd').slice(0, 6)).toEqual(['ab', '<m:oMath', '</a:p>', 'cd', '<a:extLst/>', '</a:p>']);
    expect(run('zz').slice(0, 4)).toContain('<m:oMath');
    expect(after((d) => d.run({ type: 'format', slide: 0, id: '3', format: { italic: true }, range: [1, 3] })).slice(0, 7))
      .toEqual(['a', 'b', '<m:oMath', 'c', 'd', '<a:extLst/>', '</a:p>']);
  });

  it('keeps an empty field and an equation on a line of its own', () => {
    const paras = `<a:p>${MATH}</a:p><a:p><a:fld id="{1}" type="slidenum"><a:t></a:t></a:fld><a:r><a:t>Page</a:t></a:r></a:p>`;
    const deck = deckWith(paras);
    deck.run({ type: 'text', slide: 0, id: '3', text: '\nPages' });
    expect(slide(deck)).toContain(`<a:p>${MATH}</a:p>`);
    expect(slide(deck)).toContain('type="slidenum"');
    deck.run({ type: 'format', slide: 0, id: '3', format: { bold: true } });
    expect(slide(deck)).toContain('<m:oMath');
  });

  it('formats a whole field when a part of it is chosen, so it stays a field', () => {
    const deck = deckWith('<a:p><a:fld id="{1}" type="slidenum"><a:t>12</a:t></a:fld></a:p>');
    deck.run({ type: 'format', slide: 0, id: '3', format: { bold: true }, range: [0, 1] });
    expect(slide(deck)).toContain('type="slidenum"');
    expect(box(deck, '3').text![0].runs).toMatchObject([{ text: '12', bold: true }]);
  });

  const odpWith = (body: string) => open(odp((p) => { p['content.xml'] = b(t(p['content.xml']).replace('<text:p>Hello <text:span text:style-name="T1">World</text:span></text:p>', body)); }));
  const content = (deck: Deck) => t(readZip(save(deck))['content.xml']);

  it('keeps bookmarks and comments of an odp, touched line or not', () => {
    const one = '<text:p><!-- k -->One<text:bookmark text:name="here"/></text:p>';
    const two = '<text:p>Two <office:annotation><text:p>note</text:p></office:annotation><text:span text:style-name="T1"><text:soft-page-break/> end</text:span></text:p>';
    const deck = odpWith(one + two);
    const id = deck.slide(0).items[0].id;
    deck.run({ type: 'text', slide: 0, id, text: 'One\nTwo  the end' });
    expect(content(deck)).toContain(one);
    expect(content(deck)).toContain('<office:annotation><text:p>note</text:p></office:annotation>');
    expect(content(deck)).toContain('<text:soft-page-break/>');
    expect(plainText(box(deck, id).text)).toBe('One\nTwo  the end');
    deck.run({ type: 'format', slide: 0, id, format: { italic: true }, range: [4, 7] });
    expect(content(deck)).toContain(one);
    expect(content(deck)).toContain('<office:annotation>');
    expect(plainText(box(deck, id).text)).toBe('One\nTwo  the end');
  });

  it('keeps the lines under an odp list line that was taken out, and their order', () => {
    const list = '<text:list><text:list-item><text:p>Parent</text:p><text:list><text:list-item><text:p>Child</text:p></text:list-item></text:list></text:list-item></text:list>';
    const gone = odpWith('<text:p>Top</text:p>' + list);
    const id = gone.slide(0).items[0].id;
    gone.run({ type: 'text', slide: 0, id, text: 'Top\nChild' });
    expect(plainText(box(gone, id).text)).toBe('Top\nChild');
    const grown = odpWith(list);
    grown.run({ type: 'text', slide: 0, id, text: 'Parent\nNew\nChild' });
    expect(plainText(box(grown, id).text)).toBe('Parent\nNew\nChild');
  });
});

describe('the stage by keyboard', () => {
  const start = (readOnly = false) => {
    const host = document.body.appendChild(document.createElement('div'));
    const deck = open(pptx());
    const stage = mount(host, deck, { readOnly });
    const root = host.firstElementChild as HTMLElement;
    const press = (key: string, more: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }); (document.activeElement && root.contains(document.activeElement) ? document.activeElement : root).dispatchEvent(e); return e.defaultPrevented; };
    root.focus();
    return { host, deck, stage, root, press, end: () => { stage.destroy(); host.remove(); } };
  };

  it('picks a box, goes from box to box and leaves again without trapping the focus', () => {
    const k = start();
    expect(k.press('Tab')).toBe(false);
    expect(k.press('Enter')).toBe(true);
    expect(k.stage.selected).toBe('2');
    expect(k.root.querySelector('[aria-live]')!.textContent).toContain('Box 2');
    expect(k.press('Tab')).toBe(true);
    expect(k.stage.selected).toBe('3');
    expect(k.press('Tab', { shiftKey: true })).toBe(true);
    expect(k.stage.selected).toBe('2');
    expect(k.press('Tab', { shiftKey: true })).toBe(false);
    expect(k.stage.selected).toBeUndefined();
    k.press(' ');
    for (let i = 0; i < 4; i++) k.press('Tab');
    expect(k.stage.selected).toBe('6');
    expect(k.press('Tab')).toBe(false);
    expect(k.stage.selected).toBeUndefined();
    k.end();
  });

  it('moves, sizes, edits and deletes the box', () => {
    const k = start();
    k.press('Enter');
    k.press('ArrowRight');
    k.press('ArrowDown', { shiftKey: true });
    k.press('ArrowRight', { altKey: true });
    k.press('ArrowUp', { altKey: true, shiftKey: true });
    expect(where(box(k.deck, '2'))).toEqual([41, 30, 641, 70]);
    k.press('Enter');
    const area = k.host.querySelector('textarea')!;
    expect(document.activeElement).toBe(area);
    area.value = 'By keys';
    k.press('Enter', { ctrlKey: true });
    expect(plainText(box(k.deck, '2').text)).toBe('By keys');
    k.press('Delete');
    expect(k.deck.slide(0).items).toHaveLength(4);
    k.end();
  });

  it('walks the cells of a table and types into one', () => {
    const k = start();
    k.stage.select('6');
    k.press('Enter');
    expect(k.root.querySelector('[data-at="0,0"]')).not.toBeNull();
    k.press('ArrowRight');
    expect(k.root.querySelector('[data-at="0,1"]')).not.toBeNull();
    k.press('F2');
    const area = k.host.querySelector('textarea')!;
    area.value = 'B1';
    k.press('Enter', { ctrlKey: true });
    expect(plainText(box(k.deck, '6').cells![0][1].text)).toBe('B1');
    k.press('Escape');
    expect([k.stage.selected, k.root.querySelector('[data-at]')]).toEqual(['6', null]);
    expect(where(box(k.deck, '6'))).toEqual([10, 10, 200, 40]);
    k.end();
  });

  it('lets a read-only deck be looked through and not changed', () => {
    const k = start(true);
    k.press('Enter');
    expect(k.stage.selected).toBe('2');
    for (const key of ['ArrowRight', 'Delete', 'F2']) k.press(key);
    expect([k.deck.canUndo, k.host.querySelector('textarea')]).toEqual([false, null]);
    k.end();
  });
});

describe('error messages in Cantonese', () => {
  const said = (work: () => unknown) => { try { work(); } catch (e) { return (e as Error).message; } return ''; };
  const han = /[\u4e00-\u9fff]/;
  afterEach(() => settings.set({ language: 'en' }));

  it('are given in the chosen language, from opening, changing and saving', () => {
    const deck = open(pptx()), other = open(odp());
    settings.set({ language: 'yue' });
    const messages = [
      said(() => open(new Uint8Array([1, 2, 3]))),
      said(() => open(new Uint8Array([0xd0, 0xcf]))),
      said(() => open(pptx((p) => { p['../evil.xml'] = b('<a/>'); }))),
      said(() => open(pptx((p) => { p['ppt/presentation.xml'] = b('<!DOCTYPE p><p/>'); }))),
      said(() => open(pptx((p) => { delete p['[Content_Types].xml']; }))),
      said(() => open(odp((p) => { p.mimetype = b('application/vnd.oasis.opendocument.text'); }))),
      said(() => deck.run({ type: 'move', slide: 0, id: 'no', x: 0, y: 0 })),
      said(() => deck.run({ type: 'move', slide: 9, id: '2', x: 0, y: 0 })),
      said(() => deck.run({ type: 'addPicture', slide: 0, box: { x: 0, y: 0, w: 1, h: 1 }, bytes: b('<svg/>') })),
      said(() => other.run({ type: 'addSlide', at: 0, layout: 'none' })),
      said(() => parseXml('<r>&nope;</r>')),
    ];
    for (const m of messages) expect(m).toMatch(han);
    settings.set({ language: 'both' });
    expect(said(() => open(new Uint8Array([1, 2, 3])))).toMatch(/damaged.* · .*[\u4e00-\u9fff]/);
  });

  it('are never written as plain English in the engine', () => {
    const sources = import.meta.glob('../src/docs/slides/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(8);
    for (const [name, source] of Object.entries(sources)) expect(source.match(/new Error\(\s*['"`].*/g), name).toBeNull();
  });
});
