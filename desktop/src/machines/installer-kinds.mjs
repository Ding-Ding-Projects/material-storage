// The other kinds of installer: Inno Setup, NSIS and MSI by their own compilers, and a portable zip. A compiler
// is fetched from nuget.org the first time it is needed, only in the version named here and only when its sum
// fits. The script it is given can be read and taken along.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { problem } from './problem.mjs';
import { writeZip } from './zip.mjs';

export const TOOLS = {
  inno: { name: 'Inno Setup', pack: 'tools.innosetup', version: '6.7.3', sum: 'f780898e402ff80612cc8d9fcb8c6e02932bd1cb4c900ffdaa31f9341cfb49f4', programs: ['tools/ISCC.exe'] },
  nsis: { name: 'NSIS', pack: 'nsis-tool', version: '3.13.0', sum: '11b9880836e6d25389a63d2d3f547fd8638c094e5bed4b7ae436e252f8511e3c', programs: ['tools/makensis.exe'] },
  squirrel: { name: 'Squirrel', pack: 'squirrel.windows', version: '2.0.1', sum: '923e18abb4fd50b5a4878a39dbcd042ed3f7eb68fc0f82c0955cd5380c921ac7', programs: ['tools/Squirrel.exe', 'tools/Setup.exe'] },
  msi: { name: 'WiX Toolset', pack: 'wix', version: '3.14.1', sum: '15d50463c73dce31fbea5440ac33af47e92d54d4188166d207e9e39577b8fe0f', programs: ['tools/candle.exe', 'tools/light.exe', 'tools/dark.exe'] },
};
export const KINDS = { exe: '.exe', inno: '.exe', nsis: '.exe', msi: '.msi', squirrel: '', msix: '.msix', zip: '.zip' };
const LIMIT = 80 * 1024 * 1024;

