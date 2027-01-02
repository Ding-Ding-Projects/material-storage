// The grid of a sheet on the screen. Only the cells in view are in the page, in four layers: the cells that scroll, the
// held rows with the letters, the held columns with the numbers, and the corner where these meet. Everything from the
// file is put on the screen as text, never as markup.
import { tp } from '../../../i18n';
import { Clip, Editor } from '../commands';
import { checkFormula, closed, isFormula } from '../typed';
import { PASTE, editable, lineEnds, parseTsv, tsvCell, words } from '../cell-text';
import { CellError, MAX_COLS, MAX_ROWS, Range, Sheet, SheetError, Value, colName, extent, keyOf, normal, parseRange, rangeName, refName, styleUnder } from '../model';
import { inSight, seenLines } from '../lines';
import { nodeId } from '../formula/stale';
import { formatValue } from '../format';
import { escapeXml } from '../xml';
import { At, Place, block, joined, leap, next, spread } from './place';
import { Cards } from './cards';

/** How large the letters are when nothing is made larger or smaller. */
const SIZE = 13.5;
/**
 * The letters of a cell in a row of this height; `lines` is how many lines its words are wrapped over, 0 when they are
 * not. Files have rows that are lower than these letters, made for smaller ones, so there the lines stand closer to the
 * edge, and where that is not enough the letters are smaller: they are never cut.
 */
export function letters(h: number, zoom: number, lines: number, base = SIZE): { size: number; line?: number; pad?: number } {
  const size = base * zoom, line = size * (lines ? 1.45 : 1.4), room = Math.max(1, h - 1);
  if (room < line) return { size: Math.min(size, room / 1.25), line: room, pad: lines ? 0 : undefined };
  if (!lines || room >= lines * line + 12) return { size };
  return { size, pad: Math.min(6, (room - Math.min(lines, Math.floor(room / line)) * line) / 2) };
}

export interface GridHost {
  readOnly: boolean;
  /** Something is different in the file, or in what is being typed for it. */
  changed(): void;
  /** Something else is chosen or shown. */
  looked(): void;
  say(message: string): void;
  /** The small funnel over a column was pressed. */
  funnel(col: number): void;
  /** A chart was chosen, or none is any more. */
  chart(id: number | undefined): void;
}
interface Layer { el: HTMLElement; rows: Map<number, { sig: string; el: HTMLElement }>; area: HTMLElement; now: HTMLElement }
/** A place put into a formula by pointing: where it stands in the words, the cells it names, and the words as it left them. */
interface Pointed { from: number; to: number; a: At; b: At; text: string; /** Whole rows or columns, pointed at by their numbers or letters. */ whole?: 'rows' | 'cols' }
/** What is being typed, and where. `free`: the arrows move in the words, not to the next cell. `begun`: nothing but what an input method is still working on. */
interface Typing { sheet: Sheet; r: number; c: number; before: string; free: boolean; begun?: boolean; point?: Pointed }
/**
 * How far the typing is, which alone decides what a press on a cell, an arrow and a letter mean. The focus is always in
 * the field that is typed in, the one in the cell or the one above the sheet: a press on the sheet never takes it away.
 *
 *            nothing typed        words                       waits for a place      a place just pointed at
 *   press    chooses the cell;    puts the words in, then     puts the place in      puts the new place in
 *            a second press by    chooses the cell            at the caret           instead of that one
 *            finger opens it
 *   arrow    moves                the same and moves, or      points from the cell   moves that place, and with
 *                                 moves the caret (`free`)    that is typed in       Shift makes it larger
 *   letter   starts over what     goes in at the caret        goes in at the caret   goes in behind it, and the
 *            is there                                                                place is settled for good
 *
 * The number of a row and the letters of a column are places as well: a formula takes them as the whole row or column.
 * So whatever is typed behind a place makes the formula wait again, or makes it words. The caret put elsewhere does too:
 * right behind a sign, such as in front of the first place, the formula waits whatever comes after the caret. Words that
 * are marked there give way to the place.
 */
export type Stage = 'nothing' | 'words' | 'waits' | 'pointed';
/** Whether a formula has room for a place at the caret: behind a sign that needs one, whatever comes after it. */
export function waits(text: string, at: number): boolean {
  if (!/^[=\uff1d]/.test(text)) return false;
  // What stands in quotes is words, whatever signs are in it.
  const before = text.slice(0, at).replace(/"[^"]*"|\uff02[^\uff02]*\uff02|'[^']*'/g, '.');
  return !/["\uff02']/.test(before) && /[=(,;+\-*/^&<>:\uff1d\uff08\uff0c\uff1b\uff0b\uff0d\uff0a\uff0f\uff1c\uff1e\uff1a]\s*$/.test(before);
}
type Drag = { kind: 'cells' | 'rows' | 'cols' | 'fill' | 'reach' | 'point'; x: number; y: number; timer?: ReturnType<typeof setInterval>; to?: Range; /** Puts back what was there before the press. */ back?: () => void } | { kind: 'size'; axis: 'rows' | 'cols'; at: number; from: number; size: number; now: number };

/** The most characters one cell holds. */
const LONGEST = 32_767;
const el = (cls: string, role?: string) => { const e = document.createElement('div'); e.className = cls; if (role) e.setAttribute('role', role); return e; };
let ruler: CanvasRenderingContext2D | null | undefined;
/** How wide words are. Where nothing can be measured, a letter counts as a middling one. */
export function wide(text: string, font: string): number {
  if (ruler === undefined) ruler = typeof CanvasRenderingContext2D === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!ruler) return text.length * 7.5;
  ruler.font = font;
  return ruler.measureText(text).width * stretch[font.startsWith('650') ? 1 : 0];
}
/** How much wider the page sets words than the canvas measures them: a page may space or stretch its letters. */
const stretch = [1, 1];

export class Grid {
  readonly el = el('sx');
  readonly pen = document.createElement('textarea');
  readonly bar = document.createElement('textarea');
  readonly name = document.createElement('input');
  sheet: Sheet;
  active: At = { r: 0, c: 0 };
  /** The two ends of what is chosen. */
  from: At = { r: 0, c: 0 }; to: At = { r: 0, c: 0 };
  place = new Place();
  formulas = false;
  /** The heading row and columns that carry a funnel now. */
  funnels?: Range;
  found = new Map<number, number>(); foundNow = -1;
  /** What was pressed last, which the menu is about. */
  on: 'cells' | 'rows' | 'cols' | 'chart' = 'cells';
  typing?: Typing;
  /** The look of one cell, waiting for the cells that get it. */
  brush?: number;
  held?: { text: string; clip: Clip };
  readonly cards: Cards;
  readonly scroll = el('sx-scroll', 'grid'); private space = el('sx-space'); private over = el('sx-over'); private live = el('sx-live'); private handle = el('sx-handle');
  private body: Layer; private top: Layer; private left: Layer; private corner: Layer;
  private version = 0; /** Grows with every change of the workbook. */ revision = 0; private frame = 0; private drag?: Drag; private press?: { x: number; y: number; id: number; chart?: number };
  private seen = new Map<number, { active: At; from: At; to: At; x: number; y: number }>();
  /** The column where a row that is filled in with Tab began: Enter goes back under it. */
  private line?: number;
  private moving = false; private composing = false; private waiting?: () => void; private plainPaste = false; private used: At = { r: 0, c: 0 };
  private stop: () => void; private sizes?: ResizeObserver;

  constructor(host: HTMLElement, readonly editor: Editor, readonly o: GridHost) {
    this.sheet = editor.workbook.sheets.find((s) => !s.hidden) ?? editor.workbook.sheets[0];
    const layer = (cls: string): Layer => { const l = { el: el(`sx-layer ${cls}`, 'presentation'), rows: new Map(), area: el('sx-area'), now: el('sx-now') }; l.el.append(l.area, l.now); return l; };
    this.body = layer('body'); this.top = layer('top'); this.left = layer('left'); this.corner = layer('corner');
    this.space.append(this.corner.el, this.top.el, this.left.el, this.body.el);
    this.scroll.append(this.space); this.scroll.tabIndex = -1;
    this.scroll.setAttribute('aria-multiselectable', 'true');
    if (o.readOnly) this.scroll.setAttribute('aria-readonly', 'true');
    this.live.setAttribute('aria-live', 'polite');
    const fx = document.createElement('label'); fx.className = 'sx-fx';
    for (const x of [this.pen, this.bar]) { x.rows = 1; x.maxLength = LONGEST; x.spellcheck = false; x.dataset.noDraft = ''; x.setAttribute('autocapitalize', 'off'); x.setAttribute('autocomplete', 'off'); }
    this.pen.className = 'sx-pen'; this.name.className = 'sx-name'; this.name.dataset.noDraft = ''; this.name.autocomplete = 'off'; this.name.spellcheck = false;
    this.pen.readOnly = this.bar.readOnly = o.readOnly;
    fx.append(Object.assign(document.createElement('span'), { className: 'sx-sign', textContent: 'fx' }), this.bar); fx.firstElementChild!.setAttribute('aria-hidden', 'true');
    const line = el('sx-bar'), desk = el('sx-desk');
    line.append(this.name, fx); this.over.append(this.pen); desk.append(this.scroll, this.over);
    this.el.append(line, desk, this.live);
    host.append(this.el);
    this.cards = new Cards(this, this.body.el);
    this.place.touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.el.classList.toggle('touch', this.place.touch);
    if (this.place.touch) this.pen.inputMode = 'none';
    this.listen(desk);
    this.stop = editor.subscribe(() => this.refresh());
    if (typeof ResizeObserver === 'function') { this.sizes = new ResizeObserver(() => { this.cards.show(); this.later(); }); this.sizes.observe(this.scroll); }
    this.wording();
    this.measure(); this.draw(); this.tell(false);
  }
  /** Names in the language of now. */
  wording(): void {
    this.scroll.setAttribute('aria-label', `${this.sheet.name}, ${tp('sheet', '工作表')}`);
    this.name.setAttribute('aria-label', tp('Chosen cell', '揀咗嘅格仔')); this.name.title = tp('Type a place such as B20 and press Enter', '打個位，例如 B20，再撳 Enter');
    this.bar.setAttribute('aria-label', tp('What is in the cell', '格仔入面係乜'));
  }
  destroy(): void { this.stop(); this.sizes?.disconnect(); cancelAnimationFrame(this.frame); this.endDrag(); this.el.remove(); }

