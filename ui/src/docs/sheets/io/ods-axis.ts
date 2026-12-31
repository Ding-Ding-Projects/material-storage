// Rows, columns and the cells of a row are each a line of repeated elements. These rewrite such a
// line after insertions, deletions and edits: an element that nothing touched keeps its own XML, and
// a repeated one is split only where an edit or a cut falls into it.
import { Sheet } from '../model';
import { XNode } from '../xml';

/** A run of the file's positions that now sits, unbroken, at another place. */
interface Segment { from: number; to: number; len: number }
/** Where a stretch of one element now is: [a, b), its first position being `orig` in the file. */
export interface Piece { a: number; b: number; orig: number }

export function segments(shifts: Sheet['shifts'], axis: 'r' | 'c', max: number): Segment[] {
  let segs: Segment[] = [{ from: 0, to: 0, len: max }];
  for (const s of shifts) {
    if (s.axis !== axis) continue;
    const next: Segment[] = [];
    for (const g of segs) {
      const end = g.to + g.len;
      if (end <= s.at) { next.push(g); continue; }
      if (g.to < s.at) next.push({ from: g.from, to: g.to, len: s.at - g.to });
      // What is at or past the cut moves; deleted positions are gone.
      const start = Math.max(g.to, s.n > 0 ? s.at : s.at - s.n);
      const len = Math.min(end - start, max - (start + s.n));
      if (len > 0) next.push({ from: g.from + (start - g.to), to: start + s.n, len });
    }
    segs = next;
  }
  return segs;
}

/** True when nothing was inserted or deleted on that axis. */
export const unmoved = (segs: Segment[], max: number) => segs.length === 1 && segs[0].from === 0 && segs[0].to === 0 && segs[0].len === max;

/** Where the file's positions [o, o + n) are now, in order. */
export function pieces(segs: Segment[], o: number, n: number): Piece[] {
  let low = 0, high = segs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (segs[mid].from + segs[mid].len <= o) low = mid + 1; else high = mid;
  }
  const out: Piece[] = [];
  for (let i = low; i < segs.length && segs[i].from < o + n; i++) {
    const g = segs[i];
    const first = Math.max(o, g.from), last = Math.min(o + n, g.from + g.len);
    if (last > first) out.push({ a: g.to + first - g.from, b: g.to + last - g.from, orig: first });
  }
  return out;
}

/** The first index of a sorted list that is not below `value`. */
export function lower(list: number[], value: number): number {
  let low = 0, high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid] < value) low = mid + 1; else high = mid;
  }
  return low;
}

export const repeatOf = (n: XNode, name: string | null) => (name ? Math.max(1, Number(n.attrs[name] ?? 1) || 1) : 1);

/** An element as the file had it, with only its repeat count changed. */
export function repeated(text: string, node: XNode, name: string, times: number): string {
  if (times === repeatOf(node, name)) return text.slice(node.start, node.end);
  const open = text.slice(node.start, node.inner).replace(new RegExp(`\\s${name}\\s*=\\s*("[^"<]*"|'[^'<]*')`), '');
  const cut = open.length - (open.endsWith('/>') ? 2 : 1);
  return `${open.slice(0, cut)}${times > 1 ? ` ${name}="${times}"` : ''}${open.slice(cut)}${text.slice(node.inner, node.end)}`;
}

export interface Line {
  text: string;
  segs: Segment[];
  /** Positions, as they are now, that are written anew. Sorted. */
  edits: number[];
  repeat: string;
  isItem: (n: XNode) => boolean;
  /** Elements that group items, such as header rows. */
  isWrap: (n: XNode) => boolean;
  /** The k-th element of the file, unchanged, `times` over. */
  keep: (node: XNode, times: number, k: number) => string;
  /** One written position; `node` is the element it sat in, if the file had one. */
  edit: (i: number, node: XNode | undefined, k: number, offset: number) => string;
  /** Positions the file has nothing for. */
  blank: (times: number) => string;
}

/** Walks the elements of one line in file order. */
export function walker(line: Line) {
  let cursor = 0, o = 0, k = 0;
  const { text, edits } = line;

  /** Writes everything up to `to` that no element of the file covers. */
  const fill = (to: number): string => {
    let out = '';
    for (let e = lower(edits, cursor); e < edits.length && edits[e] < to; e++) {
      if (edits[e] > cursor) out += line.blank(edits[e] - cursor);
      out += line.edit(edits[e], undefined, -1, 0);
      cursor = edits[e] + 1;
    }
    if (to > cursor) { out += line.blank(to - cursor); cursor = to; }
    return out;
  };
  const item = (node: XNode): string => {
    const n = repeatOf(node, line.repeat);
    let out = '';
    for (const p of pieces(line.segs, o, n)) {
      out += fill(p.a);
      let at = p.a;
      for (let e = lower(edits, p.a); e < edits.length && edits[e] < p.b; e++) {
        if (edits[e] > at) out += line.keep(node, edits[e] - at, k);
        out += line.edit(edits[e], node, k, p.orig - o + edits[e] - p.a);
        at = edits[e] + 1;
      }
      if (p.b > at) out += line.keep(node, p.b - at, k);
      cursor = p.b;
    }
    o += n;
    k++;
    return out;
  };
  const measure = (node: XNode): { size: number; count: number } => {
    if (line.isItem(node)) return { size: repeatOf(node, line.repeat), count: 1 };
    let size = 0, count = 0;
    for (const child of node.kids) {
      if (typeof child === 'string' || !(line.isItem(child) || line.isWrap(child))) continue;
      const inner = measure(child);
      size += inner.size;
      count += inner.count;
    }
    return { size, count };
  };
  /** This element rewritten, or null when it is not part of the line. */
  const take = (node: XNode): string | null => {
    if (line.isItem(node)) return item(node);
    if (!line.isWrap(node)) return null;
    const { size, count } = measure(node);
    if (!count) return text.slice(node.start, node.end);
    const first = pieces(line.segs, o, size)[0];
    // Everything in the group was deleted, so the group goes too.
    if (!first) { o += size; k += count; return ''; }
    const before = fill(first.a);
    let inside = '', at = node.inner;
    for (const child of node.kids) {
      if (typeof child === 'string') continue;
      inside += text.slice(at, child.start) + (take(child) ?? text.slice(child.start, child.end));
      at = child.end;
    }
    return `${before}${text.slice(node.start, node.inner)}${inside}${text.slice(at, node.end)}`;
  };
  return {
    take,
    /** What lies past the file's last element, up to the last edit or `width`. */
    rest: (width = 0) => fill(Math.max(width, edits.length ? edits[edits.length - 1] + 1 : 0)),
  };
}
