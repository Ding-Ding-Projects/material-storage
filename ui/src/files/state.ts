// What the screens know: the account, the open folder, the whole list of names for searching, and the
// work going on. It asks again only when something has changed.
import { redraw } from '../load';
import { redrawModals } from '../modal';
import { workChanged } from '../work-news';
import { zh } from '../cantonese';
import { settings } from '../settings';
import { tp } from '../i18n';
import { sound, toast } from '../ui';
import { veil } from './veil';
import { forgetDots, hear, onDots } from './dot';
import { About, call, Copies, Full, Item, Job, on, State, Place } from './client';

const nobody: State = { signedIn: false, device: { id: '', name: '', kind: '' }, can: {}, ready: {} };
let now: State = nobody, known = false, work: Job[] = [], stamp = 0;
export const me = (): State => now;
export const ready = (): boolean => known;
export const open = (): boolean => known && now.signedIn && !now.locked && !now.opening;
export const jobsNow = (): Job[] => work;
export const places = (): Place[] => now.places ?? [];
/** Places that only ever take an extra copy. None of them counts as one of the copies. Radicle only takes starred files. */
export const EXTRA = ['radicle', 'huggingface', 'telegram'];
/** The places that hold a copy of every file and that this device reaches. */
export const copyPlaces = (): Place[] => places().filter((p) => !p.off && !p.away && !EXTRA.includes(p.kind));
export const stampNow = (): number => stamp;
const watchers = new Set<() => void>();
/** Told whenever the account, the lock or the files may have changed. */
export const watch = (f: () => void): void => { watchers.add(f); };
const both = () => { for (const f of watchers) f(); redraw(); redrawModals(); };

// ---- Folders and lists: the last answer stays on screen until the newer one is there ----
type Slot<T> = { value?: T; error?: Error; at: number; asking: boolean };
const slots = new Map<string, Slot<any>>();
export function keep<T>(key: string, ask: () => Promise<T>): Slot<T> {
  let s = slots.get(key) as Slot<T> | undefined;
  if (!s) { s = { at: -1, asking: false }; slots.set(key, s); if (slots.size > 60) for (const k of [...slots.keys()].slice(0, 20)) if (k !== key) slots.delete(k); }
  const slot = s;
  if (slot.at !== stamp && !slot.asking) {
    slot.asking = true; const asked = stamp;
    void Promise.resolve().then(ask).then((v) => { slot.value = v; slot.error = undefined; }, (e: Error) => { slot.error = e; }).then(() => { slot.asking = false; slot.at = asked; both(); });
  }
  return slot;
}
export const folder = (id: string) => keep(`folder ${id}`, () => call<{ folder: Item; path: { id: string; name: string }[]; items: Item[] }>('list', { id }));
export const list = (what: 'recent' | 'starred' | 'bin' | 'twins') => keep(what, () => call<any[]>(what));
export const full = (id: string) => keep(`item ${id}`, () => call<Full | null>('item', { id }));
export const everything = () => keep('everything', () => call<{ items: Item[] }>('everything'));
export const folders = () => keep('folders', () => call<{ id: string; name: string; parent: string; color: string }[]>('folders'));
export const copiesNow = () => keep('copies', () => call<Copies>('sync.files'));
export const about = (ids: string[]) => keep(`about ${ids.join(' ')}`, () => call<About>('about', { ids }));
export const shares = () => keep('shares', () => call<any[]>('shares'));
export const again = (): void => { stamp += 1e-6; both(); };
/** Asks once more for what is told in full about one file. The lists stay as they are: their dots draw themselves. */
const nearer = (): void => { for (const [k, s] of slots) if (/^(item |about |copies$)/.test(k)) s.at = -1; both(); };
// While files are sent the engine says many times a second how far it is. Only what shows that is drawn again then.
const ticks = new Set<() => void>(); let ticking: ReturnType<typeof setTimeout> | undefined, looks = '';
export const onProgress = (f: () => void): (() => void) => { ticks.add(f); return () => { ticks.delete(f); }; };
const progress = () => { ticking ??= setTimeout(() => { ticking = undefined; for (const f of ticks) f(); }, 250); };
/** Everything of a state but how far the sending is. */
const still = (s: State): string => JSON.stringify({ ...s, standing: !!s.standing, sync: s.sync && [s.sync.state, s.sync.errors], settings: undefined });
/** Told of every new state, and again when a person is in front of open files. What it says twice, it says once. */
let news: (s: State) => void = () => {}; export const onNews = (f: typeof news): void => { news = f; };
// What each file says about its copies changes with every part that arrives. The lists are asked again for that, not more than once in a while.
let mark = -1, later: ReturnType<typeof setTimeout> | undefined;
function moved(s: State): void { const m = s.standing?.mark ?? -1; if (m === mark) return; mark = m; later ??= setTimeout(() => { later = undefined; if (now.sync?.state === 'working') nearer(); else again(); }, s.sync?.state === 'working' ? 2000 : 150); }

