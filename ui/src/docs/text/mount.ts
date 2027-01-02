// The plain editor: the document's blocks on one editable page, with commands for a toolbar to call. It builds the
// page node by node, so nothing in a file is ever read as HTML, links are never followed and nothing is fetched.
// The model is the truth: every change the browser asks for is made there and drawn again. Only the words of an input
// method are typed by the browser itself, and read back when they are done.
import { tp } from '../../i18n';
import { encodeBase64 } from '../../tools/bytes';
import { Block, DocModel, Inline, Look, Paragraph, Table, Text, addColumn, addRow, drop, find, format, gridColumn, insert, insertAfter, join, joinAll, length, listMarks, newTable, paragraph, paragraphsOf, remove, removeColumn, removeRow, safeLink, seen, split } from './model';
import { sniff } from './picture';
import { DocError } from './limits';

export type Toggle = 'bold' | 'italic' | 'underline' | 'strike' | 'superscript' | 'subscript';
export interface Options {
  onChange?: (model: DocModel) => void;
  readOnly?: boolean;
  /** A look was chosen for what is typed next: nothing changed yet, but the buttons should show it. */
  onLook?: () => void;
  /** Asked after a large thing was put in. A reason means it is taken out again and the reason is said. */
  check?: (model: DocModel) => string | undefined;
  say?: (message: string) => void;
}
/** Words put in at once that are long enough to be worth asking `check` about. */
const LARGE = 500_000;
type Props = Partial<Pick<Paragraph, 'heading' | 'list' | 'align' | 'pageBreakBefore'>>;
/** What is said about the place of the caret, so a toolbar can show what is on. */
export interface Current { selected: boolean; look: Look & { link?: string }; paragraph: Required<Pick<Props, 'heading' | 'align' | 'pageBreakBefore'>> & Pick<Props, 'list'>; table: boolean }
export interface Editor {
  /** Call the result to put the caret back where it is now, after another window had the focus. */
  hold(): () => void;
  current(): Current | null;
  history(): { undo: boolean; redo: boolean };
  format(change: Look & { link?: string }): void;
  toggle(what: Toggle): void;
  paragraph(props: Props): void;
  link(href: string): void;
  picture(data: Uint8Array, alt?: string): void;
  table(rows: number, cols: number): void;
  pageBreak(): void;
  row(how: 'add' | 'remove'): void;
  column(how: 'add' | 'remove'): void;
  /** Puts words in at the selection, as one step of undo. */
  words(text: string): void;
  /** As `words`, but what this document itself copied or cut comes back as it was. */
  paste(text: string): void;
  /** The words of each paragraph that is seen, for searching. Kept marks are left out, a picture is one sign. */
  texts(): Found[];
  /** Marks the places given, the current one more strongly, and brings it into sight when asked. */
  mark(hits: Place[], current: number, reveal?: boolean): void;
  /** Puts other words at each place, keeping the look of what was there. One step of undo. */
  replace(edits: (Place & { text: string })[]): void;
  undo(): void;
  redo(): void;
  /** Takes in the words an input method is still composing, before the document is saved or left. */
  settle(): void;
  /** Runs this now, or as soon as no word is being composed any more. */
  written(run: () => void): void;
  /** Where on the screen the current place of `mark` is. */
  where(): DOMRect | undefined;
  /** Gives the page the focus with the caret behind a place found, or where the person has gone since it was shown. */
  enter(at?: Place): void;
  /** Puts the caret in the line nearest to a point beside or below the words. */
  near(x: number, y: number): void;
  destroy(): void;
}
export interface Found { id: number; text: string }
/** A stretch of the words `texts` gave for one paragraph. */
export interface Place { id: number; from: number; to: number }

export const labels = (): Record<string, string> => ({
  'Comment': tp('Comment', '留言'), 'Tracked insertion': tp('Tracked insertion', '追蹤：加咗'), 'Tracked deletion': tp('Tracked deletion', '追蹤：刪咗'),
  'Tracked change': tp('Tracked change', '追蹤修訂'), 'Field': tp('Field', '功能變數'), 'Footnote': tp('Footnote', '腳註'), 'Endnote': tp('Endnote', '尾註'),
  'Embedded object': tp('Embedded object', '嵌入物件'), 'Drawing': tp('Drawing', '繪圖'), 'Formula': tp('Formula', '公式'), 'Symbol': tp('Symbol', '符號'),
  'Content control': tp('Content control', '內容控制項'), 'Kept part': tp('Kept part', '保留部分'), 'Table': tp('Table', '表格'), 'List': tp('List', '清單'),
});
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  return e;
};
/** A copy for undo. Picture bytes are never changed, so they are shared. */
const clone = <T>(v: T): T => (Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' && !(v instanceof Uint8Array) ? Object.isFrozen(v) ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v) as T;
// The kept properties of a run can be large and are shared, so they are told apart by being the same ones.
const alike = (a: Inline, b: Inline) => a.type === 'text' && b.type === 'text' && a.keep?.r === b.keep?.r && a.keep?.run === b.keep?.run && a.keep?.link?.key === b.keep?.link?.key && a.keep?.spans?.at(-1)?.key === b.keep?.spans?.at(-1)?.key && JSON.stringify({ ...a, text: '', keep: 0 }) === JSON.stringify({ ...b, text: '', keep: 0 });
const based = new WeakMap<Uint8Array, string>();
const base64 = (data: Uint8Array) => { let s = based.get(data); if (s === undefined) based.set(data, (s = encodeBase64(data))); return s; };
/** Whether a table holds something that is kept and cannot be edited, so it is emptied and never taken away. */
const holds = (t: Table): boolean => t.rows.some((r) => r.keep?.wraps?.length || r.keep?.bare || r.cells.some((c) => c.keep?.wraps?.length || c.blocks.some((b) => (b.type === 'table' ? holds(b) : b.type === 'kept' || b.inlines.some((i) => i.type === 'kept' && (i.label || i.text))))));

/** Stands in a line of letters for a thing that is none: a picture, a tab, a kept mark. */
const OTHER = '\uFFFC';
const LOOKS = ['bold', 'italic', 'underline', 'strike', 'script', 'color', 'highlight', 'font', 'size'] as const;
const PARA = 'p[data-id],h1[data-id],h2[data-id],h3[data-id],h4[data-id],h5[data-id],h6[data-id]';
interface Point { id: number; offset: number }
/** The part of one paragraph that is selected. */
interface Stretch { id: number; from: number; to: number }
/** One block of a copy; `whole` when all of a paragraph's words went into it. */
interface Piece { block: Block; whole: boolean }
const CLIP = 'application/x-material-docs';
/** A list's number or bullet is drawn by the style sheet, so it is never text the caret or a copy can reach. */
function sheet() {
  if (document.getElementById('doc-text-style')) return;
  const style = el('style', { id: 'doc-text-style' });
  style.textContent = '.doc-text [data-number]::before{content:attr(data-number)}';
  document.head.append(style);
}
const raised = (i: Inline | undefined) => { const how = (i as Look | undefined)?.script; return how === 'super' || how === 'sub' ? how : undefined; };
const graphemes = (t: string): string[] => (Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(t), (x) => x.segment) : Array.from(t));

