// The plain editor: the document's blocks as editable paragraphs, with commands for a toolbar to call. It builds the
// page node by node, so nothing in a file is ever read as HTML, links are never followed and nothing is fetched.
import { tp } from '../../i18n';
import { encodeBase64 } from '../../tools/bytes';
import { Block, DocModel, Inline, Look, Paragraph, Table, addColumn, addRow, find, format, insert, insertAfter, join, length, newTable, paragraph, remove, removeColumn, removeRow, safeLink, split } from './model';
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

export function mount(host: HTMLElement, model: DocModel, options: Options = {}): Editor {
  const page = el('div', { class: 'doc-text' });
  const editable = !options.readOnly;
  let past: Block[][] = [], future: Block[][] = [], typing = '', typedAt = 0;

  const changed = () => options.onChange?.(model);
  const keepState = () => { past.push(clone(model.blocks)); if (past.length > 100) past.shift(); future = []; typing = ''; };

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

  function paragraphNode(p: Paragraph, numbers: number[]): HTMLElement {
    const node = el(p.heading ? (`h${p.heading}` as 'h1') : 'p', { 'data-id': String(p.id), style: 'white-space:pre-wrap;min-height:1.4em' });
    if (p.align) node.style.textAlign = p.align;
    if (p.pageBreakBefore) node.style.borderTop = '2px dashed';
    if (editable) node.setAttribute('contenteditable', 'true');
    if (p.list) {
      numbers.length = p.list.level + 1;
      numbers[p.list.level] = (numbers[p.list.level] ?? 0) + 1;
      node.style.marginInlineStart = `${(p.list.level + 1) * 24}px`;
      const mark = el('span', { contenteditable: 'false', 'data-mark': '', 'aria-hidden': 'true' });
      mark.textContent = p.list.kind === 'bullet' ? '• ' : `${numbers[p.list.level]}. `;
      node.append(mark);
    } else numbers.length = 0;
    p.inlines.forEach((i, n) => node.append(inlineNode(i, n)));
    if (!p.inlines.some((i) => i.type === 'text')) node.append(el('br'));
    return node;
  }

  function blockNodes(blocks: Block[]): Node[] {
    const numbers: number[] = [];
    return blocks.map((b) => {
      if (b.type === 'paragraph') return paragraphNode(b, numbers);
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
  function draw(caret?: { id: number; offset: number }) {
    page.replaceChildren(...blockNodes(model.blocks));
    if (caret) place(caret.id, caret.offset);
  }

  function place(id: number, offset: number) {
    const box = node(id);
    if (!box) return;
    box.focus();
    const range = document.createRange();
    let left = offset, done = false;
    for (const child of Array.from(box.children) as HTMLElement[]) {
      if (child.dataset.i === undefined) continue;
      const text = child.dataset.atom === undefined ? child.firstChild : null, size = text ? text.textContent!.length : 1;
      if (left <= size && (text || left === 0)) { if (text) range.setStart(text, left); else range.setStartBefore(child); done = true; break; }
      left -= size;
    }
    if (!done) { range.selectNodeContents(box); range.collapse(false); }
    range.collapse(true);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
  }

  const counted = (n: Node): number => {
    if (n.nodeType === 3) return n.textContent!.length;
    const e = n as HTMLElement;
    if (e.dataset?.mark !== undefined) return 0;
    if (e.dataset?.atom !== undefined) return 1;
    return Array.from(n.childNodes).reduce((sum, c) => sum + counted(c), 0);
  };
  function point(container: Node, offset: number): { id: number; offset: number } | null {
    const e = container.nodeType === 3 ? container.parentElement : (container as HTMLElement);
    const box = e?.closest<HTMLElement>('p[data-id],h1[data-id],h2[data-id],h3[data-id],h4[data-id],h5[data-id],h6[data-id]');
    if (!box || !page.contains(box)) return null;
    const range = document.createRange();
    range.setStart(box, 0);
    range.setEnd(container, offset);
    return { id: Number(box.dataset.id), offset: counted(range.cloneContents()) };
  }
  let last: { a: { id: number; offset: number }; b: { id: number; offset: number } } | null = null;
  /** Where the person's selection is. Kept, so a toolbar button that takes the focus does not lose it. */
  function selection() {
    const s = getSelection();
    if (s?.rangeCount) {
      const r = s.getRangeAt(0), a = point(r.startContainer, r.startOffset), b = point(r.endContainer, r.endOffset);
      if (a && b) last = { a, b };
    }
    return last && find(model, last.a.id) && find(model, last.b.id) ? last : null;
  }
  const paragraphAt = (id: number) => find(model, id)!.block as Paragraph;
  const total = (p: Paragraph) => p.inlines.reduce((n, i) => n + length(i), 0);

  /** Every paragraph the selection touches, with the stretch of it that is selected. */
  function touched(): { id: number; from: number; to: number }[] {
    const s = selection();
    if (!s) return [];
    if (s.a.id === s.b.id) return [{ id: s.a.id, from: s.a.offset, to: s.b.offset }];
    const ids = Array.from(page.querySelectorAll<HTMLElement>('p[data-id],h1[data-id],h2[data-id],h3[data-id],h4[data-id],h5[data-id],h6[data-id]'), (e) => Number(e.dataset.id));
    return ids.slice(ids.indexOf(s.a.id), ids.indexOf(s.b.id) + 1).map((id) => ({ id, from: id === s.a.id ? s.a.offset : 0, to: id === s.b.id ? s.b.offset : total(paragraphAt(id)) }));
  }

  /** Takes the selected words out and gives the place left behind. */
  function cutSelection(): { id: number; offset: number } | null {
    const all = touched();
    if (!all.length) return null;
    for (const t of all) if (t.to > t.from) remove(model, t.id, t.from, t.to);
    if (all.length > 1) {
      const first = find(model, all[0].id)!, end = find(model, all[all.length - 1].id)!;
      // Only neighbours in one place are joined; across cells the paragraphs stay.
      if (first.list === end.list && first.list.slice(first.index, end.index + 1).every((b) => b.type === 'paragraph')) {
        const gone = first.list.splice(first.index + 1, end.index - first.index) as Paragraph[];
        (first.block as Paragraph).inlines.push(...gone.flatMap((p) => p.inlines));
      }
    }
    return { id: all[0].id, offset: all[0].from };
  }

  function run(work: () => { id: number; offset: number } | null | void) {
    if (!editable) return;
    selection();
    keepState();
    const caret = work();
    draw(caret ?? undefined);
    changed();
  }

  function words(text: string) {
    run(() => {
      let at = cutSelection();
      if (!at) return null;
      text.replace(/\r\n?/g, '\n').split('\n').forEach((line, n) => {
        if (n) at = { id: split(model, at!.id, at!.offset).id, offset: 0 };
        if (!line) return;
        const p = paragraphAt(at!.id);
        let index = 0, sum = 0;
        while (index < p.inlines.length && sum < at!.offset) sum += length(p.inlines[index++]);
        const before = p.inlines[index - 1];
        insert(model, at!.id, at!.offset, before?.type === 'text' ? { ...before, text: line } : { type: 'text', text: line });
        at = { id: at!.id, offset: at!.offset + line.length };
      });
      return at;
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
      if (e.dataset.mark !== undefined) return;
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

  function beforeinput(e: InputEvent) {
    const type = e.inputType;
    if (type === 'historyUndo' || type === 'historyRedo') { e.preventDefault(); if (type === 'historyUndo') editor.undo(); else editor.redo(); return; }
    const s = selection();
    if (!s) { e.preventDefault(); return; }
    const collapsed = s.a.id === s.b.id && s.a.offset === s.b.offset;
    const toggles: Record<string, 'bold' | 'italic' | 'underline' | 'strike'> = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike' };
    if (type.startsWith('format')) { e.preventDefault(); if (toggles[type]) editor.toggle(toggles[type]); }
    else if (type === 'insertParagraph') { e.preventDefault(); run(() => { const at = cutSelection()!; return { id: split(model, at.id, at.offset).id, offset: 0 }; }); }
    else if (type === 'insertLineBreak') { e.preventDefault(); run(() => { const at = cutSelection()!; insert(model, at.id, at.offset, { type: 'break', page: false }); return { id: at.id, offset: at.offset + 1 }; }); }
    else if (type === 'insertFromPaste' || type === 'insertFromDrop') e.preventDefault();
    else if (collapsed && type === 'deleteContentBackward' && s.a.offset === 0) { e.preventDefault(); run(() => join(model, s.a.id)); }
    else if (collapsed && type === 'deleteContentForward' && s.a.offset === total(paragraphAt(s.a.id))) {
      e.preventDefault();
      const hit = find(model, s.a.id)!, next = hit.list[hit.index + 1];
      if (next?.type === 'paragraph') run(() => join(model, next.id));
    } else if (s.a.id !== s.b.id) {
      e.preventDefault();
      if (type.startsWith('delete')) run(() => cutSelection()); else if (e.data) words(e.data);
    } else if (`${s.a.id}` !== typing || Date.now() - typedAt > 1000) { keepState(); typing = `${s.a.id}`; typedAt = Date.now(); }
    else typedAt = Date.now();
  }

  const tableAt = (): { table: Table; row: number; cell: number } | null => {
    const s = selection(), hit = s && find(model, s.a.id);
    return hit?.table ? { table: hit.table, row: hit.row, cell: hit.cell } : null;
  };

  const editor: Editor = {
    format: (change) => run(() => {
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
    paragraph: (props) => run(() => { for (const t of touched()) Object.assign(paragraphAt(t.id), props); return selection()?.a; }),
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
      if (!at) return null;
      const next = split(model, at.id, at.offset);
      next.pageBreakBefore = true;
      return { id: next.id, offset: 0 };
    }),
    row: (how) => { const t = tableAt(); if (t) run(() => { if (how === 'add') addRow(model, t.table, t.row); else removeRow(t.table, t.row); }); },
    column: (how) => { const t = tableAt(); if (t) run(() => { if (how === 'add') addColumn(model, t.table, t.cell); else removeColumn(t.table, t.cell); }); },
    undo: () => { const back = past.pop(); if (!back || !editable) return; future.push(clone(model.blocks)); model.blocks = back; typing = ''; draw(); changed(); },
    redo: () => { const again = future.pop(); if (!again || !editable) return; past.push(clone(model.blocks)); model.blocks = again; typing = ''; draw(); changed(); },
    destroy: () => { document.removeEventListener('selectionchange', watch); page.remove(); past = future = []; },
  };

  const watch = () => { selection(); };
  if (editable) {
    document.addEventListener('selectionchange', watch);
    page.addEventListener('beforeinput', beforeinput as EventListener);
    // The browser's own undo forgets what was drawn again, so the keys go to this editor's history.
    page.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y')) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) editor.redo(); else editor.undo();
    });
    page.addEventListener('input', (e) => {
      const s = getSelection();
      const box = (e.target as HTMLElement).closest<HTMLElement>('[contenteditable="true"]');
      if (!box || (e as InputEvent).isComposing) return;
      const caret = s?.rangeCount ? point(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset) : null;
      read(box);
      // Drawn again only when the page no longer matches the model piece for piece, so typing is left alone.
      const spans = Array.from(box.children).filter((c) => (c as HTMLElement).dataset.i !== undefined);
      const foreign = Array.from(box.childNodes).some((n) => n.nodeType === 3 || ((n as HTMLElement).dataset.i === undefined && (n as HTMLElement).dataset.mark === undefined && n.nodeName !== 'BR'));
      if (foreign || spans.length !== paragraphAt(Number(box.dataset.id)).inlines.length) draw(caret ?? undefined);
      else spans.forEach((c, n) => c.setAttribute('data-i', String(n)));
      changed();
    });
    page.addEventListener('compositionend', (e) => { const box = (e.target as HTMLElement).closest<HTMLElement>('[contenteditable="true"]'); if (box) { read(box); draw(point(getSelection()!.anchorNode!, getSelection()!.anchorOffset) ?? undefined); changed(); } });
    page.addEventListener('paste', (e) => { e.preventDefault(); words(e.clipboardData?.getData('text/plain') ?? ''); });
    page.addEventListener('drop', (e) => e.preventDefault());
  }
  page.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a')) e.preventDefault(); });
  if (!model.blocks.some((b) => b.type === 'paragraph') && editable) model.blocks.push(paragraph(model));
  draw();
  host.append(page);
  return editor;
}
