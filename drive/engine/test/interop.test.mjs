// The C++ engine and the core of the other apps work on the same storage: what one writes the other reads,
// at every kind of place, in both directions. ENGINE_TOOL names the built engine-tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { b64, bytesSource, newVaultKey, openVault, passwordKeys, publicCopy, readData, recoveryKeys, ROOT, saltFor, utf8, weakness } from '../../../core/src/index.js';
import { createStorage } from '../../../core/src/storage.js';
import { openShare } from '../../../core/src/share.js';
import { folderPlace } from '../../../core/src/places/folder.js';
import { githubPlace, prepareGithub } from '../../../core/src/places/github.js';
import { nodePlatform } from '../../../core/src/platform/node.js';
import { githubStandIn } from '../../../core/test/github-stand-in.mjs';
import { createHost } from '../../../host/src/server.js';

const TOOL = process.env.ENGINE_TOOL; if (!TOOL) throw new Error('ENGINE_TOOL is not set');
const sha = (b) => createHash('sha256').update(b).digest('hex'), cost = { ops: 2, mem: 64 * 1024 * 1024 };
function tool(t) {
  const c = spawn(TOOL, [], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = []; createInterface({ input: c.stdout }).on('line', (l) => waiting.shift()?.ok(JSON.parse(l))); c.on('exit', () => { for (const w of waiting) w.no(new Error('The engine stopped.')); }); t.after(() => c.kill());
  return (op, o = {}) => new Promise((ok, no) => { waiting.push({ ok, no }); c.stdin.write(`${JSON.stringify({ op, ...o })}\n`); }).then((a) => { if ('ok' in a) return a.ok; throw Object.assign(new Error(a.error), { code: a.code }); });
}
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const paths = (v) => { const out = []; const go = (id, at) => { for (const x of v.tree.list(id).concat(v.tree.list(id, { trash: true }))) { out.push(`${at}/${x.name}${x.kind === 'folder' ? '/' : ` ${x.size}`}${x.trash ? ' bin' : ''}`); go(x.id, `${at}/${x.name}`); } }; go(ROOT, ''); return out.sort(); };
const cpaths = (l) => l.map((x) => `${x.path}${x.folder ? '/' : ` ${x.size}`}${x.trash ? ' bin' : ''}`).sort();

test('the written examples open', async (t) => {
  const e = tool(t), x = JSON.parse(readFileSync(new URL('../../../core/test/vectors.json', import.meta.url), 'utf8')), dir = temp(t);
  const k = await e('keys', { password: x.password, kdf: x.record.kdf, sheet: x.recovery, email: x.email }); assert.equal(k.proof, x.proof); assert.equal(k.recoveryProof, x.recoveryProof); assert.equal(k.salt, x.record.kdf.salt);
  const r = await e('record', { record: x.record, copy: x.publicRecord, password: x.password, sheet: x.recovery, vk: x.vk }); assert.equal(r.byPassword.places[0].token, 'example'); assert.equal(r.byRecovery.places[0].token, undefined); assert.equal(readData(r.copy, Buffer.from(x.vk, 'base64url')).places[0].token, undefined);
  const p = folderPlace(join(dir, 'place')); for (const [n, b] of Object.entries(x.objects)) await p.put(n, Buffer.from(b, 'base64'));
  await e('open', { vk: x.vk, dev: 'cpp', dir: join(dir, 'here') }); await e('place', { kind: 'folder', dir: join(dir, 'place') }); const s = await e('sync'); assert.deepEqual(s.errors, []); assert.equal(s.holes, 0);
  for (const [path, f] of Object.entries(x.files)) { const id = await e('find', { path: path.split('/') }), b = await e('read', { id }); assert.equal(b.hash, sha(f.text ? utf8(f.text) : Buffer.from(f.b64, 'base64url'))); }
});
test('names, passwords and keys come out the same', async (t) => {
  const e = tool(t), kdf = { alg: 'argon2id13', ...cost, salt: b64(randomBytes(16)) };
  for (const [email, password] of [['  Sam@Example.COM ', 'ﬁne wörds ａｎｄ 廣東話 ok'], ['ÅSA@example.org', 'e\u0301clair au café noir']]) { const k = await e('keys', { password, email, kdf, sheet: 'BEJB QHTF FS3V WSLJ K7MF 43DM QK62 BB6Q' }), m = passwordKeys(password, kdf); assert.equal(k.proof, m.proof); assert.equal(k.salt, b64(saltFor(email))); assert.equal(k.recoveryProof, recoveryKeys('bejb-qhtffs3vwslj k7mf43dmqk62bb6q').proof); }
  for (const p of ['short', 'aaaaaaaaaaaaaa', 'abababababab', 'abcdefghijklm', 'my password is long', 'sam likes rain', 'three small boats at noon', '１２３４５６７８９０ab']) assert.equal(await e('weak', { password: p, email: 'sam1@example.com' }), weakness(p, 'sam1@example.com'), p);
});
async function both(t, place, js, n = 1) { // `js`: the same place, seen by the core
  const e = tool(t), dir = temp(t), vk = newVaultKey(), v = await openVault({ vk, dev: 'js', local: folderPlace(join(dir, 'js')), places: [js], copies: 1 });
  await e('open', { vk: b64(vk), dev: 'cpp', dir: join(dir, 'cpp') }); await e('place', { ...place, copies: n }); return { e, v, dir, vk };
}
const same = async (e, v) => assert.deepEqual(cpaths(await e('tree')), paths(v));
async function backAndForth(t, { e, v, dir }, big) {
  const trips = await v.folder(ROOT, 'Trips'), text = 'A line that repeats. '.repeat(400), noise = randomBytes(big);
  await v.add(trips, 'note.txt', bytesSource(utf8(text))); await v.add(ROOT, 'noise.bin', bytesSource(noise)); await v.add(ROOT, 'empty', bytesSource(new Uint8Array(0))); assert.deepEqual((await v.sync()).errors, []);
  let s = await e('sync'); assert.deepEqual(s.errors, []); assert.ok(s.changed); await same(e, v);
  const id = await e('find', { path: ['noise.bin'] }); assert.equal((await e('read', { id })).hash, sha(noise)); assert.equal((await e('read', { id, ahead: true })).hash, sha(noise)); assert.equal((await e('read', { id, from: 262100, length: 70000 })).hash, sha(noise.subarray(262100, 332100))); assert.equal((await e('read', { id: await e('find', { path: ['trips', 'NOTE.txt'] }) })).hash, sha(utf8(text)));
  // And the other way, with changes on both sides at once.
  const mine = randomBytes(big >> 1), f = join(dir, 'mine.bin'); writeFileSync(f, mine);
  const cid = await e('add', { parent: ROOT, name: 'mine.bin', file: f }), sub = await e('folder', { parent: await e('find', { path: ['Trips'] }), name: 'Ünder 廣東' }); await e('add', { parent: sub, name: 'x.txt', text: 'from the drive' }); await e('rename', { id, name: 'Noise 2.bin' }); await v.trash(trips, false); await v.rename(trips, 'Travels'); await v.add(ROOT, 'mine.bin', bytesSource(utf8('another'))); await e('write', { id: await e('find', { path: ['Trips', 'note.txt'] }), text: 'shorter' });
  assert.deepEqual((await e('sync')).errors, []); assert.deepEqual((await v.sync()).errors, []); assert.deepEqual((await e('sync')).errors, []); await same(e, v);
  assert.equal(sha(await v.read(cid)), sha(mine)); assert.equal(Buffer.from(await v.read(v.find('Travels/Ünder 廣東/x.txt'))).toString(), 'from the drive'); assert.equal(Buffer.from(await v.read(v.find('Travels/note.txt'))).toString(), 'shorter'); assert.equal(v.versions(v.find('Travels/note.txt')).length, 2);
  // Room is made only for what is safe elsewhere, and everything still opens.
  assert.ok(await e('makeRoom') > 0); assert.equal((await e('read', { id: cid })).hash, sha(mine));
  // Deleting is moving to the bin. Bringing back works from either side.
  await e('trash', { id: cid }); await e('sync'); await v.sync(); assert.equal(v.item(cid).trash, true); await v.trash(cid, false); await v.sync(); await e('sync'); await same(e, v);
  // One list instead of many, made here and read there, then the other way round.
  assert.equal(await e('tidy', { force: true }), true); await v.sync(); await same(e, v); await v.add(ROOT, 'after.txt', bytesSource(utf8('after'))); await v.sync(); await v.tidy({ force: true }); s = await e('sync'); assert.deepEqual(s.errors, []); assert.equal(s.holes, 0); await same(e, v);
}
test('a folder as the place', async (t) => { const d = join(temp(t), 'place'); await backAndForth(t, await both(t, { kind: 'folder', dir: d }, folderPlace(d)), 3_000_000); });
test('GitHub, against its stand-in', async (t) => {
  const g = await githubStandIn(); t.after(g.close); const at = { api: g.base, uploads: g.base, gap: 0, perRelease: 2 }, o = await both(t, { kind: 'github', token: g.token, api: g.base, perRelease: 2 }, githubPlace({ ...(await prepareGithub({ token: g.token, api: g.base })), ...at })); await backAndForth(t, o, 3_000_000);
  // An upload that breaks is sent again, and never leaves half a part behind.
  g.s.breakUpload = 1; await o.e('add', { parent: ROOT, name: 'broken.txt', text: 'whole again' }); const first = await o.e('sync'); assert.ok(first.errors.length || first.safe); assert.deepEqual((await o.e('sync')).errors, []); await o.v.sync(); assert.equal(Buffer.from(await o.v.read(o.v.find('broken.txt'))).toString(), 'whole again');
  g.s.limit = 1; await o.e('add', { parent: ROOT, name: 'later.txt', text: 'later' }); assert.match((await o.e('sync')).errors[0], /asked for a pause/);
});
test('an own host: accounts, files and a shared link', async (t) => {
  const dir = temp(t), host = await createHost({ dir: join(dir, 'host'), open: true }), at = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${at.port}`; t.after(() => host.close());
  const secret = { put: async (x) => x, get: async (x) => x }, s = await createStorage(nodePlatform({ dir: join(dir, 'js'), secret, name: 'Other', config: {} }), { cost }); t.after(() => s.close());
  const e = tool(t), email = 'sam@example.com', password = 'three small boats at noon'; await s.call('create', { email, password, host: { kind: 'own', base } }); const { id } = await s.call('write', { name: 'hello.txt', text: 'hello from the app' }); await s.call('sync');
  await assert.rejects(e('signIn', { base, email, password: 'three small boats at nine' }), { code: 'wrong' });
  const me = await e('signIn', { base, email, password }); assert.equal(me.data.places[0].kind, 'host'); await e('open', { dev: 'cpp', dir: join(dir, 'cpp') }); await e('place', { kind: 'host', base }); assert.deepEqual((await e('sync')).errors, []);
  assert.equal((await e('read', { id })).text, 'hello from the app'); await e('write', { id, text: 'changed by the drive' }); await e('sync'); await s.call('sync'); assert.equal(Buffer.from(await s.call('read', { id })).toString(), 'changed by the drive');
  // The record: a setting written here is there, and two at once do not lose one.
  await s.call('settings', { look: 'plain' }); await e('change', { key: 'drive', value: { on: true } }); await s.call('sync'); assert.deepEqual(s.me.data.drive, { on: true }); assert.equal(s.me.data.settings.look, 'plain');
  const link = await e('share', { id, page: 'https://example.org/open/' }), got = await openShare(link.link, {}); assert.equal(got.name, 'hello.txt'); assert.equal(Buffer.from(got.bytes).toString(), 'changed by the drive');
  // An account made by the drive opens in the app.
  const two = await e('create', { base, email: 'kim@example.com', password: 'a kettle sings at dawn', data: { copies: 2 } }); assert.match(two.sheet, /^([A-Z2-9]{4} ){7}[A-Z2-9]{4}$/); await s.call('signOut'); await s.call('signIn', { email: 'kim@example.com', password: 'a kettle sings at dawn', host: { kind: 'own', base } }); assert.equal(s.state?.signedIn ?? (await s.call('state')).signedIn, true);
});
test('a changed or cut part does not open', async (t) => {
  const d = temp(t), p = folderPlace(join(d, 'place')), { e, v } = await both(t, { kind: 'folder', dir: join(d, 'place') }, p); await v.add(ROOT, 'a.bin', bytesSource(randomBytes(400_000))); await v.sync(); await e('sync'); const id = await e('find', { path: ['a.bin'] });
  const [n] = [...(await p.list()).keys()].filter((x) => x[0] === 'p'), b = await p.get(n); const c = Uint8Array.from(b); c[300_000] ^= 1; await p.put(n, c); await assert.rejects(e('read', { id }), { code: 'damaged' }); await p.put(n, b.subarray(0, b.length - 5)); await assert.rejects(e('read', { id })); await p.put(n, b); assert.equal((await e('read', { id })).size, 400_000);
});
export { publicCopy };
test('a private vault of the app: the drive shows nothing of it and never breaks it', async (t) => {
  const dir = temp(t), host = await createHost({ dir: join(dir, 'host'), open: true }), at = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${at.port}`; t.after(() => host.close());
  const secret = { put: async (x) => x, get: async (x) => x }, s = await createStorage(nodePlatform({ dir: join(dir, 'js'), secret, name: 'Other', config: {} }), { cost }); t.after(() => s.close());
  const e = tool(t), email = 'sam@example.com', password = 'three small boats at noon', code = '482915', wait = async (f) => { for (let i = 0; i < 400; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 25)); } assert.fail('It never came.'); };
  await s.call('create', { email, password, host: { kind: 'own', base } }); await s.call('write', { name: 'plain.txt', text: 'for everybody' });
  const { sheet } = await s.call('nook.plan', { kind: 'pin', code }); await s.call('nook.make', { last: sheet.slice(-4) }); const inside = await s.call('write', { parent: 'nook', name: 'Zanzibar.txt', text: 'nobody may read it '.repeat(9000) });
  await s.call('nook.hide', { on: true }); const shut = async () => { await s.call('nook.shut'); await wait(async () => { const n = (await s.call('state')).nook; return !n.open && !n.busy; }); }; await shut(); await s.call('sync');
  await e('signIn', { base, email, password }); await e('open', { dev: 'cpp', dir: join(dir, 'cpp') }); await e('place', { kind: 'host', base });
  const look = async () => { const r = await e('sync'); assert.deepEqual(r.errors, []); assert.equal(r.holes, 0); assert.deepEqual(cpaths(await e('tree')).map((x) => x.split(' ')[0]), names); }; let names = ['/plain.txt']; await look();
  const all = Object.values((await e('usage')).places)[0].parts, own = Object.values((await e('usage', { own: true })).places)[0].parts; assert.ok(own < all, `${own} of ${all} parts are its own`);
  // The drive writes, throws away for good what nobody needs, makes one list of many and changes the record. All of it stays away from the vault.
  const id = await e('add', { parent: ROOT, name: 'drive.txt', text: 'from the drive' }); names = ['/drive.txt', '/plain.txt']; await look(); await e('write', { id, text: 'again' }); await e('sync'); await e('tidy', { force: true, grace: 0 }); await e('change', { key: 'drive', value: { on: true } }); await e('makeRoom'); await look();
  await s.call('sync'); assert.deepEqual(s.me.data.drive, { on: true }); await s.call('nook.open', { code }); assert.match(Buffer.from(await s.call('read', { id: inside.id })).toString(), /^nobody may read it/);
  // And a fresh device, which has to fetch everything, opens it too.
  const s2 = await createStorage(nodePlatform({ dir: join(dir, 'new'), secret, name: 'New', config: {} }), { cost }); t.after(() => s2.close()); await s2.call('signIn', { email, password, host: { kind: 'own', base } }); await s2.call('sync'); await s2.call('nook.recover', { sheet, code: '739105' }); await s2.call('sync'); await wait(async () => (await s2.call('list', { id: 'nook' })).items.length === 1);
  assert.equal(Buffer.from(await s2.call('read', { id: inside.id })).length, 19 * 9000);
});

