// What reaches the person, and where: in the list of the app, as a message of this computer while
// the app is not in front, or not at all. Problems of paid or sent work are always in the list.
import { applyVocabulary } from './vocab';
import type { Notice, NoticeSource } from './notifications';

export interface NoticeRules { here: Record<NoticeSource, boolean>; outside: Record<NoticeSource, boolean>; quiet: boolean; from: string; to: string }
export const SOURCES: NoticeSource[] = ['action', 'watch', 'fetch', 'reminder'];
const KEY = 'material-storage.notice-rules.v1';
const all = (v: (s: NoticeSource) => boolean) => Object.fromEntries(SOURCES.map((s) => [s, v(s)])) as Record<NoticeSource, boolean>;
export const FIRST: NoticeRules = { here: all(() => true), outside: all((s) => s === 'action' || s === 'watch'), quiet: false, from: '22:00', to: '08:00' };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export function readRules(): NoticeRules {
  let r: any; try { r = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { r = {}; }
  const pick = (k: 'here' | 'outside') => all((s) => (typeof r?.[k]?.[s] === 'boolean' ? r[k][s] : FIRST[k][s]));
  return { here: pick('here'), outside: pick('outside'), quiet: r?.quiet === true, from: TIME.test(r?.from) ? r.from : FIRST.from, to: TIME.test(r?.to) ? r.to : FIRST.to };
}
export function setRules(change: Partial<NoticeRules>): void { try { localStorage.setItem(KEY, JSON.stringify({ ...readRules(), ...change })); } catch { /* storage full: the last choice stays */ } }
/** Whether these are the quiet hours, which may run over midnight. */
export function quiet(r: NoticeRules, now = new Date()): boolean {
  if (!r.quiet || r.from === r.to) return false;
  const at = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return r.from < r.to ? at >= r.from && at < r.to : at >= r.from || at < r.to;
}
export const listed = (n: Pick<Notice, 'source' | 'tone'>, r = readRules()): boolean => r.here[n.source] || (n.source === 'action' && n.tone === 'error');
/** Shows a message of this computer when that is wanted and nobody is looking at the app. */
export function tellOutside(n: Pick<Notice, 'source' | 'title' | 'detail' | 'href'>, r = readRules()): boolean {
  const show = (globalThis as any).materialStorage?.notice?.show;
  if (!show || !r.outside[n.source] || quiet(r) || document.hasFocus()) return false;
  void show({ title: applyVocabulary(n.title), body: applyVocabulary(n.detail ?? ''), href: n.href });
  return true;
}
