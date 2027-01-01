// What is picked, and what was cut or copied. One pick for the whole window, as in any file manager.
import { redraw } from '../load';
import type { Item } from './client';

let picked = new Set<string>(), anchor = '', shown: Item[] = [], last = '';
export const clip: { ids: string[]; cut: boolean } = { ids: [], cut: false };
export const isPicked = (id: string): boolean => picked.has(id);
export const count = (): number => picked.size;
export const ids = (): string[] => [...picked];
export const around = (): Item[] => shown;
export const items = (): Item[] => shown.filter((x) => picked.has(x.id));
export const lead = (): string => last;
/** The screen says what it shows, in the order it shows it. What is gone is no longer picked. */
export function show(list: Item[], key: string): void { shown = list; if (key !== where) { where = key; choose = false; picked = new Set(); anchor = last = ''; return; } const there = new Set(list.map((x) => x.id)); for (const id of [...picked]) if (!there.has(id)) picked.delete(id); }
let where = '', choose = false;
/** "Select" was pressed: every press picks, until the person is done. */
export const choosing = (): boolean => choose;
export function begin(): void { choose = true; redraw(); }
export function set(list: string[]): void { picked = new Set(list); last = anchor = list.at(-1) ?? ''; redraw(); }
export function clear(): void { if (!picked.size) return; picked = new Set(); redraw(); }
/** Picks nothing any more and ends "Select". */
export function done(): void { if (!picked.size && !choose) return; choose = false; picked = new Set(); redraw(); }
export const all = (): void => { picked = new Set(shown.map((x) => x.id)); redraw(); };
export function tap(id: string, o: { ctrl?: boolean; shift?: boolean } = {}): void {
  if (o.shift && anchor) { const a = shown.findIndex((x) => x.id === anchor), b = shown.findIndex((x) => x.id === id); if (a >= 0 && b >= 0) { const range = shown.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id); picked = new Set(o.ctrl ? [...picked, ...range] : range); last = id; redraw(); return; } }
  if (o.ctrl) { if (picked.has(id)) picked.delete(id); else picked.add(id); } else picked = new Set([id]);
  anchor = last = id; redraw();
}
/** Arrow keys: goes `by` places from the last one. */
export function move(by: number, shift: boolean): string {
  if (!shown.length) return ''; const at = shown.findIndex((x) => x.id === last), to = shown[at < 0 ? (by > 0 ? 0 : shown.length - 1) : Math.max(0, Math.min(shown.length - 1, at + by))].id;
  if (shift && anchor) { const keep = anchor; tap(to, { shift: true }); anchor = keep; } else tap(to); return to;
}
