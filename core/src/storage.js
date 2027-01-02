// The whole app behind its screens: one account, its vault, its storage places and the work going on.
// Every app runs this same file away from its window (a helper process on a computer, a worker in a
// browser) and talks to it with plain messages, so nothing here freezes a screen.
import { b64, unb64, utf8 } from './bytes.js';
import { hash, lock, random, unlock } from './sodium.js';
import { atHost, keptAccounts, openFor, sealFor } from './kept.js';
import { cleanName, openDownload, webAddress, webName } from './web-get.js';
import { newId, newRecovery, recoveryKeys, WrongPassword } from './keys.js';
import { nextRecord, openWithPassword, openWithRecovery, publicCopy, readData } from './record.js';
import { openVault } from './vault.js';
import { dotOf, dotOfAll } from './dot.js';
import { canLeave, KEPT, newKeyNote, keyNote } from './leave.js';
import { ROOT } from './tree.js';
import { createNook, NOOK } from './nook.js';
import { createWork, Stopped } from './work.js';
import { safely } from './accounts/safely.js';
import { AccountError, changePassword, createAccount, deviceHost, firebaseHost, googleOps, hostAddress, moveAccount, ownHost, recover, saveData, signIn } from './accounts/index.js';
import { PlaceError } from './places/memory.js';
import { dockerPlace, DOCKER_REPO, isMore, quayPlace } from './places/dockerhub.js';
import { HF_BUCKET, hfPlace } from './places/huggingface.js';
import { telegramPlace } from './places/telegram.js';
import { telegramOps } from './telegram-ops.js';
import { githubCode, githubPlace, githubRepo, prepareGithub } from './places/github.js';
import { hostPlace } from './places/host.js';
import { radiclePlace } from './places/radicle.js';
import { exportAs, FORMATS } from './export.js';
import { linkOf, makeBundle, makeShare, openBundle, partsOf, planBundle } from './share.js';
import { bytesSource } from './vault.js';
import { concat } from './bytes.js';
import { lastingOps } from './lasting-ops.js';
import { proxmoxOps } from './proxmox/ops.js';
import { sshOps } from './ssh/ops.js';
import { createVpn, near, newVpn, readVpnFile, vpnFacts } from './vpn.js';

const plainError = (e) => ({ message: e?.message ?? String(e), code: e?.code, signIn: e?.signIn, again: e?.again, until: e?.until, full: e?.full, empty: e?.empty, repo: e?.repo, n: e?.n });
const FIRST = 2_500, REST = 60_000, JOIN = 20_000, TURN = 20 * 60_000;

/**
 * `pool` keeps the storage places that several drives use together. `inner` makes this the engine of one more drive of an
 * account that another engine has open (drives.js): its key, and the few things that belong to the account and not to a drive.
 */
