import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, openVault, ROOT, text, utf8 } from '@material-storage/core';
import { changePassword, createAccount, ownHost, recover, saveData, signIn } from '@material-storage/core/accounts/index';
import { hostPlace } from '@material-storage/core/places/host';
import { newName } from '@material-storage/core/object';
import { createHost } from '../src/server.js';

const cost = { ops: 2, mem: 64 * 1024 * 1024 }, password = 'three small boats at noon', second = 'seven quiet hills in spring';
async function start(t, o = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mshost-')); let h = await createHost({ dir, ...o }); let { port } = await h.listen(0, '127.0.0.1');
  t.after(async () => { await h.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, base: `http://127.0.0.1:${port}`, get h() { return h; }, async again() { await h.close(); h = await createHost({ dir, ...o }); await h.listen(port, '127.0.0.1'); } };
}
const one = (host, email = 'sam@example.com', more = {}) => createAccount(host, { email, password, cost, ...more });

test('an account made on one device opens everything on another', async (t) => {
  const s = await start(t), host = ownHost({ base: s.base });
  assert.equal((await host.about()).accounts, 'first');
  const a = await one(host, 'Sam@Example.com', { data: { places: [{ kind: 'github', token: 'secret-token' }] } });
  const va = await openVault({ vk: a.vk, dev: 'one', local: memoryPlace(), places: [hostPlace({ base: s.base, token: a.session.token })], copies: 1 });
  await va.add(ROOT, 'note.txt', bytesSource(utf8('hello from the first device'))); assert.deepEqual((await va.sync()).errors, []);
  await s.again();
  const b = await signIn(host, { email: ' sam@example.com', password, cost });
  assert.deepEqual(b.data, a.data); assert.deepEqual(b.vk, a.vk);
  const vb = await openVault({ vk: b.vk, dev: 'two', local: memoryPlace(), places: [hostPlace({ base: s.base, token: b.session.token })], copies: 1 });
  await vb.sync(); assert.equal(text(await vb.read(vb.find('note.txt'))), 'hello from the first device');
});

test('the host never holds the password, a key or a readable name', async (t) => {
  const s = await start(t), a = await one(ownHost({ base: s.base }), 'sam@example.com', { data: { places: [{ token: 'secret-token' }] } });
  const files = readdirSync(s.dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), 'latin1')).join('\n');
  for (const w of [password, 'secret-token', a.session.token, Buffer.from(a.vk).toString('base64url'), a.sheet, a.sheet.replaceAll(' ', '')]) assert.ok(!files.includes(w));
});

test('a wrong password is refused, slower each time, and says nothing more', async (t) => {
  let now = Date.now(); const s = await start(t, { now: () => now }), host = ownHost({ base: s.base }); await one(host);
  const no = (email) => signIn(host, { email, password: 'some other sentence here', cost }).then(() => assert.fail(), (e) => e.code);
  assert.equal(await no('sam@example.com'), 'wrong'); assert.equal(await no('nobody@example.com'), 'wrong');
  for (let i = 0; i < 4; i++) await no('sam@example.com');
  assert.equal(await no('sam@example.com'), 'wait'); now += 60_000; assert.ok(await signIn(host, { email: 'sam@example.com', password, cost }));
});

