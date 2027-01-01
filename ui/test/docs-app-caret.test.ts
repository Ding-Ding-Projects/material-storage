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
  it.each(['a click', 'typing', 'an arrow key'])('leaves the caret where the person went in the page afterwards with %s', async (how) => {
    const { v, d, page, find } = view('title', 'a stall', 'far away');
    caret(page, 'title', 2); v.openFind(); await find('stall');
    page.focus(); if (how !== 'a click') caret(page, 'far away', 3); else { caret(page, 'title', 2); page.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    if (how === 'typing') type(page, '1');
    v.closeFind(); type(page, 'X');
    expect(words(d)).toEqual(how === 'a click' ? ['tiXtle', 'a stall', 'far away'] : ['title', 'a stall', how === 'typing' ? 'far1X away' : 'farX away']);
  });
  it('goes behind the match again when the person was brought to one since', async () => {
    const { v, d, page, find } = view('title', 'a stall', 'far away');
    v.openFind(); await find('stall'); page.focus(); caret(page, 'far away', 3); page.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    v.el.querySelector<HTMLElement>('[data-find="next"]')!.click(); v.closeFind(); type(page, 'X');
    expect(words(d)).toEqual(['title', 'a stallX', 'far away']);
  });
  it('called up again does not take the page back to the match while the person writes elsewhere', async () => {
    const { v, page, find } = view('title', 'a stall', 'far away');
    let shown = 0; for (const p of page.querySelectorAll('p')) p.scrollIntoView = () => { shown++; };
    v.openFind(); await find('stall'); const first = shown; expect(first).toBeGreaterThan(0);
    page.focus(); caret(page, 'far away', 3); v.openFind(); page.focus(); type(page, 'X'); v.draw(); await new Promise((ok) => setTimeout(ok, 30));
    expect(shown).toBe(first);
  });
  describe('over the page', () => {
    const rect = (top: number, bottom: number, left = 0, right = 400) => ({ top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => '' }) as DOMRect;
    /** The page as a browser would lay it out: the words move with what is scrolled and with the room above them. */
    function laidOut(top: number, left = 200) {
      const t = view('title', 'a stall'), scroll = t.v.el.querySelector<HTMLElement>('.dx-scroll')!;
      const room = () => parseFloat(scroll.style.getPropertyValue('--dx-room')) || 0;
      const hit = () => { const y = 100 + top + room() - scroll.scrollTop; return rect(y, y + 20, left, left + 60); };
      scroll.getBoundingClientRect = () => rect(100, 500);
      (Range.prototype as any).getBoundingClientRect = hit;
      t.v.openFind(); t.v.el.querySelector<HTMLElement>('.dx-find')!.getBoundingClientRect = () => rect(112, 280, 150, 390);
      return { ...t, scroll, room, hit };
    }
    afterEach(() => { delete (Range.prototype as any).getBoundingClientRect; });
    it('makes room above its very start for a match behind the box, once, and gives it back', async () => {
      const { v, find, scroll, room, hit } = laidOut(60);
      await find('stall'); expect(hit().top).toBeGreaterThanOrEqual(280); expect(hit().bottom).toBeLessThanOrEqual(500);
      const once = room(); await find('a stall'); expect(room()).toBe(once);
      v.closeFind(); expect([room(), scroll.scrollTop]).toEqual([0, 0]);
    });
    it('scrolls back instead where there is something to scroll', async () => {
      const { find, scroll, room, hit } = laidOut(660); scroll.scrollTop = 600;
      await find('stall'); expect([hit().top >= 280, room(), scroll.scrollTop < 600]).toEqual([true, 0, true]);
    });
    it('shows the beginning of a match that is taller than what is left under the box', async () => {
      const { find, scroll, hit } = laidOut(60); scroll.getBoundingClientRect = () => rect(100, 318);
      await find('stall'); expect([hit().top >= 280, hit().top < 318]).toEqual([true, true]);
    });
    it('leaves a strip of the page under the box, and in a low window the tools make way for it until Find is closed', () => {
      const css = readFileSync(join(__dirname, '../src/styles/docs.css'), 'utf8'), { v } = view('title'), root = () => v.el.querySelector('.dx')!.classList.contains('finding');
      expect(css).toMatch(/\n\.dx-find \{[^}]*max-height: calc\(100% - 84px\)/);
      expect(css).toMatch(/@media \(max-width: 1100px\) and \(max-height: 760px\) \{ \.dx\.finding:not\(\.phone\) :is\(\.dx-tool, \.dx-foot\) \{ display: none; \} \}/);
      expect(root()).toBe(false); v.openFind(); expect(root()).toBe(true); v.closeFind(); expect(root()).toBe(false);
    });
    it('leaves the page alone for a match beside the box', async () => {
      const { find, room, scroll } = laidOut(60, 20); await find('stall'); expect([room(), scroll.scrollTop]).toEqual([0, 0]);
    });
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
  it('make the room asked for above the page as a part of it, whatever the padding of the window is', () => {
    expect(source('styles/docs.css')).toMatch(/\.dx-scroll::before \{[^}]*display: block;[^}]*height: var\(--dx-room, 0px\)/);
  });
  it('keep the header at one height, whatever it says about saving', () => {
    // The room is that of the longest words, on the same spot as the words themselves.
    expect(source('styles/docs-both.css')).toMatch(/\.dx-says > span, \.dx-says::after \{ grid-area: 1 \/ 1; \} \.dx-says::after \{ content: attr\(data-room\); visibility: hidden; \}/);
    const t = doc('title'), v = new View({ phase: 'ready', name: 'n.docx', parent: 'root', edits: 0, doc: t.d, sheet: t.sheet, readOnly: false } as unknown as Session); document.body.append(v.el); v.draw();
    const says = v.el.querySelector('.dx-says')!, room = says.getAttribute('data-room')!;
    expect(says.children).toHaveLength(1);
    const s = v.session as any, said = new Set<string>();
    for (const o of [{}, { edits: 9 }, { edits: 9, kept: 9 }, { edits: 9, saving: true }, { edits: 9, saveError: 'x' }] as Record<string, unknown>[]) { Object.assign(s, { edits: 0, saved: 0, kept: 0, saving: false, saveError: '', exposed: o.kept === undefined, dirty: !!o.edits }, o); v.draw(); said.add(says.textContent!); expect(says.getAttribute('data-room')).toBe(room); expect(room.length).toBeGreaterThanOrEqual(says.textContent!.length); }
    expect(said.size).toBe(5);
  });
  it('keep the head, the tools and Find where they are in the plain look too, and move only the page', () => {
    const css = readFileSync(join(__dirname, '../public/plain.css'), 'utf8'), rule = (of: string) => css.split('\n').flatMap((l) => l.split('}')).filter((r) => r.split('{')[0].split(',').some((x) => x.trim() === of)).join(' ');
    expect(rule('.dx')).toMatch(/flex-direction: column; height: 100%; min-height: 0/);
    expect(rule('.dx > *')).toMatch(/flex: none/);
    expect(rule('.dx > .dx-main')).toMatch(/flex: 1; min-height: 0/);
    expect(rule('.dx-desk')).toMatch(/min-height: 0; display: flex; flex-direction: column/);
    expect(rule('.dx-scroll')).toMatch(/flex: 1; min-height: 0; overflow: auto/);
    expect(css).toMatch(/\.dock-page > div:has\(> \.dx-host\) \{[^}]*height: 100%/);
  });
  it('keep every tool in sight in a window of middling width', () => {
    const rule = /@media \(max-width: 1100px\) \{ \.dx-tool \{([^\n]*)/.exec(source('styles/docs.css'))![1];
    expect(rule).not.toMatch(/nowrap|overflow/);
  });
});
