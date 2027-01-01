// @vitest-environment jsdom
// What is left out of a drawing is said where it was, a block of code is cut by its lines and not as one,
// and every way of ending a line counts as one.
import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { render } from 'lit';
import { useDoor } from '../src/files/client';
import { draw } from '../src/files/preview/draw';
import { deckWithin, htmlWithin, manyLines, MOST, TEXT, textWithin, unwrapped } from '../src/files/preview/limit';
import { load } from '../src/files/preview/load';
import { textSheet } from '../src/files/preview/tables';
import { run } from '../src/files/preview/slow-jobs';
import { shows } from '../src/files/kinds';
import { settings } from '../src/settings';
import { b, PNG, src } from './preview-kit';

useDoor({ on: () => () => {}, call: async () => ({ value: undefined }) });
const packed = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? b(v) : v])), { level: 1 });
const rels = (...l: [string, string][]) => `<Relationships>${l.map(([i, t]) => `<Relationship Id="${i}" Target="${t}"/>`).join('')}</Relationships>`;
const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const drawn = (p: any) => { const at = document.createElement('div'); render(draw(p, { name: 'a', redraw() {}, onKey() {} }), at); return at; };
const text = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent!;

describe('pictures that are not drawn', () => {
  const deck = (pictures: Record<string, Uint8Array>) => {
    const names = Object.keys(pictures);
    return packed({
      'ppt/presentation.xml': `<p:presentation>${names.map((_, i) => `<p:sldId r:id="r${i}"/>`).join('')}</p:presentation>`,
      'ppt/_rels/presentation.xml.rels': rels(...names.map((_, i): [string, string] => [`r${i}`, `slides/s${i}.xml`])),
      ...Object.fromEntries(names.flatMap((n, i) => [[`ppt/slides/s${i}.xml`, '<p:sld><a:blip r:embed="p"/></p:sld>'], [`ppt/slides/_rels/s${i}.xml.rels`, rels(['p', `../media/${n}`])]])),
      ...Object.fromEntries(names.map((n) => [`ppt/media/${n}`, pictures[n]])),
    });
  };
  const slidesSaying = (p: any, words: RegExp) => [...drawn(p).querySelectorAll('li')].filter((li) => words.test(li.textContent!)).length;

  it('are counted, and each slide that lost one says so', async () => {
    const jpg = new Uint8Array(900_000);
    const p = await open('a.pptx', deck(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`${i}.jpg`, jpg]))));
    const without = p.deck.slides.filter((s: any) => !s.pictures.length).length;
    expect(without).toBeGreaterThan(5);
    expect(p.deck.undrawn).toBe(without);
    expect(p.note).toContain(`Pictures not drawn: ${without}.`);
    expect(p.note).not.toMatch(/too long/);
    expect(slidesSaying(p, /Nothing to read/)).toBe(0);
    expect(slidesSaying(p, /A picture on this slide is not shown/)).toBe(without);
    settings.set({ language: 'yue' });
    expect(slidesSaying(p, /呢張有圖冇顯示/)).toBe(without);
    settings.set({ language: 'en' });
  }, 60_000);
  it('of a kind that cannot be drawn, or that the file does not hold, are said on the slide too', async () => {
    const p = await open('a.pptx', deck({ 'a.emf': PNG, 'b.png': PNG }));
    expect(slidesSaying(p, /A picture on this slide is not shown/)).toBe(1);
    const gone = await open('a.pptx', packed({ 'ppt/presentation.xml': '<p:presentation><p:sldId r:id="r"/></p:presentation>', 'ppt/_rels/presentation.xml.rels': rels(['r', 's.xml']), 'ppt/s.xml': '<p:sld><a:blip r:link="x"/></p:sld>' }));
    expect(gone.deck.undrawn).toBe(1);
    expect(slidesSaying(gone, /A picture on this slide is not shown/)).toBe(1);
    const odp = await open('a.odp', packed({ 'content.xml': '<a><draw:page><draw:frame><draw:image xlink:href="Pictures/gone.png"/></draw:frame></draw:page></a>' }));
    expect(slidesSaying(odp, /A picture on this slide is not shown/)).toBe(1);
  });
  it('a slide whose words did not fit does not claim to be empty', () => {
    const full = { lines: Array<string>(MOST.elements - 10).fill('x'), pictures: [] };
    const deck = deckWithin({ slides: [full, { lines: ['y\n'.repeat(100)], pictures: [] }], total: 2, undrawn: 0 });
    expect(deck.slides[1]).toMatchObject({ lines: [], cut: true });
    // Drawn on its own: a whole full deck takes a very long time in this test page.
    const p = { as: 'slides', deck: { ...deck, slides: [deck.slides[1]] } };
    expect(drawn(p).textContent).not.toContain('Nothing to read');
    expect(drawn(p).textContent).toContain('Words on this slide are left out');
  });
  it('are counted in a page, which is not then called too long', async () => {
    const picture = new Uint8Array(7 << 20);
    const p = await open('a.docx', packed({
      'word/document.xml': `<w:document><w:body>${'<w:p><w:r><w:drawing><a:blip r:embed="p"/></w:drawing></w:r></w:p>'.repeat(4)}<w:p><w:r><w:t>THE END</w:t></w:r></w:p></w:body></w:document>`,
      'word/_rels/document.xml.rels': rels(['p', 'media/a.png']), 'word/media/a.png': picture,
    }));
    expect(p.html).toContain('THE END');
    expect(p.note).toContain('Pictures not drawn: 2.');
    expect(p.note).not.toMatch(/too long/);
  }, 60_000);
});

