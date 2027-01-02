// What a deck looks like to the rest of the app, whichever format it came from.
// Every length is in points (1/72 inch), every angle in degrees, clockwise.
import { tp } from '../../i18n';

/** An error in the language the reader chose. */
export const fail = (en: string, yue: string): Error => new Error(tp(en, yue));

export interface Run { text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; size?: number; color?: string; font?: string }
export type Align = 'left' | 'center' | 'right' | 'justify';
export interface Para { runs: Run[]; align?: Align; level: number; bullet?: string; indent?: number; margin?: number; spacing?: number; before?: number; after?: number }
export type Fill = { color: string } | { stops: { at: number; color: string }[]; angle: number } | { picture: string };
export interface Line { color: string; width: number; dash?: boolean; head?: boolean; tail?: boolean }
export interface Cell { text: Para[]; fill?: Fill; colSpan: number; rowSpan: number; hidden?: boolean }
export interface Box { x: number; y: number; w: number; h: number }

export interface Item extends Box {
  id: string;
  kind: 'text' | 'shape' | 'picture' | 'table' | 'line' | 'group' | 'unknown';
  name: string;
  /** What it shows, in words, for a person who cannot see it. */
  descr?: string;
  rot: number;
  flipH?: boolean;
  flipV?: boolean;
  /** The place this box fills in its layout: title, body and so on. */
  placeholder?: string;
  /** What an unknown part is, for the box that stands in for it. */
  label?: 'chart' | 'diagram' | 'media' | 'object' | 'picture';
  text?: Para[];
  inset?: [number, number, number, number];
  anchor?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  fill?: Fill;
  line?: Line;
  shape?: string;
  /** A free shape: SVG path data in its own coordinates. */
  path?: { d: string; w: number; h: number };
  picture?: string;
  /** Parts of a picture cut away, as fractions: left, top, right, bottom. */
  crop?: [number, number, number, number];
  cols?: number[];
  rows?: number[];
  cells?: Cell[][];
  children?: Item[];
  canRotate?: boolean;
}

/** Everything on a slide, what is inside groups too, in the order it is drawn; `whole` is the thing it is chosen and moved with. */
export function* everything(items: Item[], whole?: Item): Generator<{ item: Item; whole: Item }> {
  for (const item of items) { yield { item, whole: whole ?? item }; if (item.children) yield* everything(item.children, whole ?? item); }
}

export interface Slide {
  id: string;
  name: string;
  items: Item[];
  /** Drawn behind, from the layout and the master. Not edited here. */
  behind: Item[];
  background: Fill;
  notes: string;
  hidden: boolean;
  /** Things that are kept in the file and not played here. */
  extras: ('transition' | 'animations')[];
  layout?: string;
}

