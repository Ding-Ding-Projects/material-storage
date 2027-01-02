// One wide check: decks full of many kinds of content, every kind of edit, and everything the edit
// was not about compared before and after.
import { describe, it, expect } from 'vitest';
import { open, save, type Command, type Deck, type Item, type Slide } from '../src/docs/slides';
import { readZip, type Entries } from '../src/tools/convert/archive';
import { b, t, PNG, pptx, odp } from './docs-slides-fixtures';
import { idsTwice } from './docs-slides-ids';

const edit = (p: Entries, name: string, find: string | RegExp, put: string) => {
  const before = t(p[name]), after = before.replace(find, () => put);
  expect(after, `${name} has ${find}`).not.toBe(before);
  p[name] = b(after);
};
const xfrm = '<a:xfrm><a:off x="127000" y="254000"/><a:ext cx="1270000" cy="635000"/></a:xfrm>';
const psp = (id: number, body: string, ph = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrm}<a:prstGeom prst="ellipse"/></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr i="1"/><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp>`;

const richPptx = () => pptx((p) => {
  edit(p, 'ppt/slides/slide1.xml', '</p:spTree>', `${[
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="20" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm}</p:grpSpPr>${psp(21, 'inside')}</p:grpSp>`,
    `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="22" name="Line"/><p:cNvCxnSpPr><a:stCxn id="23" idx="0"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm}</p:spPr></p:cxnSp>`,
    psp(23, 'an oval'),
    `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="a14" xmlns:a14="u">${psp(24, 'newer')}</mc:Choice><mc:Fallback/></mc:AlternateContent>`,
    `<p:sp><p:nvSpPr><p:cNvPr id="25" name="Free"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm}<a:custGeom><a:pathLst><a:path w="10" h="10"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="10" y="10"/></a:lnTo></a:path></a:pathLst></a:custGeom></p:spPr></p:sp>`,
    // A flipped group.
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="26" name="Flipped"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm.replace('<a:xfrm>', '<a:xfrm flipH="1">')}</p:grpSpPr>${psp(27, 'mirrored')}</p:grpSp>`,
  ].join('')}</p:spTree>`);
  // An effect, and one that waits for a box to be clicked.
  const effect = '<p:par><p:cTn presetClass="entr"><p:childTnLst><p:set><p:cBhvr><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par>';
  // One that brings in the first line of a box alone.
  const line = effect.replace('<p:spTgt spid="3"/>', '<p:spTgt spid="3"><p:txEl><p:pRg st="0" end="0"/></p:txEl></p:spTgt>');
  edit(p, 'ppt/slides/slide1.xml', '</p:sld>', `<p:timing><p:tnLst><p:par><p:cTn><p:childTnLst><p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>${effect}${line}</p:childTnLst></p:cTn></p:seq><p:seq><p:cTn nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick"><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cond></p:stCondLst><p:childTnLst>${effect}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`);
  p['ppt/commentAuthors.xml'] = b('<p:cmAuthorLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cmAuthor id="0" name="A" initials="A" lastIdx="1" clrIdx="0"/></p:cmAuthorLst>');
  p['ppt/comments/comment1.xml'] = b('<p:cmLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cm authorId="0" idx="1"><p:pos x="1" y="1"/><p:text>Hi</p:text></p:cm></p:cmLst>');
  edit(p, 'ppt/slides/_rels/slide1.xml.rels', '</Relationships>', '<Relationship Id="cm" Type="a/comments" Target="../comments/comment1.xml"/></Relationships>');
  edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', '<Relationship Id="rIdA" Type="a/commentAuthors" Target="commentAuthors.xml"/></Relationships>');
  p['ppt/notesSlides/notesSlide1.xml'] = b('<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Remember this</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>');
  edit(p, 'ppt/slides/_rels/slide1.xml.rels', '</Relationships>', '<Relationship Id="n" Type="a/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>');
  // A second layout that maps the colours its own way, and a third slide on it.
  p['ppt/slideLayouts/slideLayout2.xml'] = b(t(p['ppt/slideLayouts/slideLayout1.xml']).replace('</p:cSld>', '</p:cSld><p:clrMapOvr><a:overrideClrMapping accent2="accent1"/></p:clrMapOvr>'));
  p['ppt/slideLayouts/_rels/slideLayout2.xml.rels'] = p['ppt/slideLayouts/_rels/slideLayout1.xml.rels'];
  edit(p, 'ppt/slideMasters/_rels/slideMaster1.xml.rels', '</Relationships>', '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout2.xml"/></Relationships>');
  p['ppt/slides/slide3.xml'] = b(t(p['ppt/slides/slide2.xml']).replace('Untouched', 'Third'));
  p['ppt/slides/_rels/slide3.xml.rels'] = b(t(p['ppt/slides/_rels/slide2.xml.rels']).replace('slideLayout1.xml', 'slideLayout2.xml'));
  edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', '<Relationship Id="rId9" Type="a/slide" Target="slides/slide3.xml"/></Relationships>');
  edit(p, 'ppt/presentation.xml', '</p:sldIdLst>', '<p:sldId id="258" r:id="rId9"/></p:sldIdLst>');
});

