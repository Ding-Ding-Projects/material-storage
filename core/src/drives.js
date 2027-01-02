// One account with as many drives as a person wants (docs/DRIVES.md). The first drive is what the account always held, and
// its engine also looks after the account. Every other drive has an engine of its own, which is open only while it is needed.
// From outside this is the same thing as one storage: the same requests, the same news. A request may say which drive it is
// for (`in`), otherwise it goes to the one that is shown.
import { b64, text, unb64, utf8 } from './bytes.js';
import { newId } from './keys.js';
import { hiddenNames, hiddenPlace } from './names.js';
import { deflate, inflate } from './squeeze.js';
import { random } from './sodium.js';
import { AccountError } from './accounts/errors.js';
import { prepareGithub, REPO } from './places/github.js';
import { dockerPlace, DOCKER_REPO } from './places/dockerhub.js';
import { PlaceError } from './places/memory.js';
import { createPool } from './places/pool.js';
import { createStorage, sharedParts } from './storage.js';

const SECRET = ['token', 'secret', 'password', 'refresh', 'key'], IDLE = 5 * 60_000, GONE = 400 * 86_400_000, ROOM = 190_000;
const NONE = { v: 1, list: [], gone: [] };
/** What goes to the engine of the account, whichever drive is shown. */
const ACCOUNT = /^(create|signIn|recover|fromPlace|askMail|changePassword|rehost|settings|renameDevice|dropDevice|formats|openLink|liveHost|(host|vpn|google|face|kept|key|github|lasting|telegram|draft|chat|chats|nook|proxmox|ssh)(\..+)?)$/;
const CALM = /^(files|sent|place|checked|trouble|web)$/;

// ---- The list of drives inside the account record ----
/** Every sign-in lies outside of the list, each only once, in plain fields: so also an older app leaves it out of the copy at a storage place. */
export async function packDrives({ list, gone = [] }, was = {}) {
  const old = new Map(Object.entries(was).map(([k, v]) => [JSON.stringify(v), k])), signIns = {};
  const go = (x) => {
    if (Array.isArray(x)) return x.map(go); if (!x || typeof x !== 'object') return x;
    const out = {}, hid = {}; for (const [k, v] of Object.entries(x)) if (SECRET.includes(k) && typeof v === 'string') { if (!(k === 'key' && v === x.link)) hid[k] = v; } else out[k] = go(v);
    if (x.link && x.key === x.link) out.$k = 1; if (!Object.keys(hid).length) return out;
    const t = JSON.stringify(hid); let ref = old.get(t); if (!ref) { ref = b64(random(6)); old.set(t, ref); } signIns[ref] = hid; out.$ = ref; return out;
  };
  const l = list.map((d) => ({ ...d, data: go(d.data) }));
  return { drives: l.length || gone.length ? b64(await deflate(utf8(JSON.stringify({ v: 1, list: l, gone })))) : undefined, signIns: Object.keys(signIns).length ? signIns : undefined };
}
export async function unpackDrives(d) {
  if (!d?.drives) return NONE; const o = JSON.parse(text(await inflate(unb64(d.drives))));
  if (o.v !== 1) throw new AccountError('newer', 'The drives of this account were changed by a newer version of the app. Update this one.');
  const go = (x) => { if (Array.isArray(x)) return x.map(go); if (!x || typeof x !== 'object') return x; const { $, $k, ...r } = x, out = {}; for (const [k, v] of Object.entries(r)) out[k] = go(v); return { ...out, ...($ ? d.signIns?.[$] ?? {} : {}), ...($k ? { key: x.link } : {}) }; };
  return { ...o, gone: o.gone ?? [], list: o.list.map((x) => ({ ...x, data: go(x.data ?? {}) })) };
}

