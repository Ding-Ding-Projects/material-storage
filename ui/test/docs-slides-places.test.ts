// Words and lines that read alike keep their own link and look, because the deck is told where each change was made;
// and the sign before a list line is never in the way of what is typed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { slidesEngine } from '../src/docs/slides-engine';
import { open } from '../src/docs/slides';
import { narrowed, retext, type Edit } from '../src/docs/slides/model';
import { outOfField } from '../src/docs/deck/desk';
import { startOwnWords, settleWords } from '../src/own-words';
import { clearVocabulary, saveVocabulary } from '../src/vocab';
import { readZip } from '../src/tools/convert/archive';
import { b, odp, PNG, pptx, t } from './docs-slides-fixtures';

const made: { destroy(): void }[] = [], said: string[] = [];
afterEach(() => { for (const e of made.splice(0)) e.destroy(); document.body.replaceChildren(); said.length = 0; vi.restoreAllMocks(); });

const TWO = '<a:p><a:r><a:t>First</a:t></a:r></a:p><a:p><a:r><a:t>Second &amp; last</a:t></a:r></a:p>';
type Piece = [text: string, link: string];
/** A box whose lines are made of linked pieces, and what each link holds after the file is saved. */
const kinds = {
  'a.pptx': {
    file: (lines: Piece[][], pPr = '') => pptx((p) => {
      const n = 'ppt/slides/slide1.xml', r = 'ppt/slides/_rels/slide1.xml.rels', xml = t(p[n]); expect(xml).toContain(TWO);
      p[n] = b(xml.replace(TWO, lines.map((l) => `<a:p>${pPr}${l.map(([text, link]) => `<a:r><a:rPr lang="en-GB">${link && `<a:hlinkClick r:id="rIdL${link}"/>`}</a:rPr><a:t>${text}</a:t></a:r>`).join('')}</a:p>`).join('')));
      p[r] = b(t(p[r]).replace('</Relationships>', `${[1, 2, 3].map((i) => `<Relationship Id="rIdL${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.invalid/${i}" TargetMode="External"/>`).join('')}</Relationships>`));
    }),
    read: (bytes: Uint8Array): string[] => [...t(readZip(bytes)['ppt/slides/slide1.xml']).matchAll(/rIdL(\d)"\/?>.*?<a:t>([^<]*)/g)].map((m) => m[1] + m[2]),
  },
  'a.odp': {
    file: (lines: Piece[][], list = '') => odp((p) => {
      const n = 'content.xml', xml = t(p[n]), at = /<draw:frame[^>]*?>\s*<draw:text-box>/.exec(xml)!; expect(at).toBeTruthy();
      const all = lines.map((l) => `<text:p>${l.map(([text, link]) => (link ? `<text:a xlink:type="simple" xlink:href="https://example.invalid/${link}">${text}</text:a>` : text)).join('')}</text:p>`);
      const words = list ? `<text:list>${all.map((x) => `<text:list-item>${x}</text:list-item>`).join('')}</text:list>` : all.join('');
      p[n] = b(xml.slice(0, at.index) + `<draw:frame draw:id="mine" xml:id="mine" svg:x="1cm" svg:y="1cm" svg:width="10cm" svg:height="5cm"><draw:text-box>${words}</draw:text-box></draw:frame>` + xml.slice(at.index));
    }),
    read: (bytes: Uint8Array): string[] => [...t(readZip(bytes)['content.xml']).matchAll(/example\.invalid\/(\d)"[^>]*>([^<]*)/g)].map((m) => m[1] + m[2]),
  },
};
function edit(bytes: Uint8Array, name: string) {
  const host = document.body.appendChild(document.createElement('div'));
  const e = slidesEngine.open(bytes, name, host, { onChange: () => {}, onLook: () => {}, ask: { text: async () => null, picture: async () => null, say: (x: string) => { said.push(x); } } } as any);
  made.push(e);
  const stage = host.querySelector<HTMLElement>('.deck-stage')!, press = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const words = () => host.querySelector<HTMLElement>('.deck-words')!;
  /** Opens the box with these words. */
  const into = (text: string): void => { stage.focus(); for (let i = 0; i < 9; i++) { press(stage, 'Tab'); press(stage, 'Enter'); if (words()?.textContent === text.replace(/\n/g, '')) return; if (words()) press(words(), 'Escape'); } throw new Error(`no box with ${text}`); };
  const texts = (): Text[] => { const w = document.createTreeWalker(words(), NodeFilter.SHOW_TEXT), out: Text[] = []; while (w.nextNode()) out.push(w.currentNode as Text); return out; };
  const mark = (a: [number, number], z: [number, number] = a): void => { const r = document.createRange(), all = texts(), s = getSelection()!; r.setStart(all[a[0]], a[1]); r.setEnd(all[z[0]], z[1]); s.removeAllRanges(); s.addRange(r); };
  const does = (inputType: string, data: string | null = null): void => { words().dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true })); };
  return { e, host, stage, words, into, texts, mark, does, press, links: () => kinds[name as 'a.pptx'].read(e.bytes() as Uint8Array) };
}

describe.each(['a.pptx', 'a.odp'] as const)('words that read alike in %s', (name) => {
  const { file } = kinds[name], three: Piece[][] = [[['Read more', '1']], [['Read more', '2']], [['Read more', '3']]], ALL = 'Read more\nRead more\nRead more';
  it('a line taken out takes its own link along, whichever it is', () => {
    for (const gone of [0, 1, 2]) {
      const d = edit(file(three), name); d.into(ALL);
      if (gone < 2) d.mark([gone, 0], [gone + 1, 0]); else d.mark([1, 9], [2, 9]);
      d.does('deleteContentBackward');
      expect(d.links(), `line ${gone}`).toEqual(['1Read more', '2Read more', '3Read more'].filter((_, i) => i !== gone));
    }
  });
  it('a word taken out takes its own link along', () => {
    const two: Piece[][] = [[['here', '1'], [' ', ''], ['here', '2']]];
    let d = edit(file(two), name); d.into('here here'); d.mark([0, 0], [2, 0]); d.does('deleteContentBackward'); expect(d.links()).toEqual(['2here']);
    d = edit(file(two), name); d.into('here here'); d.mark([0, 4], [2, 4]); d.does('deleteContentForward'); expect(d.links()).toEqual(['1here']);
    d = edit(file([[['5', '1'], ['55', '2']]]), name); d.into('555'); d.mark([0, 0], [0, 1]); d.does('deleteContentBackward'); expect(d.links()).toEqual(['255']);
  });
  it('typing over a line that reads alike leaves the others theirs', () => {
    const d = edit(file(three), name); d.into(ALL); d.mark([0, 0], [1, 9]); d.does('insertText', 'R'); expect(d.links()).toEqual(['1R', '3Read more']);
  });
  it('words replaced by the search keep the links of the rest', () => {
    const d = edit(file([[['ha ', '1'], ['ha ', '2'], ['ha', '3']]]), name), at = d.e.find.pieces().find((p) => p.text === 'ha ha ha')!.id;
    d.e.find.replace([{ id: at, from: 0, to: 3, text: '' }]); expect(d.links()).toEqual(['2ha ', '3ha']);
    d.e.undo(); d.e.find.replace([{ id: at, from: 0, to: 2, text: 'x' }, { id: at, from: 3, to: 5, text: 'yy' }]); expect(d.links()).toEqual(['1x ', '2yy ', '3ha']);
  });
  it('a word put together by an input method, or put right by the browser, leaves the one beside it its link', () => {
    const d = edit(file([[['a', '1'], ['a', '2']]]), name); d.into('aa'); d.mark([0, 0]);
    const w = d.words(); w.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    for (const s of ['aa', 'aaa']) { d.texts()[0].data = s; w.dispatchEvent(new InputEvent('input', { bubbles: true })); }
    w.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); expect(d.links()).toEqual(['1aaa', '2a']);
  });
});