import { registryStandIn } from '../../../core/test/registry-stand-in.mjs';
import { bucketStandIn } from '../../../core/test/bucket-stand-in.mjs';
import { quayPlace, wrap } from '../../../core/src/places/dockerhub.js';

test('Quay uses the robot namespace, custom repository and compatible archive layers', async (t) => {
  const user = 'sam+storage', token = 'example', repo = 'private-test-name';
  const q = await registryStandIn({ user, token });
  t.after(q.close);
  const place = { kind: 'quay', base: q.base, user, token, repo };
  const js = quayPlace({ registry: q.base, user, token, repo, gap: 0 });
  const pair = await both(t, place, js);
  await backAndForth(t, pair, 500000);
  assert.ok(q.got.some(x => x.line.startsWith('POST /v2/sam/private-test-name/blobs/uploads/')));
  const layers = q.got.filter(x => x.line.startsWith('PUT ') && x.body.subarray(0, 7).toString() === 'locked/');
  assert.ok(layers.length > 0);
  for (const { body: b } of layers) {
    const n = b.subarray(7, b.indexOf(0)).toString(), size = parseInt(b.subarray(124, 135).toString(), 8);
    assert.ok(b.equals(wrap(n, b.subarray(512, 512 + size))));
  }
  await assert.rejects(pair.e('place', { ...place, user: 'sam' }), /robot/);
  await assert.rejects(pair.e('place', { ...place, repo: '../wrong' }), /name/);
  await assert.rejects(pair.e('place', { ...place, token: 'wrong' }), /sign-in/);
});