const named = (name) => { const n = String(name ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').trim(); if (!n) throw new Error('Give the drive a name.'); if ([...n].length > 60) throw new Error('That name is too long.'); return n; };
const fold = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase(), word = (s) => String(s ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 24);
const plainError = (e) => ({ message: e?.message ?? String(e), code: e?.code, signIn: e?.signIn });

export async function createDrives(platform, { emit = () => {}, now = Date.now, cost, most = platform.can?.folder ? 12 : 2, idle = IDLE } = {}) {
  const pool = createPool({ now }), open = new Map(), works = new Map(), keys = new Map(), { kv, config = {} } = platform;
  let box = NONE, seen, main, shown = '', facts = {}, closed = false, factsTimer, factsWas = '';

  // ---- Who owns what ----
  const first = () => main?.me?.vault ?? '', isFirst = (id) => !id || id === 'first' || id === first(), entry = (id) => box.list.find((d) => d.id === id);
  const must = (id) => { const d = entry(id); if (!d) throw new Error('That drive is not there any more.'); return d; };
  const namesOf = (d) => { if (!keys.has(d.id)) keys.set(d.id, hiddenNames(unb64(d.vk))); return keys.get(d.id); };
  const everyone = () => [{ id: first(), data: main?.me?.data ?? {} }, ...box.list];
  const uses = (d, place) => (d.data.places ?? []).some((p) => p.id === place), sharesOf = () => everyone().flatMap((d) => d.data.shares ?? []);
  const kin = {
    shared: (place, drive) => everyone().some((d) => d.id !== drive && uses(d, place)),
    /** A part at this place that no list of the first drive names, but that one of the other drives there knows as its own. */
    owns: (place, name) => box.list.some((d) => uses(d, place) && namesOf(d).read(name)),
    shareParts: (place, drive) => everyone().filter((d) => d.id !== drive).flatMap((d) => (d.data.shares ?? []).filter((s) => !s.live && s.place === place).flatMap(sharedParts)),
    shares: sharesOf,
    /** The files that are on the screen, for what belongs to the account and takes a file of any drive. */
    shown: () => { const s = shown && open.get(shown)?.s; return s?.vault && !s.me?.hold ? s.vault : undefined; },
    /** A drive whose files go into the private vault or come out of it. `null` while it cannot be opened, nothing when it is gone. */
    async other(id) { const d = entry(id); if (!d || d.leaving) return undefined; if (d.aside) return null; const s = await engine(id).catch(() => null); return s?.vault && !s.me?.hold ? s.inside.side : null; },
  };

  // ---- The account ----
  const signedIn = () => !!main?.me && !main.me.hold && !!main.vault, need = () => { if (!signedIn()) throw new AccountError('signed-out', 'Sign in first.'); };
  /** Changes the list of drives in the record. Runs again by itself when another device was first, so `f` only works things out. */
  async function edit(f, grows = false) {
    need(); await main.inside.change(async (d) => {
      const b = await unpackDrives(d), n = f(b), next = { ...d, ...(await packDrives(n, d.signIns)) };
      if (grows && main.me.host.kind !== 'device' && JSON.stringify(next).length * 4 / 3 > ROOM) throw new AccountError('full', 'The account host has no room for another drive. Set up fewer shared links, or remove a drive.'); return next;
    });
    await learn();
  }
  const change = (id, f) => edit((b) => ({ ...b, list: b.list.map((d) => (d.id === id ? f(d) : d)) }));
  let learning = Promise.resolve();
  /** Takes in the list as the record has it now: what another device added, changed or removed. */
  const learn = () => (learning = learning.catch(() => {}).then(async () => {
    const d = main?.me?.data, mark = signedIn() ? `${d.drives ?? ''} ${JSON.stringify(d.signIns ?? {})}` : ''; if (mark === seen) return; const n = mark.trim() === '{}' || !mark ? NONE : await unpackDrives(d); seen = mark; box = n;
    if (!signedIn()) return;
    // At once, so that nobody asks for a drive that is gone.
    if (shown && (!entry(shown) || entry(shown).aside || entry(shown).leaving)) { shown = ''; emit('files', { stamp: main.vault?.tree.stamp ?? 0, drive: '' }); }
    // Each account knows its own drives here, so signing out of one never touches what another one left on this device.
    const all = (await kv.get('drives here')) ?? [], old = all.filter((id) => entry(id) || box.gone.some(([g]) => g === id)); let here = [...new Set([...(await hereOf()), ...old])];
    if (old.length) { await keepHere(here); const rest = all.filter((id) => !old.includes(id)); if (rest.length) await kv.set('drives here', rest); else await kv.delete('drives here'); }
    for (const e of [...open.values()]) { const x = entry(e.id); if (!x || x.leaving || x.aside) { await shut(e.id); continue; } const s = await e.ready.catch(() => null); if (s?.me && JSON.stringify(s.me.data) !== JSON.stringify(x.data)) s.inside.take(x.data); }
    // A drive that was removed for good leaves this device too. One that is missing for any other reason stays.
    const away = here.filter((id) => !entry(id) && box.gone.some(([g]) => g === id)); for (const id of away) await wipe(id); if (away.length) await keepHere((here = here.filter((id) => !away.includes(id))));
  }));
  const hereAt = (v = first()) => `drives here ${v}`, hereOf = async (v) => (await kv.get(hereAt(v))) ?? [], keepHere = (l, v) => (l.length ? kv.set(hereAt(v), l) : kv.delete(hereAt(v)));
  const wipe = async (id) => { await platform.wipe?.(id); for (const k of [`web ${id} list`, `${id} bringing`, ...(await kv.keys?.(`${id} `).catch(() => [])) ?? []]) await kv.delete(k).catch(() => {}); delete facts[id]; };

  // ---- What is known of the drives that are not open: only on this device, locked with the key of the account ----
  let box2; const drawer = { get: (k) => (box2 ??= main.inside.drawer('drive')).get(k), put: (k, v) => (box2 ??= main.inside.drawer('drive')).put(k, v) };
  const count = (s) => { let files = 0, size = 0; for (const x of s.vault.tree.all()) if (x.kind === 'file' && !s.vault.tree.inTrash(x.id)) { files++; size += x.size; } return { files, size }; };
  function note(id, s) {
    if (!s?.vault) return; const stamp = s.vault.tree.stamp, f = facts[id] ?? {}; if (f.stamp !== stamp) { const c = count(s); facts[id] = { ...f, ...c, stamp }; }
    facts[id].left = s.vault.alone(); clearTimeout(factsTimer); factsTimer = setTimeout(() => void keepFacts(), 800); factsTimer.unref?.();
  }
  /** Counting goes through all files, so while many go in it is done now and then. */
  const later = new Map(); function noteSoon(id) { if (later.has(id)) return; const t = setTimeout(() => { later.delete(id); const s = engineNow(id); if (s?.vault && !s.me?.hold) { note(id, s); tell(); } }, 1000); t.unref?.(); later.set(id, t); }
  async function keepFacts() { clearTimeout(factsTimer); if (!signedIn()) return; const t = JSON.stringify(Object.fromEntries(Object.entries(facts).map(([k, { stamp, ...v }]) => [k, v]))); if (t === factsWas) return; factsWas = t; await drawer.put('facts', JSON.parse(t)).catch(() => {}); }

  /** Goes up with every change to a file of any drive, whichever is open. An engine that opens again begins with another number, which is no change. */
  const marks = new Map(); let turns = 0, leftAt = -1;
  function changes() { for (const d of everyone()) { const s = engineNow(d.id), m = marks.get(d.id); if (!s?.vault || s.me?.hold) continue; const at = s.inside.stamp(); if (m?.of === s.vault) turns += Math.max(0, at - m.at); marks.set(d.id, { of: s.vault, at }); } return turns; }

  // ---- Engines ----
  const engineNow = (id) => (isFirst(id) ? main : open.get(id)?.s);
  async function engine(id) {
    need(); if (isFirst(id)) return main; let e = open.get(id); if (e) { e.used = now(); return e.ready; }
    const d = must(id); if (d.leaving) throw new Error('That drive is being removed.'); if (d.aside) throw new Error('That drive is set aside. Bring it back first.');
    e = { id, used: now() }; open.set(id, e); e.ready = make(d).then((s) => { e.s = s; return s; }, (x) => { if (open.get(id) === e) open.delete(id); throw x; }); const s = await e.ready; facts[id] = { ...facts[id], last: now() }; trim(); return s;
  }
  async function make(d) {
    const names = namesOf(d), id = d.id, a = main.inside, here = await hereOf(); if (!here.includes(id)) await keepHere([...here, id]);
    const inner = {
      id, vk: unb64(d.vk), mark: `${id.slice(0, 8)}-`, newName: names.make, out: names.out, data: () => entry(id)?.data ?? d.data, hide: (p) => { const x = hiddenPlace(p, names), { put } = x; return Object.assign(x, { put: async (...o) => { await a.keyed(p, id, async (r) => (await unpackDrives(r)).list.some((y) => y.id === id)); return put(...o); } }); }, place: a.place, copyRecord: a.copyRecord, device: a.device, devices: a.devices,
      async change(f) { let out; await edit((b) => ({ ...b, list: b.list.map((x) => (x.id === id ? { ...x, data: (out = f(x.data)) } : x)) })); if (!out) throw new Error('That drive is not there any more.'); return out; },
      vpn: Object.create(a.vpn, { start: { value() {} }, stop: { value() {} }, load: { value() {} } }), telegram: { ...a.telegram, stop() {} }, account: () => main.me, changeAccount: a.change, nook: a.nook,
      hold(ended) { const e = open.get(id); if (!e) return; e.held = (e.held ?? 0) + 1; void Promise.resolve(ended).catch(() => {}).then(() => { e.held--; }); },
    };
    const own = (k) => (k === 'device' || k.startsWith('dressed ') ? k : `${id} ${k}`);
    return createStorage({ ...platform, kv: { get: (k) => kv.get(own(k)), set: (k, v) => kv.set(own(k), v), delete: (k) => kv.delete(own(k)) }, drive: undefined, ...(platform.live ? { live: Object.create(platform.live, { close: { value: async () => {} } }) } : {}) }, { now, cost, inner, pool, kin, emit: (name, value) => heard(id, name, value) });
  }
  async function shut(id) { const e = open.get(id); if (!e) return; const s = await e.ready.catch(() => null); if (open.get(id) === e) open.delete(id); works.delete(id); await platform.driveOff?.(id).catch(() => {}); if (s) { const m = marks.get(id); if (s.vault && !s.me?.hold && m?.of === s.vault) turns += Math.max(0, s.inside.stamp() - m.at); marks.delete(id); if (s.vault && !s.me?.hold) note(id, s); await s.close(); } }
  /** Nothing of it is going on and nothing waits to be sent, so it can be closed. */
  const calm = (e) => { const s = e.s; if (!s || e.id === shown || e.held > 0 || platform.driveOn?.(e.id)) return false; if (!s.vault || s.inside.busy()) return false; if (s.vault.alone() && s.vault.places.length && !s.inside.trouble.size) return false; return !(s.me?.data.shares ?? []).some((x) => x.live?.run === 'app' && platform.live?.runs?.(x.id)); };
  function trim() { const l = [...open.values()].filter(calm).sort((a, b) => a.used - b.used); for (const e of l) if (open.size > most || now() - e.used > idle) void shut(e.id).catch(() => {}); }
  const timer = setInterval(() => { trim(); void copies().catch(() => {}); }, 60_000); timer.unref?.();
  /** After a start: the drive that was shown last, and those with files that never left this device. */
  async function begin() {
    await learn().catch((e) => emit('trouble', plainError(e))); if (!signedIn()) return;
    // An app from before this one does not know that a place may hold more than one drive, so the screens can name the devices that have it.
    const me2 = main.inside.device(), noted = (d) => d.devices?.find((x) => x.id === me2.id);
    if (!noted(main.me.data)?.drives) void main.inside.change((d) => ({ ...d, devices: noted(d) ? d.devices.map((x) => (x.id === me2.id ? { ...x, drives: 1 } : x)) : [...(d.devices ?? []), { ...me2, seen: now(), drives: 1 }].slice(-40) })).catch(() => {});
    facts = { ...((await drawer.get('facts').catch(() => null)) ?? {}), ...facts };
    const was = (await kv.get('drive shown')) ?? ''; if (was && entry(was) && !entry(was).aside && !entry(was).leaving) { shown = was; await engine(was).catch((e) => { shown = ''; emit('trouble', plainError(e)); }); }
    tell(); void (async () => { for (const d of box.list) if (!closed && facts[d.id]?.left && !d.aside && !d.leaving) { await engine(d.id).catch(() => {}); } })();
  }
  /** Places that only closed drives use get the newest copy of the record too, a few at a time. */
  async function copies() { if (!signedIn()) return; const d = (await drawer.get('copied')) ?? {}, mine = new Set(everyone().filter((x) => engineNow(x.id)).flatMap((x) => (x.data.places ?? []).map((p) => p.id))), l = new Map(box.list.filter((x) => !x.aside).flatMap((x) => (x.data.places ?? []).filter((p) => !mine.has(p.id)).map((p) => [p.id, p])));
    let n = 0; for (const [id, p] of l) { if (n >= 2) break; const c = d[id]; if (c && (c.rev === main.me.record.rev || now() - c.at < 86_400_000)) continue; n++; const x = main.inside.place(p, {}), { rev } = main.me.record; if (x) try { await main.inside.copyRecord(Object.assign(x, { id })); d[id] = { rev, at: now() }; } catch { /* the next round tries again */ } } if (n) await drawer.put('copied', d); }

  // ---- News ----
  function heard(id, name, value) {
    if (name === 'work') { works.set(id, value.map((w) => (id === 'first' ? w : { ...w, drive: id }))); emit('work', worksNow()); return; }
    if (name === 'state') { if (id === 'first') void (signedIn() ? enter() : Promise.resolve()).then(learn).catch((e) => emit('trouble', plainError(e))).then(tell); else tell(); return; }
    const mine = id === 'first' ? '' : id; if (name === 'files') { const s = engineNow(id); if (s) noteSoon(mine || first()); if (mine !== shown) { if (!mine && main.inside.nook.open) emit(name, { stamp: value?.stamp, drive: shown }); tell(); return; } }
    // A dot belongs to a file, and only files of the open drive and of the private vault are on the screen.
    if (name === 'dots') { if (mine === shown || (!mine && main.inside.nook.open)) emit(name, mine === shown ? value : { ...value, all: false }); return; }
    if (id !== 'first' && !CALM.test(name)) return; emit(name, mine && value && typeof value === 'object' ? { ...value, drive: mine } : value);
  }
  const worksNow = () => [...works.values()].flat().sort((a, b) => (a.started ?? Infinity) - (b.started ?? Infinity));
  // With hundreds of drives the list is large and mostly the same, so it is told apart from the rest and only when it changed.
  let telling, toldRows = ''; const tell = () => { telling ??= setTimeout(() => { telling = undefined; if (!main || closed) return; const { drives, ...rest } = state(), t = JSON.stringify(drives ?? []); emit('state', rest); if (t !== toldRows) { toldRows = t; emit('drives', drives ?? []); } }, 10); };
  function row(d, one, used) {
    const s = one ? main : open.get(d.id)?.s, live = s?.vault && !s.me?.hold, f = facts[d.id] ?? {}, x = live ? { files: f.files, size: f.size, waiting: s.vault.alone() || s.vault.listsAlone(), trouble: s.inside.trouble.size || undefined, busy: s.inside.busy() || undefined, ...(s.inside.sync.state === 'working' && s.inside.sync.total ? { sending: [s.inside.sync.done, s.inside.sync.total] } : {}) } : { files: f.files, size: f.size, waiting: f.left || 0 };
    return { id: d.id, name: d.name ?? '', color: d.color ?? '', icon: d.icon ?? '', ...(one ? { first: true } : {}), open: !!live, ...(d.aside ? { aside: true } : {}), ...(d.leaving ? { leaving: true } : {}), at: d.at, last: f.last, ...x,
      places: (d.data.places ?? []).map((p) => ({ id: p.id, kind: p.kind, name: p.name, repo: p.repo, owner: p.owner, user: p.user, shared: used.get(p.id) > 1 })) };
  }
  function state() {
    const m = main.inside.state(); if (!m.signedIn || m.locked || m.opening) return m; if (!facts[first()]?.stamp && main.vault) note(first(), main);
    const s = open.get(shown)?.s, c = s?.vault && !s.me.hold ? s.inside.state() : null, data = main.me.data, used = new Map(); for (const d of everyone()) for (const p of d.data.places ?? []) used.set(p.id, (used.get(p.id) ?? 0) + 1);
    return { ...m, standing: { ...(c ?? m).standing, stamp: changes() }, ...(c ? { copies: c.copies, places: c.places, here: c.here, sync: c.sync, cut: c.cut, code: c.code ?? m.code } : {}), drive: c ? shown : first(), drives: [row({ id: first(), ...data.first, at: data.made, data }, true, used), ...box.list.map((d) => row(d, false, used))] };
  }

  // ---- Places for a new drive ----
  const known = () => { const l = new Map(); for (const d of everyone()) for (const p of d.data.places ?? []) if (p.kind !== 'radicle' && !l.has(p.id)) l.set(p.id, p); return [...l.values()]; };
  /** The places the first drive uses now, without those that rest. An account that has none there takes those of another drive. */
  const usual = () => { const d = everyone().find((x) => (x.data.places ?? []).some((p) => p.kind !== 'radicle' && !x.data.off?.includes(p.id))); return (d?.data.places ?? []).filter((p) => p.kind !== 'radicle' && !d.data.off?.includes(p.id)); };
  const clean = ({ web, trouble, ...p }) => ({ ...p, added: now() });
  /** A place like this one that nothing else uses. Its name says nothing about the drive. */
  async function apart(p, slug) {
    const f = (...a) => main.inside.vpn.fetch(...a);
    if (p.kind === 'github') { const o = await prepareGithub({ token: p.token, owner: p.owner, repo: `${REPO}-${slug}`, fetch: f, ...(config.github ?? {}) }); return { ...o, id: `github ${o.owner}/${o.repo}`, added: now() }; }
    if (p.kind === 'dockerhub') { const o = { kind: p.kind, user: p.user, token: p.token, repo: `${DOCKER_REPO}-${slug}` }; await dockerPlace({ ...o, fetch: f, ...(config.docker ?? {}) }).check(); return { ...o, id: `docker ${o.user.toLowerCase()}/${o.repo}`, added: now() }; }
    if (p.kind === 'folder' && p.device === main.inside.device().id) { const dir = `${p.dir.replace(/[\\/]+$/, '')}/${slug}`; await platform.tryFolder(dir); return { kind: 'folder', dir, device: p.device, name: dir, id: `folder ${p.device} ${dir}`, added: now() }; }
    throw new PlaceError({ quay: 'Quay.io lets only you make a repository. Make one there, then add it to this drive.', huggingface: 'Hugging Face lets only you make a bucket. Make one there, then add it to this drive.', host: 'Your own host keeps all drives together, each locked with its own key.' }[p.kind] ?? 'This place cannot be had twice.', { code: 'hand' });
  }
  /** Gives a drive its places. `own`: repositories that only it uses. What cannot be made is named, and the rest is used all the same. */
  async function furnish(s, own, from = usual()) {
    const slug = b64(random(12)).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'drive', bad = [], made = [];
    for (const p of from) try { const x = own && p.kind !== 'host' ? await apart(p, slug) : clean(p); await s.inside.addPlace(x); made.push(x.id); } catch (e) { bad.push({ kind: p.kind, place: p.id, ...plainError(e) }); } return { made, bad };
  }

  // ---- What the screens ask for ----
  const ops = {
    state,
    drives: () => { need(); return state().drives; },
    /** `use`: 'share' puts it into the repositories the other drives use, 'own' makes new ones, 'none' waits for the person to add a place. */
    'drives.add': async ({ name, color = '', icon = '', use = 'share', show = true }) => {
      need(); const n = named(name); if ([main.me.data.first?.name, ...box.list.map((d) => d.name)].some((x) => fold(x) === fold(n))) throw new Error('There is a drive with that name already.');
      const d = { id: newId(), vk: b64(random(32)), at: now(), name: n, color: word(color), icon: word(icon), data: { made: now(), copies: main.me.data.copies ?? 2, places: use === 'share' ? usual().map(clean) : [] } };
      await edit((b) => ({ ...b, list: [...b.list, d] }), true); const s = await engine(d.id); if (show) await ops['drives.show']({ id: d.id });
      const r = use === 'own' ? await furnish(s, true) : { bad: [] }; tell(); return { id: d.id, bad: r.bad };
    },
    'drives.change': async ({ id, name, color, icon }) => {
      need(); const o = { ...(name === undefined ? {} : { name: named(name) }), ...(color === undefined ? {} : { color: word(color) }), ...(icon === undefined ? {} : { icon: word(icon) }) };
      if (o.name && [{ id: first(), name: main.me.data.first?.name }, ...box.list].some((d) => d.id !== (isFirst(id) ? first() : id) && fold(d.name) === fold(o.name))) throw new Error('There is a drive with that name already.');
      if (isFirst(id)) await main.inside.change((d) => ({ ...d, first: { ...d.first, ...o } })); else { must(id); await change(id, (d) => ({ ...d, ...o })); } tell(); return {};
    },
    'drives.show': async ({ id }) => {
      need(); const to = isFirst(id) ? '' : id; if (to) await engine(to); if (to === shown) return {}; shown = to; facts[to || first()] = { ...facts[to || first()], last: now() }; await kv.set('drive shown', to);
      const s = engineNow(to); emit('files', { stamp: s?.vault?.tree.stamp ?? 0, ...(to ? { drive: to } : {}) }); tell(); s?.soon(300); return {};
    },
    /** It stays at the storage places and takes no room and no time here until it is brought back. */
    'drives.aside': async ({ id, on = true }) => {
      need(); const d = must(id); if (on) { const s = await engine(id); if (s.vault.alone() && s.vault.places.length) { await s.call('sync'); } if (s.vault.alone()) throw new PlaceError('Some files of this drive are only on this device. Add a place for it, or wait until they are sent.', { only: true }); if (shown === id) await ops['drives.show']({ id: '' }); await shut(id); }
      await change(d.id, ({ aside, ...x }) => (on ? { ...x, aside: true } : x)); tell(); return {};
    },
    /** What would go with this drive, for the question before it. */
    'drives.look': async ({ id }) => {
      need(); const d = must(id), s = d.aside || d.leaving ? null : await engine(id).catch(() => null); if (s?.vault) note(id, s); const f = facts[id] ?? {};
      return { id, name: d.name, files: f.files, size: f.size, bin: s?.vault ? s.vault.tree.all().filter((x) => x.trash).length : 0, only: s?.vault ? s.vault.alone() : 0, shares: (d.data.shares ?? []).length, running: (d.data.shares ?? []).filter((x) => x.live && x.live.until > now() && !x.live.closed).length,
        places: (d.data.places ?? []).map((p) => ({ id: p.id, kind: p.kind, name: p.name, repo: p.repo, owner: p.owner, user: p.user, shared: kin.shared(p.id, id), away: !main.inside.place(p) })) };
    },
    /** For good. The name has to be typed. The key goes last, so a removal that was cut off can go on. */
    'drives.remove': async ({ id, name, anyway = false }) => {
      need(); if (isFirst(id)) throw new Error('The first drive belongs to the account itself. You can empty it, but not remove it.'); const d = must(id); if (!d.leaving && fold(name) !== fold(d.name)) throw new Error('That is not the name of this drive.');
      if (shown === id) await ops['drives.show']({ id: '' });
      for (const s of (d.data.shares ?? []).filter((x) => x.live && x.live.until > now() && !x.live.closed)) await platform.live?.stop(s).catch(() => {});
      if (!d.leaving) await change(id, ({ aside, ...x }) => ({ ...x, leaving: true })); await shut(id); tell();
      const w = main.work.start('clear', d.name, async (h) => {
        const names = namesOf(d), left = [], stuck = []; let done = 0, total = 0;
        for (const p of d.data.places ?? []) { h.signal.throwIfAborted(); const raw = main.inside.place(p, {}); if (!raw) { left.push(p); continue; } const x = hiddenPlace(main.inside.vpn.guard(raw), names); try { const all = [...(await x.list({ signal: h.signal })).keys(), ...(d.data.shares ?? []).filter((s) => !s.live && s.place === p.id).flatMap(sharedParts)]; total += all.length; for (const n of all) { await h.step({ done: done++, total, unit: 'parts' }); if ((await x.remove(n, { signal: h.signal })) === false) stuck.push(p.id); } if (!stuck.includes(p.id)) await x.finish?.({ signal: h.signal }); } catch (e) { h.signal.throwIfAborted(); left.push(p); } }
        if (left.length && !anyway) throw new PlaceError('Not every storage place of this drive could be reached, so some of its locked parts are still there. Try again, or remove it all the same.', { code: 'left' });
        await edit((b) => ({ ...b, list: b.list.filter((x) => x.id !== id), gone: [...b.gone.filter(([g, t]) => g !== id && t > now() - GONE), [id, now()]] })); await learn(); await wipe(id); keys.delete(id); tell();
        return { stuck: [...new Set(stuck)], left: left.map((p) => p.id) };
      }, { unit: 'parts' }); const r = await w.ended; return { ...r, own: (d.data.places ?? []).filter((p) => !kin.shared(p.id, id)).map((p) => ({ id: p.id, kind: p.kind, owner: p.owner, user: p.user, repo: p.repo })) };
    },
    /** Every place any drive uses, once each, for a drive that wants the same one. */
    'drives.places': () => { need(); return known().map((p) => ({ id: p.id, kind: p.kind, name: p.name, repo: p.repo, owner: p.owner, user: p.user, dir: p.dir, drives: everyone().filter((d) => uses(d, p.id)).map((d) => d.id) })); },
    'drives.use': async ({ id, place }) => { need(); const p = known().find((x) => x.id === place); if (!p) throw new Error('That place is not there any more.'); const s = await engine(id); return s.inside.addPlace(clean(p)); },
    /** Later a drive can still get repositories of its own (`own`), or move in with the others. Every part is copied first, and only then leaves where it was. */
    'drives.move': async ({ id, own }) => {
      need(); const d = must(id), s = await engine(id), e = open.get(id), from = (d.data.places ?? []).filter((p) => p.kind !== 'host' && p.kind !== 'radicle' && kin.shared(p.id, id) === !!own), ground = own ? from : usual().filter((p) => !uses(d, p.id)); if (!from.length) return { bad: [] };
      const w = s.work.start('move', d.name, async (h) => {
        e.held = (e.held ?? 0) + 1; try {
          await h.step({ detail: 'places' }); const { made, bad } = await furnish(s, !!own, ground); h.signal.throwIfAborted(); if (!made.length) throw Object.assign(new PlaceError(bad[0]?.message ?? 'There is no other place to move to.'), { code: bad[0]?.code });
          // Only what has a new home is let go of.
          const kinds = new Set(made.map((m) => ground.find((g) => m === g.id)?.kind ?? m.split(' ')[0].replace(/^docker$/, 'dockerhub'))), go = from.filter((p) => kinds.has(p.kind)); let n = 0;
          for (const p of go) { await h.step({ detail: 'copy', done: n++, total: go.length, unit: 'places' }); await s.call('sync'); h.signal.throwIfAborted(); await s.call('place.remove', { id: p.id, clear: true }); } return { bad };
        } finally { e.held--; }
      }, { unit: 'places' }); return w.ended;
    },
    /** A copy of files in another drive. */
    'drives.send': async ({ ids, from, to, parent = 'root' }) => {
      const a = await engine(from), b = await engine(to), all = [...a.tree(ids)], files = all.filter((x) => x.kind === 'file'), it = a.vault.item(ids[0]);
      const w = b.takeIn(parent, (async function* () { for (const x of all) yield x.kind === 'folder' ? x : { ...x, source: { size: x.size, read: (i, j) => x.read(i, j) } }; })(), { title: ids.length === 1 ? it?.name : `${files.length} files`, total: files.reduce((n, x) => n + x.size, 0), items: files.length, clash: 'both' }); w.ended.catch(() => {}); return { work: w.id };
    },

    // ---- The whole account ----
    /** The app is on the screen again, so every drive goes on with what was cut off. */
    async wake() { for (const s of [main, ...[...open.values()].map((e) => e.s)]) if (s) await s.call('wake'); return {}; },
    async lock() { for (const e of open.values()) { const s = await e.ready.catch(() => null); if (s?.vault && !s.me.hold) await s.call('lock'); } await keepFacts(); const r = await main.call('lock'); inn = ''; box = NONE; seen = undefined; keys.clear(); pool.clear(); tell(); return r; },
    unlock: async (o) => { const r = await main.call('unlock', o); await enter(); return r; },
    unlockHere: async (o) => { const r = await main.call('unlockHere', o); await enter(); return r; },
    /** An account that waited here behind a face is forgotten, and its drives with it. */
    'kept.forget': async (o = {}) => { const l = main.inside.kept(), e = o.vault ? l.find((x) => x.vault === o.vault) : l[0], r = await main.call('kept.forget', o); if (e && e.host.kind !== 'device') { for (const id of await hereOf(e.vault)) await wipe(id); await keepHere([], e.vault); } return r; },
    /** Can the app go? Every drive has to say so. One that is set aside had everything at its places when it was. */
    async leave({ fresh = true } = {}) {
      need(); const l = box.list.filter((d) => !d.aside && !d.leaving), asked = now(), one = (d, v) => v.why.map((w) => ({ ...w, drive: d.id })), got = [];
      for (let i = 0; i < l.length; i += 3) got.push(...await Promise.all(l.slice(i, i + 3).map(async (d) => { let e; try { const s = await engine(d.id); e = open.get(d.id); if (e) e.held = (e.held ?? 0) + 1; return [d, await s.call('leave', { fresh })]; } catch { need(); return [d, null]; } finally { if (e) e.held--; } })));
      const m = await main.call('leave', { fresh, more: l.length > 0 }), rest = got.filter(([, v]) => v), why = [...(l.length ? one({ id: first() }, m) : m.why), ...got.flatMap(([d, v]) => (v ? one(d, v) : [{ code: 'checking', drive: d.id }]))], sum = (f) => rest.reduce((n, [, v]) => n + f(v), 0);
      // What changed in any drive while the others were asked makes the answer old at once.
      leftAt = changes(); if (main.me.safe) { if (why.length) main.me.safe = undefined; else if (l.length) main.me.safe.at = Math.min(main.me.safe.at, asked); }
      const places = [...new Set([...m.places, ...rest.flatMap(([, v]) => v.places)])];
      return { ...m, yes: !why.length, why, stamp: leftAt, files: m.files + sum((v) => v.files), places, way: m.way.by === 'key' ? { ...m.way, sign: [...new Set([...m.way.sign, ...rest.flatMap(([, v]) => v.places)])] } : m.way,
        gone: { ...m.gone, downloads: m.gone.downloads + sum((v) => v.gone.downloads), spoiled: [...m.gone.spoiled, ...rest.flatMap(([, v]) => v.gone.spoiled)] } };
    },
    async signOut(o = {}) {
      const who = first(), keep = main.me?.host.kind === 'device' || o.wipe === false || (!o.forget && !!main.me?.face && !!platform.guard), here = await hereOf(who); await keepFacts(); if (main.me?.safe && leftAt !== changes()) main.me.safe = undefined; for (const id of [...open.keys()]) await shut(id); const r = await main.call('signOut', o); inn = '';
      if (!keep) { for (const id of here) await wipe(id); await keepHere([], who); } await kv.delete('drive shown'); box = NONE; seen = undefined; facts = {}; factsWas = ''; shown = ''; keys.clear(); pool.clear(); works.clear(); tell(); return r;
    },
    /** With `all`, every drive that has something to send, such as before signing out. */
    sync: async ({ all, in: id } = {}) => { if (!all) return (signedIn() ? await engine(id ?? shown) : main).call('sync'); need(); const out = []; for (const d of everyone()) if (isFirst(d.id) || open.has(d.id) || facts[d.id]?.left) if (!d.aside && !d.leaving) { const r = await (await engine(d.id)).call('sync'); for (const e of r.errors ?? []) out.push({ ...e, drive: d.id }); } return { errors: out, left: waiting() }; },
    work: () => worksNow(), 'work.clear': async () => { for (const e of [main, ...[...open.values()].map((x) => x.s).filter(Boolean)]) await e.call('work.clear'); return {}; },
    'web.list': async () => (await Promise.all([...new Set([main, ...[...open.values()].map((e) => e.s).filter((s) => s?.vault)])].map((s) => s.call('web.list').then((l) => (s === main ? l : l.map((x) => ({ ...x, drive: s.me.vault }))))))).flat().sort((a, b) => b.at - a.at),
  };
  /** Drives with something that only this device has. */
  const waiting = () => state().drives.filter((d) => d.waiting).map((d) => ({ id: d.id, name: d.name, waiting: d.waiting }));
  let inn = '', entering = Promise.resolve();
  /** Once after each sign-in or unlock, whichever way it happened. */
  function enter() { if (!signedIn()) { inn = ''; return entering; } if (inn !== first()) { inn = first(); entering = again(); entering.catch(() => {}); } return entering; }
  /** The screen was locked: the same engines go on, so what was going in goes on too. */
  async function again() { await learn(); for (const e of [...open.values()]) { const d = entry(e.id), s = await e.ready.catch(() => null); if (!d || !s) { await shut(e.id); continue; } if (s.me?.hold) await s.inside.reopen({ vk: unb64(d.vk), data: d.data }); } await begin(); }

  /** Which engine answers a request: the one it names, the one that has the file it is about, or the one that is shown. */
  async function route(name, o) {
    if (ACCOUNT.test(name) || !signedIn()) return main; const asked = o.in === undefined ? shown : isFirst(o.in) ? '' : o.in, s = (await engine(asked)) ?? main; if (o.in !== undefined && !entry(asked) && asked) throw new Error('That drive is not there any more.');
    const all = [main, ...[...open.values()].map((e) => e.s).filter((x) => x?.vault && !x.me.hold)];
    if (name.startsWith('place.') || name === 'copies') { if (name === 'place.radicle' && asked) throw new PlaceError('Radicle works with the first drive only.'); return s; }
    if (name.startsWith('work.')) return all.find((x) => x !== main && String(o.id).startsWith(`${x.me.vault.slice(0, 8)}-`)) ?? main;
    if (name.startsWith('web.')) { const id = o.id ?? o.ids?.[0]; if (id) for (const x of all) if ((await x.call('web.list')).some((w) => w.id === id)) return x; return s; }
    if (name.startsWith('share') || name === 'unshare') { const id = o.id; if (id && (o.ids || name !== 'share')) { const d = everyone().find((x) => (x.data.shares ?? []).some((y) => y.id === id)); if (d) return engine(d.id); } }
    const id = o.id ?? o.ids?.[0] ?? o.parent; if (!id || id === 'root' || s.vault?.item(id)) return s;
    // The names of files are random, so a file is in one drive alone. An editor that saves after the person went to another drive still writes into its own.
    return all.find((x) => x.vault.item(id)) ?? s;
  }
  async function call(name, o = {}) {
    if (Object.hasOwn(ops, name)) return ops[name](o); const s = await route(name, o), { in: _, ...rest } = o; let r = await s.call(name, name === 'draft.keep' && (o.in || shown) ? { ...rest, drive: o.in || shown } : rest); if (name === 'list' && s.me?.vault) r = { ...r, drive: s.me.vault };
    if (s === main && signedIn()) { await enter(); if (name === 'fromPlace') await cameBack(r); }
    if (/^place\.(github|docker|quay|huggingface|host)$/.test(name) && r?.id) await spread((s.me?.data.places ?? []).find((p) => p.id === r.id)).catch(() => {}); return r;
  }
  const who = (p) => `${p.kind} ${String(p.owner ?? p.user ?? p.base ?? p.id).toLowerCase()}`, secretsOf = (p) => Object.fromEntries(SECRET.filter((k) => typeof p[k] === 'string').map((k) => [k, p[k]]));
  /** A new sign-in at a place counts for every drive that uses it, and for repositories of the same person that have none. */
  async function spread(p) {
    const o = p && secretsOf(p); if (!p || !Object.keys(o).length) return; const old = (x) => (x.id === p.id ? Object.entries(o).some(([k, v]) => x[k] !== v) : who(x) === who(p) && !Object.keys(secretsOf(x)).length);
    const fix = (d) => ({ ...d, places: (d.places ?? []).map((x) => (old(x) ? { ...x, ...o } : x)) }), any = (d) => (d.places ?? []).some(old);
    if (box.list.some((d) => any(d.data))) await edit((b) => ({ ...b, list: b.list.map((d) => (any(d.data) ? { ...d, data: fix(d.data) } : d)) })); if (any(main.me.data)) { await main.inside.change(fix); main.inside.usePlaces(); }
  }
  /** The account came back from a storage place. When that is the place of another drive, the first one does not move in there. */
  async function cameBack({ place, was } = {}) {
    const p = main.me.data.places?.find((x) => x.id === place); await spread(p); if (!p) return;
    // A disk belongs to the device that it is at, so the one that was lost is in the record under another name.
    const same = (x) => x.id !== p.id && x.kind === 'folder' && p.kind === 'folder' && x.dir === p.dir, with2 = (d) => uses(d, place) || (d.data.places ?? []).some(same);
    if (box.list.some((d) => !uses(d, place) && with2(d))) await edit((b) => ({ ...b, list: b.list.map((d) => (!uses(d, place) && with2(d) ? { ...d, data: { ...d.data, places: [...d.data.places, clean(p)] } } : d)) }));
    if (!was && !main.me.data.places.some(same) && box.list.some((d) => uses(d, place))) { await main.inside.change((d) => ({ ...d, places: d.places.filter((x) => x.id !== place) })); main.inside.usePlaces(); }
    for (const d of box.list) if (uses(d, place) && !d.aside) await engine(d.id).catch(() => {});
  }
  main = await createStorage(platform, { now, cost, pool, kin, emit: (name, value) => heard('first', name, value) });
  await enter(); tell();
  return {
    call, /** The newest record for the places of closed drives, which a clock asks for. */ copies, get vault() { return main.vault; }, get me() { return main.me; }, get work() { return main.work; }, takeIn: main.takeIn, tree: main.tree, soon: main.soon,
    /** The engine of a drive, for a drive letter or a file that is open in another program. `null` while it is closed. */
    of: (id) => engineNow(id) ?? null, open: engine, name: (id) => entry(id)?.name ?? '',
    /** The open engine that has this file. */
    holds: (id) => [main, ...[...open.values()].map((e) => e.s)].find((s) => s?.vault && !s.me?.hold && s.vault.item(id)) ?? null, get shown() { return shown || first(); },
    async follow() { for (const s of [main, ...[...open.values()].map((e) => e.s).filter(Boolean)]) await s.follow(); },
    async close() { closed = true; clearInterval(timer); await keepFacts(); for (const t of later.values()) clearTimeout(t); for (const id of [...open.keys()]) await shut(id); await keepFacts(); clearTimeout(factsTimer); await main.close(); clearTimeout(telling); },
  };
}
