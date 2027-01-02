import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, existsSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { FORMATS } from '../src/export.js';

const cost = { ops: 2, mem: 64 << 20 }, PW = 'purple otters dance 41', tmp = (n) => mkdtempSync(join(tmpdir(), `ms-${n}-`));
// Stands in for the key store of the system.
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const open = []; test.afterEach(async () => { for (const x of open.splice(0)) await x.close?.(); });
async function app(dir = tmp('app'), more = {}) { const events = []; const s = await createStorage(nodePlatform({ dir, secret, name: 'Test', ...more }), { cost, emit: (n, v) => events.push([n, v]) }); open.push(s); return Object.assign(s, { dir, events, ended: async (id) => { for (;;) { const w = (await s.call('work')).find((x) => x.id === id); if (!w || w.ended) return w; await new Promise((ok) => setTimeout(ok, 10)); } } }); }
const own = (h) => { open.push(h); return h; };
const local = (o = {}) => ({ email: 'a@b.co', password: PW, host: { kind: 'device' }, ...o });

test('begins without a host, takes files in, and has them after a restart', async () => {
  const a = await app(), src = tmp('src'); mkdirSync(join(src, 'Trip/deep'), { recursive: true }); writeFileSync(join(src, 'Trip/a.txt'), 'hello'); writeFileSync(join(src, 'Trip/deep/é 早晨.txt'), 'deep'); writeFileSync(join(src, 'Trip/empty'), '');
  if (process.platform !== 'win32') symlinkSync('/etc/passwd', join(src, 'Trip/link'));
  assert.equal((await a.call('state')).signedIn, false);
  const { sheet } = await a.call('create', local()); assert.match(sheet, /^(\w{4} ){7}\w{4}$/);
  const r = await a.call('bring', { from: { paths: [join(src, 'Trip')] } }); assert.equal(r.count, 3); assert.equal((await a.ended(r.work)).state, 'done');
  const top = await a.call('list'); assert.deepEqual(top.items.map((x) => [x.name, x.count]), [['Trip', 3]]);
  await a.close();
  const b = await app(a.dir), id = b.vault.find('Trip/deep/é 早晨.txt'); assert.equal(Buffer.from(await b.call('read', { id })).toString(), 'deep');
  await b.call('lock'); assert.equal((await b.call('state')).locked, true); await assert.rejects(b.call('list'), /Sign in/);
  await assert.rejects(b.call('unlock', { password: 'not the one at all' }), /not the password/); await b.call('unlock', { password: PW }); assert.equal((await b.call('list')).items.length, 1);
  await b.close(); assert.ok(!readdirSync(a.dir, { recursive: true }).some((f) => /Trip/.test(f)));
});

test('every file that was opened is closed, also when the job is stopped between two files or in the middle of one', async () => {
  for (const [stopAt, state] of [[null, 'done'], ['before', 'stopped'], ['inside', 'stopped']]) {
    let opened = 0, closed = 0, id; const a = await app(tmp('app'), { look: async () => ({ files: 3, folders: 0, bytes: 12 << 20, title: 'three', entries: (async function* () {
      for (const n of [1, 2, 3]) { opened++; if (n === 2 && stopAt === 'before') await a.call('work.stop', { id }); yield { kind: 'file', path: [`${n}.bin`], mtime: 1, source: { size: 4 << 20, read: async (x, y) => { if (n === 2 && stopAt === 'inside' && x > 0) await a.call('work.stop', { id }); return new Uint8Array(y - x).fill(n); }, close: async () => { closed++; } } }; }
    })() }) });
    await a.call('create', local()); id = (await a.call('bring', { from: { paths: ['x'] } })).work; assert.equal((await a.ended(id)).state, state); assert.equal(opened, stopAt ? 2 : 3); assert.equal(closed, opened, String(stopAt)); await a.close();
  }
});

