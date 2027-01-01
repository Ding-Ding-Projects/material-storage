// Where the next words go after a tool, a menu, Find or a table change, and that no tool loses a word still being composed.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { textEngine } from '../src/docs/text-engine';
import { open as openDoc, plainText, Paragraph, Block, Table } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';
import { View } from '../src/docs/frame';
import { contextMenu } from '../src/ui';
import type { Session } from '../src/docs/session';
import type { Editing } from '../src/docs/engine';

let made: Editing[] = [];
afterEach(() => { for (const d of made) d.destroy(); made = []; document.querySelector('.context-menu')?.remove(); document.body.replaceChildren(); });

const ask = { text: async () => null, picture: async () => null, say: () => {} };
function doc(...lines: string[]) {
  const sheet = document.body.appendChild(document.createElement('div'));
  let changes = 0;
  const d = textEngine.open(emptyDocument(), 'n.docx', sheet, { readOnly: false, onChange: () => { changes++; }, ask });
  made.push(d);
  const page = sheet.querySelector<HTMLElement>('.doc-text')!;
  // A browser puts the caret at the start of a page that is given the focus by anything but a press on it.
  const focus = page.focus.bind(page), start = () => { const p = page.querySelector('p')!; getSelection()!.setBaseAndExtent(p, 0, p, 0); };
  page.focus = (o) => {
    if (document.activeElement === page) return;
    const early = (e: Event) => e.stopImmediatePropagation();
    document.addEventListener('focus', early, true); focus(o); document.removeEventListener('focus', early, true);
    start(); page.dispatchEvent(new FocusEvent('focus'));
  };
  page.focus();
  lines.forEach((l, i) => { if (i) input(page, 'insertParagraph'); input(page, 'insertText', l); });
  return { d, page, sheet, changes: () => changes };
}
const input = (page: HTMLElement, inputType: string, data?: string) => page.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
/** Typing reaches the page only when it has the focus. */
const type = (page: HTMLElement, data: string) => { if (document.activeElement === page) input(page, 'insertText', data); };
const all = (bs: Block[]): Paragraph[] => bs.flatMap((b) => (b.type === 'paragraph' ? [b] : b.type === 'table' ? b.rows.flatMap((r) => r.cells.flatMap((c) => all(c.blocks))) : []));
const words = (d: Editing) => all(openDoc(new Uint8Array(d.bytes()), 'n.docx').blocks).map(plainText);
const act = (d: Editing, id: string) => d.actions().find((a) => a.id === id)!;
function caret(page: HTMLElement, line: string, from: number, to = from) {
  const box = [...page.querySelectorAll<HTMLElement>('p')].find((p) => p.textContent === line)!, text = box.querySelector('span')!.firstChild!;
  getSelection()!.setBaseAndExtent(text, from, text, to);
}
/** An input method writes into the page; the page is told as a browser tells it. */
function compose(page: HTMLElement, word: string) {
  page.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  const s = getSelection()!, node = s.anchorNode as Text, at = s.anchorOffset;
  node.insertData(at, word); s.setBaseAndExtent(node, at + word.length, node, at + word.length);
  page.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: word, isComposing: true, bubbles: true }));
}
const button = () => document.body.appendChild(document.createElement('button'));
const pick = (label: string) => [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitem"]')].find((b) => b.textContent!.includes(label))!.click();

describe('a word still being composed', () => {
  it.each(['bullets', 'numbers', 'align-center', 'break', 'table', 'undo'])('is not lost to the tool %s', (id) => {
    const { d, page } = doc('one line');
    caret(page, 'one line', 8); compose(page, ' more');
    if (id === 'undo') { d.undo(); expect(words(d)).toEqual(['one line']); d.redo(); }
    else act(d, id).run({ table: '2x2', break: 'page' }[id]);
    expect(words(d).join('')).toBe('one line more');
  });

  it('counts as a change and is in what is saved while it is composed, and the page is left alone', () => {
    const { d, page, changes } = doc('one line');
    caret(page, 'one line', 8);
    const before = changes(), node = getSelection()!.anchorNode;
    compose(page, '南');
    expect(changes()).toBe(before + 1);
    expect(words(d)).toEqual(['one line南']);
    expect([getSelection()!.anchorNode === node, node!.isConnected]).toEqual([true, true]);
    page.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '南' }));
    type(page, '瓜');
    expect(words(d)).toEqual(['one line南瓜']);
    d.undo(); d.undo();
    expect(words(d)).toEqual(['one line']);
  });

  it.each(['a choice', 'Escape'])('is where the caret comes back to after a menu that took the focus, with %s', (how) => {
    const { page, d } = doc('title', 'Filler line');
    caret(page, 'Filler line', 6); compose(page, '白菜');
    contextMenu(0, 0, [{ label: 'Arial', run: () => act(d, 'font').run('Arial') }]);
    document.querySelector<HTMLElement>('.context-menu input')?.focus();
    // The browser ends the word when the page has lost the focus already, and writes the line anew.
    const text = [...page.querySelectorAll('span')].find((s) => s.textContent!.includes('白菜'))!.firstChild!;
    (text as Text).replaceWith(text.cloneNode());
    if (how === 'Escape') document.querySelector('.context-menu')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    else pick('Arial');
    type(page, 'Bb');
    expect(words(d)).toEqual(['title', 'Filler白菜Bb line']);
  });
});

