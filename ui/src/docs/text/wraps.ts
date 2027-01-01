// Rows and cells that stand inside something the editor has no name for (a content control, custom XML, a group of
// rows). They are edited like any other, and what is around them is written back where it was.

/** `before` stands in front of the wrapper and `tail` inside it, after the last thing it holds. */
export interface Wrap { key: number | string; open: string; close: string; before: string; tail: string }
export interface Placed { xml: string; wraps?: Wrap[]; copy?: boolean }

type Holder = { keep?: Record<string, any> };
/**
 * A row or cell was taken out from place `at` of `items`: what stood beside it (in front of it, and around it inside
 * wrappers that go with it) is moved to what is left, or to the end of `outer`.
 */
export function carry(items: Holder[], at: number, gone: Holder, outer: Holder) {
  const k = gone.keep;
  if (!k || k.copy) return;
  const mine: Wrap[] = k.wraps ?? [], real = items.filter((x) => x.keep && !x.keep.copy);
  // How many of its wrappers, from the outside, still hold something else.
  let kept = 0;
  while (kept < mine.length && real.some((x) => x.keep!.wraps?.[kept]?.key === mine[kept].key)) kept++;
  const lost = mine.slice(kept);
  const text: string = lost.map((w) => w.before).join('') + (k.before ?? '') + lost.reverse().map((w) => w.tail).join('');
  if (!text) return;
  const next = items.slice(at).find((x) => x.keep && !x.keep.copy);
  const change = (depth: number, key: Wrap['key'], f: (w: Wrap) => Wrap) => {
    for (const x of real) if (x.keep!.wraps?.[depth]?.key === key) x.keep = { ...x.keep, wraps: x.keep!.wraps.map((w: Wrap, i: number) => (i === depth ? f(w) : w)) };
  };
  const opens: Wrap | undefined = next?.keep!.wraps?.[kept];
  // The wrapper that stays ends here, so the text goes to its end.
  if (kept && next?.keep!.wraps?.[kept - 1]?.key !== mine[kept - 1].key) change(kept - 1, mine[kept - 1].key, (w) => ({ ...w, tail: w.tail + text }));
  else if (opens) change(kept, opens.key, (w) => ({ ...w, before: text + w.before }));
  else if (next) next.keep = { ...next.keep, before: text + (next.keep!.before ?? '') };
  else outer.keep = { ...outer.keep, after: text + (outer.keep?.after ?? '') };
}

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
