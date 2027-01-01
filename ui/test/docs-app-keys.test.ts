// The keys and tools of the text editor that a person expects to work: Enter out of a list, Tab in a table, a look
// chosen at the caret, a web address, and a picture that would make the file impossible to open again.
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { textEngine } from '../src/docs/text-engine';
import { open as openDoc, Paragraph, Table, plainText, Block } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';
import type { Asks, Editing } from '../src/docs/engine';

let typed: string | null = null, refusal = '';
const said: string[] = [];
// A window of its own takes the focus, and the caret comes back at the start of the page.
const moved = () => { const p = document.querySelector('.doc-text p')!; getSelection()!.setBaseAndExtent(p, 0, p, 0); };
const ask: Asks = { text: async (_t, _f, good) => { moved(); if (typed === null) return null; const r = good!(typed); if ('wrong' in r) { refusal = r.wrong; return null; } return r.value; }, picture: async () => null, say: (m) => { said.push(m); } };
let made: Editing[] = [];
afterEach(() => { for (const d of made) d.destroy(); made = []; document.body.replaceChildren(); typed = null; refusal = ''; said.length = 0; });

function doc(bytes = emptyDocument(), name = 'n.docx') {
  const host = document.createElement('div'); document.body.append(host);
  const d = textEngine.open(bytes, name, host, { readOnly: false, onChange: () => {}, ask });
  made.push(d);
  const page = host.querySelector<HTMLElement>('.doc-text')!;
  const p = page.querySelector('p')!;
  getSelection()!.setBaseAndExtent(p, 0, p, 0);
  return { d, page };
}
const input = (page: HTMLElement, inputType: string, data?: string) => page.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
const key = (page: HTMLElement, k: string, more: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }); page.dispatchEvent(e); return e.defaultPrevented; };
const blocks = (d: Editing, name = 'n.docx') => openDoc(new Uint8Array(d.bytes()), name).blocks;
const paragraphs = (b: Block[]) => b.filter((x): x is Paragraph => x.type === 'paragraph');
const act = (d: Editing, id: string) => d.actions().find((a) => a.id === id)!;
const select = (page: HTMLElement, from: number, to: number) => { const t = page.querySelector('p span')!.firstChild!; getSelection()!.setBaseAndExtent(t, from, t, to); };

describe('Enter in a list', () => {
  it('on an empty item ends the list', () => {
    const { d, page } = doc();
    act(d, 'bullets').run();
    input(page, 'insertText', 'one'); input(page, 'insertParagraph'); input(page, 'insertParagraph'); input(page, 'insertText', 'after');
    expect(paragraphs(blocks(d)).map((p) => [plainText(p), !!p.list])).toEqual([['one', true], ['after', false]]);
  });
  it('on an empty item further in goes out one level first', () => {
    const { d, page } = doc();
    act(d, 'bullets').run(); input(page, 'insertText', 'one'); input(page, 'insertParagraph'); act(d, 'indent').run(); input(page, 'insertParagraph'); input(page, 'insertText', 'out');
    expect(paragraphs(blocks(d)).map((p) => [plainText(p), p.list?.level])).toEqual([['one', 0], ['out', 0]]);
  });
});

describe('Tab', () => {
  it('goes through the cells of a table, adds a row after the last, and back with Shift', () => {
    const { d, page } = doc();
    act(d, 'table').run('2x2');
    const words = ['a', 'b', 'c', 'd', 'e'];
    for (const w of words) { input(page, 'insertText', w); if (w !== 'e') expect(key(page, 'Tab')).toBe(true); }
    expect(key(page, 'Tab', { shiftKey: true })).toBe(true); input(page, 'insertText', '!');
    const t = blocks(d).find((b): b is Table => b.type === 'table')!;
    expect(t.rows.map((r) => r.cells.map((c) => paragraphs(c.blocks).map(plainText).join()))).toEqual([['a', 'b'], ['c', 'd!'], ['e', '']]);
  });
  it('writes a tab in ordinary words, and after Esc leaves the page instead', () => {
    const { d, page } = doc();
    input(page, 'insertText', 'a');
    expect(key(page, 'Tab')).toBe(true); input(page, 'insertText', 'b');
    expect(plainText(paragraphs(blocks(d))[0])).toBe('a\tb');
    key(page, 'Escape'); expect(key(page, 'Tab')).toBe(false);
    expect(key(page, 'Tab', { shiftKey: true })).toBe(false);
  });
  it('at the start of a list item moves it in and out', () => {
    const { d, page } = doc();
    act(d, 'bullets').run();
    key(page, 'Tab'); expect(paragraphs(blocks(d))[0].list?.level).toBe(1);
    key(page, 'Tab', { shiftKey: true }); expect(paragraphs(blocks(d))[0].list?.level).toBe(0);
  });
});