test('the same name again makes a new version, or is skipped, or both are kept', async () => {
  const a = await app(), src = tmp('src'), f = join(src, 'n.txt'); await a.call('create', local());
  const bring = async (text, clash) => { writeFileSync(f, text); const r = await a.call('bring', { from: { paths: [f] }, clash }); await a.ended(r.work); };
  await bring('one'); await bring('two'); let l = (await a.call('list')).items; assert.equal(l.length, 1); assert.equal(l[0].versions, 2);
  const it = await a.call('item', { id: l[0].id }); await a.call('bringBack', { id: it.id, version: it.history[1].id }); assert.equal(Buffer.from(await a.call('read', { id: it.id })).toString(), 'one');
  await bring('three', 'skip'); assert.equal((await a.call('item', { id: it.id })).versions, 2);
  await bring('four', 'both'); l = (await a.call('list')).items; assert.deepEqual(l.map((x) => x.name), ['n.txt', 'n (2).txt']);
  assert.deepEqual(await a.call('clashes', { parent: 'root', names: ['N.TXT', 'z'] }), ['N.TXT']); await a.close();
});

test('every format comes out right, as other programs see it', async () => {
  const a = await app(), src = tmp('src'), out = tmp('out'); await a.call('create', local()); mkdirSync(join(src, 'Box/in'), { recursive: true });
  const big = Buffer.alloc(3_300_000, 'the same words again and again. '), long = `${'a long name '.repeat(9)}é.txt`; writeFileSync(join(src, 'Box/big.txt'), big); writeFileSync(join(src, 'Box/in', long), 'x'); writeFileSync(join(src, 'Box/none'), '');
  await a.ended((await a.call('bring', { from: { paths: [join(src, 'Box')] } })).work); const id = a.vault.find('Box');
  const check = (dir) => { assert.ok(readFileSync(join(dir, 'Box/big.txt')).equals(big)); assert.equal(readFileSync(join(dir, 'Box/in', long), 'utf8'), 'x'); assert.equal(readFileSync(join(dir, 'Box/none')).length, 0); };
  const has = (p) => { try { execFileSync(p, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } };
  const py = process.platform === 'win32' ? 'python' : 'python3';
  for (const f of FORMATS.filter((x) => !x.one)) {
    const dir = join(out, f.id), w = await a.ended((await a.call('send', { ids: [id], to: { dir }, format: f.id })).work); assert.equal(w.state, 'done', `${f.id}: ${w.error}`);
    if (f.id === 'plain') { check(dir); continue; }
    const file = join(dir, `Box.${f.ext}`), into = join(dir, 'x'); assert.ok(existsSync(file), f.id); mkdirSync(into);
    if (f.id === 'zip') { execFileSync(py, ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])', file, into]); check(into); }
    if (['tar', 'tar.gz', 'tar.xz', 'tar.bz2'].includes(f.id)) { execFileSync(py, ['-I', '-c', 'import sys,tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2], filter="data")', file, into]); check(into); }
    if (f.id === 'tar.zst' && has('zstd')) { execFileSync('tar', ['--zstd', '-xf', file, '-C', into]); check(into); }
    if (f.id === 'tar.lz4' && has('lz4')) { execFileSync('lz4', ['-dq', file, join(into, 't.tar')]); execFileSync('tar', ['-xf', join(into, 't.tar'), '-C', into]); check(into); }
    if (f.id === '7z' && has('7z')) { execFileSync('7z', ['x', `-o${into}`, file]); check(into); }
  }
  for (const format of ['zip', '7z']) {
    const dir = join(out, `locked-${format}`), w = await a.ended((await a.call('send', { ids: [id], to: { dir }, format, password: 'pw 12' })).work); assert.equal(w.state, 'done', w.error);
    const { load } = await import('../src/platform/node.js'), z = await (await load('7z'))({ print: () => {}, printErr: () => {} }), b = readFileSync(join(dir, `Box.${format}`)); assert.ok(!b.includes('the same words'));
    z.FS.writeFile('/a', b); let bad = 0; try { bad = z.callMain(['x', '-pwrong', '-o/no', '-y', '/a']) ?? 0; } catch { bad = 1; }
    const y = await (await load('7z'))({ print: () => {}, printErr: () => {} }); y.FS.writeFile('/a', b); y.callMain(['x', '-ppw 12', '-o/yes', '-y', '/a']); assert.equal(y.FS.readFile('/yes/Box/big.txt').length, big.length); let n = 0; try { n = z.FS.stat('/no/Box/big.txt').size; } catch { n = 0; } assert.ok(bad || n !== big.length);
  }
  const one = join(out, 'one'); await a.ended((await a.call('send', { ids: [a.vault.find('Box/big.txt')], to: { dir: one }, format: 'gz' })).work); const { gunzipSync } = await import('node:zlib'); assert.ok(gunzipSync(readFileSync(join(one, 'big.txt.gz'))).equals(big));
  await a.close();
});

test('nothing is written over, and work can be paused and stopped while other things go on', async () => {
  const a = await app(), src = tmp('src'), out = tmp('out'); await a.call('create', local()); writeFileSync(join(src, 'v.bin'), Buffer.alloc(40 << 20, 7).map((_, i) => (i * 2654435761) >>> 13));
  const r = await a.call('bring', { from: { paths: [join(src, 'v.bin')] } }); a.call('work.pause', { id: r.work }); await new Promise((ok) => setTimeout(ok, 60));
  const { id } = await a.call('folder', { name: 'While it waits' }); assert.equal((await a.call('list')).items.length, 1); assert.equal((await a.call('work'))[0].state, 'paused');
  await a.call('work.resume', { id: r.work }); assert.equal((await a.ended(r.work)).state, 'done'); await a.call('move', { ids: [a.vault.find('v.bin')], parent: id });
  writeFileSync(join(out, 'v.bin'), 'mine'); const w = await a.call('send', { ids: [a.vault.find('While it waits/v.bin')], to: { dir: out } }); await a.ended(w.work); assert.equal(readFileSync(join(out, 'v.bin'), 'utf8'), 'mine'); assert.equal(readFileSync(join(out, 'v (2).bin')).length, 40 << 20);
  const s = await a.call('bring', { from: { paths: [join(src, 'v.bin')] } }); await a.call('work.stop', { id: s.work }); assert.equal((await a.ended(s.work)).state, 'stopped'); assert.equal((await a.call('list')).items.length, 1); await a.close();
});

test('a folder as a storage place, a second device through a host, and what the host sees', async () => {
  const { createHost } = await import('../../host/src/server.js'), dir = tmp('host'), h = own(await createHost({ dir })), { port } = await h.listen(0, '127.0.0.1'), host = { kind: 'own', base: `http://127.0.0.1:${port}` };
  const a = await app(), disk = tmp('disk'); await a.call('create', local({ host })); await a.call('write', { name: 'note.txt', text: 'from the first' }); await a.call('place.folder', { dir: disk });
  await a.call('settings', { theme: 'dark' }); await a.call('sync'); await a.call('sync'); const it = await a.call('item', { id: a.vault.find('note.txt') }); assert.equal(it.safe, 2);
  const b = await app(); await assert.rejects(b.call('signIn', local({ host, password: 'something else 99' })), /do not belong/); await b.call('signIn', local({ host })); await b.call('sync');
  assert.equal(Buffer.from(await b.call('read', { id: b.vault.find('note.txt') })).toString(), 'from the first'); let st = await b.call('state'); for (let i = 0; i < 40 && st.devices.length < 2; i++) { await new Promise((ok) => setTimeout(ok, 100)); st = await b.call('state'); } assert.equal(st.settings.theme, 'dark'); assert.equal(st.places.find((p) => p.kind === 'folder').away, true); assert.equal(st.devices.length, 2);
  await b.call('write', { id: b.vault.find('note.txt'), text: 'from the second' }); await b.call('sync'); await a.call('sync'); assert.equal(Buffer.from(await a.call('read', { id: a.vault.find('note.txt') })).toString(), 'from the second');
  const share = await a.call('share', { id: a.vault.find('note.txt') }), got = await b.call('openLink', { link: share.link }); assert.equal(got.name, 'note.txt'); assert.equal(Buffer.from(got.bytes).toString(), 'from the second');
  await a.call('unshare', { id: share.id }); await assert.rejects(b.call('openLink', { link: share.link }), /switched off/);
  await assert.rejects(b.call('openLink', { link: 'https://x/#1.e30.sabc.aaa' }), /whole link/);
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) if (f.isFile()) assert.ok(!readFileSync(join(f.parentPath, f.name)).includes('note.txt'), f.name);
  await b.call('signOut'); assert.equal((await b.call('state')).signedIn, false); 
});

