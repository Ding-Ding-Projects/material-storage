// The key of a drive is never lost at a storage place, also while the host of the account does not answer: an older copy of
// the record never takes the place of a newer one, and no part goes where its key is not. DRIVE_TEST names the built drive-test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { ownHost, saveData, signIn } from '../../../core/src/accounts/index.js';
import { openWithRecovery, publicCopy, readData } from '../../../core/src/record.js';
import { createHost } from '../../../host/src/server.js';
const email = 'sam@example.com', password = 'three small boats at noon', cost = { ops: 2, mem: 64 << 20 }, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const unpack = (d) => (d.drives ? JSON.parse(inflateRawSync(Buffer.from(d.drives, 'base64'))) : { v: 1, list: [], gone: [] }), pack = (b) => deflateRawSync(JSON.stringify(b)).toString('base64url');
async function until(what, f) { let e; for (let i = 0; i < 200; i++) { try { if (await f()) return; } catch (x) { e = x; } await wait(100); } throw new Error(`never came: ${what} ${e?.message ?? ''}`); }
/** One drive on a computer of its own. Its way to the host can be cut. */
async function desk(t, dir, port, config = {}) {
  let away = false; const open = new Set(), gate = createServer((a) => { if (away) { a.destroy(); return; } const b = connect(port, '127.0.0.1'); for (const x of [a, b]) { open.add(x); x.on('error', () => {}); x.on('close', () => { open.delete(x); a.destroy(); b.destroy(); }); } a.pipe(b); b.pipe(a); }); await new Promise((ok) => gate.listen(0, '127.0.0.1', ok));
  const home = join(dir, 'desk'); mkdirSync(home, { recursive: true }); const c = spawn(process.env.DRIVE_TEST, [], { env: { ...process.env, TALK: home, CONFIG: JSON.stringify(config) }, stdio: ['pipe', 'pipe', 'inherit'] }), asked = new Map(); let n = 0;
  createInterface({ input: c.stdout }).on('line', (l) => { let m; try { m = JSON.parse(l); } catch { return; } const q = asked.get(m.n); asked.delete(m.n); if (m.error) q?.no(Object.assign(new Error(m.error), { code: m.code })); else q?.ok(m.ok); });
  c.once('exit', (code) => {
    for (const q of asked.values()) q.no(new Error('Drive exited with ' + code));
    asked.clear();
  });
  t.after(async () => {
    gate.close();
    for (const x of open) x.destroy();
    if (c.exitCode === null && c.signalCode === null) {
      const exited = new Promise(resolve => c.once('exit', resolve));
      c.kill();
      await exited;
    }
  });
  const say = (op, o = {}) => new Promise((ok, no) => { asked.set(++n, { ok, no }); c.stdin.write(`${JSON.stringify({ n, op, o })}\n`); });
  return { say, base: `http://127.0.0.1:${gate.address().port}`, home, away: (on) => { away = on; if (on) for (const x of open) x.destroy(); } };
}
/** An account with the drive House on this computer, its files in a folder, and another device that can change the account. */
async function begin(t, config) {
  const dir = mkdtempSync(join(tmpdir(), 'ms-')), host = await createHost({ dir: join(dir, 'host'), open: true }), { port } = await host.listen(0, '127.0.0.1');
  const d = await desk(t, dir, port, config);
  t.after(async () => { await host.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 }); });
  const cloud = join(dir, 'cloud'), record = () => JSON.parse(readFileSync(join(cloud, 'record.json'), 'utf8')), { sheet } = await d.say('create', { email, password, host: { kind: 'own', base: d.base }, invite: '' });
  await d.say('place.folder', { dir: cloud }); const own = (await d.say('state')).places.find((p) => p.kind === 'host').id; await d.say('place.off', { id: own });
  const other = await signIn(ownHost({ base: `http://127.0.0.1:${port}` }), { email, password, cost }), h = ownHost({ base: `http://127.0.0.1:${port}` });
  /** What another device does: it changes the account, and brings the newest record to the place. */
  const change = async (f) => { const r = await saveData(h, other.session, other.vk, f); const now = r?.record ?? (await h.load(other.session)); writeFileSync(join(cloud, 'record.json'), JSON.stringify(publicCopy(now, other.vk))); return readData(now, other.vk); };
  const add = (name) => change((x) => { const b = unpack(x), [one] = b.list; b.list.push({ ...(one ?? {}), id: name.toLowerCase().padEnd(26, 'a'), vk: Buffer.alloc(32, name.length).toString('base64url'), at: Date.now(), name, data: { made: Date.now(), copies: 1, places: [] } }); return { ...x, drives: pack(b) }; });
  const there = () => unpack(openWithRecovery(record(), sheet).data).list.map((x) => x.name).sort(), put = async (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); await d.say('drive.look'); };
  return { d, dir, cloud, record, add, change, there, put, sheet, h, other, parts: () => readdirSync(cloud, { recursive: true }).map(String).filter((x) => /(^|[\\/])p[a-z2-7]{26}$/.test(x)).length };
}

