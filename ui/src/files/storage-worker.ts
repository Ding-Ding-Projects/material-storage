// The part that keeps, locks and sends files, beside the page in a browser or on a phone.
// @ts-ignore plain JavaScript, shared by every app
import { packError } from '../../../core/src/storage.js';
// @ts-ignore plain JavaScript, shared by every app
import { createDrives } from '../../../core/src/drives.js';
// @ts-ignore plain JavaScript, shared by every app
import { webPlatform } from '../../../core/src/platform/web.js';
// @ts-ignore plain JavaScript, shared by every app
import { lookPicked, moveIn, phoneStore } from '../../../core/src/platform/phone.js';
// @ts-ignore plain JavaScript, shared by every app
import config from '../../../core/src/config.js';
// @ts-ignore plain JavaScript, shared by every app
import { linesHost, pinnedHost } from '../../../core/src/platform/pinned-host.js';
// @ts-ignore plain JavaScript, shared by every app
import { sshEngine } from '../../../core/src/ssh/engine.js';
import sshPack from '../../../core/src/ssh/ssh.pack?url';
// @ts-ignore plain JavaScript, shared by every app
import { freshPhone, linesPhone, pinnedPhone } from '../../../core/src/platform/pinned-phone.js';

const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
const agent = navigator.userAgent, os = /iPhone|iPad/.test(agent) ? 'iPhone' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac/.test(agent) ? 'Mac' : 'Linux';
const browser = /Firefox/.test(agent) ? 'Firefox' : /Edg\//.test(agent) ? 'Edge' : /Chrome/.test(agent) ? 'Chrome' : 'Safari';
/** Said by the page when this runs inside the phone app: which phone it is and what it can do. */
const told = /^phone (.*)$/.exec(self.name), about: { kind: string; name: string; biometric: boolean; vault?: string } | undefined = told ? JSON.parse(told[1]) : undefined, phone = about?.kind ?? '';
/** Asks the phone itself for something, through the page. */
let asked = 0; const open = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
const need = (op: string, o: unknown, move: Transferable[] = []) => new Promise<any>((ok, no) => { const n = ++asked; open.set(n, { ok, no }); post({ need: n, op, o }, move); });
/** The phone sends these requests itself, because the places refuse web pages. */
const viaPhone = async (input: any, o: RequestInit = {}): Promise<Response> => {
  const url = String(input), h = new Headers(o.headers); if (!far.test(url) && !/^http:/.test(url) && !(url.startsWith('https://api.github.com/') && /octet-stream/.test(h.get('accept') ?? ''))) return fetch(url, o);
  o.signal?.throwIfAborted(); const body = o.body === undefined || o.body === null ? undefined : new Uint8Array(await new Response(o.body).arrayBuffer());
  const work = need('request', { url, method: o.method ?? 'GET', headers: Object.fromEntries(h), body }, body ? [body.buffer] : []).catch((e) => { throw new TypeError(e.message); });
  const r = await (o.signal ? Promise.race([work, new Promise<never>((_, no) => o.signal!.addEventListener('abort', () => no(o.signal!.reason), { once: true }))]) : work);
  return new Response([101, 204, 205, 304].includes(r.status) ? null : r.body, { status: r.status, headers: r.headers });
};
/** A browser may not ask GitHub and Docker Hub everything itself. The host this page comes from hands those on. */
const far = /^https:\/\/(uploads\.github\.com\/|github\.com\/|registry-1\.docker\.io\/|auth\.docker\.io\/|hub\.docker\.com\/|quay\.io\/|[\w-]+\.s3\.hf\.co\/|huggingface\.co\/api\/)/; let mine: any;
const viaHost = (input: any, o: RequestInit = {}): Promise<Response> => {
  const url = String(input), h = new Headers(o.headers), s = mine?.me?.session; if (!far.test(url) && !(url.startsWith('https://api.github.com/') && /octet-stream/.test(h.get('accept') ?? ''))) return fetch(url, o);
  if (s?.kind !== 'own' || new URL(s.base).origin !== self.location.origin) return Promise.reject(new TypeError('This page can reach that place only with an account at its own host.'));
  const was = h.get('authorization'); if (was) h.set('x-pass-authorization', was); h.set('authorization', `Bearer ${s.token}`); return fetch(`${self.location.origin}/api/v1/pass?to=${encodeURIComponent(url)}`, { ...o, headers: h });
};

/** A Proxmox server can be reached from a browser only through a host of one's own that this page comes from. */
const ownHost = () => { const s = mine?.me?.session; return !phone && s?.kind === 'own' && new URL(s.base).origin === self.location.origin ? s : undefined; }, throughHost = pinnedHost({ session: ownHost }), once = freshPhone(need), throughPhone = phone ? pinnedPhone(need, once) : undefined, linesThere = phone ? linesPhone(need, once) : linesHost({ session: ownHost });
/** The files of a phone are files of the app. Should they not fit there yet, they stay in the page and the next start tries again. */
async function ownStore(): Promise<any> { const s = phoneStore((op: string, o: any) => need(op, o)); try { await moveIn(s); return s; } catch (e) { post({ news: 'trouble', value: packError(e) }); return undefined; } }
const ready = (async () => {
  const store = phone ? await ownStore() : undefined, platform = await webPlatform({ store, name: about?.name || (phone ? os : `${browser}, ${os}`), kind: phone || 'web', config, can: { share: !!phone, biometric: !!about?.biometric }, save: (file: any) => need('save', file) /* the page says whether it was saved */, load: async (what: string) => { if (what === '7z') { const [{ default: make }, { default: wasm }] = await Promise.all([import('7z-wasm'), import('7z-wasm/7zz.wasm?url')]); return (o: any) => (make as any)({ ...o, locateFile: () => wasm }); } throw new Error('This format is made in the desktop app.'); } });
  const picked = lookPicked((op: string, o: unknown) => need(op, o)), look = (from: any) => (from.picked ? picked(from.picked) : platform.look(from));
  // The phone keeps the key of the private vault behind a face or a finger.
  const vaultKey = about?.vault ? { face: Object.fromEntries(['keep', 'open', 'drop'].map((op) => [op, (o: unknown) => need(`face.${op}`, o)])) } : {};
  return (mine = await createDrives({ ...platform, look, ssh: () => sshEngine(() => fetch(sshPack)), ...vaultKey, get pinned() { return phone ? throughPhone : ownHost() ? throughHost : undefined; }, get lines() { return phone || ownHost() ? linesThere : undefined; }, ...(phone ? { secret: { put: (text: string) => need('seal', { text }), get: (box: string) => need('open', { box }) }, guard: Object.fromEntries(['on', 'ask', 'seal', 'open', 'drop'].map((op) => [op, (o: unknown) => need(`guard.${op}`, o ?? {})])) } : {}), fetch: phone ? viaPhone : /^https?:$/.test(self.location.protocol) ? viaHost : undefined } as any, { emit: (news: string, value: unknown) => post({ news, value }) }));
})();
self.onmessage = async (e: MessageEvent) => {
  if (e.data.answer) { const w = open.get(e.data.answer); open.delete(e.data.answer); if (e.data.failed) w?.no(new Error(e.data.failed)); else w?.ok(e.data.value); return; }
  const { id, op, o } = e.data;
  try { const value = await (await ready).call(op, o); if (value instanceof Uint8Array) { const b = value.byteOffset || value.byteLength !== value.buffer.byteLength ? value.slice() : value; post({ id, value: b }, [b.buffer]); } else post({ id, value }); }
  catch (x) { post({ id, failed: packError(x) }); }
};
post({ up: true });
