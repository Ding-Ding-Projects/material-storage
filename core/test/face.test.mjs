// Opening with a face, a finger or the code of the device. The device here is a stand-in that keeps one key and asks
// nobody: each test says what its owner answers. What a real keychain does is tried on the phones themselves.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { createHost } from '../../host/src/server.js';
import { githubStandIn } from './github-stand-in.mjs';

const PW = 'three small boats at noon', cost = { ops: 2, mem: 64 << 20 }, open = [], dirs = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'ms-face-')); dirs.push(d); return d; };
after(async () => { for (const s of open) await s.close().catch(() => {}); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
/** A phone: `says` is what its owner answers next, `able` whether it can tie a key to that answer, `key` the key it holds. */
function phone(o = {}) {
  const p = { says: { yes: true }, able: true, key: 0, made: 0, asked: [], ...o }, ask = (what) => { p.asked.push(what); return p.says; };
  p.guard = {
    on: async () => { const r = ask('on'); if (!r.yes) return r; if (!p.able) return { yes: true, bound: false }; return { yes: true, bound: true }; }, // tried with a key of its own
    ask: async () => ask('ask'),
    seal: async ({ text, fresh }) => { if (!p.able) throw new Error('The keychain did not open.'); if (fresh || !p.key) { p.key = ++p.made; p.newFace = false; } return `${p.key}.${Buffer.from(text).toString('base64')}`; },
    open: async ({ box }) => { if (p.newFace) return { yes: false, why: 'new' }; const [k, t] = box.split('.'); if (Number(k) !== p.key) return { yes: false, why: 'gone' }; const r = ask('open'); return r.yes ? { yes: true, text: Buffer.from(t, 'base64').toString() } : r; },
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

test('changes nothing at a start: the files are open and nobody is asked, also after the app was ended or renewed', async () => {
  for (const able of [true, false]) {
    const p = phone({ able }), s = await made(p); await s.call('face.on'); const k = await kept(s); assert.ok(k.inside.vk); assert.equal(k.locked, false); await s.close(); p.asked.length = 0;
    for (let i = 0; i < 2; i++) { const b = await app(p, s.dir); assert.deepEqual([(await state(b)).locked, (await state(b)).face], [false, able ? 'bound' : 'screen']); assert.equal(await reads(b), 'mine'); await b.close(); } assert.deepEqual(p.asked, []);
  }
});

test('a screen that the person locked stays locked at the next start, without the vault key, and asks only when it is told to', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('lock'); const k = await kept(s); assert.equal(k.inside.vk, undefined); assert.ok(k.inside.session); assert.ok(k.guard); assert.equal(k.locked, true); await s.close();
  p.asked.length = 0; const b = await app(p, s.dir); assert.deepEqual([(await state(b)).locked, (await state(b)).face], [true, 'bound']); assert.deepEqual(p.asked, []); await assert.rejects(b.call('list'), /Sign in/);
  for (const why of ['no', 'cancel', 'many', 'none']) { p.says = { yes: false, why }; assert.deepEqual(await b.call('face.open'), { yes: false, why }); assert.equal((await state(b)).locked, true); }
  p.says = { yes: true }; assert.deepEqual(await b.call('face.open'), { yes: true }); assert.equal(await reads(b), 'mine'); assert.ok((await kept(b)).inside.vk);
  await b.call('lock'); await b.call('unlock', { password: PW }); assert.equal(await reads(b), 'mine'); assert.equal(p.made, 1); await b.close();
});

test('what the version before left behind the face waits for one press or the password, and then starts open', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); const k = await kept(s), { inside, ...m } = k; await s.close();
  await s.kv.set('me', { ...m, locked: false, secret: await secret.put(JSON.stringify({ session: inside.session })) }); p.asked.length = 0; // as it lay there: the key only behind the face
  const b = await app(p, s.dir); assert.equal((await state(b)).locked, true); assert.deepEqual(p.asked, []); assert.deepEqual(await b.call('face.open'), { yes: true }); await b.close();
  const c = await app(p, s.dir); assert.equal((await state(c)).locked, false); assert.equal(await reads(c), 'mine'); assert.deepEqual(p.asked, ['open']); await c.close();
});

test('closing waits for what is still being saved, so nothing is written behind the next start', async () => {
  let slow = 0; const s = await app(phone(), undefined, { secret: { ...secret, put: async (t) => { await new Promise((r) => setTimeout(r, slow)); return secret.put(t); } } });
  await s.call('create', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); slow = 200; const said = s.call('key.have', { yes: true }); await new Promise((r) => setTimeout(r, 30)); await s.close();
  const then = await kept(s); await said; await new Promise((r) => setTimeout(r, 500)); assert.deepEqual(await kept(s), then);
});

test('a phone that lost the key takes the password once, then has a new one without a question', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('lock'); await s.close(); p.key = 99;
  const b = await app(p, s.dir); p.asked.length = 0; assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' }); assert.equal((await state(b)).locked, true);
  await b.call('unlock', { password: PW }); assert.deepEqual(p.asked, []); assert.equal(await reads(b), 'mine'); await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: true }); await b.call('lock'); await b.close();
  const c = await app(p, s.dir); assert.deepEqual(await c.call('face.open'), { yes: true }); assert.equal(await reads(c), 'mine'); await c.close();
});

