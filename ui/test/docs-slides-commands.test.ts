// The commands the slide screen needs beyond text and places, in both formats, each read back from the saved file.
import { describe, it, expect } from 'vitest';
import { open, save, plainText, type Command, type Deck, type Item } from '../src/docs/slides';
import { readZip, writeZip } from '../src/tools/convert/archive';
import { idsTwice } from './docs-slides-ids';
import { b, t, PNG, pptx, odp, odpParts, pptxParts } from './docs-slides-fixtures';

const near = (i: Item) => [i.x, i.y, i.w, i.h].map((v) => Math.round(v));
const item = (deck: Deck, id: string, slide = 0) => deck.slide(slide).items.find((i) => i.id === id)!;
/** Opens what was saved, after looking for ids used twice. */
const again = (deck: Deck) => { const bytes = save(deck); expect(idsTwice(bytes)).toEqual([]); return open(bytes, deck.name); };
const CASES = [['pptx', pptx, pptxParts], ['odp', odp, odpParts]] as const;

describe.each(CASES)('%s', (_kind, file, parts) => {
  const ready = () => open(file(), 'a');
  const all = (deck: Deck) => deck.slide(0).items;
  const add = (deck: Deck, text = 'One\nTwo\nThree') => deck.run({ type: 'addText', slide: 0, box: { x: 100, y: 100, w: 200, h: 80 }, text }).id!;
  const undone = (deck: Deck) => {
    while (deck.undo());
    const out = readZip(save(deck));
    for (const [name, data] of Object.entries(parts())) expect(t(out[name]), name).toBe(t(data));
  };

  it('places, sizes and turns in one step', () => {
    const deck = ready(), id = add(deck);
    deck.run({ type: 'place', slide: 0, id, x: 50, y: 60, w: 120, h: 40, rot: 30 });
    let now = item(again(deck), id);
    expect(near(now)).toEqual([50, 60, 120, 40]);
    expect(now.rot).toBeCloseTo(30, 1);
    deck.undo();
    expect(near(item(deck, id))).toEqual([100, 100, 200, 80]);
    const line = deck.run({ type: 'addShape', slide: 0, shape: 'line', box: { x: 10, y: 10, w: 100, h: 50 } }).id!;
    deck.run({ type: 'place', slide: 0, id: line, x: 10, y: 10, w: 90, h: 50, flipV: true });
    now = item(again(deck), line);
    expect([now.flipV, ...near(now)]).toEqual([true, 10, 10, 90, 50]);
  });

  it('makes and takes away bullets and numbers, line by line', () => {
    const deck = ready(), id = add(deck);
    const marks = (d: Deck) => item(d, id).text!.map((p) => p.bullet);
    deck.run({ type: 'list', slide: 0, id, list: 'bullets' });
    expect(marks(again(deck))).toEqual(['•', '•', '•']);
    deck.run({ type: 'list', slide: 0, id, list: 'none', range: [4, 4] });
    expect(marks(again(deck))).toEqual(['•', undefined, '•']);
    deck.run({ type: 'list', slide: 0, id, list: 'numbers' });
    expect(marks(again(deck))).toEqual(['1.', '2.', '3.']);
    deck.run({ type: 'paragraph', slide: 0, id, level: 1, range: [4, 4] });
    const deeper = item(again(deck), id).text!;
    expect(deeper.map((p) => p.level)).toEqual([0, 1, 0]);
    expect(deeper[1].margin! + deeper[1].indent!).toBeGreaterThan(deeper[0].margin! + deeper[0].indent!);
    expect(plainText(deeper)).toBe('One\nTwo\nThree');
    deck.run({ type: 'paragraph', slide: 0, id, level: 0, range: [4, 4] });
    deck.run({ type: 'list', slide: 0, id, list: 'none' });
    expect(marks(again(deck))).toEqual([undefined, undefined, undefined]);
    undone(deck);
  });

  it('keeps the looks of letters when a line becomes a list', () => {
    const deck = ready(), id = all(deck)[0].id;
    deck.run({ type: 'list', slide: 0, id, list: 'bullets' });
    expect(item(again(deck), id).text![0].runs.at(-1)).toMatchObject({ text: 'World', bold: true });
  });

  it('adds a table and changes its rows and columns', () => {
    const deck = ready();
    const id = deck.run({ type: 'addTable', slide: 0, box: { x: 50, y: 50, w: 300, h: 90 }, rows: 3, cols: 3 }).id!;
    const grid = (d: Deck) => item(d, id).cells!.map((r) => r.map((c) => plainText(c.text)).join('|'));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) deck.run({ type: 'text', slide: 0, id, text: `${r}${c}`, cell: [r, c] });
    expect(grid(again(deck))).toEqual(['00|01|02', '10|11|12', '20|21|22']);
    expect(near(item(again(deck), id))).toEqual([50, 50, 300, 90]);
    const change = (cell: [number, number], what: Extract<Command, { type: 'table' }>['change']) => deck.run({ type: 'table', slide: 0, id, cell, change: what });
    change([0, 0], 'rowBelow');
    expect(grid(again(deck))).toEqual(['00|01|02', '||', '10|11|12', '20|21|22']);
    expect(near(item(deck, id))[3]).toBe(120);
    change([0, 1], 'columnRight');
    expect(grid(again(deck))).toEqual(['00|01||02', '|||', '10|11||12', '20|21||22']);
    expect(Math.round(item(again(deck), id).cols!.reduce((a, n) => a + n, 0))).toBe(300);
    change([1, 0], 'removeRow');
    change([0, 2], 'removeColumn');
    expect(grid(again(deck))).toEqual(['00|01|02', '10|11|12', '20|21|22']);
    change([0, 0], 'removeRow'); change([0, 0], 'removeRow');
    expect(() => change([0, 0], 'removeRow')).toThrow(/last one/);
    expect(() => change([9, 0], 'rowBelow')).toThrow(/no such cell/);
    undone(deck);
  });

  it('colours the inside and the edge, and takes them away', () => {
    const deck = ready(), id = deck.run({ type: 'addShape', slide: 0, shape: 'ellipse', box: { x: 1, y: 1, w: 50, h: 50 } }).id!;
    deck.run({ type: 'look', slide: 0, id, fill: '#ff8800', line: { color: '#112233', width: 3 } });
    let now = item(again(deck), id);
    expect(now.fill).toEqual({ color: '#ff8800' });
    expect(now.line).toMatchObject({ color: '#112233' });
    expect(now.line!.width).toBeCloseTo(3, 1);
    deck.run({ type: 'look', slide: 0, id, fill: null });
    now = item(again(deck), id);
    expect([now.fill, now.line?.color]).toEqual([undefined, '#112233']);
    deck.run({ type: 'look', slide: 0, id, line: null });
    expect(item(again(deck), id).line).toBeUndefined();
    expect(() => deck.run({ type: 'look', slide: 0, id, fill: 'red' })).toThrow(/colour/);
  });

  it('describes a picture, and leaves a slide out of the show', () => {
    const deck = ready(), id = all(deck).find((i) => i.kind === 'picture')!.id;
    deck.run({ type: 'describe', slide: 0, id, text: 'A dot & a "line"' });
    deck.run({ type: 'hide', slide: 1, hidden: true });
    const now = again(deck);
    expect(item(now, id).descr).toBe('A dot & a "line"');
    expect(now.slides.map((s) => s.hidden)).toEqual([false, true]);
    deck.run({ type: 'describe', slide: 0, id, text: '' });
    deck.run({ type: 'hide', slide: 1, hidden: false });
    expect(item(again(deck), id).descr).toBeUndefined();
    expect(again(deck).slides.map((s) => s.hidden)).toEqual([false, false]);
    undone(deck);
  });

  it('copies a thing with its picture, also to another slide and after the thing is gone', () => {
    const deck = ready(), id = all(deck).find((i) => i.kind === 'picture')!.id, was = item(deck, id);
    const clip = deck.clip(0, id);
    const near1 = deck.run({ type: 'paste', slide: 0, clip, dx: 12, dy: 12 }).id!;
    expect(near(item(again(deck), near1))).toEqual([was.x + 12, was.y + 12, was.w, was.h].map(Math.round));
    deck.run({ type: 'delete', slide: 0, id }); deck.run({ type: 'delete', slide: 0, id: near1 });
    const far = deck.run({ type: 'paste', slide: 1, clip, dx: 0, dy: 0 }).id!;
    const now = again(deck), pic = item(now, far, 1);
    expect(pic.kind).toBe('picture');
    expect(now.picture(pic.picture!)).toMatch(/^data:image\/png/);
    expect(() => ready().run({ type: 'paste', slide: 0, clip, dx: 0, dy: 0 })).toThrow(/another presentation/);
    undone(deck);
  });

  it('keeps things together and takes them apart where they were', () => {
    const deck = ready(), one = add(deck, 'Left'), two = deck.run({ type: 'addShape', slide: 0, shape: 'rect', box: { x: 400, y: 200, w: 60, h: 40 } }).id!;
    const count = all(deck).length;
    const group = deck.run({ type: 'group', slide: 0, ids: [one, two] }).id!;
    let now = again(deck);
    expect(all(now).length).toBe(count - 1);
    expect(item(now, group)).toMatchObject({ kind: 'group' });
    expect(near(item(now, group))).toEqual([100, 100, 360, 140]);
    deck.run({ type: 'move', slide: 0, id: group, x: 110, y: 90 });
    deck.run({ type: 'ungroup', slide: 0, id: group });
    now = again(deck);
    expect(all(now).slice(-2).map(near)).toEqual([[110, 90, 200, 80], [410, 190, 60, 40]]);
    expect(() => deck.run({ type: 'group', slide: 0, ids: [one] })).toThrow(/two or more/);
    expect(() => deck.run({ type: 'group', slide: 0, ids: [all(deck)[0].id, one] })).toThrow(/layout/);
    undone(deck);
  });

  it('changes the size of every slide, and the size is right after an undo', () => {
    const deck = ready(), id = add(deck), { width, height } = deck, pic = () => all(deck).find((i) => i.kind === 'picture')!, was = pic();
    deck.run({ type: 'slideSize', width: width * 2, height });
    const now = again(deck);
    expect([Math.round(now.width), Math.round(now.height)]).toEqual([width * 2, height].map(Math.round));
    expect(near(item(now, id))).toEqual([200, 100, 400, 80]);
    expect(pic().w / pic().h).toBeCloseTo(was.w / was.h, 2);
    expect(now.slide(0).behind.some((i) => Math.round(i.w) === Math.round(width * 2))).toBe(true);
    deck.undo();
    expect([deck.width, deck.height]).toEqual([width, height]);
    expect(() => deck.run({ type: 'slideSize', width: 10, height })).toThrow(/inches/);
    undone(deck);
  });

  it('joins the letters of a word into one step of undo, until something else happens', () => {
    const deck = ready(), id = add(deck, '');
    for (const text of ['H', 'He', 'Hey']) deck.run({ type: 'text', slide: 0, id, text }, 'typing 1');
    deck.run({ type: 'text', slide: 0, id, text: 'Hey you' }, 'typing 2');
    const text = () => plainText(item(deck, id).text);
    deck.undo(); expect(text()).toBe('Hey');
    deck.undo(); expect(text()).toBe('');
    deck.redo(); expect(text()).toBe('Hey');
    deck.run({ type: 'text', slide: 0, id, text: 'Hey!' }, 'typing 1');
    deck.undo(); expect(text()).toBe('Hey');
  });

  it('does several things as one step, or none of them', () => {
    const deck = ready(), id = add(deck), before = save(deck);
    expect(() => deck.runAll([{ type: 'move', slide: 0, id, x: 1, y: 1 }, { type: 'delete', slide: 0, id: 'nobody' }])).toThrow();
    expect(readZip(save(deck))).toEqual(readZip(before));
    deck.runAll([{ type: 'move', slide: 0, id, x: 1, y: 1 }, { type: 'order', slide: 0, id, to: 'back' }]);
    expect(all(deck)[0].id).toBe(id);
    deck.undo();
    expect(near(item(deck, id))).toEqual([100, 100, 200, 80]);
  });
});

