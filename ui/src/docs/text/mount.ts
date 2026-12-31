// The plain editor: the document's blocks on one editable page, with commands for a toolbar to call. It builds the
// page node by node, so nothing in a file is ever read as HTML, links are never followed and nothing is fetched.
// The model is the truth: every change the browser asks for is made there and drawn again. Only the words of an input
// method are typed by the browser itself, and read back when they are done.
import { tp } from '../../i18n';
import { encodeBase64 } from '../../tools/bytes';
import { Block, DocModel, Inline, Look, Paragraph, Table, Text, addColumn, addRow, find, format, gridColumn, insert, insertAfter, join, length, newTable, paragraph, remove, removeColumn, removeRow, safeLink, split } from './model';
import { sniff } from './picture';
import { DocError } from './limits';

export interface Options { onChange?: (model: DocModel) => void; readOnly?: boolean }
type Props = Partial<Pick<Paragraph, 'heading' | 'list' | 'align' | 'pageBreakBefore'>>;
export interface Editor {
  format(change: Look & { link?: string }): void;
  toggle(what: 'bold' | 'italic' | 'underline' | 'strike'): void;
  paragraph(props: Props): void;
  link(href: string): void;
  picture(data: Uint8Array, alt?: string): void;
  table(rows: number, cols: number): void;
  pageBreak(): void;
  row(how: 'add' | 'remove'): void;
  column(how: 'add' | 'remove'): void;
  undo(): void;
  redo(): void;
  destroy(): void;
}