test('a keychain that refuses everything still leaves the password', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('lock'); await s.close(); p.able = false; p.key = 99;
  const no = () => Promise.reject(new Error('The keychain did not open (-34018).')), b = await app(p, s.dir, { secret: { put: no, get: no } }); p.asked.length = 0;
  assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' }); assert.deepEqual(p.asked, []); await b.call('unlock', { password: PW }); assert.equal(await reads(b), 'mine'); await b.close();
});

test('a device that refuses to keep a key later guards the screen from then on, and no longer promises more', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('lock'); await s.close(); p.able = false; p.key = 99; // as in a copy with another signature
  const b = await app(p, s.dir); assert.deepEqual(await b.call('face.open'), { yes: false, why: 'gone' }); await b.call('unlock', { password: PW });
  assert.equal((await state(b)).face, 'screen'); const k = await kept(b); assert.equal(k.face, 'screen'); assert.equal(k.guard, undefined); assert.ok(k.inside.vk);
  for (let i = 0; i < 3; i++) { await b.call('lock'); p.asked.length = 0; assert.deepEqual(await b.call('face.open'), { yes: true }); assert.deepEqual(p.asked, ['ask']); } assert.equal(await reads(b), 'mine'); await b.call('lock'); await b.close();
  const c = await app(p, s.dir); assert.deepEqual([(await state(c)).locked, (await state(c)).face], [true, 'screen']); assert.deepEqual(await c.call('face.open'), { yes: true }); await c.close();
});

test('a key store that keeps nothing at all never says that the password mends it', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('lock'); await s.close(); p.able = false; p.key = 99;
  const no = () => Promise.reject(new Error('The keychain did not open (-34018).')), broken = { secret: { put: no, get: no } }, b = await app(p, s.dir, broken); assert.equal((await b.call('face.open')).why, 'gone'); await b.call('unlock', { password: PW });
  for (let i = 0; i < 2; i++) { await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: false, why: 'unkept' }); await b.call('unlock', { password: PW }); } assert.equal(await reads(b), 'mine'); await b.call('lock'); await b.close();
  const c = await app(p, s.dir, broken); p.asked.length = 0; assert.deepEqual(await c.call('face.open'), { yes: false, why: 'unkept' }); assert.deepEqual(p.asked, []); await c.close();
  // It keeps things again: the password puts everything right.
  const d = await app(p, s.dir); await d.call('unlock', { password: PW }); await d.call('lock'); assert.deepEqual(await d.call('face.open'), { yes: true }); await d.close();
});

