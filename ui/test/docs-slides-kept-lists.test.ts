// What a list of an .odp is stays in the file whatever is done to one of its lines, spaces stay where they were typed,
// and two lines joined look like the upper one. Each is asked of the saved file, not only of the screen.
import { describe, expect, it } from 'vitest';
import { open, plainText, save, type Command, type Deck } from '../src/docs/slides';
import { carry, el, parseXml, setAttr, writeXml } from '../src/docs/slides/xml';
import { readZip } from '../src/tools/convert/archive';
import { b, odp, pptx, t } from './docs-slides-fixtures';

type Change = Command extends infer C ? (C extends { type: 'text' | 'format' | 'paragraph' | 'list' } ? Omit<C, 'slide' | 'id'> : never) : never;
const STYLE = (name: string, kind: 'number' | 'bullet') => `<text:list-style style:name="${name}">${[1, 2, 3].map((n) => `<text:list-level-style-${kind} text:level="${n}" ${kind === 'number' ? 'style:num-suffix="." style:num-format="1"' : 'text:bullet-char="•"'}/>`).join('')}</text:list-style>`;
/** An .odp whose box "keep" on its second slide holds this. */
const file = (holder: string) => odp((p) => {
  const xml = t(p['content.xml']);
  expect(xml).toContain('<text:p>Untouched</text:p>');
  p['content.xml'] = b(xml.replace('<text:p>Untouched</text:p>', holder).replace('</office:automatic-styles>', `${STYLE('L9', 'number')}${STYLE('L8', 'bullet')}</office:automatic-styles>`));
});
const boxOf = (deck: Deck) => deck.slide(1).items.find((i) => i.id === 'keep')!;
const shown = (deck: Deck) => boxOf(deck).text!.map((p) => `${p.level}${p.bullet ?? ''} ${p.runs.map((r) => r.text).join('')}`);
const inside = (bytes: Uint8Array) => /draw:id="keep"[^>]*><draw:text-box>(.*?)<\/draw:text-box>/.exec(t(readZip(bytes)['content.xml']))![1];
const run = (deck: Deck, ...changes: Change[]) => { for (const c of changes) deck.run({ slide: 1, id: 'keep', ...c } as Command); return deck; };
/** What a box shows after some changes, which has to be the same on the screen, in the saved file and after undo and redo. */
function after(holder: string, ...changes: Change[]) {
  const deck = run(open(file(holder)), ...changes), now = shown(deck), saved = save(deck);
  expect(shown(open(saved))).toEqual(now);
  deck.undo(); deck.redo();
  expect(shown(deck)).toEqual(now);
  expect(shown(open(save(deck)))).toEqual(now);
  return { now, xml: inside(saved) };
}
const item = (text: string, more = '') => `<text:list-item${more}><text:p>${text}</text:p></text:list-item>`;
const LIST = `<text:list text:style-name="L9" xml:id="list1">${item('one')}${item('two')}${item('three')}</text:list>`;
const on = (line: number): [number, number] => [line * 4, line * 4];