  // ---- What is chosen ----
  get whole(): { rows: boolean; cols: boolean } { const g = normal({ r1: this.from.r, c1: this.from.c, r2: this.to.r, c2: this.to.c }); return { rows: g.c1 === 0 && g.c2 === MAX_COLS - 1, cols: g.r1 === 0 && g.r2 === MAX_ROWS - 1 }; }
  get range(): Range {
    const g = normal({ r1: this.from.r, c1: this.from.c, r2: this.to.r, c2: this.to.c }), w = this.whole;
    return w.rows || w.cols ? g : spread(this.sheet, g);
  }
  /** What is chosen, no further than the sheet is filled. */
  get filled(): Range { const g = this.range, u = this.used; return { ...g, r2: Math.max(g.r1, Math.min(g.r2, u.r)), c2: Math.max(g.c1, Math.min(g.c2, u.c)) }; }
  /** Where a change goes: all that is chosen, empty cells too, and of whole lines only what is in use. */
  private get aim(): Range { return this.whole.rows || this.whole.cols ? this.filled : this.range; }
  select(from: At, to: At = from, active: At = from, show = true): void {
    const far = this.active.r !== active.r || this.active.c !== active.c;
    this.line = undefined; this.from = from; this.to = to; this.active = active; this.on = this.whole.rows ? 'rows' : this.whole.cols ? 'cols' : 'cells';
    if (this.cards.chosen !== undefined) this.cards.choose(undefined);
    this.measure();
    if (show) this.reveal(far ? active : to);
    this.draw(); this.tell(); this.o.looked();
  }
  choose(g: Range): void { this.select({ r: g.r1, c: g.c1 }, { r: g.r2, c: g.c2 }); }
  show(sheet: Sheet): void {
    if (sheet === this.sheet) return;
    if (!this.commit()) return;
    this.seen.set(this.sheet.id, { active: this.active, from: this.from, to: this.to, x: this.scroll.scrollLeft, y: this.scroll.scrollTop });
    this.sheet = sheet;
    const was = this.seen.get(sheet.id) ?? { active: { r: 0, c: 0 }, from: { r: 0, c: 0 }, to: { r: 0, c: 0 }, x: 0, y: 0 };
    Object.assign(this, { active: was.active, from: was.from, to: was.to });
    this.cards.choose(undefined);
    this.version++; this.wording(); this.measure();
    this.scroll.scrollTop = was.y; this.scroll.scrollLeft = was.x;
    this.draw(); this.tell(); this.o.looked();
  }
  /** Says what is chosen: in the two fields above, and to a screen reader. */
  private tell(aloud = true): void {
    const { r, c } = this.active, g = this.range, one = g.r1 === g.r2 && g.c1 === g.c2 || !!joined(this.sheet, r, c) && rangeName(joined(this.sheet, r, c)!) === rangeName(g), w = this.whole;
    const where = one ? refName(r, c) : w.rows && w.cols ? tp('All', '全部') : w.rows ? `${g.r1 + 1}:${g.r2 + 1}` : w.cols ? `${colName(g.c1)}:${colName(g.c2)}` : rangeName(g);
    if (document.activeElement !== this.name) this.name.value = where;
    if (this.typing) return;
    const raw = this.raw(r, c), shown = this.editor.text(this.sheet, r, c);
    this.bar.value = raw;
    this.fit(this.bar);
    const said = one ? `${where}: ${shown || tp('empty', '空')}${raw.startsWith('=') ? `, ${tp('formula', '公式')} ${raw}` : ''}` : `${where}, ${tp(`${g.r2 - g.r1 + 1} rows, ${g.c2 - g.c1 + 1} columns`, `${g.r2 - g.r1 + 1} 列，${g.c2 - g.c1 + 1} 欄`)}`;
    this.pen.setAttribute('aria-label', said);
    if (aloud) this.live.textContent = said;
  }
  /** What is in a cell, as a person types it. */
  raw(r: number, c: number): string { const m = joined(this.sheet, r, c); return editable(this.editor.workbook, this.sheet, m?.r1 ?? r, m?.c1 ?? c); }

