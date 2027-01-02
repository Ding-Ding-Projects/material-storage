// Work must grow with the size of a file, not with its square: each case here is small to store
// and took seconds or minutes while something was found again for every slide, line or box.
import { describe, it, expect } from 'vitest';
import { open, save, plainText, type Deck } from '../src/docs/slides';
import { readZip, type Entries } from '../src/tools/convert/archive';
import { b, t, PNG, pptx, odp } from './docs-slides-fixtures';

/** The time a piece of work takes, which no case here needs much of. */
function quickly(work: () => void, limit = 2500) {
  const start = performance.now();
  work();
  expect(performance.now() - start).toBeLessThan(limit);
}
const edit = (p: Entries, name: string, find: string | RegExp, put: string) => { p[name] = b(t(p[name]).replace(find, () => put)); };
const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const S1 = 'ppt/slides/slide1.xml', S2 = 'ppt/slides/slide2.xml', LAYOUT = 'ppt/slideLayouts/slideLayout1.xml';
const BODY = '<a:p><a:r><a:t>First</a:t></a:r></a:p><a:p><a:r><a:t>Second &amp; last</a:t></a:r></a:p>';
/** The second slide listed again and again, which makes a deck of many slides from one part. */
const listed = (p: Entries, n: number) => edit(p, 'ppt/presentation.xml', /<p:sldIdLst>.*<\/p:sldIdLst>/, `<p:sldIdLst><p:sldId id="256" r:id="rId2"/>${many(n, (i) => `<p:sldId id="${300 + i}" r:id="rId3"/>`).join('')}</p:sldIdLst>`);
const moveFirst = (deck: Deck) => deck.run({ type: 'move', slide: 0, id: '2', x: 1, y: 1 });

const page = (p: Entries, shapes: string) => edit(p, 'content.xml', '<draw:frame draw:id="keep"', `${shapes}<draw:frame draw:id="keep"`);
const frame = (id: string, inner: string) => `<draw:frame draw:id="${id}" svg:x="1cm" svg:y="1cm" svg:width="4cm" svg:height="2cm"><draw:text-box>${inner}</draw:text-box></draw:frame>`;
const rect = (more = '') => `<draw:rect ${more} svg:x="1cm" svg:y="1cm" svg:width="1cm" svg:height="1cm"/>`;

describe('work for each slide', () => {
  it('reads a broken part once, however many slides name it', () => {
    const file = pptx((p) => { listed(p, 1999); p[S2] = b('<a>' + '<b/>'.repeat(20_000)); });
    quickly(() => { const deck = open(file); moveFirst(deck); moveFirst(deck); });
    expect(() => open(file).slide(1)).toThrow(/damaged/);
  });

  it('resolves the relationships of a part once, however many slides use it', () => {
    const file = pptx((p) => { listed(p, 1999); edit(p, 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', '</Relationships>', `${'<Relationship Id="x" Type="a/x" Target="y"/>'.repeat(8000)}</Relationships>`); });
    quickly(() => { const deck = open(file); moveFirst(deck); });
  });

  it('reads every slide of a long deck without reading the master again', () => {
    const file = pptx((p) => { listed(p, 1999); edit(p, 'ppt/slideMasters/slideMaster1.xml', '</p:spTree>', `${'<p:sp><p:nvSpPr><p:cNvPr id="50" name="s"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp>'.repeat(3000)}</p:spTree>`); });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(2000); }, 6000);
  });
});

describe('parts that many slides share', () => {
  it('walks a slide listed again and again once', () => {
    const file = pptx((p) => { listed(p, 1999); edit(p, S2, '</p:spTree>', `${'<a:x/>'.repeat(150_000)}</p:spTree>`); });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(2000); }, 5000);
  });

  it('gives up on a slide that cannot be read once, however often it is asked for', () => {
    const file = pptx((p) => {
      listed(p, 1999);
      edit(p, S2, '</p:spTree>', `${'<a:x/>'.repeat(150_000)}</p:spTree>`);
      p['ppt/notesSlides/notesSlide1.xml'] = b('<broken');
      edit(p, 'ppt/slides/_rels/slide2.xml.rels', '</Relationships>', '<Relationship Id="n" Type="a/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>');
    });
    const deck = open(file);
    quickly(() => { for (let i = 1; i < 300; i++) expect(() => deck.slide(i)).toThrow(/damaged/); }, 5000);
  });

  it('reads a notes page that many slides name once', () => {
    const n = 600;
    const file = pptx((p) => {
      p['ppt/notesSlides/notesSlide1.xml'] = b(`<p:notes xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>note</a:t></a:r></a:p>${'<a:x/>'.repeat(200_000)}</p:txBody></p:sp></p:spTree></p:cSld></p:notes>`);
      const rel = '<Relationship Id="n" Type="a/notesSlide" Target="../notesSlides/notesSlide1.xml"/>';
      for (let i = 0; i < n; i++) {
        p[`ppt/slides/s${i}.xml`] = p[S2];
        p[`ppt/slides/_rels/s${i}.xml.rels`] = b(t(p['ppt/slides/_rels/slide2.xml.rels']).replace('</Relationships>', `${rel}</Relationships>`));
      }
      edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', `${many(n, (i) => `<Relationship Id="s${i}" Type="a/slide" Target="slides/s${i}.xml"/>`).join('')}</Relationships>`);
      edit(p, 'ppt/presentation.xml', '</p:sldIdLst>', `${many(n, (i) => `<p:sldId id="${300 + i}" r:id="s${i}"/>`).join('')}</p:sldIdLst>`);
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides.filter((s) => s.notes === 'note')).toHaveLength(n); }, 5000);
  });
});

