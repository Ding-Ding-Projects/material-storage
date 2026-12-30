// Section 1 of docs/VAULT-FORMAT.md: every key of a vault, and the slots that open it.
import { b64, concat, fromSheet, nameOf, sheetText, unb64, utf8 } from './bytes.js';
import { hash, lock, random, sodium, unlock } from './sodium.js';

export class WrongPassword extends Error { constructor(m = 'That password does not open this storage.') { super(m); this.code = 'wrong-password'; } }
export class Damaged extends Error { constructor(m = 'This was changed or damaged, so it was not opened.') { super(m); this.code = 'damaged'; } }

export const DEFAULT_COST = { ops: 3, mem: 256 * 1024 * 1024 };
export const newVaultKey = () => random(32);
export const newId = () => nameOf(random(16));
export const vaultKeys = (vk) => ({ obj: hash(32, vk, utf8('ms1 objects')), id: hash(32, vk, utf8('ms1 chunks')), rec: hash(32, vk, utf8('ms1 record')) });

export const cleanEmail = (email) => String(email).normalize('NFKC').trim().toLowerCase();
export const saltFor = (email) => hash(16, null, concat(utf8('ms1 salt'), new Uint8Array(1), utf8(cleanEmail(email))));
export const newKdf = (salt = random(16), { ops, mem } = DEFAULT_COST) => ({ alg: 'argon2id13', ops, mem, salt: b64(salt) });

/** The key that opens the slot, and what is shown to the account host in place of the password. */
export function passwordKeys(password, kdf) {
  // The numbers may come from outside: too small is no protection, too large would stop the device.
  const { alg, ops, mem } = kdf ?? {};
  if (alg !== 'argon2id13' || !Number.isInteger(ops) || ops < 2 || ops > 10 || !Number.isInteger(mem) || mem < 64 * 1024 * 1024 || mem > 1024 * 1024 * 1024) throw new Damaged('This storage was locked in a way this app does not know.');
  const salt = unb64(kdf.salt); if (salt.length !== 16) throw new Damaged();
  const out = sodium.crypto_pwhash(64, utf8(String(password).normalize('NFKC')), salt, ops, mem, sodium.crypto_pwhash_ALG_ARGON2ID13);
  return { key: out.slice(0, 32), proof: b64(out.subarray(32)) };
}

export function newRecovery(bytes = random(20)) { return sheetText(bytes); }
export function recoveryKeys(sheet) {
  const r = fromSheet(sheet);
  if (!r) throw new WrongPassword('That is not a whole recovery key. It has 8 groups of 4 letters and digits.');
  return { key: hash(32, null, concat(utf8('ms1 recovery'), r)), proof: b64(hash(32, null, concat(utf8('ms1 recovery proof'), r))) };
}

const ad = (kind, vault) => utf8(`ms1 slot ${kind} ${vault}`);
export function makeSlot(kind, vault, key, vk, nonce = random(24)) { return b64(concat(nonce, lock(key, nonce, ad(kind, vault), vk))); }
export function openSlot(kind, vault, key, slot) {
  const b = unb64(slot ?? '');
  const vk = b.length === 72 ? unlock(key, b.subarray(0, 24), ad(kind, vault), b.subarray(24)) : null;
  if (!vk) throw new WrongPassword(kind === 'recovery' ? 'That recovery key does not open this storage.' : undefined);
  return vk;
}

const COMMON = /(password|passwort|qwerty|letmein|iloveyou|welcome|dragon|monkey|football|abc123|admin)/i;
/** Why a password is too weak, or ''. The account host's copy can be guessed at, so this is firm. */
export function weakness(password, email = '') {
  const p = String(password ?? '').normalize('NFKC'), me = cleanEmail(email).split('@')[0];
  if ([...p].length < 12) return 'Use at least 12 characters.';
  if (new Set(p.toLowerCase()).size < 6) return 'Use more different characters.';
  if (/^(.{1,5})\1+$/.test(p) || /^(0123|1234|abcd)/i.test(p)) return 'That is easy to guess. Use one that only you know.';
  if (COMMON.test(p) && [...p].length < 20) return 'That has a word everyone tries first. Use another one.';
  if (me.length > 3 && p.toLowerCase().includes(me) && [...p].length < 20) return 'Leave your own name out of it.';
  return '';
}
