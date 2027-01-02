// Every list that names or counts slides says the same thing after slides are added, copied, moved
// and deleted, and removing one animation takes nothing of another box with it.
import { describe, it, expect } from 'vitest';
import { open, save, type Deck, type Command } from '../src/docs/slides';
import { readZip, type Entries } from '../src/tools/convert/archive';
import { parseXml, attrOf, all, child, children, elements, textOf, type El } from '../src/docs/slides/xml';
import { b, t, pptx, odp } from './docs-slides-fixtures';

const edit = (p: Entries, name: string, find: string | RegExp, put: string) => {
  const was = t(p[name]);
  expect(was).toMatch(find);
  p[name] = b(was.replace(find, put));
};
const xml = (parts: Entries, name: string) => parseXml(t(parts[name])).root;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';

const section = (name: string, ids: number[]) => `<p14:section name="${name}" id="{${name}}"><p14:sldIdLst>${ids.map((i) => `<p14:sldId id="${i}"/>`).join('')}</p14:sldIdLst></p14:section>`;
const sections = (...list: string[]) => (p: Entries) => edit(p, 'ppt/presentation.xml', '</p:presentation>', `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="${P14}">${list.join('')}</p14:sectionLst></p:ext></p:extLst></p:presentation>`);
const titles = (...list: string[]) => list.map((s) => `<vt:lpstr>${s}</vt:lpstr>`).join('');
const APP = `<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Slides>2</Slides><Notes>0</Notes><HiddenSlides>1</HiddenSlides><HeadingPairs><vt:vector size="6" baseType="variant"><vt:variant><vt:lpstr>Theme</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant><vt:variant><vt:lpstr>Slide Titles</vt:lpstr></vt:variant><vt:variant><vt:i4>2</vt:i4></vt:variant><vt:variant><vt:lpstr>Custom Shows</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="4" baseType="lpstr">${titles('Office Theme', 'Hello World', 'Untouched', 'Short show')}</vt:vector></TitlesOfParts></Properties>`;

