// Opening with a face, a finger or the code of the phone: what this phone has, when it is asked, and what lies over the
// files while they lock. While somebody is signed in, nobody is asked by this alone. Only the sign-in screen of an account
// that was signed out here asks once by itself. A screen that the person locked has the button, and waits for a press.
import { redraw } from '../load';
import { closeLayers, layersBack, layersEnd } from '../layers';
import { tp } from '../i18n';
import { toast } from '../ui';
import { call, Kept, on } from './client';
import { act, jobsKnown, jobsNow, me, open, sayKept } from './state';
import { look as lookIdle, touched } from './idle';
import { veil } from './veil';

export type Way = 'face-id' | 'touch-id' | 'finger' | 'face' | 'both' | 'code';
/** `ready`: somebody can be asked at all. `denied`: Face ID is there, and this app may not use it. `shots`: covering the list of open apps also stops pictures of the screen. */
export interface Phone { way: Way; ready: boolean; denied: boolean; pad: boolean; apple: boolean; shots: boolean }
export type Why = '' | 'no' | 'cancel' | 'many' | 'gone' | 'new' | 'unkept' | 'none' | 'changed' | 'signin' | 'removed' | 'off';
/** After these only the password opens it, so there is no button that asks in vain. */
const FINAL: Why[] = ['gone', 'new', 'unkept', 'none', 'changed', 'signin', 'removed', 'off'];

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
const KEY = 'material-storage.face.v1';
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* no storage */ } };
export const faceOn = (): boolean => !!me().face;

// ---- Asking ----
let inside: boolean | undefined, was = false, hid = false, busy = false, quiet = 0, why: Why = '', asked = false, locking: Promise<unknown> | undefined, refused = false, gone = 0;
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

/** Can the phone be asked here? Only for somebody who turned it on, not without a code, and not for a key that no longer opens it. */
export const canAsk = (): boolean => isPhone() && !!phone?.ready && (!!keptNow() || faceOn()) && !FINAL.includes(why) && !keptNow()?.why;
async function opening(op: string, o: object, yet: () => boolean): Promise<void> {
  if (busy) return; busy = true; why = ''; redraw(); await locking;
  const r: { yes: boolean; why?: Why } = await call(op, { ...o, why: reason() }).catch(() => ({ yes: false }));
  if (r.yes) { touched(); veil.on = false; for (let i = 0; yet() && i < 40; i++) await wait(50); home(); } else why = r.why || 'no';
  rest(); if (why === 'none') void look(); redraw();
}
export const openWithFace = (): Promise<void> => opening('face.open', {}, () => !!me().locked);
/** The password opened it, or the files were open all along. */
export function lifted(): void { veil.on = false; why = ''; home(); redraw(); }

// ---- Signed out on this phone, and still here behind the face ----
let picked = '', other = false;
/** The account that the sign-in screen shows, unless another one is wanted. */
export const keptNow = (): Kept | undefined => { const l = (isPhone() && !me().signedIn && me().kept) || []; return other ? undefined : l.find((k) => k.vault === picked) ?? l[0]; };
export const pick = (vault: string): void => { other = false; picked = vault; why = ''; redraw(); };
export const useOther = (): void => { other = true; why = ''; redraw(); };
export const openKept = (): Promise<void> => { const k = keptNow(); asked = true; return k ? opening('kept.open', { vault: k.vault }, () => !me().signedIn) : Promise.resolve(); };
/** Once when the sign-in screen appears, after signing out or after a start. After a no, and when the app comes back, only the person asks again. */
export function askByItself(): void { if (asked || busy || document.hidden || !canAsk()) return; asked = true; queueMicrotask(() => void openKept()); }

export async function turnOn(): Promise<boolean> {
  if (busy) return false; busy = true; refused = false; redraw();
  const r: { yes: boolean } = await call('face.on', { why: reason() }).catch(() => ({ yes: false })); rest();
  if (r.yes) { write(KEY, 'on'); toast(tp('Turned on', '開咗')); } else { refused = true; void look(); }
  redraw(); return r.yes;
}
export async function turnOff(): Promise<void> { refused = false; if (await act('face.off')) write(KEY, 'off'); redraw(); }
export const notNow = (): void => { write(KEY, 'later'); refused = false; redraw(); };

