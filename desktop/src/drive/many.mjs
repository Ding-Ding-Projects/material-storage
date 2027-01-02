// One letter on Windows, or one folder on Linux, for each drive that the person wants there. The first drive keeps what it always had.
import { createDrive } from './index.mjs';

/** `storage()` is the engine of the whole account, `label(id)` the name of a drive, or '' for the first one. */
export function createLetters({ storage, label, kv, dir, make = createDrive, ...rest }) {
  const all = new Map(); // id of a drive, '' for the first one -> its letter
  const first = (id) => !id || id === 'first' || id === storage()?.me?.vault, key = (id) => (first(id) ? '' : id), letters = () => new Set([...all.values()].map((d) => d.at?.[0]).filter(Boolean));
  const engine = (id) => { const s = storage(), e = id ? s?.of(id) : s; return e?.vault && e.me && !e.me.hold ? e : null; };
  function one(id) {
    const k = key(id); if (!all.has(k)) all.set(k, make({ ...rest, kv: k ? { get: (n) => kv.get(`${n} ${k}`), set: (n, v) => kv.set(`${n} ${k}`, v) } : kv, dir, id: k, label: () => (k ? label(k) : ''), taken: letters, vault: () => engine(k)?.vault ?? null, changed: () => engine(k)?.soon(1500) }));
    return all.get(k);
  }
  /** Which drives ever had one here, so that those that should come back do. */
  const note = async (k) => { const l = (await kv.get('letters')) ?? []; if (k && !l.includes(k)) await kv.set('letters', [...l, k]); };
  const OPS = ['drive.state', 'drive.on', 'drive.off', 'drive.auto', 'drive.raise'];
  return {
    at: (id) => one(id).at, on: (id) => !!all.get(key(id))?.at, get any() { return [...all.values()].some((d) => d.at); },
    async off(id) { await all.get(key(id))?.unmount(); }, async unmount() { for (const d of all.values()) await d.unmount(); },
    async again() { await one('').again(); for (const k of (await kv.get('letters')) ?? []) { if (!((await kv.get(`drive ${k}`)) ?? {}).auto) continue; try { await storage().open(k); await one(k).again(); } catch { /* it was set aside or removed */ } } },
    ops: Object.fromEntries(OPS.map((op) => [op, async ({ in: id, ...o } = {}) => { const k = key(id); if (op === 'drive.on' || op === 'drive.auto') { if (k) await storage().open(k); await note(k); } const r = await one(k).ops[op](o); return op === 'drive.state' ? { ...r, any: [...all.values()].some((d) => d.at) } : r; }])),
  };
}
