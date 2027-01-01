// Reading a slide of an .odp: its shapes, the styles they name and what the master page puts behind.
import { Package, LIMITS, inBox } from './package';
import { El, XNode, all, attrOf, child, children, elements, find, isEl, textOf } from './xml';
import { Align, Cell, Fill, Item, Para, ParaUnits, Run, Slide, Unit, clamp, fontName, hex, length, number } from './model';

export const CONTENT = 'content.xml';
export const STYLES = 'styles.xml';
export const SHAPE_TAGS = new Set(['draw:frame', 'draw:rect', 'draw:ellipse', 'draw:circle', 'draw:line', 'draw:custom-shape', 'draw:g', 'draw:connector', 'draw:path', 'draw:polygon', 'draw:polyline', 'draw:caption', 'draw:measure', 'draw:control']);

const UNIT: Record<string, number> = { cm: 72 / 2.54, mm: 72 / 25.4, in: 72, pt: 1, pc: 12, px: 0.75 };
export function points(v: string | undefined, or = 0): number {
  // No length is this long, and a pattern tried on a mile of blanks takes all day.
  if (v && v.length > 64) return or;
  const m = /^\s*(-?[\d.]+(?:e-?\d+)?)\s*(cm|mm|in|pt|pc|px)?\s*$/.exec(v ?? '');
  return m ? length(Number(m[1]) * UNIT[m[2] ?? 'pt']) : or;
}

export const pagesOf = (pkg: Package): El[] => pkg.memo('pages', [CONTENT], () => children(child(child(pkg.xml(CONTENT)?.root, 'office:body'), 'office:presentation'), 'draw:page').slice(0, LIMITS.slides));
export const mastersOf = (pkg: Package): El[] => children(child(pkg.xml(STYLES)?.root, 'office:master-styles'), 'style:master-page');
/** Elements under the name each one gives; the first of two with one name is the one kept. */
const byName = (list: El[], attr: string) => new Map([...list].reverse().map((e) => [attrOf(e, attr), e]));
export const masterOf = (pkg: Package, page: El): El | undefined =>
  pkg.memo('masters', [STYLES], () => byName(mastersOf(pkg), 'style:name')).get(attrOf(page, 'draw:master-page-name'));

/** The properties the reader looks at. Others stay in the file and are never gathered up here. */
const READ = new Set(['fo:font-size', 'fo:color', 'fo:font-family', 'style:font-name', 'fo:font-weight', 'fo:font-style', 'style:text-underline-style', 'style:text-line-through-style', 'fo:text-align', 'draw:fill', 'draw:fill-color', 'draw:fill-image-name', 'draw:fill-gradient-name', 'draw:stroke', 'draw:marker-start', 'draw:marker-end', 'svg:stroke-color', 'svg:stroke-width', 'fo:padding', 'fo:padding-left', 'fo:padding-top', 'fo:padding-right', 'fo:padding-bottom', 'draw:textarea-vertical-align', 'style:column-width', 'style:row-height', 'presentation:transition-style', 'presentation:visibility']);
type Props = Record<string, string>;

