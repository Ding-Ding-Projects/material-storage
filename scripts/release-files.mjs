// One release holds every app. This says which file in it belongs to whom, by its whole name, so that
// nothing that fetches one app can be handed another's. The publish job of desktop-release.yml uses it to
// put the files together, list their sums, write the notes and read the release back.
//   node scripts/release-files.mjs gather <downloads> <out> <version>
//   node scripts/release-files.mjs notes <out> <build.json>      (SHA, STARTED, REPO, IMAGE, VERSION)
//   node scripts/release-files.mjs newer <version> <tag>         (standard input: gh release list --json)
//   node scripts/release-files.mjs verify <out> <version>        (standard input: gh release view --json assets)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SUMS = 'SHA256SUMS.txt';
/** GitHub takes no file of 2 GiB or more into a release. */
export const LIMIT = 2 ** 31;

/** The exact names of every file of one version, by the app it belongs to. */
export const releaseFiles = (v) => ({
  windows: { setup: `Material-Storage-${v}-Setup.exe`, online: `Material-Storage-${v}-Online-Installer.exe`, portable: `Material-Storage-${v}-portable.exe`, package: `MaterialStorage-${v}-full.nupkg`, list: 'RELEASES' },
  linux: { deb: `Material-Storage-${v}-linux-amd64.deb`, appimage: `Material-Storage-${v}-linux-x86_64.AppImage`, tar: `Material-Storage-${v}-linux-x64-portable.tar.gz`, sums: 'SHA256SUMS-linux.txt' },
  drive: { setup: `Material-Storage-Drive-${v}-Setup.exe`, portable: `Material-Storage-Drive-${v}-Portable.exe`, online: `Material-Storage-Drive-${v}-Online-Installer.exe` },
  phone: { android: `Material-Storage-${v}-android.apk`, ios: `Material-Storage-${v}-ios-unsigned.ipa`, sums: 'SHA256SUMS-phone.txt' },
});
export const everyFile = (v) => [...Object.values(releaseFiles(v)).flatMap((app) => Object.values(app)), SUMS];
export const missing = (names, v) => everyFile(v).filter((n) => !names.includes(n));

const RELEASE = /^(?:desktop|desktop-linux|drive|phone)-v(\d+\.\d+\.\d+)-/;
const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true });
/** Published releases of any app whose version this one would not be above. */
export const notBelow = (releases, version, tag) => releases.filter((r) => !r.isDraft && !r.isPrerelease && r.tagName !== tag && compare(RELEASE.exec(r.tagName)?.[1] ?? '0', version) >= 0).map((r) => r.tagName);

export const parseList = (text) => new Map([...text.replace(/^\uFEFF/, '').matchAll(/^([0-9a-fA-F]{64}) [ *](\S+)\s*$/gm)].map((m) => [basename(m[2]), m[1].toLowerCase()]));
async function sha256(file) { const h = createHash('sha256'); for await (const piece of createReadStream(file)) h.update(piece); return h.digest('hex'); }
const walk = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

/** Where the build of each app left its files. The drive's build names them by what they are. */
const FROM = { windows: ['windows'], linux: ['linux'], drive: ['drive'], phone: ['android', 'ios'] };
const DRIVE_BUILT = { setup: 'setup.exe', portable: 'portable.exe', online: 'online.exe' };

/** Puts every file of the release into one folder under its published name, and lists the sum of each. */
export async function gather(from, out, v) {
  mkdirSync(out, { recursive: true });
  const all = releaseFiles(v), sums = new Map();
  const found = (dirs, name) => { for (const d of dirs) { const f = walk(join(from, d)).find((x) => basename(x) === name); if (f) return f; } throw new Error(`The build left no ${name} (${dirs.join(', ')}).`); };
  const take = async (file, name) => {
    const size = statSync(file).size;
    if (!size || size >= LIMIT) throw new Error(`${name} has ${size} bytes, and a release takes 1 to ${LIMIT - 1}.`);
    copyFileSync(file, join(out, name)); sums.set(name, await sha256(file));
  };
  for (const [app, files] of Object.entries(all)) {
    for (const [kind, name] of Object.entries(files)) {
      if (app === 'phone' && kind === 'sums') continue;
      await take(found(FROM[app], app === 'drive' ? DRIVE_BUILT[kind] : name), name);
    }
  }
  const phone = [all.phone.android, all.phone.ios].map((n) => `${sums.get(n)}  ${n}\n`).join('');
  writeFileSync(join(out, all.phone.sums), phone); sums.set(all.phone.sums, createHash('sha256').update(phone).digest('hex'));
  // The lists the builds wrote themselves have to agree with what arrived here.
  for (const [dirs, name, files] of [[FROM.windows, SUMS, Object.values(all.windows)], [FROM.linux, all.linux.sums, Object.values(all.linux).filter((n) => n !== all.linux.sums)]]) {
    const built = parseList(readFileSync(found(dirs, name), 'utf8'));
    for (const n of files) if (built.get(n) !== sums.get(n)) throw new Error(`${name} of the build does not match ${n}.`);
  }
  writeFileSync(join(out, SUMS), everyFile(v).filter((n) => n !== SUMS).map((n) => `${sums.get(n)}  ${n}\n`).join(''));
}

