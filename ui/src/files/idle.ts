// Locks the files by itself after a while without a touch, or as soon as the app is left. The choice stays on this device.
import { call } from './client';
import { jobsNow, me, open } from './state';
const KEY = 'material-storage.idle.v1';
export const TIMES = [0, 1, 5, 15, 60, -1] as const; // minutes; 0 never, -1 when the app is left
export const idleAfter = (): number => { try { const n = Number(localStorage.getItem(KEY) ?? 0); return (TIMES as readonly number[]).includes(n) ? n : 0; } catch { return 0; } };
export function setIdle(n: number): void { try { localStorage.setItem(KEY, String(n)); } catch { /* no storage */ } last = Date.now(); }
let last = Date.now(), away = 0;
/** Work that still runs is finished first: locking would stop it. Sending holds it back too, but only while the app is
 *  on the screen: a phone stops sending when the app is left, and what it last said about that stays. So the time away always counts. */
const sending = () => me().sync?.state === 'working' && !!me().sync?.now;
export const due = (now: number): boolean => { const m = idleAfter(); if (!m || !open() || me().locked || jobsNow().some((w) => !w.ended)) return false; return m < 0 ? !!away && now - away > 10_000 : (!!away || !sending()) && now - last > m * 60_000; };
const look = () => { if (due(Date.now())) { away = 0; void call('lock').catch(() => {}); } };
export function start(): void {
  for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, () => { last = Date.now(); }, { passive: true, capture: true });
  // A phone stops the clock of a page that is not shown, so the time away is looked at again on coming back.
  document.addEventListener('visibilitychange', () => { if (document.hidden) away = Date.now(); else { look(); away = 0; } }); setInterval(look, 5000);
}
