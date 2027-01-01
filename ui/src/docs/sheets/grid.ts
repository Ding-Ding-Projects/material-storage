// A plain grid on a host element. Only the cells in view are in the page, so a very long sheet
// scrolls like a short one. Everything from the file is put on screen as text, never as markup, and
// no link is followed.
import { tp } from '../../i18n';
import { Clip, Editor, parseInput } from './commands';
import { nodeId } from './formula/engine';
import { CellError, MAX_COLS, MAX_ROWS, Range, Sheet, SheetError, Workbook, colName, extent, keyOf, normal, refName } from './model';
import { formatValue, fromSerial, isDateFormat, parseDate } from './format';

export interface GridOptions {
  onChange?: (workbook: Workbook) => void;
  readOnly?: boolean;
}
export interface GridHandle {
  readonly editor: Editor;
  readonly sheet: Sheet;
  readonly selection: Range;
  setSheet(sheet: Sheet): void;
  select(range: Range): void;
  refresh(): void;
  destroy(): void;
}

const ROW = 22, COL = 96, HEAD_W = 56, HEAD_H = 22;
/** The most rows and columns beyond the content that can be scrolled to. */
const SPARE_ROWS = 100, SPARE_COLS = 10;
/** The most characters taken from the clipboard at once. */
const PASTE = 5_000_000;

/** Clipboard text as rows of cells. A cell that holds a line break or a tab is written in quotes. */
export function parseTsv(text: string): string[][] {
  const quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/y, plain = /[^\t\n]*/y;
  const all = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [[]];
  for (let at = 0; ; at++) {
    quoted.lastIndex = plain.lastIndex = at;
    const q = all[at] === '"' ? quoted.exec(all) : null;
    rows[rows.length - 1].push(q ? q[1].replace(/""/g, '"') : plain.exec(all)![0]);
    at = q ? quoted.lastIndex : plain.lastIndex;
    if (at >= all.length) return rows;
    if (all[at] === '\n') rows.push([]);
  }
}
const tsvCell = (s: string) => (/[\t\r\n]/.test(s) || s.startsWith('"') ? `"${s.replace(/"/g, '""')}"` : s);
const lineEnds = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n$/, '');

/** Positions along one side: everything is the default size except the few lines listed. */
export class Axis {
  private odd: number[];
  private extra: number[];
  constructor(private base: number, lines: Map<number, { size?: number; hidden?: boolean }>, readonly count: number) {
    this.odd = [...lines.keys()].filter((i) => i < count && (lines.get(i)!.hidden || lines.get(i)!.size !== undefined)).sort((a, b) => a - b);
    this.extra = [0];
    for (const i of this.odd) {
      const line = lines.get(i)!;
      this.extra.push(this.extra[this.extra.length - 1] + (line.hidden ? 0 : line.size!) - base);
    }
  }
  /** Where line `i` starts. */
  start(i: number): number {
    let lo = 0, hi = this.odd.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.odd[mid] < i) lo = mid + 1; else hi = mid; }
    return i * this.base + this.extra[lo];
  }
  size(i: number) { return this.start(i + 1) - this.start(i); }
  get total() { return this.start(this.count); }
  /** The line under a position. */
  at(position: number): number {
    let lo = 0, hi = this.count - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.start(mid) <= position) lo = mid; else hi = mid - 1; }
    return lo;
  }
}

