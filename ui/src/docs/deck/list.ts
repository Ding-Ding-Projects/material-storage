// The list of slides: small pictures drawn only when they come into sight, chosen one or several at a time, and put in
// another order with the mouse, a finger that rests first, or the keyboard.
import { nothing } from 'lit';
import { html } from '../../words';
import { btn } from '../../c';
import { tp } from '../../i18n';
import { draw } from '../slides';
import { titleOf, type Desk } from './desk';

interface Row { thumb: HTMLElement; fresh: boolean; label: string; hidden: boolean; seen: boolean }
const REST = 350;

export class SlideList {
  private rows: Row[] = [];
  private eye?: IntersectionObserver;
  private timer?: ReturnType<typeof setTimeout>;
  private end = 0;
  private drag?: { id: number; x: number; y: number; from: number; on: boolean; to: number; touch: boolean; timer?: ReturnType<typeof setTimeout> };
  private host?: HTMLElement;
  private was = -1;

  constructor(private desk: Desk, private redraw: () => void) {
    if (typeof IntersectionObserver === 'function') this.eye = new IntersectionObserver((all) => { for (const e of all) { const row = this.rows.find((r) => r.thumb === e.target); if (row) { row.seen = e.isIntersecting; if (row.seen && !row.fresh) this.soon(0); } } }, { rootMargin: '200px' });
  }
  destroy(): void { this.eye?.disconnect(); clearTimeout(this.timer); clearTimeout(this.drag?.timer); }

  /** Called before every drawing of the screen. */
  private sync(): void {
    const { desk } = this, n = desk.deck.count;
    while (this.rows.length > n) { const gone = this.rows.pop()!; this.eye?.unobserve(gone.thumb); }
    while (this.rows.length < n) { const thumb = document.createElement('div'); thumb.className = 'deck-thumb'; thumb.setAttribute('aria-hidden', 'true'); this.rows.push({ thumb, fresh: false, label: '', hidden: false, seen: !this.eye }); this.eye?.observe(thumb); }
    if (desk.stale) { for (const r of this.rows) r.fresh = false; desk.stale = false; this.soon(0); }
  }
  /** The slide in front was changed. Its small picture follows when the hands rest. */
  changed(): void { const r = this.rows[this.desk.at]; if (r) { r.fresh = false; r.label = ''; } this.soon(350); }
  private soon(ms: number): void { clearTimeout(this.timer); this.timer = setTimeout(() => this.paint(), ms); }
  paint(): void {
    const { deck } = this.desk, until = Date.now() + 12;
    let more = false;
    this.rows.forEach((r, i) => {
      if (r.fresh || !r.seen || i >= deck.count) return;
      // A few at a time, so that a long list does not hold up the keys.
      if (Date.now() > until) { more = true; return; }
      try { const s = deck.slide(i), svg = draw(deck, i); svg.removeAttribute('role'); r.thumb.replaceChildren(svg); r.label = titleOf(s); r.hidden = s.hidden; } catch { r.thumb.replaceChildren(); r.label = tp('This slide is damaged.', '呢張投影片壞咗。'); }
      r.fresh = true;
    });
    this.redraw();
    if (more) this.soon(16);
  }

  /** The menu is asked for on slide `i`: for all that are chosen when it is one of them, otherwise for it alone. */
  point(i: number): void { const { desk } = this; this.stop(); if (!desk.slides.has(i)) this.pick(i, { shiftKey: false, ctrlKey: false, metaKey: false }); else if (desk.chosen.length) desk.choose([]); }
  private pick(i: number, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void {
    const { desk } = this;
    if (e.shiftKey) { const a = Math.min(this.end, i), b = Math.max(this.end, i); desk.slides = new Set(Array.from({ length: b - a + 1 }, (_, n) => a + n)); desk.go(i, true); return; }
    if (e.ctrlKey || e.metaKey) {
      if (desk.slides.has(i) && desk.slides.size > 1) { desk.slides.delete(i); desk.go(desk.slides.has(desk.at) ? desk.at : [...desk.slides][0], true); } else { desk.slides.add(i); desk.go(i, true); }
      this.end = i; return;
    }
    this.end = i; desk.go(i);
  }
  private key(e: KeyboardEvent): void {
    const { desk } = this, c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), take = () => { e.preventDefault(); e.stopPropagation(); }, last = desk.deck.count - 1;
    const columns = this.host ? getComputedStyle(this.host).gridTemplateColumns.split(' ').filter((s) => s.endsWith('px')).length || 1 : 1;
    const step = ({ ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1, PageUp: -5, PageDown: 5, Home: -Infinity, End: Infinity } as Record<string, number>)[e.key];
    if (step !== undefined && !e.altKey) {
      take();
      if (c && Math.abs(step) < Infinity && !e.shiftKey) { if (!desk.readOnly) { const list = [...desk.slides], a = Math.min(...list), b = Math.max(...list); if (step < 0 && a > 0) desk.moveSlides(a - 1); if (step > 0 && b < last) desk.moveSlides(b + 2); } }
      else this.pick(Math.max(0, Math.min(last, desk.at + step)), { shiftKey: e.shiftKey, ctrlKey: false, metaKey: false });
      this.show();
    } else if (c && k === 'a') { take(); desk.slides = new Set(Array.from({ length: last + 1 }, (_, i) => i)); desk.draw(); }
    else if (desk.readOnly) return;
    else if (e.key === 'Delete' || e.key === 'Backspace') { take(); desk.removeSlides(); this.show(); }
    else if (c && k === 'd') { take(); desk.copySlides(); this.show(); }
    else if (e.key === 'Enter') { take(); desk.addSlide(); this.show(); }
  }
  /** The list keeps the slide in front in sight and, when it has the focus, under the focus. */
  show(focus = true): void { const r = this.host?.querySelectorAll<HTMLElement>('[role=option]')[this.desk.at]; if (focus) r?.focus({ preventScroll: true }); r?.scrollIntoView?.({ block: 'nearest' }); }
  private follow(): void { if (this.was !== this.desk.at) { this.was = this.desk.at; queueMicrotask(() => this.show(!!this.host?.contains(document.activeElement))); } }

