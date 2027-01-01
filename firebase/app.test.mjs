// The whole app with the shared host, on Firebase's own emulator: email and password, a second clean
// device, and a key for each account that nobody else has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../core/src/storage.js';
import { nodePlatform } from '../core/src/platform/node.js';
import { createAccount, firebaseHost } from '../core/src/accounts/index.js';
import { passwordKeys } from '../core/src/keys.js';
import { openWithKey, openWithPassword } from '../core/src/record.js';
import { githubStandIn } from '../core/test/github-stand-in.mjs';

const emulator = { auth: 'http://127.0.0.1:9099', firestore: 'http://127.0.0.1:8080' }, projectId = 'demo-material-storage', cost = { ops: 2, mem: 64 << 20 }, PW = 'purple otters dance 41';
const host = { apiKey: 'demo', projectId, emulator }, docs = `${emulator.firestore}/v1/projects/${projectId}/databases/(default)/documents`;
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
let n = 0; const mail = () => `kim${Date.now()}${n++}@example.com`, tmp = () => mkdtempSync(join(tmpdir(), 'ms-fb-'));
const open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close?.(); });
async function app(dir = tmp(), config = {}) { const s = await createStorage(nodePlatform({ dir, secret, name: 'Test', config: { firebase: host, ...config } }), { cost }); open.push(s); return s; }
const text = async (s, name) => Buffer.from(await s.call('read', { id: s.vault.find(name) })).toString();

test('a new account, a second clean device with only the name and the password, and the files are back', async () => {
  const gh = await githubStandIn(); open.push(gh); const config = { github: { api: gh.base, uploads: gh.base, raw: `${gh.base}/raw`, gap: 0 } }, email = mail(), dir = tmp();
  const a = await app(dir, config); await a.call('create', { email, password: PW, host: { kind: 'firebase' } }); assert.equal((await a.call('state')).host.kind, 'firebase');
  await a.call('write', { name: 'note.txt', text: 'from the first' }); await a.call('place.github', { token: gh.token }); await a.call('settings', { theme: 'dark' }); await a.call('sync'); await a.call('sync');
  const b = await app(tmp(), config); await assert.rejects(b.call('signIn', { email, password: 'something else 99', host: { kind: 'firebase' } }), /do not belong/); assert.equal((await b.call('state')).signedIn, false);
  await b.call('signIn', { email, password: PW, host: { kind: 'firebase' } }); await b.call('sync'); assert.equal(await text(b, 'note.txt'), 'from the first'); assert.equal((await b.call('state')).settings.theme, 'dark'); assert.equal((await b.call('state')).places.length, 1, 'the storage place came with the account');
  await b.call('write', { id: b.vault.find('note.txt'), text: 'from the second' }); await b.call('sync'); await a.call('sync'); assert.equal(await text(a, 'note.txt'), 'from the second');
  await a.close(); const again = await app(dir, config); assert.equal((await again.call('state')).signedIn, true, 'signed in after a restart'); assert.equal(await text(again, 'note.txt'), 'from the second');
});

test('every account has its own key, also with the same password on the same host', async () => {
  const h = firebaseHost(host), [e1, e2] = [mail(), mail()], a = await createAccount(h, { email: e1, password: PW, cost, data: { places: [{ kind: 'github', token: 'only-mine' }] } }), b = await createAccount(h, { email: e2, password: PW, cost });
  assert.equal(a.vk.length, 32); assert.notDeepEqual(a.vk, b.vk); assert.notEqual(a.vault, b.vault); assert.notEqual(a.sheet, b.sheet);
  const ka = passwordKeys(PW, a.record.kdf), kb = passwordKeys(PW, b.record.kdf); assert.notDeepEqual(ka.key, kb.key); assert.notEqual(ka.proof, kb.proof);
  // Even with the other one's locked record in hand, the same password does not open it; its owner's does.
  for (const [mine, other, key] of [[a, b, ka.key], [b, a, kb.key]]) { assert.throws(() => openWithKey(other.record, 'password', key)); assert.deepEqual(openWithKey(mine.record, 'password', key).vk, mine.vk); }
  assert.deepEqual(openWithPassword(a.record, PW).vk, a.vk);
  // And Firebase does not hand it over in the first place.
  const get = (who, of) => fetch(`${docs}/accounts/${of.session.user}`, { headers: { authorization: `Bearer ${who.session.token}` } }); assert.equal((await get(a, b)).status, 403); assert.equal((await get(b, a)).status, 403); assert.equal((await get(a, a)).status, 200);
  // What Firebase holds says nothing about the files, the places or the keys.
  const held = await (await get(a, a)).text(); for (const s of ['only-mine', 'github', PW, ka.proof, Buffer.from(a.vk).toString('base64'), a.sheet]) assert.ok(!held.includes(s), s);
});