// ---- The offer, once ----
let offered = false;
/** Open files, a phone that can, and no answer yet. It never lies over a dialog and never comes while work runs. */
export function offering(): boolean {
  if (!phone?.ready || !open() || faceOn() || read(KEY)) return (offered = false);
  if (!offered && (!jobsKnown() || jobsNow().some((w) => !w.ended) || document.querySelector('[role=dialog], [role=alertdialog], dialog[open], md-dialog[open], .f-viewer'))) return false;
  return (offered = true);
}

// ---- Locking, and covering while work still runs ----
/** Locking would stop this. With the cover on it goes on behind it, and the lock follows. What is paused does not go on, so it never keeps the key here, and neither does sending, which can take hours: it stops with the lock and goes on once the files are open again. */
export const working = (): boolean => jobsNow().some((w) => !w.ended && w.state !== 'paused');
/** Nothing that shows a file stays above the lock screen. What was being written in a file is saved first, and a dialog waits until the files are open again. */
export function shut(): void {
  if (locking) return; if (faceOn()) { veil.on = true; document.querySelectorAll('.toast-host > *').forEach((e) => e.remove()); }
  lock(() => (working() && veil.on ? undefined : call('lock'))); redraw();
}
/** While this runs nothing that was put aside comes back. It ends when this page has heard that the files are locked. A lock that failed leaves them open. */
function lock(f: () => unknown): Promise<unknown> {
  const run = async () => { await closeLayers(); const r = await f(); for (let i = 0; r && open() && i < 40; i++) await wait(50); };
  veil.shutting = true; return (locking = run().catch(() => {}).finally(() => { locking = undefined; veil.shutting = false; home(); redraw(); }));
}
const free = (): boolean => open() && !veil.on && !locking;
/** What was put aside for the lock screen comes back once the files are open, with what ended meanwhile. It is gone when nobody is signed in. */
export function home(): void { if (free()) { layersBack(); sayKept(); } else if (!me().signedIn) layersEnd(); }
/** Waits for open files in front of a person who is here, for what was picked while the app was away. False when nobody is signed in any more. */
export async function whenOpen(): Promise<boolean> { for (;;) { if (!me().signedIn) return false; if (free() && !gone && !hid) return true; await wait(100); } }
export async function lockNow(): Promise<void> { await locking; if (open()) await lock(() => act('lock')); }

// ---- Going away and coming back ----
export function left(): void { gone = Date.now(); }
/** Hidden while the phone asks or has just asked: that may be its own window, and only coming back can tell. */
export function leftAsking(): void { hid = true; }
export function returned(): void { if (hid && !gone && !asking()) gone = quiet; hid = false; }
export function back(): void { const long = gone && Date.now() - gone > 10_000; gone = 0; if (long && !FINAL.includes(why)) why = ''; void look(); home(); redraw(); }
// ---- The list of open apps ----
const HIDE = 'material-storage.cover.v1';
/** A choice of its own: it locks nothing. Until somebody chose, a newer Android hides it, as it always did there, and the others do not. */
export const hides = (): boolean => { const c = read(HIDE); return c ? c === 'on' : !!phone && !phone.apple && !phone.shots; };
export function setHides(on: boolean): void { write(HIDE, on ? 'on' : 'off'); void native('cover', { on }).catch(() => {}); redraw(); }
/** The phone holds its own cover over the app until the lock screen stands. */
export const uncovered = (): void => { if (isPhone()) setTimeout(() => void native('uncovered').catch(() => {}), 60); };

export function start(): void {
  if (!isPhone()) return; void look();
  // Without a choice an Android phone goes by its own version, so nothing is said to it.
  if (read(HIDE) || cap().getPlatform() === 'ios') void native('cover', { on: hides() }).catch(() => {});
  on('state', (s) => {
    if (!s.signedIn) { write(KEY, null); veil.on = offered = refused = false; if (inside) { picked = ''; why = ''; } }
    else if (s.locked) { veil.on = false; was = true; } else if (!s.opening && (was || !inside)) { was = asked = other = false; why = ''; }
    inside = s.signedIn;
  });
  // The last of the work is done behind the cover: now it locks.
  const done = () => { if (veil.on && !working()) lookIdle(); }; on('work', done); on('state', done);
  addEventListener('hashchange', () => { refused = false; });
}
