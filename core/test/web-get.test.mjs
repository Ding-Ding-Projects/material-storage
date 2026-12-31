import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nodePlatform } from '../src/platform/node.js';
import { createStorage } from '../src/storage.js';
import { cleanName, openDownload, webAddress, webName } from '../src/web-get.js';

const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() }, tick = (ms) => new Promise((r) => { setTimeout(r, ms); });
const BIG = randomBytes(7_300_001);
/** A site with a file that goes on in the middle, one that cannot, one of unknown size, and doors that lead elsewhere. */
async function site() {
  const seen = []; let cuts = 0, tag = '"one"', slow = 0;
  const s = createServer(async (q, r) => {
    r.setMaxListeners(0);
    seen.push(`${q.url} ${q.headers.range ?? ''}`); const path = q.url.split('?')[0], from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0);
    const send = async (b, cut) => { for (let i = 0; i < b.length; i += 65536) { if (r.destroyed) return; if (cut && i > b.length / 3) { r.destroy(); return; } if (!r.write(b.subarray(i, i + 65536))) await new Promise((ok) => { r.once('drain', ok); r.once('close', ok); }); if (slow) await tick(slow); } r.end(); };
    const part = (more = {}) => { r.writeHead(206, { 'content-range': `bytes ${from}-${BIG.length - 1}/${BIG.length}`, 'content-length': BIG.length - from, etag: tag, 'content-type': 'video/mp4', ...more }); return send(BIG.subarray(from), cuts-- > 0); };
    if (path === '/big') return part({ 'content-disposition': "attachment; filename=\"x.mp4\"; filename*=UTF-8''Lecture%204%20%E9%BB%9E.mp4" });
    if (path === '/plain.bin') { r.writeHead(200, { 'content-length': BIG.length }); return send(BIG, cuts-- > 0); }
    if (path === '/stream') { r.writeHead(200, { 'content-type': 'application/pdf' }); return send(BIG.subarray(0, 5_000_000)); }
    if (path === '/empty.txt') { r.writeHead(q.headers.range ? 416 : 200, { 'content-length': 0 }); return r.end(); }
    if (path === '/there') { r.writeHead(302, { location: '/big' }); return r.end(); }
    if (path === '/round') { r.writeHead(302, { location: '/round' }); return r.end(); }
    if (path === '/private.zip') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<form>'); }
    if (path === '/shut') { r.writeHead(403); return r.end(); }
    r.writeHead(404); r.end();
  });
  await new Promise((r) => { s.listen(0, '127.0.0.1', r); });
  return { at: `http://127.0.0.1:${s.address().port}`, seen, set cuts(n) { cuts = n; }, set tag(t) { tag = t; }, set slow(n) { slow = n; }, close: () => { s.closeAllConnections(); s.close(); } };
}
test('addresses and names', () => {
  for (const u of ['file:///etc/passwd', 'javascript:1', 'ftp://a/b', 'x', 'https://a:b@c.test/x']) assert.throws(() => webAddress(u), u);
  assert.equal(webName('https://a.test/x/Mi%20file.zip?token=1'), 'Mi file.zip'); assert.equal(webName('https://a.test/', '', 'application/pdf; q=1'), 'download.pdf'); assert.equal(webName('https://a.test/x', 'attachment; filename="..\\..\\evil:name?.exe"'), 'evil_name_.exe'); assert.equal(webName('https://a.test/x', "attachment; filename*=UTF-8''..%2F..%2Fetc%2Fpasswd"), 'passwd');
  assert.equal(cleanName('con.txt'), '_con.txt'); assert.equal(cleanName('a. . '), 'a'); assert.ok(new TextEncoder().encode(cleanName(`${'點'.repeat(200)}.mp4`)).length <= 200); assert.match(cleanName(`${'點'.repeat(200)}.mp4`), /點\.mp4$/);
});
test('it goes on where the connection broke, and says so when a site cannot', async () => {
  const s = await site(), get = async (path) => { const d = await openDownload({ url: s.at + path, fetch: (u, { way, ...o }) => fetch(u, o), wait: () => tick(1) }); let n = 0; const all = []; for (;;) { const b = await d.read(n, n + 1_000_000); all.push(b); n += b.length; if (b.length < 1_000_000) break; } d.close(); return { d, all: Buffer.concat(all) }; };
  try {
    s.cuts = 3; const a = await get('/there'); assert.ok(a.all.equals(BIG)); assert.equal(a.d.name, 'Lecture 4 點.mp4'); assert.equal(a.d.size, BIG.length); assert.ok(s.seen.filter((x) => /bytes=[1-9]/.test(x)).length >= 3);
    s.cuts = 0; const b = await get('/stream'); assert.equal(b.all.length, 5_000_000); assert.equal(b.d.name, 'stream.pdf'); assert.equal((await get('/empty.txt')).all.length, 0); assert.ok((await get('/plain.bin')).all.equals(BIG));
    s.cuts = 1; await assert.rejects(get('/plain.bin'), /cannot go on in the middle/);
    await assert.rejects(get('/private.zip'), /web page and not the file/); await assert.rejects(get('/shut'), /signed in/); await assert.rejects(get('/round'), /circles/); await assert.rejects(get('/none'), /not at that address/);
    // Another file under the same address in the middle is never glued to the first.
    s.cuts = 1; const d = await openDownload({ url: `${s.at}/big`, fetch: async (u, { way, ...o }) => { const r = await fetch(u, o); return /bytes=0-/.test(o.headers.range) ? r : new Response('other', { status: 200 }); }, wait: () => tick(1) }); await assert.rejects(d.read(0, BIG.length), /changed at the site/);
    // A site out there may not lead the app to a device at home.
    await assert.rejects(openDownload({ url: 'https://far.test/x', fetch: async () => new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/reboot' } }) }), /your own network/);
  } finally { s.close(); }
});
test('straight into the locked files: paused, stopped, started again, and nothing of it readable on the disk', async () => {
  const s = await site(), dir = mkdtempSync(join(tmpdir(), 'ms-web-')), news = [], open = () => createStorage(nodePlatform({ dir, secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: (n, v) => { if (n === 'web') news.push(v); } }), a = await open();
  const until = async (st, id, ...state) => { for (let i = 0; i < 600; i++) { const x = (await st.call('web.list')).find((r) => r.id === id); if (state.includes(x?.state)) return x; await tick(20); } throw new Error(`never ${state}: ${JSON.stringify(await st.call('web.list'))}`); };
  try {
    await assert.rejects(a.call('web.start', { url: `${s.at}/big` }), /Sign in/); await a.call('create', { email: 'a@b.co', password: 'purple otters dance 41', host: { kind: 'device' } });
    const seen = await a.call('web.look', { url: `${s.at}/big?pass=secret` }); assert.equal(seen.name, 'big'); assert.equal(s.seen.length, 0, 'nothing is asked before Start');
    s.slow = 8; const one = await a.call('web.start', { url: `${s.at}/big`, name: 'x.mp4' }); await tick(200); await a.call('work.pause', { id: one.work }); await tick(300); const held = (await a.call('work')).find((w) => w.id === one.work); assert.equal(held.state, 'paused'); await tick(200); assert.equal((await a.call('work')).find((w) => w.id === one.work).done, held.done); s.slow = 0; await a.call('work.resume', { id: one.work });
    const done = await until(a, one.id, 'done'); assert.equal(done.name, 'Lecture 4 點.mp4'); assert.equal(done.url, undefined); assert.ok(Buffer.from(await a.call('read', { id: done.item })).equals(BIG)); const f = (await a.call('list')).items; assert.deepEqual(f.map((x) => x.name), ['Downloads']);
    const again = await until(a, (await a.call('web.start', { url: `${s.at}/big`, name: 'Mine.mp4', own: true, parent: 'root' })).id, 'done'); assert.equal(again.name, 'Mine.mp4'); assert.equal((await until(a, (await a.call('web.start', { url: `${s.at}/big` })).id, 'done')).name, 'Lecture 4 點 (2).mp4');
    assert.equal((await until(a, (await a.call('web.start', { url: `${s.at}/stream` })).id, 'done')).size, 5_000_000);
    const bad = await until(a, (await a.call('web.start', { url: `${s.at}/shut` })).id, 'failed'); assert.equal(bad.code, 'signin'); const later = await a.call('web.start', { url: `${s.at}/there`, later: true }); assert.equal((await until(a, later.id, 'later')).work, undefined);
    s.slow = 10; const cut = await a.call('web.start', { url: `${s.at}/big?token=very-secret-word` }); await tick(150); await a.close(); s.slow = 0;
    for (const x of readdirSync(dir, { recursive: true, withFileTypes: true })) if (x.isFile()) { const t = readFileSync(join(x.parentPath ?? x.path, x.name)); assert.ok(!t.includes('very-secret-word') && !t.includes('Lecture') && !t.includes(BIG.subarray(0, 64)), x.name); }
    const b = await open(); const l = await b.call('web.list'); assert.equal(l.find((x) => x.id === cut.id).state, 'cut'); assert.ok(!JSON.stringify(l).includes('very-secret')); await b.call('web.go', { id: cut.id }); await b.call('web.go', { id: later.id }); await until(b, cut.id, 'done'); await until(b, later.id, 'done');
    await b.call('web.forget', { ids: [cut.id] }); assert.equal((await b.call('web.list')).some((x) => x.id === cut.id), false); await b.close(); assert.ok(news.some((n) => n.state === 'going'));
  } finally { s.close(); }
});