/** Runs a request and says what went wrong in words. Gives undefined then. */
export async function act<T = any>(op: string, o?: unknown, done?: string): Promise<T | undefined> {
  try { const r = await call<T>(op, o); if (done) toast(done); return (r ?? ({} as T)); }
  catch (e) { toast(zh((e as Error).message) ?? String(e), { tone: 'error' }); return undefined; }
}

// ---- What ended ----
// Behind the lock screen nothing says the name of a file, and a phone that was left shows a message to nobody. What
// ended then is kept, and said once the files are open in front of a person again.
interface News { /** What went wrong, by name. Nothing when all is well. */ bad?: string; /** Files went in. That is old news once all of them are safe at a place. */ went?: boolean; /** Files that were sent are safe. Among several things this is still said. */ safe?: boolean; say: () => void }
let kept: News[] = [];
export const unseen = (): boolean => veil.on || veil.shutting || (now.signedIn && !!now.locked) || (document.hidden && !!(globalThis as any).Capacitor?.isNativePlatform?.());
/** What is kept goes first, so the order stays. */
export function tell(n: News): void { if (n.safe) kept = kept.filter((x) => !x.went); if (unseen() || kept.length) kept.push(n); else n.say(); }
/** A phone has room for one message, so several become one of each kind, and what went wrong comes last and stays. */
export function sayKept(): void {
  if (unseen()) return; news(now); if (!kept.length) return; const l = kept, bad = l.filter((n) => n.bad), good = l.filter((n) => !n.bad); kept = [];
  if (good.length === 1) good[0].say(); else if (good.length) toast(good.some((n) => n.safe) ? tp(`${good.length} things were finished meanwhile. The files that were sent are safe.`, `期間搞掂咗 ${good.length} 樣嘢，送咗嘅檔案穩陣喇。`) : tp(`${good.length} things were finished meanwhile.`, `期間搞掂咗 ${good.length} 樣嘢。`), { timeout: 9000 });
  if (bad.length === 1) bad[0].say(); else if (bad.length) {
    const names = bad.slice(0, 3).map((n) => n.bad), more = bad.length - names.length; sound('error');
    toast(tp(`${bad.length} things need a look: ${names.join(', ')}${more ? ` and ${more} more` : ''}.`, `有 ${bad.length} 樣嘢要你睇吓：${names.join('、')}${more ? `，仲有 ${more} 樣` : ''}。`), { tone: 'error', timeout: 12_000, action: tp('Show it', '睇下'), onAction: () => { location.hash = '#/activity'; } });
  }
}
function ended(w: Job, old: Job | undefined): void {
  const wrong = (text: () => string) => tell({ bad: w.title, say: () => { sound('error'); toast(text(), { tone: 'error', timeout: 9000 }); } });
  if (w.state === 'failed' && old?.state !== 'failed') wrong(() => `${w.title}: ${zh(w.error) ?? ''}`);
  // Only the lock stops it at such a moment. Whoever presses Stop knows it already.
  if (w.state === 'stopped' && old?.state === 'paused' && unseen()) wrong(() => tp(`${w.title} was paused, and locking stopped it. Please start it again.`, `${w.title} 暫停咗，一鎖就停埋。請你再開始過。`));
  if (w.state === 'done' && old && old.state !== 'done' && w.kind === 'in') tell({ went: true, say: () => toast(w.items?.total === 1 ? tp(`${w.title} is locked on this device.`, `${w.title} 喺呢部機鎖好咗。`) : tp(`${w.items?.done ?? ''} files are locked on this device.`, `${w.items?.done ?? ''} 個檔案喺呢部機鎖好咗。`)) });
}