/** `n` slides, each with a layout of its own, all under the one master. */
const layouts = (p: Entries, n: number) => {
  for (let i = 0; i < n; i++) {
    p[`ppt/slides/s${i}.xml`] = p[S2];
    p[`ppt/slides/_rels/s${i}.xml.rels`] = b(t(p['ppt/slides/_rels/slide2.xml.rels']).replace('slideLayout1.xml', `l${i}.xml`));
    p[`ppt/slideLayouts/l${i}.xml`] = p[LAYOUT];
    p[`ppt/slideLayouts/_rels/l${i}.xml.rels`] = p['ppt/slideLayouts/_rels/slideLayout1.xml.rels'];
  }
  edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', `${many(n, (i) => `<Relationship Id="s${i}" Type="a/slide" Target="slides/s${i}.xml"/>`).join('')}</Relationships>`);
  edit(p, 'ppt/presentation.xml', '</p:sldIdLst>', `${many(n, (i) => `<p:sldId id="${300 + i}" r:id="s${i}"/>`).join('')}</p:sldIdLst>`);
};
const MASTER = 'ppt/slideMasters/slideMaster1.xml';

describe('a master that many layouts share', () => {
  it('draws it and finds its places and colours once, not for every layout', () => {
    const n = 300;
    const file = pptx((p) => {
      layouts(p, n);
      edit(p, MASTER, '<p:cSld>', `${'<a:x/>'.repeat(200_000)}<p:cSld>`);
      edit(p, MASTER, '</p:spTree>', `${'<p:sp><p:nvSpPr><p:cNvPr id="50" name="s"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp>'.repeat(3000)}</p:spTree>`);
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(n + 2); }, 5000);
    quickly(() => { moveFirst(deck); expect(deck.slides).toHaveLength(n + 2); }, 5000);
    // Every layout still shows the master's drawing and its own.
    expect(deck.slide(2).behind).toHaveLength(3001);
    expect(deck.slide(n + 1).behind).toEqual(deck.slide(2).behind);
  });

  it('reads the theme once, however many masters take it', () => {
    const n = 300;
    const file = pptx((p) => {
      layouts(p, n);
      edit(p, 'ppt/theme/theme1.xml', '<a:clrScheme name="c">', `<a:clrScheme name="c">${'<a:x/>'.repeat(200_000)}`);
      for (let i = 0; i < n; i++) {
        p[`ppt/slideMasters/m${i}.xml`] = p[MASTER];
        p[`ppt/slideMasters/_rels/m${i}.xml.rels`] = p['ppt/slideMasters/_rels/slideMaster1.xml.rels'];
        edit(p, `ppt/slideLayouts/_rels/l${i}.xml.rels`, 'slideMaster1.xml', `m${i}.xml`);
      }
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(n + 2); }, 5000);
  });

  it('stops drawing it again when very many layouts each map the colours their own way', () => {
    const n = 300, slots = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4'];
    const file = pptx((p) => {
      layouts(p, n);
      for (let i = 0; i < n; i++) edit(p, `ppt/slideLayouts/l${i}.xml`, '</p:cSld>', `</p:cSld><p:clrMapOvr><a:overrideClrMapping accent1="${slots[i % 8]}" accent2="${slots[(i >> 3) % 8]}" accent3="${slots[(i >> 6) % 8]}"/></p:clrMapOvr>`);
      edit(p, MASTER, '</p:spTree>', `${'<p:sp><p:nvSpPr><p:cNvPr id="9" name="r"/></p:nvSpPr><p:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>'.repeat(3000)}</p:spTree>`);
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(n + 2); }, 5000);
    const own = (i: number) => deck.slide(i).behind.find((x) => x.name === 'r')!.fill;
    expect(own(2)).not.toEqual(own(3));
  });
});

