// A copy of a slide gets names of its own, and what points at them follows. Also what an edit
// leaves pointing at nothing, and shapes that were drawn or sized wrongly.
import { describe, it, expect } from 'vitest';
import { open, save, draw, type Deck } from '../src/docs/slides';
import { readZip, type Entries } from '../src/tools/convert/archive';
import { b, t, PNG, pptx, odp } from './docs-slides-fixtures';
import { idsTwice } from './docs-slides-ids';

const edit = (p: Entries, name: string, find: string | RegExp, put: string) => {
  const before = t(p[name]), after = before.replace(find, () => put);
  expect(after, `${name} has ${find}`).not.toBe(before);
  p[name] = b(after);
};
const xmlOf = (deck: Deck, part: string) => t(readZip(save(deck))[part]);
const ns = 'xmlns:anim="urn:oasis:names:tc:opendocument:xmlns:animation:1.0" xmlns:smil="urn:oasis:names:tc:opendocument:xmlns:smil-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:form="urn:oasis:names:tc:opendocument:xmlns:form:1.0"';
const odpPage = (content: string, more = '', styles = '') => odp((p) => {
  edit(p, 'content.xml', '<office:document-content ', `<office:document-content ${ns.split(' ').filter((n) => !t(p['content.xml']).includes(n)).join(' ')} `);
  if (styles) edit(p, 'content.xml', '</office:automatic-styles>', `${styles}</office:automatic-styles>`);
  edit(p, 'content.xml', '</office:presentation>', `<draw:page draw:name="busy" draw:master-page-name="Default" ${more}>${content}</draw:page></office:presentation>`);
});
const pagesOf = (xml: string) => [...xml.matchAll(/<draw:page draw:name="([^"]*)".*?<\/draw:page>/gs)].map((m) => ({ name: m[1], xml: m[0] }));
const ids = (xml: string) => new Set([...xml.matchAll(/ (?:xml|text|draw|form|anim):id="([^"]*)"/g)].map((m) => m[1]));
/** Every name that something in the markup points at. */
const aims = (xml: string) => [
  ...[...xml.matchAll(/ (?:smil:targetElement|draw:shape-id|draw:start-shape|draw:end-shape|draw:control|draw:caption-id|text:continue-list)="([^"]*)"/g)].map((m) => m[1]),
  ...[...xml.matchAll(/ draw:nav-order="([^"]*)"/g)].flatMap((m) => m[1].split(' ')),
  ...[...xml.matchAll(/ smil:(?:begin|end)="([^"]*)"/g)].flatMap((m) => m[1].split(';').flatMap((v) => /^\s*(.+?)\.(?:click|begin|end)\b/.exec(v)?.[1] ?? [])),
];

const BUSY = [
  '<office:forms><form:form form:name="f"><form:button xml:id="control1" form:id="control1" form:name="Go"/></form:form></office:forms>',
  '<draw:frame draw:id="id9" xml:id="id9" svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="2cm"><draw:text-box><text:list xml:id="list1"><text:list-item><text:p xml:id="id3" text:id="id3">one <text:span text:style-name="T1" xml:id="id4">bold words</text:span></text:p></text:list-item><text:list-item><text:p xml:id="id5">two</text:p></text:list-item></text:list><text:list text:continue-list="list1"><text:list-item><text:p>three</text:p></text:list-item></text:list></draw:text-box></draw:frame>',
  '<draw:rect draw:id="id10" svg:x="9cm" svg:y="1cm" svg:width="2cm" svg:height="2cm"><draw:glue-point draw:id="4" svg:x="0cm" svg:y="0cm"/></draw:rect>',
  '<draw:connector draw:id="id11" draw:start-shape="id9" draw:start-glue-point="1" draw:end-shape="id10" draw:end-glue-point="4" svg:x1="1cm" svg:y1="1cm" svg:x2="3cm" svg:y2="2cm"/>',
  '<draw:control draw:control="control1" draw:id="id12" svg:x="1cm" svg:y="9cm" svg:width="2cm" svg:height="1cm"/>',
  '<anim:par presentation:node-type="timing-root"><anim:seq presentation:node-type="main-sequence"><anim:par smil:begin="next"><anim:set anim:id="a1" smil:targetElement="id3" smil:begin="0s"/></anim:par><anim:par smil:begin="a1.end+1s"><anim:set smil:targetElement="id5"/></anim:par></anim:seq>',
  '<anim:seq presentation:node-type="interactive-sequence" smil:begin="id10.click"><anim:par smil:begin="id10.click; id9.end+0.5s"><anim:set smil:targetElement="id9"/></anim:par></anim:seq></anim:par>',
].join('');

describe('a copy of a slide', () => {
  it('uses no id of an .odp slide twice, and points at its own things', () => {
    const deck = open(odpPage(BUSY, 'draw:nav-order="id9 id10 id11 id12"'));
    const before = pagesOf(xmlOf(deck, 'content.xml'));
    deck.run({ type: 'copySlide', slide: 2 });
    deck.run({ type: 'copySlide', slide: 2 });
    deck.run({ type: 'copySlide', slide: 3 });
    expect(idsTwice(save(deck))).toEqual([]);
    const after = pagesOf(xmlOf(deck, 'content.xml'));
    expect(after[2].xml).toBe(before[2].xml);
    for (const page of after.slice(3)) {
      const own = ids(page.xml);
      expect(aims(page.xml)).toHaveLength(aims(before[2].xml).length);
      expect(aims(page.xml).filter((a) => !own.has(a))).toEqual([]);
      // Glue points are numbered within their shape and keep their numbers.
      expect(page.xml).toContain('<draw:glue-point draw:id="4"');
      expect(page.xml).toContain('draw:end-glue-point="4"');
    }
  });

  it('follows a link of an .odp slide to itself', () => {
    const link = (to: string) => `<draw:rect svg:x="1cm" svg:y="1cm" svg:width="2cm" svg:height="2cm"><office:event-listeners><presentation:event-listener presentation:action="show" xlink:href="#${to}"/></office:event-listeners></draw:rect>`;
    const deck = open(odpPage(link('busy') + link('one')));
    deck.run({ type: 'copySlide', slide: 2 });
    const [, , , copy] = pagesOf(xmlOf(deck, 'content.xml'));
    expect(copy.xml).toContain(`xlink:href="#${copy.name}"`);
    expect(copy.xml).toContain('xlink:href="#one"');
  });

  it('gives a new box a name no line of text has', () => {
    const deck = open(odpPage('<draw:frame draw:id="a" svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="2cm"><draw:text-box><text:p xml:id="msnew1">x</text:p></draw:text-box></draw:frame>'));
    deck.run({ type: 'addShape', slide: 2, box: { x: 1, y: 1, w: 10, h: 10 }, shape: 'rect' });
    expect(idsTwice(save(deck))).toEqual([]);
  });

  it('uses no id twice after typing or formatting splits what has one', () => {
    const deck = open(odpPage(BUSY));
    deck.run({ type: 'format', slide: 2, id: 'id9', format: { italic: true }, range: [5, 7] });
    expect(idsTwice(save(deck))).toEqual([]);
    deck.run({ type: 'text', slide: 2, id: 'id9', text: 'one bo\nld words\ntwo\nthree' });
    expect(idsTwice(save(deck))).toEqual([]);
    expect(xmlOf(deck, 'content.xml')).toContain('xml:id="id4"');
  });

  it('gives the slide and the comments of a .pptx copy ids of their own', () => {
    const P14 = 'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"';
    const P188 = 'xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main"';
    const creation = `<p:extLst><p:ext uri="{BB962C8B-B14F-4D97-AF65-F5344CB8AC3E}"><p14:creationId ${P14} val="4000000000"/></p:ext></p:extLst>`;
    const first = '{11111111-1111-1111-1111-111111111111}', reply = '{22222222-2222-2222-2222-222222222222}', who = '{33333333-3333-3333-3333-333333333333}';
    const file = pptx((p) => {
      edit(p, 'ppt/slides/slide1.xml', '</p:sld>', `${creation}</p:sld>`);
      p['ppt/commentAuthors.xml'] = b('<p:cmAuthorLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cmAuthor id="0" name="A" initials="A" lastIdx="2" clrIdx="0"/></p:cmAuthorLst>');
      p['ppt/comments/comment1.xml'] = b('<p:cmLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main"><p:cm authorId="0" idx="1"><p:pos x="1" y="1"/><p:text>Hi</p:text></p:cm><p:cm authorId="0" idx="2"><p:pos x="1" y="1"/><p:text>Yes</p:text><p:extLst><p:ext uri="x"><p15:threadingInfo><p15:parentCm authorId="0" idx="1"/></p15:threadingInfo></p:ext></p:extLst></p:cm></p:cmLst>');
      p['ppt/comments/modern1.xml'] = b(`<p188:cmLst ${P188} xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command"><p188:cm id="${first}" authorId="${who}"><pc:sldMkLst><pc:docMk/><pc:sldMk cId="4000000000" sldId="256"/></pc:sldMkLst><p188:replyLst><p188:reply id="${reply}" authorId="${who}"/></p188:replyLst></p188:cm></p188:cmLst>`);
      edit(p, 'ppt/slides/_rels/slide1.xml.rels', '</Relationships>', '<Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments/comment1.xml"/><Relationship Id="rIdM" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/modern1.xml"/></Relationships>');
      edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', '<Relationship Id="rIdA" Type="a/commentAuthors" Target="commentAuthors.xml"/></Relationships>');
    });
    const deck = open(file);
    const original = xmlOf(deck, 'ppt/comments/comment1.xml');
    deck.run({ type: 'copySlide', slide: 0 });
    deck.run({ type: 'copySlide', slide: 1 });
    expect(idsTwice(save(deck))).toEqual([]);
    const parts = readZip(save(deck));
    expect(t(parts['ppt/comments/comment1.xml'])).toBe(original);
    expect(t(parts['ppt/comments/comment2.xml'])).toContain('<p:cm authorId="0" idx="3">');
    expect(t(parts['ppt/comments/comment2.xml'])).toContain('<p15:parentCm authorId="0" idx="3"/>');
    expect(t(parts['ppt/commentAuthors.xml'])).toContain('lastIdx="6"');
    // A modern comment says which slide it is on.
    const own = /creationId [^>]*val="(\d+)"/.exec(t(parts['ppt/slides/slide3.xml']))![1];
    const modern = Object.keys(parts).filter((n) => /comments\/modern/.test(n)).map((n) => t(parts[n])).find((x) => x.includes(`cId="${own}"`));
    expect(modern).toContain('sldId="258"');
    expect(modern).not.toContain(first);
    deck.undo();
    deck.undo();
    expect(xmlOf(deck, 'ppt/commentAuthors.xml')).toContain('lastIdx="2"');
  });
});

describe('what a deleted thing leaves behind', () => {
  it('takes the animations and triggers of an .odp box and its lines away', () => {
    const deck = open(odpPage(BUSY, 'draw:nav-order="id9 id10 id11 id12"'));
    deck.run({ type: 'delete', slide: 2, id: 'id10' });
    let page = pagesOf(xmlOf(deck, 'content.xml'))[2].xml;
    expect(page).not.toContain('interactive-sequence');
    expect(page).not.toContain('draw:end-shape');
    expect(page).toContain('draw:start-shape="id9"');
    expect(page).toContain('draw:nav-order="id9 id11 id12"');
    deck.run({ type: 'delete', slide: 2, id: 'id9' });
    page = pagesOf(xmlOf(deck, 'content.xml'))[2].xml;
    const own = ids(page);
    expect(aims(page).filter((a) => !own.has(a))).toEqual([]);
  });

  it('takes the animation of a line of an .odp away with the line', () => {
    const deck = open(odpPage(BUSY));
    deck.run({ type: 'text', slide: 2, id: 'id9', text: 'one bold words' });
    const page = pagesOf(xmlOf(deck, 'content.xml'))[2].xml;
    expect(page).not.toContain('smil:targetElement="id5"');
    expect(page).toContain('smil:targetElement="id3"');
  });

  it('keeps the other animations of a .pptx when a box that starts some is deleted', () => {
    const tgt = (id: number) => `<p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl>`;
    const effect = (id: number) => `<p:par><p:cTn presetClass="entr"><p:childTnLst><p:set><p:cBhvr>${tgt(id)}</p:cBhvr></p:set></p:childTnLst></p:cTn></p:par>`;
    const main = `<p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>${effect(3)}</p:childTnLst></p:cTn></p:seq>`;
    const click = `<p:seq><p:cTn nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick">${tgt(4)}</p:cond></p:stCondLst><p:childTnLst>${effect(2)}</p:childTnLst></p:cTn><p:nextCondLst><p:cond evt="onClick">${tgt(4)}</p:cond></p:nextCondLst></p:seq>`;
    const deck = open(pptx((p) => edit(p, 'ppt/slides/slide1.xml', '</p:sld>', `<p:timing><p:tnLst><p:par><p:cTn><p:childTnLst>${main}${click}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`)));
    deck.run({ type: 'delete', slide: 0, id: '4' });
    const xml = xmlOf(deck, 'ppt/slides/slide1.xml');
    expect(xml).toContain('spid="3"');
    expect(xml).not.toContain('spid="4"');
    expect(xml).not.toContain('interactiveSeq');
  });
});

const CM = 72 / 2.54;
describe('sizes and sides', () => {
  const column = '<style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="5cm"/></style:style><style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="1cm"/></style:style>';
  const table = '<draw:frame draw:id="t" svg:x="1cm" svg:y="1cm" svg:width="10cm" svg:height="1cm"><table:table><table:table-column table:style-name="co1" table:number-columns-repeated="2"/><table:table-row table:style-name="ro1"><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row></table:table></draw:frame>';
  const near = (list: number[] | undefined, want: number[]) => list!.forEach((v, i) => expect(v).toBeCloseTo(want[i] * CM, 1));

  it('sizes the columns and rows of an .odp table with its frame', () => {
    const deck = open(odpPage(table + table.replace('draw:id="t"', 'draw:id="other"'), '', column));
    deck.run({ type: 'resize', slide: 2, id: 't', w: 20 * CM, h: 3 * CM });
    const [sized, other] = open(save(deck)).slide(2).items;
    near(sized.cols, [10, 10]);
    near(sized.rows, [3]);
    near(other.cols, [5, 5]);
    near(other.rows, [1]);
  });

  it('sizes an .odp table inside a group with the group', () => {
    const deck = open(odpPage(`<draw:g draw:id="g">${table}</draw:g>`, '', column));
    deck.run({ type: 'resize', slide: 2, id: 'g', w: 20 * CM, h: 2 * CM });
    const inner = open(save(deck)).slide(2).items[0].children![0];
    near(inner.cols, [10, 10]);
    near(inner.rows, [2]);
  });

  const xfrm = (x: number, w: number, more = '') => `<a:off x="${x * 12700}" y="0"/><a:ext cx="${w * 12700}" cy="${100 * 12700}"/>${more}`;
  const box = (id: number, x: number, more = '', geom = '<a:prstGeom prst="rect"/>') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm ${more}>${xfrm(x, 100)}</a:xfrm>${geom}</p:spPr></p:sp>`;
  const group = (attrs: string, inner: string, w = 400, chW = 400) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="30" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm ${attrs}>${xfrm(0, w)}<a:chOff x="0" y="0"/><a:chExt cx="${chW * 12700}" cy="${100 * 12700}"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`;
  const withShapes = (shapes: string) => pptx((p) => edit(p, 'ppt/slides/slide1.xml', '</p:spTree>', `${shapes}</p:spTree>`));

  it('draws what is in a flipped .pptx group on the other side', () => {
    const inner = box(31, 0, 'rot="600000"') + group('', box(33, 300)).replace('id="30"', 'id="32"');
    const deck = open(withShapes(group('flipH="1"', inner)));
    const g = deck.slide(0).items.find((i) => i.id === '30')!;
    const [a, nested] = g.children!;
    expect([a.x, a.flipH, a.rot]).toEqual([300, true, -10]);
    expect([nested.children![0].x, nested.children![0].flipH]).toEqual([0, true]);
    const up = open(withShapes(group('flipV="1"', box(31, 0)))).slide(0).items.find((i) => i.id === '30')!;
    expect([up.children![0].y, up.children![0].flipV]).toEqual([0, true]);
  });

  it('sizes a table in a .pptx group with the group', () => {
    const grid = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="40" name="t"/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblGrid><a:gridCol w="1270000"/></a:tblGrid><a:tr h="1270000"><a:tc/></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>';
    const t1 = open(withShapes(group('', grid, 800, 400))).slide(0).items.find((i) => i.id === '30')!.children![0];
    expect([t1.w, t1.cols, t1.rows]).toEqual([200, [200], [100]]);
  });

  it('flips a free shape as it does any other', () => {
    const geom = '<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="10"/></a:lnTo></a:path></a:pathLst></a:custGeom>';
    const svg = draw(open(withShapes(box(31, 0, 'flipH="1"', geom))), 0);
    expect(svg.querySelector('[data-id="31"] path')!.parentElement!.getAttribute('transform')).toContain('scale(-1 1)');
  });

  const custom = (type: string, more = '') => `<draw:custom-shape svg:x="1cm" svg:y="1cm" svg:width="2cm" svg:height="2cm"><draw:enhanced-geometry draw:type="${type}" ${more}/></draw:custom-shape>`;
  it('knows the shapes LibreOffice names after PowerPoint, and its other plain ones', () => {
    const types = ['ooxml-ellipse', 'ooxml-roundRect', 'ooxml-triangle', 'ooxml-rtTriangle', 'ooxml-chevron', 'right-triangle', 'up-arrow', 'circle', 'ooxml-non-primitive'];
    const items = open(odpPage(types.map((x) => custom(x)).join(''))).slide(2).items;
    expect(items.map((i) => i.shape)).toEqual(['ellipse', 'roundRect', 'triangle', 'rtTriangle', 'chevron', 'rtTriangle', 'upArrow', 'ellipse', 'rect']);
  });

  it('flips a mirrored .odp shape', () => {
    const [h, v] = open(odpPage(custom('right-arrow', 'draw:mirror-horizontal="true"') + custom('right-arrow', 'draw:mirror-vertical="true"'))).slide(2).items;
    expect([h.flipH, h.flipV, v.flipH, v.flipV]).toEqual([true, false, false, true]);
  });
});

describe('what grows faster than the file', () => {
  it('joins what a layout draws over its master only when it is asked for', () => {
    const deck = open(pptx((p) => edit(p, 'ppt/slideLayouts/slideLayout1.xml', '</p:spTree>', '<p:sp><p:nvSpPr><p:cNvPr id="60" name="own"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp></p:spTree>')));
    const slide = deck.slide(0);
    expect(Object.getOwnPropertyDescriptor(slide, 'behind')!.get).toBeTypeOf('function');
    expect(slide.behind.map((i) => i.name)).toEqual(['Stripe', 'own']);
  });

  it('defines a picture fill and an arrow head once, however many boxes have them', () => {
    const fill = '<p:sp><p:nvSpPr><p:cNvPr id="70" name="p"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm><a:blipFill><a:blip r:embed="rId2"/></a:blipFill><a:ln><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:headEnd type="arrow"/></a:ln></p:spPr></p:sp>';
    const line = '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="71" name="l"/></p:nvCxnSpPr><p:spPr><a:ln><a:solidFill><a:srgbClr val="ff0000"/></a:solidFill><a:headEnd type="arrow"/><a:tailEnd type="arrow"/></a:ln></p:spPr></p:cxnSp>';
    const svg = draw(open(pptx((p) => edit(p, 'ppt/slides/slide1.xml', '</p:spTree>', `${fill.repeat(50)}${line.repeat(50)}</p:spTree>`))), 0);
    expect(svg.querySelectorAll('pattern')).toHaveLength(1);
    expect(svg.querySelectorAll('marker')).toHaveLength(1);
    expect(svg.querySelectorAll('[marker-start]')).toHaveLength(50);
    const url = svg.querySelector('pattern')!.id;
    expect(svg.querySelectorAll(`[fill="url(#${url})"]`)).toHaveLength(50);
  });

  it('holds the bytes of a picture once, however many boxes show it', () => {
    const pic = '<p:pic><p:nvPicPr><p:cNvPr id="80" name="p"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm></p:spPr></p:pic>';
    const svg = draw(open(pptx((p) => edit(p, 'ppt/slides/slide1.xml', '</p:spTree>', `${pic.repeat(50)}</p:spTree>`))), 0);
    expect(svg.querySelectorAll('[href^="data:"]')).toHaveLength(1);
    expect(svg.querySelectorAll('[data-id="80"] use')).toHaveLength(50);
    expect(svg.querySelector('[data-id="80"] use')!.getAttribute('href')).toBe(`#${svg.querySelector('defs image')!.id}`);
  });

  it('draws one long outline for many boxes only so often', () => {
    const geom = `<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo>${'<a:lnTo><a:pt x="10" y="10"/></a:lnTo>'.repeat(4000)}</a:path></a:pathLst></a:custGeom>`;
    const holder = (id: number, spPr: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="7"/></p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr></p:sp>`;
    const file = pptx((p) => {
      edit(p, 'ppt/slideLayouts/slideLayout1.xml', '</p:spTree>', `${holder(90, geom)}</p:spTree>`);
      edit(p, 'ppt/slides/slide1.xml', '</p:spTree>', `${holder(91, '').repeat(500)}</p:spTree>`);
    });
    const svg = draw(open(file), 0);
    const drawn = [...svg.querySelectorAll('[data-id="91"] path')].reduce((n, e) => n + e.getAttribute('d')!.length, 0);
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThanOrEqual(5_000_000);
    expect(svg.querySelectorAll('[data-id="91"]')).toHaveLength(500);
  });

  it('names what stands in for a font that is not here, so the language of the page does not choose it', () => {
    const deck = open(pptx()); deck.run({ type: 'format', slide: 0, id: deck.slide(0).items[0].id, format: { font: 'Nowhere Neue' } });
    const fonts = [...draw(deck, 0).querySelectorAll<HTMLElement>('span')].map((s) => s.style.fontFamily);
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts[0]).toMatch(/^"Nowhere Neue"/);
    for (const f of fonts) expect(f).toMatch(/Arial.*JhengHei.*sans-serif$/);
  });
  it('reads a very long run of blanks in the times of an animation at once', () => {
    const deck = open(odpPage(`<draw:rect draw:id="r" svg:x="1cm" svg:y="1cm" svg:width="2cm" svg:height="2cm"/><anim:par><anim:set smil:begin="${' '.repeat(200_000)}x"/></anim:par>`));
    const from = Date.now();
    deck.run({ type: 'copySlide', slide: 2 });
    expect(Date.now() - from).toBeLessThan(5000);
  });

  it('refuses a part name so long that every link beside it would be slow', () => {
    const long = `ppt/${'a/'.repeat(2000)}x.xml`;
    expect(() => open(pptx((p) => { p[long] = PNG; }))).toThrow(/name/);
  });
});
