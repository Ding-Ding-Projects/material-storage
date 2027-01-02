// A phone stops a page soon after another app is opened or the screen is locked. So the phone is told how far the work is, and
// asked to let it run on. What iOS and Android show outside of the app comes from the same numbers.
import { tp } from '../i18n';
import { applyVocabulary } from '../vocab';
import { allWork } from '../workbar';
import { onWork } from '../work-news';
import { toast } from '../ui';
import { call, type Job } from './client';
import { copyState, jobsNow, open } from './state';

export interface Standing { state: 'waiting' | 'going' | 'paused' | 'trouble' | 'done'; title: string; line: string; in: number; left: number; share: number }
const kind = (): string => (globalThis as any).Capacitor?.getPlatform?.() ?? '';
const native = (what: string, o: object = {}): Promise<any> => (globalThis as any).Capacitor.nativePromise('Work', what, o);

let quiet = 0;
/** How everything that goes on stands, in one set of numbers. */
export function standing(now = Date.now()): Standing {
  const work = allWork(), on = work.filter((w) => !w.held), jobs = jobsNow().filter((w: Job) => w.kind === 'in' && !w.ended), sum = (f: (w: Job) => number) => jobs.reduce((n, w) => n + f(w), 0);
  const done = sum((w) => w.items?.done ?? 0), left = Math.max(0, sum((w) => w.items?.total ?? 1) - done), shares = on.map((w) => w.share).filter((s): s is number => s !== undefined), share = shares.length ? shares.reduce((a, b) => a + b, 0) / on.length : 0, first = on[0] ?? work[0];
  // This is shown on a locked screen too, so no name of a file is in it.
  const title = first?.id === 'f:sync' ? first.title : tp('Working on your files', '整緊你啲檔案');
  const say = (state: Standing['state'], title: string, line: string): Standing => ({ state, title, line, in: done, left, share });
  const files = tp(`${done} in, ${left} left`, `${done} 個入咗，仲有 ${left} 個`);
  if (on.length) { quiet = 0; return say('going', jobs.length ? tp('Adding files', '加緊檔案') : title, jobs.length ? files : /^f:/.test(first.id) && first.detail ? first.detail : tp('Working', '做緊')); }
  if (work.length) return say('paused', title, tp('Paused', '暫停咗'));
  const c = copyState(); if (c === 'trouble') return say('trouble', tp('Your files are not copied yet', '檔案仲未有副本'), tp('It tries again by itself.', '會自己再試。'));
  // Between the last file that went in and the first one that is sent lies a moment in which nothing seems to go on.
  quiet ||= now; if (open() && ((c === 'open' && now - quiet < 60_000) || now - quiet < 4000)) return { ...say('waiting', tp('Copying your files', '抄緊檔案'), tp('Starting', '開始緊')), share: 0 };
  return { ...say('done', tp('Everything is done', '全部搞掂'), ''), share: 1 };
}

const SCREEN = 'material-storage.transfer-screen.v1';
export function screenOn(): boolean {
  try { return localStorage.getItem(SCREEN) === 'yes'; } catch { return false; }
}
export function setScreenOn(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(SCREEN, 'yes');
    else localStorage.removeItem(SCREEN);
  } catch {
    toast(tp('Could not save this setting.', '儲存唔到呢個設定。'), { tone: 'error' });
    return;
  }
  tell();
}

let last = '', at = 0, timer: ReturnType<typeof setTimeout> | undefined, over: (() => void)[] = [], ran = false;
const busy = (s: Standing): boolean => s.state === 'going' || s.state === 'waiting';
function tell(): void {
  clearTimeout(timer); timer = undefined; const s = standing();
  // A page that only looks at its files has nothing to say.
  if (!ran && !busy(s)) return; if (!ran && s.state === 'waiting') return; ran = busy(s);
  const screen = screenOn() && open() && !document.hidden && s.state === 'going' && allWork().some(w => !w.held && /^(f:|d:)/.test(w.id));
  const words = { ...s, screen, paused: tp('Goes on when you open the app', '打開個 app 就會繼續'), done: tp('Everything is done', '全部搞掂'), stop: tp('Pause', '暫停') }; for (const k of ['title', 'line', 'paused', 'done', 'stop'] as const) words[k] = applyVocabulary(words[k]); const key = JSON.stringify(words);
  // The same numbers are said again now and then: work that says nothing for long looks stuck.
  if (key !== last || Date.now() - at > 15_000) { last = key; at = Date.now(); void native('tell', words).catch(() => {}); }
  if (ran) timer = setTimeout(tell, 2000); else { const l = over; over = []; for (const f of l) f(); }
}
const soon = (): void => { if (Date.now() - at > 900) tell(); else timer ??= setTimeout(tell, 900); };

/** Back on the screen: what was cut off goes on at once, and what happened meanwhile is told. */
async function back(): Promise<void> {
  const l = over; over = []; for (const f of l) f();
  if (open()) void call('wake').catch(() => {});
  const a = await native('away').catch(() => ({})) as { files?: number; seconds?: number; away?: number; cut?: boolean }; if (!a.away || a.away < 5) return;
  const n = a.files ?? 0, files = n ? tp(n === 1 ? '1 file went in while you were away.' : `${n} files went in while you were away.`, `你走開嗰陣入咗 ${n} 個檔案。`) : '';
  if (a.cut) toast([files, kind() === 'ios' ? tp('Then the iPhone stopped the work. It goes on now.', '之後 iPhone 停咗啲嘢，而家繼續。') : tp('Then the phone stopped the work. It goes on now.', '之後部電話停咗啲嘢，而家繼續。')].filter(Boolean).join(' '), { timeout: 9000 }); else if (files) toast(files, { timeout: 7000 });
}
export function start(): void {
  (globalThis as any).storageWorkEnds = () => new Promise<void>((ok) => { if (busy(standing())) over.push(ok); else ok(); });
  onWork(soon); document.addEventListener('visibilitychange', () => { tell(); if (!document.hidden) void back(); });
  (globalThis as any).Capacitor?.addListener?.('Work', 'pause', () => { for (const w of allWork()) w.pause?.(); });
}
