// The door between these windows and the program. Without the program (a browser, for the pictures and tests) a
// small stand-in answers, so every page can be looked at.
import { pretend } from './pretend';
const view = (globalThis as any).chrome?.webview, waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(), ears = new Map<string, Set<(v: any) => void>>(); let n = 0;
export const real = !!view;
const tell = (name: string, value: any) => { for (const f of ears.get(name) ?? []) f(value); };
// Bound only idempotent status reads. A stalled native reply must not keep
// every later refresh behind it. Never time out a transfer or a write here.
const ask = (what: string, o?: unknown, files?: File[]): Promise<any> => {
  if (!view) return pretend(what, o, tell);
  const id = ++n;
  const op = what === 'call' ? (o as { op?: string } | undefined)?.op : undefined;
  const timeout = op === 'drive.now' ? 20_000 : op === 'state' ? 60_000 : 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise((ok, no) => {
    waiting.set(id, { ok, no });
    if (timeout) timer = setTimeout(() => {
      waiting.delete(id);
      ok({ failed: { code: 'busy', message: 'The drive did not answer in time.' } });
    }, timeout);
    if (files?.length) view.postMessageWithAdditionalObjects({ id, what, o }, files);
    else view.postMessage({ id, what, o });
  }).finally(() => {
    clearTimeout(timer);
    waiting.delete(id);
  });
};
view?.addEventListener('message', ({ data: m }: any) => {
  if (m.news) { tell(m.news, m.value); return; }
  const w = waiting.get(m.id);
  if (!w) return;
  if (m.failed && !m.call) w.no(new Error(m.failed.message));
  else w.ok(m.call ? (m.failed ? { failed: m.failed } : { value: m.value }) : m.value);
});
export const on = (name: string, f: (v: any) => void): (() => void) => { if (!ears.has(name)) ears.set(name, new Set()); ears.get(name)!.add(f); return () => { ears.get(name)!.delete(f); }; };
const text64 = (b: ArrayBuffer): string => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
/** A request to the drive. Refusals come back as { failed }, as the screens of ui/ expect. */
export const storage = (op: string, o?: any): Promise<any> => { if (op === 'vpn.read' || op === 'vpn.add') o = { files: o.files.map(({ bytes, ...f }: any) => ({ ...f, ...(bytes ? { b64: text64(bytes) } : {}) })) }; const files = o?.from?.files as { file: File }[] | undefined; if (files) return ask('call', { op, o: { ...o, from: { paths: [] } } }, files.map((f) => f.file)); return ask('call', { op, o: o?.to?.downloads ? { ...o, to: { downloads: true } } : o }).then((r) => (op === 'read' && r?.value?.b64 !== undefined ? { value: Uint8Array.from(atob(r.value.b64), (c) => c.charCodeAt(0)) } : op === 'openLink' && r?.value?.bytes ? { value: { ...r.value, bytes: Uint8Array.from(atob(r.value.bytes), (c) => c.charCodeAt(0)) } } : r)); };
const host = (what: string) => (...a: any[]) => ask(what, a.length > 1 ? a : a[0]);
/** Setting up and taking away. */
export const setup = (o: unknown): Promise<any> => ask('setup', o);
(globalThis as any).materialStorage = {
  first: (globalThis as any).__first,
  window: { minimize: () => void ask('window', 'minimize'), maximize: () => void ask('window', 'maximize'), close: () => void ask('window', 'close') },
  storage: { call: storage, on, url: (id: string, version?: string, type?: string) => `https://files.drive/${encodeURIComponent(id)}?${new URLSearchParams({ ...(version ? { v: version } : {}), type: type ?? '' })}`, pickFolder: host('pickFolder'), outside: (id: string) => storage('drive.path', { id }).then((r) => storage('drive.open', { path: r.value?.path ?? '' })) },
  save: host('save'), computer: { now: host('computer') }, notice: { show: host('notice') }, told: { go: (f: (h: string) => void) => on('go', f), bringing: () => {} },
  tray: () => ask('tray'), updates: { status: host('updateStatus'), download: host('updateDownload'), cancel: host('updateCancel'), restart: host('updateRestart') },
  paths: { of: () => '', info: host('pathInfo'), browse: host('browse') }, vault: { available: async () => true, put: host('secretPut'), get: host('secretGet'), remove: host('secretRemove') },
  dataFolder: { path: host('dataFolder'), open: host('openDataFolder') }, schedule: { fetch: host('fetchText') }, accessibility: { screenReader: host('screenReader') },
};