test('the host is gone: a storage place and the recovery key give everything back', async () => {
  const { createHost } = await import('../../host/src/server.js'), { githubStandIn } = await import('./github-stand-in.mjs'), h = await createHost({ dir: tmp('host') }), { port } = await h.listen(0, '127.0.0.1'), host = { kind: 'own', base: `http://127.0.0.1:${port}` }, gh = own(await githubStandIn());
  const config = { github: { api: gh.base, uploads: gh.base, raw: `${gh.base}/raw`, gap: 0 } }, a = await app(tmp('app'), { config }), disk = tmp('disk'), { sheet } = await a.call('create', local({ host })); await a.call('write', { name: 'note.txt', text: 'still here' });
  await a.call('place.folder', { dir: disk }); await a.call('place.github', { token: gh.token }); await a.call('copies', { n: 3 }); // with two copies, one of the three places would be without the file
  await a.call('settings', { theme: 'dark' }); await a.call('sync'); await a.call('sync'); assert.equal((await a.call('item', { id: a.vault.find('note.txt') })).safe, 3); await a.close(); await h.close();
  assert.ok(!readFileSync(join(disk, 'record.json'), 'utf8').includes(gh.token));
  for (const place of [{ kind: 'folder', dir: disk }, { kind: 'github', token: gh.token }]) {
    const b = await app(tmp('app'), { config }), again = { email: 'a@b.co', password: 'a whole new one 77', sheet, place };
    await assert.rejects(b.call('fromPlace', { ...again, sheet: `${sheet.slice(0, -4)}${sheet.endsWith('AAAA') ? 'BBBB' : 'AAAA'}` }), /does not open this storage/); assert.equal((await b.call('state')).signedIn, false);
    await b.call('fromPlace', again); await b.call('sync'); assert.equal(Buffer.from(await b.call('read', { id: b.vault.find('note.txt') })).toString(), 'still here');
    const st = await b.call('state'); assert.equal(st.settings.theme, 'dark'); assert.equal(st.host.kind, 'device'); assert.equal(st.places.find((p) => p.kind === 'host').off, true); assert.ok(!st.places.find((p) => p.kind === place.kind && !p.away).trouble);
    await b.call('write', { name: 'new.txt', text: 'and on it goes' }); await b.call('sync'); await b.call('lock'); await b.call('unlock', { password: 'a whole new one 77' }); await b.close();
    // The same key works the next time as well.
    const c = await app(tmp('app'), { config }); await c.call('fromPlace', { ...again, password: 'yet another one 88' }); await c.call('sync'); assert.ok(c.vault.find('new.txt')); await c.close();
  }
  const d = await app(tmp('app'), { config }); await assert.rejects(d.call('fromPlace', { email: 'a@b.co', password: PW, sheet, place: { kind: 'folder', dir: tmp('empty') } }), /no storage of this app/);
  gh.s.repos.clear(); await assert.rejects(d.call('fromPlace', { email: 'a@b.co', password: PW, sheet, place: { kind: 'github', token: gh.token } }), /no storage of this app/); assert.equal(gh.s.repos.size, 0);
});

