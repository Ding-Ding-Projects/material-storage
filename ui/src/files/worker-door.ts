// The way to the worker of a browser or a phone. Requests go out with a number, answers come back with it.
import type StorageWorker from './storage-worker?worker';
export async function open() {
  const { default: W } = (await import('./storage-worker?worker')) as { default: typeof StorageWorker }, w = new W(), waiting = new Map<number, (v: any) => void>(), ears = new Map<string, Set<(v: any) => void>>(); let n = 0;
  w.onmessage = (e: MessageEvent) => { const m = e.data; if (m.id) { waiting.get(m.id)?.(m.failed ? { failed: m.failed } : { value: m.value }); waiting.delete(m.id); } else if (m.save) void import('./save').then((s) => s.saved(m.save)); else for (const f of ears.get(m.news) ?? []) f(m.value); };
  return { call: (op: string, o?: unknown) => new Promise<any>((ok) => { waiting.set(++n, ok); w.postMessage({ id: n, op, o }); }), on: (name: string, fn: (v: any) => void) => { if (!ears.has(name)) ears.set(name, new Set()); ears.get(name)!.add(fn); return () => ears.get(name)!.delete(fn); } };
}
