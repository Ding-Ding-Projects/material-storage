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
export type Command =
  | (At & { type: 'text'; text: string; cell?: [number, number] })
  | (At & { type: 'format'; format: TextFormat; range?: [number, number]; cell?: [number, number] })
  | (At & { type: 'paragraph'; align?: Align; level?: number; range?: [number, number]; cell?: [number, number] })
  | (At & { type: 'move'; x: number; y: number })
  | (At & { type: 'resize'; w: number; h: number })
  | (At & { type: 'rotate'; angle: number })
  | (At & { type: 'order'; to: 'front' | 'back' | 'forward' | 'backward' })
  | (At & { type: 'delete' })
  | { type: 'addText'; slide: number; box: Box; text: string }
  | { type: 'addShape'; slide: number; box: Box; shape: ShapeName; fill?: string }
  | { type: 'addPicture'; slide: number; box: Box; bytes: Uint8Array; name?: string }
  | { type: 'addSlide'; at: number; layout?: string }
  | { type: 'copySlide'; slide: number }
  | { type: 'moveSlide'; slide: number; to: number }
  | { type: 'deleteSlide'; slide: number }
  | { type: 'notes'; slide: number; text: string }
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
  /** Refuses a deck with more text in a box, or in all, than can be made into objects. */
  checkText(): void;
}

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
export interface ParaUnits<P, T> { para: P; units: Unit<T>[] }

/** For each new character, the old one it is, or -1 for one that was typed. */
function align(old: string[], next: string[]): number[] {
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const out = next.map((_, i) => (i < head ? i : i >= next.length - tail ? old.length - (next.length - i) : -1));
  const n = old.length - head - tail, m = next.length - head - tail;
  // The longest run of characters kept in order, unless the change is too large to be worth it.
  if (!n || !m || n * m > 4_000_000) return out;
  const w = m + 1;
  const kept = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) kept[i * w + j] = old[head + i] === next[head + j] ? kept[(i + 1) * w + j + 1] + 1 : Math.max(kept[(i + 1) * w + j], kept[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (old[head + i] === next[head + j]) out[head + j++] = head + i++;
    else if (kept[(i + 1) * w + j] >= kept[i * w + j + 1]) i++;
    else j++;
  }
  return out;
}

/**
 * The paragraphs after the text became `next`: what stayed keeps its own look, and what is new
 * takes the look of what it replaced, or else of the place where it was typed.
 */
export function retext<P, T>(old: ParaUnits<P, T>[], next: string, empty: T): ParaUnits<P, T>[] {
  type U = { ch: string; from: T; para: number; was?: Unit<T> };
  const flat: U[] = old.flatMap((p, i) => [...(i ? [{ ch: '\n', from: empty, para: i - 1 }] : []), ...p.units.filter((u) => u.ch).map((u) => ({ ch: u.ch, from: u.from, para: i, was: u }))]);
  const chars = [...next.replace(/\r\n?/g, '\n')];
  const same = align(flat.map((u) => u.ch), chars);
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
      let j = i;
      while (j < chars.length && same[j] < 0) j++;
      const until = j < chars.length ? same[j] : flat.length;
      const replaced = flat.slice(used, until).find((u) => u.ch !== '\n');
      const before = made[made.length - 1], after = flat[used];
      look = replaced?.from ?? (before && before.ch !== '\n' ? before.from : after && after.ch !== '\n' ? after.from : before && flat[used - 2]?.from) ?? empty;
    }
    made.push({ ch, from: look, para });
  });
  const out: ParaUnits<P, T>[] = [];
  const owners: number[] = [];
  /** Where each old character went. */
  const kept = new Map<Unit<T>, Unit<T>>();
  let line: Unit<T>[] = [];
  // A paragraph takes its own look from the old one its first character was in.
  let own = old.length ? Math.min(made[0]?.para ?? 0, old.length - 1) : 0;
  const push = () => { owners.push(own); out.push({ para: old[own]?.para as P, units: line }); };
  for (let i = 0; i < made.length; i++) {
    if (made[i].ch !== '\n') {
      const { ch, from, was } = made[i];
      const unit = { ch, from };
      line.push(unit);
      if (was) kept.set(was, unit);
      continue;
    }
    push();
    line = [];
    const after = made[i + 1];
    own = Math.min(after && after.ch !== '\n' ? after.para : made[i].para + 1, Math.max(0, old.length - 1));
  }
  push();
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
