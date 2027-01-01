// Opening with a face, a finger or the code of the device. The device here is a stand-in that keeps one key and asks
// nobody: each test says what its owner answers. What a real keychain does is tried on the phones themselves.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { githubStandIn } from './github-stand-in.mjs';

const PW = 'three small boats at noon', cost = { ops: 2, mem: 64 << 20 }, open = [], dirs = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'ms-face-')); dirs.push(d); return d; };
after(async () => { for (const s of open) await s.close().catch(() => {}); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
/** A phone: `says` is what its owner answers next, `able` whether it can tie a key to that answer, `key` the key it holds. */
function phone(o = {}) {
  const p = { says: { yes: true }, able: true, key: 0, made: 0, asked: [], ...o }, ask = (what) => { p.asked.push(what); return p.says; };
  p.guard = {
    on: async () => { const r = ask('on'); if (!r.yes) return r; if (!p.able) return { yes: true, bound: false }; p.key = ++p.made; return { yes: true, bound: true }; },
    ask: async () => ask('ask'),
    seal: async ({ text, fresh }) => { if (!p.able) throw new Error('The keychain did not open.'); if (fresh || !p.key) p.key = ++p.made; return `${p.key}.${Buffer.from(text).toString('base64')}`; },
    open: async ({ box }) => { const [k, t] = box.split('.'); if (Number(k) !== p.key) return { yes: false, why: 'gone' }; const r = ask('open'); return r.yes ? { yes: true, text: Buffer.from(t, 'base64').toString() } : r; },
    drop: async () => { p.key = 0; },
  };
  return p;
}
async function app(p, dir = tmp(), { emit = () => {}, ...more } = {}) { const s = await createStorage(nodePlatform({ dir, secret, name: 'Phone', ...(p ? { guard: p.guard } : {}), ...more }), { cost, emit }); open.push(s); return Object.assign(s, { dir, kv: nodePlatform({ dir, secret }).kv }); }
const kept = async (s) => { const m = await s.kv.get('me'); return { ...m, inside: m.secret ? JSON.parse(await secret.get(m.secret)) : null }; };
const state = (s) => s.call('state');
async function made(p, more) { const s = await app(p, undefined, more); await s.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); await s.call('write', { name: 'n.txt', text: 'mine' }); return s; }
const reads = async (s) => Buffer.from(await s.call('read', { id: s.vault.find('n.txt') })).toString();

test('asks first, and only a yes changes anything', async () => {
  const p = phone({ says: { yes: false, why: 'no' } }), s = await made(p), before = await kept(s);
  assert.deepEqual(await s.call('face.on', { why: 'Open your files' }), { yes: false, why: 'no' }); assert.deepEqual(await kept(s), before); assert.equal((await state(s)).face, undefined); assert.equal(p.made, 0);
  p.says = { yes: true }; assert.deepEqual(await s.call('face.on'), { yes: true, bound: true }); assert.equal((await state(s)).face, 'bound'); assert.equal((await state(s)).locked, false);
});

test('takes the vault key out of what lies open at a start, and every start begins locked', async () => {
  const p = phone(), s = await made(p); assert.ok((await kept(s)).inside.vk); await s.call('face.on');
  const k = await kept(s); assert.equal(k.inside.vk, undefined); assert.ok(k.inside.session); assert.ok(k.guard); assert.equal(k.locked, false); await s.close(); // ended while it was open, as a phone does
  p.asked.length = 0; const b = await app(p, s.dir); assert.deepEqual([(await state(b)).locked, (await state(b)).face], [true, 'bound']); assert.deepEqual(p.asked, []); await assert.rejects(b.call('list'), /Sign in/);
  for (const why of ['no', 'cancel', 'many', 'none']) { p.says = { yes: false, why }; assert.deepEqual(await b.call('face.open'), { yes: false, why }); assert.equal((await state(b)).locked, true); }
  p.says = { yes: true }; assert.deepEqual(await b.call('face.open'), { yes: true }); assert.equal(await reads(b), 'mine');
  await b.call('lock'); await b.call('unlock', { password: PW }); assert.equal(await reads(b), 'mine'); assert.equal(p.made, 1); await b.close();
});

test('a phone that lost the key takes the password once, then has a new one without a question', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.close(); p.key = 99;
  const b = await app(p, s.dir); p.asked.length = 0; assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' }); assert.equal((await state(b)).locked, true);
  await b.call('unlock', { password: PW }); assert.deepEqual(p.asked, []); assert.equal(await reads(b), 'mine'); await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: true }); await b.close();
  const c = await app(p, s.dir); assert.deepEqual(await c.call('face.open'), { yes: true }); assert.equal(await reads(c), 'mine'); await c.close();
});

