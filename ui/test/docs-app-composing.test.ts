// What a person types with an input method, and where the caret is after a menu or a window of its own: a word still
// being composed when the page is left is kept, and nothing typed afterwards goes unread.
import { afterEach, describe, expect, it } from 'vitest';
import { mount, open, save, plainText, Paragraph, Editor } from '../src/docs/text';
import { emptyDocument } from '../src/docs/empty';
import { openModal } from '../src/modal';
import { contextMenu } from '../src/ui';

const made: Editor[] = [];
afterEach(() => { for (const e of made.splice(0)) e.destroy(); document.body.replaceChildren(); });

function page() {
  const model = open(emptyDocument(), 'n.docx'), host = document.body.appendChild(document.createElement('div'));
  let changes = 0;
  const editor = mount(host, model, { onChange: () => { changes++; } });
  made.push(editor);
  const el = host.querySelector<HTMLElement>('.doc-text')!, p = el.querySelector('p')!;
  getSelection()!.setBaseAndExtent(p, 0, p, 0);
  const type = (data: string) => el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true }));
  /** An input method starts a word and the browser writes it into the page. Its end is not heard. */
  const compose = (word: string) => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const sel = getSelection()!, r = sel.getRangeAt(0);
    let node = r.startContainer, offset = r.startOffset;
    if (node.nodeType !== 3) { const text = document.createTextNode(''); node.insertBefore(text, node.childNodes[offset] ?? null); node = text; offset = 0; }
    (node as Text).insertData(offset, word);
    sel.setBaseAndExtent(node, offset + word.length, node, offset + word.length);
  };
  const words = () => open(save(model), 'n.docx').blocks.filter((b): b is Paragraph => b.type === 'paragraph').map(plainText).join('\n');
  return { editor, el, type, compose, words, changes: () => changes };
}

describe('a word still being composed', () => {
  it('is kept when the page is left before the input method ends, and typing goes on being read', () => {
    const d = page();
    d.type('one '); d.compose('two');
    const before = d.changes();
    d.el.dispatchEvent(new FocusEvent('blur'));
    expect(d.words()).toBe('one two');
    expect(d.changes()).toBeGreaterThan(before);
    d.type(' three');
    expect(d.words()).toBe('one two three');
  });

  it('is kept when no end and no blur is ever heard and typing starts again', () => {
    const d = page();
    d.compose('two');
    d.type(' three');
    expect(d.words()).toBe('two three');
  });

  it('is taken in when asked, as before a tab is closed or the files are locked', () => {
    const d = page();
    d.compose('two');
    d.editor.settle();
    expect(d.words()).toBe('two');
    d.editor.undo();
    expect(d.words()).toBe('');
  });

  it('is not written twice when its end is heard after all', () => {
    const d = page();
    d.compose('two');
    d.el.dispatchEvent(new FocusEvent('blur'));
    d.el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'two' }));
    expect(d.words()).toBe('two');
  });
});

describe('the caret after a menu or a window of its own', () => {
  /** A page written in, which loses its place when it is given the focus again, as a browser does. */
  function written() {
    const el = document.body.appendChild(document.createElement('div'));
    el.setAttribute('contenteditable', 'true'); el.tabIndex = 0; el.textContent = 'some words';
    const focus = el.focus.bind(el), text = el.firstChild!;
    el.focus();
    getSelection()!.setBaseAndExtent(text, 2, text, 4);
    el.focus = (o) => { focus(o); getSelection()!.setBaseAndExtent(text, 0, text, 0); };
    const away = () => getSelection()!.removeAllRanges();
    const at = () => { const s = getSelection()!; return [s.anchorNode === text, s.anchorOffset, s.focusOffset]; };
    return { away, at };
  }

  it.each(['choosing an entry', 'Escape'])('is where it was after %s', (how) => {
    const p = written();
    let seen: unknown;
    contextMenu(0, 0, [{ label: 'One', run: () => { seen = p.at(); } }]);
    p.away();
    const menu = document.querySelector<HTMLElement>('.context-menu')!;
    if (how === 'Escape') { menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); seen = p.at(); }
    else menu.querySelector<HTMLElement>('[role="menuitem"]')!.click();
    expect(seen).toEqual([true, 2, 4]);
  });

  it('is where it was after a sheet closes', () => {
    const p = written();
    const sheet = openModal(() => null as never, { label: 'Tools' });
    p.away();
    sheet.close();
    expect(p.at()).toEqual([true, 2, 4]);
  });
});
