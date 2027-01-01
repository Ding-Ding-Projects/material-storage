import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linkOf, openBundle, partsOf, planBundle } from '../../core/src/share.js';
import { createShareServer } from '../server.mjs';
import { RULES } from '../grandma.mjs';
import { folderStore } from '../store.mjs';

const CUT = 65528, bytes = (n, k) => Buffer.from(Array.from({ length: n }, (_, i) => (i * k) & 255)), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const file = (name, b) => ({ path: [name], size: b.length, mtime: 1, read: async (x, y) => b.subarray(x, y) }), A = bytes(150_000, 3), B = bytes(400_000, 7);
const open = []; after(async () => { for (const x of open) try { await x.stop(); } catch {} }); // a test that fails must not keep the run open
async function shop(o = {}) {
  const s = planBundle({ title: 'Shop', files: [file('a.bin', A), file('b.bin', B)] }, { cut: CUT }); let t = o.t ?? Date.now(), ended = 0;
  const server = createShareServer({ page: '<p>page</p>', list: s.id, until: t + 6 * 3_600_000, now: () => t, whole: true, have: s.size, read: async (n, a, b) => (await s.part(n)).subarray(a, b), who: (q) => q.headers['x-me'] ?? 'me', onEnd: () => { ended++; }, ...(typeof o.more === 'function' ? o.more(s) : o.more) }); open.push(server); const port = await server.listen(), at = `http://127.0.0.1:${port}/`;
  const ask = async (path, body, method, me) => { const r = await fetch(at + path, { method: method ?? (body ? 'POST' : 'GET'), body: body && JSON.stringify(body), headers: { ...(me ? { 'x-me': me } : {}) } }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  return { s, server, at, ask, link: linkOf({ where: { s: 1 }, id: s.id, key: s.key }, at), move: (ms) => { t += ms; }, ended: () => ended };
}
const all = async (it) => { const l = []; for await (const c of it) l.push(c); return Buffer.concat(l); };

test('the page, the list and the files come through the door, and nothing else does', async () => {
  const x = await shop(); const b = await openBundle(x.link); assert.deepEqual(await all(b.files[1].stream()), B); assert.equal(await (await fetch(x.at)).text(), '<p>page</p>');
  for (const p of ['p/../../etc/passwd', 'p/%2e%2e%2fx.bin', `p/s${'a'.repeat(26)}.bin`, 'p/', 'api', 'package.json', '.git/config', 'api/orders/x']) assert.ok([400, 404].includes((await fetch(x.at + p)).status), p);
  // What the server sees never holds the key or a name.
  const seen = JSON.stringify(x.server.status()) + JSON.stringify(await x.ask('api/share')); for (const w of [x.s.key, 'a.bin', 'Shop']) assert.ok(!seen.includes(w)); await x.server.stop();
});
test('two shares side by side: neither gives away the other, and stopping one leaves the other', async () => {
  const x = await shop(), y = await shop(), n = partsOf({ ...x.s, key: x.s.key })[1]; assert.equal((await fetch(`${x.at}p/${n}.bin`)).status, 200); assert.equal((await fetch(`${y.at}p/${n}.bin`)).status, 404);
  const o = await x.ask('api/orders', { parts: [n] }); assert.equal(o.status, 201); assert.equal((await y.ask(`api/orders/${o.id}`)).status, 404); await x.server.stop(); await assert.rejects(fetch(x.at)); assert.equal((await fetch(y.at)).status, 200); await y.server.stop();
});
test('it ends by itself: no new orders or downloads, what is running may finish, then everything is gone', async () => {
  const x = await shop({ more: { speed: 400_000 } }), n = partsOf(x.s)[2], o = await x.ask('api/orders', { parts: [n] });
  const slow = await shop({ more: (s) => ({ whole: false, read: async (name, a, b) => { const p = (await s.part(name)).subarray(a, b); return (async function* () { yield p.subarray(0, 1000); await sleep(1600); yield p.subarray(1000); })(); } }) });
  const run = await fetch(`${slow.at}p/${partsOf(slow.s)[1]}.bin`); slow.move(6 * 3_600_000 + 1); assert.equal((await slow.ask('api/share')).status, 410); assert.equal((await slow.ask('api/orders', { parts: [n] })).status, 410); assert.equal((await run.arrayBuffer()).byteLength, slow.s.size(partsOf(slow.s)[1])); await sleep(1300); assert.equal(slow.ended(), 1); await assert.rejects(fetch(slow.at));
  x.move(5 * 3_600_000); assert.ok(x.server.extend(x.server.until + 3_600_000)); x.move(1.5 * 3_600_000); assert.equal((await x.ask(`api/orders/${o.id}`)).status, 200, 'an order lives on when the share does'); x.move(3_600_000); await sleep(1200); assert.equal(x.ended(), 1); assert.equal(x.server.extend(1e15), false, 'what has ended stays ended');
});
test('it stays open while an order is still being collected, for that order only and not for ever', async () => {
  const x = await shop(), n = partsOf(x.s), get = (i, me) => fetch(`${x.at}p/${n[i]}.bin`, { headers: me ? { 'x-me': me } : {} }).then(async (r) => { await r.arrayBuffer(); return r.status; }), MIN = 60_000, end = x.server.until, o = await x.ask('api/orders', { parts: n.slice(1, 4) });
  await get(1); assert.equal(x.server.until, end, 'nothing changes long before the end'); x.move(6 * 60 * MIN - 5 * MIN); await get(1, 'someone else'); await get(6); assert.equal(x.server.until, end, 'only a part of an own order counts');
  await get(2); assert.equal(x.server.until, end + 10 * MIN); x.move(10 * MIN); assert.equal((await x.ask(`api/orders/${o.id}`)).until, end + 10 * MIN, 'the order lives on too'); await get(3); assert.equal(x.server.until, end + 20 * MIN);
  for (let i = 0; i < 8; i++) { x.move(10 * MIN); if (await get(3).catch(() => 0) !== 200) break; } assert.ok(x.server.until <= end + 45 * MIN, 'the same part does not keep it open for ever'); x.move(20 * MIN); await sleep(1200); assert.equal(x.ended(), 1);
});
test('orders from after the chosen end do not keep it open, and a long order from before it does', async () => {
  const MIN = 60_000, x = await shop(), n = partsOf(x.s), end = x.server.until, get = (y, i) => fetch(`${y.at}p/${n[i] ?? partsOf(y.s)[i]}.bin`).then(async (r) => { await r.arrayBuffer(); return r.status; });
  await x.ask('api/orders', { parts: [n[1]] }); x.move(6 * 60 * MIN - MIN); await get(x, 1); assert.equal(x.server.until, end + 14 * MIN); let last = x.server.until;
  for (let i = 0; i < 12; i++) { x.move(5 * MIN); const o = await x.ask('api/orders', { parts: [n[2]] }).catch(() => ({})); if (o.status !== 201) break; await get(x, 2); last = x.server.until; } assert.equal(last, end + 14 * MIN, 'a new order each time does not help'); x.move(60 * MIN); await sleep(1200); assert.equal(x.ended(), 1);
  // Longer than the six hours of one order: what is still being fetched keeps its order.
  const y = await shop(), m = partsOf(y.s), read = (i) => fetch(`${y.at}p/${m[i]}.bin`).then((r) => r.arrayBuffer()); y.server.extend(y.server.until + 18 * 60 * MIN); const o = await y.ask('api/orders', { parts: m.slice(1, 5) });
  y.move(6 * 60 * MIN - 5 * MIN); await read(1); y.move(10 * MIN); assert.equal((await y.ask(`api/orders/${o.id}`)).status, 200); await y.server.stop();
});
test('waiting for a storage place is not counted as work, and parts are made side by side', async () => {
  let at = 0, most = 0, done = 0; const x = await shop({ more: (s) => ({ cores: 0.25, work: () => done, read: async (n, a, b) => { most = Math.max(most, ++at); await sleep(150); done += 5; at--; return (await s.part(n)).subarray(a, b); } }) }), n = partsOf(x.s).slice(1), t = performance.now();
  await Promise.all(n.slice(0, 6).map(async (k) => (await fetch(`${x.at}p/${k}.bin`)).arrayBuffer())); const took = performance.now() - t; assert.ok(took < 1500, `six parts took ${Math.round(took)} ms`); assert.equal(most, 3); await x.server.stop();
  let busy = 0; const y = await shop({ more: (s) => ({ cores: 0.25, work: () => busy, read: async (k, a, b) => { await sleep(60); busy += 60; return (await s.part(k)).subarray(a, b); } }) }), t2 = performance.now(), m = partsOf(y.s).slice(1); for (const k of m.slice(0, 4)) await (await fetch(`${y.at}p/${k}.bin`)).arrayBuffer(); assert.ok(performance.now() - t2 > 4 * 60 + 3 * 150, 'real work is still held to its share'); await y.server.stop();
});
test('asking for more time: one question at a time, and the visitor sees the answer', async () => {
  const x = await shop(), o = await x.ask('api/orders', { parts: [x.s.id] }), p = `api/orders/${o.id}`; assert.equal((await x.ask(`${p}/time`, { hours: 6 })).ask.hours, 6); assert.equal((await x.ask(`${p}/time`, { hours: 1 })).status, 409);
  assert.deepEqual(x.server.status().asks.map((a) => [a.number, a.hours]), [[o.number, 6]]); const was = x.server.until; assert.ok(x.server.answer(o.number, was + 6 * 3_600_000)); assert.equal((await x.ask(p)).ask.said, 'yes'); assert.equal(x.server.until, was + 6 * 3_600_000);
  await x.ask(`${p}/time`, { hours: 1 }); x.server.answer(o.number, null); assert.equal((await x.ask(p)).ask.said, 'no'); assert.equal((await x.ask(`${p}/time`, { hours: 1 })).status, 429); await x.server.stop();
});
test('parts that lie at GitHub or Docker Hub are collected for an order, the first place first, and after a restart too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-')), log = []; let limit = 1, saved; const make = (s) => { const names = partsOf(s), far = new Map(names.slice(1).map((n, i) => [n, { size: s.size(n), from: [{ url: `https://github.example/${n}` }, ...(i ? [] : [{ registry: 'https://hub.example', repo: 'a/b', digest: 'd' }])] }]));
    const box = new Map(); return { have: (n) => (n === s.id ? s.size(n) : undefined), far, store: folderStore(dir, 10e6), whole: false, saved, save: (x) => { saved = structuredClone(x); }, fetch: async (u, o = {}) => { u = String(u); log.push(u); if (u.includes('github') && u.endsWith(names[1])) return new Response('', { status: 404 }); if (u.includes('github') && limit-- > 0) return new Response('', { status: 429, headers: { 'retry-after': '1' } }); if (u.startsWith('https://hub') && !o.headers?.authorization) return new Response('', { status: 401, headers: { 'www-authenticate': 'Bearer realm="https://auth.example/token",service="hub"' } }); if (u.includes('auth')) return Response.json({ token: 't' }); const n = u.startsWith('https://hub') ? names[1] : u.split('/').at(-1); if (!box.has(n)) box.set(n, await s.part(n)); return new Response(box.get(n)); } }; };
  const x = await shop({ more: make }), parts = partsOf(x.s), o = await x.ask('api/orders', { parts: [...parts, 'nonsense'] }); assert.equal(o.status, 201); let v; for (let i = 0; i < 80 && !(v?.done >= v?.total && v); i++) { await sleep(100); v = await x.ask(`api/orders/${o.id}`); } assert.equal(v.ready.length, parts.length); assert.ok(log.some((u) => u.startsWith('https://hub')), 'goes on to the second place'); assert.equal(log.filter((u) => u.includes('auth')).length, 1);
  const b = await openBundle(x.link); assert.deepEqual(await all(b.files[0].stream()), A); assert.ok(saved.orders.length === 1); assert.ok(readdirSync(dir).length >= parts.length - 1);
  const again = createShareServer({ page: '', list: x.s.id, until: x.server.until, ...make(x.s) }), p = await again.listen(), w = await (await fetch(`http://127.0.0.1:${p}/api/orders/${o.id}`)).json(); assert.equal(w.number, o.number); assert.equal(w.done, w.total, 'nothing is collected twice'); await again.stop();
  await x.ask(`api/orders/${o.id}`, undefined, 'DELETE'); assert.equal(readdirSync(dir).length, 0, 'an order that is taken back leaves nothing'); await x.server.stop(); rmSync(dir, { recursive: true });
});
test('what does not fit is made in portions, and one visitor cannot fill the disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'share-')), x = await shop({ more: (s) => ({ have: (n) => (n === s.id ? 1 : undefined), far: new Map(partsOf(s).slice(1).map((n) => [n, { size: s.size(n), from: [{ url: `https://g/${n}` }] }])), store: folderStore(dir, 250_000), fetch: async (u) => new Response(await s.part(String(u).split('/').at(-1))) }) });
  const o = await x.ask('api/orders', { parts: partsOf(x.s) }); assert.ok(o.more > 0, 'more to come'); for (let i = 0; i < 40; i++) { await sleep(50); if ((await x.ask(`api/orders/${o.id}`)).ready.length > 3) break; } assert.ok(x.server.status().used <= 250_000); assert.equal((await x.ask('api/orders', { parts: [partsOf(x.s).at(-1)] }, 'POST', 'other')).status, 507); await x.server.stop(); rmSync(dir, { recursive: true });
});
test('each visitor is shown only what is kept about them', async () => {
  const x = await shop(), a = await x.ask('api/orders', { parts: [x.s.id], code: 'A'.repeat(16) }, 'POST', 'one'); await x.ask('api/orders', { parts: [x.s.id] }, 'POST', 'two'); const me = await x.ask('api/me', undefined, 'GET', 'one'); assert.deepEqual(me.numbers, [a.number]); assert.deepEqual(me.codes, ['A'.repeat(16)]); assert.equal(me.orders, 1); assert.ok(!JSON.stringify(me).includes('one')); await x.server.stop();
});
test('everything is collected before anyone orders, stays until the end, makes room for orders and goes first to nobody else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ahead-')), blobs = new Map(); const asked = []; const near = createServer(async (q, r) => { asked.push(q.url.slice(1)); r.end(await blobs.get(q.url.slice(1))()); }); await new Promise((ok) => near.listen(0, '127.0.0.1', ok)); const port = near.address().port;
  const make = async (most, more = {}) => shop({ more: (s) => { const names = partsOf(s), far = new Map(names.slice(1).map((n) => [n, { size: s.size(n), from: [{ url: `http://127.0.0.1:${port}/${n}` }] }])); for (const n of names) blobs.set(n, async () => Buffer.from(await s.part(n))); return { whole: false, ahead: true, have: (n) => (n === s.id ? s.size(n) : undefined), far, store: folderStore(join(dir, String(most)), most), ...more }; } });
  const full = async (x) => { for (let i = 0; i < 100; i++) { const a = x.server.status().ahead; if (a.done === a.total) return a; await sleep(50); } throw new Error('It was not collected.'); };
  // Nobody asked for anything, and all of it is there. An order is ready the moment it is placed.
  const x = await make(50e6), n = partsOf(x.s).slice(1); await sleep(50); const a = await full(x); assert.ok(a.on && a.fits && a.total > 500_000); assert.equal(asked.length, n.length, 'each part is fetched once'); assert.equal(x.server.status().used, a.total, 'the room it takes is told'); near.removeAllListeners('request'); near.on('request', (q, r) => { r.destroy(); });
  const o = await x.ask('api/orders', { parts: n }); assert.equal(o.done, o.total); assert.equal(o.until, x.server.until, 'it waits as long as the share is open'); assert.equal((await x.ask('api/share')).collects, false);
  // A day later the order is gone and the parts are still there, because the share was given more time.
  await x.ask(`api/orders/${o.id}`, undefined, 'DELETE'); x.server.extend(x.server.until + 24 * 3_600_000); x.move(20 * 3_600_000); assert.equal(x.server.status().ahead.done, a.total); assert.equal((await x.ask('api/orders', { parts: n.slice(0, 2) })).done > 0, true);
  // Turned off, only what is ordered stays.
  x.server.limit({ ahead: false }); const left = x.server.status(); assert.ok(left.used > 0 && left.used < a.total); assert.equal(left.ahead.on, false); await x.server.stop();
  near.removeAllListeners('request'); near.on('request', async (q, r) => { asked.push(q.url.slice(1)); r.end(await blobs.get(q.url.slice(1))()); });
  // With less room than the share has, orders push out what was only collected ahead.
  const y = await make(200_000), m = partsOf(y.s).slice(1); await sleep(600); const s1 = y.server.status(); assert.ok(!s1.ahead.fits && s1.used > 60_000 && s1.used <= 200_000); const last = m.slice(-2), p = await y.ask('api/orders', { parts: last }); assert.equal(p.status, 201); assert.equal(p.more, undefined);
  for (let i = 0; i < 60; i++) { const v = await y.ask(`api/orders/${p.id}`); if (v.done === v.total) break; await sleep(50); } assert.equal((await y.ask(`api/orders/${p.id}`)).ready.length, 2); assert.ok(y.server.status().used <= 200_000); assert.ok(p.until <= Date.now() + 6 * 3_600_000 + 5000); await y.server.stop(); near.close(); rmSync(dir, { recursive: true, force: true });
});
