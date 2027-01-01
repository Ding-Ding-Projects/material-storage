// The watcher, with real git: it says nothing until the address changes, then it tells the repository, locked and signed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newWatch, openSeen } from '../../core/src/lasting.js';
import { buildWatcher } from '../build.mjs';

const A = 'https://one-two.trycloudflare.com', B = 'https://three-four.trycloudflare.com', C = 'https://five-six.trycloudflare.com', git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(), until = async (f) => { for (let i = 0; i < 150; i++) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 100)); } throw new Error(`waited in vain: ${f}`); };
test('a new address of the tunnel is told, also while somebody else writes there', { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ms-w-')), bare = join(dir, 'far.git'), keys = join(dir, 'keys'), room = join(dir, 'room'), seed = join(dir, 'seed'); for (const d of [keys, room, seed]) mkdirSync(d); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); execFileSync('git', ['init', '-q', '-b', 'main', seed]); writeFileSync(join(seed, 'README.md'), 'notes\n'); git(seed, 'add', '.'); git(seed, 'commit', '-qm', 'one'); git(seed, 'push', '-q', bare, 'main');
  const s = { url: A, until: 1000 }, door = createServer((_q, r) => r.end(JSON.stringify(s))); await new Promise((ok) => door.listen(0, '127.0.0.1', ok)); const w = await newWatch(), log = [], file = join(dir, 'watcher.mjs'); writeFileSync(file, await buildWatcher()); const remote = process.platform === 'win32' ? `file:///${bare.replace(/\\/g, '/')}` : bare;
  const p = spawn(process.execPath, [file], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WATCH_KEYS: keys, WATCH_ROOM: room, WATCH_BACK: `http://127.0.0.1:${door.address().port}/status`, WATCH_EVERY: '150' } }); p.stdout.on('data', (c) => log.push(String(c))); p.stderr.on('data', (c) => log.push(String(c))); t.after(() => { p.kill(); door.closeAllConnections(); door.close(); });
  writeFileSync(join(keys, 'go.json'), JSON.stringify({ name: 'har-gow-27', owner: 'sam', repo: 'x', branch: 'main', remotes: [join(dir, 'nowhere'), remote], to: A, until: 1000, ...w.there })); const read = () => { try { return git(bare, 'show', 'main:har-gow-27.txt'); } catch { return ''; } };
  await until(() => log.join('').includes('watching')); await new Promise((ok) => setTimeout(ok, 700)); assert.equal(read(), '', 'nothing to say yet'); assert.ok(!existsSync(join(keys, 'go.json')), 'what it was told is off the disk');
  s.url = B; const one = await openSeen(w.page, 'har-gow-27', await until(read)); assert.equal(one.to, B); assert.ok(!read().includes('trycloudflare')); git(seed, 'pull', '-q', bare, 'main'); writeFileSync(join(seed, 'other.txt'), 'x'); git(seed, 'add', '.'); git(seed, 'commit', '-qm', 'two'); git(seed, 'push', '-q', bare, 'main');
  const was = read(); s.url = 'https://evil.example.org'; await new Promise((ok) => setTimeout(ok, 600)); assert.equal(read(), was, 'only a tunnel counts'); s.url = C; await until(() => read() !== was); assert.equal((await openSeen(w.page, 'har-gow-27', read())).to, C); assert.ok(git(bare, 'show', 'main:other.txt') === 'x', log.join(''));
  door.closeAllConnections(); door.close(); await until(() => p.exitCode !== null); assert.equal(p.exitCode, 0, 'it leaves when the share is over');
});