export interface TextFormat { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; size?: number; color?: string; font?: string }
type At = { slide: number; id: string };
/** Where a text was changed: from this letter of the old text so many were taken out, and so many now stand there. */
export interface Edit { at: number; gone: number; put: number }
export type ListKind = 'bullets' | 'numbers' | 'none';
export type TableChange = 'rowBelow' | 'columnRight' | 'removeRow' | 'removeColumn';
/** One thing taken from a slide, to be put down again in the same deck. Only the format that made it reads it. */
export interface Clip { owner: unknown; node: unknown; at: Box; pictures: { id: string; part: string; bytes: Uint8Array; type?: string }[] }
export type Command =
  | (At & { type: 'text'; text: string; cell?: [number, number]; edit?: Edit })
  | (At & { type: 'format'; format: TextFormat; range?: [number, number]; cell?: [number, number] })
  | (At & { type: 'paragraph'; align?: Align; level?: number; range?: [number, number]; cell?: [number, number] })
  | (At & { type: 'move'; x: number; y: number })
  | (At & { type: 'resize'; w: number; h: number })
  | (At & { type: 'rotate'; angle: number })
  /** Place, size and turn in one go, as a handle being pulled changes them together. Only lines are mirrored. */
  | (At & { type: 'place'; x: number; y: number; w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean })
  | (At & { type: 'list'; list: ListKind; range?: [number, number]; cell?: [number, number] })
  /** A colour for the inside or the edge; `null` takes it away. */
  | (At & { type: 'look'; fill?: string | null; line?: { color: string; width: number } | null })
  | (At & { type: 'crop'; edges: [number, number, number, number] })
  | { type: 'layout'; slide: number; layout: string }
  | (At & { type: 'describe'; text: string })
  | (At & { type: 'table'; cell: [number, number]; change: TableChange })
  | (At & { type: 'ungroup' })
  | { type: 'group'; slide: number; ids: string[] }
  | (At & { type: 'order'; to: 'front' | 'back' | 'forward' | 'backward' })
  | (At & { type: 'delete' })
  | { type: 'addText'; slide: number; box: Box; text: string }
  | { type: 'addShape'; slide: number; box: Box; shape: ShapeName; fill?: string }
  | { type: 'addPicture'; slide: number; box: Box; bytes: Uint8Array; name?: string }
  | { type: 'addTable'; slide: number; box: Box; rows: number; cols: number }
  | { type: 'paste'; slide: number; clip: Clip; dx: number; dy: number }
  | { type: 'hide'; slide: number; hidden: boolean }
  /** What is on the slides, the layouts and the masters keeps its share of the page; pictures keep their shape. */
  | { type: 'slideSize'; width: number; height: number }
  | { type: 'addSlide'; at: number; layout?: string }
  | { type: 'copySlide'; slide: number }
  | { type: 'moveSlide'; slide: number; to: number }
  | { type: 'deleteSlide'; slide: number }
  | { type: 'notes'; slide: number; text: string; edit?: Edit }
  /** A colour, a picture, or neither to take the slide's own background away. */
  | { type: 'background'; slide: number; color?: string; picture?: Uint8Array };
export interface Result { id?: string; slide?: number }

export const SHAPES = ['rect', 'roundRect', 'ellipse', 'triangle', 'diamond', 'rightArrow', 'line'] as const;
export type ShapeName = typeof SHAPES[number];

/** One format's way of reading and changing a package. */
export interface Format {
  size(): { width: number; height: number };
  count(): number;
  slide(index: number): Slide;
  layouts(): { id: string; name: string }[];
  apply(command: Command): Result;
  clip(slide: number, id: string): Clip;
  /** Refuses a deck with more text in a box, or in all, than can be made into objects. */
  checkText(): void;
}

/** The smallest and the largest a side of a slide may be: one inch and 56 inches, as in PowerPoint. */
export const SIDE: [number, number] = [72, 4032];
/** Where a box goes when the page changes by these shares. One lying on its side is stretched the other way. */
export function rescaled(b: Box & { rot: number }, sx: number, sy: number, keep: boolean): Box {
  const aside = Math.abs((((b.rot % 180) + 180) % 180) - 90) < 45, even = Math.min(sx, sy);
  const w = b.w * (keep ? even : aside ? sy : sx), h = b.h * (keep ? even : aside ? sx : sy);
  return { x: (b.x + b.w / 2) * sx - w / 2, y: (b.y + b.h / 2) * sy - h / 2, w, h };
}
/** The box around some others, each as it is turned. */
export function around(boxes: (Box & { rot: number })[]): Box {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const x of boxes) {
    const a = (x.rot * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const w = x.w * c + x.h * s, h = x.w * s + x.h * c, cx = x.x + x.w / 2, cy = x.y + x.h / 2;
    l = Math.min(l, cx - w / 2); r = Math.max(r, cx + w / 2); t = Math.min(t, cy - h / 2); b = Math.max(b, cy + h / 2);
  }
  return { x: l, y: t, w: r - l, h: b - t };
}
/** Said by both formats. */
export const said = {
  joined: () => fail('Rows and columns cannot be changed here in a table with joined cells.', '表格入面有合併咗嘅格，喺呢度改唔到行同欄。'),
  lastOne: () => fail('This is the last one. Remove the whole table instead.', '淨返呢個喇。想唔要就成個表格移除。'),
  places: () => fail('The places of the layout, such as the title, cannot be kept together with other things.', '版面配置嘅位置，例如標題，唔可以同其他嘢綁埋。'),
  whole: () => fail('This kind of thing is copied only together with its whole slide.', '呢類嘢要連埋成張投影片先複製到。'),
  elsewhere: () => fail('This was copied from another presentation. That is not possible here yet.', '呢樣嘢係喺另一份簡報複製嘅，暫時未做到。'),
  groupMoves: () => fail('This group has an animation, which would be lost if the group were taken apart.', '呢組嘢有動畫，拆開就會冇咗。'),
  size: () => fail('A slide can be from 1 to 56 inches on each side.', '投影片每邊可以由 1 吋到 56 吋。'),
};
export const sized = (n: number): number => { if (!Number.isFinite(n) || n < SIDE[0] || n > SIDE[1]) throw said.size(); return n; };