test('a device that cannot tie a key to its owner only guards the screen, and says so', async () => {
  const p = phone({ able: false }), s = await made(p); assert.deepEqual(await s.call('face.on'), { yes: true, bound: false }); assert.equal((await state(s)).face, 'screen'); await s.call('lock'); await s.close();
  const b = await app(p, s.dir); assert.deepEqual([(await state(b)).locked, (await state(b)).face], [true, 'screen']); p.says = { yes: false, why: 'cancel' }; assert.deepEqual(await b.call('face.open'), { yes: false, why: 'cancel' });
  p.says = { yes: true }; assert.deepEqual(await b.call('face.open'), { yes: true }); assert.equal(await reads(b), 'mine'); await b.close();
  // It tried the key, said yes, and then refused to keep anything under it.
  const q = phone(); q.guard.seal = async () => { throw new Error('no'); }; const c = await made(q); assert.deepEqual(await c.call('face.on'), { yes: true, bound: false }); assert.ok((await kept(c)).inside.vk);
});

test('turning it off asks nothing and puts everything back', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); p.says = { yes: false, why: 'no' }; p.asked.length = 0; await s.call('face.off'); assert.deepEqual(p.asked, []); assert.equal(p.key, 0);
  const k = await kept(s); assert.ok(k.inside.vk); assert.equal(k.face, undefined); assert.equal(k.guard, undefined); await s.close(); const b = await app(p, s.dir); assert.equal((await state(b)).locked, false); assert.equal(await reads(b), 'mine'); await b.close();
});

test('what an older version kept still opens, and a locked one opens with its password, because nobody turned the face on', async () => {
  const p = phone(), s = await made(null); await s.close(); const b = await app(p, s.dir); assert.equal((await state(b)).locked, false); assert.equal((await state(b)).face, undefined); await b.call('lock'); await b.close();
  const c = await app(p, s.dir); assert.equal((await state(c)).locked, true); assert.deepEqual(await c.call('face.open'), { yes: false, why: 'off' }); assert.deepEqual(p.asked, []); await c.call('unlock', { password: PW }); assert.equal(await reads(c), 'mine'); await c.close();
});

test('a face that was never turned on, or was turned off, opens nothing and is not asked', async () => {
  const p = phone(), s = await made(p); await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: false, why: 'off' }); assert.equal((await state(s)).locked, true); await s.call('unlock', { password: PW });
  await s.call('face.on'); await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: true }); await s.call('face.off'); p.asked.length = 0; await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: false, why: 'off' }); assert.equal((await state(s)).locked, true); assert.deepEqual(p.asked, []); await s.call('unlock', { password: PW }); await s.close();
});

test('the password opens it while the host is away, and the sign-in there is not lost', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); const was = (await kept(s)).inside.session; await s.close();
  const b = await app(p, s.dir); await b.call('unlock', { password: PW }); assert.deepEqual((await kept(b)).inside.session, was); assert.ok(was); await b.close();
});

test('Google\'s part stays, whichever way the screen was opened', async () => {
  const p = phone(), s = await made(p); s.me.google = { refresh: 'long-lived', folder: 'f1' }; await s.call('face.on'); await s.call('lock'); const k = await kept(s); assert.ok(!JSON.stringify(k.inside).includes('long-lived')); assert.equal((await state(s)).ways.linked, true); await s.close();
  const b = await app(p, s.dir); assert.equal((await state(b)).ways.linked, true); await b.call('unlock', { password: PW }); assert.equal(b.me.google.refresh, 'long-lived'); await b.call('lock'); assert.equal(b.me.google, undefined);
  assert.deepEqual(await b.call('face.open'), { yes: true }); assert.equal(b.me.google.refresh, 'long-lived'); await b.call('face.off'); assert.equal((await kept(b)).inside.google.refresh, 'long-lived'); await b.close();
});

test('a covered screen: the owner is asked, and the password is really checked', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); p.asked.length = 0;
  assert.deepEqual(await s.call('face.open'), { yes: true, why: undefined }); assert.deepEqual(p.asked, ['ask']); p.says = { yes: false, why: 'no' }; assert.equal((await s.call('face.open')).yes, false);
  await assert.rejects(s.call('face.password', { password: 'not it at all' }), /not the password/); await assert.rejects(s.call('face.password', {}), /./); assert.deepEqual(await s.call('face.password', { password: PW }), {});
});

