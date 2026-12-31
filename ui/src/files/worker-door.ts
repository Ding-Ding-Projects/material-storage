// The way to the worker of a browser or a phone. Nothing is asked before the worker says that it listens. Requests go out with a number, answers come back with it.
import type StorageWorker from './storage-worker?worker';
export async function open() {
  const { default: W } = (await import('./storage-worker?worker')) as { default: typeof StorageWorker }, w = new W(), waiting = new Map<number, (v: any) => void>(), ears = new Map<string, Set<(v: any) => void>>(); let n = 0, begin = () => {}; const up = new Promise<void>((ok) => { begin = ok; });
  w.onmessage = (e: MessageEvent) => { const m = e.data; if (m.up) begin(); else if (m.id) { waiting.get(m.id)?.(m.failed ? { failed: m.failed } : { value: m.value }); waiting.delete(m.id); } else if (m.save) void import('./save').then((s) => s.saved(m.save)); else for (const f of ears.get(m.news) ?? []) f(m.value); };
  // A worker that cannot start must not leave the page waiting without a word.
  w.onerror = (e) => { e.preventDefault(); for (const f of waiting.values()) f({ failed: { message: `This browser could not start the part that keeps the files. ${e.message ?? ''}`.trim() } }); waiting.clear(); begin(); console.error(e.message); };
  return { call: (op: string, o?: unknown) => new Promise<any>((ok) => { const id = ++n; waiting.set(id, ok); void up.then(() => w.postMessage({ id, op, o })); }), on: (name: string, fn: (v: any) => void) => { if (!ears.has(name)) ears.set(name, new Set()); ears.get(name)!.add(fn); return () => ears.get(name)!.delete(fn); } };
}