describe('a place taken from an .odp master that is a group', () => {
  const group = (p: Entries, k: number) => edit(p, 'styles.xml', /<draw:frame presentation:class="title".*?<\/draw:frame>/, `<draw:g presentation:class="title">${rect().repeat(k)}</draw:g>`);
  const titles = '<draw:frame presentation:class="title"><draw:text-box/></draw:frame>';

  it('measures the group once for all the shapes of a slide', () => {
    const file = odp((p) => { group(p, 10_000); edit(p, 'content.xml', '<draw:page draw:name="one" draw:master-page-name="Default">', `<draw:page draw:name="one" draw:master-page-name="Default">${titles.repeat(5000)}`); });
    quickly(() => { expect(open(file).slide(0).items[0]).toMatchObject({ w: 28.346456692913385 }); });
  });

  it('measures it once for all the slides, and again after an edit', () => {
    const file = odp((p) => { group(p, 10_000); edit(p, 'content.xml', '</office:presentation>', `${`<draw:page draw:master-page-name="Default">${titles}</draw:page>`.repeat(1500)}</office:presentation>`); });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(1502); }, 4000);
    quickly(() => { deck.run({ type: 'text', slide: 1, id: 'keep', text: 'x' }); expect(deck.slides).toHaveLength(1502); }, 4000);
  });
});