describe('a look chosen with only a caret', () => {
  it('is given to what is typed next, and shows on the button', () => {
    const { d, page } = doc();
    input(page, 'insertText', 'plain ');
    input(page, 'formatBold');
    expect(act(d, 'bold').on).toBe(true);
    input(page, 'insertText', 'b'); input(page, 'insertText', 'old');
    input(page, 'formatBold'); input(page, 'insertText', ' not');
    expect(paragraphs(blocks(d))[0].inlines.map((i) => i.type === 'text' && [i.text, !!i.bold])).toEqual([['plain ', false], ['bold', true], [' not', false]]);
  });
  it('comes along to the next line', () => {
    const { d, page } = doc();
    input(page, 'insertText', 'a'); act(d, 'italic').run(); input(page, 'insertParagraph'); input(page, 'insertText', 'b');
    expect(paragraphs(blocks(d))[1].inlines.map((i) => i.type === 'text' && [i.text, !!i.italic])).toEqual([['b', true]]);
  });
  it('is forgotten once the caret goes elsewhere', () => {
    const { d, page } = doc();
    input(page, 'insertText', 'abc'); input(page, 'formatBold');
    select(page, 1, 1); document.dispatchEvent(new Event('selectionchange'));
    select(page, 3, 3); document.dispatchEvent(new Event('selectionchange'));
    expect(act(d, 'bold').on).toBe(false);
  });
});

describe('a web address', () => {
  const linked = (d: Editing) => paragraphs(blocks(d))[0].inlines.map((i) => i.type === 'text' && [i.text, i.link ?? '']);
  const ran = async (d: Editing) => { act(d, 'link').run(); await Promise.resolve(); await Promise.resolve(); };
  it('takes an ordinary address, with or without its beginning, and an e-mail address', async () => {
    for (const [from, to] of [['https://example.com/a?b=1', 'https://example.com/a?b=1'], ['example.com/page', 'https://example.com/page'], [' someone@example.com ', 'mailto:someone@example.com']]) {
      const { d, page } = doc();
      input(page, 'insertText', 'here'); select(page, 0, 4); typed = from; await ran(d);
      expect(linked(d)).toEqual([['here', to]]);
    }
  });
  it('leaves the words selected when the window is cancelled', async () => {
    const { d, page } = doc();
    input(page, 'insertText', 'see here'); select(page, 4, 8); typed = null; await ran(d);
    expect(getSelection()!.toString()).toBe('here');
  });
  it('refuses what is no address and says so', async () => {
    const { d, page } = doc();
    input(page, 'insertText', 'here'); select(page, 0, 4);
    for (const bad of ['https://', 'javascript:alert(1)', 'two words', '']) { typed = bad; refusal = ''; await ran(d); expect(refusal).not.toBe(''); }
    expect(linked(d)).toEqual([['here', '']]);
  });
  it('asks for words first with only a caret, and changes or takes off the whole link the caret is in', async () => {
    const { d, page } = doc();
    input(page, 'insertText', 'see here now');
    expect(act(d, 'link').off).toBe('Select some words first.');
    select(page, 4, 8); typed = 'one.example'; await ran(d);
    const inLink = () => { const t = [...page.querySelectorAll<HTMLElement>('.doc-link')][0].firstChild!; getSelection()!.setBaseAndExtent(t, 2, t, 2); };
    inLink(); expect(act(d, 'link').off).toBeUndefined(); typed = 'two.example'; await ran(d);
    expect(linked(d)).toEqual([['see ', ''], ['here', 'https://two.example'], [' now', '']]);
    inLink(); act(d, 'unlink').run();
    expect([plainText(paragraphs(blocks(d))[0]), linked(d).filter((x) => x && x[1])]).toEqual(['see here now', []]);
  });
});

