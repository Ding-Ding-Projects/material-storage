// What the Codex reset meter knows: the source's reading, asked for by the desktop side, and the person's own times.
import { askBridge, canAct } from '../bridge';
import { tp } from '../i18n';
import { redraw } from '../load';
import { notifications } from '../notifications';
import { type ResetPrefs, settings } from '../settings';
import { said } from './time';

export const SOURCE = 'https://codex-reset.com/', FIVE = 5 * 3_600_000, WEEK = 7 * 86_400_000;
export type Kind = 'reset' | 'banked' | 'boost' | 'unlock' | 'credits' | 'note';
export interface Event { id: string; at: number; kind: Kind; hinted?: boolean; words: string; url: string }
export interface Reading { source: string; last?: number; chance?: { in24: number; in48: number; made: number; sure: string }; chanceRead?: number; events: Event[]; readAt?: number; away: string; stale: boolean; fresh: Event[]; next?: number }
export const KINDS: Record<Kind, { icon: string; name: () => string; about: () => string }> = {
  reset: { icon: 'restart_alt', name: () => tp('Reset', '重設'), about: () => tp('Limits were set back for everyone', '所有人嘅上限都重新計') },
  banked: { icon: 'savings', name: () => tp('Banked reset', '儲起嘅重設'), about: () => tp('A reset to use later. It does not move the meter', '留返之後用嘅重設，唔會郁個錶') },
  boost: { icon: 'rocket_launch', name: () => tp('Boost', '加強'), about: () => tp('More room for a while', '一段時間有多啲位') },
  unlock: { icon: 'lock_open', name: () => tp('Unlock', '解鎖'), about: () => tp('Something was opened up', '開放咗啲嘢') },
  credits: { icon: 'toll', name: () => tp('Credits', '點數'), about: () => tp('Credits were given', '派咗點數') },
  note: { icon: 'sticky_note_2', name: () => tp('Note', '備註'), about: () => tp('A hint or a remark. Nothing was reset', '提示或者講下，冇重設到') },
};
let now: Reading | undefined, asking = false, asked = 0, seen = 0; const born = new Map<string, number>();
export const reading = (): Reading | undefined => now;
export const prefs = (): ResetPrefs => settings.get().resets;
export const setPrefs = (change: Partial<ResetPrefs>): void => { settings.set({ resets: { ...prefs(), ...change } }); redraw(); };
/** New in this minute: it slides in with its colour. */
export const isNew = (id: string): boolean => Date.now() - (born.get(id) ?? 0) < 60_000;
/** A part that shows the meter says so while it is drawn. Without one, and without notices, nothing is read. */
export const onScreen = (): void => { seen = Date.now(); if (!asked) queueMicrotask(() => void look()); };
/** The iPhone app reads it itself; elsewhere the desktop side does. */
let phone: ((o: { read: boolean; again: boolean }) => Promise<Reading>) | undefined; export const readsWith = (f: typeof phone): void => { phone = f; };
export const canRead = (): boolean => canAct() || !!phone;
let burst: (e: Event) => void = () => {}; export const onReset = (f: typeof burst): void => { burst = f; };

export async function look(again = false): Promise<void> {
  if (!canRead() || asking) return; asking = true; asked = Date.now(); if (again) redraw();
  try {
    const o = { read: prefs().read, again }; let x: Reading; if (phone) x = await phone(o); else { const r = await askBridge({ op: 'resets-now', ...o } as any); if (!r.ok) throw new Error(r.error); x = JSON.parse(r.output); } if (!Array.isArray(x?.events)) return; now = x;
    for (const e of x.fresh) { born.set(e.id, Date.now()); if (e.kind === 'reset') burst(e); if (prefs().notify && prefs().kinds.includes(e.kind)) notifications.add({ source: 'watch', tone: 'info', title: `Codex: ${KINDS[e.kind].name()}`, detail: `${e.words ? `${e.words} ` : ''}${tp(`Announced ${said(e.at)}. Data: codex-reset.com`, `${said(e.at)} 公佈。資料：codex-reset.com`)}`, href: '#/resets' }); }
  } catch { /* the page says what it has */ } finally { asking = false; redraw(); }
}
export const busy = (): boolean => asking;
setInterval(() => { if (canRead() && prefs().read && (Date.now() - seen < 25_000 && !document.hidden || prefs().notify) && Date.now() - asked >= 20_000) void look(); }, 5_000);

export interface Own { at: number; share: number; full: boolean; check: boolean }
/** One of the person's own two readings: how far its window has run, and whether the time still stands. */
export function own(which: 'five' | 'week', at = Date.now()): Own | undefined {
  const p = prefs(), end = p[which], set = which === 'five' ? p.fiveSet : p.weekSet, long = which === 'five' ? FIVE : WEEK; if (!end) return undefined;
  return { at: end, share: Math.min(1, Math.max(0, 1 - (end - at) / long)), full: at >= end, check: !!now?.last && now.last > set && now.last < end && at < end };
}
export const setOwn = (which: 'five' | 'week', end: number): void => setPrefs(which === 'five' ? { five: end, fiveSet: end ? Date.now() : 0 } : { week: end, weekSet: end ? Date.now() : 0 });
