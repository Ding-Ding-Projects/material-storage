// One release holds every app. These check that each program takes its own file from the whole list of
// them, and that a release missing a file or a sum is refused. All names are those a release has; the
// bytes behind them are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { everyFile, gather, missing, notBelow, notes, parseList, problems, releaseFiles } from '../../scripts/release-files.mjs';
import { pick } from '../../site/src/releases.js';
import { createUpdater } from '../src/records/updates.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const V = '0.1.200', TAG = `desktop-v${V}-200-abcdef012345`;
const HOME = 'https://github.com/Ding-Ding-Projects/material-storage/releases/download/';
const NAMES = [
  'Material-Storage-0.1.200-Online-Installer.exe', 'Material-Storage-0.1.200-Setup.exe', 'Material-Storage-0.1.200-portable.exe', 'MaterialStorage-0.1.200-full.nupkg', 'RELEASES',
  'Material-Storage-0.1.200-linux-amd64.deb', 'Material-Storage-0.1.200-linux-x86_64.AppImage', 'Material-Storage-0.1.200-linux-x64-portable.tar.gz', 'SHA256SUMS-linux.txt',
  'Material-Storage-Drive-0.1.200-Online-Installer.exe', 'Material-Storage-Drive-0.1.200-Portable.exe', 'Material-Storage-Drive-0.1.200-Setup.exe',
  'Material-Storage-0.1.200-android.apk', 'Material-Storage-0.1.200-ios-unsigned.ipa', 'SHA256SUMS-phone.txt', 'SHA256SUMS.txt',
];
// The drive's files come first wherever the order could matter, so a loose rule would take them.
const DRIVE_FIRST = [...NAMES].sort((a, b) => Number(b.includes('-Drive-')) - Number(a.includes('-Drive-')));
const release = (names, tag = TAG) => ({ tag_name: tag, name: 'x', draft: false, prerelease: false, published_at: '2027-01-01T00:00:00Z', assets: names.map((name) => ({ name, size: 10, browser_download_url: `${HOME}${tag}/${name}` })) });
const temp = () => mkdtempSync(join(tmpdir(), 'ms-release-'));

test('the list of files of a release is complete and names none twice', () => {
  assert.deepEqual([...everyFile(V)].sort(), [...NAMES].sort());
  assert.equal(new Set(everyFile(V)).size, NAMES.length);
  for (const name of NAMES) assert.deepEqual(missing(NAMES.filter((n) => n !== name), V), [name]);
});

test('the download page takes each file by its whole name, and none of the drive', () => {
  const [entry] = pick([release(DRIVE_FIRST), release(['material-storage-vpn-win32-x64.exe', 'SHA256SUMS.txt'], 'vpn-v9.9.9')].map((r) => (r.tag_name.startsWith('vpn') ? { ...r, prerelease: true } : r)));
  assert.deepEqual(Object.fromEntries(Object.entries(entry.files).map(([k, f]) => [k, f.name])), {
    setup: 'Material-Storage-0.1.200-Setup.exe', online: 'Material-Storage-0.1.200-Online-Installer.exe', portable: 'Material-Storage-0.1.200-portable.exe',
    deb: 'Material-Storage-0.1.200-linux-amd64.deb', appimage: 'Material-Storage-0.1.200-linux-x86_64.AppImage', tar: 'Material-Storage-0.1.200-linux-x64-portable.tar.gz',
    apk: 'Material-Storage-0.1.200-android.apk', ios: 'Material-Storage-0.1.200-ios-unsigned.ipa',
    sumsWin: 'SHA256SUMS.txt', sumsLinux: 'SHA256SUMS-linux.txt', sumsPhone: 'SHA256SUMS-phone.txt',
  });
  assert.equal(pick([release(NAMES.filter((n) => n.includes('-Drive-')))]).length, 0);
});

test('the installed app fetches its own package from a release that holds everything', async () => {
  const dir = temp();
  await mkdir(join(dir, 'app-0.1.0')); await writeFile(join(dir, 'Update.exe'), '');
  const pkg = 'package bytes', sha = (k) => createHash(k).update(pkg).digest('hex'), name = 'MaterialStorage-0.1.200-full.nupkg';
  const asked = [];
  const fetchFn = async (url) => {
    if (url.startsWith('https://api.github.com/')) return new Response(JSON.stringify(release(DRIVE_FIRST)));
    asked.push(url.split('/').pop());
    if (url.endsWith('SHA256SUMS.txt')) return new Response(`${'0'.repeat(64)}  Material-Storage-Drive-0.1.200-Setup.exe\n${sha('sha256')}  ${name}\n`);
    if (url.endsWith('RELEASES')) return new Response(`${sha('sha1').toUpperCase()} ${name} ${pkg.length}\n${'A'.repeat(40)} Other-9.9.9-full.nupkg 1\n`);
    return new Response(pkg);
  };
  // On another system the updater says it cannot replace itself, so only Windows goes further.
  const u = createUpdater({ version: '0.1.0', execPath: join(dir, 'app-0.1.0', 'M.exe'), stagingDir: join(dir, 'staging'), fetchFn });
  if (u.status().canInstall) { assert.deepEqual(await u.download(TAG), { ok: true }); assert.deepEqual(asked, ['SHA256SUMS.txt', 'RELEASES', name]); }
  rmSync(dir, { recursive: true, force: true });
});