test('an older record never replaces a newer one while the host is away', async (t) => {
  const a = await begin(t); await a.put(join(a.d.home, 'Material Storage', 'one.txt'), 'one'); await until('the first file is there', () => a.parts() === 1);
  a.d.away(true); await a.add('Travel'); assert.deepEqual(a.there(), ['Travel']); await a.d.say('@again'); await a.put(join(a.d.home, 'Material Storage', 'two.txt'), 'two'); await until('a file goes up without the host', () => a.parts() === 2); await a.d.say('sync'); await wait(600);
  assert.deepEqual(a.there(), ['Travel']); a.d.away(false); await a.d.say('sync'); await until('the computer hears of the other drive', async () => (await a.d.say('drives')).length === 2); assert.deepEqual(a.there(), ['Travel']);
});

test('no part of another drive goes where its key is not, and it says why it waits', async (t) => {
  const a = await begin(t); await until('the first record is there', () => a.record()); const before = a.record(), { id } = await a.d.say('drives.add', { name: 'House' }), at = (await a.d.say('drives')).find((x) => x.id === id).folder; await a.put(join(at, 'deed.txt'), 'deed'); await until('the first file of the house is there', async () => a.parts() > 1 && !(await a.d.say('drives'))[1].waiting); assert.deepEqual(a.there(), ['House']);
  const house = async () => (await a.d.say('drives')).find((x) => x.id === id), gone = async (n) => a.parts() > n && !(await house()).waiting; let n = a.parts();
  // The key is there already, and so is a newer one that this computer does not know: the file goes, and the record stays as it is.
  a.d.away(true); await a.add('Travel'); await a.d.say('@again'); await until('the house is open again', async () => (await house()).folder); await a.put(join(at, 'plan.txt'), 'plan'); await until('a file goes up without the host', () => gone(n)); await a.d.say('sync'); assert.deepEqual(a.there(), ['House', 'Travel']);
  // Someone put an old record there. Now the key is missing, and only the host knows the newest record.
  n = a.parts(); writeFileSync(join(a.cloud, 'record.json'), JSON.stringify(before)); await a.d.say('@again'); await until('the house is open once more', async () => (await house()).folder); await a.put(join(at, 'map.txt'), 'map');
  await until('it says why', async () => (await a.d.say('drive.now')).sync.errors.some((e) => /account host has to answer/.test(e.message))); assert.equal(a.parts(), n); assert.deepEqual(a.record(), before); let row = await house(); assert.ok(row.waiting > 0); assert.ok(row.trouble > 0);
  a.d.away(false); await a.d.say('sync'); await until('the host is back, and so the file goes', async () => { await a.d.say('sync'); return gone(n); }); assert.deepEqual(a.there(), ['House', 'Travel']); await until('nothing waits', async () => { row = await house(); return !row.waiting && !row.trouble; });
});

test('the account knows that this computer can hold several drives, also when it was signed in before that', async (t) => {
  const a = await begin(t), mine = async () => readData(await a.h.load(a.other.session), a.other.vk).devices.filter((x) => x.name === 'Desk'); await until('after signing in', async () => (await mine())[0]?.drives === 1);
  await a.change((x) => ({ ...x, devices: x.devices.map(({ drives, ...y }) => y) })); assert.equal((await mine())[0].drives, undefined); await a.d.say('@again'); await until('after a start', async () => (await mine())[0]?.drives === 1); assert.equal((await mine()).length, 1);
});

