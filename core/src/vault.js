// A vault: files go in, are cut, squeezed, locked and packed, and come out again. Everything is kept on
// this device first and then copied to the storage places, so nothing waits for the network.
import { b64, concat, text, utf8 } from './bytes.js';
import { Damaged, newId, vaultKeys } from './keys.js';
import { fits, isName, keyOf, MOST, newName, open, openRange, seal, sealedSize, sound } from './object.js';
import { PlaceError } from './places/memory.js';
import { deflate, inflate } from './squeeze.js';
import { hash } from './sodium.js';
import { createTree, ROOT } from './tree.js';

const MIB = 1 << 20, SNAP_AFTER = 64, SNAP_SOON = 16, GRACE = 14 * 86_400_000, HOUR = 3_600_000;
/** Small files are put together into parts of up to this size before they go out. ROOM: how much is held in memory to be sent at one time. */
export const FULL = 16 * MIB - 8; const ROOM = 80 * MIB, OPEN = 512 << 10;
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

/** `book` keeps what was found damaged at the places, also over a start: { read() -> { place: [names] }, change(place, name, on), owed }.
 *  `mark`: { get(), set(n) } keeps the number of the last list of this device that was offered to a place, also over a start.
 *  `owed`: a Map of what could not be written down yet. Whoever opens the vault again hands it in again, so none of that is forgotten. */
