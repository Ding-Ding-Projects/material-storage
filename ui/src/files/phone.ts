// The phone's side of the app: the page asks the Storage plugin (phone/android and phone/ios) for what a page
// cannot do by itself. Only fetched inside the phone app.
import { tp } from '../i18n';
import { applyVocabulary } from '../vocab';
import { act, me, open as ready } from './state';
import { cover } from './auth';
import { askFolder } from './dialogs';
import { bringFiles } from './actions';
import { typeOf } from './save';
import { asking } from './starting';

const cap = (): any => (globalThis as any).Capacitor;
const ask = (what: string, o: object = {}): Promise<any> => cap().nativePromise('Storage', what, o);
const PIECE = 768 * 1024; // a multiple of three, so every piece is whole base64
export const base64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
/** Bytes of the page into a file of the phone, piece by piece, so a big one never has to fit in one message. */
export async function put(from: Blob | Uint8Array, net = false): Promise<string> {
  const id = crypto.randomUUID(), size = from instanceof Uint8Array ? from.length : from.size;
  for (let at = 0; at < size || !at; at += PIECE) await ask('append', { id, net, data: base64(from instanceof Uint8Array ? from.subarray(at, at + PIECE) : new Uint8Array(await from.slice(at, at + PIECE).arrayBuffer())) });
  return id;
}
const bytesOf = async (path: string, size: number): Promise<Blob> => (size ? (await fetch(cap().convertFileSrc(path))).blob() : new Blob([]));

/** The private vault has a part of its own on the phone: a key that only a face or a finger opens, and a cover over the list of open apps. */
export const vaultAsk = (what: 'about' | 'keep' | 'open' | 'drop' | 'cover' | 'seen', o: object = {}): Promise<any> => cap().nativePromise('Vault', what, o);
/** The files can open without knowing this, so an answer that does not come is not waited for. */
const inTime = async (what: string, p: Promise<any>): Promise<any> => { const done = asking(what); let t: ReturnType<typeof setTimeout>; const late = new Promise((ok) => { t = setTimeout(() => ok({}), 4000); }); try { return await Promise.race([p.catch(() => ({})), late]); } finally { clearTimeout(t!); done(); } };
export async function about(): Promise<{ kind: string; name: string; biometric: boolean; vault: string }> { const kind = cap().getPlatform(), [r, v] = await Promise.all([inTime('about', ask('about')), inTime('vault about', vaultAsk('about'))]); return { kind, name: r.name ?? (kind === 'ios' ? 'iPhone' : 'Android'), biometric: !!r.biometric, vault: String(v.way ?? '') }; }
const unbase64 = (s: string): Uint8Array => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };
/** Files of the app itself: written beside their name first, so a phone that switches off never leaves half of one. */
async function keep(op: string, o: any): Promise<unknown> {
  const { dir, name } = o;
  if (op === 'keep.list') return (await ask('keepList', { dir })).files;
  if (op === 'keep.drop') { await ask('keepDrop', { dir, name }); return undefined; }
  if (op === 'keep.write') {
    const from = `${name}.${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}.part`, b = o.bytes as Uint8Array;
    try { for (let at = 0; at < b.length || !at; at += PIECE) await ask('keepAppend', { dir, name: from, data: base64(b.subarray(at, at + PIECE)) }); await ask('keepMove', { dir, from, name }); } catch (e) { void ask('keepDrop', { dir, name: from }).catch(() => {}); throw e; }
    return undefined;
  }
  let at = o.from ?? 0; const first = await ask('keepRead', { dir, name, at, length: Math.min(PIECE, (o.to ?? Infinity) - at) }); if (first.missing) return null;
  const end = Math.min(o.to ?? Infinity, first.size), out = new Uint8Array(Math.max(0, end - at)); let r = first, n = 0;
  for (;;) { const b = unbase64(r.data); out.set(b.subarray(0, out.length - n), n); n += b.length; at += b.length; if (n >= out.length) return out.buffer; if (!b.length) throw new Error('The file changed while it was read.'); r = await ask('keepRead', { dir, name, at, length: Math.min(PIECE, end - at) }); }
}
/** Words that the phone itself shows never pass the page, so a person's own words are put in here. */
const spoken = (o: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, applyVocabulary(v)]));
const picker = (what: string, o: object = {}): Promise<any> => cap().nativePromise('Pick', what, o);
/** Bytes of a file that was picked, piece by piece, straight from where the phone has it. */
async function picked(op: string, o: any): Promise<unknown> {
  if (op === 'pick.open') return picker('open', { id: o.id });
  if (op === 'pick.close') return picker('close', { id: o.id });
  if (op === 'pick.done') return picker('done', { ids: o.ids });
  const out = new Uint8Array(o.to - o.from); let n = 0;
  while (n < out.length) { const b = unbase64((await picker('read', { id: o.id, at: o.from + n, length: Math.min(PIECE, out.length - n) })).data); if (!b.length) throw new Error('The file changed while it was read.'); out.set(b, n); n += b.length; }
  return out.buffer;
}
export interface Picked { id: string; name: string; path: string[]; size?: number }
/** The phone's own picker, where it has one that is better than the one of a page. Undefined when it has none. */
export async function pickHere(what: 'files' | 'folder' | 'photo' | 'photos' | 'only files'): Promise<Picked[] | undefined> {
  if (cap().getPlatform() !== 'ios' || !cap().isPluginAvailable?.('Pick')) return undefined;
  return (await picker('pick', { what: what === 'files' ? 'ask' : what === 'only files' ? 'files' : what === 'photo' ? 'camera' : what, words: spoken({ photos: tp('Photos and videos', '相同影片'), camera: tp('Take a photo or video', '影相或者拍片'), files: tp('Files', '檔案'), cancel: tp('Cancel', '取消') }) })).items;
}
type Answer = [{ value?: unknown; failed?: string }, Transferable[]];
/** What the worker needs from the phone. */
export async function answer(_n: number, op: string, o: any): Promise<Answer> {
  const done = asking(op);
  try {
    if (op === 'seal') return [{ value: (await ask('seal', o)).box }, []];
    if (op === 'open') return [{ value: (await ask('open', o)).text }, []];
    // The owner of the phone is asked here, and the key that opens the files lies behind the answer.
    if (op === 'guard.seal') return [{ value: (await ask('guardSeal', o)).box }, []];
    if (op.startsWith('guard.')) return [{ value: await ask({ 'guard.on': 'guardOn', 'guard.ask': 'ask', 'guard.open': 'guardOpen', 'guard.drop': 'guardDrop' }[op]!, o) }, []];
    if (op.startsWith('pick.')) { const v = await picked(op, o); return [{ value: v }, v instanceof ArrayBuffer ? [v] : []]; }
    if (op.startsWith('face.')) return [{ value: await vaultAsk(op.slice(5) as 'keep', { ...o, other: tp('Use the PIN or password', '用 PIN 或者密碼') }) }, []];
    if (op.startsWith('keep.')) { const v = await keep(op, o); return [{ value: v }, v instanceof ArrayBuffer ? [v] : []]; }
    if (op.startsWith('pve.')) { const r = await cap().nativePromise('Proxmox', op.slice(4), o.data ? { ...o, data: base64(o.data) } : o); for (const k of ['der', 'data']) if (r?.[k]) r[k] = unbase64(r[k]); return [{ value: r ?? {} }, r?.data ? [r.data.buffer] : []]; }
    if (op !== 'request') throw new Error('Unknown question.');
    const body = o.body ? await put(o.body, true) : undefined; let r: any;
    try { r = await ask('request', { url: o.url, method: o.method, headers: o.headers, body }); } finally { if (body) void ask('drop', { id: body }).catch(() => {}); }
    try { const b = await (await bytesOf(r.path, r.size)).arrayBuffer(); return [{ value: { status: r.status, headers: r.headers, body: b } }, [b]]; } finally { void ask('drop', { id: r.id }).catch(() => {}); }
  } catch (e) { return [{ failed: (e as Error).message || 'The phone could not do that.' }, []]; }
  finally { done(); }
}
/** A finished file: to another app, or to a place on the phone that the person picks. False when called off. */
export async function hand(name: string, blob: Blob, share: boolean): Promise<boolean> { const id = await put(blob), r = await ask(share ? 'share' : 'save', { id, name, type: typeOf(name) }); return (share ? r?.shared : r?.saved) !== false; } // Android cannot tell whether a share was called off, so it says nothing