/** Styles by family and name, as seen from the slides or from the masters. */
export class Styles {
  private named = new Map<string, Map<string, El>>();
  private lists = new Map<string, El>();
  private defaults = new Map<string, El>();
  private own = new Map<El, Map<string, El['attrs']>>();
  private merged = new Map<El, Map<string, Props>>();
  private levels = new Map<El, Map<string | undefined, El>>();
  constructor(pkg: Package, from: string) {
    const styles = pkg.xml(STYLES)?.root;
    const own = from === CONTENT ? child(pkg.xml(CONTENT)?.root, 'office:automatic-styles') : child(styles, 'office:automatic-styles');
    for (const holder of [child(styles, 'office:styles'), own]) {
      for (const s of elements(holder)) {
        const name = attrOf(s, 'style:name');
        if (s.tag === 'style:style') {
          const family = attrOf(s, 'style:family') ?? '';
          let names = this.named.get(family);
          if (!names) this.named.set(family, (names = new Map()));
          if (name !== undefined) names.set(name, s);
        } else if (s.tag === 'style:default-style') this.defaults.set(attrOf(s, 'style:family') ?? '', s);
        else if (s.tag === 'text:list-style') this.lists.set(name ?? '', s);
      }
    }
  }
  // Two maps, not one name joined from both, so a long name is not gone through at each asking.
  find(family: string, name: string | undefined): El | undefined { return name === undefined ? undefined : this.named.get(family)?.get(name); }
  /** What a list style says for one depth, found without a search for every line. */
  level(name: string | undefined, depth: number): El | undefined {
    const list = this.lists.get(name ?? '');
    if (!list) return undefined;
    let known = this.levels.get(list);
    if (!known) this.levels.set(list, (known = byName(elements(list), 'text:level')));
    return known.get(String(depth));
  }
  /** What one style says itself about one kind of property, of the ones that are read. */
  private attrs(style: El, kind: string): El['attrs'] {
    let known = this.own.get(style);
    if (!known) this.own.set(style, (known = new Map()));
    let attrs = known.get(kind);
    if (!attrs) {
      const all = child(style, `style:${kind}-properties`)?.attrs ?? [];
      known.set(kind, (attrs = all.filter((a) => READ.has(a.c)).map((a) => (a.c === 'fo:font-family' || a.c === 'style:font-name' ? { ...a, v: fontName(a.v.slice(0, 200).replace(/['"]/g, '')) } : a))));
    }
    return attrs;
  }
  /**
   * What a style and its parents say together, worked out once for all the shapes, lines and spans
   * that name it. It holds no more than the properties that are read, so handing it on costs little.
   */
  private together(family: string, name: string | undefined, kind: string): Props {
    const named = this.find(family, name), base = this.defaults.get(family);
    const key = named ?? base;
    if (!key) return {};
    let known = this.merged.get(key);
    if (!known) this.merged.set(key, (known = new Map()));
    let out = known.get(kind);
    if (!out) {
      const chain = new Set<El>();
      for (let s = named; s && chain.size < 20 && !chain.has(s); s = this.find(family, attrOf(s, 'style:parent-style-name'))) chain.add(s);
      const made: Props = {};
      for (const s of [...(base ? [base] : []), ...[...chain].reverse()]) for (const a of this.attrs(s, kind)) made[a.c] = a.v;
      known.set(kind, (out = made));
    }
    return out;
  }
  /** The properties of one kind, from the most general style to the named one. */
  props(family: string, name: string | undefined, kind: string, into: Props = {}): Props {
    return Object.assign(into, this.together(family, name, kind));
  }
}

/** The styles as one side sees them, read once until something changes. */
const stylesOf = (pkg: Package, from: string): Styles => pkg.memo(`styles:${from}`, [from, STYLES], () => new Styles(pkg, from));

/* Text */

export interface From { wrap: El[]; field?: El; held?: boolean }
export const NO_FROM: From = { wrap: [] };
export interface Line { p: El; parent: El; depth: number; list?: string }

/** The paragraphs of a shape, in reading order, with where each one hangs. */
export function linesOf(holder: El | undefined, depth = 0, list?: string, out: Line[] = []): Line[] {
  for (const k of elements(holder)) {
    if (out.length >= LIMITS.items || depth > 12) break;
    if (k.tag === 'text:p' || k.tag === 'text:h') out.push({ p: k, parent: holder!, depth, list });
    else if (k.tag === 'text:list') { const name = attrOf(k, 'text:style-name') ?? list; for (const item of elements(k)) linesOf(item, depth + 1, name, out); }
  }
  return out;
}
export const textHolder = (shape: El): El | undefined => (shape.tag === 'draw:frame' ? child(shape, 'draw:text-box') : shape);

const spacesIn = (e: El) => clamp(number(attrOf(e, 'text:c'), 1), 0, LIMITS.boxText + 1, 1);
const BOXES = new Set(['draw:text-box', 'table:table-cell', 'table:covered-table-cell', ...SHAPE_TAGS]);

/** At least as many characters as `piecesOf` would give, found without making them. */
function lineSize(e: El): number {
  let n = 0;
  for (const k of e.kids) {
    if (!isEl(k)) n += 'text' in k ? k.text.replace(/[ \t\r\n]+/g, ' ').length : 0;
    else if (k.tag === 'text:s') n += spacesIn(k);
    else if (k.tag === 'text:span' || k.tag === 'text:a') n += lineSize(k);
    else n += Math.max(1, textOf(k).length);
  }
  return n;
}
/** The cells of a table as they are read: its rows wherever they sit, and the cells directly in each. */
const rowsOf = (table: El): El[] => all(table, 'table:table-row');
const cellsOf = (row: El): El[] => elements(row).filter((c) => c.tag === 'table:table-cell' || c.tag === 'table:covered-table-cell');

/** The text under an element, each line counted as one more; a box with too much is refused. */
function textSize(e: El): number {
  let total = 0;
  // `items` says the children are the items of a list (see linesOf): none of them is a box of its own
  // or a line, whatever it is, and the paragraphs inside one are, also when it is a list itself.
  const walk = (parent: El, box: { n: number }, items: boolean) => {
    for (const k of elements(parent)) {
      if (items) { walk(k, box, false); continue; }
      if (k.tag === 'text:p' || k.tag === 'text:h') {
        const n = 1 + lineSize(k);
        box.n = inBox(box.n + n);
        total += n;
      } else if (k.tag === 'table:table') {
        // A row inside a paragraph is read too, so a table is counted cell by cell.
        for (const row of rowsOf(k)) for (const cell of cellsOf(row)) walk(cell, { n: 0 }, false);
      } else walk(k, BOXES.has(k.tag) ? { n: 0 } : box, k.tag === 'text:list');
    }
  };
  walk(e, { n: 0 }, e.tag === 'text:list');
  return total;
}
/** The text of each page of content.xml, with the master it takes. */
export const pageText = (root: El): { master?: string; size: number }[] =>
  children(child(child(root, 'office:body'), 'office:presentation'), 'draw:page').slice(0, LIMITS.slides).map((p) => ({ master: attrOf(p, 'draw:master-page-name'), size: textSize(p) }));
/** What each master of styles.xml draws behind its slides. */
export function masterText(root: El): Map<string | undefined, number> {
  const out = new Map<string | undefined, number>();
  for (const m of children(child(root, 'office:master-styles'), 'style:master-page')) {
    const name = attrOf(m, 'style:name');
    if (!out.has(name)) out.set(name, elements(m).filter((e) => SHAPE_TAGS.has(e.tag) && !attrOf(e, 'presentation:class')).reduce((n, e) => n + textSize(e), 0));
  }
  return out;
}

/** A paragraph as runs of text with one origin, so a run of many spaces is one string. */
export function piecesOf(p: El): { text: string; from: From }[] {
  const pieces: { text: string; from: From }[] = [];
  // Spaces in the file are layout; only one of a run of them counts.
  let space = true;
  const add = (text: string, from: From) => { if (text) pieces.push({ text, from }); };
  const walk = (e: El, wrap: El[]) => {
    let here: From | undefined;
    const own = () => (here ??= { wrap });
    for (const k of e.kids) {
      if (!isEl(k)) {
        if (!('text' in k)) continue;
        let t = k.text.replace(/[ \t\r\n]+/g, ' ');
        if (space && t.startsWith(' ')) t = t.slice(1);
        if (t) space = t.endsWith(' ');
        add(t, own());
      } else if (k.tag === 'text:s') { add(' '.repeat(spacesIn(k)), own()); space = false; }
      else if (k.tag === 'text:tab') { add('\t', own()); space = false; }
      else if (k.tag === 'text:line-break') { add('\v', own()); space = false; }
      else if (k.tag === 'text:span' || k.tag === 'text:a') walk(k, [...wrap, k]);
      else {
        const t = k.tag === 'office:annotation' ? '' : textOf(k as XNode);
        if (t) { add(t, { wrap, field: k }); space = false; }
        // Comments, bookmarks and the like take no place in the text and are held where they are.
        else pieces.push({ text: '', from: { wrap, field: k, held: true } });
      }
    }
  };
  walk(p, []);
  return pieces;
}

export function unitsOf(p: El): ParaUnits<El, From> {
  const units: Unit<From>[] = [];
  for (const { text, from } of piecesOf(p)) {
    if (from.held) units.push({ ch: '', from });
    else for (const ch of text) units.push({ ch, from });
  }
  return { para: p, units };
}

const ALIGN: Record<string, Align> = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' };

function look(props: Record<string, string>, text: string): Run {
  const size = points(props['fo:font-size'], 18);
  const under = props['style:text-underline-style'], strike = props['style:text-line-through-style'];
  return {
    text, size: clamp(size, 1, 4000, 18), color: hex(props['fo:color']) ?? '#000000',
    font: props['fo:font-family'] ?? props['style:font-name'],
    bold: props['fo:font-weight'] === 'bold', italic: props['fo:font-style'] === 'italic',
    underline: !!under && under !== 'none', strike: !!strike && strike !== 'none',
  };
}

function readText(shape: El, holder: El | undefined, styles: Styles): Para[] {
  const graphic = attrOf(shape, 'draw:style-name'), pres = attrOf(shape, 'presentation:style-name');
  const family = pres ? 'presentation' : 'graphic';
  const of = attrOf(shape, 'draw:text-style-name');
  // What the shape itself says is the same for all its lines.
  const ofShape = (kind: string) => styles.props('paragraph', of, kind, styles.props(family, pres ?? graphic, kind));
  const shapePara = ofShape('paragraph'), shapeText = ofShape('text');
  const numbers: number[] = [];
  return linesOf(holder).map(({ p, depth, list }) => {
    const name = attrOf(p, 'text:style-name');
    const para = styles.props('paragraph', name, 'paragraph', { ...shapePara });
    const text = styles.props('paragraph', name, 'text', { ...shapeText });
    const spans = new Map<El, Record<string, string>>();
    const pieces = piecesOf(p).filter((x) => !x.from.held);
    const runs: Run[] = [];
    let from: From | undefined, run: Run | undefined;
    for (const x of pieces) {
      if (x.from !== from || x.text === '\v' || run?.text === '\v') {
        from = x.from;
        let props = text;
        for (const w of from.wrap) {
          if (w.tag !== 'text:span') continue;
          let known = spans.get(w);
          if (!known) {
            const style = attrOf(w, 'text:style-name');
            spans.set(w, (known = style === undefined ? props : styles.props('text', style, 'text', { ...props })));
          }
          props = known;
        }
        runs.push((run = look(props, '')));
      }
      run!.text += x.text;
    }
    if (!runs.length) runs.push(look(text, ''));
    let bullet: string | undefined;
    if (depth && pieces.length) {
      const level = styles.level(list, depth);
      if (level?.tag === 'text:list-level-style-number') { numbers.length = depth + 1; bullet = `${(numbers[depth] = (numbers[depth] ?? 0) + 1)}.`; } else bullet = level ? [...(attrOf(level, 'text:bullet-char') ?? '•').slice(0, 2)][0] : '•';
    }
    return { runs, level: Math.max(0, depth - 1), bullet, margin: depth ? depth * 18 : 0, indent: depth ? -14 : 0, align: ALIGN[para['fo:text-align']] ?? 'left' };
  });
}

/* Geometry */

export interface Place { x: number; y: number; w: number; h: number; rot: number; flipH?: boolean; flipV?: boolean }

/** Where a shape is, or nothing when it leaves that to its master. */
export function placeOf(e: El, groups?: Map<El, Place | undefined>): Place | undefined {
  if (e.tag === 'draw:line' || e.tag === 'draw:connector' || e.tag === 'draw:measure') {
    const x1 = points(attrOf(e, 'svg:x1')), y1 = points(attrOf(e, 'svg:y1')), x2 = points(attrOf(e, 'svg:x2')), y2 = points(attrOf(e, 'svg:y2'));
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), rot: 0, flipH: x2 < x1, flipV: y2 < y1 };
  }
  if (e.tag === 'draw:g') {
    if (groups?.has(e)) return groups.get(e);
    const boxes = elements(e).filter((k) => SHAPE_TAGS.has(k.tag)).map((k) => placeOf(k, groups)).filter((b): b is Place => !!b);
    if (!boxes.length) { groups?.set(e, undefined); return undefined; }
    // One at a time: a call cannot take as many arguments as a group can hold shapes.
    const [x, y, right, low] = boxes.reduce(([l, t, r, b], s) => [Math.min(l, s.x), Math.min(t, s.y), Math.max(r, s.x + s.w), Math.max(b, s.y + s.h)], [Infinity, Infinity, -Infinity, -Infinity]);
    const around = { x, y, w: right - x, h: low - y, rot: 0 };
    groups?.set(e, around);
    return around;
  }
  if (attrOf(e, 'svg:width') === undefined) return undefined;
  const w = Math.max(0, points(attrOf(e, 'svg:width'))), h = Math.max(0, points(attrOf(e, 'svg:height')));
  let x = points(attrOf(e, 'svg:x')), y = points(attrOf(e, 'svg:y'));
  const transform = attrOf(e, 'draw:transform');
  if (!transform) return { x, y, w, h, rot: 0 };
  // Follow the middle of the box through the steps, in the order they are written.
  let cx = w / 2, cy = h / 2, angle = 0, moved = false;
  for (const [, op, args] of transform.slice(0, 500).matchAll(/(rotate|translate)\s*\(([^)]*)\)/g)) {
    const a = args.trim().split(/[\s,]+/);
    if (op === 'rotate') {
      const r = clamp(Number(a[0]), -1000, 1000);
      [cx, cy] = [cx * Math.cos(r) + cy * Math.sin(r), -cx * Math.sin(r) + cy * Math.cos(r)];
      angle += r;
    } else { cx += points(a[0]); cy += points(a[1] ?? '0'); moved = true; }
  }
  if (!moved) { cx += x; cy += y; }
  return { x: length(cx - w / 2), y: length(cy - h / 2), w, h, rot: (((-angle * 180) / Math.PI) % 360 + 360) % 360 };
}

/* Fills */

function fillOf(props: Record<string, string>, pkg: Package): Fill | undefined {
  const kind = props['draw:fill'];
  const named = (tag: string, name: string | undefined) =>
    pkg.memo(`fills:${tag}`, [STYLES], () => byName(children(child(pkg.xml(STYLES)?.root, 'office:styles'), tag), 'draw:name')).get(name);
  if (kind === 'solid') { const c = hex(props['draw:fill-color'] ?? '#99ccff'); return c ? { color: c } : undefined; }
  if (kind === 'bitmap') { const href = attrOf(named('draw:fill-image', props['draw:fill-image-name']), 'xlink:href'); return href && pkg.has(href) ? { picture: href } : undefined; }
  if (kind === 'gradient') {
    const g = named('draw:gradient', props['draw:fill-gradient-name']);
    return g ? { stops: [{ at: 0, color: hex(attrOf(g, 'draw:start-color')) ?? '#000000' }, { at: 1, color: hex(attrOf(g, 'draw:end-color')) ?? '#ffffff' }], angle: 90 - parseFloat((attrOf(g, 'draw:angle') ?? '0').slice(0, 20)) / 10 || 90 } : undefined;
  }
  return undefined;
}

/* Shapes */

/** A name for a shape that has none, the same each time the page is read. */
export function pageKey(page: El): string {
  let h = 5381;
  for (const c of attrOf(page, 'draw:name') ?? '') h = (h * 33 + c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
export const ownId = (e: El): string | undefined => attrOf(e, 'draw:id') ?? attrOf(e, 'xml:id');
/** Every shape of a page with its name, groups and what is inside them included. */
export function shapesOf(page: El): { node: El; parent: El; top: boolean; id: string }[] {
  const out: { node: El; parent: El; top: boolean; id: string }[] = [];
  const key = pageKey(page);
  const walk = (parent: El, top: boolean) => {
    for (const node of elements(parent)) {
      if (!SHAPE_TAGS.has(node.tag) || out.length >= LIMITS.items) continue;
      out.push({ node, parent, top, id: ownId(node) ?? `ms-${key}-${out.length}` });
      if (node.tag === 'draw:g') walk(node, false);
    }
  };
  walk(page, true);
  return out;
}

const CUSTOM: Record<string, string> = { rectangle: 'rect', 'round-rectangle': 'roundRect', ellipse: 'ellipse', 'isosceles-triangle': 'triangle', diamond: 'diamond', 'right-arrow': 'rightArrow', 'left-arrow': 'leftArrow', hexagon: 'hexagon', octagon: 'octagon', pentagon: 'pentagon', star5: 'star5', circle: 'ellipse', 'right-triangle': 'rtTriangle', parallelogram: 'parallelogram', chevron: 'chevron', 'pentagon-right': 'homePlate', 'up-arrow': 'upArrow', 'down-arrow': 'downArrow' };
/** LibreOffice names a shape that came from PowerPoint after the name it had there. */
const presetOf = (type: string) => (Object.hasOwn(CUSTOM, type) ? CUSTOM[type] : /^ooxml-([a-zA-Z0-9]{1,40})$/.exec(type)?.[1] ?? 'rect');

const charted = (e: El) => !!find(e, (k) => k.tag === 'office:chart');

interface Where { pkg: Package; styles: Styles; ids: Map<El, string>; master?: El; count: { left: number }; groups?: Map<El, Place | undefined> }

export function readShape(node: El, where: Where): Item | undefined {
  if (--where.count.left < 0 || !SHAPE_TAGS.has(node.tag)) return undefined;
  const { pkg, styles } = where;
  const cls = attrOf(node, 'presentation:class');
  let at = placeOf(node, (where.groups ??= new Map()));
  if (!at && cls && where.master) {
    const master = where.master;
    const all = pkg.memo('places', [STYLES], () => new Map<El, Map<string | undefined, El>>());
    let places = all.get(master);
    if (!places) all.set(master, (places = byName(elements(master), 'presentation:class')));
    const m = places.get(cls);
    if (m) {
      // A place of the master is measured once for all the shapes and slides that take it: a group
      // there can hold more shapes than a slide does.
      const measured = pkg.memo('master-places', [STYLES], () => new Map<El, Place | undefined>());
      if (!measured.has(m)) measured.set(m, placeOf(m, measured));
      at = measured.get(m);
    }
  }
  const item: Item = { id: where.ids.get(node) ?? '', name: attrOf(node, 'draw:name') ?? '', kind: 'shape', placeholder: cls, ...(at ?? { x: 0, y: 0, w: 0, h: 0, rot: 0 }), canRotate: !['draw:g', 'draw:line', 'draw:connector', 'draw:measure'].includes(node.tag) };
  const told = child(node, 'svg:desc') ?? child(node, 'svg:title');
  const descr = told && textOf(told).trim();
  if (descr) item.descr = descr.slice(0, 2000);
  if (node.tag === 'draw:g') {
    item.kind = 'group';
    item.children = elements(node).flatMap((k) => readShape(k, where) ?? []);
    return item;
  }
  const pres = attrOf(node, 'presentation:style-name');
  const family = pres ? 'presentation' : 'graphic';
  const graphic = styles.props(family, pres ?? attrOf(node, 'draw:style-name'), 'graphic');
  item.fill = fillOf(graphic, pkg);
  if (graphic['draw:stroke'] && graphic['draw:stroke'] !== 'none') {
    const arrow = (n: string) => !!graphic[n];
    item.line = { color: hex(graphic['svg:stroke-color']) ?? '#000000', width: clamp(points(graphic['svg:stroke-width'], 0.75), 0.5, 200), dash: graphic['draw:stroke'] === 'dash', head: arrow('draw:marker-start'), tail: arrow('draw:marker-end') };
  }
  const holder = textHolder(node);
  const inside = () => {
    item.text = readText(node, holder, styles);
    const pad = (n: string) => points(graphic[`fo:padding-${n}`] ?? graphic['fo:padding'], 7);
    item.inset = [pad('left'), pad('top'), pad('right'), pad('bottom')];
    item.anchor = graphic['draw:textarea-vertical-align'] === 'middle' ? 'middle' : graphic['draw:textarea-vertical-align'] === 'bottom' ? 'bottom' : 'top';
    item.wrap = true;
  };
  if (node.tag === 'draw:frame') {
    const href = (e: El | undefined) => { const h = attrOf(e, 'xlink:href')?.replace(/^\.\//, ''); return h && pkg.has(h) ? h : undefined; };
    const table = child(node, 'table:table'), image = child(node, 'draw:image');
    const object = child(node, 'draw:object') ?? child(node, 'draw:object-ole');
    if (table) return readTable(item, table, node, where);
    if (object) {
      const folder = attrOf(object, 'xlink:href')?.replace(/^\.\//, '');
      // One object may be shown by many frames; it is looked through once. One that cannot be read
      // is shown as an object and does not stop the slide.
      const part = `${folder}/content.xml`;
      const chart = folder && pkg.has(part) ? pkg.measure(part, charted) : charted(node);
      return { ...item, kind: 'unknown', label: chart ? 'chart' : 'object', picture: href(image) };
    }
    if (child(node, 'draw:plugin')) return { ...item, kind: 'unknown', label: 'media', picture: href(image) };
    if (holder) { item.kind = 'text'; inside(); return item; }
    if (image) return href(image) ? { ...item, kind: 'picture', picture: href(image) } : { ...item, kind: 'unknown', label: 'picture' };
    return { ...item, kind: 'unknown', label: 'object' };
  }
  if (node.tag === 'draw:line' || node.tag === 'draw:connector' || node.tag === 'draw:measure') {
    item.kind = 'line';
    item.line ??= { color: '#000000', width: 0.75 };
    return item;
  }
  if (node.tag === 'draw:rect') item.shape = attrOf(node, 'draw:corner-radius') ? 'roundRect' : 'rect';
  else if (node.tag === 'draw:ellipse' || node.tag === 'draw:circle') item.shape = 'ellipse';
  else if (node.tag === 'draw:custom-shape') {
    const geometry = child(node, 'draw:enhanced-geometry');
    item.shape = presetOf(attrOf(geometry, 'draw:type') ?? '');
    item.flipH = attrOf(geometry, 'draw:mirror-horizontal') === 'true';
    item.flipV = attrOf(geometry, 'draw:mirror-vertical') === 'true';
  }
  else item.shape = 'rect';
  inside();
  return item;
}

function readTable(item: Item, table: El, frame: El, where: Where): Item {
  const { styles } = where;
  item.kind = 'table';
  item.canRotate = false;
  const size = (e: El, family: string, kind: string, prop: string) => points(styles.props(family, attrOf(e, 'table:style-name'), kind)[prop]);
  const columns: El[] = [];
  for (const c of all(table, 'table:table-column')) for (let i = clamp(number(attrOf(c, 'table:number-columns-repeated'), 1), 1, 200, 1); i > 0 && columns.length < 200; i--) columns.push(c);
  const rows = rowsOf(table).slice(0, 2000);
  item.cols = columns.map((c) => size(c, 'table-column', 'table-column', 'style:column-width') || item.w / Math.max(1, columns.length));
  item.rows = rows.map((r) => size(r, 'table-row', 'table-row', 'style:row-height') || item.h / Math.max(1, rows.length));
  item.cells = rows.map((r) => cellsOf(r).slice(0, 200).map((c): Cell => {
    if (--where.count.left < 0) return { text: [], colSpan: 1, rowSpan: 1, hidden: true };
    const props = styles.props('table-cell', attrOf(c, 'table:style-name'), 'graphic');
    return {
      text: readText(frame, c, styles), fill: fillOf(props, where.pkg),
      colSpan: clamp(number(attrOf(c, 'table:number-columns-spanned'), 1), 1, 200, 1), rowSpan: clamp(number(attrOf(c, 'table:number-rows-spanned'), 1), 1, 2000, 1),
      hidden: c.tag === 'table:covered-table-cell',
    };
  }));
  return item;
}

export function pageSize(pkg: Package): { width: number; height: number } {
  const styles = pkg.xml(STYLES)?.root;
  const first = pagesOf(pkg)[0];
  const master = (first && masterOf(pkg, first)) ?? mastersOf(pkg)[0];
  const layout = children(child(styles, 'office:automatic-styles'), 'style:page-layout').find((l) => attrOf(l, 'style:name') === attrOf(master, 'style:page-layout-name'));
  const props = child(layout, 'style:page-layout-properties');
  return { width: clamp(points(attrOf(props, 'fo:page-width'), 793.7), 72, 10000), height: clamp(points(attrOf(props, 'fo:page-height'), 595.3), 72, 10000) };
}

export const notesFrame = (page: El): El | undefined => elements(child(page, 'presentation:notes')).find((e) => e.tag === 'draw:frame' && attrOf(e, 'presentation:class') === 'notes');

export function readSlide(pkg: Package, page: El): Slide {
  const styles = stylesOf(pkg, CONTENT), masterStyles = stylesOf(pkg, STYLES);
  const master = masterOf(pkg, page);
  const count = { left: LIMITS.items };
  const shapes = shapesOf(page);
  const ids = new Map(shapes.map((s) => [s.node, s.id]));
  const z = (e: El) => number(attrOf(e, 'draw:z-index'));
  const items = elements(page).filter((e) => SHAPE_TAGS.has(e.tag)).sort((a, b) => z(a) - z(b)).flatMap((e) => readShape(e, { pkg, styles, ids, master, count }) ?? []);
  // What the master draws is the same behind every one of its slides.
  const drawn = pkg.memo('behind', [STYLES], () => new Map<El | undefined, Item[]>());
  let behind = drawn.get(master);
  if (!behind) {
    const own = { left: LIMITS.items };
    drawn.set(master, (behind = elements(master).filter((e) => SHAPE_TAGS.has(e.tag) && !attrOf(e, 'presentation:class')).flatMap((e) => readShape(e, { pkg, styles: masterStyles, ids: new Map(), count: own }) ?? [])));
  }
  const own = styles.props('drawing-page', attrOf(page, 'draw:style-name'), 'drawing-page');
  const fill = own['draw:fill'] ? fillOf(own, pkg) : fillOf(masterStyles.props('drawing-page', attrOf(master, 'draw:style-name'), 'drawing-page'), pkg);
  const extras: Slide['extras'] = [];
  if (own['presentation:transition-style'] && own['presentation:transition-style'] !== 'none' || find(page, (e) => e.name === 'anim:transitionFilter' && !!attrOf(e, 'smil:type'))) extras.push('transition');
  if (find(page, (e) => e.name === 'anim:par' && elements(e).length > 0 || e.tag === 'presentation:animations')) extras.push('animations');
  const notes = linesOf(child(notesFrame(page), 'draw:text-box')).map((l) => piecesOf(l.p).map((x) => x.text).join('')).join('\n');
  const title = items.find((i) => i.placeholder === 'title');
  return {
    id: attrOf(page, 'draw:name') ?? '', items, behind, notes, extras,
    name: title?.text?.map((p) => p.runs.map((r) => r.text).join('')).join(' ').trim() || (attrOf(page, 'draw:name') ?? ''),
    background: fill ?? { color: '#ffffff' },
    hidden: own['presentation:visibility'] === 'hidden',
    layout: attrOf(page, 'draw:master-page-name'),
  };
}