/** What waits here and is at no storage place yet. */
const SAM = { email: 'sam@b.co', password: PW };
async function atOwnHost(p, more) { const h = await createHost({ dir: tmp() }), { port } = await h.listen(0, '127.0.0.1'), host = { kind: 'own', base: `http://127.0.0.1:${port}` }; open.push(h); const s = await app(p, undefined, more), { sheet } = await s.call('create', { ...SAM, host }); await s.call('write', { name: 'n.txt', text: 'mine' }); await s.call('sync'); await s.call('place.off', { id: (await state(s)).places[0].id, off: true }); await s.call('write', { name: 'late.txt', text: 'not sent yet' }); return { h, host, s, sheet }; }
const late = async (s) => Buffer.from(await s.call('read', { id: s.vault.find('late.txt') })).toString();
/** Everything that this device keeps of the app, as text. */
const lying = async (s) => JSON.stringify([await s.kv.get('me'), await s.kv.get('kept')]);

test('signing out with a face closes the files, keeps no open key, and the face brings everything back', async () => {
  for (const from of ['open', 'locked']) {
    const p = phone(), { s, host } = await atOwnHost(p); await s.call('face.on'); const vk = (await kept(s)).inside.vk, { token } = s.me.session; if (from === 'locked') await s.call('lock');
    await s.call('signOut'); const st = await state(s); assert.equal(st.signedIn, false); assert.deepEqual(st.kept.map(({ vault, ...k }) => k), [{ email: 'sam@b.co', host, face: 'bound', why: undefined }]); await assert.rejects(s.call('list'), /Sign in/); assert.equal(s.me, null); assert.equal(s.vault, null);
    assert.equal(await s.kv.get('me'), undefined); const l = await lying(s); assert.ok(!l.includes(vk)); assert.ok(!l.includes(token)); assert.ok(!('secret' in (await s.kv.get('kept'))[0])); await s.close();
    // Still signed out at the next start, and nobody is asked by the engine itself.
    p.asked.length = 0; const b = await app(p, s.dir); assert.equal((await state(b)).signedIn, false); assert.equal((await state(b)).kept.length, 1); assert.deepEqual(p.asked, []);
    for (const why of ['no', 'cancel', 'many', 'none']) { p.says = { yes: false, why }; assert.deepEqual(await b.call('kept.open'), { yes: false, why }); assert.equal((await state(b)).signedIn, false); }
    p.says = { yes: true }; assert.deepEqual(await b.call('kept.open'), { yes: true }); assert.equal(await late(b), 'not sent yet'); assert.equal((await state(b)).face, 'bound'); assert.equal(await b.kv.get('kept'), undefined);
    // What waited goes out now, with the sign-in from before.
    await b.call('place.off', { id: (await state(b)).places[0].id, off: false }); assert.deepEqual((await b.call('sync')).errors, []); assert.equal((await state(b)).standing.waiting, 0); await b.close();
    const c = await app(p, s.dir); assert.equal((await state(c)).locked, false); assert.equal(await late(c), 'not sent yet'); await c.close();
  }
});

test('signing out and forgetting takes the sealed key and the files too, and without a face nothing changed', async () => {
  for (const face of [true, false]) {
    const p = phone(), { s } = await atOwnHost(p), v = s.me.vault; if (face) await s.call('face.on'); await s.call('signOut', face ? { forget: true } : {}); assert.equal(p.key, 0); assert.equal(await s.kv.get('me'), undefined); assert.equal(await s.kv.get('kept'), undefined); assert.deepEqual((await state(s)).kept, []);
    assert.equal((await (await nodePlatform({ dir: s.dir, secret }).parts(v)).list()).size, 0); await s.close();
  }
  const p = phone(), s = await made(p); await s.call('signOut'); await s.call('signIn', { email: 'a@b.co', password: PW, host: { kind: 'device' } }); assert.equal((await state(s)).face, undefined); assert.equal(await reads(s), 'mine');
  // Forgotten later, from the screen where it waits.
  await s.call('face.on'); await s.call('signOut'); assert.ok(p.key); await s.call('kept.forget'); assert.equal(p.key, 0); assert.deepEqual((await state(s)).kept, []); await assert.rejects(s.call('kept.open'), /not on this device/);
});

