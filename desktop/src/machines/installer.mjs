// The installer builder: one folder with a program in it becomes one setup exe for the current
// account. It needs no administrator rights, lists itself under installed apps and can remove
// itself. It is not signed.
import { constants, copyFile, cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compiler, freeName, plan } from './pack.mjs';
import { fullPath } from './disks.mjs';
import { writeZip } from './zip.mjs';
import { problem } from './problem.mjs';
import { compile, KINDS, NEEDS, SCRIPT_NAMES, scriptFor } from './installer-kinds.mjs';
import { msix } from './installer-msix.mjs';
import { sign, subjectOf } from './installer-sign.mjs';

export function product({ name, version, publisher = '' }) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,38}[A-Za-z0-9_-])?$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))
    throw problem('For the program name use English letters, numbers, spaces, dots and dashes, up to 40.', '程式名用英文字母、數字、空格、點同橫線，最多 40 個。');
  if (typeof version !== 'string' || !/^\d{1,5}(\.\d{1,5}){0,3}$/.test(version)) throw problem('Write the version as numbers and dots, such as 1.0.0.', '版本用數字同點，例如 1.0.0。');
  if (typeof publisher !== 'string' || publisher.length > 60 || /[\x00-\x1f\u2028\u2029]/.test(publisher)) throw problem('The publisher name is up to 60 characters on one line.', '出版者名最多 60 個字，一行。');
  return { name, version, publisher };
}

const line = (v, most) => typeof v === 'string' && v.length <= most && !/[\x00-\x1f\u2028\u2029]/.test(v);
/** What an install does besides putting files there: the search path, kinds of file, values in the registry. */
export function extras({ path, types = [], values = [], vars = [], services = [], steps = [], needs = [], pages = {} }) {
  if (!Array.isArray(needs) || needs.some((n) => !Object.hasOwn(NEEDS, n))) throw problem('That need is not known.', '唔識呢樣需要。');
  if (![types, values, vars, services, steps].every(Array.isArray) || types.length > 40 || values.length > 200 || vars.length > 60 || services.length > 20 || steps.length > 30) throw problem('There are too many entries.', '項目太多。');
  const ts = types.map((t) => ({ ext: String(t?.ext ?? '').trim().toLowerCase().replace(/^(?!\.)/, '.'), name: String(t?.name ?? '').trim() }));
  for (const t of ts) {
    if (!/^\.[a-z0-9_-]{1,20}$/.test(t.ext)) throw problem('Write a kind of file by its ending, such as .hf.', '檔案種類寫佢嘅結尾，例如 .hf。');
    if (/^\.(exe|com|bat|cmd|lnk|dll|sys|msi|scr|reg|ps1)$/.test(t.ext)) throw problem(`Windows itself needs ${t.ext} files. Choose another ending.`, `${t.ext} 係 Windows 自己要用嘅，揀第二個結尾。`);
    if (!t.name || !line(t.name, 80)) throw problem('Say in a few words what that kind of file is.', '用幾個字講呢種係咩檔案。');
  }
  if (new Set(ts.map((t) => t.ext)).size < ts.length) throw problem('The same kind of file is there twice.', '有種檔案出現咗兩次。');
  const vs = values.map((v) => ({ key: String(v?.key ?? '').trim().replace(/^\\+|\\+$/g, ''), name: String(v?.name ?? '').trim(), data: String(v?.data ?? ''), number: v?.number === true }));
  for (const v of vs) {
    if (!/^Software\\[^\\]+/i.test(v.key) || !line(v.key, 200)) throw problem('A place in the registry starts with Software\\, such as Software\\My App.', '登錄檔嘅位置要由 Software\\ 開始，例如 Software\\My App。');
    if (!v.name || !line(v.name, 100) || !line(v.data, 2000)) throw problem('Each registry value needs a name, and its text goes on one line.', '每個登錄值要有個名，內容寫一行。');
    if (v.number && !(/^\d{1,10}$/.test(v.data) && Number(v.data) <= 0x7fffffff)) throw problem('A number in the registry is from 0 to 2147483647.', '登錄檔嘅數字由 0 至 2147483647。');
  }
  const es = vars.map((v) => ({ name: String(v?.name ?? '').trim(), data: String(v?.data ?? '') }));
  for (const v of es) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,60}$/.test(v.name) || !v.data || !line(v.data, 1000)) throw problem('A variable needs a name of letters, numbers and _, and its text goes on one line.', '變數要有個用英文字母、數字同 _ 嘅名，內容寫一行。');
    if (/^(path|pathext|comspec|windir|systemroot|systemdrive|temp|tmp|os|username|userprofile|appdata|localappdata|programdata|programfiles|psmodulepath)$/i.test(v.name)) throw problem(`Windows itself needs ${v.name}. Choose another name.`, `${v.name} 係 Windows 自己要用嘅，揀第二個名。`);
  }
  if (new Set(es.map((v) => v.name.toLowerCase())).size < es.length) throw problem('The same variable is there twice.', '有個變數出現咗兩次。');
  const args = (v) => { const a = String(v ?? '').trim(); if (!line(a, 300)) throw problem('What a program is told goes on one line of up to 300 characters.', '叫程式做嘅嘢寫一行，最多 300 個字。'); return a; };
  const ss = services.map((v) => ({ name: String(v?.name ?? '').trim(), title: String(v?.title ?? '').trim() || String(v?.name ?? '').trim(), program: String(v?.program ?? ''), args: args(v?.args), auto: v?.auto !== false }));
  for (const v of ss) if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(v.name) || !line(v.title, 100) || v.title.includes('"')) throw problem('A service needs a name of letters, numbers, dots and dashes, and a title with no quotes in it.', '服務要有個用英文字母、數字、點同橫線嘅名，標題唔可以有引號。');
  if (new Set(ss.map((v) => v.name.toLowerCase())).size < ss.length) throw problem('The same service is there twice.', '有個服務出現咗兩次。');
  const ts2 = steps.map((t) => ({ program: String(t?.program ?? ''), args: args(t?.args), leaving: t?.leaving === true }));
  return { path: path === true, types: ts, values: vs, vars: es, services: ss, steps: ts2, needs: [...new Set(needs)], pages: { welcome: pages?.welcome === true, folder: pages?.folder !== false, finish: pages?.finish !== false } };
}