const labels = (): Record<string, string> => ({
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
const clone = <T>(v: T): T => (Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' && !(v instanceof Uint8Array) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v) as T;
const alike = (a: Inline, b: Inline) => a.type === 'text' && b.type === 'text' && JSON.stringify({ ...a, text: '' }) === JSON.stringify({ ...b, text: '' });

const PARA = 'p[data-id],h1[data-id],h2[data-id],h3[data-id],h4[data-id],h5[data-id],h6[data-id]';
interface Point { id: number; offset: number }
/** A list's number or bullet is drawn by the style sheet, so it is never text the caret or a copy can reach. */
function sheet() {
  if (document.getElementById('doc-text-style')) return;
  const style = el('style', { id: 'doc-text-style' });
  style.textContent = '.doc-text [data-number]::before{content:attr(data-number)}';
  document.head.append(style);
}
const graphemes = (t: string): string[] => (Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(t), (x) => x.segment) : Array.from(t));

export function mount(host: HTMLElement, model: DocModel, options: Options = {}): Editor {
  const page = el('div', { class: 'doc-text' });
  const editable = !options.readOnly;
  if (editable) { page.setAttribute('contenteditable', 'true'); page.style.outline = 'none'; }
  interface State { blocks: Block[]; at: { a: Point; b: Point } | null }
  let past: State[] = [], future: State[] = [], typing = '', typedAt = 0, composing = false;
  let last: { a: Point; b: Point } | null = null;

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
    else if (i.type === 'image' && i.data) node = el('img', { ...at, 'data-atom': '', src: `data:${i.mime};base64,${encodeBase64(i.data)}`, alt: i.alt, width: String(i.width), height: String(i.height), style: 'max-width:100%;height:auto' });
    else if (i.type === 'image') { node = el('span', { ...at, contenteditable: 'false', 'data-atom': '', class: 'doc-kept', ...(i.remote && { title: i.remote }) }); node.textContent = `[${tp('Picture not loaded', '圖片冇載入')}${i.alt ? `: ${i.alt}` : ''}]`; }
    else {
      const label = labels()[i.label] ?? '';
      node = el('span', { ...at, contenteditable: 'false', 'data-atom': '', class: 'doc-kept', ...(label && { title: label }) });
      node.textContent = i.text || (label && `[${label}]`);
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
    // A link is shown, never followed.
    if (i.link) { node.classList.add('doc-link'); node.title = i.link; if (!lines) s.textDecoration = 'underline'; }
    return node;
  }

  function paragraphNode(p: Paragraph, mark: string): HTMLElement {
    const node = el(p.heading ? (`h${p.heading}` as 'h1') : 'p', { 'data-id': String(p.id), style: 'white-space:pre-wrap;min-height:1.4em' });
    if (p.align) node.style.textAlign = p.align;
    if (p.pageBreakBefore) node.style.borderTop = '2px dashed';
    if (p.list) {
      node.style.marginInlineStart = `${(p.list.level + 1) * 24}px`;
      node.setAttribute('data-number', mark);
    }
    p.inlines.forEach((i, n) => node.append(inlineNode(i, n)));
    // Something for the caret to stand in: after nothing, after a picture, or on the line a break opens.
    const end = p.inlines[p.inlines.length - 1];
    if (end?.type !== 'text') node.append(el('br', { 'data-fill': '' }));
    return node;
  }

  function blockNodes(blocks: Block[]): Node[] {
    const numbers: number[] = [];
    return blocks.map((b) => {
      if (b.type === 'paragraph') {
        if (!b.list) { numbers.length = 0; return paragraphNode(b, ''); }
        numbers.length = b.list.level + 1;
        numbers[b.list.level] = (numbers[b.list.level] ?? 0) + 1;
        return paragraphNode(b, b.list.kind === 'bullet' ? '• ' : `${numbers[b.list.level]}. `);
      }
      numbers.length = 0;
      if (b.type === 'kept') {
        const node = el('div', { 'data-id': String(b.id), class: 'doc-kept', contenteditable: 'false' });
        const label = labels()[b.label] ?? '';
        node.hidden = !label && !b.text;
        node.textContent = b.text || (label && `[${label}]`);
        return node;
      }
      const table = el('table', { 'data-id': String(b.id), style: 'border-collapse:collapse;width:100%' });
      const body = table.appendChild(el('tbody'));
      for (const row of b.rows) {
        const tr = body.appendChild(el('tr'));
        for (const cell of row.cells) tr.appendChild(el('td', { style: 'border:1px solid;padding:4px;vertical-align:top' })).append(...blockNodes(cell.blocks));
      }
      return table;
    });
  }

  const node = (id: number) => page.querySelector<HTMLElement>(`[data-id="${id}"]`);
  function draw(caret?: Point | null) {
    page.replaceChildren(...blockNodes(model.blocks));
    if (caret) place(caret.id, caret.offset);
  }
  /** Draws one paragraph again, for a change that leaves the rest of the page as it is. */
  function refresh(caret: Point) {
    const box = node(caret.id);
    if (!box) return draw(caret);
    box.replaceWith(paragraphNode(paragraphAt(caret.id), box.getAttribute('data-number') ?? ''));
    place(caret.id, caret.offset);
  }

  /** The node and offset in the page of a place in a paragraph. */
  function spot(box: HTMLElement, offset: number): [Node, number] {
    let left = offset;
    for (const child of Array.from(box.children) as HTMLElement[]) {
      if (child.dataset.i === undefined) continue;
      const text = child.dataset.atom === undefined ? child.firstChild : null, size = text ? text.textContent!.length : 1;
      if (left <= size && text) return [text, left];
      if (!text && left === 0) return [box, Array.prototype.indexOf.call(box.childNodes, child)];
      left -= size;
    }
    const fill = box.querySelector(':scope > br[data-fill]');
    return [box, fill ? Array.prototype.indexOf.call(box.childNodes, fill) : box.childNodes.length];
  }
  /** Puts the caret at a place, or selects from it to `to`. */
  function place(id: number, offset: number, to: Point = { id, offset }) {
    const box = node(id), end = node(to.id);
    if (!box || !end) return;
    page.focus({ preventScroll: true });
    getSelection()?.removeAllRanges();
    getSelection()?.setBaseAndExtent(...spot(box, offset), ...spot(end, to.offset));
    box.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    last = { a: { id, offset }, b: to };
  }

  const counted = (n: Node): number => {
    if (n.nodeType === 3) return n.textContent!.length;
    const e = n as HTMLElement;
    if (e.dataset?.atom !== undefined) return 1;
    return Array.from(n.childNodes).reduce((sum, c) => sum + counted(c), 0);
  };
  /** A place in the page as a paragraph and a count into it. A place between paragraphs goes to the one on that side. */
  function point(container: Node, offset: number, end = false): Point | null {
    if (!page.contains(container)) return null;
    const e = container.nodeType === 3 ? container.parentElement : (container as HTMLElement);
    const range = document.createRange();
    const box = e?.closest<HTMLElement>(PARA);
    if (box && page.contains(box)) {
      range.setStart(box, 0);
      range.setEnd(container, offset);
      return { id: Number(box.dataset.id), offset: counted(range.cloneContents()) };
    }
    const boxes = Array.from(page.querySelectorAll<HTMLElement>(PARA));
    if (!boxes.length) return null;
    range.setStart(container, offset);
    range.collapse(true);
    const next = boxes.findIndex((x) => range.comparePoint(x, 0) >= 0);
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
  const paragraphAt = (id: number) => find(model, id)!.block as Paragraph;
  const total = (p: Paragraph) => p.inlines.reduce((n, i) => n + length(i), 0);

  const order = () => Array.from(page.querySelectorAll<HTMLElement>(PARA), (e) => Number(e.dataset.id));
  /** Every paragraph the selection touches, with the stretch of it that is selected. */
  function touched(): { id: number; from: number; to: number }[] {
    const s = selection();
    if (!s) return [];
    if (s.a.id === s.b.id) return [{ id: s.a.id, from: s.a.offset, to: s.b.offset }];
    const ids = order();
    return ids.slice(ids.indexOf(s.a.id), ids.indexOf(s.b.id) + 1).map((id) => ({ id, from: id === s.a.id ? s.a.offset : 0, to: id === s.b.id ? s.b.offset : total(paragraphAt(id)) }));
  }
  const collapsed = () => { const s = selection(); return !s || (s.a.id === s.b.id && s.a.offset === s.b.offset); };

  const inside = (t: Table): number[] => t.rows.flatMap((r) => r.cells.flatMap((c) => c.blocks.flatMap((b) => (b.type === 'paragraph' ? [b.id] : b.type === 'table' ? inside(b) : []))));
  /** Takes out the tables that the selection covers from end to end. */
  function dropTables(list: Block[], all: ReturnType<typeof touched>, whole: number) {
    const ids = new Set(all.map((t) => t.id)), a = all[0], z = all[all.length - 1];
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (b.type !== 'table') continue;
      const own = inside(b), hasA = own.includes(a.id), hasB = own.includes(z.id);
      const covered = own.length && own.every((id) => ids.has(id)) && !(hasA && hasB)
        && (!hasA || (own[0] === a.id && a.from === 0)) && (!hasB || (own[own.length - 1] === z.id && z.to === whole));
      if (covered) list.splice(i, 1); else for (const r of b.rows) for (const c of r.cells) dropTables(c.blocks, all, whole);
    }
  }

  /** Takes the selected words out and gives the place left behind. */
  function cutSelection(): Point | null {
    const all = touched();
    if (!all.length) return null;
    const a = all[0], z = all[all.length - 1], whole = total(paragraphAt(z.id));
    for (const t of all) if (t.to > t.from) remove(model, t.id, t.from, t.to);
    if (all.length === 1) return { id: a.id, offset: a.from };
    dropTables(model.blocks, all, whole);
    let at: Point | null = find(model, a.id) ? { id: a.id, offset: a.from } : null;
    const left = all.map((t) => t.id).filter((id) => find(model, id));
    let held = left[0];
    for (const id of left.slice(1)) {
      const up = find(model, held)!, down = find(model, id)!;
      const joined = up.list === down.list && down.index === up.index + 1 ? join(model, id) : null;
      if (!joined) { held = id; continue; }
      // An empty paragraph above goes, and the caret goes on with the one that stayed.
      if (joined.id === id && at?.id === held) at = { id, offset: 0 };
      held = joined.id;
    }
    if (!model.blocks.some((b) => b.type === 'paragraph') && !left.length) model.blocks.push(paragraph(model));
    return at ?? (left.length ? { id: left[0], offset: 0 } : { id: model.blocks.find((b) => b.type === 'paragraph')!.id, offset: 0 });
  }

  /** Makes a change that can be undone. `work` gives the new place of the caret, or false when it did nothing. */
  function run(work: () => Point | null | void | false) {
    if (!editable) return;
    const was = state();
    const caret = work();
    if (caret === false) return;
    remember(was);
    draw(caret ?? was.at?.a);
    changed();
  }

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
    // Words typed just past the end of a link are not part of it.
    const past = !!piece?.link && (piece === here ? end && next?.link !== piece.link : here?.link !== piece.link);
    if (piece && !past && (!like || alike(piece, like))) {
      const inner = piece === here ? at.offset - sum : 0;
      piece.text = piece.text.slice(0, inner) + line + piece.text.slice(inner);
    } else {
      const made: Text = { ...(like ?? piece), type: 'text', text: line };
      if (past && !like) delete made.link;
      insert(model, at.id, at.offset, made);
    }
  }
  /** The look of the first selected letter, which words typed over a selection take. */
  function first(): Text | undefined {
    const t = touched()[0];
    if (!t) return;
    let sum = 0;
    for (const i of paragraphAt(t.id).inlines) { if (i.type === 'text' && t.from >= sum && t.from < sum + i.text.length) return { ...i }; sum += length(i); }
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
    const like = plain ? undefined : first();
    const work = () => {
      let at = plain ? { ...s.a } : cutSelection()!;
      lines.forEach((line, n) => {
        if (n) at = { id: split(model, at.id, at.offset).id, offset: 0 };
        if (!line) return;
        type(at, line, like);
        at = { id: at.id, offset: at.offset + line.length };
      });
      return at;
    };
    if (!plain || lines.length > 1) return run(work);
    // Plain typing: one step of undo for a burst of letters, and only its own paragraph drawn again.
    const burst = typing === `${s.a.id}` && Date.now() - typedAt < 1000;
    if (!burst) remember(state());
    typing = `${s.a.id}`;
    typedAt = Date.now();
    future = [];
    refresh(work());
    changed();
  }

  /** Backspace or Delete with nothing selected: one letter or thing, stepping over marks that must stay. */
  function erase(back: boolean, whole?: { from: number; to: number }) {
    const s = selection()!, id = s.a.id, p = paragraphAt(id);
    let offset = s.a.offset;
    if (whole && whole.to > whole.from) return run(() => { remove(model, id, whole.from, whole.to); return { id, offset: whole.from }; });
    for (;;) {
      let sum = 0;
      const piece = p.inlines.find((i) => { const size = length(i); if (back ? offset > sum && offset <= sum + size : offset >= sum && offset < sum + size) return true; sum += size; return false; });
      if (!piece) break;
      if (piece.type === 'kept') { offset = back ? sum : sum + 1; continue; }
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
      hit.list.splice(hit.index, 1);
      return { id: near, offset: back ? total(paragraphAt(near)) : 0 };
    });
  }

  /** What the browser typed into one paragraph, read back into the model. */
  function read(box: HTMLElement) {
    const p = paragraphAt(Number(box.dataset.id)), old = p.inlines, out: Inline[] = [];
    let format_: Inline | undefined = old.find((i) => i.type === 'text');
    const walk = (n: Node) => {
      if (n.nodeType === 3) {
        if (!n.textContent) return;
        const base = format_?.type === 'text' ? format_ : ({ type: 'text', text: '' } as const);
        const piece = { ...base, text: n.textContent };
        const prev = out[out.length - 1];
        if (prev && alike(prev, piece)) (prev as typeof piece).text += piece.text; else out.push(piece);
        return;
      }
      const e = n as HTMLElement;
      const i = e.dataset.i === undefined ? undefined : old[Number(e.dataset.i)];
      if (i && i.type !== 'text') { out.push(i); return; }
      if (i) format_ = i;
      e.childNodes.forEach(walk);
    };
    box.childNodes.forEach(walk);
    // Marks and kept things are not the browser's to delete.
    old.forEach((i, n) => {
      if (i.type !== 'kept' || out.includes(i)) return;
      const before = old.slice(0, n).reverse().find((x) => out.includes(x));
      out.splice(before ? out.indexOf(before) + 1 : 0, 0, i);
    });
    p.inlines = out;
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
    if (composing || e.isComposing || type.includes('Composition')) return;
    e.preventDefault();
    if (type === 'historyUndo') return editor.undo();
    if (type === 'historyRedo') return editor.redo();
    // A spelling correction says which words it replaces.
    const range = type === 'insertReplacementText' ? e.getTargetRanges?.()[0] : undefined;
    if (range) { const a = point(range.startContainer, range.startOffset), b = point(range.endContainer, range.endOffset, true); if (a && b) { last = { a, b }; getSelection()?.removeAllRanges(); } }
    const s = selection();
    if (!s) return;
    const toggles: Record<string, 'bold' | 'italic' | 'underline' | 'strike'> = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike' };
    if (type.startsWith('format')) { if (toggles[type]) editor.toggle(toggles[type]); }
    else if (type === 'insertParagraph') run(() => { const at = cutSelection()!; return { id: split(model, at.id, at.offset).id, offset: 0 }; });
    else if (type === 'insertLineBreak') run(() => { const at = cutSelection()!; insert(model, at.id, at.offset, { type: 'break', page: false }); return { id: at.id, offset: at.offset + 1 }; });
    else if (type === 'insertText' || type === 'insertReplacementText') words(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
    else if (type.startsWith('delete')) {
      if (!collapsed()) run(() => cutSelection());
      else erase(!type.endsWith('Forward'), /Word|Line/.test(type) ? meant(e, s.a.id) : undefined);
    }
  }

  /** The words of the selection, a line for each paragraph. */
  const copied = () => touched().map((t) => {
    let sum = 0;
    return paragraphAt(t.id).inlines.map((i) => {
      const from = sum;
      sum += length(i);
      if (i.type === 'text') return i.text.slice(Math.max(0, t.from - from), Math.max(0, t.to - from));
      if (sum <= t.from || from >= t.to) return '';
      return i.type === 'tab' ? '\t' : i.type === 'break' ? '\n' : i.type === 'kept' ? i.text : '';
    }).join('');
  }).join('\n');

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
    const at = was.at;
    if (at && find(model, at.a.id) && find(model, at.b.id)) place(at.a.id, at.a.offset, at.b);
    changed();
  };

  const editor: Editor = {
    format: (change) => run(() => {
      // With only a caret there are no words to change, and the paragraph is not to be written again.
      if (collapsed()) return false;
      const s = selection();
      for (const t of touched()) format(model, t.id, t.from, t.to, change);
      return s && s.a;
    }),
    toggle: (what) => {
      const on = touched().every((t) => {
        let at = 0;
        return paragraphAt(t.id).inlines.every((i) => { const from = at; at += length(i); return i.type !== 'text' || at <= t.from || from >= t.to || !!i[what]; });
      });
      editor.format({ [what]: !on });
    },
    paragraph: (props) => run(() => { const all = touched(); if (!all.length) return false; for (const t of all) Object.assign(paragraphAt(t.id), props); return selection()?.a; }),
    link: (href) => {
      if (href && !safeLink(href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
      editor.format({ link: href });
    },
    picture: (data, alt = '') => {
      const info = sniff(data);
      if (!info) throw new DocError('Only PNG, JPEG, GIF, BMP and WebP pictures can be put in.', '只可以放 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
      const scale = Math.min(1, 600 / info.width);
      run(() => {
        const at = cutSelection();
        if (at) insert(model, at.id, at.offset, { type: 'image', data, mime: info.mime, width: Math.round(info.width * scale), height: Math.round(info.height * scale), alt });
        return at && { id: at.id, offset: at.offset + 1 };
      });
    },
    table: (rows, cols) => run(() => {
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
    row: (how) => { const t = tableAt(); if (t) run(() => { if (how === 'add') addRow(model, t.table, t.row); else removeRow(t.table, t.row); }); },
    column: (how) => { const t = tableAt(); if (t) run(() => { if (how === 'add') addColumn(model, t.table, t.column); else removeColumn(t.table, t.column); }); },
    undo: () => step(past, future),
    redo: () => step(future, past),
    destroy: () => { document.removeEventListener('selectionchange', watch); page.remove(); past = future = []; },
  };

  const watch = () => { selection(); };
  if (editable) {
    document.addEventListener('selectionchange', watch);
    page.addEventListener('beforeinput', beforeinput as EventListener);
    // The browser's own undo forgets what was drawn again, so the keys go to this editor's history.
    page.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y')) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) editor.redo(); else editor.undo();
    });
    let before: State | null = null;
    page.addEventListener('compositionstart', () => {
      selection();
      const was = state();
      // Words over a selection: it is taken out first, so the input method starts in one paragraph.
      if (!collapsed()) { draw(cutSelection()); }
      before = was;
      composing = true;
    });
    /** Reads the caret's paragraph back from the page. */
    const taken = (target: EventTarget | null) => {
      const s = getSelection(), here = s?.anchorNode && (s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : (s.anchorNode as Element));
      const box = (target as HTMLElement).closest<HTMLElement>(PARA) ?? (here && page.contains(here) ? here.closest<HTMLElement>(PARA) : null);
      if (!box) return false;
      const caret = s?.rangeCount && box.contains(s.anchorNode) ? point(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset) : null;
      read(box);
      box.replaceWith(paragraphNode(paragraphAt(Number(box.dataset.id)), box.getAttribute('data-number') ?? ''));
      if (caret) place(caret.id, caret.offset);
      return true;
    };
    page.addEventListener('compositionend', (e) => {
      composing = false;
      if (before) remember(before);
      before = null;
      if (taken(e.target)) changed(); else draw(last?.a);
    });
    // Anything the browser changed by itself after all is read back too.
    page.addEventListener('input', (e) => {
      const i = e as InputEvent;
      if (composing || i.isComposing || i.inputType?.includes('Composition')) return;
      if (taken(e.target)) changed();
    });
    page.addEventListener('paste', (e) => { e.preventDefault(); words(e.clipboardData?.getData('text/plain') ?? ''); });
    page.addEventListener('cut', (e) => {
      e.preventDefault();
      if (collapsed() || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', copied());
      run(() => cutSelection());
    });
    // Dragging words about would delete them in one place without putting them in the other.
    page.addEventListener('dragstart', (e) => e.preventDefault());
    page.addEventListener('drop', (e) => e.preventDefault());
  }
  page.addEventListener('copy', (e) => {
    if (collapsed() || !e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', copied());
  });
  page.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a')) e.preventDefault(); });
  if (!model.blocks.some((b) => b.type === 'paragraph') && editable) model.blocks.push(paragraph(model));
  sheet();
  draw();
  host.append(page);
  return editor;
}
