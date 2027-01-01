// Small pictures of files. They are made on this device from the opened file, one after another, only
// for what is on screen, and are forgotten when the app closes.
import { call } from './client';
import { groupOf, iconFor, mimeOf, shows, toneFor } from './kinds';

const LIMIT = 40 << 20, EDGE = 420;
const made = new Map<string, string>(), waiting: (() => Promise<void>)[] = []; let on = 0;
/** Goes up when pictures were let go, so one that was being made then is not kept. */
let closed = 0, lost = new Set<string>();
const key = (id: string, v = '') => `${id} ${v}`;
function next(): void { while (on < 3 && waiting.length) { on++; void waiting.shift()!().catch(() => {}).finally(() => { on--; next(); }); } }
function keep(k: string, url: string): void { made.set(k, url); if (made.size > 500) { const [old, u] = made.entries().next().value!; if (u) URL.revokeObjectURL(u); made.delete(old); } }

/** Lets go of the small pictures of these files, and of those on screen. */
export function forgetThumbs(which: (id: string) => boolean, ids: Iterable<string>): void {
  closed++; lost = new Set(ids);
  for (const [k, u] of [...made]) if (which(k.slice(0, k.indexOf(' ')))) { if (u) URL.revokeObjectURL(u); made.delete(k); }
  for (const t of document.querySelectorAll<Thumb>('f-thumb')) if (t.item && which(t.item.id)) t.replaceChildren();
}
export async function blobOf(x: { id: string; name: string; version?: string }, version?: string): Promise<Blob> { const b = await call<Uint8Array>('read', { id: x.id, version }); return new Blob([b as BlobPart], { type: mimeOf(x.name) }); }
const small = async (src: ImageBitmapSource, w: number, h: number): Promise<string> => {
  const s = Math.min(1, EDGE / Math.min(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  c.getContext('2d')!.drawImage(src as CanvasImageSource, 0, 0, c.width, c.height);
  const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/webp', 0.82)); return b ? URL.createObjectURL(b) : '';
};
async function frameOf(b: Blob): Promise<string> {
  const v = document.createElement('video'), url = URL.createObjectURL(b); v.muted = true; v.preload = 'auto'; v.src = url;
  try { await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; setTimeout(no, 8000); }); v.currentTime = Math.min(1, (v.duration || 2) / 3); await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 2000); }); return await small(v, v.videoWidth, v.videoHeight); } finally { URL.revokeObjectURL(url); v.removeAttribute('src'); }
}
export const canThumb = (x: { kind: string; name: string; size: number }): boolean => x.kind === 'file' && x.size > 0 && x.size < LIMIT && (['picture', 'video'].includes(shows(x.name) ?? '') || (['text', 'code'].includes(groupOf(x.name)) && x.size < 2 << 20));
export function thumbOf(x: { id: string; name: string; size: number; version?: string; kind: string }, done: (url: string) => void): void {
  const k = key(x.id, x.version), have = made.get(k); if (have !== undefined) { done(have); return; } if (!canThumb(x)) { done(''); return; }
  waiting.push(async () => { if (made.has(k)) { done(made.get(k)!); return; } const gone = closed; try { const b = await blobOf(x); let url = ''; if (shows(x.name) === 'picture') { if (/svg/.test(b.type)) url = URL.createObjectURL(b); else { const p = await createImageBitmap(b); url = await small(p, p.width, p.height); p.close(); } } else if (shows(x.name) === 'video') url = await frameOf(b); if (gone !== closed && lost.has(x.id)) { if (url) URL.revokeObjectURL(url); return; } keep(k, url); done(url); } catch { keep(k, ''); done(''); } }); next();
}
/** <f-thumb>: draws itself once it is on screen. Text files show their first lines. */
class Thumb extends HTMLElement {
  item?: { id: string; name: string; size: number; version?: string; kind: string; color?: string }; private shown = ''; private watch?: IntersectionObserver;
  set file(x: NonNullable<Thumb['item']>) { const k = key(x.id, x.version) + x.name + x.color; if (k === this.shown) return; this.shown = k; this.item = x; this.icon(); if (this.isConnected) this.look(); }
  connectedCallback(): void { this.look(); }
  disconnectedCallback(): void { this.watch?.disconnect(); this.watch = undefined; }
  private icon(): void { const x = this.item!; this.replaceChildren(Object.assign(document.createElement('md-icon'), { textContent: iconFor(x) })); this.dataset.tone = toneFor(x); delete this.dataset.full; }
  private look(): void { if (!this.item || !canThumb(this.item)) return; if (typeof IntersectionObserver !== 'function') { this.fill(); return; } this.watch?.disconnect(); this.watch = new IntersectionObserver((l) => { if (l.some((e) => e.isIntersecting)) { this.watch?.disconnect(); this.fill(); } }, { rootMargin: '200px' }); this.watch.observe(this); }
  private fill(): void {
    const x = this.item!, k = this.shown;
    if (['text', 'code'].includes(groupOf(x.name))) { void call<Uint8Array>('read', { id: x.id, length: 1200 }).then((b) => { if (k !== this.shown) return; const p = document.createElement('pre'); p.textContent = new TextDecoder().decode(b).slice(0, 700); this.replaceChildren(p); this.dataset.full = 'text'; }).catch(() => {}); return; }
    thumbOf(x, (url) => { if (!url || k !== this.shown) return; const i = new Image(); i.alt = ''; i.draggable = false; i.src = url; i.onload = () => { if (k === this.shown) { this.replaceChildren(i); this.dataset.full = 'picture'; } }; });
  }
}
if (typeof customElements !== 'undefined' && !customElements.get('f-thumb')) customElements.define('f-thumb', Thumb);
