// The tools that change a computer, tried for real on a throwaway one: virtual disks, installers, an editor,
// servers in containers, and an Ollama that is fetched, given a tiny model, asked something and removed.
import { existsSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!process.env.CI) { console.log('This changes the computer it runs on, so it only runs in GitHub Actions.'); process.exit(1); }
const root = await mkdtemp(join(tmpdir(), 'ms-check-'));
let bad = 0;
// Runners share their addresses, so GitHub's limit for strangers is often used up; the run's own token is sent to that address alone.
const plain = globalThis.fetch;
if (process.env.GH_TOKEN) globalThis.fetch = (u, o = {}) => (new URL(String(u?.url ?? u)).origin === 'https://api.github.com' ? plain(u, { ...o, headers: { ...Object.fromEntries(new Headers(o.headers)), authorization: `Bearer ${process.env.GH_TOKEN}` } }) : plain(u, o));
const step = async (what, f) => { const at = Date.now(); try { const r = await f(); console.log(`ok   ${what}${r === undefined ? '' : ` (${typeof r === 'string' ? r : JSON.stringify(r)})`} ${((Date.now() - at) / 1000).toFixed(1)}s`); return r; } catch (e) { bad++; console.log(`FAIL ${what}: ${e.message}`); return undefined; } };
const must = (x, why) => { if (!x) throw new Error(why); };

// A server program of our own, not Minecraft: it only prints what a server prints and obeys "stop".
/** A small server of our own, not Minecraft: it says it is ready, listens, saves and stops the same way. */
async function ownServer() {
  const { execFileSync } = await import('node:child_process'), { createHash } = await import('node:crypto'), { mkdirSync, readFileSync, writeFileSync, existsSync: there } = await import('node:fs');
  const src = join(root, 'src'); mkdirSync(src);
  writeFileSync(join(src, 'Main.java'), `public class Main { public static void main(String[] a) throws Exception { System.out.println("[12:00:00] [Server thread/INFO]: Done (1.0s)! For help, type \\"help\\""); java.nio.file.Files.writeString(java.nio.file.Path.of("made-inside.txt"), String.valueOf(Runtime.getRuntime().maxMemory() >> 20)); var s = new java.net.ServerSocket(25577); new Thread(() -> { try { for (;;) { var c = s.accept(); new Thread(() -> { try { int n = c.getInputStream().read(new byte[4096]); c.getOutputStream().write(("SERVER heard " + n).getBytes()); c.close(); } catch (Exception e) { } }).start(); } } catch (Exception e) { } }).start(); var in = new java.io.BufferedReader(new java.io.InputStreamReader(System.in)); for (String l; (l = in.readLine()) != null; ) if (l.equals("stop")) { System.out.println("[12:00:01] [Server thread/INFO]: Stopping"); s.close(); return; } } }`);
  await step('a small server is made', () => { execFileSync('docker', ['run', '--rm', '--user', `${process.getuid()}:${process.getgid()}`, '-v', `${src}:/w`, '-w', '/w', 'eclipse-temurin:21-jdk', 'sh', '-c', 'javac Main.java && jar cfe server.jar Main Main.class'], { stdio: 'inherit' }); });
  const jar = readFileSync(join(src, 'server.jar')), sum = (b) => createHash('sha1').update(b).digest('hex');
  const version = Buffer.from(JSON.stringify({ javaVersion: { majorVersion: 21 }, downloads: { server: { url: 'https://piston-data.mojang.com/server.jar', sha1: sum(jar), size: jar.length } } })), manifest = JSON.stringify({ versions: [{ id: '1.0-own', type: 'release', url: 'https://piston-meta.mojang.com/v.json', sha1: sum(version) }] });
  const { createManager } = await import('../desktop/src/local/minecraft/manager.mjs'), m = createManager({ dir: join(root, 'servers'), fetcher: async (u) => new Response(u.endsWith('manifest_v2.json') ? manifest : u.endsWith('v.json') ? version : jar) });
  const ask = async (op, more) => { const r = await m.action({ op, ...more }); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output || 'null'); }, until = async (f, why) => { for (let i = 0; i < 240; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error(why); };
  return { m, ask, until, there, readFileSync, writeFileSync, execFileSync };
}
/** The same on "another" computer: this one's Docker, reached over SSH. */
async function far() {
  const { ask, until, there, readFileSync, writeFileSync, execFileSync } = await ownServer(), where = `far:${process.env.MS_TEST_DOCKER_HOST}`;
  const { id } = await ask('mc-create', { name: 'Away', version: '1.0-own', where, port: 25577, memoryMb: 512 }), files = join(root, 'servers', id, 'files'), view = () => ask('mc-view', { id });
  const ps = (...a) => String(execFileSync('docker', a)).trim();
  await ask('mc-download', { id }); await ask('mc-accept', { id, accept: true }); writeFileSync(join(files, '點心 list.txt'), 'here');
  await step('its files travel there and it starts', async () => { await ask('mc-start', { id }); await until(async () => (await view()).state === 'running', `it did not start: ${(await view()).log.join('\n')}`); must((await view()).away === true, 'it is not known where the files are'); must(ps('exec', `material-minecraft-${id}`, 'cat', '/server/點心 list.txt') === 'here', 'a file is missing there'); must(!there(join(files, 'made-inside.txt')), 'it ran here'); });
  await step('its lists are read from there while it runs', async () => { ps('exec', `material-minecraft-${id}`, 'sh', '-c', `echo '[{"name":"Robin","uuid":"1"}]' > /server/whitelist.json`); must((await ask('mc-players', { id })).allowed[0] === 'Robin', JSON.stringify(await ask('mc-players', { id }))); });
  await step('it stops when asked and its files come back whole', async () => { ps('exec', `material-minecraft-${id}`, 'rm', '/server/點心 list.txt'); await ask('mc-stop', { id }); await until(async () => (await view()).state === 'stopped', 'it did not stop'); const v = await view(); must(v.away === false && !v.crashed, JSON.stringify(v)); must(Number(readFileSync(join(files, 'made-inside.txt'), 'utf8')) > 400 && !there(join(files, '點心 list.txt')) && there(join(files, 'whitelist.json')), 'not the files from there'); must(!ps('ps', '-aq', '--filter', 'label=material-storage.minecraft'), 'a container is left'); writeFileSync(join(files, 'made-inside.txt'), 'mine'); });
  await step('a lost connection loses nothing', async () => {
    await ask('mc-start', { id }); await until(async () => (await view()).state === 'running', 'it did not start'); execFileSync('pkill', ['-KILL', '-f', `[d]ocker.*run.*material-minecraft-${id}`]);
    await until(async () => (await view()).state === 'stopped', 'it was not noticed'); must((await view()).away === true, 'the files are thought to be here'); must(ps('ps', '-q', '--filter', `name=material-minecraft-${id}`), 'it does not run there');
    let why = ''; await ask('mc-start', { id }).catch((e) => { why = e.message; }); must(/still runs/.test(why), why); why = ''; await ask('mc-settings-set', { id, values: { motd: 'x' } }).catch((e) => { why = e.message; }); must(/newest files/.test(why), why);
    await ask('mc-bring', { id }); must((await view()).away === false && Number(readFileSync(join(files, 'made-inside.txt'), 'utf8')) > 400, 'they did not come back'); must(!ps('ps', '-aq', '--filter', 'label=material-storage.minecraft'), 'a container is left');
  });
  await step('moved back to this computer it leaves nothing there', async () => { await ask('mc-where', { id, where: 'here' }); must(!ps('volume', 'ls', '-q', '--filter', `name=material-minecraft-${id}`), 'the volume is left'); });
  await step('a computer that cannot be reached is named', async () => { await ask('mc-where', { id, where: 'far:someone@127.0.0.1:29' }); let why = ''; await ask('mc-start', { id }).catch((e) => { why = e.message; }); must(/could not be reached/.test(why), why); must(!(await view()).away, 'the files are thought to be there'); });
}
async function boxes() {
  const { ask, until, there, readFileSync, writeFileSync, execFileSync } = await ownServer();
  const { id } = await ask('mc-create', { name: 'Own', version: '1.0-own', where: 'docker', port: 25577, memoryMb: 512 });
  await ask('mc-download', { id }); await ask('mc-accept', { id, accept: true }); await ask('mc-settings-set', { id, values: { 'white-list': 'true' } });
  await step('it starts in a container and answers on its port', async () => { await ask('mc-start', { id }); await until(async () => (await ask('mc-view', { id })).state === 'running', 'it did not start'); const { connect } = await import('node:net'); await until(() => new Promise((ok) => { const s = connect(25577, '127.0.0.1', () => { s.destroy(); ok(true); }).on('error', () => ok(false)); }), 'the port is closed'); });
  await step('its files belong to the person, and its memory is the one asked for', () => { const f = join(root, 'servers', id, 'files', 'made-inside.txt'), n = Number(readFileSync(f, 'utf8')); must(n > 400 && n <= 512, `${n} MB`); writeFileSync(f, 'mine'); });
  await step('its approval door runs in a container too: strangers are asked for proof and people on the list get through', async () => {
    const { join: play } = await import('../desktop/test/door-player.mjs');
    writeFileSync(join(root, 'servers', id, 'files', 'whitelist.json'), JSON.stringify([{ name: 'Robin', uuid: '1' }]));
    const d = await ask('mc-door-set', { id, on: true, port: 25566, pagePort: 25580 }); must(d.open, 'it is closed');
    must(String(execFileSync('docker', ['ps', '-q', '--filter', `name=material-minecraft-${id}-door`])).trim(), 'no container');
    const through = await play(25566, 'Robin', {}); must(/^SERVER heard/.test(through.server ?? ''), `Robin: ${JSON.stringify(through)}`);
    const no = await play(25566, 'nobody_x9q', {}); must((process.env.NO_MOJANG ? /could not be asked/ : /could not be verified/).test(no.words ?? ''), `the stranger: ${JSON.stringify(no)}`);
    const page = await fetch('http://127.0.0.1:25580/'); must(page.ok && (await page.text()).includes('Own'), 'no page');
    const wrong = await fetch('http://127.0.0.1:25580/', { method: 'POST', body: new URLSearchParams({ code: 'AAAA-AAAA' }) }); must(wrong.status === 400, `a wrong code: ${wrong.status}`);
    await ask('mc-door-set', { id, on: false, port: 25566, pagePort: 25580 }); must(!String(execFileSync('docker', ['ps', '-aq', '--filter', `name=material-minecraft-${id}-door`])).trim(), 'the container is left');
  });
  await step('it stops when asked and leaves no container', async () => { await ask('mc-stop', { id }); await until(async () => (await ask('mc-view', { id })).state === 'stopped', 'it did not stop'); must((await ask('mc-view', { id })).crashed === false, 'it counts as broken'); must(!String(execFileSync('docker', ['ps', '-aq', '--filter', `name=material-minecraft-${id}`])).trim(), 'the container is left'); must(there(join(root, 'servers', id, 'files', 'server.jar')), 'the files are gone'); });
}

