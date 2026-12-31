// What the screens know: the account, the open folder, the whole list of names for searching, and the
// work going on. It asks again only when something has changed.
import { redraw } from '../load';
import { redrawModals } from '../modal';
import { workChanged } from '../work-news';
import { zh } from '../cantonese';
import { settings } from '../settings';
import { tp } from '../i18n';
import { sound, toast } from '../ui';
import { call, Full, Item, Job, on, State, Place } from './client';

const nobody: State = { signedIn: false, device: { id: '', name: '', kind: '' }, can: {}, ready: {} };
let now: State = nobody, known = false, work: Job[] = [], stamp = 0;
export const me = (): State => now;
export const ready = (): boolean => known;
export const open = (): boolean => known && now.signedIn && !now.locked && !now.opening;
export const jobsNow = (): Job[] => work;
export const places = (): Place[] => now.places ?? [];
/** The places that hold a copy of every file and that this device reaches. Radicle only takes starred files. */
export const copyPlaces = (): Place[] => places().filter((p) => !p.off && !p.away && p.kind !== 'radicle');
export const stampNow = (): number => stamp;
const both = () => { redraw(); redrawModals(); };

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
export const shares = () => keep('shares', () => call<any[]>('shares'));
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
function sendSettings(): void { if (!open() || taking) return; const s = JSON.stringify(travelling()); if (s === synced) return; clearTimeout(timer); timer = setTimeout(() => { synced = s; void call('settings', JSON.parse(s)).catch(() => { synced = ''; }); }, 2500); }
function takeSettings(s: any): void { if (!s) { synced = ''; return; } const t = JSON.stringify(s); if (t === synced) return; const known2 = Object.fromEntries(Object.entries(s).filter(([k]) => !OWN.has(k) && k in settings.get())); taking = true; try { settings.set(known2 as any); } finally { taking = false; } synced = JSON.stringify(travelling()); }

export function start(): void {
  on('state', (s) => { const was = now; now = s; known = true; if (open() && !(was.signedIn && !was.locked && !was.opening)) { slots.clear(); takeSettings(s.settings); sendSettings(); } if (!s.signedIn) slots.clear(); workChanged(); both(); });
  on('files', () => { stamp++; both(); });
  on('settings', takeSettings);
  on('work', (l) => {
    for (const w of l) { const old = work.find((x) => x.id === w.id); if (w.state === 'failed' && old?.state !== 'failed') { sound('error'); toast(`${w.title}: ${zh(w.error) ?? ''}`, { tone: 'error', timeout: 9000 }); } if (w.state === 'done' && old && old.state !== 'done' && w.kind === 'in') toast(w.items?.total === 1 ? tp(`${w.title} is in your storage.`, `${w.title} 放咗入去。`) : tp(`${w.items?.done ?? ''} files are in your storage.`, `${w.items?.done ?? ''} 個檔案放咗入去。`)); }
    work = l; workChanged();
  });
  on('place', (r) => { if (r.ok) { sound('tada'); toast(tp('Connected. Your files are on their way.', '接駁好，啲檔案送緊去。')); } else { sound('error'); toast(zh(r.error?.message) ?? '', { tone: 'error', timeout: 9000 }); } });
  on('checked', (r) => toast(r.bad ? tp(r.bad === 1 ? 'One part did not open. It is being copied again.' : `${r.bad} parts did not open. They are being copied again.`, `有 ${r.bad} 份打唔開，而家重新抄緊。`) : tp('Every part is there and opens.', '每一份都喺度，亦都打得開。'), r.bad ? { tone: 'error' } : {}));
  on('trouble', (e) => toast(zh(e.message) ?? e.message, { tone: 'error', timeout: 12_000 }));
  settings.subscribe(sendSettings);
  void call<State>('state').then((s) => { now = s; known = true; takeSettings(s.settings); return call<Job[]>('work'); }).then((l) => { work = l; workChanged(); both(); }).catch((e) => { known = true; toast(String(e.message), { tone: 'error' }); both(); });
}
