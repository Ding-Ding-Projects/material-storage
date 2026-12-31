// The Firebase account and its rules, on Firebase's own emulator:
//   npx firebase-tools@15 emulators:exec --project demo-material-storage --config firebase/firebase.json "node --test firebase/test.mjs firebase/app.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { changePassword, createAccount, firebaseHost, recover, saveData, signIn } from '../core/src/accounts/index.js';
import { openWithPassword } from '../core/src/record.js';

const emulator = { auth: 'http://127.0.0.1:9099', firestore: 'http://127.0.0.1:8080' }, projectId = 'demo-material-storage', cost = { ops: 2, mem: 64 * 1024 * 1024 };
const host = firebaseHost({ apiKey: 'demo', projectId, emulator }), password = 'three small boats at noon', second = 'seven quiet hills in spring';
let n = 0; const mail = () => `sam${Date.now()}${n++}@example.com`, one = (email, more = {}) => createAccount(host, { email, password, cost, ...more });
const docs = `${emulator.firestore}/v1/projects/${projectId}/databases/(default)/documents`;

test('one name and one password bring everything back', async () => {
  const email = mail(), a = await one(email, { data: { places: [{ kind: 'github', token: 'secret-token' }] } }), b = await signIn(host, { email: email.toUpperCase(), password, cost });
  assert.deepEqual(b.vk, a.vk); assert.deepEqual(b.data, a.data);
  await assert.rejects(one(email), { code: 'taken' }); await assert.rejects(signIn(host, { email, password: second, cost }), { code: 'wrong' });
});
test('nobody else can read, change or list an account', async () => {
  const a = await one(mail()), b = await one(mail()), as = (s) => ({ authorization: `Bearer ${s.token}` });
  assert.equal((await fetch(`${docs}/accounts/${a.session.user}`, { headers: as(b.session) })).status, 403);
  assert.equal((await fetch(`${docs}/accounts/${a.session.user}`)).status, 403); assert.equal((await fetch(`${docs}/accounts`, { headers: as(a.session) })).status, 403);
  assert.equal((await fetch(`${docs}/accounts/${a.session.user}`, { method: 'DELETE', headers: as(b.session) })).status, 403);
  assert.equal((await fetch(`${docs}/other/x`, { method: 'PATCH', headers: { ...as(a.session), 'content-type': 'application/json' }, body: '{"fields":{}}' })).status, 403);
});
test('the rules take only whole records, one step at a time', async () => {
  const a = await one(mail()), put = (f) => fetch(`${docs}/accounts/${a.session.user}`, { method: 'PATCH', headers: { authorization: `Bearer ${a.session.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ fields: f }) }).then((r) => r.status);
  const v = { integerValue: '1' }, record = { stringValue: 'x' }, rev = (r) => ({ integerValue: String(r) });
  assert.equal(await put({ v, rev: rev(3), record }), 403); assert.equal(await put({ v, rev: rev(1), record }), 403); assert.equal(await put({ v, rev: rev(2) }), 403);
  assert.equal(await put({ v, rev: rev(2), record, more: record }), 403); assert.equal(await put({ v, rev: rev(2), record: { stringValue: 'x'.repeat(200001) } }), 403); assert.equal(await put({ v, rev: rev(2), record }), 200);
});
test('two devices that change the account at once both get their change in', async () => {
  const email = mail(), a = await one(email), b = await signIn(host, { email, password, cost });
  await saveData(host, a.session, a.vk, (d) => ({ ...d, one: 1 }), a.record); await saveData(host, b.session, b.vk, (d) => ({ ...d, two: 2 }), b.record);
  assert.deepEqual((await signIn(host, { email, password, cost })).data, { one: 1, two: 2 });
});
test('a new password works, and stopping half way locks nobody out', async () => {
  const email = mail(), a = await one(email, { data: { x: 1 } });
  const stops = { ...host, changePassword: async (s, { both }) => { await host.save(s, both); throw new Error('power cut'); } };
  await assert.rejects(changePassword(stops, a.session, { email, old: password, password: second, cost }), /power cut/);
  assert.deepEqual((await signIn(host, { email, password, cost })).data, { x: 1 }, 'the old one still opens it');
  const half = { ...host, changePassword: async (s, o) => host.changePassword(s, { ...o, finished: o.both }).catch(() => {}) };
  await changePassword(half, (await signIn(host, { email, password, cost })).session, { email, old: password, password: second, cost }).catch(() => {});
  const b = await signIn(host, { email, password: second, cost }); assert.deepEqual(b.data, { x: 1 }, 'the new one opens it before the end');
  const done = await changePassword(host, b.session, { email, old: second, password: 'and one more long one', cost }); assert.ok(openWithPassword(done.record, 'and one more long one')); assert.equal(done.record.slots.next, undefined);
  await assert.rejects(signIn(host, { email, password, cost }), { code: 'wrong' }); assert.deepEqual((await signIn(host, { email, password: 'and one more long one', cost })).data, { x: 1 });
});
test('a forgotten password: the mail, the recovery key, and everything is back', async () => {
  const email = mail(), a = await one(email, { data: { x: 1 } }); await host.askMail(email); await host.askMail(mail());
  const { oobCodes } = await (await fetch(`${emulator.auth}/emulator/v1/projects/${projectId}/oobCodes`)).json(), link = oobCodes.find((o) => o.email === email).oobLink;
  await assert.rejects(recover(host, { email, sheet: a.sheet, link: 'https://example.com', password: second, cost }), { code: 'link' });
  const r = await recover(host, { email, sheet: a.sheet, link, password: second, cost }); assert.deepEqual(r.vk, a.vk); assert.deepEqual((await signIn(host, { email, password: second, cost })).data, { x: 1 });
});
test('the pass is made new by itself, and an account can be removed', async () => {
  const email = mail(), a = await one(email); a.session.until = 0; a.session.token = 'old'; assert.ok(await host.load(a.session));
  await host.remove(a.session, { proof: 'x'.repeat(43) }).then(() => assert.fail(), (e) => assert.equal(e.code, 'wrong'));
});
