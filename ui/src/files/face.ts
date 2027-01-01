// Opening with a face, a finger or the code of the phone: what this phone has, when it is asked, and what lies over
// the files while nobody has answered yet. The engine keeps the keys and begins every start locked; this only asks.
import { redraw } from '../load';
import { closeLayers, layersBack, layersEnd } from '../layers';
import { tp } from '../i18n';
import { toast } from '../ui';
import { call, on } from './client';
import { act, jobsNow, me, open } from './state';
import { idleAfter, look as lookIdle, setIdle, touched } from './idle';
import { veil } from './veil';

export type Way = 'face-id' | 'touch-id' | 'finger' | 'face' | 'both' | 'code';
/** `ready`: somebody can be asked at all. `denied`: Face ID is there, and this app may not use it. `shots`: covering the list of open apps also stops pictures of the screen. */
export interface Phone { way: Way; ready: boolean; denied: boolean; pad: boolean; apple: boolean; shots: boolean }
type Why = '' | 'no' | 'cancel' | 'many' | 'gone' | 'unkept' | 'none';

const cap = (): any => (globalThis as any).Capacitor;
export const isPhone = (): boolean => !!cap()?.isNativePlatform?.();
const native = (what: string, o: object = {}): Promise<any> => cap().nativePromise('Storage', what, o);

let phone: Phone | undefined, known = false;
export const phoneNow = (): Phone | undefined => phone;
/** False until the phone said what it has, so that nothing else comes before the offer. */
export const faceKnown = (): boolean => known || !isPhone();
/** Asked again whenever the app comes back: a code may be gone, or Face ID allowed by now. */
export async function look(): Promise<void> {
  if (!isPhone()) return; const r = await native('about').catch(() => ({})), apple = cap().getPlatform() === 'ios', was = JSON.stringify(phone);
  phone = { way: ['face-id', 'touch-id', 'finger', 'face', 'both'].includes(r.way) ? r.way : 'code', ready: !!r.biometric, denied: !!r.denied, pad: !!r.pad, apple, shots: !!r.shots };
  known = true; if (JSON.stringify(phone) !== was) redraw();
}

// ---- Names, as [English, Hong Kong Cantonese] ----
type Words = readonly [string, string];
const NAMES: Record<Exclude<Way, 'code'>, Words> = { 'face-id': ['Face ID', 'Face ID'], 'touch-id': ['Touch ID', 'Touch ID'], finger: ['your fingerprint', '指紋'], face: ['your face', '面容'], both: ['your face or fingerprint', '面容或者指紋'] };
const codeOf = (p: Phone | undefined): Words => (!p?.apple ? ['the screen lock', '螢幕鎖'] : p.pad ? ['the iPad code', 'iPad 密碼'] : ['the iPhone code', 'iPhone 密碼']);
const nameOf = (p: Phone | undefined): Words => (!p || p.way === 'code' ? codeOf(p) : NAMES[p.way]);
/** A space stands only between Chinese and Latin letters. */
const close = (s: string): string => s.replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '$1');
/** Words around the name of what opens this phone: `{name}` and `{code}` stand for it. A sentence that begins with a name begins large. */
export function named(en: string, yue: string): string {
  const n = nameOf(phone), c = codeOf(phone), put = (s: string, i: 0 | 1) => s.replaceAll('{name}', n[i]).replaceAll('{code}', c[i]);
  return tp(put(en, 0).replace(/(^|[.?!] )([a-z])/g, (_, a, b) => a + b.toUpperCase()), close(put(yue, 1)));
}
export const byCode = (): boolean => !phone || phone.way === 'code';
export const faceIcon = (): string => (phone?.way === 'face-id' || phone?.way === 'face' || phone?.way === 'both' ? 'face' : phone?.way === 'touch-id' || phone?.way === 'finger' ? 'fingerprint' : phone?.apple ? 'phone_iphone' : 'phone_android');
export const openWith = (): string => named('Open with {name}', '用 {name} 打開');
const reason = () => tp('Open your files', '打開你啲檔案');

// ---- What the person chose, on this device alone ----
const KEY = 'material-storage.face.v1', BEFORE = 'material-storage.face.idle';
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* no storage */ } };
export const faceOn = (): boolean => !!me().face;
/** "Lock by itself" goes back to what it was before this was turned on. */
function giveBack(): void { const was = read(BEFORE); if (was !== null) { setIdle(Number(was)); write(BEFORE, null); } }

// ---- Asking ----
let was = false, hid = false, busy = false, quiet = 0, why: Why = '', asked = false, byHand = false, locking: Promise<unknown> | undefined, refused = false, gone = 0;
/** The window of the phone hides the page on some phones. That is not leaving the app. */
export const asking = (): boolean => busy || Date.now() < quiet;
export const busyNow = (): boolean => busy;
export const whyNot = (): Why => why;
export const wasRefused = (): boolean => refused;
/** When the app was left, or 0. */
export const awaySince = (): number => gone;
/** A page that is still hidden a second after the answer was left by the person. A phone may stop this clock, so coming back looks at it as well. */
const rest = (): void => { busy = false; quiet = Date.now() + 1000; setTimeout(() => { if (!asking() && !gone && document.hidden) gone = quiet; }, 1050); };
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });

