// Several drives in one account: what the app writes there this engine reads, and the other way round, each drive with a key
// of its own. ENGINE_TOOL names the built engine-tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { nodePlatform } from '../../../core/src/platform/node.js';
import { createHost } from '../../../host/src/server.js';

const at = new URL('../../../core/src/drives.js', import.meta.url), skip = existsSync(at) ? false : 'The core has no drives yet.', { createDrives, packDrives, unpackDrives } = skip ? {} : await import(at);
const TOOL = process.env.ENGINE_TOOL; if (!TOOL) throw new Error('ENGINE_TOOL is not set'); const cost = { ops: 2, mem: 64 * 1024 * 1024 }, email = 'sam@example.com', password = 'three small boats at noon';
function tool(t) {
  const c = spawn(TOOL, [], { stdio: ['pipe', 'pipe', 'inherit'] }), waiting = []; createInterface({ input: c.stdout }).on('line', (l) => waiting.shift()?.ok(JSON.parse(l))); c.on('exit', () => { for (const w of waiting) w.no(new Error('The engine stopped.')); }); t.after(() => c.kill());
  return (op, o = {}) => new Promise((ok, no) => { waiting.push({ ok, no }); c.stdin.write(`${JSON.stringify({ op, ...o })}\n`); }).then((a) => { if ('ok' in a) return a.ok; throw Object.assign(new Error(a.error), { code: a.code }); });
}
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'ms-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const parts = (d) => readdirSync(d, { recursive: true }).map(String).map((f) => f.split(/[\\/]/).at(-1)).filter((n) => /^[pl][a-z2-7]{26}$/.test(n)).sort(), text = (b) => Buffer.from(b).toString();
const tree = async (e) => (await e('tree')).map((x) => x.path).sort(), names = async (s, o) => (await s.call('list', o)).items.map((x) => x.name).sort();

test('the list of drives comes out the same, with every sign-in outside of it', { skip }, async (t) => {
  const e = tool(t), drives = { v: 1, list: [{ id: 'a'.repeat(26), vk: 'x', at: 5, name: 'Häuser 屋企', color: 'teal', icon: 'home', later: { new: [1] }, data: { made: 5, copies: 2, places: [{ id: 'github a/b', kind: 'github', token: 'T-1' }, { id: 'docker a/b', kind: 'dockerhub', token: 'T-2' }], shares: [{ id: 's1', link: 'L', key: 'L' }], off: [] } }, { id: 'b'.repeat(26), vk: 'y', name: 'B', aside: true, data: { places: [{ id: 'github a/c', token: 'T-1' }] } }], gone: [['c', 7]] };
  const was = { keep: 1, signIns: { old: { token: 'T-2' }, unused: { token: 'T-9' } } }, mine = await e('packed', { data: was, drives }), back = await unpackDrives(mine); assert.deepEqual(back, drives); assert.equal(mine.keep, 1);
  assert.deepEqual(Object.values(mine.signIns).map((x) => x.token).sort(), ['T-1', 'T-2']); assert.deepEqual(mine.signIns.old, { token: 'T-2' });
  const theirs = { ...was, ...(await packDrives(drives, was.signIns)) }; assert.deepEqual((await e('packed', { data: theirs, drives })).signIns, theirs.signIns); assert.equal((await e('packed', { data: { signIns: {} }, drives: { list: [], gone: [] } })).drives, undefined);
});

