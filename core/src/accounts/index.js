// Everything a person does with an account, the same at both kinds of host. The password and the keys
// stay in here; a host only ever gets the proof and the locked record.
import { cleanEmail, newId, newKdf, newRecovery, newVaultKey, passwordKeys, recoveryKeys, saltFor, weakness, WrongPassword } from '../keys.js';
import { makeRecord, nextRecord, openWithKey, readData } from '../record.js';
import { fault } from './errors.js';
export { AccountError } from './errors.js';
export { ownHost, hostAddress } from './own.js';
export { firebaseHost } from './firebase.js';
export { deviceHost } from './device.js';
export { googleOps } from './google-ops.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const mail = (e) => { const c = cleanEmail(e); if (!EMAIL.test(c) || c.length > 254) throw fault('email'); return c; };
const strong = (p, e) => { const w = weakness(p, e); if (w) throw Object.assign(new Error(w), { code: 'weak' }); };
/** After a password change that stopped half way, the record still opens with either password. */
const openEither = (r, key) => { try { return openWithKey(r, 'password', key); } catch (e) { if (!r.slots.next) throw e; return openWithKey({ ...r, slots: { ...r.slots, password: r.slots.next } }, 'password', key); } };

export async function createAccount(host, { email, password, data = {}, invite, cost, vk = newVaultKey(), vault = newId() }) {
  const e = mail(email); strong(password, e);
  const kdf = newKdf(saltFor(e), cost), pk = passwordKeys(password, kdf), sheet = newRecovery(), rk = recoveryKeys(sheet);
  const record = makeRecord({ vault, vk, kdf, passwordKey: pk.key, recoveryKey: rk.key, data });
  const session = await host.create({ email: e, proof: pk.proof, recoveryProof: rk.proof, record, invite });
  return { session, record, vk, vault, data, sheet };
}
/** The same storage, now also at a host: for an account that began on one device, or that moves house. */
export async function moveAccount(host, { email, password, vk, vault, data, invite, cost, sheet = newRecovery() }) {
  const e = mail(email); strong(password, e);
  const kdf = newKdf(saltFor(e), cost), pk = passwordKeys(password, kdf), rk = recoveryKeys(sheet), record = makeRecord({ vault, vk, kdf, passwordKey: pk.key, recoveryKey: rk.key, data });
  try { return { session: await host.create({ email: e, proof: pk.proof, recoveryProof: rk.proof, record, invite }), record, sheet }; } catch (x) {
    // An earlier try got there, and only its answer was lost. It is this very storage, so the move is finished with a new recovery key.
    const b = x.code === 'taken' && x.begun?.record.vault === vault ? x.begun : null; if (!b) throw x;
    const n = nextRecord(b.record, vk, { data, kdf, passwordKey: pk.key, recoveryKey: rk.key }); await host.save(b.session, n); return { session: b.session, record: n, sheet };
  }
}
export async function signIn(host, { email, password, cost }) {
  const e = mail(email), pk = passwordKeys(password, newKdf(saltFor(e), cost)), session = await host.signIn({ email: e, proof: pk.proof }), record = await host.load(session);
  if (!record) throw fault('refused', { message: 'This account has no storage yet.', empty: true, session });
  return { session, record, vault: record.vault, ...openEither(record, pk.key) };
}
/** Changes what the record holds. `change` gets the newest data, and runs again when another device was first. */
export async function saveData(host, session, vk, change, record) {
  for (let i = 0; ; i++) {
    const r = i === 0 && record ? record : await host.load(session), n = nextRecord(r, vk, { data: await change(readData(r, vk)) });
    try { await host.save(session, n); return n; } catch (e) { if (e.code !== 'behind' || i > 4) throw e; }
  }
}
export async function changePassword(host, session, { email, old, password, cost }) {
  const e = mail(email); strong(password, e);
  const r = await host.load(session), was = passwordKeys(old, r.kdf), { vk } = openEither(r, was.key), kdf = newKdf(saltFor(e), cost), pk = passwordKeys(password, kdf);
  const { next: _, ...slots } = r.slots, base = { ...r, slots };
  const both = nextRecord(base, vk, {}); both.slots.next = nextRecord(base, vk, { passwordKey: pk.key }).slots.password; both.slots.password = openable(r, vk, was.key) ? r.slots.password : both.slots.password;
  const finished = nextRecord(host.kind === 'own' ? base : { ...both, slots }, vk, { kdf, passwordKey: pk.key });
  return { session: await host.changePassword(session, { oldProof: was.proof, proof: pk.proof, both, finished }), record: finished };
}
const openable = (r, vk, key) => { try { openWithKey(r, 'password', key); return true; } catch { return false; } };

/** Forgotten password. At Firebase, `link` is the link from its mail; a host of your own needs no mail. */
export async function recover(host, { email, sheet, password, link, cost }) {
  const e = mail(email); strong(password, e);
  const rk = recoveryKeys(sheet), kdf = newKdf(saltFor(e), cost), pk = passwordKeys(password, kdf);
  const fix = (r) => { const { vk, data } = openWithKey(r, 'recovery', rk.key), { next: _, ...slots } = r.slots; return { vk, data, vault: r.vault, record: nextRecord({ ...r, slots }, vk, { kdf, passwordKey: pk.key }) }; };
  if (!host.needsMail) { const o = fix(await host.recoverRecord({ email: e, recoveryProof: rk.proof })); return { ...o, session: await host.recover({ email: e, recoveryProof: rk.proof, proof: pk.proof, record: o.record }) }; }
  const session = await host.withMail({ email: e, link, proof: pk.proof }), r = await host.load(session); if (!r) throw new WrongPassword('This account has no storage yet.');
  const o = fix(r); await host.save(session, o.record); return { ...o, session };
}
