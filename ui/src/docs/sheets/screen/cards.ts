// The charts on a sheet: each a card that stands on the cells, is chosen like a cell, and is moved by mouse, finger or keys.
import { tp } from '../../../i18n';
import { Chart, Spot } from '../model';
import type { Grid } from './grid';
import { dataOf, picture } from './picture';

interface Card { el: HTMLElement; mark: string }
type Pull = { chart: Chart; x: number; y: number; dx: number; dy: number; size: boolean; was: { x: number; y: number; w: number; h: number } };

export class Cards {
  chosen?: number;
  private cards = new Map<number, Card>(); private pull?: Pull;
  constructor(private grid: Grid, private into: HTMLElement) {}
  get moving(): boolean { return !!this.pull; }
  get chart(): Chart | undefined { return this.grid.editor.workbook.charts.find((c) => c.id === this.chosen); }
  /** Where a chart stands, in the whole sheet as it is drawn now. */
  box(c: Chart): { x: number; y: number; w: number; h: number } {
    const { rows, cols, head, top, zoom } = this.grid.place, at = (s: Spot) => ({ x: head + cols.start(Math.min(s.c, cols.count)) + s.x * zoom, y: top + rows.start(Math.min(s.r, rows.count)) + s.y * zoom }), a = at(c.at);
    if (!c.to) return { ...a, w: (c.size?.w ?? 440) * zoom, h: (c.size?.h ?? 280) * zoom };
    const b = at(c.to);
    return { ...a, w: Math.max(120, b.x - a.x), h: Math.max(90, b.y - a.y) };
  }
  draw(view: { x: number; y: number; w: number; h: number }): void {
    const g = this.grid, keep = new Set<number>(), p = this.pull;
    for (const c of g.editor.workbook.charts) {
      if (c.sheet !== g.sheet.id) continue;
      let b = p?.chart.id === c.id ? { ...p.was } : this.box(c);
      if (p?.chart.id === c.id) b = p.size ? { ...b, w: Math.max(160, b.w + p.dx), h: Math.max(120, b.h + p.dy) } : { ...b, x: Math.max(g.place.head, b.x + p.dx), y: Math.max(g.place.top, b.y + p.dy) };
      if (b.x > view.x + view.w + 200 || b.x + b.w < view.x - 200 || b.y > view.y + view.h + 200 || b.y + b.h < view.y - 200) { if (c.id !== this.chosen) continue; }
      keep.add(c.id);
      const data = dataOf(g.editor.workbook, c), mark = JSON.stringify([c.title, c.alt, c.kind, c.labels, c.stack, c.fixed, Math.round(b.w), Math.round(b.h), data, tp('1', '2')]);
      let card = this.cards.get(c.id);
      if (card?.mark !== mark) { const el = this.make(c, b.w, b.h, !card), focus = card?.el.contains(document.activeElement); if (card) card.el.replaceWith(el); else this.into.append(el); this.cards.set(c.id, (card = { el, mark })); if (focus) el.focus({ preventScroll: true }); }
      card.el.style.left = `${b.x}px`; card.el.style.top = `${b.y}px`;
      card.el.classList.toggle('on', c.id === this.chosen);
    }
    for (const [id, card] of this.cards) if (!keep.has(id)) { card.el.remove(); this.cards.delete(id); }
  }
  private make(c: Chart, w: number, h: number, fresh: boolean): HTMLElement {
    const g = this.grid, f = document.createElement('figure'), cap = document.createElement('figcaption');
    f.className = `sx-chart${fresh ? ' fresh' : ''}`; f.tabIndex = 0; f.dataset.chart = String(c.id); f.style.width = `${w}px`; f.style.height = `${h}px`;
    const title = c.title || tp('Chart', '圖表');
    f.setAttribute('role', 'group');
    f.setAttribute('aria-label', `${tp('Chart', '圖表')}: ${c.title}${c.alt ? `. ${c.alt}` : ''}. ${this.told(c)}${c.fixed ? ` ${tp('Kept as it is, not editable here.', '原封保留，喺呢度改唔到。')}` : ''}`);
    cap.textContent = title; cap.title = title;
    if (c.fixed) { const k = document.createElement('small'); k.textContent = tp('Kept as it is', '原封保留'); cap.append(k); }
    f.append(cap, picture(g.editor.workbook, c, Math.max(60, w - 36), Math.max(40, h - 62)));
    if (!c.fixed && !g.o.readOnly) { const s = document.createElement('div'); s.className = 'sx-size'; f.append(s); }
    f.addEventListener('focus', () => { if (this.chosen !== c.id && g.commit()) this.choose(c.id); });
    f.addEventListener('keydown', (e) => this.key(e));
    return f;
  }
  /** Its numbers in words, for those who cannot see it. */
  private told(c: Chart): string {
    const d = dataOf(this.grid.editor.workbook, c);
    return d.series.slice(0, 4).map((s) => `${s.name}: ${s.said.slice(0, 12).map((x, i) => `${d.names[i]} ${x}`).join(', ')}${s.said.length > 12 ? ', …' : ''}`).join('. ');
  }
  /** Brings the chosen one into view, as when a panel opens over it. */
  show(): void {
    const c = this.chart, s = this.grid.scroll;
    if (!c || c.sheet !== this.grid.sheet.id || this.pull) return;
    const b = this.box(c), { head, top } = this.grid.place, over = b.x + b.w + 12 - s.scrollLeft - s.clientWidth, under = b.y + b.h + 12 - s.scrollTop - s.clientHeight;
    if (over > 0) s.scrollLeft += Math.min(over, b.x - head - 8 - s.scrollLeft); else if (b.x - head < s.scrollLeft) s.scrollLeft = b.x - head - 8;
    if (under > 0) s.scrollTop += Math.min(under, b.y - top - 8 - s.scrollTop); else if (b.y - top < s.scrollTop) s.scrollTop = b.y - top - 8;
  }
  choose(id: number | undefined): void {
    if (this.chosen === id) return;
    this.chosen = id;
    if (id !== undefined) this.grid.on = 'chart';
    this.grid.o.chart(id); this.grid.draw();
  }
  /** Chooses a chart by hand, once what was typed is in its cell. False: that was refused. */
  take(id: number): boolean {
    if (!this.grid.commit()) return false;
    this.choose(id); this.grid.o.looked(); this.cards.get(id)?.el.focus({ preventScroll: true });
    return true;
  }
  /**
   * A press of a mouse or pen on a chart, or of a finger on its corner. Elsewhere on a chart a finger scrolls the sheet,
   * and the grid calls `take` when it turns out to be a tap. A pen may scroll too, so it chooses only when it is lifted.
   */
  down(e: PointerEvent): void {
    const on = e.target as Element, id = Number(on.closest<HTMLElement>('.sx-chart')!.dataset.chart), size = !!on.closest('.sx-size'), late = e.pointerType === 'pen' && !size;
    e.preventDefault();
    if (!late && !this.take(id)) return;
    const c = this.grid.editor.workbook.charts.find((x) => x.id === id), still = !c || c.fixed || this.grid.o.readOnly;
    if (!c || (still && !late)) return;
    this.pull = { chart: c, x: e.clientX, y: e.clientY, dx: 0, dy: 0, size, was: this.box(c) };
    const move = (x: PointerEvent) => { const p = this.pull!; if (still) return; p.dx = x.clientX - p.x; p.dy = x.clientY - p.y; this.grid.draw(); };
    const up = (x: PointerEvent) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); const p = this.pull!, done = x.type === 'pointerup'; this.pull = undefined; if (done && (!late || this.take(id)) && Math.hypot(p.dx, p.dy) > 3) this.put(p); else { this.show(); this.grid.draw(); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  private put(p: Pull): void {
    const z = this.grid.place.zoom;
    this.grid.attempt(() => this.grid.editor.changeChart(p.chart.id, p.size ? { size: { w: Math.round(Math.max(160, p.was.w + p.dx) / z), h: Math.round(Math.max(120, p.was.h + p.dy) / z) } } : { at: this.spot(p.was.x + p.dx, p.was.y + p.dy) }));
  }
  /** The cell under a place, and how far into it that is. */
  spot(x: number, y: number): Spot {
    const { rows, cols, head, top, zoom } = this.grid.place, px = Math.max(0, x - head), py = Math.max(0, y - top), r = rows.at(py), c = cols.at(px);
    return { r, c, x: Math.round((px - cols.start(c)) / zoom), y: Math.round((py - rows.start(r)) / zoom) };
  }
  private key(e: KeyboardEvent): void {
    const c = this.chart, g = this.grid, k = e.key, done = () => { e.preventDefault(); e.stopPropagation(); };
    if (!c) return;
    const arrow = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[k];
    if (k === 'Escape') { done(); g.select(g.active, undefined, undefined, false); g.focus(); }
    else if (arrow && !e.ctrlKey && !e.metaKey && !e.altKey) { done(); const step = e.shiftKey ? 4 : 20; this.put({ chart: c, x: 0, y: 0, dx: arrow[0] * step, dy: arrow[1] * step, size: false, was: this.box(c) }); }
    else if ((k === 'Delete' || k === 'Backspace') && !g.o.readOnly) { done(); if (g.attempt(() => g.editor.removeChart(c.id))) { this.choose(undefined); g.focus(); } }
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { done(); if (e.shiftKey) g.redo(); else g.undo(); }
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { done(); g.redo(); }
  }
}