export const clamp = (n: number, low: number, high: number, or = 0): number => (Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : or);
/** A length no slide needs to be longer than. */
export const length = (n: number) => clamp(n, -100_000, 100_000);
/** A number as a file writes it. Nothing longer is one, and a long text is not read over for each line. */
export const number = (v: string | undefined, or = 0): number => {
  if (v === undefined || v.length > 64) return or;
  const n = Number(v);
  return Number.isFinite(n) ? n : or;
};
/** The name of a font as far as any name goes, as every run of text carries its own copy. */
export const fontName = (v: string): string => v.slice(0, 100);
export const hex = (c: string | undefined): string | undefined => {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(c ?? '');
  return m ? `#${m[1].toLowerCase()}` : undefined;
};

/** The text of some paragraphs: a new line between paragraphs, a vertical tab for a break inside one. */
export const plainText = (paras: Para[] | undefined): string => (paras ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');

/* Editing text keeps the look of what was not touched. */

/**
 * One character and where it came from; `from` is whatever the format needs to write its look again.
 * A unit with no character is something else the paragraph holds, such as an equation or a bookmark:
 * it takes no place in the text and is written back where it was.
 */
export interface Unit<T> { ch: string; from: T }
export interface ParaUnits<P, T> {
  para: P;
  units: Unit<T>[];
  /** For a new line: the old one it carries on, which only one new line does. */
  heir?: number;
  /** For a new line: whether anything in it was kept. */
  kept?: boolean;
}

/** The longest work worth doing to find what two texts, or two lists of lines, have in common. */
const MOST = 4_000_000;

/**
 * Keep characters of old[a0, a1) for next[b0, b1): as many as can be kept in order, and of those the
 * choice with the fewest changed places, which begin and end where lines do when they can.
 */
function diff(old: string[], next: string[], a0: number, a1: number, b0: number, b1: number, out: number[]): void {
  if ((a1 - a0) * (b1 - b0) > MOST) {
    // Too much to weigh as a whole: what is the same at both ends stays, and the middle if it is small now.
    while (a0 < a1 && b0 < b1 && old[a0] === next[b0]) out[b0++] = a0++;
    while (a0 < a1 && b0 < b1 && old[a1 - 1] === next[b1 - 1]) out[--b1] = --a1;
  }
  const n = a1 - a0, m = b1 - b0;
  if (n <= 0 || m <= 0 || n * m > MOST) return;
  const starts = (s: string[], i: number) => i === 0 || s[i - 1] === '\n';
  const ends = (s: string[], i: number) => i === s.length || s[i] === '\n';
  /** What it costs for a change to begin or end between these two places. */
  const cut = (i: number, j: number) => (starts(old, a0 + i) && starts(next, b0 + j) || ends(old, a0 + i) && ends(next, b0 + j) ? 0 : 1);
  // One kept character outweighs every place a change could cost: at most 2,000 characters can be kept.
  const KEPT = 16_384, NONE = -0x40000000, w = m + 1;
  // The best that the rest can score, after a kept character and inside a change.
  const kept = new Int32Array((n + 1) * w), changing = new Int32Array((n + 1) * w);
  for (let i = n; i >= 0; i--) for (let j = m; j >= 0; j--) {
    const at = i * w + j;
    if (i === n && j === m) { changing[at] = -cut(i, j); continue; }
    const skip = Math.max(i < n ? changing[at + w] : NONE, j < m ? changing[at + 1] : NONE);
    const take = i < n && j < m && old[a0 + i] === next[b0 + j] ? KEPT + kept[at + w + 1] : NONE;
    kept[at] = Math.max(take, skip - 2 - cut(i, j));
    changing[at] = Math.max(take === NONE ? NONE : take - cut(i, j), skip);
  }
  for (let i = 0, j = 0, inside = false; i < n && j < m;) {
    const at = i * w + j;
    if (old[a0 + i] === next[b0 + j] && (inside ? changing[at] === KEPT + kept[at + w + 1] - cut(i, j) : kept[at] === KEPT + kept[at + w + 1])) {
      out[b0 + j++] = a0 + i++;
      inside = false;
    } else {
      inside = true;
      if (changing[at + w] >= changing[at + 1]) i++;
      else j++;
    }
  }
}

/** Whether one text became the other by this edit alone. */
export function fits(old: string, next: string, { at, gone, put }: Edit): boolean {
  return at >= 0 && gone >= 0 && put >= 0 && at + gone <= old.length && old.length - gone === next.length - put
    && old.slice(0, at) === next.slice(0, at) && old.slice(at + gone) === next.slice(at + put);
}
/**
 * The same edit without the letters at its ends that read as before, for a word that was put right or went on.
 * One letter that was there is kept in it when all begins anew, so that what is new has a look to take.
 */
export function narrowed(old: string, next: string, { at, gone, put }: Edit): Edit {
  let a = 0, b = 0;
  while (a < gone && a < put && old[at + a] === next[at + a]) a++;
  const most = Math.min(gone - a - (a ? 0 : 1), put - a);
  while (b < most && old[at + gone - 1 - b] === next[at + put - 1 - b]) b++;
  return { at: at + a, gone: gone - a - b, put: put - a - b };
}

/** What `align` finds by comparing, told by the edit itself: words and lines that read alike are then never taken for each other. */
function told(old: string[], next: string[], edit: Edit): { same: number[]; lines: Map<number, number> } | undefined {
  if (!fits(old.join(''), next.join(''), edit)) return undefined;
  /** Places are counted as the page counts them, where some letters are two long. */
  const index = (s: string[], at: number): number => { let i = 0, n = 0; while (n < at) n += s[i++].length; return n === at ? i : -1; };
  const from = index(old, edit.at), to = index(old, edit.at + edit.gone), till = index(next, edit.at + edit.put);
  if (from < 0 || to < 0 || till < 0 || index(next, edit.at) !== from || old.length - to !== next.length - till) return undefined;
  const same = next.map((_, i) => (i < from ? i : i < till ? -1 : i - till + to));
  const a = rows(old), z = rows(next), lines = new Map<number, number>();
  let head = 0;
  for (; head < a.length && head < z.length && a[head].to <= from && a[head].to === z[head].to; head++) lines.set(head, head);
  for (let i = a.length - 1, j = z.length - 1; i >= head && j >= head && a[i].from >= to && a[i].from - to === z[j].from - till; i--, j--) lines.set(j, i);
  return { same, lines };
}

interface Row { from: number; to: number; text: string }
const rows = (chars: string[]): Row[] => {
  const out: Row[] = [];
  for (let i = 0, from = 0; i <= chars.length; i++) {
    if (i < chars.length && chars[i] !== '\n') continue;
    out.push({ from, to: i, text: chars.slice(from, i).join('') });
    from = i + 1;
  }
  return out;
};

/** The lines that stayed as they were, each new one with the old one it is, longer lines first. */
function sameRows(a: Row[], z: Row[]): [number, number][] {
  let head = 0;
  while (head < a.length && head < z.length && a[head].text === z[head].text) head++;
  let tail = 0;
  while (tail < a.length - head && tail < z.length - head && a[a.length - 1 - tail].text === z[z.length - 1 - tail].text) tail++;
  const out: [number, number][] = [];
  for (let i = 0; i < head; i++) out.push([i, i]);
  const n = a.length - head - tail, m = z.length - head - tail, w = m + 1;
  if (n && m && n * m <= MOST) {
    const best = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      const rest = Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
      const x = a[head + i].text;
      best[i * w + j] = x === z[head + j].text ? Math.max(rest, best[(i + 1) * w + j + 1] + x.length + 1) : rest;
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      const x = a[head + i].text;
      if (x === z[head + j].text && best[i * w + j] === best[(i + 1) * w + j + 1] + x.length + 1) out.push([head + i++, head + j++]);
      else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++;
      else j++;
    }
  }
  for (let i = tail; i > 0; i--) out.push([a.length - i, z.length - i]);
  return out;
}