describe('a list of an .odp after one of its lines was changed', () => {
  it.each<[string, Change[], string[]]>([
    ['one moved in', [{ type: 'paragraph', level: 1, range: on(1) }], ['01. one', '11. two', '02. three']],
    ['one moved in and out again', [{ type: 'paragraph', level: 1, range: on(1) }, { type: 'paragraph', level: 0, range: on(1) }], ['01. one', '02. two', '03. three']],
    ['one with bullets', [{ type: 'list', list: 'bullets', range: on(1) }], ['01. one', '0• two', '02. three']],
    ['the last with bullets', [{ type: 'list', list: 'bullets', range: on(2) }], ['01. one', '02. two', '0• three']],
    ['one taken out', [{ type: 'list', list: 'none', range: on(1) }], ['01. one', '0 two', '02. three']],
    ['the last taken out', [{ type: 'list', list: 'none', range: on(2) }], ['01. one', '02. two', '0 three']],
  ])('keeps its numbers and its name: %s', (_name, changes, want) => {
    const { now, xml } = after(LIST, ...changes);
    expect(now).toEqual(want);
    expect(xml).toContain('<text:list text:style-name="L9" xml:id="list1">');
    expect(xml.match(/xml:id="list1"/g)).toHaveLength(1);
  });

  it('keeps the numbers of a list made here', () => {
    const { now } = after('<text:p>one</text:p><text:p>two</text:p><text:p>three</text:p>', { type: 'list', list: 'numbers' }, { type: 'paragraph', level: 1, range: on(1) });
    expect(now).toEqual(['01. one', '11. two', '02. three']);
  });

  it('keeps a list inside another with its own look and name, and what the items say of themselves', () => {
    const { now, xml } = after(`<text:list text:style-name="L9"><text:list-item text:start-value="4" xml:id="i1"><text:p>one</text:p><text:list text:style-name="L8" xml:id="in1">${item('two')}${item('two')}</text:list></text:list-item>${item('six', ' xml:id="i2"')}</text:list>`, { type: 'paragraph', level: 1, range: [12, 12] });
    expect(now).toEqual(['01. one', '1• two', '1• two', '11. six']);
    expect(xml).toBe(`<text:list text:style-name="L9"><text:list-item text:start-value="4" xml:id="i1"><text:p>one</text:p><text:list text:style-name="L8" xml:id="in1">${item('two')}${item('two')}</text:list><text:list>${item('six', ' xml:id="i2"')}</text:list></text:list-item></text:list>`);
  });

  it('leaves two lists that stand one behind the other, and two paragraphs of one item, as they are', () => {
    const second = `<text:list text:style-name="L9" xml:id="list2"><text:list-item><text:p>six</text:p><text:p>ten</text:p></text:list-item></text:list>`;
    const { xml } = after(LIST + second, { type: 'paragraph', level: 1, range: on(1) });
    expect(xml.endsWith(second)).toBe(true);
  });

  it('shows the same on the screen, in the file and after undo and redo, whatever is done', () => {
    let seed = 11;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const pick = <T>(list: readonly T[]): T => list[random(list.length)];
    const nest = (depth: number): string => `<text:list${pick(['', ' text:style-name="L9"', ' text:style-name="L8"'])}>${Array.from({ length: 1 + random(3) }, () => `<text:list-item>${pick(['<text:p>aa</text:p>', '<text:p>b</text:p>', '<text:p>c</text:p><text:p>dd</text:p>'])}${depth < 3 && random(3) === 0 ? nest(depth + 1) : ''}</text:list-item>`).join('')}</text:list>`;
    for (let round = 0; round < 150; round++) {
      const holder = Array.from({ length: 1 + random(3) }, () => (random(3) ? nest(1) : '<text:p>plain</text:p>')).join('');
      const deck = open(file(holder)), done: unknown[] = [holder];
      for (let step = 0; step < 6; step++) {
        const words = plainText(boxOf(deck).text), at = random(words.length + 1), to = Math.min(words.length, at + random(5)), put = pick(['', ' ', '  ', '\v', '\n', 'x', ' y ', '\v z', '\t ']);
        const c = pick<Change>([{ type: 'paragraph', level: random(4), range: [at, to] }, { type: 'list', list: pick(['none', 'numbers', 'bullets'] as const), range: [at, to] }, { type: 'format', format: { bold: !random(2) }, range: [at, to] }, { type: 'text', text: words.slice(0, at) + put + words.slice(to), edit: { at, gone: to - at, put: put.length } }]);
        done.push(c);
        // A line outside every list cannot move in, which is said and changes nothing.
        try { run(deck, c); } catch (e) { expect((e as Error).message, JSON.stringify(done)).toContain('Only a line of a list'); continue; }
        const now = JSON.stringify(boxOf(deck).text);
        if (c.type === 'text') expect(plainText(boxOf(deck).text), JSON.stringify(done)).toBe(c.text);
        expect(JSON.stringify(boxOf(open(save(deck))).text), JSON.stringify(done)).toBe(now);
        if (deck.canUndo) { deck.undo(); deck.redo(); expect(JSON.stringify(boxOf(deck).text), JSON.stringify(done)).toBe(now); }
      }
    }
  });
});

