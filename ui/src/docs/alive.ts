// Which safe copies belong to a document that is still open, here or in another window. Such a copy is the only one
// its words have, so nobody else may take it over. Only a copy whose window has gone is for the next one to recover.
import { call } from '../files/client';
import type { Draft } from './session';

const NAME = 'material-docs copy ', ANSWER = 300;
const here = new Map<string, () => void>(), ended = new Set<string>();
const locks = () => globalThis.navigator?.locks;

// A page over plain http has no locks: there the windows ask each other.
let line: BroadcastChannel | undefined;
function talk(): BroadcastChannel | undefined {
  if (line || typeof BroadcastChannel !== 'function') return line;
  line = new BroadcastChannel('material-docs copies');
  line.addEventListener('message', (e) => { const have = ((e as MessageEvent).data?.ask as string[] | undefined)?.filter((k) => here.has(k)); if (have?.length) line!.postMessage({ have }); });
  (line as unknown as { unref?: () => void }).unref?.();
  return line;
}

/** Says that a document is open and keeps its copy under this key. The browser ends it by itself when the window goes. */
export function claim(key: string): Promise<void> {
  if (here.has(key)) return Promise.resolve();
  ended.delete(key);
  return new Promise((ok) => {
    const open = new Promise<void>((end) => here.set(key, end)), l = locks();
    if (!l) { talk(); ok(); return; }
    l.request(NAME + key, () => { ok(); return open; }).catch(() => ok());
  });
}
/** The document was closed. At once for this window, where the same file may be opened again in the next moment. */
export function letGo(key: string): void { here.get(key)?.(); here.delete(key); ended.add(key); }

/** Those of these keys whose document is open somewhere. */
async function stillOpen(keys: string[]): Promise<Set<string>> {
  const out = new Set(keys.filter((k) => here.has(k))), ask = keys.filter((k) => !here.has(k) && !ended.has(k));
  if (!ask.length) return out;
  const l = locks();
  if (l) {
    const held = new Set((await l.query()).held?.map((x) => x.name));
    for (const k of ask) if (held.has(NAME + k)) out.add(k);
    return out;
  }
  const c = talk();
  if (!c) return out;
  const heard = (e: Event) => { for (const k of ((e as MessageEvent).data?.have as string[] | undefined) ?? []) if (ask.includes(k)) out.add(k); };
  c.addEventListener('message', heard);
  c.postMessage({ ask });
  await new Promise((ok) => setTimeout(ok, ANSWER));
  c.removeEventListener('message', heard);
  return out;
}

/** The safe copies left behind: those of a document that is still open somewhere are not for anyone else. */
export async function waiting(): Promise<Draft[]> {
  const all = await call<Draft[]>('draft.list'), list = Array.isArray(all) ? all : [], taken = await stillOpen(list.map((d) => d.key));
  return list.filter((d) => !taken.has(d.key));
}
