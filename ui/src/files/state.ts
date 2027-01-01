// What the screens know: the account, the open folder, the whole list of names for searching, and the
// work going on. It asks again only when something has changed.
import { redraw } from '../load';
import { redrawModals } from '../modal';
import { workChanged } from '../work-news';
import { zh } from '../cantonese';
import { settings } from '../settings';
import { tp } from '../i18n';
import { keepNames } from '../vocab';
import { sound, toast } from '../ui';
import { call, Full, Item, Job, on, speakTo, State, Place } from './client';
import { driveColour } from '../theme';

const nobody: State = { signedIn: false, device: { id: '', name: '', kind: '' }, can: {}, ready: {} };
let now: State = nobody, known = false, work: Job[] = [], stamp = 0;
export const me = (): State => now;
export const ready = (): boolean => known;
export const open = (): boolean => known && now.signedIn && !now.locked && !now.opening;
export const jobsNow = (): Job[] => work;
// Keep the native kind for reconnects. Shared views use Telegram's existing name and icon.
export type DisplayPlace = Place & { storedKind?: 'telegramBot' };
export const botReady = (): boolean => !!now.ready.telegram && 'telegramBot' in now.ready && now.ready.telegramBot === true;
export const places = (): DisplayPlace[] => (now.places ?? []).map((p): DisplayPlace =>
  (p.kind as string) === 'telegramBot' ? { ...p, kind: 'telegram', storedKind: 'telegramBot' } : p);
/** The places that hold a copy of every file and that this device reaches are the others. */
/** Places that only ever take an extra copy. None of them counts as one of the copies. Radicle only takes starred files. */
export const EXTRA = ['radicle', 'huggingface', 'telegram', 'telegramBot'];
export const copyPlaces = (): Place[] => places().filter((p) => !p.off && !p.away && !EXTRA.includes(p.kind));
/** How the copies stand, said the same everywhere. Nothing counts as copied before a place has said that it is there. */
export function copyState(): 'none' | 'busy' | 'trouble' | 'check' | 'open' | 'done' {
  const y = now.sync; if (!copyPlaces().length) return 'none';
  return y?.state === 'working' && y.total ? 'busy' : y?.state === 'trouble' ? 'trouble' : y?.told === false ? 'check' : y?.open ? 'open' : 'done';
}
export const stampNow = (): number => stamp;
const watchers = new Set<() => void>();
/** Told whenever the account, the lock or the files may have changed. */
export const watch = (f: () => void): void => { watchers.add(f); };
const both = () => { for (const f of watchers) f(); redraw(); redrawModals(); };

// ---- Folders and lists: the last answer stays on screen until the newer one is there ----
/** Names belong to the person, so they are never said in other words. */
function nameAll(v: any): void { if (!v || typeof v !== 'object') return; const l = Array.isArray(v) ? v : [v, v.folder, v.item, ...(v.path ?? []), ...(v.items ?? [])]; keepNames(l.filter((x) => x?.id !== 'root').map((x) => x?.name ?? x?.title)); }
type Slot<T> = { value?: T; error?: Error; at: number; asking: boolean };
const slots = new Map<string, Slot<any>>();
export function keep<T>(key: string, ask: () => Promise<T>): Slot<T> {
  let s = slots.get(key) as Slot<T> | undefined;
  if (!s) { s = { at: -1, asking: false }; slots.set(key, s); if (slots.size > 60) for (const k of [...slots.keys()].slice(0, 20)) if (k !== key) slots.delete(k); }
  const slot = s;
  if (slot.at !== stamp && !slot.asking) {
    slot.asking = true; const asked = stamp;
    void Promise.resolve().then(ask).then((v) => { nameAll(v); slot.value = v; slot.error = undefined; }, (e: Error) => { slot.error = e; }).then(() => { slot.asking = false; slot.at = asked; both(); });
  }
  return slot;
}
/** A tab may still show a folder of another drive. Going there opens that drive. */
export const folder = (id: string) => keep(`folder ${id}`, () => call<{ folder: Item; path: { id: string; name: string }[]; items: Item[]; drive?: string }>('list', { id }).then((r) => { if (r.drive && now.drive && r.drive !== now.drive) void call('drives.show', { id: r.drive }); return r; }));
export const list = (what: 'recent' | 'starred' | 'bin' | 'twins') => keep(what, () => call<any[]>(what));
export const full = (id: string) => keep(`item ${id}`, () => call<Full | null>('item', { id }));
export const everything = () => keep('everything', () => call<{ items: Item[] }>('everything'));
export const folders = () => keep('folders', () => call<{ id: string; name: string; parent: string; color: string }[]>('folders'));
export const shares = () => keep('shares', () => call<any[]>('shares'));
/** Forgets what was asked about these files, and about the private vault. */
export const letGo = (which: (id: string) => boolean): void => { for (const k of [...slots.keys()]) if (/^nook/.test(k) || which(k.slice(k.indexOf(' ') + 1))) slots.delete(k); };
export const again = (): void => { stamp += 1e-6; both(); };

