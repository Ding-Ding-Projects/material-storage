// Only for a throwaway Windows computer such as a GitHub Actions runner: opens the published online installer
// the way a person does, with one click and nothing more, and compares what it installed with what the offline
// installer installs. Pictures of its window go into the log.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { releaseFiles } from './release-files.mjs';

if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) { console.error('This installs and removes the app, so it only runs on a GitHub Actions computer with Windows.'); process.exit(1); }
const REPO = 'Ding-Ding-Projects/material-storage', headers = { 'user-agent': 'material-storage-check', ...(process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) };
const home = join(process.env.LOCALAPPDATA, 'MaterialStorage'), work = realpathSync.native(mkdtempSync(join(tmpdir(), 'ms-online-'))), NAME = 'Material Storage.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const say = (ok, what, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? ` (${more})` : ''}`); if (!ok) bad++; return ok; };
async function until(fn, seconds) { for (let i = 0; i < seconds * 4; i++) { const v = await fn(); if (v) return v; await wait(250); } return undefined; }
const version = (tag) => /^desktop-v(\d+\.\d+\.\d+)-/.exec(tag)?.[1], power = (c) => spawnSync('powershell.exe', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).stdout.trim();
const folders = () => (existsSync(home) ? readdirSync(home).filter((n) => n.startsWith('app-') && existsSync(join(home, n, NAME))) : []);
const running = () => spawnSync('tasklist', ['/FI', `IMAGENAME eq ${NAME}`], { encoding: 'utf8' }).stdout.includes('Material'), endApp = async () => { spawnSync('taskkill', ['/F', '/T', '/IM', NAME], { stdio: 'ignore' }); await wait(1500); };
const files = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('Squirrel-')).map((f) => join(f.parentPath, f.name)).map((f) => [relative(dir, f), createHash('sha256').update(readFileSync(f)).digest('hex')]));
async function fetchTo(asset) { const r = await fetch(asset.browser_download_url, { headers: { 'user-agent': headers['user-agent'] } }); if (!r.ok) throw new Error(`${asset.name}: ${r.status}`); const to = join(work, asset.name); writeFileSync(to, Buffer.from(await r.arrayBuffer())); return to; }
/** Only one window of the installer can be open, so one that stayed is closed before the next step. */
const shut = async () => { spawnSync('taskkill', ['/F', '/IM', online.name], { stdio: 'ignore' }); await wait(800); };
const remove = async () => { await endApp(); if (existsSync(join(home, 'Update.exe'))) spawnSync(join(home, 'Update.exe'), ['--uninstall', '-s'], { stdio: 'ignore' }); await until(() => !folders().length, 60); await wait(3000); };
/** A picture of the middle of the screen, small enough to read out of the log. */
function picture(name) {
  const to = join(work, `${name}.jpg`);
  power(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $w = [Math]::Min(560, $s.Width); $h = [Math]::Min(500, $s.Height); $b = New-Object System.Drawing.Bitmap $w, $h; $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen([int](($s.Width - $w) / 2), [int](($s.Height - $h) / 2), 0, 0, $b.Size); $b.Save('${to}', [System.Drawing.Imaging.ImageFormat]::Jpeg)`);
  if (existsSync(to)) console.log(`PICTURE ${name} ${readFileSync(to).toString('base64')}`);
}
const open = (exe) => { const c = spawn(exe, [], { stdio: 'ignore' }); c.ended = new Promise((r) => { c.on('close', r); c.on('error', () => r(-1)); }); return c; };
/** What the window says and which buttons it has, read the way a screen reader does. */
const words = () => power("Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $w = [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, 'Material Storage online installer'))); if ($w) { ($w.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ }) -join ' | ' }");
const press = (name) => power(`Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; $w = [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children', (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, 'Material Storage online installer'))); $b = $w.FindFirst('Descendants', (New-Object Windows.Automation.AndCondition((New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, '${name}')), (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button))))); $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()`);

const every = async () => { const all = []; for (let page = 1; page <= 6; page++) { const l = await (await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers })).json(); all.push(...l); if (l.length < 100) break; } return all; };
const all = (await every()).filter((r) => version(r.tag_name) && !r.draft && !r.prerelease), latest = (await (await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers })).json()).tag_name, next = all.find((r) => r.tag_name === latest) ?? all[0], older = (a, b) => version(a).localeCompare(version(b), undefined, { numeric: true }), before = all.filter((r) => older(r.tag_name, next.tag_name) < 0).sort((a, b) => older(b.tag_name, a.tag_name))[0], V = version(next.tag_name);
/** A release that came out in the middle is a different one from the one measured at the start, so then all of it is done once more. */
async function again() { if (process.env.ONCE_MORE) return; const now = (await (await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers })).json()).tag_name; if (now !== next.tag_name) { console.log(`     ${now} came out meanwhile, so this starts again.`); await remove(); process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, ONCE_MORE: '1' } }).status ?? 1); } }
const find = (r, kind) => r.assets.find((a) => a.name === releaseFiles(version(r.tag_name)).windows[kind]), online = find(next, 'online'), offline = find(next, 'setup');
if (!say(!!online && !!offline, 'the release has both installers', next.tag_name)) process.exit(1);
const exe = await fetchTo(online), big = await fetchTo(offline); say(statSync(exe).size < 1e6 && statSync(big).size > 1e8, 'one is small and the other holds the app', `${statSync(exe).size} and ${statSync(big).size} bytes`);