/** A deck that lists its slides everywhere PowerPoint does. */
const listedPptx = () => pptx((p) => {
  sections(section('Intro', [256]), section('Body', [257]))(p);
  edit(p, 'ppt/presentation.xml', '<p:sldSz', '<p:custShowLst><p:custShow name="Short show" id="0"><p:sldLst><p:sld r:id="rId2"/><p:sld r:id="rId3"/></p:sldLst></p:custShow></p:custShowLst><p:sldSz');
  edit(p, 'ppt/slides/slide2.xml', '<p:sld ', '<p:sld show="0" ');
  p['docProps/app.xml'] = b(APP);
  edit(p, '_rels/.rels', '</Relationships>', `<Relationship Id="rId2" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  // The outline view names slides by relationships of its own.
  p['ppt/viewProps.xml'] = b(`<?xml version="1.0"?><p:viewPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${REL}"><p:outlineViewPr><p:sldLst><p:sld r:id="rId1" collapse="1"/><p:sld r:id="rId2"/></p:sldLst></p:outlineViewPr></p:viewPr>`);
  p['ppt/_rels/viewProps.xml.rels'] = b(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="${REL}/slide" Target="slides/slide2.xml"/></Relationships>`);
  edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', `<Relationship Id="rId8" Type="${REL}/viewProps" Target="viewProps.xml"/></Relationships>`);
});

const resolve = (from: string, target: string) => new URL(target, `http://x/${from}`).pathname.slice(1);
const relsIn = (parts: Entries, name: string) => children(xml(parts, name), 'Relationship').map((r) => ({
  id: attrOf(r, 'Id')!, type: attrOf(r, 'Type')!.split('/').pop()!, external: attrOf(r, 'TargetMode') === 'External', target: attrOf(r, 'Target')!,
}));

/** What every list of a saved .pptx says, checked against the others. */
function agree(file: Uint8Array, what: string) {
  const parts = readZip(file);
  // Nothing in the package points at a part that is not there.
  for (const name of Object.keys(parts).filter((n) => n.endsWith('.rels'))) {
    const from = name.replace(/_rels\/([^/]*)\.rels$/, '$1');
    for (const r of relsIn(parts, name)) if (!r.external && !r.target.includes('vbaProject')) expect(parts[resolve(from, r.target)], `${what}: ${name} -> ${r.target}`).toBeDefined();
  }
  const pres = xml(parts, 'ppt/presentation.xml');
  const links = new Map(relsIn(parts, 'ppt/_rels/presentation.xml.rels').map((r) => [r.id, r]));
  const listed = children(child(pres, 'p:sldIdLst'), 'p:sldId');
  const slides = listed.map((s) => resolve('ppt/presentation.xml', links.get(attrOf(s, 'r:id')!)!.target));
  expect([...links.values()].filter((r) => r.type === 'slide').length, `${what}: slide relationships`).toBe(listed.length);
  const types = children(xml(parts, '[Content_Types].xml'), 'Override').map((e) => attrOf(e, 'PartName')!.slice(1));
  expect(types.filter((n) => /^ppt\/slides\//.test(n)).sort(), `${what}: content types`).toEqual([...slides].sort());
  for (const n of types) expect(parts[n], `${what}: content type of ${n}`).toBeDefined();
  const ids = listed.map((s) => attrOf(s, 'id'));
  const grouped = all(pres, 'p14:sectionLst').flatMap((l) => all(l, 'p14:sldId').map((e) => attrOf(e, 'id')));
  if (all(pres, 'p14:sectionLst').length) expect(grouped, `${what}: sections in the order of the slides`).toEqual(ids);
  for (const s of all(child(pres, 'p:custShowLst'), 'p:sld')) expect(links.get(attrOf(s, 'r:id')!)?.type, `${what}: custom show`).toBe('slide');
  if (parts['ppt/viewProps.xml']) {
    const own = new Set(relsIn(parts, 'ppt/_rels/viewProps.xml.rels').map((r) => r.id));
    for (const s of all(xml(parts, 'ppt/viewProps.xml'), 'p:sld')) expect(own.has(attrOf(s, 'r:id')!), `${what}: outline view`).toBe(true);
  }
  if (!parts['docProps/app.xml']) return;
  const app = xml(parts, 'docProps/app.xml');
  const value = (tag: string) => Number(textOf(child(app, tag)!));
  const notes = slides.filter((s) => parts[s.replace(/([^/]*)$/, '_rels/$1.rels')] && relsIn(parts, s.replace(/([^/]*)$/, '_rels/$1.rels')).some((r) => r.type === 'notesSlide'));
  const hidden = slides.filter((s) => attrOf(xml(parts, s), 'show') === '0');
  expect([value('Slides'), value('Notes'), value('HiddenSlides')], `${what}: app.xml counts`).toEqual([slides.length, notes.length, hidden.length]);
  const vector = (tag: string) => child(child(app, tag), 'vt:vector')!;
  const pairs = elements(vector('HeadingPairs')).map((v) => textOf(v));
  const names = elements(vector('TitlesOfParts')).map((v) => textOf(v));
  expect(Number(pairs[3]), `${what}: app.xml title count`).toBe(slides.length);
  expect(names.length, `${what}: app.xml titles`).toBe(Number(pairs[1]) + Number(pairs[3]) + Number(pairs[5]));
  expect(attrOf(vector('TitlesOfParts'), 'size'), `${what}: app.xml size`).toBe(String(names.length));
  // The titles follow their slides.
  const deck = open(file);
  names.slice(1, -1).forEach((n, i) => { if (n !== 'PowerPoint Presentation') expect(n, `${what}: title ${i}`).toBe(deck.slide(i).name); });
}

const EDITS: Command[] = [
  { type: 'copySlide', slide: 1 }, { type: 'addSlide', at: 0 }, { type: 'moveSlide', slide: 0, to: 3 }, { type: 'notes', slide: 2, text: 'say this' },
  { type: 'moveSlide', slide: 3, to: 0 }, { type: 'copySlide', slide: 2 }, { type: 'moveSlide', slide: 4, to: 1 }, { type: 'deleteSlide', slide: 1 },
  { type: 'addSlide', at: 4 }, { type: 'deleteSlide', slide: 0 }, { type: 'deleteSlide', slide: 0 }, { type: 'moveSlide', slide: 0, to: 2 }, { type: 'deleteSlide', slide: 1 },
];

it('holds every list of slides together while slides are added, copied, moved and deleted', () => {
  const deck = open(listedPptx());
  agree(save(deck), 'as opened');
  EDITS.forEach((c, i) => { deck.run(c); agree(save(deck), `step ${i} ${c.type}`); });
  while (deck.count) { deck.run({ type: 'deleteSlide', slide: 0 }); agree(save(deck), 'emptying'); }
  deck.run({ type: 'addSlide', at: 0 });
  agree(save(deck), 'first slide again');
});

describe('sections', () => {
  const read = (deck: Deck) => {
    const pres = xml(readZip(save(deck)), 'ppt/presentation.xml');
    return all(pres, 'p14:section').map((s) => all(s, 'p14:sldId').map((e) => Number(attrOf(e, 'id'))));
  };
  /** Slides 256, 257, 258, 259, the first two in one section. */
  const four = (list = sections(section('A', [256, 257]), section('B', [258, 259]))) => pptx((p) => {
    for (const n of [3, 4]) {
      p[`ppt/slides/slide${n}.xml`] = p['ppt/slides/slide2.xml'];
      edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', `<Relationship Id="s${n}" Type="${REL}/slide" Target="slides/slide${n}.xml"/></Relationships>`);
    }
    edit(p, 'ppt/presentation.xml', '</p:sldIdLst>', '<p:sldId id="258" r:id="s3"/><p:sldId id="259" r:id="s4"/></p:sldIdLst>');
    list(p);
  });
  it.each([
    [0, 1, [[257, 256], [258, 259]]],
    [1, 2, [[256], [258, 257, 259]]],
    [1, 3, [[256], [258, 259, 257]]],
    [2, 1, [[256, 258, 257], [259]]],
    [3, 0, [[259, 256, 257], [258]]],
    [1, 1, [[256, 257], [258, 259]]],
  ])('a slide moved from %i to %i is listed where it now is', (slide, to, expected) => {
    const deck = open(four());
    deck.run({ type: 'moveSlide', slide, to });
    expect(read(deck)).toEqual(expected);
  });
  it('a slide alone in its section stays there when it does not move', () => {
    const deck = open(four(sections(section('A', [256]), section('B', [257, 258, 259]))));
    deck.run({ type: 'moveSlide', slide: 0, to: 0 });
    expect(read(deck)).toEqual([[256], [257, 258, 259]]);
  });
  it('a deck without sections gets none', () => {
    const deck = open(pptx());
    for (const c of EDITS.slice(0, 3)) deck.run(c);
    expect(t(readZip(save(deck))['ppt/presentation.xml'])).not.toContain('section');
  });
});

describe('an animation taken out takes nothing of another box with it', () => {
  const tgt = (spid: number, line?: number) => `<p:tgtEl><p:spTgt spid="${spid}">${line === undefined ? '' : `<p:txEl><p:pRg st="${line}" end="${line}"/></p:txEl>`}</p:spTgt></p:tgtEl>`;
  const set = (spid: number, line?: number) => `<p:set><p:cBhvr><p:cTn dur="1"/>${tgt(spid, line)}</p:cBhvr></p:set>`;
  const par = (inner: string, cls = '') => `<p:par><p:cTn${cls}><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`;
  const timing = (inner: string) => pptx((p) => edit(p, 'ppt/slides/slide1.xml', '</p:sld>', `<p:timing><p:tnLst>${par(inner, ' nodeType="tmRoot"')}</p:tnLst></p:timing></p:sld>`));
  const slide = (deck: Deck) => t(readZip(save(deck))['ppt/slides/slide1.xml']);
  const targets = (deck: Deck) => [...slide(deck).matchAll(/spid="(\d+)"/g)].map((m) => m[1]);
  const cases: [string, string][] = [
    ['one par each, no presetClass', par(set(3, 1)) + par(set(4))],
    ['both in one par', par(set(3, 1) + set(4))],
    ['both in one effect', par(set(3, 1) + set(4), ' presetClass="entr"')],
    ['a picture with an effect beside a bare line', par(set(3, 1)) + par(set(4), ' presetClass="entr"')],
    ['in the main sequence', `<p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>${par(par(set(3, 1)))}${par(par(set(4)))}</p:childTnLst></p:cTn></p:seq>`],
  ];
  it.each(cases)('when a line is typed away: %s', (_name, inner) => {
    const deck = open(timing(inner));
    deck.run({ type: 'text', slide: 0, id: '3', text: 'First' });
    expect(targets(deck)).toEqual(['4']);
    expect(slide(deck)).not.toMatch(/<p:childTnLst\s*\/>|<p:childTnLst><\/p:childTnLst>/);
  });
  it.each(cases)('when a box is deleted: %s', (_name, inner) => {
    const deck = open(timing(inner));
    deck.run({ type: 'delete', slide: 0, id: '3' });
    expect(targets(deck)).toEqual(['4']);
    expect(slide(deck)).not.toMatch(/<p:childTnLst\s*\/>|<p:childTnLst><\/p:childTnLst>/);
  });
  it('keeps a step that only waits for the end of the box taken out', () => {
    const waits = `<p:par><p:cTn><p:stCondLst><p:cond delay="0"/><p:cond evt="onEnd">${tgt(3)}</p:cond></p:stCondLst><p:childTnLst>${set(4)}</p:childTnLst></p:cTn></p:par>`;
    const deck = open(timing(waits));
    deck.run({ type: 'delete', slide: 0, id: '3' });
    expect(targets(deck)).toEqual(['4']);
    expect(slide(deck)).toContain('<p:cond delay="0"/>');
  });
  it('and the slide keeps no timing once nothing is animated', () => {
    const deck = open(timing(par(set(3, 1))));
    deck.run({ type: 'delete', slide: 0, id: '3' });
    expect(slide(deck)).not.toContain('p:timing');
  });
});

describe('an .odp lists its pages by name', () => {
  const file = () => odp((p) => {
    edit(p, 'content.xml', '<office:document-content ', '<office:document-content xmlns:anim="urn:oasis:names:tc:opendocument:xmlns:animation:1.0" xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0" ');
    edit(p, 'content.xml', '</office:presentation>', '<draw:page draw:name="three" draw:master-page-name="Default"><draw:frame draw:id="f" svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="2cm"><draw:text-box><text:p>see <text:a xlink:href="#two">the second</text:a></text:p></draw:text-box><office:event-listeners><presentation:event-listener script:event-name="dom:click" presentation:action="show" xlink:href="#two"/></office:event-listeners></draw:frame></draw:page><presentation:settings presentation:start-page="two" presentation:show="only two"><presentation:show presentation:name="short" presentation:pages="one,two,three"/><presentation:show presentation:name="only two" presentation:pages="two"/></presentation:settings></office:presentation>');
  });
  function agreeOdp(bytes: Uint8Array, what: string) {
    const content = xml(readZip(bytes), 'content.xml');
    const names = new Set(all(content, 'draw:page').map((p) => attrOf(p, 'draw:name')));
    const walk = (e: El) => {
      const named = [attrOf(e, 'presentation:start-page'), ...(attrOf(e, 'presentation:pages')?.split(',') ?? []), /^#(.*)/.exec(attrOf(e, 'xlink:href') ?? '')?.[1]];
      for (const n of named) if (n !== undefined) expect(names.has(n), `${what}: ${e.name} names page ${n}`).toBe(true);
      expect(attrOf(e, 'presentation:pages'), `${what}: a show of no pages`).not.toBe('');
      const shows = children(e, 'presentation:show').map((s) => attrOf(s, 'presentation:name'));
      if (e.tag === 'presentation:settings' && attrOf(e, 'presentation:show') !== undefined) expect(shows, `${what}: the show to run`).toContain(attrOf(e, 'presentation:show'));
      elements(e).forEach(walk);
    };
    walk(content);
  }
  it('holds them together while slides are added, copied, moved and deleted', () => {
    const deck = open(file());
    agreeOdp(save(deck), 'as opened');
    for (const c of [{ type: 'copySlide', slide: 1 }, { type: 'moveSlide', slide: 3, to: 0 }, { type: 'deleteSlide', slide: 2 }, { type: 'addSlide', at: 1 }] as Command[]) {
      deck.run(c);
      agreeOdp(save(deck), c.type);
    }
    // The words of a link whose page went are still there.
    expect(t(readZip(save(deck))['content.xml'])).toContain('the second');
    expect(t(readZip(save(deck))['content.xml'])).toMatch(/presentation:pages="one,three"/);
  });
});

describe('long lists', () => {
  it('types very many tabs into an .odp box', () => {
    const deck = open(odp());
    const id = deck.slide(1).items[0].id;
    const words = 'a\t'.repeat(90_000);
    deck.run({ type: 'text', slide: 1, id, text: words });
    expect(deck.slide(1).items[0].text![0].runs.map((r) => r.text).join('')).toBe(words);
  }, 60_000);
});