/**
 * For each new character, the old one it is, or -1 for one that was typed. Whole lines that stayed
 * are found first, so that a line taken out never lends its first letters to the one after it; the
 * characters are compared only between them. `lines` gives the old line of each line that stayed.
 */
function align(old: string[], next: string[]): { same: number[]; lines: Map<number, number> } {
  const first = compare(old, next);
  const gone = takenOut(old, next, first.same);
  if (!gone.length) return first;
  // Compare again without the lines that were taken out, so none of their letters is kept.
  const left = [...old];
  for (const row of gone) left.fill('', row.from, row.to);
  return compare(left, next, rows(old));
}

/** Old lines of which only a scattering was kept, less than half, and no new line mostly came from. */
function takenOut(old: string[], next: string[], same: number[]): Row[] {
  const a = rows(old), z = rows(next);
  const line = new Int32Array(old.length), kept = new Int32Array(a.length);
  a.forEach((row, i) => line.fill(i, row.from, row.to));
  const sources = new Set<number>();
  for (const row of z) {
    const from = new Map<number, number>();
    for (let k = row.from; k < row.to; k++) if (same[k] >= 0) { const i = line[same[k]]; from.set(i, (from.get(i) ?? 0) + 1); kept[i]++; }
    let best = -1, most = 0;
    for (const [i, n] of from) if (n >= most) { best = i; most = n; }
    sources.add(best);
  }
  return a.filter((row, i) => kept[i] > 0 && !sources.has(i) && kept[i] * 2 < row.to - row.from);
}