describe('the place of a change', () => {
  let seed = 7; const random = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const words = (n: number): string => Array.from({ length: random(n + 1) }, () => ['a', 'a', 'b', ' ', '\n', '😀'][random(6)]).join('');
  it('gives every letter that stayed its own look, and every line that was not touched its own', () => {
    for (let round = 0; round < 6000; round++) {
      // A plain model beside it: a list of letters, each with a name of its own.
      const text = words(14), letters = [...text].map((ch, id) => ({ ch, id })), from = random(letters.length + 1), to = from + random(letters.length - from + 1), put = [...words(4)];
      const after = [...letters.slice(0, from), ...put.map((ch) => ({ ch, id: -1 })), ...letters.slice(to)], size = (l: { ch: string }[]): number => l.reduce((n, x) => n + x.ch.length, 0);
      let n = 0; const old = text.split('\n').map((line, para) => { const units = [...line].map((ch) => ({ ch, from: n++ })); n++; return { para, units }; });
      const edit: Edit = { at: size(letters.slice(0, from)), gone: size(letters.slice(from, to)), put: put.join('').length }, next = after.map((x) => x.ch).join(''), out = retext<number, number>(old, next, -9, edit), what = JSON.stringify([text, from, to, put]);
      expect(out.map((p) => p.units.map((u) => u.ch).join('')).join('\n'), what).toBe(next);
      const looks = out.flatMap((p, i) => [...(i ? [undefined] : []), ...p.units.map((u) => u.from)]);
      after.forEach((x, i) => { if (x.id >= 0 && x.ch !== '\n') expect(looks[i], what).toBe(x.id); });
      const above = letters.slice(0, from).filter((x) => x.ch === '\n').length, below = letters.slice(to).filter((x) => x.ch === '\n').length;
      expect(out.slice(0, above).map((p) => p.para), what).toEqual(old.slice(0, above).map((p) => p.para));
      if (below) expect(out.slice(-below).map((p) => p.para), what).toEqual(old.slice(-below).map((p) => p.para));
    }
  });
  it('that cannot be right is not believed', () => {
    const old = [{ para: 0, units: [...'abc'].map((ch, from) => ({ ch, from })) }];
    for (const edit of [{ at: 0, gone: 1, put: 0 }, { at: 9, gone: 0, put: 0 }, { at: -1, gone: 2, put: 1 }, { at: 0, gone: 9, put: 8 }]) expect(retext<number, number>(old, 'ab', -1, edit)[0].units.map((u) => u.from)).toEqual([0, 1]);
  });
  it('is made as small as it can be without losing the look of the word', () => {
    expect(narrowed('teh cat', 'the cat', { at: 0, gone: 3, put: 3 })).toEqual({ at: 1, gone: 2, put: 2 });
    expect(narrowed('cat', 'a cat', { at: 0, gone: 3, put: 5 })).toEqual({ at: 0, gone: 1, put: 3 });
  });
  it('in a field is told by the caret', () => {
    expect(outOfField('ab\nab\nab', 'ab\nab', 0)).toEqual({ text: 'ab\nab', edit: { at: 0, gone: 3, put: 0 } });
    expect(outOfField('ab\nab\nab', 'ab\nab', 3)).toEqual({ text: 'ab\nab', edit: { at: 3, gone: 3, put: 0 } });
    expect(outOfField('one\vtwo', 'one\ntwo!', 8).text).toBe('one\vtwo!');
    expect(outOfField('abc', 'xbc', 3).text).toBe('xbc');
  });
});