/** Can the phone be asked here? Not without a code, and not for a key that it no longer has. */
export const canAsk = (): boolean => isPhone() && !!phone?.ready && why !== 'gone' && why !== 'unkept' && why !== 'none';
export async function openWithFace(): Promise<void> {
  if (busy) return; busy = asked = true; why = ''; redraw(); await locking;
  const r: { yes: boolean; why?: Why } = await call('face.open', { why: reason() }).catch(() => ({ yes: false }));
  if (r.yes) { touched(); veil.on = false; for (let i = 0; me().locked && i < 40; i++) await wait(50); if (!me().locked) asked = byHand = false; home(); } else why = r.why || 'no';
  rest(); if (why === 'none') void look(); redraw();
}
/** Once for each time the lock screen appears. After a no, only the person asks again. */
export function askByItself(): void {
  if (me().locked) was = true; if (!faceOn() || asked || byHand || busy || document.hidden || !canAsk()) return; asked = true; queueMicrotask(() => void openWithFace());
}
/** The password opened it, or the files were open all along: the next lock screen begins anew. */
export function lifted(): void { veil.on = false; asked = byHand = false; why = ''; home(); redraw(); }

export async function turnOn(): Promise<boolean> {
  if (busy) return false; busy = true; refused = false; redraw();
  const r: { yes: boolean } = await call('face.on', { why: reason() }).catch(() => ({ yes: false })); rest();
  if (r.yes) { write(KEY, 'on'); if (read(BEFORE) === null) write(BEFORE, String(idleAfter())); setIdle(-1); toast(tp('Turned on', '開咗')); } else { refused = true; void look(); }
  redraw(); return r.yes;
}
export async function turnOff(): Promise<void> { refused = false; if (await act('face.off')) { write(KEY, 'off'); giveBack(); } redraw(); }
export const notNow = (): void => { write(KEY, 'later'); refused = false; redraw(); };

// ---- The offer, once ----
let offered = false;
/** Open files, a phone that can, and no answer yet. It never lies over a dialog and never comes while work runs. */
export function offering(): boolean {
  if (!phone?.ready || !open() || faceOn() || read(KEY)) return (offered = false);
  if (!offered && (jobsNow().some((w) => !w.ended) || document.querySelector('[role=dialog], [role=alertdialog], dialog[open], md-dialog[open], .f-viewer'))) return false;
  return (offered = true);
}

// ---- Locking, and covering while work still runs ----
/** Locking would stop this. With the cover on it goes on behind it, and the lock follows. */
export const working = (): boolean => jobsNow().some((w) => !w.ended) || (faceOn() && me().sync?.state === 'working' && !!me().sync!.total);
/** Nothing that shows a file stays above the lock screen. What was being written in a file is saved first, and a dialog waits until the files are open again. */
export function shut(): void {
  if (locking) return; if (faceOn()) { veil.on = true; document.querySelectorAll('.toast-host > *').forEach((e) => e.remove()); }
  lock(() => (working() && veil.on ? undefined : call('lock'))); redraw();
}
/** While this runs nothing that was put aside comes back. It ends when this page has heard that the files are locked. A lock that failed leaves them open. */
function lock(f: () => unknown): Promise<unknown> {
  const run = async () => { await closeLayers(); const r = await f(); for (let i = 0; r && open() && i < 40; i++) await wait(50); };
  return (locking = run().catch(() => {}).finally(() => { locking = undefined; home(); redraw(); }));
}
const free = (): boolean => open() && !veil.on && !locking;
/** What was put aside for the lock screen comes back once the files are open, and is gone when nobody is signed in. */
export function home(): void { if (free()) layersBack(); else if (!me().signedIn) layersEnd(); }
/** Waits for open files in front of a person who is here, for what was picked while the app was away. False when nobody is signed in any more. */
export async function whenOpen(): Promise<boolean> { for (;;) { if (!me().signedIn) return false; if (free() && !gone && !hid) return true; await wait(100); } }
/** By hand: the phone is not asked before the person has gone away and come back. */
export async function lockNow(): Promise<void> { byHand = true; await locking; if (open()) await lock(() => act('lock')); }

// ---- Going away and coming back ----
export function left(): void { gone = Date.now(); }
/** Hidden while the phone asks or has just asked: that may be its own window, and only coming back can tell. */
export function leftAsking(): void { hid = true; }
export function returned(): void { if (hid && !gone && !asking()) gone = quiet; hid = false; }
export function back(): void { const long = gone && Date.now() - gone > 10_000; gone = 0; byHand = false; if (long) { asked = false; if (why !== 'gone' && why !== 'unkept') why = ''; } void look(); redraw(); }
/** The phone holds its own cover over the app until the lock screen stands. */
export const uncovered = (): void => { if (isPhone()) setTimeout(() => void native('uncovered').catch(() => {}), 60); };

export function start(): void {
  if (!isPhone()) return; void look(); let said: boolean | undefined;
  on('state', (s) => {
    if (!s.signedIn) { write(KEY, null); giveBack(); veil.on = offered = refused = asked = byHand = false; why = ''; }
    else if (s.locked) { veil.on = false; was = true; } else if (!s.opening && was) { was = asked = byHand = false; why = ''; }
    const now = !!s.face; if (now !== said) { said = now; void native('cover', { on: now }).catch(() => {}); }
  });
  // The last of the work is done behind the cover: now it locks.
  const done = () => { if (veil.on && !working()) lookIdle(); }; on('work', done); on('state', done);
  addEventListener('hashchange', () => { refused = false; });
}