export async function openVault({ vk, dev, local, places = [], copies = 2, now = Date.now, emit = () => {}, book, mark, make = newName }) {
  const keys = vaultKeys(vk), tree = createTree(dev, now), seen = new Set(), sizes = new Map(), at = new Map();
  let seq = 0, snap = {}, ops = [], lists = 0, turn = Promise.resolve();
  const inLine = (work) => { const r = turn.then(work); turn = r.catch(() => {}); return r; };
  // Talking to the places takes long, so it has a line of its own. Files can be added and changed meanwhile.
  let talk = Promise.resolve();
  const talking = (work) => { const r = talk.then(work); talk = r.catch(() => {}); return r; };

  // ---- What is known about the places ----
  // A file is safe at a place only when its parts are there and so are the lists that name them: without the lists nobody
  // could find it again. So it is remembered which list names what. `marks` counts every change of what is known.
  const names = new Map(), fresh = new Set(), when = new Map(), bad = new Map(), out = new Map(), plans = new Map(), stalled = new Map(); let marks = 0, busy = null, moving = false;
  // Each round has a number. `heard` says in which round a place last told what it holds, and `silent` holds the ones that were asked and have not answered yet.
  let rounds = 0; const heard = new Map(), silent = new Set();
  const keyIn = (o) => (o.o === 'pack' ? o.p : o.o === 'ver' ? `v ${o.id}` : o.o === 'set' && o.f === 'kind' ? `k ${o.n}` : '');
  const note = (list, ops) => { for (const o of ops) { const k = keyIn(o); if (!k) continue; const l = names.get(k); if (l) l.add(list); else names.set(k, new Set([list])); } marks++; };
  /** Which parts a version needs is worked out once. Only a part that holds a known piece a second time, or one that goes, changes that. */
  const took = (o) => { tree.apply(o); if (o.o === 'pack') measure(o.p); if (o.o === 'drop' || (o.o === 'pack' && o.c?.some(([c]) => tree.where(c).length > 1))) plans.clear(); };
  // What is known about a place ends when it leaves the list. One that comes back later under the same name may hold nothing by then, so it is
  // asked anew, and a round that still talks to the old one changes nothing of what is known about the new one.
  const terms = new Map(), termOf = new WeakMap(), asked = new Map(), current = (p) => terms.has(p.id) && termOf.get(p) === terms.get(p.id), has = (p, n) => current(p) && at.get(p.id).has(n), gone = (p, n) => { if (current(p)) at.get(p.id).delete(n); };
  // A place that rests is not asked, but what it held when it began to rest is remembered: a part that is missing may lie there.
  let resting = []; const kept = new Map();
  /** The resting place that has this part, or the one that may have it when nobody knows. Nothing when a place in use has it. */
  const restWith = (n) => { if (places.some((p) => has(p, n))) return undefined; const r = resting.find((p) => kept.get(p.id)?.has(n)); if (r) return { place: r.id, sure: true }; const m = resting.find((p) => !p.extra); return m && { place: m.id, sure: false }; };
  const whyOf = (place, error, part) => { const rest = error.code === 'lacks' ? restWith(part) : undefined; return { place, error, ...(rest ? { rest } : {}) }; };
  function usePlaces(list, rest = []) {
    resting = rest; for (const { id } of rest) if (terms.has(id) && !list.some((p) => p.id === id)) kept.set(id, new Set(at.get(id).keys())); for (const id of [...kept.keys()]) if (!rest.some((p) => p.id === id)) kept.delete(id);
    // A part that no place had may be at one that is used from now on.
    if (list.some((p) => !terms.has(p.id))) for (const m of bad.values()) for (const [n, e] of m) if (e.code === 'lacks') m.delete(n);
    for (const id of [...terms.keys()]) if (!list.some((p) => p.id === id)) { for (const m of [terms, at, asked, when, bad, out, heard]) m.delete(id); silent.delete(id); }
    for (const [n, id] of stalled) if (!list.some((p) => p.id === id)) stalled.delete(n);
    for (const p of list) { if (!terms.has(p.id)) { terms.set(p.id, {}); at.set(p.id, new Map()); } termOf.set(p, terms.get(p.id)); } places = list; marks++;
  }
  // ---- Parts that are damaged at a place ----
  // A place goes on naming a part that does not open or that was cut short. Such a part counts as missing there, whatever the place says,
  // until it was sent again and read back. That a list leaves it out is not enough: lists of a registry are late, and the bad one may be named
  // again. It is written down, so a start does not turn it into a good one.
  const doubts = new Map(); let writing = Promise.resolve(), written = 0; // place -> Map(name -> { n, at }): how often it was tried to mend it, and when last
  const worn = (p, n) => doubts.get(p.id)?.get(n);
  // Writing it down can fail, such as on a full disk. Then it stays owed: it counts all the same, and is tried again each time the book is used.
  const owed = book?.owed ?? new Map(), write = (id, n, on) => { marks++; written++; if (book) { owed.set(`${id}\n${n}`, { id, n, on }); later(); } }; let queued = false;
  async function noteDown() { for (const wait of [40, 250, 0]) try { for (const [k, x] of owed) { await book.change(x.id, x.n, x.on); if (owed.get(k) === x) owed.delete(k); } return; } catch { if (wait) await new Promise((ok) => setTimeout(ok, wait)); } }
  function later() { if (queued) return; queued = true; writing = writing.then(() => { queued = false; return noteDown(); }); }
  const doubt = (p, n) => { if (!current(p)) return; gone(p, n); if (worn(p, n)) return; (doubts.get(p.id) ?? doubts.set(p.id, new Map()).get(p.id)).set(n, { n: 0, at: 0 }); write(p.id, n, true); };
  const forgive = (p, n) => { if (doubts.get(p.id)?.delete(n)) write(p.id, n, false); };
  /** What is written down, also by another window, and what is still owed. False when the book cannot be read. */
  async function recall() { if (!book) return true; let l, n; if (owed.size) later(); do { await writing; n = written; l = await book.read().catch(() => null); } while (n !== written); if (!l) return false; for (const { id, n, on } of owed.values()) { const s = new Set(l[id] ?? []); if (on) s.add(n); else s.delete(n); l = { ...l, [id]: [...s] }; } for (const id of doubts.keys()) if (!l[id]) doubts.delete(id); for (const [id, names] of Object.entries(l)) { const was = doubts.get(id); doubts.set(id, new Map(names.map((n) => [n, was?.get(n) ?? { n: 0, at: 0 }]))); for (const n of names) if (at.get(id)?.delete(n)) marks++; } return true; }
  const opens = (n, b) => sound(keys.obj, n, b);
  // ---- Parts that are damaged on this device ----
  // A disk can spoil a part before it was ever sent. Such a part never goes out as a good one. When another place has a good copy, that one
  // takes its place here. Otherwise what still opens of it is packed anew, and a file that needs the rest is named. Part -> the pieces in it that do not open.
  const hurt = new Map(), mine = (n) => here.has(n) && !hurt.has(n), spoil = (n) => { if (!hurt.has(n)) { hurt.set(n, new Set()); marks++; } };
  /** As far as anybody can tell there is no good one any more: none here, and none at a place that could be asked. */
  const ruined = (n) => !mine(n) && !places.some((p) => has(p, n) || (!p.extra && !knows(p))) && !(hurt.has(n) ? restWith(n)?.sure : restWith(n));
  /** The part as it lies here, when all of it opens. */
  async function fromHere(n) {
    let b; try { b = await local.get(n); } catch (e) { if (e.missing) { here.delete(n); hurt.delete(n); marks++; return undefined; } throw Object.assign(new Error('A part could not be read on this device.'), { only: true, again: true, here: true, code: 'unread', cause: e }); }
    if (b.length === sizes.get(n) && await opens(n, b)) return b; spoil(n); return undefined;
  }
  /** Packs what still opens of the damaged parts anew. A part that no file needs after that goes. True when something new has to be sent. */
  async function salvage() {
    const all = [...hurt].filter(([n]) => n[0] === 'p' && here.has(n) && ruined(n)); if (!all.length) return false; const need = tree.needed(), over = []; let some = false;
    for (const [n, dead] of all) {
      let stuck = false;
      for (const [c, off, len, , z] of tree.packChunks(n)) {
        if (!need.has(c) || waiting.has(c) || tree.where(c).some(([p]) => p !== n && tree.idle(p) === undefined && !ruined(p))) continue;
        if (!dead.has(c)) try { const b = await openRange(keys.obj, n, sizes.get(n), off, len, (a, e) => local.get(n, a, e)); await putChunk(z ? await inflate(b) : b.slice()); some = true; continue; } catch (e) { if (!(e instanceof Damaged)) throw e; dead.add(c); marks++; }
        stuck = true;
      }
      // One that stays holds the saved pieces as well, and it lies nowhere. Marked as idle it stands in for no other part, here and on every other device.
      if (!stuck) over.push(n); else if (tree.idle(n) === undefined) op({ o: 'idle', p: n, t: tree.tick() });
    }
    for (const n of over) op({ o: 'drop', p: n, t: tree.tick() }); await commit(); for (const n of over) { await local.remove(n); here.delete(n); hurt.delete(n); } if (over.length) marks++; return some;
  }
  /** A piece that is lost for good: every part with it lies nowhere any more, and the damaged one here was tried and does not give it. */
  const perished = (c) => { const l = tree.where(c).map(([p]) => p); return l.some((p) => hurt.get(p)?.has(c)) && l.every((p) => ruined(p) && (!here.has(p) || hurt.get(p)?.has(c))); };
  /** The whole part from the first of these places that has a good one. One that turns out to be damaged is remembered. */
  async function good(n, from, signal) { let last; for (const p of from) if (has(p, n)) try { const b = await p.get(n, 0, sizes.get(n), { signal }); if (await opens(n, b)) return { b }; doubt(p, n); last = new Damaged(); } catch (e) { signal?.throwIfAborted(); last = e; } return { last }; }
  /** One that could not be mended twice is left alone for an hour, then for two, and so on up to a day. */
  const due = (d) => d.n < 2 || now() - d.at >= Math.min(24, 2 ** (d.n - 2)) * HOUR;
  // The size of a part follows from the chunks in it. A place that names another size does not have that part.
  const exact = new Map(), sizeFor = (n) => exact.get(n) ?? (seen.has(n) ? sizes.get(n) : undefined);
  function measure(n) { if (exact.has(n)) return; const end = Math.max(...tree.packChunks(n).map(([, off, len]) => off + len)); if (!(end >= 0 && end <= MOST)) return; exact.set(n, sealedSize(end)); resize(n); }
  /** The size of this part is known from now on, so a place that named another one before does not have it. */
  function resize(n) { const s = sizeFor(n); sizes.set(n, s); for (const p of places) if (has(p, n) && at.get(p.id).get(n) !== s) doubt(p, n); }
  usePlaces(places);
  /** A place has said what it holds, or that it is not there at all any more. */
  const knows = (p) => asked.get(p.id) === true || !!out.get(p.id)?.missing;
  const arrived = (p, name, size) => { if (!current(p)) return; at.get(p.id).set(name, size); (when.get(p.id) ?? when.set(p.id, new Map()).get(p.id)).set(name, now()); bad.get(p.id)?.delete(name); forgive(p, name); out.delete(p.id); marks++; };

  // ---- Lists of changes ----
  const lastOf = {}, missing = new Set(), madeBy = new Map(); // list -> [device, number]
  async function learn(name, bytes) {
    if (seen.has(name)) return;
    const list = JSON.parse(text(await inflate(open(keys.obj, name, bytes))));
    if (list.v !== 1) throw Object.assign(new Damaged('This storage was changed by a newer version of the app. Update this one.'), { newer: true });
    for (const op of list.ops) took(op); note(name, list.ops);
    seen.add(name); lists++;
    if (list.snap) for (const [d, n] of Object.entries(list.snap)) { snap[d] = Math.max(snap[d] ?? 0, n); lastOf[d] = Math.max(lastOf[d] ?? 0, n); if (d === dev) seq = Math.max(seq, n); }
    else { madeBy.set(name, [list.dev, list.seq]); lastOf[list.dev] = Math.max(lastOf[list.dev] ?? 0, list.seq); (got[list.dev] ??= new Set()).add(list.seq); if (list.dev === dev) seq = Math.max(seq, list.seq); }
    return list;
  }
  const got = {};
  /** Numbers that were skipped: a place may be holding something back. */
  const holes = () => Object.entries(lastOf).flatMap(([d, n]) => { const out = []; for (let i = (snap[d] ?? 0) + 1; i <= n; i++) if (!got[d]?.has(i)) out.push(`${d} ${i}`); return out; });

  let wrote = []; // what the other windows of this app have not been told of
  async function store(name, bytes) { await local.put(name, bytes); hurt.delete(name); sizes.set(name, bytes.length); here.add(name); if (local.tell) wrote.push([name, bytes.length]); }
  function tell() { if (wrote.length) local.tell?.(wrote); wrote = []; }
  /** Reads the lists another window of this app wrote into the same store since this one last looked. */
  const catchUp = async () => take(await local.list({ known: here }));
  /** Takes in names and sizes that are in the store by another hand. Only the lists among them have to be read. */
  async function take(all) {
    let more = false; const have = [...all].filter(([, s]) => s !== -1), over = [...all].filter(([, s]) => s === -1);
    // The contents it wrote count too, or what its lists name could not be read here.
    for (const [n, s] of have) if (n[0] !== 'l') { if (!here.has(n)) marks++; here.add(n); sizes.set(n, exact.get(n) ?? s); }
    for (const [n, s] of have) {
      if (n[0] !== 'l' || seen.has(n)) continue;
      // One that was tidied away or cannot be read is no reason to refuse a save.
      try { await learn(n, await local.get(n)); here.add(n); sizes.set(n, s); more = true; } catch { /* left for the next look */ }
    }
    // What it put together goes last, because what stands in for it is known by now.
    for (const [n] of over) lose(n);
    // That window sends it to the places itself.
    if (more) emit({ type: 'changed', heard: true });
  }
  /** Where several windows share one store, they take turns. */
  const alone = (work) => (local.alone ? local.alone(work) : work());
  const here = new Set();
  /** Lists of this device that no place was offered yet, as { name, seq, ops, size }. Nobody else has heard of them, so they can still be written anew. */
  const unsent = [];
  /** Forgets a list or a part that something else stands in for. Nobody else ever had it. */
  function lose(n, o) { if (n[0] === 'l') { if (!seen.delete(n)) return; const u = unsent.findIndex((l) => l.name === n); if (u >= 0) unsent.splice(u, 1); lists--; fresh.delete(n); madeBy.delete(n); if (o) for (const x of o) names.get(keyIn(x))?.delete(n); else for (const l of names.values()) l.delete(n); } else { if (!tree.knows(n)) return; tree.unpack(n); names.delete(n); exact.delete(n); plans.clear(); } here.delete(n); hurt.delete(n); sizes.delete(n); marks++; }
  async function swap(was, o) { lose(was, o); if (local.tell) wrote.push([was, -1]); await local.remove(was).catch(() => {}); }
  async function writeList(all, no) { const name = make('l'), body = utf8(JSON.stringify({ v: 1, dev, seq: no, ops: all })); await store(name, seal(keys.obj, name, await deflate(body))); return { name, seq: no, ops: all, size: body.length }; }
  const known1 = (l) => { seen.add(l.name); note(l.name, l.ops); fresh.add(l.name); madeBy.set(l.name, [dev, l.seq]); lists++; };
  /**
   * Writes what changed as one list. Contents are always stored before the list that names them. As long as the last list was
   * offered to no place, the changes go into that one: many small changes are then one list to send, and not one for each.
   */
  async function commit() {
    await flush();
    if (!ops.length) return null;
    const mine = ops, last = unsent.at(-1), on = last && last.seq === seq && last.size < OPEN ? last : null; ops = []; let l;
    try { l = await writeList(on ? [...on.ops, ...mine] : mine, on ? seq : seq + 1); }
    catch (e) { ops = [...mine, ...ops]; throw e; }
    known1(l); if (on) { unsent.pop(); await swap(on.name, on.ops); } unsent.push(l);
    seq = l.seq; lastOf[dev] = seq; (got[dev] ??= new Set()).add(seq);
    tell();
    emit({ type: 'changed' });
    return l.name;
  }
  /** Which small parts go together, so that little of the new ones is filled with nothing. */
  function bins(all) {
    const out = []; let bin = [], sum = 0; const end = (l) => { if (!l.length) return; const n = l.reduce((k, x) => k + x.size, 0), whole = fits(n); if (l.length < 2 || whole <= MIB || whole - n <= n / 4) return void out.push(l); let k = 0, m = 0; while (k < l.length && m + l[k].size <= whole / 2 - 8) m += l[k++].size; if (k < l.length && m >= (whole / 2 - 8) * 0.75) { out.push(l.slice(0, k)); end(l.slice(k)); } else out.push(l); };
    for (const x of all) { if (sum + x.size > FULL) { end(bin); bin = []; sum = 0; } bin.push(x); sum += x.size; } end(bin); return out;
  }
  const filled = (n) => Math.max(0, ...tree.packChunks(n).map(([, off, len]) => off + len));
  /** Several parts as one. What is in them stays as it is, only at another place. Nothing when one of them does not open here. */
  async function joined(bin, read) { const c = [], parts = []; let n = 0; for (const x of bin) { const b = await read(x.name); if (!b) return null; for (const [id, off, len, ...r] of tree.packChunks(x.name)) { if (x.only && !x.only.has(id)) continue; c.push([id, n, len, ...r]); parts.push(b.subarray(off, off + len)); n += len; } } const name = make('p'); return { name, c, bytes: seal(keys.obj, name, concat(...parts)) }; }
  /**
   * Before something goes out for the first time: the small parts of many files become a few full ones. They were written one by one, so
   * that nothing is lost when the app is closed meanwhile. That went on until now, and the old ones go only after the new ones are written.
   */
  async function gather() {
    const from = new Map(); unsent.forEach((l, i) => { for (const o of l.ops) if (o.o === 'pack') from.set(o.p, i); });
    const small = [...from.keys()].filter((n) => tree.knows(n) && tree.idle(n) === undefined && mine(n) && !places.some((p) => has(p, n))).map((name) => ({ name, size: filled(name) })).filter((x) => x.size <= FULL / 2), todo = bins(small).filter((b) => b.length > 1 && (b.length > 3 || fits(b.reduce((n, x) => n + x.size, 0)) <= b.reduce((n, x) => n + fits(x.size), 0)));
    if (!todo.length) return; const made = [], lists2 = [];
    try {
      for (const bin of todo) { const x = await joined(bin, async (n) => { try { return open(keys.obj, n, await local.get(n)); } catch (e) { if (e instanceof Damaged) spoil(n); return null; } }); if (!x) continue; await store(x.name, x.bytes); made.push({ name: x.name, c: x.c, bin }); }
      const gone = new Set(made.flatMap((x) => x.bin.map((y) => y.name))), to = new Map(); for (const x of made) { const i = Math.min(...x.bin.map((y) => from.get(y.name))); to.set(i, [...(to.get(i) ?? []), { o: 'pack', p: x.name, c: x.c }]); }
      for (const [i, l] of unsent.entries()) if (l.ops.some((o) => gone.has(o.p))) lists2.push([i, await writeList([...(to.get(i) ?? []), ...l.ops.filter((o) => !(o.o === 'pack' && gone.has(o.p)))], l.seq)]);
    } catch { for (const n of [...made.map((x) => x.name), ...lists2.map(([, l]) => l.name)]) { here.delete(n); sizes.delete(n); await local.remove(n).catch(() => {}); } wrote = []; return; }
    for (const x of made) took({ o: 'pack', p: x.name, c: x.c }); for (const [i, l] of lists2) { const was = unsent[i]; known1(l); unsent[i] = l; await swap(was.name, was.ops); } for (const x of made) for (const y of x.bin) await swap(y.name); tell(); emit({ type: 'changed', heard: true });
  }
  let backs = null; // while changes are made that may have to be taken back: item -> what puts it back
  const op = (o) => { if (backs && o.n && !backs.has(o.n)) backs.set(o.n, tree.hold([o.n])); took(o); ops.push(o); };
  const set = (n, f, x) => op({ o: 'set', n, f, x, t: tree.tick() });
  /**
   * Makes changes to items and writes them down. When they cannot be written down they are taken back: nothing is shown
   * as done that is kept nowhere, and the next try finds the version it opened, not its own failed one.
   */
  async function record(changes) {
    const from = ops.length, was = (backs = new Map()); let made = [], out;
    const back = () => { if (!made.some((o) => ops.includes(o))) return; ops = ops.filter((o) => !made.includes(o)); for (const f of was.values()) f(); };
    try { out = changes(); } catch (e) { made = ops.slice(from); back(); throw e; } finally { backs = null; }
    made = ops.slice(from); try { await commit(); } catch (e) { back(); throw e; } return out;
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
    if (waiting.has(id) || tree.where(id).some(([p]) => tree.idle(p) === undefined && !ruined(p))) return id;
    const small = (await shrinks(plain)) ? await deflate(plain) : null, z = !!small && small.length <= plain.length * 0.97, body = z ? small : plain.slice();
    if (pack && pack.size + body.length > MOST) await flush();
    pack ??= { list: [], parts: [], size: 0 };
    pack.list.push([id, pack.size, body.length, plain.length, z ? 1 : 0]); pack.parts.push(body); pack.size += body.length; waiting.set(id, plain.length);
    return id;
  }
  /** Right after a start nobody has asked the places yet what they hold. A file that is opened then asks at once instead of failing. */
  const fill = (p, l) => { const was = at.get(p.id), is = new Map(), real = doubts.get(p.id)?.size && new Set(tree.packs()); if (real) for (const n of [...doubts.get(p.id).keys()]) if (!l.has(n) && !real.has(n) && !seen.has(n)) forgive(p, n); for (const [n, s] of l) if (isName(n)) { const want = sizeFor(n); if (want !== undefined && want !== s) doubt(p, n); else if (!worn(p, n)) is.set(n, s); } at.set(p.id, is); if (asked.get(p.id) !== true || was?.size !== is.size || [...is.keys()].some((n) => !was.has(n))) marks++; for (const [n, s] of at.get(p.id)) if (!sizes.has(n)) sizes.set(n, s); };
  async function lookFor(name) {
    if (sizes.has(name) && (here.has(name) || places.some((p) => has(p, name)))) return;
    let cause; await Promise.all(places.map((p) => { if (asked.get(p.id) === true) return; if (!asked.has(p.id)) asked.set(p.id, p.list().then((l) => { if (current(p) && asked.get(p.id) !== true) { fill(p, l); asked.set(p.id, true); } }, (e) => { if (current(p)) asked.delete(p.id); throw e; })); return asked.get(p.id).catch((e) => { cause = e; }); }));
    if (cause && !places.some((p) => has(p, name))) throw cause;
  }
  async function readObject(name, from, length) {
    await lookFor(name); const size = sizes.get(name), none = () => Object.assign(new Error('No storage place has this part right now.'), { missing: true }); if (!size) throw none(); let last;
    const from1 = (get) => (from === undefined ? get(0, size).then((b) => open(keys.obj, name, b)) : openRange(keys.obj, name, size, from, length, get));
    // One that is damaged here or at one place may be good at the next.
    if (here.has(name)) try { return await from1((a, b) => local.get(name, a, b)); } catch (e) { if (e.missing) here.delete(name); else if (e instanceof Damaged) { last = e; spoil(name); } else throw e; }
    for (const p of places) if (has(p, name)) try { return await from1((a, b) => p.get(name, a, b)); } catch (e) { last = e; if (e instanceof Damaged) doubt(p, name); }
    // Last the ones that were damaged: one may be good again, and if not, the answer says what is wrong.
    for (const p of places) if (worn(p, name)) try { return await from1((a, b) => p.get(name, a, b)); } catch (e) { last ??= e; }
    throw last ?? none();
  }
  async function readChunk(id, again = true) {
    let last; const was = tree.stamp;
    for (const [p, off, len, plain, z] of tree.where(id)) try {
      const b = await readObject(p, off, len), out = z ? await inflate(b) : b;
      if (out.length !== plain || b64(hash(16, keys.id, out)) !== id) throw new Damaged();
      return out;
    } catch (e) { last = e; }
    // The part may have been put together with others while it was being read.
    if (again && tree.stamp !== was) return readChunk(id, false); throw last ?? new Damaged('A part of this file is missing.');
  }

  /** A list that a snapshot already holds need not be sent again. */
  const covered = (n) => { const m = madeBy.get(n); return !!m && m[1] <= (snap[m[0]] ?? 0); };
  /** Another device may have dropped a part that a file made here at the same time still needs. */
  async function heal() {
    const lost = [...tree.needed()].filter((c) => !tree.where(c).length && !waiting.has(c));
    if (!lost.length) return;
    const want = new Set(lost);
    for (const p of here) if (p[0] === 'p') { const inside = tree.packChunks(p).filter(([c]) => want.has(c)); for (const [c, off, len, , z] of inside) { const b = await openRange(keys.obj, p, sizes.get(p), off, len, (a, e) => local.get(p, a, e)).catch((e) => { if (e instanceof Damaged) return spoil(p); throw e; }); if (!b) continue; want.delete(c); await putChunk(z ? await inflate(b) : b.slice()); } }
    await commit();
  }

  // ---- Where each file stands ----
  const firmOnes = () => places.filter((p) => !p.extra);
  /** The parts of the newest version. A piece that lies in more than one part needs only one of them. */
  function plan(it) {
    const have = plans.get(it.version); if (have) return have;
    const used = new Set(), need = []; for (const c of tree.version(it.id)?.c ?? []) { const w = tree.where(c).map(([p]) => p), k = w.join(); if (!w.length) return { need, lost: true }; if (!used.has(k)) { used.add(k); need.push(w); } }
    if (it.version) plans.set(it.version, { need }); return { need };
  }
  const told = (m, k) => { for (const l of names.get(k) ?? []) if (m.has(l)) return true; return false; };
  function standsAt(p, it, { need, lost }) {
    const m = at.get(p.id), mine = new Set(), miss = new Set(); let named = true, bytes = 0, size = 0;
    for (const w of need) { const n = w.find((x) => m.has(x) && told(m, x)) ?? w.find((x) => m.has(x)); if (n) { mine.add(n); if (!told(m, n)) named = false; } else miss.add(w[0]); }
    for (const n of mine) bytes += sizes.get(n) ?? 0; size = bytes; for (const n of miss) size += sizes.get(n) ?? 0;
    const all = !lost && !miss.size;
    return { place: p.id, parts: mine.size, of: mine.size + miss.size + (lost ? 1 : 0), bytes, size, all, safe: all && named && told(m, `v ${it.version}`) && told(m, `k ${it.id}`) };
  }
  /** The true share of its bytes that the places have accepted, over all the copies that are wanted. It only grows while it is sent.
   *  A file in one part says nothing until a place has all of it: nobody knows how far a single part is. */
  function accepted({ need }, able, goal) {
    let sent = 0, size = 0, any = false; for (const w of need) { let most = 0, name = w[0]; for (const n of w) { let k = 0; for (const p of able) if (at.get(p.id).has(n)) k++; if (k > most) { most = k; name = n; } } const b = sizes.get(name) ?? 0; size += b * goal; sent += b * Math.min(goal, most); any ||= most > 0; }
    return size && (any || need.length > 1) ? sent / size : undefined;
  }
  const plainly = (e) => e?.signIn || e?.full || !e?.again; // does not mend itself
  /** The places that a copy is still meant for. One that asked for a break or does not answer right now goes on later, so it stays among them. */
  const ableOf = (firm) => firm.filter((p) => !out.has(p.id) || !plainly(out.get(p.id)));
  /** One true word about one file: here, check, wait, part, send, list, fail, spread or safe. `sent` is how many of its bytes are accepted. */
  function stand(it, firm = firmOnes()) { const s = standOf(it, firm), all = (s.s === 'safe' || s.s === 'spread') && s.done; return { ...s, size: it.size, sent: all ? it.size : Math.round(it.size * (s.share ?? 0)) }; }
  function standOf(it, firm) {
    if (!firm.length) return { s: 'here', at: [] };
    const pl = plan(it), w = firm.map((p) => standsAt(p, it, pl)), full = w.filter((x) => x.safe).map((x) => x.place), want = Math.min(copies, firm.length), can = firm.filter((p) => !out.has(p.id)), able = ableOf(firm), goal = Math.max(1, Math.min(copies, able.length));
    const now = busy?.map((b) => (pl.need.some((l) => l.includes(b.part)) ? w.find((x) => x.place === b.place && !x.safe) : undefined)).find(Boolean), share = accepted(pl, able.length ? able : firm, goal);
    const going = now && { place: now.place, share, parts: now.parts, of: now.of };
    // How often everything of it is there. The parts of one file may lie at different places and still be there often enough.
    const both = (m) => told(m, `v ${it.version}`) && told(m, `k ${it.id}`), count = (l) => Math.min(l.filter((p) => both(at.get(p.id))).length, ...pl.need.map((n) => l.filter((p) => n.some((x) => at.get(p.id).has(x))).length));
    const n = full.length >= want ? full.length : Math.max(full.length, count(firm)), more = { copies: n, done: n >= want || full.length >= goal || count(able) >= goal, ...(share === undefined ? {} : { share }), ...(n < want ? { short: true } : {}), ...(going ? { next: going } : {}) };
    if (full.length) return { s: 'safe', at: full, ...more };
    const maps = firm.map((p) => at.get(p.id)), some = (k) => maps.some((m) => told(m, k));
    if (!pl.lost && pl.need.length && pl.need.every((l) => l.some((n) => some(n) && maps.some((m) => m.has(n)))) && some(`v ${it.version}`) && some(`k ${it.id}`)) return { s: 'spread', at: w.filter((x) => x.parts).map((x) => x.place), ...more };
    if (going) return { s: 'send', at: [], ...going };
    // Without having asked a place nobody knows what it holds. Only what was made since the start is surely not there.
    const mine = [...names.get(`v ${it.version}`) ?? []].some((l) => fresh.has(l)); if (!mine && !firm.every(knows)) return { s: 'check', at: [] };
    const lists = new Set([`v ${it.version}`, `k ${it.id}`, ...pl.need.flat()].flatMap((k) => [...names.get(k) ?? []]));
    for (const p of firm) for (const [n, e] of bad.get(p.id) ?? []) if (lists.has(n) || pl.need.some((l) => l.includes(n) && (e.code !== 'hurt' || l.every(ruined)))) { if (plainly(e) || e.code === 'part') return { s: 'fail', at: [], why: whyOf(p.id, e, n), share }; }
    if (!able.length) return { s: 'fail', at: [], why: { place: firm[0].id, error: out.get(firm[0].id) }, share };
    const near = w.find((x) => x.all); if (near) return { s: 'list', at: [], place: near.place, share, ...(moving ? {} : { idle: true }) };
    const some2 = w.filter((x) => x.bytes).sort((a, b) => b.bytes - a.bytes)[0]; if (some2) return { s: 'part', at: [], place: some2.place, share, parts: some2.parts, of: some2.of };
    return { s: 'wait', at: [], place: (can[0] ?? firm[0]).id, share };
  }
  let fileList = { stamp: -1, l: [] }, seenAt = { marks: -1 };
  const alive = () => { if (fileList.stamp !== tree.stamp) fileList = { stamp: tree.stamp, l: tree.all().filter((x) => x.kind === 'file' && !tree.inTrash(x.id)) }; return fileList.l; };
  /** The places that one open file waits for, when it can only wait. Nothing when it can go on somewhere. */
  function heldBy(it, s, firm, able) {
    const far = (l) => (l.length && l.every((p) => out.has(p.id)) ? l.map((p) => p.id) : null);
    if (s.s === 'check') return far(firm.filter((p) => !knows(p)));
    for (const n of plan(it).need.flat()) if (stalled.has(n)) return [stalled.get(n)];
    return far(s.s === 'safe' ? able.filter((p) => !s.at.includes(p.id)) : able);
  }
  /** All files at once, in numbers, with the word for each in `by`. The same answer is given until something changes. */
  function survey() {
    if (seenAt.marks === marks && seenAt.stamp === tree.stamp && seenAt.busy === busy && seenAt.places === places && seenAt.copies === copies) return seenAt.v;
    const firm = firmOnes(), v = { files: 0, safe: 0, spread: 0, short: 0, waiting: 0, failed: 0, list: 0, unknown: 0, left: 0, parts: 0, least: Infinity, everywhere: [], used: [], spreadAt: [], held: [], fails: [], checked: firm.every(knows), by: new Map(), undone: [] };
    const able = ableOf(firm), to = able.length ? able : firm, goal = Math.min(copies, to.length), used = new Set(), apart = new Set(), held = new Set(); let common = null, free = false;
    const holds = (it, s) => { if (free) return; const l = heldBy(it, s, firm, able); if (l) for (const p of l) held.add(p); else free = true; };
    for (const it of alive()) {
      const s = stand(it, firm); v.files++; v.by.set(it.id, s);
      if (s.s === 'safe') { v.safe++; for (const p of s.at) used.add(p); common = common ? common.filter((p) => s.at.includes(p)) : [...s.at]; }
      else if (s.s === 'spread') { v.spread++; for (const p of s.at) apart.add(p); } else if (s.s === 'check') v.unknown++; else if (s.s !== 'here') { v.waiting++; if (s.s === 'fail') { v.failed++; const f = v.fails.find((x) => x.place === s.why.place && x.error.message === s.why.error.message && x.rest?.place === s.why.rest?.place && x.rest?.sure === s.why.rest?.sure); if (f) f.n++; else v.fails.push({ ...s.why, n: 1 }); } if (s.s === 'list') v.list++; }
      if (s.short) v.short++; if (s.copies !== undefined) v.least = Math.min(v.least, s.copies); if (s.s === 'check') holds(it, s); if (s.done || s.s === 'here' || s.s === 'check') continue; v.undone.push(it); holds(it, s);
    }
    // The lists go last, after every part, also those of the bin and of older versions. So all of them count for how much is left.
    if (v.undone.length) for (const n of tree.packs()) {
      const l = names.get(n), size = sizes.get(n) ?? 0; if (!(v.checked || to.every(knows) || !l?.size || [...l].some((x) => fresh.has(x))) || !(mine(n) || places.some((p) => has(p, n)))) continue;
      const open = to.filter((p) => !has(p, n)), more = Math.min(goal - (to.length - open.length), open.filter((p) => !p.takes || p.takes(n, size, tree)).length); if (more > 0) { v.left += more * size; v.parts += more; }
    }
    Object.assign(v, { everywhere: common ?? [], used: [...used], spreadAt: [...apart], held: free ? [] : [...held] }); seenAt = { marks, stamp: tree.stamp, busy, places, copies, v }; return v;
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
    async load() { for (const [n, s] of await local.list()) { sizes.set(n, s); here.add(n); } const own = []; for (const n of [...here].filter((x) => x[0] === 'l')) { const l = await learn(n, await local.get(n)); if (l && !l.snap && l.dev === dev) own.push({ name: n, seq: l.seq, ops: l.ops, size: sizes.get(n) }); } await recall();
      // What an earlier run wrote and never offered is put together too. With another window open it may be that one's, so then it stays as it is.
      if (mark) { const m = await Promise.resolve().then(() => mark.get()).catch(() => seq); if (m === undefined && !lists) await mark.set(0).catch(() => {}); else if (m !== undefined && (!local.only || await local.only())) unsent.push(...own.filter((l) => l.seq > m).sort((a, b) => a.seq - b.seq)); }
      return vault; },
    list: tree.list, item: tree.item, find: tree.find, versions: tree.versions,

    folder: (parent, name) => inLine(() => record(() => newNode(folder(parent), named(name), 'folder'))),
    /** Makes a chain of folders and gives the last one. Folders that are there are used. */
    folders: (parent, names) => inLine(() => record(() => { let at = parent; for (const n of names) { const it = tree.named(at, n), have = it?.kind === 'folder' && !it.trash ? it : tree.list(at).find((x) => x.kind === 'folder' && x.name.toLowerCase() === n.normalize('NFC').toLowerCase()); at = have ? have.id : newNode(at, named(n), 'folder'); } return at; })),
    add: async (parent, name, source, o = {}) => { folder(parent); const n = named(name), { cs, c, size } = await store1(source, o); return inLine(async () => { const p = folder(parent), id = newId(), v = newId(), put = () => { newNode(p, n, 'file', id); op({ o: 'ver', n: id, id: v, size, mtime: Math.round(o.mtime ?? now()), cs, c, t: tree.tick() }); set(id, 'cur', v); }; if (o.more) put(); else await record(put); return id; }); },
    /** Whether a file holds just these bytes already, so taking it in again would only make a second one of it. */
    async same(id, source) { const v = tree.version(id); if (!v || v.size !== source.size) return false;
      // One that no longer opens is not had, so the original is taken in again.
      if (v.c.some((c) => !waiting.has(c) && !tree.where(c).some(([p]) => !ruined(p)))) return false;
      for (let i = 0, a = 0; a < v.size; i++, a += v.cs) if (b64(hash(16, keys.id, await source.read(a, Math.min(v.size, a + v.cs)))) !== v.c[i]) return false; return true; },
    /** After several add(…, { more: true }): writes them down together. */
    done: () => inLine(commit),
    write: async (id, source, o = {}) => { must(id); const { cs, c, size } = await store1(source, o); return inLine(async () => { must(id); const v = newId(), put = () => { op({ o: 'ver', n: id, id: v, size, mtime: Math.round(o.mtime ?? now()), cs, c, t: tree.tick() }); set(id, 'cur', v); }; if (o.more) put(); else await record(put); return v; }); },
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
        await record(() => { put(); op({ o: 'ver', n, id: v, size, mtime: Math.round(o.mtime ?? now()), cs, c, t: tree.tick() }); set(n, 'cur', v); });
        return { id: n, version: v, kept: !same };
      }));
    },
    rename: (id, name) => inLine(() => record(() => { must(id); set(id, 'name', named(name)); })),
    move: (ids, parent) => inLine(() => record(() => { folder(parent); for (const id of [].concat(ids)) { must(id); if (id === parent || tree.under(id).includes(parent)) throw new Error('A folder cannot go into itself.'); set(id, 'parent', parent); } })),
    copy: (id, parent, name) => inLine(() => record(() => {
      const go = (from, to, as) => { const it = must(from), n = newNode(to, as ?? it.name, it.kind), v = it.kind === 'file' && tree.version(from); if (v) { const nv = newId(); op({ o: 'ver', n, id: nv, size: v.size, mtime: v.mtime, cs: v.cs, c: v.c, t: tree.tick() }); set(n, 'cur', nv); } return n; };
      const kids = tree.under(id), top = go(id, folder(parent), name), map = new Map([[id, top]]);
      for (const k of kids) if (!tree.inTrash(k)) { const p = map.get(tree.parentOf(k)); if (p) map.set(k, go(k, p)); }
      return top;
    })),
    mark: (ids, field, value) => inLine(() => record(() => { if (!['star', 'color', 'note', 'tags'].includes(field)) throw new Error('Unknown field.'); for (const id of [].concat(ids)) { must(id); set(id, field, value); } })),
    trash: (ids, on = true) => inLine(() => record(() => { for (const id of [].concat(ids)) { must(id); set(id, 'trash', on); } })),
    bringBack: (id, ver) => inLine(() => record(() => { if (!tree.version(id, ver)) throw new Error('That version is not there.'); set(id, 'cur', ver); })),
    /** Gone for good, with everything inside. The parts nobody needs any more go with tidy(). */
    forget: (ids) => inLine(() => record(() => { for (const id of [].concat(ids)) for (const n of [...tree.under(id), id]) op({ o: 'forget', n, t: tree.tick() }); })),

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
    /** `rest`: the places that are not in use now, as { id, extra }. */
    setPlaces(list, n = copies, rest = []) { copies = n; usePlaces(list, rest); },
    /** Which chunks of these files can be read from where they already lie, by someone who has neither the vault nor its key. Only an object
     *  with nothing in it but these very files counts, because its key opens all of it. Gives, for each file, one entry for each chunk. */
    lies(ids, has) {
      const mine = new Set(ids.flatMap((id) => tree.version(id)?.c ?? [])), clean = new Map(), good = (p) => { if (!clean.has(p)) clean.set(p, tree.idle(p) === undefined && tree.packChunks(p).every(([c]) => mine.has(c)) && has(p)); return clean.get(p); };
      return ids.map((id) => { const v = tree.version(id); let left = v.size; return v.c.map((c) => { const n = Math.min(v.cs, left); left -= n; const w = tree.where(c).find(([p]) => good(p)); return w ? { name: w[0], key: keyOf(keys.obj, w[0]), size: sizes.get(w[0]), off: w[1], len: w[2], plain: w[3], z: w[4] } : n; }); });
    },
    /** Where the parts of a file are: { place id: how many of its packs }, and how many there are. `hurt`: how many are damaged here and have no good one anywhere. */
    whereIs(id) { const best = (c) => { const l = tree.where(c).map(([p]) => p); return l.find(mine) ?? l.find((n) => places.some((p) => has(p, n))) ?? l[0]; }, ps = new Set((tree.version(id)?.c ?? []).map(best).filter(Boolean)), out = {}; for (const p of places) out[p.id] = [...ps].filter((x) => at.get(p.id).has(x)).length; return { packs: ps.size, places: out, here: [...ps].filter(mine).length, hurt: [...ps].filter((n) => hurt.has(n) && ruined(n)).length }; },
    /** Changes with everything that is learned about the places. */
    get known() { return marks; }, survey,
    /** How many rounds began, and when a place last said what it holds: { round, at }. `silent`: asked, and no answer yet. */
    get rounds() { return rounds; }, heard: (id) => heard.get(id), silent: (id) => silent.has(id),
    /** Whether this place answered the last time it was asked, and nothing went wrong there since. */
    answers: (id) => heard.get(id)?.round === rounds && !silent.has(id) && !out.has(id),
    /** One file: a single true word, and for each place what is there and since when, where that was seen. */
    stand: (id) => { const it = tree.item(id); return it?.kind === 'file' ? stand(it) : null; },
    standsAt(id) { const it = tree.item(id), pl = plan(it), keys = [...pl.need.flat(), `v ${it.version}`, `k ${it.id}`]; return Object.fromEntries(places.map((p) => { const t = when.get(p.id), { all, place, ...x } = standsAt(p, it, pl); let since; if (x.safe && t) for (const k of keys) for (const n of [k, ...names.get(k) ?? []]) { const y = t.get(n); if (y && (!since || y > since)) since = y; } const fault = [...bad.get(p.id) ?? []].find(([n]) => pl.need.some((l) => l.includes(n)) || keys.some((k) => names.get(k)?.has(n))); return [p.id, { ...x, here: all, since, known: knows(p), error: fault?.[1] ?? out.get(p.id), rest: fault && whyOf(p.id, fault[1], fault[0]).rest }]; })); },
    /** How many parts are at no storage place that counts, as far as the places have said. */
    alone: () => { const firm = places.filter((p) => !p.extra); return tree.packs().filter((n) => !firm.some((p) => at.get(p.id).has(n)) && !(hurt.has(n) && ruined(n))).length; },
    /** The same for the lists that name them: without its list nobody finds a file again, so until then it still waits. Nothing counts while there is no place. */
    listsAlone: () => { const firm = places.filter((p) => !p.extra && !p.reads); return firm.length ? [...seen].filter((n) => here.has(n) && !covered(n) && !firm.some((p) => at.get(p.id).has(n))).length : 0; },
    /** Whether any storage place has said what it holds since this was opened. */
    told: () => places.some((p) => asked.get(p.id) === true),
    /** Learns what another window wrote, before something is opened. Nothing to do where no other window shares the store. */
    fresh: async () => { if (local.alone) await inLine(() => alone(catchUp)); },
    /** Fetches what others changed and sends what is only here. One place that fails does not stop the rest. */
    sync: ({ signal, onPart = () => {}, together = true } = {}) => talking(async () => { const round = ++rounds; try {
      await inLine(commit); await inLine(() => alone(catchUp)); await recall(); onPart({ done: 0, total: 0, stage: 'checking' });
      const errors = [], up = [], lost = (p, e) => { if (!current(p)) return; out.set(p.id, e); marks++; };
      await Promise.all(places.map(async (p) => { try { silent.add(p.id); const l = await p.list({ signal }); if (!current(p)) return; silent.delete(p.id); fill(p, l); asked.set(p.id, true); heard.set(p.id, { round, at: now() }); up.push(p); } catch (e) { if (!current(p)) return; silent.delete(p.id); errors.push({ place: p.id, error: e }); if (signal?.aborted) return; lost(p, e);
        // It is not there any more, and nothing that was there is either. A file that is read asks again, in case it is back.
        if (e.missing) { at.set(p.id, new Map()); for (const m of [asked, when, bad]) m.delete(p.id); } } }));
      const news = new Map(); for (const p of up) if (current(p)) for (const n of at.get(p.id).keys()) if (n[0] === 'l' && !seen.has(n)) news.set(n, [...(news.get(n) ?? []), p]);
      let changed = false;
      for (const [n, from] of news) { signal?.throwIfAborted(); let ok = false; const hurt = []; for (const p of from) try { const b = await p.get(n, 0, at.get(p.id)?.get(n)); await inLine(async () => { await learn(n, b); await store(n, b); resize(n); }); ok = changed = true; missing.delete(n); break; } catch (e) { if (e instanceof Damaged && !e.newer) hurt.push(p); errors.push({ place: p.id, error: e }); } if (ok) for (const p of hurt) doubt(p, n); else missing.add(n); }
      if (changed) { tell(); emit({ type: 'changed' }); }
      // From the moment that something is offered to a place it stays as it is, so what is sent is settled in one step.
      const { packs, known } = await inLine(async () => { await heal(); if (up.some((p) => !p.reads)) { if (together) await alone(gather); if (unsent.length) { await mark?.set(seq).catch(() => {}); unsent.length = 0; } } return { packs: tree.packs(), known: [...seen] }; });
      // Contents first, then the lists that name them, so no other device ever sees a file without its parts.
      const firm = up.filter((p) => !p.extra), have = (n) => firm.filter((p) => has(p, n)).length, jobs = [], real = new Set(packs), again = new Map();
      // A damaged one is mended where it lies, also where enough other copies are left: a new device may read just that one first.
      for (const p of up) if (!p.reads) for (const [n, d] of doubts.get(p.id) ?? []) if (real.has(n) && due(d) && (!p.takes || p.takes(n, sizes.get(n), tree))) { jobs.push([p, n]); if (!p.extra) again.set(n, (again.get(n) ?? 0) + 1); }
      for (const n of packs) { let need = Math.min(copies, firm.length) - have(n) - (again.get(n) ?? 0); if (need <= 0) continue; for (const p of [...firm].sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0))) if (need > 0 && !has(p, n) && !worn(p, n) && (!p.takes || p.takes(n, sizes.get(n), tree))) { jobs.push([p, n]); need--; } }
      // A place on top of the copies takes what it likes, and never counts as one.
      for (const p of up) if (p.extra && !p.reads) for (const n of packs) if (!has(p, n) && !worn(p, n) && p.takes(n, sizes.get(n), tree)) jobs.push([p, n]);
      // A part that is only at a place that is out of reach right now is not lost. It is left alone until that place is there again.
      const behind = (n) => { if (mine(n) || up.some((p) => has(p, n))) return undefined; return places.find((p) => !up.includes(p) && has(p, n)) ?? (restWith(n)?.sure ? undefined : places.find((p) => !p.extra && !up.includes(p) && !knows(p))); };
      stalled.clear(); for (const n of new Set(jobs.map(([, n]) => n))) { const p = behind(n); if (p) { stalled.set(n, p.id); for (const m of bad.values()) if (m.get(n)?.code === 'lacks') m.delete(n); } } marks++;
      if (stalled.size) jobs.splice(0, jobs.length, ...jobs.filter(([, n]) => !stalled.has(n)));
      const failed = new Set(), spoilt = []; let done = 0; const more = jobs.length > 0 || known.some((n) => mine(n) && !covered(n) && up.some((p) => !p.reads && !p.extra && !has(p, n))); if (more) { moving = true; marks++; }
      const over = (n) => (n[0] === 'p' ? !tree.knows(n) : !seen.has(n)); // another window put it together with others
      const send = async (p, n) => { signal?.throwIfAborted(); if (failed.has(p.id) || !current(p)) return false; if (over(n)) return true; try { const b = await bytesOf(p, n); if (b) { if (worn(p, n)) await mend(p, n, b); else await p.put(n, b, { signal }); arrived(p, n, b.length); } return true; } catch (e) { signal?.throwIfAborted(); if (!current(p)) return false; if (e.code === 'lacks' && local.alone) { await alone(() => {}); for (let i = 0; i < 10 && !over(n); i++) await new Promise((ok) => setTimeout(ok, 20)); if (over(n)) return true; } if (e.code === 'hurt') { spoilt.push([p, n, e]); return false; } if (e.behind) { stalled.set(n, e.behind); marks++; return false; } errors.push({ place: p.id, part: n, error: e }); (bad.get(p.id) ?? bad.set(p.id, new Map()).get(p.id)).set(n, e); marks++; if (!e.only) { failed.add(p.id); lost(p, e); } return false; } };
      /** A good one to send: from here, or from another place. It is opened before it goes, because nobody looks at it again on the way.
       *  One that is damaged here is mended from the other place. Nothing when the one that is there opens after all, such as after another device mended it. */
      const bytesOf = async (p, n) => {
        const d = worn(p, n); if (d) { d.n++; d.at = now(); } if (mine(n)) { const b = await fromHere(n); if (b) return b; }
        const { b } = await good(n, up, signal); if (b) { if (hurt.has(n)) await local.put(n, b).then(() => { hurt.delete(n); marks++; }, () => {}); return b; } const back = d && await p.get(n, 0, sizes.get(n), { signal }).catch((e) => { if (e.missing) return undefined; throw e; }); if (back && await opens(n, back)) { arrived(p, n, sizes.get(n)); return undefined; }
        if (hurt.has(n) && !restWith(n)?.sure) { const q = behind(n); throw Object.assign(new Error('A part of it is damaged on this device.'), { only: true, here: true }, q ? { behind: q.id } : { code: 'hurt' }); }
        throw Object.assign(new Error('No storage place has this part right now.'), { only: true, code: 'lacks' });
      };
      /** The bad one goes first: a place may take a name that it has already for the same thing, and keep the bad one. Then the new one is read back. */
      const mend = async (p, n, b) => {
        await p.remove(n, { signal }).catch(() => signal?.throwIfAborted()); await p.put(n, b, { signal });
        const back = await p.get(n, 0, b.length, { signal }).catch((e) => { if (e.missing) return undefined; throw e; });
        if (!back || !await opens(n, back)) throw new PlaceError('This place did not keep a part as it was sent. It is sent again later.', { only: true, again: true, code: 'part' });
      };
      // Only a part that the place said yes to counts as sent.
      // Each place has a line of its own, so none waits for another. Together they hold only so much in memory.
      const flying = new Map(), waits = []; let held = 0; const lanes = new Map(); for (const [p, n] of jobs) lanes.set(p, [...(lanes.get(p) ?? []), n]);
      const room = async (size) => { while (held && held + size > ROOM) await new Promise((ok) => waits.push(ok)); held += size; }, leave = (size) => { held -= size; for (const f of waits.splice(0)) f(); };
      const line = async (p, l) => {
        for (const n of l) {
          signal?.throwIfAborted(); if (failed.has(p.id) || !current(p)) continue; const size = sizes.get(n) ?? 0; await room(size);
          try {
            const from = now(), one = p.extra ? undefined : { place: p.id, part: n, size, at: from }, shown = () => { busy = flying.size ? [...flying.values()] : null; }; if (one) flying.set(p.id, one); shown(); onPart({ done, total: jobs.length, place: p.id, stage: 'parts', now: one ?? busy?.[0] ?? null });
            const beside = Math.max(1, flying.size), ok = await send(p, n); flying.delete(p.id); shown(); if (ok) { done++; onPart({ done, total: jobs.length, place: p.id, stage: 'parts', now: one ?? busy?.[0] ?? null, sent: p.extra ? undefined : { place: p.id, part: n, size, ms: (now() - from) / beside } }); }
          } finally { flying.delete(p.id); leave(size); }
        }
      };
      /** All of them come to their end, also when one is stopped, so nothing goes on behind the next round. */
      const side = async (l) => { const r = await Promise.allSettled(l); const bad = r.find((x) => x.status === 'rejected'); if (bad) throw bad.reason; };
      await side([...lanes].map(([p, l]) => line(p, l)));
      busy = null;
      // What was found damaged here and lies nowhere else: first what still opens of it is saved, and then the rest is said.
      let more2 = false; const say = () => { for (const [p, n, error] of spoilt.splice(0)) if (hurt.has(n) && ruined(n) && current(p)) { errors.push({ place: p.id, part: n, error }); (bad.get(p.id) ?? bad.set(p.id, new Map()).get(p.id)).set(n, error); marks++; } };
      if (hurt.size) more2 = await inLine(salvage); say();
      const reach = (n) => places.some((p) => has(p, n));
      const safe = packs.every(reach), left = new Set(tree.packs());
      // A part that is gone for good must not keep the lists of all the other files back.
      const sent = (n) => reach(n) || ruined(n) || !left.has(n), ready = safe || packs.every(sent);
      const whole = (p) => (p.extra ? packs.every((n) => has(p, n) || ruined(n) || !left.has(n) || !p.takes(n, sizes.get(n), tree)) : ready);
      await side(up.filter((p) => whole(p) && !p.reads && !failed.has(p.id)).map(async (p) => { for (const n of known) if (!has(p, n) && here.has(n) && !covered(n) && !failed.has(p.id) && (!worn(p, n) || due(worn(p, n)))) { onPart({ done, total: jobs.length, place: p.id, stage: 'list' }); if (await send(p, n)) onPart({ done, total: jobs.length, place: p.id, stage: 'list', listed: p.id }); } }));
      say();
      for (const p of up) if (current(p) && !errors.some((e) => e.place === p.id && !e.error.here) && out.delete(p.id)) marks++;
      onPart({ done, total: jobs.length });
      return { errors, sent: done, changed, safe, more: more2, holes: holes() };
    } finally { busy = null; if (moving) { moving = false; marks++; } } }),
    /** Joins many lists into one and removes parts nobody needs. Only when every place answers. */
    tidy: ({ force = false, grace = GRACE } = {}) => talking(async () => { await prove(grace); return inLine(async () => {
      await commit();
      if (holes().length || errorsIn()) return { done: false };
      const need = tree.needed(), beats = better(need); let removed = 0;
      // First a part is only marked. It goes after two weeks, so a device that was away can still say it needs it.
      // Another part stands in for it only when that one really lies at as many places. One that is known by name alone may be damaged, or never have been sent.
      const reach = (n) => firmOnes().filter((p) => has(p, n)).length, instead = (q, p) => tree.idle(q) === undefined && (reach(p) ? beats(q, p) > 0 && firmOnes().filter((x) => has(x, q) && proved.get(x.id)?.has(q)).length >= Math.min(reach(p), copies) : reach(q) > 0 || mine(q));
      const spare = (p) => !tree.packChunks(p).some(([c]) => need.has(c) && !tree.where(c).some(([q]) => q !== p && instead(q, p)));
      // One after the other, the one at the fewest places first: of two that hold the same, one stays.
      for (const p of tree.packs().sort((a, b) => reach(a) - reach(b))) if (tree.idle(p) === undefined && spare(p)) op({ o: 'idle', p, t: tree.tick() });
      const free = tree.packs().filter((p) => tree.idle(p) !== undefined && spare(p));
      const drop = places.some((p) => p.keepAll?.()) ? [] : free.filter((p) => now() - tree.idle(p) >= grace);
      for (const p of drop) op({ o: 'drop', p, t: tree.tick() });
      const said = await commit();
      if (force || lists > SNAP_AFTER || (lists > SNAP_SOON && cheap())) {
        const old = [...seen], name = make('l'), body = await deflate(utf8(JSON.stringify({ v: 1, snap: { ...lastOf }, ops: tree.dump() })));
        if (body.length <= MOST) { const b = seal(keys.obj, name, body); await store(name, b); seen.add(name); note(name, tree.dump()); snap = { ...lastOf }; for (const p of places) if (!p.reads) { await p.put(name, b); arrived(p, name, b.length); } for (const n of old) { for (const p of places) if ((has(p, n) || worn(p, n)) && await p.remove(n)) { gone(p, n); forgive(p, n); } await local.remove(n); here.delete(n); seen.delete(n); } lists = 1; unsent.length = 0; const ended = new Set(old.filter((n) => ![...at.values()].some((m) => m.has(n)))); for (const l of names.values()) for (const n of l) if (ended.has(n)) l.delete(n); marks++; }
      }
      // The list that says so goes first, so no other device looks for a part that is not there any more.
      if (drop.length && said && seen.has(said)) { const b = await local.get(said); for (const p of places) if (!p.reads && !has(p, said)) await p.put(said, b).then(() => arrived(p, said, b.length), () => {}); if (unsent.length) { await mark?.set(seq).catch(() => {}); unsent.length = 0; } }
      for (const n of drop) { for (const p of places) if ((has(p, n) || worn(p, n)) && await p.remove(n)) { gone(p, n); forgive(p, n); removed++; } await local.remove(n); here.delete(n); }
      // A device that could not see a part at a place left it there when it gave it up.
      for (const p of places) if (!p.reads && !p.keepAll?.()) for (const n of [...at.get(p.id).keys()]) if (tree.gone(n) && await p.remove(n)) { gone(p, n); removed++; }
      return { done: true, dropped: drop.length, removed };
    }); }),
    /** Whether `join` has something to do. `far`: also with parts that are not on this device any more. */
    loose: (far = false) => !!looseOnes(far).length,
    /**
     * Writes many small parts, and ones that hold mostly what nobody needs any more, anew as one full part. One such step at a time. The
     * old ones stay where they are. Only when the new one lies at as many places and was read back from there does tidy() mark them, and
     * they go two weeks later. So it can stop at any moment, and two devices that do it at once only do it twice.
     */
    join: ({ far = false } = {}) => talking(async () => {
      if (holes().length || errorsIn() || hurt.size) return { joined: 0 }; const [bin] = looseOnes(far); if (!bin) return { joined: 0 };
      const x = await joined(bin, (n) => readObject(n)); return inLine(async () => { await store(x.name, x.bytes); op({ o: 'pack', p: x.name, c: x.c }); for (const y of bin) if (tree.idle(y.name) !== undefined) op({ o: 'idle', p: y.name, t: tree.tick() }); /* its two weeks begin now */ await commit(); return { joined: bin.length }; });
    }),
    /** Whether this is a part of these files, as far as their lists say. Everything that is not a part counts as one of ours. */
    ours: (name) => ours(name),
    /** Keeps a part on this device, so it opens without a connection. */
    async hold(name) { if (mine(name)) return; await lookFor(name); const { b, last } = await good(name, places); if (!b) throw last ?? new Error('No storage place has this part right now.'); await store(name, b); },
    /** What would be missing if nothing were left but these places: parts, also those of the bin and of older versions, and lists. `whole`: the places that have all of it alone. */
    without(ids) {
      const named = [...seen].filter((n) => !covered(n)), maps = ids.map((id) => at.get(id)).filter(Boolean), pieces = [...tree.needed()].filter((c) => !perished(c)), unsaved = ops.some((o) => o.n) ? 1 : 0;
      // Piece by piece: a part that lies there may hold what one that is missing holds too. What only waits to be packed is in no part at all.
      const lack = (l) => { const gone = new Set(); for (const c of pieces) { const w = tree.where(c).map(([p]) => p); if (!w.some((n) => l.some((m) => m.has(n)))) gone.add(w.find(mine) ?? w[0] ?? c); } return gone; }, gone = [...lack(maps)];
      return { parts: gone.length, bytes: gone.reduce((n, x) => n + (sizes.get(x) ?? waiting.get(x) ?? 0), 0), lists: named.filter((n) => !maps.some((m) => m.has(n))).length + unsaved, whole: ids.filter((id) => { const m = at.get(id); return !!m && !unsaved && !lack([m]).size && named.every((n) => m.has(n)); }) };
    },
    /** Parts and lists that are damaged at these places and were not mended yet, and at which ones. */
    damaged(ids) { const packs = new Set(tree.packs()), at = [], all = new Set(); for (const id of ids) { const l = [...doubts.get(id)?.keys() ?? []].filter((n) => packs.has(n) || (seen.has(n) && !covered(n))); if (l.length) at.push(id); for (const n of l) all.add(n); } return { parts: all.size, places: at }; },
    /** Files of which something does not open here and lies nowhere else: an older version, or one in the bin. The screens name the others themselves. */
    spoiled() { if (![...hurt.values()].some((x) => x.size)) return []; return tree.all().filter((x) => x.kind === 'file' && tree.versions(x.id).some((v) => (v.id !== x.version || tree.inTrash(x.id)) && v.c.some(perished))).map(({ id, name }) => ({ id, name })); },
    /** Waits until what was found damaged is written down, as far as that works. */
    settled: async () => { await recall(); },
    /** Somebody asked for it, so what could not be mended is tried again now. */
    hurry() { if (hurt.size) marks++; hurt.clear(); for (const l of doubts.values()) for (const d of l.values()) d.n = 0; },
    /** Damaged here, and no other good one is known. */
    ruined: (n) => hurt.has(n) && ruined(n),
    holds: (place, name) => (place === 'here' ? mine(name) : !!at.get(place)?.has(name)),
    /** What lies at a place, as it was seen last: [name, size], also parts that no list here names. */
    namesAt: (place) => new Map(at.get(place) ?? []),
    /** Somebody else put a part there, or took it away when it has no size. */
    met: (place, name, size) => { const l = at.get(place); if (size) l?.set(name, size); else l?.delete(name); },
    /** What is here and not at enough places yet, contents first, for somebody who sends it on without the key. */
    behind() {
      const firm = places.filter((p) => !p.extra && !p.reads), want = Math.min(copies, firm.length), have = (n) => firm.filter((p) => at.get(p.id).has(n)).length;
      return [...tree.packs().filter((n) => mine(n) && have(n) < want), ...[...seen].filter((n) => mine(n) && !covered(n) && have(n) < firm.length)];
    },
    /** Everything that is needed to open what is in here, contents first. */
    whole: () => [...tree.packs().filter((n) => tree.idle(n) === undefined), ...[...seen].filter((n) => !covered(n))],
    /** Parts at a place that no list names and that do not open with this key: they belong to the private vault or to another drive, and only look like the others. `skip` knows some of them already. */
    async strangers(place, skip = () => false) {
      const p = places.find((x) => x.id === place) ?? place, l = at.get(p.id) ?? await p.list(), known = new Set(tree.packs()), out = []; // a place that is let go is asked what it holds
      for (const [n, s] of l) if (n[0] === 'p' && !known.has(n) && !skip(n)) try { await openRange(keys.obj, n, s, 0, 1, (a, b) => p.get(n, a, b)); } catch (e) { if (e instanceof Damaged) out.push(n); else if (!e.missing) throw e; }
      return out;
    },
    /** Lets go of contents on this device that are safe elsewhere. Gives the bytes freed. */
    makeRoom: (keep = 0) => talking(() => inLine(async () => { if (!(await recall())) return 0; let total = 0, freed = 0; const p = [...here].filter((n) => n[0] === 'p'); for (const n of p) total += sizes.get(n); for (const n of p) { if (total <= keep) break; const firm = places.filter((x) => !x.extra); if (firm.some((x) => worn(x, n)) || firm.filter((x) => at.get(x.id).has(n)).length < Math.max(1, Math.min(copies, firm.length))) continue; await local.remove(n); here.delete(n); total -= sizes.get(n); freed += sizes.get(n); } return freed; })),
    /** Reads every part at every place again and says what does not open. `unread`: the place did not answer, so nothing is known about that part.
     *  `lost`: no good one is known, here or at another place. */
    async verify({ onPart = () => {}, deep = true } = {}) {
      const bad = []; let i = 0; await recall(); /* a part that no list here names belongs to something else of the same person, and this key does not open it */ const all = places.flatMap((p) => [...at.get(p.id).keys(), ...doubts.get(p.id)?.keys() ?? []].filter((n) => (n[0] === 'p' && tree.knows(n)) || n[0] === 'l').map((n) => [p, n]));
      const look = async (p, n) => { const want = deep ? sizes.get(n) : 24, b = await p.get(n, 0, want); if (deep ? !await opens(n, b) : b.length < want) throw new Damaged(); };
      for (const [p, n] of all) {
        await onPart({ done: i++, total: all.length, place: p.id }); const silent = (e) => !!(e.again || e.signIn || e.until);
        // A connection that broke off says nothing about the part, so an answer that is not clear is asked for once more.
        try { try { await look(p, n); } catch (e) { if (e instanceof Damaged || e.missing || silent(e)) throw e; await look(p, n); } if (deep && worn(p, n)) arrived(p, n, sizes.get(n)); }
        catch (e) { if (silent(e)) bad.push({ place: p.id, part: n, error: e, unread: true }); else if (has(p, n) || worn(p, n)) { doubt(p, n); bad.push({ place: p.id, part: n, error: e }); } }
      }
      for (const b of bad) if (!b.unread && !mine(b.part) && !places.some((p) => has(p, b.part))) b.lost = true; return bad;
    },
    /** What lies there of these files. Parts of something else are not counted, so a number never tells that there is more. */
    usage() { const out = {}; for (const p of places) { let b = 0, n = 0; for (const [k, s] of at.get(p.id)) if (ours(k)) { b += s; n++; } out[p.id] = { bytes: b, parts: n }; } let b = 0; for (const n of here) b += sizes.get(n) ?? 0; return { places: out, here: { bytes: b, parts: here.size } }; },
  };
  function looseOnes(far) {
    const firm = firmOnes(), want = Math.min(copies, firm.length), need = tree.needed(), all = []; let away = 0; if (!want) return [];
    for (const n of tree.packs()) {
      if (hurt.has(n) || firm.filter((p) => has(p, n)).length < want || (!mine(n) && (!far || away >= 32))) continue;
      // One that was marked too early, because its file was written down a moment later, holds something that is in no other part. It counts here too.
      const only = new Set(), c = tree.packChunks(n).filter(([c]) => need.has(c) && !tree.where(c).some(([q]) => q !== n && tree.idle(q) === undefined)), live = c.reduce((k, [, , len]) => k + len, 0), was = sizes.get(n); for (const [id] of c) only.add(id);
      if (!live || live > FULL || (live > FULL / 4 && live > was / 2)) continue; if (!mine(n)) away++; all.push({ name: n, size: live, was, only });
    }
    return bins(all).filter((b) => b.length >= 8 || b.reduce((k, x) => k + x.was, 0) - fits(b.reduce((k, x) => k + x.size, 0)) >= 8 * MIB);
  }
  /** Before a part stands in for another one, it is read back from each place and opened. Not more than a few at a time. */
  const proved = new Map();
  /** Of two parts that hold the same, the one stays that holds more of what is needed, then the smaller one. */
  const better = (need) => { const live = new Map(), of = (n) => { if (!live.has(n)) live.set(n, tree.packChunks(n).reduce((k, [c, , len]) => k + (need.has(c) ? len : 0), 0)); return live.get(n); }; return (q, p) => of(q) - of(p) || sizes.get(p) - sizes.get(q) || (q < p ? 1 : -1); };
  async function prove(grace) {
    const need = tree.needed(), firm = firmOnes(), todo = new Set(), beats = better(need); let size = 0;
    for (const p of tree.packs()) {
      const i = tree.idle(p); if ((i !== undefined && now() - i < grace) || !firm.some((x) => has(x, p))) continue; const by = new Set(); let all = true;
      for (const [c] of tree.packChunks(p)) if (need.has(c)) { const q = tree.where(c).map(([n]) => n).filter((n) => n !== p && tree.idle(n) === undefined && beats(n, p) > 0); if (!q.length) { all = false; break; } for (const n of q) by.add(n); } if (all) for (const n of by) todo.add(n);
    }
    for (const n of todo) { if (size > 64 * MIB) break; for (const p of firm) if (has(p, n) && !proved.get(p.id)?.has(n)) try { size += sizes.get(n); if (await opens(n, await p.get(n, 0, sizes.get(n)))) (proved.get(p.id) ?? proved.set(p.id, new Set()).get(p.id)).add(n); else doubt(p, n); } catch { /* not now, so the other one stays */ } }
  }
  /** Joining the lists costs about what the largest one weighs, which is the joined one of last time. So it is done once the others weigh as much. */
  const cheap = () => { let most = 0, all = 0; for (const l of seen) { const n = sizes.get(l) ?? MIB; all += n; most = Math.max(most, n); } return most * 2 <= all; };
  const errorsIn = () => missing.size > 0, ours = (n) => n[0] !== 'p' || tree.knows(n);
  // What another window writes is taken in as it happens, after what is here already.
  local.hear?.((names) => void inLine(() => take(names)).catch(() => {}));
  return inLine(() => vault.load());
}