await new Promise((r) => { spawn(big, ['--silent'], { stdio: 'ignore' }).on('close', r); }); await until(() => folders().includes(`app-${V}`), 90); await wait(5000); await endApp();
const want = files(join(home, `app-${V}`)), root = readdirSync(home).sort(); await remove(); say(!folders().length, 'the offline installation is measured and removed', `${Object.keys(want).length} files`);

// No internet: only this one program is kept off the network.
power(`New-NetFirewallRule -DisplayName ms-online -Direction Outbound -Action Block -Program '${exe}' -Enabled True; Set-NetFirewallProfile -All -Enabled True`); let c = open(exe);
say(!!(await until(() => /No internet/.test(words()), 60)), 'without the internet it says so'); picture('no-internet'); say(/Offline installer/.test(words()) && /Try again/.test(words()) && /Nothing was changed/.test(words()), 'and names the offline installer', words()); say(!folders().length, 'and nothing was installed');
power("Remove-NetFirewallRule -DisplayName ms-online"); press('Try again'); await until(() => /Downloading/.test(words()), 40); picture('downloading'); console.log(`     ${words()}`);
press('Cancel'); say((await c.ended) === 2 && !folders().length && !existsSync(`${home}-online`), 'Try again goes on by itself, and Cancel stops it and leaves nothing');

// One click and nothing more.
c = open(exe); await until(() => folders().includes(`app-${V}`), 240); await until(() => /Ready/.test(words()), 60); picture('ready'); const code = await Promise.race([c.ended, wait(60_000).then(() => 'still open')]);
if (code) console.log(`     ${words()}`); await shut();
if (folders().join() !== `app-${V}`) await again();
say(code === 0 && folders().join() === `app-${V}`, 'one click installs the newest version', `code ${code}, ${folders()}`); say(!!(await until(running, 30)), 'and the app starts by itself'); await wait(8000); await endApp();
const got = files(join(home, `app-${V}`)), differs = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter((f) => want[f] !== got[f]); say(!differs.length, 'every file is the same as after the offline installer', differs.slice(0, 5).join(', ')); say(root.every((f) => readdirSync(home).includes(f)), 'and so are the files beside them', root.join(', '));
say(power(`@(Get-ChildItem "$env:APPDATA\\Microsoft\\Windows\\Start Menu" -Recurse -Filter '*Material Storage*.lnk').Count`) !== '0', 'it is in the Start menu');

c = open(exe); say(!!(await until(() => /It is already here/.test(words()), 40)), 'opened again it says that the app is here'); picture('already-here'); c.kill(); await c.ended; await remove();

// Over an older version: that one's own updater does the work.
await new Promise((r) => { fetchTo(find(before, 'setup')).then((f) => spawn(f, ['--silent'], { stdio: 'ignore' }).on('close', r)); }); await until(() => folders().length, 90); await wait(5000); await endApp();
c = open(exe); const up = await Promise.race([c.ended, wait(300_000).then(() => 'still open')]); if (up) { picture('update'); console.log(`     ${words()}`); } await shut();
say(up === 0 && folders().includes(`app-${V}`), 'over an older version it brings the newest', `code ${up}, ${folders()}`); say(!!(await until(running, 30)), 'and starts it');
await remove(); say(!folders().length, 'the ordinary way removes it');
if (bad) await again();
console.log(bad ? `${bad} things went wrong.` : 'Everything held.'); process.exit(bad ? 1 : 0);
