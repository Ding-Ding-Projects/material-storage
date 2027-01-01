// A chart as a drawing: its marks, the scale beside them and the names under them, from the values its cells hold now.
import { tp } from '../../../i18n';
import { Chart, Workbook, CellError } from '../model';
import { formatValue, general } from '../format';
import { cellsOf } from '../io/chart-xml';

const NS = 'http://www.w3.org/2000/svg';
/** The colours of the series, in order. More than six begin again. */
const ink = (i: number) => `var(--sx-c${(i % 6) + 1})`;
export interface Data { names: string[]; series: { name: string; kind: Chart['kind']; values: (number | null)[]; x: (number | null)[]; said: string[] }[] }
/** The most marks of one series that are drawn; beyond it every nth one is. */
const MARKS = 400;

export function dataOf(wb: Workbook, chart: Chart): Data {
  const text = (cell: { v: unknown; s: number } | undefined) => (cell ? formatValue(cell.v as never, wb.styles[cell.s]?.numFmt ?? 'General', wb.date1904).text : '');
  const cats = cellsOf(wb, chart.series.find((s) => s.cats)?.cats), series = chart.series.map((s, i) => {
    const cells = cellsOf(wb, s.vals), x = cellsOf(wb, s.cats);
    return { name: (s.nameRef && cellsOf(wb, s.nameRef).map(text).filter(Boolean).join(' ')) || s.name || tp(`Series ${i + 1}`, `數列 ${i + 1}`), kind: s.kind, values: cells.map((c) => (typeof c?.v === 'number' ? c.v : null)), x: x.map((c) => (typeof c?.v === 'number' ? c.v : null)), said: cells.map((c) => (c?.v instanceof CellError ? c.v.code : text(c))) };
  });
  const count = Math.max(0, ...series.map((s) => s.values.length)), step = Math.max(1, Math.ceil(count / MARKS)), thin = <T>(l: T[]) => (step === 1 ? l : l.filter((_, i) => i % step === 0));
  return { names: thin(Array.from({ length: count }, (_, i) => text(cats[i]) || String(i + 1))), series: series.map((s) => ({ ...s, values: thin(s.values), x: thin(s.x), said: thin(s.said) })) };
}
/** Round numbers that span the values. */
export function scale(low: number, high: number, want = 5): number[] {
  if (!(high > low)) high = low + 1;
  const raw = (high - low) / want, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((m) => m * ten >= raw - 1e-12)! * ten, out: number[] = [];
  for (let i = Math.floor(low / step + 1e-9); out.length < 50; i++) { out.push(Number((i * step).toPrecision(12))); if (i * step >= high - 1e-9 * step) break; }
  return out;
}
const short = (n: number) => (Math.abs(n) >= 10_000 ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : general(n));