describe('the sign before a list line', () => {
  const lists: [string, 'a.pptx' | 'a.odp', Uint8Array][] = [
    ...['<a:buChar char="•"/>', '<a:buAutoNum type="arabicPeriod"/>', '<a:buAutoNum type="alphaLcParenR" startAt="3"/>'].map((x): [string, 'a.pptx', Uint8Array] => [x, 'a.pptx', kinds['a.pptx'].file([[['one', '']], [['two', '']]], `<a:pPr marL="342900" indent="-342900">${x}</a:pPr>`)]),
    ['a list of an .odp', 'a.odp', kinds['a.odp'].file([[['one', '']], [['two', '']]], 'yes')],
  ];
  it.each(lists)('%s is shown, and is nothing a caret can stand in', (_n, name, bytes) => {
    const d = edit(bytes, name), drawn = Array.from(d.stage.querySelectorAll('svg [data-mark]')).map((m) => m.textContent); d.into('one\ntwo');
    const lines = Array.from(d.words().children) as HTMLElement[]; expect(lines.map((l) => l.dataset.sign)).toEqual(drawn.slice(-2)); expect(lines.every((l) => l.dataset.sign)).toBe(true);
    expect(d.words().querySelector('[contenteditable=false], [data-mark]')).toBeNull(); expect(lines.map((l) => l.textContent)).toEqual(['one', 'two']);
    expect(lines[0].style.getPropertyValue('--deck-sign-font-size')).toBeTruthy();
    // The very start of a line, where Home goes, whichever way the browser names it.
    const s = getSelection()!; s.collapse(lines[1], 0); d.does('insertText', 'x'); s.collapse(d.words(), 0); d.does('insertText', 'y'); d.mark([0, 0], [0, 4]); d.does('insertText', 'z');
    expect(Array.from(d.words().children).map((l) => l.textContent)).toEqual(['z', 'xtwo']);
  });
});

