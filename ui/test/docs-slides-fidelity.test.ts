// A full presentation of each kind, every kind of edit, and a comparison of all the rest before and
// after: the parts of the file byte for byte, every piece's own XML, and what each slide shows.
import { describe, it, expect } from 'vitest';
import { open, save, plainText, type Command, type Deck, type Item, type Slide } from '../src/docs/slides';
import { readZip, type Entries } from '../src/tools/convert/archive';
import { b, t, PNG, pptx, odp } from './docs-slides-fixtures';

const edit = (p: Entries, name: string, find: string | RegExp, put: string) => {
  const now = t(p[name]);
  if (!(typeof find === 'string' ? now.includes(find) : find.test(now))) throw new Error(`${name} has no ${find}`);
  p[name] = b(now.replace(find, () => put));
};
const OTHER = new Uint8Array([...PNG, 0]);
const BOX = { x: 10, y: 10, w: 100, h: 50 };

/** A piece of XML written into the file, and the shape it belongs to. */
interface Piece { of: string; xml: string }
interface Case {
  name: string;
  command: Command;
  /** Parts that may be changed, added or taken out. */
  parts: RegExp[];
  /** What the slide no longer holds after it. */
  drops?: string;
  /** Shapes of the edited slide that the command means to change. */
  aims?: string[];
}

const parts = (bytes: Uint8Array) => readZip(bytes);
const changed = (a: Entries, z: Entries) => [...new Set([...Object.keys(a), ...Object.keys(z)])].filter((n) => !a[n] || !z[n] || Buffer.compare(a[n], z[n]) !== 0).sort();
/** What a slide shows, without the names the format gives the slide itself. */
const shows = ({ id, ...rest }: Slide) => rest;
const textsOf = (p: Entries) => Object.entries(p).filter(([n]) => /\.(xml|rels)$|^mimetype$/.test(n)).map(([, data]) => t(data)).join('\n');

function check(file: Uint8Array, pieces: Piece[], slide: number, c: Case) {
  const deck = open(file);
  const before = parts(save(deck));
  const slides = deck.slides.map(shows);
  deck.run(c.command);
  const saved = save(deck);
  const after = parts(saved);

  // Only the parts this kind of edit is about are different.
  const touched = changed(before, after);
  expect(touched.length, 'nothing was changed').toBeGreaterThan(0);
  expect(touched.filter((n) => !c.parts.some((p) => p.test(n)))).toEqual([]);

  // Every piece that is not aimed at is still written as it was.
  const all = textsOf(after);
  for (const p of pieces) if (!c.aims?.includes(p.of)) expect(all, `lost ${p.of}: ${p.xml.slice(0, 80)}`).toContain(p.xml);

  // The file opens again, and every other slide and shape shows what it did.
  const now: Deck = open(saved);
  const next = now.slides.map(shows);
  expect(next).toEqual(deck.slides.map(shows));
  const order = slides.map((_, i) => i);
  const type = c.command.type;
  let expected = order.map((i) => slides[i]);
  if (c.command.type === 'moveSlide') expected.splice(c.command.to, 0, ...expected.splice(c.command.slide, 1));
  if (c.command.type === 'deleteSlide') expected.splice(c.command.slide, 1);
  const added = c.command.type === 'addSlide' ? c.command.at : c.command.type === 'copySlide' ? c.command.slide + 1 : undefined;
  const got = next.filter((_, i) => i !== added);
  expect(got).toHaveLength(expected.length);
  got.forEach((s, i) => {
    const old = expected[i];
    if (type === 'moveSlide' || type === 'deleteSlide' || added !== undefined || old !== slides[slide]) { expect(s).toEqual(old); return; }
    const rest = (items: Item[]) => items.filter((x) => !c.aims?.includes(x.id) && slides[slide].items.some((o) => o.id === x.id))
      // A change of order changes the order and nothing else.
      .sort((a, z) => (type === 'order' ? a.id.localeCompare(z.id) : 0));
    // A connector that was joined to a deleted shape is let go, and shows the same.
    expect(rest(s.items)).toEqual(rest(old.items));
    expect(s.behind).toEqual(old.behind);
    // A new look changes what it names in the text it is put on, and nothing else about it.
    if (c.command.type === 'format') {
      const asked = Object.keys(c.command.format);
      const looks = (item: Item) => item.text!.map(({ runs, ...para }) => ({ para, letters: runs.flatMap(({ text, ...look }) => [...text].map((ch) => [ch, { ...look, ...Object.fromEntries(asked.map((k) => [k, undefined])) }])) }));
      for (const id of c.aims!) expect(looks(s.items.find((x) => x.id === id)!)).toEqual(looks(old.items.find((x) => x.id === id)!));
    }
    if (type !== 'notes') expect(s.notes).toBe(old.notes);
    if (type !== 'background') expect(s.background).toEqual(old.background);
    expect([s.hidden, s.extras, s.layout]).toEqual([old.hidden, old.extras.filter((x) => x !== c.drops), old.layout]);
  });
  if (c.command.type === 'copySlide') {
    // The copy may name its shapes anew.
    const ids = (s: typeof next[number]) => JSON.parse(JSON.stringify(s.items, (key, value) => (key === 'id' ? undefined : value)));
    expect(ids(next[added!])).toEqual(ids(slides[c.command.slide]));
    expect(next[added!].notes).toBe(slides[c.command.slide].notes);
  }

  // Undo gives back every byte, and redo every byte of the edit.
  deck.undo();
  expect(changed(before, parts(save(deck)))).toEqual([]);
  expect(deck.slides.map(shows)).toEqual(slides);
  deck.redo();
  expect(changed(after, parts(save(deck)))).toEqual([]);
}