const box = (id: string, inner: string) => `<draw:frame draw:id="${id}" svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="2cm">${inner}</draw:frame>`;
const richOdp = () => odp((p) => {
  const ns = [['anim', 'animation'], ['smil', 'smil-compatible']].filter(([n]) => !t(p['content.xml']).includes(`xmlns:${n}=`)).map(([n, of]) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${of}:1.0" `).join('');
  edit(p, 'content.xml', '<office:document-content ', `<office:document-content ${ns}`);
  edit(p, 'content.xml', '</office:automatic-styles>', '<style:style style:name="co1" style:family="table-column"><style:table-column-properties style:column-width="2cm"/></style:style></office:automatic-styles>');
  edit(p, 'content.xml', '</office:automatic-styles>', '<text:list-style style:name="L"><text:list-level-style-bullet text:level="1" text:bullet-char="-"/></text:list-style></office:automatic-styles>');
  edit(p, 'content.xml', '<draw:frame draw:id="keep"', `${[
    box('list', '<draw:text-box><text:list text:style-name="L"><text:list-item><text:p xml:id="line1" text:id="line1">one</text:p></text:list-item><text:list-item><text:p xml:id="line2">two <text:span text:style-name="T1">bold</text:span></text:p></text:list-item></text:list></draw:text-box>'),
    box('table', '<table:table><table:table-column table:style-name="co1" table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>A1</text:p></table:table-cell><table:table-cell><text:p>B1</text:p></table:table-cell></table:table-row></table:table>'),
    box('chart', '<draw:object xlink:href="./Object 1"/>'),
    '<draw:g draw:id="group"><draw:rect draw:id="in" svg:x="2cm" svg:y="2cm" svg:width="1cm" svg:height="1cm"><text:p>inside</text:p></draw:rect></draw:g>',
    '<draw:line draw:id="line" svg:x1="1cm" svg:y1="1cm" svg:x2="3cm" svg:y2="2cm"/>',
    '<draw:custom-shape draw:id="turned" svg:x="5cm" svg:y="5cm" svg:width="2cm" svg:height="1cm"><draw:enhanced-geometry draw:type="ooxml-rtTriangle" draw:mirror-horizontal="true"/></draw:custom-shape>',
    '<draw:connector draw:id="joined" draw:start-shape="list" draw:end-shape="in" svg:x1="1cm" svg:y1="1cm" svg:x2="3cm" svg:y2="2cm"/>',
    '<anim:par presentation:node-type="timing-root"><anim:seq><anim:par smil:begin="next"><anim:set smil:targetElement="line2"/></anim:par></anim:seq><anim:seq smil:begin="keep.click"><anim:par><anim:set smil:targetElement="line1"/></anim:par></anim:seq></anim:par>',
  ].join('')}<draw:frame draw:id="keep"`);
  edit(p, 'content.xml', '</office:presentation>', '<draw:page draw:name="three" draw:master-page-name="Other"><draw:frame presentation:class="title"><draw:text-box><text:p>Placed by the master</text:p></draw:text-box></draw:frame></draw:page></office:presentation>');
  edit(p, 'styles.xml', '</office:master-styles>', '<style:master-page style:name="Other" style:page-layout-name="PM"><draw:g presentation:class="title"><draw:rect svg:x="1cm" svg:y="1cm" svg:width="9cm" svg:height="2cm"/></draw:g><draw:ellipse svg:x="0cm" svg:y="0cm" svg:width="1cm" svg:height="1cm"/></style:master-page></office:master-styles>');
  p['Object 1/content.xml'] = b('<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:chart="urn:oasis:names:tc:opendocument:xmlns:chart:1.0"><office:chart/></office:document-content>');
});

const parts = (deck: Deck) => readZip(save(deck));
const changed = (a: Entries, z: Entries) => [...new Set([...Object.keys(a), ...Object.keys(z)])]
  .filter((n) => !a[n] || !z[n] || a[n].length !== z[n].length || a[n].some((v, i) => v !== z[n][i]));
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
/** The markup of each page of content.xml, by its name. */
const pages = (x: Entries) => new Map([...t(x['content.xml']).matchAll(/<draw:page draw:name="([^"]*)".*?<\/draw:page>/gs)].map((m) => [m[1], m[0]]));

/** One edit, and what it is allowed to have changed. */
interface Edit {
  command: Command;
  /** Boxes that may differ, on the slide of the command. */
  boxes?: string[];
  /** Fields of that slide, besides its boxes, that may differ. */
  fields?: (keyof Slide)[];
  /** Parts of a .pptx that may differ; of an .odp, besides content.xml. */
  parts: RegExp;
  /** What the saved slide must hold: animations stay on the lines they were on. */
  holds?: RegExp;
}

function check(file: Uint8Array, kind: 'pptx' | 'odp', { command, boxes = [], fields = [], parts: allowed, holds }: Edit) {
  const deck = open(file);
  const before = plain(deck.slides), was = parts(deck);
  const result = deck.run(command);
  const after = plain(deck.slides), now = parts(deck);
  const what = `${kind} ${command.type}`;

  for (const name of changed(was, now)) if (!(kind === 'odp' && name === 'content.xml')) expect(name, `${what} changed a part`).toMatch(allowed);

  // The slides of before, in the order they are now expected in.
  const expected: (Slide | undefined)[] = [...before];
  const at = 'slide' in command ? command.slide : 0;
  if (command.type === 'addSlide') expected.splice(result.slide!, 0, undefined);
  else if (command.type === 'copySlide') expected.splice(result.slide!, 0, undefined);
  else if (command.type === 'moveSlide') expected.splice(result.slide!, 0, ...expected.splice(at, 1));
  else if (command.type === 'deleteSlide') expected.splice(at, 1);
  else expected[at] = undefined;
  expect(after, what).toHaveLength(expected.length);
  expected.forEach((s, i) => { if (s) expect(after[i], `${what}: slide ${i}`).toEqual(s); });
  if (command.type === 'copySlide') {
    const bare = (s: Slide) => JSON.parse(JSON.stringify(s, (k, v) => (k === 'id' || k === 'name' && typeof v === 'string' && /^page\d+$/.test(v) ? undefined : v)));
    const { name: _a, ...copy } = bare(after[result.slide!]), { name: _b, ...source } = bare(before[at]);
    expect(copy, what).toEqual(source);
  }

  // The slide that was edited: everything but what the command names is as it was.
  if (!['addSlide', 'copySlide', 'moveSlide', 'deleteSlide'].includes(command.type)) {
    const old = before[at], fresh = after[at];
    const touched = new Set([...boxes, ...(result.id && command.type.startsWith('add') ? [result.id] : [])]);
    const rest = (items: Item[]) => items.filter((i) => !touched.has(i.id));
    if (command.type === 'order') expect([...fresh.items].sort((a, z) => a.id.localeCompare(z.id)), what).toEqual([...old.items].sort((a, z) => a.id.localeCompare(z.id)));
    else expect(rest(fresh.items), `${what}: other boxes`).toEqual(rest(old.items));
    for (const key of Object.keys(old) as (keyof Slide)[]) if (key !== 'items' && !fields.includes(key)) expect(fresh[key], `${what}: ${key}`).toEqual(old[key]);
    expect(fresh, `${what} did something`).not.toEqual(old);
  }
  // Every other page of an .odp is written as it was, letter for letter.
  if (kind === 'odp') {
    const own = pages(was), next = pages(now);
    const edited = ['addSlide', 'copySlide', 'moveSlide', 'deleteSlide'].includes(command.type) ? (command.type === 'deleteSlide' ? before[at].id : undefined) : before[at].id;
    for (const [name, markup] of own) if (name !== edited) expect(next.get(name), `${what}: page ${name}`).toBe(markup);
  }

  if (holds) expect(t(now[kind === 'odp' ? 'content.xml' : 'ppt/slides/slide1.xml']), `${what}: kept with its line`).toMatch(holds);
  expect(idsTwice(save(deck)), `${what}: ids used twice`).toEqual([]);
  // What is saved reads as what is shown, and taking the edit back gives every byte again.
  expect(plain(open(save(deck)).slides), `${what}: saved and opened`).toEqual(after);
  expect(deck.undo()).toBe(true);
  expect(changed(was, parts(deck)), `${what}: undo`).toEqual([]);
  expect(plain(deck.slides), `${what}: undo`).toEqual(before);
  expect(deck.redo()).toBe(true);
  expect(changed(now, parts(deck)), `${what}: redo`).toEqual([]);
  expect(plain(deck.slides), `${what}: redo`).toEqual(after);
}

const here = { x: 10, y: 10, w: 100, h: 50 };

describe('every kind of edit leaves everything else as it was', () => {
  const S1 = /^ppt\/slides\/slide1\.xml$/;
  const SLIDES = /^(\[Content_Types\]\.xml|ppt\/presentation\.xml|ppt\/_rels\/presentation\.xml\.rels|ppt\/(slides|notesSlides|charts|comments)\/.*|ppt\/commentAuthors\.xml)$/;
  const one = { slide: 0 };
  const edits: Edit[] = [
    { command: { type: 'text', ...one, id: '23', text: 'new words' }, boxes: ['23'], parts: S1 },
    { command: { type: 'text', ...one, id: '6', cell: [0, 1], text: 'B1' }, boxes: ['6'], parts: S1 },
    { command: { type: 'text', ...one, id: '2', text: 'Title\nagain' }, boxes: ['2'], fields: ['name'], parts: S1 },
    { command: { type: 'format', ...one, id: '3', format: { bold: true, color: '#ff0000', font: 'F', size: 30 } }, boxes: ['3'], parts: S1 },
    { command: { type: 'paragraph', ...one, id: '3', align: 'right', level: 1 }, boxes: ['3'], parts: S1 },
    { command: { type: 'move', ...one, id: '20', x: 200, y: 200 }, boxes: ['20'], parts: S1 },
    { command: { type: 'resize', ...one, id: '6', w: 400, h: 80 }, boxes: ['6'], parts: S1 },
    { command: { type: 'rotate', ...one, id: '23', angle: 45 }, boxes: ['23'], parts: S1 },
    { command: { type: 'order', ...one, id: '4', to: 'front' }, parts: S1 },
    // The connector that ended on the oval lets go of it, and keeps its place.
    { command: { type: 'delete', ...one, id: '23' }, boxes: ['23'], parts: S1 },
    { command: { type: 'addText', ...one, box: here, text: 'added' }, parts: S1 },
    { command: { type: 'addShape', ...one, box: here, shape: 'diamond', fill: '#00ff00' }, parts: S1 },
    { command: { type: 'addPicture', ...one, box: here, bytes: PNG }, parts: /^(\[Content_Types\]\.xml|ppt\/media\/.*|ppt\/slides\/(_rels\/)?slide1\.xml(\.rels)?)$/ },
    { command: { type: 'notes', ...one, text: 'other notes' }, fields: ['notes'], parts: /^ppt\/notesSlides\/notesSlide1\.xml$/ },
    { command: { type: 'notes', slide: 2, text: 'first notes' }, fields: ['notes'], parts: /^(\[Content_Types\]\.xml|ppt\/presentation\.xml|ppt\/_rels\/presentation\.xml\.rels|ppt\/(notesSlides|notesMasters|theme)\/.*|ppt\/slides\/_rels\/slide3\.xml\.rels)$/ },
    { command: { type: 'background', ...one, color: '#123456' }, fields: ['background'], parts: S1 },
    { command: { type: 'background', slide: 2, picture: PNG }, fields: ['background'], parts: /^(\[Content_Types\]\.xml|ppt\/media\/.*|ppt\/slides\/(_rels\/)?slide3\.xml(\.rels)?)$/ },
    { command: { type: 'addSlide', at: 1 }, parts: SLIDES },
    { command: { type: 'copySlide', slide: 0 }, parts: SLIDES },
    { command: { type: 'moveSlide', slide: 2, to: 0 }, parts: /^ppt\/presentation\.xml$/ },
    // The picture only this slide showed leaves with it.
    { command: { type: 'deleteSlide', slide: 0 }, parts: new RegExp(`${SLIDES.source}|^ppt/media/image1\\.png$`) },
  ];
  edits.push({ command: { type: 'text', ...one, id: '3', text: 'new\nFirst\nSecond & last' }, boxes: ['3'], parts: S1, holds: /<p:pRg st="1" end="1"\/>/ });
  it.each(edits.map((e, i) => [i, e.command.type, e] as const))('.pptx %i: %s', (_i, _type, e) => {
    check(richPptx(), 'pptx', e);
  });

  const NONE = /^$/;
  const PICTURES = /^(styles\.xml|META-INF\/manifest\.xml|Pictures\/.*)$/;
  const two = { slide: 1 };
  const odpEdits: Edit[] = [
    { command: { type: 'text', ...two, id: 'list', text: 'one\nnew\ntwo bold' }, boxes: ['list'], parts: NONE, holds: /<text:p xml:id="line2">two / },
    { command: { type: 'text', ...two, id: 'table', cell: [0, 0], text: 'changed' }, boxes: ['table'], parts: NONE },
    { command: { type: 'format', ...two, id: 'list', format: { italic: true }, range: [0, 5] }, boxes: ['list'], parts: NONE },
    { command: { type: 'paragraph', ...two, id: 'list', align: 'center' }, boxes: ['list'], parts: NONE },
    { command: { type: 'move', ...two, id: 'group', x: 100, y: 100 }, boxes: ['group'], parts: NONE },
    { command: { type: 'move', slide: 2, id: 'ms-PLACED', x: 5, y: 5 }, parts: NONE },
    { command: { type: 'resize', ...two, id: 'line', w: 50, h: 5 }, boxes: ['line'], parts: NONE },
    { command: { type: 'rotate', ...two, id: 'keep', angle: 30 }, boxes: ['keep'], parts: NONE },
    { command: { type: 'order', ...two, id: 'keep', to: 'back' }, parts: NONE },
    { command: { type: 'resize', ...two, id: 'table', w: 300, h: 60 }, boxes: ['table'], parts: NONE },
    { command: { type: 'delete', ...two, id: 'chart' }, boxes: ['chart'], parts: /^(META-INF\/manifest\.xml|Object 1\/.*)$/ },
    { command: { type: 'addText', ...two, box: here, text: 'added' }, parts: NONE },
    { command: { type: 'addShape', ...two, box: here, shape: 'rightArrow' }, parts: NONE },
    { command: { type: 'addPicture', ...two, box: here, bytes: PNG }, parts: PICTURES },
    { command: { type: 'notes', slide: 0, text: 'other notes' }, fields: ['notes'], parts: NONE },
    { command: { type: 'background', ...two, color: '#123456' }, fields: ['background'], parts: NONE },
    { command: { type: 'background', ...two, picture: PNG }, fields: ['background'], parts: PICTURES },
    { command: { type: 'addSlide', at: 1 }, parts: NONE },
    { command: { type: 'copySlide', slide: 1 }, parts: NONE },
    { command: { type: 'moveSlide', slide: 2, to: 0 }, parts: NONE },
    { command: { type: 'deleteSlide', slide: 0 }, parts: /^(META-INF\/manifest\.xml|Pictures\/a\.png)$/ },
  ];
  it.each(odpEdits.map((e, i) => [i, e.command.type, e] as const))('.odp %i: %s', (_i, _type, e) => {
    const file = richOdp();
    // A shape with no name of its own is given one when read; the master gave it its place.
    if ('id' in e.command && e.command.id === 'ms-PLACED') {
      const placed = open(file).slide(2).items[0];
      expect(placed).toMatchObject({ placeholder: 'title', w: expect.closeTo((9 * 72) / 2.54, 3) });
      check(file, 'odp', { ...e, command: { ...e.command, id: placed.id }, boxes: [placed.id] });
    } else check(file, 'odp', e);
  });
});
