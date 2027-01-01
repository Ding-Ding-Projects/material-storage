// Words come in by typing, an input method, paste, drop and the spelling tool. At every kind of edge each way gives the
// same letters with the same look and link.
import { describe, it, expect, afterEach } from 'vitest';
import { writeZip } from '../src/tools/convert/archive';
import { open, save, mount, DocModel, Paragraph } from '../src/docs/text';

const enc = (s: string) => new TextEncoder().encode(s);
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const run = (t: string, rPr = '') => `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const LINK = (t: string) => `<w:hyperlink w:anchor="a">${run(t)}</w:hyperlink>`;
const NOTE = '<w:r><w:footnoteReference w:id="1"/></w:r>';
const file = (body: string) => writeZip({
  '[Content_Types].xml': enc('<Types/>'),
  'word/document.xml': enc(`<w:document xmlns:w="${W}"><w:body><w:p>${body}</w:p></w:body></w:document>`),
});

/** Each letter with what it carries: L link, B bold, U underlined, F a set font, ^ raised, _ lowered. Not letters: #. */
const shown = (m: DocModel) => m.blocks.filter((b): b is Paragraph => b.type === 'paragraph').map((p) => p.inlines.map((i) => {
  if (i.type !== 'text') return '#';
  const marks = `${i.link ? 'L' : ''}${i.bold ? 'B' : ''}${i.underline ? 'U' : ''}${i.font ? 'F' : ''}${i.script === 'super' ? '^' : i.script === 'sub' ? '_' : ''}`;
  return Array.from(i.text, (c) => c + (marks && `{${marks}}`)).join('');
}).join('')).join('|');

const page = () => document.querySelector<HTMLElement>('.doc-text')!;
/** The page's node and offset for a count of letters into the first paragraph, on the side of the letters before it. */
function spot(at: number): [Node, number] {
  const box = page().querySelector('p')!;
  let left = at;
  for (const child of Array.from(box.childNodes) as HTMLElement[]) {
    if (child.dataset.i === undefined) continue;
    const text = child.dataset.atom === undefined ? child.firstChild! : null, size = text ? text.textContent!.length : 1;
    if (left <= size && text) return [text, left];
    if (!text && left === 0) return [box, Array.prototype.indexOf.call(box.childNodes, child)];
    left -= size;
  }
  return [box, box.childNodes.length];
}
const select = (from: number, to: number) => getSelection()!.setBaseAndExtent(...spot(from), ...spot(to));
const before = (inputType: string, data: string, target?: [number, number]) => {
  const e = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true });
  if (target) Object.defineProperty(e, 'getTargetRanges', { value: () => { const [a, b] = spot(target[0]), [c, d] = spot(target[1]); return [{ startContainer: a, startOffset: b, endContainer: c, endOffset: d }]; } });
  page().dispatchEvent(e);
};
const carried = (type: string, key: string, text: string) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, key, { value: { getData: () => text, setData: () => {} } });
  page().dispatchEvent(e);
};

const WAYS: Record<string, (text: string, from: number, to: number) => void> = {
  typing: (t) => before('insertText', t),
  'input method': (t) => {
    page().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    // The browser writes into the text node the caret is in, or a new one, and leaves the caret after the words.
    const sel = getSelection()!, r = sel.getRangeAt(0);
    let node = r.startContainer, offset = r.startOffset;
    if (node.nodeType !== 3) { const made = document.createTextNode(''); node.insertBefore(made, node.childNodes[offset] ?? null); node = made; offset = 0; }
    (node as Text).insertData(offset, t);
    sel.setBaseAndExtent(node, offset + t.length, node, offset + t.length);
    page().dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: t }));
  },
  paste: (t) => carried('paste', 'clipboardData', t),
  drop: (t) => carried('drop', 'dataTransfer', t),
  'spelling tool': (t, from, to) => before('insertReplacementText', t, [from, to]),
  'a change the browser made by itself': (t) => {
    const sel = getSelection()!, r = sel.getRangeAt(0);
    let node = r.startContainer, offset = r.startOffset;
    const end = r.endOffset;
    if (node.nodeType !== 3) { const made = document.createTextNode(''); node.insertBefore(made, node.childNodes[offset] ?? null); node = made; offset = 0; }
    if (!r.collapsed) (node as Text).deleteData(offset, end - offset);
    (node as Text).insertData(offset, t);
    sel.setBaseAndExtent(node, offset + t.length, node, offset + t.length);
    (node.parentElement ?? page()).dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  },
};

const FONT = '<w:rFonts w:ascii="Kai"/>', THING = (x: string) => `<w:r><w:rPr>${FONT}</w:rPr>${x}</w:r>`;
const STYLED = '<w:hyperlink w:anchor="a">' + run('ab', '<w:rStyle w:val="Hyperlink"/><w:u w:val="single"/>') + '</w:hyperlink>';
const BOLD = '<w:b/>', UP = '<w:vertAlign w:val="superscript"/>', DOWN = '<w:vertAlign w:val="subscript"/>';
/** What the paragraph holds, the place (or stretch) the word X comes in at, and what it must then read. */
const EDGES: [string, string, number | [number, number], string][] = [
  ['past the end of a link', LINK('ab') + run('cd'), 2, 'a{L}b{L}Xcd'],
  ['past a link that ends the paragraph', run('c') + LINK('ab'), 3, 'ca{L}b{L}X'],
  ['before a link', run('cd') + LINK('ab'), 2, 'cdXa{L}b{L}'],
  ['before a link that starts the paragraph', LINK('ab') + run('cd'), 0, 'Xa{L}b{L}cd'],
  ['inside a link', LINK('ab'), 1, 'a{L}X{L}b{L}'],
  ['past raised letters', run('a') + run('2', UP) + run('b'), 2, 'a2{^}Xb'],
  ['past raised letters that end the paragraph', run('a') + run('2', UP), 2, 'a2{^}X'],
  ['past lowered letters', run('H') + run('2', DOWN), 2, 'H2{_}X'],
  ['inside raised letters', run('23', UP), 1, '2{^}X{^}3{^}'],
  ['before raised letters that start the paragraph', run('2', UP) + run('a'), 0, 'X{^}2{^}a'],
  ['past bold letters', run('ab', BOLD) + run('cd'), 2, 'a{B}b{B}X{B}cd'],
  ['before bold letters that start the paragraph', run('ab', BOLD), 0, 'X{B}a{B}b{B}'],
  ['past a kept mark', run('a') + NOTE + run('b'), 2, 'a#Xb'],
  ['before a kept mark', run('a') + NOTE + run('b'), 1, 'aX#b'],
  ['past a kept mark that starts the paragraph', NOTE + run('b', BOLD), 1, '#X{B}b{B}'],
  ['past a kept mark that ends the paragraph', run('a') + NOTE, 2, 'a#X'],
  ['at the start of a paragraph', run('ab'), 0, 'Xab'],
  ['at the end of a paragraph', run('ab'), 2, 'abX'],
  ['in an empty paragraph', '', 0, 'X'],
  ['past a link drawn as links are', run('c') + STYLED, 3, 'ca{LU}b{LU}X'],
  ['past a link drawn as links are, with words after it', STYLED + run('cd', BOLD), 2, 'a{LU}b{LU}X{B}c{B}d{B}'],
  ['past a tab that ends the paragraph', run('a', FONT) + THING('<w:tab/>'), 2, 'a{F}#X{F}'],
  ['past a line break that ends the paragraph', run('a', FONT) + THING('<w:br/>'), 2, 'a{F}#X{F}'],
  ['past a picture that ends the paragraph', run('a', FONT) + THING('<w:drawing/>'), 2, 'a{F}#X{F}'],
  ['past a kept mark after words in a font', run('a', FONT) + NOTE, 2, 'a{F}#X{F}'],
  ['before a tab that starts the paragraph', THING('<w:tab/>') + run('a'), 0, 'X{F}#a'],
  ['over the end of a link', LINK('abc') + run('d'), [2, 3], 'a{L}b{L}X{L}d'],
  ['over a whole link', run('c') + LINK('ab') + run('d'), [1, 3], 'cX{L}d'],
  ['over raised letters', run('a') + run('2', UP) + run('b'), [1, 2], 'aX{^}b'],
  ['over bold letters and plain ones', run('ab', BOLD) + run('cd'), [1, 3], 'a{B}X{B}d'],
];

describe('every way words come in does the same at every edge', () => {
  // A case that fails leaves no page behind for the next one to find.
  afterEach(() => { document.body.replaceChildren(); });
  for (const [edge, body, at, want] of EDGES) {
    const [from, to] = typeof at === 'number' ? [at, at] : at;
    it.each(Object.keys(WAYS))(`${edge}: %s`, (way) => {
      const m = open(file(body), 'a.docx'), host = document.body.appendChild(document.createElement('div')), editor = mount(host, m);
      if (body) select(from, to); else getSelection()!.setBaseAndExtent(page().querySelector('p')!, 0, page().querySelector('p')!, 0);
      // A change made by the browser itself can only replace words inside one piece.
      if (way === 'a change the browser made by itself' && from !== to && spot(from)[0] !== spot(to)[0]) { editor.destroy(); host.remove(); return; }
      WAYS[way]('X', from, to);
      expect(shown(m)).toBe(want);
      // The file that comes of it reads the same.
      expect(shown(open(save(m), 'a.docx'))).toBe(want);
      editor.destroy();
      host.remove();
    });
  }

  it('a drop lands where the words are let go, and words with no text do nothing', () => {
    const m = open(file(run('abcd')), 'a.docx'), host = document.body.appendChild(document.createElement('div')), editor = mount(host, m);
    select(4, 4);
    const doc = document as unknown as { caretRangeFromPoint?: unknown };
    doc.caretRangeFromPoint = () => { const r = document.createRange(); r.setStart(...spot(2)); return r; };
    carried('drop', 'dataTransfer', 'X');
    expect(shown(m)).toBe('abXcd');
    carried('drop', 'dataTransfer', '');
    expect(shown(m)).toBe('abXcd');
    delete doc.caretRangeFromPoint;
    editor.destroy();
    host.remove();
  });
});
