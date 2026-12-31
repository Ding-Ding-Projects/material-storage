// Lines over days, for up to four things at once. The newest value of each stands at the end of its
// line, a pointer or the arrow keys read any day, and the same numbers are there as a table.
import { nothing, svg, TemplateResult } from 'lit';
import { html, say } from '../words';
import { redraw } from '../load';
import { count } from './format';

export interface Line { name: string; values: (number | undefined)[]; slot?: number }
const reading = new Map<string, number>();
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** A round number at or a little above the largest value, so the marks beside the lines read easily. */
export function roundUp(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= n - 1e-9)!;
}

export const short = (n: number): string => (n === 0 ? '0' : Math.abs(n) >= 1000 ? count(n) || '0' : Math.abs(n) < 0.001 ? n.toExponential(1) : String(Number(n.toPrecision(4))));
/** The ends of the scale: from nothing for counts, or round numbers around what there is. */
export function scale(values: number[], fromZero: boolean): [number, number] {
  const top = Math.max(...values), low = Math.min(...values);
  if (!values.length) return [0, 1];
  if (fromZero && low >= 0) return [0, roundUp(top)];
  const step = roundUp(Math.max(top - low, Math.abs(top) * 1e-6, 1e-12) / 3);
  return [Math.floor(low / step + 1e-9) * step, Math.ceil(top / step - 1e-9) * step + (top === low ? step : 0)];
}

export function lines(id: string, label: string, days: string[], list: Line[]): TemplateResult {
  const W = 1000, H = 200, all = list.flatMap((l) => l.values).filter((v): v is number => v !== undefined && Number.isFinite(v)), [low, top] = scale(all, true);
  const value = (v: number) => count(v) || '0', k = (l: Line, i: number) => `k${(l.slot ?? i) + 1}`;
  const x = (i: number) => (days.length < 2 ? W : (i / (days.length - 1)) * W), y = (v: number) => H - ((v - low) / (top - low || 1)) * H;
  const at = Math.min(reading.get(id) ?? -1, days.length - 1), show = at < 0 ? days.length - 1 : at;
  // A line that was not measured at this place shows its value just before.
  const near = (l: Line) => { let i = show; while (i >= 0 && l.values[i] === undefined) i--; return i; };
  const path = (l: Line) => { let d = ''; l.values.forEach((v, n) => { if (v !== undefined && Number.isFinite(v)) d += `${d ? 'L' : 'M'}${x(n).toFixed(1)} ${y(v).toFixed(1)}`; }); return d; };
  const move = (i: number) => { const n = Math.max(-1, Math.min(days.length - 1, i)); if (n !== at) { reading.set(id, n); redraw(); } };
  return html`<figure class="h-lines" aria-label=${label}>
    <figcaption class="row wrap">${list.map((l, i) => html`<span class="h-key"><i class=${k(l, i)}></i><span>${l.name}</span><strong>${near(l) < 0 ? '–' : value(l.values[near(l)]!)}</strong></span>`)}<span class="muted" role="status">${at < 0 ? say`Newest day, ${day(days[show])}` : day(days[show])}</span></figcaption>
    <div class="h-plot" tabindex="0" role="application" aria-label=${say`${label}. The arrow keys read one place at a time.`}
      @keydown=${(e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(Math.max(0, show + (e.key === 'ArrowLeft' ? -1 : 1))); } else if (e.key === 'Escape') move(-1); }}
      @pointermove=${(e: PointerEvent) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); move(Math.round(((e.clientX - b.left) / b.width) * (days.length - 1))); }} @pointerleave=${() => move(-1)}>
      ${svg`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${[0, 0.5, 1].map((g) => svg`<path class="g" d="M0 ${g * H}H${W}"></path>`)}${at >= 0 ? svg`<path class="x" d="M${x(at)} 0V${H}"></path>` : nothing}
        ${list.map((l, i) => svg`<path class="l ${k(l, i)}" d=${path(l)}></path>`)}</svg>`}
      ${list.map((l, i) => (near(l) < 0 ? nothing : html`<span class="dot ${k(l, i)} ${at < 0 ? 'end' : ''}" style="left:${(x(near(l)) / W) * 100}%;top:${(y(l.values[near(l)]!) / H) * 100}%"></span>`))}
      ${(low ? [1, 0.5, 0] : [1, 0.5]).map((g) => html`<small class="h-mark ${g ? '' : 'foot'}" style="top:${(1 - g) * 100}%">${value(low + (top - low) * g)}</small>`)}</div>
    <div class="row sb muted"><small>${day(days[0])}</small><small>${day(days[days.length - 1])}</small></div>
    <details><summary>${say('The same as a table')}</summary><div class="h-table"><table><thead><tr><th scope="col">${say('Day')}</th>${list.map((l) => html`<th scope="col">${l.name}</th>`)}</tr></thead><tbody>${[...days.keys()].reverse().slice(0, 400).map((n) => html`<tr><th scope="row">${days[n]}</th>${list.map((l) => html`<td>${(l.values[n] ?? 0).toLocaleString()}</td>`)}</tr>`)}</tbody></table></div></details></figure>`;
}

/** Bars for the size of a few things, longest first, each with its number. */
export const bars = (list: { name: string; value: number; href?: string; text?: string }[]): TemplateResult => {
  const top = Math.max(0, ...list.map((l) => l.value)) || 1;
  return html`<ul class="h-freq h-long">${list.map((l) => html`<li><span title=${l.name}>${l.href ? html`<a href=${l.href}>${l.name}</a>` : l.name}</span><i class="h-len" style="width:${Math.max(0.5, (l.value / top) * 100)}%"></i><strong>${l.text ?? count(l.value)}</strong></li>`)}</ul>`;
};

/** One column for each day, read by pointer or arrow keys, with the day in words above them. */
export function columns(id: string, label: string, days: string[], values: number[], value: (v: number) => string): TemplateResult {
  const top = Math.max(0, ...values) || 1, at = Math.min(reading.get(id) ?? -1, days.length - 1), show = at < 0 ? days.length - 1 : at;
  const move = (i: number) => { const n = Math.max(-1, Math.min(days.length - 1, i)); if (n !== at) { reading.set(id, n); redraw(); } };
  return html`<figure class="h-columns" aria-label=${label}><figcaption class="row sb"><span class="muted" role="status">${day(days[show])}</span><strong>${value(values[show])}</strong></figcaption>
    <div class="h-cols" tabindex="0" role="application" aria-label=${say`${label}. The arrow keys read one place at a time.`} @pointerleave=${() => move(-1)} @keydown=${(e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); move(Math.max(0, show + (e.key === 'ArrowLeft' ? -1 : 1))); } else if (e.key === 'Escape') move(-1); }}>${values.map((v, i) => html`<span class=${i === show ? 'on' : ''} @pointerenter=${() => move(i)}><i style=${`height:${v ? Math.max(2, (v / top) * 100) : 0}%`}></i></span>`)}</div>
    <div class="row sb muted"><small>${day(days[0])}</small><small>${day(days[days.length - 1])}</small></div></figure>`;
}
