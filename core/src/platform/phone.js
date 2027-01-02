// Where a phone keeps the locked files and the app's own data: as files of the app itself. What a page keeps
// (IndexedDB and OPFS) may be cleared by the system when room runs low or the app was not opened for long, and
// for a file that is not at a storage place yet that would be the end.
//
// `ask` reaches the phone: keep.write { dir, name, bytes }, keep.read { dir, name, from, to } (null when it is
// not there), keep.list { dir } as [[name, size]], keep.drop { dir, name } or { dir }.
import { isName } from '../object.js';
import { PlaceError } from '../places/memory.js';
import { hash } from '../sodium.js';
import { fileParts, openBook, tableParts } from './web.js';

const text = new TextDecoder(), hex = (k) => [...hash(20, null, new TextEncoder().encode(k))].map((b) => b.toString(16).padStart(2, '0')).join('');
const plain = (e) => (/no room left/.test(e?.message) ? new PlaceError(e.message, { full: true, cause: e }) : e);
export function phoneStore(ask) {
  const say = (op, o) => ask(op, o).catch((e) => { throw plain(e); });
  // The name of an entry can hold an email, so the file is named after its hash and says inside what it is.
  const at = (k) => ({ dir: 'app', name: `${hex(k)}.json` });
  const kv = {
    async get(k) { const b = await say('keep.read', at(k)); return b ? JSON.parse(text.decode(b)).v : undefined; },
    set: (k, v) => say('keep.write', { ...at(k), bytes: new TextEncoder().encode(JSON.stringify({ k, v })) }),
    delete: (k) => say('keep.drop', at(k)),
    /** The names that begin with this. Each file says its name first, so the rest of it is not read. */
    async keys(start = '') {
      const out = []; for (const [name] of await say('keep.list', { dir: 'app' })) {
        const b = await say('keep.read', { dir: 'app', name, from: 0, to: 2000 }), k = b && /^\{"k":("(?:[^"\\]|\\.)*")/.exec(text.decode(b))?.[1]; if (k && JSON.parse(k).startsWith(start)) out.push(JSON.parse(k));
      } return out;
    },
  };
  const parts = (dir) => ({
    id: 'here', kind: 'phone',
    async list() { return new Map((await say('keep.list', { dir })).filter(([n]) => isName(n))); },
    put: (name, bytes) => say('keep.write', { dir, name, bytes }),
    async get(name, from = 0, to = Infinity) { const b = await say('keep.read', { dir, name, from, to: Number.isFinite(to) ? to : undefined }); if (!b) throw new PlaceError('This part is not there.', { missing: true }); return new Uint8Array(b); },
    async remove(name) { await say('keep.drop', { dir, name }); return true; },
    wipe: () => say('keep.drop', { dir }),
  });
  return { kv, parts, wipe: (dir) => say('keep.drop', { dir }) };
}
/** Brings over what an earlier version kept in the page. Nothing is removed there before everything has arrived. */
export async function moveIn(store, base = 'material-storage') {
  if (await store.kv.get('moved-in')) return false;
  const book = await openBook(base), entries = [];
  for (const k of await book.keys('app')) if (!/^size /.test(k) && k !== 'parts-kept-as') entries.push([k, await book.get('app', k)]);
  const vaults = [...new Set(entries.flatMap(([, v]) => [v?.vault, v?.record?.vault]).filter((v) => typeof v === 'string'))]; let count = 0;
  for (const v of vaults) {
    const to = store.parts(v), have = await to.list(), seen = new Set();
    for (const from of [tableParts(book, v), await fileParts(v).catch(() => null)]) if (from) for (const [n, size] of await from.list()) {
      seen.add(n); if (have.get(n) === size) continue; const b = await from.get(n); await to.put(n, b); count++;
    }
    const now = await to.list(); for (const n of seen) if (!now.has(n)) throw new Error('A part did not arrive.');
    for (const n of now.keys()) if (!seen.has(n)) await to.remove(n); // from an earlier try that did not end
  }
  // The account comes last: until it is there, the next start does all of this again.
  for (const [k, v] of [...entries.filter(([k]) => k !== 'me'), ...entries.filter(([k]) => k === 'me')]) await store.kv.set(k, v);
  await store.kv.set('moved-in', { at: Date.now(), parts: count });
  for (const v of vaults) await (await fileParts(v).catch(() => null))?.wipe();
  await book.clear('parts').catch(() => {}); await book.clear('app').catch(() => {}); book.db.close();
  return entries.length > 0;
}

/** What was picked with the phone's own picker. One is asked for after the other, two ahead, so the first is in while the last is still being made ready. */
export const lookPicked = (ask) => (picked) => ({
  files: picked.length, folders: 0, bytes: 0, title: picked.length === 1 ? picked[0].name : new Set(picked.map((p) => p.path?.[0] ?? '')).size === 1 && picked[0]?.path?.length ? picked[0].path[0] : `${picked.length} files`,
  end: () => ask('pick.done', { ids: picked.map((p) => p.id) }),
  entries: (async function* () {
    const ahead = new Map(), open = (i) => { if (i < picked.length && !ahead.has(i)) { const w = ask('pick.open', { id: picked[i].id }); w.catch(() => {}); ahead.set(i, w); } };
    try {
      for (let i = 0; i < picked.length; i++) {
        const { id, name, path = [] } = picked[i]; for (const n of [i, i + 1, i + 2]) open(n); let o;
        try { o = await ahead.get(i); } catch (e) { ahead.delete(i); yield { kind: 'file', path: [...path, name], trouble: e.message }; continue; }
        ahead.delete(i); yield { kind: 'file', path: [...path, name], mtime: o.mtime, source: { size: o.size, read: async (from, to) => new Uint8Array(await ask('pick.read', { id, from, to })), close: () => ask('pick.close', { id }) } };
      }
    } finally { for (const [i, w] of ahead) void w.then(() => ask('pick.close', { id: picked[i].id })).catch(() => {}); }
  })(),
});