  // ---- Another order by hand ----
  private place(x: number, y: number): number {
    const all = Array.from(this.host?.querySelectorAll<HTMLElement>('[role=option]') ?? []), grid = all.length > 1 && Math.abs(all[0].getBoundingClientRect().top - all[1].getBoundingClientRect().top) < 4;
    for (let i = 0; i < all.length; i++) { const r = all[i].getBoundingClientRect(); if (grid ? y < r.bottom && x < r.left + r.width / 2 || y < r.top : y < r.top + r.height / 2) return i; }
    return all.length;
  }
  private down(e: PointerEvent, i: number): void {
    if (e.button || this.desk.readOnly) return;
    const touch = e.pointerType === 'touch', d = (this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: i, on: false, to: i, touch } as NonNullable<SlideList['drag']>);
    if (touch) d.timer = setTimeout(() => { if (this.drag === d) { this.start(d); navigator.vibrate?.(15); this.redraw(); } }, REST);
  }
  private start(d: NonNullable<SlideList['drag']>): void { d.on = true; if (!this.desk.slides.has(d.from)) this.pick(d.from, { shiftKey: false, ctrlKey: false, metaKey: false }); try { this.host?.setPointerCapture(d.id); } catch { /* no pointer to hold */ } }
  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const far = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6;
    if (!d.on) { if (!far) return; if (d.touch) { this.stop(); return; } this.start(d); }
    const box = this.host!.getBoundingClientRect();
    if (e.clientY < box.top + 30) this.host!.scrollTop -= 12; else if (e.clientY > box.bottom - 30) this.host!.scrollTop += 12;
    d.to = this.place(e.clientX, e.clientY);
    this.redraw();
  }
  private up(e: PointerEvent): void { const d = this.drag; if (!d || d.id !== e.pointerId) return; this.stop(); if (d.on) { this.dropped = Date.now(); this.desk.moveSlides(d.to); this.redraw(); } }
  private dropped = 0;
  private stop(): void { clearTimeout(this.drag?.timer); this.drag = undefined; }

  view(): unknown {
    this.sync(); this.follow();
    const { desk } = this, { deck } = desk, d = this.drag?.on ? this.drag : undefined, shape = `${deck.width} / ${deck.height}`;
    return html`<aside class="deck-side-list" aria-label=${tp('Slides', '簡報')}>
      <div class="deck-list ${d ? 'moving' : ''}" role="listbox" aria-multiselectable="true" aria-orientation="vertical" aria-label=${tp('Slides', '投影片')} data-slides
        @keydown=${(e: KeyboardEvent) => this.key(e)} @pointermove=${(e: PointerEvent) => this.move(e)} @pointerup=${(e: PointerEvent) => this.up(e)} @pointercancel=${() => { this.stop(); this.redraw(); }}>
        ${this.rows.map((r, i) => html`<div role="option" class="deck-row ${desk.slides.has(i) ? 'on' : ''} ${i === desk.at ? 'now' : ''} ${r.hidden ? 'out' : ''} ${d?.to === i ? 'before' : ''} ${d && d.to === this.rows.length && i === this.rows.length - 1 ? 'after' : ''}"
          tabindex=${i === desk.at ? 0 : -1} aria-selected=${String(desk.slides.has(i))} aria-current=${i === desk.at ? 'true' : nothing} aria-setsize=${this.rows.length} aria-posinset=${i + 1}
          aria-label=${`${tp('Slide', '投影片')} ${i + 1}${r.label ? `: ${r.label}` : ''}${r.hidden ? `, ${tp('left out of the show', '播放嗰陣唔出')}` : ''}`}
          @pointerdown=${(e: PointerEvent) => this.down(e, i)} @click=${(e: MouseEvent) => { if (Date.now() - this.dropped > 300) this.pick(i, e); }}>
          <span class="deck-n">${i + 1}</span><div class="deck-pic" style="aspect-ratio:${shape}">${r.thumb}</div></div>`)}
      </div>
      ${desk.readOnly ? nothing : btn(tp('New slide', '新投影片'), () => { desk.addSlide(); this.show(); }, { kind: 'tonal', icon: 'add' })}
    </aside>`;
  }
  attach(root: HTMLElement): void {
    const host = root.querySelector<HTMLElement>('[data-slides]') ?? undefined;
    if (host === this.host) return;
    this.host = host;
    // While a finger carries a slide, the list must not scroll under it.
    host?.addEventListener('touchmove', (e) => { if (this.drag?.on) e.preventDefault(); }, { passive: false });
  }
}