describe('what is refused', () => {
  it('leaves a table with joined cells and a chart alone, with a reason', () => {
    const deck = open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(t(p['ppt/slides/slide1.xml']).replace('<a:tc>', '<a:tc gridSpan="2">')); }));
    expect(() => deck.run({ type: 'table', slide: 0, id: '6', cell: [0, 0], change: 'rowBelow' })).toThrow(/joined cells/);
    expect(() => deck.clip(0, '5')).toThrow(/whole slide/);
    expect(() => deck.run({ type: 'place', slide: 0, id: '6', x: 0, y: 0, w: 200, h: 40, rot: 20 })).toThrow(/turned/);
    expect(() => deck.run({ type: 'look', slide: 0, id: '5', fill: '#ffffff' })).toThrow(/cannot be changed/);
  });
  it('does not keep a thing with an animation together with another', () => {
    const deck = open(pptx((p) => { p['ppt/slides/slide1.xml'] = b(t(p['ppt/slides/slide1.xml']).replace('</p:sld>', '<p:timing><p:tnLst><p:par><p:cTn id="1"><p:spTgt spid="4"/></p:cTn></p:par></p:tnLst></p:timing></p:sld>')); }));
    const id = deck.run({ type: 'addShape', slide: 0, shape: 'rect', box: { x: 0, y: 0, w: 9, h: 9 } }).id!;
    expect(() => deck.run({ type: 'group', slide: 0, ids: ['4', id] })).toThrow(/animation/);
  });
  const PARTS: Command[] = [{ type: 'addShape', slide: 0, shape: 'rect', box: { x: 10, y: 10, w: 40, h: 40 } }, { type: 'addShape', slide: 0, shape: 'rect', box: { x: 90, y: 10, w: 40, h: 40 } }];
  /** A deck with two boxes kept together, and what `more` puts in the file beside them. */
  const grouped = (kind: 'pptx' | 'odp', more: (id: string) => string) => {
    const deck = open(kind === 'pptx' ? pptx() : odp(), 'a'), ids = deck.runAll(PARTS).map((r) => r.id!), id = deck.run({ type: 'group', slide: 0, ids }).id!;
    const zip = readZip(save(deck)), part = kind === 'pptx' ? 'ppt/slides/slide1.xml' : 'content.xml', end = kind === 'pptx' ? '</p:sld>' : '</draw:page>';
    zip[part] = b(t(zip[part]).replace(end, () => more(id) + end));
    return { deck: open(writeZip(zip), 'a'), id, ids, part };
  };
  it.each([
    ['pptx', 'does something to it', (id: string) => `<p:timing><p:tnLst><p:par><p:cTn id="1"><p:childTnLst><p:set><p:cBhvr><p:cTn id="2"/><p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`],
    ['pptx', 'builds it', (id: string) => `<p:timing><p:bldLst><p:bldP spid="${id}" grpId="0"/></p:bldLst></p:timing>`],
    ['odp', 'does something to it', (id: string) => `<anim:par xmlns:anim="a" xmlns:smil="s"><anim:set smil:targetElement="${id}"/></anim:par>`],
    ['odp', 'waits for it', (id: string) => `<anim:par xmlns:anim="a" xmlns:smil="s"><anim:set smil:begin="0s; ${id}.click"/></anim:par>`],
  ] as const)('does not take apart a group in a .%s when an animation %s', (kind, _what, more) => {
    const { deck, id, part } = grouped(kind, more), was = t(readZip(save(deck))[part]);
    expect(() => deck.run({ type: 'ungroup', slide: 0, id })).toThrow(/This group has an animation/);
    expect(t(readZip(save(deck))[part])).toBe(was);
    // Deleting it is meant, and takes the animation along.
    deck.run({ type: 'delete', slide: 0, id });
    expect(t(readZip(save(deck))[part])).not.toMatch(new RegExp(`spid="${id}"|Element="${id}"|${id}\\.click`));
  });
  it('lets a connector go when the group it was tied to is taken apart, and keeps the animations of others', () => {
    const p = grouped('pptx', () => '<p:timing><p:tnLst><p:par><p:cTn id="1"><p:spTgt spid="4"/></p:cTn></p:par></p:tnLst></p:timing>');
    const zip = readZip(save(p.deck)); zip[p.part] = b(t(zip[p.part]).replace('</p:spTree>', () => `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="90" name="c"/><p:cNvCxnSpPr><a:stCxn id="${p.id}" idx="0"/><a:endCxn id="4" idx="1"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9" cy="9"/></a:xfrm><a:prstGeom prst="line"/></p:spPr></p:cxnSp></p:spTree>`));
    const deck = open(writeZip(zip), 'a'); deck.run({ type: 'ungroup', slide: 0, id: p.id });
    const xml = t(readZip(save(deck))[p.part]); expect(xml).not.toContain('stCxn'); expect(xml).toContain('<a:endCxn id="4"'); expect(xml).toContain('spTgt spid="4"');
    const o = grouped('odp', (id) => `<draw:connector draw:id="c1" draw:start-shape="${id}" draw:start-glue-point="1" draw:end-shape="other" svg:x1="1cm" svg:y1="1cm" svg:x2="3cm" svg:y2="2cm"/>`);
    o.deck.run({ type: 'ungroup', slide: 0, id: o.id });
    const page = t(readZip(save(o.deck))[o.part]); expect(page).not.toMatch(/start-shape|start-glue/); expect(page).toContain('draw:end-shape="other"'); expect(page).not.toContain(`"${o.id}"`);
  });
  it('keeps the numbers of boxes apart when a picture of an .odp is put down twice', () => {
    const deck = open(odp()), id = deck.slide(0).items[2].id, clip = deck.clip(0, id);
    for (let i = 0; i < 3; i++) deck.run({ type: 'paste', slide: i % 2, clip, dx: i, dy: i });
    expect(idsTwice(save(deck))).toEqual([]);
    expect(Object.keys(readZip(save(deck))).filter((n) => n.startsWith('Pictures/'))).toHaveLength(1);
    expect(readZip(save(deck))['Pictures/a.png']).toEqual(PNG);
  });
});