test('a keychain that refuses everything still leaves the password', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.close(); p.able = false; p.key = 99;
  const no = () => Promise.reject(new Error('The keychain did not open (-34018).')), b = await app(p, s.dir, { secret: { put: no, get: no } }); p.asked.length = 0;
  assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' }); assert.deepEqual(p.asked, []); await b.call('unlock', { password: PW }); assert.equal(await reads(b), 'mine'); await b.close();
});

test('a device that refuses to keep a key later guards the screen from then on, and no longer promises more', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.close(); p.able = false; p.key = 99; // as in a copy with another signature
  const b = await app(p, s.dir); assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' }); await b.call('unlock', { password: PW });
  assert.equal((await state(b)).face, 'screen'); const k = await kept(b); assert.equal(k.face, 'screen'); assert.equal(k.guard, undefined); assert.ok(k.inside.vk);
  for (let i = 0; i < 3; i++) { await b.call('lock'); p.asked.length = 0; assert.deepEqual(await b.call('face.open'), { yes: true }); assert.deepEqual(p.asked, ['ask']); } assert.equal(await reads(b), 'mine'); await b.close();
  const c = await app(p, s.dir); assert.deepEqual([(await state(c)).locked, (await state(c)).face], [true, 'screen']); assert.deepEqual(await c.call('face.open'), { yes: true }); await c.close();
});

test('a key store that keeps nothing at all never says that the password mends it', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.close(); p.able = false; p.key = 99;
  const no = () => Promise.reject(new Error('The keychain did not open (-34018).')), broken = { secret: { put: no, get: no } }, b = await app(p, s.dir, broken); assert.equal((await b.call('face.open')).why, 'gone'); await b.call('unlock', { password: PW });
  for (let i = 0; i < 2; i++) { await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: false, why: 'unkept' }); await b.call('unlock', { password: PW }); } assert.equal(await reads(b), 'mine'); await b.close();
  const c = await app(p, s.dir, broken); p.asked.length = 0; assert.deepEqual(await c.call('face.open'), { yes: false, why: 'unkept' }); assert.deepEqual(p.asked, []); await c.close();
  // It keeps things again: the password puts everything right.
  const d = await app(p, s.dir); await d.call('unlock', { password: PW }); await d.call('lock'); assert.deepEqual(await d.call('face.open'), { yes: true }); await d.close();
});

test('a device that cannot tie a key to its owner only guards the screen, and says so', async () => {
  const p = phone({ able: false }), s = await made(p); assert.deepEqual(await s.call('face.on'), { yes: true, bound: false }); assert.equal((await state(s)).face, 'screen'); await s.close();
  const b = await app(p, s.dir); assert.deepEqual([(await state(b)).locked, (await state(b)).face], [true, 'screen']); p.says = { yes: false, why: 'cancel' }; assert.deepEqual(await b.call('face.open'), { yes: false, why: 'cancel' });
  p.says = { yes: true }; assert.deepEqual(await b.call('face.open'), { yes: true }); assert.equal(await reads(b), 'mine'); await b.close();
  // It tried the key, said yes, and then refused to keep anything under it.
  const q = phone(); q.guard.seal = async () => { throw new Error('no'); }; const c = await made(q); assert.deepEqual(await c.call('face.on'), { yes: true, bound: false }); assert.ok((await kept(c)).inside.vk);
});

