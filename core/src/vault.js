// A vault: files go in, are cut, squeezed, locked and packed, and come out again. Everything is kept on
// this device first and then copied to the storage places, so nothing waits for the network.
import { b64, concat, text, utf8 } from './bytes.js';
import { Damaged, newId, vaultKeys } from './keys.js';
import { fits, isName, keyOf, MOST, newName, open, openRange, seal } from './object.js';
import { deflate, inflate } from './squeeze.js';
import { hash } from './sodium.js';
import { createTree, ROOT } from './tree.js';

const MIB = 1 << 20, SNAP_AFTER = 64, GRACE = 14 * 86_400_000;
export const cutFor = (size) => (size > 256 * MIB ? 4 * MIB - 16384 : MIB - 4096);
export const bytesSource = (b) => ({ size: b.length, read: async (from, to) => b.subarray(from, to) });
const badName = /[\u0000-\u001f\u007f/\\]/;
/** Names have to work on Windows too, because the vault can be a drive there. */
export function nameTrouble(name) {
  const n = String(name ?? '');
  if (!n.trim()) return 'A name is needed.';
  if (n === '.' || n === '..' || badName.test(n)) return 'A name cannot have / or \\ in it.';
  if (utf8(n).length > 240) return 'That name is too long.';
  return '';
}