describe('a block of code', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `const line${i} = 'forty or so letters of code';`);
  it('is drawn whole while the whole page has room (Markdown)', async () => {
    const page = await run({ name: 'markdown', args: [`\`\`\`\n${lines.join('\n')}\n\`\`\`\n`] }) as any;
    expect(page.over).toBe(false);
    expect(text(page.html)).toContain('const line299 ');
  });
  it('is drawn whole while the whole page has room (Word, Plain Text paragraphs)', async () => {
    const p = await open('a.docx', packed({
      'word/styles.xml': '<w:styles><w:style w:type="paragraph" w:styleId="t"><w:name w:val="Plain Text"/></w:style></w:styles>',
      'word/document.xml': `<w:document><w:body>${lines.map((l) => `<w:p><w:pPr><w:pStyle w:val="t"/></w:pPr><w:r><w:t>${l}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`,
    }));
    expect(text(p.html)).toContain('const line299 ');
    expect(p.note ?? '').not.toMatch(/too long/);
  });
  it('is cut after as many lines as fit, never dropped whole', () => {
    const cut = htmlWithin(`<pre><code>${'x\n'.repeat(40_000)}</code></pre>`);
    expect(cut.over).toBe(true);
    expect(text(cut.html).split('\n').length).toBeGreaterThan(MOST.elements - 10);
    expect(text(cut.html).split('\n').length).toBeLessThanOrEqual(MOST.elements);
  });
  it.each(['\r', '&#10;', '&#xA;', '&#13;', '&NewLine;'])('counts lines ended by %j', (end) => {
    const cut = htmlWithin(`<pre>${`x${end}`.repeat(40_000)}</pre>`);
    expect(cut.over).toBe(true);
    expect(text(cut.html).split(/\r\n?|\n/).length).toBeLessThanOrEqual(MOST.elements);
  });
  it('still cuts one very long line in it', () => {
    const cut = htmlWithin(`<pre>${'y'.repeat(50_000)}\nafter</pre>`);
    expect(cut.over).toBe(true);
    expect(text(cut.html)).toContain('after');
    expect(text(cut.html).length).toBeLessThan(MOST.block + 20);
  });
});

describe('lines ended by a carriage return alone', () => {
  it('count for the box that changes text, and for wrapping in it', () => {
    expect(manyLines('x\r'.repeat(60_000))).toBe(true);
    expect(manyLines('x\r\n'.repeat(30_000))).toBe(false);
    expect(manyLines('x\n'.repeat(30_000))).toBe(false);
    expect(unwrapped('words and words\r'.repeat(40_000))).toBe(false);
    expect(unwrapped('y'.repeat(600_000))).toBe(true);
  });
  it('count in the drawing', () => {
    const t = textWithin('x\r'.repeat(100_000));
    expect(t.over).toBe(true);
    expect(t.text.split(/\r\n?|\n/).length).toBeLessThanOrEqual(TEXT.lines);
    expect(textWithin('a\rb\r\nc\n').text).toBe('a\nb\nc\n');
  });
  it('keep the start of a long table that was only read in part', () => {
    const sheet = textSheet('a,b\rc,d\re,', ',', true);
    expect(sheet.rows).toEqual([['a', 'b'], ['c', 'd']]);
  });
  it('a file of them is shown, but not offered for change', async () => {
    const p = await open('a.txt', b('x\r'.repeat(60_000)));
    expect(p.editable).toBe(false);
  });
});
