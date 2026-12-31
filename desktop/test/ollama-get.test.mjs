import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as zlib from 'node:zlib';
import { fetchOllama, findOwn, plan } from '../src/local/ollama-get.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mhf-ollama-'));
test.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
mkdirSync(join(dir, 'in', 'bin'), { recursive: true });
writeFileSync(join(dir, 'in', 'bin', 'ollama'), '#!/bin/sh\necho ollama version is 9.9.9\n'); chmodSync(join(dir, 'in', 'bin', 'ollama'), 0o755);
execFileSync('tar', ['-cf', 'a.tar', '-C', 'in', 'bin'], { cwd: dir });
const packed = zlib.zstdCompressSync ? zlib.zstdCompressSync(readFileSync(join(dir, 'a.tar'))) : undefined;
const name = 'ollama-linux-amd64.tar.zst';
const publisher = (o = {}) => async (url) => {
  if (url.includes('api.github.com')) return Response.json({ tag_name: 'v9.9.9', assets: [{ name, size: packed.length, digest: `sha256:${createHash('sha256').update(packed).digest('hex')}`, browser_download_url: `https://github.com/ollama/ollama/releases/download/v9.9.9/${name}`, ...o.asset }] });
  if (url.startsWith('https://github.com/')) return new Response(null, { status: 302, headers: { location: o.to ?? 'https://release-assets.githubusercontent.com/x' } });
  return new Response(o.body ?? packed);
};
const linux = { platform: 'linux', arch: 'x64', check: process.platform === 'linux' };
const skip = !packed && 'This Node has no Zstandard';

test('Ollama is fetched, checked, unpacked and started once', { skip }, async () => {
  const root = join(dir, 'good'), said = [];
  const r = await fetchOllama(root, { ...linux, fetcher: publisher(), tell: (t) => said.push(t.step) });
  assert.equal(r.version, '9.9.9'); assert.equal(await findOwn(root, 'linux'), r.command);
  assert.deepEqual([...new Set(said)], ['Downloading', 'Unpacking']);
  assert.deepEqual(readdirSync(root), ['now']);
});
test('another file, another host or no sum leaves nothing behind and keeps the copy from before', { skip }, async () => {
  const root = join(dir, 'good');
  const bad = Buffer.from(packed); bad[bad.length - 1] ^= 1;
  await assert.rejects(fetchOllama(root, { ...linux, fetcher: publisher({ body: bad }) }), /not the one that was published/);
  await assert.rejects(fetchOllama(root, { ...linux, fetcher: publisher({ to: 'https://example.com/x' }) }), /somewhere else/);
  await assert.rejects(plan({ ...linux, fetcher: publisher({ asset: { digest: null } }) }), /does not take/);
  await assert.rejects(plan({ platform: 'sunos', arch: 'x64', fetcher: publisher() }), /no Ollama to fetch/);
  assert.deepEqual(readdirSync(root), ['now']); assert.ok(existsSync(join(root, 'now', 'bin', 'ollama')));
});