/* PowerPoint */

const S1 = 'ppt/slides/slide1.xml';
const sp = (id: number, body: string, geom = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', nv = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}">${nv}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${id * 100000}" y="1000000"/><a:ext cx="900000" cy="500000"/></a:xfrm>${geom}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${body}</p:txBody></p:sp>`;
const PPTX_PIECES: Piece[] = [
  { of: '20', xml: sp(20, '<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" dirty="0"><a:hlinkClick r:id="rIdLink"/></a:rPr><a:t>link</a:t></a:r><a:fld id="{1}" type="slidenum"><a:t>1</a:t></a:fld><a:br/><a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><m:oMath xmlns:m="m"><m:r><m:t>x</m:t></m:r></m:oMath></a14:m><a:endParaRPr lang="en-US"/></a:p>') },
  { of: '21', xml: sp(21, '<a:p/>', '<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="10"/></a:lnTo></a:path></a:pathLst></a:custGeom>') },
  { of: '22', xml: `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="22" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000000" cy="1000000"/><a:chOff x="0" y="0"/><a:chExt cx="1000000" cy="1000000"/></a:xfrm></p:grpSpPr>${sp(23, '<a:p><a:r><a:t>in a group</a:t></a:r></a:p>')}${sp(24, '<a:p/>')}</p:grpSp>` },
  { of: '25', xml: '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="25" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="500000" cy="500000"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:tailEnd type="arrow"/></a:ln></p:spPr></p:cxnSp>' },
  { of: '26', xml: `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">${sp(26, '<a:p><a:r><a:t>newer</a:t></a:r></a:p>')}</mc:Choice><mc:Fallback>${sp(26, '<a:p><a:r><a:t>older</a:t></a:r></a:p>')}</mc:Fallback></mc:AlternateContent>` },
  { of: '27', xml: sp(27, '<a:p><a:r><a:t>hidden</a:t></a:r></a:p>').replace('name="Shape 27"', 'name="Shape 27" hidden="1"') },
  { of: 'notes', xml: '<a:r><a:rPr lang="en-US"/><a:t>say this</a:t></a:r>' },
  { of: 'part', xml: '<cm><text>a comment</text></cm>' },
  { of: 'part', xml: '<item><secret-of-no-one keep="&#x9;"/></item>' },
  { of: 'part', xml: '<p:tagLst xmlns:p="p"><p:tag name="a" val="1"/></p:tagLst>' },
];
function fullPptx(): Uint8Array {
  return pptx((p) => {
    edit(p, S1, '</p:spTree>', `${PPTX_PIECES.filter((x) => /^2\d$/.test(x.of)).map((x) => x.xml).join('')}</p:spTree>`);
    edit(p, 'ppt/slides/_rels/slide1.xml.rels', '</Relationships>', '<Relationship Id="rIdLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.invalid/" TargetMode="External"/><Relationship Id="rIdNotes" Type="a/notesSlide" Target="../notesSlides/notesSlide1.xml"/><Relationship Id="rIdCm" Type="a/comments" Target="../comments/comment1.xml"/><Relationship Id="rIdTag" Type="a/tags" Target="../tags/tag1.xml"/></Relationships>');
    p['ppt/notesSlides/notesSlide1.xml'] = b(`<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="3" name="n"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${PPTX_PIECES.find((x) => x.of === 'notes')!.xml}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`);
    p['ppt/notesSlides/_rels/notesSlide1.xml.rels'] = b('<Relationships xmlns="r"><Relationship Id="rId1" Type="a/slide" Target="../slides/slide1.xml"/></Relationships>');
    p['ppt/comments/comment1.xml'] = b('<cm><text>a comment</text></cm>');
    p['customXml/item1.xml'] = b('<item><secret-of-no-one keep="&#x9;"/></item>');
    p['ppt/tags/tag1.xml'] = b('<p:tagLst xmlns:p="p"><p:tag name="a" val="1"/></p:tagLst>');
    p['docProps/thumbnail.jpeg'] = new Uint8Array([255, 216, 255, 0]);
  });
}

const PRES = [/^ppt\/presentation\.xml$/, /^ppt\/_rels\/presentation\.xml\.rels$/, /^\[Content_Types\]\.xml$/];
const ONE = [/^ppt\/slides\/slide1\.xml$/];
const RELS = /^ppt\/slides\/_rels\/slide1\.xml\.rels$/;
const MEDIA = /^ppt\/media\//;
const at = { slide: 0, id: '20' } as const;
const PPTX_CASES: Case[] = [
  { name: 'text', command: { type: 'text', slide: 0, id: '23', text: 'typed' }, parts: ONE, aims: ['22', '23'] },
  { name: 'text beside a field and an equation', command: { type: 'text', ...at, text: 'link1\vmore' }, parts: ONE, aims: ['20'] },
  { name: 'format', command: { type: 'format', ...at, format: { bold: true } }, parts: ONE, aims: ['20'] },
  { name: 'format of a range', command: { type: 'format', slide: 0, id: '3', format: { color: '#ff0000' }, range: [1, 3] }, parts: ONE, aims: ['3'] },
  { name: 'paragraph', command: { type: 'paragraph', ...at, align: 'right', level: 1 }, parts: ONE, aims: ['20'] },
  { name: 'move', command: { type: 'move', ...at, x: 5, y: 5 }, parts: ONE, aims: ['20'] },
  { name: 'resize', command: { type: 'resize', slide: 0, id: '21', w: 50, h: 60 }, parts: ONE, aims: ['21'] },
  { name: 'rotate', command: { type: 'rotate', slide: 0, id: '22', angle: 30 }, parts: ONE, aims: ['22'] },
  { name: 'order', command: { type: 'order', slide: 0, id: '21', to: 'front' }, parts: ONE },
  { name: 'delete', command: { type: 'delete', slide: 0, id: '21' }, parts: ONE, aims: ['21'] },
  { name: 'delete a picture', command: { type: 'delete', slide: 0, id: '4' }, parts: [...ONE, RELS, MEDIA, /^\[Content_Types\]/], aims: ['4'] },
  { name: 'add a text box', command: { type: 'addText', slide: 0, box: BOX, text: 'new' }, parts: ONE },
  { name: 'add a shape', command: { type: 'addShape', slide: 0, box: BOX, shape: 'ellipse', fill: '#00ff00' }, parts: ONE },
  { name: 'add a picture', command: { type: 'addPicture', slide: 0, box: BOX, bytes: OTHER }, parts: [...ONE, RELS, MEDIA, /^\[Content_Types\]/] },
  { name: 'add a slide', command: { type: 'addSlide', at: 1 }, parts: [...PRES, /^ppt\/slides\/(_rels\/)?slide3\.xml(\.rels)?$/] },
  { name: 'copy a slide', command: { type: 'copySlide', slide: 0 }, parts: [...PRES, /^ppt\/(slides|notesSlides|charts|comments|embeddings)\/(_rels\/)?(?!(slide1|slide2|notesSlide1|chart1|comment1)\.)[^/]+$/] },
  { name: 'move a slide', command: { type: 'moveSlide', slide: 0, to: 1 }, parts: [/^ppt\/presentation\.xml$/] },
  { name: 'delete a slide', command: { type: 'deleteSlide', slide: 1 }, parts: [...PRES, /^ppt\/slides\/(_rels\/)?slide2\.xml(\.rels)?$/] },
  { name: 'notes', command: { type: 'notes', slide: 0, text: 'say this\nand this' }, parts: [/^ppt\/notesSlides\/notesSlide1\.xml$/] },
  { name: 'a background colour', command: { type: 'background', slide: 0, color: '#123456' }, parts: ONE },
  { name: 'a background picture', command: { type: 'background', slide: 0, picture: OTHER }, parts: [...ONE, RELS, MEDIA, /^\[Content_Types\]/] },
];

describe('everything else in a .pptx stays', () => {
  for (const c of PPTX_CASES) it(c.name, () => {
    // Deleting the other slide leaves every piece; all of them are on the first.
    check(fullPptx(), PPTX_PIECES, 'slide' in c.command ? c.command.slide : 0, c);
  });
});

/* OpenDocument */

const place = (x: number) => `svg:x="${x}cm" svg:y="2cm" svg:width="3cm" svg:height="2cm"`;
const ODP_PIECES: Piece[] = [
  { of: 'a', xml: `<draw:frame draw:id="a" ${place(1)}><draw:text-box><text:p><text:bookmark-start text:name="m"/><text:span text:style-name="Mine">marked</text:span><text:bookmark-end text:name="m"/><text:a xlink:href="https://example.invalid/">link</text:a><text:page-number>1</text:page-number><office:annotation><text:p>a remark</text:p></office:annotation></text:p><text:list><text:list-item><text:p>top</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item></text:list></draw:text-box></draw:frame>` },
  { of: 'b', xml: `<draw:custom-shape draw:id="b" ${place(5)}><text:p>shape</text:p><draw:enhanced-geometry draw:type="non-primitive" svg:viewBox="0 0 10 10" draw:enhanced-path="M 0 0 L 10 10 N"/></draw:custom-shape>` },
  { of: 'g', xml: `<draw:g draw:id="g"><draw:rect draw:id="g1" ${place(9)}><text:p>in a group</text:p></draw:rect><draw:rect draw:id="g2" ${place(13)}/></draw:g>` },
  { of: 'l', xml: '<draw:line draw:id="l" svg:x1="1cm" svg:y1="8cm" svg:x2="6cm" svg:y2="9cm"/>' },
  { of: 't', xml: `<draw:frame draw:id="t" ${place(17)}><table:table><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>one</text:p></table:table-cell><table:table-cell><text:p>two</text:p></table:table-cell></table:table-row></table:table></draw:frame>` },
  { of: 'o', xml: `<draw:frame draw:id="o" ${place(21)}><draw:object xlink:href="./Object 1"/><draw:image xlink:href="./ObjectReplacements/Object 1"/></draw:frame>` },
  { of: 'n', xml: `<draw:frame draw:id="n" ${place(23)}><draw:text-box><text:p text:style-name="Para"><text:span text:style-name="Outer">big <text:span text:style-name="Inner" text:class-names="Extra">red <text:a xlink:href="https://example.invalid/n">site</text:a></text:span> end</text:span><text:line-break/>next</text:p></draw:text-box></draw:frame>` },
  { of: 'styles', xml: '<style:style style:name="Para" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="30pt"/></style:style><style:style style:name="Outer" style:family="text"><style:text-properties fo:font-size="40pt" fo:font-weight="bold"/></style:style><style:style style:name="Inner" style:family="text" style:parent-style-name="Outer"><style:text-properties fo:color="#aa0000" style:text-underline-style="solid"/></style:style>' },
  { of: 'anim', xml: '<anim:par presentation:node-type="timing-root"><anim:seq><anim:par><anim:set smil:targetElement="b"/></anim:par></anim:seq></anim:par>' },
  { of: 'notes', xml: '<text:p>say this</text:p>' },
  { of: 'part', xml: '<office:document-settings><config:config-item config:name="x">1</config:config-item></office:document-settings>' },
  { of: 'part', xml: '<office:document-meta><dc:title>made up</dc:title></office:document-meta>' },
  { of: 'part', xml: '<chart>office:chart</chart>' },
  { of: 'part', xml: '<something keep="yes"/>' },
];
function fullOdp(): Uint8Array {
  return odp((p) => {
    const of = (name: string) => ODP_PIECES.find((x) => x.of === name)!.xml;
    const ns = ['anim', 'smil', 'table'].filter((n) => !t(p['content.xml']).includes(`xmlns:${n}=`)).map((n) => ` xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n === 'anim' ? 'animation' : n === 'smil' ? 'smil-compatible' : 'table'}:1.0"`).join('');
    if (ns) edit(p, 'content.xml', '<office:document-content', `<office:document-content${ns}`);
    // A third page with everything on it, after the two of the fixture.
    const page = `<draw:page draw:name="three" draw:master-page-name="Default">${['a', 'b', 'g', 'l', 't', 'o', 'n', 'anim'].map(of).join('')}<presentation:notes><draw:frame presentation:class="notes" ${place(1)}><draw:text-box>${of('notes')}</draw:text-box></draw:frame></presentation:notes></draw:page>`;
    edit(p, 'content.xml', '</office:presentation>', `${page}</office:presentation>`);
    edit(p, 'content.xml', '</office:automatic-styles>', `${of('styles')}</office:automatic-styles>`);
    p['settings.xml'] = b(ODP_PIECES.find((x) => x.xml.includes('document-settings'))!.xml);
    p['meta.xml'] = b(ODP_PIECES.find((x) => x.xml.includes('document-meta'))!.xml);
    p['Object 1/content.xml'] = b('<chart>office:chart</chart>');
    p['ObjectReplacements/Object 1'] = PNG;
    p['extra/unknown.xml'] = b('<something keep="yes"/>');
    p['Thumbnails/thumbnail.png'] = PNG;
  });
}

const CONTENT = [/^content\.xml$/];
const ADDS = [...CONTENT, /^Pictures\//, /^META-INF\/manifest\.xml$/];
const on = (id: string) => ({ slide: 2, id });
const ODP_CASES: Case[] = [
  { name: 'text', command: { type: 'text', ...on('g1'), text: 'typed' }, parts: CONTENT, aims: ['g', 'g1'] },
  { name: 'text beside marks and a remark', command: { type: 'text', ...on('a'), text: 'markedlink1\ntop\nunder\nnew' }, parts: CONTENT, aims: ['a'] },
  { name: 'format', command: { type: 'format', ...on('a'), format: { italic: true } }, parts: CONTENT, aims: ['a'] },
  { name: 'format of a range', command: { type: 'format', ...on('b'), format: { color: '#ff0000' }, range: [1, 3] }, parts: CONTENT, aims: ['b'] },
  { name: 'paragraph', command: { type: 'paragraph', ...on('b'), align: 'right' }, parts: CONTENT, aims: ['b'] },
  { name: 'text in spans inside spans', command: { type: 'text', ...on('n'), text: 'big red site and on\vnext' }, parts: CONTENT, aims: ['n'] },
  { name: 'format of spans inside spans', command: { type: 'format', ...on('n'), format: { italic: true } }, parts: CONTENT, aims: ['n'] },
  { name: 'format of part of spans inside spans', command: { type: 'format', ...on('n'), format: { color: '#0000ff' }, range: [2, 10] }, parts: CONTENT, aims: ['n'] },
  { name: 'move', command: { type: 'move', ...on('a'), x: 5, y: 5 }, parts: CONTENT, aims: ['a'] },
  { name: 'resize', command: { type: 'resize', ...on('b'), w: 50, h: 60 }, parts: CONTENT, aims: ['b'] },
  { name: 'rotate', command: { type: 'rotate', ...on('b'), angle: 30 }, parts: CONTENT, aims: ['b'] },
  { name: 'order', command: { type: 'order', ...on('a'), to: 'front' }, parts: CONTENT },
  // The only animation was that box's.
  { name: 'delete', command: { type: 'delete', ...on('b') }, parts: CONTENT, aims: ['b', 'anim'], drops: 'animations' },
  { name: 'delete an object', command: { type: 'delete', ...on('o') }, parts: [...CONTENT, /^Object/, /^META-INF/], aims: ['o', 'part'] },
  { name: 'add a text box', command: { type: 'addText', slide: 2, box: BOX, text: 'new' }, parts: CONTENT },
  { name: 'add a shape', command: { type: 'addShape', slide: 2, box: BOX, shape: 'ellipse', fill: '#00ff00' }, parts: CONTENT },
  { name: 'add a picture', command: { type: 'addPicture', slide: 2, box: BOX, bytes: OTHER }, parts: ADDS },
  { name: 'add a slide', command: { type: 'addSlide', at: 1 }, parts: CONTENT },
  { name: 'copy a slide', command: { type: 'copySlide', slide: 2 }, parts: CONTENT },
  { name: 'move a slide', command: { type: 'moveSlide', slide: 2, to: 0 }, parts: CONTENT },
  { name: 'delete a slide', command: { type: 'deleteSlide', slide: 0 }, parts: [...ADDS] },
  { name: 'notes', command: { type: 'notes', slide: 2, text: 'say this\nand this' }, parts: CONTENT },
  { name: 'a background colour', command: { type: 'background', slide: 2, color: '#123456' }, parts: CONTENT },
  { name: 'a background picture', command: { type: 'background', slide: 2, picture: OTHER }, parts: [...ADDS, /^styles\.xml$/] },
];

describe('everything else in an .odp stays', () => {
  it('starts with what the cases expect', () => {
    const deck = open(fullOdp());
    expect(deck.slide(2).items.map((i) => i.id)).toEqual(['a', 'b', 'g', 'l', 't', 'o', 'n']);
    expect(plainText(deck.slide(2).items[0].text)).toContain('under');
  });
  it('formats the same text again and again without one span piling up on another', () => {
    const deck = open(fullOdp());
    const look = () => deck.slide(2).items.find((i) => i.id === 'n')!.text![0].runs;
    const depth = () => {
      const xml = t(parts(save(deck))['content.xml']);
      const box = xml.slice(xml.indexOf('draw:id="n"'), xml.indexOf('next</', xml.indexOf('draw:id="n"')));
      let now = 0, most = 0;
      for (const [tag] of box.matchAll(/<\/?text:span\b[^>]*>/g)) most = Math.max(most, (now += tag.startsWith('</') ? -1 : 1));
      return most;
    };
    deck.run({ type: 'format', slide: 2, id: 'n', format: { italic: true } });
    const once = depth();
    for (const format of [{ bold: false }, { color: '#00aa00' }, { italic: false }, { italic: true }]) deck.run({ type: 'format', slide: 2, id: 'n', format });
    expect(depth()).toBe(once);
    expect(look().every((r) => r.italic && !r.bold && r.color === '#00aa00')).toBe(true);
    expect(look()[0].size).toBe(40);
    expect(t(parts(save(deck))['content.xml'])).toContain('text:class-names="Extra"');
  });
  for (const c of ODP_CASES) it(c.name, () => {
    check(fullOdp(), ODP_PIECES, 'slide' in c.command ? c.command.slide : 0, c);
  });
});