describe('files dropped on a slide', () => {
  const picture = (n: string): File => Object.assign(new File([PNG.slice()], n, { type: 'image/png' }), { arrayBuffer: async () => PNG.slice().buffer });
  const drop = async (d: ReturnType<typeof edit>, files: File[], kind: 'drop' | 'paste' = 'drop'): Promise<void> => {
    const e = new Event(kind, { bubbles: true, cancelable: true }), data = { files, types: ['Files'], getData: () => '' }; Object.assign(e, { dataTransfer: data, clipboardData: data });
    d.stage.focus(); d.stage.dispatchEvent(e); await new Promise((k) => setTimeout(k, 30));
  };
  it.each(['drop', 'paste'] as const)('are all put down by one %s, aside from each other, and go in one step', async (kind) => {
    const d = edit(pptx(), 'a.pptx'), items = () => open(d.e.bytes() as Uint8Array, 'a.pptx').slide(0).items, was = items().length;
    await drop(d, [picture('a.png'), picture('b.png'), picture('c.png')], kind); const now = items().slice(was);
    expect(now.map((i) => i.kind)).toEqual(['picture', 'picture', 'picture']); expect(new Set(now.map((i) => `${i.x} ${i.y}`)).size).toBe(3); expect(said).toEqual([]);
    d.e.undo(); expect(items()).toHaveLength(was);
  });
  it('that are no pictures are spoken of, and the pictures still go in', async () => {
    const d = edit(pptx(), 'a.pptx'), items = () => open(d.e.bytes() as Uint8Array, 'a.pptx').slide(0).items.length, was = items(), other = new File(['x'], 'x.txt', { type: 'text/plain' });
    await drop(d, [other, picture('a.png')]); expect(items()).toBe(was + 1); expect(said).toEqual(['Only the pictures were put on the slide. Other files cannot be put there.']);
    said.length = 0; await drop(d, [other]); expect(items()).toBe(was + 1); expect(said).toEqual(['Only a picture can be put on a slide here.']);
  });
});

describe('another colour', () => {
  it('comes from the picker of the app, and goes only to what was chosen for it', () => {
    const d = edit(pptx(), 'a.pptx'), own = (): HTMLButtonElement => d.host.querySelector<HTMLButtonElement>('.deck-dot.own')!, use = (): void => { const p = document.querySelector('.float-panel')!, field = p.querySelector<HTMLInputElement>('.colour-typed input')!; field.value = '#12ab34'; field.dispatchEvent(new Event('change')); Array.from(p.querySelectorAll<HTMLElement>('button, md-filled-button, md-filled-tonal-button')).find((x) => x.textContent!.includes('Use this colour'))!.click(); };
    const colour = (i: number): string => JSON.stringify(open(d.e.bytes() as Uint8Array, 'a.pptx').slide(i).background ?? '');
    if (!own()) d.e.actions().find((a) => a.id === 'props')!.run(); const before = colour(1);
    own().click(); use(); expect(colour(0)).toContain('#12ab34'); expect(said).toEqual([]);
    own().click(); d.host.querySelectorAll<HTMLElement>('.deck-row')[1].click(); use(); expect(colour(1)).toBe(before); expect(said).toHaveLength(1);
  });
});

describe('the words of a slide', () => {
  it('stay what the person wrote when the app has words of their own', () => {
    startOwnWords(); expect(saveVocabulary('{"version":1,"entries":{"okapi":"zebra"}}').ok).toBe(true);
    try { const d = edit(kinds['a.pptx'].file([[['one okapi', '']]]), 'a.pptx'); settleWords(); expect(d.stage.querySelector('svg')!.textContent).toContain('one okapi'); expect(d.host.textContent).not.toContain('zebra'); } finally { clearVocabulary(); }
  });
});