/** Files that another app shared with this one. They wait until the files are open. */
let taking = false;
async function take(): Promise<void> {
  if (taking) return; taking = true;
  try {
    while (!ready() || cover()) await new Promise((r) => setTimeout(r, 500));
    const { files } = (await ask('shared')) as { files: { id: string; name: string; type?: string; path: string; size: number }[] }; if (!files.length) return;
    const to = await askFolder(files.length === 1 ? tp(`Keep ${files[0].name} in`, `將 ${files[0].name} 擺去`) : tp(`Keep ${files.length} files in`, `將 ${files.length} 個檔案擺去`), []);
    if (to) await bringFiles(to, await Promise.all(files.map(async (f) => new File([await bytesOf(f.path, f.size)], f.name, { type: f.type ?? typeOf(f.name) }))));
    // The worker reads the files while it locks them, so their copies go at the next start of the app.
    if (!to) for (const f of files) void ask('drop', { id: f.id }).catch(() => {});
  } finally { taking = false; }
}
export function start(): void {
  if (import.meta.env.VITE_TRY) void (import.meta.env.VITE_TRY === 'vault' ? import('./try-vault') : import('./try-phone')).then((x) => x.start());
  document.documentElement.dataset.phone = cap().getPlatform();
  void import('./away').then((a) => a.start());
  cap().addListener?.('Storage', 'arrived', () => void take()); void take();
  // The back button closes what is on top, then goes back a page, then leaves the app.
  cap().addListener?.('App', 'backButton', ({ canGoBack }: { canGoBack: boolean }) => {
    if (document.querySelector('[role=dialog], [role=alertdialog], [role=menu], dialog[open]')) { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return; }
    if (canGoBack && !/^#\/(home)?$/.test(location.hash || '#/')) history.back(); else void cap().nativePromise('App', 'minimizeApp', {});
  });
}