let synced = '';
/** Settings travel with the account, so every device looks the same. What belongs to one device stays there. */
const OWN = new Set(['openTabs', 'pinnedTabs', 'recentCommands', 'everOffered', 'closedTabs', 'onboarded', 'tourDone', 'lastCleanReminder', 'tidySince', 'tourStep', 'setupStep', 'workspace', 'locks', 'resets', 'fontScale', 'narrationVoiceEn', 'narrationVoiceYue']);
let taking = false;
const travelling = () => Object.fromEntries(Object.entries(settings.get()).filter(([k]) => !OWN.has(k)));
let timer: ReturnType<typeof setTimeout> | undefined;
/** Choices that have not reached the account yet, kept here so closing the app at once does not lose them. */
const WAITING = 'material-storage.settings.waiting';
function waiting(): string[] { try { const w = JSON.parse(localStorage.getItem(WAITING) ?? 'null'); return w && w.who === now.email && Array.isArray(w.keys) ? w.keys : []; } catch { return []; } }
function sendSettings(): void {
  if (!open() || taking) return;
  const mine: Record<string, unknown> = travelling(), s = JSON.stringify(mine); clearTimeout(timer);
  if (s === synced) { localStorage.removeItem(WAITING); return; }
  const theirs = JSON.parse(synced || '{}'), before = synced;
  localStorage.setItem(WAITING, JSON.stringify({ who: now.email, keys: Object.keys(mine).filter((k) => JSON.stringify(mine[k]) !== JSON.stringify(theirs[k])) }));
  timer = setTimeout(() => { synced = s; void call('settings', JSON.parse(s)).then(() => { if (synced === s && JSON.stringify(travelling()) === s) localStorage.removeItem(WAITING); }, () => { if (synced === s) synced = before; }); }, 2500);
}
function takeSettings(s: any): void {
  if (!s) { synced = ''; return; } if (JSON.stringify(s) === synced) return;
  const mine = new Set(waiting()), fresh = Object.fromEntries(Object.entries(s).filter(([k]) => !OWN.has(k) && !mine.has(k) && k in settings.get()));
  taking = true; try { settings.set(fresh as any); } finally { taking = false; }
  synced = JSON.stringify({ ...travelling(), ...Object.fromEntries([...mine].map((k) => [k, s[k]])) }); if (mine.size) sendSettings();
}

export function start(): void {
  on('state', (s) => { const was = now; now = s; known = true; if (open() && !(was.signedIn && !was.locked && !was.opening)) { slots.clear(); forgetDots(); takeSettings(s.settings); sendSettings(); } if (!s.signedIn) { slots.clear(); kept = []; } moved(s); news(s); workChanged(); const k = still(s); if (k === looks && s.sync?.state === 'working') progress(); else { looks = k; both(); } });
  on('dots', (m) => { if (hear(m)) again(); });
  on('files', () => { stamp++; both(); });
  on('settings', takeSettings);
  on('work', (l) => {
    for (const w of l) ended(w, work.find((x) => x.id === w.id));
    work = l; workChanged(); if (veil.on) redraw();
  });
  on('place', (r) => tell({ bad: r.ok ? undefined : tp('the new storage place', '新嘅儲存地方'), say: () => { if (r.ok) { sound('tada'); toast(tp('Connected. Your files are on their way.', '接駁好，啲檔案送緊去。')); } else { sound('error'); toast(zh(r.error?.message) ?? '', { tone: 'error', timeout: 9000 }); } } }));
  // What went out is not on this page, so it is said where it went.
  on('sent', (r) => { const path = String(r?.path ?? ''); if (!path) return; const name = path.split(/[\\/]/).pop()!, show = (globalThis as any).materialStorage?.storage?.show; tell({ say: () => toast(tp(`Saved: ${name}`, `存好：${name}`), { timeout: 9000, ...(show ? { action: tp('Show it', '睇下喺邊'), onAction: () => void show(path) } : {}) }) }); });
  on('checked', (r) => {
    const lost = r.lost ?? 0, again = r.bad - lost, unread = r.unread ?? 0, wrong = r.bad + unread, say = [
      again && tp(again === 1 ? 'One part did not open. It is being copied again.' : `${again} parts did not open. They are being copied again.`, `有 ${again} 份打唔開，而家重新抄緊。`),
      lost && tp(lost === 1 ? 'One part did not open, and no good copy of it was found.' : `${lost} parts did not open, and no good copy of them was found.`, `有 ${lost} 份打唔開，亦搵唔到好嘅副本。`),
      unread && tp(unread === 1 ? 'One part could not be checked, because its place did not answer.' : `${unread} parts could not be checked, because a place did not answer.`, `有 ${unread} 份檢查唔到，因為有地方冇回應。`)].filter(Boolean).join(' ');
    tell({ bad: wrong ? tp('the check of your files', '檢查檔案') : undefined, say: () => toast(say || tp('Every part is there and opens.', '每一份都喺度，亦都打得開。'), wrong ? { tone: 'error' } : {}) });
  });
  on('trouble', (e) => toast(zh(e.message) ?? e.message, { tone: 'error', timeout: 12_000 }));
  settings.subscribe(sendSettings);
  void call<State>('state').then((s) => { now = s; known = true; takeSettings(s.settings); return call<Job[]>('work'); }).then((l) => { work = l; workChanged(); both(); }).catch((e) => { known = true; toast(String(e.message), { tone: 'error' }); both(); });
}
