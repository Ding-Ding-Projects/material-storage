import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRecord, newId, newKdf, newRecovery, newVaultKey, nextRecord, openWithPassword, openWithRecovery, passwordKeys, publicCopy, recoveryKeys, saltFor, weakness, WrongPassword, fromSheet } from '../src/index.js';
const low = { ops: 2, mem: 64 * 1024 * 1024 };
const vk = newVaultKey(), kdf = newKdf(saltFor(' Sam@Example.com '), low), pw = 'three small boats at noon', keys = passwordKeys(pw, kdf), sheet = newRecovery(), rk = recoveryKeys(sheet);
const data = { places: [{ kind: 'github', user: 'sam', token: 'gho_secretsecret' }], settings: { dark: true } };
const record = makeRecord({ vault: newId(), vk, kdf, passwordKey: keys.key, recoveryKey: rk.key, data });

test('the password and the recovery key open it, nothing else does', () => {
  assert.deepEqual(openWithPassword(record, pw).vk, vk); assert.deepEqual(openWithPassword(record, pw).data, data);
  assert.deepEqual(openWithRecovery(record, sheet.toLowerCase().replace(/ /g, '-')).vk, vk);
  assert.throws(() => openWithPassword(record, 'three small boats at nooN'), WrongPassword);
  assert.throws(() => openWithRecovery(record, newRecovery()), WrongPassword); assert.throws(() => openWithRecovery(record, 'K7QM'), WrongPassword);
  assert.equal(fromSheet('0'.repeat(32)), null);
});
test('the account host cannot use what it gets', () => { assert.notEqual(keys.proof, Buffer.from(keys.key).toString('base64url')); assert.ok(!JSON.stringify(record).includes('gho_')); });
test('the same email gives the same salt, another one does not', () => { assert.deepEqual(saltFor('sam@example.com'), saltFor('SAM@example.com ')); assert.notDeepEqual(saltFor('sam@example.com'), saltFor('sam@example.org')); });
test('a public copy has no password slot and no sign-ins', () => {
  const pub = publicCopy(record, vk); assert.equal(pub.slots.password, undefined); assert.equal(pub.kdf, undefined);
  const o = openWithRecovery(pub, sheet); assert.deepEqual(o.vk, vk); assert.deepEqual(o.data, { places: [{ kind: 'github', user: 'sam' }], settings: { dark: true } });
  assert.throws(() => openWithPassword(pub, pw));
});
test('a new password closes the old one out, and the key stays', () => {
  const k2 = newKdf(saltFor('sam@example.com'), low), n = nextRecord(record, vk, { kdf: k2, passwordKey: passwordKeys('a wholly new sentence', k2).key });
  assert.equal(n.rev, 2); assert.deepEqual(openWithPassword(n, 'a wholly new sentence').data, data); assert.throws(() => openWithPassword(n, pw), WrongPassword); assert.deepEqual(openWithRecovery(n, sheet).vk, vk);
});
test('an old locked part under a new number does not open', () => assert.throws(() => openWithRecovery({ ...record, rev: 9 }, sheet)));
test('a host cannot ask for too little or too much work', () => { for (const x of [{ mem: 1024 }, { mem: 8 * 2 ** 30 }, { ops: 1 }, { ops: 99 }, { alg: 'md5' }]) assert.throws(() => passwordKeys(pw, { ...kdf, ...x })); });
test('weak passwords are told', () => { for (const p of ['short', 'aaaaaaaaaaaaaa', 'abcabcabcabcabc', 'Password1234!', 'samuel-is-ok1']) assert.ok(weakness(p, 'samuel@example.com'), p); assert.equal(weakness(pw), ''); });