test('Hugging Face checks privacy, signs requests and cannot replace the required copy', async (t) => {
  const bucket = 'extra-files', h = await bucketStandIn({ bucket });
  t.after(h.close);
  const e = tool(t), dir = temp(t), vk = b64(newVaultKey());
  const place = { kind: 'huggingface', base: h.base, user: 'Sam', repo: bucket, key: 'HFAKTEST', token: 'a secret' };
  await e('open', { vk, dev: 'cpp', dir: join(dir, 'cpp') });
  h.s.open = true;
  await assert.rejects(e('place', place), /private/);
  assert.equal(h.s.files.size, 0);
  h.s.open = false;
  await assert.rejects(e('place', { ...place, token: 'wrong' }), /sign-in/);
  await e('place', { kind: 'folder', dir: join(dir, 'primary') });
  assert.equal(await e('place', place), 'huggingface sam/extra-files');
  const id = await e('add', { parent: ROOT, name: 'note', text: 'extra copy' });
  assert.deepEqual((await e('sync')).errors, []);
  h.s.page = 1;
  assert.deepEqual((await e('sync')).errors, []);
  assert.ok(h.s.got.some(x => x.line.includes('continuation-token=')));
  await e('open', { vk, dev: 'second', dir: join(dir, 'second') });
  await e('place', place);
  const sync = await e('sync');
  assert.deepEqual(sync.errors, []);
  assert.equal(sync.safe, false);
  assert.equal((await e('read', { id })).text, 'extra copy');
  assert.equal(await e('makeRoom'), 0);
});