async function installers() {
  const { copyFileSync, cpSync, existsSync: there, mkdirSync, readFileSync, rmSync, writeFileSync } = await import('node:fs');
  const { execFileSync, spawnSync } = await import('node:child_process'), ps = (x) => String(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', x])).trim();
  const { createMachines } = await import('../desktop/src/machines/index.mjs'), machines = createMachines({ appData: root, documents: root, tools: join(root, 'tools') });
  const from = join(root, 'demo'); mkdirSync(join(from, 'data', '點心 $x'), { recursive: true });
  // A real small program of Windows, so the shortcut and the icon have something to show.
  copyFileSync(join(process.env.SystemRoot, 'System32', 'whoami.exe'), join(from, 'demo.exe'));
  writeFileSync(join(from, 'data', '點心 $x', 'a {b} & c.txt'), 'words'); writeFileSync(join(root, 'licence.txt'), 'You may use it. 你可以用。');
  // Two small programs of our own: one notes what it was told, the other is a real Windows service that does the same.
  const pub = process.env.PUBLIC, stepLog = join(pub, 'ms-step.txt'), serviceLog = join(pub, 'ms-service.txt'), csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const compiled = (name, source, more = []) => { const at = join(root, `${name}.cs`); writeFileSync(at, source); execFileSync(csc, ['/nologo', `/out:${join(from, `${name}.exe`)}`, ...more, at], { stdio: 'inherit' }); };
  compiled('step', 'static class P { static void Main(string[] a) { System.IO.File.AppendAllText(System.Environment.GetEnvironmentVariable("PUBLIC") + @"\\ms-step.txt", string.Join("|", a) + "\\n"); } }');
  compiled('service', 'class S : System.ServiceProcess.ServiceBase { static string[] a; static void Note(string s) { System.IO.File.AppendAllText(System.Environment.GetEnvironmentVariable("PUBLIC") + @"\\ms-service.txt", s + "\\n"); } protected override void OnStart(string[] x) { Note("start " + string.Join("|", a)); } protected override void OnStop() { Note("stop"); } static void Main(string[] args) { a = args; Run(new S()); } }', ['/reference:System.ServiceProcess.dll']);
  const said = (f) => (there(f) ? readFileSync(f, 'utf8').trim().split(/\r?\n/) : []), service = (n) => ps(`$s = Get-Service -Name '${n}' -ErrorAction SilentlyContinue; if ($s) { "$($s.Status) $($s.DisplayName)" }; exit 0`);
  const variable = (all) => ps(`$k = ${all ? "[Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment')" : "[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')"}; [string]$k.GetValue('DEMO_WORDS', '', 'DoNotExpandEnvironmentNames')`);
  const kept = `Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall`;
  const listed = (name) => ps(`Get-ChildItem 'HKCU:\\${kept}','HKLM:\\${kept}' | Get-ItemProperty | Where-Object { $_.DisplayName -like '${name}*' } | ForEach-Object { $_.DisplayVersion }`);
  // What an install does besides files: the search path, a kind of file and two values. Looked at as it is written, with nothing expanded.
  const searchPath = (all) => ps(`$k = ${all ? "[Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment')" : "[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')"}; [string]$k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')`);
  const reg = (all, key, name) => ps(`$k = [Microsoft.Win32.Registry]::${all ? 'LocalMachine' : 'CurrentUser'}.OpenSubKey('Software\\${key}'); if ($k) { [string]$k.GetValue('${name}') }`);
  // A path of a person's own, with a name in % signs and a ; at its end, has to come back just so.
  ps("$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment'); $k.SetValue('Path', '%USERPROFILE%\\own tools;C:\\two;', 'ExpandString')");
  const quiet = { exe: ['/quiet'], inno: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], nsis: ['/S'] };
  const go = (file, args) => { const r = spawnSync(file, args, { encoding: 'utf8', timeout: 180_000 }); must(r.status === 0, `${file} ended with ${r.status} ${r.stderr ?? ''}`); };
  const until = async (f, why) => { for (let i = 0; i < 60; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 500)); } throw new Error(why); };
  for (const kind of ['exe', 'inno', 'nsis', 'msi']) for (const everyone of kind === 'exe' ? [false] : [false, true]) {
    const name = `Demo ${kind} ${everyone ? 'all' : 'me'}`, about = { folder: from, name, publisher: 'Us & "them"', main: 'demo.exe', kind, everyone, desktop: true, open: true, ...(kind === 'exe' ? {} : { path: true, types: [{ ext: `.demo${kind}`, name: 'A demo & 示範' }], values: [{ key: `Software\\Demo ${kind}\\Own`, name: 'Level', data: '7', number: true }, { key: `Software\\Demo ${kind}\\Own`, name: 'Word', data: 'a $b "c" {d} [e]' }], vars: [{ name: 'DEMO_WORDS', data: '%TEMP%\\a $b {c} [d]' }], steps: [{ program: 'step.exe', args: 'in "x y" $z {w} [v]' }, { program: 'step.exe', args: 'again' }, { program: 'step.exe', args: 'out "x y"', leaving: true }], services: everyone ? [{ name: `demo-${kind}`, title: 'Demo & service', program: 'service.exe', args: '--say "a b" $c {d}' }] : [], pages: { welcome: true } }), licence: join(root, 'licence.txt') };
    const base = kind === 'nsis' || kind === 'inno' || kind === 'msi' || kind === 'exe' ? (everyone ? process.env.ProgramFiles : join(process.env.LOCALAPPDATA, 'Programs')) : '', into = join(base, name), file = join(into, 'data', '點心 $x', 'a {b} & c.txt');
    const links = [join(everyone ? process.env.ProgramData : process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${name}.lnk`), ...(kind === 'exe' ? [] : [join(everyone ? process.env.PUBLIC : process.env.USERPROFILE, 'Desktop', `${name}.lnk`)])];
    const before = searchPath(everyone); rmSync(stepLog, { force: true }); rmSync(serviceLog, { force: true });
    const make = async (version) => { const r = await machines({ op: 'setup-build', ...about, version }); must(r.ok, r.error); return r.value.target; };
    let setup = '', newer = '';
    await step(`${name}: made in two versions`, async () => { setup = await make('1.0.0'); newer = await make('1.1.0'); });
    if (!setup || !newer) continue;
    const install = (f) => (kind === 'msi' ? go('msiexec.exe', ['/i', f, '/qn', '/norestart']) : go(f, quiet[kind]));
    await step(`${name}: installs its files, shortcuts and entry`, () => { install(setup); must(readFileSync(file, 'utf8') === 'words', 'the file is not there'); for (const l of links) must(there(l), `no ${l}`); must(listed(name) === '1.0.0', `listed: ${listed(name)}`); must(String(execFileSync(join(into, 'demo.exe'))).includes('\\'), 'it does not run'); });
    await step(`${name}: the newer one takes its place`, () => { install(newer); must(listed(name) === '1.1.0', `listed: ${listed(name)}`); });
    if (kind !== 'exe') await step(`${name}: the search path, the kind of file and the values are there`, () => {
      const now = searchPath(everyone), tail = now.slice(before.length).replace(/^;+|[;\\]+$/g, ''); must(now.startsWith(before) && tail.toLowerCase() === into.toLowerCase(), `the path: ${now.slice(-200)}`);
      const id = `Demo${kind}${everyone ? 'all' : 'me'}.demo${kind}`, run = reg(everyone, `Classes\\${id}\\shell\\open\\command`, ''); must(run.toLowerCase() === `"${join(into, 'demo.exe')}" "%1"`.toLowerCase(), `opens with: ${run}`);
      must(reg(everyone, `Classes\\${id}`, '') === 'A demo & 示範', 'the name of the kind'); const own = `Demo ${kind}\\Own`; must(reg(everyone, own, 'Level') === '7' && reg(everyone, own, 'Word') === 'a $b "c" {d} [e]', `values: ${reg(everyone, own, 'Word')}`);
    });
    if (kind !== 'exe') await step(`${name}: its own steps ran, its variable is there${everyone ? ' and its service runs' : ''}`, async () => {
      const once = ['in|x y|$z|{w}|[v]', 'again']; must(said(stepLog).join() === [...once, ...once].join(), `steps: ${said(stepLog).join(' / ')}`); must(variable(everyone) === '%TEMP%\\a $b {c} [d]', `variable: ${variable(everyone)}`);
      if (everyone) { await until(() => service(`demo-${kind}`) === 'Running Demo & service', `service: ${service(`demo-${kind}`)}`); must(said(serviceLog).join() === 'start --say|a b|$c|{d},stop,start --say|a b|$c|{d}', `service: ${said(serviceLog).join(' / ')}`); }
    });
    writeFileSync(join(into, 'mine.txt'), 'keep');
    await step(`${name}: is removed, and what a person added stays`, async () => {
      if (kind === 'msi') go('msiexec.exe', ['/x', newer, '/qn', '/norestart']);
      else go(join(into, kind === 'inno' ? 'unins000.exe' : 'uninstall.exe'), quiet[kind]);
      await until(() => !there(join(into, 'demo.exe')) && !links.some(there), 'something is left'); await until(() => !listed(name), 'it is still listed');
      must(readFileSync(join(into, 'mine.txt'), 'utf8') === 'keep' && !there(join(into, 'data')), 'the wrong things are left');
      if (kind !== 'exe') { const end = (x) => (kind === 'msi' ? x.replace(/;+$/, '') : x); /* Windows Installer itself leaves out a ; at the very end. */ must(end(searchPath(everyone)) === end(before), `the search path was ${before.slice(-120)} and is ${searchPath(everyone).slice(-120)}`); must(!reg(everyone, `Demo ${kind}\\Own`, 'Level') && !reg(everyone, `Classes\\Demo${kind}${everyone ? 'all' : 'me'}.demo${kind}`, ''), 'values are left'); must(said(stepLog).at(-1) === 'out|x y' && said(stepLog).length === 5, `steps: ${said(stepLog).join(' / ')}`); must(!variable(everyone), 'the variable is left'); if (everyone) { must(!service(`demo-${kind}`), 'the service is left'); must(said(serviceLog).at(-1) === 'stop', 'the service was not stopped'); } }
    });
  }
  const ask = async (op, more) => { const r = await machines({ op, ...more }); if (!r.ok) throw new Error(r.error); return r.value; };
  const same = (folder) => { must(readFileSync(join(folder, 'data', '點心 $x', 'a {b} & c.txt'), 'utf8') === 'words', 'the file is not the same'); must(there(join(folder, 'demo.exe')), 'no program'); };
  // Squirrel starts every program of the folder once, and a service cannot be started that way, so it gets a folder without one.
  const lone = join(root, 'lone'); cpSync(from, lone, { recursive: true, filter: (f) => !/(step|service)\.exe$/.test(f) });
  const one = { folder: lone, name: 'Demo squirrel', version: '1.0.0', publisher: 'Us & "them"', main: 'demo.exe', kind: 'squirrel' }, home = join(process.env.LOCALAPPDATA, 'Demosquirrel');
  const out = await step('Squirrel: made', async () => (await ask('setup-build', one)).target);
  if (out) {
    await step('Squirrel: installs for one account', async () => { go(join(out, 'Setup.exe'), ['--silent']); await until(() => there(join(home, 'app-1.0.0', 'demo.exe')) && there(join(home, 'Update.exe')), 'it is not installed'); same(join(home, 'app-1.0.0')); await until(() => listed('Demo') !== '', 'it is not listed'); });
    await step('Squirrel: is removed', async () => { go(join(home, 'Update.exe'), ['--uninstall', '-s']); await until(() => !there(join(home, 'app-1.0.0', 'demo.exe')), 'the program is left'); });
    await step('its package opens again as a project', async () => { const { readdirSync } = await import('node:fs'), r = await ask('setup-open', { file: join(out, readdirSync(out).find((n) => n.endsWith('.nupkg'))) }); same(r.folder); must(r.name === 'Demo squirrel' && r.version === '1.0.0', JSON.stringify(r)); });
  }
  const more = { ...one, path: true, types: [{ ext: '.demox', name: 'A demo' }] };
  await step('an MSI opens again as a project, with its search path and kind of file', async () => { const r = await ask('setup-open', { file: (await ask('setup-build', { ...more, name: 'Demo again', kind: 'msi' })).target }); same(r.folder); must(r.name === 'Demo again' && r.version === '1.0.0' && r.publisher === 'Us & "them"' && r.main === 'demo.exe' && r.path && r.types[0]?.ext === '.demox' && r.types[0].name === 'A demo', JSON.stringify(r)); return r.missed.join(', ') || 'nothing left out'; });
  for (const kind of ['inno', 'nsis', 'msi']) await step(`what a program needs first is looked at (${kind})`, async () => {
    const build = Number(ps("(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').CurrentBuildNumber")), name = `Demo needs ${kind}`, into = join(process.env.LOCALAPPDATA, 'Programs', name), tryIt = async (needs, version) => { const f = (await ask('setup-build', { ...one, name, version, kind, needs })).target; return kind === 'msi' ? spawnSync('msiexec.exe', ['/i', f, '/qn', '/norestart'], { timeout: 180_000 }).status : spawnSync(f, quiet[kind], { timeout: 180_000 }).status; };
    must(build < 22000, `this check needs an older Windows than build ${build}`); const no = await tryIt(['dotnet48', 'windows11'], '1.0.0'); must(no !== 0 && !there(join(into, 'demo.exe')), `it went on without Windows 11 (${no})`);
    const yes = await tryIt(['dotnet48', 'vcredist', 'webview2'], '1.0.1'); must(yes === 0 && there(join(into, 'demo.exe')), `it did not see what is here (${yes})`);
  });
  await step('an MSI with a service and a variable opens again with both', async () => { const want = { vars: [{ name: 'DEMO_AGAIN', data: 'a {b} [c]' }], services: [{ name: 'demo-again', title: 'Again & again', program: 'service.exe', args: '--x [y]', auto: false }] }; const r = await ask('setup-open', { file: (await ask('setup-build', { ...more, ...want, folder: from, everyone: true, name: 'Demo served', kind: 'msi' })).target }); must(r.everyone === true && JSON.stringify(r.vars) === JSON.stringify(want.vars) && JSON.stringify(Object.entries(r.services[0]).sort()) === JSON.stringify(Object.entries(want.services[0]).sort()), JSON.stringify([r.vars, r.services, r.everyone])); });
  await step('an NSIS setup opens again as a folder', async () => { const r = await ask('setup-open', { file: (await ask('setup-build', { ...more, name: 'Demo nsis again', kind: 'nsis' })).target }); same(r.folder); must(r.name === 'Demo nsis again' && r.version === '1.0.0' && r.publisher === 'Us & "them"', JSON.stringify(r)); });
  await step('an Inno setup is refused in words, since it cannot be read without running it', async () => { const r = await machines({ op: 'setup-open', file: (await ask('setup-build', { ...more, name: 'Demo inno again', kind: 'inno' })).target }); must(!r.ok && /without running it/.test(r.error), JSON.stringify(r)); });
  // A certificate made for this throwaway computer and trusted by nobody.
  ps("$env:PSModulePath = \"$PSHOME\\Modules\"; Import-Module Microsoft.PowerShell.Security, PKI; New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=Demo check' -CertStoreLocation Cert:\\CurrentUser\\My | Out-Null");
  await step('setups are signed with a certificate of the computer, and Windows says by whom', async () => {
    const c = (await ask('setup-certs')).find((x) => x.name === 'Demo check'); must(c, 'the certificate is not in the list');
    await step('an MSIX is built, signed, installed by Windows itself, found by its name and removed', async () => {
      const r = await ask('setup-build', { ...one, name: 'Demo store', kind: 'msix', path: true, types: [{ ext: '.demostore', name: 'A demo & 示範' }], sign: { id: c.id } }), at = r.target.replaceAll("'", "''"); must(r.signed, 'it is not signed');
      ps(`$env:PSModulePath = "$PSHOME\\Modules"; $f = Join-Path $env:TEMP 'demo.cer'; Export-Certificate -Cert Cert:\\CurrentUser\\My\\${c.id} -FilePath $f | Out-Null; Import-Certificate -FilePath $f -CertStoreLocation Cert:\\LocalMachine\\TrustedPeople | Out-Null`);
      ps(`$ErrorActionPreference = 'Stop'; Import-Module Appx; Add-AppxPackage -Path '${at}'`);
      const found = ps("(Get-AppxPackage -Name '*Demostore').InstallLocation"); must(found && readFileSync(join(found, 'data', '點心 $x', 'a {b} & c.txt'), 'utf8') === 'words', `not installed: ${found}`);
      // Its name is a link that only Windows can follow, so it is looked for in the list and then asked for.
      const names = (await import('node:fs')).readdirSync(join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps')); must(names.includes('demo.exe'), `it is not found by its name: ${names}`);
      ps("Get-AppxPackage -Name '*Demostore' | Remove-AppxPackage"); must(!ps("(Get-AppxPackage -Name '*Demostore').InstallLocation"), 'it is left'); ps(`certutil.exe -delstore TrustedPeople ${c.id} | Out-Null; if ($LASTEXITCODE) { throw 'the certificate stayed trusted' }`);
    });
    for (const kind of ['exe', 'inno', 'msi']) { const r = await ask('setup-build', { ...one, name: `Demo signed ${kind}`, kind, sign: { id: c.id } }); must(r.signed === 'untrusted', `${kind}: ${r.signed}`); must(ps(`$env:PSModulePath = "$PSHOME\\Modules"; (Get-AuthenticodeSignature -LiteralPath '${r.target.replaceAll("'", "''")}').SignerCertificate.Thumbprint`) === c.id, `${kind}: signed by another`); }
  });
}

async function disks() {
  const { createMachines } = await import('../desktop/src/machines/index.mjs');
  const machines = createMachines({ appData: root, documents: root });
  const ask = async (op, more) => { const r = await machines({ op, ...more }); if (!r.ok) throw new Error(r.error); return r.value; };
  const at = (n) => join(root, n);
  const made = await step('a growing disk is made', () => ask('disk-create', { folder: root, name: 'grow', gigabytes: 1 }));
  const vhd = made?.path ?? made?.target ?? at('grow.vhd');
  await step('Windows attaches it', async () => { await ask('disk-attach', { path: vhd }); must((await ask('disk-state', { path: vhd })).attached === true, 'it is not attached'); });
  await step('Windows detaches it', async () => { await ask('disk-detach', { path: vhd }); must((await ask('disk-state', { path: vhd })).attached === false, 'it is still attached'); });
  await step('it grows to 2 GB', async () => { await ask('disk-resize', { path: vhd, name: 'bigger', gigabytes: 2 }); return ask('disk-inspect', { path: at('bigger.vhd') }); });
  await step('it becomes a VHDX', () => ask('disk-convert', { path: vhd, name: 'other', format: 'vhdx', fixed: false }));
  await step('it is made as small as it can be', () => ask('disk-compact', { path: vhd, name: 'small' }));
  await step('a fixed disk is made', async () => { const f = await ask('disk-create', { folder: root, name: 'fixed', gigabytes: 1, fixed: true }); must((await stat(f.path)).size >= 1024 ** 3, 'it does not take its whole size'); return f; });
  const { execFileSync } = await import('node:child_process'), ps = (x) => String(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', x])).trim();
  const x = await step('a VHDX with large sectors is made', () => ask('disk-make', { folder: root, name: 'data 資料', kind: 'vhdx', gigabytes: 1, block: 2, sector: 512 }));
  await step('it says what it is', async () => { const d = await ask('disk-details', { path: x.path }); must(d.size === 1024 ** 3 && d.type === 3 && d.block === 2 * 1024 ** 2 && /^[0-9a-f-]{36}$/.test(d.id) && d.whole, JSON.stringify(d)); return d; });
  let letter = '';
  await step('it gets a partition, a file system and a letter', async () => { letter = (await ask('disk-prepare', { path: x.path, system: 'ntfs', label: 'Test 1' })).letter; must(/^[D-Z]$/.test(letter), `letter ${letter}`); const s = await ask('disk-state', { path: x.path }); must(s.attached && s.parts.some((p) => p.system === 'NTFS' && p.label === 'Test 1' && p.letter === letter), JSON.stringify(s)); return s; });
  await step('a disk with something on it is not prepared again', async () => { let said = ''; try { await ask('disk-prepare', { path: x.path }); } catch (e) { said = e.message; } must(/something on it already/.test(said), said || 'it went ahead'); });
  ps(`Set-Content -LiteralPath '${letter}:\\hello.txt' -Value 'still here'`);
  await ask('disk-detach', { path: x.path });
  await step('it is made as small as its files allow, and they are still there', async () => { const s = await ask('disk-smallest', { path: x.path, name: 'tiny' }); must(s.size < 900 * 1024 ** 2, `${s.size}`); await ask('disk-attach', { path: s.path, readOnly: true }); const st = await ask('disk-state', { path: s.path }), l = st.parts.find((p) => p.system === 'NTFS')?.letter; must(l && ps(`Get-Content -LiteralPath '${l}:\\hello.txt'`) === 'still here', JSON.stringify(st)); must(st.readOnly !== false, 'it can be written to'); await ask('disk-detach', { path: s.path }); return `${Math.round(s.size / 1024 ** 2)} MB`; });
  await step('a grown disk gives its room to the last partition', async () => { const g = await ask('disk-resize', { path: x.path, name: 'large', gigabytes: 3 }); await ask('disk-fit', { path: g.path }); await ask('disk-attach', { path: g.path }); const s = await ask('disk-state', { path: g.path }); must(s.parts.some((p) => p.size > 2.8 * 1024 ** 3), JSON.stringify(s)); await ask('disk-detach', { path: g.path }); });
  const kid = await step('a disk that builds on another is made', () => ask('disk-make', { folder: root, name: 'kid', kind: 'vhdx', parent: x.path }));
  await step('its chain is followed', async () => { const c = await ask('disk-chain', { path: kid.path }); must(c.length === 2 && c[0].type === 4 && c[1].path.split('\\').pop() === x.path.split('\\').pop(), JSON.stringify(c)); });
  await step('what was written into it goes into the parent', async () => { await ask('disk-attach', { path: kid.path }); const l = (await ask('disk-state', { path: kid.path })).parts.find((p) => p.system === 'NTFS').letter; ps(`Set-Content -LiteralPath '${l}:\\kid.txt' -Value 'from the kid'`); await ask('disk-detach', { path: kid.path }); const whole = await ask('disk-convert', { path: kid.path, name: 'whole', format: 'vhdx' }); must(!whole.child, 'the copy still has a parent'); await ask('disk-merge', { path: kid.path }); must(!existsSync(kid.path), 'the spent disk is still there'); await ask('disk-attach', { path: x.path }); const m = (await ask('disk-state', { path: x.path })).parts.find((p) => p.system === 'NTFS').letter; must(ps(`Get-Content -LiteralPath '${m}:\\kid.txt'`) === 'from the kid', 'the file is not in the parent'); await ask('disk-detach', { path: x.path }); });
  await step('a moved parent is found again', async () => { const { rename } = await import('node:fs/promises'); const k = await ask('disk-make', { folder: root, name: 'kid2', kind: 'vhdx', parent: x.path }), to = at('moved.vhdx'); await rename(x.path, to); must(!(await ask('disk-details', { path: k.path })).whole, 'the gap was not seen'); must((await ask('disk-parent', { path: k.path, parent: to })).whole, 'it is not whole again'); });
  await step('it gets a new identifier', async () => { const p = at('whole.vhdx'), before = (await ask('disk-details', { path: p })).diskId, n = await ask('disk-new-id', { path: p }); must(before && n.diskId && n.diskId !== before, `${before} and ${n.diskId}`); await ask('disk-attach', { path: p }); must((await ask('disk-state', { path: p })).parts.some((x) => x.system === 'NTFS'), 'it no longer opens'); await ask('disk-detach', { path: p }); });
  await step('a disk set keeps a point and goes back to it', async () => { const s = await ask('disk-make', { folder: root, name: 'set', kind: 'vhds', gigabytes: 1 }); const [p] = await ask('disk-point', { path: s.path, what: 'take', name: 'first' }); await ask('disk-point', { path: s.path, what: 'apply', id: p.id }); must((await ask('disk-point', { path: s.path, what: 'delete', id: p.id })).length === 0, 'it is still listed'); await ask('disk-attach', { path: s.path }); await ask('disk-detach', { path: s.path }); });
  await step('it is attached at each sign-in only while that is on', async () => { const p = at('whole.vhdx'); await ask('disk-sign-in', { path: p, on: true }); must((await ask('disk-sign-in', { path: p })).on, 'Windows has no such task'); await ask('disk-sign-in', { path: p, on: false }); must(!(await ask('disk-sign-in', { path: p })).on, 'the task is still there'); });
  const file = (l, n) => ps(`Get-Content -LiteralPath '${l}:\\${n}'`), part = async (p) => (await ask('disk-state', { path: p })).parts.find((x) => x.letter);
  await step('changes are followed only while that is on', async () => { const p = at('whole.vhdx'); must((await ask('disk-track', { path: p, on: true })).tracking === true, 'it is off'); must((await ask('disk-track', { path: p, on: false })).tracking === false, 'it stayed on'); });
  await step('the disks that share a parent are found', async () => { const p = at('moved.vhdx'), a = await ask('disk-make', { folder: root, name: 'twin a', kind: 'vhdx', parent: p }), b = await ask('disk-make', { folder: root, name: 'twin b', kind: 'vhdx', parent: p }); const l = await ask('disk-siblings', { path: a.path }); must(l.some((x) => x.toLowerCase() === b.path.toLowerCase()), JSON.stringify(l)); });
  for (const [system, want, more] of [['exfat', 'exFAT', {}], ['fat32', 'FAT32', { table: 'MBR' }], ['refs', 'ReFS', { gigabytes: 4 }]]) await step(`a disk is prepared as ${want}`, async () => {
    const d = await ask('disk-make', { folder: root, name: system, kind: 'vhdx', gigabytes: more.gigabytes ?? 1 }); await ask('disk-prepare', { path: d.path, system, label: 'Tea', ...more }); const st = await ask('disk-state', { path: d.path });
    must(st.parts.some((x) => x.system === want && /^tea$/i.test(x.label)) && st.table === (more.table ?? 'GPT'), JSON.stringify(st)); await ask('disk-detach', { path: d.path });
  });
  const build = Number(ps("(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').CurrentBuildNumber"));
  if (build >= 22621) await step('a Dev Drive is made', async () => { const d = await ask('disk-make', { folder: root, name: 'dev', kind: 'vhdx', gigabytes: 50 }), { letter } = await ask('disk-prepare', { path: d.path, system: 'dev', label: 'Dev' }); const said = ps(`fsutil devdrv query ${letter}: | Out-String`); must(/developer volume/i.test(said) && !/not a developer volume/i.test(said), said); await ask('disk-detach', { path: d.path }); return said.split(/\r?\n/)[0]; });
  else console.log(`     Windows build ${build} knows no Dev Drive, so that part is tried on a newer one.`);
  await step('a disc image is attached, read and detached, without asking for permission', async () => {
    const { isoImage } = await import('../desktop/src/machines/iso.mjs'), { writeFileSync } = await import('node:fs'), p = at('disc 點.iso'); writeFileSync(p, isoImage('TEA', [{ name: 'words.txt', data: Buffer.from('from the disc') }]));
    await ask('disk-attach', { path: p }); const v = await part(p); must(v?.label === 'TEA' && file(v.letter, 'words.txt') === 'from the disc', JSON.stringify(v)); await ask('disk-detach', { path: p }); must((await ask('disk-state', { path: p })).attached === false, 'it is still attached');
  });
  await step('all attached disks are listed with their letters', async () => { const p = at('whole.vhdx'); await ask('disk-attach', { path: p }); const l = await ask('disk-attached'); must(l.some((d) => d.path.toLowerCase().endsWith('whole.vhdx') && d.letters.length), JSON.stringify(l)); await ask('disk-detach', { path: p }); must(!(await ask('disk-attached')).some((d) => d.path.toLowerCase().endsWith('whole.vhdx')), 'it is still listed'); });
  await step('a folder is packed into a new disk beside it, and every file is the same when it is attached again', async () => {
    const { mkdirSync, readFileSync, readdirSync, writeFileSync } = await import('node:fs'), { randomBytes } = await import('node:crypto'), from = at('Photos 相'); mkdirSync(join(from, '點心 $x'), { recursive: true }); const big = randomBytes(150 * 1024 ** 2), when = new Date('2024-05-06T07:08:10Z');
    writeFileSync(join(from, 'big.bin'), big); writeFileSync(join(from, '點心 $x', 'a {b} & 100%.txt'), 'words'); writeFileSync(join(from, 'empty.txt'), ''); writeFileSync(join(from, '.env'), 'SECRET=1'); (await import('node:fs')).utimesSync(join(from, 'empty.txt'), when, when); writeFileSync(at('Photos 相.vhdx'), 'mine');
    const seen = await ask('pack-preview', { folder: from, kind: 'vhdx' }), r = await ask('pack-make', { folder: from, kind: 'vhdx' }); must(r.target === seen.target && r.target.endsWith('Photos 相 (1).vhdx') && r.checked === 3 && r.leftCount === 1, JSON.stringify(r)); must(readFileSync(at('Photos 相.vhdx'), 'utf8') === 'mine', 'the other file was changed'); must((await ask('disk-state', { path: r.target })).attached === false, 'it is still attached');
    await ask('disk-attach', { path: r.target, readOnly: true }); try { const l = (await part(r.target)).letter, there = readdirSync(`${l}:\\`); must(readFileSync(`${l}:\\big.bin`).equals(big) && readFileSync(`${l}:\\點心 $x\\a {b} & 100%.txt`, 'utf8') === 'words' && !there.includes('.env') && Math.abs((await stat(`${l}:\\empty.txt`)).mtimeMs - when) < 2000, there.join(', ')); } finally { await ask('disk-detach', { path: r.target }); }
    const { size } = await stat(r.target); must(size < 300 * 1024 ** 2, `${size}`); return `${Math.round(size / 1024 ** 2)} MB for 150 MB`;
  });
  await step('a folder is packed into one program that unpacks it again', async () => {
    const { mkdirSync, readFileSync, readdirSync, writeFileSync } = await import('node:fs'), { spawnSync } = await import('node:child_process'), from = at('to pack'), home = at('elsewhere'); mkdirSync(join(from, '點心'), { recursive: true }); mkdirSync(home); writeFileSync(join(from, '點心', 'a & b.txt'), 'packed'); writeFileSync(join(from, '.env'), 'SECRET=1');
    const zip = await ask('pack-make', { folder: from, kind: 'zip' }), exe = await ask('pack-make', { folder: from, kind: 'exe' }); must(existsSync(zip.target) && existsSync(exe.target), JSON.stringify([zip, exe]));
    const run = join(home, 'packed.exe'); await (await import('node:fs/promises')).copyFile(exe.target, run); const r = spawnSync(run, ['/quiet'], { cwd: home, timeout: 60_000 }); const all = readdirSync(home, { recursive: true }).map(String); const got = all.find((n) => n.endsWith('a & b.txt')); must(r.status === 0 && got && readFileSync(join(home, got), 'utf8') === 'packed' && !all.some((n) => n.endsWith('.env')), `${r.status} ${all.join(', ')}`); return got;
  });
}

async function ollama() {
  process.env.MS_DATA = root;
  const { runOllama } = await import('../desktop/src/local/ollama.mjs');
  const ask = async (op, more) => { const r = await runOllama({ op, ...more }); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output); };
  const wait = async (f, ms) => { const until = Date.now() + ms; while (Date.now() < until) { const r = await f(); if (r) return r; await new Promise((x) => setTimeout(x, 700)); } throw new Error('it took too long'); };
  await step('what would be fetched is known', () => ask('ollama-get-plan'));
  await step('Ollama is fetched, checked, unpacked and started', async () => { await ask('ollama-get'); const s = await wait(async () => { const x = await ask('ollama-status'); if (x.job?.state === 'failed') throw new Error(x.job.error); return x.job?.state === 'done' && x; }, 15 * 60_000); must(s.running && s.own && s.mine, 'it does not run'); return s.version; });
  const model = 'smollm2:135m';
  await step('sizes are read from the library and from Hugging Face', async () => { const a = await ask('ollama-size', { name: model }), b = await ask('ollama-size', { name: 'hf.co/bartowski/SmolLM2-135M-Instruct-GGUF:Q4_K_M' }); must(a.size > 5e7 && a.size < 1e9 && b.size > 5e7 && b.size < 1e9, JSON.stringify([a, b])); return `${a.size} and ${b.size}`; });
  await step('a tiny model is downloaded', async () => { await ask('ollama-pull', { name: model }); await wait(async () => { const d = (await ask('ollama-downloads')).find((x) => x.name === model); if (d?.state === 'failed') throw new Error(d.error); return d?.state === 'done'; }, 5 * 60_000); return (await ask('ollama-status')).models; });
  await step('it answers', async () => { const { id } = await ask('ollama-chat', { model, messages: [{ role: 'user', content: 'Say hello.' }] }); const a = await wait(async () => { const c = await ask('ollama-chat-poll', { id }); if (c.error) throw new Error(c.error); return c.done && c; }, 3 * 60_000); must(a.text.trim(), 'it said nothing'); return a.text.slice(0, 80); });
  await step('a model of your own is made from it, and answers in its own way', async () => { await ask('ollama-make', { name: 'mine', from: model, system: 'You are a parrot.', settings: { temperature: 0, context: 2048, stop: ['END'] } }); await wait(async () => { const m = await ask('ollama-making'); if (m.state === 'failed') throw new Error(m.error); return m.state === 'done'; }, 120_000); const s = await ask('ollama-show', { name: 'mine' }); must(s.system === 'You are a parrot.' && /num_ctx\s+2048/.test(s.parameters), JSON.stringify(s).slice(0, 400)); });
  await step('a GGUF file of your own is brought in', async () => { const { mkdtempSync, writeFileSync } = await import('node:fs'); const path = join(mkdtempSync(join(tmpdir(), 'gguf-')), 'tiny.gguf'); const r = await fetch('https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf'); must(r.ok, `the file answered ${r.status}`); writeFileSync(path, Buffer.from(await r.arrayBuffer())); await ask('ollama-make', { name: 'stories', file: path }); await wait(async () => { const m = await ask('ollama-making'); if (m.state === 'failed') throw new Error(m.error); return m.state === 'done'; }, 120_000); must((await ask('ollama-status')).models.some((m) => m.name.startsWith('stories')), 'it is not listed'); });
  await step('the server starts again with other settings and says so in its log', async () => { await ask('ollama-settings-save', { settings: { together: 2, awake: 7, context: 4096 } }); await ask('ollama-restart'); const log = (await ask('ollama-log')).join('\n'); must(/OLLAMA_NUM_PARALLEL:2/.test(log) && /OLLAMA_KEEP_ALIVE:7m/.test(log), log.slice(0, 900)); });
  await step('settings it cannot start with are taken back by themselves', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs'), file = join(mkdtempSync(join(tmpdir(), 'was-')), 'file'); writeFileSync(file, 'x');
    const before = await ask('ollama-settings'); await ask('ollama-settings-save', { settings: { ...before, models: file } });
    const r = await runOllama({ op: 'ollama-restart' }); must(!r.ok && /are back/.test(r.error), JSON.stringify(r));
    must((await ask('ollama-status')).running, 'it does not run'); must(JSON.stringify(await ask('ollama-settings')) === JSON.stringify(before), 'other settings came back'); return r.error.slice(0, 200);
  });
  await step('the names in the library are read', async () => { const l = (await ask('ollama-library')).list; const good = l.length > 80 && l.filter((x) => x.sizes.length).length > l.length * 0.6 && l[0].pulls; if (!good) { const page = await (await fetch('https://ollama.com/library')).text(), i = page.indexOf('href="/library/'); console.log(page.slice(i - 100, i + 5000)); } must(l.length > 80 && l.filter((x) => x.about).length > l.length * 0.9 && l.filter((x) => x.sizes.length).length > l.length * 0.6 && l[0].pulls, JSON.stringify(l.slice(0, 3))); console.log(`    ${l.length} names, first ${JSON.stringify(l[0])}`); });
  await step('every tag of a model is read with its size', async () => {
    const r = await ask('ollama-tags', { name: 'qwen3' }), good = (x) => x.length > 20 && x.filter((g) => g.size > 1e8 && g.context && g.updated).length > x.length * 0.8 && x.some((g) => /q8_0/.test(g.tag));
    if (!good(r.list)) { const page = await (await fetch('https://ollama.com/library/qwen3/tags')).text(), i = page.indexOf('href="/library/qwen3:'); console.log(page.slice(i - 200, i + 5000)); }
    must(good(r.list), JSON.stringify(r.list.slice(0, 4)));
    const real = (await ask('ollama-size', { name: 'qwen3:0.6b' })).size, said = r.list.find((g) => g.tag === '0.6b')?.size; must(Math.abs(real - said) < real * 0.05, `${real} and ${said}`); return `${r.list.length} tags, first ${JSON.stringify(r.list[0])}`;
  });
  await step('the memory of this computer and its graphics cards are read', async () => { const c = (await ask('ollama-status')).computer; must(c.memory > 1e9 && Array.isArray(c.cards), JSON.stringify(c)); return JSON.stringify(c); });
  if (process.platform === 'win32') await step('a coding agent opens in a window in the chosen folder', async () => {
    const { existsSync, mkdtempSync, readFileSync, writeFileSync } = await import('node:fs'); const { createCoders } = await import('../desktop/src/local/ollama-more.mjs');
    const box = mkdtempSync(join(tmpdir(), 'coder a&b ')), work = mkdtempSync(join(tmpdir(), 'work ')), said = join(work, 'said.txt'), program = join(box, 'claude.cmd');
    writeFileSync(program, '@>said.txt echo %CD%^|%*^|%ANTHROPIC_BASE_URL%\r\n@exit\r\n'); writeFileSync(join(work, 'claude.cmd'), '@>said.txt echo wrong\r\n@exit\r\n');
    await createCoders({ url: 'http://127.0.0.1:11434', find: async () => program }).open({ id: 'claude', model, folder: work });
    await wait(async () => existsSync(said) && readFileSync(said, 'utf8').trim(), 20_000); const t = readFileSync(said, 'utf8').trim(); must(t.endsWith(`|--model ${model}|http://127.0.0.1:11434`) && t.toLowerCase().includes('work '), t);
  });
  await step('it stops', async () => { await ask('ollama-stop'); await wait(async () => !(await ask('ollama-status')).running, 15_000); });
  await step('it starts again', async () => { await ask('ollama-start'); must((await ask('ollama-status')).running, 'it does not run'); });
  await step('it is removed', async () => { await ask('ollama-remove'); const s = await ask('ollama-status'); must(!s.own && !s.running, 'it is still there'); });
}

