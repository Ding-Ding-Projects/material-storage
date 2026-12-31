// Radicle: a network of computers that pass repositories on to each other. Only the computer that made the
// repository can write to it, through its own node (desktop/src/radicle.mjs). Everything else reads it over
// https from the public servers. Nothing there can be deleted, so only starred files go, on top of the
// other copies, and never counted as one of them.
import { isName } from '../object.js';
import { PlaceError } from './memory.js';

export const SEEDS = ['https://iris.radicle.network', 'https://rosa.radicle.network'];
/** The servers hand out files of up to 4 MiB, so a part is kept in pieces below that. */
export const PIECE = 3 * 1024 * 1024;
export const MOST = 400_000_000;
export const isRid = (r) => /^rad:z[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(String(r));
export const pieces = (size) => Math.max(1, Math.ceil(size / PIECE));

/** The packs that hold something starred, or something inside a starred folder. */
export function starredPacks(tree) {
  const out = new Set(), add = (id) => { for (const c of tree.version(id)?.c ?? []) { const p = tree.where(c)[0]?.[0]; if (p) out.add(p); } };
  for (const x of tree.all()) if (x.star && !tree.inTrash(x.id)) for (const id of x.kind === 'file' ? [x.id] : tree.under(x.id)) if (!tree.inTrash(id)) add(id);
  return out;
}

export function radiclePlace({ rid, id = `radicle ${rid}`, seeds = SEEDS, fetch = (...a) => globalThis.fetch(...a), writer }) {
  if (!isRid(rid)) throw new PlaceError('That is not a Radicle repository.');
  let stamp, starred = new Set(), index;
  async function raw(path, { signal } = {}) {
    let missing = false, last;
    for (const s of seeds) try {
      const r = await fetch(`${s}/raw/${rid}/head/${path}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000), cache: 'no-store' });
      if (r.ok) return new Uint8Array(await r.arrayBuffer()); missing ||= r.status === 404; last = r.status;
    } catch (e) { signal?.throwIfAborted(); last = e; }
    throw missing ? new PlaceError('Radicle has nothing there.', { missing: true }) : new PlaceError('No Radicle server answers right now.', { again: true, cause: last });
  }
  const load = async (o) => (index = writer ? await writer.index() : JSON.parse(new TextDecoder().decode(await raw('index.json', o))).parts);
  return {
    id, kind: 'radicle', rid, web: `https://radicle.network/nodes/iris.radicle.network/${rid}`, extra: true, last: true, reads: !writer,
    takes(n, size, tree) { if (stamp !== tree.stamp) { stamp = tree.stamp; starred = starredPacks(tree); } return starred.has(n); },
    async list(o) { return new Map(Object.entries(await load(o)).filter(([n, s]) => isName(n) && Number.isSafeInteger(s) && s > 0)); },
    async get(name, from = 0, to = Infinity, o = {}) {
      if (!isName(name)) throw new PlaceError('That is not a name of ours.'); if (!index) await load(o);
      const size = index[name]; if (!size) throw new PlaceError('This part is not there.', { missing: true });
      const end = Math.min(to, size), out = new Uint8Array(Math.max(0, end - from));
      for (let i = Math.floor(from / PIECE); i * PIECE < end; i++) { const b = writer ? await writer.read(name, i) : await raw(`parts/${name}/${i}`, o), at = i * PIECE; if (b.length !== Math.min(PIECE, size - at)) throw new PlaceError('This part is damaged at Radicle.'); out.set(b.subarray(Math.max(0, from - at), Math.min(b.length, end - at)), Math.max(0, at - from)); }
      return out;
    },
    async put(name, bytes) { if (!writer) throw new PlaceError('Only the computer that connected Radicle can send there.', { only: true }); await writer.put(name, bytes); },
    async remove(name) { if (!writer) return false; await writer.remove(name); return true; },
    async readRecord(o) { try { return JSON.parse(new TextDecoder().decode(writer ? await writer.record() : await raw('record.json', o))); } catch (e) { if (e.missing) return null; throw e; } },
    async writeRecord(r) { if (writer) await writer.keepRecord(new TextEncoder().encode(JSON.stringify(r))); },
    /** Everything put there goes out in one step at the end, because each step is kept for good. */
    async settle(o) { await writer?.settle(o); },
  };
}
