// The second half of the editor: finding and replacing, counting, what goes on paper, and the tools of the frame.
import { afterEach, describe, expect, it } from 'vitest';
import { textEngine } from '../src/docs/text-engine';
import { open as openDoc, plainText, Paragraph } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';
import { Finder, newFinder, search } from '../src/docs/find';
import { runRegex, RegexJob } from '../src/regex/engine';
import { runWithLimit, TOO_SLOW, WorkerLike } from '../src/regex/runner';
import type { Editing } from '../src/docs/engine';

// A stand-in for the background worker, which the test page does not have.
const worker = async (): Promise<WorkerLike> => {
  const w: WorkerLike = { postMessage: (job: RegexJob) => queueMicrotask(() => w.onmessage?.({ data: runRegex(job) })), terminate: () => {}, onmessage: null, onerror: null };
  return w;
};
const said: string[] = [];
const ask = { text: async () => null, picture: async () => null, say: (m: string) => { said.push(m); } };
let made: Editing[] = [];
afterEach(() => { for (const d of made) d.destroy(); made = []; document.body.replaceChildren(); });

function doc(text: string): { d: Editing; page: HTMLElement } {
  const host = document.createElement('div'); document.body.append(host);
  const d = textEngine.open(emptyDocument(), 'n.docx', host, { readOnly: false, onChange: () => {}, ask });
  made.push(d);
  const page = host.querySelector<HTMLElement>('.doc-text')!;
  const at = page.querySelector('p')!;
  getSelection()!.setBaseAndExtent(at, 0, at, 0);
  const e = new Event('paste', { cancelable: true }) as Event & { clipboardData: unknown };
  e.clipboardData = { getData: () => text };
  page.dispatchEvent(e);
  return { d, page };
}
const lines = (d: Editing) => openDoc(new Uint8Array(d.bytes()), 'n.docx').blocks.filter((b): b is Paragraph => b.type === 'paragraph').map(plainText);
const finding = (text: string, more: Partial<Finder> = {}, regex = false): Finder => { const f = { ...newFinder(), ...more }; f.query.text = text; f.query.regex = regex; return f; };
const stretches = (d: Editing, hits: { id: number; from: number; to: number }[]) => hits.map((h) => d.find.pieces().find((p) => p.id === h.id)!.text.slice(h.from, h.to));

describe('finding', () => {
  it('finds plain text with its signs taken as text, with or without capitals and whole words', async () => {
    const { d } = doc('Stall stall (stall) stallion\nA.B axb');
    expect(stretches(d, (await search(d.find.pieces(), finding('stall'))).hits)).toEqual(['Stall', 'stall', 'stall', 'stall']);
    const exact = finding('stall', { whole: true }); exact.query.flags = '';
    expect(stretches(d, (await search(d.find.pieces(), exact)).hits)).toEqual(['stall', 'stall']);
    expect(stretches(d, (await search(d.find.pieces(), finding('a.b'))).hits)).toEqual(['A.B']);
    expect((await search(d.find.pieces(), finding(''))).hits).toEqual([]);
  });

  it('finds a regular expression in the worker, with what each match is replaced by', async () => {
    const { d } = doc('12 and 34 boats');
    const a = await search(d.find.pieces(), finding('(\\d)(\\d)', { put: '$2$1' }, true), worker);
    expect(a.hits.map((h) => h.text)).toEqual(['21', '43']);
    expect((await search(d.find.pieces(), finding('(?<=and )34(?= boats)', { put: '[$&]' }, true), worker)).hits.map((h) => h.text)).toEqual(['[34]']);
    expect((await search(d.find.pieces(), finding('x*', {}, true), worker)).hits).toEqual([]);
    expect((await search(d.find.pieces(), finding('(', {}, true), worker)).error).toBeTruthy();
  });

  it('ends a pattern that takes too long instead of hanging', async () => {
    const silent = async (): Promise<WorkerLike> => ({ postMessage: () => {}, terminate: () => {}, onmessage: null, onerror: null });
    expect((await runWithLimit({ pattern: '(a+)+$', flags: 'g', texts: ['aaaa!'] }, silent, 20)).error).toBe(TOO_SLOW);
  });
});