test('an account that began on one device moves to a host with everything', async () => {
  const { createHost } = await import('../../host/src/server.js'), h = own(await createHost({ dir: tmp('host') })), { port } = await h.listen(0, '127.0.0.1'), host = { kind: 'own', base: `http://127.0.0.1:${port}` };
  const a = await app(); await a.call('create', local()); await a.call('write', { name: 'x', text: '1' }); const { sheet } = await a.call('rehost', { password: PW, host }); await a.call('place.host', { base: host.base, email: 'a@b.co', password: PW }); await a.call('sync');
  const b = await app(); await b.call('recover', { ...local({ host }), sheet, password: 'a whole new one 77' }); await b.call('sync'); assert.ok(b.vault.find('x')); 
});

test('a key store that refuses, or lost its key, costs a password and nothing else', async () => {
  const no = () => Promise.reject(new Error('The keychain did not open (-34018).')), a = await app(tmp('app'), { secret: { put: no, get: no } }); await a.call('create', local()); await a.call('write', { name: 'n.txt', text: 'kept' }); await a.close();
  const b = await app(a.dir, { secret: { put: secret.put, get: no } }); assert.equal((await b.call('state')).locked, true); assert.deepEqual(await b.call('face.open'), { yes: false, why: 'none' }); await b.call('unlock', { password: PW }); assert.equal(Buffer.from(await b.call('read', { id: b.vault.find('n.txt') })).toString(), 'kept'); await b.close();
  const c = await app(a.dir); assert.equal((await c.call('state')).locked, false); assert.ok(c.vault.find('n.txt'));
});

