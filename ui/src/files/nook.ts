// The private vault, as far as every screen needs it: whether it is named, whether it is open, and that nothing of it
// stays on the page when it closes. Its own screens are in nook-page.ts.
import { nameVault } from '../pages';
import { redraw } from '../load';
import { dropTabs } from '../tabs';
import { closeModals } from '../modal';
import { clearToasts } from '../ui';
import { call, Item, Nook, on } from './client';
import { me, letGo, open as filesOpen, watch } from './state';
import * as pick from './pick';
import { forgetThumbs } from './thumb';

export const NOOK = 'nook';
/** Off until its tests show that nothing of it is seen while it is closed. */
let ON = (() => { try { return localStorage.getItem('material-storage.vault.try') === 'on'; } catch { return false; } })();
export const switchOn = (v: boolean): void => { ON = v; know(); };

export const door = (): Nook => me().nook ?? { made: false, face: false };
export const isOpen = (): boolean => ON && filesOpen() && !!door().open;
/** In menus and lists of pages. A hidden vault is in none. */
export const named = (): boolean => ON && filesOpen() && !!me().nook && !door().hidden;
/** Its page can be shown: it is named, or the person asked for the hidden one in their own way. */
export const reachable = (): boolean => named() || (ON && filesOpen() && door().made);
/** Files can be moved into it from the menus. */
export const takes = (): boolean => named() && door().made;
export const inside = (x?: Pick<Item, 'in'>): boolean => x?.in === NOOK;
/** What was seen of it, so that a folder which something is dropped on is known to be in there. */
const seen = new Set<string>([NOOK]);
export const note = (l: Item[]): void => { for (const x of l) if (inside(x)) seen.add(x.id); };
export const isIn = (id: string): boolean => seen.has(id);
export const atHash = (): boolean => /^#\/vault(\/|$)/.test(location.hash);
export const hrefOf = (id: string): string => (id === NOOK ? '#/vault' : `#/vault/${id}`);

// ---- Closing ----
/** What was read out for a screen reader names the tab that opened or closed, and would stay in the page. */
const hush = () => { for (const ms of [0, 300, 1200]) setTimeout(() => { for (const el of document.querySelectorAll('.dv-live-region, .dv-live-region-assertive')) el.textContent = ''; }, ms); };
const closers = new Set<() => void>(), keepers = new Set<(mine: (id: string) => boolean) => Promise<unknown>>();
/** Told once it is closed, to let go of everything it showed. */
export const whenClosed = (f: () => void): void => { closers.add(f); };
/** Asked before it closes, to keep what is being written. */
export const beforeClosing = (f: (mine: (id: string) => boolean) => Promise<unknown>): void => { keepers.add(f); };
const keepAll = () => Promise.race([Promise.allSettled([...keepers].map((f) => f(isIn))), new Promise((ok) => { setTimeout(ok, 4000); })]);
function forget(): void {
  const gone = pick.clip.ids.some(isIn); if (gone) pick.clip.ids = []; if (pick.around().some(inside)) pick.show([], 'nook closed');
  forgetThumbs(isIn, seen); letGo(isIn); clearToasts(); hush(); if (atHash()) closeModals(); for (const f of closers) f(); seen.clear(); seen.add(NOOK);
}
export async function close(): Promise<void> { if (!isOpen()) return; await keepAll(); await call('nook.shut').catch(() => {}); }

// ---- Left alone, and left ----
let busy = 0, touched = 0;
/** A camera or a list of files of the system covers the app. That is not leaving it. */
export async function outside<T>(f: () => Promise<T>): Promise<T> { busy++; try { return await f(); } finally { setTimeout(() => { busy--; }, 800); } }
/** When it closes, if nothing is touched from now on. */
export const closesAt = (): number => Math.max(door().closes ?? 0, touched + (door().minutes ?? 20) * 60_000);
const touch = () => { if (!isOpen() || Date.now() - touched < 5000) return; touched = Date.now(); void call('nook.touch').catch(() => {}); };
/** A phone, where another app or the lock of the phone takes the whole screen. A window on a computer only loses the front. */
const small = (): boolean => !!(globalThis as any).Capacitor?.isNativePlatform?.() || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && matchMedia('(hover: none)').matches);
export async function left(): Promise<void> { if (!isOpen() || door().leave === false) return; if (!busy) await keepAll(); await call('nook.left', { busy: busy > 0 }).catch(() => {}); }

/** The part of the phone app that belongs to the vault. Nothing where there is none. */
const phone = (what: 'cover' | 'seen', o: object = {}): Promise<unknown> => ((globalThis as any).Capacitor?.isNativePlatform?.() ? (globalThis as any).Capacitor.nativePromise('Vault', what, o).catch(() => {}) : Promise.resolve());
/** The name of the app or of the page, held for three seconds, opens the way to a hidden vault. */
export const HELD = 3000;
export async function knock(o: { word?: string; held?: boolean }): Promise<boolean> {
  if (!ON || !filesOpen()) return false; const r = await call<{ yes: boolean }>('nook.knock', o).catch(() => ({ yes: false })); if (r.yes) location.hash = '#/vault'; return r.yes;
}
let hold: ReturnType<typeof setTimeout> | undefined;
const drop = () => { clearTimeout(hold); hold = undefined; };

let was = false;
function know(): void {
  const show = named(); if (nameVault(show)) { if (!show) { dropTabs((k) => k === 'vault'); hush(); } redraw(); } else if (!show && me().signedIn) dropTabs((k) => k === 'vault');
  const now = isOpen(); if (now !== was) void phone('cover', { on: now }); if (was && !now) { was = false; forget(); redraw(); } was = now;
}
let started = false;
export function start(): void {
  if (started) return; started = true; watch(know); know();
  on('nook', (e) => { if (e.soon) void keepAll(); });
  for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, touch, { passive: true, capture: true });
  // On coming back, the phone shows the page again once the vault has had its time to close.
  let going: Promise<unknown> = Promise.resolve(); document.addEventListener('visibilitychange', () => { if (document.hidden) { if (small()) going = left(); } else void going.then(() => new Promise((ok) => { setTimeout(ok, 60); })).then(() => phone('seen')); });
  (globalThis as any).materialStorage?.told?.away?.(() => void left());
  addEventListener('hashchange', () => { if (ON && !atHash() && door().hidden && door().made && !door().open) void call('nook.knock', { away: true }).catch(() => {}); });
  addEventListener('pointerdown', (e) => { drop(); if ((e.target as Element | null)?.closest?.('.brand, .f-path h1, .f-head h1')) hold = setTimeout(() => void knock({ held: true }), HELD); }, { capture: true, passive: true });
  for (const e of ['pointerup', 'pointercancel', 'scroll']) addEventListener(e, drop, { capture: true, passive: true });
}
