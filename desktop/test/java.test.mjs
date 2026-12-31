// The Java a server needs is fetched from its publisher, kept only when its sum fits, and used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJava, fetchJava } from '../src/local/minecraft/java.mjs';

async function publisher(dir, { sum, to = 'https://release-assets.githubusercontent.com/x' } = {}) {
  await mkdir(join(dir, 'jdk-21-jre', 'bin'), { recursive: true });
  await writeFile(join(dir, 'jdk-21-jre', 'bin', 'java'), '#!/bin/sh\necho \'openjdk version "21.0.4"\' >&2\n');
  await chmod(join(dir, 'jdk-21-jre', 'bin', 'java'), 0o755);
  execFileSync('tar', ['-czf', join(dir, 'j.tar.gz'), '-C', dir, 'jdk-21-jre']);
  const file = await readFile(join(dir, 'j.tar.gz'));
  const asked = [];
  const fetcher = async (url) => {
    asked.push(url);
    if (url.includes('available_releases')) return Response.json({ available_lts_releases: [8, 17, 21], most_recent_feature_release: 26 });
    if (url.includes('/assets/latest/')) return Response.json([{ binary: { package: { link: 'https://github.com/adoptium/j', name: 'j', size: file.length, checksum: sum ?? createHash('sha256').update(file).digest('hex') } } }]);
    if (url === 'https://github.com/adoptium/j') return new Response(null, { status: 302, headers: { location: to } });
    return new Response(file);
  };
  return { fetcher, asked };
}

test('the right Java is fetched once, checked and found again', { skip: process.platform === 'win32' && 'the stand-in is a shell script' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'java-'));
  try {
    const { fetcher, asked } = await publisher(dir);
    const root = join(dir, 'kept');
    const told = [];
    const javas = createJava({ root: () => root, fetcher, tell: (p) => told.push(p) });
    // Asked for more than any computer has, so its own Java is never the answer here.
    const at = () => fetchJava(18, root, { fetcher, tell: (p) => told.push(p) });
    assert.match((await at()).command, /kept\/21\/jdk-21-jre\/bin\/java$/);
    assert.ok(asked[1].includes('/latest/21/') && asked[1].includes('image_type=jre'));
    assert.equal(told.at(-1).done, told.at(-1).total);
    const n = asked.length;
    assert.ok((await javas.need(18)).version >= 18);
    assert.equal(asked.length, n, 'nothing is fetched a second time');
    // Three at once, two of them for the same version: each version is fetched once.
    const other = join(dir, 'other');
    const calls = asked.length;
    const three = createJava({ root: () => other, fetcher });
    const alone = { ...process.env }; process.env.PATH = join(dir, 'only-tar');
    await mkdir(process.env.PATH); for (const n of ['tar', 'gzip']) await symlink(execFileSync('/bin/sh', ['-c', `PATH=/usr/bin:/bin command -v ${n}`], { encoding: 'utf8' }).trim(), join(process.env.PATH, n));
    try { await Promise.allSettled([three.need(21), three.need(18), three.need(21)]); } finally { process.env.PATH = alone.PATH; }
    assert.ok(asked.length - calls <= 4, 'one download serves all that it fits');
    await assert.rejects(createJava({ root: () => root, fixed: { command: 'no-such-java', prefix: [] } }).need(21), /chosen one/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a file with another sum, or from another place, is thrown away', { skip: process.platform === 'win32' && 'the stand-in is a shell script' }, async () => {
  for (const o of [{ sum: '0'.repeat(64) }, { to: 'https://example.com/x' }]) {
    const dir = await mkdtemp(join(tmpdir(), 'java-'));
    try {
      const { fetcher } = await publisher(dir, o);
      await assert.rejects(fetchJava(21, join(dir, 'kept'), { fetcher }), (e) => Boolean(e.zh));
      assert.deepEqual(await readdir(join(dir, 'kept')), []);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
});