test('a drive of the app opens here, with its files going both ways and the others left alone', { skip }, async (t) => {
  const dir = temp(t), host = await createHost({ dir: join(dir, 'host'), open: true }), to = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${to.port}`; t.after(() => host.close());
  const secret = { put: async (x) => x, get: async (x) => x }, s = await createDrives(nodePlatform({ dir: join(dir, 'js'), secret, name: 'Other', config: {} }), { cost }); t.after(() => s.close());
  await s.call('create', { email, password, host: { kind: 'own', base } }); await s.call('write', { name: 'first.txt', text: 'of the first' }); const { id } = await s.call('drives.add', { name: 'House', color: 'teal', icon: 'home' }); await s.call('write', { name: 'deed.txt', text: 'of the house' }); await s.call('sync', { all: true });
  // The first drive, as the drive always did: it sees only its own, though the parts of both lie together.
  const e = tool(t); await e('signIn', { base, email, password }); await e('open', { dev: 'cpp', dir: join(dir, 'one') }); await e('place', { kind: 'host', base }); assert.deepEqual((await e('sync')).errors, []); assert.deepEqual(await tree(e), ['/first.txt']);
  assert.deepEqual((await e('drives')).list.map((d) => [d.id, d.name, d.color, d.icon]), [[id, 'House', 'teal', 'home']]);
  // The other one, with its own key and hidden names.
  await e('drive', { id }); await e('open', { dev: 'cpp', dir: join(dir, 'two') }); await e('place', { kind: 'host', base }); let r = await e('sync'); assert.deepEqual(r.errors, []); assert.equal(r.holes, 0); assert.deepEqual(await tree(e), ['/deed.txt']);
  await e('add', { parent: 'root', name: 'plan.txt', text: 'from the drive' }); await e('write', { id: await e('find', { path: ['deed.txt'] }), text: 'changed by the drive' }); assert.deepEqual((await e('sync')).errors, []); await e('tidy', { force: true, grace: 0 });
  await s.call('sync', { in: id }); assert.deepEqual(await names(s, { in: id }), ['deed.txt', 'plan.txt']); assert.equal(text(await s.call('read', { in: id, id: s.of(id).vault.find('deed.txt') })), 'changed by the drive'); await s.call('sync', { in: 'first' }); assert.deepEqual(await names(s, { in: 'first' }), ['first.txt']);
  for (const x of ['first', id]) assert.deepEqual(await s.of(x).vault.verify(), []);
  // Changes of the record meet: one here, one there, and a setting that belongs to the whole account.
  await s.call('drives.change', { id, name: 'Our house' }); await e('change', { key: 'copies', value: 1 }); await e('change', { key: 'settings', value: { look: 'plain' } }); await s.call('sync'); await s.call('sync', { in: 'first' });
  assert.equal(s.me.data.settings.look, 'plain'); assert.equal(s.me.data.copies, 2); const b = await unpackDrives(s.me.data); assert.equal(b.list[0].name, 'Our house'); assert.equal(b.list[0].data.copies, 1); assert.equal(b.list[0].data.settings, undefined);
  await s.call('drives.show', { id: 'first' }); const w = await s.call('drives.remove', { id, name: 'our house' }); assert.ok(w); await assert.rejects(e('change', { key: 'copies', value: 2 }), { code: 'gone' });
});

test('with a folder as the place, no name there says which drive a part belongs to', { skip }, async (t) => {
  const dir = temp(t), shop = join(dir, 'shop'), secret = { put: async (x) => x, get: async (x) => x }, host = await createHost({ dir: join(dir, 'host'), open: true }), to = await host.listen(0, '127.0.0.1'), base = `http://127.0.0.1:${to.port}`; t.after(() => host.close());
  const s = await createDrives(nodePlatform({ dir: join(dir, 'js'), secret, name: 'Other', config: {} }), { cost }); t.after(() => s.close()); await s.call('create', { email, password, host: { kind: 'own', base } }); const { id } = await s.call('drives.add', { name: 'A', use: 'none' });
  const e = tool(t); await e('signIn', { base, email, password }); await e('drive', { id }); await e('open', { dev: 'cpp', dir: join(dir, 'two') }); await e('place', { kind: 'folder', dir: shop }); await e('add', { parent: 'root', name: 'x.txt', text: 'hidden away' }); assert.deepEqual((await e('sync')).errors, []);
  const l = parts(shop); assert.ok(l.length >= 2); assert.ok(l.every((n) => n[0] === 'p'));
  await s.call('place.folder', { dir: shop, in: id }); await s.call('sync', { in: id }); assert.deepEqual(await names(s, { in: id }), ['x.txt']); assert.equal(text(await s.call('read', { in: id, id: s.of(id).vault.find('x.txt') })), 'hidden away');
});
