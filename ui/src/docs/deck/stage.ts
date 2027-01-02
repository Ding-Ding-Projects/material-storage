// The slide being worked on: drawn by the engine, with what can be taken hold of laid over it. A mouse, a finger and the
// keyboard all end in the same commands. While something is pulled only its picture follows; the deck is told at the end.
import { tp } from '../../i18n';
import type { Hit } from '../engine';
import { around, draw, drawItem, frame, type Command, type Item } from '../slides';
import { nameOf, PLACES, writable, type Cell, type Desk } from './desk';
import { angleTo, gridLines, HANDLES, offered, pulled, scaled, SIDE, snapped, snappedPoint, stretched, type Guide, type Handle, type Turned } from './geometry';
import { offsetAt, rangeOf } from './typing';

const GRID = 36;
type End = 'start' | 'end';
type Pull = { how: 'move' } | { how: 'pull'; handle: Handle } | { how: 'turn' } | { how: 'end'; end: End } | { how: 'band' } | { how: 'tap' };
interface Drag { pull: Pull; id: number; x: number; y: number; from: Item[]; was: boolean; on?: string; cell?: Cell; moved: boolean; add: boolean; next: Map<string, Item>; band?: { x: number; y: number; w: number; h: number } }
const make = (cls: string, style: Record<string, string> = {}): HTMLDivElement => { const d = document.createElement('div'); d.className = cls; for (const [k, v] of Object.entries(style)) d.style.setProperty(k, v); return d; };
const empty = (i: Item): boolean => !i.text?.some((p) => p.runs.some((r) => r.text));
/** A place found on this slide: in a thing of its own, or in one inside the group `whole`. */
export type Mark = Hit & { item: string; whole: string; cell?: Cell };
let stages = 0;

export class Stage {
  readonly el = make('deck-stage');
  private sheet = make('deck-sheet'); private pic = make('deck-draw'); private over = make('deck-over'); private marks = make('deck-marks');
  private names = make('deck-names'); private box?: HTMLElement; private boxed?: unknown;
  private shown = new Map<string, string>(); private drawn = '';
  private drag?: Drag; private scale = 1; private guides: Guide[] = [];
  private id = `deck-stage-${++stages}`;
  private sized?: ResizeObserver;
  hits: { now?: Mark; all: Mark[] } = { all: [] };

  constructor(private desk: Desk) {
    const e = this.el;
    e.tabIndex = 0; e.setAttribute('role', 'listbox'); e.setAttribute('aria-multiselectable', 'true');
    this.names.id = this.id;
    this.over.append(this.marks);
    this.sheet.append(this.pic, this.over);
    e.append(this.sheet, this.names);
    e.addEventListener('pointerdown', (x) => this.down(x));
    e.addEventListener('pointermove', (x) => this.move(x));
    e.addEventListener('pointerup', (x) => this.up(x));
    e.addEventListener('pointercancel', () => this.cancel());
    e.addEventListener('dblclick', (x) => { const at = this.hit(x.clientX, x.clientY); if (at && !this.desk.typing) { x.preventDefault(); this.writeAt(at.id, at.cell, x.clientX, x.clientY); } });
    e.addEventListener('keydown', (x) => this.key(x));
    if (typeof ResizeObserver === 'function') (this.sized = new ResizeObserver(() => this.fit())).observe(e);
  }
  /** The menu is asked for here: what lies under the pointer is what it is about. */
  ask(x: MouseEvent): void { const at = this.hit(x.clientX, x.clientY); this.cancel(); if (at && !this.desk.typing && !this.desk.chosen.includes(at.id)) this.desk.choose([at.id], at.cell); else if (at?.cell && !this.desk.typing) this.desk.choose([at.id], at.cell); }
  destroy(): void { this.sized?.disconnect(); }

  /** The slide takes the room there is; the zoom is measured from that. */
  fit(): void {
    const { deck, zoom } = this.desk, pad = this.el.clientWidth < 700 ? 8 : 24;
    const w = (this.el.clientWidth || 800) - pad * 2, h = (this.el.clientHeight || 600) - pad * 2;
    this.scale = Math.max(0.02, Math.min(w / deck.width, h / deck.height)) * (zoom / 100);
    this.sheet.style.width = `${deck.width * this.scale}px`; this.sheet.style.height = `${deck.height * this.scale}px`;
    this.over.style.width = `${deck.width}px`; this.over.style.height = `${deck.height}px`; this.over.style.transform = `scale(${this.scale})`;
    this.over.style.setProperty('--deck-one', `${1 / this.scale}px`);
  }