function compare(old: string[], next: string[], a = rows(old)): { same: number[]; lines: Map<number, number> } {
  const same: number[] = Array<number>(next.length).fill(-1);
  const lines = new Map<number, number>();
  const z = rows(next);
  let at = 0, to = 0;
  for (const [i, j] of sameRows(a, z)) {
    diff(old, next, at, a[i].from, to, z[j].from, same);
    for (let k = a[i].from, n = z[j].from; k < a[i].to; k++, n++) same[n] = k;
    lines.set(j, i);
    at = a[i].to;
    to = z[j].to;
  }
  diff(old, next, at, old.length, to, next.length, same);
  return { same, lines };
}

/**
 * The paragraphs after the text became `next`: what stayed keeps its own look, and what is new
 * takes the look of what it replaced, or else of the place where it was typed. A whole line added
 * follows the one above it, as Enter does; at the top it follows the one below. Where the text was
 * changed is only guessed from the two texts when `edit` does not say it.
 */
export function retext<P, T>(old: ParaUnits<P, T>[], next: string, empty: T, edit?: Edit): ParaUnits<P, T>[] {
  type U = { ch: string; from: T; para: number; was?: Unit<T> };
  const flat: U[] = old.flatMap((p, i) => [...(i ? [{ ch: '\n', from: empty, para: i - 1 }] : []), ...p.units.filter((u) => u.ch).map((u) => ({ ch: u.ch, from: u.from, para: i, was: u }))]);
  const chars = [...next.replace(/\r\n?/g, '\n')];
  const was = flat.map((u) => u.ch);
  const { same, lines } = (edit && told(was, chars, edit)) ?? align(was, chars);
  const made: U[] = [];
  let used = 0, para = 0, look: T | undefined;
  chars.forEach((ch, i) => {
    const k = same[i];
    if (k >= 0) {
      made.push(flat[k]);
      used = k + 1;
      para = ch === '\n' ? flat[k].para + 1 : flat[k].para;
      look = undefined;
      return;
    }
    if (look === undefined) {
      // Old characters between the last kept one and the next were replaced by what is typed here.
      let j = i, ownLine = true;
      for (; j < chars.length && same[j] < 0; j++) if (chars[j] === '\n') ownLine = false;
      const until = j < chars.length ? same[j] : flat.length;
      const before = made[made.length - 1], after = flat[used];
      const left = before && before.ch !== '\n' ? before : undefined;
      const right = ownLine && j < chars.length && chars[j] !== '\n' ? flat[until] : undefined;
      // Typed into a line that stayed, only what that line lost was replaced, not a line taken out beside it.
      const replaced = flat.slice(used, until).find((u) => u.ch !== '\n' && (!left && !right || u.para === left?.para || u.para === right?.para));
      if (!replaced && before?.ch === '\n' && chars[j - 1] === '\n' && flat[used - 2]) {
        // Whole lines typed between two: as the one above, which an empty line has nothing to give.
        const above = flat[used - 2];
        look = above.ch === '\n' ? empty : above.from;
      } else look = replaced?.from ?? left?.from ?? right?.from ?? (after && after.ch !== '\n' ? after.from : before && flat[used - 2]?.from) ?? empty;
    }
    made.push({ ch, from: look, para });
  });
  /** Where each old character went. */
  const kept = new Map<Unit<T>, Unit<T>>();
  // The new lines: what each holds, how many of its characters came from which old paragraph, and
  // where it was typed.
  const typed: { units: Unit<T>[]; from: Map<number, number>; place: number }[] = [];
  let line: Unit<T>[] = [];
  let from = new Map<number, number>();
  let place = old.length ? made[0]?.para ?? 0 : 0;
  for (let i = 0; i < made.length; i++) {
    if (made[i].ch !== '\n') {
      const { ch, from: look, para: source, was } = made[i];
      const unit = { ch, from: look };
      line.push(unit);
      if (was) { kept.set(was, unit); from.set(source, (from.get(source) ?? 0) + 1); }
      continue;
    }
    typed.push({ units: line, from, place });
    line = [];
    from = new Map();
    const after = made[i + 1];
    place = after && after.ch !== '\n' ? after.para : made[i].para + 1;
  }
  typed.push({ units: line, from, place });
  // A paragraph takes its own look from the old one it stayed as, else from the first one that any of
  // its kept characters came from, so that of two lines joined the upper one goes on.
  const natural = typed.map((l, n): number | undefined => lines.get(n) ?? [...l.from.keys()][0]);
  const claimed = new Set(natural);
  const out: ParaUnits<P, T>[] = [];
  const owners: number[] = [];
  typed.forEach((l, n) => {
    const above = owners[owners.length - 1];
    let own = natural[n];
    if (own === undefined) {
      // Typed over a paragraph that nothing else carries on, it is that one still. A line added
      // beside the others follows the one above it.
      const at = Math.min(l.place, Math.max(0, old.length - 1));
      own = above !== undefined && (claimed.has(at) || at < above) ? above : at;
      claimed.add(own);
    }
    // Never before the paragraph above it, so lines keep their order.
    own = Math.max(above ?? 0, Math.min(own, Math.max(0, old.length - 1)));
    owners.push(own);
    out.push({ para: old[own]?.para as P, units: l.units, kept: l.from.size > 0 });
  });
  // Of the lines that took one paragraph, the one that is it: the one that stayed as it was, else
  // the one that holds most of its words.
  const heirs = new Map<number, { n: number; score: number }>();
  owners.forEach((own, n) => {
    const score = lines.get(n) === own ? Infinity : typed[n].from.get(own) ?? 0;
    const best = heirs.get(own);
    if (old[own] && (!best || score > best.score)) heirs.set(own, { n, score });
  });
  for (const [own, { n }] of heirs) out[n].heir = own;
  putBack(old, out, owners, kept);
  return out;
}

