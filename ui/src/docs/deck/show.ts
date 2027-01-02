// The show: one slide at a time over the whole screen, with what the speaker needs beside it when asked for. Another
// window can carry the bare slide to a second screen. Nothing done here is written to the file.
import { nothing, render } from 'lit';
import { html } from '../../words';
import { btn, icon, plain } from '../../c';
import { stopsIn } from '../../focusable';
import { tp } from '../../i18n';
import { draw, type Deck } from '../slides';

const SVG = 'http://www.w3.org/2000/svg';
/** Keys the browser and the system keep while the show runs: larger and smaller, copying from the notes, the whole screen, the tools of the browser and closing the window. */
const theirs = (e: KeyboardEvent): boolean => ((e.ctrlKey || e.metaKey) && !e.altKey && ['+', '-', '=', '0', 'c'].includes(e.key.toLowerCase())) || e.key === 'F11' || e.key === 'F12' || (e.altKey && e.key === 'F4');
/** Keys that would otherwise load the app again, go to another page or open something over the slides. */
const leaves = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Browser\w+)$/.test(e.key);
const clock = (ms: number): string => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0'); return `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
type Line = { x: number; y: number }[];

/** The slides of a show. Those left out are passed over, unless this very one was asked for. */
export const shownIn = (deck: Deck, from?: number): number[] => Array.from({ length: deck.count }, (_, i) => i).filter((i) => i === from || !deck.slide(i).hidden);

export class Show {
  readonly el = document.createElement('div');
  private stage = document.createElement('div'); private next = document.createElement('div');
  private order: number[]; private i = 0; private over = false;
  black = false; dot = false; pen = false; notes = false;
  private lines = new Map<number, Line[]>(); private line?: Line;
  private spot?: { x: number; y: number };
  private run = 0; private since: number | undefined = Date.now(); private tick: ReturnType<typeof setInterval>;
  private quiet?: ReturnType<typeof setTimeout>;
  private away?: Window; private blocked = false;
  private swipe?: { x: number; y: number; id: number };
  private back = document.activeElement as HTMLElement | null;
  private full = false; private done = false;
  private shown = '';
  private stop = new AbortController();