const text = (value) => JSON.stringify(value);

// The setup program. /quiet shows nothing; /dir=PATH chooses the folder; /plain writes no Start
// menu shortcut and no installed apps entry; /uninstall removes what an install wrote.
export const setupSource = ({ name, version, publisher, main }) => `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup {
  const string Name = ${text(name)};
  const string Version = ${text(version)};
  const string Publisher = ${text(publisher)};
  const string Main_ = ${text(main.replaceAll('/', '\\'))};
  const string List = "installed-files.txt";
  const string Remover = "uninstall.exe";
  const string Key = @"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\" + Name;

  static string Inside(string root, string name) {
    string full = Path.GetFullPath(Path.Combine(root, name));
    if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException(name);
    return full;
  }
  static string Shortcut() { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk"); }
  static bool Ask(bool quiet, string question) {
    return quiet || MessageBox.Show(question, Name + " " + Version, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK;
  }

  [STAThread]
  static int Main(string[] args) {
    bool quiet = false, plain = false, remove = false;
    string exe = Assembly.GetExecutingAssembly().Location;
    string dir = null;
    foreach (string a in args) {
      if (a == "/quiet") quiet = true;
      else if (a == "/plain") plain = true;
      else if (a == "/uninstall") remove = true;
      else if (a.StartsWith("/dir=")) dir = a.Substring(5);
    }
    if (dir == null) dir = Path.GetFileName(exe).Equals(Remover, StringComparison.OrdinalIgnoreCase) ? Path.GetDirectoryName(exe)
      : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name);
    try {
      string root = Path.GetFullPath(dir).TrimEnd('\\\\') + "\\\\";
      if (remove || Path.GetFileName(exe).Equals(Remover, StringComparison.OrdinalIgnoreCase)) return Remove(root, quiet, plain);
      return Install(root, exe, quiet, plain);
    } catch (Exception e) {
      if (!quiet) MessageBox.Show(e.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 1;
    }
  }

  static int Install(string root, string exe, bool quiet, bool plain) {
    if (Directory.Exists(root) && Directory.GetFileSystemEntries(root).Length > 0 && !File.Exists(root + List))
      throw new IOException("This folder already holds something else: " + root);
    if (!Ask(quiet, "Install " + Name + " " + Version + " for this account into " + root + "?\\n\\u88dd\\u5728\\u5462\\u500b\\u5e33\\u6236\\u55ce\\uff1f")) return 2;
    var written = new List<string>();
    if (File.Exists(root + List)) written.AddRange(File.ReadAllLines(root + List));
    Directory.CreateDirectory(root);
    using (var zip = new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))) {
      foreach (var entry in zip.Entries) {
        string to = Inside(root, entry.FullName.Replace('/', '\\\\'));
        string name = to.Substring(root.Length);
        if (!written.Contains(name)) { written.Add(name); File.WriteAllLines(root + List, written); }
        Directory.CreateDirectory(Path.GetDirectoryName(to));
        entry.ExtractToFile(to, true);
      }
    }
    File.Copy(exe, root + Remover, true);
    if (!plain) {
      Type shell = Type.GetTypeFromProgID("WScript.Shell");
      object link = shell.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, Activator.CreateInstance(shell), new object[] { Shortcut() });
      link.GetType().InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { root + Main_ });
      link.GetType().InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { Path.GetDirectoryName(root + Main_) });
      link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
      using (var key = Registry.CurrentUser.CreateSubKey(Key)) {
        key.SetValue("DisplayName", Name);
        key.SetValue("DisplayVersion", Version);
        key.SetValue("Publisher", Publisher);
        key.SetValue("InstallLocation", root);
        key.SetValue("DisplayIcon", root + Main_);
        key.SetValue("UninstallString", "\\"" + root + Remover + "\\"");
        key.SetValue("QuietUninstallString", "\\"" + root + Remover + "\\" /quiet");
      }
    }
    if (!quiet) MessageBox.Show(Name + " is installed. Find it in the Start menu.\\n\\u88dd\\u597d\\u55ae\\uff0c\\u5728\\u958b\\u59cb\\u529f\\u80fd\\u8868\\u63c0\\u3002", Name);
    return 0;
  }

  static int Remove(string root, bool quiet, bool plain) {
    if (!File.Exists(root + List)) throw new IOException("Nothing was installed in " + root);
    if (!Ask(quiet, "Remove " + Name + " from " + root + "? Files you added yourself stay.\\n\\u79fb\\u9664\\u55ce\\uff1f")) return 2;
    var folders = new List<string>();
    foreach (string name in File.ReadAllLines(root + List)) {
      string path = Inside(root, name);
      if (File.Exists(path)) File.Delete(path);
      for (string d = Path.GetDirectoryName(path); d.Length >= root.Length; d = Path.GetDirectoryName(d)) if (!folders.Contains(d)) folders.Add(d);
    }
    File.Delete(root + List);
    folders.Sort((a, b) => b.Length - a.Length);
    foreach (string d in folders) if (Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length == 0) Directory.Delete(d);
    if (!plain) {
      File.Delete(Shortcut());
      Registry.CurrentUser.DeleteSubKeyTree(Key, false);
    }
    if (!quiet) MessageBox.Show(Name + " is removed.\\n\\u5df2\\u7d93\\u79fb\\u9664\\u3002", Name);
    // A running program cannot delete itself, so a hidden command does it a moment later.
    string self = root + Remover;
    if (File.Exists(self)) Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del /f /q \\"" + self + "\\" & rmdir \\"" + root.TrimEnd('\\\\') + "\\"") { CreateNoWindow = true, UseShellExecute = false });
    return 0;
  }
}
`;