describe('the keyboard in the toolbar', () => {
  it('gives the focus back to the page with a look chosen at the caret', () => {
    const { d, page } = doc('title', 'Filler line');
    caret(page, 'Filler line', 6);
    button().focus();
    act(d, 'font').run('Arial');
    expect(document.activeElement).toBe(page);
    type(page, 'QQ');
    expect(words(d)).toEqual(['title', 'FillerQQ line']);
    expect(all(openDoc(new Uint8Array(d.bytes()), 'n.docx').blocks)[1].inlines.find((i) => i.type === 'text' && i.text === 'QQ')).toMatchObject({ font: 'Arial' });
  });
  it('and coming back to the page with Tab keep the caret and the words selected', () => {
    const { d, page } = doc('title', 'Filler line');
    caret(page, 'Filler line', 0, 6);
    button().focus(); getSelection()!.removeAllRanges();
    page.focus();
    type(page, 'New');
    expect(words(d)).toEqual(['title', 'New line']);
  });
  it('does not move the caret away from where a person presses', () => {
    const { d, page } = doc('title', 'Filler line');
    caret(page, 'Filler line', 6);
    button().focus();
    page.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    page.focus(); // the press puts the caret at the start of the page here
    type(page, 'A ');
    expect(words(d)).toEqual(['A title', 'Filler line']);
  });
});

describe('a row or a column taken out', () => {
  const table = () => {
    const t = doc('title');
    act(t.d, 'table').run('3x2');
    for (const w of ['a', 'b', 'c', 'd', 'e', 'f']) { input(t.page, 'insertText', w); if (w !== 'f') t.page.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); }
    return t;
  };
  const cells = (d: Editing) => openDoc(new Uint8Array(d.bytes()), 'n.docx').blocks.filter((b): b is Table => b.type === 'table').map((t) => t.rows.map((r) => r.cells.map((c) => all(c.blocks).map(plainText).join()).join()).join(' / '));
  const tool = (d: Editing, label: string) => { for (const a of d.actions()) { if (a.label === label) return a.run(); const c = a.choices?.find(([, l]) => l === label); if (c) return a.run(c[0]); } throw new Error(label); };
  it.each([['Take the row out', 'd', 'a,b / e,Xf'], ['Take the row out', 'f', 'a,b / c,Xd'], ['Take the column out', 'c', 'b / Xd / f'], ['Take the column out', 'd', 'a / Xc / e']])('%s: writing goes on in the cell that stands there now', (label, at, now) => {
    const { d, page } = table();
    caret(page, at, 1); tool(d, label); type(page, 'X');
    expect([words(d)[0], cells(d)]).toEqual(['title', [now]]);
  });
});

