// Locks the files by itself after a while without a touch, or as soon as the app is left. The choice stays on this device.
import { on } from './client';
import { asking, awaySince, back, faceOn, home, left, leftAsking, returned, shut, uncovered, working } from './face';
import { me, open } from './state';
import { veil } from './veil';
const KEY = 'material-storage.idle.v1';
export const TIMES = [0, 1, 5, 15, 60, -1] as const; // minutes; 0 never, -1 when the app is left
export const idleAfter = (): number => { try { const n = Number(localStorage.getItem(KEY) ?? 0); return (TIMES as readonly number[]).includes(n) ? n : 0; } catch { return 0; } };
export function setIdle(n: number): void { try { localStorage.setItem(KEY, String(n)); } catch { /* no storage */ } last = Date.now(); }
let last = Date.now();
/** Somebody was here, also without a touch: a face opened it. */
export const touched = (): void => { last = Date.now(); };
const over = (now: number): boolean => { const m = idleAfter(), away = awaySince(); if (!m || !open() || me().locked) return false; return m < 0 ? !!away && now - away > 10_000 : now - last > m * 60_000; };
/** Work that still runs is finished first: locking would stop it. */
export const due = (now: number): boolean => over(now) && !working();
/** Opened with a face or a finger, the files are covered at once, and locked as soon as the work is done. */
export function look(now = Date.now()): void { if (asking()) return; if (veil.on ? !working() : over(now) && (faceOn() || !working())) shut(); }
export function start(): void {
  for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, () => { last = Date.now(); }, { passive: true, capture: true });
  // A phone stops the clock of a page that is not shown, so the time away is looked at again on coming back.
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (asking()) leftAsking(); else left(); return; } uncovered(); returned(); if (asking()) return; look(); back(); }); setInterval(() => look(), 5000);
  on('state', home);
}