export async function preview(folder) {
  const p = await plan(folder);
  const programs = p.files.map((f) => f.name).filter((n) => /\.exe$/i.test(n)).slice(0, 100);
  return { folder: p.root, count: p.files.length, bytes: p.bytes, programs, left: p.left.slice(0, 500), leftCount: p.left.length };
}

/** What every kind needs to know, checked before anything is written. */
export async function checked(request) {
  const about = product(request), kind = request.kind ?? 'exe', more = extras(request);
  if (!Object.hasOwn(KINDS, kind)) throw problem('That kind of installer is not known.', '唔識呢種安裝程式。');
  const p = await plan(request.folder);
  if (!p.files.some((f) => f.name === request.main && /\.exe$/i.test(f.name))) throw problem('Choose the program that the Start menu opens.', '揀開始功能表要開邊個程式。');
  if (more.services.length && request.everyone !== true) throw problem('A service runs for the whole computer, so turn on "For everyone on the computer".', '服務係成部電腦用嘅，所以要開「俾部電腦所有人用」。');
  for (const x of [...more.services, ...more.steps]) if (!p.files.some((f) => f.name === x.program && /\.exe$/i.test(f.name))) throw problem('Choose a program from the folder for each service and each step.', '每個服務同步驟都要喺資料夾入面揀個程式。');
  if (kind === 'squirrel' && request.main.includes('/')) throw problem('Squirrel starts only a program at the top of the folder.', 'Squirrel 淨係開到資料夾最外層嘅程式。');
  if (kind !== 'zip' && kind !== 'squirrel' && kind !== 'inno' && kind !== 'msi' && kind !== 'msix' && p.files.some((f) => /^(installed-files\.txt|uninstall\.exe)$/i.test(f.name))) throw problem('The folder has a file named uninstall.exe or installed-files.txt. The installer needs those names.', '資料夾入面有 uninstall.exe 或者 installed-files.txt，安裝程式要用呢兩個名。');
  const store = kind === 'msix' ? { storeName: String(request.storeName ?? '').trim() || undefined, storePublisher: String(request.storePublisher ?? '').trim() || undefined } : {};
  if (store.storeName && !/^[A-Za-z0-9][A-Za-z0-9.-]{2,49}$/.test(store.storeName)) throw problem('The package name is 3 to 50 letters, numbers, dots and dashes, as Partner Center shows it.', '套件名係 3 至 50 個英文字母、數字、點同橫線，照 Partner Center 寫。');
  if (store.storePublisher && !(/^(CN|O|OU|L|S|C|E)=./.test(store.storePublisher) && line(store.storePublisher, 300))) throw problem('The publisher id starts with CN=, as Partner Center shows it.', '出版者 ID 由 CN= 開始，照 Partner Center 寫。');
  if (request.licence && !/\.txt$/i.test(request.licence)) throw problem('Choose the licence as a text file (.txt).', '授權文字要揀 .txt 檔。');
  return { kind, p, all: { ...about, ...more, ...store, main: request.main, everyone: request.everyone === true, desktop: request.desktop === true, open: request.open === true, licence: request.licence ? fullPath(request.licence) : undefined, files: p.files } };
}
/** The script a compiler would be given, to read or to take along. */
export async function script(request) {
  const { kind, all } = await checked(request);
  if (!SCRIPT_NAMES[kind]) throw problem('This kind has no script.', '呢種冇腳本。');
  return { name: SCRIPT_NAMES[kind], text: scriptFor(kind, { ...all, licence: all.licence && (kind === 'msi' ? 'licence.rtf' : 'licence.txt') }) };
}