// The half of the runner pack that a GitHub runner does, on one: locked parts in, a virtual disk out, and the files compared.
async function runner() {
  const { createHash, randomBytes } = await import('node:crypto'), { mkdirSync, readFileSync, readdirSync, writeFileSync } = await import('node:fs');
  const { cut, rejoin, seal, sum, unseal } = await import('../desktop/src/machines/sealed.mjs'), { writeZip } = await import('../desktop/src/machines/zip.mjs'), { work } = await import('../desktop/src/machines/runner-job.mjs');
  const { createMachines } = await import('../desktop/src/machines/index.mjs'), machines = createMachines({ appData: root, documents: root }), ask = async (op, more) => { const r = await machines({ op, ...more }); if (!r.ok) throw new Error(r.error); return r.value; };
  const at = (n) => join(root, n), password = randomBytes(32).toString('hex'), part = 100 * 1024 ** 2, names = [['big.bin', 330 * 1024 ** 2], ['點心 $x/a {b} & 100%.txt', 5], ['deep/er/one.bin', 1024 ** 2 + 7], ['empty.txt', 0], ...Array.from({ length: 300 }, (_, i) => [`many/${i}.txt`, i])];
  for (const d of ['src', 'in', 'out', 'room']) mkdirSync(at(d)); const files = [];
  for (const [i, [name, size]] of names.entries()) { const f = join(at('src'), String(i)), b = randomBytes(size); writeFileSync(f, b); files.push({ from: f, name, size, sum: createHash('sha256').update(b).digest('hex'), modified: new Date('2024-05-06T07:08:10') }); }
  await step('the files are locked and cut', async () => { writeFileSync(at('sums.json'), JSON.stringify(files.map(({ name, size, sum: s }) => ({ name, size, sum: s })))); await writeZip(at('in.zip'), [{ from: at('sums.json'), name: 'sums.json', modified: new Date() }, ...files.map((f) => ({ ...f, name: `files/${f.name}` }))]); await seal(at('in.zip'), at('in.sealed'), password); const c = await cut(at('in.sealed'), at('in'), { part }); writeFileSync(join(at('in'), 'parts.json'), JSON.stringify({ ...c, unpacked: files.reduce((n, f) => n + f.size, 0) })); must(c.parts.length > 2, `only ${c.parts.length}`); return `${c.parts.length} parts`; });
  const log = [];
  await step('the runner turns them into a disk', async () => { must(await work({ from: at('in'), to: at('out'), room: at('room'), password, part, say: (l) => log.push(l) }), log.join(' / ')); return log.at(-1); });
  await step('its log holds no name and no password', () => { const all = log.join('\n'); must(!all.includes(password) && !/big|deep|many|點|txt|bin|:\\/i.test(all), all); });
  await step('the disk opens here again and holds every file as it was', async () => {
    await rejoin(JSON.parse(readFileSync(join(at('out'), 'parts.json'), 'utf8')), at('out'), at('back.sealed')); await unseal(at('back.sealed'), at('back.vhdx'), password); await ask('disk-attach', { path: at('back.vhdx') }); // This computer made the disk and remembers it without a letter. Another one gives it a letter unless the disk itself says no.
    const { execFileSync } = await import('node:child_process'), letters = [execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $n = (Get-DiskImage -ImagePath '${at('back.vhdx')}').Number; $p = Get-Partition -DiskNumber $n | Where-Object Type -eq 'Basic'; if ($p.NoDefaultDriveLetter) { throw 'the disk refuses a letter' }; if (-not [int]$p.DriveLetter) { $p | Add-PartitionAccessPath -AssignDriveLetter; $p = Get-Partition -DiskNumber $n | Where-Object Type -eq 'Basic' }; [string]$p.DriveLetter`], { encoding: 'utf8' }).trim()].filter((l) => /^[A-Z]$/.test(l));
    try { must(letters.length, 'no letter'); for (const f of files) must(await sum(join(`${letters[0]}:\\`, ...f.name.split('/'))) === f.sum, `${f.name} differs`); const more = readdirSync(`${letters[0]}:\\`).filter((n) => !['big.bin', '點心 $x', 'deep', 'empty.txt', 'many', 'System Volume Information', '$RECYCLE.BIN'].includes(n)); must(!more.length, `also there: ${more}`); } finally { await ask('disk-detach', { path: at('back.vhdx') }); }
    return `${files.length} files`;
  });
  await step('the program that is sent along makes installers there too', async () => {
    const { program } = await import('../desktop/src/machines/runner-pack.mjs'), { dirname } = await import('node:path'), { pathToFileURL } = await import('node:url'), { entries } = await import('../desktop/src/local/minecraft/zip.mjs');
    for (const d of ['p3', 'in3', 'out3', 'room3', 'app3']) mkdirSync(at(d)); for (const f of await program(true)) { mkdirSync(dirname(join(at('p3'), f.name)), { recursive: true }); writeFileSync(join(at('p3'), f.name), f.text); }
    const app = [{ from: join(process.env.SystemRoot, 'System32', 'where.exe'), name: 'tea.exe' }], b = readFileSync(app[0].from); writeFileSync(join(at('app3'), 'job.json'), JSON.stringify({ request: { name: 'Tea Timer', version: '1.2.0', publisher: 'Example', main: 'tea.exe' }, kinds: ['exe', 'zip', 'inno', 'nsis', 'msi'] })); writeFileSync(join(at('app3'), 'sums.json'), JSON.stringify([{ name: 'tea.exe', size: b.length, sum: createHash('sha256').update(b).digest('hex') }]));
    await writeZip(at('a3.zip'), [...['sums.json', 'job.json'].map((n) => ({ from: join(at('app3'), n), name: n, modified: new Date() })), { ...app[0], name: 'files/tea.exe', modified: new Date() }]); await seal(at('a3.zip'), at('a3.sealed'), password); writeFileSync(join(at('in3'), 'parts.json'), JSON.stringify({ ...await cut(at('a3.sealed'), at('in3'), { part }), unpacked: b.length }));
    const said = [], job = await import(pathToFileURL(join(at('p3'), 'machines', 'runner-job.mjs')).href); must(await job.work({ from: at('in3'), to: at('out3'), room: at('room3'), password, part, say: (l) => said.push(l) }), said.join(' / ')); must(!/tea/i.test(said.join()), 'its log holds a name');
    await rejoin(JSON.parse(readFileSync(join(at('out3'), 'parts.json'), 'utf8')), at('out3'), at('b3.sealed')); await unseal(at('b3.sealed'), at('b3.zip'), password); const names = (await entries(at('b3.zip'))).map((e) => e.name).sort(); must(names.length === 5 && names.every((n) => /^files-(setup|portable)-1\.2\.0/.test(n)), names.join(', ')); return names.join(', ');
  });
  await step('with another password the runner stops, and says only where', async () => { for (const d of ['out2', 'room2']) mkdirSync(at(d)); const said = []; must(!(await work({ from: at('in'), to: at('out2'), room: at('room2'), password: 'f'.repeat(64), part, say: (l) => said.push(l) })), 'it went on'); must(said.at(-1) === 'Stopped at: Unlock (sealed)' && !readdirSync(at('out2')).length, said.at(-1)); });
}

// A real editor of the family of VS Code, under the MIT licence: found, opened on a folder and on a file at a line.
async function editors() {
  const { createHash } = await import('node:crypto'), { mkdirSync, readFileSync, writeFileSync } = await import('node:fs'), { execFileSync } = await import('node:child_process');
  const home = join(process.env.LOCALAPPDATA, 'Programs', 'VSCodium'), zip = join(root, 'editor.zip'), exe = join(home, 'VSCodium.exe');
  const ps = (x) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${x}`], { encoding: 'utf8' }).trim();
  await step('the editor is fetched and is what its maker published', async () => {
    const r = await (await fetch('https://api.github.com/repos/VSCodium/vscodium/releases/latest', { headers: { 'user-agent': 'check' } })).json(), file = r.assets?.find((a) => /^VSCodium-win32-x64-[\d.]+\.zip$/.test(a.name)); must(file, 'no file for Windows');
    const get = async (u) => { const x = await fetch(u); must(x.ok, `status ${x.status}`); return Buffer.from(await x.arrayBuffer()); }, body = await get(file.browser_download_url), sum = String(await get(`${file.browser_download_url}.sha256`)).slice(0, 64);
    must(createHash('sha256').update(body).digest('hex') === sum, 'the sum differs'); writeFileSync(zip, body); mkdirSync(home, { recursive: true });
    execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', home]); must(existsSync(exe), 'no program in it');
    const user = join(home, 'data', 'user-data', 'User'); mkdirSync(user, { recursive: true }); writeFileSync(join(user, 'settings.json'), JSON.stringify({ 'security.workspace.trust.enabled': false, 'workbench.startupEditor': 'none', 'update.mode': 'none', 'window.title': '[${rootName}] [${activeEditorShort}]' })); return r.tag_name;
  });
  const workspace = join(root, 'My models & 模型'); mkdirSync(join(workspace, 'tea $x'), { recursive: true }); writeFileSync(join(workspace, 'tea $x', 'read me 點心.md'), 'one\ntwo\nthree\n');
  const { createEditors } = await import('../desktop/src/editors.mjs'), e = createEditors({ file: join(root, 'editors.json'), exportDir: join(root, 'exports'), workspace, isInside: (a, b) => b === a || b.startsWith(a) });
  const title = async (want) => { let t = ''; for (let i = 0; i < 90; i++) { t = ps("Get-Process VSCodium -ErrorAction SilentlyContinue | ForEach-Object { $_.MainWindowTitle }"); if (t.includes(want)) return t.split(/\r?\n/).find((x) => x.includes(want)); await new Promise((r) => setTimeout(r, 1000)); } throw new Error(`the window says: ${t}`); };
  await step('it is found without being told where it is', () => { const l = e.list(); must(l.editors.some((x) => x.id === 'vscodium' && x.program === exe), JSON.stringify(l)); const r = e.choose('vscodium'); must(r.ok, r.message); });
  await step('it opens a folder', async () => { const r = await e.open({ path: '' }); must(r.ok, r.message); return title('[My models & 模型]'); });
  await step('it opens a file whose name has spaces and Chinese', async () => { const r = await e.open({ path: 'tea $x/read me 點心.md', line: 3 }); must(r.ok, r.message); return title('[read me 點心.md]'); });
  await step('it opens an export', async () => { const r = await e.openExport({ name: 'my runs.csv', text: 'a,b\n1,2\n' }); must(r.ok, r.message); must(readFileSync(join(root, 'exports', 'my runs.csv'), 'utf8').startsWith('a,b'), 'not written'); return title('[my runs.csv]'); });
  ps(`Get-Process VSCodium -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${exe}' } | Stop-Process -Force`);
}

// The files of a new test machine, given to Windows itself: the small disc with the answers opens, and the answers are
// the ones asked for. VMware and Windows' own disc are not here, so no machine is started.
async function machine() {
  const { isoImage } = await import('../desktop/src/machines/iso.mjs'), { answerFile } = await import('../desktop/src/machines/answer.mjs'), { writeFileSync } = await import('node:fs'), { execFileSync } = await import('node:child_process');
  const ps = (x) => String(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ${x}`])).trim();
  for (const system of ['win11', 'server2025']) await step(`Windows opens the disc with the answers for ${system}`, () => {
    const text = answerFile({ system, account: 'tester', computer: 'tea-house' }), iso = join(root, `${system}.iso`); writeFileSync(iso, isoImage('ANSWERS', [{ name: 'autounattend.xml', data: Buffer.from(text, 'utf8') }]));
    try {
      const letter = ps(`$v = Mount-DiskImage -ImagePath '${iso}' -PassThru | Get-Volume; "$($v.DriveLetter)|$($v.FileSystemLabel)"`); must(/^[A-Z]\|ANSWERS$/.test(letter), letter);
      const got = ps(`[xml]$x = [IO.File]::ReadAllText('${letter[0]}:\\autounattend.xml'); "$($x.unattend.xmlns)|$(@($x.unattend.settings).pass -join ',')|$(@($x.unattend.settings.component.ComputerName) -join '')"`); must(got.startsWith('urn:schemas-microsoft-com:unattend|') && got.includes('windowsPE') && got.endsWith('tea-house'), got); return got;
    } finally { ps(`Dismount-DiskImage -ImagePath '${iso}' | Out-Null`); }
  });
}

// The private problem log, asked against the real GitHub with the run's own token. That token stands for no person, so the
// one answer "who is signed in" is given here; everything else is GitHub's. Nothing is written: a public repository is refused.
async function problems() {
  const { createProblemLog } = await import('../desktop/src/records/problem-log.mjs'), { run } = await import('../desktop/src/records/run.mjs'), [owner, name] = process.env.GITHUB_REPOSITORY.split('/'), asked = [];
  const real = (args, input) => run('gh', args, input), gh = async (args, input) => { asked.push(args.join(' ')); return args[1] === 'user' ? { ok: true, output: `${owner}\n` } : real(args, input); };
  const log = createProblemLog({ file: join(root, 'log.json'), gh });
  await step('a public repository is refused by what GitHub itself says of it', async () => { const r = await log.setRepo(name, false); must(!r.ok && r.error === 'The repository is not private.', JSON.stringify(r)); });
  await step('one that is not there is refused', async () => { const r = await log.setRepo('no-such-repository-here', false); must(!r.ok && r.error === 'The repository cannot be reached.', JSON.stringify(r)); });
  await step('so it stays off and nothing was sent', async () => { await log.add([{ category: 'action', code: 'git-push', count: 1, first: '2026-12-23T00:00:00Z', last: '2026-12-23T00:00:00Z' }]); const s = await log.status(); must(!s.enabled && !s.queued && !(await log.send()).ok && !asked.some((a) => /PUT|create/.test(a)), JSON.stringify(s)); });
  await step('a file is read back from GitHub the way the log does it', async () => { const r = await real(['api', `repos/${owner}/${name}/contents/LICENSE`, '--jq', '.content']); must(r.ok && Buffer.from(r.output.replace(/\s/g, ''), 'base64').toString().includes('MIT License'), r.error || 'other words'); });
}

const what = process.argv[2];
await ({ far, boxes, disks, editors, installers, runner, ollama, machine, problems })[what]();
await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
process.exit(bad ? 1 : 0);
