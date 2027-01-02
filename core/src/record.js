// Section 2: the account record. It is safe to hand to an account host. publicCopy() is what a
// storage place gets: no password slot and no sign-ins.
import { b64, concat, text, unb64, utf8 } from './bytes.js';
import { Damaged, makeSlot, openSlot, passwordKeys, recoveryKeys, vaultKeys } from './keys.js';
import { lock, random, unlock } from './sodium.js';

const ad = (r) => utf8(`ms1 record ${r.vault} ${r.rev}`);
const seal = (vk, r, data) => { const nonce = random(24); return b64(concat(nonce, lock(vaultKeys(vk).rec, nonce, ad(r), utf8(JSON.stringify(data))))); };

export function makeRecord({ vault, vk, kdf, passwordKey, driveKey, recoveryKey, data = {} }) {
  const r = { v: 1, vault, rev: 1, kdf, slots: { ...(passwordKey ? { password: makeSlot('password', vault, passwordKey, vk) } : {}), ...(driveKey ? { drive: makeSlot('drive', vault, driveKey, vk) } : {}), recovery: makeSlot('recovery', vault, recoveryKey, vk) } };
  r.data = seal(vk, r, data);
  return r;
}
export function check(r) {
  if (!r || r.v !== 1) throw new Damaged('This storage was made by a newer version of the app.');
  if (!/^[a-z2-7]{26}$/.test(r.vault) || !Number.isInteger(r.rev) || r.rev < 1 || !r.slots) throw new Damaged();
  return r;
}
export function readData(r, vk) {
  const b = unb64(check(r).data), plain = unlock(vaultKeys(vk).rec, b.subarray(0, 24), ad(r), b.subarray(24));
  if (!plain) throw new Damaged();
  return JSON.parse(text(plain));
}
export function openWithKey(r, kind, key) { const vk = openSlot(kind, check(r).vault, key, r.slots[kind]); return { vk, data: readData(r, vk) }; }
export const openWithPassword = (r, password) => openWithKey(r, 'password', passwordKeys(password, check(r).kdf).key);
export const openWithRecovery = (r, sheet) => openWithKey(r, 'recovery', recoveryKeys(sheet).key);

/** The next record. `slots` and `kdf` change only when a password, a recovery key or the key in a Drive does. */
export function nextRecord(r, vk, { data, kdf = r.kdf, passwordKey, recoveryKey, driveKey }) {
  const n = { ...r, rev: r.rev + 1, kdf, slots: { ...r.slots } };
  if (passwordKey) n.slots.password = makeSlot('password', r.vault, passwordKey, vk);
  if (recoveryKey) n.slots.recovery = makeSlot('recovery', r.vault, recoveryKey, vk);
  if (driveKey) n.slots.drive = makeSlot('drive', r.vault, driveKey, vk); else if (driveKey === null) delete n.slots.drive;
  n.data = seal(vk, n, data ?? readData(r, vk));
  return n;
}
const SECRET = new Set(['token', 'secret', 'password', 'refresh', 'key']);
const withoutSignIns = (x) => (Array.isArray(x) ? x.map(withoutSignIns) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => !SECRET.has(k)).map(([k, v]) => [k, withoutSignIns(v)])) : x);
/** A record that moved to another host counts from 1 again. `past` in its data is how far it had come, so that the copy at a place,
 *  where nobody may be allowed to take away the older one, is always the one with the highest number. */
export function publicCopy(r, vk) {
  const data = readData(r, vk), n = { v: 1, vault: r.vault, rev: r.rev + (data.past ?? 0), slots: { recovery: r.slots.recovery } };
  n.data = seal(vk, n, withoutSignIns(data));
  return n;
}