test('turning it off asks nothing and puts everything back', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); p.says = { yes: false, why: 'no' }; p.asked.length = 0; await s.call('face.off'); assert.deepEqual(p.asked, []); assert.equal(p.key, 0);
  const k = await kept(s); assert.ok(k.inside.vk); assert.equal(k.face, undefined); assert.equal(k.guard, undefined); await s.close(); const b = await app(p, s.dir); assert.equal((await state(b)).locked, false); assert.equal(await reads(b), 'mine'); await b.close();
});

test('what an older version kept still opens, and a locked one opens with the face as before', async () => {
  const p = phone(), s = await made(null); await s.close(); const b = await app(p, s.dir); assert.equal((await state(b)).locked, false); assert.equal((await state(b)).face, undefined); await b.call('lock'); await b.close();
  const c = await app(p, s.dir); assert.equal((await state(c)).locked, true); assert.deepEqual(await c.call('face.open'), { yes: true }); assert.equal(await reads(c), 'mine'); await c.close();
});

test('the password opens it while the host is away, and the sign-in there is not lost', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); const was = (await kept(s)).inside.session; await s.close();
  const b = await app(p, s.dir); await b.call('unlock', { password: PW }); assert.deepEqual((await kept(b)).inside.session, was); assert.ok(was); await b.close();
});

test('Google\'s part stays, whichever way the screen was opened', async () => {
  const p = phone(), s = await made(p); s.me.google = { refresh: 'long-lived', folder: 'f1' }; await s.call('face.on'); const k = await kept(s); assert.ok(!JSON.stringify(k.inside).includes('long-lived')); await s.close();
  const b = await app(p, s.dir); assert.equal((await state(b)).ways.linked, true); await b.call('unlock', { password: PW }); assert.equal(b.me.google.refresh, 'long-lived'); await b.call('lock'); assert.equal(b.me.google, undefined);
  assert.deepEqual(await b.call('face.open'), { yes: true }); assert.equal(b.me.google.refresh, 'long-lived'); await b.call('face.off'); assert.equal((await kept(b)).inside.google.refresh, 'long-lived'); await b.close();
});

test('a covered screen: the owner is asked, and the password is really checked', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); p.asked.length = 0;
  assert.deepEqual(await s.call('face.open'), { yes: true, why: undefined }); assert.deepEqual(p.asked, ['ask']); p.says = { yes: false, why: 'no' }; assert.equal((await s.call('face.open')).yes, false);
  await assert.rejects(s.call('face.password', { password: 'not it at all' }), /not the password/); await assert.rejects(s.call('face.password', {}), /./); assert.deepEqual(await s.call('face.password', { password: PW }), {});
});

test('signing out takes the key and the choice with it', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('signOut'); assert.equal(p.key, 0); assert.equal(await s.kv.get('me'), undefined);
  await s.call('signIn', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); assert.equal((await state(s)).face, undefined); assert.ok((await kept(s)).inside.vk);
});

test('a phone that lost both boxes takes the password once', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.close(); p.key = 0; // a copy on a new phone: neither box can be read there
  const b = await app(p, s.dir, { secret: { ...secret, get: async () => { throw new Error('The box did not open.'); } } }); assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' });
  await b.call('unlock', { password: PW }); p.asked.length = 0; await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: true }); assert.deepEqual(p.asked, ['open']); assert.equal(await reads(b), 'mine'); await b.close();
});

