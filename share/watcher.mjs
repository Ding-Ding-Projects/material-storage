// A second, small container beside a share, only when the person asked for it. It sees the share's own door and nobody
// can visit it. When the tunnel gets a new address, it puts that address, locked and signed, into the one repository its
// key opens. It knows neither the key of the link nor the person's sign-in, and what it knows lies in memory only.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isLinkName, signSeen, TUNNEL } from '../core/src/lasting.js';

const KEYS = process.env.WATCH_KEYS ?? '/keys', ROOM = process.env.WATCH_ROOM ?? '/tmp', BACK = process.env.WATCH_BACK ?? 'http://127.0.0.1:8090/status', EVERY = Number(process.env.WATCH_EVERY ?? 5000), ANY = process.env.WATCH_ANY === '1';
const log = (...x) => console.log(new Date().toISOString(), ...x), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), born = Date.now();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
while (!existsSync(join(KEYS, 'go.json'))) { if (Date.now() - born > 120_000) { log('nobody said what to watch'); process.exit(1); } await wait(200); }
const o = JSON.parse(readFileSync(join(KEYS, 'go.json'), 'utf8')); rmSync(join(KEYS, 'go.json'), { force: true }); if (!isLinkName(o.name)) process.exit(1);
const ssh = `ssh -i ${join(KEYS, 'id')} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=${join(KEYS, 'hosts')} -o ConnectTimeout=15`, dir = join(ROOM, 'notes');
const git = (...a) => new Promise((ok, no) => execFile('git', ['-C', dir, ...a], { timeout: 90_000, env: { PATH: process.env.PATH, HOME: ROOM, GIT_SSH_COMMAND: ssh, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } }, (e, out, err) => (e ? no(new Error(String(err).trim().split('\n').at(-1) || e.message)) : ok(out.trim()))));
// The usual door of GitHub's SSH first, then the one that also works where only web traffic gets out.
const ways = o.remotes ?? [`ssh://git@github.com/${o.owner}/${o.repo}.git`, `ssh://git@ssh.github.com:443/${o.owner}/${o.repo}.git`];
async function tell(to, until) {
  rmSync(dir, { recursive: true, force: true }); await new Promise((ok, no) => execFile('git', ['init', '-q', dir], { env: { PATH: process.env.PATH, HOME: ROOM } }, (e) => (e ? no(e) : ok()))); let last;
  for (const w of ways) try {
    await git('fetch', '-q', '--depth', '1', w, o.branch); await git('checkout', '-q', '-B', 'now', 'FETCH_HEAD'); writeFileSync(join(dir, `${o.name}.txt`), `${await signSeen(o, o.name, { at: Date.now(), to, until })}\n`);
    await git('add', `${o.name}.txt`); await git('-c', 'user.name=Material Storage', '-c', 'user.email=watcher@localhost', 'commit', '-q', '-m', 'Where a link leads'); await git('push', '-q', w, `now:${o.branch}`); return;
  } catch (e) { last = e; }
  throw last;
}
let to = o.to, until = o.until, quiet = 0, pause = EVERY; log('watching');
for (;;) {
  await wait(pause); pause = EVERY; let s; try { s = await (await fetch(BACK, { signal: AbortSignal.timeout(8000) })).json(); quiet = 0; } catch { if (++quiet >= 12) { log('the share is over'); process.exit(0); } continue; }
  if (!s.url || !(ANY || TUNNEL.test(s.url)) || (s.url === to && s.until <= until + 60_000)) continue;
  try { await tell(s.url, s.until); to = s.url; until = s.until; log('told the page of a new address'); } catch (e) { log('could not tell the page:', e.message); pause = 20_000; }
}
