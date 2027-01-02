// A slide as SVG, built element by element: nothing from the file is ever read as markup, and
// nothing is loaded from anywhere but the file itself.
import { tp } from '../../i18n';
import type { Deck } from './index';
import type { Cell, Fill, Item, Para } from './model';

const SVG = 'http://www.w3.org/2000/svg';
const HTML = 'http://www.w3.org/1999/xhtml';
let drawings = 0;

function node(name: string, attrs: Record<string, string | number> = {}, ns = SVG): Element {
  const e = document.createElementNS(ns, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}
const div = (style: Partial<CSSStyleDeclaration> = {}): HTMLElement => {
  const e = node('div', {}, HTML) as HTMLElement;
  Object.assign(e.style, style);
  return e;
};

const LABELS = {
  chart: () => tp('Chart', '圖表'), diagram: () => tp('SmartArt', 'SmartArt 圖'), media: () => tp('Video or sound', '影片或者聲音'),
  object: () => tp('Embedded object', '嵌入物件'), picture: () => tp('Picture that cannot be shown', '顯示唔到嘅圖片'),
};

/** Shapes as fractions of their box. */
const POLYGONS: Record<string, number[]> = {
  triangle: [0.5, 0, 1, 1, 0, 1], rtTriangle: [0, 0, 1, 1, 0, 1], diamond: [0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5],
  parallelogram: [0.25, 0, 1, 0, 0.75, 1, 0, 1], trapezoid: [0.25, 0, 0.75, 0, 1, 1, 0, 1], pentagon: [0.5, 0, 1, 0.38, 0.81, 1, 0.19, 1, 0, 0.38],
  hexagon: [0.25, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0.25, 1, 0, 0.5], octagon: [0.29, 0, 0.71, 0, 1, 0.29, 1, 0.71, 0.71, 1, 0.29, 1, 0, 0.71, 0, 0.29],
  chevron: [0, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0, 1, 0.25, 0.5], homePlate: [0, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0, 1],
  rightArrow: [0, 0.25, 0.65, 0.25, 0.65, 0, 1, 0.5, 0.65, 1, 0.65, 0.75, 0, 0.75], leftArrow: [1, 0.25, 0.35, 0.25, 0.35, 0, 0, 0.5, 0.35, 1, 0.35, 0.75, 1, 0.75],
  upArrow: [0.25, 1, 0.25, 0.35, 0, 0.35, 0.5, 0, 1, 0.35, 0.75, 0.35, 0.75, 1], downArrow: [0.25, 0, 0.25, 0.65, 0, 0.65, 0.5, 1, 1, 0.65, 0.75, 0.65, 0.75, 0],
  star5: [0.5, 0, 0.62, 0.38, 1, 0.38, 0.69, 0.62, 0.81, 1, 0.5, 0.76, 0.19, 1, 0.31, 0.62, 0, 0.38, 0.38, 0.38],
};

/**
 * The box that holds the lines of a shape or a cell: where they stand and how far from its edges. It is a grid, whose
 * rows are always as tall as their words. In a flex column they give way when the box is too low, and the lines are
 * then drawn over each other; here they go on past the edge, as in other programs.
 */
export function frame(anchor: string, inset: number[]): HTMLElement {
  return div({ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridAutoRows: 'max-content', alignContent: anchor === 'middle' ? 'center' : anchor === 'bottom' ? 'end' : 'start', width: '100%', height: '100%', boxSizing: 'border-box', padding: `${inset[1]}px ${inset[2]}px ${inset[3]}px ${inset[0]}px`, lineHeight: '1.2' });
}
/**
 * What stands in for a font that is not on this computer. They are named one by one, as the browser
 * picks its plain sans-serif by the language of the page, and the lines of a deck would then break in
 * other places in Cantonese than in English.
 */
export const STAND_IN = 'Arial, "Liberation Sans", "Microsoft JhengHei", "PingFang HK", "Noto Sans HK", "Noto Sans CJK HK", sans-serif';

/** The lines themselves, each with its number. The sign of a list line is marked as not being part of the words. */
export function write(box: HTMLElement, paras: Para[], wrap: boolean): void {
  paras.forEach((p, index) => {
    const size = p.runs[0]?.size ?? 18;
    const line = div({ textAlign: p.align ?? 'left', whiteSpace: wrap ? 'pre-wrap' : 'pre', overflowWrap: 'break-word', fontSize: `${size}px`, marginTop: `${p.before ?? 0}px`, marginBottom: `${p.after ?? 0}px`, paddingLeft: `${p.margin ?? 0}px`, textIndent: `${p.indent ?? 0}px`, minHeight: `${size * 1.2}px` });
    line.dataset.p = String(index);
    if (p.spacing) line.style.lineHeight = String(p.spacing * 1.2);
    const span = (text: string, r: Para['runs'][number]) => {
      const s = node('span', {}, HTML) as HTMLElement;
      s.textContent = text;
      const family = (r.font ?? '').split(',').map((f) => f.replace(/[^\p{L}\p{N} _-]/gu, '').trim()).filter(Boolean).map((f) => `"${f}"`);
      Object.assign(s.style, { fontSize: `${r.size ?? 18}px`, color: r.color ?? '#000000', fontWeight: r.bold ? '700' : '400', fontStyle: r.italic ? 'italic' : 'normal', fontFamily: [...family, STAND_IN].join(', '), textDecoration: [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].join(' ').trim() || 'none' });
      return s;
    };
    if (p.bullet && p.runs[0]) {
      const mark = span(p.bullet, p.runs[0]);
      Object.assign(mark.style, { display: 'inline-block', minWidth: `${Math.max(0, -(p.indent ?? 0))}px`, textIndent: '0', marginRight: p.indent ? '0' : '0.4em', textDecoration: 'none' });
      mark.dataset.mark = '';
      line.append(mark);
    }
    for (const r of p.runs) if (r.text) line.append(r.text === '\v' ? node('br', {}, HTML) : span(r.text.replace(/\v/g, '\n'), r));
    box.append(line);
  });
}

class Painter {
  private defs = node('defs');
  private prefix = `ms-slide-${++drawings}`;
  private n = 0;
  /** What is defined once and named by all that look alike. */
  private made = new Map<string, string>();
  /** Outlines are written out for each box that has them, and many boxes can share a very long one. */
  private room = 5_000_000;
  constructor(private deck: Deck, readonly svg: Element) { svg.append(this.defs); }

  /** The id of one definition, made the first time it is asked for. */
  private define(key: string, make: (id: string) => Element): string {
    let id = this.made.get(key);
    if (id === undefined) {
      this.made.set(key, (id = `${this.prefix}-${++this.n}`));
      this.defs.append(make(id));
    }
    return id;
  }

  private url(key: string, make: (id: string) => Element): string { return `url(#${this.define(key, make)})`; }

  /** A picture filling a box of one by one. Its bytes are written once for all that show it. */
  private image(part: string, url: string, attrs: Record<string, string | number> = {}): Element {
    const id = this.define(`image ${part}`, (id) => node('image', { id, href: url, width: 1, height: 1, preserveAspectRatio: 'none' }));
    return node('use', { href: `#${id}`, ...attrs });
  }

  private paint(fill: Fill | undefined): string {
    if (!fill) return 'none';
    if ('color' in fill) return fill.color;
    if ('stops' in fill) return this.url(JSON.stringify(fill), (id) => {
      const g = node('linearGradient', { id, x1: 0, y1: 0, x2: 1, y2: 0, gradientTransform: `rotate(${fill.angle} .5 .5)` });
      for (const s of fill.stops) g.append(node('stop', { offset: s.at, 'stop-color': s.color }));
      return g;
    });
    const url = this.deck.picture(fill.picture);
    if (!url) return 'none';
    // Measured by the shape that takes it, so shapes of every size share it.
    return this.url(`picture ${fill.picture}`, (id) => {
      const p = node('pattern', { id, patternContentUnits: 'objectBoundingBox', width: 1, height: 1 });
      p.append(this.image(fill.picture, url));
      return p;
    });
  }

  private outline(item: Item): Element {
    const { x, y, w, h } = item;
    if (item.path && item.path.d.length <= this.room && (this.room -= item.path.d.length) >= 0) return node('path', { d: item.path.d, transform: `translate(${x} ${y}) scale(${w / item.path.w} ${h / item.path.h})`, 'vector-effect': 'non-scaling-stroke' });
    const shape = item.shape ?? 'rect';
    if (shape === 'ellipse') return node('ellipse', { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 });
    const points = Object.hasOwn(POLYGONS, shape) ? POLYGONS[shape] : undefined;
    if (points) return node('polygon', { points: points.reduce((s, v, i) => `${s}${i % 2 ? `,${y + v * h}` : ` ${x + v * w}`}`, '').trim() });
    return node('rect', { x, y, width: w, height: h, ...(shape.toLowerCase().includes('round') ? { rx: Math.min(w, h) / 6 } : {}) });
  }

  private words(paras: Para[], anchor: string, inset: number[], wrap: boolean): HTMLElement {
    const box = frame(anchor, inset);
    write(box, paras, wrap);
    return box;
  }
  private area(x: number, y: number, w: number, h: number, content: HTMLElement): Element {
    const f = node('foreignObject', { x, y, width: Math.max(1, w), height: Math.max(1, h), overflow: 'visible' });
    f.append(content);
    return f;
  }

  /** A thing of the slide itself can be taken hold of. What is inside a group only tells which it is, and what lies behind tells nothing. */
  item(item: Item, as?: 'data-id' | 'data-in'): Element {
    const g = node('g', as ? { [as]: item.id } : {});
    const { x, y, w, h } = item;
    const turn = [item.rot ? `rotate(${item.rot} ${x + w / 2} ${y + h / 2})` : ''].filter(Boolean).join(' ');
    if (turn) g.setAttribute('transform', turn);
    const flip = item.flipH || item.flipV ? `translate(${x + w / 2} ${y + h / 2}) scale(${item.flipH ? -1 : 1} ${item.flipV ? -1 : 1}) translate(${-x - w / 2} ${-y - h / 2})` : '';
    const stroke = (e: Element) => {
      const l = item.line;
      e.setAttribute('stroke', l?.color ?? 'none');
      if (l) e.setAttribute('stroke-width', String(Math.max(0.25, l.width)));
      if (l?.dash) e.setAttribute('stroke-dasharray', `${l.width * 4} ${l.width * 3}`);
    };
    if (item.kind === 'group') for (const c of item.children ?? []) g.append(this.item(c, as && 'data-in'));
    else if (item.kind === 'line') {
      const line = node('line', { x1: item.flipH ? x + w : x, y1: item.flipV ? y + h : y, x2: item.flipH ? x : x + w, y2: item.flipV ? y : y + h });
      stroke(line);
      for (const [on, end] of [[item.line?.head, 'marker-start'], [item.line?.tail, 'marker-end']] as const) {
        if (!on) continue;
        const colour = item.line!.color;
        line.setAttribute(end, this.url(`arrow ${colour}`, (id) => {
          const marker = node('marker', { id, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: 'auto-start-reverse' });
          marker.append(node('path', { d: 'M0 0L10 5L0 10Z', fill: colour }));
          return marker;
        }));
      }
      // A wider unseen line, so a thin one can still be picked up.
      g.append(line, node('line', { x1: line.getAttribute('x1')!, y1: line.getAttribute('y1')!, x2: line.getAttribute('x2')!, y2: line.getAttribute('y2')!, stroke: 'transparent', 'stroke-width': 8 }));
    } else if (item.kind === 'picture') {
      const url = item.picture ? this.deck.picture(item.picture) : undefined;
      if (!url) g.append(...this.stand(item, LABELS.picture()));
      else {
        const [l, t, r, b] = item.crop ?? [0, 0, 0, 0];
        const inner = node('svg', { x, y, width: w, height: h, viewBox: `${l} ${t} ${Math.max(0.01, 1 - l - r)} ${Math.max(0.01, 1 - t - b)}`, preserveAspectRatio: 'none' });
        inner.append(this.image(item.picture!, url));
        const holder = node('g', flip ? { transform: flip } : {});
        holder.append(inner);
        g.append(holder);
        if (item.line) { const frame = this.outline(item); frame.setAttribute('fill', 'none'); stroke(frame); g.append(frame); }
      }
    } else if (item.kind === 'table') g.append(...this.table(item));
    else if (item.kind === 'unknown') g.append(...this.stand(item, `${LABELS[item.label ?? 'object']()}${item.name ? `: ${item.name}` : ''}`));
    else {
      const shape = this.outline(item);
      shape.setAttribute('fill', this.paint(item.fill));
      stroke(shape);
      // An empty text box can still be picked up.
      if (as === 'data-id') shape.setAttribute('pointer-events', 'all');
      if (flip) { const holder = node('g', { transform: flip }); holder.append(shape); g.append(holder); } else g.append(shape);
      if (item.text?.some((p) => p.runs.some((r) => r.text))) g.append(this.area(x, y, w, h, this.words(item.text, item.anchor ?? 'top', item.inset ?? [7, 4, 7, 4], item.wrap !== false)));
    }
    return g;
  }

  /** The box that stands where something is kept in the file and not shown. */
  private stand(item: Item, label: string): Element[] {
    const { x, y, w, h } = item;
    const out: Element[] = [node('rect', { x, y, width: w, height: h, fill: '#80808022', stroke: '#808080', 'stroke-dasharray': '4 3' })];
    const url = item.picture ? this.deck.picture(item.picture) : undefined;
    if (url) out.push(this.image(item.picture!, url, { transform: `translate(${x} ${y}) scale(${w} ${h})`, opacity: 0.4 }));
    const box = div({ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', textAlign: 'center', font: `14px ${STAND_IN}`, color: '#444444', overflow: 'hidden' });
    box.textContent = label;
    out.push(this.area(x, y, w, h, box));
    return out;
  }

  private table(item: Item): Element[] {
    const out: Element[] = [];
    const cols = item.cols ?? [], rows = item.rows ?? [];
    // Where each column and row starts, added up once: a cell may span very many.
    const starts = (list: number[]) => list.reduce((at, v) => { at.push(at[at.length - 1] + v); return at; }, [0]);
    const across = starts(cols), down = starts(rows);
    const span = (at: number[], from: number, count: number) => at[Math.min(from + count, at.length - 1)] - at[Math.min(from, at.length - 1)];
    (item.cells ?? []).forEach((row: Cell[], r) => {
      row.forEach((cell, c) => {
        const x = item.x + span(across, 0, c), y = item.y + span(down, 0, r);
        if (!cell.hidden) {
          const w = span(across, c, cell.colSpan), h = span(down, r, cell.rowSpan);
          const rect = node('rect', { x, y, width: w, height: h, stroke: '#a0a0a0', 'stroke-width': 0.75, 'data-cell': `${r},${c}` });
          rect.setAttribute('fill', cell.fill ? this.paint(cell.fill) : 'transparent');
          const words = this.area(x, y, w, h, this.words(cell.text, 'top', [7, 4, 7, 4], true));
          words.setAttribute('data-cell', `${r},${c}`);
          out.push(rect, words);
        }
      });
    });
    return out;
  }

  background(fill: Fill, width: number, height: number): Element {
    return node('rect', { x: 0, y: 0, width, height, fill: this.paint(fill), 'data-background': '' });
  }
}

/** One slide as an SVG of its own size in points; it scales to the place it is put in. */
export function draw(deck: Deck, index: number): SVGSVGElement {
  const slide = deck.slide(index);
  const { width, height } = deck;
  const svg = node('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height: '100%', role: 'img' }) as SVGSVGElement;
  svg.style.display = 'block';
  // The words on a slide are the person's own, and no words of the app are ever put in their place.
  svg.setAttribute('data-user-text', '');
  svg.setAttribute('aria-label', `${tp('Slide', '投影片')} ${index + 1}${slide.name ? `: ${slide.name}` : ''}`);
  const paint = new Painter(deck, svg);
  svg.append(node('rect', { x: 0, y: 0, width, height, fill: '#ffffff' }), paint.background(slide.background, width, height));
  for (const item of slide.behind) svg.append(paint.item(item));
  for (const item of slide.items) svg.append(paint.item(item, 'data-id'));
  return svg;
}

/** One thing as it would look in another place or size, without touching the file. */
export function drawItem(deck: Deck, item: Item): Element {
  const holder = node('g');
  const made = new Painter(deck, holder).item(item, 'data-id');
  holder.append(made);
  return holder;
}