test('the password and the recovery key open what was signed out, also while the host is away', async () => {
  const p = phone(), { s, h, host, sheet } = await atOwnHost(p); await s.call('face.on'); await s.call('signOut'); p.says = { yes: false, why: 'no' };
  await assert.rejects(s.call('kept.password', { password: 'not it at all' }), /not the password/); await s.call('kept.password', { password: PW }); assert.equal(await late(s), 'not sent yet'); assert.equal((await state(s)).face, 'bound'); assert.equal(p.made, 1);
  await s.call('signOut'); await s.call('recover', { email: SAM.email, sheet, password: 'four green kites at noon', host }); assert.equal(await late(s), 'not sent yet'); assert.equal(await s.kv.get('kept'), undefined);
  await s.call('signOut'); await s.call('signIn', { ...SAM, password: 'four green kites at noon', host }); assert.equal(await late(s), 'not sent yet'); assert.equal((await state(s)).face, 'bound');
  await s.call('signOut'); await h.close(); await assert.rejects(s.call('kept.password', { password: 'not it at all' }), /not the password/); await s.call('kept.password', { password: 'four green kites at noon' }); assert.equal(await late(s), 'not sent yet'); assert.ok(s.me.session.token); await s.call('signOut');
  p.says = { yes: true }; assert.deepEqual(await s.call('kept.open'), { yes: true }); assert.equal(await late(s), 'not sent yet'); assert.equal(s.me.hostId, (await s.kv.get('me')).hostId); assert.ok(s.me.hostId); await s.close();
});

test('another account can be used meanwhile, and takes nothing away from the one that waits', async () => {
  const p = phone(), { s } = await atOwnHost(p); await s.call('face.on'); await s.call('signOut'); await s.call('create', { email: 'c@d.co', password: PW, host: { kind: 'device' } }); assert.equal((await state(s)).face, undefined); assert.equal(s.vault.find('late.txt'), null);
  await s.call('write', { name: 'n.txt', text: 'hers' }); await s.call('face.on'); await s.call('face.off'); assert.ok(p.key); await s.call('face.on'); await s.call('signOut'); const l = (await state(s)).kept; assert.deepEqual(l.map((x) => x.email), ['c@d.co', 'sam@b.co']);
  assert.deepEqual(await s.call('kept.open', { vault: l[1].vault }), { yes: true }); assert.equal(await late(s), 'not sent yet'); await s.call('signOut', { forget: true }); assert.ok(p.key); assert.deepEqual(await s.call('kept.open'), { yes: true }); assert.equal(await reads(s), 'hers'); await s.close();
});

test('a changed password ends at the password, and neither the face nor the old password opens anything', async () => {
  const NEW = 'four green kites at noon', p = phone(), { s, host } = await atOwnHost(p); await s.call('face.on'); const other = await app(null); await other.call('signIn', { ...SAM, host });
  for (const way of ['signOut', 'lock']) {
    const old = way === 'signOut' ? PW : NEW, now = way === 'signOut' ? NEW : 'five brown owls at dusk', op = way === 'signOut' ? 'kept.open' : 'face.open', type = way === 'signOut' ? 'kept.password' : 'unlock', shut = async () => { const x = await state(s); return !x.signedIn || x.locked; };
    await s.call(way); await other.call('changePassword', { old, password: now }); assert.deepEqual(await s.call(op), { yes: false, why: 'signin' }); assert.ok(await shut()); p.asked.length = 0; assert.deepEqual(await s.call(op), { yes: false, why: 'signin' }); assert.deepEqual(p.asked, []);
    await assert.rejects(s.call(type, { password: old }), /not the password/); assert.ok(await shut()); await s.call(type, { password: now }); assert.equal(await late(s), 'not sent yet'); await s.call(way); assert.deepEqual(await s.call(op), { yes: true }); assert.equal(await late(s), 'not sent yet');
  } await s.close();
});

