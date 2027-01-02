// The private vault: files with a lock of their own inside one account (docs/PRIVATE-VAULT.md). The account key opens the note
// that there is one, and nothing in it. While it is closed this file knows no name and no number of files.
import { b64, concat, nameOf, unb64, utf8 } from './bytes.js';
import { AccountError } from './accounts/errors.js';
import { Damaged, makeSlot, newId, newKdf, newRecovery, newVaultKey, openSlot, passwordKeys, recoveryKeys, WrongPassword } from './keys.js';
import { isName } from './object.js';
import { makeRecord, nextRecord, openWithPassword, openWithRecovery, readData } from './record.js';
import { hash, random } from './sodium.js';
import { ROOT } from './tree.js';
import { openVault } from './vault.js';

/** What the screens call its top folder. */
export const NOOK = 'nook', TITLE = 'Private vault';
export const TRIES = 10, WAITS = [0, 0, 0, 0, 1, 2, 5, 15, 15].map((m) => m * 60_000), MINUTES = [1, 3, 10, 20, 60];
const MOVED = 'That is in the private vault. Move it out first.';

// ---- Names that only its key can tell from all others ----
const ABC = 'abcdefghijklmnopqrstuvwxyz234567';
function unname(s) { const out = new Uint8Array(16); let bits = 0, v = 0, at = 0; for (const c of s) { v = (v << 5) | ABC.indexOf(c); bits += 5; if (bits >= 8 && at < 16) { bits -= 8; out[at++] = (v >>> bits) & 255; v &= (1 << bits) - 1; } } return out; }
export function hiddenNames(nk) {
  const key = hash(32, nk, utf8('ms1 hidden names')), mark = (kind, r) => hash(16, key, concat(utf8(kind), r)).subarray(0, 8), seen = new Map();
  return {
    make(kind) { const r = random(8); return kind + nameOf(concat(r, mark(kind, r))); },
    out: (n) => `p${n.slice(1)}`,
    /** The name inside, or "" for a part of somebody else. */
    in(n) {
      if (seen.has(n)) return seen.get(n); let is = '';
      if (isName(n) && n[0] === 'p') { const b = unname(n.slice(1)), r = b.subarray(0, 8); for (const kind of ['p', 'l']) { const m = mark(kind, r); if (m.every((x, i) => x === b[8 + i])) is = kind + n.slice(1); } }
      if (seen.size > 200_000) seen.clear(); seen.set(n, is); return is;
    },
  };
}
/** A place, or the store of this device, as the private vault sees it: only its own parts, under their names inside. */
export function veiled(p, names, listed, met, ready) {
  const mine = (l) => { const m = new Map(); for (const [n, s] of l) { const i = names.in(n); if (i) m.set(i, s); } return m; };
  return {
    id: p.id, kind: p.kind, extra: p.extra, last: p.last, reads: p.reads, keepAll: p.keepAll, alone: p.alone && ((f) => p.alone(f)), takes: p.takes && ((n, s, t) => p.takes(names.out(n), s, t)),
    list: async (o = {}) => mine(listed?.() ?? await p.list(o.known ? { ...o, known: { has: (n) => { const i = names.in(n); return !!i && o.known.has(i); } } } : o)),
    get: (n, ...a) => p.get(names.out(n), ...a), put: async (n, b, o = {}) => { await ready?.(); const r = await p.put(names.out(n), b, n[0] === 'l' ? { ...o, list: true } : o); met?.(names.out(n), b.length); return r; },
    remove: async (n, ...a) => { const r = await p.remove(names.out(n), ...a); if (r) met?.(names.out(n), 0); return r; },
    tell: p.tell && ((l) => p.tell(l.map(([n, s]) => [names.out(n), s]))), hear: p.hear && ((f) => p.hear((l) => f([...mine(l)]))),
  };
}

export const codeTrouble = (kind, code) => {
  const c = String(code ?? '');
  if (kind === 'pin') return !/^\d+$/.test(c) ? 'A PIN has digits only.' : c.length < 6 ? 'A PIN needs at least 6 digits.' : c.length > 12 ? 'A PIN has at most 12 digits.' : /^(\d)\1+$/.test(c) || '01234567890123'.includes(c) || '98765432109876'.includes(c) ? 'That PIN is guessed first. Pick another one.' : '';
  return [...c].length < 8 ? 'The password needs at least 8 characters.' : '';
};