  draw(): void {
    const { desk } = this, slide = desk.slide;
    this.fit();
    this.el.setAttribute('aria-label', slide ? tp(`Things on slide ${desk.at + 1}`, `第 ${desk.at + 1} 張投影片上面嘅嘢`) : tp('No slide', '冇投影片'));
    if (!slide) { this.pic.replaceChildren(); this.marks.replaceChildren(); this.names.replaceChildren(); this.shown.clear(); this.drawn = ''; return; }
    // Only what has changed is drawn again, so pictures do not blink while words are typed beside them.
    const all = new Map(slide.items.map((i) => [i.id, JSON.stringify(i)]));
    const key = JSON.stringify([slide.id, desk.at, desk.deck.width, desk.deck.height, slide.background, slide.items.map((i) => i.id), slide.layout]);
    const different = slide.items.filter((i) => this.shown.get(i.id) !== all.get(i.id));
    if (key !== this.drawn || different.length > 20) { const svg = draw(desk.deck, desk.at); svg.setAttribute('aria-hidden', 'true'); svg.removeAttribute('role'); this.pic.replaceChildren(svg); }
    else for (const i of different) this.patch(i);
    this.shown = all; this.drawn = key;
    this.write(); this.mark(); this.list(); this.found();
  }
  private part(id: string): Element | undefined { return Array.from(this.pic.querySelectorAll('[data-id]')).find((e) => e.getAttribute('data-id') === id); }
  private patch(item: Item): void {
    const old = this.part(item.id), made = drawItem(this.desk.deck, item);
    if (!old) return;
    // A thing drawn again before stands in a holder with what it needs. That goes with it.
    const holder = old.parentElement?.hasAttribute('data-again') ? old.parentElement : old;
    made.setAttribute('data-again', '');
    holder.replaceWith(made);
  }

