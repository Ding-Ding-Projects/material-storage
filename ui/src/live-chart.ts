// The chart for anything that changes while you look at it: a smooth line for each thing, gliding to
// every new value, with a pulsing end, a value badge, a scale that moves along and a point to read by
// pointer or arrow keys. It draws only what it was given and says so when nothing new arrives.
import { nothing, render, svg, TemplateResult } from 'lit';
import { html, say } from './words';
import { smoothPath } from './records/chart-math';
import { timing } from './motion/play';
import { iconBtn } from './c';

export interface Series { name: string; values: (number | undefined)[]; slot?: number }
export interface ChartData {
  /** What each place along the bottom is called. */
  marks: string[]; series: Series[]; label: string; value: (v: number) => string; scale: (values: number[]) => [number, number];
  place: (mark: string) => string; placeName: string; height?: number; fill?: boolean;
  /** When the newest value came, and after how long it counts as old. Leave out where nothing is expected. */
  newest?: number; oldAfter?: number;
}
const W = 1000, H = 200, SPEED = 0.08; // share of the way gone in one sixtieth of a second

/** The values as drawn now, on their way to the ones that are true. */
export class Glide {
  now: number[][] = []; low = 0; top = 1;
  private fresh = true;
  constructor(public goal: number[][] = [], public goalLow = 0, public goalTop = 1) {}
  aim(goal: number[][], low: number, top: number, jump: boolean): void {
    this.goal = goal; this.goalLow = low; this.goalTop = top;
    if (jump || this.fresh || goal.length !== this.now.length) { this.now = goal.map((g) => [...g]); this.low = low; this.top = top; this.fresh = false; return; }
    // A place that is new starts at the height of the one before it, so the line grows out of its end.
    this.now = goal.map((g, k) => { const had = this.now[k]; return g.map((v, i) => (Number.isFinite(v) ? had[i] ?? had.filter(Number.isFinite).at(-1) ?? v : NaN)); });
  }
  /** One step on. Answers whether there is still a way to go. */
  step(ms: number): boolean {
    const part = 1 - (1 - SPEED) ** (ms / (1000 / 60)), near = Math.max(1e-12, (this.goalTop - this.goalLow) * 0.0005);
    let more = false;
    const go = (a: number, b: number) => { if (Math.abs(b - a) <= near) return b; more = true; return a + (b - a) * part; };
    this.low = go(this.low, this.goalLow); this.top = go(this.top, this.goalTop);
    this.now = this.now.map((l, k) => l.map((v, i) => (Number.isFinite(v) ? go(v, this.goal[k][i]) : v)));
    return more;
  }
}

