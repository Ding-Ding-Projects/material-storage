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
/** A server of the person's own passes parts on that a browser may not fetch from another site itself. */
const far = /^https:\/\/(release-assets\.githubusercontent\.com|github\.com\/[^/]+\/[^/]+\/releases\/download|uploads\.github\.com|github\.com\/login|registry-1\.docker\.io|auth\.docker\.io|hub\.docker\.com|[\w-]+\.cloudfront\.net|[\w.-]+\.r2\.cloudflarestorage\.com)/;
const viaHost = async (input: any, o?: RequestInit): Promise<Response> => { const url = String(input); return far.test(url) || (url.startsWith('https://api.github.com/') && /octet-stream/.test(String((o?.headers as any)?.accept ?? ''))) ? fetch(`${self.location.origin}/api/v1/pass?to=${encodeURIComponent(url)}`, o) : fetch(url, o); };

const ready = (async () => {
  const platform = await webPlatform({ name: phone ? os : `${browser}, ${os}`, kind: phone || 'web', config, save: async (file: any) => post({ save: file }), load: async (what: string) => { if (what === '7z') { const [{ default: make }, { default: wasm }] = await Promise.all([import('7z-wasm'), import('7z-wasm/7zz.wasm?url')]); return (o: any) => (make as any)({ ...o, locateFile: () => wasm }); } throw new Error('This format is made in the desktop app.'); } });
  return createStorage({ ...platform, fetch: /^https?:$/.test(self.location.protocol) && !phone ? viaHost : undefined } as any, { emit: (news: string, value: unknown) => post({ news, value }) });
})();
self.onmessage = async (e: MessageEvent) => {
  const { id, op, o } = e.data;
  try { const value = await (await ready).call(op, o); if (value instanceof Uint8Array) { const b = value.byteOffset || value.byteLength !== value.buffer.byteLength ? value.slice() : value; post({ id, value: b }, [b.buffer]); } else post({ id, value }); }
  catch (x) { post({ id, failed: packError(x) }); }
};