export function mount(host: HTMLElement, workbook: Workbook | Editor, options: GridOptions = {}): GridHandle {
  const editor = workbook instanceof Editor ? workbook : new Editor(workbook);
  const wb = editor.workbook;
  const doc = host.ownerDocument;
  let sheet = wb.sheets[0];
  let anchor = { r: 0, c: 0 }, focus = { r: 0, c: 0 };
  let rows: Axis, cols: Axis;
  let input: HTMLInputElement | null = null;
  let editing = { r: 0, c: 0 };
  let reach = { r: 0, c: 0 };
  // What was last copied or cut here, and the text it left on the clipboard.
  let held: { text: string; clip: Clip } | null = null;

  const el = (name: string, css: string) => {
    const node = doc.createElement(name);
    node.style.cssText = css;
    return node;
  };
  const scroller = el('div', 'position:relative;overflow:auto;width:100%;height:100%;outline:none;font:13px system-ui,sans-serif;background:Canvas;color:CanvasText;') as HTMLDivElement;
  scroller.className = 'sheet-grid';
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'grid');
  scroller.setAttribute('aria-label', tp('Spreadsheet', '試算表'));
  if (options.readOnly) scroller.setAttribute('aria-readonly', 'true');
  const space = el('div', 'position:relative;overflow:hidden;');
  scroller.append(space);
  host.replaceChildren(scroller);

  const layout = () => {
    const used = extent(sheet);
    for (const m of sheet.merges) { used.r = Math.max(used.r, m.r2); used.c = Math.max(used.c, m.c2); }
    const r = Math.min(MAX_ROWS, Math.max(used.r, reach.r, focus.r) + 1 + SPARE_ROWS);
    const c = Math.min(MAX_COLS, Math.max(used.c, reach.c, focus.c, 15) + 1 + SPARE_COLS);
    rows = new Axis(ROW, sheet.rows, r);
    cols = new Axis(COL, sheet.cols, c);
    space.style.width = `${HEAD_W + cols.total}px`;
    space.style.height = `${HEAD_H + rows.total}px`;
  };

  const box = (cls: string, x: number, y: number, w: number, h: number, z: number, text: string) => {
    const node = el('div', `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:${z};box-sizing:border-box;overflow:hidden;white-space:pre;padding:0 4px;line-height:${Math.max(0, h - 1)}px;border-right:1px solid #8884;border-bottom:1px solid #8884;background:Canvas;`);
    node.className = cls;
    node.textContent = text;
    return node;
  };

  /** The lines to draw: the frozen ones, then those in view. */
  const visible = (axis: Axis, frozen: number, scroll: number, view: number) => {
    const list: number[] = [];
    for (let i = 0; i < Math.min(frozen, axis.count); i++) if (axis.size(i)) list.push(i);
    for (let i = Math.max(frozen, axis.at(scroll + axis.start(Math.min(frozen, axis.count)))); i < axis.count && axis.start(i) < scroll + view; i++) if (axis.size(i)) list.push(i);
    return list;
  };

  const cellBox = (r: number, c: number, sx: number, sy: number, selected: Range): HTMLElement => {
    const merge = sheet.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
    const top = merge?.r1 ?? r, left = merge?.c1 ?? c;
    const w = merge ? cols.start(merge.c2 + 1) - cols.start(left) : cols.size(left);
    const h = merge ? rows.start(merge.r2 + 1) - rows.start(top) : rows.size(top);
    const stuckX = left < sheet.frozen.cols, stuckY = top < sheet.frozen.rows;
    const cell = sheet.cells.get(keyOf(top, left));
    const style = wb.styles[cell?.s ?? 0] ?? wb.styles[0];
    const shown = cell ? formatValue(cell.v, style.numFmt, wb.date1904) : { text: '', color: undefined };
    const node = box('sheet-cell', HEAD_W + cols.start(left) + (stuckX ? sx : 0), HEAD_H + rows.start(top) + (stuckY ? sy : 0), w, h, 1 + (stuckX ? 1 : 0) + (stuckY ? 1 : 0), shown.text);
    node.dataset.cell = refName(top, left);
    node.setAttribute('role', 'gridcell');
    const inside = top >= selected.r1 && top <= selected.r2 && left >= selected.c1 && left <= selected.c2;
    node.setAttribute('aria-selected', String(inside));
    node.style.textAlign = style.align ?? (typeof cell?.v === 'number' ? 'right' : typeof cell?.v === 'boolean' || cell?.v instanceof CellError ? 'center' : 'left');
    if (style.bold) node.style.fontWeight = 'bold';
    if (style.italic) node.style.fontStyle = 'italic';
    if (style.underline) node.style.textDecoration = 'underline';
    if (style.wrap) node.style.whiteSpace = 'pre-wrap';
    const ink = shown.color ?? style.color;
    if (ink) node.style.color = ink;
    if (style.fill) { node.style.background = style.fill; if (!ink) node.style.color = '#000000'; }
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const e = style.border?.[side];
      if (e) node.style.setProperty(`border-${side}`, `${e.style === 'medium' ? 2 : e.style === 'thick' ? 3 : 1}px ${/dash/i.test(e.style) ? 'dashed' : e.style === 'dotted' ? 'dotted' : 'solid'} ${e.color ?? 'CanvasText'}`);
    }
    if (cell?.f !== undefined && editor.report.stale.has(nodeId(sheet.id, keyOf(top, left)))) {
      const why = tp('Not worked out here: this is the value saved in the file and it may be out of date.', '呢度計唔到：呢個係檔案儲低嘅值，可能過咗時。');
      node.classList.add('sheet-stale');
      node.title = why;
      node.setAttribute('aria-description', why);
      node.style.backgroundImage = 'linear-gradient(225deg, #d97706 0 6px, transparent 6px)';
    }
    const cut = held?.clip;
    if (cut?.cut && cut.sheet === sheet && top >= cut.area.r1 && top <= cut.area.r2 && left >= cut.area.c1 && left <= cut.area.c2) {
      node.classList.add('sheet-cut');
      node.style.outline = '1px dashed CanvasText';
    }
    if (inside) node.style.boxShadow = top === focus.r && left === focus.c ? 'inset 0 0 0 2px Highlight' : 'inset 0 0 0 100px rgba(60,120,220,.18)';
    return node;
  };

  /** Puts the field over its cell; a frozen cell stays put while the rest scrolls. */
  const place = () => {
    if (!input) return;
    const { r, c } = editing;
    input.style.left = `${HEAD_W + cols.start(c) + (c < sheet.frozen.cols ? scroller.scrollLeft : 0)}px`;
    input.style.top = `${HEAD_H + rows.start(r) + (r < sheet.frozen.rows ? scroller.scrollTop : 0)}px`;
  };

  const draw = () => {
    const sx = scroller.scrollLeft, sy = scroller.scrollTop;
    const w = scroller.clientWidth || 800, h = scroller.clientHeight || 600;
    const down = visible(rows, sheet.frozen.rows, sy, h), across = visible(cols, sheet.frozen.cols, sx, w);
    const selected = selection();
    const nodes: HTMLElement[] = [];
    const drawn = new Set<string>();
    for (const r of down) {
      const line = el('div', 'display:contents;');
      line.setAttribute('role', 'row');
      for (const c of across) {
        const node = cellBox(r, c, sx, sy, selected);
        // A merged area is drawn once, however many of its cells are in view.
        if (!drawn.has(node.dataset.cell!)) { drawn.add(node.dataset.cell!); line.append(node); }
      }
      nodes.push(line);
    }
    for (const c of across) {
      const stuck = c < sheet.frozen.cols;
      const head = box('sheet-col', HEAD_W + cols.start(c) + (stuck ? sx : 0), sy, cols.size(c), HEAD_H, stuck ? 6 : 5, colName(c));
      head.setAttribute('role', 'columnheader');
      head.style.textAlign = 'center';
      nodes.push(head);
    }
    for (const r of down) {
      const stuck = r < sheet.frozen.rows;
      const head = box('sheet-row', sx, HEAD_H + rows.start(r) + (stuck ? sy : 0), HEAD_W, rows.size(r), stuck ? 6 : 5, String(r + 1));
      head.setAttribute('role', 'rowheader');
      head.style.textAlign = 'center';
      nodes.push(head);
    }
    nodes.push(box('sheet-corner', sx, sy, HEAD_W, HEAD_H, 7, ''));
    // The field being typed in stays where it is: taking it out, even for a moment, ends the edit.
    for (const child of [...space.children]) if (child !== input) child.remove();
    space.prepend(...nodes);
    place();
  };

  const refresh = () => {
    if (!wb.sheets.includes(sheet)) sheet = wb.sheets[0];
    layout();
    draw();
  };

  const selection = (): Range => {
    const g = normal({ r1: anchor.r, c1: anchor.c, r2: focus.r, c2: focus.c });
    // A selection takes in any merged area it touches.
    for (const m of sheet.merges) if (m.r1 <= g.r2 && g.r1 <= m.r2 && m.c1 <= g.c2 && g.c1 <= m.c2) {
      g.r1 = Math.min(g.r1, m.r1); g.r2 = Math.max(g.r2, m.r2); g.c1 = Math.min(g.c1, m.c1); g.c2 = Math.max(g.c2, m.c2);
    }
    return g;
  };

  const intoView = () => {
    const w = (scroller.clientWidth || 800) - HEAD_W, h = (scroller.clientHeight || 600) - HEAD_H;
    const along = (axis: Axis, frozen: number, i: number, scroll: number, view: number) => {
      if (i < frozen) return scroll;
      const held = axis.start(frozen);
      if (axis.start(i) - held < scroll) return axis.start(i) - held;
      return axis.start(i + 1) > scroll + view ? axis.start(i + 1) - view : scroll;
    };
    scroller.scrollTop = along(rows, sheet.frozen.rows, focus.r, scroller.scrollTop, h);
    scroller.scrollLeft = along(cols, sheet.frozen.cols, focus.c, scroller.scrollLeft, w);
  };

  const move = (r: number, c: number, extend: boolean) => {
    focus = { r: Math.max(0, Math.min(MAX_ROWS - 1, r)), c: Math.max(0, Math.min(MAX_COLS - 1, c)) };
    if (!extend) anchor = focus;
    if (focus.r >= rows.count - 1 || focus.c >= cols.count - 1) layout();
    intoView();
    draw();
  };

  /** One step from the focus, passing over hidden lines and the rest of a merged area. */
  const step = (dr: number, dc: number, extend: boolean) => {
    const m = extend ? undefined : sheet.merges.find((g) => focus.r >= g.r1 && focus.r <= g.r2 && focus.c >= g.c1 && focus.c <= g.c2);
    let r = dr > 0 && m ? m.r2 + 1 : dr < 0 && m ? m.r1 - 1 : focus.r + dr;
    let c = dc > 0 && m ? m.c2 + 1 : dc < 0 && m ? m.c1 - 1 : focus.c + dc;
    while (dr && r > 0 && r < rows.count - 1 && !rows.size(r)) r += Math.sign(dr);
    while (dc && c > 0 && c < cols.count - 1 && !cols.size(c)) c += Math.sign(dc);
    move(r, c, extend);
  };

  /** Runs a change and shows why, if it was refused. */
  const attempt = (change: () => void) => {
    try {
      change();
      scroller.removeAttribute('aria-errormessage');
      scroller.title = '';
    } catch (e) {
      scroller.title = (e as Error).message;
    }
  };

  /** Whether typing this text back would make something else of it. Long text is only ever text. */
  const readAsOther = (text: string) => {
    const t = text.trim();
    if (t.length > 64) return false;
    return /^(true|false|[-\d.,%]+|\d{4}-\d\d?-\d\d?(\D.*)?|\d\d?:\d\d(:\d\d(\.\d+)?)?)$/i.test(t) || parseInput(t, wb.date1904).v !== t;
  };

  const editable = (r: number, c: number) => {
    const cell = sheet.cells.get(keyOf(r, c));
    if (!cell) return '';
    if (cell.f !== undefined) return `=${cell.f}`;
    const fmt = wb.styles[cell.s]?.numFmt ?? 'General';
    // Text that would be read as something else when typed back gets the apostrophe that keeps it text.
    if (typeof cell.v === 'string') return /^['=]/.test(cell.v) || (fmt !== '@' && readAsOther(cell.v)) ? `'${cell.v}` : cell.v;
    if (typeof cell.v === 'number' && isDateFormat(fmt)) {
      // A value under one day is a time of day. Anything typing could not read back stays a number.
      const p = fromSerial(cell.v, wb.date1904);
      const ms = Math.round(cell.v * 86_400_000) % 1000;
      const fraction = ms ? `.${String(ms).padStart(3, '0')}` : '';
      if (p && cell.v < 1) return formatValue(cell.v, 'hh:mm:ss', wb.date1904).text + fraction;
      const text = p && formatValue(cell.v, cell.v % 1 ? 'yyyy-mm-dd h:mm:ss' : 'yyyy-mm-dd', wb.date1904).text + fraction;
      if (text && parseDate(text, wb.date1904)) return text;
    }
    if (typeof cell.v !== 'number') return formatValue(cell.v, 'General', wb.date1904).text;
    // The stored number to the 15 digits a spreadsheet keeps, not as the cell rounds it.
    const full = Number(cell.v.toPrecision(15));
    return /^-?\d{16}/.test(String(full)) ? full.toExponential() : String(full);
  };

  const edit = (start?: string) => {
    if (options.readOnly || input) return;
    const merge = sheet.merges.find((m) => focus.r >= m.r1 && focus.r <= m.r2 && focus.c >= m.c1 && focus.c <= m.c2);
    const r = merge?.r1 ?? focus.r, c = merge?.c1 ?? focus.c;
    const before = editable(r, c);
    // A one-line field would drop the line breaks, so a cell of several lines gets a larger one.
    const field = el(before.includes('\n') ? 'textarea' : 'input', `position:absolute;width:${Math.max(COL, cols.size(c))}px;height:${Math.max(ROW, rows.size(r))}px;z-index:10;box-sizing:border-box;font:inherit;`) as HTMLInputElement;
    field.value = start ?? before;
    field.setAttribute('aria-label', `${tp('Edit cell', '編輯儲存格')} ${refName(r, c)}`);
    input = field;
    editing = { r, c };
    place();
    const finish = (keep: boolean) => {
      if (input !== field) return;
      input = null;
      const text = field.value;
      field.remove();
      if (keep && text !== before) attempt(() => editor.setInput(sheet, r, c, text));
      draw();
    };
    field.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // Enter also ends the composing of Chinese and Japanese text.
      if (e.isComposing) return;
      if (e.key === 'Enter' && e.altKey && field.tagName === 'TEXTAREA') { e.preventDefault(); field.setRangeText('\n', field.selectionStart!, field.selectionEnd!, 'end'); return; }
      if (e.key === 'Escape') { finish(false); scroller.focus(); }
      else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        finish(true);
        scroller.focus();
        if (e.key === 'Enter') step(e.shiftKey ? -1 : 1, 0, false);
        else step(0, e.shiftKey ? -1 : 1, false);
      }
    });
    field.addEventListener('blur', () => finish(true));
    space.append(field);
    field.focus();
  };

  const cellAt = (target: EventTarget | null) => {
    const name = (target as HTMLElement | null)?.dataset?.cell;
    const m = name ? /^([A-Z]+)(\d+)$/.exec(name) : null;
    return m ? { r: Number(m[2]) - 1, c: [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 } : null;
  };

  const tsv = () => {
    const g = selection(), used = extent(sheet);
    const lines: string[] = [];
    for (let r = g.r1; r <= Math.min(g.r2, Math.max(g.r1, used.r)); r++) {
      if (!rows.size(r)) continue;
      const line: string[] = [];
      for (let c = g.c1; c <= Math.min(g.c2, Math.max(g.c1, used.c)); c++) if (cols.size(c)) {
        // A number shown in the plain format goes out in full, not as the cell rounds it.
        const cell = sheet.cells.get(keyOf(r, c));
        const plain = typeof cell?.v === 'number' && (wb.styles[cell.s]?.numFmt ?? 'General') === 'General';
        line.push(tsvCell(plain ? String(Number((cell!.v as number).toPrecision(15))) : editor.text(sheet, r, c)));
      }
      lines.push(line.join('\t'));
    }
    return lines.join('\n');
  };

  /** Puts the selection on the clipboard and remembers its cells. A cut moves them only when pasted. */
  const take = (e: ClipboardEvent, cut: boolean) => {
    const text = tsv();
    e.clipboardData!.setData('text/plain', text);
    e.preventDefault();
    held = null;
    attempt(() => { held = { text, clip: editor.copy(sheet, selection(), cut, { row: (r) => rows.size(r) > 0, col: (c) => cols.size(c) > 0 }) }; });
    draw();
  };

  const listeners: [EventTarget, string, (e: any) => void][] = [
    [scroller, 'scroll', () => {
      // Scrolling to the last lines brings more of them.
      let grew = false;
      if (scroller.clientHeight && scroller.scrollTop + scroller.clientHeight >= rows.total && rows.count < MAX_ROWS) { reach.r = rows.count; grew = true; }
      if (scroller.clientWidth && scroller.scrollLeft + scroller.clientWidth >= cols.total && cols.count < MAX_COLS) { reach.c = cols.count; grew = true; }
      if (grew) layout();
      draw();
    }],
    [scroller, 'mousedown', (e: MouseEvent) => {
      const hit = cellAt(e.target);
      if (!hit || e.button !== 0) return;
      e.preventDefault();
      input?.blur();
      scroller.focus();
      focus = hit;
      if (!e.shiftKey) anchor = hit;
      draw();
      // The first press draws the cells anew, so the browser never reports the double click on one.
      if (e.detail >= 2 && !e.shiftKey) edit();
    }],
    [scroller, 'mouseover', (e: MouseEvent) => {
      const hit = e.buttons & 1 ? cellAt(e.target) : null;
      if (hit) { focus = hit; draw(); }
    }],
    [scroller, 'dblclick', (e: MouseEvent) => { if (cellAt(e.target)) edit(); }],
    [scroller, 'keydown', (e: KeyboardEvent) => {
      const command = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
      const page = Math.max(1, Math.floor((scroller.clientHeight || 600) / ROW) - 2);
      const arrows: Record<string, [number, number]> = { arrowup: [-1, 0], arrowdown: [1, 0], arrowleft: [0, -1], arrowright: [0, 1], pageup: [-page, 0], pagedown: [page, 0], enter: [e.shiftKey ? -1 : 1, 0], tab: [0, e.shiftKey ? -1 : 1] };
      const used = () => extent(sheet);
      // Escape drops a waiting cut.
      if (key === 'escape' && held?.clip.cut) { held = null; draw(); e.preventDefault(); return; }
      if (command && key === 'z' && !options.readOnly) attempt(() => (e.shiftKey ? editor.redo() : editor.undo()));
      else if (command && key === 'y' && !options.readOnly) attempt(() => editor.redo());
      else if (command && key === 'a') { anchor = { r: 0, c: 0 }; const u = used(); focus = { r: Math.max(0, u.r), c: Math.max(0, u.c) }; draw(); }
      else if (command && (key === 'b' || key === 'i' || key === 'u') && !options.readOnly) {
        const prop = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline';
        const has = wb.styles[sheet.cells.get(keyOf(focus.r, focus.c))?.s ?? 0]?.[prop];
        attempt(() => editor.setStyle(sheet, selection(), { [prop]: !has }));
      } else if (command && (key === 'home' || key === 'end')) { const u = used(); move(key === 'home' ? 0 : Math.max(0, u.r), key === 'home' ? 0 : Math.max(0, u.c), e.shiftKey); }
      else if (command) return;
      // Tab leaves the grid from its edges, so the keyboard is never caught inside.
      else if (key === 'tab' && (e.shiftKey ? focus.c === 0 : focus.c >= Math.max(0, used().c))) return;
      else if (arrows[key]) step(...arrows[key], e.shiftKey && key !== 'enter' && key !== 'tab');
      else if (key === 'home') move(focus.r, 0, e.shiftKey);
      else if (key === 'end') move(focus.r, Math.max(0, used().c), e.shiftKey);
      else if (key === 'f2') edit();
      else if ((key === 'delete' || key === 'backspace') && !options.readOnly) attempt(() => editor.clear(sheet, selection()));
      else if (e.key.length === 1 && !options.readOnly) edit(e.key);
      else return;
      e.preventDefault();
    }],
    [scroller, 'copy', (e: ClipboardEvent) => {
      if (input || !e.clipboardData) return;
      take(e, false);
    }],
    [scroller, 'cut', (e: ClipboardEvent) => {
      if (input || !e.clipboardData || options.readOnly) return;
      take(e, true);
    }],
    [scroller, 'paste', (e: ClipboardEvent) => {
      if (input || options.readOnly) return;
      // Only the plain text is taken; formulas in it are typed in as text is, and fetch nothing.
      const text = e.clipboardData?.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      const g = selection();
      // What was copied here comes back as the cells themselves, not as the words they showed.
      if (held && lineEnds(text) === lineEnds(held.text)) {
        const { clip, text: words } = held;
        attempt(() => {
          const done = editor.paste(clip, sheet, { r: g.r1, c: g.c1 });
          if (done.moved) held = { text: words, clip: editor.copy(sheet, done.range) };
        });
        draw();
        return;
      }
      held = null;
      attempt(() => {
        if (text.length > PASTE) throw new SheetError('Too much text to paste here at once.', '一次過貼嘅文字太多喇。');
        editor.setCells(sheet, parseTsv(text).flatMap((line, i) => line.map((value, j) => ({ r: g.r1 + i, c: g.c1 + j, input: value }))));
      });
      draw();
    }],
  ];
  for (const [target, type, listener] of listeners) target.addEventListener(type, listener);

  const unsubscribe = editor.subscribe(() => {
    refresh();
    options.onChange?.(wb);
  });
  refresh();

  return {
    editor,
    get sheet() { return sheet; },
    get selection() { return selection(); },
    setSheet(next) {
      if (!wb.sheets.includes(next)) return;
      input?.blur();
      sheet = next;
      anchor = focus = { r: 0, c: 0 };
      reach = { r: 0, c: 0 };
      scroller.scrollTop = scroller.scrollLeft = 0;
      refresh();
    },
    select(range) {
      anchor = { r: range.r1, c: range.c1 };
      move(range.r2, range.c2, true);
    },
    refresh,
    destroy() {
      unsubscribe();
      for (const [target, type, listener] of listeners) target.removeEventListener(type, listener);
      input = null;
      host.replaceChildren();
    },
  };
}