test('a device without a key store asks for the password after a restart, and nothing is lost', async () => {
  const kept = new Map(), weak = () => { const mine = new Map(); return { put: async (t) => { const k = `k${mine.size}`; mine.set(k, t); return k; }, get: async (k) => { if (!mine.has(k)) throw new Error('No key ring.'); return mine.get(k); } }; };
  const a = await app(tmp('weak'), { secret: weak() }); await a.call('create', local()); await a.call('write', { name: 'x.txt', text: 'hi' }); await a.close(); assert.equal(kept.size, 0);
  const b = await app(a.dir, { secret: weak() }), s = await b.call('state'); assert.deepEqual([s.signedIn, s.locked, s.email], [true, true, 'a@b.co']);
  await assert.rejects(b.call('unlock', { password: 'not it at all' }), /not the password/); await b.call('unlock', { password: PW });
  assert.equal((await b.call('list')).items[0].name, 'x.txt'); await b.call('changePassword', { old: PW, password: 'another fine pass 9' });
});

test('a file that is only at a storage place opens right after a start, before anything was brought up to date', async () => {
  const { createHost } = await import('../../host/src/server.js'), h = own(await createHost({ dir: tmp('host') })), { port } = await h.listen(0, '127.0.0.1'), host = { kind: 'own', base: `http://127.0.0.1:${port}` };
  const a = await app(); await a.call('create', local({ host })); const b = await app(); await b.call('signIn', local({ host }));
  await a.call('write', { name: 'far.txt', text: 'not on this device' }); await a.call('sync');
  // A round that was already under way may have looked before the file was there.
  for (let i = 0; i < 100 && !b.vault.find('far.txt'); i++) await b.call('sync'); await b.close();
  const c = await app(b.dir), id = c.vault.find('far.txt'); assert.equal((await c.call('item', { id })).here, false);
  const [x, y] = await Promise.all([c.call('read', { id }), c.call('read', { id })]); for (const r of [x, y]) assert.equal(Buffer.from(r).toString(), 'not on this device'); await c.close();
  await h.close(); const d = await app(b.dir); await assert.rejects(d.call('read', { id }), (e) => !/No storage place/.test(e.message) && /does not answer/.test(e.message));
});

test('a large file that already lies at GitHub is shared from there, without a second copy and without a key that opens anything else', async () => {
  const { githubStandIn } = await import('./github-stand-in.mjs'), { openBundle } = await import('../src/share.js'), { createShareServer } = await import('../../share/server.mjs'), { folderStore } = await import('../../share/store.mjs'), { randomBytes } = await import('node:crypto');
  const gh = own(await githubStandIn()), src = tmp('src'), film = randomBytes(30_300_000), note = Buffer.from('small, and copied'); writeFileSync(join(src, 'film.bin'), film); writeFileSync(join(src, 'secret.txt'), randomBytes(700_000)); writeFileSync(join(src, 'note.txt'), note);
  let sent, box; open.push({ close: () => box?.stop() }); const live = { open: async (o) => { sent = { ...o, parts: new Map() }; return { put: async (n, b) => { sent.parts.set(n, Buffer.from(b)); }, stop: async () => {}, start: async (id) => { box = createShareServer({ page: 'x', list: id, until: o.until, have: (n) => sent.parts.get(n)?.length, read: async (n, a, b) => sent.parts.get(n).subarray(a, b), far: new Map(Object.entries(o.far ?? {})), store: folderStore(tmp('orders'), 100e6) }); return { url: `http://127.0.0.1:${await box.listen()}`, name: 'box' }; } }; }, look: async () => ({ on: true }), runs: () => true };
  const a = Object.assign(await createStorage({ ...nodePlatform({ dir: tmp('app'), secret, name: 'Test', config: { far: 4 << 20, github: { api: gh.base, uploads: gh.base, web: gh.base, gap: 0 } } }), live }, { cost, emit: () => {} }), {}); open.push(a); await a.call('create', local()); await a.call('place.github', { token: gh.token });
  // Flush a whole-chunk prefix first. It stays available for direct sharing even
  // when the importer packs the tail together with the unrelated private file.
  // The background sync timer must not decide whether this fixture has a reusable pack.
  const { cutFor } = await import('../src/vault.js');
  const prefix = film.subarray(0, 20 * cutFor(film.length));
  await a.call('write', { name: 'film.bin', bytes: prefix });
  await a.call('sync');
  const r = await a.call('bring', { clash: 'version', from: { paths: ['film.bin', 'secret.txt', 'note.txt'].map((n) => join(src, n)) } }); while (!(await a.call('work')).find((x) => x.id === r.work)?.ended) await new Promise((ok) => setTimeout(ok, 20)); await a.call('sync'); await a.call('sync');
  const ids = ['film.bin', 'note.txt'].map((n) => a.vault.find(n)), s = await a.call('shareLive', { ids, run: 'ssh', where: 'me@there' }), copied = [...sent.parts.values()].reduce((n, b) => n + b.length, 0); assert.ok(Object.keys(sent.far ?? {}).length >= 1, 'something is read from GitHub'); assert.ok(sent.size < film.length * 0.7, `only ${sent.size} bytes are copied`); assert.ok(copied < film.length);
  for (const n of Object.keys(sent.far)) assert.ok(a.vault.tree.packChunks(n).every(([c]) => ids.some((id) => a.vault.tree.version(id).c.includes(c))), 'nothing else lies in what the link can open');
  assert.ok(![...Object.values(sent.far)].some((f) => JSON.stringify(f).includes(gh.token)));
  const b = await openBundle(s.link, {}), all = async (f) => { const l = []; for await (const c of f.stream()) l.push(c); return Buffer.concat(l); }; assert.ok((await all(b.files.find((f) => f.name === 'film.bin'))).equals(film)); assert.ok((await all(b.files.find((f) => f.name === 'note.txt'))).equals(note)); assert.ok(b.files.find((f) => f.name === 'film.bin').parts().some((n) => n[0] === 'p'));
  // An order collects them first, and a place that turned private is not used at all.
  await box.stop(); [...gh.s.repos.values()][0].private = true; await a.call('shareLive', { ids, run: 'ssh', where: 'me@there' }); assert.equal(sent.far, undefined); await box.stop(); await a.close();
});