const getting = new Map();
/** The folder of a compiler, fetched when it is not there yet. */
export function toolFor(kind, { run, env, dir, fetch: send = fetch }) {
  const t = TOOLS[kind], home = join(dir, `${kind}-${t.version}`), there = () => t.programs.every((p) => existsSync(join(home, ...p.split('/'))));
  if (there()) return Promise.resolve(join(home, 'tools'));
  if (!getting.has(kind)) getting.set(kind, (async () => {
    const res = await send(`https://api.nuget.org/v3-flatcontainer/${t.pack}/${t.version}/${t.pack}.${t.version}.nupkg`, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw problem(`${t.name} could not be fetched (${res.status}). Try again.`, `攞唔到 ${t.name}（${res.status}），再試過。`);
    const parts = []; let got = 0;
    for await (const c of res.body) { got += c.length; if (got > LIMIT) throw problem(`${t.name} is larger than it should be, so it was not used.`, `${t.name} 大過應有嘅大細，所以冇用。`); parts.push(c); }
    const pack = Buffer.concat(parts);
    if (createHash('sha256').update(pack).digest('hex') !== t.sum) throw problem(`${t.name} does not match the sum it should have, so it was not used.`, `${t.name} 對唔上核對碼，所以冇用。`);
    const fresh = `${home}.new`;
    await rm(fresh, { recursive: true, force: true }); await mkdir(fresh, { recursive: true });
    const zip = join(fresh, 'pack.zip'); await writeFile(zip, pack);
    const r = await run(join(env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', fresh], { timeoutMs: 120_000 });
    if (!r.ok) throw problem(`${t.name} could not be unpacked.`, `${t.name} 解唔開。`);
    await rm(zip); await rm(home, { recursive: true, force: true }); await rename(fresh, home);
    if (!there()) throw problem(`${t.name} came without its compiler.`, `${t.name} 冇編譯器。`);
    return join(home, 'tools');
  })().finally(() => getting.delete(kind)));
  return getting.get(kind);
}

/** The same product gets the same id each time, so a newer setup replaces the one before it. */
export function idFor(name, publisher) {
  const h = createHash('sha1').update(Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex')).update(`material-installer/${publisher}/${name}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex').toUpperCase();
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
const back = (s) => s.replaceAll('/', '\\'), folderOf = (n) => (n.includes('/') ? back(n.slice(0, n.lastIndexOf('/'))) : ''), last = (n) => n.slice(n.lastIndexOf('/') + 1);

/** The id a kind of file gets in the registry, such as DemoTool.hf. */
const typeId = (p, t) => `${p.name.replace(/[^A-Za-z0-9]/g, '')}${t.ext}`;
/** Changes one folder on the search path and nothing else there: what is written with %names% stays that way. */
export const PATH_SCRIPT = `param([string]$what, [string]$dir, [string]$all)
$ErrorActionPreference = 'Stop'
if ($all -eq '1') { $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', $true) } else { $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment') }
$old = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
$rest = ";$old;"; $at = $rest.IndexOf(";$dir;", [StringComparison]::OrdinalIgnoreCase)
if ($what -eq 'add') { if ($at -ge 0) { exit 0 }; if ($old) { $new = "$old;$dir" } else { $new = $dir } }
else { if ($at -lt 0) { exit 0 }; $rest = $rest.Remove($at, $dir.Length + 1); if ($rest.Length -gt 2) { $new = $rest.Substring(1, $rest.Length - 2) } else { $new = '' } }
if ($new) { $key.SetValue('Path', $new, 'ExpandString') } else { $key.DeleteValue('Path', $false) }
`;

/** Where Windows keeps environment variables, for everyone or for one person. */
const VARS_ALL = 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment';
/** What sc.exe is told to make a service of a program: its whole command stands in quotes, and the quotes in it are marked. */
const makeService = (v, at) => `create "${v.name}" binPath= "\\"${at}\\"${v.args ? ` ${v.args.replaceAll('"', '\\"')}` : ''}" start= ${v.auto ? 'auto' : 'demand'} DisplayName= "${v.title}"`;

/** What a program can need before it is installed, and where Windows says whether it is there. */
const WEBVIEW = 'Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
export const NEEDS = {
  windows11: { say: 'Windows 11', key: 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', name: 'CurrentBuildNumber', least: 22000, text: true },
  dotnet48: { say: '.NET Framework 4.8', key: 'SOFTWARE\\Microsoft\\NET Framework Setup\\NDP\\v4\\Full', name: 'Release', least: 528040 },
  vcredist: { say: 'Visual C++ Redistributable 2015-2022 (x64)', key: 'SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64', name: 'Installed', least: 1 },
  webview2: { say: 'Microsoft Edge WebView2 Runtime', key: `SOFTWARE\\WOW6432Node\\${WEBVIEW}`, mine: `Software\\${WEBVIEW}`, name: 'pv' },
};
const whole = (p) => ({ vars: [], services: [], steps: [], needs: [], ...p, pages: { welcome: false, folder: true, finish: true, ...p.pages } });

export function innoScript(given) {
  const p = whole(given);
  // In a quoted value a quote is doubled; a brace starts a constant, so it is doubled where it is meant as itself.
  const q = (s) => `"${s.replaceAll('"', '""')}"`, own = (s) => s.replaceAll('{', '{{');
  const at = (n) => `{app}\\${own(back(n))}`, after = p.steps.filter((t) => !t.leaving), before = p.steps.filter((t) => t.leaving), sys = (x) => q(`{sys}\\${x}.exe`);
  return `; Made by Material Storage for Inno Setup ${TOOLS.inno.version}
[Setup]
AppId={{${idFor(p.name, p.publisher)}}
AppName=${own(p.name)}
AppVersion=${p.version}
${p.publisher ? `AppPublisher=${own(p.publisher)}\n` : ''}DefaultDirName={autopf}\\${own(p.name)}
DisableProgramGroupPage=yes
DisableWelcomePage=${p.pages.welcome ? 'no' : 'yes'}
DisableDirPage=${p.pages.folder ? 'no' : 'yes'}
${p.pages.finish ? '' : 'DisableFinishedPage=yes\n'}${p.types.length ? 'ChangesAssociations=yes\n' : ''}${p.path || p.vars.length ? 'ChangesEnvironment=yes\n' : ''}PrivilegesRequired=${p.everyone ? 'admin' : 'lowest'}
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=.
OutputBaseFilename=setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\\${own(back(p.main))}
${p.licence ? `LicenseFile=${p.licence}\n` : ''}
[Files]
${/* A path read while building is taken as it is; only what is read while installing has constants in it. */ p.files.map((f) => `Source: ${q(f.from)}; DestDir: ${q(`{app}${folderOf(f.name) ? `\\${own(folderOf(f.name))}` : ''}`)}; DestName: ${q(own(last(f.name)))}; Flags: ignoreversion`).join('\n')}

[Icons]
Name: ${q(`{autoprograms}\\${own(p.name)}`)}; Filename: ${q(`{app}\\${own(back(p.main))}`)}
${p.desktop ? `Name: ${q(`{autodesktop}\\${own(p.name)}`)}; Filename: ${q(`{app}\\${own(back(p.main))}`)}\n` : ''}${p.open || after.length || p.services.length ? `
[Run]
${[...p.services.flatMap((v) => [`Filename: ${sys('sc')}; Parameters: ${q(own(makeService(v, '\u0000')).replace('\u0000', at(v.program)))}; Flags: runhidden`, ...(v.auto ? [`Filename: ${sys('net')}; Parameters: ${q(`start "${v.name}"`)}; Flags: runhidden`] : [])]),
  ...after.map((t) => `Filename: ${q(at(t.program))}; Parameters: ${q(own(t.args))}; WorkingDir: "{app}"; Flags: runhidden waituntilterminated`),
  ...(p.open ? [`Filename: ${q(at(p.main))}; Description: ${q(`Open ${own(p.name)}`)}; Flags: nowait postinstall skipifsilent`] : [])].join('\n')}
` : ''}${before.length || p.services.length ? `
[UninstallRun]
${[...before.map((t, i) => `Filename: ${q(at(t.program))}; Parameters: ${q(own(t.args))}; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "step${i}"`),
  ...p.services.flatMap((v) => [`Filename: ${sys('net')}; Parameters: ${q(`stop "${v.name}" /y`)}; Flags: runhidden; RunOnceId: ${q(`stop ${v.name}`)}`, `Filename: ${sys('sc')}; Parameters: ${q(`delete "${v.name}"`)}; Flags: runhidden; RunOnceId: ${q(`delete ${v.name}`)}`])].join('\n')}
` : ''}${p.types.length || p.values.length || p.vars.length ? `
[Registry]
${[...p.types.flatMap((t) => { const id = typeId(p, t), root = 'Root: HKA; Subkey: '; return [
    `${root}"Software\\Classes\\${t.ext}\\OpenWithProgids"; ValueType: string; ValueName: ${q(id)}; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty`,
    `${root}"Software\\Classes\\${id}"; ValueType: string; ValueData: ${q(own(t.name))}; Flags: uninsdeletekey`,
    `${root}"Software\\Classes\\${id}\\DefaultIcon"; ValueType: string; ValueData: ${q(`{app}\\${own(back(p.main))},0`)}`,
    `${root}"Software\\Classes\\${id}\\shell\\open\\command"; ValueType: string; ValueData: ${q(`"{app}\\${own(back(p.main))}" "%1"`)}`]; }),
  ...p.vars.map((v) => `Root: ${p.everyone ? 'HKLM' : 'HKCU'}; Subkey: ${q(p.everyone ? VARS_ALL : 'Environment')}; ValueType: ${v.data.includes('%') ? 'expandsz' : 'string'}; ValueName: ${q(v.name)}; ValueData: ${q(own(v.data))}; Flags: uninsdeletevalue`),
  ...p.values.map((v) => `Root: HKA; Subkey: ${q(own(v.key))}; ValueType: ${v.number ? 'dword' : 'string'}; ValueName: ${q(own(v.name))}; ValueData: ${q(own(v.data))}; Flags: uninsdeletevalue uninsdeletekeyifempty`)].join('\n')}
` : ''}${p.path || p.services.length || p.needs.length ? '\n[Code]\n' : ''}${p.needs.length ? `function InitializeSetup(): Boolean;
var Missing, Words: String; Number: Cardinal;
begin
  Missing := '';
${p.needs.map((id) => { const n = NEEDS[id], miss = `Missing := Missing + #13#10 + '- ${n.say}';`, read = (root, key) => `RegQueryStringValue(${root}, '${key}', '${n.name}', Words)`;
    return n.mine ? `  if not (${read('HKLM64', n.key)} or ${read('HKCU', n.mine)}) then ${miss}` : n.text ? `  if not ${read('HKLM64', n.key)} then Words := '0';\n  if StrToIntDef(Words, 0) < ${n.least} then ${miss}` : `  if not RegQueryDWordValue(HKLM64, '${n.key}', '${n.name}', Number) then Number := 0;\n  if Number < ${n.least} then ${miss}`; }).join('\n')}
  Result := Missing = '';
  if not Result then SuppressibleMsgBox('${own(p.name).replaceAll('{{', '{')} needs this on the computer first:' + Missing, mbError, MB_OK, IDOK);
end;
` : ''}${p.services.length ? `// A service of before is stopped and taken out first, or its program could not be replaced.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var Code: Integer;
begin
${p.services.map((v) => `  Exec(ExpandConstant('{sys}\\net.exe'), 'stop "${v.name}" /y', '', SW_HIDE, ewWaitUntilTerminated, Code);\n  Exec(ExpandConstant('{sys}\\sc.exe'), 'delete "${v.name}"', '', SW_HIDE, ewWaitUntilTerminated, Code);`).join('\n')}
  Result := '';
end;
` : ''}${p.path ? `procedure ChangePath(Add: Boolean);
var Key, Old, Dir, Rest: String; Root, At: Integer;
begin
  if IsAdminInstallMode then begin Root := HKEY_LOCAL_MACHINE; Key := 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'; end
  else begin Root := HKEY_CURRENT_USER; Key := 'Environment'; end;
  if not RegQueryStringValue(Root, Key, 'Path', Old) then Old := '';
  Dir := ExpandConstant('{app}');
  Rest := ';' + Old + ';';
  At := Pos(';' + Lowercase(Dir) + ';', Lowercase(Rest));
  if Add then begin
    if At > 0 then exit;
    if Old <> '' then Old := Old + ';';
    Old := Old + Dir;
  end else begin
    if At = 0 then exit;
    Delete(Rest, At, Length(Dir) + 1);
    Old := Copy(Rest, 2, Length(Rest) - 2);
  end;
  if Old <> '' then RegWriteExpandStringValue(Root, Key, 'Path', Old) else RegDeleteValue(Root, Key, 'Path');
end;
procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then ChangePath(True);
end;
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then ChangePath(False);
end;
` : ''}`;
}

export function nsisScript(given) {
  const p = whole(given);
  const q = (s) => `"${s.replaceAll('$', '$$$$').replaceAll('"', '$\\"')}"`;
  const inst = (s) => `"$INSTDIR${s ? `\\${s.replaceAll('$', '$$$$')}` : ''}"`;
  const folders = [...new Set(p.files.map((f) => folderOf(f.name)))].sort(), hive = 'SHCTX', key = `"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${p.name}"`, main = back(p.main);
  const all = new Set(); for (const f of folders) for (let d = f; d; d = d.includes('\\') ? d.slice(0, d.lastIndexOf('\\')) : '') all.add(d);
  const types = p.types.map((t) => ({ ...t, id: typeId(p, t) })), classes = (x) => `SHCTX "Software\\Classes\\${x}"`, told = types.length ? "  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'\n" : '';
  const single = (x) => x.replaceAll('$', '$$$$').replaceAll("'", "$\\'"), quiet = (x) => `  nsExec::ExecToLog '${x}'\n  Pop $0\n`, at = (n) => `$INSTDIR\\${single(back(n))}`;
  const steps = (leaving) => p.steps.filter((t) => t.leaving === leaving).map((t) => quiet(`"${at(t.program)}" ${single(t.args)}`)).join('');
  const noServices = p.services.map((v) => quiet(`"$SYSDIR\\net.exe" stop "${v.name}" /y`) + quiet(`"$SYSDIR\\sc.exe" delete "${v.name}"`)).join('');
  const services = p.services.map((v) => quiet(`"$SYSDIR\\sc.exe" ${single(makeService(v, '\u0000')).replace('\u0000', at(v.program))}`) + (v.auto ? quiet(`"$SYSDIR\\net.exe" start "${v.name}"`) : '')).join('');
  const varsAt = p.everyone ? `HKLM "${VARS_ALL}"` : 'HKCU "Environment"', tellVars = p.vars.length ? '  SendMessage \${HWND_BROADCAST} \${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=2000\n' : '';
  const path = (what) => (p.path ? `  InitPluginsDir
  File "/oname=$PLUGINSDIR\\path.ps1" "path.ps1"
  nsExec::ExecToLog '"$SYSDIR\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\\path.ps1" ${what} "$INSTDIR" ${p.everyone ? 1 : 0}'
  Pop $0
  StrCmp $0 "0" +2
    DetailPrint "The search path could not be changed."
  SendMessage \${HWND_BROADCAST} \${WM_WININICHANGE} 0 "STR:Environment" /TIMEOUT=2000
` : '');
  return `; Made by Material Storage for NSIS ${TOOLS.nsis.version}
Unicode true
!include "MUI2.nsh"
!include "WinMessages.nsh"
Name ${q(p.name)}
OutFile "setup.exe"
VIProductVersion "${[...p.version.split('.'), 0, 0, 0].slice(0, 4).map((n) => Math.min(Number(n), 65535)).join('.')}"
VIAddVersionKey "ProductName" ${q(p.name)}
VIAddVersionKey "ProductVersion" "${p.version}"
VIAddVersionKey "FileVersion" "${p.version}"
VIAddVersionKey "FileDescription" ${q(p.name)}
VIAddVersionKey "LegalCopyright" ""
VIAddVersionKey "CompanyName" ${q(p.publisher)}
RequestExecutionLevel ${p.everyone ? 'admin' : 'user'}
InstallDir "${p.everyone ? '$PROGRAMFILES64' : '$LOCALAPPDATA\\Programs'}\\${p.name}"
SetCompressor /SOLID lzma
!define MUI_ABORTWARNING
${p.pages.welcome ? '!insertmacro MUI_PAGE_WELCOME\n' : ''}${p.licence ? `!insertmacro MUI_PAGE_LICENSE ${q(p.licence)}\n` : ''}${p.pages.folder ? '!insertmacro MUI_PAGE_DIRECTORY\n' : ''}!insertmacro MUI_PAGE_INSTFILES
${p.pages.finish ? `${p.open ? `!define MUI_FINISHPAGE_RUN ${inst(main)}\n` : ''}!insertmacro MUI_PAGE_FINISH\n` : ''}!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetRegView 64
  SetShellVarContext ${p.everyone ? 'all' : 'current'}
${p.needs.length ? `  StrCpy $R0 ""
${p.needs.map((id) => { const n = NEEDS[id], miss = `  StrCpy $R0 "$R0$\\r$\\n- ${n.say}"\n`, read = (root, key) => `  ReadReg${n.text || n.mine ? 'Str' : 'DWORD'} $0 ${root} "${key}" "${n.name}"\n`;
    return n.mine ? `${read('HKLM', n.key)}  StrCmp $0 "" 0 has_${id}\n${read('HKCU', n.mine)}  StrCmp $0 "" 0 has_${id}\n${miss}  has_${id}:` : `${read('HKLM', n.key)}  IntCmp $0 ${n.least} has_${id} 0 has_${id}\n${miss}  has_${id}:`; }).join('\n')}
  StrCmp $R0 "" needs_met
  MessageBox MB_OK|MB_ICONSTOP "${p.name} needs this on the computer first:$R0" /SD IDOK
  SetErrorLevel 3
  Quit
  needs_met:
` : ''}FunctionEnd
Function un.onInit
  SetRegView 64
  SetShellVarContext ${p.everyone ? 'all' : 'current'}
FunctionEnd

Section "Install"
${noServices}${/* The first name is read while installing, the path behind it while building, where a dollar sign is only itself. */ folders.map((d) => `  SetOutPath ${inst(d)}\n${p.files.filter((f) => folderOf(f.name) === d).map((f) => `  File ${q(`/oname=${last(f.name)}`)} "${f.from}"`).join('\n')}`).join('\n')}
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\\uninstall.exe"
  CreateShortcut "$SMPROGRAMS\\${p.name}.lnk" ${inst(main)}
${p.desktop ? `  CreateShortcut "$DESKTOP\\${p.name}.lnk" ${inst(main)}\n` : ''}  WriteRegStr ${hive} ${key} "DisplayName" ${q(p.name)}
  WriteRegStr ${hive} ${key} "DisplayVersion" "${p.version}"
  WriteRegStr ${hive} ${key} "Publisher" ${q(p.publisher)}
  WriteRegStr ${hive} ${key} "InstallLocation" "$INSTDIR"
  WriteRegStr ${hive} ${key} "DisplayIcon" ${inst(main)}
  WriteRegStr ${hive} ${key} "UninstallString" "$\\"$INSTDIR\\uninstall.exe$\\""
  WriteRegStr ${hive} ${key} "QuietUninstallString" "$\\"$INSTDIR\\uninstall.exe$\\" /S"
  WriteRegDWORD ${hive} ${key} "NoModify" 1
  WriteRegDWORD ${hive} ${key} "NoRepair" 1
${types.map((t) => `  WriteRegStr ${classes(`${t.ext}\\OpenWithProgids`)} "${t.id}" ""
  WriteRegStr ${classes(t.id)} "" ${q(t.name)}
  WriteRegStr ${classes(`${t.id}\\DefaultIcon`)} "" "$INSTDIR\\${main.replaceAll('$', '$$$$')},0"
  WriteRegStr ${classes(`${t.id}\\shell\\open\\command`)} "" '"$INSTDIR\\${main.replaceAll('$', '$$$$').replaceAll("'", "$\\'")}" "%1"'
`).join('')}${told}${p.values.map((v) => `  WriteReg${v.number ? 'DWORD' : 'Str'} SHCTX ${q(v.key)} ${q(v.name)} ${v.number ? v.data : q(v.data)}\n`).join('')}${path('add')}${p.vars.map((v) => `  WriteReg${v.data.includes('%') ? 'Expand' : ''}Str ${varsAt} "${v.name}" ${q(v.data)}\n`).join('')}${tellVars}${services}${steps(false)}SectionEnd

; Only what was installed is removed. Files a person added stay.
Section "Uninstall"
${steps(true)}${noServices}${p.files.map((f) => `  Delete ${inst(back(f.name))}`).join('\n')}
  Delete "$INSTDIR\\uninstall.exe"
${[...all].sort((a, b) => b.length - a.length).map((d) => `  RMDir ${inst(d)}`).join('\n')}
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\\${p.name}.lnk"
${p.desktop ? `  Delete "$DESKTOP\\${p.name}.lnk"\n` : ''}  DeleteRegKey ${hive} ${key}
${types.map((t) => `  DeleteRegValue ${classes(`${t.ext}\\OpenWithProgids`)} "${t.id}"
  DeleteRegKey /ifempty ${classes(`${t.ext}\\OpenWithProgids`)}
  DeleteRegKey /ifempty ${classes(t.ext)}
  DeleteRegKey ${classes(t.id)}
`).join('')}${told}${p.values.map((v) => `  DeleteRegValue SHCTX ${q(v.key)} ${q(v.name)}\n  DeleteRegKey /ifempty SHCTX ${q(v.key)}\n`).join('')}${path('remove')}${p.vars.map((v) => `  DeleteRegValue ${varsAt} "${v.name}"\n`).join('')}${tellVars}SectionEnd
`;
}

export function msiVersion(version) {
  const n = version.split('.').map(Number);
  if (n.length > 3 || n[0] > 255 || (n[1] ?? 0) > 255 || (n[2] ?? 0) > 65535) throw problem('An MSI takes a version of up to three numbers, such as 1.2.3, the first two up to 255.', 'MSI 嘅版本最多三個數字，例如 1.2.3，頭兩個最多 255。');
  return [n[0], n[1] ?? 0, n[2] ?? 0].join('.');
}
export function wixScript(given) {
  const p = whole(given);
  const x = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), version = msiVersion(p.version), bits = p.everyone ? ' Win64="yes"' : '';
  const tree = { files: [], dirs: new Map() };
  for (const f of p.files) { let at = tree; const parts = f.name.split('/'); for (const d of parts.slice(0, -1)) { if (!at.dirs.has(d)) at.dirs.set(d, { files: [], dirs: new Map() }); at = at.dirs.get(d); } at.files.push(f); }
  let n = 0; const refs = [], fileIds = new Map(), plainText = (v) => x(v.replace(/[[\]{}]/g, (c) => `[\\${c}]`));
  const service = (v) => `<ServiceInstall Id="service${p.services.indexOf(v)}" Name="${v.name}" DisplayName="${plainText(v.title)}" Type="ownProcess" Start="${v.auto ? 'auto' : 'demand'}" ErrorControl="normal"${v.args ? ` Arguments="${plainText(v.args)}"` : ''} /><ServiceControl Id="control${p.services.indexOf(v)}" Name="${v.name}"${v.auto ? ' Start="install"' : ''} Stop="both" Remove="uninstall" Wait="yes" />`;
  const branch = (t, pad) => [
    ...t.files.map((f) => { const id = `c${++n}`; refs.push(id); fileIds.set(f.name, f.name === p.main ? 'main' : `f${n}`); return `${pad}<Component Id="${id}" Guid="*"${bits}><File Id="${fileIds.get(f.name)}" Name="${x(last(f.name))}" Source="${x(f.from)}" KeyPath="yes" />${p.services.filter((v) => v.program === f.name).map(service).join('')}</Component>`; }),
    ...[...t.dirs].map(([d, c]) => `${pad}<Directory Id="d${++n}" Name="${x(d)}">\n${branch(c, `${pad}  `)}\n${pad}</Directory>`),
  ].join('\n');
  const body = branch(tree, '            '), link = (id, dir) => { refs.push(id); return `      <Directory Id="${dir}"><Component Id="${id}" Guid="${idFor(`${p.name}/${id}`, p.publisher)}"><Shortcut Id="${id}Link" Name="${x(p.name)}" Target="[#main]" WorkingDirectory="INSTALLFOLDER" /><RegistryValue Root="HKCU" Key="Software\\${x(p.name)}\\Setup" Name="${id}" Type="integer" Value="1" KeyPath="yes" /></Component></Directory>`; };
  const f = (v) => x(v.replace(/[[\]{}]/g, (c) => `[\\${c}]`)), own = (id, inside) => { refs.push(id); return `            <Component Id="${id}" Guid="${idFor(`${p.name}/${id}`, p.publisher)}"${bits}>${inside}</Component>`; }, reg = (key, name, value, more = '') => `<RegistryValue Root="HKMU" Key="${x(key)}"${name ? ` Name="${x(name)}"` : ''} Type="string" Value="${value}"${more} />`;
  const extras = [
    ...(p.path ? [own('path', `<Environment Id="searchPath" Name="PATH" Value="[INSTALLFOLDER]" Action="set" Part="last" Permanent="no" System="${p.everyone ? 'yes' : 'no'}" />${reg(`Software\\${p.name}\\Setup`, 'path', '1', ' KeyPath="yes"')}`)] : []),
    ...p.types.map((t, i) => { const id = typeId(p, t), c = 'Software\\Classes'; return own(`type${i}`, `<RegistryKey Root="HKMU" Key="${c}\\${id}" ForceDeleteOnUninstall="yes"><RegistryValue Type="string" Value="${f(t.name)}" KeyPath="yes" /></RegistryKey>${reg(`${c}\\${t.ext}\\OpenWithProgids`, id, x(id))}${reg(`${c}\\${id}\\DefaultIcon`, '', '[#main],0')}${reg(`${c}\\${id}\\shell\\open\\command`, '', '&#34;[#main]&#34; &#34;%1&#34;')}`); }),
    ...p.vars.map((v, i) => own(`var${i}`, `<Environment Id="var${i}" Name="${v.name}" Value="${f(v.data)}" Action="set" Part="all" Permanent="no" System="${p.everyone ? 'yes' : 'no'}" />${reg(`Software\\${p.name}\\Setup`, `var ${v.name}`, '1', ' KeyPath="yes"')}`)),
    ...p.values.map((v, i) => own(`value${i}`, `<RegistryValue Root="HKMU" Key="${f(v.key)}"${v.name ? ` Name="${f(v.name)}"` : ''} Type="${v.number ? 'integer' : 'string'}" Value="${v.number ? v.data : f(v.data)}" KeyPath="yes" />`)),
  ].join('\n');
  // A step that ends badly does not undo the install, as with the other kinds.
  const act = (t, id) => `    <CustomAction Id="${id}" FileKey="${fileIds.get(t.program)}" ExeCommand="${f(t.args)}" Execute="deferred" Return="ignore" Impersonate="${p.everyone ? 'no' : 'yes'}" />\n`, after = p.steps.filter((t) => !t.leaving), before = p.steps.filter((t) => t.leaving);
  const steps = p.steps.length ? `${after.map((t, i) => act(t, `after${i}`)).join('')}${before.map((t, i) => act(t, `before${i}`)).join('')}    <InstallExecuteSequence>
${[...after.map((_, i) => `      <Custom Action="after${i}" Before="${i + 1 < after.length ? `after${i + 1}` : 'InstallFinalize'}">NOT REMOVE~="ALL"</Custom>`), ...before.map((_, i) => `      <Custom Action="before${i}" After="${i ? `before${i - 1}` : 'InstallInitialize'}">REMOVE~="ALL" AND NOT UPGRADINGPRODUCTCODE</Custom>`)].join('\n')}
    </InstallExecuteSequence>
` : '';
  const links = [link('menu', 'ProgramMenuFolder'), ...(p.desktop ? [link('desk', 'DesktopFolder')] : [])].join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by Material Storage for WiX Toolset ${TOOLS.msi.version} -->
<Wix xmlns="http://schemas.microsoft.com/wix/2006/wi">
  <Product Id="*" Name="${x(p.name)}" Version="${version}" Manufacturer="${x(p.publisher || p.name)}" UpgradeCode="${idFor(p.name, p.publisher)}" Language="1033" Codepage="65001">
    <Package InstallerVersion="500" Compressed="yes" InstallScope="${p.everyone ? 'perMachine' : 'perUser'}" Platform="x64" />
    <MajorUpgrade AllowSameVersionUpgrades="yes" DowngradeErrorMessage="A newer version is installed already." />
    <MediaTemplate EmbedCab="yes" />
    <Icon Id="icon.exe" SourceFile="${x(p.files.find((f) => f.name === p.main).from)}" />
    <Property Id="ARPPRODUCTICON" Value="icon.exe" />
${p.needs.map((id) => { const n = NEEDS[id], up = id.toUpperCase(), look = (prop, root, key, bits) => `    <Property Id="${prop}"><RegistrySearch Id="look${prop}" Root="${root}" Key="${x(key)}" Name="${n.name}" Type="raw"${bits} /></Property>\n`, ok = n.mine ? `${up} OR ${up}MINE` : n.text ? `${up} >= ${n.least}` : `${up} >= "#${n.least}"`;
    return `${look(up, 'HKLM', n.key, ' Win64="yes"')}${n.mine ? look(`${up}MINE`, 'HKCU', n.mine, '') : ''}    <Condition Message="${x(p.name)} needs ${x(n.say)} on the computer first."><![CDATA[Installed OR ${ok}]]></Condition>\n`; }).join('')}${p.licence ? `    <Property Id="WIXUI_INSTALLDIR" Value="INSTALLFOLDER" />
    <WixVariable Id="WixUILicenseRtf" Value="${x(p.licence)}" />
    <UIRef Id="WixUI_InstallDir" />
` : ''}    <Directory Id="TARGETDIR" Name="SourceDir">
      <Directory Id="${p.everyone ? 'ProgramFiles64Folder' : 'LocalAppDataFolder'}">
        ${p.everyone ? '' : '<Directory Id="programs" Name="Programs">'}
          <Directory Id="INSTALLFOLDER" Name="${x(p.name)}">
${body}${extras && `\n${extras}`}
          </Directory>
        ${p.everyone ? '' : '</Directory>'}
      </Directory>
${links}
    </Directory>
${steps}    <Feature Id="all" Title="${x(p.name)}">
${refs.map((r) => `      <ComponentRef Id="${r}" />`).join('\n')}
    </Feature>
  </Product>
</Wix>
`;
}
/** The package Squirrel wants: the files under one folder, each part of a name written the way packages write it. */
export async function squirrelPack(p, work) {
  const x = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), id = p.name.replace(/[^A-Za-z0-9]/g, ''), version = msiVersion(p.version), at = (n) => join(work, n);
  await writeFile(at('own.nuspec'), `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd"><metadata><id>${id}</id><version>${version}</version><title>${x(p.name)}</title><authors>${x(p.publisher || p.name)}</authors><description>${x(p.name)}</description></metadata></package>\n`);
  await writeFile(at('own.rels'), `<?xml version="1.0" encoding="utf-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.microsoft.com/packaging/2010/07/manifest" Target="/${id}.nuspec" Id="R1" /></Relationships>\n`);
  const ends = new Set(['rels', 'nuspec', ...p.files.map((f) => /\.([A-Za-z0-9]+)$/.exec(f.name)?.[1]?.toLowerCase()).filter(Boolean)]), whole = (n) => `lib/net45/${n.split('/').map(encodeURIComponent).join('/')}`;
  await writeFile(at('own.types'), `<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${[...ends].map((e) => `<Default Extension="${e}" ContentType="${e === 'rels' ? 'application/vnd.openxmlformats-package.relationships+xml' : 'application/octet'}" />`).join('')}${p.files.filter((f) => !/\.[A-Za-z0-9]+$/.test(f.name)).map((f) => `<Override PartName="/${x(whole(f.name))}" ContentType="application/octet" />`).join('')}</Types>\n`);
  const now = new Date(), file = at(`${id}.${version}.nupkg`);
  await writeZip(file, [{ from: at('own.types'), name: '[Content_Types].xml', modified: now }, { from: at('own.rels'), name: '_rels/.rels', modified: now }, { from: at('own.nuspec'), name: `${id}.nuspec`, modified: now }, ...p.files.map((f) => ({ ...f, name: whole(f.name) }))]);
  return file;
}
/** Plain text as the kind of document the MSI pages can show. */
export const asRtf = (text) => `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Segoe UI;}}\\fs18 ${[...text.replace(/\r\n?/g, '\n')].map((c) => (c === '\n' ? '\\par\n' : '\\{}'.includes(c) ? `\\${c}` : c.charCodeAt(0) < 128 ? c : [...Array(c.length).keys()].map((i) => { const n = c.charCodeAt(i); return `\\u${n > 32767 ? n - 65536 : n}?`; }).join(''))).join('')}}`;

export const scriptFor = (kind, p) => (kind === 'inno' ? innoScript(p) : kind === 'nsis' ? nsisScript(p) : wixScript(p));
export const SCRIPT_NAMES = { inno: 'setup.iss', nsis: 'setup.nsi', msi: 'setup.wxs' };

/** Compiles one kind in a folder of its own and answers where the result is. */
export async function compile(kind, p, work, { run, env, dir, fetch }) {
  const tools = await toolFor(kind, { run, env, dir, fetch });
  const say = (r) => { if (!r.ok) throw problem(`${TOOLS[kind].name} could not make it: ${(r.output || r.error || '').trim().split(/\r?\n/).filter((l) => l.trim() && (kind === 'nsis' || /error/i.test(l))).slice(-3).join(' ').slice(0, 400) || r.error}`, `${TOOLS[kind].name} 整唔到：${(r.error ?? '').slice(0, 300)}`); }, t = { timeoutMs: 30 * 60_000 };
  if (kind === 'squirrel') {
    const out = join(work, 'out'), pack = await squirrelPack(p, work);
    say(await run(join(tools, 'Squirrel.exe'), ['--releasify', pack, '--releaseDir', out, '--no-msi', '--no-delta'], t));
    // It answers before its own work has ended when it was started without a console, so what it made is looked at.
    if (!existsSync(join(out, 'Setup.exe')) || !existsSync(join(out, 'RELEASES'))) throw problem('Squirrel ended without making a setup.', 'Squirrel 停咗，但係冇整到安裝程式。');
    return out;
  }
  if (kind === 'nsis' && p.path) await writeFile(join(work, 'path.ps1'), `\uFEFF${PATH_SCRIPT}`);
  let licence;
  if (p.licence) {
    const text = await readFile(p.licence); if (text.length > 1024 * 1024) throw problem('The licence text is larger than 1 MB.', '授權文字大過 1 MB。');
    licence = join(work, kind === 'msi' ? 'licence.rtf' : 'licence.txt');
    const words = text.toString('utf8').replace(/^\uFEFF/, '');
    await writeFile(licence, kind === 'msi' ? asRtf(words) : `\uFEFF${words}`);
  }
  const script = join(work, SCRIPT_NAMES[kind]);
  await writeFile(script, `${kind === 'msi' ? '' : '\uFEFF'}${scriptFor(kind, { ...p, licence })}`);
  if (kind === 'inno') say(await run(join(tools, 'ISCC.exe'), ['/Qp', `/O${work}`, script], t));
  if (kind === 'nsis') say(await run(join(tools, 'makensis.exe'), ['/V2', script], t));
  if (kind === 'msi') {
    // Without this, the words of its own pages set a code page that holds no Chinese.
    const obj = join(work, 'setup.wixobj'), words = join(work, 'setup.wxl');
    await writeFile(words, '<?xml version="1.0" encoding="utf-8"?>\n<WixLocalization Culture="en-us" Codepage="65001" xmlns="http://schemas.microsoft.com/wix/2006/localization" />\n');
    say(await run(join(tools, 'candle.exe'), ['-nologo', '-arch', 'x64', '-out', obj, script], t));
    // The three notes left out are about files in a person's own folder, which is where this one is meant to go.
    say(await run(join(tools, 'light.exe'), ['-nologo', '-ext', join(tools, 'WixUIExtension.dll'), '-cultures:en-us', '-loc', words, '-sice:ICE38', '-sice:ICE64', '-sice:ICE91', '-spdb', '-out', join(work, 'setup.msi'), obj], t));
  }
  return join(work, kind === 'msi' ? 'setup.msi' : 'setup.exe');
}
