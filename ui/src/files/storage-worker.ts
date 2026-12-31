// The part that keeps, locks and sends files, beside the page in a browser or on a phone.
// @ts-ignore plain JavaScript, shared by every app
import { createStorage, packError } from '../../../core/src/storage.js';
// @ts-ignore plain JavaScript, shared by every app
import { webPlatform } from '../../../core/src/platform/web.js';
// @ts-ignore plain JavaScript, shared by every app
import config from '../../../core/src/config.js';

const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
const agent = navigator.userAgent, os = /iPhone|iPad/.test(agent) ? 'iPhone' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac/.test(agent) ? 'Mac' : 'Linux';
const browser = /Firefox/.test(agent) ? 'Firefox' : /Edg\//.test(agent) ? 'Edge' : /Chrome/.test(agent) ? 'Chrome' : 'Safari';
const phone = new URL(self.location.href).searchParams.get('phone') ?? '';
/** A browser may not ask GitHub and Docker Hub everything itself. The host this page comes from hands those on. */
const far = /^https:\/\/(uploads\.github\.com\/|github\.com\/|registry-1\.docker\.io\/|auth\.docker\.io\/|hub\.docker\.com\/)/; let mine: any;
const viaHost = (input: any, o: RequestInit = {}): Promise<Response> => {
  const url = String(input), h = new Headers(o.headers), s = mine?.me?.session; if (!far.test(url) && !(url.startsWith('https://api.github.com/') && /octet-stream/.test(h.get('accept') ?? ''))) return fetch(url, o);
  if (s?.kind !== 'own' || new URL(s.base).origin !== self.location.origin) return Promise.reject(new TypeError('This page can reach that place only with an account at its own host.'));
  const was = h.get('authorization'); if (was) h.set('x-pass-authorization', was); h.set('authorization', `Bearer ${s.token}`); return fetch(`${self.location.origin}/api/v1/pass?to=${encodeURIComponent(url)}`, { ...o, headers: h });
};

const ready = (async () => {
  const platform = await webPlatform({ name: phone ? os : `${browser}, ${os}`, kind: phone || 'web', config, save: async (file: any) => post({ save: file }), load: async (what: string) => { if (what === '7z') { const [{ default: make }, { default: wasm }] = await Promise.all([import('7z-wasm'), import('7z-wasm/7zz.wasm?url')]); return (o: any) => (make as any)({ ...o, locateFile: () => wasm }); } throw new Error('This format is made in the desktop app.'); } });
  return (mine = await createStorage({ ...platform, fetch: /^https?:$/.test(self.location.protocol) && !phone ? viaHost : undefined } as any, { emit: (news: string, value: unknown) => post({ news, value }) }));
})();
self.onmessage = async (e: MessageEvent) => {
  const { id, op, o } = e.data;
  try { const value = await (await ready).call(op, o); if (value instanceof Uint8Array) { const b = value.byteOffset || value.byteLength !== value.buffer.byteLength ? value.slice() : value; post({ id, value: b }, [b.buffer]); } else post({ id, value }); }
  catch (x) { post({ id, failed: packError(x) }); }
};
post({ up: true });
