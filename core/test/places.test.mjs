// What each storage place gets to see. Small stand-ins write down every request, and nothing that a person would not want
// to be read may be in there, in any common way of writing it: the password, the keys, names, folders and contents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStorage } from '../src/storage.js';
import { nodePlatform } from '../src/platform/node.js';
import { bucketStandIn } from './bucket-stand-in.mjs';
import { githubStandIn } from './github-stand-in.mjs';
import { registryStandIn } from './registry-stand-in.mjs';
import { telegramStandIn } from './telegram-stand-in.mjs';

/** Every common way in which the same words could lie in some bytes. */
function forms(v) {
  const b = Buffer.isBuffer(v) ? v : Buffer.from(v), out = [b, Buffer.from(b).reverse(), Buffer.from(b.toString('hex')), Buffer.from(b.toString('hex').toUpperCase())]; if (!Buffer.isBuffer(v)) out.push(Buffer.from(v, 'utf16le'), Buffer.from(encodeURIComponent(v)), Buffer.from(JSON.stringify(v).slice(1, -1)));
  for (let i = 0; i < 3; i++) { const t = Buffer.concat([Buffer.alloc(i), b]).toString('base64').replace(/=+$/, '').slice(i ? i + 1 : 0, -2); out.push(Buffer.from(t), Buffer.from(t.replace(/\+/g, '-').replace(/\//g, '_'))); } return out.filter((x) => x.length > 7);
}
export function readable(all, secrets) { const found = []; for (const [what, v] of secrets) for (const f of forms(v)) if (all.includes(f)) { found.push(what); break; } return found; }
test('the search itself finds words in every one of those forms', () => { for (const f of forms('Tax return, 2026 and older')) assert.deepEqual(readable(Buffer.concat([Buffer.from('x'.repeat(9)), f, Buffer.from('y')]), [['it', 'Tax return, 2026 and older']]), ['it']); });
test('no storage place gets anything that can be read, and each one gives the files back', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-see-')), gh = await githubStandIn({ token: 'ghp_seen' }), docker = await registryStandIn(), quay = await registryStandIn({ user: 'sam+storage' }), hf = await bucketStandIn(), tg = telegramStandIn({ password: 'the word of the account' }), gone = []; t.after(async () => { for (const s of gone) await s.close(); docker.close(); quay.close(); hf.close(); await gh.close?.(); rmSync(dir, { recursive: true, force: true }); });
  const config = { telegram: tg.app, github: { api: gh.base, uploads: gh.base, gap: 0 }, docker: { registry: docker.base, hub: docker.base, gap: 0 }, quay: { registry: quay.base, gap: 0 }, huggingface: { base: hf.base, site: hf.base, gap: 0 } }, make = async (name) => { const s = await createStorage(Object.assign(nodePlatform({ dir: join(dir, name), name: 'Pat’s very own computer', config, secret: { put: async (x) => x, get: async (x) => x } }), { telegram: tg.open }), { cost: { ops: 2, mem: 64 << 20 } }); gone.push(s); return s; };
  const email = 'pat.the.private@example.com', password = 'eleven quiet tin whistles', folder = 'Letters from the clinic', file = 'Tax return 2026.txt', line = 'A line that nobody else may ever read.', body = Buffer.from(`${line}\n`.repeat(30_000)), a = await make('a'), { sheet } = await a.call('create', { email, password, host: { kind: 'device' } });
  await assert.rejects(a.call('place.huggingface', { user: 'sam', key: 'HFAKTEST', token: 'a secret' }), { code: 'extra' }); await a.call('place.docker', { user: 'sam', token: 'a token' }); await a.call('place.quay', { user: 'sam+storage', token: 'a token' }); await a.call('place.huggingface', { user: 'sam', key: 'HFAKTEST', token: 'a secret' }); await a.call('copies', { n: 3 });
  const step = async (n) => { for (let i = 0; i < 300; i++) { const f = (await a.call('telegram')).flow; if (n ? f?.step === n : !f) return; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error(`Telegram never came to ${n}`); }; await a.call('telegram.scan'); await step('scan'); tg.s.scanned(); await step('password'); await a.call('telegram.password', { password: tg.password }); await step(null);
  const f = await a.call('folder', { name: folder }), { id } = await a.call('write', { parent: f.id, name: file, bytes: body }); assert.deepEqual((await a.call('sync')).errors, []); const at = (await a.call('item', { id })).where; for (const p of (await a.call('state')).places) assert.equal(at.places[p.id], at.packs, `${p.kind} has all of it`);
  const secrets = [['the email', email], ['the password', password], ['the recovery key', typeof sheet === 'string' ? sheet : JSON.stringify(sheet)], ['the key of the files', Buffer.from(a.me.vk)], ['a folder', folder], ['a file', file], ['what is in a file', line], ['the name of the computer', 'very own computer']], seen = { 'Docker Hub': docker.got, 'Quay.io': quay.got, 'Hugging Face': hf.s.got, Telegram: tg.s.got };
  for (const [who, got] of Object.entries(seen)) { const all = Buffer.concat(got.flatMap((g) => [Buffer.from(`${g.line}\n${g.headers}\n`), g.body])); assert.ok(all.length > 20_000, who); assert.deepEqual(readable(all, secrets), [], who); t.diagnostic(`${who}: ${got.length} requests, ${all.length} bytes, nothing readable of the person in them`); }
  // Each one alone brings the file back on a new device. The extra copy is no place to start from, so it is read beside an empty one.
  for (const [kind, o] of [['dockerhub', { user: 'sam', token: 'a token' }], ['quay', { user: 'sam+storage', token: 'a token' }]]) { const b = await make(kind); await b.call('fromPlace', { place: { kind, ...o }, email, sheet, password: 'another long password 7' }); for (const p of (await b.call('state')).places) if (p.kind !== kind) await b.call('place.off', { id: p.id, off: true }); await b.call('sync'); assert.deepEqual(Buffer.from(await b.call('read', { id })), body, kind); }
  docker.blobs.clear(); quay.blobs.clear(); await a.vault; const c = a.vault, h = c.places.find((p) => p.kind === 'huggingface'), pack = [...(await h.list()).keys()].find((n) => n[0] === 'p'); assert.ok((await h.get(pack)).length > 100);
});