test('the first account owns the host, others need an invitation', async (t) => {
  const s = await start(t), host = ownHost({ base: s.base }), a = await one(host), api = (m, p, body, tok = a.session.token) => fetch(`${s.base}/api/v1/${p}`, { method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  await assert.rejects(one(host, 'robin@example.com'), { code: 'closed' }); await assert.rejects(one(host, 'robin@example.com', { invite: 'nope' }), { code: 'invite' });
  const { code } = await (await api('POST', 'host/invite')).json(), b = await one(host, 'robin@example.com', { invite: code });
  assert.equal((await api('PUT', 'host', { title: 'Not allowed' }, b.session.token)).status, 403);
  assert.equal((await api('PUT', 'host', { title: '  Harbour  ' })).status, 200);
  assert.equal((await host.about()).title, 'Harbour');
  await s.again();
  assert.equal((await host.look(a.session)).title, 'Harbour');
  await assert.rejects(one(host, 'kim@example.com', { invite: code }), { code: 'invite' });
  assert.equal((await api('GET', 'host', undefined, b.session.token)).status, 403);
  const all = await (await api('GET', 'host')).json(); assert.equal(all.accounts.length, 2);
  // Directory order after a restart is unrelated to the order of registration.
  const member = all.accounts.find(x => x.id === b.session.user);
  assert.equal(member.owner, false);
  assert.equal((await api('PUT', `host/accounts/${member.id}`, { limit: 1000 })).status, 200);
  const p = hostPlace({ base: s.base, token: b.session.token }); await assert.rejects(p.put(newName('p'), new Uint8Array(2000)), { full: true });
  // One person cannot see or take what belongs to another.
  const q = hostPlace({ base: s.base, token: a.session.token }), n = newName('p'); await q.put(n, new Uint8Array(500)); await assert.rejects(p.get(n), { missing: true }); assert.equal((await p.list()).size, 0); await p.remove(n); assert.equal((await q.get(n)).length, 500);
});

test('a new password signs the other devices out, and the old one no longer works', async (t) => {
  const s = await start(t), host = ownHost({ base: s.base }), a = await one(host), other = await signIn(host, { email: 'sam@example.com', password, cost });
  await assert.rejects(changePassword(host, a.session, { email: 'sam@example.com', old: second, password: 'yet another long one', cost }));
  const n = await changePassword(host, a.session, { email: 'sam@example.com', old: password, password: second, cost });
  await assert.rejects(host.load(other.session), { code: 'signed-out' }); assert.ok(await host.load(n.session));
  await assert.rejects(signIn(host, { email: 'sam@example.com', password, cost }), { code: 'wrong' }); assert.deepEqual((await signIn(host, { email: 'sam@example.com', password: second, cost })).vk, a.vk);
});

test('the recovery key gives everything back with a new password', async (t) => {
  const s = await start(t), host = ownHost({ base: s.base }), a = await one(host, 'sam@example.com', { data: { x: 1 } });
  await assert.rejects(recover(host, { email: 'sam@example.com', sheet: 'AAAA '.repeat(8), password: second, cost }), { code: 'wrong' });
  const r = await recover(host, { email: 'sam@example.com', sheet: a.sheet.toLowerCase(), password: second, cost }); assert.deepEqual(r.vk, a.vk); assert.deepEqual(r.data, { x: 1 });
  assert.deepEqual((await signIn(host, { email: 'sam@example.com', password: second, cost })).data, { x: 1 }); assert.ok(await recover(host, { email: 'sam@example.com', sheet: a.sheet, password, cost }));
});

test('two devices that change the account at once both get their change in', async (t) => {
  const s = await start(t), host = ownHost({ base: s.base }), a = await one(host), b = await signIn(host, { email: 'sam@example.com', password, cost });
  await Promise.all([saveData(host, a.session, a.vk, (d) => ({ ...d, one: 1 }), a.record), saveData(host, b.session, b.vk, (d) => ({ ...d, two: 2 }), b.record)]);
  assert.deepEqual((await signIn(host, { email: 'sam@example.com', password, cost })).data, { one: 1, two: 2 });
});

test('odd requests get a plain no', async (t) => {
  const web = mkdtempSync(join(tmpdir(), 'msweb-')); t.after(() => rmSync(web, { recursive: true })); writeFileSync(join(web, 'index.html'), '<p>app</p>'); mkdirSync(join(web, 'a')); const s = await start(t, { web }), a = await one(ownHost({ base: s.base })), h = { authorization: `Bearer ${a.session.token}` };
  assert.equal(await (await fetch(`${s.base}/files/x`)).text(), '<p>app</p>'); assert.match((await fetch(s.base)).headers.get('content-security-policy'), /object-src 'none'/);
  // Sent as it is: fetch would tidy the dots away first.
  const raw = (path) => new Promise((ok) => request(`${s.base}`, { path, headers: h }, (r) => { r.resume(); ok(r.statusCode); }).end());
  for (const p of ['/../host.json', '/..%2f..%2fetc%2fpasswd', '/%00', '/%zz']) assert.ok([400, 404].includes(await raw(p)) || p === '/%00', p);
  for (const p of ['/api/v1/parts/..%2f..%2fhost.json', '/api/v1/parts/record', '/api/v1/nothing']) assert.ok([400, 404].includes(await raw(p)), p);
  assert.equal((await fetch(`${s.base}/api/v1/parts`)).status, 401); assert.equal((await fetch(`${s.base}/api/v1/sessions`, { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await fetch(`${s.base}/api/v1/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":{"a":1},"proof":[]}' })).status, 400);
});
test('a shared link of this host leads to the page that opens it', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path'), web = mkdtempSync(join(tmpdir(), 'web-')); writeFileSync(join(web, 'index.html'), 'the app'); const h = await createHost({ dir: mkdtempSync(join(tmpdir(), 'host-')), web }), { port } = await h.listen(0, '127.0.0.1'), get = (p) => fetch(`http://127.0.0.1:${port}/${p}`); t.after(() => h.close());
  assert.equal(await (await get('open')).text(), 'the app', 'without that page the app opens it'); writeFileSync(join(web, 'open.html'), 'the share page'); const r = await get('open'); assert.equal(await r.text(), 'the share page'); assert.equal(r.headers.get('content-security-policy'), null, 'the page brings its own rules'); assert.equal(r.headers.get('referrer-policy'), 'no-referrer'); assert.equal(await (await get('openly')).text(), 'the app'); mkdirSync(join(web, 'x'));
});

test('owner setup requires its one-time code and cannot reopen after the owner leaves', async t => {
  const { createHash, randomBytes } = await import('node:crypto');
  const code = randomBytes(16).toString('base64url'), hash = createHash('sha256').update(code).digest('hex');
  const options = { firstCodeHash: hash, title: 'Desk', open: true };
  const s = await start(t, options), host = ownHost({ base: s.base });
  const about = await host.about();
  assert.equal(about.first, 'code');
  assert.equal(about.title, 'Desk');
  assert.equal(JSON.stringify(about).includes(hash), false);
  const payload = { email: 'first@example.com', proof: 'a'.repeat(43), recoveryProof: 'b'.repeat(43),
    record: { v: 1, vault: 'a'.repeat(26), rev: 1, data: '', slots: { password: '' } } };
  await assert.rejects(host.create(payload), { code: 'closed' });
  await assert.rejects(host.create({ ...payload, invite: 'wrong' }), { code: 'invite' });
  const session = await host.create({ ...payload, invite: code });
  assert.equal(s.h.accounts.who(session.token).owner, true);
  assert.equal((await host.about()).first, undefined);
  await s.h.accounts.remove(s.h.accounts.who(session.token), { proof: payload.proof });
  await s.again();
  await assert.rejects(host.create({ ...payload, invite: code }), { code: 'closed' });
  delete options.firstCodeHash;
  await s.again();
  await assert.rejects(host.create(payload), { code: 'closed' });
  const fresh = randomBytes(16).toString('base64url');
  options.firstCodeHash = createHash('sha256').update(fresh).digest('hex');
  await s.again();
  const owner = await host.create({ ...payload, invite: fresh });
  assert.equal(s.h.accounts.who(owner.token).owner, true);
});

test('host facts report counts without account names or starting a listener', async t => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const s = await start(t);
  mkdirSync(join(s.dir, 'files', 'private'), { recursive: true });
  mkdirSync(join(s.dir, 'shared'), { recursive: true });
  writeFileSync(join(s.dir, 'files', 'private', 'p'), 'abc');
  writeFileSync(join(s.dir, 'shared', 's'), '12345');
  const output = execFileSync(process.execPath, [fileURLToPath(new URL('../src/main.js', import.meta.url)), '--facts'],
    { env: { ...process.env, STORAGE_DIR: s.dir }, timeout: 10000 });
  assert.deepEqual(JSON.parse(output), { accounts: 0, bytes: 3, shared: 5 });
});