/** A unit in a line that takes new neighbours without moving the others. */
interface Link<T> { unit?: Unit<T>; prev?: Link<T>; next?: Link<T> }

/** What is not text stays at the end if it was there, else after the character before it or before the one after it. */
function putBack<P, T>(old: ParaUnits<P, T>[], out: ParaUnits<P, T>[], owners: number[], kept: Map<Unit<T>, Unit<T>>): void {
  if (old.every((p) => p.units.every((u) => u.ch))) return;
  // The lines as chains, each between two empty ends, so nothing is searched for or shifted along.
  const links = new Map<Unit<T>, Link<T>>();
  const add = (unit: Unit<T> | undefined, after: Link<T>): Link<T> => {
    const link: Link<T> = { unit, prev: after, next: after.next };
    if (after.next) after.next.prev = link;
    after.next = link;
    if (unit) links.set(unit, link);
    return link;
  };
  const chains = out.map((p) => {
    const head: Link<T> = {};
    let at = head;
    for (const u of p.units) at = add(u, at);
    return { head, tail: add(undefined, at) };
  });
  const homes = new Map<number, number>();
  owners.forEach((owner, n) => { if (!homes.has(owner)) homes.set(owner, n); });
  old.forEach((p, i) => {
    // For each place: whether a word still follows it, and the first that was kept.
    const words: boolean[] = [], nexts: (Link<T> | undefined)[] = [];
    for (let at = p.units.length - 1, word = false, next: Link<T> | undefined; at >= 0; at--) {
      words[at] = word;
      nexts[at] = next;
      const u = p.units[at];
      if (u.ch) word = true;
      const stayed = kept.get(u);
      if (stayed) next = links.get(stayed);
    }
    const home = homes.get(i);
    let last: Link<T> | undefined, front = home === undefined ? undefined : chains[home].head, before = false;
    p.units.forEach((u, at) => {
      if (u.ch) { const stayed = kept.get(u); if (stayed) last = links.get(stayed); before = true; return; }
      const held = { ch: '', from: u.from };
      // What ended the paragraph still ends it, after anything typed there.
      if (last && !words[at]) { let end = last; while (end.next?.unit) end = end.next; last = add(held, end); return; }
      if (last) { last = add(held, last); return; }
      const next = nexts[at];
      if (next) { add(held, next.prev!); return; }
      // All its words were replaced: it stays with the paragraph, unless that was taken out whole.
      if (home === undefined) return;
      if (before) add(held, chains[home].tail.prev!); else front = add(held, front!);
    });
  });
  out.forEach((p, n) => {
    p.units.length = 0;
    for (let at = chains[n].head.next; at?.unit; at = at.next) p.units.push(at.unit);
  });
}