test('one account cannot open the files of another, even from the same storage place', async () => {
  const gh = await githubStandIn(); open.push(gh); const config = { github: { api: gh.base, uploads: gh.base, raw: `${gh.base}/raw`, gap: 0 } }, one = { password: PW, host: { kind: 'firebase' } };
  const a = await app(tmp(), config), b = await app(tmp(), config); await a.call('create', { ...one, email: mail() }); await b.call('create', { ...one, email: mail() });
  await a.call('write', { name: 'mine.txt', text: 'only for me' }); await a.call('place.github', { token: gh.token }); await a.call('sync'); await a.call('sync');
  await b.call('place.github', { token: gh.token }).catch(() => {}); await b.call('sync').catch(() => {}); assert.ok(!b.vault.find('mine.txt')); assert.deepEqual((await b.call('list')).items, []);
  assert.equal(await text(a, 'mine.txt'), 'only for me'); await a.call('sync'); assert.equal(await text(a, 'mine.txt'), 'only for me');
});

test('a computer moves its own account here while a phone already has one with the same email', async () => {
  const gh = await githubStandIn(); open.push(gh); const config = { github: { api: gh.base, uploads: gh.base, raw: `${gh.base}/raw`, gap: 0 } }, email = mail(), other = mail(), there = { kind: 'firebase' }, dir = tmp();
  const pc = await app(dir, config); await pc.call('create', { email, password: PW, host: { kind: 'device' } }); await pc.call('write', { name: 'pc.txt', text: 'on the computer' });
  const phone = await app(tmp(), config); await phone.call('create', { email, password: 'seven green boats 52', host: there }); await phone.call('write', { name: 'phone.txt', text: 'on the phone' });
  // The email belongs to the phone's account: nothing moves and nothing is lost, on either side.
  await assert.rejects(pc.call('rehost', { email, password: PW, host: there }), { code: 'taken' }); assert.equal((await pc.call('state')).host.kind, 'device'); assert.equal(await text(pc, 'pc.txt'), 'on the computer'); assert.equal(await text(phone, 'phone.txt'), 'on the phone');
  // A slip in the password must not become the new password.
  await assert.rejects(pc.call('rehost', { email: other, password: `${PW}x`, host: there }), { code: 'wrong' }); assert.equal((await pc.call('state')).host.kind, 'device');
  // With another email it moves. Its files come to the phone once they are at a storage place.
  const { sheet } = await pc.call('rehost', { email: other, password: PW, host: there }); assert.ok(sheet); assert.equal((await pc.call('state')).host.kind, 'firebase');
  await phone.call('signOut'); await phone.call('signIn', { email: other, password: PW, host: there }); await phone.call('sync'); assert.ok(!phone.vault.find('pc.txt'), 'no storage place yet'); assert.ok(!phone.vault.find('phone.txt'), 'the two accounts stay apart');
  await pc.call('place.github', { token: gh.token }); await pc.call('sync'); await pc.call('sync'); await phone.close(); const again = await app(tmp(), config); await again.call('signIn', { email: other, password: PW, host: there }); await again.call('sync'); assert.equal(await text(again, 'pc.txt'), 'on the computer');
});