export async function createStorage(platform, { emit = () => {}, now = Date.now, cost, patience = 20_000, inner, pool, kin = {} } = {}) {
  const { kv, config = {} } = platform, fetcher = platform.fetch ?? ((...a) => globalThis.fetch(...a));
  const work = createWork({ now, mark: inner?.mark, emit: (list) => {
    // When files are locked in, the screens hear that they wait before they hear that the work is over. Otherwise all would look safe in between.
    const end = Math.max(0, ...list.map((w) => w.ended ?? 0)); if (end > workEnd) { workEnd = end; if (stateTimer) tellNow(); } emit('work', list);
  } });
  let device = inner ? inner.device() : await kv.get('device'); if (!device) { device = { id: newId(), name: platform.name ?? 'This device', kind: platform.kind ?? '' }; await kv.set('device', device); }
  let me = null; // { host, session, email, vk, vault, record, data }
  let vault = null, places = [], live = false, timer, code = null;
  const sync = { state: 'idle', at: 0, done: 0, total: 0, errors: [], holes: 0, stage: undefined }, trouble = new Map(); // place id -> error

  // ---- Through a VPN: everything about files goes this way when the person added a connection file. The sign-in at the account host does not. ----
  const vpn = inner?.vpn ?? createVpn({ run: platform.vpn, home: platform.home, kv, now, direct: fetcher, list: () => me?.data?.vpns ?? [], changed: () => tellState(), counts: (n) => emit('vpn', n), back: () => soon(50) });
  if (!inner) await vpn.load();
  /** For links that were opened here: it waits until the way is open. */
  const patient = async (url, o) => { await vpn.ready(url, 'any', o?.signal); return carried(url, o); };
  const carried = (url, o) => vpn.fetch(url, o);
  const setVpns = (f) => change((d) => ({ ...d, vpns: f(d.vpns ?? []) })), vpnState = () => ({ can: vpn.can, ...vpn.set, list: (me.data.vpns ?? []).map(vpnFacts), now: vpn.now });

  // ---- Hosts ----
  const DEVICE = inner ? null : deviceHost({ kv });
  function hostOf(h) {
    if (h?.kind === 'own') return ownHost({ base: h.base, fetch: safely(fetcher, platform.home) });
    if (h?.kind === 'device') return DEVICE;
    const f = h?.apiKey ? h : config.firebase; if (!f) throw new AccountError('setup', 'The shared account host is not ready yet. Use this device or your own host for now.');
    return firebaseHost({ ...f, fetch: fetcher });
  }
  const hostFacts = (h) => (h.kind === 'own' ? { kind: 'own', base: h.base } : h.kind === 'device' ? { kind: 'device' } : { kind: 'firebase' });
  /** The same account host under another address, such as the one with https. The host says who it is, so a sign-in never goes to another one. */
  async function moveHost(base) {
    const h = hostOf({ kind: 'own', base: hostAddress(String(base ?? '')) ?? '' }), { id } = await h.about();
    if (!id || id !== me.hostId) throw new AccountError('refused', 'That is another host. Your account is not there.');
    const was = me.host.base; me.host = h; me.session = { ...me.session, base: h.base }; await remember();
    await change((d) => ({ ...d, places: (d.places ?? []).map((p) => (p.kind === 'host' && (p.base === was || p.host === id) ? { ...p, base: h.base, host: id } : p)) })).catch(() => {}); usePlaces(); trouble.clear(); tellState(); soon(50); return {};
  }
  /** A host that was added without https outside the own network gets nothing any more. When it has https at the same name, the app goes over to that by itself. */
  let tried = '';
  async function toHttps() {
    const b = me?.host.kind === 'own' && /^http:/.test(me.host.base) ? me.host.base : ''; if (!b || tried === b || !me.hostId) return false; tried = b; const u = new URL(b.replace(/^http:/, 'https:'));
    for (const to of new Set([u.href, Object.assign(new URL(u), { port: '' }).href])) try { await moveHost(to); return true; } catch {}
    return false;
  }
  const need = () => { if (!me || !vault || me.hold) throw new AccountError('signed-out', 'Sign in first.'); return me; };
  /** What was agreed to before the screen locked waits here until the files are open again. Signing out calls it off. */
  const openers = new Set(), wakeUp = () => { for (const f of [...openers]) f(); openers.clear(); };
  async function opened(who) { while (me === who && me.hold) await new Promise((ok) => { openers.add(ok); }); if (me !== who) throw new AccountError('signed-out', 'Sign in first.'); }

  // ---- What this device remembers ----
  async function remember() {
    if (!me || inner) return; const who = me, { email, vault: v, session, vk, record } = who;
    if (who.face === 'bound' && vk) await bind(); const { face } = who, shut = !!who.hold && face === 'bound';
    if (shut && vk) { who.seat = sealFor(vk, { session, google: who.google }); who.linked = !!who.google; }
    // A key store that refuses (an app signed anew, a locked key ring) must not cost the account: the password is asked for after the next start.
    const secret = await Promise.resolve().then(() => platform.secret.put(JSON.stringify(shut ? { session, seat: who.seat, drive: who.drive, linked: who.linked } : { session, vk: b64(vk), google: who.google }))).catch(() => null); if (me !== who) return; if (vk) who.unkept = !secret;
    await kv.set('me', { email, vault: v, host: hostFacts(who.host), hostId: who.hostId, record, locked: !!who.hold, secret, ...(face ? { face } : {}), ...(face === 'bound' && who.guard ? { guard: who.guard } : {}) });
  }
  // ---- Opening with a face, a finger or the code of the device ----
  // While somebody is signed in, this asks nothing by itself: the app opens as it does without it. It opens a screen that the
  // person locked, and an account that was signed out on this phone. `face` is "bound" when the phone keeps a key for that
  // which it gives out only after it saw its owner, and "screen" when it only answers yes or no. Behind a locked screen the
  // sign-in itself stays readable, so that opening with the password while the host is away never puts an empty one in its place.
  /** The vault key never changes, so it is put away once. After the device lost its key, a new one is made here, without a question.
   *  A device that refuses to keep anything under it guards the screen only from then on, and the page says so.
   *  Whoever comes while the key is being made waits for that same one: a second key would end the first. */
  function bind() {
    const who = me, text = b64(who.vk), fresh = !!who.stale; if (who.guard && !who.stale) return;
    return (who.binding ??= (async () => {
      const box = await Promise.resolve().then(() => platform.guard.seal({ text, fresh })).catch(() => null); who.binding = undefined;
      if (who.face !== 'bound') return; who.guard = box; who.stale = false; if (!box) who.face = 'screen';
    })());
  }
  const askOwner = (why) => platform.guard.ask({ why }), noGuard = { yes: false, why: 'none' };
  const faceOps = {
    /** Asks the owner first. Only a yes changes anything. */
    'face.on': async ({ why } = {}) => {
      need(); if (!platform.guard) return noGuard; const r = await platform.guard.on({ why }); if (!r.yes) return r; need();
      Object.assign(me, { face: r.bound ? 'bound' : 'screen', guard: null, stale: false }); await remember();
      tellState(); return { yes: true, bound: me.face === 'bound' };
    },
    /** Asks nothing, so nobody gets stuck. The vault key is back at its old place before the other key goes. */
    'face.off': async () => { need(); me.face = me.guard = undefined; await me.binding; await remember(); if (!kept.bound()) await Promise.resolve(platform.guard?.drop()).catch(() => {}); tellState(); return {}; },
    /** Opens a locked screen after the device saw its owner. While the files are open behind it, only the question is asked. */
    'face.open': async ({ why } = {}) => {
      if (!me) throw new AccountError('signed-out', 'Sign in first.'); if (!platform.guard) return noGuard;
      // Somebody who never turned it on, or turned it off, is not asked, and a face alone opens nothing then.
      if (!me.face) return { yes: false, why: 'off' };
      if (!me.hold) { const r = await askOwner(why); return { yes: !!r.yes, why: r.why }; }
      // A sign-in that the key store lost cannot come back without the password, so nothing is asked in vain.
      // "gone" means that the password mends it, and "unkept" that the key store already refused to keep anything.
      const lost = { yes: false, why: me.unkept ? 'unkept' : 'gone' }; if (me.why) return { yes: false, why: me.why }; if (!me.session) return lost; let vk;
      if (me.face === 'bound') {
        if (!me.guard) return { yes: false, why: 'gone' };
        const r = await platform.guard.open({ box: me.guard, why }); if (!r.yes) { if (['gone', 'new'].includes(r.why)) { me.stale = true; me.why = r.why; } return { yes: false, why: r.why }; } vk = r.text;
      } else {
        const r = await askOwner(why); if (!r.yes) return { yes: false, why: r.why };
        const m = await kv.get('me'), x = await Promise.resolve().then(() => platform.secret.get(m.secret)).then(JSON.parse).catch(() => null); if (!x?.vk) return lost; vk = x.vk; me.google ??= x.google;
      }
      if (!me?.hold) return { yes: true };
      let o; try { o = { vk: unb64(vk), data: readData(me.record, unb64(vk)) }; } catch { me.stale = true; return { yes: false, why: 'gone' }; }
      const now = await atHost(me.host, me.session, me.record); if (!me?.hold) return { yes: true }; if (now.why) { me.why = now.why; return { yes: false, why: now.why }; }
      if (now.record) { me.record = now.record; o.data = readData(now.record, o.vk); } await reopen(o); return { yes: true };
    },
    /** For a screen that is only covered because work still runs: is this the password? */
    'face.password': async ({ password } = {}) => { need(); try { openWithPassword(me.record, password); } catch (e) { if (e instanceof WrongPassword) throw new AccountError('wrong', 'That is not the password.'); throw e; } return {}; },
  };
  async function forgetMe() { await kv.delete('me'); }
  const kept = keptAccounts({ platform, kv, cost, hostOf, begin: (o, h) => begin(o, h), me: () => me, tell: () => tellState(), clear: (v, gone) => Promise.all([noteLeft(v, gone ? null : { at: undefined }), kv.delete(seenSafe.at('places', v)), gone && forgetDamaged(v), gone && nook.forgetHere(v).catch(() => {}), kv.delete(tgKept.at('session', v))]) });
  // What is known here of accounts that signed out: how many chats and unfinished downloads they left, and `at`, when their places last
  // showed that everything is safe there. Only the random name of each storage stands in it, never an email. `seen` is the latest time this device showed.
  const LEFT = 'left here'; let noting = Promise.resolve();
  /** Each look lets go of what is too old, and that never comes back. A clock that went back says nothing about how long ago something
   *  was, so then none of the times counts any more. Less than a minute is a clock that was set right. */
  function leftNotes(f = (of) => of) {
    const r = noting.then(async () => {
      const was = (await kv.get(LEFT)) ?? { seen: 0, of: {} }, real = now(), back = real < was.seen - 60_000, t = back ? real : Math.max(real, was.seen), fresh = (at) => !back && at <= t && at > t - KEPT, next = f({ ...was.of });
      for (const [v, { at, ...x }] of Object.entries(next)) next[v] = fresh(at) ? { ...x, at } : x;
      if (Object.values(next).some((x) => x.at) || JSON.stringify(next) !== JSON.stringify(was.of)) await kv.set(LEFT, { seen: t, of: next }); return next;
    }); noting = r.catch(() => {}); return r;
  }
  /** `x`: what is known of it from now on. Null forgets it. */
  const noteLeft = (v, x) => leftNotes(({ [v]: was, ...rest }) => (x ? { ...rest, [v]: { ...was, ...x } } : rest));
  const countLeft = async () => ({ chats: (await chatList()).length, downloads: (await webList()).filter((x) => x.state !== 'done').length });
  /** Every change of a file makes it higher, also one in the private vault. */
  const stampNow = () => vault.tree.stamp + nook.turns;
  /** When the places answered the question "can the app go", if nothing was missing for this account then and nothing changed since: no file, no
   *  setting, every part is still at the places that counted, none of them was found damaged, and each of them has answered every time it was asked. */
  function stillSafe({ safe, record }) {
    if (!safe || !vault || safe.stamp !== stampNow() || safe.rev !== record.rev) return undefined;
    if (safe.good.some((id) => trouble.has(id) || !vault.answers(id) || vault.heard(id).at > now())) return undefined;
    const less = vault.without(safe.good); return !less.parts && !less.lists && !vault.damaged(safe.out).parts ? safe.at : undefined;
  }
  /** The other accounts whose files are on this device: put away behind a face, or living on this device and signed out. */
  async function others() {
    const notes = await leftNotes(), behind = kept.facts(), list = new Map(behind.map((x) => [x.vault, x.email]));
    for (const k of (await kv.keys?.('account ')) ?? []) { const r = (await kv.get(k))?.record; if (r && !list.has(r.vault)) list.set(r.vault, k.slice(8)); }
    return [...list].filter(([v]) => v !== me.vault).map(([v, email]) => ({ email, safe: notes[v]?.at, chats: notes[v]?.chats, downloads: notes[v]?.downloads, face: behind.some((x) => x.vault === v && x.face) }));
  }
  /** What stays of an account that signs out on a phone with a face: nothing that opens anything without that phone asking its owner. */
  async function putAway(who) {
    if (who.face === 'bound' && who.vk) await bind(); const { face, vk, session, google } = who, e = { email: who.email, vault: who.vault, host: hostFacts(who.host), hostId: who.hostId, record: who.record, face }, put = (x) => Promise.resolve().then(() => platform.secret.put(JSON.stringify(x))).catch(() => null);
    if (face === 'bound') Object.assign(e, { guard: who.guard, seat: vk ? sealFor(vk, { session, google }) : who.seat }, vk || who.seat ? {} : { drive: who.drive, secret: await put({ session }) }, who.guard && !who.stale ? {} : { why: 'gone' });
    else { e.secret = vk ? await put({ session, vk: b64(vk), google }) : (await kv.get('me'))?.secret; if (!e.secret) e.why = 'unkept'; }
    await kept.put({ ...e, ...(who.why ? { why: who.why } : {}) });
  }

  // ---- The private vault ----
  // Another drive borrows the one of the account: it can put files in and take them out, and the account does the rest.
  let anew = false; const side = { drive: inner?.id, soon: (ms) => soon(ms), get vault() { return vault; }, get copies() { return me?.data?.copies ?? 2; }, hold: inner?.hold, rewrite: async () => { anew = true; await kv.set('nook rewrite', 1); soon(50); } };
  const nook = inner ? lend(inner.nook, {
    ops: {}, usePlaces() {}, shut() {}, drop: async () => {}, heard: async () => {}, forgetHere: async () => {}, facts: () => ({ made: false }), waits: () => 0, look: async () => { anew = !!(await kv.get('nook rewrite')); },
    rewritten: async () => { anew = false; await kv.delete('nook rewrite'); }, sync: async () => { if (await inner.nook.endMoves().catch(() => false)) inner.nook.soon(); return []; }, cross: (dir, ids, parent, both) => inner.nook.cross(dir, ids, parent, both, side),
  }, () => anew) : createNook({ platform, kv, now, emit, work, cost, me: () => me, vault: () => vault, device: () => device, small: () => ['iPhone', 'Android'].includes(platform.kind), need: () => need(), change: (f) => change(f), soon: (ms) => soon(ms), tell: () => tellState(), changed: () => changed(), dress: (x) => dress(x), other: (id) => kin.other?.(id), keyed: (p, id) => keyed(p, 'nook', (d) => d.nook?.id === id) });

  // ---- Places ----
  const show = (p) => ({ id: p.id, kind: p.kind, name: p.name, repo: p.repo, owner: p.owner, user: p.user, base: me?.hostId && p.host === me.hostId ? me.session?.base ?? p.base : p.base, dir: p.dir, added: p.added, web: p.web });
  const idOf = (p) => (p.kind === 'github' ? `github ${p.owner}/${p.repo}` : p.kind === 'dockerhub' ? `docker ${p.user.toLowerCase()}/${p.repo ?? DOCKER_REPO}` : p.kind === 'quay' ? `quay ${p.user.split('+')[0]}/${p.repo}` : p.kind === 'huggingface' ? `huggingface ${p.user.toLowerCase()}/${p.repo}` : p.kind === 'telegram' ? `telegram ${p.group}` : p.kind === 'host' ? `host ${p.base}` : p.kind === 'folder' ? `folder ${p.device} ${p.dir}` : p.kind === 'radicle' ? `radicle ${p.rid}` : p.kind);
  /** Devices whose app knows only the first repository of a place at Docker Hub. Each app that knows more says so in the account. */
  const older = () => (me?.data.devices ?? []).filter((d) => !d.repos && d.id !== device.id).map((d) => String(d.name ?? ''));
  /** null for a place that only another device can reach. */
  const makePlace = (p) => { const x = sharedPlace(p); return x && vpn.guard(inner ? inner.hide(x) : x); };
  /** One object for each repository and sign-in, whichever drive asks. */
  const sharedPlace = (p, who = me?.vault) => (inner ? inner.place(p, who) : pool ? pool.get(JSON.stringify([idOf(p), p.token, p.key, p.device, p.base, me?.session?.base]), () => rawPlace(p), who) : rawPlace(p)), lane = (p) => (pool ? { lane: pool.lane(`${p.kind} ${String(p.owner ?? p.user ?? '').split('+')[0].toLowerCase()}`) } : {});
  function rawPlace(p) {
    if (platform.makePlace) { const own = platform.makePlace(p, { fetch: carried, device }); if (own !== undefined) return own; }
    if (p.kind === 'github') return githubPlace({ owner: p.owner, repo: p.repo, token: p.token, fetch: carried, ...lane(p), ...(config.github ?? {}) });
    if (p.kind === 'dockerhub') return dockerPlace({ user: p.user, repo: p.repo, token: p.token, fetch: carried, older, ...lane(p), ...(config.docker ?? {}) });
    if (p.kind === 'quay') return quayPlace({ user: p.user, repo: p.repo, token: p.token, fetch: carried, ...lane(p), ...(config.quay ?? {}) });
    if (p.kind === 'telegram') return telegramPlace({ group: p.group, name: p.name, door: () => telegram.door(p) });
    if (p.kind === 'huggingface') return hfPlace({ user: p.user, bucket: p.repo, keyId: p.key, secret: p.token, fetch: carried, ...lane(p), ...(config.huggingface ?? {}) });
    // The host of the account may be known by another address from here, such as the one of the home network.
    if (p.kind === 'host') { const mine = me.session?.kind === 'own' && (me.session.base === p.base || (me.hostId && p.host === me.hostId)); return hostPlace({ base: mine ? me.session.base : p.base, token: () => (mine ? me.session.token : p.token), fetch: safely(carried, platform.home) }); }
    if (p.kind === 'radicle') return radiclePlace({ rid: p.rid, fetch: carried, writer: p.device === device.id ? platform.radicle?.writer(p) : undefined, ...(config.radicle ?? {}) });
    return null;
  }
  function usePlaces() {
    places = (me.data.places ?? []).map((p) => { const x = makePlace(p); return x ? Object.assign(x, { id: p.id, info: p }) : { id: p.id, kind: p.kind, info: p, away: true }; });
    // A place that was taken away starts anew when it comes back.
    const mine = new Set(places.map((p) => p.id)); for (const id of Object.keys(safeAt)) if (!mine.has(id)) delete safeAt[id]; for (const id of copied.keys()) if (!mine.has(id)) copied.delete(id);
    const off = (p) => !!me.data.off?.includes(p.id); for (const [id, e] of trouble) if (e.code === 'lacks') trouble.delete(id);
    vault.setPlaces(places.filter((p) => !p.away && !off(p)), me.data.copies ?? 2, places.filter((p) => !p.away && off(p)).map((p) => ({ id: p.id, extra: !!p.extra }))); nook.usePlaces();
  }

  async function begin(o, host) {
    // Signed out here before, it goes on where it was: with the face, and with what still waits to be sent.
    const was = kept.of(o.vault), lost = ['gone', 'new', 'unkept'].includes(was?.why), google = o.google ?? (was && (await kept.inside(was, o.vk).catch(() => null))?.google);
    me = { host, session: o.session, email: o.session.email ?? o.email, vk: o.vk, vault: o.vault, record: o.record, data: o.data ?? {}, google, ...(was ? { face: was.face, guard: lost ? null : was.guard, stale: was.face === 'bound' && lost } : {}) };
    // A host of your own keeps files too, so it is a storage place from the start.
    if (host.kind === 'own') {
      me.hostId = (await host.about().catch(() => null))?.id ?? o.hostId; const same = (p) => p.kind === 'host' && (p.base === host.base || (me.hostId && p.host === me.hostId));
      const has = (me.data.places ?? []).find(same); if (!has || (me.hostId && !has.host)) await change((d) => ({ ...d, places: has ? d.places.map((p) => (p.id === has.id ? { ...p, host: me.hostId } : p)) : [...(d.places ?? []), { id: `host ${host.base}`, kind: 'host', base: host.base, host: me.hostId, added: now() }] })).catch(() => {});
    }
    await openIt(); await remember(); if (was) await kept.drop(was.vault); await noteLeft(me.vault, null).catch(() => {});
    void change((d) => ({ ...d, devices: [...(d.devices ?? []).filter((x) => x.id !== device.id), { ...device, seen: now(), repos: 1, ...(pool ? { drives: 1 } : {}) }].slice(-40) })).catch(() => {});
    soon(200);
  }
  async function openIt() {
    // What a lock stopped may still be busy with its last file. It must not go on with the files that open now.
    let t; await Promise.race([ending, new Promise((ok) => { t = setTimeout(ok, 3000); })]); clearTimeout(t);
    vault = await openVault({ vk: me.vk, dev: device.id, local: await platform.parts(me.vault), now, book: damagedBook(me), mark: markOf(me.vault), ...(inner ? { make: inner.newName } : {}), emit: (e) => { if (e.type === 'changed') { changed(); if (!e.heard) soon(FIRST); } } });
    forgetCopies(heldVault !== me.vault); safeAt = (await seenSafe.get('places', true).catch(() => null)) ?? {}; usePlaces(); await nook.look().catch(() => {}); live = true; vpn.start(); tellState(); changed(); void goOn();
  }
  /** Changes the locked record at the host. Works again by itself when another device was first. */
  let writing = Promise.resolve();
  function change(f) {
    const r = writing.then(async () => { if (inner) { me.data = await inner.change(f); tellState(); return me.record; } const n = await saveData(me.host, me.session, me.vk, f, me.record); me.record = n; me.data = readData(n, me.vk); await remember(); tellState(); return n; });
    writing = r.catch(() => {}); return r;
  }
  /** An app that was updated says so in the account the next time it reaches the host. Until then every other device sends as if this one knew one repository only. */
  async function knows() {
    if (inner) return; await writing; const own = (d) => (d.devices ?? []).find((x) => x.id === device.id); if (own(me.data)?.repos) return;
    await change((d) => { const was = own(d); return { ...d, devices: was ? d.devices.map((x) => (x === was ? { ...x, repos: 1 } : x)) : [...(d.devices ?? []), { ...device, seen: now(), repos: 1 }].slice(-40) }; });
  }
  async function fresh() {
    if (inner) return;
    const r = await me.host.load(me.session); if (!r || r.rev <= me.record.rev) return;
    const vpnWas = JSON.stringify(me.data.vpns ?? []); me.record = r; me.data = readData(r, me.vk); usePlaces(); if (JSON.stringify(me.data.vpns ?? []) !== vpnWas) vpn.start(); await remember(); await nook.heard(); emit('settings', me.data.settings ?? null); tellState();
  }

  // ---- Telling the screens ----
  let filesTimer;
  /** What changed here also changes what is safe, so the state is told with it, and first. */
  function changed() { tellState(); filesTimer ??= setTimeout(() => { filesTimer = undefined; emit('files', { stamp: vault?.tree.stamp ?? 0 }); }, breath() + 60); }
  /** Files that keep coming are counted at once, but with very many files not without a pause between two counts. */
  const breath = () => (vault && seen && seen.stamp !== vault.tree.stamp ? Math.min(2000, Math.max(0, seenAt + seenCost * 3 - performance.now())) : 0);
  // ---- How far the copies are ----
  // `batch` is everything that went out since nothing was waiting the last time. Its numbers stay true when files are added in the middle.
  let safeAt = {}, batch = null, seen = null, seenAt = 0, seenCost = 0, signedOut = false, ends = 0, lastEnd = null; const finished = [];
  const why = ({ place, error: e, rest }) => (rest ? { place: rest.place, reason: rest.sure ? 'rest' : 'maybe' } : { place, reason: e.code === 'hurt' ? 'hurt' : e.signIn ? 'signin' : e.full ? 'full' : e.code === 'part' ? 'part' : e.missing && e.status === 404 ? 'nowhere' : e.only || e.missing ? 'gone' : 'refused' });
  /** `dot`: what the small dot beside it shows. `t`: how new this is, so a screen can tell it from what it heard meanwhile. */
  const plainStand = (s) => s && { ...s, ...(s.why ? { why: why(s.why) } : {}), dot: dotOf(s), t: dotTick };
  // A lock in the middle of sending does not begin a new batch: what was done before it still counts when the rest arrives.
  let heldVault = null;
  function forgetCopies(all = true) { dotSeen = null; safeAt = {}; seen = lastEnd = heldVault = null; seenAt = 0; signedOut = false; if (all) { batch = null; finished.length = 0; } }
  /** Before the files lock, the screens hear how far the sending came. Only numbers and random names are kept after that. */
  function holdCopies() { if (!vault) return; look(true); tellNow(); heldVault = me.vault; lastEnd = null; }
  /** What every file says together. With very many files this takes a moment, so it is not worked out for each small step
   *  of sending. A change to the files or to the places in use is never held back: an old count would call a new file safe. */
  function look(force = false) {
    const t = performance.now(); if (!force && seen && seen.stamp === vault.tree.stamp && seen.places === vault.places && seen.known !== vault.known && t - seenAt < seenCost * 20) return seen.v;
    const v = vault.survey(); seenCost = performance.now() - t; seenAt = performance.now(); const same = seen?.v === v; seen = { known: vault.known, stamp: vault.tree.stamp, places: vault.places, v }; if (same) { tally(v); return v; }
    if (v.undone.length) { batch ??= { files: new Map(), done: 0, sent: 0, parts: 0, from: 0, good: [], to: new Set() };
      for (const it of v.undone) if (batch.files.get(it.id)?.version !== it.version) batch.files.set(it.id, { version: it.version, at: v.by.get(it.id).at }); }
    if (batch) {
      const open = new Set(v.undone.map((x) => x.id)), ready = [];
      for (const [id, was] of batch.files) {
        const s = v.by.get(id); if (open.has(id) || s?.s === 'check') continue; batch.files.delete(id); if (s?.s !== 'safe' && s?.s !== 'spread') continue; batch.done++;
        // It is only news when something went to a place that did not have all of it before. A place that gives up changes nothing.
        if (s.at.some((p) => !was.at.includes(p) && batch.to.has(p))) ready.push(id);
      }
      for (const id of ready) { const i = finished.findIndex((x) => x.id === id); if (i >= 0) finished.splice(i, 1); finished.unshift({ id, at: now(), places: v.by.get(id).at }); (batch.ready ??= new Set()).add(id); } finished.length = Math.min(finished.length, 20);
      if (!batch.files.size) {
        const ids = [...batch.ready ?? []].filter((id) => ['safe', 'spread'].includes(v.by.get(id)?.s)), all = ids.map((id) => v.by.get(id).at), common = all.length ? all[0].filter((p) => all.every((l) => l.includes(p))) : [];
        if (ids.length) lastEnd = { no: ++ends, files: ids.length, name: ids.length === 1 ? vault.item(ids[0])?.name : undefined, places: common.length ? common : [...new Set(all.flat())], each: !common.length, at: now() }; batch = null;
      }
    }
    tally(v); return v;
  }
  /** What went out and what is left are taken at the same moment, so the whole does not grow only because one of them is older. */
  function tally(v) { if (batch) { batch.total = batch.sent + v.left; batch.of = batch.parts + v.parts; } }
  function copiesNow() {
    const v = look(), good = batch?.good ?? [], ms = good.reduce((n, x) => n + x.ms, 0), size = good.reduce((n, x) => n + x.size, 0), enough = batch && batch.parts >= 3 && now() - batch.from >= 20_000 && ms > 0;
    const firm = vault.places.filter((p) => !p.extra), times = (v.everywhere.length ? v.everywhere : v.used).map((p) => safeAt[p]);
    return {
      files: v.files, waiting: v.waiting, short: v.short, failed: v.failed, fails: v.fails.slice(0, 5).map((f) => ({ ...why(f), n: f.n })), unknown: v.unknown, spread: v.spread, open: v.undone.length, least: Number.isFinite(v.least) ? v.least : 0, checked: v.checked, places: firm.map((p) => p.id),
      everywhere: v.everywhere, used: v.used, spreadAt: v.spreadAt, held: v.held, since: times.length && times.every(Boolean) ? Math.min(...times) : 0,
      batch: batch && { files: batch.files.size + batch.done, done: batch.done, bytes: batch.sent, total: Math.max(batch.sent, batch.total), parts: batch.parts, of: Math.max(batch.parts, batch.of), rate: enough ? size / (ms / 1000) : undefined, last: batch.last ?? 0 },
      finished: lastEnd, signedOut, mark: vault.known, stamp: stampNow(),
    };
  }
  let stateTimer, workEnd = 0; const tellNow = () => { clearTimeout(stateTimer); stateTimer = undefined; emit('state', state()); tellDots(); }, tellState = () => { stateTimer ??= setTimeout(tellNow, breath() + 40); };
  /** Google sign-in needs the shared host, the names of this build and a device that Google's page can answer to. */
  const devices = () => inner?.devices() ?? me.data.devices ?? [];
  const google = !!(config.firebase && config.google?.clientId && platform.loopback), ways = () => ({ password: !!me.record.slots.password, google: !!me.record.slots.drive, folder: me.google?.folder, linked: !!(me.google || me.drive || me.linked) });
  function state() {
    if (!me) return { signedIn: false, kept: kept.facts(), device, ready: { firebase: !!config.firebase, github: !!config.githubClient, google, telegram: !!config.telegram }, can: platform.can ?? {} };
    if (me.hold || !vault) return { signedIn: true, face: me.face, locked: !!me.hold, opening: !me.hold, email: me.email, device, can: platform.can ?? {}, ready: { google }, ways: ways() };
    const door = nook.facts(), u = vault.usage(), off = me.data.off ?? [];
    return {
      signedIn: true, locked: false, face: me.face, ways: ways(), email: me.email, host: inner ? undefined : hostFacts(me.host), device, devices: devices(), copies: me.data.copies ?? 2, vpn: vpnState(), settings: me.data.settings ?? null, key: inner ? null : keyNote(me),
      can: platform.can ?? {}, ready: { firebase: !!config.firebase, github: !!config.githubClient, google, telegram: !!config.telegram },
      places: places.map((p) => ({ ...show(p.info), away: !!p.away, off: off.includes(p.id), web: p.web, pausedUntil: p.pausedUntil?.() || undefined, trouble: trouble.get(p.id), safeAt: safeAt[p.id], bytes: u.places[p.id]?.bytes ?? 0, parts: u.places[p.id]?.parts ?? 0, repos: p.repos?.() })),
      nook: door, here: u.here, sync: { ...sync, errors: sync.errors.slice(0, 5), told: vault.told(), open: vault.alone() }, ...(cut.length ? { cut } : {}), standing: copiesNow(), code: code && { code: code.code, page: code.page, minutes: code.minutes, ...(code.at ? { at: code.at, step: code.step } : {}) },
    };
  }

  // ---- Keeping the places up to date ----
  /** The number of the last list that was offered to a place. Whatever came after it is known on this device only. */
  const markOf = (v) => ({ get: () => kv.get(`offered ${v}`), set: (n) => kv.set(`offered ${v}`, n) });
  /** One device at a time puts small parts together. It says so in the account, for a while, and only when there is something to do. */
  let joinedAt = -Infinity; const pace = config.joinPace ?? JOIN;
  async function joinSome() {
    const far = platform.kind !== 'iPhone' && platform.kind !== 'Android'; if (!vault.loose(far)) return false; if (now() - joinedAt < pace) return true;
    const mine = (d) => d.joining?.dev === device.id, busy = (d) => !!d.joining && !mine(d) && d.joining.until > now() && d.joining.until < now() + 2 * TURN;
    if (busy(me.data)) return false; if (!mine(me.data) || me.data.joining.until < now() + TURN / 4) { await change((d) => (busy(d) ? d : { ...d, joining: { dev: device.id, until: now() + TURN } })); if (!mine(me.data)) return false; }
    joinedAt = now(); return !!(await vault.join({ far })).joined;
  }
  let going = null, again = false, soonest = REST, stop = new AbortController();
  function soon(ms = FIRST) { clearTimeout(timer); if (leaving || !me || me.hold) return; timer = setTimeout(() => void syncNow().catch(() => {}), ms); timer.unref?.(); }
  async function syncNow() {
    need(); if (going) { again = true; return going; }
    // This round covers previously scheduled work. New writes during the
    // round still arm their own timer and can request a follow-up.
    clearTimeout(timer);
    stop = new AbortController();
    going = (async () => {
      Object.assign(sync, { state: 'working', stage: 'checking', now: undefined, done: 0, total: 0 }); tellState();
      try {
        let newest = true; await fresh().then(() => { signedOut = false; }, async (e) => { newest = false; if (e.code === 'open') await toHttps(); if (e.code === 'signed-out') signedOut = true; });
        if (newest) await knows().catch(() => {});
        const r = await vault.sync({ signal: stop.signal, onPart: ({ done, total, stage, place, now: at, sent, listed }) => {
          Object.assign(sync, { done, total, stage, place, now: at ?? undefined });
          if (sent) { if (!batch) look(); if (batch) { batch.sent += sent.size; batch.parts++; batch.last = now(); batch.good = [...batch.good, sent].slice(-12); batch.to.add(sent.place); } } else if (at && batch) batch.from ||= at.at;
          if (listed) batch?.to.add(listed);
          tellState();
        } });
        trouble.clear(); for (const e of r.errors) if (!e.error.here && !trouble.has(e.place)) trouble.set(e.place, plainError(e.error));
        // What is wrong on this device is not the fault of a place. A file that is damaged here says so itself, and nothing else waits for it.
        const hurt = r.errors.filter((e) => e.error.code === 'hurt'), rest = r.errors.filter((e) => e.error.code !== 'hurt'), told = (l) => l.map((e) => ({ place: e.error.here ? undefined : e.place, ...plainError(e.error) })); if (r.more) again = true;
        Object.assign(sync, { at: now(), errors: told(rest), holes: r.holes.length, state: rest.length ? 'trouble' : 'idle' });
        if (vault.places.some((p) => !trouble.has(p.id))) { for (const p of vault.places) if (!trouble.has(p.id)) safeAt[p.id] = now(); await seenSafe.put('places', safeAt).catch(() => {}); }
        // Only the newest record goes to the places: an older one could lack the key of a drive that another device added.
        if (newest) for (const p of vault.places) if (!trouble.has(p.id)) await copyRecord(p).catch(() => {});
        // Then the files of the private vault. What is damaged on this device is not the fault of a place there either.
        const own = (await nook.sync({ signal: stop.signal })).filter((e) => e.error.code !== 'hurt'); for (const e of own) { if (!e.error.here && !trouble.has(e.place)) trouble.set(e.place, plainError(e.error)); sync.errors = [...sync.errors, ...told([e])]; sync.state = 'trouble'; }
        // A list that is damaged here is written anew from what is known, and so is one that names files that went into the private vault.
        let more = false; if (!rest.length) {
          const t = await vault.tidy({ force: nook.rewrite || hurt.some((e) => e.part[0] === 'l') }).catch(() => null); if (t?.done && nook.rewrite) await nook.rewritten();
          // Only when nothing else is to be done, and never at the cost of anything else: what does not work now is tried another time.
          if (t?.done && newest && !r.sent && !r.more && !again && !trouble.size) more = await joinSome().catch(() => false);
        }
        await leftNotes().catch(() => {});
        for (const p of vault.places) if (p.settle && !trouble.has(p.id)) try { await p.settle({ signal: stop.signal }); } catch (e) { stop.signal.throwIfAborted(); trouble.set(p.id, plainError(e)); sync.errors = [...sync.errors, { place: p.id, ...plainError(e) }]; sync.state = 'trouble'; }
        // Images from before the restaurant get it a few at a time. It is a nicety, so trouble with it is nobody's trouble.
        for (const p of vault.places) if (p.dress && !trouble.has(p.id) && !dressed.has(p.id)) try { if (await kv.get(`dressed ${p.id}`)) dressed.add(p.id); else if (await p.dress({ signal: stop.signal })) { await p.introduce?.({ signal: stop.signal }); dressed.add(p.id); await kv.set(`dressed ${p.id}`, 'yes'); } } catch { stop.signal.throwIfAborted(); dressed.add(p.id); }
        for (const p of vault.places) if (p.look && !trouble.has(p.id)) await p.look({ signal: stop.signal }).then(() => p.home({ signal: stop.signal })).catch(() => {});
        if (more) soonest = pace; return { sent: r.sent, errors: [...sync.errors, ...told(hurt)] };
      } catch (e) { if (stop.signal.aborted) { sync.state = 'idle'; return { stopped: true }; } sync.state = 'trouble'; sync.errors = [plainError(e)]; throw e; }
      finally { going = null; sync.total = 0; Object.assign(sync, { stage: undefined, place: undefined, now: undefined }); if (vault) look(true); tellState(); const until = Math.max(0, ...vault?.places.map((p) => p.pausedUntil?.() ?? 0) ?? [0]); soon(again ? 50 : Math.max(Math.min(REST, soonest), until - now())); again = false; soonest = REST; }
    })();
    return going;
  }
  /** The copy of the account that lies at a place. One that cannot be read at all opens for nobody, so it counts as none. */
  const recordOf = async (p) => { try { return await p.readRecord(); } catch (e) { if (e instanceof SyntaxError) return null; throw e; } };
  /** Each place also gets the copy that opens with the recovery key, for the day the host is gone. One of another account that
   *  lies there is never written over: it is that account's only way back in. Gives false then. */
  async function copyRecord(p) {
    if (inner) return inner.copyRecord(p);
    if (p.kind === 'host' || p.reads || copied.get(p.id) === me.record.rev) return true;
    const mine = me.vault, r = await recordOf(p); need(); if (me.vault !== mine || (r?.vault && r.vault !== mine)) return false;
    const { rev } = me.record; await p.writeRecord(publicCopy(me.record, me.vk)); copied.set(p.id, rev); return true;
  }
  /** Whether that copy really lies at the place, as read back from there. One that is gone or older is written again.
   *  'taken' when the copy of another account lies there: asking again cannot change that. */
  async function recordAt(p) {
    const { rev, slots } = publicCopy(me.record, me.vk), has = (r) => r?.vault === me.vault && r.rev >= rev; if (!await copyRecord(p)) return 'taken'; need(); let r = await recordOf(p); need();
    if (!has(r)) { copied.delete(p.id); if (!await copyRecord(p)) return 'taken'; r = await recordOf(p); need(); }
    return has(r) && JSON.stringify(r.slots?.recovery) === JSON.stringify(slots.recovery);
  }
  const copied = new Map(), dressed = new Set(), sure = new Map(), SURE = 10 * 60_000;
  /**
   * Before a part with a key of its own goes to a place (of another drive, or of the private vault), the record that lies there
   * has to hold that key: with an older one nobody could open the part again. `has` looks for it in the contents of a record.
   * What cannot be made sure of is trouble at that place, and the part does not count as copied.
   */
  function keyed(p, key, has) {
    if (p.kind === 'host') return; const k = `${me.vault} ${p.id} ${key}`, was = sure.get(k); if (was && now() - was.at < SURE) return was.ok;
    const one = { at: now(), ok: (async () => {
      const there = await recordOf(p); let d = null; if (there?.vault && there.vault !== me.vault) return; /* the only way back in of another account, which is never written over */ if (there) try { d = readData(there, me.vk); } catch { /* damaged */ } if (d && await has(d)) return;
      // Only the newest goes there, because an older one could lack the key of something that another device added.
      if (me.host.kind !== 'device') try { await fresh(); } catch (e) { throw new PlaceError('The account host has to answer first, so that the key of these files is kept at this place too.', { again: true, cause: e }); }
      const r = me.record; if (!(await has(readData(r, me.vk)))) throw new PlaceError('The key of these files is not in the account any more.'); await p.writeRecord(publicCopy(r, me.vk)); copied.set(p.id, r.rev);
    })() }; sure.set(k, one); one.ok.catch(() => { if (sure.get(k) === one) sure.delete(k); }); return one.ok;
  }

  // ---- Files, as the screens want them ----
  /** Ids are random, so one names its vault too: the files of the account, or the private vault while that is open. */
  const of = (id) => { if (nook.owns(id)) return nook.vault; if (id === NOOK) throw new AccountError('nook', 'The private vault is closed.'); return vault; }, node = (id) => (id === NOOK ? ROOT : id);
  /** `safe`: at how many places the whole file is, with the lists that name it. Left out before any place has said what it holds. `stand`: the one true word about it. A folder counts its files. */
  const dress = (it, v = it && of(it.id)) => {
    if (!it) return null; const x = { ...it, kids: undefined };
    if (v !== vault) { x.in = NOOK; if (x.parent === ROOT) x.parent = NOOK; if (it.id === ROOT) x.id = NOOK; } if (it.kind === 'folder') { x.count = v.list(it.id).length; x.stand = folderStand(it.id, v); return x; }
    const s = v.stand(it.id), w = it.size ? v.whereIs(it.id) : null; x.stand = plainStand(s); if (v.told() || !it.size || !v.places.length) x.safe = s.s === 'safe' ? s.at.length : 0; x.here = !w || w.here >= w.packs; return x;
  };
  /** For one file: what is at each place, and since when. Where that was not seen from here, the time of the last round in which everything was right there. */
  const eachPlace = (id) => Object.fromEntries(Object.entries(of(id).standsAt(id)).map(([p, { error, rest, since, ...x }]) => { const y = error && !x.safe ? why({ place: p, error, rest }) : undefined; return [p, { ...x, since: x.safe ? since ?? safeAt[p] : undefined, ...(y ? { error: plainError(error), why: y.reason, whyAt: y.place } : {}) }]; }));
  let folderSums = { v: null, l: new Map() }, ownSums = { v: null, l: new Map() };
  const nothingYet = () => ({ files: 0, open: 0, unknown: 0, spread: 0, up: 0, go: 0, not: 0, bad: 0, sent: 0, size: 0, at: null, kept: {} });
  /** Adds one file to what a folder, or many picked files, say together. */
  const addUp = (a, s) => { a.files++; a.size += s.size ?? 0; a.sent += s.sent ?? 0; const d = dotOf(s); if (d !== 'check') a[d]++;
    if (s.s === 'check') a.unknown++; else if (s.s === 'spread') a.spread++; else if (s.s !== 'safe') a.open++; else { a.at = a.at ? a.at.filter((p) => s.at.includes(p)) : s.at; for (const p of s.at) a.kept[p] = (a.kept[p] ?? 0) + 1; } };
  const summed = (a) => ({ ...a, at: a.at ?? [], dot: dotOfAll(a), t: dotTick, ...(a.sent > 0 && a.size > 0 ? { share: a.sent / a.size } : {}) });
  function sumsOf(v, tree) {
    const l = new Map(), at = (k) => l.get(k) ?? l.set(k, nothingYet()).get(k);
    for (const [f, s] of v.by) for (let k = tree.parentOf(f), n = 0; k && k !== ROOT && n < 200; k = tree.parentOf(k), n++) addUp(at(k), s);
    return { v, l };
  }
  function sumsNow() { const v = look(); if (folderSums.v !== v) folderSums = sumsOf(v, vault.tree); return folderSums.l; }
  /** The same of the private vault, which is never part of the numbers of the account. */
  function ownNow() { if (!nook.open) return (ownSums = { v: null, l: new Map() }); const v = nook.vault.survey(); if (ownSums.v !== v) ownSums = sumsOf(v, nook.vault.tree); return ownSums; }
  const folderStand = (id, v = vault) => summed((v === vault ? sumsNow() : ownNow().l).get(id) ?? nothingYet());
  // ---- The dots beside the files ----
  // The screens hear only which files and folders say something new, a few times a second at most, and draw only those dots again.
  const DOTS = 300, MOST_DOTS = 500; let dotTick = 0, dotTimer, dotAt = 0, dotCost = 0, dotSeen = null;
  const mark = (s) => `${dotOf(s)} ${s.s} ${Math.round((s.share ?? 0) * 1000)} ${s.at} ${s.next ? 1 : 0} ${s.why?.place ?? ''}`, markAll = (a) => `${dotOfAll(a)} ${a.files} ${a.up} ${a.go} ${a.not} ${a.bad} ${a.open} ${a.unknown} ${a.size ? Math.round((a.sent / a.size) * 1000) : 0}`;
  function tellDots() { if (!vault || !me || me.hold) return; dotTimer ??= setTimeout(sendDots, Math.max(0, dotAt + Math.max(DOTS, dotCost * 20) - performance.now())); dotTimer.unref?.(); }
  function sendDots() {
    dotTimer = undefined; if (!vault || !me || me.hold) return; const t = performance.now(), sums = sumsNow(), v = folderSums.v, own = ownNow(); dotAt = t; if (dotSeen?.v === v && dotSeen.own === own.v) return;
    const was = dotSeen, files = new Map(), folders = new Map(), news = [];
    for (const [id, s] of own.v ? [...v.by, ...own.v.by] : v.by) { const k = mark(s); files.set(id, k); if (was && was.files.get(id) !== k) news.push([id, s]); }
    for (const [id, a] of own.v ? [...sums, ...own.l] : sums) { const k = markAll(a); folders.set(id, k); if (was && was.folders.get(id) !== k) news.push([id, a]); }
    if (was) for (const id of was.folders.keys()) if (!folders.has(id)) news.push([id, nothingYet()]);
    dotSeen = { v, own: own.v, files, folders }; if (!was || news.length) { dotTick++; emit('dots', !was || news.length > MOST_DOTS ? { t: dotTick, all: true } : { t: dotTick, items: news.map(([id, x]) => [id, 'files' in x ? summed(x) : plainStand(x)]) }); } dotCost = performance.now() - t;
  }
  /** Any number of files and folders together, each file once. */
  function together(ids) {
    const own = of(ids[0]), v = own === vault ? look(true) : own.survey(), used = new Set(), a = nothingYet(), out = { files: 0, folders: 0, size: 0, versions: 0, kinds: {}, newest: 0, oldest: 0, in: [...new Set(ids.map((id) => own.item(id)?.parent).filter(Boolean))].map((id) => (id === ROOT ? { id: own === vault ? id : NOOK, name: '' } : { id, name: own.item(id)?.name ?? '' })) };
    const take = (it) => {
      if (!it || used.has(it.id) || own.tree.inTrash(it.id)) return; used.add(it.id); if (it.kind === 'folder') { out.folders++; return; }
      out.files++; out.size += it.size; out.versions += it.versions ?? 1; out.newest = Math.max(out.newest, it.mtime); out.oldest = out.oldest ? Math.min(out.oldest, it.mtime) : it.mtime;
      const i = it.name.lastIndexOf('.'), k = i > 0 ? it.name.slice(i + 1).toLowerCase() : ''; out.kinds[k] = (out.kinds[k] ?? 0) + 1; const s = v.by.get(it.id); if (s) addUp(a, s);
    };
    for (const id of ids) { take(own.item(id)); for (const k of own.tree.under(id)) take(own.item(k)); }
    return { ...out, stand: summed(a) };
  }
  /** For the screen with the copies of every file: at most `most` of each kind, and how many there are. */
  function copiesList(most = 50) {
    const v = look(true), sending = [], waiting = [], failed = [], show = (it) => ({ ...dress(vault.item(it.id)), path: path(it.parent) });
    for (const it of v.undone) { const s = v.by.get(it.id); (s.s === 'fail' ? failed : s.s === 'send' || s.next ? sending : waiting).push(it); }
    const some = (l) => ({ count: l.length, items: l.slice(0, most).map(show) });
    return { sending: some(sending), waiting: some(waiting), failed: some(failed), finished: finished.filter((x) => vault.item(x.id) && v.by.has(x.id)).map((x) => ({ ...show(vault.item(x.id)), at: x.at })) };
  }
  const path = (id) => { const out = [], v = of(id); for (let at = node(id); at && at !== ROOT; at = v.tree.parentOf(at)) out.unshift({ id: at, name: v.item(at)?.name ?? '' }); return out; };
  const all = () => vault.tree.all().filter((x) => !vault.tree.inTrash(x.id));
  const sizeOf = (id) => { const v = of(id), it = v.item(node(id)); return it.kind === 'file' ? { size: it.size, files: 1, folders: 0 } : v.tree.under(it.id).map((k) => v.item(k)).filter((k) => k && !v.tree.inTrash(k.id)).reduce((s, k) => (k.kind === 'file' ? { ...s, size: s.size + k.size, files: s.files + 1 } : { ...s, folders: s.folders + 1 }), { size: 0, files: 0, folders: 0 }); };

  // ---- Links ----
  /** Each shared page gets a colour and a made-up shop of its own. */
  const lookOf = () => ({ hue: [70, 145, 25, 300, 230, 185][Math.floor(Math.random() * 6)], shop: Math.floor(Math.random() * 1000) });
  const CLASSIC = 20_000_000, FAR = config.far ?? 64 << 20, mostOf = (p) => p.mostShared ?? 60 << 20;
  function picked(ids) {
    nook.refuse(ids);
    const found = [...tree(ids)], list = found.filter((e) => e.kind === 'file'), full = new Set(list.flatMap((e) => e.path.map((_, i) => e.path.slice(0, i).join('/')))), folders = found.filter((e) => e.kind === 'folder' && !full.has(e.path.join('/'))).map((e) => e.path); if (!list.length) throw new Error('There is nothing to share in there.');
    const first = vault.item(ids[0]), name = ids.length === 1 ? first.name : `${list.length} files`; return { list, folders, name, total: list.reduce((n, e) => n + e.size, 0) };
  }
  /** A large file whose locked objects already lie where anyone may fetch them needs no second copy: the page passes them on from there. Asks
   *  each place without the sign-in first, so a private one never counts. */
  async function lying(list, signal) {
    const large = list.filter((e) => e.size > FAR), open = [], far = {}; if (!large.length) return { list, far };
    for (const p of places) if (p.publicAt && !p.away && !trouble.has(p.id)) try { const n = vault.tree.packs().find((x) => p.publicAt(x)); if (!n) continue; const at = p.publicAt(n), q = at.url ? null : p.kind === 'quay' ? quayPlace({ user: p.user, repo: p.repo, fetch: carried, ...(config.quay ?? {}) }) : dockerPlace({ user: p.user, repo: p.repo, fetch: carried, ...(config.docker ?? {}) }); if (q) { await q.list({ signal }); await q.get(inner ? inner.out(n) : n, 0, 1, { signal }); } else { const r = await carried(at.url, { headers: { range: 'bytes=0-0' }, signal }); await r.body?.cancel?.(); if (!r.ok) continue; } open.push(p); } catch { signal.throwIfAborted(); }
    if (!open.length) return { list, far }; open.sort((a, b) => (a.kind === 'github' ? 0 : 1) - (b.kind === 'github' ? 0 : 1));
    const lies = vault.lies(large.map((e) => e.id), (n) => open.some((p) => p.publicAt(n))), of = new Map(large.map((e, i) => [e, lies[i]]));
    for (const l of lies) for (const c of l) if (typeof c !== 'number') far[c.name] ??= { size: c.size, from: open.map((p) => p.publicAt(c.name)).filter(Boolean) };
    return { list: list.map((e) => (of.get(e)?.some((c) => typeof c !== 'number') ? { ...e, lies: of.get(e) } : e)), far };
  }
  async function keepShare(o, ids, { name, total, list }) { const s = { ...o, item: ids[0], name, size: total, count: list.length, made: now() }; await change((d) => ({ ...d, shares: [...(d.shares ?? []), { ...s, key: s.link }] })); return s; }

  /** Puts a list of entries into a folder. An entry is { path: [names], source, mtime }, or a folder. */
  // What is being taken in is written down, locked, so that a lock or an app that was closed in the middle does not end it. `live` is what
  // only this run of the app can read, such as files a page was given.
  const bag = new Map(); let leaving = false, ending = Promise.resolve(), cut = [], bagged = Promise.resolve();
  /** What is going in, noted so that it can go on later. Another program may hold the note for a moment, so it is tried again. */
  const noteBag = () => (bagged = bagged.then(async () => { for (let i = 0; i < 4; i++) try { return await writeBag(); } catch { await new Promise((ok) => setTimeout(ok, 50 * 4 ** i)); } }));
  const writeBag = async () => { const l = [...bag.values()].map(({ live, ...x }) => x); if (l.length) await kv.set('bringing', await platform.secret.put(JSON.stringify(l))); else await kv.delete('bringing'); };
  // For the private vault nothing is written there: see `taking` in nook.js.
  async function bringIn({ parent = ROOT, from, clash }, skip = 0) {
    const look = Promise.resolve().then(() => platform.look(from)); look.catch(() => {});
    // Looking through a large folder takes a while. The work is on the screen meanwhile.
    const l = await Promise.race([look, new Promise((ok) => { setTimeout(ok, 150); })]); if (l && !l.files && !l.folders) return { count: 0 };
    const own = nook.owns(parent), b = { id: newId(), parent, clash, paths: from.paths, title: l?.title ?? '', files: l?.files ?? 0, done: 0, live: from }; if (!own) bag.set(b.id, b); void noteBag();
    const w = takeIn(parent, l?.entries, { look: l ? undefined : look, title: l?.title, total: l?.bytes, items: l?.files, clash, skip, tell: (o) => { Object.assign(b, o); void noteBag(); } });
    w.ended.catch(() => {}).then(() => { if (!leaving) { bag.delete(b.id); void noteBag(); void look.then((x) => x.end?.()).catch(() => {}); } });
    return { work: w.id, count: l?.files };
  }
  /** Goes on with what a lock or a closed app cut short. What nobody can read any more is told, with how far it came. */
  async function goOn() {
    leaving = false; let l = [...bag.values()]; bag.clear();
    if (!l.length) try { const t = await kv.get('bringing'); if (t) l = JSON.parse(await platform.secret.get(t)); } catch { l = []; }
    for (const b of l) if (b.live || b.paths) void bringIn({ parent: vault.item(b.parent) ? b.parent : ROOT, from: b.live ?? { paths: b.paths }, clash: b.clash }, b.clash === 'both' ? b.done : 0).catch(() => {}); else if (b.files > b.done) cut.push({ title: b.title, files: b.files, done: b.done });
    void noteBag(); if (cut.length) tellState();
  }
  let lately = 0; const show2 = () => { const t = now(); if (t - lately > 700) { lately = t; changed(); } };
  function takeIn(parent, entries, { title, total, items, clash = 'version', look, skip = 0, tell = () => {} } = {}) {
    // Work for the private vault has no names in it, because lists of work are seen by everybody.
    const own = nook.owns(parent), vault = of(parent), named = (t) => (own ? nook.title : t); parent = node(parent); title = named(title);
    const started = work.start('in', title ?? 'Files', async (w) => {
      if (look) { await w.step({ detail: 'look' }); const l = await look; w.signal.throwIfAborted(); ({ entries, title, bytes: total, files: items } = l); title = named(title); await w.step({ detail: undefined, title, total, items: { done: 0, total: items } }); tell({ title, files: items }); }
      let done = 0, n = 0, same = 0, wrote = now(); const folders = new Map([['', parent]]), made = [], bad = [], fresh2 = new Set(); w.title = title;
      const facts = () => ({ more: { ...(own ? nook.more : { parent }), ...(same ? { same } : {}), ...(bad.length ? { bad: bad.length, ...(own ? {} : { names: bad.slice(0, 20) }) } : {}) } });
      const dir = async (names) => { const k = names.join('/'); if (!folders.has(k)) folders.set(k, await vault.folders(parent, names)); return folders.get(k); };
      try {
        for await (const e of entries) try {
          await w.step({ item: own ? undefined : e.path.at(-1), items: { done: n, total: items } });
          if (e.kind === 'folder') { await dir(e.path); continue; }
          if (n < skip) { n++; done += e.source?.size ?? 0; continue; }
          if (e.trouble) throw Object.assign(new Error(e.trouble), { unread: true });
          const at = await dir(e.path.slice(0, -1)), name = e.path.at(-1), it = vault.tree.named(at, name), had = it?.kind === 'file' && !it.trash ? it : undefined;
          if (had && clash === 'skip') { done += e.source.size; n++; continue; }
          const base = done, tick = { v: Promise.resolve() }, o = { mtime: e.mtime, more: true, signal: w.signal, onPart: (d) => { tick.v = w.step({ done: base + d, total }); tick.v.catch(() => {}); } };
          const source = { size: e.source.size, read: async (a, b) => { await tick.v; try { return await e.source.read(a, b); } catch (x) { w.signal.throwIfAborted(); throw Object.assign(new Error(x?.message || 'This file could not be read.', { cause: x }), { unread: true }); } } };
          // Picked a second time, such as after the app was closed in the middle: it is here already.
          let twin = false; if (had && clash !== 'both') { const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, end = dot > 0 ? name.slice(dot) : ''; for (let i = 1, x = had; x && !twin; x = vault.tree.named(at, `${stem} (${++i})${end}`)) twin = x.kind === 'file' && !x.trash && x.size === e.source.size && await vault.same(x.id, source); }
          if (twin) { same++; done = base + e.source.size; n++; await w.step({ done, total, items: { done: n, total: items }, ...facts() }); continue; }
          // Two different files with one name in one pick, such as photos of two cameras, are two files and not two versions of one.
          made.push(had && clash === 'version' && !fresh2.has(had.id) ? (await vault.write(had.id, source, o), had.id) : await vault.add(at, name, source, o)); fresh2.add(made.at(-1));
          done = base + e.source.size; n++;
          if (n % 25 === 0 || now() - wrote > 10_000) { await vault.done(); wrote = now(); tell({ done: n }); } else show2();
          await w.step({ done, total, items: { done: n, total: items } });
          // One file that cannot be read is named at the end, and the others go in all the same.
        } catch (x) { if (!x?.unread) throw x; bad.push({ name: e.path.join('/'), why: x.message }); n++; await w.step({ items: { done: n, total: items }, ...facts() });
          // The file is open already when its turn comes, so it is closed however that turn ends.
        } finally { await e.source?.close?.(); }
      } finally { await vault.done(); }
      if (bad.length && !made.length && !same) throw new PlaceError(own ? 'None of these files could be read.' : bad.length === 1 ? `${bad[0].name} could not be read.` : 'None of these files could be read.');
      return { items: made, same, bad };
    }, { total: total ?? 0, items: { done: 0, total: items }, more: own ? nook.more : { parent } }); if (own) nook.taking(started, () => items); return started;
  }
  /** Files and folders below these ids, as { path, id, size, mtime, read }. */
  function* tree(ids) {
    const used = new Set(), vault = of(ids[0]); ids = ids.flatMap((id) => (id === NOOK ? vault.list(ROOT).map((x) => x.id) : [id]));
    const go = function* (id, at, as) { const it = vault.item(id); if (!it) return; const p = [...at, as ?? it.name]; if (it.kind === 'folder') { yield { kind: 'folder', path: p, id, mtime: it.mtime }; for (const k of vault.list(id)) yield* go(k.id, p); } else yield { kind: 'file', path: p, id, size: it.size, mtime: it.mtime, read: (a, b) => vault.read(id, a, b - a), stream: () => vault.stream(id) }; };
    // Two picked from different folders can have the same name.
    for (const id of ids) { const it = vault.item(id); if (!it) continue; const dot = it.kind === 'file' ? it.name.lastIndexOf('.') : -1, a = dot > 0 ? it.name.slice(0, dot) : it.name, b = dot > 0 ? it.name.slice(dot) : ''; let n = it.name; for (let i = 2; used.has(n.toLowerCase()); i++) n = `${a} (${i})${b}`; used.add(n.toLowerCase()); yield* go(id, [], n); }
  }

  async function addPlace(p, who = me) { await opened(who); const x = { ...p, id: p.id ?? idOf(p), added: now() }; return change((d) => ({ ...d, places: [...(d.places ?? []).filter((y) => y.id !== x.id), x], off: (d.off ?? []).filter((y) => y !== x.id) })).then(() => { usePlaces(); tellState(); soon(100); return { id: x.id }; }); }
  function dockerSignIn(user, token, repo) { const p = { user: String(user ?? '').trim().toLowerCase(), repo: String(repo ?? '').trim().toLowerCase() || DOCKER_REPO, token: String(token ?? '').trim() }; if (!/^[a-z0-9]{3,39}$/.test(p.user)) throw new PlaceError('That is not a Docker Hub user name.'); if (p.repo.length > 200 || !/^[a-z0-9]+(?:[._-]+[a-z0-9]+)*$/.test(p.repo)) throw new PlaceError('That is not the name of a repository. Use letters, digits, dots and dashes.'); if (isMore(p.repo)) throw new PlaceError('A name that ends like this is kept for a repository that follows another one. Choose another name.'); return p; }
  const repoName = (r, usual) => { const n = String(r ?? '').trim().toLowerCase() || usual; if (n.length > 200 || !/^[a-z0-9]+(?:[._-]+[a-z0-9]+)*$/.test(n)) throw new PlaceError('That is not the name of a repository. Use letters, digits, dots and dashes.'); return n; };
  /** A robot account of Quay.io, named user+robot, so the person's own password stays out of it. */
  function quaySignIn(user, token, repo) { const u = String(user ?? '').trim().toLowerCase(); if (!/^[a-z0-9_.-]{2,255}\+[a-z0-9_-]{2,255}$/.test(u)) throw new PlaceError('That is not the name of a robot account. It looks like name+robot.'); return { user: u, token: String(token ?? '').trim(), repo: repoName(repo, DOCKER_REPO) }; }
  function hfSignIn(user, key, token, repo) { const u = String(user ?? '').trim(); if (!/^[\w.-]{2,96}$/.test(u)) throw new PlaceError('That is not a user name of Hugging Face.'); return { user: u, key: String(key ?? '').trim(), token: String(token ?? '').trim(), repo: repoName(repo, HF_BUCKET) }; }
  const cleanSettings = (s) => { if (!s || typeof s !== 'object' || JSON.stringify(s).length > 200_000) throw new Error('Those settings are too large to keep.'); return s; };

  // ---- What stays on this device alone, locked with a key of the vault: chats with a model here, the list of downloads, and when each place was right ----
  function drawer(kind, under = () => me.vk, whose = () => me?.vault) {
    const key = (opening) => { if (!opening) need(); if (!me.vk) throw new AccountError('signed-out', 'Sign in first.'); return hash(32, under(), utf8(`ms1 ${kind}s`)); }, at = (id, v = whose()) => `${kind} ${v} ${id}`; let line = Promise.resolve();
    // A change of a list is read, made and written: one at a time here, and one at a time between the windows that share
    // the store where the browser has locks for that (a page over plain http has none).
    const turn = (f) => (globalThis.navigator?.locks ? navigator.locks.request(`material-storage ${kind} ${whose()}`, f) : f());
    return {
      at,
      async put(id, value, opening) { const nonce = random(24), k = key(opening); await kv.set(at(id), b64(concat(nonce, lock(k, nonce, utf8(`ms1 ${kind} ${id}`), utf8(JSON.stringify(value)))))); },
      /** `opening`: while the files are being opened they still count as locked. */
      async get(id, opening) { const k = key(opening), t = await kv.get(at(id)); if (!t) return undefined; const b = unb64(t), v = unlock(k, b.subarray(0, 24), utf8(`ms1 ${kind} ${id}`), b.subarray(24)); return v ? JSON.parse(new TextDecoder().decode(v)) : undefined; },
      forget: (id) => { key(); return kv.delete(at(id)); }, inLine: (f) => { const r = line.then(() => turn(f)); line = r.catch(() => {}); return r; },
    };
  }
  // The names of the places say whose accounts and folders they are, so this is locked like the rest.
  const seenSafe = drawer('safe-at');
  /** Which parts were found damaged at which place. It outlives a start, or the place would count as good again. */
  const owed = new Map(), owedOf = (v) => owed.get(v) ?? owed.set(v, new Map()).get(v);
  /** Only when the files themselves are gone from here. As long as they stay, a place with a damaged part must not count as good. */
  const forgetDamaged = (v) => { owed.delete(v); return kv.delete(seenSafe.at('damaged', v)); };
  const damagedBook = (who) => { const read = async () => (me === who && who.vk ? (await seenSafe.get('damaged', true)) ?? {} : Promise.reject(new AccountError('signed-out', 'Sign in first.'))); return { owed: owedOf(who.vault), read, change: (id, name, on) => seenSafe.inLine(async () => { const l = await read(), names = new Set(l[id] ?? []); if (on) names.add(name); else names.delete(name); if (names.size) l[id] = [...names]; else delete l[id]; if (me === who) await seenSafe.put('damaged', l, true); }) }; };
  // ---- Telegram ----
  const extraOnly = () => { if (!places.some((p) => !p.extra && !p.away)) throw new PlaceError('Connect another place first. This one only takes an extra copy.', { code: 'extra' }); };
  const tgKept = drawer('telegram'), telegram = inner?.telegram ?? telegramOps({ need: () => { need(); extraOnly(); }, config, keep: tgKept, places: () => me?.data?.places ?? [], wasm: platform.telegramWasm, load: platform.telegram, device: 'Material Storage', system: { windows: 'Windows', linux: 'Linux', iPhone: 'iPhone', Android: 'Android' }[platform.kind] ?? 'browser', socket: () => vpn.socket(), way: () => vpn.way, tell: () => tellState(),
    addPlace: async ({ instead, ...p }) => { if (instead) await change((d) => ({ ...d, places: (d.places ?? []).filter((x) => x.id !== instead) })); return addPlace(p, me); } });
  const chat = drawer('chat'), chatList = async () => (await chat.get('list')) ?? [];

  // ---- Safe copies of documents being written: what is not saved yet, locked on this device until it is ----
  const draft = drawer('draft'), draftList = async () => (await draft.get('list')) ?? [];
  // What is being written in the private vault is kept under its key, in a drawer that is only there while it is open.
  const ownDraft = drawer('draft', () => nook.key, () => nook.id), ownList = async () => (nook.open ? (await ownDraft.get('list')) ?? [] : []), isOwn = async (k) => (await ownList()).some((x) => x.key === k);
  const mainDraft = draft, mainList = draftList, draftOps = {
    'draft.keep': ({ key, id, parent, name, base, bytes, drive }) => { const own = nook.owns(id ?? parent), draft = own ? ownDraft : mainDraft, draftList = own ? ownList : mainList; return draft.inLine(async () => {
      if (me) me.safe = undefined;
      const k = String(key), entry = { key: k, id, parent, name: String(name).slice(0, 240), base, at: now(), ...(drive ? { drive } : {}) };
      // The copy first, then the list: a copy that is listed is always there.
      await draft.put(k, { ...entry, data: b64(new Uint8Array(bytes)) });
      await draft.put('list', [entry, ...(await draftList()).filter((x) => x.key !== k)]); return { at: entry.at };
    }); },
    'draft.list': async () => { need(); return [...await ownList(), ...await draftList()]; },
    'draft.open': async ({ key }) => { const d = await (await isOwn(String(key)) ? ownDraft : draft).get(String(key)); if (!d) return null; const { data, ...entry } = d; return { ...entry, bytes: unb64(data) }; },
    'draft.drop': async ({ key }) => { const own = await isOwn(String(key)), draft = own ? ownDraft : mainDraft, draftList = own ? ownList : mainList; return draft.inLine(async () => { const k = String(key); if (k === 'list') return {}; await draft.put('list', (await draftList()).filter((x) => x.key !== k)); await draft.forget(k); return {}; }); },
  };

  // ---- Downloads from websites, straight into the locked files ----
  let webTurn = 0; const web = drawer('web'), webNow = new Map(), webList = async () => (await web.get('list')) ?? [];
  const webPut = (r) => web.inLine(async () => { const l = await webList(), i = l.findIndex((x) => x.id === r.id); if (i < 0) l.unshift(r); else l[i] = { ...l[i], ...r }; await web.put('list', l.slice(0, 500)); emit('web', shown(i < 0 ? r : l[i])); });
  /** What a page may see: where it came from, never the whole address, which can hold a pass. */
  const shown = ({ url, ...r }) => ({ ...r, host: new URL(url).host, open: url.startsWith('http:') && !near(url), work: webNow.get(r.id), state: ['going', 'waiting'].includes(r.state) && !webNow.has(r.id) ? 'cut' : r.state });
  function webStart(r) {
    const w = work.start('web', r.name, async (h) => {
      await webPut({ id: r.id, state: 'going' }); let d;
      try {
        d = await openDownload({ url: r.url, fetch: carried, signal: h.signal, before: (signal, to) => vpn.ready(to, 'down', signal) });
        const name = r.own ? r.name : d.name; await h.step({ title: name, total: d.size ?? 0 }); if (name !== r.name || d.size !== null) await webPut({ id: r.id, name, size: d.size });
        const parent = r.parent !== ROOT && vault.item(r.parent)?.kind === 'folder' && !vault.item(r.parent).trash ? r.parent : r.parent === ROOT ? ROOT : await vault.folders(ROOT, ['Downloads']);
        const tick = { v: Promise.resolve() }, source = { get size() { return d.size; }, read: async (a, b) => { await tick.v; return d.read(a, b); } };
        const free = (n) => { const have = new Set(vault.list(parent).map((x) => x.name.toLowerCase())), dot = n.lastIndexOf('.'), a = dot > 0 ? n.slice(0, dot) : n, b = dot > 0 ? n.slice(dot) : ''; let x = n; for (let i = 2; have.has(x.toLowerCase()); i++) x = `${a} (${i})${b}`; return x; };
        const item = await vault.add(parent, free(name), source, { mtime: now(), signal: h.signal, onPart: (done) => { tick.v = h.step({ done }); tick.v.catch(() => {}); } });
        await webPut({ id: r.id, state: 'done', item, size: vault.item(item)?.size, parent, name: vault.item(item)?.name, at: now(), error: undefined, code: undefined }); return { item };
      } finally { d?.close(); }
    }, { more: { web: r.id, parent: r.parent, host: new URL(r.url).host } });
    // What is cut off by the app closing or being locked can be started again from the list.
    webNow.set(r.id, w.id); emit('web', shown({ ...r, state: 'waiting' })); const turn = webTurn;
    w.ended.then(() => webNow.delete(r.id), (e) => { webNow.delete(r.id); if (turn !== webTurn || !me?.vk) return; return webPut({ id: r.id, state: endOf(e), at: now(), ...(endOf(e) === 'failed' ? { error: e.message, code: e.code } : { error: undefined, code: undefined }) }); }).catch(() => {}); return w.id;
  }
  const ssh = sshOps({ platform, now, need: () => need(), change: (f) => change(f), emit, vault: () => kin.shown?.() ?? vaultNow() });
  const proxmox = proxmoxOps({ platform, now, need: () => need(), change: (f) => change(f), emit, vault: () => kin.shown?.() ?? vaultNow() });
  const lasting = lastingOps({ platform, config, now, fetch: (u, o) => carried(u, o), need: () => { need(); return inner ? inner.account() : me; }, shares: kin.shares, change: (f) => (inner ? inner.changeAccount(f) : change(f)), tell: () => tellState() });
  const shareOf = (id) => (me?.data?.shares ?? []).find((x) => x.id === id), setLive = (id, f) => change((d) => ({ ...d, shares: (d.shares ?? []).map((x) => (x.id === id ? f(x) : x)) }));
  /** What is seen at a running share is kept: a later end, and a new address of the tunnel. A lasting link is told of both. */
  async function noteLook(s, v) {
    if (!v.on) return; const was = s.direct ?? s.link, at = v.url && !was.startsWith(`${v.url}/`) ? `${v.url}/${was.slice(was.indexOf('#'))}` : was, until = v.until > s.live.until + 60_000 ? v.until : s.live.until; if (at === was && until === s.live.until && !s.live.stale) return;
    const next = { ...s, ...(s.live.lasting ? { direct: at } : { link: at }), live: { ...s.live, until, ...(at === was ? {} : { moved: now() }), stale: undefined } };
    if (s.live.lasting) await lasting.moved(next).catch(() => { next.live.stale = true; }); await setLive(s.id, () => next);
  }
  /** Looks after the lasting links while the app is open, and closes them when their share is over. */
  let following = null; const follow = () => (following ??= (async () => {
    if (!me || me.hold || !vault || !platform.live) return;
    for (const s of (me.data.shares ?? []).filter((x) => x.live?.lasting && !x.live.closed && (x.live.run === 'ssh' || x.live.device === device.id))) {
      const v = s.live.until <= now() ? { on: false } : await platform.live.look(s).catch(() => ({ on: null })); if (v.on) await noteLook(s, v).catch(() => {}); else if (v.on === false && await lasting.close(s).then(() => true, () => false)) await setLive(s.id, (x) => ({ ...x, live: { ...x.live, closed: true, watch: undefined, until: Math.min(x.live.until, now()) } })).catch(() => {});
    }
  })().catch(() => {}).finally(() => { following = null; })), followTimer = platform.live ? setInterval(follow, 30_000) : undefined; followTimer?.unref?.();
  const endOf = (e) => (e?.code === 'stopped' ? 'stopped' : 'failed');
  const webFind = async (id) => { const r = (await webList()).find((x) => x.id === id); if (!r) throw new Error('That is not in the list any more.'); return r; };

  async function reopen(o) { me.vk = o.vk; me.data = o.data; me.google ??= me.seat ? openFor(o.vk, me.seat)?.google : me.drive ? openFor(o.vk, me.drive) : undefined; me.drive = me.seat = me.why = undefined; me.linked = false; await openIt(); me.hold = false; tellState(); await remember(); wakeUp(); soon(200); }
  const ops = {
    ...googleOps({ platform, config, fetch: fetcher, emit, now, cost, hostOf, need, begin, reopen, me: () => me, inLine: (f) => { const r = writing.then(f); writing = r.catch(() => {}); return r; }, took: async (o) => { me.record = o.record; me.data = readData(o.record, me.vk); if (o.google !== undefined) me.google = o.google ?? undefined; await remember(); tellState(); } }),
    ...faceOps,
    ...kept.ops,
    ...lasting.ops, ...proxmox.ops, ...ssh.ops, ...nook.ops,
    ...telegram.ops,
    state,
    formats: () => FORMATS,
    'host.about': async (h) => hostOf(h.kind === 'own' ? { ...h, base: hostAddress(h.base ?? '') } : h).about(),
    'host.address': ({ base }) => { need(); if (me.host.kind !== 'own') throw new AccountError('refused', 'That is another host. Your account is not there.'); return moveHost(base); },
    'host.look': () => { need(); return me.host.kind === 'own' ? me.host.look(me.session).catch((e) => { if (e.status === 403) return null; throw e; }) : null; },
    'host.set': (o) => { need(); return me.host.set(me.session, o); }, 'host.invite': () => { need(); return me.host.invite(me.session); }, 'host.limit': ({ id, limit }) => { need(); return me.host.limit(me.session, id, limit); },

    // ---- Account ----
    async create({ email, password, host, invite }) { const h = hostOf(host), o = await createAccount(h, { email, password, invite, cost, data: { made: now(), copies: 2 } }); await begin({ ...o, email }, h); return { sheet: o.sheet }; },
    async signIn({ email, password, host }) {
      const h = hostOf(host);
      let o; try { o = await signIn(h, { email, password, cost }); } catch (e) { if (e.code === 'wrong-password') throw new AccountError('wrong', 'That email and password do not belong together.'); throw e; }
      await begin({ ...o, email }, h); return {};
    },
    async recover({ email, sheet, password, link, host }) { 
      const h = hostOf(host); if (await kept.rescue({ email, sheet, password }, h.kind, 'removed')) return {};
      let o; try { o = await recover(h, { email, sheet, password, link, cost }); } catch (e) { if (e.code === 'wrong' && (await kept.rescue({ email, sheet, password }, h.kind).catch(() => false))) return {}; throw e; }
      await begin({ ...o, email }, h); await typed(); return {};
    },
    /** The account host is gone: the copy at a storage place and the recovery key give the same files and keys an account again. */
    async fromPlace({ place: { kind, token, user, dir, repo } = {}, email, sheet, password, host = { kind: 'device' }, invite }) {
      const h = hostOf(host), none = () => new PlaceError('There is no storage of this app at that place.', { missing: true }); let p;
      if (kind === 'github') p = await prepareGithub({ token: String(token ?? '').trim(), ...githubRepo(repo), make: false, fetch: carried, ...(config.github ?? {}) }).catch((e) => { throw e.missing ? none() : e; });
      else if (kind === 'dockerhub') p = { kind, ...dockerSignIn(user, token, repo) };
      else if (kind === 'quay') p = { kind, ...quaySignIn(user, token, repo) };
      else if (kind === 'folder' && platform.can?.folder && dir) p = { kind, dir, device: device.id, name: dir };
      else throw new Error('Choose GitHub, Docker Hub or a folder.');
      p = { ...p, id: idOf(p), added: now() }; const copy = await makePlace(p).readRecord(); if (!copy) throw none();
      const { vk, data } = openWithRecovery(copy, sheet), was = data.places ?? [], waits = was.filter((x) => x.kind === 'host' && x.id !== p.id).map((x) => x.id);
      // The copy holds no sign-ins, so a host among the places rests until it is connected again. The key stays the same one.
      const next = { ...data, past: copy.rev, places: [...was.filter((x) => x.id !== p.id), p], off: [...new Set([...(data.off ?? []).filter((x) => x !== p.id), ...waits])] };
      const o = await moveAccount(h, { email, password, vk, vault: copy.vault, data: next, invite, cost, sheet });
      await begin({ ...o, vk, vault: copy.vault, data: next, email }, h); await typed(); return { place: p.id, was: was.some((x) => x.id === p.id) };
    },
    askMail: async ({ email, host }) => { const h = hostOf(host); if (h.needsMail) await h.askMail(email); return { mail: !!h.needsMail }; },
    async changePassword({ old, password }) { need(); const r = await changePassword(me.host, me.session, { email: me.email, old, password, cost }).catch((e) => { throw e instanceof WrongPassword ? new AccountError('wrong', 'That is not your password now.') : e; }); me.session = r.session; me.record = r.record; me.data = readData(r.record, me.vk); await remember(); tellState(); return {}; },
    /** The same files and keys at another host. */
    async rehost({ email, password, host, invite, anyway = false }) {
      need(); const h = hostOf(host);
      // What another device changed a moment ago moves along. A host that is gone for good cannot be asked, so then the person says it.
      if (!anyway) await fresh().catch((e) => { throw new AccountError('old-host', 'The account host of today could not be reached. Something that another device changed since may stay behind.', { cause: e }); });
      const old = me.host, was = me.session;
      // A slip here would become the password at the new host, so it has to be the one of today. An account with Google alone chooses its first one.
      if (me.record.slots.password) { try { openWithPassword(me.record, password); } catch (e) { throw e instanceof WrongPassword ? new AccountError('wrong', 'That is not your password now.') : e; } }
      const r = await moveAccount(h, { email: email ?? me.email, password, vk: me.vk, vault: me.vault, data: { ...me.data, past: (me.data.past ?? 0) + me.record.rev }, invite, cost }).catch((e) => { throw e.code === 'taken' ? new AccountError('taken', 'That email has an account at that host already, so nothing was moved. Use another email here.') : e; });
      Object.assign(me, { host: h, session: r.session, record: r.record, email: r.session.email ?? email ?? me.email }); me.data = readData(r.record, me.vk); copied.clear(); await remember(); if (old.kind === 'device') await old.remove(was); tellState(); soon(100); return { sheet: r.sheet };
    },
    /** On a phone that opens with a face the account stays, locked: the phone opens it again, and what waits to be sent goes on then. `forget` takes all of it away. */
    async signOut({ wipe = true, forget = false } = {}) {
      // Only who leaves for good leaves the account at Telegram too. What is put away keeps that sign-in, locked like the rest.
      if (me && !me.hold && wipe && (forget || !me.face || !platform.guard) && (me.data.places ?? []).some((p) => p.kind === 'telegram')) await Promise.race([telegram.forget().catch(() => {}), new Promise((ok) => setTimeout(ok, 5000))]); telegram.stop(); proxmox.stop(); ssh.stop();
      // A round that has just begun asks the places once more. They get a moment for it, or a Yes from just now would be lost to it.
      for (let i = 0; i < 30 && going && vault && me?.safe?.good.some((id) => !vault.answers(id)); i++) await new Promise((ok) => setTimeout(ok, 50));
      if (!me) return {}; webTurn++; work.stopAll(); stop.abort(new Stopped()); clearTimeout(timer); await going?.catch(() => {}); await vault?.settled(); if (!me) return {};
      await nook.drop();
      const left = me.hold ? me.left : await countLeft().catch(() => undefined); if (!me) return {};
      const who = me, { host, session, vault: v } = who, stays = !forget && !!who.face && !!platform.guard, gone = !stays && wipe && host.kind !== 'device' && !!platform.wipe; await platform.drive?.unmount().catch(() => {}); await platform.live?.close?.().catch(() => {});
      // First it is put away. If that fails, such as without room, nobody is signed out and nothing is lost.
      if (stays) try { await putAway(who); } catch (e) { soon(200); throw e; } else if (host.kind !== 'device') { if (wipe) await nook.forgetHere(v).catch(() => {}); await host.signOut(session).catch(() => {}); }
      const safe = stillSafe(who); code?.stop.abort(); code = null; me = null; wakeUp(); vault = null; places = []; live = false; trouble.clear(); copied.clear(); forgetCopies(); if (!stays) await kv.delete(seenSafe.at('places', v));
      bag.clear(); cut = []; await noteBag();
      vpn.stop(); await who.binding; await noteLeft(v, gone ? null : { at: safe, chats: left?.chats, downloads: left?.downloads }).catch(() => {}); await forgetMe(); if (!stays) { if (!kept.bound()) await Promise.resolve(platform.guard?.drop()).catch(() => {}); if (gone) { await platform.wipe(v); await forgetDamaged(v); } } tellState(); return {};
    },
    /** Locks the screen: the keys leave the memory until the password is typed, or the device says yes. */
    async lock() { need(); const closing = nook.drop(); leaving = true; telegram.stop(); proxmox.stop(); ssh.stop(); webTurn++; work.stopAll(); ending = work.settled(); stop.abort(new Stopped()); clearTimeout(timer); await going?.catch(() => {}); await vault?.settled(); await bagged; await platform.drive?.unmount().catch(() => {}); await platform.live?.close?.().catch(() => {}); const left = await countLeft().catch(() => undefined); need(); holdCopies(); await closing; me.hold = true; me.left = left; me.safe = undefined; vpn.stop(); await remember(); if (me.face === 'bound') me.google = undefined; me.vk = null; vault = null; places = []; live = false; tellState(); return {}; },
    async unlock({ password }) {
      if (!me?.hold) return {}; const { openWithPassword } = await import('./record.js');
      // The host said that the password is another one now, so the old one opens nothing here any more. When it only refused this
      // device, nobody knows why: it is asked first, and while it is away the password opens what is here.
      if (me.why === 'changed' || me.why === 'signin') try { const who = me, n = await signIn(me.host, { email: me.email, password, cost }).catch((e) => { throw e instanceof WrongPassword || e.code === 'wrong' ? new AccountError('wrong', 'That is not the password.') : e; }); if (me !== who || n.vault !== me.vault) throw new AccountError('wrong', 'That is not the password.'); me.session = n.session; me.record = n.record; await reopen(n); return {}; } catch (e) { if (e.code !== 'offline' || me?.why !== 'signin') throw e; }
      let o; try { o = openWithPassword(me.record, password); } catch (e) { if (e instanceof WrongPassword) throw new AccountError('wrong', 'That is not the password.'); throw e; }
      // A device without a safe place for the sign-in needs a new one after each start. Without the host the files still open.
      if (!me.session) try { const r = await signIn(me.host, { email: me.email, password, cost }); me.session = r.session; me.record = r.record; o = r; } catch (e) { if (me.host.kind === 'device') throw e; me.session = {}; }
      await reopen(o); return {};
    },
    settings: async (s) => { need(); await change((d) => ({ ...d, settings: cleanSettings(s) })); return {}; },
    renameDevice: async ({ name }) => { device = { ...device, name: String(name).slice(0, 80) }; await kv.set('device', device); if (me) await change((d) => ({ ...d, devices: (d.devices ?? []).map((x) => (x.id === device.id ? { ...x, name: device.name } : x)) })); tellState(); return {}; },
    dropDevice: async ({ id }) => { need(); await change((d) => ({ ...d, devices: (d.devices ?? []).filter((x) => x.id !== id) })); return {}; },

    // ---- Looking ----
    list: ({ id = ROOT } = {}) => { need(); const v = of(id), at = node(id); if (!v.item(at)) throw new Error('That folder is not there any more.'); return { folder: dress(v.item(at), v), path: path(id), items: v.list(at).map((x) => dress(x, v)), ...(v === vault ? {} : { in: NOOK }) }; },
    async nameVersion({ id, version, label }) {
      const owner = need(), source = of(id);
      if (source !== vault || !source.versions(id).some(v => v.id === version)) throw new AccountError('gone', 'This version is not available here.');
      if (typeof label !== 'string' || utf8(label).length > 120 || /[\u0000-\u001f\u007f]/.test(label)) throw new AccountError('refused', 'Use a shorter, single-line version name.');
      const key = id + ':' + version;
      await change(data => {
        if (me !== owner || source !== vault) throw new AccountError('signed-out', 'The account changed.');
        const labels = { ...data.versionLabels };
        if (label) labels[key] = label;
        else delete labels[key];
        if (Object.keys(labels).length > 100) throw new AccountError('full', 'Remove a version name before adding another.');
        return { ...data, versionLabels: labels };
      });
      return {};
    },
    /** With `fresh`, as it is now, also when another window saved it a moment ago. */
    item: async ({ id, fresh: now }) => { need(); if (now) await of(id).fresh().catch(() => {}); need(); const v = of(id), it = v.item(node(id)); if (!it) return null; return { ...dress(it, v), path: path(id), where: it.kind === 'file' ? { ...v.whereIs(id), each: eachPlace(id) } : undefined, inside: sizeOf(id), history: it.kind === 'file' ? v.versions(id).map((revision) => ({
      id: revision.id, size: revision.size, mtime: revision.mtime, at: revision.t[0],
      device: devices().find((d) => d.id === revision.t[2])?.name, now: revision.id === it.version,
      ...(v === vault ? { label: me.data.versionLabels?.[id + ':' + revision.id] ?? '' } : {}),
    })) : undefined }; },
    /** What many picked files and folders are together. */
    about: ({ ids }) => { need(); return together(ids); },
    /** Can the app go from this device without losing anything, and what is needed to get in again? */
    leave: ({ fresh = true, more = false } = {}) => { need(); return canLeave({ now, patience, part: !!inner, more, me: () => me, need, vault: () => vault, places: () => places, look, sync: syncNow, going: () => going, trouble, work, recordAt, others: inner ? async () => [] : others, stamp: stampNow, own: inner ? async () => ({}) : nook.left, drafts: async () => [...await draftList(), ...(nook.open ? await ownList() : await nook.drafts())], safe: (at) => { me.safe = at && { ...at, stamp: stampNow(), rev: me.record.rev }; }, copied: (p) => copied.get(p.id) === me.record.rev, chats: async () => (await chatList()).length, downloads: async () => (await countLeft()).downloads, face: () => !!me.face }, fresh); },
    /** The person says that the recovery key is at hand, or that it is not. Only the day is written down, never the key. */
    'key.have': async ({ yes }) => { need(); await change((d) => ({ ...d, key: yes ? newKeyNote(me, 'said', now()) : undefined })); soon(100); return {}; },
    /** Looks whether this text is the recovery key. It is looked at here and forgotten. */
    'key.check': async ({ sheet }) => { need(); try { openWithRecovery(me.record, String(sheet ?? '')); } catch (e) { throw e instanceof WrongPassword ? new AccountError('wrong', 'That is not the recovery key of this account.') : e; } await change((d) => ({ ...d, key: newKeyNote(me, 'typed', now()) })); soon(100); return {}; },
    /** Another recovery key, for who lost the old one. An account at a host makes one when it moves, because the host knows a proof of it as well. */
    'key.new': ({ password }) => {
      need(); if (me.host.kind !== 'device') throw new AccountError('refused', 'This account is at a host, so its recovery key stays the one you were given.');
      const r = writing.then(async () => {
        try { openWithPassword(me.record, password); } catch (e) { throw e instanceof WrongPassword ? new AccountError('wrong', 'That is not the password.') : e; }
        const sheet = newRecovery(), { key: _, ...data } = me.data, n = nextRecord(me.record, me.vk, { data, recoveryKey: recoveryKeys(sheet).key }); await me.host.save(me.session, n);
        me.record = n; me.data = readData(n, me.vk); await remember(); tellState(); soon(100); return { sheet };
      }); writing = r.catch(() => {}); return r;
    },
    recent: ({ limit = 200 } = {}) => { need(); return all().filter((x) => x.kind === 'file').sort((a, b) => b.mtime - a.mtime).slice(0, limit).map((x) => ({ ...dress(x), path: path(x.parent) })); },
    starred: () => { need(); return all().filter((x) => x.star).map((x) => ({ ...dress(x), path: path(x.parent) })); },
    bin: () => { need(); return vault.tree.all().filter((x) => x.trash && !vault.tree.inTrash(x.parent)).map((x) => ({ ...dress(x), path: path(x.parent) })); },
    /** Everything, small: the page searches and sorts this itself, so typing never waits. */
    everything: () => { need(); const v = look(); return { stamp: vault.tree.stamp, items: all().map((x) => ({ id: x.id, kind: x.kind, name: x.name, parent: x.parent, size: x.size, mtime: x.mtime, star: x.star, tags: x.tags, color: x.color, note: x.note, version: x.version, versions: x.versions, stand: x.kind === 'folder' ? folderStand(x.id) : plainStand(v.by.get(x.id)) })) }; },
    folders: () => { need(); return all().filter((x) => x.kind === 'folder').map((x) => ({ id: x.id, name: x.name, parent: x.parent, color: x.color })); },
    twins: () => { need(); const by = new Map(); for (const x of all()) if (x.kind === 'file' && x.size) { const k = `${x.size} ${vault.tree.version(x.id).c.join()}`; by.set(k, [...(by.get(k) ?? []), x]); } return [...by.values()].filter((l) => l.length > 1).map((l) => l.map((x) => ({ ...dress(x), path: path(x.parent) }))); },
    /** Names that are taken. With sizes, a file of the same size is not asked about: it is looked through when its turn comes. */
    clashes: ({ parent, names, sizes }) => { need(); const v = of(parent); return names.filter((n, i) => { const x = v.tree.named(node(parent), n); return x && !x.trash && !(x.kind === 'file' && sizes?.[i] !== undefined && sizes[i] === x.size); }); },
    async read({ id, from = 0, length = Infinity, version }) { need(); return of(id).read(id, from, length, version); },

    // ---- Changing ----
    folder: async ({ parent = ROOT, name }) => ({ id: await at(parent).folder(node(parent), name) }),
    // With `base`, the version the writer opened: see vault.writeIf. The answer then names the file and version written.
    write: async ({ id, parent = ROOT, name, text, bytes, base }) => { const { bytesSource } = await import('./vault.js'), b = bytes ?? new TextEncoder().encode(text ?? ''), s = bytesSource(new Uint8Array(b)); if (id && base !== undefined) return at(id).writeIf(id, base, name, s); if (id) { await at(id).write(id, s, {}); return { id }; } return { id: await at(parent).add(node(parent), name, s, {}) }; },
    rename: async ({ id, name }) => { await at(id).rename(id, name); return {}; },
    /** Into the private vault or out of it is more than a move: the file is locked again with the other key, and the old one goes when the new one is safe. */
    move: async ({ ids, parent, stop: links = false }) => {
      const to = at(parent), from = ids.length ? of(ids[0]) : to; if (ids.some((id) => of(id) !== from)) throw new Error('Move them in two steps, please.');
      if (from === to) { const was = ids.map((id) => [id, dress(to.item(id), to)?.parent]); await to.move(ids, node(parent)); return { was }; }
      if (to === vault) return nook.cross('out', ids, parent); return takeAway(ids, parent, links);
    },
    copy: async ({ ids, parent }) => { const out = [], to = at(parent); if (ids.some((id) => of(id) !== to)) return nook.cross(to === vault ? 'out' : 'in', ids, node(parent), true); for (const id of ids) out.push(await to.copy(id, node(parent))); return { ids: out }; },
    mark: async ({ ids, field, value }) => { for (const [v, l] of split(ids)) await v.mark(l, field, value); return {}; },
    trash: async ({ ids, on = true }) => { for (const [v, l] of split(ids)) await v.trash(l, on); return {}; },
    bringBack: async ({ id, version }) => { await at(id).bringBack(id, version); return {}; },
    forget: async ({ ids }) => { for (const [v, l] of split(ids)) await v.forget(l); return {}; },
    emptyBin: async () => { const ids = ops.bin().map((x) => x.id); if (ids.length) await vault.forget(ids); return { count: ids.length }; },

    // ---- In and out ----
    async bring(o) { need(); return bringIn(o); },
    'bring.seen': () => { cut = []; tellState(); return {}; },
    async send({ ids, to, format = 'plain', password, name, level }) {
      need(); const list = [...tree(ids)], total = list.reduce((n, e) => n + (e.size ?? 0), 0), one = list.length === 1 && list[0].kind === 'file', own = ids.some((id) => nook.owns(id)), title = name ?? of(ids[0]).item(ids[0])?.name ?? 'Files';
      const w = work.start('out', own ? nook.title : title, async (h) => { const out = await platform.target(to, { name: title, format, one }); try { const r = await exportAs(format, list, out, { password, level, total, step: (o) => h.step(own ? { ...o, title: nook.title, item: undefined } : o), signal: h.signal, load: platform.load }); return (await out.done(r)) ?? {}; } catch (e) { await out.abort?.(); throw e; } }, { total, more: { format } });
      if (own) nook.hold(w.ended); w.ended.then((r) => emit('sent', { work: w.id, ...r, ...(own ? { own } : {}) }), () => {}); return { work: w.id };
    },
    work: () => work.list(),
    'work.pause': ({ id }) => work.pause(id), 'work.resume': ({ id }) => work.resume(id), 'work.stop': ({ id }) => work.stop(id), 'work.clear': () => work.clear(),

    // ---- Storage places ----
    // A run already going may have started before the last change, so the one answered here begins after it.
    /** The app is on the screen again. What was cut off or had trouble meanwhile is tried at once, not in a while. */
    wake() { if (live && !going && (sync.state === 'trouble' || vault.alone())) soon(200); return {}; },
    sync: async () => { await going?.catch(() => {}); vault?.hurry(); return syncNow(); },
    /** Every file that is on its way, waits, failed or was finished lately. */
    'sync.files': ({ most } = {}) => { need(); return copiesList(most); },
    copies: async ({ n }) => { if (![1, 2, 3].includes(n)) throw new Error('One, two or three copies.'); await change((d) => ({ ...d, copies: n })); usePlaces(); soon(100); return {}; },
    'place.code': async ({ repo }) => {
      const who = need(), where = githubRepo(repo); if (!config.githubClient) throw new PlaceError('Signing in with a code is not ready in this version. Use a token instead.', { code: 'setup' });
      // The person goes to GitHub and comes back, and the screen may lock meanwhile. The asking goes on, also where a VPN has to connect again first.
      code?.stop.abort(); const stopIt = new AbortController(), { signal } = stopIt; let asked = false; const way = (url, o) => (asked ? patient(url, { ...o, signal: o?.signal ?? signal }) : carried(url, o));
      const c = await githubCode({ clientId: config.githubClient, fetch: way, ...(config.githubSite ?? {}) }); asked = true; if (me !== who) throw new AccountError('signed-out', 'Sign in first.'); code = { ...c, stop: stopIt }; tellState();
      const end = async () => {
        let place, wrong; try { place = await prepareGithub({ token: await c.done({ signal }), ...where, fetch: way, ...(config.github ?? {}) }); } catch (e) { wrong = e; }
        // Yes or no, the answer waits for open files: the place goes into the locked record, and a no has to be seen.
        await opened(who); signal.throwIfAborted(); if (wrong) throw wrong; return addPlace(place, who);
      };
      void end().then((r) => emit('place', { ok: true, id: r.id }), (e) => { if (!signal.aborted) emit('place', { ok: false, error: plainError(e) }); }).finally(() => { if (code?.stop === stopIt) code = null; tellState(); });
      return { code: c.code, page: c.page, minutes: c.minutes };
    },
    'place.stop': () => { code?.stop.abort(); code = null; tellState(); return {}; },
    'place.github': async ({ token, repo, signed }) => { const who = need(); if (signed && !(token = me.data.github?.token)) throw new PlaceError('Sign in at GitHub first.', { code: 'sign' }); return addPlace(await prepareGithub({ token: String(token).trim(), ...githubRepo(repo), fetch: carried, ...(config.github ?? {}) }), who); },
    'place.docker': async ({ user, token, repo }) => { const who = need(); const p = { kind: 'dockerhub', ...dockerSignIn(user, token, repo) }; await dockerPlace({ ...p, fetch: carried, ...(config.docker ?? {}) }).check(); return addPlace(p, who); },
    /** The same, signed in through Docker's own program: it shows a code and Docker's page, and makes the token itself. */
    'place.dockerCode': async ({ repo }) => {
      const who = need(), cli = platform.dockerCli; if (!cli) throw new PlaceError('Docker’s program runs on Windows and Linux. Connect it there once, and this device has it too.', { code: 'setup' });
      dockerSignIn('sam', '', repo); code?.stop.abort(); const stopIt = new AbortController(), { signal } = stopIt; code = { at: 'dockerhub', code: '', page: '', minutes: 15, stop: stopIt }; tellState();
      const mine = () => code?.stop === stopIt, put = (o) => { if (mine()) { code = { ...code, ...o }; tellState(); } };
      const end = async () => {
        let p, wrong; try { const got = await cli.sign({ signal, tell: ({ step, code: c, page }) => put({ step, ...(c ? { code: c, page } : {}) }) }); p = { kind: 'dockerhub', ...dockerSignIn(got.user, got.token, repo) }; await dockerPlace({ ...p, fetch: (u, o) => patient(u, { ...o, signal: o?.signal ?? signal }), ...(config.docker ?? {}) }).check(); } catch (e) { wrong = e; }
        await opened(who); signal.throwIfAborted(); if (wrong) throw wrong; return addPlace(p, who);
      };
      void end().then((r) => emit('place', { ok: true, id: r.id }), (e) => { if (!signal.aborted) emit('place', { ok: false, error: plainError(e) }); }).finally(() => { if (mine()) code = null; tellState(); });
      return {};
    },
    'place.quay': async ({ user, token, repo }) => { const who = need(); const p = { kind: 'quay', ...quaySignIn(user, token, repo) }; await quayPlace({ ...p, fetch: carried, ...(config.quay ?? {}) }).check(); return addPlace(p, who); },
    /** Never the only copy: Hugging Face is made for other things and may take files away. */
    'place.huggingface': async ({ user, key, token, repo }) => { const who = need(); extraOnly(); const p = { kind: 'huggingface', ...hfSignIn(user, key, token, repo) }; await hfPlace({ user: p.user, bucket: p.repo, keyId: p.key, secret: p.token, fetch: carried, ...(config.huggingface ?? {}) }).check(); return addPlace(p, who); },
    'place.folder': async ({ dir }) => { const who = need(); if (!platform.can?.folder) throw new Error('This device cannot do that.'); await platform.tryFolder(dir); return addPlace({ kind: 'folder', dir, device: device.id, name: dir }, who); },
    'place.host': async ({ base, email, password }) => { const who = need(); const h = ownHost({ base, fetch: safely(carried, platform.home) }), s = (await signIn(h, { email, password, cost })).session; return addPlace({ kind: 'host', base: h.base, token: s.token }, who); },
    'place.radicle': async (o) => { const who = need(); if (!platform.radicle) throw new Error('This device cannot write to Radicle. The Linux app can.'); if ((me.data.places ?? []).some((p) => p.kind === 'radicle' && p.device === device.id)) throw new PlaceError('Radicle is connected already.'); return addPlace({ ...(await platform.radicle.prepare({ ...o, vault: me.vault })), device: device.id }, who); },
    'place.off': async ({ id, off }) => { need(); await change((d) => ({ ...d, off: off ? [...new Set([...(d.off ?? []), id])] : (d.off ?? []).filter((x) => x !== id) })); usePlaces(); tellState(); soon(100); return {}; },
    /** A repository of this place was taken away at Docker Hub and will not come back. What lay only there is lost, and the rest goes on. */
    'place.without': async ({ id, n }) => { need(); const p = places.find((x) => x.id === id); if (!p?.without) throw new PlaceError('That is not there any more.'); await p.without(n); void syncNow(); return {}; },
    /** Lets go of a place. What it holds is first copied to the others, unless `now`. */
    'place.remove': async ({ id, clear = false, now: atOnce = false }) => {
      need(); const p = places.find((x) => x.id === id); if (!p) return {};
      if (!atOnce) { await change((d) => ({ ...d, off: [...new Set([...(d.off ?? []), id])] })); usePlaces(); const r = await syncNow(); if (r.errors?.some((e) => e.code !== 'hurt')) throw new PlaceError('The copies at the other places are not finished, so this one stays for now.'); if (!safeWithout()) throw new PlaceError('Some files are only there. Add another place first, or keep them on this device.', { only: true }); }
      // Parts that no list here names are of the private vault. They go to another place first, and only then leave this one.
      const moved = !inner && !atOnce && !p.away ? await carry(p) : [];
      if (clear && !p.away) { let left = await erase(p); if (me.data.nook) { await fresh().catch(() => {}); for (const n of moved) if (!kin.owns?.(p.id, n) && (await p.remove(n)) === false) left++; } if (!left) await p.finish?.(); }
      await change((d) => ({ ...d, places: (d.places ?? []).filter((x) => x.id !== id), off: (d.off ?? []).filter((x) => x !== id) })); trouble.delete(id); if (p.kind === 'telegram' && !kin.shared?.(id, me.vault)) await telegram.forget().catch(() => {}); usePlaces(); tellState(); return {};
    },
    check: ({ deep = true } = {}) => { need(); const w = work.start('check', 'Checking every part', async (h) => { let last = Promise.resolve(); const bad = await vault.verify({ deep, onPart: ({ done, total }) => { last = h.step({ done, total, unit: 'parts' }); return last; } }); await last; const n = (f) => bad.filter(f).length, r = { bad: n((b) => !b.unread), lost: n((b) => b.lost), unread: n((b) => b.unread) }; emit('checked', r); if (bad.length) soon(50); return r; }, { unit: 'parts' }); w.ended.catch(() => {}); return { work: w.id }; },
    makeRoom: async ({ keep = 0 } = {}) => { need(); return { freed: await vault.makeRoom(keep) }; },
    /** Keeps files on this device, so they open without a connection. */
    keepHere: ({ ids }) => { need(); const own = nook.owns(ids[0]), vault = of(ids[0]), list = [...tree(ids)].filter((e) => e.kind === 'file'), names = new Set(list.flatMap((e) => (vault.tree.version(e.id)?.c ?? []).map((c) => vault.tree.where(c)[0]?.[0]).filter(Boolean))); const w = work.start('keep', own ? nook.title : list.length === 1 ? list[0].path.at(-1) : 'Files for this device', async (h) => { let n = 0; for (const p of names) { await h.step({ done: n++, total: names.size, unit: 'parts' }); await vault.hold(p); } tellState(); changed(); }, { unit: 'parts', total: names.size }); if (own) nook.hold(w.ended); w.ended.catch(() => {}); return { work: w.id }; },

    // ---- Chats ----
    ...draftOps,
    chats: () => chatList(),
    'chat.open': async ({ id }) => (id === 'list' ? null : (await chat.get(String(id))) ?? null),
    'chat.keep': ({ id, title, model, turns }) => chat.inLine(async () => {
      const at = now(), l = await chatList(), was = l.find((x) => x.id === id), c = { id: was?.id ?? newId(), title: String(title || was?.title || 'Chat').slice(0, 120), model: String(model ?? was?.model ?? '').slice(0, 200), at };
      if (turns) { if (JSON.stringify(turns).length > 20_000_000) throw new Error('That chat is too long to keep.'); await chat.put(c.id, { ...c, turns }); } await chat.put('list', [c, ...l.filter((x) => x.id !== c.id)].slice(0, 2000)); return { id: c.id };
    }),
    'chat.remove': ({ ids }) => chat.inLine(async () => { for (const id of ids) if (id !== 'list') await chat.forget(id); await chat.put('list', (await chatList()).filter((x) => !ids.includes(x.id))); return {}; }),

    // ---- Downloads from websites ----
    'web.list': async () => { need(); return (await webList()).map(shown); },
    /** What a link would bring, from the link alone. No site is asked before `web.start`. */
    'web.look': ({ url, name }) => { const u = webAddress(url); return { host: u.host, open: u.protocol === 'http:' && !near(u.href), name: cleanName(name) || webName(u.href) }; },
    'web.start': async ({ url, name, own = false, parent, size, later = false }) => {
      need(); if (!platform.can?.web) throw new Error('This works in the desktop app. A web page may not read files of other sites.'); const u = webAddress(url); let to = parent;
      if (to === undefined) to = await vault.folders(ROOT, ['Downloads']); else if (to !== ROOT && vault.item(to)?.kind !== 'folder') throw new Error('That folder is not there any more.');
      const r = { id: newId(), url: u.href, name: cleanName(name) || webName(u.href), own: !!own, parent: to, size: Number.isSafeInteger(size) && size > 0 ? size : null, at: now(), state: later ? 'later' : 'waiting' }; await webPut(r); return { id: r.id, work: later ? undefined : webStart(r) };
    },
    'web.go': async ({ id }) => { const r = await webFind(id), w = webNow.get(id); if (w) { work.resume(w); return { work: w }; } await webPut({ id, state: 'waiting', error: undefined, code: undefined }); return { work: webStart(r) }; },
    'web.first': ({ id }) => { work.first(webNow.get(id)); return {}; },
    'web.forget': ({ ids }) => web.inLine(async () => { for (const id of ids) if (webNow.has(id)) work.stop(webNow.get(id)); await web.put('list', (await webList()).filter((x) => !ids.includes(x.id))); emit('web', { gone: ids }); return {}; }),

    // ---- Through a VPN ----
    /** What is in these files, before anything is kept. Keys and passwords are never sent to the page. */
    'vpn.read': ({ files }) => files.slice(0, 50).map((f) => { const { text: _, ...r } = readVpnFile(f.name, f.text ?? f.bytes); return r; }),
    'vpn.add': async ({ files }) => {
      need(); const have = me.data.vpns ?? [], made = files.map((f) => { const r = readVpnFile(f.name, f.text ?? f.bytes); if (!r.ok) throw new Error(r.why); return newVpn(r, { name: f.as, user: f.user, password: f.password, added: now() }); });
      if (have.length + made.length > 50) throw new Error('Fifty files are the most.'); await setVpns((l) => [...l, ...made]);
      if (vpn.can && !have.some((x) => x.id === vpn.set.use)) await vpn.change({ use: made[0].id }); tellState(); return { ids: made.map((x) => x.id) };
    },
    'vpn.use': async ({ id }) => { need(); if (id && !(me.data.vpns ?? []).some((x) => x.id === id)) throw new Error('That file is not there any more.'); await vpn.change({ use: id ?? null }); return {}; },
    'vpn.ways': async ({ up, down }) => { need(); await vpn.change({ ...(up === undefined ? {} : { up: !!up }), ...(down === undefined ? {} : { down: !!down }) }); return {}; },
    'vpn.again': () => { need(); vpn.start(); return {}; },
    'vpn.change': async ({ id, name, user, password }) => { need(); await setVpns((l) => l.map((x) => (x.id === id ? { ...x, ...(name ? { name: String(name).slice(0, 80) } : {}), ...(user !== undefined ? { user, password } : {}) } : x))); if (user !== undefined && vpn.set.use === id) vpn.start(); tellState(); return {}; },
    'vpn.remove': async ({ id }) => { need(); await setVpns((l) => l.filter((x) => x.id !== id)); if (vpn.set.use === id) await vpn.change({ use: null }); tellState(); return {}; },
    /** One small question to GitHub through it, and how long the answer took. */
    'vpn.try': async () => { need(); await vpn.open(AbortSignal.timeout(20_000)).catch((e) => { throw e.code ? e : new Error('The VPN is still connecting.'); }); const t = now(), r = await carried('https://api.github.com/zen', { headers: { accept: 'text/plain' }, signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Error('The VPN is connected, but GitHub did not answer through it.'); }); await r.body?.cancel?.(); return { ms: now() - t, ok: r.ok || r.status === 403 }; },

    // ---- Shared links ----
    /** One small file, several files or a folder, kept at a storage place. The answer is a link with the key in it. */
    share: ({ id, ids = [id] }) => {
      need(); const { list, folders, name, total } = picked(ids), can = places.filter((p) => !p.away && !trouble.has(p.id) && p.putShared);
      if (!can.length) throw new PlaceError('Connect GitHub or your own host first. A shared link needs one of them.', { code: 'place' });
      const at = can.filter((p) => total <= mostOf(p)); if (!at.length) throw new PlaceError(`A link at a storage place holds up to ${Math.max(...can.map(mostOf))  / 2 ** 20} MB. Share it straight from this computer instead.`, { code: 'large' });
      const w = work.start('share', name, async (h) => {
        let last; for (const p of at) {
          const put = [];
          try {
            // One small file keeps the older kind of link, which every version of the app opens.
            if (list.length === 1 && total <= CLASSIC) { const got = []; for await (const c of list[0].stream()) got.push(await c); const s = await makeShare({ name: list[0].path.at(-1), bytes: concat(...got) }, [p]); return await keepShare({ id: s.id, place: s.place, link: s.link }, ids, { name, total, list }); }
            let where, page; const s = await makeBundle({ title: name, files: list, folders, look: lookOf() }, async (n, b) => { put.push(n); const r = await p.putShared(n, b, { signal: h.signal }); where = r.where; page = r.page; }, { signal: h.signal, onPart: (done, all) => { void h.step({ done, total: all }).catch(() => {}); } });
            return await keepShare({ id: s.id, place: p.id, parts: s.parts, link: linkOf({ ...s, where }, page) }, ids, { name, total, list });
          } catch (e) { for (const n of put) await p.remove(n).catch(() => {}); h.signal.throwIfAborted(); last = e; }
        }
        throw last;
      }, { total }); return w.ended;
    },
    /** Straight from a computer: the locked parts and the page lie in a folder of their own, and a tunnel leads there. Nothing else can be reached through it. */
    shareLive: ({ ids, run, where, hours = 6, ahead, lasting: byName, watch }) => {
      need(); if (byName) lasting.check(byName, watch, run); const L = platform.live; if (!L) throw new Error('This works in the Windows and Linux app.'); const { list, folders, name, total } = picked(ids), until = now() + Math.min(Math.max(hours, 1), 168) * 3_600_000;
      return work.start('share', name, async (h) => {
        const step = (detail) => { void h.step({ detail }).catch(() => {}); }, facts = { run, where, until, size: total, signal: h.signal, step }; let on, s;
        try {
          // The app itself makes each part when it is asked for, so even many gigabytes start at once and take no room.
          if (run === 'app') { const still = vault, plan = planBundle({ title: name, files: list, folders, until, look: lookOf() }); s = plan; on = await L.start({ ...facts, id: s.id, part: (n) => { if (vault !== still) throw new Error('Locked.'); return plan.part(n); }, size: plan.size }); }
          else {
            const there = await lying(list, h.signal), copied = there.list.reduce((n, e) => n + (e.lies ? e.lies.reduce((k, c) => k + (typeof c === 'number' ? c : 0), 0) : e.size), 0), box = await L.open({ ...facts, ahead, onPack: (done, all, waits) => { void h.step({ done, total: all, detail: waits ? 'Packing everything there first. The storage place asks for a short rest.' : 'Packing everything there first, then the link opens' }).catch(() => {}); }, size: copied, ...(Object.keys(there.far).length ? { far: there.far } : {}) }); on = { stop: box.stop };
            s = await makeBundle({ title: name, files: there.list, folders, until, look: lookOf() }, (n, b) => box.put(n, b), { signal: h.signal, onPart: (done, all) => { void h.step({ done, total: all, detail: 'Sending the locked files' }).catch(() => {}); } });
            on = { ...on, ...(await box.start(s.id)) };
          }
          let kept = { id: s.id, parts: s.parts, link: linkOf({ ...s, where: { s: 1 } }, `${on.url}/`), live: { run, where, until: Math.max(until, on.until ?? 0), name: on.name, device: device.id, on: device.name } };
          if (byName) { step('Telling your page where it runs'); kept = await lasting.begin(kept, byName, watch); } return await keepShare(kept, ids, { name, total, list });
        } catch (e) { await on?.stop?.().catch(() => {}); throw e; }
      }, { total: run === 'app' ? 0 : total }).ended;
    },
    shareWays: async () => { need(); const can = places.filter((p) => !p.away && !trouble.has(p.id) && p.putShared); return { most: can.length ? Math.max(...can.map(mostOf)) : 0, live: platform.live ? await platform.live.ways() : null }; },
    liveHost: async (o) => { if (!platform.live) return {}; return platform.live.host(o); },
    shares: () => { need(); return (me.data.shares ?? []).map(({ key: _, ...x }) => ({ ...x, ...(x.live ? { state: x.live.run === 'app' && x.live.device === device.id ? (platform.live?.runs(x.id) ? 'on' : 'ended') : x.live.until <= now() ? 'ended' : x.live.run === 'app' ? 'elsewhere' : 'on' } : {}) })).reverse(); },
    /** Asks the computer it runs on whether it is still there. */
    shareLook: async ({ id }) => { need(); const s = (me.data.shares ?? []).find((x) => x.id === id); if (!s?.live || !platform.live) return {}; const v = await platform.live.look(s);
      // It stays open by itself while somebody is still collecting an order, and a tunnel may have got a new address.
      await noteLook(s, v); return v; },
    /** More time, for the link itself or as the answer to a visitor who asked. `hours: 0` says no. */
    shareMore: async ({ id, hours, ask }) => {
      need(); const s = (me.data.shares ?? []).find((x) => x.id === id), L = platform.live; if (!s?.live || !L) throw new Error('That share is over.'); if (s.live.run !== 'ssh' && s.live.device !== device.id) throw new Error(`This runs on ${s.live.on}. Change it there.`);
      const look = await L.look(s); if (look.on === false) throw new Error('That share is over.'); if (!look.on) throw new Error(`${s.live.where ?? s.live.on} could not be reached, so nothing was changed.`);
      if (!hours) { await L.answer(s, ask, null); return { until: look.until }; } const until = Math.max(look.until, now()) + Math.min(Math.max(hours, 0.25), 168) * 3_600_000; if (ask) await L.answer(s, ask, until); else await L.extend(s, until);
      await change((d) => ({ ...d, shares: (d.shares ?? []).map((x) => (x.id === id ? { ...x, live: { ...x.live, until, stale: true } } : x)) })); if (s.live.lasting) void follow(); return { until };
    },
    shareAhead: async ({ id, on }) => { need(); const s = (me.data.shares ?? []).find((x) => x.id === id); if (s?.live) await platform.live?.ahead(s, on); return {}; },
    shareAllow: async ({ id, mark }) => { need(); const s = (me.data.shares ?? []).find((x) => x.id === id); if (s?.live) await platform.live?.allow(s, mark); return {}; },
    unshare: async ({ id, forget }) => {
      need(); const s = (me.data.shares ?? []).find((x) => x.id === id); if (!s) return {}; let gone = false;
      if (s.live && !forget) {
        const over = s.live.until <= now(); if (s.live.run !== 'ssh' && s.live.device !== device.id && !over) throw new Error(`This runs on ${s.live.on}. Stop it there.`);
        if (platform.live && (s.live.run === 'ssh' || s.live.device === device.id)) { await platform.live.stop(s); gone = true; if (s.live.lasting && !s.live.closed) await lasting.close(s).catch(() => {}); }
      } else if (!s.live) { const p = places.find((x) => x.id === s.place); if (p && !p.away) { gone = true; for (const n of sharedParts(s)) gone = (await p.remove(n)) && gone; } }
      await change((d) => ({ ...d, shares: (d.shares ?? []).filter((x) => x.id !== id) })); return { gone };
    },
    openLink: async ({ link }) => { const b = await openBundle(link, { fetch: patient, config }); if (b.files.length === 1 && b.total <= CLASSIC * 3) { const got = []; for await (const c of b.files[0].stream()) got.push(c); const bytes = concat(...got); return { name: b.files[0].name, type: b.files[0].type, size: bytes.length, bytes }; } return { name: b.title, size: b.total, until: b.until, files: b.files.map((f) => ({ path: f.path.join('/'), size: f.size })) }; },
    keepLink: async ({ link, parent = ROOT }) => {
      need(); const b = await openBundle(link, { fetch: patient, config });
      if (b.files.length === 1) { const f = b.files[0], got = []; for await (const c of f.stream()) got.push(c); return { id: await vault.add(parent, f.name, bytesSource(concat(...got))) }; }
      // The pieces come in order, so a file is read from front to back while it is stored.
      const w = takeIn(parent, (async function* () { for (const f of b.files) { let it = f.stream()[Symbol.asyncIterator](), held = new Uint8Array(0); yield { kind: 'file', path: [b.title, ...f.path], mtime: f.mtime, source: { size: f.size, read: async (x, y) => { while (held.length < y - x) { const n = await it.next(); if (n.done) break; held = concat(held, n.value); } const out = held.slice(0, y - x); held = held.slice(y - x); return out; } } }; } })(), { title: b.title, total: b.total, items: b.files.length, clash: 'both' }); w.ended.catch(() => {}); return { work: w.id };
    },
  };
  const vaultNow = () => { need(); return vault; };
  /** Takes everything of this drive away from a place, and nothing that another one keeps there. Gives how many parts would not go. */
  async function erase(p, { signal, onPart = () => {} } = {}) {
    const keep = new Set(inner ? [] : kin.shareParts?.(p.id, me.vault) ?? []), mine = [...(await p.list({ signal })).keys()].filter((n) => vault.ours(n) && !keep.has(n));
    for (const s of me.data.shares ?? []) if (!s.live && s.place === p.id) mine.push(...sharedParts(s)); const all = [...new Set(mine)]; let left = 0, done = 0;
    for (const n of all) { signal?.throwIfAborted(); await onPart({ done: done++, total: all.length, place: p.id }); if ((await p.remove(n, { signal })) === false) left++; } return left;
  }
  const at = (id) => { need(); return of(id); }, split = (ids) => { const m = new Map(), l = [].concat(ids); for (const id of l) { const v = at(id); m.set(v, [...(m.get(v) ?? []), id]); } return m; };
  /** Whoever just came in with the recovery key has it. */
  const typed = () => change((d) => ({ ...d, key: newKeyNote(me, 'typed', now()) })).catch(() => {});
  /** Parts of the private vault at a place that is let go. They are copied as they are, which needs no key. */
  async function carry(p) {
    const others = vault.places.filter((x) => x.id !== p.id && !x.extra && !x.reads), out = [];
    for (const n of await vault.strangers(p, (n) => !!kin.owns?.(p.id, n))) {
      if (!others.some((x) => vault.holds(x.id, n)) && (others.length || !(await nook.holdsHere(n)))) {
        if (!others.length) throw new PlaceError('Some files are only there. Add another place first, or keep them on this device.', { only: true });
        const b = await p.get(n); let bad; for (const x of others) try { await x.put(n, b); vault.met(x.id, n, b.length); bad = null; break; } catch (e) { bad = e; } if (bad) throw bad;
      }
      out.push(n);
    }
    return out;
  }
  /** Before files go into the private vault, nothing else here may still show them or their names. */
  async function takeAway(ids, parent, links) {
    const inside = new Set(ids.flatMap((id) => [id, ...vault.tree.under(id)])), above = new Set(ids.flatMap((id) => { const l = []; for (let x = vault.tree.parentOf(id); x && x !== ROOT; x = vault.tree.parentOf(x)) l.push(x); return l; }));
    // A link to several files only remembers the first of them, so it counts as one that may show these.
    const shared = (me.data.shares ?? []).filter((s) => inside.has(s.item) || above.has(s.item) || (s.count > 1 && vault.item(s.item)?.kind === 'file'));
    if (shared.length && !links) throw new AccountError('shared', `Links you made may still show this: ${shared.length}.`, { left: shared.length });
    if ((await draftList()).some((x) => inside.has(x.id))) throw new AccountError('unsaved', 'One of these has changes that are not saved. Open it and save it first.');
    for (const s of shared) await ops.unshare({ id: s.id }); for (const x of await webList()) if (inside.has(x.item)) await ops['web.forget']({ ids: [x.id] });
    const r = nook.cross('in', ids, node(parent)); work.clear(); return r;
  }
  const safeWithout = () => vault.tree.packs().every((n) => vault.places.some((p) => !p.extra && vault.holds(p.id, n)) || vault.holds('here', n) || vault.ruined(n));

  // ---- Coming back after a restart ----
  async function wake() {
    if (inner) { me = { session: {}, email: '', vk: inner.vk, vault: inner.id, record: { rev: 0, slots: {} }, data: inner.data() }; await openIt(); soon(200); return; }
    await kept.load(); const m = await kv.get('me'); if (!m) return;
    // The app ended in the middle of signing out. That is finished now.
    if (kept.of(m.vault)) return forgetMe();
    try {
      const host = hostOf(m.host);
      const s = await Promise.resolve(platform.secret.get(m.secret)).then(JSON.parse).catch(() => null);
      // A phone that lost the sign-in box, as after a copy to a new one, lost the other key as well: it gets a new one after the password.
      // Only what the person locked begins locked. With a face this asks nothing either: without the vault key, as an older version left it, the screen waits for a press.
      if (m.locked || !s?.vk) { me = { host, hostId: m.hostId, email: m.email, vault: m.vault, record: m.record, hold: true, session: s?.session ?? null, google: s?.google, seat: s?.seat, drive: s?.drive, linked: !!s?.linked, face: m.face, guard: m.guard, unkept: !m.secret, stale: m.face === 'bound' && !s?.session }; return; }
      me = { host, hostId: m.hostId, session: s.session, email: m.email, vk: unb64(s.vk), vault: m.vault, record: m.record, google: s.google, face: m.face, guard: m.guard, stale: m.face === 'bound' && !m.guard }; me.data = readData(m.record, me.vk);
      await openIt(); soon(400);
    } catch (e) { me = null; vault = null; emit('trouble', plainError(e)); }
  }
  await wake();

  return {
    /** For drives.js alone. */
    inside: {
      nook, side, state, change, stamp: () => stampNow(), kept: () => kept.facts(), fresh, place: sharedPlace, vpn, telegram, drawer, reopen, addPlace, usePlaces, erase, copyRecord, keyed, tell: tellState, device: () => device, devices: () => me?.data?.devices ?? [], busy: () => work.busy() || !!going, trouble, sync, get places() { return places; },
      /** What another device changed in this drive. */
      take(data) { if (!me || me.hold) return; const was = JSON.stringify(me.data.places ?? []) + JSON.stringify(me.data.off ?? []) + me.data.copies; me.data = data; if (was !== JSON.stringify(data.places ?? []) + JSON.stringify(data.off ?? []) + data.copies) { usePlaces(); soon(100); } tellState(); },
    },
    /** Every request there is, so that a test can go through them all. */
    asks: Object.keys(ops),
    call: async (name, o) => { const f = ops[name]; if (!f) throw new Error(`Unknown request: ${name}`); return f(o ?? {}); },
    get vault() { return vault; }, get me() { return me; }, work, takeIn, tree: (ids) => tree(ids), soon,
    follow,
    async close() {
      leaving = true;
      const closing = nook.drop();
      webTurn++; clearInterval(followTimer); clearTimeout(timer);
      lasting.stop(); telegram.stop(); proxmox.stop(); ssh.stop(); vpn.stop();
      work.stopAll(); stop.abort(new Stopped());
      await going?.catch(() => {});
      // A cancelling import can queue another save while settling. Drain
      // both generations before another window opens this storage.
      const saved = () => Promise.all([writing, vault?.settled(), bagged]);
      let late;
      try {
        await Promise.race([
          Promise.all([saved(), work.settled().then(saved)]),
          new Promise(ok => { late = setTimeout(ok, 5000); }),
        ]);
      } finally { clearTimeout(late); }
      await closing;
      await platform.drive?.unmount().catch(() => {});
    },
  };
}
const lend = (of, mine, rewrite) => Object.defineProperties(Object.create(of), { ...Object.fromEntries(Object.entries(mine).map(([k, value]) => [k, { value }])), rewrite: { get: rewrite } });
/** The names of the objects that a link at a storage place is made of. */
export const sharedParts = (s) => (s.parts ? partsOf({ id: s.id, key: /\.([\w-]{43})$/.exec(s.link)?.[1], parts: s.parts }) : [s.id]);
/** Errors keep their plain words on the way to the page. */
export const packError = plainError;