describe('existing slide layouts and picture crops', () => {
  it('changes the existing layout relationship without losing slide contents', () => {
    const deck = open(pptx(p => {
      const path = 'ppt/slideMasters/_rels/slideMaster1.xml.rels';
      p[path] = b(t(p[path]).replace('</Relationships>', '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/other.xml"/></Relationships>'));
      p['ppt/slideLayouts/other.xml'] = p['ppt/slideLayouts/slideLayout1.xml'];
    }), 'a.pptx');
    const before = deck.slide(0), layout = 'ppt/slideLayouts/other.xml';
    deck.run({ type: 'layout', slide: 0, layout });
    expect(deck.slide(0).layout).toBe(layout);
    expect(deck.slide(0).items.map(i => i.id)).toEqual(before.items.map(i => i.id));
    deck.undo(); expect(deck.slide(0).layout).toBe(before.layout);
    deck.redo(); expect(again(deck).slide(0).layout).toBe(layout);
    expect(() => deck.run({ type: 'layout', slide: 0, layout: 'missing' })).toThrow();
  });
  it('switches OpenDocument master pages and saves the choice', () => {
    const deck = open(odp(p => {
      p['styles.xml'] = b(t(p['styles.xml']).replace('</office:master-styles>', '<style:master-page style:name="Other" style:page-layout-name="PM"/></office:master-styles>'));
    }), 'a.odp');
    deck.run({ type: 'layout', slide: 0, layout: 'Other' });
    expect(again(deck).slide(0).layout).toBe('Other');
    deck.undo(); expect(deck.slide(0).layout).toBe('Default');
  });
  it('crops the picture nondestructively and rejects an empty crop', () => {
    const deck = open(pptx(), 'a.pptx'), pic = deck.slide(0).items.find(i => i.kind === 'picture')!;
    const crop = (edges: [number, number, number, number]) => deck.run({ type: 'crop', slide: 0, id: pic.id, edges });
    crop([0.1, 0.2, 0.3, 0.4]);
    expect(() => crop([0.5, 0, 0.5, 0])).toThrow();
    const saved = again(deck);
    expect(item(saved, pic.id).crop).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(saved.picture(pic.picture!)).toEqual(deck.picture(pic.picture!));
    crop([0, 0, 0, 0]);
    expect(item(again(deck), pic.id).crop).toBeUndefined();
    deck.undo(); expect(item(deck, pic.id).crop?.[0]).toBe(0.1);
  });
});