describe('work for each box and line', () => {
  it('finds the place of each box in a large layout at once', () => {
    const holder = (i: number, body = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${100 + i}" name="h"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="${100 + i}"/></p:nvPr></p:nvSpPr><p:spPr/>${body}</p:sp>`;
    const file = pptx((p) => { edit(p, LAYOUT, '</p:spTree>', `${many(5000, (i) => holder(i)).join('')}</p:spTree>`); edit(p, S1, '</p:spTree>', `${many(4900, (i) => holder(4999 - i)).join('')}</p:spTree>`); });
    quickly(() => { open(file); });
  });

  it('takes the look of a layout once for all the lines that inherit it', () => {
    const file = pptx((p) => {
      edit(p, LAYOUT, /<p:ph idx="1"\/>.*?<a:lstStyle\/>/, `<p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr>${'<a:x/>'.repeat(150_000)}</a:lvl1pPr></a:lstStyle>`);
      edit(p, S1, BODY, '<a:p><a:r><a:t>a</a:t></a:r></a:p>'.repeat(5000));
    });
    quickly(() => { open(file); }, 4000);
  });

  it('finds the mark of each .odp list line at once', () => {
    const file = odp((p) => {
      edit(p, 'content.xml', '</office:automatic-styles>', `<text:list-style style:name="L">${'<text:list-level-style-bullet text:level="9"/>'.repeat(100_000)}<text:list-level-style-bullet text:level="1" text:bullet-char="-"/></text:list-style></office:automatic-styles>`);
      page(p, frame('l', `<text:list text:style-name="L">${'<text:list-item><text:p>a</text:p></text:list-item>'.repeat(5000)}</text:list>`));
    });
    const deck = open(file);
    quickly(() => { expect(deck.slide(1).items[0].text![0].bullet).toBe('-'); });
  });

  it('reads a chart once, however many frames show it', () => {
    const file = odp((p) => {
      p['Object 1/content.xml'] = b(`<o>${'<a/>'.repeat(200_000)}</o>`);
      page(p, '<draw:frame svg:width="1cm" svg:height="1cm"><draw:object xlink:href="./Object 1"/></draw:frame>'.repeat(3000));
    });
    const deck = open(file);
    quickly(() => { deck.slide(1); });
  });
});

describe('an embedded object that cannot be read', () => {
  const object = '<draw:frame svg:width="1cm" svg:height="1cm"><draw:object xlink:href="./Object 1"/></draw:frame>';

  it('is shown as an object, and does not stop the slide or the master behind it', () => {
    const file = odp((p) => {
      p['Object 1/content.xml'] = b('<broken');
      page(p, object);
      edit(p, 'styles.xml', '<draw:rect ', `${'<draw:rect svg:width="1cm" svg:height="1cm"/>'.repeat(4000)}${object}<draw:rect `);
      edit(p, 'content.xml', '</office:presentation>', `${'<draw:page draw:master-page-name="Default"/>'.repeat(1900)}</office:presentation>`);
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(1902); }, 5000);
    expect(deck.slide(1).items[0]).toMatchObject({ kind: 'unknown', label: 'object' });
    expect(deck.slide(0).behind).toHaveLength(4002);
  });
});

describe('work for each edit', () => {
  it('puts back very many equations while a line is typed in', () => {
    const math = '<a14:m xmlns:a14="u"/>';
    const file = pptx((p) => { edit(p, S1, BODY, `<a:p>${`<a:r><a:t>a</a:t></a:r>${math}`.repeat(60_000)}</a:p>`); });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'text', slide: 0, id: '3', text: `b${'a'.repeat(60_000)}` }); }, 5000);
    expect(t(readZip(save(deck))[S1]).match(/<a14:m /g)).toHaveLength(60_000);
  });

  it('breaks one long run into very many lines', () => {
    const file = pptx((p) => { edit(p, S1, BODY, `<a:p><a:r><a:t>${'a'.repeat(100_000)}</a:t></a:r></a:p>`); });
    const deck = open(file);
    const text = 'a\n'.repeat(40_000) + 'a'.repeat(60_000);
    quickly(() => { deck.run({ type: 'text', slide: 0, id: '3', text }); }, 8000);
    expect(deck.slide(0).items[1].text).toHaveLength(5000);
  });

  it('types very many new lines into an .odp list', () => {
    const file = odp((p) => { page(p, frame('l', '<text:list><text:list-item><text:p>a</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item></text:list>')); });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'text', slide: 1, id: 'l', text: `a\n${'n\n'.repeat(60_000)}under` }); }, 8000);
    const xml = t(readZip(save(deck))['content.xml']);
    expect(xml.match(/<text:list-item><text:p>n<\/text:p><\/text:list-item>/g)!.length).toBe(59_999);
    // The new lines stand beside the one they were typed after, and the last takes the sublist along.
    expect(xml).toContain('<text:list-item><text:p>a</text:p></text:list-item>');
    expect(xml).toContain('<text:p>n</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item></text:list>');
  });

  it('formats an .odp box of very many pieces', () => {
    const file = odp((p) => { page(p, frame('l', `<text:p>${many(3000, (i) => `<text:span text:style-name="s${i}">a</text:span>`).join('')}</text:p>`)); });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'format', slide: 1, id: 'l', format: { bold: true } }); });
    expect(deck.slide(1).items[0].text![0].runs.every((r) => r.bold)).toBe(true);
  });

  it('makes one style for the many .odp lines that change alike', () => {
    const file = odp((p) => {
      edit(p, 'content.xml', '</office:automatic-styles>', `<style:style style:family="paragraph" style:name="P">${'<style:map/>'.repeat(20_000)}</style:style></office:automatic-styles>`);
      page(p, frame('l', '<text:p text:style-name="P">a</text:p>'.repeat(4000)));
    });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'paragraph', slide: 1, id: 'l', align: 'right' }); }, 4000);
    expect(deck.slide(1).items[0].text!.every((p) => p.align === 'right')).toBe(true);
    expect(t(readZip(save(deck))['content.xml']).match(/style:name="ms\d+"/g)).toHaveLength(1);
  });

  it('copies an .odp slide of very many shapes', () => {
    const file = odp((p) => { page(p, rect().repeat(4900)); });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'copySlide', slide: 1 }); }, 4000);
    const ids = [...deck.slide(1).items, ...deck.slide(2).items].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('adds an .odp slide from a master of very many places', () => {
    const file = odp((p) => { edit(p, 'styles.xml', '<draw:rect ', `${'<draw:frame presentation:class="outline" svg:width="1cm" svg:height="1cm"/>'.repeat(3000)}<draw:rect `); page(p, rect().repeat(4000)); });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'addSlide', at: 2 }); }, 4000);
    expect(new Set(deck.slide(2).items.map((i) => i.id)).size).toBe(3001);
  });

  it('deletes an .odp group of very many shapes', () => {
    const file = odp((p) => { page(p, `<draw:g draw:id="g">${rect().repeat(150_000)}</draw:g>`); });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'delete', slide: 1, id: 'g' }); }, 5000);
  });

  it('deletes an .odp slide of very many pictures', () => {
    const file = odp((p) => {
      for (let i = 0; i < 12_000; i++) p[`Pictures/${i}.png`] = PNG;
      page(p, many(12_000, (i) => `<draw:frame><draw:image xlink:href="Pictures/${i}.png"/></draw:frame>`).join(''));
    });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'deleteSlide', slide: 1 }); }, 4000);
    expect(Object.keys(readZip(save(deck))).filter((n) => /\d\.png$/.test(n))).toEqual([]);
  });

  it('deletes a .pptx slide that owns very many parts', () => {
    const n = 9500;
    const file = pptx((p) => {
      for (let i = 0; i < n; i++) p[`ppt/charts/c${i}.xml`] = b('<a/>');
      edit(p, '[Content_Types].xml', '</Types>', `${many(n, (i) => `<Override PartName="/ppt/charts/c${i}.xml" ContentType="x"/>`).join('')}</Types>`);
      edit(p, 'ppt/slides/_rels/slide2.xml.rels', '</Relationships>', `${many(n, (i) => `<Relationship Id="c${i}" Type="a/chart" Target="../charts/c${i}.xml"/>`).join('')}</Relationships>`);
    });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'deleteSlide', slide: 1 }); });
    expect(Object.keys(readZip(save(deck))).filter((x) => /c\d+\.xml$/.test(x))).toEqual([]);
    expect(t(readZip(save(deck))['[Content_Types].xml'])).not.toMatch(/\/ppt\/charts\/c\d+\.xml/);
  });
});