import { botServer } from './bot-server.mjs';
test('Telegram reads across the download limit and refuses altered parts and missing pins', async (t) => {
  const bot = await botServer(t), e = tool(t), dir = temp(t), boundary = 16 << 20;
  const data = randomBytes(boundary + 321), file = join(dir, 'sealed.bin');
  writeFileSync(file, data);
  const place = { id: 'telegramBot 123456/99', bot: 123456, chat: 99 };
  const request = { base: bot.config.base, place, token: bot.token, vk: b64(newVaultKey()),
    name: 'p' + 'a'.repeat(26), from: 0, to: data.length };
  assert.equal(await e('botTransfer', { ...request, file }), sha(data));
  const second = tool(t);
  assert.equal(await second('botTransfer', { ...request, from: boundary - 100, to: boundary + 100 }),
    sha(data.subarray(boundary - 100, boundary + 100)));
  await assert.rejects(second('botTransfer', { ...request, vk: b64(newVaultKey()) }), /damaged|changed/i);
  const piece = [...bot.files.values()].find(b => b.length === boundary);
  piece[0] ^= 1;
  await assert.rejects(second('botTransfer', request), /damaged|changed/i);
  bot.pin = null;
  await assert.rejects(second('botTransfer', request), /missing/);
});

test('registry consolidation keeps originals until verified replacement copies survive the grace period', async (t) => {
  const credentials = { user: 'sam+storage', token: 'example', repo: 'bulk' };
  const q = await registryStandIn(credentials);
  t.after(q.close);
  const dir = temp(t), vk = b64(newVaultKey()), primary = join(dir, 'regular');
  const registry = { kind: 'quay', base: q.base, ...credentials };
  const tags = () => [...q.tags.keys()].filter(x => /^p[a-z2-7]{26}\./.test(x)).sort();
  const fresh = async (dev, both) => {
    const e = tool(t);
    await e('open', { dev, dir: join(dir, dev), vk });
    await e('place', { ...registry, copies: both ? 2 : 1 });
    if (both) await e('place', { kind: 'folder', dir: primary, copies: 2 });
    return e;
  };
  const e = await fresh('writer', true), ids = [];
  // Each one is offered before the next one is saved. Files that wait together go out as one part.
  for (let i = 0; i < 6; ++i) {
    ids.push(await e('add', { parent: ROOT, name: i + '.txt', text: 'small ' + i }));
    assert.ok(await e('pendingCopies') > 0);
    assert.equal(await e('combine'), 0);
    assert.deepEqual((await e('sync')).errors, []);
  }
  assert.equal(await e('pendingCopies'), 0);
  const originals = tags();
  assert.equal(originals.length, 6);
  assert.equal(await e('combine', { joining: { dev: 'other', until: Date.now() + 600000 } }), 0);
  assert.deepEqual(tags(), originals);
  // Stop after one destination accepts the replacement.
  assert.equal(await e('combine', { checks: 7 }), 0);
  assert.deepEqual(tags(), originals);
  const damaged = q.blobs.get(originals[0].split('.')[2]);
  damaged[512] ^= 1;
  await assert.rejects(e('combine'));
  assert.deepEqual(tags(), originals);
  damaged[512] ^= 1;
  assert.equal(await e('combine', { joining: { dev: 'other', until: Date.now() - 1000 } }), 6);
  assert.equal(tags().length, 7);
  assert.equal(await e('combine'), 0);
  assert.deepEqual((await e('sync')).errors, []);
  await e('tidy');
  assert.equal(tags().length, 7);
  const check = async dev => {
    const reader = await fresh(dev, false);
    assert.deepEqual((await reader('sync')).errors, []);
    for (const [i, id] of ids.entries()) assert.equal((await reader('read', { id })).text, 'small ' + i);
  };
  await check('during-grace');
  // Simulate the end of the retention period. A missing copy prevents deletion.
  const replacement = tags().find(x => !originals.includes(x));
  const manifest = q.tags.get(replacement);
  q.tags.delete(replacement);
  const other = await fresh('missing-copy', false);
  assert.equal((await other('sync')).safe, false);
  assert.equal(await other('tidy', { grace: 0 }), false);
  assert.deepEqual(tags(), originals);
  q.tags.set(replacement, manifest);
  const laterDamage = q.blobs.get(replacement.split('.')[2]);
  laterDamage[512] ^= 1;
  await assert.rejects(e('tidy', { grace: 0 }));
  assert.equal(tags().length, 7);
  laterDamage[512] ^= 1;
  assert.equal(await e('tidy', { grace: 0 }), true);
  assert.deepEqual((await e('sync')).errors, []);
  assert.equal(tags().length, 1);
  await check('restored');
});