  // ---- Drawing ----
  refresh(): void {
    if (!this.editor.workbook.sheets.includes(this.sheet)) { this.sheet = this.editor.workbook.sheets[0]; this.active = this.from = this.to = { r: 0, c: 0 }; this.wording(); }
    this.version++; this.revision++;
    this.measure(); this.draw(); this.tell(false);
    this.o.changed();
  }
  /** Draws everything anew, such as after the look or the marks changed. */
  again(): void { this.version++; this.measure(); this.draw(); }
  private family = 'sans-serif'; private set = '';
  private measure(): void {
    const style = getComputedStyle(this.el), of = `${style.fontFamily}|${style.letterSpacing}|${style.fontVariationSettings}|${document.fonts?.status}`;
    if (of !== this.set && this.el.isConnected) {
      this.set = of; this.family = style.fontFamily || 'sans-serif'; stretch[0] = stretch[1] = 1;
      const e = el('sx-live'), words = 'Measure 0123456789 words as they are'; e.textContent = words; this.el.append(e);
      [400, 650].forEach((weight, i) => {
        e.style.cssText = `width:auto;font-size:13.5px;font-weight:${weight}`;
        const real = e.getBoundingClientRect().width, drawn = wide(words, `${weight} 13.5px ${this.family}`);
        if (real && drawn) stretch[i] = Math.max(.7, Math.min(1.5, real / drawn));
      });
      e.remove();
    }
    this.used = extent(this.sheet);
    for (const m of this.sheet.merges) { this.used.r = Math.max(this.used.r, m.r2); this.used.c = Math.max(this.used.c, m.c2); }
    const w = this.whole;
    if (!this.place.measure(this.sheet, { r: w.cols ? 0 : Math.max(this.active.r, this.to.r), c: w.rows ? 0 : Math.max(this.active.c, this.to.c) }, this.used)) return;
    this.version++;
    this.space.style.width = `${this.place.head + this.place.cols.total}px`; this.space.style.height = `${this.place.top + this.place.rows.total}px`;
    this.scroll.setAttribute('aria-rowcount', String(this.place.rows.count)); this.scroll.setAttribute('aria-colcount', String(this.place.cols.count));
    this.el.style.setProperty('--sx-size', `${SIZE * this.place.zoom}px`);
  }
  private later(): void { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }
  private get view() { const s = this.scroll; return { w: s.clientWidth || 1000, h: s.clientHeight || 600, x: s.scrollLeft, y: s.scrollTop }; }
  /** The held rows and columns. Those that would leave no room for the others are let go of on the screen. */
  get holding(): { r: number; c: number; h: number; w: number } {
    const { rows, cols, top, head } = this.place, v = this.view, f = this.sheet.frozen;
    const r = rows.start(f.rows) <= (v.h - top) * .6 ? f.rows : 0, c = cols.start(f.cols) <= (v.w - head) * .6 ? f.cols : 0;
    return { r, c, h: rows.start(r), w: cols.start(c) };
  }
  draw(): void {
    const { rows, cols, top, head } = this.place, v = this.view, hold = this.holding;
    const lines = (axis: typeof rows, from: number, to: number) => { const out: number[] = []; for (let i = from; i < axis.count && axis.start(i) < to; i++) if (axis.size(i)) out.push(i); else { const n = next(axis, i, 1); if (n > i) i = n - 1; } return out; };
    const first = Math.max(hold.r, rows.at(v.y + hold.h) - 6), left = Math.max(hold.c, cols.at(v.x + hold.w) - 1);
    const bodyR = lines(rows, first, v.y + v.h + 220), bodyC = lines(cols, left, v.x + v.w + 120), heldR = lines(rows, 0, hold.h), heldC = lines(cols, 0, hold.w);
    this.fill(this.corner, heldR, heldC, true, true); this.fill(this.top, heldR, bodyC, true, false); this.fill(this.left, bodyR, heldC, false, true); this.fill(this.body, bodyR, bodyC, false, false);
    this.top.el.classList.toggle('held', hold.r > 0); this.left.el.classList.toggle('held', hold.c > 0); this.corner.el.classList.toggle('held', hold.r + hold.c > 0);
    const g = this.range, a = joined(this.sheet, this.active.r, this.active.c) ?? { r1: this.active.r, c1: this.active.c, r2: this.active.r, c2: this.active.c };
    const p = this.typing?.sheet === this.sheet ? this.typing.point : undefined, fill = this.drag?.kind === 'fill' ? this.drag.to : p && normal({ r1: p.a.r, c1: p.a.c, r2: p.b.r, c2: p.b.c }), area = fill ?? g, many = area.r1 !== a.r1 || area.c1 !== a.c1 || area.r2 !== a.r2 || area.c2 !== a.c2;
    // Where a finger can change a size: the one line that ends what is chosen, so that it scrolls from all the others.
    const w = this.whole, last = (axis: typeof rows, i: number) => { const n = Math.min(i, axis.count - 1); return axis.size(n) ? n : next(axis, n, -1); }, end = { rows: w.cols ? -1 : last(rows, g.r2), cols: w.rows ? -1 : last(cols, g.c2) };
    for (const h of this.space.querySelectorAll<HTMLElement>('.sx-head')) h.classList.toggle('grab', Number(h.dataset.row ?? NaN) === end.rows || Number(h.dataset.col ?? NaN) === end.cols);
    for (const l of [this.body, this.top, this.left, this.corner]) {
      const up = l === this.top || l === this.corner, side = l === this.left || l === this.corner;
      const box = (e: HTMLElement, x: Range, on: boolean) => {
        const r1 = up ? x.r1 : Math.max(x.r1, hold.r), r2 = up ? Math.min(x.r2, hold.r - 1) : Math.min(x.r2, rows.count - 1), c1 = side ? x.c1 : Math.max(x.c1, hold.c), c2 = side ? Math.min(x.c2, hold.c - 1) : Math.min(x.c2, cols.count - 1);
        e.hidden = !on || r1 > r2 || c1 > c2;
        if (!e.hidden) e.style.cssText = `left:${head + cols.start(c1)}px;top:${top + rows.start(r1)}px;width:${cols.start(c2 + 1) - cols.start(c1)}px;height:${rows.start(r2 + 1) - rows.start(r1)}px`;
      };
      box(l.area, area, many && this.cards.chosen === undefined); box(l.now, a, this.cards.chosen === undefined);
      l.area.classList.toggle('filling', !!fill);
    }
    this.place4(g, hold);
    this.cards.draw(v);
    this.putPen();
  }
  /** The small square at the end of what is chosen. */
  private place4(g: Range, hold: { r: number; c: number }): void {
    const { rows, cols, top, head } = this.place, w = this.whole, off = w.rows || w.cols || this.cards.chosen !== undefined || (this.o.readOnly && !this.place.touch) || !!this.typing;
    this.handle.hidden = off;
    if (off) return;
    const layer = g.r2 < hold.r ? (g.c2 < hold.c ? this.corner : this.top) : g.c2 < hold.c ? this.left : this.body;
    if (this.handle.parentNode !== layer.el) layer.el.append(this.handle);
    this.handle.style.left = `${head + cols.start(g.c2 + 1)}px`; this.handle.style.top = `${top + rows.start(g.r2 + 1)}px`;
  }
  private fill(l: Layer, rows: number[], cols: number[], heads: boolean, numbers: boolean): void {
    const { rows: R, cols: C, top, head } = this.place, sig = `${this.version}:${cols[0]}:${cols.length}`, g = this.range, keep = new Set<number>();
    const put = (r: number, make: () => HTMLElement, y: number, h: number, mark: string) => {
      keep.add(r);
      let row = l.rows.get(r);
      if (!row || row.sig !== mark) { const e = make(); e.style.top = `${y}px`; e.style.height = `${h}px`; if (row) row.el.replaceWith(e); else l.el.append(e); l.rows.set(r, (row = { sig: mark, el: e })); }
      return row.el;
    };
    if (heads) {
      const row = put(-1, () => {
        const e = el('sx-row sx-heads', 'row'); e.setAttribute('aria-rowindex', '1');
        if (numbers) { const all = el('sx-head all', 'columnheader'); all.style.width = `${head}px`; all.style.left = '0'; all.title = tp('Choose every cell', '揀晒所有格仔'); all.setAttribute('aria-label', all.title); e.append(all); }
        for (const c of cols) { const h = el('sx-head', 'columnheader'); h.dataset.col = String(c); h.style.left = `${head + C.start(c)}px`; h.style.width = `${C.size(c)}px`; h.textContent = colName(c); h.setAttribute('aria-colindex', String(c + 1)); if (!this.o.readOnly) h.append(Object.assign(el('sx-grip'), { title: tp('Pull to change the width; press twice to fit', '拉住改闊度，撳兩下啱啱好') })); e.append(h); }
        return e;
      }, 0, top, sig);
      for (const h of row.children) { const c = Number((h as HTMLElement).dataset.col); if (c >= 0) h.classList.toggle('on', c >= g.c1 && c <= g.c2); }
    }
    const merges = this.sheet.merges.length ? this.sheet.merges.filter((m) => rows.length && cols.length && m.r1 <= rows[rows.length - 1] && m.r2 >= rows[0] && m.c1 <= cols[cols.length - 1] && m.c2 >= cols[0]) : [];
    for (const r of rows) {
      const row = put(r, () => {
        const e = el('sx-row', 'row'), h = R.size(r); e.setAttribute('aria-rowindex', String(r + 1));
        if (numbers) { const n = el('sx-head n', 'rowheader'); n.dataset.row = String(r); n.style.left = '0'; n.style.width = `${head}px`; n.textContent = String(r + 1); if (!this.o.readOnly) n.append(Object.assign(el('sx-grip'), { title: tp('Pull to change the height; press twice to fit', '拉住改高度，撳兩下啱啱好') })); e.append(n); }
        for (const c of cols) {
          const m = merges.find((x) => r >= x.r1 && r <= x.r2 && c >= x.c1 && c <= x.c2);
          // A joined cell is drawn once, in the first of its rows and columns that is here.
          if (!m) e.append(this.cell(r, c, C.size(c), h));
          else if ((r === m.r1 || r === rows[0]) && (c === m.c1 || c === cols[0])) { const x = this.cell(m.r1, m.c1, C.start(m.c2 + 1) - C.start(m.c1), R.start(m.r2 + 1) - R.start(m.r1)); x.style.top = `${R.start(m.r1) - R.start(r)}px`; x.classList.add('joined'); e.append(x); }
        }
        return e;
      }, top + R.start(r), R.size(r), sig);
      if (numbers) row.firstElementChild!.classList.toggle('on', r >= g.r1 && r <= g.r2);
    }
    for (const [r, row] of l.rows) if (!keep.has(r)) { row.el.remove(); l.rows.delete(r); }
  }
  private cell(r: number, c: number, w: number, h: number): HTMLElement {
    const { sheet, editor } = this, wb = editor.workbook, key = keyOf(r, c), cell = sheet.cells.get(key), e = el('sx-cell', 'gridcell');
    const style = wb.styles[cell?.s ?? styleUnder(sheet.styled, r, c)] ?? wb.styles[0], s = e.style, zoom = this.place.zoom, v = cell?.v ?? null;
    s.left = `${this.place.head + this.place.cols.start(c)}px`; s.width = `${w}px`; s.height = `${h}px`;
    e.dataset.cell = refName(r, c); e.setAttribute('aria-colindex', String(c + 1));
    const formula = this.formulas && cell?.f !== undefined, shown = formula ? { text: `=${cell!.f}`, color: undefined } : cell ? formatValue(v, style.numFmt, wb.date1904) : { text: '', color: undefined };
    const number = typeof v === 'number' && !formula, align = style.align ?? (number ? 'right' : typeof v === 'boolean' || v instanceof CellError ? 'center' : 'left');
    if (align !== 'left') s.textAlign = align;
    if (style.fontName) s.fontFamily = JSON.stringify(style.fontName);
    if (style.bold) s.fontWeight = '650';
    if (style.italic) s.fontStyle = 'italic';
    if (style.underline) s.textDecoration = 'underline';
    if (style.fill) { s.background = style.fill; s.color = '#1a1b21'; }
    const ink = shown.color ?? style.color;
    // A colour of the file is for white paper, so in the dark look it lies on it.
    if (ink) { s.color = ink; if (!style.fill) e.classList.add('inked'); }
    for (const side of ['top', 'right', 'bottom', 'left'] as const) { const b = style.border?.[side]; if (b) s.setProperty(`border-${side}`, `${b.style === 'medium' ? 2 : b.style === 'thick' ? 3 : 1}px ${/dash/i.test(b.style) ? 'dashed' : b.style === 'dotted' ? 'dotted' : b.style === 'double' ? 'double' : 'solid'} ${b.color ?? 'currentColor'}`); }
    if (sheet.frozen.rows > r) e.classList.add('held');
    if (shown.text) {
      const t = document.createElement('span'), wrap = style.wrap || (shown.text.includes('\n') && !number), weight = style.bold ? 650 : 400;
      const family = s.fontFamily || this.family, base = style.fontSize ? style.fontSize * 4 / 3 : SIZE;
      const over = wrap ? shown.text.slice(0, 2000).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(wide(l, `${weight} ${base * zoom}px ${family}`) / Math.max(20, w - 20))), 0) : 0, fit = letters(h, zoom, over, base), font = `${weight} ${fit.size}px ${family}`;
      t.textContent = shown.text;
      if (style.fontSize || fit.size < SIZE * zoom) s.fontSize = `${fit.size}px`;
      if (fit.line) s.lineHeight = `${fit.line}px`;
      if (fit.pad !== undefined) s.paddingBlock = `${fit.pad}px`;
      // A line that has no room is left out whole.
      if (wrap && fit.pad !== undefined) { t.style.overflow = 'hidden'; t.style.maxHeight = `${fit.line ?? Math.floor((h - 1) / (fit.size * 1.45)) * fit.size * 1.45}px`; }
      if (wrap) e.classList.add('wrap');
      else {
        const need = wide(shown.text, font), room = w - 20;
        // A number is shown whole or not at all: a part of one would be another number.
        if (number && need > room) e.classList.add('tight');
        if (number && need > room + 14) { t.textContent = '#'.repeat(Math.max(1, Math.floor(room / (9 * zoom)))); e.title = shown.text; }
        else if (need > room && typeof v === 'string' && align === 'left' && !joined(sheet, r, c)) {
          // Long words go on over the empty cells beside them.
          let free = w, n = c + 1;
          const empty = (i: number) => { const x = sheet.cells.get(keyOf(r, i)); return (x?.v ?? null) === null && !joined(sheet, r, i); };
          while (free < need + 20 && n < this.place.cols.count && n !== sheet.frozen.cols && empty(n)) free += this.place.cols.size(n++);
          if (free > w) { e.classList.add('long'); t.style.maxWidth = `${free - 12}px`; }
        }
      }
      e.append(t);
    }
    if (cell?.f !== undefined && editor.report.stale.has(nodeId(sheet.id, key))) {
      e.classList.add('stale');
      e.title = tp('Not worked out here: this is the value saved in the file and it may be out of date.', '呢度計唔到：呢個係檔案儲低嘅值，可能過咗時。');
      e.setAttribute('aria-description', e.title);
    }
    if (cell?.note) e.classList.add('noted');
    const cut = this.held?.clip;
    if (cut?.cut && cut.sheet === sheet && r >= cut.area.r1 && r <= cut.area.r2 && c >= cut.area.c1 && c <= cut.area.c2) e.classList.add('cut');
    if (this.found.size) { const id = sheet.id * 2 ** 35 + key; if (id === this.foundNow) e.classList.add('found', 'this'); else if (this.found.has(id)) e.classList.add('found'); }
    const f = this.funnels;
    if (f && r === f.r1 && c >= f.c1 && c <= f.c2) {
      const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.className = `sx-funnel${sheet.filter?.columns.has(c) || (sheet.filter?.file?.has(c) && !sheet.filter.file.get(c)!.endsWith('/>')) ? ' on' : ''}`; b.dataset.funnel = String(c);
      b.setAttribute('aria-label', `${tp('Sort and filter', '排序同篩選')}: ${shown.text || colName(c)}`); b.title = b.getAttribute('aria-label')!;
      e.classList.add('headed'); e.append(b);
    }
    return e;
  }

  // ---- Places on the screen ----
  /** A cell as it stands in the window of the grid. */
  boxOf(g: Range): { x: number; y: number; w: number; h: number } {
    const { rows, cols, top, head } = this.place, hold = this.holding, v = this.view;
    return { x: head + cols.start(g.c1) - (g.c1 < hold.c ? 0 : v.x), y: top + rows.start(g.r1) - (g.r1 < hold.r ? 0 : v.y), w: cols.start(Math.min(cols.count, g.c2 + 1)) - cols.start(g.c1), h: rows.start(Math.min(rows.count, g.r2 + 1)) - rows.start(g.r1) };
  }
  rectOf(r: number, c: number): DOMRect { const b = this.boxOf(joined(this.sheet, r, c) ?? { r1: r, c1: c, r2: r, c2: c }), o = this.scroll.getBoundingClientRect(); return new DOMRect(o.left + b.x, o.top + b.y, b.w, b.h); }
  /** What lies under a point: a cell, or the number or letters at its edge. */
  private under(x: number, y: number): { r: number; c: number; edge?: 'rows' | 'cols' | 'all' } {
    const o = this.scroll.getBoundingClientRect(), { rows, cols, top, head } = this.place, hold = this.holding, v = this.view, px = x - o.left - head, py = y - o.top - top;
    return { r: rows.at(Math.max(0, py < hold.h ? py : py + v.y)), c: cols.at(Math.max(0, px < hold.w ? px : px + v.x)), edge: px < 0 && py < 0 ? 'all' : px < 0 ? 'rows' : py < 0 ? 'cols' : undefined };
  }
  reveal(at: At): void {
    const { rows, cols, top, head } = this.place, hold = this.holding, v = this.view, s = this.scroll, w = this.whole;
    if (at.r >= hold.r && !w.cols) { const y = rows.start(Math.min(at.r, rows.count - 1)), h = rows.size(at.r); if (y < v.y + hold.h) s.scrollTop = y - hold.h; else if (y + h > v.y + v.h - top) s.scrollTop = Math.min(y - hold.h, y + h - v.h + top + 14); }
    if (at.c >= hold.c && !w.rows) { const x = cols.start(Math.min(at.c, cols.count - 1)), n = cols.size(at.c); if (x < v.x + hold.w) s.scrollLeft = x - hold.w; else if (x + n > v.x + v.w - head) s.scrollLeft = Math.min(x - hold.w, x + n - v.w + head + 14); }
  }

  // ---- Typing ----
  /** Starts typing in the chosen cell: over what is there, or in it. */
  edit(free: boolean, start?: string): boolean {
    if (this.o.readOnly || this.typing) return !!this.typing;
    const m = joined(this.sheet, this.active.r, this.active.c), r = m?.r1 ?? this.active.r, c = m?.c1 ?? this.active.c, before = this.raw(r, c);
    if (this.place.touch && this.pen.inputMode === 'none') { this.pen.inputMode = 'text'; if (document.activeElement === this.pen && !this.composing && (start === undefined || start !== this.pen.value)) { this.pen.blur(); this.pen.focus({ preventScroll: true }); } }
    this.typing = { sheet: this.sheet, r, c, before, free };
    if (start !== undefined || free) { const text = start ?? before; this.pen.value = text; this.pen.setSelectionRange(text.length, text.length); }
    this.bar.value = this.pen.value;
    this.el.classList.add('typing');
    this.reveal({ r, c }); this.draw(); this.o.looked();
    return true;
  }
  /** The words typed so far, wherever they are typed. */
  get text(): string { return (document.activeElement === this.bar ? this.bar : this.pen).value; }
  private typed(field: HTMLTextAreaElement, point?: Pointed): void {
    if (!this.typing) this.edit(field === this.bar, field === this.bar ? undefined : this.composing ? undefined : field.value);
    if (!this.typing) return;
    const other = field === this.pen ? this.bar : this.pen;
    if (other.value !== field.value) other.value = field.value;
    // Only pointing leaves a place that can still be changed for another. Anything typed settles it.
    if (this.typing.point || point) { this.typing.point = point; this.later(); }
    // A formula that wants a place leaves the sheet where the person has brought it to find one.
    if (!point && this.stage !== 'waits') this.reveal(this.typing);
    this.fit(this.bar); this.putPen(); this.o.changed();
  }
  private end(): void {
    this.typing = undefined; this.pen.value = ''; this.el.classList.remove('typing');
    if (this.place.touch) this.pen.inputMode = 'none';
    this.draw(); this.tell(false); this.o.looked();
  }
  /** What was typed, ready for a cell, or the reason why it is not. `finish`: the person says it is complete, so brackets left open at its end are closed. */
  private ready(finish: boolean): string {
    const text = this.text, p = this.typing?.point;
    // A place put in front of another would be read together with it, as a name that nothing has.
    if (p?.text === text && /^[\p{L}\p{N}_$.#"'({\uff02\uff08]/u.test(text.slice(p.to))) { const at = text.slice(p.from, p.to); throw new Error(tp(`Type a sign such as + or a comma behind ${at}.`, `喺 ${at} 後面打返個符號，例如 + 或者逗號。`)); }
    return finish ? closed(text) : text;
  }
  /** Puts what was typed into its cell. False: it was refused, the reason was said, and the typing goes on. */
  commit(finish = false): boolean {
    this.settle();
    const t = this.typing;
    if (!t) return true;
    if (this.text !== t.before) {
      try { const text = this.ready(finish); this.typing = undefined; if (text !== t.before) this.editor.setInput(t.sheet, t.r, t.c, text); }
      catch (e) { this.typing = t; this.o.say((e as Error).message); return false; }
    }
    this.end();
    return true;
  }
  cancel(): void { const was = this.typing && this.text !== this.typing.before; this.end(); if (was) this.o.changed(); }
  /** What would be lost if the file were kept as it is now. */
  get pending(): { sheet: Sheet; r: number; c: number; text: string } | undefined { const t = this.typing, text = this.text; return t && text !== t.before ? { sheet: t.sheet, r: t.r, c: t.c, text } : undefined; }
  private fit(field: HTMLTextAreaElement): void { const n = Math.min(5, field.value.split('\n').length); field.rows = Math.max(1, n); }
  private putPen(): void {
    const t = this.typing, at = t ?? this.active, p = this.pen.style;
    if (t && t.sheet !== this.sheet) { p.visibility = 'hidden'; return; }
    p.visibility = '';
    const m = joined(this.sheet, at.r, at.c) ?? { r1: at.r, c1: at.c, r2: at.r, c2: at.c }, b = this.boxOf(m), v = this.view;
    let w = b.w, h = b.h;
    if (t) {
      const lines = this.pen.value.split('\n'), need = Math.max(...lines.map((l) => wide(l, `400 ${SIZE * this.place.zoom}px ${this.family}`))) + 28, most = Math.max(b.w, v.w - Math.max(0, b.x) - 8);
      w = Math.min(most, Math.max(b.w, need)); h = Math.max(b.h, 12 + 20 * this.place.zoom * Math.min(10, lines.length + Math.floor(need / most)));
      // One line stands in the middle, where the cell shows it.
      p.paddingTop = lines.length === 1 && need <= most ? `${Math.max(0, (h - 4 - SIZE * 1.4 * this.place.zoom) / 2)}px` : '';
    }
    // It stays inside the window, so that the browser never scrolls to reach it.
    const x = Math.max(0, Math.min(b.x, v.w - Math.min(w, v.w))), y = Math.max(0, Math.min(b.y, v.h - Math.min(h, v.h)));
    p.transform = `translate(${x}px, ${y}px)`; p.width = `${Math.min(w, v.w)}px`; p.height = `${Math.min(h, v.h)}px`;
  }
  focus(): void { if (document.activeElement !== this.pen) this.pen.focus({ preventScroll: true }); }

  // ---- Pointing at cells while a formula is typed ----
  private field(): HTMLTextAreaElement { return document.activeElement === this.bar ? this.bar : this.pen; }
  get stage(): Stage {
    const t = this.typing, f = this.field(), at = f.selectionStart;
    if (!t) return 'nothing';
    if (t.sheet !== this.sheet) return 'words';
    return t.point?.text === f.value && t.point.to === at && at === f.selectionEnd ? 'pointed' : waits(f.value, at) ? 'waits' : 'words';
  }
  /** Puts the cells from `a` to `b` into the formula: at the caret, or instead of what is marked or was just pointed at. */
  private point(a: At, b: At, whole?: 'rows' | 'cols'): void {
    const f = this.field(), was = this.stage === 'pointed' ? this.typing!.point : undefined, from = was?.from ?? f.selectionStart;
    // What a joined cell says stands in its first one.
    const first = (x: At): At => { const m = joined(this.sheet, x.r, x.c); return m ? { r: m.r1, c: m.c1 } : x; };
    const p = whole === 'rows' ? { r: a.r, c: 0 } : whole ? { r: 0, c: a.c } : first(a), q = whole === 'rows' ? { r: b.r, c: MAX_COLS - 1 } : whole ? { r: MAX_ROWS - 1, c: b.c } : first(b), g = normal({ r1: p.r, c1: p.c, r2: q.r, c2: q.c });
    const text = whole === 'rows' ? `${g.r1 + 1}:${g.r2 + 1}` : whole ? `${colName(g.c1)}:${colName(g.c2)}` : rangeName(g);
    f.setRangeText(text, from, was?.to ?? f.selectionEnd, 'end');
    this.typed(f, { from, to: from + text.length, a: p, b: q, text: f.value, whole });
  }
  /** Has an input method put down what it is still working on, before a press or a command uses what is typed. */
  private settle(): void {
    if (!this.composing) return;
    const back = this.hold();
    this.field().blur(); back();
    this.composing = false;
    if (this.typing?.begun && !this.pen.value) this.cancel();
  }

  // ---- Keys ----
  /** The cell an arrow leads to from another, over what is out of sight; with Ctrl the end of what is filled. */
  private beside(start: At, dr: number, dc: number, far: boolean, whole = true): At {
    const { rows, cols } = this.place, m = whole ? joined(this.sheet, start.r, start.c) : undefined, at = m ? { r: dr > 0 ? m.r2 : m.r1, c: dc > 0 ? m.c2 : m.c1 } : start;
    return far ? leap(this.sheet, at, dr, dc) : { r: dr ? next(rows, Math.min(at.r, rows.count - 1), dr) : at.r, c: dc ? next(cols, Math.min(at.c, cols.count - 1), dc) : at.c };
  }
  private go(e: KeyboardEvent, dr: number, dc: number): void {
    let to = this.beside(e.shiftKey ? this.to : this.active, dr, dc, e.ctrlKey || e.metaKey, !e.shiftKey);
    if (e.shiftKey) this.select(this.from, to, this.active); else { const j = joined(this.sheet, to.r, to.c); if (j) to = { r: j.r1, c: j.c1 }; this.select(to); }
  }
  /** Enter and Tab: to the next cell, or round inside what is chosen. */
  step(dr: number, dc: number): void {
    const g = this.range, { rows, cols } = this.place, one = g.r1 === g.r2 && g.c1 === g.c2 || !!joined(this.sheet, g.r1, g.c1) && rangeName(joined(this.sheet, g.r1, g.c1)!) === rangeName(g), w = this.whole;
    if (one || w.rows || w.cols) { const j = joined(this.sheet, this.active.r, this.active.c), at = { r: dr > 0 && j ? j.r2 : this.active.r, c: dc > 0 && j ? j.c2 : this.active.c }, began = this.line ?? this.active.c; this.select({ r: dr ? next(rows, at.r, dr) : at.r, c: dc ? next(cols, at.c, dc) : dr > 0 ? began : at.c }); if (dc) this.line = began; return; }
    let { r, c } = this.active;
    const turn = () => { r += dr; c += dc; if (r > g.r2) { r = g.r1; c++; } else if (r < g.r1) { r = g.r2; c--; } if (c > g.c2) { c = g.c1; if (dc) r++; } else if (c < g.c1) { c = g.c2; if (dc) r--; } if (r > g.r2) r = g.r1; else if (r < g.r1) r = g.r2; };
    for (let n = 0; n < 10_000; n++) { turn(); if (rows.size(r) && cols.size(c)) break; }
    this.select(this.from, this.to, { r, c });
  }
  private key(e: KeyboardEvent): void {
    // What an input method takes for itself is not a command.
    if (e.isComposing || e.keyCode === 229) return;
    const c = e.ctrlKey || e.metaKey, k = e.key, low = k.toLowerCase(), t = this.typing, done = () => { e.preventDefault(); e.stopPropagation(); };
    const arrow = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[k];
    if (t) {
      if (k === 'Escape') { done(); this.cancel(); this.focus(); }
      else if (k === 'Enter' && (e.altKey || (c && e.shiftKey))) { done(); const f = this.field(); f.setRangeText('\n', f.selectionStart, f.selectionEnd, 'end'); this.typed(f); }
      else if (k === 'Enter' && c) { done(); this.everywhere(); }
      else if (k === 'Enter' || k === 'Tab') { done(); if (this.commit(true)) { this.focus(); if (k === 'Enter') this.step(e.shiftKey ? -1 : 1, 0); else this.step(0, e.shiftKey ? -1 : 1); } }
      else if (k === 'F2') { done(); t.free = !t.free; }
      else if (k === 'F4') { done(); this.hold4(); }
      else if (arrow && !t.free && !e.altKey) {
        // With letters marked in a formula, the arrows go on marking them.
        const f = this.field(), stage = f.selectionStart === f.selectionEnd ? this.stage : 'words';
        if (stage === 'waits' || stage === 'pointed') {
          done();
          const was = stage === 'pointed' ? t.point : undefined, from = was?.b ?? { r: t.r, c: t.c }, b = this.beside(from, ...arrow, c);
          // At the edge there is nothing to go to, and a cell never points at itself by that.
          if (b.r !== from.r || b.c !== from.c) { this.point(e.shiftKey && was ? was.a : b, b); this.reveal(b); }
        } else if (this.field() === this.pen && !e.shiftKey) { done(); if (this.commit()) this.go(e, ...arrow); }
      }
      return;
    }
    if (arrow && e.altKey) return;
    if (arrow) { done(); this.go(e, ...arrow); return; }
    const { rows, cols } = this.place, v = this.view, hold = this.holding, used = this.used;
    if (k === 'Enter') { done(); if (this.cards.chosen !== undefined) return; this.step(e.shiftKey ? -1 : 1, 0); }
    else if (k === 'Tab') { if (this.leaving) { this.leaving = false; return; } done(); this.step(0, e.shiftKey ? -1 : 1); }
    else if (k === 'Home') { done(); const to = { r: c ? 0 : this.to.r, c: 0 }; if (e.shiftKey) this.select(this.from, to, this.active); else this.select({ r: c ? 0 : this.active.r, c: 0 }); this.scroll.scrollLeft = 0; if (c) this.scroll.scrollTop = 0; }
    else if (k === 'End') { done(); const r = c ? used.r : this.active.r; let x = c ? used.c : 0; if (!c) for (let i = used.c; i > 0; i--) if ((this.sheet.cells.get(keyOf(r, i))?.v ?? null) !== null) { x = i; break; } const to = { r, c: x }; if (e.shiftKey) this.select(this.from, to, this.active); else this.select(to); }
    else if (k === 'PageDown' || k === 'PageUp') {
      done();
      const by = k === 'PageDown' ? 1 : -1;
      if (c) { const all = this.editor.workbook.sheets.filter((s) => !s.hidden || s === this.sheet), to = all[all.indexOf(this.sheet) + by]; if (to) this.show(to); return; }
      const page = Math.max(rows.size(this.active.r), v.h - this.place.top - hold.h - 34), from = e.shiftKey ? this.to : this.active;
      let r = rows.at(Math.max(0, rows.start(from.r) + by * page));
      if (!rows.size(r)) r = next(rows, r, -by);
      const to = { r, c: from.c };
      if (e.shiftKey) this.select(this.from, to, this.active); else this.select(to);
    }
    else if (k === ' ' && c && e.shiftKey || c && low === 'a') { done(); this.all(); }
    else if (k === ' ' && c) { done(); const g = this.range; this.select({ r: 0, c: g.c1 }, { r: MAX_ROWS - 1, c: g.c2 }, this.active, false); }
    else if (k === ' ' && e.shiftKey) { done(); const g = this.range; this.select({ r: g.r1, c: 0 }, { r: g.r2, c: MAX_COLS - 1 }, this.active, false); }
    else if (k === 'Escape') {
      if (this.brush !== undefined || this.held) { done(); this.brush = undefined; this.held = undefined; this.again(); this.o.looked(); }
      // As in the words of a document: Escape and then Tab leads out.
      this.leaving = true;
      return;
    }
    else if (k === 'F2') { done(); this.edit(true); }
    else if ((k === 'Delete' || k === 'Backspace') && !this.o.readOnly) { done(); this.attempt(() => this.editor.clear(this.sheet, this.range)); }
    else if (c && low === 'z' && !e.altKey) { done(); if (e.shiftKey) this.redo(); else this.undo(); }
    else if (c && low === 'y') { done(); this.redo(); }
    else if (c && (low === 'd' || low === 'r') && !this.o.readOnly) { done(); this.copyOn(low === 'd'); }
    else if (c && low === 'v' && e.shiftKey) this.plainPaste = true;
    else if (c && k === ';' && !this.o.readOnly) { done(); const d = new Date(), two = (n: number) => String(n).padStart(2, '0'); this.edit(true, `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`); this.o.changed(); }
    if (k !== 'Shift' && k !== 'Tab') this.leaving = false;
  }
  private leaving = false;
  /** F4: the place at the caret is held, in the four ways there are. */
  private hold4(): void {
    const f = this.field();
    if (!isFormula(f.value)) return;
    for (const m of f.value.matchAll(/(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(])/g)) {
      const from = m.index, to = from + m[0].length;
      if (f.selectionStart < from || f.selectionStart > to) continue;
      const now = (m[1] ? 2 : 0) + (m[3] ? 1 : 0), way = [3, 2, 0, 1][now];
      f.setRangeText(`${way & 2 ? '$' : ''}${m[2]}${way & 1 ? '$' : ''}${m[4]}`, from, to, 'end');
      this.typed(f);
      return;
    }
  }
  all(): void { this.select({ r: 0, c: 0 }, { r: MAX_ROWS - 1, c: MAX_COLS - 1 }, this.active, false); }
  /** Puts what was typed into every chosen cell. */
  private everywhere(): void {
    const t = this.typing!, g = this.aim, list: At[] = [];
    if ((g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) > 1_000_000) { this.o.say(tp('That selection is too large for one change.', '揀得太大，一次改唔晒。')); return; }
    // What is out of sight is left as it is, but for the very cell that is typed in.
    const seen = inSight(this.sheet);
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) { const m = joined(this.sheet, r, c); if ((!m || (m.r1 === r && m.c1 === c)) && (seen(r, c) || (r === t.r && c === t.c))) list.push({ r, c }); }
    const was = this.typing;
    try { const text = this.ready(true); this.typing = undefined; checkFormula(text); this.editor.setCells(t.sheet, list.map((x) => ({ ...x, input: text }))); } catch (e) { this.typing = was; this.o.say((e as Error).message); return; }
    this.end(); this.focus();
  }

  // ---- Changes that say why when they cannot be made ----
  attempt(change: () => void): boolean {
    if (!this.commit()) return false;
    try { change(); return true; } catch (e) { this.o.say((e as Error).message); this.draw(); return false; }
  }
  undo(): void { if (this.typing) { this.cancel(); return; } this.editor.undo(); this.back(); }
  redo(): void { if (!this.commit()) return; this.editor.redo(); this.back(); }
  /** Brings the person to what was undone or done again. */
  private back(): void { const was = this.editor.changed; if (!was) return; if (was.sheet !== this.sheet) this.show(was.sheet); this.choose(was.range); }
  /** Copies the first row down, or the first column to the right, over what is chosen. */
  copyOn(down: boolean): void {
    const g = this.aim, axis = down ? this.sheet.rows : this.sheet.cols, lines = down ? seenLines(axis, g.r1, g.r2) : seenLines(axis, g.c1, g.c2);
    // With one line chosen, it is the line before it that is copied. Lines out of sight are neither copied nor changed.
    if (lines.length === 1) { let i = lines[0] - 1; while (i >= 0 && axis.get(i)?.hidden) i--; if (i < 0) return; lines.unshift(i); }
    this.attempt(() => {
      const from = lines[0] ?? (down ? g.r1 : g.c1), clip = this.editor.copy(this.sheet, down ? { ...g, r1: from, r2: from } : { ...g, c1: from, c2: from }), n = lines.length - 1;
      this.editor.paste(down ? { ...clip, merges: [], rows: Array(n).fill(from), cells: Array(n).fill(clip.cells[0]) } : { ...clip, merges: [], cols: Array(n).fill(from), cells: clip.cells.map((x) => Array(n).fill(x[0])) }, this.sheet, down ? { r: lines[1], c: g.c1 } : { r: g.r1, c: lines[1] });
    });
  }

  // ---- The clipboard ----
  private take(e: ClipboardEvent, cut: boolean): void {
    if (this.typing || this.cards.chosen !== undefined || !e.clipboardData || (cut && this.o.readOnly) || e.target !== this.pen) return;
    e.preventDefault();
    const { rows, cols } = this.place, seen = { row: (r: number) => r >= rows.count || rows.size(r) > 0, col: (c: number) => c >= cols.count || cols.size(c) > 0 };
    try {
      // One empty cell is a line with nothing in it. No words at all would say that nothing was copied.
      const clip = this.editor.copy(this.sheet, this.range, cut), lines = words(this.editor, this.sheet, this.range, seen.row, seen.col), text = lines.map((l) => l.map(tsvCell).join('\t')).join('\n') || '\n';
      e.clipboardData.setData('text/plain', text);
      e.clipboardData.setData('text/html', `<table>${lines.map((l) => `<tr>${l.map((x) => `<td>${escapeXml(x).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('')}</table>`);
      this.held = { text, clip };
      this.live.textContent = cut ? tp('Cut. Paste it where it should go.', '剪咗，去要放嘅位貼上。') : tp('Copied', '複製咗');
    } catch (x) { this.o.say((x as Error).message); }
    this.again();
  }
  private put(e: ClipboardEvent): void {
    if (this.typing || this.o.readOnly || e.target !== this.pen) return;
    const text = e.clipboardData?.getData('text/plain'), plain = this.plainPaste;
    this.plainPaste = false; e.preventDefault();
    if (text) this.paste(text, plain);
  }
  /** Puts words, or the cells they came from, at what is chosen. What is larger than they are is filled with them. */
  paste(text: string | undefined, plain = false): void {
    const g = this.aim, full = this.range, at = { r: g.r1, c: g.c1 }, own = this.held && (text === undefined || lineEnds(text) === lineEnds(this.held.text)) ? this.held : undefined;
    // One joined cell is one place, however many it covers; of other cells only those in sight are filled.
    const place = joined(this.sheet, g.r1, g.c1), single = place && rangeName(place) === rangeName(full);
    const high = (x: Range) => (single ? 1 : seenLines(this.sheet.rows, x.r1, x.r2).length), across = (x: Range) => (single ? 1 : seenLines(this.sheet.cols, x.c1, x.c2).length);
    const times = (have: number, want: number) => (want > have && want % have === 0 ? want / have : 1);
    const again = <T>(list: T[], n: number): T[] => Array.from({ length: n }, () => list).flat();
    this.attempt(() => {
      let to: Range;
      if (own && !plain) {
        const { clip } = own, n = clip.merges.length || clip.cut ? 1 : times(clip.rows.length, full.r2 - full.r1 >= 1_000_000 ? 1 : high(full)), m = clip.merges.length || clip.cut ? 1 : times(clip.cols.length, full.c2 - full.c1 >= 16_000 ? 1 : across(full));
        if (n * m * clip.rows.length * clip.cols.length > 1_000_000) throw new SheetError('That selection is too large for one change.', '揀得太大，一次改唔晒。');
        const done = this.editor.paste({ ...clip, rows: again(clip.rows, n), cols: again(clip.cols, m), cells: again(clip.cells.map((x) => again(x, m)), n) }, this.sheet, at);
        // What was cut is in its new place now, so pasting once more copies it from there.
        if (done.moved) this.held = { text: own.text, clip: this.editor.copy(this.sheet, done.range) };
        to = done.range;
      } else {
        if (!text && !own) return;
        if ((text?.length ?? 0) > PASTE) throw new SheetError('Too much text to paste here at once.', '一次過貼嘅文字太多喇。');
        const values: (string | { value: Value; look?: string })[][] = own ? own.clip.cells.map((x) => x.map((cell) => ({ value: cell?.v ?? null, look: this.editor.workbook.styles[cell?.s ?? 0]?.numFmt }))) : parseTsv(text!);
        if (!own) this.held = undefined;
        const width = Math.max(...values.map((x) => x.length)), n = times(values.length, high(g)), m = values.every((x) => x.length === width) ? times(width, across(g)) : 1;
        to = this.editor.write(this.sheet, at, again(values, n).map((line) => again(line, m).map((x) => (typeof x === 'string' ? { input: x } : x))));
      }
      this.choose(to);
    });
  }

  // ---- Mouse and finger ----
  private listen(desk: HTMLElement): void {
    const s = this.scroll, { pen, bar, name } = this;
    s.addEventListener('scroll', () => { if (this.cards.chosen === undefined || !this.cards.moving) this.later(); this.putPen(); }, { passive: true });
    s.addEventListener('pointerdown', (e) => this.down(e));
    // After a tap the browser sends a mouse press too, which would give the focus to the sheet and so end the typing.
    s.addEventListener('mousedown', (e) => { if (e.button !== 1) e.preventDefault(); });
    s.addEventListener('focus', (e) => { if (e.target === s) (e.relatedTarget === bar ? bar : pen).focus({ preventScroll: true }); });
    s.addEventListener('dblclick', (e) => this.double(e));
    s.addEventListener('click', (e) => { const f = (e.target as Element).closest<HTMLElement>('.sx-funnel'); if (f) { this.o.funnel(Number(f.dataset.funnel)); e.stopPropagation(); } });
    desk.addEventListener('contextmenu', (e) => this.beforeMenu(e));
    pen.addEventListener('pointerdown', () => { this.opened = false; }); pen.addEventListener('mousedown', (e) => { if (this.opened) e.preventDefault(); this.opened = false; });
    for (const f of [pen, bar]) {
      f.addEventListener('keydown', (e) => this.key(e));
      // The caret put by hand: the arrows stay in the words from then on, and a place pointed at is settled.
      f.addEventListener('pointerdown', () => { if (this.typing) { this.typing.free = true; this.typing.point = undefined; } });
      f.addEventListener('compositionstart', () => { this.composing = true; if (!this.typing && this.edit(f === bar) && f === pen) this.typing!.begun = true; });
      f.addEventListener('compositionend', () => {
        this.composing = false;
        // Typing that has ended in the meantime took the words along. And what was given up before it was a word leaves the cell alone.
        if (this.typing?.begun && !f.value) this.cancel(); else if (this.typing) { this.typing.begun = false; this.typed(f); }
        const w = this.waiting; this.waiting = undefined; w?.();
      });
      f.addEventListener('input', () => this.typed(f));
      f.addEventListener('blur', () => { queueMicrotask(() => { if (this.moving || !this.typing || this.composing) return; const to = document.activeElement; if (to === pen || to === bar || !to || to === document.body && !document.hasFocus()) return; if (!this.commit()) f.focus(); }); });
    }
    pen.addEventListener('focus', () => this.el.classList.add('in')); pen.addEventListener('blur', () => this.el.classList.remove('in'));
    bar.addEventListener('focus', () => { if (this.typing) this.typing.free = true; else if (!this.o.readOnly) { const at = bar.selectionStart; this.edit(true); bar.setSelectionRange(at, at); } });
    bar.addEventListener('contextmenu', (e) => e.stopPropagation()); name.addEventListener('contextmenu', (e) => e.stopPropagation());
    this.el.addEventListener('copy', (e) => this.take(e, false)); this.el.addEventListener('cut', (e) => this.take(e, true)); this.el.addEventListener('paste', (e) => this.put(e));
    name.addEventListener('focus', () => name.select());
    name.addEventListener('blur', () => this.tell(false));
    name.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.focus(); }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const typed = name.value.trim(), named = this.editor.workbook.names.find((n) => n.name.toLowerCase() === typed.toLowerCase())?.formula.replace(/^=/, ''), said = named ?? typed, cut = said.lastIndexOf('!');
      const sheet = cut < 0 ? this.sheet : this.editor.workbook.sheets.find((x) => x.name.toLowerCase() === said.slice(0, cut).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase()), g = parseRange(said.slice(cut + 1).replace(/\$/g, ''));
      if (!sheet || !g) { this.o.say(tp('There is no such place. Type one such as B20 or B2:D9.', '冇呢個位。打例如 B20 或者 B2:D9。')); return; }
      if (!this.commit()) return;
      this.show(sheet); this.focus(); this.choose(g);
    });
  }
  /** Chooses what the press is on. The menu itself is the one of the app: the frame opens it with contextMenu() right after. */
  private beforeMenu(e: MouseEvent): void {
    if (this.typing && e.target === this.pen) { e.stopPropagation(); return; }
    // The menu is about the chart under it, which a right press or a finger held down has not chosen yet.
    const chart = (e.target as Element).closest?.<HTMLElement>('.sx-chart');
    if (chart) { if (this.cards.take(Number(chart.dataset.chart))) this.on = 'chart'; else e.stopPropagation(); return; }
    // From the keyboard it is about what is chosen already.
    if (e.button !== 2 || e.target === this.pen || (!e.clientX && !e.clientY)) { this.on = this.cards.chosen !== undefined ? 'chart' : this.whole.rows ? 'rows' : this.whole.cols ? 'cols' : 'cells'; return; }
    if (!this.commit()) { e.stopPropagation(); return; }
    const at = this.under(e.clientX, e.clientY), g = this.range, w = this.whole;
    if (at.edge === 'rows') { if (!(w.rows && at.r >= g.r1 && at.r <= g.r2)) this.select({ r: at.r, c: 0 }, { r: at.r, c: MAX_COLS - 1 }, { r: at.r, c: 0 }, false); }
    else if (at.edge === 'cols') { if (!(w.cols && at.c >= g.c1 && at.c <= g.c2)) this.select({ r: 0, c: at.c }, { r: MAX_ROWS - 1, c: at.c }, { r: 0, c: at.c }, false); }
    else if (at.edge === 'all') this.all();
    else if (at.r < g.r1 || at.r > g.r2 || at.c < g.c1 || at.c > g.c2) this.select(at);
    this.focus();
  }
  private down(e: PointerEvent): void {
    const target = e.target as Element;
    if (e.button || target.closest('.sx-funnel')) return;
    // The bars that scroll the sheet are no cells.
    if (target === this.scroll) { const o = this.scroll.getBoundingClientRect(), { clientWidth: w, clientHeight: h } = this.scroll; if (w && h && (e.clientX - o.left >= w || e.clientY - o.top >= h)) return; }
    const finger = e.pointerType === 'touch', chart = target.closest<HTMLElement>('.sx-chart'), square = target === this.handle;
    // Only a mouse, which never scrolls by pulling, can change the size of any line.
    const grip = target.closest(e.pointerType === 'mouse' ? '.sx-grip' : '.grab > .sx-grip');
    if (chart && (!finger || target.closest('.sx-size'))) { this.cards.down(e); return; }
    if (grip) { e.preventDefault(); const h = grip.parentElement!, axis = h.dataset.col ? 'cols' : 'rows', at = Number(h.dataset.col ?? h.dataset.row); if (!this.commit()) return; this.start(e, { kind: 'size', axis, at, from: axis === 'cols' ? e.clientX : e.clientY, size: this.place[axis].size(at), now: this.place[axis].size(at) }); return; }
    // A finger on the cells or a chart scrolls them; only when it is lifted in the same place was it a tap.
    if (finger && !square) {
      this.press = { x: e.clientX, y: e.clientY, id: e.pointerId, chart: chart ? Number(chart.dataset.chart) : undefined };
      const end = (x: PointerEvent) => { if (x.pointerId !== e.pointerId) return; off(); if (this.press?.id !== x.pointerId) return; const p = this.press; this.press = undefined; if (x.type === 'pointerup' && p && Math.hypot(x.clientX - p.x, x.clientY - p.y) < 10) { if (p.chart !== undefined) this.cards.take(p.chart); else this.tap(x); } };
      const off = () => { removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
      addEventListener('pointerup', end); addEventListener('pointercancel', end);
      return;
    }
    e.preventDefault();
    if (square) { if (this.commit()) this.start(e, { kind: finger ? 'reach' : 'fill', x: e.clientX, y: e.clientY }); return; }
    this.pressed(e, true);
  }
  /** A tap has just opened the cell: the mouse press the browser sends after it lands in the words, and is not a hand putting the caret there. */
  private opened = false;
  private tap(e: PointerEvent): void {
    const at = this.under(e.clientX, e.clientY), same = !at.edge && !this.typing && this.cards.chosen === undefined && at.r === this.active.r && at.c === this.active.c && document.activeElement === this.pen;
    if (same) { this.opened = this.edit(true); return; }
    this.pressed(e, false);
  }
  private pressed(e: PointerEvent, pull: boolean): void {
    this.settle();
    const at = this.under(e.clientX, e.clientY), cell = { r: at.r, c: at.c }, stage = this.stage;
    if (stage === 'waits' || stage === 'pointed') {
      // The corner, which is every cell there is, is nothing that a formula in one of them could take.
      if (at.edge === 'all') return;
      const f = this.field(), was = stage === 'pointed' ? this.typing!.point : undefined, { value, selectionStart: a, selectionEnd: b } = f;
      this.point(e.shiftKey && was ? was.a : cell, cell, at.edge);
      // A pen that turns out to scroll the sheet has not pointed at anything.
      if (pull) this.start(e, { kind: 'point', x: e.clientX, y: e.clientY, back: () => { if (this.stage !== 'pointed') return; f.value = value; f.setSelectionRange(a, b); this.typed(f, was); } });
      return;
    }
    if (!this.commit()) return;
    this.focus();
    const on = e.shiftKey;
    if (at.edge === 'all') { this.all(); return; }
    if (at.edge === 'rows') this.select({ r: on ? this.from.r : at.r, c: 0 }, { r: at.r, c: MAX_COLS - 1 }, on ? this.active : { r: at.r, c: 0 }, false);
    else if (at.edge === 'cols') this.select({ r: 0, c: on ? this.from.c : at.c }, { r: MAX_ROWS - 1, c: at.c }, on ? this.active : { r: 0, c: at.c }, false);
    else if (on) this.select(this.from, cell, this.active, false);
    else { const m = joined(this.sheet, at.r, at.c); this.select(m ? { r: m.r1, c: m.c1 } : cell, undefined, undefined, false); }
    if (pull) this.start(e, { kind: at.edge ?? 'cells', x: e.clientX, y: e.clientY }); else this.painted();
  }
  private start(e: PointerEvent, drag: Drag): void {
    this.endDrag(); this.drag = drag;
    addEventListener('pointermove', this.pull); addEventListener('pointerup', this.up); addEventListener('pointercancel', this.up);
    try { this.scroll.setPointerCapture?.(e.pointerId); } catch { /* A pointer that has gone already. */ }
    // Held at the edge, the sheet goes on moving.
    if (drag.kind !== 'size') drag.timer = setInterval(() => {
      const o = this.scroll.getBoundingClientRect(), by = (x: number, lo: number, hi: number) => (x < lo ? Math.max(-60, x - lo) : x > hi ? Math.min(60, x - hi) : 0), hold = this.holding;
      const along = drag.kind === 'point' ? this.typing?.point?.whole : drag.kind, dy = along === 'cols' ? 0 : by(drag.y, o.top + this.place.top + hold.h, o.bottom - 16), dx = along === 'rows' ? 0 : by(drag.x, o.left + this.place.head + hold.w, o.right - 16);
      if (!o.width || (!dx && !dy)) return;
      // Toward held lines it moves only when there is something behind them.
      this.scroll.scrollTop += dy; this.scroll.scrollLeft += dx; this.pullTo(drag.x, drag.y);
    }, 40);
  }
  private pull = (e: PointerEvent): void => this.pullTo(e.clientX, e.clientY);
  private pullTo(x: number, y: number): void {
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'size') { d.now = Math.max(d.axis === 'cols' ? 24 : 16, d.size + (d.axis === 'cols' ? x : y) - d.from); this.guide(d); return; }
    d.x = x; d.y = y;
    const at = this.under(x, y), cell = { r: at.r, c: at.c };
    if (d.kind === 'point') { if (this.stage === 'pointed') this.point(this.typing!.point!.a, cell, this.typing!.point!.whole); else this.endDrag(); }
    else if (d.kind === 'rows') this.select(this.from, { r: at.r, c: MAX_COLS - 1 }, this.active, false);
    else if (d.kind === 'cols') this.select(this.from, { r: MAX_ROWS - 1, c: at.c }, this.active, false);
    else if (d.kind === 'fill') {
      const g = this.range, down = Math.max(at.r - g.r2, g.r1 - at.r), side = Math.max(at.c - g.c2, g.c1 - at.c);
      d.to = down <= 0 && side <= 0 ? undefined : down >= side ? { ...g, r1: Math.min(g.r1, at.r), r2: Math.max(g.r2, at.r) } : { ...g, c1: Math.min(g.c1, at.c), c2: Math.max(g.c2, at.c) };
      this.later();
    } else this.select(this.from, cell, this.active, false);
  }
  private up = (e: PointerEvent): void => {
    const d = this.drag;
    this.endDrag();
    if (!d) return;
    // Taken over by the browser, such as to scroll: nothing is changed by it.
    if (e.type === 'pointercancel') { if (d.kind === 'point') d.back?.(); this.draw(); return; }
    if (d.kind === 'size') { if (Math.abs(d.now - d.size) > 1) this.resize(d.axis, d.at, this.place.inFile(d.now)); }
    else if (d.kind === 'fill') { const to = d.to, g = this.range; if (to && this.attempt(() => this.editor.fill(this.sheet, g, to))) this.choose(to); else this.draw(); }
    else if (d.kind !== 'point') this.painted();
  };
  private endDrag(): void { if (this.drag && this.drag.kind !== 'size') clearInterval(this.drag.timer); this.drag = undefined; this.guideLine?.remove(); this.guideLine = undefined; removeEventListener('pointermove', this.pull); removeEventListener('pointerup', this.up); removeEventListener('pointercancel', this.up); }
  private guideLine?: HTMLElement;
  private guide(d: { axis: 'rows' | 'cols'; at: number; now: number }): void {
    const b = this.boxOf({ r1: d.axis === 'rows' ? d.at : 0, r2: 0, c1: d.axis === 'cols' ? d.at : 0, c2: 0 }), line = (this.guideLine ??= this.over.appendChild(el('sx-guide')));
    line.style.cssText = d.axis === 'cols' ? `left:${b.x + d.now}px;top:0;bottom:0;width:2px` : `top:${b.y + d.now}px;left:0;right:0;height:2px`;
  }
  /** One size for the lines that are chosen with this one, or for this one alone. */
  private resize(axis: 'rows' | 'cols', at: number, size: number): void {
    const g = this.range, w = this.whole, [from, to] = axis === 'rows' ? [g.r1, g.r2] : [g.c1, g.c2], all = (axis === 'rows' ? w.rows : w.cols) && at >= from && at <= to;
    this.attempt(() => this.editor.setLines(this.sheet, axis, all ? from : at, all ? Math.min(to, axis === 'rows' ? Math.max(from, this.used.r) : Math.max(from, this.used.c)) : at, { size }));
  }
  /** As wide or high as what is in the cells needs. */
  fitted(axis: 'rows' | 'cols', from: number, to: number): void {
    this.attempt(() => {
      const size = new Map<number, number>(), wb = this.editor.workbook;
      let seen = 0;
      for (const [key, cell] of this.sheet.cells) {
        const r = Math.floor(key / MAX_COLS), c = key % MAX_COLS, i = axis === 'rows' ? r : c;
        if (i < from || i > to || cell.v === null || joined(this.sheet, r, c) || ++seen > 20_000) continue;
        const style = wb.styles[cell.s], px = style?.fontSize ? style.fontSize * 4 / 3 : SIZE;
        const font = `${style?.bold ? 650 : 400} ${px}px ${style?.fontName ? JSON.stringify(style.fontName) : this.family}`;
        const text = this.editor.text(this.sheet, r, c), lines = text.split('\n'), need = Math.max(...lines.map((l) => wide(l, font)));
        const room = this.place.cols.size(c) / this.place.zoom - 20, rows = style?.wrap ? lines.reduce((n, l) => n + Math.max(1, Math.ceil(wide(l, font) / Math.max(20, room))), 0) : lines.length;
        size.set(i, Math.max(size.get(i) ?? 0, axis === 'rows' ? rows * Math.ceil(px * 1.45) + 14 : need + 28 + (this.funnels?.r1 === r ? 30 : 0)));
      }
      const all = [...size]; if (!all.length) return;
      this.editor.setSizes(this.sheet, axis, new Map(all.map(([i, px]) => [i, Math.min(axis === 'rows' ? 400 : 480, px) / 1.2])));
    });
  }
  private double(e: MouseEvent): void {
    const target = e.target as Element, grip = target.closest('.sx-grip');
    if (this.o.readOnly || target.closest('.sx-funnel, .sx-chart')) return;
    if (grip) {
      const h = grip.parentElement!, axis = h.dataset.col ? 'cols' : 'rows', at = Number(h.dataset.col ?? h.dataset.row), g = this.range, [from, to] = axis === 'rows' ? [g.r1, g.r2] : [g.c1, g.c2], many = (axis === 'rows' ? this.whole.rows : this.whole.cols) && at >= from && at <= to;
      this.fitted(axis, many ? from : at, many ? to : at);
      return;
    }
    // The square pressed twice fills down as far as the block beside it goes.
    if (target === this.handle) { const g = this.range, side = g.c1 > 0 ? g.c1 - 1 : g.c2 + 1, end = block(this.sheet, { r: g.r1, c: side }).r2; if (end > g.r2) { const to = { ...g, r2: end }; if (this.attempt(() => this.editor.fill(this.sheet, g, to))) this.choose(to); } return; }
    if (!this.under(e.clientX, e.clientY).edge && !this.typing) this.edit(true);
  }
  /** After cells are chosen: they get the look that was copied, if one waits. */
  private painted(): void {
    if (this.brush === undefined) return;
    const s = this.editor.workbook.styles[this.brush] ?? { numFmt: 'General' };
    this.brush = undefined;
    this.attempt(() => this.editor.setStyle(this.sheet, this.range, { numFmt: s.numFmt, fontName: s.fontName, fontSize: s.fontSize, bold: s.bold, italic: s.italic, underline: s.underline, color: s.color, fill: s.fill, border: s.border, align: s.align, wrap: s.wrap }));
    this.o.looked();
  }

  // ---- Being moved with the page ----
  written(run: () => void): void { if (this.composing) this.waiting = run; else run(); }
  hold(): () => void {
    const f = document.activeElement === this.bar ? this.bar : this.pen, a = f.selectionStart, b = f.selectionEnd, x = this.scroll.scrollLeft, y = this.scroll.scrollTop;
    this.moving = true;
    return () => { this.scroll.scrollLeft = x; this.scroll.scrollTop = y; f.focus({ preventScroll: true }); f.setSelectionRange(a, b); setTimeout(() => { this.moving = false; }); };
  }
}