describe('the limit on a box', () => {
  it('counts every paragraph of one .odp list as the same box, whatever holds it', () => {
    const p = `<draw:rect><text:p>${'<text:s text:c="500"/>'.repeat(380)}</text:p></draw:rect>`;
    const file = odp((parts) => { page(parts, frame('l', `<text:list>${p.repeat(10)}</text:list>`)); });
    expect(() => open(file)).toThrow(/more text than/);
    // Boxes that are only nested, each read on its own, are still counted on their own.
    const own = odp((parts) => { page(parts, `<draw:g draw:id="g">${frame('a', `<text:p>${'<text:s text:c="500"/>'.repeat(380)}</text:p>`).repeat(2)}</draw:g>`); });
    expect(plainText(open(own).slide(1).items[0].children![0].text)).toHaveLength(190_000);
  });
});

describe('lines typed into a list', () => {
  it('follow the line above, also among lists inside lists', () => {
    const li = (s: string) => `<text:list-item>${s}</text:list-item>`;
    const holder = `<text:p>top</text:p><text:list>${li(`<text:p>a</text:p><text:list>${li('<text:p>under</text:p>')}</text:list>`)}${li('<text:p>b</text:p><text:p>c</text:p>')}</text:list><text:p>end</text:p>`;
    const cases: [string, string][] = [
      ['top\na\nn\nm\nunder\nb\nc\nend', '<text:p>top</text:p><text:list><text:list-item><text:p>a</text:p></text:list-item><text:list-item><text:p>n</text:p></text:list-item><text:list-item><text:p>m</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>b</text:p><text:p>c</text:p></text:list-item></text:list><text:p>end</text:p>'],
      ['top\nx\ny\na\nunder\nb\nz\nc\nw\nend\nv', '<text:p>top</text:p><text:p>x</text:p><text:p>y</text:p><text:list><text:list-item><text:p>a</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>b</text:p></text:list-item><text:list-item><text:p>z</text:p><text:p>c</text:p></text:list-item><text:list-item><text:p>w</text:p></text:list-item></text:list><text:p>end</text:p><text:p>v</text:p>'],
      ['top\nunder\nc', '<text:p>top</text:p><text:list><text:list-item><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>c</text:p></text:list-item></text:list>'],
      ['a\nb', '<text:list><text:list-item><text:p>a</text:p><text:list></text:list></text:list-item><text:list-item><text:p>b</text:p></text:list-item></text:list>'],
      ['top\na\nunder\nb\nend', '<text:p>top</text:p><text:list><text:list-item><text:p>a</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>b</text:p></text:list-item></text:list><text:p>end</text:p>'],
      ['', '<text:p></text:p><text:list><text:list-item><text:list></text:list></text:list-item></text:list>'],
      ['top\nanew\nunder\nbq\nr\ns', '<text:p>top</text:p><text:list><text:list-item><text:p>anew</text:p><text:list><text:list-item><text:p>under</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>bq</text:p><text:p>r</text:p></text:list-item></text:list><text:p>s</text:p>'],
    ];
    for (const [text, xml] of cases) {
      const deck = open(odp((p) => { page(p, frame('l', holder)); }));
      deck.run({ type: 'text', slide: 1, id: 'l', text });
      expect(/draw:id="l"[^>]*><draw:text-box>(.*?)<\/draw:text-box>/.exec(t(readZip(save(deck))['content.xml']))![1], text).toBe(xml);
    }
  });
});

