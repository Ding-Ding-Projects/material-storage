// The helper process that locks, opens, sends and mounts. The window stays quick while it works, and it
// keeps the keys away from the page. It speaks with the main process only.
import { packError } from '@material-storage/core/storage';
import { createDrives } from '@material-storage/core/drives';
import { nodePlatform } from '@material-storage/core/node';
import { loopback } from '@material-storage/core/platform/loopback';
import config from '@material-storage/core/config';
import { createLetters } from './drive/many.mjs';
import { createRadicle } from './radicle.mjs';
import { createOutside } from './outside.mjs';
import { createGithubCli } from './local/github-cli.mjs';
import { createDockerCli } from './local/docker-cli.mjs';
import { createLive } from './live.mjs';
import { createVpnRunner } from './vpn.mjs';
import { createHome } from './home.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const door = process.parentPort, waiting = new Map(); let n = 0;
const ask = (what, value) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); door.postMessage({ ask: what, id: n, value }); });
const news = (name, value) => door.postMessage({ news: name, value });
const { dir, name, temp, programs, vpnDir } = JSON.parse(process.env.MS_ENGINE);

let storage, drive, outside;
const kvLater = {}, radicle = createRadicle({ dir, bin: process.env.MS_RADICLE || programs || '' });
const platform = nodePlatform({ dir, name, config, loopback, secret: { put: (t) => ask('seal', t), get: (t) => ask('open', t) }, drive: { unmount: async () => { await drive?.unmount(); await outside?.close(); } }, radicle, home: createHome(), vpn: createVpnRunner({ dirs: [process.env.MS_VPN, vpnDir] }) });
const wipe = platform.wipe; platform.wipe = async (v) => { await wipe(v); if (platform.can.radicle) await radicle.wipe(v); };
Object.assign(kvLater, platform.kv);
// The page of a shared link lies beside this file in the packaged app, and is made on the spot while developing.
const beside = (f) => readFile(new URL(f, import.meta.url), 'utf8'), maker = '../../share/build.mjs';
platform.live = createLive({ dir, kv: platform.kv, tell: () => { news('shares', {}); void storage?.follow(); }, assets: async () => { try { return { page: await beside('./share.html'), keeper: await beside('./keeper.mjs'), watcher: await beside('./watcher.mjs'), lasting: await beside('./lasting.html') }; } catch { const m = await import(new URL(maker, import.meta.url)); return { page: await m.buildPage(), keeper: await m.buildKeeper(), watcher: await m.buildWatcher(), lasting: await m.buildLasting() }; } } });
platform.githubCli = createGithubCli({ root: join(dir, 'tools', 'github-cli'), exe: process.env.MS_GH || undefined }); platform.can.githubCli = true;
platform.dockerCli = createDockerCli({ root: join(dir, 'tools', 'docker-cli'), exe: process.env.MS_DOCKER || undefined }); platform.can.dockerCli = true;
platform.driveOn = (id) => !!drive?.on(id); platform.driveOff = async (id) => { await drive?.off(id); };
const ready = (async () => {
  storage = await createDrives(platform, { emit: news });
  const vault = () => { const s = storage.me; return s && !s.hold ? storage.vault : null; };
  drive = createLetters({ storage: () => storage, label: (id) => storage.name(id), kv: platform.kv, dir, need: (id) => ask('need', id), tell: () => news('drive', {}) });
  // A file stays in the drive it was opened from, whichever one is shown when it is saved.
  outside = createOutside({ vault: (id) => storage.holds(id)?.vault ?? null, changed: (id) => { storage.holds(id)?.soon(1500); }, temp, open: (p) => ask('show', p) });
  let was = false; const look = () => { const on = !!vault(); if (on && !was) void drive.again().then(() => news('drive', {})); was = on; }; look(); setInterval(look, 1500).unref();
  return { ...drive.ops, 'drive.open': async ({ in: id } = {}) => { const at = drive.at(id); if (at) await ask('show', process.platform === 'win32' ? `${at}\\` : at); return {}; }, outside: (o) => outside.open(o.id) };
})();

door.on('message', async ({ data: m }) => {
  if (m.answer) { const w = waiting.get(m.answer); waiting.delete(m.answer); if (m.error) w?.no(new Error(m.error)); else w?.ok(m.value); return; }
  if (m.op === 'close') { await ready.catch(() => {}); await drive?.unmount().catch(() => {}); await outside?.close(); await platform.live.close(); await storage?.close(); await radicle.stop(); door.postMessage({ id: m.id, value: {} }); return; }
  try { const more = await ready, value = Object.hasOwn(more, m.op) ? await more[m.op](m.o ?? {}) : await storage.call(m.op, m.o); door.postMessage({ id: m.id, value }); } catch (e) { door.postMessage({ id: m.id, failed: packError(e) }); }
});
