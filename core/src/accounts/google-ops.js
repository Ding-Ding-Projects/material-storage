// What the app can do with a Google sign-in: a new account, coming in on another device, joining it to an account that
// has a password, opening a locked screen, and taking it off again. The vault key is locked with a random key that lies
// only in the person's Drive. Firebase holds that lock, so neither of the two opens anything alone.
import { newId, newKdf, newRecovery, newVaultKey, passwordKeys, recoveryKeys, saltFor, weakness, WrongPassword } from '../keys.js';
import { makeRecord, nextRecord, openWithKey } from '../record.js';
import { random } from '../sodium.js';
import { AccountError } from './errors.js';
import { googleDoor, googleFault } from './google.js';

const MINUTES = 10;
/** `app` is the running app: who is in it, and the few things it does with an account. */
export function googleOps(app) {
  let now = null; // one sign-in at a time: { stop, pass, session, record, isNew, for }
  const door = () => googleDoor({ ...(app.config.google ?? {}), fetch: app.fetch }), host = () => app.hostOf({ kind: 'firebase' });
  const mine = () => { const me = app.need(); if (me.host.kind !== 'firebase') throw new AccountError('setup', 'Move the account to the shared host first.'); return me; };
  const current = () => { if (!now?.session) throw googleFault('again'); return now; };

  /** Slots change only here. Another device may have been first, so it looks again. */
  const slots = (h, session, vk, what) => app.inLine(async () => {
    for (let i = 0; ; i++) {
      const r = await h.load(session), n = nextRecord(r, vk, typeof what === 'function' ? what(r) : what);
      try { await h.save(session, n); return n; } catch (e) { if (e.code !== 'behind' || i > 4) throw e; }
    }
  });
  /** A new key in the Drive first, then its lock at the host, then the older keys go. Stopped half way, the old pair still works. */
  async function attach(h, session, vk, vault, pass) {
    const d = door(), key = random(32), old = await d.keysFor(pass, vault), put = await d.putKey(pass, vault, key); let record;
    try { record = await slots(h, session, vk, { driveKey: key }); } catch (e) { await d.remove(pass, put.id).catch(() => {}); throw e; }
    for (const f of old) await d.remove(pass, f.id).catch(() => {});
    return { record, google: { refresh: pass.refresh, folder: put.folder } };
  }
  async function opened(record, pass) {
    const l = await door().keysFor(pass, record.vault); if (!l.length) throw new AccountError('google-gone', 'The key is not in your Google Drive any more. Use your password or your recovery key.');
    for (const f of l) try { return { ...openWithKey(record, 'drive', f.key), google: { refresh: pass.refresh, folder: await door().folder(pass).catch(() => undefined) } }; } catch (e) { if (!(e instanceof WrongPassword)) throw e; }
    throw new AccountError('google-gone', 'The key in your Google Drive does not fit. Use your password or your recovery key.');
  }
  const clear = () => { now?.stop.abort(); now = null; };

  /** What comes after Google's page. */
  async function after(t) {
    const me = app.me(), h = host();
    if (t.for === 'unlock') { if (!me?.hold) return { next: 'in' }; const o = await opened(me.record, t.pass); if (!me.session) me.session = (await h.google(t.pass.id)).session; me.google = o.google; await app.reopen(o); return { next: 'in' }; }
    if (t.for === 'connect') { const m = mine(); m.session = (await h.google(t.pass.id, m.session)).session; const o = await attach(h, m.session, m.vk, m.vault, t.pass); await app.took(o); return { next: 'connected' }; }
    const { session, isNew } = await h.google(t.pass.id); Object.assign(t, { session, isNew }); const record = await h.load(session);
    if (!record) return { next: 'new', email: session.email };
    t.record = record; if (!record.slots.drive) return { next: 'password', email: session.email };
    await app.begin({ session, record, vault: record.vault, email: session.email, ...(await opened(record, t.pass)) }, h); return { next: 'in' };
  }

  return {
    /** Gives the page to open. News of the kind `google` says how it went. */
    'google.go': async ({ what = 'in' } = {}) => {
      if (!app.platform.loopback) throw new AccountError('setup', 'Google sign-in is not ready on this device. Use your email and password.');
      if (what === 'connect') mine(); clear(); const stop = new AbortController(), t = { stop, for: what }; now = t;
      const back = await app.platform.loopback({ signal: stop.signal, minutes: MINUTES }), go = await door().begin(back.address);
      void (async () => {
        try { const a = await back.answer(go.state); t.pass = await go.finish(a); if (stop.signal.aborted) return; const r = await after(t); if (r.next === 'in' || r.next === 'connected') now = null; app.emit('google', { ok: true, ...r }); }
        catch (e) { if (stop.signal.aborted) return; if (now === t) now = null; await undo(t); app.emit('google', { ok: false, error: { message: e.message, code: e.code } }); } finally { back.close(); }
      })();
      return { page: go.page };
    },
    'google.stop': async () => { const t = now; clear(); if (t) await undo(t); return {}; },
    /** The person read what will be saved and where, and said yes. */
    'google.make': async () => {
      const t = current(), h = host(), d = door(), vault = newId(), vk = newVaultKey(), key = random(32), sheet = newRecovery(), data = { made: app.now(), copies: 2 };
      const put = await d.putKey(t.pass, vault, key), record = makeRecord({ vault, vk, driveKey: key, recoveryKey: recoveryKeys(sheet).key, data });
      try { await h.save(t.session, record); } catch (e) { await d.remove(t.pass, put.id).catch(() => {}); throw e; }
      now = null; await app.begin({ session: t.session, email: t.session.email, record, vk, vault, data, google: { refresh: t.pass.refresh, folder: put.folder } }, h); return { sheet, folder: put.folder };
    },
    /** There is an account with this address already. Its password proves that it is theirs, and stays valid. */
    'google.join': async ({ password }) => {
      const t = current(), h = host(), r = t.record; if (!r?.slots.password) throw new AccountError('google-gone', 'This account opens with its recovery key only. Use "I forgot it".');
      const pk = passwordKeys(password, r.kdf); let o; try { o = openWithKey(r, 'password', pk.key); } catch (e) { throw e instanceof WrongPassword ? new AccountError('wrong', 'That is not the password of this account.') : e; }
      // Firebase takes the password off an address that was never confirmed as soon as Google vouches for it. It is put back here.
      t.session = await h.setProof(t.session, pk.proof); const a = await attach(h, t.session, o.vk, r.vault, t.pass);
      now = null; await app.begin({ session: t.session, email: t.session.email, record: a.record, vk: o.vk, vault: r.vault, data: o.data, google: a.google }, h); return {};
    },
    /** Is the key still there? If not, a new one is made while this device is still open. */
    'google.check': async () => {
      const me = mine(); if (!me.google) throw googleFault('again'); const pass = { refresh: me.google.refresh }, l = await door().keysFor(pass, me.vault);
      for (const f of l) try { openWithKey(me.record, 'drive', f.key); return { there: true, folder: me.google.folder }; } catch (e) { if (!(e instanceof WrongPassword)) throw e; }
      await app.took(await attach(me.host, me.session, me.vk, me.vault, pass)); return { there: false, made: true, folder: me.google.folder };
    },
    /** A password as well, for devices where Google sign-in does not work. */
    'google.password': async ({ password }) => {
      const me = mine(); if (me.record.slots.password) throw new AccountError('taken', 'This account has a password already.'); const w = weakness(password, me.email); if (w) throw Object.assign(new Error(w), { code: 'weak' });
      const kdf = newKdf(saltFor(me.email), app.cost), pk = passwordKeys(password, kdf), session = await me.host.setProof(me.session, pk.proof); me.session = session;
      await app.took({ record: await slots(me.host, session, me.vk, { kdf, passwordKey: pk.key }) }); return {};
    },
    'google.off': async () => {
      const me = mine(); if (!me.record.slots.password) throw new AccountError('setup', 'Set a password first, or nothing but the recovery key would open the account.');
      const record = await slots(me.host, me.session, me.vk, { driveKey: null }), pass = me.google && { refresh: me.google.refresh };
      me.session = await me.host.dropGoogle(me.session).catch(() => me.session); if (pass) for (const f of await door().keysFor(pass, me.vault).catch(() => [])) await door().remove(pass, f.id).catch(() => {});
      await app.took({ record, google: null }); return {};
    },
  };
  /** Someone who turned back leaves no empty account behind. */
  async function undo(t) { if (t.isNew && t.session && !t.record) await host().dropEmpty(t.session).catch(() => {}); }
}