test('an account that is gone at its host keeps its files shut for the face, and the recovery key gives them back', async () => {
  const p = phone(), { s, sheet, host } = await atOwnHost(p); await s.call('face.on'); await s.call('signOut'); const k = (await s.kv.get('kept'))[0], h2 = await createHost({ dir: tmp() }), { port } = await h2.listen(0, '127.0.0.1'); open.push(h2); await s.close();
  await s.kv.set('kept', [{ ...k, host: { kind: 'own', base: `http://127.0.0.1:${port}` } }]); // a host that has no such account
  const b = await app(p, s.dir); assert.deepEqual(await b.call('kept.open'), { yes: false, why: 'signin' }); assert.equal((await state(b)).signedIn, false); await assert.rejects(b.call('recover', { email: SAM.email, sheet: sheet.replace(/^\w{4}/, 'aaaa'), password: PW, host })); assert.equal((await state(b)).signedIn, false);
  await b.call('recover', { email: SAM.email, sheet, password: 'four green kites at noon', host: { kind: 'own', base: `http://127.0.0.1:${port}` } }); assert.equal(await late(b), 'not sent yet'); assert.equal((await state(b)).host.kind, 'device'); await b.close();
});

test('a host that only refused this device does not shut the person out while it is away: the password opens what is here', async () => {
  for (const way of ['signOut', 'lock']) {
    const p = phone(), { s, h } = await atOwnHost(p), [open1, type] = way === 'signOut' ? ['kept.open', 'kept.password'] : ['face.open', 'unlock'], shut = async () => { const x = await state(s); return !x.signedIn || x.locked; }; await s.call('face.on');
    s.me.session = { ...s.me.session, token: 'not one of ours' }; await s.call(way); assert.deepEqual(await s.call(open1), { yes: false, why: 'signin' }); assert.ok(await shut()); await h.close(); p.asked.length = 0;
    assert.deepEqual(await s.call(open1), { yes: false, why: 'signin' }, 'the face still opens nothing'); assert.deepEqual(p.asked, []); await assert.rejects(s.call(type, { password: 'not it at all' }), /not the password/); assert.ok(await shut());
    await s.call(type, { password: PW }); assert.equal(await shut(), false); assert.equal(await late(s), 'not sent yet'); await s.close();
  }
});

test('a host that showed another password is asked for it: while it is away the old one opens nothing', async () => {
  const p = phone(), { s, h } = await atOwnHost(p); await s.call('face.on'); await s.call('lock'); const { record } = s.me; s.me.host.load = async () => ({ ...record, rev: record.rev + 1, slots: { ...record.slots, password: 'another' } });
  assert.deepEqual(await s.call('face.open'), { yes: false, why: 'changed' }); await h.close(); await assert.rejects(s.call('unlock', { password: PW }), { code: 'offline' }); assert.equal((await state(s)).locked, true); await s.close();
});

test('new faces, a lost key and a phone that keeps nothing end at the password with their reason', async () => {
  for (const [why, turn] of [['new', (p) => { p.newFace = true; }], ['gone', (p) => { p.key = 99; }]]) {
    const p = phone(), s = await made(p); await s.call('face.on'); await s.call('signOut'); turn(p); assert.deepEqual(await s.call('kept.open'), { yes: false, why }); assert.equal((await state(s)).signedIn, false); assert.equal((await state(s)).kept[0].why, why); await s.close();
    const b = await app(p, s.dir); assert.equal((await state(b)).kept[0].why, why); await b.call('kept.password', { password: PW }); assert.equal(await reads(b), 'mine'); await b.call('signOut'); assert.deepEqual(await b.call('kept.open'), { yes: true }); await b.call('lock'); turn(p); assert.deepEqual(await b.call('face.open'), { yes: false, why }); assert.equal((await state(b)).locked, true); await b.call('unlock', { password: PW }); await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: true }); await b.close();
  }
  const p = phone({ able: false }), no = () => Promise.reject(new Error('The keychain did not open (-34018).')), s = await made(p, { secret: { put: no, get: no } }); await s.call('face.on'); await s.call('signOut'); p.asked.length = 0; assert.deepEqual(await s.call('kept.open'), { yes: false, why: 'unkept' }); assert.deepEqual(p.asked, []); await s.call('kept.password', { password: PW }); assert.equal(await reads(s), 'mine'); await s.close();
});