export async function openVault({ vk, dev, local, places = [], copies = 2, now = Date.now, emit = () => {}, make = newName }) {
  const keys = vaultKeys(vk), tree = createTree(dev, now), seen = new Set(), sizes = new Map(), at = new Map(places.map((p) => [p.id, new Map()]));
  let seq = 0, snap = {}, ops = [], lists = 0, turn = Promise.resolve();
  const inLine = (work) => { const r = turn.then(work); turn = r.catch(() => {}); return r; };
  // Talking to the places takes long, so it has a line of its own. Files can be added and changed meanwhile.
  let talk = Promise.resolve();
  const talking = (work) => { const r = talk.then(work); talk = r.catch(() => {}); return r; };

  // ---- Lists of changes ----
  const lastOf = {}, missing = new Set(), madeBy = new Map(); // list -> [device, number]
  async function learn(name, bytes) {
    if (seen.has(name)) return;
    const list = JSON.parse(text(await inflate(open(keys.obj, name, bytes))));
    if (list.v !== 1) throw new Damaged('This storage was changed by a newer version of the app. Update this one.');
    for (const op of list.ops) tree.apply(op);
    seen.add(name); lists++;
    if (list.snap) for (const [d, n] of Object.entries(list.snap)) { snap[d] = Math.max(snap[d] ?? 0, n); lastOf[d] = Math.max(lastOf[d] ?? 0, n); if (d === dev) seq = Math.max(seq, n); }
    else { madeBy.set(name, [list.dev, list.seq]); lastOf[list.dev] = Math.max(lastOf[list.dev] ?? 0, list.seq); (got[list.dev] ??= new Set()).add(list.seq); if (list.dev === dev) seq = Math.max(seq, list.seq); }
  }
  const got = {};
  /** Numbers that were skipped: a place may be holding something back. */
  const holes = () => Object.entries(lastOf).flatMap(([d, n]) => { const out = []; for (let i = (snap[d] ?? 0) + 1; i <= n; i++) if (!got[d]?.has(i)) out.push(`${d} ${i}`); return out; });

  let wrote = []; // what the other windows of this app have not been told of
  async function store(name, bytes) { await local.put(name, bytes); sizes.set(name, bytes.length); here.add(name); if (local.tell) wrote.push([name, bytes.length]); }
  function tell() { if (wrote.length) local.tell?.(wrote); wrote = []; }
  /** Reads the lists another window of this app wrote into the same store since this one last looked. */
  const catchUp = async () => take(await local.list({ known: here }));
  /** Takes in names and sizes that are in the store by another hand. Only the lists among them have to be read. */
  async function take(have) {
    let more = false;
    // The contents it wrote count too, or what its lists name could not be read here.
    for (const [n, s] of have) if (n[0] !== 'l') { here.add(n); sizes.set(n, s); }
    for (const [n, s] of have) {
      if (n[0] !== 'l' || seen.has(n)) continue;
      // One that was tidied away or cannot be read is no reason to refuse a save.
      try { await learn(n, await local.get(n)); here.add(n); sizes.set(n, s); more = true; } catch { /* left for the next look */ }
    }
    // That window sends it to the places itself.
    if (more) emit({ type: 'changed', heard: true });
  }
  /** Where several windows share one store, they take turns. */
  const alone = (work) => (local.alone ? local.alone(work) : work());
  const here = new Set();
  /** Writes what changed as one list. Contents are always stored before the list that names them. */
  async function commit() {
    await flush();
    if (!ops.length) return null;
    const mine = ops; ops = [];
    const name = make('l');
    try { await store(name, seal(keys.obj, name, await deflate(utf8(JSON.stringify({ v: 1, dev, seq: seq + 1, ops: mine }))))); }
    catch (e) { ops = [...mine, ...ops]; throw e; }
    seq++; seen.add(name); madeBy.set(name, [dev, seq]); lists++; lastOf[dev] = seq; (got[dev] ??= new Set()).add(seq);
    tell();
    emit({ type: 'changed' });
    return name;
  }
  const op = (o) => { tree.apply(o); ops.push(o); };
  const set = (n, f, x) => op({ o: 'set', n, f, x, t: tree.tick() });
  /**
   * Makes the changes of one save to these items and writes them down. When they cannot be written down they are taken
   * back: the file then reads as it did before, and the next try finds the version it opened, not its own failed one.
   */
  async function record(ids, changes) {
    const back = tree.hold(ids), from = ops.length;
    changes();
    const made = ops.slice(from);
    try { await commit(); } catch (e) { if (made.some((o) => ops.includes(o))) { ops = ops.filter((o) => !made.includes(o)); back(); } throw e; }
  }

  // ---- Packs ----
  let pack = null; // { list, parts, size }
  const waiting = new Map(); // chunks in the pack that is being filled
  /** How many of the first parts go into the next object, so that little of it is filled with nothing. */
  function portion(parts) {
    const all = parts.reduce((n, p) => n + p.length, 0), whole = fits(all); if (whole <= MIB || whole - all <= all / 4) return parts.length;
    const size = whole / 2 - 8; let n = 0, k = 0; while (k < parts.length && n + parts[k].length <= size) n += parts[k++].length;
    return n >= size * 0.75 ? k : parts.length;
  }
  async function flush() {
    while (pack) {
      const p = pack, k = portion(p.parts), name = make('p'), mine = p.parts.slice(0, k), used = mine.reduce((n, x) => n + x.length, 0);
      pack = k < p.parts.length ? { parts: p.parts.slice(k), list: p.list.slice(k).map(([c, off, ...r]) => [c, off - used, ...r]), size: p.size - used } : null;
      try { await store(name, seal(keys.obj, name, concat(...mine))); } catch (e) { pack = p; throw e; }
      op({ o: 'pack', p: name, c: p.list.slice(0, k) }); for (const [c] of p.list.slice(0, k)) waiting.delete(c);
    }
  }
  /** Films, archives and disk images do not get smaller, and trying costs most of the time. A few samples of a large piece tell. */
  async function shrinks(plain) {
    if (plain.length < 4 * MIB) return true; const n = 16, s = 32 << 10, few = new Uint8Array(n * s), step = Math.floor((plain.length - s) / (n - 1));
    for (let i = 0; i < n; i++) few.set(plain.subarray(i * step, i * step + s), i * s);
    return (await deflate(few)).length <= few.length * 0.97;
  }
  async function putChunk(plain) {
    const id = b64(hash(16, keys.id, plain));
    if (waiting.has(id) || tree.where(id).some(([p]) => tree.idle(p) === undefined)) return id;
    const small = (await shrinks(plain)) ? await deflate(plain) : null, z = !!small && small.length <= plain.length * 0.97, body = z ? small : plain.slice();
    if (pack && pack.size + body.length > MOST) await flush();
    pack ??= { list: [], parts: [], size: 0 };
    pack.list.push([id, pack.size, body.length, plain.length, z ? 1 : 0]); pack.parts.push(body); pack.size += body.length; waiting.set(id, plain.length);
    return id;
  }
  /** Right after a start nobody has asked the places yet what they hold. A file that is opened then asks at once instead of failing. */
  const asked = new Map(), fill = (p, l) => { at.set(p.id, new Map([...l].filter(([n]) => isName(n)))); for (const [n, s] of at.get(p.id)) if (!sizes.has(n)) sizes.set(n, s); };
  async function lookFor(name) {
    if (sizes.has(name) && (here.has(name) || places.some((p) => at.get(p.id)?.has(name)))) return;
    let cause; await Promise.all(places.map((p) => { if (asked.get(p.id) === true) return; if (!asked.has(p.id)) asked.set(p.id, p.list().then((l) => { if (asked.get(p.id) !== true) { fill(p, l); asked.set(p.id, true); } }, (e) => { asked.delete(p.id); throw e; })); return asked.get(p.id).catch((e) => { cause = e; }); }));
    if (cause && !places.some((p) => at.get(p.id)?.has(name))) throw cause;
  }
  async function readObject(name, from, length) {
    await lookFor(name);
    const get = async (a, b) => {
      if (here.has(name)) try { return await local.get(name, a, b); } catch (e) { if (!e.missing) throw e; here.delete(name); }
      let last;
      for (const p of places) if (at.get(p.id)?.has(name)) try { return await p.get(name, a, b); } catch (e) { last = e; }
      throw last ?? Object.assign(new Error('No storage place has this part right now.'), { missing: true });
    };
    const size = sizes.get(name); if (!size) throw Object.assign(new Error('No storage place has this part right now.'), { missing: true });
    return from === undefined ? open(keys.obj, name, await get(0, size)) : openRange(keys.obj, name, size, from, length, get);
  }
  async function readChunk(id) {
    let last;
    for (const [p, off, len, plain, z] of tree.where(id)) try {
      const b = await readObject(p, off, len), out = z ? await inflate(b) : b;
      if (out.length !== plain || b64(hash(16, keys.id, out)) !== id) throw new Damaged();
      return out;
    } catch (e) { last = e; }
    throw last ?? new Damaged('A part of this file is missing.');
  }

  /** A list that a snapshot already holds need not be sent again. */
  const covered = (n) => { const m = madeBy.get(n); return !!m && m[1] <= (snap[m[0]] ?? 0); };
  /** Another device may have dropped a part that a file made here at the same time still needs. */
  async function heal() {
    const lost = [...tree.needed()].filter((c) => !tree.where(c).length && !waiting.has(c));
    if (!lost.length) return;
    const want = new Set(lost);
    for (const p of here) if (p[0] === 'p') { const inside = tree.packChunks(p).filter(([c]) => want.has(c)); for (const [c, off, len, , z] of inside) { const b = await openRange(keys.obj, p, sizes.get(p), off, len, (a, e) => local.get(p, a, e)); want.delete(c); await putChunk(z ? await inflate(b) : b.slice()); } }
    await commit();
  }

  // ---- What the apps call ----
  async function store1(source, { onPart, signal } = {}) {
    // A download may not say how large it is. Its end tells it then.
    if (source.size === null) { const cs = cutFor(300 * MIB), c = []; for (let n = 0; ; ) { signal?.throwIfAborted(); const b = await source.read(n, n + cs); if (b.length) c.push(await inLine(() => putChunk(b))); n += b.length; onPart?.(n); if (b.length < cs) return { cs, c, size: n }; } }
    const cs = cutFor(source.size), c = [], size = source.size;
    for (let i = 0; i < source.size; i += cs) { signal?.throwIfAborted(); const b = await source.read(i, Math.min(source.size, i + cs)); if (b.length !== Math.min(cs, source.size - i)) throw new Error('The file changed while it was read.'); c.push(await inLine(() => putChunk(b))); onPart?.(Math.min(source.size, i + cs), source.size); }
    return { cs, c, size };
  }
  const must = (id) => { const it = tree.item(id); if (!it) throw new Error('That is not there any more.'); return it; };
  const folder = (id) => { if (must(id).kind !== 'folder') throw new Error('That is not a folder.'); return id; };
  const named = (name) => { const t = nameTrouble(name); if (t) throw new Error(t); return String(name).normalize('NFC'); };
  const newNode = (parent, name, kind, n = newId()) => { set(n, 'kind', kind); set(n, 'name', name); if (parent !== ROOT) set(n, 'parent', parent); return n; };

  const vault = {
    tree, ROOT, keys,
    get places() { return places; },
    ready: null,
    /** Reads what is on this device. */
    async load() { for (const [n, s] of await local.list()) { sizes.set(n, s); here.add(n); } for (const n of [...here].filter((x) => x[0] === 'l')) await learn(n, await local.get(n)); return vault; },
    list: tree.list, item: tree.item, find: tree.find, versions: tree.versions,

    folder: (parent, name) => inLine(async () => { const id = newNode(folder(parent), named(name), 'folder'); await commit(); return id; }),
    /** Makes a chain of folders and gives the last one. Folders that are there are used. */
    folders: (parent, names) => inLine(async () => { let at = parent; for (const n of names) { const it = tree.named(at, n), have = it?.kind === 'folder' && !it.trash ? it : tree.list(at).find((x) => x.kind === 'folder' && x.name.toLowerCase() === n.normalize('NFC').toLowerCase()); at = have ? have.id : newNode(at, named(n), 'folder'); } await commit(); return at; }),
    add: async (parent, name, source, o = {}) => { folder(parent); const n = named(name), { cs, c, size } = await store1(source, o); return inLine(async () => { const p = folder(parent), id = newId(), v = newId(), put = () => { newNode(p, n, 'file', id); op({ o: 'ver', n: id, id: v, size, mtime: Math.round(o.mtime ?? now()), cs, c, t: tree.tick() }); set(id, 'cur', v); }; if (o.more) put(); else await record([id], put); return id; }); },
    /** Whether a file holds just these bytes already, so taking it in again would only make a second one of it. */
    async same(id, source) { const v = tree.version(id); if (!v || v.size !== source.size) return false; for (let i = 0, a = 0; a < v.size; i++, a += v.cs) if (b64(hash(16, keys.id, await source.read(a, Math.min(v.size, a + v.cs)))) !== v.c[i]) return false; return true; },
    /** After several add(…, { more: true }): writes them down together. */
    done: () => inLine(commit),
    write: async (id, source, o = {}) => { must(id); const { cs, c, size } = await store1(source, o); return inLine(async () => { must(id); const v = newId(), put = () => { op({ o: 'ver', n: id, id: v, size, mtime: Math.round(o.mtime ?? now()), cs, c, t: tree.tick() }); set(id, 'cur', v); }; if (o.more) put(); else await record([id], put); return v; }); },
    /**
     * A new version only if the file is still the one the writer opened. One that was changed, binned or removed in
     * the meantime is left as it is, and what was written goes into a second file beside it, so both are kept.
     */
    writeIf: async (id, base, name, source, o = {}) => {
      const other = named(name), { cs, c, size } = await store1(source, o);
      return inLine(() => alone(async () => {
        await catchUp();
        const it = tree.item(id), same = !!it && !it.trash && it.version === base, v = newId();
        let put = () => {}, n = id;
        if (!same) {
          const parent = it && !it.trash && !tree.inTrash(it.parent) ? it.parent : ROOT, taken = new Set(tree.list(parent).map((x) => x.name.toLowerCase()));
          const dot = other.lastIndexOf('.'), stem = dot > 0 ? other.slice(0, dot) : other, end = dot > 0 ? other.slice(dot) : '';
          let as = other; for (let i = 2; taken.has(as.toLowerCase()); i++) as = `${stem} (${i})${end}`;
          const to = folder(parent), made = (n = newId());
          put = () => newNode(to, as, 'file', made);
        }
        await record([n], () => { put(); op({ o: 'ver', n, id: v, size, mtime: Math.round(o.mtime ?? now()), cs, c, t: tree.tick() }); set(n, 'cur', v); });
        return { id: n, version: v, kept: !same };
      }));
    },
    rename: (id, name) => inLine(async () => { must(id); set(id, 'name', named(name)); await commit(); }),
    move: (ids, parent) => inLine(async () => { folder(parent); for (const id of [].concat(ids)) { must(id); if (id === parent || tree.under(id).includes(parent)) throw new Error('A folder cannot go into itself.'); set(id, 'parent', parent); } await commit(); }),
    copy: (id, parent, name) => inLine(async () => {
      const go = (from, to, as) => { const it = must(from), n = newNode(to, as ?? it.name, it.kind), v = it.kind === 'file' && tree.version(from); if (v) { const nv = newId(); op({ o: 'ver', n, id: nv, size: v.size, mtime: v.mtime, cs: v.cs, c: v.c, t: tree.tick() }); set(n, 'cur', nv); } return n; };
      const kids = tree.under(id), top = go(id, folder(parent), name), map = new Map([[id, top]]);
      for (const k of kids) if (!tree.inTrash(k)) { const p = map.get(tree.parentOf(k)); if (p) map.set(k, go(k, p)); }
      await commit(); return top;
    }),
    mark: (ids, field, value) => inLine(async () => { if (!['star', 'color', 'note', 'tags'].includes(field)) throw new Error('Unknown field.'); for (const id of [].concat(ids)) { must(id); set(id, field, value); } await commit(); }),
    trash: (ids, on = true) => inLine(async () => { for (const id of [].concat(ids)) { must(id); set(id, 'trash', on); } await commit(); }),
    bringBack: (id, ver) => inLine(async () => { if (!tree.version(id, ver)) throw new Error('That version is not there.'); set(id, 'cur', ver); await commit(); }),
    /** Gone for good, with everything inside. The parts nobody needs any more go with tidy(). */
    forget: (ids) => inLine(async () => { for (const id of [].concat(ids)) for (const n of [...tree.under(id), id]) op({ o: 'forget', n, t: tree.tick() }); await commit(); }),

    /**
     * Takes items away for good and lets go of every part that holds something of them. What other files need from such a
     * part is stored again first. The part itself goes with tidy(), after the same two weeks as always.
     */
    loosen: (ids) => inLine(async () => {
      const nodes = [...new Set([].concat(ids).flatMap((id) => [...tree.under(id), id]))], mine = new Set(nodes.flatMap((n) => tree.versions(n).flatMap((v) => v.c)));
      for (const n of nodes) op({ o: 'forget', n, t: tree.tick() });
      await commit(); const need = tree.needed(); let kept = 0;
      for (const p of tree.packs()) {
        const inside = tree.packChunks(p); if (tree.idle(p) !== undefined || !inside.some(([c]) => mine.has(c) && !need.has(c))) continue;
        // Read everything before the part is given up: one that cannot be read now stays as it is.
        const again = []; try { for (const [c] of inside) if (need.has(c) && !tree.where(c).some(([q]) => q !== p && tree.idle(q) === undefined)) again.push(await readChunk(c)); } catch { kept++; continue; }
        op({ o: 'idle', p, t: tree.tick() }); for (const b of again) await putChunk(b);
      }
      await commit(); return { kept };
    }),

    async read(id, from = 0, length = Infinity, ver) {
      const v = tree.version(id, ver); if (!v) { if (ver && tree.version(id)) throw new Error('That version is not there.'); return new Uint8Array(0); }
      const end = Math.min(v.size, from + length); if (from >= end) return new Uint8Array(0);
      const out = new Uint8Array(end - from), a = Math.floor(from / v.cs), b = Math.floor((end - 1) / v.cs);
      for (let i = a; i <= b; i++) { const c = await readChunk(v.c[i]), s = i * v.cs, x = Math.max(from, s), y = Math.min(end, s + c.length); out.set(c.subarray(x - s, y - s), x - from); }
      return out;
    },
    async* stream(id, ver) { const v = tree.version(id, ver); for (const c of v?.c ?? []) yield readChunk(c); },

    // ---- Storage places ----
    setPlaces(list, n = copies) { places = list; copies = n; for (const p of list) if (!at.has(p.id)) at.set(p.id, new Map()); },
    /** Which chunks of these files can be read from where they already lie, by someone who has neither the vault nor its key. Only an object
     *  with nothing in it but these very files counts, because its key opens all of it. Gives, for each file, one entry for each chunk. */
    lies(ids, has) {
      const mine = new Set(ids.flatMap((id) => tree.version(id)?.c ?? [])), clean = new Map(), good = (p) => { if (!clean.has(p)) clean.set(p, tree.idle(p) === undefined && tree.packChunks(p).every(([c]) => mine.has(c)) && has(p)); return clean.get(p); };
      return ids.map((id) => { const v = tree.version(id); let left = v.size; return v.c.map((c) => { const n = Math.min(v.cs, left); left -= n; const w = tree.where(c).find(([p]) => good(p)); return w ? { name: w[0], key: keyOf(keys.obj, w[0]), size: sizes.get(w[0]), off: w[1], len: w[2], plain: w[3], z: w[4] } : n; }); });
    },
    /** Where the parts of a file are: { place id: how many of its packs }, and how many there are. */
    whereIs(id) { const ps = new Set((tree.version(id)?.c ?? []).map((c) => tree.where(c)[0]?.[0]).filter(Boolean)), out = {}; for (const p of places) out[p.id] = [...ps].filter((x) => at.get(p.id).has(x)).length; return { packs: ps.size, places: out, here: [...ps].filter((x) => here.has(x)).length }; },
    /** How many parts are at no storage place that counts, as far as the places have said. */
    alone: () => { const firm = places.filter((p) => !p.extra); return tree.packs().filter((n) => !firm.some((p) => at.get(p.id).has(n))).length; },
    /** Whether any storage place has said what it holds since this was opened. */
    told: () => places.some((p) => asked.get(p.id) === true),
    /** Learns what another window wrote, before something is opened. Nothing to do where no other window shares the store. */
    fresh: async () => { if (local.alone) await inLine(() => alone(catchUp)); },
    /** Fetches what others changed and sends what is only here. One place that fails does not stop the rest. */
    sync: ({ signal, onPart = () => {} } = {}) => talking(async () => {
      await inLine(commit); await inLine(() => alone(catchUp));
      const errors = [], up = [];
      await Promise.all(places.map(async (p) => { try { fill(p, await p.list({ signal })); asked.set(p.id, true); up.push(p); } catch (e) { errors.push({ place: p.id, error: e }); } }));
      const news = new Map(); for (const p of up) for (const n of at.get(p.id).keys()) if (n[0] === 'l' && !seen.has(n)) news.set(n, [...(news.get(n) ?? []), p]);
      let changed = false;
      for (const [n, from] of news) { signal?.throwIfAborted(); let ok = false; for (const p of from) try { const b = await p.get(n, 0, sizes.get(n)); await inLine(async () => { await learn(n, b); await store(n, b); }); ok = changed = true; missing.delete(n); break; } catch (e) { errors.push({ place: p.id, error: e }); } if (!ok) missing.add(n); }
      if (changed) { tell(); emit({ type: 'changed' }); }
      await inLine(heal);
      // Contents first, then the lists that name them, so no other device ever sees a file without its parts.
      const packs = tree.packs(), known = [...seen], firm = up.filter((p) => !p.extra), have = (n) => firm.filter((p) => at.get(p.id).has(n)).length, jobs = [];
      for (const n of packs) { let need = Math.min(copies, firm.length) - have(n); if (need <= 0) continue; for (const p of [...firm].sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0))) if (need > 0 && !at.get(p.id).has(n) && (!p.takes || p.takes(n, sizes.get(n), tree))) { jobs.push([p, n]); need--; } }
      // A place on top of the copies takes what it likes, and never counts as one.
      for (const p of up) if (p.extra && !p.reads) for (const n of packs) if (!at.get(p.id).has(n) && p.takes(n, sizes.get(n), tree)) jobs.push([p, n]);
      const failed = new Set(); let done = 0;
      const send = async (p, n) => { signal?.throwIfAborted(); if (failed.has(p.id)) return false; try { const b = here.has(n) ? await local.get(n) : await fetchFrom(n); await p.put(n, b, { signal }); at.get(p.id).set(n, b.length); return true; } catch (e) { signal?.throwIfAborted(); errors.push({ place: p.id, part: n, error: e }); if (!e.only) failed.add(p.id); return false; } };
      const fetchFrom = async (n) => { for (const p of up) if (at.get(p.id).has(n)) try { return await p.get(n, 0, sizes.get(n)); } catch { /* the next one */ } throw Object.assign(new Error('No storage place has this part right now.'), { only: true }); };
      for (const [p, n] of jobs) { onPart({ done, total: jobs.length, place: p.id }); await send(p, n); done++; }
      const reach = (n) => places.some((p) => at.get(p.id).has(n));
      const safe = packs.every(reach);
      const whole = (p) => (p.extra ? packs.every((n) => at.get(p.id).has(n) || !p.takes(n, sizes.get(n), tree)) : safe);
      for (const p of up) if (whole(p) && !p.reads && !failed.has(p.id)) for (const n of known) if (!at.get(p.id).has(n) && here.has(n) && !covered(n)) await send(p, n);
      onPart({ done, total: jobs.length });
      return { errors, sent: done, changed, safe, holes: holes() };
    }),
    /** Joins many lists into one and removes parts nobody needs. Only when every place answers. */
    tidy: ({ force = false, grace = GRACE } = {}) => talking(() => inLine(async () => {
      await commit();
      if (holes().length || errorsIn()) return { done: false };
      const need = tree.needed(); let removed = 0;
      // First a part is only marked. It goes after two weeks, so a device that was away can still say it needs it.
      const free = tree.packs().filter((p) => !tree.packChunks(p).some(([c]) => need.has(c) && !tree.where(c).some(([q]) => q !== p && tree.idle(q) === undefined)));
      for (const p of free) if (tree.idle(p) === undefined) op({ o: 'idle', p, t: tree.tick() });
      const drop = places.some((p) => p.keepAll?.()) ? [] : free.filter((p) => now() - tree.idle(p) >= grace);
      for (const p of drop) op({ o: 'drop', p, t: tree.tick() });
      await commit();
      if (force || lists > SNAP_AFTER) {
        const old = [...seen], name = make('l'), body = await deflate(utf8(JSON.stringify({ v: 1, snap: { ...lastOf }, ops: tree.dump() })));
        if (body.length <= MOST) { const b = seal(keys.obj, name, body); await store(name, b); seen.add(name); snap = { ...lastOf }; for (const p of places) if (!p.reads) { await p.put(name, b); at.get(p.id).set(name, b.length); } for (const n of old) { for (const p of places) if (at.get(p.id).has(n) && await p.remove(n)) at.get(p.id).delete(n); await local.remove(n); here.delete(n); seen.delete(n); } lists = 1; }
      }
      for (const n of drop) { for (const p of places) if (at.get(p.id).has(n) && await p.remove(n)) { at.get(p.id).delete(n); removed++; } await local.remove(n); here.delete(n); }
      // A device that could not see a part at a place left it there when it gave it up.
      for (const p of places) if (!p.reads && !p.keepAll?.()) for (const n of [...at.get(p.id).keys()]) if (tree.gone(n) && await p.remove(n)) { at.get(p.id).delete(n); removed++; }
      return { done: true, dropped: drop.length, removed };
    })),
    /** Whether this is a part of these files, as far as their lists say. Everything that is not a part counts as one of ours. */
    ours: (name) => ours(name),
    /** Keeps a part on this device, so it opens without a connection. */
    async hold(name) { if (here.has(name)) return; await lookFor(name); for (const p of places) if (at.get(p.id).has(name)) { const b = await p.get(name, 0, sizes.get(name)); open(keys.obj, name, b); await store(name, b); return; } throw new Error('No storage place has this part right now.'); },
    holds: (place, name) => (place === 'here' ? here.has(name) : !!at.get(place)?.has(name)),
    /** What lies at a place, as it was seen last: [name, size], also parts that no list here names. */
    namesAt: (place) => new Map(at.get(place) ?? []),
    /** Somebody else put a part there, or took it away when it has no size. */
    met: (place, name, size) => { const l = at.get(place); if (size) l?.set(name, size); else l?.delete(name); },
    /** What is here and not at enough places yet, contents first, for somebody who sends it on without the key. */
    behind() {
      const firm = places.filter((p) => !p.extra && !p.reads), want = Math.min(copies, firm.length), have = (n) => firm.filter((p) => at.get(p.id).has(n)).length;
      return [...tree.packs().filter((n) => here.has(n) && have(n) < want), ...[...seen].filter((n) => here.has(n) && !covered(n) && have(n) < firm.length)];
    },
    /** Parts at a place that no list names and that do not open with this key: they belong to the private vault or to another drive, and only look like the others. `skip` knows some of them already. */
    async strangers(place, skip = () => false) {
      const p = places.find((x) => x.id === place) ?? place, l = at.get(p.id) ?? new Map(), known = new Set(tree.packs()), out = [];
      for (const [n, s] of l) if (n[0] === 'p' && !known.has(n) && !skip(n)) try { await openRange(keys.obj, n, s, 0, 1, (a, b) => p.get(n, a, b)); } catch (e) { if (e instanceof Damaged) out.push(n); else if (!e.missing) throw e; }
      return out;
    },
    /** Lets go of contents on this device that are safe elsewhere. Gives the bytes freed. */
    makeRoom: (keep = 0) => talking(() => inLine(async () => { let total = 0, freed = 0; const p = [...here].filter((n) => n[0] === 'p'); for (const n of p) total += sizes.get(n); for (const n of p) { if (total <= keep) break; const firm = places.filter((x) => !x.extra); if (firm.filter((x) => at.get(x.id).has(n)).length < Math.max(1, Math.min(copies, firm.length))) continue; await local.remove(n); here.delete(n); total -= sizes.get(n); freed += sizes.get(n); } return freed; })),
    /** Reads every part at every place again and says what does not open. */
    async verify({ onPart = () => {}, deep = true } = {}) { const bad = []; let i = 0; /* a part that no list here names belongs to something else of the same person, and this key does not open it */ const all = places.flatMap((p) => [...at.get(p.id).keys()].filter((n) => (n[0] === 'p' ? tree.knows(n) : n[0] === 'l')).map((n) => [p, n])); for (const [p, n] of all) { await onPart({ done: i++, total: all.length, place: p.id }); try { const b = await p.get(n, 0, deep ? sizes.get(n) : 24); if (deep) open(keys.obj, n, b); } catch (e) { bad.push({ place: p.id, part: n, error: e }); at.get(p.id).delete(n); } } return bad; },
    /** What lies there of these files. Parts of something else are not counted, so a number never tells that there is more. */
    usage() { const out = {}; for (const p of places) { let b = 0, n = 0; for (const [k, s] of at.get(p.id)) if (ours(k)) { b += s; n++; } out[p.id] = { bytes: b, parts: n }; } let b = 0; for (const n of here) b += sizes.get(n) ?? 0; return { places: out, here: { bytes: b, parts: here.size } }; },
  };
  const errorsIn = () => missing.size > 0, ours = (n) => n[0] !== 'p' || tree.knows(n);
  // What another window writes is taken in as it happens, after what is here already.
  local.hear?.((names) => void inLine(() => take(names)).catch(() => {}));
  return inLine(() => vault.load());
}