export function picture(wb: Workbook, chart: Chart, w: number, h: number): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg'), data = dataOf(wb, chart);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h)); svg.setAttribute('aria-hidden', 'true');
  const add = (name: string, at: Record<string, string | number>, say?: string, into: Element = svg) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); if (say !== undefined) { const t = document.createElementNS(NS, 'title'); t.textContent = say; e.append(t); } into.append(e); return e; };
  const write = (x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end', most = Infinity, strong = false) => { const fits = Math.max(1, Math.floor(most / 6.6)), e = add('text', { x, y, 'text-anchor': anchor, class: strong ? 'sx-number' : 'sx-words' }); e.textContent = text.length > fits ? `${text.slice(0, Math.max(1, fits - 1))}…` : text; };
  const kind = chart.kind, pie = kind === 'pie', filled = data.series.filter((s) => s.values.some((v) => v !== null));
  if (kind === 'other' || !filled.length) { write(w / 2, h / 2, kind === 'other' ? tp('This kind of chart is kept, not drawn.', '呢種圖表會保留，但畫唔到。') : tp('There are no numbers in its cells.', '佢啲格仔入面冇數字。'), 'middle', w); return svg; }
  const legend = pie ? data.names : data.series.length > 1 ? data.series.map((s) => s.name) : [];
  let foot = h;
  if (legend.length) {
    // The names stand in rows below; what does not fit in three rows is left to the cells.
    const room = Math.min(150, Math.max(70, w / Math.min(legend.length, 4))), each = Math.max(1, Math.floor(w / room)), rows = Math.min(3, Math.ceil(legend.length / each));
    foot = h - rows * 20 - 4;
    legend.slice(0, rows * each).forEach((name, i) => { const x = (i % each) * room, y = foot + 16 + Math.floor(i / each) * 20; add('rect', { x, y: y - 9, width: 10, height: 10, rx: 3, style: `fill:${ink(i)}` }); write(x + 15, y, name, 'start', room - 20); });
  }
  if (pie) {
    const s = filled[0], values = s.values.map((v) => Math.max(0, v ?? 0)), sum = values.reduce((a, b) => a + b, 0) || 1, R = Math.max(10, Math.min(w, foot) / 2 - 8), cx = w / 2, cy = foot / 2;
    let from = -Math.PI / 2;
    values.forEach((v, i) => {
      if (!v) return;
      const part = v / sum, to = from + part * 2 * Math.PI, p = (a: number, r: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`, share = `${(part * 100).toFixed(part < .1 ? 1 : 0)}%`;
      if (part > .9999) add('circle', { cx, cy, r: R * .8, class: 'sx-ring', style: `stroke:${ink(i)};stroke-width:${R * .4}` }, `${data.names[i]}: ${s.said[i]} (${share})`);
      else add('path', { d: `M${p(from, R)}A${R} ${R} 0 ${part > .5 ? 1 : 0} 1 ${p(to, R)}L${p(to, R * .6)}A${R * .6} ${R * .6} 0 ${part > .5 ? 1 : 0} 0 ${p(from, R * .6)}Z`, class: 'sx-slice', style: `fill:${ink(i)}` }, `${data.names[i]}: ${s.said[i]} (${share})`);
      if (chart.labels && part > .04) { const m = (from + to) / 2; add('text', { x: cx + R * .8 * Math.cos(m), y: cy + R * .8 * Math.sin(m) + 4, 'text-anchor': 'middle', class: 'sx-onink' }).textContent = share; }
      from = to;
    });
    return svg;
  }
  const stack = chart.stack && (kind === 'bar' || kind === 'column' || kind === 'area'), sums = data.names.map((_, i) => filled.reduce((n, s) => n + Math.abs(s.values[i] ?? 0), 0) || 1);
  const at = (s: Data['series'][number], i: number) => (s.values[i] === null || s.values[i] === undefined ? null : chart.stack === 'percent' ? s.values[i]! / sums[i] : s.values[i]!);
  const totals = stack ? data.names.flatMap((_, i) => [filled.reduce((n, s) => n + Math.max(0, at(s, i) ?? 0), 0), filled.reduce((n, s) => n + Math.min(0, at(s, i) ?? 0), 0)]) : filled.flatMap((s) => s.values.filter((v): v is number => v !== null));
  // Bars and areas begin at nothing, so their length is their value; a line or dots may begin elsewhere.
  const zero = kind !== 'scatter' && kind !== 'line', ticks = scale(Math.min(...(zero ? [0] : []), ...totals), Math.max(...(zero ? [0] : []), ...totals)), lo = ticks[0], hi = ticks[ticks.length - 1];
  const sayTick = (n: number) => (chart.stack === 'percent' ? `${Math.round(n * 100)}%` : short(n)), n = data.names.length;
  if (kind === 'bar') {
    const names = Math.min(w * .34, Math.max(...data.names.map((x) => x.length)) * 6.8 + 10), room = chart.labels && !stack ? Math.max(...filled.flatMap((s) => s.said.map((x) => x.length))) * 7 + 12 : 10, X = (v: number) => names + ((v - lo) / (hi - lo)) * (w - names - room), band = (foot - 20) / n;
    for (const t of ticks) { add('line', { x1: X(t), x2: X(t), y1: 0, y2: foot - 20, class: t ? 'sx-rule' : 'sx-axis' }); write(X(t), foot - 6, sayTick(t), 'middle'); }
    bars(band, (i, from, to, y, size, s, k) => { add('path', { d: bar(X(from), y, X(to), y + size, 'x'), class: 'sx-mark x', style: `fill:${ink(k)};transform-origin:${X(0)}px 0` }, `${data.names[i]}, ${s.name}: ${s.said[i]}`); if (chart.labels && !stack) write(to < 0 ? X(to) - 6 : X(to) + 6, y + size / 2 + 4, s.said[i], to < 0 ? 'end' : 'start', Infinity, true); });
    const every = Math.max(1, Math.ceil(14 / band)); data.names.forEach((name, i) => { if (i % every === 0) write(names - 8, band * (i + .5) + 4, name, 'end', names - 8); });
    return svg;
  }
  const left = Math.max(...ticks.map((t) => sayTick(t).length)) * 6.8 + 10, below = foot - 22, over = chart.labels ? 18 : 8, Y = (v: number) => below - ((v - lo) / (hi - lo)) * (below - over);
  for (const t of ticks) { add('line', { x1: left, x2: w, y1: Y(t), y2: Y(t), class: t ? 'sx-rule' : 'sx-axis' }); write(left - 8, Y(t) + 4, sayTick(t), 'end'); }
  if (kind === 'scatter') {
    const xs = filled.flatMap((s) => s.values.map((_, i) => s.x[i] ?? i + 1)), xt = scale(Math.min(...xs), Math.max(...xs)), X = (v: number) => left + 8 + ((v - xt[0]) / (xt[xt.length - 1] - xt[0])) * (w - left - 20);
    for (const t of xt) write(X(t), foot - 6, short(t), 'middle');
    filled.forEach((s) => s.values.forEach((v, i) => { if (v === null) return; const x = s.x[i] ?? i + 1; add('circle', { cx: X(x), cy: Y(v), r: 4.5, class: 'sx-dot', style: `fill:${ink(data.series.indexOf(s))}` }, `${s.name}: ${short(x)}, ${s.said[i]}`); if (chart.labels) write(X(x), Y(v) - 9, s.said[i], 'middle', 60, true); }));
    return svg;
  }
  const band = (w - left) / n, mid = (i: number) => left + band * (i + .5), every = Math.max(1, Math.ceil(Math.min(70, Math.max(...data.names.map((x) => x.length)) * 6.8 + 8) / band));
  data.names.forEach((name, i) => { if (i % every === 0) write(mid(i), foot - 6, name, 'middle', band * every - 4); });
  if (kind === 'column') {
    bars(band, (i, from, to, x, size, s, k) => { add('path', { d: bar(left + x, Y(from), left + x + size, Y(to), 'y'), class: 'sx-mark y', style: `fill:${ink(k)};transform-origin:0 ${Y(0)}px` }, `${data.names[i]}, ${s.name}: ${s.said[i]}`); if (chart.labels && !stack) write(left + x + size / 2, to < 0 ? Y(to) + 14 : Y(to) - 6, s.said[i], 'middle', Math.max(size, band / filled.length) + 6, true); });
    return svg;
  }
  const under = data.names.map(() => 0);
  filled.forEach((s) => {
    const colour = ink(data.series.indexOf(s)), runs: [number, number, number][][] = [[]];
    s.values.forEach((_, i) => { const v = at(s, i); if (v === null) { runs.push([]); return; } const base = stack ? under[i] : Math.max(lo, Math.min(hi, 0)), top = stack ? base + v : v; if (stack) under[i] = top; runs[runs.length - 1].push([mid(i), Y(top), Y(base)]); });
    for (const run of runs) {
      if (!run.length) continue;
      const line = run.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L');
      if (kind === 'area') add('path', { d: `M${line}L${[...run].reverse().map(([x, , y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`, class: 'sx-under', style: `fill:${colour}` });
      add('path', { d: `M${line}`, class: 'sx-line', style: `stroke:${colour}` });
    }
    if (n <= 60) s.values.forEach((v, i) => { const y = at(s, i); if (v === null || y === null) return; add('circle', { cx: mid(i), cy: Y(stack ? under[i] : y), r: 4, class: 'sx-dot', style: `fill:${colour}` }, `${data.names[i]}, ${s.name}: ${s.said[i]}`); if (chart.labels && !stack) write(mid(i), Y(y) - 9, s.said[i], 'middle', band + 4, true); });
  });
  return svg;

  /** Goes through the bars of each group: side by side, or each on the one before. */
  function bars(band: number, each: (i: number, from: number, to: number, place: number, size: number, s: Data['series'][number], colour: number) => void): void {
    const beside = stack ? 1 : filled.length, size = Math.max(1, Math.min(stack || beside === 1 ? 26 : 22, (band * .76) / beside)), gap = Math.min(2, size / 6);
    for (let i = 0; i < n; i++) {
      let up = 0, down = 0;
      filled.forEach((s, j) => {
        const v = at(s, i);
        if (v === null) return;
        const from = stack ? (v < 0 ? down : up) : 0, to = from + v;
        if (v < 0) down = to; else up = to;
        each(i, Math.max(lo, Math.min(hi, from)), to, band * (i + .5) - (size * beside) / 2 + (stack ? 0 : j * size) + gap / 2, size - gap, s, data.series.indexOf(s));
      });
    }
  }
}
/** A bar with its far end rounded. */
function bar(x1: number, y1: number, x2: number, y2: number, along: 'x' | 'y'): string {
  const long = along === 'x' ? Math.abs(x2 - x1) : Math.abs(y2 - y1), thick = along === 'x' ? y2 - y1 : x2 - x1, r = Math.min(4, long, thick / 2), s = along === 'x' ? Math.sign(x2 - x1) || 1 : Math.sign(y2 - y1) || -1, f = (n: number) => n.toFixed(2);
  return along === 'x' ? `M${f(x1)} ${f(y1)}H${f(x2 - s * r)}Q${f(x2)} ${f(y1)} ${f(x2)} ${f(y1 + r)}V${f(y2 - r)}Q${f(x2)} ${f(y2)} ${f(x2 - s * r)} ${f(y2)}H${f(x1)}Z`
    : `M${f(x1)} ${f(y1)}V${f(y2 - s * r)}Q${f(x1)} ${f(y2)} ${f(x1 + r)} ${f(y2)}H${f(x2 - r)}Q${f(x2)} ${f(y2)} ${f(x2)} ${f(y2 - s * r)}V${f(y1)}Z`;
}
/** The drawing as a PNG, on the colour it stands on. */
export async function png(wb: Workbook, chart: Chart, near: Element): Promise<Blob | null> {
  const w = 720, h = 420, svg = picture(wb, chart, w - 40, h - (chart.title ? 76 : 40)), style = getComputedStyle(near);
  near.append(svg);
  // A picture has no style sheet, so each mark carries its colours with it.
  for (const e of svg.querySelectorAll<SVGElement>('*')) { const c = getComputedStyle(e); e.setAttribute('style', ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'font-size', 'font-weight', 'font-family'].map((k) => `${k}:${c.getPropertyValue(k)}`).join(';')); }
  svg.remove(); svg.setAttribute('xmlns', NS);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = w * 2; canvas.height = h * 2;
    const x = canvas.getContext('2d')!; x.scale(2, 2);
    x.fillStyle = style.backgroundColor; x.fillRect(0, 0, w, h); x.fillStyle = style.color; x.font = `600 17px ${style.fontFamily}`;
    if (chart.title) x.fillText(chart.title, 20, 36, w - 40);
    x.drawImage(img, 20, chart.title ? 56 : 20);
    return await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
