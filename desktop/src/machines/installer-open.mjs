// Turns an installer that exists into a folder and a project. Nothing in it is ever run: an MSI is read by
// WiX, packages and zips by this app, and an NSIS setup by a 7-Zip that is on the computer.
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { entries, read, unpack } from '../local/minecraft/zip.mjs';
import { fullPath, quoted } from './disks.mjs';
import { toolFor } from './installer-kinds.mjs';
import { freeName } from './pack.mjs';
import { problem } from './problem.mjs';

const plain = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (_, d, h, n) => (d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n] ?? ''));
/** The elements of an XML text in order, with the ones they stand in. Enough for what WiX and packages write. */
export function* elements(xml) {
  const open = [];
  for (const m of xml.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/)?([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>/g)) {
    if (!m[2]) continue;
    if (m[1]) { open.pop(); continue; }
    const e = { name: m[2], a: Object.fromEntries([...(m[3] ?? '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => [x[1], plain(x[2] ?? x[3])])), at: m.index + m[0].length, over: [...open] };
    yield e; if (!m[4]) open.push(e);
  }
}
const good = (n) => !!n && n !== '.' && n !== '..' && !/[\\/:*?"<>|\0-\x1f]/.test(n);
const HOME = new Set(['TARGETDIR', 'ProgramFilesFolder', 'ProgramFiles64Folder', 'LocalAppDataFolder', 'AppDataFolder', 'CommonFilesFolder', 'CommonFiles64Folder', 'PersonalFolder']);

/** What the text WiX makes of an MSI says: the product, where each file goes, and what a project here has no place for. */
export function readWix(xml) {
  const all = [...elements(xml)], first = all.find((e) => e.name === 'Product' || e.name === 'Module'), product = first?.a ?? {}, files = [], byId = new Map(), dirs = new Map(), missed = new Set();
  for (const e of all) if (e.name === 'Directory') dirs.set(e.a.Id, { ...e.a, up: e.over.findLast((o) => o.name === 'Directory' || o.name === 'DirectoryRef')?.a.Id });
  const way = (id) => { const out = []; for (let d = dirs.get(id), n = 0; d && !HOME.has(d.Id) && n < 60; d = dirs.get(d.up), n++) { const name = d.Name ?? d.ShortName; if (name && name !== '.') out.unshift(name); } return out; };
  let path = false; const types = [], vars = [], services = [], said = (v) => String(v ?? '').replace(/\[\\(.)\]/g, '$1');
  const place = (e) => [...e.over.filter((o) => o.name === 'RegistryKey'), e].map((x) => x.a.Key).filter(Boolean).join('\\');
  for (const e of all) {
    const dir = e.over.findLast((o) => o.name === 'Directory' || o.name === 'DirectoryRef')?.a.Id;
    if (e.name === 'File') { const parts = [...way(dir), e.a.Name ?? e.a.ShortName]; if (parts.every(good) && e.a.Source) { const f = { source: e.a.Source, parts }; files.push(f); byId.set(e.a.Id, f); } }
    else if (e.name === 'Environment') { if (/^path$/i.test(e.a.Name ?? '')) path = true; else if ((e.a.Action ?? 'set') === 'set' && e.a.Value && !e.a.Value.replace(/\[\\.\]/g, '').includes('[') && !e.a.Part?.match(/first|last/)) vars.push({ name: String(e.a.Name).replace(/^[*!=+-]+/, ''), data: said(e.a.Value) }); else missed.add('environment'); }
    else if (e.name === 'RegistryValue') { const t = /^Software\\Classes\\(\.[\w-]+)\\OpenWithProgids$/i.exec(place(e)); if (t) types.push({ ext: t[1].toLowerCase(), id: e.a.Name }); else if (!/^Software\\(Classes\\|[^\\]+\\Setup$)/i.test(place(e))) missed.add('registry'); }
    else if (e.name === 'ServiceInstall') { const c = e.over.at(-1), f = all.find((x) => x.name === 'File' && x.over.at(-1) === c); if (f && /^own/.test(e.a.Type ?? '') && !e.a.Account && /^[\w.-]+$/.test(e.a.Name ?? '')) services.push({ name: e.a.Name, title: said(e.a.DisplayName ?? e.a.Name), id: f.a.Id, args: said(e.a.Arguments), auto: e.a.Start === 'auto' }); else missed.add('service'); } else if (e.name === 'CustomAction') missed.add('action');
  }
  // The folder of the product itself is the one all of them stand in.
  let shared = files.length ? files[0].parts.slice(0, -1) : [];
  for (const f of files) { let i = 0; while (i < shared.length && i < f.parts.length - 1 && shared[i] === f.parts[i]) i++; shared = shared.slice(0, i); }
  for (const f of files) f.name = f.parts.slice(shared.length).join('/');
  const starts = all.filter((e) => e.name === 'Shortcut').map((e) => /^\[[#!]([^\]]+)\]$/.exec(e.a.Target ?? '')?.[1] ?? (e.a.Advertise === 'yes' ? all.filter((x) => x.name === 'File' && x.over.at(-1) === e.over.at(-1))[0]?.a.Id : undefined)).map((id) => byId.get(id)?.name).filter((n) => /\.exe$/i.test(n ?? ''));
  for (const t of types) t.name = all.find((e) => e.name === 'RegistryValue' && !e.a.Name && place(e).toLowerCase() === `software\\classes\\${String(t.id).toLowerCase()}`)?.a.Value ?? t.ext.slice(1);
  return { name: product.Name ?? '', version: product.Version ?? '', publisher: product.Manufacturer ?? '', main: starts[0], files, path, types: types.map(({ ext, name }) => ({ ext, name })), vars, services: services.map(({ id, ...v }) => ({ ...v, program: byId.get(id)?.name ?? '' })), everyone: all.some((e) => (e.name === 'Package' && e.a.InstallScope === 'perMachine') || (e.name === 'Property' && e.a.Id === 'ALLUSERS' && e.a.Value === '1')), missed: [...missed] };
}

async function find7z(run, env) {
  for (const root of [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)'], env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')]) if (root && existsSync(join(root, '7-Zip', '7z.exe'))) return join(root, '7-Zip', '7z.exe');
  return undefined;
}

export async function openInstaller(run, env, { file }, { dir, fetch } = {}) {
  const from = fullPath(file), ext = extname(from).toLowerCase();
  if (!['.msi', '.nupkg', '.zip', '.exe'].includes(ext)) throw problem('Choose an MSI, a setup exe, a Squirrel package (.nupkg) or a zip.', '揀 MSI、安裝 exe、Squirrel 套件（.nupkg）或者 zip。');
  const work = await mkdtemp(join(tmpdir(), 'mr-open-')), inside = join(work, 'files');
  await mkdir(inside);
  let about = { name: basename(from, extname(from)), version: '', publisher: '', missed: [] };
  try {
    if (ext === '.msi') {
      const tools = await toolFor('msi', { run, env, dir, fetch }), text = join(work, 'all.wxs'), raw = join(work, 'raw');
      const r = await run(join(tools, 'dark.exe'), ['-nologo', '-sw', '-x', raw, '-o', text, from], { timeoutMs: 15 * 60_000 });
      if (!r.ok || !existsSync(text)) throw problem('This MSI could not be read.', '呢個 MSI 讀唔到。');
      about = readWix(await readFile(text, 'utf8'));
      for (const f of about.files) { const to = join(inside, ...f.name.split('/')), at = existsSync(f.source) ? f.source : join(raw, 'File', basename(f.source.replaceAll('\\', '/'))); await mkdir(dirname(to), { recursive: true }); await copyFile(at, to); }
      delete about.files;
    } else if (ext === '.nupkg' || ext === '.zip') {
      const all = await entries(from), spec = ext === '.nupkg' && all.find((e) => /^[^/]+\.nuspec$/i.test(e.name));
      if (spec) {
        const xml = (await read(from, spec)).toString('utf8'), one = (n) => plain(new RegExp(`<${n}>([^<]*)</${n}>`, 'i').exec(xml)?.[1] ?? '');
        about = { ...about, name: one('title') || one('id'), version: one('version').replace(/[-+].*$/, ''), publisher: one('authors') };
        const lib = all.filter((e) => /^lib\/[^/]+\/./i.test(e.name)); if (!lib.length) throw problem('This package holds no program.', '呢個套件冇程式。');
        await unpack(from, lib.map((e) => ({ ...e, name: e.name.split('/').slice(2).map(decodeURIComponent).join('/') })), inside);
      } else await unpack(from, all, inside);
    } else {
      const seven = await find7z(run, env);
      if (!seven) throw problem('To open a setup exe, install 7-Zip on this computer first. An MSI, a .nupkg or a zip opens without it.', '要開安裝 exe，部電腦要裝咗 7-Zip 先。MSI、.nupkg 同 zip 唔使。');
      const l = await run(seven, ['l', '-slt', '-p-', from], { timeoutMs: 120_000 }), kind = /^Type = (.+)$/m.exec(l.output)?.[1].trim();
      if (!l.ok || !['Nsis', '7z', 'zip', 'Cab'].includes(kind)) throw problem('This setup keeps its files in a way that cannot be read without running it. Inno Setup and Squirrel are like that. For Squirrel, open the .nupkg that came with it.', '呢個安裝程式收埋檔案嘅方式，唔行佢就讀唔到，Inno Setup 同 Squirrel 都係。Squirrel 就開跟住佢嘅 .nupkg。');
      const x = await run(seven, ['x', '-y', '-p-', `-o${inside}`, from], { timeoutMs: 15 * 60_000 });
      if (!x.ok) throw problem('7-Zip could not unpack this setup.', '7-Zip 解唔開呢個安裝程式。');
      if (kind === 'Nsis') { for (const n of ['$PLUGINSDIR', '$TEMP', '[NSIS].nsi', 'uninstall.exe', 'Uninstall.exe', 'uninst.exe']) await rm(join(inside, n), { recursive: true, force: true }); about.missed = ['settings']; }
      const v = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $v = (Get-Item -LiteralPath ${quoted(from)}).VersionInfo; ConvertTo-Json -Compress ([pscustomobject]@{ name = $v.ProductName; version = $v.ProductVersion; publisher = $v.CompanyName })`]);
      try { const i = JSON.parse(v.output); about = { ...about, name: i.name?.trim() || about.name, version: /^\d+(\.\d+){0,3}/.exec(i.version ?? '')?.[0] ?? '', publisher: i.publisher?.trim() ?? '' }; } catch { /* the name of the file does */ }
    }
    // One folder in the zip and nothing beside it: that folder is the program.
    const top = await readdir(inside, { withFileTypes: true }), whole = top.length === 1 && top[0].isDirectory() ? join(inside, top[0].name) : inside;
    if (!top.length) throw problem('Nothing was in it.', '入面冇嘢。');
    const target = await freeName(`${from.slice(0, -ext.length)}-files`, '');
    try { await rename(whole, target); } catch { const { cp } = await import('node:fs/promises'); await cp(whole, target, { recursive: true, errorOnExist: true, force: false }); }
    return { folder: target, ...about };
  } finally { await rm(work, { recursive: true, force: true }); }
}