/** What is wrong with the release as GitHub shows it, compared with the folder that was uploaded. */
export function problems(out, assets, v) {
  const there = new Map(assets.map((a) => [a.name, a])), wrong = missing([...there.keys()], v).map((n) => `The release has no ${n}.`);
  const listed = parseList(readFileSync(join(out, SUMS), 'utf8'));
  for (const name of readdirSync(out)) {
    const a = there.get(name);
    if (!a) wrong.push(`${name} did not arrive.`);
    else if (a.size !== statSync(join(out, name)).size || (a.state && a.state !== 'uploaded')) wrong.push(`${name} arrived incomplete.`);
  }
  for (const name of there.keys()) if (name !== SUMS && !listed.has(name)) wrong.push(`${SUMS} has no line for ${name}.`);
  return [...new Set(wrong)];
}

export function notes(out, facts, { sha, started, completed, repo, image, lines }) {
  const v = facts.version, all = releaseFiles(v), dish = facts.name;
  const size = (name) => { const n = statSync(join(out, name)).size; return n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.round(n / 1e3)} KB`; };
  const took = Math.round((Date.parse(completed) - Date.parse(started)) / 1000);
  const line = (label, name, words) => `- **${label}** (${size(name)}): \`${name}\`. ${words}`;
  return [
    `## Material Storage ${v}`, '',
    'Every app in one release, made from one commit.', '',
    dish ? `- **Code name:** [${dish.en} · ${dish.zh}](${dish.photo})` : '- No code name: the dish catalogue could not be used for this build.', '',
    '### Windows', '',
    line('Online installer', all.windows.online, 'One click: it fetches the newest version, checks it and installs it.'),
    line('Offline installer', all.windows.setup, 'It works without the internet. Later versions install themselves from `RELEASES` and the `.nupkg`.'),
    line('Portable', all.windows.portable, 'Run it from anywhere. It installs nothing.'), '',
    '### Linux', '',
    line('Installer', all.linux.deb, 'Debian and Ubuntu. What it needs, the drive included, installs with it.'),
    line('Portable', all.linux.appimage, 'Run it from anywhere.'),
    line('Portable folder', all.linux.tar, 'Unpack it anywhere and run `material-storage`.'), '',
    '### Material Storage Drive for Windows', '',
    'The small program that puts your files in File Explorer. It works without the app. Windows 10 or 11, 64-bit.', '',
    line('Installer', all.drive.setup, 'It installs for you alone, without an administrator, and brings newer versions by itself.'),
    line('Portable', all.drive.portable, 'It installs nothing.'),
    line('Online installer', all.drive.online, 'It fetches the newest installer, checks it and opens it.'),
    '- Setup can put the upload choices into the first right-click menu of Windows 11. Windows then asks an administrator once. It is an offer after everything is installed, and newer versions do not ask again.',
    `- What it does, and what it does not do yet: [the list](https://github.com/${repo}/blob/main/drive/FEATURES.md).`, '',
    '### Phones', '',
    line('Android', all.phone.android, 'Android asks once whether apps from the browser may be installed. It is signed with a trial key.'),
    line('iPhone', all.phone.ios, '**Not signed.** An iPhone only installs it after someone signs it with their own Apple account. The web version works in Safari without that.'), '',
    '### Web', '',
    `- The container image of this version: \`${image}:${v}\`.`, '',
    'The Windows and Linux downloads are **unsigned**, so Windows may show an unknown publisher or SmartScreen warning.', '',
    `**Build:** source ${sha}, started ${started}, completed ${completed}, took ${Math.floor(took / 60)} min ${took % 60} s.`, '',
    ...(lines ? [lines, ''] : []),
    '```', readFileSync(join(out, SUMS), 'utf8').trimEnd(), '```', '',
  ].join('\n');
}

function driveLines() {
  const count = (paths, keep = () => true) => execFileSync('git', ['ls-files', ...paths], { encoding: 'utf8' }).split('\n').filter((f) => f && keep(f)).reduce((n, f) => n + readFileSync(f, 'utf8').split('\n').length - 1, 0);
  return `**Lines of the drive:** ${count(['drive/engine/src', 'drive/app'], (f) => /\.(cpp|h)$/.test(f))} in C++, ${count(['drive/ui/src'])} for its own screens, ${count(['drive/test', 'drive/engine/test'])} in tests. Its other screens are shared with the main app: ${count(['ui/src'], (f) => /\.(ts|css)$/.test(f))}.`;
}

async function main([what, ...args]) {
  const input = () => JSON.parse(readFileSync(0, 'utf8'));
  const stop = (list) => { if (list.length) { console.error(list.join('\n')); process.exit(1); } };
  if (what === 'gather') await gather(args[0], args[1], args[2]);
  else if (what === 'notes') process.stdout.write(notes(args[0], JSON.parse(readFileSync(args[1], 'utf8').replace(/^\uFEFF/, '')), { sha: process.env.SHA, started: process.env.STARTED, completed: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), repo: process.env.REPO, image: process.env.IMAGE, lines: driveLines() }));
  else if (what === 'newer') stop(notBelow(input(), args[0], args[1]).map((t) => `${t} is out already, and a release never goes back to an older number.`));
  else if (what === 'verify') stop(problems(args[0], input().assets, args[1]));
  else stop([`Unknown: ${what}`]);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv.slice(2));