describe('replacing', () => {
  it('keeps the look of what was there, and all of it is one step to undo', async () => {
    const { d, page } = doc('one stall, two stall\nstall three');
    const span = page.querySelector('p span')!.firstChild!;
    getSelection()!.setBaseAndExtent(span, 4, span, 9);
    d.actions().find((a) => a.id === 'bold')!.run();
    const a = await search(d.find.pieces(), finding('stall', { put: 'stand' }));
    d.find.mark(a.hits, 0);
    d.find.replace(a.hits);
    expect(lines(d)).toEqual(['one stand, two stand', 'stand three']);
    expect([...page.querySelectorAll<HTMLElement>('span')].find((s) => s.style.fontWeight === 'bold')!.textContent).toBe('stand');
    d.undo();
    expect(lines(d)).toEqual(['one stall, two stall', 'stall three']);
  });

  it('can take words out, and put tabs and line breaks back as what they are', async () => {
    const { d } = doc('a-b-c');
    d.find.replace((await search(d.find.pieces(), finding('-', { put: '' }))).hits);
    expect(lines(d)).toEqual(['abc']);
    d.find.replace((await search(d.find.pieces(), finding('b', { put: '\t' }, true), worker)).hits);
    expect(lines(d)).toEqual(['a\tc']);
    expect(d.find.pieces()[0].text).toBe('a\tc');
  });
});

describe('the other tools', () => {
  it('counts words, characters and paragraphs', () => {
    const { d } = doc('Boats leave.\n\nTwice an hour');
    expect(d.count().map(([, n]) => n)).toEqual([5, 25, 22, 2]);
  });

  it('gives paper a copy that cannot be typed in', () => {
    const { d, page } = doc('Printed words');
    const copy = d.printable();
    expect([copy.className, copy.textContent, copy.querySelector('[contenteditable="true"]')]).toEqual(['dx-page', 'Printed words', null]);
    expect(page.getAttribute('aria-label')).toBe('Text of n.docx');
  });

  it('says why a link or clearing cannot be used with only a caret', () => {
    const { d, page } = doc('caret');
    const span = page.querySelector('p span')!.firstChild!;
    getSelection()!.setBaseAndExtent(span, 1, span, 1);
    expect([d.actions().find((a) => a.id === 'clear')!.off, d.actions().find((a) => a.id === 'bold')!.off]).toEqual(['Select some words first.', undefined]);
    getSelection()!.setBaseAndExtent(span, 0, span, 3);
    expect(d.actions().find((a) => a.id === 'clear')!.off).toBeUndefined();
  });
});

describe('a click beside the words', () => {
  it('puts the caret in the nearest line, and under the last one at the end of the words', () => {
    const { d, page } = doc('First\nSecond'), lines = [...page.querySelectorAll<HTMLElement>('p')];
    lines.forEach((p, i) => { p.getBoundingClientRect = () => ({ left: 100, right: 500, top: 50 + i * 20, bottom: 70 + i * 20, width: 400, height: 20, x: 100, y: 50 + i * 20 }) as DOMRect; });
    const caret = () => { const g = getSelection()!, p = (g.anchorNode as Node).parentElement!.closest('p') ?? g.anchorNode as HTMLElement, r = document.createRange(); r.setStart(p, 0); r.setEnd(g.anchorNode!, g.anchorOffset); return [p.textContent, r.toString().length]; };
    d.near!(20, 60); expect(caret()).toEqual(['First', 0]);
    d.near!(600, 60); expect(caret()).toEqual(['First', 5]);
    d.near!(20, 82); expect(caret()).toEqual(['Second', 0]);
    d.near!(150, 900); expect(caret()).toEqual(['Second', 6]);
    // What is chosen stays chosen, as when it was pulled out into the margin.
    getSelection()!.setBaseAndExtent(lines[0].querySelector('span')!.firstChild!, 0, lines[0].querySelector('span')!.firstChild!, 3);
    d.near!(600, 60); expect(String(getSelection())).toBe('Fir');
  });
});