test('chats are kept locked on this device, listed newest first, renamed and taken away', async () => {
  const s = await app(), call = (n, o) => s.call(n, o); await assert.rejects(call('chats'), /Sign in/); await call('create', local());
  const a = await call('chat.keep', { title: 'Secret garden', model: 'x:1b', turns: [{ role: 'user', content: 'Pea shoots' }] }), b = await call('chat.keep', { title: 'Second', model: 'x:1b', turns: [] });
  assert.deepEqual((await call('chats')).map((x) => x.title), ['Second', 'Secret garden']); await call('chat.keep', { id: a.id, title: 'Renamed' });
  assert.deepEqual((await call('chats')).map((x) => [x.title, x.model]), [['Renamed', 'x:1b'], ['Second', 'x:1b']]); assert.equal((await call('chat.open', { id: a.id })).turns[0].content, 'Pea shoots');
  await s.close(); for (const f of readdirSync(s.dir, { recursive: true, withFileTypes: true })) if (f.isFile()) { const t = readFileSync(join(f.parentPath ?? f.path, f.name), 'latin1'); for (const w of ['Secret garden', 'Renamed', 'Pea shoots']) assert.ok(!t.includes(w), f.name); }
  const n = await app(s.dir); assert.equal((await n.call('chats')).length, 2); await n.call('chat.remove', { ids: [a.id, 'list'] }); assert.deepEqual((await n.call('chats')).map((x) => x.id), [b.id]); assert.equal(await n.call('chat.open', { id: a.id }), null);
});

test('version names follow the saved revision across edits, restart and clearing', async () => {
  const dir = tmp('version-labels'), a = await app(dir);
  await a.call('create', local());
  await a.call('write', { name: 'notes.txt', text: 'first' });
  const id = a.vault.find('notes.txt');
  const version = (await a.call('item', { id })).version;
  await a.call('nameVersion', { id, version, label: 'Before review' });
  await a.call('write', { id, text: 'second' });
  await assert.rejects(a.call('nameVersion', { id, version: 'missing', label: 'Wrong' }), { code: 'gone' });
  await assert.rejects(a.call('nameVersion', { id, version, label: 'x'.repeat(121) }), { code: 'refused' });
  await a.close();
  const b = await app(dir);
  const item = await b.call('item', { id });
  assert.equal(item.history.find(x => x.id === version).label, 'Before review');
  assert.equal(item.history.find(x => x.now).label, '');
  await b.call('nameVersion', { id, version, label: '' });
  assert.equal((await b.call('item', { id })).history.find(x => x.id === version).label, '');
});
