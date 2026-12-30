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
import { dockerPlace } from '../src/places/dockerhub.js';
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
    if (req.method === 'DELETE') { const [ns, repo, , tag] = u.pathname.split('/').slice(3); const m = await fetch(`http://127.0.0.1:${port}/v2/${ns}/${repo}/manifests/${tag}`, { headers: { accept: 'application/vnd.oci.image.manifest.v1+json' } }); s.deleted.push(tag); const r = await fetch(`http://127.0.0.1:${port}/v2/${ns}/${repo}/manifests/${m.headers.get('docker-content-digest')}`, { method: 'DELETE' }); res.writeHead(r.status); return res.end(); }
    const pass = (req.headers.authorization ?? '').slice(7), write = !['GET', 'HEAD'].includes(req.method); if (!pass || (write && pass !== 'rw')) return json(401, {}, { 'www-authenticate': `Bearer realm="${me}/token",service="registry"` });
    if (req.method === 'GET' && u.pathname.includes('/manifests/')) s.pulls++;
    const { host, authorization, connection, ...headers } = req.headers, r = await fetch(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, redirect: 'manual', ...(write && body.length ? { body } : {}) }), h = Object.fromEntries(r.headers); delete h['transfer-encoding']; delete h['content-encoding']; res.writeHead(r.status, h); res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((ok) => front.listen(0, '127.0.0.1', ok)); for (let i = 0; i < 60; i++) { if (await fetch(`http://127.0.0.1:${port}/v2/`).then((r) => r.ok, () => false)) break; await new Promise((ok) => setTimeout(ok, 100)); }
  t.after(() => { child.kill(); front.close(); front.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${front.address().port}`; return { s, place: (o = {}) => dockerPlace({ user: 'Sam', token: 'dckr_pat_ok', registry: base, hub: base, gap: 0, ...o }) };
}
test('a whole vault, read by someone without an account, and no image download is used up', { skip }, async (t) => {
  const { s, place } = await start(t), vk = newVaultKey(), a = await openVault({ vk, dev: 'a', local: memoryPlace(), places: [place()], copies: 1 }), data = random(3_000_000); await a.add(ROOT, 'x', bytesSource(data)); assert.deepEqual((await a.sync()).errors, []);
  const b = await openVault({ vk, dev: 'b', local: memoryPlace(), places: [place({ token: undefined })], copies: 1 }); assert.deepEqual((await b.sync()).errors, []); const id = b.find('x'); assert.deepEqual(await b.read(id, 1_500_000, 9), data.slice(1_500_000, 1_500_009)); assert.deepEqual(await b.read(id), data); assert.equal(s.pulls, 0);
});
test('many parts, one taken away', { skip }, async (t) => { const { place } = await start(t), p = place(), names = []; for (let i = 0; i < 12; i++) { names.push(newName('p')); await p.put(names[i], random(1000 + i)); } const q = place(); assert.equal((await q.list()).size, 12); assert.equal((await q.list()).get(names[3]), 1003); await q.remove(names[3]); assert.equal((await place().list()).size, 11); await assert.rejects(place().get(names[3]), { missing: true }); });
test('an empty repository, a wrong token, and the public record', { skip }, async (t) => { const { place } = await start(t); assert.equal((await place().list()).size, 0); await place().check(); await assert.rejects(place({ token: 'no' }).check(), { signIn: true }); const p = place(); assert.equal(await p.readRecord(), null); await p.writeRecord({ rev: 1, a: 1 }); await p.writeRecord({ rev: 2, a: 2 }); assert.deepEqual(await place({ token: undefined }).readRecord(), { rev: 2, a: 2 }); });