/**
 * `h` is what the account gives it: me() and its vault(), change(f) for the locked record, and the line of work.
 * Everything here is asked for with the requests in `ops`.
 */
export function createNook(h) {
  const { platform, kv, now, work, cost } = h;
  let n = null; // while open: { nk, id, names, vault, closing, jobs, last }
  let draft = null, shown = false, row = null, rowOf = '', line = Promise.resolve(), ticker, noting = Promise.resolve();
  const inLine = (f) => { const r = line.then(f); line = r.catch(() => {}); return r; };
  const field = () => h.me()?.data?.nook, isOpen = () => !!n && !n.closing;
  /** A hidden one is not named in the list of work either. */
  const shy = () => !!field()?.hidden, title = () => (shy() ? 'Files' : TITLE), more = () => (shy() ? {} : { way: NOOK });
  const needOpen = () => { h.need(); if (!isOpen()) throw new AccountError('nook', 'The private vault is closed.'); return n; };

  // ---- What this device keeps for it ----
  const at = () => `nook ${h.me().vault}`;
  async function look() { const k = at(); if (rowOf !== k) { row = (await kv.get(k)) ?? {}; rowOf = k; } const f = field(); if (row.id && f?.id !== row.id && draft?.id !== row.id) { await wipe(row.id); row = {}; await kv.delete(k); } return row; }
  /** One at a time, each on what the last one left. */
  const keep = (f) => { const r = noting.then(async () => { await look(); row = { ...row, ...f(row) }; for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k]; await kv.set(at(), row); return row; }); noting = r.catch(() => {}); return r; };
  const wipe = async (id) => { await platform.wipe?.(id); await Promise.resolve().then(() => platform.face?.drop({ id })).catch(() => {}); };

  // ---- Opening ----
  const places = () => h.vault().places.filter((p) => p.kind !== 'radicle'), firm = (v = h.vault()) => v.places.filter((p) => p.kind !== 'radicle' && !p.extra && !p.reads);
  let turns = 0; // goes up with every change in here
  let heard = false; // in a round of sending the lists of the places were just read
  const usePlaces = () => { const one = n; if (n) n.vault.setPlaces(places().map((p) => veiled(p, n.names, () => (heard ? h.vault().namesAt(p.id) : null), (x, size) => h.vault()?.met(p.id, x, size), () => h.keyed?.(p, one.id))), h.me().data.copies ?? 2); };
  async function enter(nk) {
    const f = field(); try { readData(f.shut, nk); } catch { throw new Damaged(); }
    if (n) { n.closing = false; n.last = now(); told(); return; }
    const names = hiddenNames(nk), one = { nk, id: f.id, names, closing: false, jobs: new Set(), last: now() };
    one.vault = await openVault({ vk: nk, make: names.make, dev: h.device().id, local: veiled(await platform.parts(f.id), names), now, emit: (e) => { if (e.type === 'changed' && n === one) { turns++; h.changed(); void note(); if (!e.heard) h.soon(); } } });
    if (field()?.id !== f.id) return; n = one; await keep((r) => ({ id: f.id, ...(r.taking ? { taking: undefined, cut: r.taking.files } : {}) })); usePlaces(); clearInterval(ticker); ticker = setInterval(tick, 2000); ticker.unref?.(); told(); h.changed(); h.soon(100);
  }
  const told = () => h.tell();
  const minutes = () => (MINUTES.includes(row?.minutes) ? row.minutes : h.small() ? 3 : 20), leaves = () => row?.leave ?? true;
  /** The screens hear of it a little before, so that what is being written can be kept. */
  const tick = () => { if (!isOpen()) return; const left = minutes() * 60_000 - (now() - n.last); if (left < 0) void shut(); else if (left < 12_000 && n.soon !== n.last) { n.soon = n.last; h.emit('nook', { open: true, soon: true }); } };
  /** The door closes at once. The key goes when the work that needs it has ended. */
  async function shut() {
    if (!n || n.closing) return; const one = n; one.closing = true; shown = false; clearInterval(ticker); told(); h.changed(); h.emit('nook', { open: false });
    while (one.jobs.size) await Promise.allSettled([...one.jobs]); if (n !== one || !one.closing) return;
    await note(); if (n === one && one.closing) { n = null; told(); }
  }
  /** With the whole app: what ran is stopped. Something that does not answer, such as a photo that never loads, does not hold the lock open. */
  async function drop() { draft = null; shown = false; clearInterval(ticker); const one = n; if (!one) return; one.closing = one.stopped = true; let t; await Promise.race([Promise.allSettled([...one.jobs]), new Promise((ok) => { t = setTimeout(ok, 3000); })]); clearTimeout(t); await note().catch(() => {}); if (n === one) n = null; }
  const hold = (ended) => { const one = n, p = Promise.resolve(ended).catch(() => {}); one.jobs.add(p); void p.finally(() => { one.jobs.delete(p); one.last = Math.max(one.last, now()); }); return ended; };

  /** Files going in from the device. How many there were is kept, without a name, so that a person is told when the app was closed in the middle. */
  const taking = (w, files) => {
    const one = n, mine = w.id; void keep(() => ({ taking: { id: mine, files: files() ?? 1 }, cut: undefined })).catch(() => {}); hold(w.ended);
    const end = (stopped) => keep((r) => (r.taking?.id === mine ? { taking: undefined, ...(stopped ? { cut: r.taking.files } : {}) } : {})).catch(() => {}); w.ended.then(() => end(false), () => end(one.stopped));
  };

  // ---- PIN, password, face ----
  const pinKey = (dk, code, kdf) => hash(32, dk, passwordKeys(code, kdf).key);
  async function setPin(nk, id, code) {
    const dk = random(32), kdf = newKdf(undefined, cost), slot = makeSlot('pin', id, pinKey(dk, code, kdf), nk), key = await Promise.resolve().then(() => platform.secret.put(b64(dk))).catch(() => null);
    if (!key) throw new Error('This device cannot keep a PIN. Choose a password.');
    await keep(() => ({ id, pin: { kdf, slot, key }, left: TRIES, next: undefined }));
  }
  /** Counts before it tries, so closing the app in the middle wins nothing. */
  async function tried(f) {
    const r = await look(), left = r.left ?? TRIES, pin = field().kind === 'pin'; if ((r.next ?? 0) > now()) throw Object.assign(new AccountError('wait', 'Too many tries. Wait a little.'), { until: r.next });
    await keep(() => ({ left: Math.max(0, left - 1) })); let nk; try { nk = await f(r); } catch (e) {
      if (!(e instanceof WrongPassword)) { await keep(() => ({ left })); throw e; }
      const over = pin && left <= 1; await keep(() => ({ next: now() + (WAITS[TRIES - left] ?? WAITS.at(-1)) || undefined, ...(over ? { pin: undefined, left: undefined, next: undefined } : left <= 1 ? { left: 1 } : {}) })); told();
      throw over ? new AccountError('over', 'That was the last try. The recovery code of the vault opens it now.') : Object.assign(new AccountError('wrong', pin ? 'That is not the PIN.' : 'That is not the password of the vault.'), pin ? { empty: undefined, left: left - 1 } : {});
    }
    await keep(() => ({ left: undefined, next: undefined })); return nk;
  }
  const byCode = (code) => inLine(() => tried(async (r) => {
    const f = field(); if (f.kind === 'pin') {
      if (!r.pin) throw new AccountError('code', 'This device has no PIN for the vault yet. Type its recovery code once.');
      const dk = await Promise.resolve().then(() => platform.secret.get(r.pin.key)).then(unb64).catch(() => null); if (!dk) { await keep(() => ({ pin: undefined })); throw new AccountError('code', 'This device lost the PIN. Type the recovery code of the vault once.'); }
      return openSlot('pin', f.id, pinKey(dk, code, r.pin.kdf), r.pin.slot);
    }
    if (!f.shut.slots.password) throw new AccountError('code', 'Type the recovery code of the vault once.'); return openWithPassword(f.shut, code).vk;
  }));
  const bySheet = (sheet) => { try { return openWithRecovery(field().shut, sheet).vk; } catch (e) { throw e instanceof WrongPassword ? new AccountError('wrong', 'That is not the recovery code of the vault. It has 8 groups of 4 letters and digits.') : e; } };
  const proof = (o) => (o.sheet ? bySheet(o.sheet) : byCode(String(o.old ?? '')));
  function checkCode(kind, code) {
    if (!['pin', 'password'].includes(kind)) throw new Error('Choose a password or a PIN.'); const t = codeTrouble(kind, code); if (t) throw new AccountError('weak', t); const r = h.me().record; if (!r.slots.password) return;
    // One secret for both would be one lock.
    let same = true; try { openWithPassword(r, code); } catch (e) { if (!(e instanceof WrongPassword)) throw e; same = false; } if (same) throw new AccountError('weak', 'That is the password of your account. The vault needs another one.');
  }
  const write = (f) => h.change((d) => { if (!d.nook) throw new AccountError('gone', 'The private vault is not there any more.'); const x = f(d.nook); return { ...d, nook: { ...x, rev: (x.rev ?? 1) + 1, at: now() } }; });
  /** A new password for every device, or a new PIN for this one. */
  async function setCode(nk, kind, code) {
    if (kind === 'pin') await setPin(nk, field().id, code);
    await write((x) => { const kdf = kind === 'password' ? newKdf(undefined, cost) : undefined, shut = nextRecord(x.shut, nk, { kdf, ...(kdf ? { passwordKey: passwordKeys(code, kdf).key } : {}) }); if (!kdf) { delete shut.slots.password; delete shut.kdf; } return { ...x, kind, shut }; });
    if (kind === 'password') await keep(() => ({ pin: undefined, left: undefined, next: undefined }));
  }
  /** A face or a finger that the device knows today. It keeps the key itself, or locks it: `box` is what there is to keep here. */
  const canFace = () => !!platform.face, noFace = () => { const id = row?.id ?? field()?.id; if (row?.guard && id) void Promise.resolve().then(() => platform.face?.drop({ id })).catch(() => {}); return { guard: undefined }; };
  async function face(nk, why) {
    if (!canFace()) return { yes: false, why: 'none' }; const r = await Promise.resolve().then(() => platform.face.keep({ id: field().id, text: b64(nk), why })).catch(() => ({ yes: false, why: 'none' })); if (!r.yes) return { yes: false, why: r.why };
    await keep(() => ({ guard: r.box })); told(); return { yes: true };
  }

  // ---- Sending without the key, and ending a move ----
  /** Writes down what is still on its way, so that it goes on while the door is closed. */
  const note = () => { const one = n; if (!one) return Promise.resolve(); const out = (l) => l.map((x) => [one.names.out(x), x[0] === 'l' ? 1 : 0]); void renamed().catch(() => {}); return keep(() => (n === one ? { send: out(one.vault.behind()), all: out(one.vault.whole()) } : {})); };
  /** What a place no longer has of it, although it was there once. Only what this device can send again. */
  async function lost(to, lack) {
    const gone = (row?.all ?? []).filter(([x, list]) => !row.send?.some(([y]) => y === x) && lack(x, list)); if (!gone.length) return []; const here = await (await platform.parts(row.id)).list(); return gone.filter(([x]) => here.has(x));
  }
  async function sendRest(signal) {
    if (!row?.id) return []; const main = h.vault(), local = await platform.parts(row.id), to = firm(), want = Math.min(h.me().data.copies ?? 2, to.length), errors = [], failed = new Set(), have = (x) => to.filter((p) => main.holds(p.id, x)).length; if (!to.length) return [];
    // A part that this device put together with others has another name by now. With the vault open it is written down anew.
    const had = row.send?.length ? await (await platform.parts(row.id)).list() : new Map(), todo = [...(row.send ?? []).filter(([x]) => had.has(x) || have(x)), ...(to.every((p) => main.answers(p.id)) ? await lost(to, (x, list) => have(x) < (list ? to.length : want)) : [])]; if (!todo.length) return [];
    const put = async (p, x, list) => { signal?.throwIfAborted(); if (failed.has(p.id) || main.holds(p.id, x)) return; try { const b = await local.get(x); await h.keyed?.(p, row.id); await p.put(x, b, { signal, list: !!list }); main.met(p.id, x, b.length); } catch (e) { signal?.throwIfAborted(); errors.push({ place: p.id, error: e }); failed.add(p.id); } };
    for (const [x, list] of todo) if (!list) for (const p of to) if (have(x) < want) await put(p, x);
    // A list goes out only when everything that it names is somewhere.
    if (todo.every(([x, list]) => list || have(x))) for (const [x, list] of todo) if (list) for (const p of to) await put(p, x, true);
    await keep(() => ({ send: todo.filter(([x, list]) => have(x) < (list ? to.length : want)) })); return errors;
  }
  /** Is everything about this item still as it was when it was copied? */
  const printOf = (v, id) => b64(hash(16, null, utf8(JSON.stringify([id, ...v.tree.under(id).sort()].map((k) => { const x = v.item(k); return [k, x?.version, x?.versions, x?.name, x?.parent, x?.trash]; })))));
  const partsOf = (v, ids) => [...new Set(ids.flatMap((id) => [id, ...v.tree.under(id)]).flatMap((id) => v.versions(id)).flatMap((x) => x.c).map((c) => v.tree.where(c)[0]?.[0]).filter(Boolean))];
  const safe = (names, v = h.vault(), copies = h.me().data.copies ?? 2) => { const to = firm(v), want = Math.min(copies, to.length); return !want || names.every((x) => to.filter((p) => v.holds(p.id, x)).length >= want); };
  /** Small parts that were put together have other names since. The copy itself knows them, as long as the vault it is in is open. */
  async function renamed() {
    if (!n?.vault) return; const one = n, r = await look(), now1 = (m, dir) => { const v = dir === 'moves' ? one.vault : m.drive ? null : h.vault(); if (!m.to || !v?.item(m.to)) return m.parts; const p = partsOf(v, [m.to]); return dir === 'moves' ? p.map((x) => one.names.out(x)) : p; };
    const fix = (x) => Object.fromEntries(['moves', 'outs'].filter((d) => x[d]?.length).map((d) => [d, x[d].map((m) => ({ ...m, parts: now1(m, d) }))])); const f = fix(r); if (Object.entries(f).some(([d, l]) => JSON.stringify(l) !== JSON.stringify(r[d]))) await keep(fix);
  }
  let ending = Promise.resolve(false); const endMoves = () => (ending = ending.catch(() => {}).then(endThem));
  /** The old ones go when the new ones are safe. A move may be from or to another drive (`drive`), which is opened for it. */
  async function endThem() {
    const r = await look(), main = h.vault(); let again = false; if (!main) return false; await renamed();
    for (const dir of ['moves', 'outs']) {
      if (dir === 'outs' && !n?.vault) continue; const done = new Set();
      for (const m of r[dir] ?? []) {
        const s = m.drive ? await h.other?.(m.drive) : null; if (m.drive && !s) { if (s === undefined) done.add(m.from); continue; }
        const v = dir === 'outs' ? n?.vault : s?.vault ?? main; if (!v) continue;
        if (!v.item(m.from)) { done.add(m.from); continue; } if (!(dir === 'outs' && s ? safe(m.to && s.vault.item(m.to) ? partsOf(s.vault, [m.to]) : m.parts, s.vault, s.copies) : safe(m.parts))) continue;
        // Changed in the meantime: both stay, and the person hears of it.
        if (printOf(v, m.from) !== m.print) { done.add(m.from); h.emit('nook', { changed: 1 }); continue; }
        await v.loosen([m.from]); done.add(m.from); again = true; if (dir === 'outs') n.rewrite = true; else if (s) await s.rewrite(); else await keep(() => ({ rewrite: true }));
      }
      if (done.size) { await keep((x) => ({ [dir]: (x[dir] ?? []).filter((m) => !done.has(m.from)) })); told(); }
    }
    return again;
  }

  /** Copies one item with everything in it, all its versions and marks, from one vault into the other. */
  async function copyOver(from, to, id, parent, step) {
    const made = [];
    const go = async (one, under, top) => {
      const it = from.item(one); let made1;
      if (it.kind === 'folder') made1 = await to.folder(under, it.name);
      else for (const v of from.versions(one).reverse()) { const src = { size: v.size, read: (a, b) => from.read(one, a, b - a, v.id) }, o = { mtime: v.mtime, more: true, signal: step.signal, onPart: (x) => step.at(x) }; if (made1) await to.write(made1, src, o); else made1 = await to.add(under, it.name, src, o); step.past(v.size); }
      if (!made1) made1 = await to.add(under, it.name, { size: 0, read: async () => new Uint8Array(0) }, { more: true }); if (top) made.push(made1);
      await to.done(); const shownNow = it.versions > 1 && from.versions(one)[0]?.id !== it.version; if (shownNow) { const i = from.versions(one).findIndex((v) => v.id === it.version); if (i > 0) await to.bringBack(made1, to.versions(made1)[i].id); }
      for (const f of ['star', 'color', 'note', 'tags']) if (it[f] && (f !== 'tags' || it.tags.length)) await to.mark(made1, f, it[f]);
      if (it.kind === 'folder') for (const k of [...from.list(one), ...from.tree.list(one, { trash: true })]) await go(k.id, made1);
      if (it.trash) await to.trash(made1);
    };
    try { await go(id, parent, true); return made[0]; } catch (e) { if (made.length) await to.forget(made).catch(() => {}); throw e; }
  }
  const weigh = (v, ids) => ids.flatMap((id) => [id, ...v.tree.under(id)]).flatMap((id) => v.versions(id)).reduce((s, x) => s + x.size, 0);
  const tops = (v, ids) => ids.filter((id) => v.item(id) && !ids.some((o) => o !== id && v.tree.under(o).includes(id)));
  /** `side`: the drive the files are in or go to, when that is not the first one. */
  function cross(dir, ids, parent, keepBoth, side) {
    const one = needOpen(), main = side?.vault ?? h.vault(), from = dir === 'in' ? main : one.vault, to = dir === 'in' ? one.vault : main, list = tops(from, ids), total = weigh(from, list), where = dir === 'in' ? 'moves' : 'outs';
    const w = work.start(shy() ? 'check' : NOOK, title(), async (j) => {
      let base = 0; const made = [], step = { signal: j.signal, at: (x) => { void j.step({ done: base + x }).catch(() => {}); }, past: (x) => { base += x; } };
      for (const id of list) {
        await j.step({ done: base }); const print = printOf(from, id), fresh = await copyOver(from, to, id, parent, step); made.push(fresh); if (keepBoth) continue;
        const parts = partsOf(to, [fresh]).map((x) => (dir === 'in' ? one.names.out(x) : x)); await keep((r) => ({ [where]: [...(r[where] ?? []).filter((m) => m.from !== id), { from: id, to: fresh, print, parts, ...(side ? { drive: side.drive } : {}) }] }));
      }
      await note(); told(); if (!firm(dir === 'in' ? undefined : main).length) await endMoves(); h.soon(50); side?.soon(50); return { items: made };
    }, { total, more: shy() ? {} : { way: dir } });
    hold(w.ended); side?.hold?.(w.ended); w.ended.catch(() => {}); return { work: w.id, count: list.length };
  }

  const ops = {
    /** Makes the key and the recovery code. Nothing is kept until `nook.make` has the last group of that code. */
    'nook.plan': async ({ kind, code }) => { h.need(); if (field()) throw new AccountError('there', 'There is a private vault already.'); checkCode(kind, code); const nk = newVaultKey(), id = newId(), sheet = newRecovery(); draft = { what: 'new', nk, id, sheet, kind, code: String(code) }; return { sheet }; },
    'nook.make': async ({ last }) => {
      h.need(); const d = draft; if (d?.what !== 'new') throw new Error('Begin again, please.'); checkLast(d, last);
      const kdf = d.kind === 'password' ? newKdf(undefined, cost) : undefined, shutRecord = makeRecord({ vault: d.id, vk: d.nk, kdf, passwordKey: kdf && passwordKeys(d.code, kdf).key, recoveryKey: recoveryKeys(d.sheet).key, data: { made: now() } }); if (!kdf) delete shutRecord.kdf;
      await look(); if (d.kind === 'pin') await setPin(d.nk, d.id, d.code);
      try { await h.change((x) => { if (x.nook) throw new AccountError('there', 'There is a private vault already.'); return { ...x, nook: { id: d.id, rev: 1, at: now(), kind: d.kind, shut: shutRecord } }; }); } catch (e) { await keep(() => ({ id: undefined, pin: undefined, left: undefined })); throw e; }
      draft = null; await enter(d.nk); return {};
    },
    'nook.open': async ({ code }) => { h.need(); if (!field()) throw none(); await enter(await byCode(String(code ?? ''))); return {}; },
    /** The way back in, and the first time on a device that has no PIN yet. */
    'nook.recover': async ({ sheet, code, kind = field()?.kind }) => { h.need(); if (!field()) throw none(); const nk = bySheet(sheet); checkCode(kind, code); await look(); await keep(() => ({ ...noFace(), left: undefined, next: undefined })); await setCode(nk, kind, String(code)); await enter(nk); return {}; },
    'nook.face': async ({ why } = {}) => { h.need(); const r = await look(); if (!r.guard || !canFace()) return { yes: false, why: 'none' }; const a = await Promise.resolve().then(() => platform.face.open({ id: field().id, box: r.guard, why })).catch(() => ({ yes: false, why: 'no' })); if (!a.yes) { if (['gone', 'new'].includes(a.why)) { await keep(noFace); told(); } return { yes: false, why: a.why }; } try { await enter(unb64(a.text)); } catch { await keep(noFace); return { yes: false, why: 'gone' }; } await keep(() => ({ left: undefined, next: undefined })); return { yes: true }; },
    'nook.faceOn': ({ why } = {}) => face(needOpen().nk, why), 'nook.faceOff': async () => { needOpen(); await keep(noFace); told(); return {}; },
    'nook.shut': async () => { void shut(); return {}; },
    'nook.touch': () => { if (isOpen()) n.last = now(); return {}; },
    /** The app was left. `busy` while a picker or the camera of the phone lies over it. */
    'nook.left': ({ busy } = {}) => { if (isOpen() && leaves() && !busy) void shut(); return {}; },
    /** The word of their own, typed in the search. Says no in the same way whether there is a vault or not. */
    'nook.knock': ({ word, held, away } = {}) => { h.need(); if (away) { if (shown && !isOpen()) { shown = false; told(); } return {}; } const f = field(), yes = !!f && (held || (!!f.word && f.word === wordOf(word))); if (yes) { shown = true; told(); } return { yes }; },
    'nook.hide': async ({ on, word }) => { needOpen(); const w = word === undefined ? undefined : String(word).trim(); if (w && [...w].length < 4) throw new Error('The word needs at least 4 letters.'); await write((x) => { const y = { ...x, hidden: on === undefined ? x.hidden : !!on }; if (w !== undefined) { if (w) y.word = wordOf(w); else delete y.word; } return y; }); shown = true; return {}; },
    'nook.set': async ({ minutes: m, leave, seen }) => { needOpen(); if (m !== undefined && !MINUTES.includes(m)) throw new Error('Choose one of the times.'); await keep((r) => ({ minutes: m ?? r.minutes, leave: leave ?? r.leave, ...(seen ? { cut: undefined } : {}) })); told(); return {}; },
    'nook.code': async ({ kind, code, ...o }) => { const one = needOpen(); await proof(o); checkCode(kind, code); await setCode(one.nk, kind, String(code)); told(); return {}; },
    'nook.sheet': async (o) => { needOpen(); await proof(o); draft = { what: 'sheet', sheet: newRecovery() }; return { sheet: draft.sheet }; },
    'nook.sheetKept': async ({ last }) => { const one = needOpen(), d = draft; if (d?.what !== 'sheet') throw new Error('Begin again, please.'); checkLast(d, last); await write((x) => { const r = nextRecord(x.shut, one.nk, { recoveryKey: recoveryKeys(d.sheet).key }); if (!x.shut.kdf) delete r.kdf; return { ...x, shut: r }; }); draft = null; return {}; },
    'nook.everything': () => { const v = needOpen().vault; return { items: v.tree.all().filter((x) => !v.tree.inTrash(x.id)).map((x) => h.dress(x)) }; },
    'nook.bin': () => { const v = needOpen().vault; return v.tree.all().filter((x) => x.trash && !v.tree.inTrash(x.parent)).map((x) => h.dress(x)); },
    'nook.takeAllOut': () => { const v = needOpen().vault, ids = [...v.list(ROOT), ...v.tree.list(ROOT, { trash: true })].map((x) => x.id); return ids.length ? cross('out', ids, ROOT) : { count: 0 }; },
    /** Erases it with everything in it. The note with its lock goes last, so a stopped try can be made again. */
    'nook.end': async (o) => {
      const one = needOpen(); await proof(o); one.closing = true; told(); await Promise.allSettled([...one.jobs]); const left = [];
      for (const p of places()) { if (p.reads) continue; try { for (const [x] of await p.list()) if (one.names.in(x) && !(await p.remove(x))) left.push(p.id); } catch { left.push(p.id); } }
      if (left.length && !o.anyway) { one.closing = false; told(); throw Object.assign(new AccountError('left', 'Some parts could not be erased at a storage place. They stay locked. Try again later, or end the vault anyway.'), { empty: false }); }
      n = null; clearInterval(ticker); await h.change((d) => { const { nook: _, ...rest } = d; return rest; }); await wipe(one.id); await kv.delete(at()); row = null; rowOf = ''; shown = false; told(); h.changed(); return {};
    },
  };
  const none = () => new AccountError('gone', 'The private vault is not there any more.');
  const checkLast = (d, last) => { if (String(last ?? '').trim().toUpperCase() !== d.sheet.split(' ').at(-1)) throw new AccountError('wrong', 'That is not the last group of the code.'); };
  const wordOf = (w) => b64(hash(16, h.me().vk, utf8(`ms1 nook word ${String(w ?? '').normalize('NFKC').trim().toLowerCase()}`)));

  return {
    ops, soon: () => h.soon(50), usePlaces, drop, shut, cross, hold, taking, endMoves, look,
    get vault() { return n?.vault; }, get key() { return needOpen().nk; }, get id() { return n?.id ?? field()?.id; }, get open() { return isOpen(); }, get title() { return title(); }, get more() { return more(); },
    /** Does this id belong to the private vault? Only while it is open. */
    owns: (id) => isOpen() && (id === NOOK || (id !== ROOT && !!id && !!n.vault.item(id))),
    refuse: (ids) => { if (ids.some((id) => isOpen() && (id === NOOK || n.vault.item(id)))) throw new AccountError('nook', MOVED); },
    /** What the account record says may have changed on another device. */
    async heard() { const r = await look(), f = field(); if (!f) { if (n) { n = null; clearInterval(ticker); told(); } return; } if (f.kind === 'password' && r.pin) await keep(() => ({ pin: undefined, left: undefined, next: undefined })); },
    /** One round after the files of the account. Gives what went wrong, by place. */
    async sync({ signal } = {}) {
      if (!field()) return []; await look(); let errors = []; const one = n;
      if (one) { heard = true; try { const r = await one.vault.sync({ signal }); errors = r.errors; if (errors.every((e) => e.error.code === 'hurt')) { const t = await one.vault.tidy({ force: !!one.rewrite || errors.some((e) => e.part[0] === 'l') }).catch(() => null); if (t?.done) one.rewrite = false; } } finally { heard = false; } await note(); } else errors = await sendRest(signal);
      if (await endMoves()) h.soon(50); return errors;
    },
    /** True once after files left the normal lists: those are written anew, so the old names are gone. */
    get rewrite() { return !!row?.rewrite; }, rewritten: () => keep(() => ({ rewrite: undefined })),
    get turns() { return turns; },
    /** What of it would go with this device: how many parts are at none of these places, and whether a PIN opens it here. Nothing is named. */
    async left(ids) {
      const r = await look(), main = h.vault(), f = field(), pin = !!r.pin && (!f?.hidden || shown || isOpen()); if (!f || !r.id) return { parts: 0, pin };
      if (n) { const l = n.vault.without(ids.filter((id) => n.vault.places.some((p) => p.id === id))); return { parts: l.parts + l.lists, pin }; }
      const lack = (x) => !ids.some((id) => main.holds(id, x)); return { parts: (r.send ?? []).filter(([x]) => lack(x)).length + (await lost(firm(), lack)).length, pin };
    },
    /** Documents of it that are not saved, while it is closed: that there are some, without a name. */
    async drafts() { const r = await look(); if (!r.id) return []; const p = `draft ${r.id} `; return ((await kv.keys?.(p)) ?? []).filter((k) => k.startsWith(p) && k !== `${p}list`).map(() => ({})); },
    waits: () => (row?.send?.length ?? 0) + (row?.moves?.length ?? 0),
    async holdsHere(name) { const r = await look(); return !!r.id && (await (await platform.parts(r.id)).list()).has(name); },
    async forgetHere(v) { await noting; const k = `nook ${v}`, id = (await kv.get(k).catch(() => null))?.id ?? (h.me()?.vault === v ? field()?.id : undefined); if (id) await wipe(id); await kv.delete(k); row = null; rowOf = ''; },
    /** For the screens. A hidden one that nobody knocked for says only that there is nothing to set up. */
    facts() {
      const f = field(); if (!f) return { made: false, face: canFace() }; if (f.hidden && !shown && !isOpen()) return { made: false, hidden: true, face: canFace() }; const r = rowOf === at() ? row : {};
      const v = isOpen() ? n.vault : null, files = v ? v.tree.all().filter((x) => x.kind === 'file' && !v.tree.inTrash(x.id)) : [];
      return { made: true, open: isOpen(), busy: !!n?.closing, kind: f.kind, here: f.kind === 'password' ? !!f.shut.slots.password : !!r.pin, face: canFace(), faceOn: !!r.guard, hidden: !!f.hidden, word: !!f.word, left: r.left, until: (r.next ?? 0) > now() ? r.next : undefined, minutes: minutes(), leave: leaves(), closes: v ? n.last + minutes() * 60_000 : undefined, moving: (r.moves ?? []).map((m) => m.from), sending: r.send?.length ?? 0, cut: v ? r.cut : undefined, files: v ? files.length : undefined, bytes: v ? files.reduce((s, x) => s + x.size, 0) : undefined };
    },
  };
}