export async function build(run, env, request, { dir, fetch } = {}) {
  const { kind, p, all } = await checked(request);
  const target = await freeName(kind === 'squirrel' ? `${p.root}-squirrel-${all.version}` : kind === 'zip' ? `${p.root}-portable-${all.version}` : `${p.root}-setup-${all.version}${kind === 'inno' || kind === 'nsis' ? `-${kind}` : ''}`, KINDS[kind]);
  const work = await mkdtemp(join(tmpdir(), 'mr-setup-'));
  try {
    if (kind !== 'exe') {
      let made = join(work, 'portable.zip');
      if (kind === 'zip') await writeZip(made, p.files); else if (kind === 'msix') made = await msix(all, work, { run, subject: request.sign ? await subjectOf(run, request.sign) : undefined }); else made = await compile(kind, all, work, { run, env, dir, fetch });
      const signed = request.sign && kind !== 'zip' ? await sign(run, kind === 'squirrel' ? join(made, 'Setup.exe') : made, request.sign) : undefined;
      if (kind === 'squirrel') await cp(made, target, { recursive: true, errorOnExist: true, force: false }); else await copyFile(made, target, constants.COPYFILE_EXCL);
      return { target, count: p.files.length, leftCount: p.left.length, signed };
    }
    const [zip, source, exe] = ['payload.zip', 'setup.cs', 'setup.exe'].map((n) => join(work, n));
    await writeZip(zip, p.files);
    await writeFile(source, setupSource(all));
    const r = await run(compiler(env), ['/nologo', '/target:winexe', `/out:${exe}`, `/resource:${zip},payload`, '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll', '/reference:System.Windows.Forms.dll', source], { timeoutMs: 10 * 60_000 });
    if (!r.ok) throw problem('The Windows C# compiler could not make the installer.', 'Windows 嘅 C# 編譯器整唔到個安裝程式。');
    const signed = request.sign ? await sign(run, exe, request.sign) : undefined;
    await copyFile(exe, target, constants.COPYFILE_EXCL);
    return { target, count: p.files.length, leftCount: p.left.length, signed };
  } finally { await rm(work, { recursive: true, force: true }); }
}