export function mount(host: HTMLElement, model: DocModel, options: Options = {}): Editor {
  const page = el('div', { class: 'doc-text' });
  const editable = !options.readOnly;
  if (editable) { page.setAttribute('contenteditable', 'true'); page.style.outline = 'none'; }
  interface State { blocks: Block[]; at: { a: Point; b: Point } | null }
  let past: State[] = [], future: State[] = [], typing = '', typedAt = 0, composing = false;
  let settle = (_left?: boolean) => {};
  /** What waits for the word being composed to end. */
  let waits: (() => void)[] = [];
  const written = (run: () => void): void => { if (composing) waits.push(run); else run(); };
  /** After what the browser is still doing with that word. Another may have been begun by then. */
  const wordOver = () => { for (const run of waits.splice(0)) setTimeout(() => written(run)); };
  /** Where the person was when a place found was last brought into sight, and whether they pressed in the page since. */
  let shownAt = '', pressedSince = false, found: Range | undefined;
  const whereNow = () => JSON.stringify(selection());
  let last: { a: Point; b: Point } | null = null;
  /** Set while the page takes the focus for a place that is put in right after. */
  let placing = false;

  const changed = () => options.onChange?.(model);
  const state = (): State => { const s = selection(); return { blocks: clone(model.blocks), at: s && { ...s } }; };
  const remember = (was: State) => { past.push(was); if (past.length > 100) past.shift(); future = []; typing = ''; };

  function inlineNode(i: Inline, index: number): Node {
    const at = { 'data-i': String(index) };
    let node: HTMLElement;
    if (i.type === 'text') { node = el('span', at); node.textContent = i.text; }
    else if (i.type === 'tab') { node = el('span', { ...at, contenteditable: 'false', 'data-atom': '' }); node.textContent = '\t'; }
    else if (i.type === 'break' && !i.page) node = el('br', { ...at, 'data-atom': '' });
    else if (i.type === 'break') { node = el('span', { ...at, contenteditable: 'false', 'data-atom': '', class: 'doc-page-break', style: 'display:block;border-top:2px dashed' }); node.textContent = tp('Page break', '分頁'); }
    else if (i.type === 'image' && i.data) node = el('img', { ...at, 'data-atom': '', src: `data:${i.mime};base64,${base64(i.data)}`, alt: i.alt, width: String(i.width), height: String(i.height), style: 'max-width:100%;height:auto' });
    else if (i.type === 'image') { node = el('span', { ...at, contenteditable: 'false', 'data-atom': '', class: 'doc-kept', ...(i.remote && { title: i.remote }) }); node.textContent = `[${tp('Picture not loaded', '圖片冇載入')}${i.alt ? `: ${i.alt}` : ''}]`; }
    else {
      const label = labels()[i.label] ?? '';
      node = el('span', { ...at, contenteditable: 'false', 'data-atom': '', class: 'doc-kept', ...(label && { title: label }) });
      node.textContent = i.text || (label && `[${label}]`);
      if (!i.text) node.setAttribute('data-mark', '');
    }
    const look = i as Look, s = node.style;
    if (look.bold !== undefined) s.fontWeight = look.bold ? 'bold' : 'normal';
    if (look.italic !== undefined) s.fontStyle = look.italic ? 'italic' : 'normal';
    const lines = [look.underline && 'underline', look.strike && 'line-through'].filter(Boolean).join(' ');
    if (lines) s.textDecoration = lines;
    if (look.color) s.color = `#${look.color}`;
    if (look.highlight) s.backgroundColor = `#${look.highlight}`;
    if (look.font) s.fontFamily = `"${look.font.replace(/["\\]/g, '')}"`;
    if (look.size) s.fontSize = `${look.size}pt`;
    if (raised(i)) { s.verticalAlign = look.script!; s.fontSize = look.size ? `${Math.round(look.size * 7) / 10}pt` : 'smaller'; }
    // A link is shown, never followed.
    if (i.link) { node.classList.add('doc-link'); node.title = i.link; if (!lines) s.textDecoration = 'underline'; }
    return node;
  }

  function paragraphNode(p: Paragraph, mark: string): HTMLElement {
    const node = el(p.heading ? (`h${p.heading}` as 'h1') : 'p', { 'data-id': String(p.id), style: 'white-space:pre-wrap;min-height:1.4em' });
    if (p.align) node.style.textAlign = p.align;
    if (p.pageBreakBefore) { node.style.borderTop = '2px dashed'; node.setAttribute('data-break', ''); }
    if (p.list) {
      node.style.marginInlineStart = `${p.list.indent === undefined ? (p.list.level + 1) * 24 : Math.round(p.list.indent / 15)}px`;
      node.setAttribute('data-number', mark);
    }
    p.inlines.forEach((i, n) => node.append(inlineNode(i, n)));
    // Something for the caret to stand in: after nothing, after a picture, or on the line a break opens.
    const end = p.inlines[p.inlines.length - 1];
    if (end?.type !== 'text') node.append(el('br', { 'data-fill': '' }));
    return node;
  }

  function blockNodes(blocks: Block[], marks: Map<number, string>): Node[] {
    return blocks.map((b) => {
      if (b.type === 'paragraph') return paragraphNode(b, marks.get(b.id) ?? '');
      if (b.type === 'kept') {
        const node = el('div', { 'data-id': String(b.id), class: 'doc-kept', contenteditable: 'false', style: 'white-space:pre-wrap' });
        const label = labels()[b.label] ?? '';
        node.hidden = !label && !b.text;
        node.textContent = b.text || (label && `[${label}]`);
        return node;
      }
      const table = el('table', { 'data-id': String(b.id), style: 'border-collapse:collapse;width:100%' });
      const body = table.appendChild(el('tbody'));
      for (const row of seen(b)) {
        const tr = body.appendChild(el('tr'));
        for (const { cell, span, down, hidden } of row) {
          const td = tr.appendChild(el('td', cell ? { style: 'border:1px solid;padding:4px;vertical-align:top' } : { contenteditable: 'false' }));
          if (span > 1) td.colSpan = span;
          if (down > 1) td.rowSpan = down;
          if (hidden) td.hidden = true;
          // One at a time: very many at once are more than a call can take.
          if (cell) for (const n of blockNodes(cell.blocks, marks)) td.append(n);
        }
      }
      return table;
    });
  }

  const node = (id: number) => page.querySelector<HTMLElement>(`[data-id="${id}"]`);
  function draw(caret?: Point | null) {
    const all = document.createDocumentFragment();
    for (const n of blockNodes(model.blocks, listMarks(model.blocks, model.kind))) all.append(n);
    page.replaceChildren(all);
    if (caret) place(caret.id, caret.offset);
  }
  /** Draws one paragraph again, for a change that leaves the rest of the page as it is. */
  function refresh(caret: Point) {
    const box = node(caret.id);
    if (!box) return draw(caret);
    box.replaceWith(paragraphNode(paragraphAt(caret.id), box.getAttribute('data-number') ?? ''));
    place(caret.id, caret.offset);
  }

  /** The paragraphs that are seen: not those of cells covered by a tall one. */
  const shown = () => Array.from(page.querySelectorAll<HTMLElement>(PARA)).filter((e) => !e.closest('td[hidden]'));

  /** The node and offset in the page of a place in a paragraph. */
  function spot(box: HTMLElement, offset: number): [Node, number] {
    let left = offset;
    for (const child of Array.from(box.childNodes) as HTMLElement[]) {
      // Words an input method wrote may stand by themselves until the paragraph is drawn again.
      const bare = child.nodeType === 3;
      if (!bare && child.dataset?.i === undefined) continue;
      const text = bare ? child : child.dataset.atom === undefined ? child.firstChild : null, size = text ? text.textContent!.length : 1;
      if (left <= size && text) return [text, left];
      if (!text && left === 0) return [box, Array.prototype.indexOf.call(box.childNodes, child)];
      left -= size;
    }
    const fill = box.querySelector(':scope > br[data-fill]');
    return [box, fill ? Array.prototype.indexOf.call(box.childNodes, fill) : box.childNodes.length];
  }
  function choose(box: HTMLElement, offset: number, end: HTMLElement, to: number) {
    getSelection()?.removeAllRanges();
    getSelection()?.setBaseAndExtent(...spot(box, offset), ...spot(end, to));
  }
  /** Puts the caret at a place, or selects from it to `to`. */
  function place(id: number, offset: number, to: Point = { id, offset }) {
    const box = node(id), end = node(to.id);
    if (!box || !end) return;
    placing = true;
    page.focus({ preventScroll: true });
    placing = false;
    choose(box, offset, end, to.offset);
    box.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    last = { a: { id, offset }, b: to };
  }
  /** Puts the selection back to where the person was, for a page that has just been given the focus. */
  function again() {
    if (!last) return;
    const one = find(model, last.a.id)?.block, two = find(model, last.b.id)?.block, box = node(last.a.id), end = node(last.b.id);
    if (one?.type === 'paragraph' && two?.type === 'paragraph' && box && end) choose(box, Math.min(last.a.offset, total(one)), end, Math.min(last.b.offset, total(two)));
  }
  /** Goes back to the page, for a tool pressed with the keyboard, which had the focus. */
  function enter() {
    if (document.activeElement === page) return;
    placing = true;
    page.focus({ preventScroll: true });
    placing = false;
    again();
  }
  /** As `place`, but only remembered when the person is in another field or menu by now: the focus stays there. */
  function stay(at: Point) {
    const now = document.activeElement;
    if (now && now !== document.body && now !== page) last = { a: at, b: at }; else place(at.id, at.offset);
  }

  const counted = (n: Node): number => {
    if (n.nodeType === 3) return n.textContent!.length;
    const e = n as HTMLElement;
    if (e.dataset?.atom !== undefined) return 1;
    return Array.from(n.childNodes).reduce((sum, c) => sum + counted(c), 0);
  };
  /** How many letters and things of a paragraph lie before a place in it. Counted where they are, without a copy. */
  const before = (box: Node, container: Node, offset: number) => {
    let sum = container.nodeType === 3 ? offset : 0;
    if (container.nodeType !== 3) { let n = container.firstChild; for (let i = 0; i < offset && n; i++, n = n.nextSibling) sum += counted(n); }
    for (let n: Node = container; n !== box; n = n.parentNode!) {
      // A place inside a thing that counts as one is after it.
      if ((n as HTMLElement).dataset?.atom !== undefined) sum = 1;
      for (let s = n.previousSibling; s; s = s.previousSibling) sum += counted(s);
    }
    return sum;
  };
  /** A place in the page as a paragraph and a count into it. A place between paragraphs goes to the one on that side. */
  function point(container: Node, offset: number, end = false): Point | null {
    if (!page.contains(container)) return null;
    const e = container.nodeType === 3 ? container.parentElement : (container as HTMLElement);
    const box = e?.closest<HTMLElement>(PARA);
    if (box && page.contains(box)) return { id: Number(box.dataset.id), offset: before(box, container, offset) };
    const range = document.createRange();
    const boxes = shown();
    if (!boxes.length) return null;
    range.setStart(container, offset);
    range.collapse(true);
    // The first paragraph at or after the place. They are in page order, so it is found by halves.
    let low = 0, high = boxes.length;
    while (low < high) { const mid = (low + high) >> 1; if (range.comparePoint(boxes[mid], 0) >= 0) high = mid; else low = mid + 1; }
    const next = low < boxes.length ? low : -1;
    const at = end ? (next < 0 ? boxes.length : next) - 1 : next;
    const found = boxes[at] ?? (end ? boxes[0] : boxes[boxes.length - 1]);
    const id = Number(found.dataset.id);
    return { id, offset: (end ? at >= 0 : next < 0) ? total(paragraphAt(id)) : 0 };
  }
  /** Where the person's selection is. Kept, so a toolbar button that takes the focus does not lose it. */
  function selection() {
    const s = getSelection();
    if (s?.rangeCount && !composing) {
      const r = s.getRangeAt(0), a = point(r.startContainer, r.startOffset), b = r.collapsed ? a : point(r.endContainer, r.endOffset, true);
      if (a && b) last = { a, b };
    }
    return last && find(model, last.a.id) && find(model, last.b.id) ? last : null;
  }
  /** Keeps where the caret is, for a window of its own that takes the focus. Calling the result puts it back. */
  function hold(): () => void {
    settle();
    const s = selection(), was = s && { a: { ...s.a }, b: { ...s.b } };
    return () => { if (was && find(model, was.a.id) && find(model, was.b.id)) place(was.a.id, was.a.offset, was.b); };
  }
  const paragraphAt = (id: number) => find(model, id)!.block as Paragraph;
  const total = (p: Paragraph) => p.inlines.reduce((n, i) => n + length(i), 0);

  const order = () => shown().map((e) => Number(e.dataset.id));
  /** Every paragraph the selection touches, with the stretch of it that is selected. */
  function touched(): Stretch[] {
    const s = selection();
    if (!s) return [];
    if (s.a.id === s.b.id) return [{ id: s.a.id, from: s.a.offset, to: s.b.offset }];
    const ids = order(), all = paragraphsOf(model);
    return ids.slice(ids.indexOf(s.a.id), ids.indexOf(s.b.id) + 1).map((id) => ({ id, from: id === s.a.id ? s.a.offset : 0, to: id === s.b.id ? s.b.offset : total(all.get(id)!) }));
  }
  const collapsed = () => { const s = selection(); return !s || (s.a.id === s.b.id && s.a.offset === s.b.offset); };

  const inside = (t: Table): number[] => t.rows.flatMap((r) => r.cells.flatMap((c) => c.blocks.flatMap((b) => (b.type === 'paragraph' ? [b.id] : b.type === 'table' ? inside(b) : []))));
  /** Whether the selection covers a table from end to end. */
  function covered(b: Table, there: Set<number>, ids: Set<number>, a: Stretch, z: Stretch, whole: number): boolean {
    const own = holds(b) ? [] : inside(b).filter((id) => there.has(id)), hasA = own.includes(a.id), hasB = own.includes(z.id);
    return !!own.length && own.every((id) => ids.has(id)) && !(hasA && hasB)
      && (!hasA || (own[0] === a.id && a.from === 0)) && (!hasB || (own[own.length - 1] === z.id && z.to === whole));
  }
  /** Takes out the tables that the selection covers from end to end. Gives where the first of them stood. */
  function dropTables(list: Block[], all: ReturnType<typeof touched>, whole: number): { list: Block[]; index: number } | undefined {
    let first: { list: Block[]; index: number } | undefined;
    const ids = new Set(all.map((t) => t.id)), a = all[0], z = all[all.length - 1], there = new Set(order());
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (b.type !== 'table') continue;
      // From the end, so the last one found here stands first.
      if (covered(b, there, ids, a, z, whole)) { drop(model, list, i); first = { list, index: i }; }
      else for (let r = b.rows.length - 1; r >= 0; r--) for (let c = b.rows[r].cells.length - 1; c >= 0; c--) first = dropTables(b.rows[r].cells[c].blocks, all, whole) ?? first;
    }
    return first;
  }

  /** Takes the selected words out and gives the place left behind. */
  function cutSelection(): Point | null {
    const all = touched();
    if (!all.length) return null;
    const a = all[0], z = all[all.length - 1], whole = total(paragraphAt(z.id));
    let paras = paragraphsOf(model);
    for (const t of all) if (t.to > t.from) remove(model, paras.get(t.id)!, t.from, t.to);
    if (all.length === 1) return { id: a.id, offset: a.from };
    const gone = dropTables(model.blocks, all, whole);
    paras = paragraphsOf(model);
    const left = all.map((t) => t.id).filter((id) => paras.has(id));
    // Where the selection began, or the first of its paragraphs that stays when the first table went. Joining may take
    // that one away in turn (an emptied one simply goes), and the place is then moved along with the join.
    const at: Point | null = paras.has(a.id) ? { id: a.id, offset: a.from } : left.length ? { id: left[0], offset: 0 } : null;
    joinAll(model, new Set(left), at);
    if (at) return at;
    // Every selected paragraph went with its table: a new one takes the place where the first table stood.
    const only = gone!.list[0];
    if (gone!.list.length === 1 && only.type === 'paragraph' && !only.inlines.length) return { id: only.id, offset: 0 };
    const held = paragraph(model);
    gone!.list.splice(gone!.index, 0, held);
    return { id: held.id, offset: 0 };
  }

  /** A change that failed half way is taken back whole, so the document never holds less than the page shows. */
  function takeBack(was: State, fault: unknown) {
    console.error(fault);
    model.blocks = was.blocks;
    typing = '';
    draw(was.at?.a);
    options.say?.(tp('That change could not be made. Nothing was changed.', '呢個改動做唔到，冇改到任何嘢。'));
  }

  /** Makes a change that can be undone. `work` gives the new place of the caret, or false when it did nothing. */
  function run(work: () => Point | null | void | false, large = false) {
    if (!editable) return;
    const was = state();
    let caret: Point | null | void | false, wrong: string | undefined;
    try {
      caret = work();
      if (caret === false) return;
      wrong = large ? options.check?.(model) : undefined;
    } catch (e) { return takeBack(was, e); }
    if (wrong) { model.blocks = was.blocks; typing = ''; draw(was.at?.a); options.say?.(wrong); return; }
    remember(was);
    draw(caret ?? was.at?.a);
    // A change that gives no new place (looks, alignment, rows) leaves selected what was selected.
    if (!caret && was.at) reselect(was.at);
    changed();
  }
  const reselect = ({ a, b }: { a: Point; b: Point }) => {
    const all = paragraphsOf(model), one = all.get(a.id), two = all.get(b.id);
    if (one && two && a.offset <= total(one) && b.offset <= total(two)) place(a.id, a.offset, b);
  };

  /** A look chosen with only a caret, for the words typed at that place next. */
  let next: { at: Point; look: Look } | null = null;
  const waiting = (): Look | undefined => { const s = next && selection(); return next && s && collapsed() && s.a.id === next.at.id && s.a.offset === next.at.offset ? next.look : undefined; };

  /** Puts words in at a place, inside the piece of text there so that typing does not break a paragraph into crumbs. */
  function type(at: Point, line: string, like?: Text) {
    const p = paragraphAt(at.id);
    let sum = 0, index = 0;
    for (; index < p.inlines.length; index++) {
      const size = length(p.inlines[index]);
      if (at.offset <= sum + size) break;
      sum += size;
    }
    const here = p.inlines[index], next = p.inlines[index + 1], end = !!here && at.offset === sum + length(here);
    const piece = here?.type === 'text' ? here : end && next?.type === 'text' ? next : undefined;
    // Words typed just past the end of a link, or just before one that starts the paragraph, are not part of it, and
    // words past raised or lowered letters stand on the line.
    const past = !!piece?.link && (piece === here ? at.offset === sum || (end && next?.link !== piece.link) : here?.link !== piece.link);
    const off = !like && !!piece && piece === here && end && !!raised(piece) && raised(next) !== raised(piece);
    // Words past a link go into the ordinary words that follow it, and look like those.
    if (!like && past && end && piece === here && next?.type === 'text' && !next.link && !raised(next)) {
      next.text = line + next.text;
      return;
    }
    // Words that take the place of others keep what those carried; a link they were part of stays.
    if (piece && (like ? alike(piece, like) : !past && !off)) {
      const inner = piece === here ? at.offset - sum : 0;
      piece.text = piece.text.slice(0, inner) + line + piece.text.slice(inner);
    } else {
      // With no words beside the caret (after a tab or a mark, or in a new line) the nearest ones in the paragraph
      // lend their look.
      const near = like ?? piece ?? nearest(p, index) ?? p.like;
      insert(model, at.id, at.offset, like ? { ...like, type: 'text', text: line } : borrowed(near, line, past || !piece));
    }
  }
  /** Whether a piece says how letters look. Marks that are kept do not: theirs is the look of the mark. */
  const lends = (i: Inline) => (i.type === 'text' || i.type === 'tab' || i.type === 'break') && (!!i.keep || LOOKS.some((k) => i[k] !== undefined));
  /** The piece before the place that says how letters look, or else the first one after it. */
  function nearest(p: Paragraph, index: number): Inline | undefined {
    for (let i = Math.min(index, p.inlines.length - 1); i >= 0; i--) if (lends(p.inlines[i])) return p.inlines[i];
    return p.inlines.find(lends);
  }
  /**
   * New words with the look of a piece beside them. Raised or lowered letters do not lend their height, and words
   * outside a link take neither it, its style, nor the colour and line that mark it.
   */
  function borrowed(from: Inline | undefined, line: string, outside: boolean): Text {
    if (!from) return { type: 'text', text: line };
    const { type: _, text: __, page: ___, link, keep, ...look } = from as Text & { page?: boolean };
    const made: Text = { ...look, type: 'text', text: line };
    if (keep) {
      // What a tab or a break says about itself is not for words.
      const { xml: ____, br: _____, lit: ______, ...rest } = keep;
      made.keep = rest;
    }
    if (raised(from as Text)) made.script = 'none';
    if (!link || !outside) { if (link) made.link = link; return made; }
    delete made.underline;
    delete made.color;
    const kept = made.keep;
    if (!kept) return made;
    const under: number | undefined = kept.link?.under;
    delete kept.link;
    delete kept.href;
    delete kept.field;
    if (under !== undefined) {
      // OpenDocument: only the spans around the link stay, and the look is said anew over them.
      const spans = (kept.spans ?? []).slice(0, under);
      kept.r = spans.length ? spans[spans.length - 1].name : '';
      kept.spans = spans.length ? spans : undefined;
      kept.was = {};
    } else if (typeof kept.r === 'string') kept.r = kept.r.replace(/<w:rStyle\b[^<>]*\/>/, '');
    else if (kept.r) {
      const { cs: _a, ul: _b, cf: _c, ...words } = kept.r;
      kept.r = words;
    }
    return made;
  }
  /** The look of the letter at a place, when a letter stands there. */
  function letterAt(p: Paragraph, at: number): Text | undefined {
    let sum = 0;
    for (const i of p.inlines) { if (i.type === 'text' && at >= sum && at < sum + i.text.length) return { ...i }; sum += length(i); }
  }
  /** The look of the first selected letter, which words typed over a selection take. */
  function first(): Text | undefined {
    const t = touched()[0];
    return t && letterAt(paragraphAt(t.id), t.from);
  }

  function words(text: string) {
    if (!text) return;
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const s = selection();
    if (!editable || !s) return;
    const plain = collapsed();
    // Selecting a whole paragraph often reaches the start of the next; typing over it leaves that one alone.
    if (!plain && s.a.id !== s.b.id && s.a.offset === 0 && s.b.offset === 0) {
      const ids = order(), id = ids[ids.indexOf(s.b.id) - 1];
      last = { a: s.a, b: { id, offset: total(paragraphAt(id)) } };
      getSelection()?.removeAllRanges();
    }
    const like = plain ? undefined : first(), look = waiting(), large = text.length > LARGE;
    next = null;
    const work = () => {
      let at = plain ? { ...s.a } : cutSelection()!;
      lines.forEach((line, n) => {
        if (n) at = { id: split(model, at.id, at.offset).id, offset: 0 };
        if (!line) return;
        type(at, line, like);
        if (look) format(model, at.id, at.offset, at.offset + line.length, look);
        at = { id: at.id, offset: at.offset + line.length };
      });
      return at;
    };
    if (!plain || lines.length > 1 || large) return run(work, large);
    // Plain typing: one step of undo for a burst of letters, and only its own paragraph drawn again.
    const burst = typing === `${s.a.id}` && Date.now() - typedAt < 1000;
    // The copy is taken once for a burst: a whole document for every letter would be too slow.
    const was = burst ? undefined : state();
    let caret: Point;
    try { caret = work(); } catch (e) { if (was) return takeBack(was, e); throw e; }
    if (was) remember(was);
    typing = `${s.a.id}`;
    typedAt = Date.now();
    future = [];
    refresh(caret);
    changed();
  }

  /** Backspace or Delete with nothing selected: one letter or thing, stepping over marks that must stay. */
  function erase(back: boolean, whole?: { from: number; to: number }) {
    const s = selection()!, id = s.a.id, p = paragraphAt(id);
    let offset = s.a.offset;
    if (whole && whole.to > whole.from) return run(() => { remove(model, id, whole.from, whole.to); return { id, offset: whole.from }; });
    let sum = 0, at = 0;
    const size = (i: number) => length(p.inlines[i]);
    for (; at < p.inlines.length; at++) {
      if (back ? offset > sum && offset <= sum + size(at) : offset >= sum && offset < sum + size(at)) break;
      sum += size(at);
    }
    // Marks that must stay are stepped over, each once.
    if (at < p.inlines.length) {
      if (back) while (at >= 0 && (p.inlines[at].type === 'kept' || !size(at))) { offset = sum; at--; if (at >= 0) sum -= size(at); }
      else while (at < p.inlines.length && (p.inlines[at].type === 'kept' || !size(at))) { sum += size(at); offset = sum; at++; }
    }
    const piece = p.inlines[at];
    if (piece) {
      let n = 1;
      if (piece.type === 'text') { const g = graphemes(back ? piece.text.slice(0, offset - sum) : piece.text.slice(offset - sum)); n = g[back ? g.length - 1 : 0].length; }
      const from = back ? offset - n : offset;
      return run(() => { remove(model, id, from, from + n); return { id, offset: from }; });
    }
    // At an edge: the two paragraphs become one, or an empty one beside a table or the like goes.
    run(() => {
      const hit = find(model, id)!, other = hit.list[hit.index + (back ? -1 : 1)];
      if (!other) return false;
      if (other.type === 'paragraph') return join(model, back ? id : other.id) ?? false;
      if (total(p) || p.keep?.sect || p.keep?.starts) return false;
      const ids = order(), at = ids.indexOf(id), near = ids[at + (back ? -1 : 1)];
      if (near === undefined) return false;
      drop(model, hit.list, hit.index);
      return { id: near, offset: back ? total(paragraphAt(near)) : 0 };
    });
  }

  /** The letters of a paragraph, with one sign for each thing that is not letters, as places in it are counted. */
  const lettersOf = (p: Paragraph) => p.inlines.map((i) => (i.type === 'text' ? i.text : OTHER)).join('');
  const drawnLetters = (n: Node): string => (n.nodeType === 3 ? n.textContent! : (n as HTMLElement).dataset?.atom !== undefined ? OTHER : Array.from(n.childNodes, drawnLetters).join(''));

  /**
   * What the browser wrote into one paragraph itself, read back: only the letters that changed are taken out and put
   * in, by the same rules as typed ones, so marks, links and looks around them are as they were.
   */
  function read(box: HTMLElement, caret: Point | null, like?: Text) {
    const id = Number(box.dataset.id), p = paragraphAt(id);
    const was = lettersOf(p), now = drawnLetters(box);
    if (was === now) return false;
    // The caret stands after the new words, so what follows it is old. That settles which of two like letters is new.
    const shorter = Math.min(was.length, now.length), after = Math.min(shorter, caret ? now.length - caret.offset : shorter);
    let tail = 0, head = 0;
    while (tail < after && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
    while (head < shorter - tail && was[head] === now[head]) head++;
    // Words put over others take the look of the first of them.
    if (was.length - tail > head) { like ??= letterAt(p, head); remove(model, id, head, was.length - tail); }
    const added = now.slice(head, now.length - tail).split(OTHER).join('');
    if (added) type({ id, offset: head }, added, like);
    return true;
  }

  /** The stretch the browser means to delete, when it lies in the caret's own paragraph (a word, or a line). */
  function meant(e: InputEvent, id: number) {
    const r = e.getTargetRanges?.()[0];
    const a = r && point(r.startContainer, r.startOffset), b = r && point(r.endContainer, r.endOffset, true);
    return a && b && a.id === id && b.id === id ? { from: a.offset, to: b.offset } : undefined;
  }

  function beforeinput(e: InputEvent) {
    const type = e.inputType;
    // The words of an input method are the browser's to type; they are read when it is done.
    if (e.isComposing || type.includes('Composition')) return;
    // Anything else means it is done, also when that was never said.
    if (composing) settle();
    e.preventDefault();
    if (type === 'historyUndo') return editor.undo();
    if (type === 'historyRedo') return editor.redo();
    // A spelling correction says which words it replaces.
    const range = type === 'insertReplacementText' ? e.getTargetRanges?.()[0] : undefined;
    if (range) { const a = point(range.startContainer, range.startOffset), b = point(range.endContainer, range.endOffset, true); if (a && b) { last = { a, b }; getSelection()?.removeAllRanges(); } }
    const s = selection();
    if (!s) return;
    const toggles: Record<string, Toggle> = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike', formatSuperscript: 'superscript', formatSubscript: 'subscript' };
    if (type.startsWith('format')) { if (toggles[type]) editor.toggle(toggles[type]); }
    else if (type === 'insertParagraph') {
      const p = paragraphAt(s.a.id), look = waiting();
      // Enter on an empty item leaves the list, one level at a time.
      if (p.list && collapsed() && !total(p)) return editor.paragraph({ list: p.list.level ? { kind: p.list.kind, level: p.list.level - 1 } : null });
      run(() => { const at = cutSelection()!, id = split(model, at.id, at.offset).id; if (look) next = { at: { id, offset: 0 }, look }; return { id, offset: 0 }; });
    }
    else if (type === 'insertLineBreak') run(() => { const at = cutSelection()!; insert(model, at.id, at.offset, { type: 'break', page: false }); return { id: at.id, offset: at.offset + 1 }; });
    else if (type === 'insertText' || type === 'insertReplacementText') words(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
    else if (type.startsWith('delete')) {
      if (!collapsed()) run(() => cutSelection());
      else erase(!type.endsWith('Forward'), /Word|Line/.test(type) ? meant(e, s.a.id) : undefined);
    }
  }

  // ---- Moving things about inside the document ----
  // The clipboard takes words only. What the selection is made of is kept here, for this document while it is open, and
  // put back whole when the clipboard still holds what was copied.
  let clip: { id: string; text: string; pieces: Piece[] } | null = null;

  /** The selection as blocks: parts of paragraphs, and whole tables. Marks that are kept stay where they are. */
  function fragment(): Piece[] {
    const all = touched();
    if (!all.length || collapsed()) return [];
    const by = new Map(all.map((t) => [t.id, t])), there = new Set(order()), a = all[0], z = all[all.length - 1];
    const whole = total(paragraphAt(z.id)), out: Piece[] = [];
    const bare = (p: Paragraph) => { p.inlines = p.inlines.filter((i) => i.type !== 'kept'); };
    const walk = (list: Block[]) => {
      for (const b of list) {
        if (b.type === 'paragraph') {
          const t = by.get(b.id);
          if (!t) continue;
          const p = clone(b), size = total(p);
          remove(model, p, t.to, size);
          remove(model, p, 0, t.from);
          bare(p);
          out.push({ block: p, whole: size > 0 && t.from === 0 && t.to === size });
        } else if (b.type === 'table') {
          if (!covered(b, there, new Set(by.keys()), a, z, whole)) { for (const r of b.rows) for (const c of r.cells) walk(c.blocks); continue; }
          const table = clone(b), strip = (l: Block[]) => { for (const x of l) if (x.type === 'paragraph') bare(x); else if (x.type === 'table') for (const r of x.rows) for (const c of r.cells) strip(c.blocks); };
          strip([table]);
          out.push({ block: table, whole: true });
        }
      }
    };
    walk(model.blocks);
    return out;
  }

  /** What a copy of a block, a row or a cell may not share with the one it was made from. */
  const own = (keep: Record<string, any> | undefined) => keep && {
    ...keep, src: undefined, print: undefined, before: '', after: '', lead: undefined, tail: undefined,
    ...(typeof keep.open === 'string' && { open: keep.open.replace(/\s(?:w14:paraId|w14:textId|xml:id)="[^"]*"/g, '') }),
  };
  /** A block of the clipboard as a new one of the document. `used` holds the pictures the document has now. */
  function fresh<T extends Block>(from: T, used: Set<string>, celled = false): T {
    const b = clone(from) as Block;
    b.id = model.nextId++;
    if (b.type === 'paragraph') {
      if (b.keep) b.keep = { ...own(b.keep), copy: true, item: undefined, cont: false, start: undefined, sect: '', starts: false };
      for (const i of b.inlines) if (i.type === 'image' && i.data && i.keep && used.has(JSON.stringify(i.keep))) delete i.keep;
      if (celled && model.kind === 'odt') b.list = null;
    } else if (b.type === 'table') {
      b.keep = own(b.keep);
      for (const row of b.rows) {
        row.keep = own(row.keep);
        for (const cell of row.cells) { cell.keep = own(cell.keep); cell.blocks = cell.blocks.map((x) => fresh(x, used, true)); }
      }
    }
    return b as T;
  }

  /** Puts what was copied or cut here back, at the caret or over the selection. */
  function putBack(pieces: Piece[]) {
    const s = selection();
    if (!editable || !s) return;
    next = null;
    typing = '';
    run(() => {
      const at = collapsed() ? { ...s.a } : cutSelection()!;
      const used = new Set([...paragraphsOf(model).values()].flatMap((p) => p.inlines.flatMap((i) => (i.type === 'image' && i.keep ? [JSON.stringify(i.keep)] : []))));
      const celled = !!find(model, at.id)!.table;
      const made = pieces.map((p) => ({ block: fresh(p.block, used, celled), whole: p.whole }));
      /** A whole paragraph put into an empty one is what it was: a heading, an item of a list. */
      const dress = (to: Paragraph, from: { block: Block; whole: boolean }) => {
        const b = from.block as Paragraph;
        if (!from.whole || total(to)) return;
        Object.assign(to, { heading: b.heading, align: b.align, list: listless(to.id) ? null : b.list });
        if (b.keep) to.keep = { ...b.keep, sect: to.keep?.sect ?? '', starts: to.keep?.starts ?? false, before: to.keep?.before ?? '', after: to.keep?.after ?? '' };
      };
      const size = (b: Block) => total(b as Paragraph);
      const head = paragraphAt(at.id);
      if (made.length === 1 && made[0].block.type === 'paragraph') {
        const one = made[0].block;
        dress(head, made[0]);
        let offset = at.offset;
        for (const piece of one.inlines) { insert(model, head.id, offset, piece); offset += length(piece); }
        return { id: head.id, offset };
      }
      const tail = split(model, at.id, at.offset);
      const first = made[0].block.type === 'paragraph' ? made[0] : undefined;
      const end = made.length > 1 && made[made.length - 1].block.type === 'paragraph' ? made[made.length - 1] : undefined;
      if (first) { dress(head, first); head.inlines.push(...(first.block as Paragraph).inlines); }
      let after = head.id;
      for (const m of made.slice(first ? 1 : 0, end ? -1 : undefined)) { insertAfter(model, after, m.block); after = m.block.id; }
      let offset = 0;
      if (end) {
        offset = size(end.block);
        dress(tail, end);
        // Only the break before a paragraph went with the copy: what follows it is that paragraph again.
        if (!offset && total(tail)) { const b = end.block as Paragraph; Object.assign(tail, { heading: b.heading, align: b.align, list: listless(tail.id) ? null : b.list }); }
        tail.inlines.unshift(...(end.block as Paragraph).inlines);
      }
      // A table put at the start of an empty line does not leave that line above it.
      const here = find(model, head.id)!;
      if (!first && !head.inlines.length && !head.keep?.sect && !head.keep?.starts) drop(model, here.list, here.index);
      return { id: tail.id, offset };
    }, true);
  }
  /** Pastes words; what this document itself put on the clipboard comes back as it was. */
  function paste(text: string, id?: string) {
    if (clip && (id !== undefined ? id === clip.id : !!text && text.replace(/\r\n?/g, '\n') === clip.text)) return putBack(clip.pieces);
    typing = '';
    words(text.replace(/\uFFFC/g, ''));
    typing = '';
  }
  function copy(data: DataTransfer) {
    const pieces = fragment();
    // A picture alone has no words, and an empty clipboard could not say that something is on it.
    const text = copied() || (pieces.length ? OTHER : '');
    clip = { id: `${Date.now()}.${Math.random().toString(36).slice(2)}`, text, pieces };
    data.setData(CLIP, clip.id);
    data.setData('text/plain', text);
  }

  /** The words of the selection, a line for each paragraph. */
  const copied = () => { const all = paragraphsOf(model); return touched().map((t) => {
    let sum = 0;
    return all.get(t.id)!.inlines.map((i) => {
      const from = sum;
      sum += length(i);
      if (i.type === 'text') return i.text.slice(Math.max(0, t.from - from), Math.max(0, t.to - from));
      if (sum <= t.from || from >= t.to) return '';
      return i.type === 'tab' ? '\t' : i.type === 'break' ? '\n' : i.type === 'kept' ? i.text : '';
    }).join('');
  }).join('\n'); };

  /** OpenDocument reads a list inside a table cell only as a kept part, so none is made there. */
  const listless = (id: number) => model.kind === 'odt' && !!find(model, id)?.table;

  /** The caret for a table whose row or column with the caret in it was taken out: the cell that stands there now. */
  function beside(table: Table, row: number, column: number): Point | undefined {
    const at = selection()?.a;
    if (at && find(model, at.id)) return;
    const rows = seen(table);
    // A row of nothing but the lower parts of tall cells has no cell of its own, so the one above is looked at too.
    for (let r = Math.min(row, rows.length - 1); r >= 0; r--) {
      const open = rows[r].flatMap(({ cell, hidden }) => { const p = hidden ? undefined : cell?.blocks.find((b) => b.type === 'paragraph'); return p ? [{ p, x: gridColumn(table, r, table.rows[r].cells.indexOf(cell!)) }] : []; });
      const hit = open.filter((c) => c.x <= column).pop() ?? open[0];
      if (hit) return { id: hit.p.id, offset: 0 };
    }
  }
  const tableAt = (): { table: Table; row: number; column: number } | null => {
    const s = selection(), hit = s && find(model, s.a.id);
    return hit?.table ? { table: hit.table, row: hit.row, column: gridColumn(hit.table, hit.row, hit.cell) } : null;
  };
  const step = (from: State[], to: State[]) => {
    const was = editable ? from.pop() : undefined;
    if (!was) return;
    to.push(state());
    model.blocks = was.blocks;
    typing = '';
    draw();
    next = null;
    const at = was.at;
    if (at && find(model, at.a.id) && find(model, at.b.id)) place(at.a.id, at.a.offset, at.b);
    changed();
  };

  // ---- Finding and replacing ----
  const shownText = (i: Inline) => (i.type === 'text' ? i.text : i.type === 'tab' ? '\t' : i.type === 'break' ? '\n' : i.type === 'image' ? OTHER : '');
  const texts = (): Found[] => { const all = paragraphsOf(model); return order().map((id) => ({ id, text: all.get(id)!.inlines.map(shownText).join('') })); };
  /** The places in a paragraph of a stretch of the searched words. */
  function stretch(p: Paragraph, from: number, to: number): [number, number] {
    const at = (index: number) => {
      let seenSoFar = 0, offset = 0;
      for (const i of p.inlines) {
        const n = shownText(i).length;
        if (index < seenSoFar + n) return offset + index - seenSoFar;
        seenSoFar += n;
        offset += length(i);
      }
      return offset;
    };
    return [at(from), at(to - 1) + 1];
  }
  const painted = () => (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  function unmark() {
    painted()?.delete('dx-find');
    painted()?.delete('dx-find-now');
    page.querySelector('[data-found]')?.removeAttribute('data-found');
    found = undefined;
  }
  function mark(hits: Place[], current: number, reveal = false) {
    unmark();
    const store = painted(), Paint = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    const all = paragraphsOf(model), others: Range[] = [];
    hits.forEach((hit, n) => {
      const box = node(hit.id), p = all.get(hit.id);
      if (!box || !p) return;
      if (n === current) {
        box.setAttribute('data-found', '');
        if (reveal) { box.scrollIntoView?.({ block: 'center', inline: 'nearest' }); shownAt = whereNow(); pressedSince = false; }
      }
      if (n !== current && (!store || !Paint)) return;
      const [a, b] = stretch(p, hit.from, hit.to), range = document.createRange();
      range.setStart(...spot(box, a));
      range.setEnd(...spot(box, b));
      if (n === current) found = range;
      if (!store || !Paint) return;
      if (n === current) store.set('dx-find-now', new Paint(range)); else others.push(range);
    });
    if (store && Paint && others.length) store.set('dx-find', new Paint(...others));
  }
  function replaceAll(edits: (Place & { text: string })[]) {
    if (!editable || !edits.length) return;
    unmark();
    const was = state();
    const all = paragraphsOf(model);
    // The person stays at the same words, wherever those are afterwards.
    const from0 = was.at, moved = from0 && { a: { ...from0.a }, b: { ...from0.b } };
    // From the end, so the places in front stay where they were.
    try { for (const edit of [...edits].sort((a, b) => (a.id === b.id ? b.from - a.from : 0))) {
      const p = all.get(edit.id);
      if (!p) continue;
      const [from, to] = stretch(p, edit.from, edit.to), like = letterAt(p, from);
      remove(model, p, from, to);
      let offset = from;
      for (const piece of edit.text.split(/([\t\n])/)) {
        if (!piece) continue;
        if (piece === '\t') insert(model, p.id, offset, { type: 'tab' });
        else if (piece === '\n') insert(model, p.id, offset, { type: 'break', page: false });
        else type({ id: p.id, offset }, piece, like);
        offset += piece.length;
      }
      if (moved) for (const [q, old] of [[moved.a, from0!.a.offset], [moved.b, from0!.b.offset]] as const) if (q.id === p.id) q.offset = to <= old ? q.offset + offset - to : from < old ? offset : q.offset;
    } } catch (e) { return takeBack(was, e); }
    const wrong = edits.reduce((n, e) => n + e.text.length, 0) > LARGE ? options.check?.(model) : undefined;
    if (wrong) { model.blocks = was.blocks; typing = ''; draw(was.at?.a); options.say?.(wrong); return; }
    remember(was);
    getSelection()?.removeAllRanges();
    const first = { id: edits[0].id, offset: 0 };
    last = moved ?? { a: first, b: first };
    draw();
    changed();
  }

  function current(): Current | null {
    const s = selection();
    if (!s) return null;
    const p = paragraphAt(s.a.id);
    // A selection shows its first letter, a caret the one before it.
    const t = (collapsed() ? undefined : letterAt(p, s.a.offset)) ?? letterAt(p, Math.max(0, s.a.offset - 1));
    const { type: _, text: __, keep: ___, ...look } = (t ?? {}) as Text;
    return { selected: !collapsed(), look: { ...look, ...waiting() }, paragraph: { heading: p.heading, align: p.align, pageBreakBefore: p.pageBreakBefore, list: p.list }, table: !!tableAt() };
  }

  const editor: Editor = {
    hold,
    current,
    history: () => ({ undo: past.length > 0, redo: future.length > 0 }),
    format: (change) => {
      if (!collapsed()) return run(() => {
        const all = touched(), paras = paragraphsOf(model);
        for (const t of all) format(model, paras.get(t.id)!, t.from, t.to, change);
      });
      // With only a caret there are no words to change yet: the look waits for them.
      const s = selection();
      if (!editable || !s || 'link' in change) return;
      next = { at: { ...s.a }, look: { ...waiting(), ...change } };
      // Chosen with the keyboard the button had the focus; the words it is for are typed in the page.
      enter();
      options.onLook?.();
    },
    toggle: (what) => {
      const script = what === 'superscript' ? 'super' : what === 'subscript' ? 'sub' : undefined;
      if (collapsed()) {
        const now = current()?.look;
        if (now) editor.format(script ? { script: now.script === script ? 'none' : script } : { [what]: !now[what as 'bold'] });
        return;
      }
      const has = (i: Text) => (script ? i.script === script : !!i[what as 'bold']);
      const stretches = touched(), paras = paragraphsOf(model);
      const on = stretches.every((t) => {
        let at = 0;
        return paras.get(t.id)!.inlines.every((i) => { const from = at; at += length(i); return i.type !== 'text' || at <= t.from || from >= t.to || has(i); });
      });
      editor.format(script ? { script: on ? 'none' : script } : { [what]: !on });
    },
    paragraph: (props) => run(() => { const all = touched(); if (!all.length) return false; const paras = paragraphsOf(model); for (const t of all) {
      const p = paras.get(t.id)!;
      // A list that stays of its kind keeps the way the file writes it.
      const list = props.list && p.list && props.list.kind === p.list.kind ? { ...p.list, ...props.list } : undefined;
      if (list && list.level !== p.list!.level) delete list.indent;
      const was = p.list;
      Object.assign(p, props, list && { list });
      // See `listless`: a list put into an OpenDocument table would not open again as words that can be edited.
      if (props.list && listless(p.id)) p.list = was;
    } }),
    link: (href) => {
      if (href && !safeLink(href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
      if (!collapsed()) return editor.format({ link: href });
      // With the caret inside a link, the whole of that link is meant.
      const s = selection();
      if (!s) return;
      const p = paragraphAt(s.a.id), ends: number[] = [0];
      for (const i of p.inlines) ends.push(ends[ends.length - 1] + length(i));
      let a = p.inlines.findIndex((_, n) => s.a.offset > ends[n] && s.a.offset <= ends[n + 1]);
      const link = p.inlines[a]?.link;
      if (!link) return;
      let b = a;
      while (p.inlines[a - 1]?.link === link) a--;
      while (p.inlines[b + 1]?.link === link) b++;
      run(() => { format(model, p.id, ends[a], ends[b + 1], { link: href }); return s.a; });
    },
    picture: (data, alt = '') => {
      const info = sniff(data);
      if (!info) throw new DocError('Only PNG, JPEG, GIF, BMP and WebP pictures can be put in.', '只可以放 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
      const scale = Math.min(1, 600 / info.width);
      run(() => {
        const at = cutSelection();
        if (at) insert(model, at.id, at.offset, { type: 'image', data, mime: info.mime, width: Math.round(info.width * scale), height: Math.round(info.height * scale), alt });
        return at && { id: at.id, offset: at.offset + 1 };
      }, true);
    },
    table: (rows, cols) => run(() => {
      // See the note on the Table action: rich text keeps no table that could be edited again.
      if (model.kind === 'rtf') return false;
      const s = selection(), id = s?.a.id ?? model.blocks[model.blocks.length - 1]?.id ?? 0;
      const table = newTable(model, rows, cols), after = paragraph(model);
      insertAfter(model, id, table);
      insertAfter(model, table.id, after);
      return { id: table.rows[0].cells[0].blocks[0].id, offset: 0 };
    }),
    pageBreak: () => run(() => {
      const at = cutSelection();
      if (!at) return false;
      const next = split(model, at.id, at.offset);
      next.pageBreakBefore = true;
      return { id: next.id, offset: 0 };
    }),
    row: (how) => { const t = tableAt(); if (t) run(() => { if (how === 'add') addRow(model, t.table, t.row); else { removeRow(t.table, t.row); return beside(t.table, t.row, t.column); } }); },
    column: (how) => { const t = tableAt(); if (t) run(() => { if (how === 'add') addColumn(model, t.table, t.column); else { removeColumn(t.table, t.column); return beside(t.table, t.row, t.column); } }); },
    words: (text) => { typing = ''; words(text); typing = ''; },
    paste: (text) => paste(text),
    texts,
    mark,
    replace: replaceAll,
    undo: () => step(past, future),
    redo: () => step(future, past),
    settle: () => settle(true),
    written,
    where: () => found?.getBoundingClientRect?.(),
    enter: (at) => {
      settle();
      const p = at && !pressedSince && whereNow() === shownAt && paragraphsOf(model).get(at.id);
      if (p) return place(p.id, stretch(p, at.from, at.to)[1]);
      enter();
    },
    near: (x, y) => {
      const s = getSelection();
      // A selection pulled out into the margin is the person's own.
      if (composing || (s?.rangeCount && !s.isCollapsed && page.contains(s.anchorNode))) return;
      settle();
      const gap = (from: number, to: number, at: number) => Math.max(from - at, at - to, 0);
      let best: HTMLElement | undefined, least = Infinity;
      for (const box of shown()) { const r = box.getBoundingClientRect(), far = gap(r.top, r.bottom, y) * 10_000 + gap(r.left, r.right, x); if (far <= least) { best = box; least = far; } }
      if (!best) return;
      const r = best.getBoundingClientRect(), size = parseFloat(getComputedStyle(best).fontSize) || 16, para = paragraphAt(Number(best.dataset.id)), end = total(para);
      // Under the last line is the end of the words.
      if (y > r.bottom) return place(para.id, end);
      const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
      const px = Math.max(r.left + 1, Math.min(r.right - 1, x)), py = Math.max(r.top + Math.min(size / 2, r.height / 2), Math.min(r.bottom - Math.min(size / 2, r.height / 2), y));
      const found = doc.caretPositionFromPoint?.(px, py), range = found ? null : doc.caretRangeFromPoint?.(px, py), on = found?.offsetNode ?? range?.startContainer;
      const at = on && best.contains(on) ? point(on, found ? found.offset : range!.startOffset) : null;
      place(para.id, at?.id === para.id ? at.offset : x < r.left ? 0 : end);
    },
    // Removing the page takes the focus from it, and nothing is to be read by then.
    destroy: () => { composing = false; waits = []; unmark(); document.removeEventListener('selectionchange', watch); page.remove(); past = future = []; },
  };

  // A word still being composed is in the document before anything is done to it: drawing the page again would lose it.
  for (const name of ['format', 'toggle', 'paragraph', 'link', 'picture', 'table', 'pageBreak', 'row', 'column', 'words', 'paste', 'replace', 'undo', 'redo'] as const) {
    const work = editor[name] as (...a: unknown[]) => void;
    (editor as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => { settle(); work(...a); };
  }

  const watch = () => { const s = selection(); if (next && s && (s.a.id !== next.at.id || s.a.offset !== next.at.offset || s.b.id !== next.at.id || s.b.offset !== next.at.offset)) next = null; };

  /** Tab: the next cell of a table, a list item in or out, or a tab among the words. False leaves the key alone. */
  function tab(back: boolean): boolean {
    const s = selection();
    if (!s) return false;
    const hit = find(model, s.a.id)!, box = node(s.a.id), td = box?.closest('td');
    if (hit.table && td) {
      const table = td.closest('table')!, cells = Array.from(table.querySelectorAll('td')).filter((c) => c.closest('table') === table && !c.hidden && c.querySelector(PARA));
      const to = cells[cells.indexOf(td) + (back ? -1 : 1)];
      if (to) {
        const last = Array.from(to.querySelectorAll<HTMLElement>(PARA)).pop()!, id = Number(last.dataset.id);
        next = null;
        place(id, total(paragraphAt(id)));
        return true;
      }
      if (back) return false;
      run(() => {
        addRow(model, hit.table!, hit.row);
        const first = hit.table!.rows[hit.row + 1]?.cells[0]?.blocks.find((b) => b.type === 'paragraph');
        return first ? { id: first.id, offset: 0 } : s.a;
      });
      return true;
    }
    const p = hit.block as Paragraph;
    if (p.list && collapsed() && !s.a.offset) {
      if (back && !p.list.level) return false;
      editor.paragraph({ list: { kind: p.list.kind, level: Math.max(0, Math.min(8, p.list.level + (back ? -1 : 1))) } });
      return true;
    }
    if (back) return false;
    run(() => { const at = cutSelection()!; insert(model, at.id, at.offset, { type: 'tab' }); return { id: at.id, offset: at.offset + 1 }; });
    return true;
  }
  if (editable) {
    document.addEventListener('selectionchange', watch);
    page.addEventListener('beforeinput', beforeinput as EventListener);
    // Tab is used for the words, so Esc first lets the next Tab leave the page, for a keyboard alone.
    let leaving = false;
    page.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { leaving = true; return; }
      if (e.key === 'Shift') return;
      const left = leaving;
      leaving = false;
      if (e.key === 'Tab' && !left && !e.isComposing && !e.ctrlKey && !e.altKey && !e.metaKey && tab(e.shiftKey)) e.preventDefault();
    });
    // The browser's own undo forgets what was drawn again, so the keys go to this editor's history.
    page.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey || !['z', 'y', '.', ','].includes(key)) return;
      e.preventDefault();
      // Raised and lowered letters, with the keys other editors use for them.
      if (key === '.' || key === ',') editor.toggle(key === '.' ? 'superscript' : 'subscript');
      else if (key === 'y' || e.shiftKey) editor.redo(); else editor.undo();
    });
    let before: State | null = null, over: Text | undefined, begun: { at: Point; look: Look } | null = null, writing = 0;
    page.addEventListener('compositionstart', () => {
      selection();
      const was = state(), look = waiting();
      begun = look ? { at: { ...selection()!.a }, look } : null;
      // Words over a selection: it is taken out first, so the input method starts in one paragraph.
      over = collapsed() ? undefined : first();
      if (!collapsed()) { try { draw(cutSelection()); } catch (e) { takeBack(was, e); } }
      before = was;
      writing = selection()?.a.id ?? 0;
      composing = true;
    });
    /** The paragraph the browser wrote in. */
    const boxOf = (target: EventTarget | null) => {
      const s = getSelection(), here = s?.anchorNode && (s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : (s.anchorNode as Element));
      return (target as HTMLElement).closest<HTMLElement>(PARA) ?? (here && page.contains(here) ? here.closest<HTMLElement>(PARA) : null);
    };
    const redrawn = (id: number) => { const box = node(id); box?.replaceWith(paragraphNode(paragraphAt(id), box.getAttribute('data-number') ?? '')); };
    /** Reads a paragraph back from the page and draws it again with the caret where it was. */
    const taken = (box: HTMLElement, like?: Text) => {
      const caret = caretIn(box), differs = read(box, caret, like);
      redrawn(Number(box.dataset.id));
      if (caret) stay(caret);
      return { caret, differs };
    };
    const caretIn = (box: HTMLElement) => { const s = getSelection(); return s?.rangeCount && box.contains(s.anchorNode) ? point(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset) : null; };
    /** Takes in the word so far and leaves the page alone, where the input method goes on writing. So it counts as unsaved. */
    const heard = (box: HTMLElement) => {
      if (!read(box, caretIn(box), over)) return;
      if (before) remember(before);
      before = null;
      changed();
    };
    // The one end of a composition, whether the input method says it or the page is left first: no end may ever come
    // then, and what is typed afterwards must not go unread. A page that was left is only read: drawing it again
    // would move the selection, and with it the focus, away from where the person went.
    settle = (left = false) => {
      if (!composing) return;
      composing = false;
      if (before) remember(before);
      before = null;
      const box = node(writing);
      if (box) {
        const end = left ? caretIn(box) : taken(box, over).caret;
        if (left) { read(box, end, over); if (end) last = { a: end, b: end }; }
        if (begun && end && end.id === begun.at.id && end.offset > begun.at.offset) {
          format(model, begun.at.id, begun.at.offset, end.offset, begun.look);
          redrawn(end.id);
          if (!left) stay(end);
        }
        changed();
      } else if (!left) draw(last?.a);
      over = undefined;
      begun = next = null;
      wordOver();
    };
    page.addEventListener('compositionend', (e) => {
      if (composing) return settle();
      // Taken in before its end: what the input method wrote after that is read now.
      const box = boxOf(e.target);
      if (box && taken(box).differs) changed();
    });
    // Where the person was is kept when the page is left, and is where they are when it has the focus again: a browser
    // puts the caret at the start. A press on the page itself says another place.
    let pressed = false;
    page.addEventListener('pointerdown', () => { pressed = true; });
    page.addEventListener('pointercancel', () => { pressed = false; });
    page.addEventListener('blur', () => { pressed = false; settle(true); selection(); });
    page.addEventListener('focus', () => {
      const by = pressed;
      pressed = false;
      if (!by && !placing) again();
    });
    // Anything the browser changed by itself after all is read back too.
    page.addEventListener('input', (e) => {
      const i = e as InputEvent;
      const box = boxOf(e.target);
      if (!box) return;
      if (composing || i.isComposing || i.inputType?.includes('Composition')) return heard(box);
      taken(box);
      changed();
    });
    page.addEventListener('paste', (e) => { e.preventDefault(); const data = e.clipboardData; paste(data?.getData('text/plain') ?? '', data?.getData(CLIP) ?? ''); });
    page.addEventListener('cut', (e) => {
      e.preventDefault();
      if (collapsed() || !e.clipboardData) return;
      copy(e.clipboardData);
      run(() => cutSelection());
    });
    // Dragging words about would delete them in one place without putting them in the other.
    page.addEventListener('dragstart', (e) => e.preventDefault());
    // Words dragged in from elsewhere go where they are let go, as pasted words would.
    page.addEventListener('drop', (e) => {
      e.preventDefault();
      const text = e.dataTransfer?.getData('text/plain');
      if (!text) return;
      const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
      const found = doc.caretPositionFromPoint?.(e.clientX, e.clientY), range = found ? null : doc.caretRangeFromPoint?.(e.clientX, e.clientY);
      const at = found ? point(found.offsetNode, found.offset) : range ? point(range.startContainer, range.startOffset) : null;
      if (at) { last = { a: at, b: at }; getSelection()?.removeAllRanges(); }
      words(text);
    });
    // The browser puts no caret in a part that cannot be changed, so a press on one goes to the side of it that is nearer.
    page.addEventListener('click', (e) => {
      const part = (e.target as HTMLElement).closest<HTMLElement>('[contenteditable=false]'), s = getSelection();
      if (!part || !page.contains(part) || e.button || e.shiftKey || composing || (s?.rangeCount && !s.isCollapsed)) return;
      const inline = part.dataset.atom !== undefined, rects = Array.from(part.getClientRects()), r = rects.find((x) => e.clientY >= x.top && e.clientY <= x.bottom) ?? part.getBoundingClientRect();
      const after = inline || part.tagName === 'TD' ? (e.clientX > (r.left + r.right) / 2) !== (getComputedStyle(part).direction === 'rtl') : e.clientY > (r.top + r.bottom) / 2;
      const at = point(part.parentNode!, Array.prototype.indexOf.call(part.parentNode!.childNodes, part) + (after ? 1 : 0), !inline && !after);
      if (at) place(at.id, at.offset);
    });
  }
  page.addEventListener('copy', (e) => {
    if (collapsed() || !e.clipboardData) return;
    e.preventDefault();
    copy(e.clipboardData);
  });
  page.addEventListener('click', (e) => { pressedSince = true; if ((e.target as HTMLElement).closest('a')) e.preventDefault(); });
  if (!model.blocks.some((b) => b.type === 'paragraph') && editable) model.blocks.push(paragraph(model));
  sheet();
  draw();
  host.append(page);
  return editor;
}