import { registryStandIn } from '../../../core/test/registry-stand-in.mjs';
import { bucketStandIn } from '../../../core/test/bucket-stand-in.mjs';
test('the drive accepts both provider requests and keeps sign-ins out of state', async (t) => {
  const user = 'sam+storage', token = 'example-robot', q = await registryStandIn({ user, token });
  const h = await bucketStandIn({ bucket: 'extra-files' });
  t.after(q.close);
  t.after(h.close);
  const { d } = await begin(t, { quay: { registry: q.base, gap: 0 }, huggingface: { base: h.base, site: h.base, gap: 0 } });
  const a = await d.say('place.quay', { user, token, repo: 'test-quay' });
  const b = await d.say('place.huggingface', { user: 'sam', key: 'HFAKTEST', token: 'a secret', repo: 'extra-files' });
  assert.equal(a.id, 'quay sam/test-quay');
  assert.equal(b.id, 'huggingface sam/extra-files');
  const state = await d.say('state');
  for (const { id } of [a, b]) {
    const p = state.places.find(x => x.id === id);
    assert.equal(p.away, false);
    assert.ok(!('key' in p || 'token' in p));
  }
});

import { botServer } from './bot-server.mjs';
test('Telegram pairs a dedicated private bot, keeps the token local and reopens its encrypted index', async (t) => {
  const bot = await botServer(t);
  const { d, put, h, other } = await begin(t, { telegramBot: bot.config });
  const token = bot.token;
  const call = (name, extra = {}) => d.say('place.telegram' + name, { token, ...extra });
  assert.equal((await d.say('state')).ready.telegramBot, true);
  await assert.rejects(call('.begin', { token: 'wrong' }), /BotFather/);
  bot.webhook = 'https://example.invalid/';
  await assert.rejects(call('.begin'), /webhook/);
  bot.webhook = '';
  const old = await call('.begin');
  await call('.stop');
  await assert.rejects(call('', old), /new Telegram link/);
  const { challenge, url } = await call('.begin');
  assert.equal(url, 'https://t.me/sample_test_bot?start=' + challenge);
  bot.start(challenge, 'group');
  await assert.rejects(call('', { challenge }), /Waiting/);
  bot.start('wrong');
  await assert.rejects(call('', { challenge }), /Waiting/);
  assert.equal(bot.files.size, 0);
  bot.start(challenge);
  const { id } = await call('', { challenge });
  assert.equal(id, 'telegramBot 123456/99');
  await assert.rejects(call('', { challenge }), /new Telegram link/);
  const state = await d.say('state');
  assert.equal(state.places.find(p => p.id === id).away, false);
  assert.ok(!JSON.stringify(state).includes(token));
  assert.ok(!JSON.stringify(readData(await h.load(other.session), other.vk)).includes(token));
  await put(join(d.home, 'Material Storage', 'private-note.txt'), 'only a synthetic test message');
  await until('the bot receives a part and a list', () => bot.methods.filter(m => m === 'sendDocument').length >= 3);
  for (const b of bot.files.values()) {
    assert.ok(!b.includes('private-note.txt') && !b.includes('only a synthetic test message') && !b.includes(token));
  }
  await d.say('@again');
  await d.say('sync');
  await until('the pinned index opens after a restart', () => bot.methods.includes('getFile'));
  assert.equal((await d.say('state')).places.find(p => p.id === id).away, false);
});

test('a bulk folder scan stays visible through preparation and publication', async (t) => {
  const { d } = await begin(t);
  const root = join(d.home, 'Material Storage', 'bulk');
  mkdirSync(root, { recursive: true });
  for (let n = 0; n < 600; n++) writeFileSync(join(root, n + '.txt'), 'small file ' + n);
  await d.say('drive.look');
  let active = false;
  await until('600 files are indexed and sent', async () => {
    const now = await d.say('drive.now');
    active ||= now.scanning || now.pendingParts > 0;
    return now.safety?.files >= 600 && !now.scanning && now.pendingParts === 0 && now.sync.state === 'idle';
  });
  assert.ok(active);
  await d.say('@again');
  await until('the folder reopens', async () => (await d.say('drive.now')).safety?.files >= 600);
});

test('the first snapshot showing a deferred file also reports its safety count', async t => {
  const { d, put } = await begin(t);
  await d.say('drive.later', { paths: ['later.txt'] });
  await put(join(d.home, 'Material Storage', 'later.txt'), 'held locally');
  let first;
  await until('the deferred file enters the queue', async () => {
    const snapshot = await d.say('drive.now');
    if (!snapshot.uploads?.some(x => x.path === 'later.txt' && x.state === 'later')) return false;
    first = snapshot;
    return true;
  });
  assert.ok(first.safety.onlyHere >= 1);
  assert.ok(first.safety.only.some(x => x.path === 'later.txt'));
});