test('a yes at GitHub that comes while the screen is locked waits for open files', async () => {
  const g = await githubStandIn(), told = [], waits = [], until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((ok) => setTimeout(ok, 10)); assert.ok(f()); };
  const config = { githubClient: 'c', github: { api: g.base, uploads: g.base }, githubSite: { site: g.base, wait: () => new Promise((ok) => waits.push(ok)) } }, more = { config, emit: (n, v) => { if (n === 'place') told.push(v); } };
  try {
    const p = phone(), s = await made(p, more); await s.call('face.on');
    assert.equal((await s.call('place.code', {})).code, 'WDJB-MJHT'); await s.call('lock'); waits.shift()(); await until(() => g.s.repos.size === 1); await new Promise((ok) => setTimeout(ok, 50)); assert.deepEqual(told, []); assert.equal((await state(s)).locked, true);
    assert.deepEqual(await s.call('face.open'), { yes: true }); await until(() => told.length); assert.equal(told[0].ok, true); assert.deepEqual((await state(s)).places.map((x) => x.kind), ['github']); assert.ok(!(await state(s)).code);
    // A no waits as well, so that it is seen.
    g.s.answers.push({ error: 'access_denied' }); await s.call('place.code', {}); await s.call('lock'); waits.shift()(); await new Promise((ok) => setTimeout(ok, 100)); assert.equal(told.length, 1); await s.call('unlock', { password: PW }); await until(() => told.length === 2); assert.match(told[1].error.message, /You said no/);
    // Signing out while it waits calls it off, and the next account gets nothing of it.
    await s.call('place.code', {}); await s.call('lock'); waits.shift()(); await new Promise((ok) => setTimeout(ok, 100)); await s.call('signOut'); await s.call('create', { email: 'c@d.co', password: PW, host: { kind: 'device' } }); await new Promise((ok) => setTimeout(ok, 50)); assert.equal(told.length, 2); assert.deepEqual((await state(s)).places, []); await s.close();
  } finally { await g.close(); }
});

test('two savings at once make one key, and turning it off or signing out leaves none', async () => {
  const slow = (p) => { const was = p.guard.seal; p.seals = 0; p.guard.seal = async (x) => { p.seals++; await new Promise((ok) => setTimeout(ok, 150)); return was({ ...x, fresh: true }); }; return p; }; // as a phone that finds no key yet in either of two threads
  const p = slow(phone()), s = await made(p); const [r] = await Promise.all([s.call('face.on'), s.call('renameDevice', { name: 'Mine' })]); assert.deepEqual(r, { yes: true, bound: true }); assert.equal(p.seals, 1);
  await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: true }); assert.equal(await reads(s), 'mine'); await s.close();
  // The same after the phone lost its key and a new one is made.
  p.key = 99; p.seals = 0; const b = await app(p, s.dir); assert.equal((await b.call('face.open')).why, 'gone'); const opened = b.call('unlock', { password: PW }); while (!p.seals) await new Promise((ok) => setTimeout(ok, 5)); await Promise.all([opened, b.call('renameDevice', { name: 'Ours' })]); assert.equal(p.seals, 1);
  await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: true }); await b.close();
  for (const end of ['face.off', 'signOut']) { const q = slow(phone()), c = await made(q), on = c.call('face.on').catch(() => {}); while (!q.seals) await new Promise((ok) => setTimeout(ok, 5)); await c.call(end); await on; await new Promise((ok) => setTimeout(ok, 200)); assert.equal(q.key, 0, end); assert.equal((await state(c)).face, undefined); assert.equal((await c.kv.get('me'))?.guard, undefined); if (end === 'signOut') assert.equal(await c.kv.get('me'), undefined); }
});

test('the lock stops paused work and tells the page so before the next opening', async () => {
  const heard = [], p = phone(), s = await made(p, { emit: (n, v) => { if (n === 'work') heard.push(...v.map((w) => w.state)); if (n === 'state') heard.push(v.locked ? 'locked' : 'open'); } }); await s.call('face.on');
  const job = s.work.start('out', 'n.txt', async (hand) => { for (;;) { await hand.step({ done: 1, total: 2 }); await new Promise((ok) => setTimeout(ok, 5)); } }); job.ended.catch(() => {}); await new Promise((ok) => setTimeout(ok, 30)); await s.call('work.pause', { id: job.id }); await new Promise((ok) => setTimeout(ok, 50)); assert.equal(s.work.busy(), false);
  heard.length = 0; await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: true }); await new Promise((ok) => setTimeout(ok, 60)); assert.ok(heard.includes('stopped')); assert.ok(heard.lastIndexOf('stopped') < heard.lastIndexOf('open')); await s.close();
});
