// The sums behind the handles and the guides: where a box goes when a corner is pulled, when it is turned, and when it
// comes near something it can line up with. Nothing here touches the page, so all of it can be tested with numbers.
import { around, type Box, type Item } from '../slides/model';

export type Turned = Box & { rot: number };
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
/** Which way each handle lies from the middle. */
export const SIDE: Record<Handle, [number, number]> = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const SMALLEST = 4;

/** The box after a handle was pulled by (dx, dy) on the slide. The side across from it stays where it is. */
export function pulled(b: Turned, handle: Handle, dx: number, dy: number, keep: boolean): Box {
  const [sx, sy] = SIDE[handle], a = (b.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  // The pull as the box itself sees it.
  const px = dx * cos + dy * sin, py = -dx * sin + dy * cos;
  let w = sx ? Math.max(SMALLEST, b.w + sx * px) : b.w, h = sy ? Math.max(SMALLEST, b.h + sy * py) : b.h;
  if (keep && b.w > 0 && b.h > 0) {
    const by = sx && sy ? Math.max(w / b.w, h / b.h) : sx ? w / b.w : h / b.h;
    w = b.w * by; h = b.h * by;
  }
  // The middle moves half as far as the sides did, along the box's own directions.
  const mx = (sx * (w - b.w)) / 2, my = (sy * (h - b.h)) / 2;
  const cx = b.x + b.w / 2 + mx * cos - my * sin, cy = b.y + b.h / 2 + mx * sin + my * cos;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** The angle from the middle of a box to a point, with straight up as nought; near a step of 15 it takes that step. */
export function angleTo(b: Box, x: number, y: number, steps: boolean): number {
  const raw = ((Math.atan2(y - b.y - b.h / 2, x - b.x - b.w / 2) * 180) / Math.PI + 450) % 360;
  const step = Math.round(raw / 15) * 15;
  return (steps || Math.abs(raw - step) < 2.5 ? step : Math.round(raw)) % 360;
}

export interface Guide { way: 'x' | 'y'; at: number }
/** Lines other things and the page offer to line up with. */
export function offered(others: Turned[], width: number, height: number): { x: number[]; y: number[] } {
  const x = [0, width / 2, width], y = [0, height / 2, height];
  for (const o of others.slice(0, 200)) { const b = around([o]); x.push(b.x, b.x + b.w / 2, b.x + b.w); y.push(b.y, b.y + b.h / 2, b.y + b.h); }
  return { x, y };
}
/** How far to move so that one of these places stands on one of those lines, and which line it is. */
function nearest(places: number[], lines: number[], reach: number): { by: number; at?: number } {
  let best = reach, by = 0, at: number | undefined;
  for (const p of places) for (const l of lines) if (Math.abs(l - p) < best) { best = Math.abs(l - p); by = l - p; at = l; }
  return { by, at };
}
export function snapped(b: Box, lines: { x: number[]; y: number[] }, reach: number): { dx: number; dy: number; guides: Guide[] } {
  const x = nearest([b.x, b.x + b.w / 2, b.x + b.w], lines.x, reach), y = nearest([b.y, b.y + b.h / 2, b.y + b.h], lines.y, reach);
  return { dx: x.by, dy: y.by, guides: [...(x.at === undefined ? [] : [{ way: 'x' as const, at: x.at }]), ...(y.at === undefined ? [] : [{ way: 'y' as const, at: y.at }])] };
}
/** The same for the one corner or side being pulled. */
export function snappedPoint(px: number | undefined, py: number | undefined, lines: { x: number[]; y: number[] }, reach: number): { dx: number; dy: number; guides: Guide[] } {
  const x = px === undefined ? { by: 0 } : nearest([px], lines.x, reach), y = py === undefined ? { by: 0 } : nearest([py], lines.y, reach);
  return { dx: x.by, dy: y.by, guides: [...('at' in x && x.at !== undefined ? [{ way: 'x' as const, at: x.at }] : []), ...('at' in y && y.at !== undefined ? [{ way: 'y' as const, at: y.at }] : [])] };
}
/** The lines of a grid, near a place. */
export const gridLines = (width: number, height: number, step: number): { x: number[]; y: number[] } => ({
  x: Array.from({ length: Math.floor(width / step) + 1 }, (_, i) => i * step), y: Array.from({ length: Math.floor(height / step) + 1 }, (_, i) => i * step),
});

export type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down';
/** New places for boxes that are lined up: one alone with the slide, several with each other. */
export function aligned(boxes: (Turned & { id: string })[], how: Align, width: number, height: number): { id: string; x: number; y: number }[] {
  const seen = boxes.map((b) => ({ b, s: around([b]) })), all = boxes.length > 1 ? around(boxes) : { x: 0, y: 0, w: width, h: height };
  if (how === 'across' || how === 'down') {
    // Three or more with the same room between them; the first and the last stay.
    const [at, size] = how === 'across' ? (['x', 'w'] as const) : (['y', 'h'] as const);
    const row = [...seen].sort((m, n) => m.s[at] + m.s[size] / 2 - n.s[at] - n.s[size] / 2), gap = (all[size] - row.reduce((n, r) => n + r.s[size], 0)) / Math.max(1, row.length - 1);
    let next = all[at];
    return row.map(({ b, s }) => { const by = next - s[at]; next += s[size] + gap; return { id: b.id, x: b.x + (at === 'x' ? by : 0), y: b.y + (at === 'y' ? by : 0) }; });
  }
  return seen.map(({ b, s }) => {
    const dx = how === 'left' ? all.x - s.x : how === 'centre' ? all.x + all.w / 2 - s.x - s.w / 2 : how === 'right' ? all.x + all.w - s.x - s.w : 0;
    const dy = how === 'top' ? all.y - s.y : how === 'middle' ? all.y + all.h / 2 - s.y - s.h / 2 : how === 'bottom' ? all.y + all.h - s.y - s.h : 0;
    return { id: b.id, x: b.x + dx, y: b.y + dy };
  });
}

/** An item as it would be in another box: what is in a group and the rows of a table go with it. */
export function stretched(item: Item, to: Box & { rot?: number }): Item {
  const sx = item.w ? to.w / item.w : 1, sy = item.h ? to.h / item.h : 1;
  return {
    ...item, x: to.x, y: to.y, w: to.w, h: to.h, rot: to.rot ?? item.rot,
    ...(item.cols ? { cols: item.cols.map((c) => c * sx) } : {}), ...(item.rows ? { rows: item.rows.map((r) => r * sy) } : {}),
    ...(item.children ? { children: item.children.map((c) => stretched(c, { x: to.x + (c.x - item.x) * sx, y: to.y + (c.y - item.y) * sy, w: c.w * sx, h: c.h * sy })) } : {}),
  };
}
/** Several boxes made larger or smaller together, about the corner that stays. */
export function scaled(boxes: Turned[], by: number, x: number, y: number): Box[] {
  return boxes.map((b) => { const w = b.w * by, h = b.h * by; return { x: x + (b.x + b.w / 2 - x) * by - w / 2, y: y + (b.y + b.h / 2 - y) * by - h / 2, w, h }; });
}