  constructor(private deck: Deck, from: number | undefined, private ended: (at: number) => void) {
    this.order = shownIn(deck, from);
    this.i = Math.max(0, from === undefined ? 0 : this.order.indexOf(from));
    const e = this.el, on = { signal: this.stop.signal };
    e.className = 'deck-show'; e.tabIndex = -1;
    e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', tp('The show', '播放緊'));
    this.stage.className = 'deck-show-slide'; this.next.className = 'deck-show-next'; this.next.setAttribute('aria-hidden', 'true');
    // The show is all there is while it runs, so every key of the window is for it, wherever the focus went.
    addEventListener('keydown', (x) => this.key(x), { ...on, capture: true });
    e.addEventListener('pointermove', (x) => { this.wake(); this.point(x); });
    e.addEventListener('focusin', () => this.wake());
    // No menu over the slides, neither ours nor the one of the browser.
    e.addEventListener('contextmenu', (x) => { x.preventDefault(); x.stopPropagation(); });
    this.stage.addEventListener('pointerdown', (x) => this.down(x));
    this.stage.addEventListener('pointerup', (x) => this.up(x));
    this.stage.addEventListener('pointercancel', () => { this.swipe = undefined; this.line = undefined; });
    this.stage.addEventListener('pointerleave', () => { if (this.dot) { this.spot = undefined; this.paint(); } });
    document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement === e) this.full = true; else if (this.full) this.end(); }, on);
    // Nothing behind the show can be reached while it runs.
    document.addEventListener('focusin', (x) => { if (!this.done && !e.contains(x.target as Node)) e.focus(); }, on);
    this.tick = setInterval(() => { if (this.notes) this.draw(); if (this.away?.closed) { this.away = undefined; this.draw(); } }, 1000);
    document.body.append(e);
    this.draw(); e.focus(); this.wake();
    // Where the whole screen cannot be had, the show fills the window.
    void e.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  }

  get at(): number { return this.order[this.i]; }
  private time(): number { return this.run + (this.since === undefined ? 0 : Date.now() - this.since); }
  step(by: number): void {
    if (this.over) { if (by > 0) { this.end(); return; } this.over = false; }
    else if (by > 0 && this.i >= this.order.length - 1) this.over = true;
    else this.i = Math.max(0, Math.min(this.order.length - 1, this.i + by));
    this.black = false; this.line = undefined; this.draw();
  }
  private to(i: number): void { this.i = i; this.over = false; this.black = false; this.draw(); }
  end(): void {
    if (this.done) return;
    this.done = true;
    this.stop.abort(); clearInterval(this.tick); clearTimeout(this.quiet);
    try { this.away?.close(); } catch { /* gone already */ }
    if (document.fullscreenElement === this.el) void document.exitFullscreen?.().catch(() => {});
    this.el.remove(); this.back?.focus?.({ preventScroll: true });
    this.ended(this.at);
  }
  private wake(): void { this.el.classList.remove('quiet'); clearTimeout(this.quiet); this.quiet = setTimeout(() => { if (!this.el.querySelector('.deck-show-bar:focus-within') || !this.el.matches(':focus-visible')) this.el.classList.add('quiet'); }, 3000); }

  private key(e: KeyboardEvent): void {
    const k = e.key.toLowerCase(), take = () => { e.preventDefault(); e.stopPropagation(); };
    const all = stopsIn(this.el), held = all.find((b) => b.contains(e.target as Node)), notes = held?.matches('.deck-show-notes');
    if (e.key === 'Tab') { const at = all.indexOf(document.activeElement as HTMLElement); this.wake(); take(); all[e.shiftKey ? (at > 0 ? at : all.length) - 1 : (at + 1) % all.length]?.focus(); return; }
    // None of these is for the app behind. F5 comes from the start button of some presenters, and the show has started.
    if (theirs(e)) { e.stopPropagation(); return; }
    if (leaves(e)) { take(); return; }
    // A button in hand is pressed by Space and Enter. Long notes in hand are read on with the keys that go up and down;
    // Page Up and Page Down still turn the slides, as a clicker in the hand of the speaker sends those.
    if (held && !notes && (e.key === ' ' || e.key === 'Enter')) { e.stopPropagation(); return; }
    if (held && notes && held.scrollHeight > held.clientHeight && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) { e.stopPropagation(); return; }
    if (e.key === 'Escape') { take(); this.end(); }
    else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key) || k === 'n') { take(); if (!e.repeat) this.step(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key) || k === 'p') { take(); if (!e.repeat) this.step(-1); }
    else if (e.key === 'Home') { take(); this.to(0); } else if (e.key === 'End') { take(); this.to(this.order.length - 1); }
    else if (k === 'b' || e.key === '.') { take(); this.black = !this.black; this.draw(); }
    else if (k === 'l') { take(); this.light(); } else if (k === 'd') { take(); this.ink(); } else if (k === 's') { take(); this.notes = !this.notes; this.draw(); }
    else e.stopPropagation();
  }
  private light(): void { this.dot = !this.dot; this.pen = false; this.spot = undefined; this.draw(); }
  private ink(): void { this.pen = !this.pen; this.dot = false; this.spot = undefined; this.draw(); }

  // ---- The pointer: a click or a swipe turns the slide, unless it points or draws ----
  private place(e: PointerEvent): { x: number; y: number } | undefined { const r = this.stage.querySelector('svg')?.getBoundingClientRect(); return r?.width ? { x: ((e.clientX - r.left) / r.width) * this.deck.width, y: ((e.clientY - r.top) / r.height) * this.deck.height } : undefined; }
  private point(e: PointerEvent): void {
    if (this.line) { const p = this.place(e); if (p) { this.line.push(p); this.paint(); } }
    else if (this.dot) { this.spot = this.stage.contains(e.target as Node) ? this.place(e) : undefined; this.paint(); }
  }
  private down(e: PointerEvent): void {
    if (e.button) return;
    if (this.pen && !this.black && !this.over) { const p = this.place(e); if (p) { e.preventDefault(); this.line = [p]; const all = this.lines.get(this.at) ?? []; all.push(this.line); this.lines.set(this.at, all); try { this.stage.setPointerCapture(e.pointerId); } catch { /* no pointer to hold */ } } return; }
    this.swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (this.dot) this.point(e);
  }
  private up(e: PointerEvent): void {
    if (this.line) { this.line = undefined; this.draw(); return; }
    const s = this.swipe; this.swipe = undefined;
    if (!s || s.id !== e.pointerId || e.button) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) this.step(dx < 0 ? 1 : -1);
    else if (Math.hypot(dx, dy) < 12 && !this.dot) this.step(1);
  }

  /** As large as the screen lets it be and never larger than the slide, so what goes past its edge is cut off there and a point on it is where the pointer is. */
  private sized(svg: SVGSVGElement): SVGSVGElement { const shape = this.deck.width / this.deck.height; svg.setAttribute('style', `display:block;overflow:hidden;width:min(100cqw,${(shape * 100).toFixed(3)}cqh);height:auto;aspect-ratio:${shape.toFixed(5)}`); return svg; }
  /** The slide itself, and the same for the window the audience sees. */
  private paint(): void {
    const key = `${this.at} ${this.over}`, hosts = [this.stage, ...(this.away && !this.away.closed ? [this.away.document.body] : [])];
    const fresh = key !== this.shown;
    this.shown = key;
    for (const host of hosts) {
      if (fresh || !host.querySelector('svg, .end')) {
        if (this.over) { const p = document.createElement('p'); p.className = 'end'; p.textContent = tp('That was the last slide.', '播完喇。'); host.replaceChildren(host.ownerDocument.importNode(p, true)); }
        else { const svg = this.sized(draw(this.deck, this.at)); svg.append(document.createElementNS(SVG, 'g')); svg.lastElementChild!.setAttribute('data-ink', ''); host.replaceChildren(host.ownerDocument === document ? svg : host.ownerDocument.importNode(svg, true)); }
      }
      const doc = host.ownerDocument, ink = host.querySelector('[data-ink]');
      if (ink) {
        const unit = this.deck.width / 960;
        ink.replaceChildren(...(this.lines.get(this.at) ?? []).map((l) => { const e = doc.createElementNS(SVG, 'polyline'); e.setAttribute('points', l.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')); for (const [k, v] of Object.entries({ fill: 'none', stroke: '#ff3b30', 'stroke-width': 4 * unit, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) e.setAttribute(k, String(v)); return e; }),
          ...(this.dot && this.spot ? [18, 9].map((r, n) => { const c = doc.createElementNS(SVG, 'circle'); for (const [k, v] of Object.entries({ cx: this.spot!.x, cy: this.spot!.y, r: r * unit, fill: '#ff3b30', opacity: n ? 1 : 0.35 })) c.setAttribute(k, String(v)); return c; }) : []));
      }
      if (host !== this.stage) { host.style.visibility = this.black ? 'hidden' : ''; }
    }
  }
  private openAway(): void {
    const w = window.open('', 'slides-for-the-audience', 'popup,width=960,height=540');
    this.blocked = !w;
    if (w) {
      this.away = w; this.notes = true;
      w.document.title = tp('The slides', '投影片');
      w.document.documentElement.style.cssText = 'height:100%;background:#000';
      w.document.body.style.cssText = 'margin:0;height:100%;container-type:size;display:grid;place-items:center;overflow:hidden;color:#fff;font:24px sans-serif';
      w.document.addEventListener('keydown', (e) => this.key(e));
      w.document.addEventListener('dblclick', () => void w.document.documentElement.requestFullscreen?.().catch(() => {}));
      this.shown = '';
    }
    this.draw();
  }

  /** One that can do nothing just now says so and keeps the focus: switched off for real it would drop it. */
  private button(id: string, i: string, label: string, run: () => void, on?: boolean, key?: string, off = false): unknown {
    return html`<button type="button" class="deck-show-b ${on ? 'on' : ''}" data-show=${id} aria-label=${label} title=${key ? `${label} (${key})` : label} aria-pressed=${on === undefined ? nothing : String(on)} aria-disabled=${off ? 'true' : nothing} @click=${() => { if (!off) run(); }}>${plain() ? label : icon(i)}</button>`;
  }
  draw(): void {
    if (this.done) return;
    const n = this.order.length, slide = this.deck.slide(this.at), after = this.order[this.i + 1], lines = this.lines.get(this.at)?.length, held = this.el.contains(document.activeElement);
    this.paint();
    if (this.notes && this.next.dataset.at !== String(after)) { this.next.dataset.at = String(after); this.next.replaceChildren(...(after === undefined ? [] : [draw(this.deck, after)])); }
    this.el.classList.toggle('noted', this.notes); this.el.classList.toggle('pointing', this.dot || this.pen);
    render(html`<div class="deck-show-main">${this.stage}${this.black ? html`<div class="deck-show-black" @click=${() => { this.black = false; this.draw(); }}>${this.notes ? html`<p>${tp('The screen is black. Your notes stay here.', '畫面熄黑咗。你嘅備註仲喺度。')}</p>` : nothing}</div>` : nothing}
        <div class="deck-show-bar" role="toolbar" aria-label=${tp('The show', '播放')}>
          ${this.button('before', 'chevron_left', tp('Slide before', '上一張投影片'), () => this.step(-1), undefined, '←', this.i === 0 && !this.over)}
          <span class="deck-show-at" role="status" aria-label=${tp(`Slide ${this.i + 1} of ${n}`, `第 ${this.i + 1} 張，共 ${n} 張`)}>${this.i + 1} / ${n}</span>
          ${this.button('next', 'chevron_right', this.over ? tp('End the show', '完場') : tp('Next slide', '下一張投影片'), () => this.step(1), undefined, '→')}
          ${this.button('dot', 'flare', tp('Light dot', '光點'), () => this.light(), this.dot, 'L')}
          ${this.button('pen', 'draw', tp('Draw on the slide', '喺投影片上面畫'), () => this.ink(), this.pen, 'D')}
          ${lines ? this.button('wipe', 'ink_eraser', tp('Wipe the lines away', '擦走啲線'), () => { this.lines.delete(this.at); this.draw(); }) : nothing}
          ${this.button('black', 'dark_mode', tp('Black screen', '熄黑畫面'), () => { this.black = !this.black; this.draw(); }, this.black, 'B')}
          ${this.button('notes', 'sticky_note_2', tp('Notes and next slide', '備註同下一張'), () => { this.notes = !this.notes; this.draw(); }, this.notes, 'S')}
          <button type="button" class="deck-show-b deck-show-end" data-show="end" title=${`${tp('End the show', '完場')} (Esc)`} @click=${() => this.end()}>${plain() ? nothing : icon('stop')}<span>${tp('End the show', '完場')}</span></button>
        </div></div>
      ${this.notes ? html`<aside class="deck-show-side" aria-label=${tp('For the speaker', '講者睇嘅')}>
        <p class="deck-show-who">${plain() ? nothing : icon(this.away ? 'visibility_off' : 'visibility')}<span>${this.away ? tp('Only you see this. The other window is for the audience: take it to their screen and double-click it.', '呢邊淨係你見到。另一個視窗畀觀眾睇：拉佢去觀眾個畫面，再撳兩下。') : tp('Everyone who sees this screen sees this side too.', '睇到呢個畫面嘅人都見到呢邊。')}</span></p>
        ${this.away ? nothing : btn(tp('Window for the audience', '開個視窗畀觀眾'), () => this.openAway(), { kind: 'tonal', icon: 'open_in_new' })}
        ${this.blocked ? html`<p role="alert">${tp('This browser did not open another window.', '呢個瀏覽器冇開到新視窗。')}</p>` : nothing}
        <div class="deck-show-time"><b role="timer">${clock(this.time())}</b><span>${tp('since the start', '由開始計')}</span>${btn(this.since === undefined ? tp('Go on', '繼續') : tp('Pause', '暫停'), () => { if (this.since === undefined) this.since = Date.now(); else { this.run = this.time(); this.since = undefined; } this.draw(); }, { kind: 'text' })}</div>
        <h2>${tp('Next', '下一張')}</h2>${after === undefined ? html`<p>${tp('This is the last slide', '呢張係最後一張')}</p>` : this.next}
        <h2>${tp('Notes', '備註')}</h2><div class="deck-show-notes" tabindex="0" data-user-text>${slide.notes.replace(/\v/g, '\n') || tp('No notes for this slide.', '呢張投影片冇備註。')}</div>
        <p class="muted">${tp('Arrow keys turn the slides. B makes the screen black. Esc ends the show.', '箭咀掣轉投影片。B 會熄黑個畫面。Esc 完場。')}</p></aside>` : nothing}`, this.el);
    // What had the focus may be gone now, such as the button that wipes the lines away.
    if (held && !this.el.contains(document.activeElement)) this.el.focus();
  }
}