/** Twenty .odp styles of one family, each a child of the one before, each with very many properties. */
const chain = (family: string, kind: string, stem: string) => many(20, (k) => `<style:style style:name="${stem}${k}" style:family="${family}"${k ? ` style:parent-style-name="${stem}${k - 1}"` : ''}><style:${kind}-properties ${many(495, (i) => `fo:a${k}_${i}="1"`).join(' ')}/></style:style>`).join('');
const automatic = (p: Entries, styles: string) => edit(p, 'content.xml', '</office:automatic-styles>', `${styles}</office:automatic-styles>`);
const LONG = 'n'.repeat(1_000_000);

describe('a long value or a long chain, asked for by every line', () => {
  it('merges a chain of .odp styles once, not for every line and span', () => {
    const file = odp((p) => {
      automatic(p, chain('paragraph', 'text', 'H') + chain('text', 'text', 'S'));
      page(p, frame('l', '<text:p text:style-name="H19"><text:span text:style-name="S19">a</text:span></text:p>'.repeat(5000)));
    });
    expect(file.length).toBeLessThan(80_000);
    quickly(() => { open(file).slide(1); });
  });

  it('formats .odp spans that share a long chain of styles, and keeps what is written small', () => {
    const file = odp((p) => {
      automatic(p, chain('text', 'text', 'S') + many(300, (i) => `<style:style style:name="k${i}" style:family="text" style:parent-style-name="S19"><style:text-properties fo:color="#010101"/></style:style>`).join(''));
      page(p, frame('l', `<text:p>${many(300, (i) => `<text:span text:style-name="k${i}">a</text:span>`).join('')}</text:p>`));
    });
    const deck = open(file);
    quickly(() => { deck.run({ type: 'format', slide: 1, id: 'l', format: { bold: true } }); });
    expect(deck.slide(1).items[0].text![0].runs.every((r) => r.bold && r.color === '#010101')).toBe(true);
    expect(t(readZip(save(deck))['content.xml']).length).toBeLessThan(600_000);
  });

  it('reads long .odp names, fonts and bullet marks no more often than the file holds them', () => {
    const named = odp((p) => { page(p, frame('l', '<text:p>a</text:p>'.repeat(5000)).replace('<draw:frame ', `<draw:frame presentation:style-name="${LONG}" `)); });
    const fonts = odp((p) => {
      automatic(p, `<style:style style:name="F" style:family="paragraph"><style:text-properties fo:font-family="${LONG}${LONG}"/></style:style><text:list-style style:name="L"><text:list-level-style-bullet text:level="1" text:bullet-char="${'-'.repeat(200_000)}"/></text:list-style>`);
      page(p, frame('l', `<text:list text:style-name="L">${'<text:list-item><text:p text:style-name="F">a</text:p></text:list-item>'.repeat(3000)}</text:list>`));
    });
    const master = odp((p) => {
      edit(p, 'styles.xml', 'style:name="Default" ', `style:name="${LONG}${LONG}" `);
      edit(p, 'content.xml', /draw:name="two" +draw:master-page-name="Default"/, `draw:name="two" draw:master-page-name="${LONG}${LONG}"`);
      page(p, '<draw:frame presentation:class="title"><draw:text-box/></draw:frame>'.repeat(4900));
    });
    for (const file of [named, fonts, master]) quickly(() => { open(file).slide(1); });
    expect(open(fonts).slide(1).items[0].text![0].runs[0].font).toHaveLength(100);
    expect(open(fonts).slide(1).items[0].text![0].bullet).toBe('-');
    const deck = open(master);
    quickly(() => { deck.run({ type: 'addSlide', at: 2, layout: deck.layouts()[0].id }); });
  });

  it('looks a property of a .pptx run up at once, however many its inherited look has', () => {
    const file = pptx((p) => {
      edit(p, LAYOUT, /<p:ph idx="1"\/>.*?<a:lstStyle\/>/, `<p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr ${many(495, (i) => `a${i}="1"`).join(' ')}/></a:lvl1pPr></a:lstStyle>`);
      edit(p, S1, BODY, `<a:p>${'<a:r><a:t>a</a:t></a:r>'.repeat(180_000)}</a:p>`);
    });
    quickly(() => { open(file); }, 4000);
  });

  it('reads long .pptx fonts, bullet marks and numbers no more often than the file holds them', () => {
    const level = (inner: string, attrs = '') => pptx((p) => {
      edit(p, LAYOUT, /<p:ph idx="1"\/>.*?<a:lstStyle\/>/, `<p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr ${attrs}>${inner}</a:lvl1pPr></a:lstStyle>`);
      edit(p, S1, BODY, '<a:p><a:r><a:t>a</a:t></a:r></a:p>'.repeat(5000));
    });
    const fonts = level(`<a:defRPr><a:latin typeface="${LONG}"/><a:ea typeface="${LONG}"/></a:defRPr>`);
    const marks = level(`<a:buChar char="${'-'.repeat(200_000)}"/>`);
    const numbers = level('', `marL="${' '.repeat(1_000_000)}1"`);
    for (const file of [fonts, marks, numbers]) quickly(() => { open(file); }, 3000);
    expect(open(fonts).slide(0).items[1].text![0].runs[0].font!.length).toBeLessThan(250);
  });

  it('takes the places of a layout and a master once, however its slides map the colours', () => {
    const n = 400;
    const file = pptx((p) => {
      edit(p, 'ppt/slideMasters/slideMaster1.xml', '</p:spTree>', `${many(20_000, (i) => `<p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="${100 + i}"/></p:nvPr></p:nvSpPr></p:sp>`).join('')}</p:spTree>`);
      for (let i = 0; i < n; i++) {
        p[`ppt/slides/s${i}.xml`] = b(t(p[S2]).replace('</p:cSld>', `</p:cSld><p:clrMapOvr><a:overrideClrMapping accent6="x${i}"/></p:clrMapOvr>`));
        p[`ppt/slides/_rels/s${i}.xml.rels`] = p['ppt/slides/_rels/slide2.xml.rels'];
      }
      edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', `${many(n, (i) => `<Relationship Id="s${i}" Type="a/slide" Target="slides/s${i}.xml"/>`).join('')}</Relationships>`);
      edit(p, 'ppt/presentation.xml', '</p:sldIdLst>', `${many(n, (i) => `<p:sldId id="${300 + i}" r:id="s${i}"/>`).join('')}</p:sldIdLst>`);
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(n + 2); }, 4000);
  });

  it('draws the master no more than a few times, however many ways its slides map the colours', () => {
    const n = 400, slots = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4'];
    const file = pptx((p) => {
      edit(p, 'ppt/slideMasters/slideMaster1.xml', '</p:spTree>', `${'<p:sp><p:nvSpPr><p:cNvPr id="9" name="r"/></p:nvSpPr><p:spPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>'.repeat(3000)}</p:spTree>`);
      for (let i = 0; i < n; i++) {
        p[`ppt/slides/s${i}.xml`] = b(t(p[S2]).replace('</p:cSld>', `</p:cSld><p:clrMapOvr><a:overrideClrMapping accent1="${slots[i % 8]}" accent2="${slots[(i >> 3) % 8]}" accent3="${slots[(i >> 6) % 8]}"/></p:clrMapOvr>`));
        p[`ppt/slides/_rels/s${i}.xml.rels`] = p['ppt/slides/_rels/slide2.xml.rels'];
      }
      edit(p, 'ppt/_rels/presentation.xml.rels', '</Relationships>', `${many(n, (i) => `<Relationship Id="s${i}" Type="a/slide" Target="slides/s${i}.xml"/>`).join('')}</Relationships>`);
      edit(p, 'ppt/presentation.xml', '</p:sldIdLst>', `${many(n, (i) => `<p:sldId id="${300 + i}" r:id="s${i}"/>`).join('')}</p:sldIdLst>`);
    });
    const deck = open(file);
    quickly(() => { expect(deck.slides).toHaveLength(n + 2); }, 5000);
    // The first ways keep their own colours.
    const own = (i: number) => deck.slide(i).behind.find((x) => x.name === 'r')!.fill;
    expect(own(2)).not.toEqual(own(3));
  });
});

describe('what an edit copies', () => {
  it('refuses lines that would each carry a very large look, and changes nothing', () => {
    const big = 'x'.repeat(20_000);
    // A line break copies the look of a .pptx run; in an .odp it stays inside the one span.
    const cases: [Uint8Array, number, string, string[]][] = [
      [pptx((p) => { edit(p, S1, BODY, `<a:p><a:r><a:rPr x="${big}"/><a:t>a</a:t></a:r></a:p>`); }), 0, '3', ['a\n', 'a\v']],
      [odp((p) => { page(p, frame('l', `<text:p><text:span text:style-name="${big}">a</text:span></text:p>`)); }), 1, 'l', ['a\n']],
    ];
    for (const [file, slide, id, lines] of cases) {
      const deck = open(file);
      for (const line of lines) quickly(() => { expect(() => deck.run({ type: 'text', slide, id, text: line.repeat(4999) })).toThrow(/more text than/); });
      expect(deck.canUndo).toBe(false);
      deck.run({ type: 'text', slide, id, text: 'a\nb' });
    }
  });
});