test('a phone that cannot tie a key to its owner asks him before a signed out account opens', async () => {
  const p = phone({ able: false }), s = await made(p); await s.call('face.on'); await s.call('signOut'); assert.equal((await state(s)).kept[0].face, 'screen'); p.says = { yes: false, why: 'cancel' }; assert.deepEqual(await s.call('kept.open'), { yes: false, why: 'cancel' }); assert.equal((await state(s)).signedIn, false); p.says = { yes: true }; assert.deepEqual(await s.call('kept.open'), { yes: true }); assert.equal(await reads(s), 'mine'); await s.close();
});

test('without room to put the account away nobody is signed out, and a sign-out that was cut off is finished at the next start', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); const { kv } = nodePlatform({ dir: s.dir, secret }); await s.close();
  const b = await app(p, s.dir, { kv: { ...kv, set: async (k, v) => { if (k === 'kept') throw new Error('This device has no room left for the app.'); return kv.set(k, v); } } }); await assert.rejects(b.call('signOut'), /no room left/); assert.equal((await state(b)).signedIn, true); assert.equal(await reads(b), 'mine'); await b.close();
  const c = await app(p, s.dir), me = await c.kv.get('me'); await c.call('signOut'); await c.close(); await c.kv.set('me', me); const d = await app(p, s.dir); assert.equal((await state(d)).signedIn, false); assert.equal(await d.kv.get('me'), undefined); assert.deepEqual(await d.call('kept.open'), { yes: true }); await d.close();
});

test('a phone that lost both boxes takes the password once', async () => {
  const p = phone(), s = await made(p); await s.call('face.on'); await s.call('lock'); await s.close(); p.key = 0; // a copy on a new phone: neither box can be read there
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
  await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: true }); assert.equal(await reads(s), 'mine'); await s.call('lock'); await s.close();
  // The same after the phone lost its key and a new one is made.
  p.key = 99; p.seals = 0; const b = await app(p, s.dir); assert.equal((await b.call('face.open')).why, 'gone'); const opened = b.call('unlock', { password: PW }); while (!p.seals) await new Promise((ok) => setTimeout(ok, 5)); await Promise.all([opened, b.call('renameDevice', { name: 'Ours' })]); assert.equal(p.seals, 1);
  await b.call('lock'); assert.deepEqual(await b.call('face.open'), { yes: true }); await b.close();
  for (const end of ['face.off', 'signOut']) { const q = slow(phone()), c = await made(q), on = c.call('face.on').catch(() => {}); while (!q.seals) await new Promise((ok) => setTimeout(ok, 5)); await c.call(end, { forget: true }); await on; await new Promise((ok) => setTimeout(ok, 200)); assert.equal(q.key, 0, end); assert.equal((await state(c)).face, undefined); assert.equal((await c.kv.get('me'))?.guard, undefined); if (end === 'signOut') assert.equal(await c.kv.get('me'), undefined); }
});

test('the lock stops paused work and tells the page so before the next opening', async () => {
  const heard = [], p = phone(), s = await made(p, { emit: (n, v) => { if (n === 'work') heard.push(...v.map((w) => w.state)); if (n === 'state') heard.push(v.locked ? 'locked' : 'open'); } }); await s.call('face.on');
  const job = s.work.start('out', 'n.txt', async (hand) => { for (;;) { await hand.step({ done: 1, total: 2 }); await new Promise((ok) => setTimeout(ok, 5)); } }); job.ended.catch(() => {}); await new Promise((ok) => setTimeout(ok, 30)); await s.call('work.pause', { id: job.id }); await new Promise((ok) => setTimeout(ok, 50)); assert.equal(s.work.busy(), false);
  heard.length = 0; await s.call('lock'); assert.deepEqual(await s.call('face.open'), { yes: true }); for (let i = 0; i < 300 && !(heard.includes('stopped') && heard.lastIndexOf('open') > heard.lastIndexOf('locked')); i++) await new Promise((ok) => setTimeout(ok, 10)); assert.ok(heard.includes('stopped')); assert.ok(heard.lastIndexOf('stopped') < heard.lastIndexOf('open')); await s.close();
});