export class MrLiveChart extends HTMLElement {
  private d?: ChartData; private shown?: ChartData; private at = -1; private held = false; private off = new Set<string>(); private glide = new Glide(); private frame = 0; private last = 0; private clock?: ReturnType<typeof setInterval>;
  set data(d: ChartData) { this.d = d; if (!this.held) { this.shown = d; this.take(); } else this.draw(); }
  get data(): ChartData { return this.d!; }
  connectedCallback(): void { this.clock = setInterval(() => { if (this.d?.oldAfter) this.draw(); }, 5000); if (this.d) this.take(); }
  disconnectedCallback(): void { cancelAnimationFrame(this.frame); this.frame = 0; clearInterval(this.clock); }
  private seen(): Series[] { return this.shown!.series.filter((s) => !this.off.has(s.name)); }
  private take(): void {
    const all = this.seen(), values = all.flatMap((s) => s.values).filter((v): v is number => v !== undefined && Number.isFinite(v)), [low, top] = this.shown!.scale(values);
    const still = !timing('charts');
    this.glide.aim(all.map((s) => s.values.map((v) => (v === undefined || !Number.isFinite(v) ? NaN : v))), low, top, still);
    this.draw();
    if (!still && !this.frame && typeof requestAnimationFrame === 'function') { this.last = performance.now(); this.frame = requestAnimationFrame(this.go); }
  }
  private go = (t: number): void => { this.frame = 0; const more = this.glide.step(Math.min(100, Math.max(1, t - this.last))); this.last = t; this.draw(); if (more && this.isConnected) this.frame = requestAnimationFrame(this.go); };
  private draw(): void {
    const d = this.shown; if (!d) return;
    const all = this.seen(), { low, top, now } = this.glide, n = d.marks.length, at = Math.min(this.at, n - 1), show = at < 0 ? n - 1 : at;
    const x = (i: number) => (n < 2 ? W : (i / (n - 1)) * W), y = (v: number) => H - ((v - low) / (top - low || 1)) * H, k = (s: Series) => `k${(s.slot ?? d.series.indexOf(s)) + 1}`;
    const near = (s: Series) => { let i = show; while (i >= 0 && s.values[i] === undefined) i--; return i; };
    const pts = (j: number) => (now[j] ?? []).flatMap((v, i): [number, number][] => (Number.isFinite(v) ? [[x(i), y(v)]] : []));
    const paths = all.map((_s, j) => { const p = pts(j); return { line: smoothPath(p), from: p[0]?.[0] ?? 0, to: p.at(-1)?.[0] ?? 0 }; });
    const move = (i: number) => { const to = Math.max(-1, Math.min(n - 1, i)); if (to !== this.at) { this.at = to; this.draw(); } };
    const trend = (s: Series) => { const i = near(s); let b = i - 1; while (b >= 0 && s.values[b] === undefined) b--; return i < 0 || b < 0 ? '' : s.values[i]! > s.values[b]! ? '▲' : s.values[i]! < s.values[b]! ? '▼' : '■'; };
    const old = !this.held && d.newest !== undefined && d.oldAfter !== undefined && Date.now() - d.newest > d.oldAfter;
    const words = all.map((s) => { const i = near(s); return `${s.name} ${i < 0 ? '–' : d.value(s.values[i]!)} ${({ '▲': say('rising'), '▼': say('falling'), '■': say('the same') } as Record<string, string>)[trend(s)] ?? ''}`; }).join(', ');
    render(html`<figure class="h-lines live" aria-label=${d.label}><figcaption class="row wrap">
        ${d.series.map((s) => { const i = near(s), on = !this.off.has(s.name), body = html`<i class=${k(s)}></i><span>${s.name}</span>${on ? html`<strong>${i < 0 ? '–' : d.value(s.values[i]!)}</strong><small aria-hidden="true">${trend(s)}</small>` : nothing}`; return d.series.length > 1 ? html`<button class="h-key" aria-pressed=${String(on)} @click=${() => { if (on && this.off.size >= d.series.length - 1) return; if (on) this.off.add(s.name); else this.off.delete(s.name); this.take(); }}>${body}</button>` : html`<span class="h-key">${body}</span>`; })}
        <span class="muted">${n ? d.place(d.marks[show]) : nothing}</span>${old ? html`<span class="badge">${say('Nothing new for a while')}</span>` : nothing}${this.held ? html`<span class="badge">${say('Paused')}</span>` : nothing}<span class="f1"></span>
        ${iconBtn(this.held ? 'play_arrow' : 'pause', this.held ? say('Go on') : say('Pause'), () => { this.held = !this.held; if (!this.held && this.d) { this.shown = this.d; this.take(); } else this.draw(); })}</figcaption>
      <div class="h-plot" style=${d.height ? `height:${d.height}px` : ''} tabindex="0" role="application" aria-label=${say`${d.label}. The arrow keys read one place at a time.`}
        @keydown=${(e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(Math.max(0, show + (e.key === 'ArrowLeft' ? -1 : 1))); } else if (e.key === 'Escape') move(-1); }}
        @pointermove=${(e: PointerEvent) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); move(Math.round(((e.clientX - b.left) / b.width) * (n - 1))); }} @pointerleave=${() => move(-1)}>
        ${svg`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${[0, 0.5, 1].map((g) => svg`<path class="g" d="M0 ${g * H}H${W}"></path>`)}${at >= 0 ? svg`<path class="x" d="M${x(at)} 0V${H}"></path>` : nothing}
          ${paths.map((p, j) => svg`${p.line && all.length === 1 ? svg`<path class="fill ${k(all[j])}" d="${p.line} L${p.to},${H} L${p.from},${H} Z"></path>` : nothing}<path class="l ${k(all[j])}" d=${p.line}></path>`)}</svg>`}
        ${all.map((s, j) => { const i = near(s), v = now[j]?.[i]; return i < 0 || v === undefined ? nothing : html`<span class="dot ${k(s)} ${at < 0 && !old && !this.held ? 'end' : ''}" style="left:${(x(i) / W) * 100}%;top:${(y(v) / H) * 100}%"></span>${at < 0 && all.length === 1 ? html`<span class="h-tip" style="top:${(y(v) / H) * 100}%">${d.value(this.frame ? v : s.values[i]!)}</span>` : nothing}`; })}
        ${(low ? [1, 0.5, 0] : [1, 0.5]).map((g) => html`<small class="h-mark ${g ? '' : 'foot'}" style="top:${(1 - g) * 100}%">${d.value(Number((low + (top - low) * g).toPrecision(3)))}</small>`)}</div>
      <div class="row sb muted"><small>${n ? d.place(d.marks[0]) : ''}</small><small>${n ? d.place(d.marks[n - 1]) : ''}</small></div>
      <p class="sr-only" role="status">${at >= 0 ? `${d.place(d.marks[show])}: ${words}` : ''}</p>
      <details><summary>${say('The same as a table')}</summary><div class="h-table"><table><thead><tr><th scope="col">${d.placeName}</th>${d.series.map((s) => html`<th scope="col">${s.name}</th>`)}</tr></thead><tbody>${[...d.marks.keys()].reverse().slice(0, 400).map((i) => html`<tr><th scope="row">${d.place(d.marks[i])}</th>${d.series.map((s) => html`<td>${s.values[i] === undefined ? '' : d.value(s.values[i]!)}</td>`)}</tr>`)}</tbody></table></div></details></figure>`, this);
  }
}
if (typeof customElements !== 'undefined' && !customElements.get('mr-live-chart')) customElements.define('mr-live-chart', MrLiveChart);
/** Keep the same data out of the way of needless work: the same object is taken as unchanged. */
export const liveChart = (data: ChartData): TemplateResult => html`<mr-live-chart .data=${data}></mr-live-chart>`;