describe('attributes', () => {
  it('that one element hands to another are written, also when one of them is set to what it is', () => {
    const list = el('<text:list></text:list>');
    carry(list, [{ n: 'text:style-name', c: 'text:style-name', v: 'L9' }]);
    setAttr(list, 'text:style-name', 'L9');
    expect(writeXml({ kids: [list], root: list })).toBe('<text:list text:style-name="L9"/>');
  });
  it('set to what they are leave the mark as it was read', () => {
    const doc = parseXml("<a  b = 'c' />");
    setAttr(doc.root, 'b', 'c'); setAttr(doc.root, 'd', undefined); carry(doc.root, []);
    expect(writeXml(doc)).toBe("<a  b = 'c' />");
  });
});

describe('spaces in an .odp', () => {
  it.each(['a\v x', 'a\v  x  y', 'a \v x', '\v x', ' \v ', 'a\t x', 'a\v \v  b', ' a  b ', '\t  '])('stay where they were typed: %j', (words) => {
    const { xml } = after('<text:p>Untouched</text:p>', { type: 'text', text: words });
    expect(plainText(boxOf(run(open(file('<text:p>Untouched</text:p>')), { type: 'text', text: words })).text)).toBe(words);
    // Written so that a program which takes a space behind a break or another space for layout keeps it too.
    expect(xml).not.toMatch(/(<text:line-break\/>|^<text:p>| ) /);
  });
  it('are kept when they come with bold words behind a break', () => {
    const { xml } = after('<text:p>ab</text:p>', { type: 'text', text: 'a\v b' }, { type: 'format', format: { bold: true }, range: [2, 4] });
    expect(xml).toMatch(/<text:line-break\/><text:span[^>]*><text:s text:c="1"\/>b/);
  });
  it('behind a break are read from a file that another program wrote', () => {
    expect(plainText(boxOf(open(file('<text:p>a<text:line-break/> b</text:p>'))).text)).toBe('a\v b');
  });
});

describe('two lines joined', () => {
  const para = (text: string, level: number) => `<a:p><a:pPr lvl="${level}"/><a:r><a:t>${text}</a:t></a:r></a:p>`;
  it.each([['same', 'same'], ['a', 'longer'], ['longer', 'b']])('look like the upper one: %s and %s', (up, low) => {
    for (const [first, second] of [[0, 2], [2, 0]]) for (const edit of [{ at: up.length, gone: 1, put: 0 }, undefined]) {
      const deck = open(pptx((p) => { p['ppt/slides/slide2.xml'] = b(t(p['ppt/slides/slide2.xml']).replace('<a:p><a:r><a:t>Untouched</a:t></a:r></a:p>', para(up, first) + para(low, second))); }));
      const id = deck.slide(1).items[0].id;
      deck.run({ type: 'text', slide: 1, id, text: up + low, ...(edit ? { edit } : {}) });
      expect(open(save(deck)).slide(1).items[0].text!.map((l) => [l.level, l.runs.map((r) => r.text).join('')])).toEqual([[first, up + low]]);
    }
  });
  it('look like the lower one when the upper one was empty', () => {
    const { now } = after(`<text:p></text:p>${LIST}`, { type: 'text', text: 'one\ntwo\nthree', edit: { at: 0, gone: 1, put: 0 } });
    expect(now).toEqual(['01. one', '02. two', '03. three']);
  });
  it('keep the upper list line in its place in an .odp', () => {
    const { now } = after(`<text:list text:style-name="L9"><text:list-item><text:p>one</text:p><text:list>${item('longer')}</text:list></text:list-item>${item('two')}</text:list>`, { type: 'text', text: 'onelonger\ntwo', edit: { at: 3, gone: 1, put: 0 } });
    expect(now).toEqual(['01. onelonger', '02. two']);
  });
});
