// Docker Hub, against the registry program Docker Hub itself is made from. Set REGISTRY_BIN to it:
//   go install github.com/distribution/distribution/v3/cmd/registry@v3.0.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, memoryPlace, newVaultKey, openVault, ROOT } from '../src/index.js';
import { createHash } from 'node:crypto';
import { dockerPlace, quayPlace } from '../src/places/dockerhub.js';
import { registryStandIn } from './registry-stand-in.mjs';
import { newName } from '../src/object.js';
import { random } from '../src/sodium.js';

const bin = process.env.REGISTRY_BIN, skip = bin ? false : 'REGISTRY_BIN is not set';
/** The program itself, with the pass office of Docker Hub in front of it. */
async function start(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reg-')), port = 20000 + Math.floor(Math.random() * 20000); writeFileSync(join(dir, 'c.yml'), `version: 0.1\nstorage:\n  filesystem: { rootdirectory: ${dir}/data }\n  delete: { enabled: true }\nhttp: { addr: 127.0.0.1:${port}, relativeurls: true }\n`);
  const child = spawn(bin, ['serve', join(dir, 'c.yml')], { stdio: 'ignore' }), s = { asked: [], pulls: 0, deleted: [] };
  const front = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), parts = []; for await (const c of req) parts.push(c); const body = Buffer.concat(parts), me = `http://127.0.0.1:${front.address().port}`; s.asked.push(`${req.method} ${u.pathname}`);
    const json = (code, o, h = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/token') { const who = Buffer.from((req.headers.authorization ?? '').slice(6), 'base64').toString(); if (req.headers.authorization && who !== 'Sam:dckr_pat_ok') return json(401, {}); return json(200, { token: `${who ? 'rw' : 'r'}`, expires_in: 300 }); }
    if (u.pathname === '/v2/auth/token') return json(200, { access_token: 'site' });
    if (u.pathname === '/v2/repositories/sam/material-storage-files/') { if (req.method === 'PATCH') { Object.assign(s.about ??= {}, JSON.parse(body)); } return json(200, { description: '', ...s.about }); }
    if (u.pathname.startsWith('/api/v1/repository/')) return s.public ? json(200, { is_public: true }) : json(401, {});
    if (req.method === 'DELETE' && u.pathname.includes('/manifests/')) { if (req.headers.authorization !== 'Bearer rw') return json(401, {}, { 'www-authenticate': `Bearer realm="${me}/token",service="registry"` }); const at = `http://127.0.0.1:${port}${u.pathname}`, m = await fetch(at, { headers: { accept: 'application/vnd.oci.image.index.v1+json' } }); const r = await fetch(at.replace(/[^/]+$/, m.headers.get('docker-content-digest')), { method: 'DELETE' }); res.writeHead(r.status); return res.end(); }
    // Quay.io only takes the kinds of layers and settings that it knows.
    if (s.quay && req.method === 'PUT' && u.pathname.includes('/manifests/')) { const m = JSON.parse(body); if (m.layers && (!['application/vnd.oci.image.config.v1+json', 'application/vnd.unknown.config.v1+json'].includes(m.config.mediaType) || m.layers.some((l) => !/^application\/vnd\.oci\.image\.layer\.v1\.tar(\+gzip)?$/.test(l.mediaType)))) return json(400, {}); }
    if (req.method === 'DELETE') { const [ns, repo, , tag] = u.pathname.split('/').slice(3); const m = await fetch(`http://127.0.0.1:${port}/v2/${ns}/${repo}/manifests/${tag}`, { headers: { accept: 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json' } }); s.deleted.push(tag); const r = await fetch(`http://127.0.0.1:${port}/v2/${ns}/${repo}/manifests/${m.headers.get('docker-content-digest')}`, { method: 'DELETE' }); res.writeHead(r.status); return res.end(); }
    const pass = (req.headers.authorization ?? '').slice(7), write = !['GET', 'HEAD'].includes(req.method); if (!pass || (write && pass !== 'rw')) return json(401, {}, { 'www-authenticate': `Bearer realm="${me}/token",service="registry"` });
    if (req.method === 'GET' && u.pathname.includes('/manifests/')) s.pulls++;
    const { host, authorization, connection, ...headers } = req.headers, r = await fetch(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, redirect: 'manual', ...(write && body.length ? { body } : {}) }), h = Object.fromEntries(r.headers); delete h['transfer-encoding']; delete h['content-encoding']; res.writeHead(r.status, h); res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((ok) => front.listen(0, '127.0.0.1', ok)); for (let i = 0; i < 60; i++) { if (await fetch(`http://127.0.0.1:${port}/v2/`).then((r) => r.ok, () => false)) break; await new Promise((ok) => setTimeout(ok, 100)); }
  t.after(() => { child.kill(); front.close(); front.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${front.address().port}`; return { s, place: (o = {}) => dockerPlace({ user: 'Sam', token: 'dckr_pat_ok', registry: base, hub: base, gap: 0, ...o }), quay: (o = {}) => { s.quay = true; return quayPlace({ user: 'Sam', token: 'dckr_pat_ok', registry: base, gap: 0, ...o }); }, base: `http://127.0.0.1:${port}` };
}
test('a whole vault, read by someone without an account, and no image download is used up', { skip }, async (t) => {
  const { s, place } = await start(t), vk = newVaultKey(), a = await openVault({ vk, dev: 'a', local: memoryPlace(), places: [place()], copies: 1 }), data = random(3_000_000); await a.add(ROOT, 'x', bytesSource(data)); assert.deepEqual((await a.sync()).errors, []);
  const b = await openVault({ vk, dev: 'b', local: memoryPlace(), places: [place({ token: undefined })], copies: 1 }); assert.deepEqual((await b.sync()).errors, []); const id = b.find('x'); assert.deepEqual(await b.read(id, 1_500_000, 9), data.slice(1_500_000, 1_500_009)); assert.deepEqual(await b.read(id), data); assert.equal(s.pulls, 0);
});
test('many parts, one taken away', { skip }, async (t) => { const { place } = await start(t), p = place(), names = []; for (let i = 0; i < 12; i++) { names.push(newName('p')); await p.put(names[i], random(1000 + i)); } const q = place(); assert.equal((await q.list()).size, 12); assert.equal((await q.list()).get(names[3]), 1003); await q.remove(names[3]); assert.equal((await place().list()).size, 11); await assert.rejects(place().get(names[3]), { missing: true }); });
test('an empty repository, a wrong token, and the public record', { skip }, async (t) => { const { place } = await start(t); assert.equal((await place().list()).size, 0); await place().check(); await assert.rejects(place({ token: 'no' }).check(), { signIn: true }); const p = place(); assert.equal(await p.readRecord(), null); await p.writeRecord({ rev: 1, a: 1 }); await p.writeRecord({ rev: 2, a: 2 }); assert.deepEqual(await place({ token: undefined }).readRecord(), { rev: 2, a: 2 }); });

const INDEX = 'application/vnd.oci.image.index.v1+json', sha = (b) => `sha256:${createHash('sha256').update(b).digest('hex')}`, tagsOf = async (base) => (await (await fetch(`${base}/v2/sam/material-storage-files/tags/list`)).json()).tags;
/** Looks at a tag like a computer that wants to start it. */
async function start2(base, tag) { const at = `${base}/v2/sam/material-storage-files`, r = await fetch(`${at}/manifests/${tag}`, { headers: { accept: INDEX } }); assert.equal(r.headers.get('content-type'), INDEX); const l = (await r.json()).manifests, mine = l.find((x) => x.platform.architecture === 'amd64'), m = await (await fetch(`${at}/manifests/${mine.digest}`, { headers: { accept: mine.mediaType } })).json(); return { l, m, config: await (await fetch(`${at}/blobs/${m.config.digest}`)).json(), part: await (await fetch(`${at}/manifests/${l.at(-1).digest}`, { headers: { accept: mine.mediaType } })).json() }; }
test('every image opens as the restaurant, and the locked part beside it is marked as one', { skip }, async (t) => {
  const { s, place, base } = await start(t), p = place(), a = newName('p'), x = random(5000); await p.put(a, x); await p.put(newName('p'), random(10)); const [tag] = (await tagsOf(base)).filter((n) => n.startsWith(a)), o = await start2(base, tag); assert.deepEqual(o.l.map((y) => y.platform.architecture), ['amd64', 'arm64', 'unknown']); assert.deepEqual(o.config.config.Entrypoint, ['/serve']); assert.match(o.config.config.Labels['org.opencontainers.image.description'], /Locked files are stored/); assert.equal(o.part.layers[0].digest, sha(x)); assert.equal(o.part.artifactType, 'application/vnd.material-storage.part'); assert.equal(s.asked.filter((q) => q === 'POST /v2/sam/material-storage-files/blobs/uploads/').length, 2 + 1 + 5, 'the restaurant goes up once (who it is was asked when the tags were counted)');
  assert.deepEqual(await place({ token: undefined }).get(a), x); await p.introduce(); assert.match(s.about.full_description, /locked files/); s.about = { description: 'mine' }; await p.introduce(); assert.deepEqual(s.about, { description: 'mine' });
});
test('parts from before the restaurant get it without being sent again', { skip }, async (t) => {
  const { s, place, base } = await start(t), old = place({ table: async () => { throw new Error('none'); } }), a = newName('p'), x = random(700); await old.put(a, x); const [tag] = await tagsOf(base); assert.notEqual((await fetch(`${base}/v2/sam/material-storage-files/manifests/${tag}`, { headers: { accept: `${INDEX}, application/vnd.oci.image.manifest.v1+json` } })).headers.get('content-type'), INDEX);
  const p = place(); await p.list(); s.asked.length = 0; assert.equal(await p.dress(), true); assert.equal(s.asked.filter((q) => q.startsWith('POST')).length, 5, 'only the restaurant went up'); assert.equal((await start2(base, tag)).part.layers[0].digest, sha(x)); assert.deepEqual(await place().get(a), x); s.asked.length = 0; await p.dress(); assert.equal(s.asked.length, 0);
});
test('Quay.io: each part in an archive of its own, read from any place in it, and taken away again', { skip }, async (t) => {
  const { s, quay, base } = await start(t), p = quay(), a = newName('p'), x = random(5003); await assert.rejects(p.check(), { code: 'repo' }); s.public = true; await p.check(); await p.put(a, x); const q = quay({ token: undefined }); assert.equal((await q.list()).get(a), 5003); assert.deepEqual(await q.get(a), x); assert.deepEqual(await q.get(a, 4000, 4010), x.slice(4000, 4010)); const at = q.publicAt(a), raw = Buffer.from(await (await fetch(`${base}/v2/${at.repo}/blobs/sha256:${at.digest}`)).arrayBuffer()); assert.equal(raw.length % 512, 0); assert.equal(raw.subarray(257, 262).toString(), 'ustar'); assert.deepEqual(raw.subarray(at.skip, at.skip + at.size), Buffer.from(x));
  const [tag] = await tagsOf(base); assert.equal((await start2(base, tag)).part.layers[0].size, raw.length); await p.remove(a); assert.equal((await quay().list()).size, 0); await p.writeRecord({ rev: 1, a: 1 }); await p.writeRecord({ rev: 2, a: 2 }); assert.deepEqual(await quay().readRecord(), { rev: 2, a: 2 });
});
test('Quay.io: an old list of tags never hides what this device sent, and another device sees it a moment later', async (t) => {
  const r = await registryStandIn({ user: 'sam+storage', stale: true }); t.after(r.close); let at = 1e12; const q = () => quayPlace({ user: 'sam+storage', token: 'a token', registry: r.base, gap: 0, now: () => at }), p = q(), other = q(), names = Array.from({ length: 130 }, () => newName('p'));
  for (const n of names.slice(0, 128)) await p.put(n, random(40)); assert.equal((await p.list()).size, 128, 'more than one page'); assert.equal((await other.list()).size, 128); await p.put(names[128], random(40)); await p.put(names[129], random(40)); await p.remove(names[0]); let l = await p.list(); assert.ok(l.has(names[129]) && !l.has(names[0]) && l.size === 129); at += 7000; l = await other.list(); assert.ok(l.has(names[129]) && !l.has(names[0]) && l.size === 129);
});