/** True when a paragraph still is what was read from it, so it can be written back as it was. */
export const unchanged = <T>(now: Unit<T>[], read: Unit<T>[], same: (a: T, b: T) => boolean = (a, b) => a === b): boolean =>
  now.length === read.length && now.every((u, i) => u.ch === read[i].ch && same(u.from, read[i].from));

/** Neighbours with the same origin, joined again. */
export function group<T>(units: Unit<T>[], same: (a: T, b: T) => boolean = (a, b) => a === b): { text: string; from: T }[] {
  const out: { text: string; from: T }[] = [];
  for (const u of units) {
    const last = out[out.length - 1];
    if (last && same(last.from, u.from)) last.text += u.ch;
    else out.push({ text: u.ch, from: u.from });
  }
  return out;
}

/**
 * Give a new look to the characters in a range of the whole text. What `whole` names, such as a
 * field, changes all together or not at all.
 */
export function restyle<P, T>(paras: ParaUnits<P, T>[], range: [number, number] | undefined, change: (from: T) => T, whole: (from: T) => boolean = () => false): void {
  const [a, b] = range ?? [0, Infinity];
  const made = new Map<T, T>();
  const chosen: Unit<T>[] = [];
  const entire = new Set<T>();
  let at = 0;
  for (const p of paras) {
    for (const u of p.units) {
      if (u.ch && at >= a && at < b) { chosen.push(u); if (whole(u.from)) entire.add(u.from); }
      at += u.ch.length;
    }
    at++;
  }
  if (entire.size) for (const p of paras) for (const u of p.units) if (u.ch && entire.has(u.from)) chosen.push(u);
  for (const u of new Set(chosen)) { if (!made.has(u.from)) made.set(u.from, change(u.from)); u.from = made.get(u.from)!; }
}

/** Which paragraphs a range of the whole text touches. */
export function touched<P, T>(paras: ParaUnits<P, T>[], range: [number, number] | undefined): number[] {
  const [a, b] = range ?? [0, Infinity];
  let at = 0;
  return paras.flatMap((p, i) => {
    const start = at;
    at += p.units.reduce((n, u) => n + u.ch.length, 0) + 1;
    return b >= start && a < at ? [i] : [];
  });
}
