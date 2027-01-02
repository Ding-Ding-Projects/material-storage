// Hostile and oversized presentations: text limits, and work that must not grow faster than the file.
import { describe, it, expect } from 'vitest';
import { open, save, plainText, LIMITS } from '../src/docs/slides';
import { parseXml, writeXml, attrOf, elements } from '../src/docs/slides/xml';
import { points } from '../src/docs/slides/odp-read';
import { b, t, pptx, odp } from './docs-slides-fixtures';

const MANY = /more text than/;
const spaces = (runs: number) => '<text:s text:c="500"/>'.repeat(runs);
const frame = (inner: string) => `<draw:frame svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="2cm"><draw:text-box>${inner}</draw:text-box></draw:frame>`;
/** The made-up .odp with more shapes on its second slide. */
const odpWith = (shapes: string) => odp((p) => { p['content.xml'] = b(t(p['content.xml']).replace('<draw:frame draw:id="keep"', `${shapes}<draw:frame draw:id="keep"`)); });
const pptxWith = (text: string) => pptx((p) => { p['ppt/slides/slide2.xml'] = b(t(p['ppt/slides/slide2.xml']).replace('Untouched', text)); });

describe('the limit on text', () => {
  it('refuses an .odp box of too many spaces, however small the file', () => {
    const file = odpWith(frame(`<text:p>${spaces(400)}</text:p>`.repeat(20)));
    expect(file.length).toBeLessThan(20_000);
    expect(() => open(file)).toThrow(MANY);
    // The same in one paragraph, in a table cell, in notes and on the master.
    expect(() => open(odpWith(frame(`<text:p>${spaces(402)}</text:p>`)))).toThrow(MANY);
    expect(() => open(odpWith(`<draw:frame><table:table><table:table-row><table:table-cell><text:p>${spaces(402)}</text:p></table:table-cell></table:table-row></table:table></draw:frame>`))).toThrow(MANY);
    expect(() => open(odp((p) => { p['content.xml'] = b(t(p['content.xml']).replace('Say<text:s text:c="2"/>', spaces(402))); }))).toThrow(MANY);
    expect(() => open(odp((p) => { p['styles.xml'] = b(t(p['styles.xml']).replace('<draw:rect ', `${frame(`<text:p>${spaces(402)}</text:p>`)}<draw:rect `)); }))).toThrow(MANY);
  });

  it('refuses a deck whose boxes together hold too much', () => {
    expect(() => open(odpWith(frame(`<text:p>${spaces(380)}</text:p>`).repeat(11)))).toThrow(MANY);
    // What the master writes is read again for every slide, so it counts for every slide.
    const master = odp((p) => { p['styles.xml'] = b(t(p['styles.xml']).replace('<draw:rect ', `${frame(`<text:p>${spaces(380)}</text:p>`).repeat(6)}<draw:rect `)); });
    expect(() => open(master)).toThrow(MANY);
  });

  it('counts what a paragraph held directly by a list shows', () => {
    // The reader takes the paragraphs inside such a paragraph as lines of their own.
    const inner = `<text:p>${spaces(402)}</text:p>`;
    for (const outer of ['text:p', 'text:h']) expect(() => open(odpWith(frame(`<text:list><${outer}>${inner}</${outer}></text:list>`)))).toThrow(MANY);
    const many = `<text:list><text:p>${`<text:p>${spaces(380)}</text:p>`.repeat(2)}</text:p></text:list>`;
    expect(() => open(odpWith(frame(many)))).toThrow(MANY);
  });

  it('counts the lines of a list that sits directly in a list', () => {
    // The reader takes the inner list as an item, so its paragraphs are lines of their own.
    const inner = (runs: number) => `<text:list><text:p>${spaces(runs)}</text:p></text:list>`;
    expect(() => open(odpWith(frame(`<text:list>${inner(402)}</text:list>`)))).toThrow(MANY);
    expect(() => open(odpWith(frame(`<text:list>${inner(380).repeat(2)}</text:list>`)))).toThrow(MANY);
    const deck = open(odpWith(frame(`<text:list>${inner(380)}</text:list>`)));
    expect(plainText(deck.slide(1).items[0].text)).toHaveLength(190_000);
  });

  it('counts a table as the reader finds its rows, wherever they sit', () => {
    const table = (inside: string) => `<draw:frame><table:table>${inside}</table:table></draw:frame>`;
    const row = (runs: number) => `<table:table-row><table:table-cell><text:p>${spaces(runs)}</text:p></table:table-cell></table:table-row>`;
    for (const holder of ['text:p', 'text:h']) expect(() => open(odpWith(table(`<${holder}>${row(402)}</${holder}>`)))).toThrow(MANY);
    expect(() => open(odpWith(table(`<text:p>${row(380).repeat(11)}</text:p>`)))).toThrow(MANY);
  });

  it('counts a placeholder inside a group of the master, which is drawn behind every slide', () => {
    const held = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="60" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="61" name="h"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${'x'.repeat(190_000)}</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp>`;
    expect(() => open(pptx((p) => {
      p['ppt/slideMasters/slideMaster1.xml'] = b(t(p['ppt/slideMasters/slideMaster1.xml']).replace('</p:spTree>', `${held}</p:spTree>`));
      p['ppt/presentation.xml'] = b(t(p['ppt/presentation.xml']).replace('</p:sldIdLst>', `${Array.from({ length: 12 }, (_, i) => `<p:sldId id="${300 + i}" r:id="rId3"/>`).join('')}</p:sldIdLst>`));
    }))).toThrow(MANY);
  });

  it('refuses a .pptx box and deck that hold too much', () => {
    expect(() => open(pptxWith('x'.repeat(LIMITS.boxText + 1)))).toThrow(MANY);
    expect(() => open(pptx((p) => {
      const slide = t(p['ppt/slides/slide2.xml']).replace('Untouched', 'x'.repeat(190_000));
      const sp = /<p:sp>.*<\/p:sp>/.exec(slide)![0];
      p['ppt/slides/slide2.xml'] = b(slide.replace(sp, sp.repeat(11)));
    }))).toThrow(MANY);
  });

  it('keeps what a command adds inside the limits, and changes nothing when it does not fit', () => {
    for (const [file, id] of [[pptxWith('x'.repeat(190_000)), '2'], [odpWith(frame(`<text:p>${spaces(380)}</text:p>`)), '']] as const) {
      const deck = open(file);
      let copies = 0;
      expect(() => { for (; copies < 20; copies++) deck.run({ type: 'copySlide', slide: 1 }); }).toThrow(MANY);
      expect(copies).toBe(9);
      expect(deck.count).toBe(11);
      expect(open(save(deck)).count).toBe(11);
      const target = id || deck.slide(1).items[0].id;
      const before = plainText(deck.slide(1).items.find((i) => i.id === target)!.text);
      expect(() => deck.run({ type: 'text', slide: 1, id: target, text: 'y'.repeat(LIMITS.boxText + 1) })).toThrow(MANY);
      expect(plainText(deck.slide(1).items.find((i) => i.id === target)!.text)).toBe(before);
      // Taking slides away makes room again.
      deck.run({ type: 'deleteSlide', slide: 2 });
      deck.run({ type: 'copySlide', slide: 1 });
    }
  });

  it('formats a box of very many lines', () => {
    const deck = open(pptx((p) => { p['ppt/slides/slide2.xml'] = b(t(p['ppt/slides/slide2.xml']).replace('</a:p></p:txBody>', `</a:p>${'<a:p/>'.repeat(150_000)}</p:txBody>`)); }));
    deck.run({ type: 'format', slide: 1, id: '2', format: { italic: true } });
    expect(deck.slide(1).items[0].text).toHaveLength(LIMITS.items);
  });

  it('still opens and edits a box just under the limit', () => {
    const deck = open(odpWith(frame(`<text:p>a${spaces(398)}b</text:p>`)));
    const item = deck.slide(1).items[0];
    expect(plainText(item.text)).toHaveLength(199_002);
    deck.run({ type: 'text', slide: 1, id: item.id, text: `c${plainText(item.text)}` });
    expect(plainText(open(save(deck)).slide(1).items[0].text)).toHaveLength(199_003);
  });
});

describe('work that grows with the file', () => {
  it('reads namespaces in a time that does not grow with declarations times elements', () => {
    const root = Array.from({ length: 500 }, (_, i) => `xmlns:n${i}="u${i}"`).join(' ');
    const source = `<r ${root}>${'<c xmlns:q="u"/>'.repeat(100_000)}</r>`;
    const start = performance.now();
    const doc = parseXml(source);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(writeXml(doc)).toBe(source);
  });

  it('keeps each namespace to the element that declares it', () => {
    const a = 'http://schemas.openxmlformats.org/drawingml/2006/main', p = 'http://schemas.openxmlformats.org/presentationml/2006/main';
    const doc = parseXml(`<x:r xmlns:x="${a}"><x:s xmlns:x="${p}" x:k="1"><x:t/></x:s><x:u x:k="2"/><x:v xmlns:x="${p}"/><x:w/></x:r>`);
    const [s, u, v, w] = elements(doc.root);
    expect([doc.root.tag, s.tag, elements(s)[0].tag, u.tag, v.tag, w.tag]).toEqual(['a:r', 'p:s', 'p:t', 'a:u', 'p:v', 'a:w']);
    expect([attrOf(s, 'p:k'), attrOf(u, 'a:k')]).toEqual(['1', '2']);
  });

  it('reads a length with a great many blanks at once', () => {
    const start = performance.now();
    expect(points(`1${' '.repeat(100_000)}x`, 7)).toBe(7);
    expect(performance.now() - start).toBeLessThan(500);
    expect(points(' 2.54cm ')).toBeCloseTo(72);
  });

  it('places a group of very many shapes', () => {
    const deck = open(odpWith(`<draw:g draw:id="g">${'<draw:rect svg:x="1cm" svg:y="1cm" svg:width="1cm" svg:height="1cm"/>'.repeat(200_000)}</draw:g>`));
    expect(deck.slide(1).items[0].kind).toBe('group');
  });
});