describe('Find', () => {
  function view(...lines: string[]) {
    const t = doc(...lines), v = new View({ phase: 'ready', name: 'n.docx', parent: 'root', edits: 0, doc: t.d, sheet: t.sheet, readOnly: false } as unknown as Session);
    document.body.append(v.el); v.draw();
    const find = async (text: string) => { const i = v.el.querySelector<HTMLInputElement>('.dx-find input')!; i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 30)); };
    return { ...t, v, find };
  }
  it('goes back to where the person was when nothing was found', async () => {
    const { v, d, page, find } = view('title', 'Filler line');
    caret(page, 'Filler line', 6); v.openFind(); await find('nowhere'); v.closeFind();
    type(page, 'X');
    expect(words(d)).toEqual(['title', 'FillerX line']);
  });
  it('goes on behind the match it was brought to', async () => {
    const { v, d, page, find } = view('title', 'a stall', 'b stall');
    caret(page, 'a stall', 1); v.openFind(); await find('stall');
    v.el.querySelector<HTMLElement>('[data-find="next"]')!.click(); v.closeFind();
    type(page, 'X');
    expect(words(d)).toEqual(['title', 'a stall', 'b stallX']);
  });
  it('leaves the caret at the same words after replacing all', async () => {
    const { d, page } = view('a cat', 'cat and cat end');
    caret(page, 'cat and cat end', 12);
    const [one, two] = d.find.pieces();
    d.find.replace([{ id: one.id, from: 2, to: 5, text: 'lion' }, { id: two.id, from: 0, to: 3, text: 'lion' }, { id: two.id, from: 8, to: 11, text: 'lion' }]);
    page.focus(); type(page, 'X');
    expect(words(d)).toEqual(['a lion', 'lion and lion Xend']);
  });
  it('and every button of the frame leave the focus where it is when pressed with the mouse', () => {
    const { v } = view('title');
    v.openFind();
    for (const b of v.el.querySelectorAll('button')) { const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); b.dispatchEvent(e); expect(e.defaultPrevented, b.outerHTML.slice(0, 120)).toBe(true); }
  });
  it('has the words looked for alone in their row on a phone', () => {
    const was = globalThis.matchMedia;
    globalThis.matchMedia = ((q: string) => ({ matches: /max-width/.test(q), addEventListener: () => {} })) as unknown as typeof matchMedia;
    try {
      const { v } = view('title');
      v.openFind();
      expect(v.el.querySelector('.dx-in .dx-count, .dx-in .dx-rx')).toBeNull();
      expect(v.el.querySelectorAll('.dx-findrow > .dx-count, .dx-findrow > .dx-rx')).toHaveLength(2);
    } finally { globalThis.matchMedia = was; }
  });
});

describe('the style sheets', () => {
  const source = (path: string) => readFileSync(join(__dirname, '..', 'src', path), 'utf8');
  it('mark what was found, and print only the pages, in the plain look as well', () => {
    const main = source('main.ts');
    expect(main).toMatch(/dock\.textContent = [^;]*docsBothCss/);
    expect(main.slice(main.indexOf('modern.textContent'))).not.toContain('docsBothCss');
    expect(source('styles/docs-both.css')).toMatch(/::highlight\(dx-find\)[^]*::highlight\(dx-find-now\)[^]*@media print/);
    for (const f of readdirSync(join(__dirname, '../src/styles'))) if (f !== 'docs-both.css') expect(source(`styles/${f}`), f).not.toContain('::highlight(');
  });
  it('keep every tool in sight in a window of middling width', () => {
    const rule = /@media \(max-width: 1100px\) \{ \.dx-tool \{([^\n]*)/.exec(source('styles/docs.css'))![1];
    expect(rule).not.toMatch(/nowrap|overflow/);
  });
});
