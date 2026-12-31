// Only for a throwaway Windows computer such as a GitHub Actions runner: installs the published
// version before the newest one, looks at what Setup did, lets the app update itself to the newest
// one, starts the portable version, and removes everything again.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseFiles } from './release-files.mjs';

if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) { console.error('This installs and removes the app, so it only runs on a GitHub Actions computer with Windows.'); process.exit(1); }
const REPO = 'Ding-Ding-Projects/material-storage', headers = { 'user-agent': 'material-storage-check', ...(process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) };
const home = join(process.env.LOCALAPPDATA, 'MaterialStorage'), work = mkdtempSync(join(tmpdir(), 'ms-installed-')), NAME = 'Material Storage.exe', PORT = 9444;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const say = (ok, what, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? ` (${more})` : ''}`); if (!ok) bad++; return ok; };
async function until(fn, seconds) { for (let i = 0; i < seconds * 2; i++) { const v = await fn().catch(() => undefined); if (v) return v; await wait(500); } return undefined; }
const version = (tag) => /^desktop-v(\d+\.\d+\.\d+)-/.exec(tag)?.[1];
// The release holds every app, so each file is asked for by its whole name.
const own = (r, kind) => r.assets.find((a) => a.name === releaseFiles(version(r.tag_name)).windows[kind]);
const folders = () => (existsSync(home) ? readdirSync(home).filter((n) => n.startsWith('app-')) : []);
const endApp = async () => { spawnSync('taskkill', ['/F', '/T', '/IM', NAME], { stdio: 'ignore' }); await wait(1500); };
const userPath = () => spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('Path','User')"], { encoding: 'utf8' }).stdout.trim();

async function page() {
  const l = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(), p = l.find((x) => x.type === 'page' && x.url.startsWith('app://ui'));
  return p?.webSocketDebuggerUrl;
}
async function ask(expression, seconds = 600) {
  const ws = new WebSocket(await page()); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const r = await Promise.race([new Promise((ok) => { ws.onmessage = (e) => ok(JSON.parse(e.data)); ws.onclose = () => ok({ gone: true }); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); }), wait(seconds * 1000).then(() => ({ late: true }))]);
  ws.close(); return r.result?.result?.value ?? r;
}
const drawn = () => until(async () => { const v = await ask("({ frame: !!document.querySelector('.app'), words: document.body.innerText.length, broken: document.querySelectorAll('.error-panel').length })", 10); return v?.frame && v.words > 100 ? v : undefined; }, 90);
const start = (file, args = [], shell = false) => spawn(file, [`--remote-debugging-port=${PORT}`, ...args], { env: { ...process.env, MS_PROFILE: join(work, 'profile') }, stdio: 'ignore', shell });
async function fetchTo(asset) { const r = await fetch(asset.browser_download_url, { headers: { 'user-agent': headers['user-agent'] } }); if (!r.ok) throw new Error(`${asset.name}: ${r.status}`); const f = join(work, asset.name); writeFileSync(f, Buffer.from(await r.arrayBuffer())); return f; }

const every = async () => { const all = []; for (let page = 1; page <= 6; page++) { const l = await (await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers })).json(); all.push(...l); if (l.length < 100) break; } return all; };
const all = (await every()).filter((r) => version(r.tag_name) && !r.draft && !r.prerelease).sort((a, b) => version(b.tag_name).localeCompare(version(a.tag_name), undefined, { numeric: true }));
const [next, before] = all;
console.log(`Newest: ${next.tag_name}. Installing first: ${before.tag_name}.`);
const setup = await fetchTo(own(before, 'setup'));
const code = await new Promise((r) => { const c = spawn(setup, ['--silent'], { stdio: 'ignore' }); c.on('close', r); c.on('error', () => r(-1)); });
say(code === 0, 'Setup ends without a mistake', `code ${code}`);
say(!!(await until(async () => folders().includes(`app-${version(before.tag_name)}`), 60)), 'the older version is installed', folders().join(', '));
const bin = join(home, 'bin'), command = join(bin, 'material-storage.cmd');
say(!!(await until(async () => existsSync(command), 60)), 'the command exists');
say(!!(await until(async () => userPath().toLowerCase().includes(bin.toLowerCase()), 60)), 'the command is on PATH');
say(existsSync(join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs')) && spawnSync('powershell.exe', ['-NoProfile', '-Command', "@(Get-ChildItem \"$env:APPDATA\\Microsoft\\Windows\\Start Menu\" -Recurse -Filter '*Material Storage*.lnk').Count"], { encoding: 'utf8' }).stdout.trim() !== '0', 'the Start menu has a shortcut');
await endApp();
// A window opened after Setup gets the PATH that is stored now.
process.env.Path = `${userPath()};${process.env.Path}`;
start('material-storage', [], true);
const seen = await drawn();
say(!!seen, 'typing the command opens the installed app', JSON.stringify(seen));
if (seen) {
  const status = await ask('materialStorage.updates.status()'); say(status?.version === version(before.tag_name) && status.canInstall, 'it knows that it can update itself', JSON.stringify(status));
  const got = await ask(`materialStorage.updates.download(${JSON.stringify(next.tag_name)})`); say(got?.ok === true, 'it fetches and checks the newest version', JSON.stringify(got));
  if (got?.ok) {
    const began = await ask('materialStorage.updates.restart()', 180); console.log(`     asked to install it: ${JSON.stringify(began)}`);
    const there = say(!!(await until(async () => folders().includes(`app-${version(next.tag_name)}`), 120)), 'the newest version is installed by the app itself', folders().join(', '));
    if (!there) for (const f of [join(home, 'SquirrelSetup.log'), join(home, 'SquirrelUpdate.log'), join(home, 'Squirrel-Update.log'), join(process.env.LOCALAPPDATA, 'SquirrelTemp', 'SquirrelSetup.log'), join(process.env.LOCALAPPDATA, 'SquirrelTemp', 'Squirrel-Update.log')]) if (existsSync(f)) console.log(`--- ${f}\n${readFileSync(f, 'utf8').split('\n').slice(-40).join('\n')}`);
    await wait(8000); await endApp();
    start('material-storage', [], true); const now = await drawn(); say(!!now, 'the command opens the newest version', JSON.stringify(now));
    const s = now && await ask('materialStorage.updates.status()'); say(s?.version === version(next.tag_name), 'it says the newest version', s?.version);
  }
}
await endApp();
const portable = await fetchTo(own(next, 'portable'));
start(portable); const p = await drawn(); say(!!p, 'the portable version opens', JSON.stringify(p));
if (p) { const s = await ask('materialStorage.updates.status()'); say(s?.canInstall === false, 'the portable version says it does not replace itself'); }
await endApp();
spawnSync(join(home, 'Update.exe'), ['--uninstall', '-s'], { stdio: 'ignore' });
say(!!(await until(async () => !userPath().toLowerCase().includes(bin.toLowerCase()), 60)), 'removing it takes the command off PATH');
say(!!(await until(async () => !folders().some((f) => existsSync(join(home, f, NAME))), 60)), 'removing it removes the app', folders().join(', '));
console.log(bad ? `${bad} things went wrong.` : 'Everything held.');
process.exit(bad ? 1 : 0);