  // ---- Writing ----
  private write(): void {
    const { desk } = this, at = desk.writing, item = at && desk.item(at.id);
    for (const e of Array.from(this.pic.querySelectorAll<SVGElement>('[data-hidden]'))) { e.removeAttribute('data-hidden'); e.style.visibility = ''; }
    if (!at || !item || !desk.typing) {
      const held = !!this.box?.contains(document.activeElement);
      this.box?.remove(); this.box = undefined; this.boxed = undefined;
      // The writing was ended by something else than a key in it: the next keys are for the slide, and not lost.
      if (held) this.el.focus({ preventScroll: true });
      return;
    }
    const part = this.part(at.id), cellName = at.cell?.join(',');
    for (const e of Array.from(part?.querySelectorAll<SVGElement>('foreignObject') ?? [])) if (!at.cell || e.getAttribute('data-cell') === cellName) { e.setAttribute('data-hidden', ''); e.style.visibility = 'hidden'; }
    const b = at.cell ? this.cellBox(item, at.cell) : item;
    if (this.boxed !== desk.typing) {
      this.box?.remove();
      this.box = frame(at.cell ? 'top' : item.anchor ?? 'top', at.cell ? [7, 4, 7, 4] : item.inset ?? [7, 4, 7, 4]);
      this.box.classList.add('deck-write');
      this.box.append(desk.typing.el);
      this.over.append(this.box);
      this.boxed = desk.typing;
    }
    Object.assign(this.box!.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${Math.max(1, b.w)}px`, height: `${Math.max(1, b.h)}px`, transform: item.rot && !at.cell ? `rotate(${item.rot}deg)` : '' });
  }
  private cellBox(i: Item, [r, c]: Cell): { x: number; y: number; w: number; h: number } {
    const sum = (list: number[] = [], from: number, n: number) => list.slice(from, from + n).reduce((a, b) => a + b, 0), cell = i.cells?.[r]?.[c];
    return { x: i.x + sum(i.cols, 0, c), y: i.y + sum(i.rows, 0, r), w: sum(i.cols, c, cell?.colSpan ?? 1), h: sum(i.rows, r, cell?.rowSpan ?? 1) };
  }
  private writeAt(id: string, cell: Cell | undefined, x: number, y: number): void {
    if (!this.desk.write(id, cell)) return;
    const el = this.desk.typing!.el, doc = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null; caretRangeFromPoint?(x: number, y: number): Range | null };
    const p = doc.caretPositionFromPoint?.(x, y), r = p ? undefined : doc.caretRangeFromPoint?.(x, y), node = p?.offsetNode ?? r?.startContainer;
    if (node && el.contains(node)) this.desk.typing!.select(offsetAt(el, node, p?.offset ?? r!.startOffset));
  }

  // ---- What lies over the slide ----
  private mark(): void {
    const { desk } = this, out: HTMLElement[] = [], live = (i: Item): Item => this.drag?.next.get(i.id) ?? i;
    const at = (d: HTMLElement, b: Turned): HTMLElement => { Object.assign(d.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, transform: b.rot ? `rotate(${b.rot}deg)` : '' }); return d; };
    if (desk.grid) out.push(make('deck-grid', { 'background-size': `${GRID}px ${GRID}px` }));
    if (!desk.readOnly) for (const i of desk.items) if (i.placeholder && Object.hasOwn(PLACES, i.placeholder) && writable(i) && empty(i) && desk.writing?.id !== i.id) { const h = at(make('deck-hint'), i); h.textContent = `${PLACES[i.placeholder]()}…`; h.style.fontSize = `${Math.min(28, Math.max(12, i.h / 3))}px`; out.push(h); }
    const things = desk.things.map(live), one = things.length === 1 ? things[0] : undefined;
    for (const i of things) {
      const box = at(make(`deck-box${desk.typing ? ' writing' : ''}`), i);
      if (i === one && desk.cell && i.kind === 'table') { const c = this.cellBox(i, desk.cell); out.push(at(make('deck-cell'), { ...c, rot: 0 })); }
      if (i === one && !desk.readOnly) {
        if (i.kind === 'line' && !i.rot) for (const end of ['start', 'end'] as End[]) { const p = ends(i)[end], k = make('deck-handle'); k.dataset.end = end; k.style.left = `${p.x - i.x}px`; k.style.top = `${p.y - i.y}px`; box.append(k); }
        else {
          for (const h of HANDLES) { const k = make('deck-handle'); k.dataset.handle = h; k.style.left = `${50 + SIDE[h][0] * 50}%`; k.style.top = `${50 + SIDE[h][1] * 50}%`; k.style.cursor = cursor(h, i.rot); box.append(k); }
          if (i.canRotate !== false && i.kind !== 'table') { const t = make('deck-handle deck-turn'); t.dataset.turn = ''; box.append(t); }
        }
      }
      out.push(box);
    }
    const f = things.length > 1 ? bounds(things) : undefined;
    if (f && !desk.readOnly) { const box = at(make('deck-box several'), { ...f, rot: 0 }); for (const h of ['nw', 'ne', 'se', 'sw'] as Handle[]) { const k = make('deck-handle'); k.dataset.handle = h; k.style.left = `${50 + SIDE[h][0] * 50}%`; k.style.top = `${50 + SIDE[h][1] * 50}%`; k.style.cursor = cursor(h, 0); box.append(k); } out.push(box); }
    for (const g of this.guides) out.push(make(`deck-guide ${g.way}`, { [g.way === 'x' ? 'left' : 'top']: `${g.at}px` }));
    if (this.drag?.band) out.push(at(make('deck-band'), { ...this.drag.band, rot: 0 }));
    this.marks.replaceChildren(...out);
  }
  /** The things by name, for a screen reader. */
  private list(): void {
    const { desk } = this;
    this.names.replaceChildren(...desk.items.map((i, n) => { const o = make(''); o.id = `${this.id}-${n}`; o.setAttribute('role', 'option'); o.setAttribute('aria-selected', String(desk.chosen.includes(i.id))); o.dataset.userText = ''; o.textContent = nameOf(i); return o; }));
    const last = desk.items.findIndex((i) => i.id === desk.chosen[desk.chosen.length - 1]);
    if (last >= 0) this.el.setAttribute('aria-activedescendant', `${this.id}-${last}`); else this.el.removeAttribute('aria-activedescendant');
  }
  /** Places found by the search, marked where they are drawn. */
  private found(): void {
    const marks = (globalThis.CSS as unknown as { highlights?: Map<string, unknown> } | undefined)?.highlights, Paint = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (!marks || !Paint || !this.marked && !this.hits.all.length) return;
    this.marked = !!this.hits.all.length;
    const place = (h: Mark): Range[] => {
      const whole = this.part(h.whole), part = h.item === h.whole ? whole : Array.from(whole?.querySelectorAll('[data-in]') ?? []).find((e) => e.getAttribute('data-in') === h.item);
      const box = part?.querySelector(h.cell ? `foreignObject[data-cell="${h.cell.join()}"] > div` : 'foreignObject > div');
      return box ? [rangeOf(box, h.from, h.to)] : [];
    };
    const { now, all } = this.hits;
    for (const [name, list] of [['dx-find', all.filter((h) => h !== now)], ['dx-find-now', now ? [now] : []]] as const) { const r = list.flatMap(place); if (r.length) marks.set(name, new Paint(...r)); else marks.delete(name); }
  }
  private marked = false;

  // ---- The pointer ----
  private point(x: number, y: number): { x: number; y: number } { const r = this.sheet.getBoundingClientRect(); return { x: (x - r.left) / this.scale, y: (y - r.top) / this.scale }; }
  private hit(x: number, y: number, target?: EventTarget | null): { id: string; cell?: Cell } | undefined {
    const under = document.elementsFromPoint?.(x, y) ?? (target instanceof Element ? [target] : []);
    for (const e of under) {
      const g = this.pic.contains(e) ? e.closest('[data-id]') : null;
      if (g) { const c = e.closest('[data-cell]')?.getAttribute('data-cell')?.split(',').map(Number); return { id: g.getAttribute('data-id')!, ...(c ? { cell: c as Cell } : {}) }; }
    }
    // An empty place has nothing drawn in it that could be met.
    const p = this.point(x, y), i = [...this.desk.items].reverse().find((i) => i.placeholder && empty(i) && !i.rot && i.kind !== 'picture' && p.x >= i.x && p.x <= i.x + i.w && p.y >= i.y && p.y <= i.y + i.h);
    return i && { id: i.id };
  }
  private down(e: PointerEvent): void {
    const { desk } = this, t = e.target as Element;
    if (e.button || this.drag || (desk.typing && desk.typing.el.parentElement?.contains(t))) return;
    const at = this.hit(e.clientX, e.clientY, t), handle = t.closest?.('.deck-handle') as HTMLElement | null, add = e.shiftKey || e.ctrlKey || e.metaKey;
    // The focus comes here and not to the page behind, and a word being written is taken in first.
    if (desk.typing) { desk.stop(); desk.draw(); }
    if (document.activeElement !== this.el) this.el.focus({ preventScroll: true });
    const was = !!at && desk.chosen.includes(at.id);
    let pull: Pull = { how: 'tap' };
    if (!desk.readOnly) {
      if (handle) pull = handle.dataset.turn !== undefined ? { how: 'turn' } : handle.dataset.end ? { how: 'end', end: handle.dataset.end as End } : { how: 'pull', handle: handle.dataset.handle as Handle };
      else if (at && (e.pointerType !== 'touch' || was)) pull = { how: 'move' };
      // A finger on the bare slide scrolls it when it is larger than the window.
      else if (!at && e.pointerType !== 'touch') pull = { how: 'band' };
    }
    if (!handle) {
      if (at && !was && (pull.how === 'move' || desk.readOnly)) desk.choose(add ? [...desk.chosen, at.id] : [at.id], at.cell);
      else if (!at && !add && e.pointerType !== 'touch') desk.choose([]);
    }
    this.drag = { pull, id: e.pointerId, x: e.clientX, y: e.clientY, from: desk.things, was, ...(at ? { on: at.id, cell: at.cell } : {}), moved: false, add, next: new Map() };
    if (pull.how !== 'tap') { e.preventDefault(); try { this.el.setPointerCapture(e.pointerId); } catch { /* a test has no pointer to hold */ } }
  }
  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId || d.pull.how === 'tap') return;
    const px = e.clientX - d.x, py = e.clientY - d.y;
    if (!d.moved && Math.hypot(px, py) < (e.pointerType === 'touch' ? 8 : 3)) return;
    d.moved = true;
    this.follow(d, px / this.scale, py / this.scale, e);
    this.mark();
  }
  private lines(d: Drag): { x: number[]; y: number[] } {
    const { deck, items, grid } = this.desk, lines = offered(items.filter((i) => !d.from.includes(i)), deck.width, deck.height);
    if (grid) { const g = gridLines(deck.width, deck.height, GRID); lines.x.push(...g.x); lines.y.push(...g.y); }
    return lines;
  }
  private follow(d: Drag, dx: number, dy: number, e: PointerEvent): void {
    const { desk } = this, reach = e.altKey ? 0 : 6 / this.scale, p = d.pull, one = d.from[0];
    this.guides = [];
    if (p.how === 'band') {
      const a = this.point(d.x, d.y), b = this.point(e.clientX, e.clientY);
      const band = (d.band = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
      const ids = desk.items.filter((i) => { const s = bounds([i]); return s.x < band.x + band.w && s.x + s.w > band.x && s.y < band.y + band.h && s.y + s.h > band.y; }).map((i) => i.id);
      const all = d.add ? [...new Set([...d.from.map((i) => i.id), ...ids])] : ids;
      if (all.join() !== desk.chosen.join()) { desk.chosen = all; desk.tab = all.length ? 'thing' : 'slide'; this.list(); }
      return;
    }
    if (!one) return;
    if (p.how === 'move') {
      if (e.shiftKey && !d.add) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const b = bounds(d.from), s = snapped({ ...b, x: b.x + dx, y: b.y + dy }, this.lines(d), reach);
      dx += s.dx; dy += s.dy; this.guides = s.guides;
      for (const i of d.from) { d.next.set(i.id, stretched(i, { ...i, x: i.x + dx, y: i.y + dy })); this.shift(i, `translate(${dx} ${dy})`); }
    } else if (p.how === 'turn') {
      const at = this.point(e.clientX, e.clientY), rot = angleTo(one, at.x, at.y, e.shiftKey);
      d.next.set(one.id, { ...one, rot }); this.shift(one, `rotate(${rot - one.rot} ${one.x + one.w / 2} ${one.y + one.h / 2})`);
    } else if (p.how === 'end') {
      const both = ends(one), at = both[p.end], other = both[p.end === 'start' ? 'end' : 'start'], s = snappedPoint(at.x + dx, at.y + dy, this.lines(d), reach);
      this.guides = s.guides;
      let x = at.x + dx + s.dx, y = at.y + dy + s.dy;
      if (e.shiftKey) { if (Math.abs(x - other.x) > Math.abs(y - other.y)) y = other.y; else x = other.x; }
      const [a, b] = p.end === 'start' ? [{ x, y }, other] : [other, { x, y }];
      const next: Item = { ...one, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y), flipH: b.x < a.x, flipV: b.y < a.y };
      d.next.set(one.id, next); this.patch(next);
    } else if (p.how === 'pull') {
      const [sx, sy] = SIDE[p.handle];
      if (d.from.length > 1) {
        const b = bounds(d.from), by = Math.max(0.05, Math.max(b.w ? (b.w + sx * dx) / b.w : 0, b.h ? (b.h + sy * dy) / b.h : 0));
        scaled(d.from, by, sx < 0 ? b.x + b.w : b.x, sy < 0 ? b.y + b.h : b.y).forEach((to, n) => { const next = stretched(d.from[n], to); d.next.set(next.id, next); this.patch(next); });
        return;
      }
      // Pictures keep their shape at a corner, everything else when Shift is held.
      const keep = !!(sx && sy) && (one.kind === 'picture') !== e.shiftKey;
      if (!one.rot && !keep) { const s = snappedPoint(sx ? one.x + (sx > 0 ? one.w : 0) + dx : undefined, sy ? one.y + (sy > 0 ? one.h : 0) + dy : undefined, this.lines(d), reach); dx += s.dx; dy += s.dy; this.guides = s.guides; }
      const next = stretched(one, pulled(one, p.handle, dx, dy, keep));
      d.next.set(one.id, next); this.patch(next);
    }
  }
  /** Moves what is drawn without drawing it anew. */
  private shift(item: Item, by: string): void { const e = this.part(item.id); if (e) e.setAttribute('transform', `${by}${item.rot ? ` rotate(${item.rot} ${item.x + item.w / 2} ${item.y + item.h / 2})` : ''}`); }
  private up(e: PointerEvent): void {
    const d = this.drag, { desk } = this;
    if (!d || d.id !== e.pointerId) return;
    this.drag = undefined; this.guides = [];
    try { this.el.releasePointerCapture(e.pointerId); } catch { /* not held */ }
    if (d.moved && d.next.size) {
      const round = (n: number): number => Math.round(n * 100) / 100;
      const done = desk.run([...d.next.values()].map((n): Command => (d.pull.how === 'move' ? { type: 'move', slide: desk.at, id: n.id, x: round(n.x), y: round(n.y) } : d.pull.how === 'turn' ? { type: 'rotate', slide: desk.at, id: n.id, angle: n.rot }
        : { type: 'place', slide: desk.at, id: n.id, x: round(n.x), y: round(n.y), w: round(n.w), h: round(n.h), ...(d.pull.how === 'end' ? { flipH: n.flipH, flipV: n.flipV } : {}) })));
      // What was refused goes back to where it was.
      if (!done) for (const id of d.next.keys()) this.shown.delete(id);
      else for (const id of d.next.keys()) this.shown.set(id, '');
      desk.draw();
      return;
    }
    if (d.moved || d.pull.how === 'pull' || d.pull.how === 'turn' || d.pull.how === 'end') { desk.draw(); return; }
    // Not moved: a tap. The first chooses, one more on the same thing writes in it.
    const thing = d.on ? desk.item(d.on) : undefined;
    if (!thing) { if (!d.add) desk.choose([]); }
    else if (d.add) { if (d.was) desk.choose(desk.chosen.filter((id) => id !== thing.id)); else if (!desk.chosen.includes(thing.id)) desk.choose([...desk.chosen, thing.id]); }
    else if (!d.was) desk.choose([thing.id], d.cell);
    else if (!desk.readOnly && desk.chosen.length === 1 && (writable(thing) || thing.kind === 'table')) this.writeAt(thing.id, d.cell, e.clientX, e.clientY);
    else desk.choose([thing.id], d.cell);
  }
  private cancel(): void { const d = this.drag; if (!d) return; this.drag = undefined; this.guides = []; for (const id of d.next.keys()) this.shown.delete(id); this.draw(); }

  // ---- The keyboard ----
  private key(e: KeyboardEvent): void {
    const { desk } = this, c = e.ctrlKey || e.metaKey, take = () => { e.preventDefault(); e.stopPropagation(); };
    if (desk.typing || e.isComposing) return;
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (e.key === 'Escape') { if (this.drag) { take(); this.cancel(); } else if (desk.chosen.length) { take(); desk.choose([]); } return; }
    if (e.key === 'Tab' && !c && !e.altKey) {
      // Tab goes from thing to thing and, behind the last one, on to the rest of the window.
      const all = desk.items, at = all.findIndex((i) => i.id === desk.chosen[desk.chosen.length - 1]), to = at < 0 ? (e.shiftKey ? -1 : 0) : at + (e.shiftKey ? -1 : 1);
      if (to >= 0 && to < all.length) { take(); desk.choose([all[to].id]); }
      return;
    }
    if (e.key === 'PageDown' || e.key === 'PageUp') { take(); desk.go(desk.at + (e.key === 'PageDown' ? 1 : -1)); return; }
    if (c && !e.altKey && e.key.toLowerCase() === 'a') { take(); desk.choose(desk.items.map((i) => i.id)); return; }
    if (!desk.chosen.length) { if (way && !c) { take(); desk.go(desk.at + (way[0] + way[1])); } return; }
    if (desk.readOnly) return;
    if (way) {
      take();
      if (e.altKey) desk.turn(way[0] + way[1] > 0 ? 15 : -15);
      else { const by = c ? 1 : 6; if (e.shiftKey) desk.grow(way[0] * by, way[1] * by); else desk.nudge(way[0] * by, way[1] * by); }
    } else if (e.key === 'Delete' || e.key === 'Backspace') { take(); desk.remove(); }
    else if (e.key === 'Enter' || e.key === 'F2') { take(); if (desk.chosen.length === 1) desk.write(desk.chosen[0], desk.cell); }
    else if (desk.chosen.length === 1 && !c && !e.altKey && (e.key.length === 1 || e.keyCode === 229) && e.key !== ' ') {
      // A letter typed on a chosen box takes the place of its words. The browser puts it where the focus now is.
      const i = desk.things[0];
      if (writable(i) || i.kind === 'table') desk.write(i.id, desk.cell, 'all');
    }
  }
}

const bounds = around;
/** The two ends of a line, as it is drawn. */
const ends = (i: Item): Record<End, { x: number; y: number }> => ({ start: { x: i.flipH ? i.x + i.w : i.x, y: i.flipV ? i.y + i.h : i.y }, end: { x: i.flipH ? i.x : i.x + i.w, y: i.flipV ? i.y : i.y + i.h } });
const cursor = (h: Handle, rot: number): string => ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'][Math.round(((Math.atan2(SIDE[h][0], -SIDE[h][1]) * 180) / Math.PI + rot + 360) / 45) % 4];
