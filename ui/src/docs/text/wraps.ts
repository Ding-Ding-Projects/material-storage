// Rows and cells that stand inside something the editor has no name for (a content control, custom XML, a group of
// rows). They are edited like any other, and what is around them is written back where it was.

/** `before` stands in front of the wrapper and `tail` inside it, after the last thing it holds. */
export interface Wrap { key: number; open: string; close: string; before: string; tail: string }
export interface Placed { xml: string; wraps?: Wrap[]; copy?: boolean }

/**
 * The rows or cells in order, each inside its wrappers. A copy made by the editor belongs to a wrapper only when
 * what stands on both sides of it does, so one wrapper is never opened twice.
 */
export function wrapped(items: Placed[]): string {
  const after: (Wrap[] | undefined)[] = [];
  for (let i = items.length - 1, next: Wrap[] = []; i >= 0; i--) { after[i] = next; if (!items[i].copy) next = items[i].wraps ?? []; }
  const open: Wrap[] = [];
  let out = '', last: Wrap[] = [];
  const close = (to: number) => { while (open.length > to) { const w = open.pop()!; out += w.tail + w.close; } };
  items.forEach((item, i) => {
    let wraps = item.wraps ?? [];
    if (item.copy) { let n = 0; while (n < last.length && last[n].key === after[i]![n]?.key) n++; wraps = last.slice(0, n); }
    let same = 0;
    while (same < open.length && same < wraps.length && open[same].key === wraps[same].key) same++;
    close(same);
    for (const w of wraps.slice(same)) { out += w.before + w.open; open.push(w); }
    out += item.xml;
    last = wraps;
  });
  close(0);
  return out;
}