/** Runs a request and says what went wrong in words. Gives undefined then. */
export async function act<T = any>(op: string, o?: unknown, done?: string): Promise<T | undefined> {
  try { const r = await call<T>(op, o); if (done) toast(done); return (r ?? ({} as T)); }
  catch (e) { toast(zh((e as Error).message) ?? String(e), { tone: 'error' }); return undefined; }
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

/** What became of files that were added: how many are in, how many were here already, and which could not be read. */
function came(w: Job): void {
  const same = Number(w.more?.same ?? 0), bad = Number(w.more?.bad ?? 0), names = (w.more?.names ?? []) as { name: string; why: string }[], n = Math.max(0, (w.items?.done ?? 1) - same - bad);
  const words = [n === 1 && !same && !bad && (w.items?.total ?? 1) === 1 ? tp(`${w.title} is in your storage.`, `${w.title} 放咗入去。`) : n ? tp(n === 1 ? '1 file is in your storage.' : `${n} files are in your storage.`, `${n} 個檔案放咗入去。`) : '',
    same ? tp(same === 1 ? '1 was here already.' : `${same} were here already.`, `${same} 個本身已經喺度。`) : '', bad ? tp(bad === 1 ? `${names[0]?.name ?? '1 file'} could not be read.` : `${bad} could not be read.`, `${bad} 個讀唔到。`) : ''].filter(Boolean).join(' ');
  const vault = w.more?.way === 'nook';
  toast(vault && !bad ? tp('It is in the vault. The original stays where it was, on this device.', '入咗夾萬。原本嗰份仲喺呢部機原位。') : words, bad ? { tone: 'error', timeout: 15_000, ...(names.length ? { action: tp('See which', '睇下邊啲'), onAction: () => void import('./dialogs').then((d) => d.showUnread(names, bad)) } : {}) } : {});
}
let told = false;
/** Once: what a closed app cut short and only the person can pick again. */
function cutShort(): void {
  if (!now.cut?.length) { told = false; return; } if (told) return; told = true;
  const files = now.cut.reduce((n, c) => n + c.files, 0), done = now.cut.reduce((n, c) => n + c.done, 0); void call('bring.seen').catch(() => {});
  toast(tp(`The app was closed while ${files} files were being added. At least ${done} are in. Pick the same ones again: what is here already is left out.`, `加緊 ${files} 個檔案嗰陣程式閂咗，最少 ${done} 個已經入咗。再揀過同一批就得，已經喺度嗰啲會跳過。`), { timeout: 30_000 });
}

const SEED: Record<string, string> = { blue: '#2155cd', teal: '#006a67', green: '#00682e', amber: '#795900', orange: '#9a4600', red: '#b3261e', pink: '#a33a72', purple: '#6b43b5' };
/** Another drive is open: nothing of the last one stays on the screen, and the app takes the colour of this one. */
function atDrive(was?: string): void {
  speakTo((now.drives?.length ?? 0) > 1 ? now.drive ?? '' : ''); if (was !== undefined && was !== now.drive) { slots.clear(); stamp++; }
  driveColour(open() ? SEED[now.drives?.find((d) => d.id === now.drive)?.color ?? ''] ?? '' : '');
}
export function start(): void {
  on('drives', (l) => { keepNames(l.map((d) => d.name)); now = { ...now, drives: l }; atDrive(); workChanged(); both(); });
  on('state', (s) => { keepNames([...(s.devices ?? []), s.device].map((d) => d?.name)); const was = now; now = { ...s, drives: s.signedIn && !s.locked ? s.drives ?? was.drives : undefined }; atDrive(was.drive); known = true; cutShort(); if (open() && !(was.signedIn && !was.locked && !was.opening)) { slots.clear(); takeSettings(s.settings); sendSettings(); } if (!s.signedIn) slots.clear(); workChanged(); both(); });
  on('files', () => { stamp++; both(); });
  on('settings', takeSettings);
  on('work', (l) => {
    for (const w of l) { const old = work.find((x) => x.id === w.id); if (w.state === 'failed' && old?.state !== 'failed') { sound('error'); toast(`${w.title}: ${zh(w.error) ?? ''}`, { tone: 'error', timeout: 9000 }); } if (w.state === 'done' && old && old.state !== 'done' && w.kind === 'in') came(w); }
    work = l; workChanged();
  });
  on('place', (r) => { if (r.ok) { sound('tada'); toast(tp('Connected. Your files are on their way.', '接駁好，啲檔案送緊去。')); } else { sound('error'); toast(zh(r.error?.message) ?? '', { tone: 'error', timeout: 9000 }); } });
  // What went out is not on this page, so it is said where it went.
  on('sent', (r) => { const path = String(r?.path ?? ''); if (!path) return; const name = r.own ? tp('your copy', '你份副本') : path.split(/[\\/]/).pop()!, show = (globalThis as any).materialStorage?.storage?.show; toast(tp(`Saved: ${name}`, `存好：${name}`), { timeout: 9000, ...(show ? { action: tp('Show it', '睇下喺邊'), onAction: () => void show(path) } : {}) }); });
  on('checked', (r) => toast(r.bad ? tp(r.bad === 1 ? 'One part did not open. It is being copied again.' : `${r.bad} parts did not open. They are being copied again.`, `有 ${r.bad} 份打唔開，而家重新抄緊。`) : tp('Every part is there and opens.', '每一份都喺度，亦都打得開。'), r.bad ? { tone: 'error' } : {}));
  on('trouble', (e) => toast(zh(e.message) ?? e.message, { tone: 'error', timeout: 12_000 }));
  settings.subscribe(sendSettings);
  void call<State>('state').then((s) => { now = s; atDrive(); known = true; takeSettings(s.settings); return call<Job[]>('work'); }).then((l) => { work = l; workChanged(); both(); }).catch((e) => { known = true; toast(String(e.message), { tone: 'error' }); both(); });
}
