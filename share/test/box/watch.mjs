// Tries the watcher for real beside a container: node share/test/box/watch.mjs user@computer. This computer has to let
// itself in over SSH. A repository of its own stands in for the one at GitHub, and the key opens nothing else here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { newWatch, openSeen } from '../../../core/src/lasting.js';
import { planBundle } from '../../../core/src/share.js';
import { sshKey } from '../../../desktop/src/live.mjs';
import { boxes } from '../../box.mjs';
import { buildKeeper, buildPage, buildWatcher } from '../../build.mjs';
import { SHOPS } from '../../shops/goods.mjs';

const where = process.argv[2] ?? '', me = where || `${process.env.USER}@localhost`, run = (c, ...a) => execFileSync(c, a, { encoding: 'utf8' }).trim(), dir = mkdtempSync(join(tmpdir(), 'ms-watch-')), bare = join(dir, 'far.git'), seed = join(dir, 'seed'), key = sshKey(), say = (x) => console.log(`TRY the watcher: ${x}`);
run('git', 'init', '-q', '--bare', '-b', 'main', bare); run('git', 'init', '-q', '-b', 'main', seed); writeFileSync(join(seed, 'README.md'), 'notes\n'); run('git', '-C', seed, 'add', '.'); run('git', '-C', seed, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'one'); run('git', '-C', seed, 'push', '-q', bare, 'main'); run('chmod', '-R', 'a+rX', dir);
const allowed = join(homedir(), '.ssh/authorized_keys'), before = readFileSync(allowed, 'utf8'); appendFileSync(allowed, `restrict ${key.open}\n`); const hosts = run('ssh-keyscan', 'localhost').split('\n').filter((l) => l && !l.startsWith('#'));
const box = boxes({ where, page: await buildPage(), keeper: await buildKeeper(), watcher: await buildWatcher(), network: 'host', env: { SHARE_TUNNEL: 'none', SHARE_DOOR: '8105', SHARE_BACK: '8205', WATCH_BACK: 'http://127.0.0.1:8205/status', WATCH_ANY: '1', WATCH_EVERY: '500' } }), s = planBundle(SHOPS.small()), r = await box.start({ id: s.id, list: s.id, seconds: 600, size: 1e6, parts: (async function* () { yield [s.id, await s.part(s.id)]; })() }), docker = (...a) => run('docker', ...a);
try {
  const w = await newWatch(), name = await box.watch(r.name, { ssh: key.shut, hosts, name: 'har-gow-27', owner: 'sam', repo: 'x', branch: 'main', remotes: [`ssh://${me}${bare}`], to: 'https://one-two.trycloudflare.com', until: Date.now() + 600_000, ...w.there }); let seen; for (let i = 0; i < 60 && !seen; i++) { await new Promise((ok) => setTimeout(ok, 500)); try { seen = run('git', '-C', bare, 'show', 'main:har-gow-27.txt'); } catch { /* not yet */ } } assert.ok(seen, docker('logs', name));
  assert.equal((await openSeen(w.page, 'har-gow-27', seen)).to, r.url); say('it told the repository of the new address over SSH, locked and signed');
  const all = docker('inspect', name) + docker('history', '--no-trunc', docker('inspect', '-f', '{{.Config.Image}}', name)) + docker('logs', name); for (const x of [key.shut.split('\n')[2], w.there.sign, w.there.seal, s.key]) assert.ok(!all.includes(x)); say('none of its keys are in the image, the settings or the log');
  assert.equal(docker('exec', name, 'sh', '-c', 'touch /app/x 2>/dev/null && echo yes || echo no'), 'no'); await box.stop(r.name); assert.ok(!docker('ps', '-a', '--format', '{{.Names}}').includes(r.name)); say('it is gone together with the share');
} finally { writeFileSync(allowed, before); await box.stop(r.name).catch(() => {}); }
process.exit(0);