/** A folder as the builds leave it for the publish job, with made-up bytes. */
function built(dir) {
  const all = releaseFiles(V), put = (folder, name, text = `bytes of ${name}`) => { mkdirSync(dirname(join(dir, folder, name)), { recursive: true }); writeFileSync(join(dir, folder, name), text); return text; };
  const list = (folder, to, files, nl) => put(folder, to, files.map((n) => `${createHash('sha256').update(put(folder, n)).digest('hex')}  ${n}${nl}`).join(''));
  list('windows', 'SHA256SUMS.txt', Object.values(all.windows), '\r\n');
  list('linux', all.linux.sums, Object.values(all.linux).filter((n) => n !== all.linux.sums), '\n');
  for (const n of ['setup.exe', 'portable.exe', 'online.exe']) put('drive/out', n, `drive ${n}`);
  put('android', all.phone.android); put('ios', all.phone.ios);
}

test('the publish job gets every file and a sum for each, and refuses a release that is not whole', async () => {
  const dir = temp(), out = join(dir, 'out');
  built(join(dir, 'got'));
  await gather(join(dir, 'got'), out, V);
  assert.deepEqual(readdirSync(out).sort(), [...NAMES].sort());
  const sums = parseList(readFileSync(join(out, 'SHA256SUMS.txt'), 'utf8'));
  assert.deepEqual([...sums.keys()].sort(), NAMES.filter((n) => n !== 'SHA256SUMS.txt').sort());
  for (const [name, sum] of sums) assert.equal(sum, createHash('sha256').update(readFileSync(join(out, name))).digest('hex'), name);
  assert.equal(readFileSync(join(out, 'Material-Storage-Drive-0.1.200-Setup.exe'), 'utf8'), 'drive setup.exe');

  const assets = NAMES.map((name) => ({ name, size: readFileSync(join(out, name)).length, state: 'uploaded' }));
  assert.deepEqual(problems(out, assets, V), []);
  for (const name of NAMES) assert.ok(problems(out, assets.filter((a) => a.name !== name), V).includes(`The release has no ${name}.`), name);
  assert.match(problems(out, assets.map((a) => (a.name === 'RELEASES' ? { ...a, size: 1 } : a)), V).join(), /RELEASES arrived incomplete/);
  writeFileSync(join(out, 'SHA256SUMS.txt'), readFileSync(join(out, 'SHA256SUMS.txt'), 'utf8').replace(/^.*Drive-0\.1\.200-Setup\.exe\n/m, ''));
  assert.match(problems(out, assets.map((a) => (a.name === 'SHA256SUMS.txt' ? { ...a, size: readFileSync(join(out, a.name)).length } : a)), V).join(), /no line for Material-Storage-Drive-0\.1\.200-Setup\.exe/);

  const text = notes(out, { version: V, name: { en: 'Dumpling', zh: '餃', photo: 'https://example.invalid/d.png' } }, { sha: 'a'.repeat(40), started: '2027-01-01T00:00:00Z', completed: '2027-01-01T00:31:05Z', repo: 'o/r', image: 'ghcr.io/o/r', lines: '' });
  assert.match(text, /^- \*\*Code name:\*\* \[Dumpling · 餃\]\(/m); // scripts/build-facts.mjs reads this line
  assert.match(text, /took 31 min 5 s/);
  for (const name of NAMES.filter((n) => !/^(SHA256SUMS|RELEASES|MaterialStorage-)/.test(n))) assert.ok(text.includes(name), name);

  rmSync(join(dir, 'got', 'ios'), { recursive: true });
  mkdirSync(join(dir, 'got', 'ios'));
  await assert.rejects(gather(join(dir, 'got'), join(dir, 'again'), V), /ios-unsigned\.ipa/);
  built(join(dir, 'got'));
  writeFileSync(join(dir, 'got', 'linux', releaseFiles(V).linux.deb), 'changed on the way');
  await assert.rejects(gather(join(dir, 'got'), join(dir, 'third'), V), /does not match/);
  rmSync(dir, { recursive: true, force: true });
});

// What main had gained in the drive's workflow before the publishing moved to the shared job.
test('the drive keeps its check of host names, and the shared job tries an upload again', () => {
  const read = (name) => readFileSync(join(root, '.github/workflows', name), 'utf8');
  const drive = read('drive-release.yml'), shared = read('desktop-release.yml');
  assert.match(drive, /127\.0\.0\.1 shelf\.local\\n' \| sudo tee -a \/etc\/hosts/);
  assert.match(drive, /HOSTS=1 ENGINE_TOOL=\S+.*vpn\.test\.mjs/);
  assert.match(shared, /for turn in [\d ]{3,}; do[^\n]*\n\s+if timeout \d+ gh release upload "\$TAG" "\$file" --clobber; then break; fi/);
});

test('the check of the installed app runs for every release that is out, also when reading it back failed', () => {
  const check = readFileSync(join(root, '.github/workflows/setup-check.yml'), 'utf8');
  assert.match(check, /select\(\.name == "publish"\) \| \.steps\[\] \| select\(\.name == "Publish the release"\) \| \.conclusion/);
});

test('a release never goes back to a number that is out for any app', () => {
  const at = (tagName, extra = {}) => ({ tagName, isDraft: false, isPrerelease: false, ...extra });
  const out = [at('desktop-v0.1.108-108-a'), at('desktop-linux-v0.1.108-108-a'), at('drive-v0.1.23-23-a'), at('phone-v0.1.46-a'), at('vpn-v0.2.0'), at('drive-v0.1.900-1-a', { isDraft: true })];
  assert.deepEqual(notBelow(out, '0.1.109', 'desktop-v0.1.109-109-b'), []);
  assert.deepEqual(notBelow(out, '0.1.108', 'desktop-v0.1.108-108-b'), ['desktop-v0.1.108-108-a', 'desktop-linux-v0.1.108-108-a']);
  assert.deepEqual(notBelow(out, '0.1.40', 'desktop-v0.1.40-40-b').length, 3);
});

test('setup.ps1 fetches the app and never the drive', { skip: process.platform !== 'win32' && 'Windows PowerShell only' }, () => {
  const dir = temp();
  const feed = JSON.stringify([release(DRIVE_FIRST)]).replace(/'/g, "''");
  // GitHub is answered by the script itself, and -DryRun stops before anything is fetched or written.
  writeFileSync(join(dir, 'run.ps1'), `function Invoke-RestMethod { '${feed}' | ConvertFrom-Json }\n$s = [scriptblock]::Create((Get-Content -LiteralPath '${join(root, 'setup.ps1').replace(/'/g, "''")}' -Raw -Encoding UTF8))\nforeach ($kind in 'installer', 'portable') { & $s -Yes -DryRun -Kind $kind }\n`);
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'run.ps1')], { encoding: 'utf8', env: { ...process.env, APPDATA: dir } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.match(/Fetching \S+/g), ['Fetching Material-Storage-0.1.200-Setup.exe', 'Fetching Material-Storage-0.1.200-portable.exe'], r.stdout + r.stderr);
  rmSync(dir, { recursive: true, force: true });
});

const bash = process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : 'bash';
test('setup.sh takes the Linux files of the newest version, from either kind of release', { skip: process.platform === 'win32' && !existsSync(bash) && 'no bash' }, () => {
  const dir = temp(), bin = join(dir, 'bin');
  mkdirSync(bin);
  const feed = (releases) => writeFileSync(join(dir, 'feed.json'), JSON.stringify(releases, null, 2));
  // GitHub and the system are stand-ins, and --dry-run stops before anything is fetched or installed.
  for (const [name, body] of [['curl', `cat "$FEED"`], ['uname', `if [ "$1" = -s ]; then echo Linux; else echo x86_64; fi`]]) { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); }
  const run = (kind) => spawnSync(bash, ['-c', `PATH="$(cd "$1" && pwd):$PATH" exec bash "$2" --yes --dry-run --kind ${kind}`, 'x', bin.replaceAll('\\', '/'), join(root, 'setup.sh').replaceAll('\\', '/')], { encoding: 'utf8', env: { ...process.env, FEED: join(dir, 'feed.json').replaceAll('\\', '/'), XDG_CONFIG_HOME: dir.replaceAll('\\', '/') } });
  const older = release(['Material-Storage-0.1.108-linux-amd64.deb', 'Material-Storage-0.1.108-linux-x64-portable.tar.gz', 'SHA256SUMS-linux.txt'], 'desktop-linux-v0.1.108-108-a');
  feed([older]);
  assert.match(run('package').stdout, /url=\S+desktop-linux-v0\.1\.108-108-a\/Material-Storage-0\.1\.108-linux-amd64\.deb/);
  feed([older, release(DRIVE_FIRST)]);
  for (const [kind, name] of [['package', 'Material-Storage-0.1.200-linux-amd64.deb'], ['folder', 'Material-Storage-0.1.200-linux-x64-portable.tar.gz']]) {
    const r = run(kind);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(`url=${HOME}${TAG}/${name}`), r.stdout + r.stderr);
  }
  rmSync(dir, { recursive: true, force: true });
});