describe('a picture that is too much for the file', () => {
  // A header a picture reader accepts, and as many bytes as asked for behind it.
  const png = (bytes: number) => { const b = new Uint8Array(bytes); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x0f, 0xa0, 0, 0, 0x0b, 0xb8]); return b; };
  it('is refused, and the file still opens', async () => {
    const d = (() => { const host = document.createElement('div'); document.body.append(host); const x = textEngine.open(new TextEncoder().encode('{\\rtf1\\ansi Holiday notes\\par}'), 'n.rtf', host, { readOnly: false, onChange: () => {}, ask: { ...ask, picture: async () => png(8_000_000) } }); made.push(x); const p = host.querySelector('p')!; getSelection()!.setBaseAndExtent(p, 0, p, 0); return x; })();
    for (let i = 0; i < 2; i++) { act(d, 'picture').run(); await new Promise((r) => setTimeout(r, 0)); }
    expect(said).toHaveLength(1);
    const again = openDoc(new Uint8Array(d.bytes()), 'n.rtf');
    expect(paragraphs(again.blocks).flatMap((p) => p.inlines).filter((i) => i.type === 'image')).toHaveLength(1);
    expect(d.history().redo).toBe(false);
  }, 60_000);
});

describe('counting while typing', () => {
  it('counts only the paragraphs that changed', () => {
    const { d, page } = doc();
    for (let i = 0; i < 20; i++) { input(page, 'insertText', `words of line ${i}`); input(page, 'insertParagraph'); }
    const real = Intl.Segmenter.prototype.segment; let calls = 0;
    d.facts();
    Intl.Segmenter.prototype.segment = function (s: string) { calls++; return real.call(this, s); };
    try { input(page, 'insertText', 'new'); calls = 0; expect(d.facts()[0]).toBe('81 words'); expect(calls).toBe(1); }
    finally { Intl.Segmenter.prototype.segment = real; }
  });
});

describe('much text put in at once', () => {
  it('is refused by replace all as well, when the file could not be opened again', () => {
    const { d, page } = doc(new TextEncoder().encode('{\\rtf1\\ansi a a a a\\par}'), 'n.rtf');
    const piece = d.find.pieces()[0];
    d.find.replace([0, 2, 4, 6].map((from) => ({ id: piece.id, from, to: from + 1, text: 'x'.repeat(8_000_000) })));
    expect(said).toHaveLength(1);
    expect(plainText(paragraphs(blocks(d, 'n.rtf'))[0])).toBe('a a a a');
    expect(page.textContent).toContain('a a a a');
  }, 60_000);
});

describe('the frame around the editor', () => {
  const source = (path: string) => readFileSync(join(__dirname, '..', 'src', path), 'utf8');
  it('never cuts the words that say whether the work is safe, on a phone', () => {
    const rules = source('styles/docs.css').split('\n').filter((l) => l.includes('.dx.phone .dx-save'));
    expect(rules.join()).not.toMatch(/ellipsis|nowrap|max-width/);
  });
  it('gives the words of a banner a whole line on a phone', () => {
    expect(source('styles/docs.css')).toMatch(/\.dx\.phone \.dx-ban > div:first-of-type \{[^}]*flex-basis: calc\(100% - 44px\)/);
  });
  it('is fetched only when a document is opened', () => {
    for (const file of ['shell.ts', 'commands.ts', 'files/start.ts', 'docs/way-in.ts']) expect(source(file)).not.toMatch(/^import (?!type)[^;]*from '[./]*(docs\/)?(frame|session)';/m);
  });
});
