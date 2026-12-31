// The installer builder. On Windows the setup exe is compiled and run quietly into a temporary
// folder with /plain, so no window, shortcut or registry entry is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMachines } from '../src/machines/index.mjs';
import { asRtf, idFor, innoScript, msiVersion, nsisScript, toolFor, TOOLS, wixScript } from '../src/machines/installer-kinds.mjs';
import { setupSource } from '../src/machines/installer.mjs';
import { compiler } from '../src/machines/pack.mjs';
import { run } from '../src/machines/run.mjs';

async function demo(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mr-setup-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'tool');
  await mkdir(join(root, 'data'), { recursive: true });
  await writeFile(join(root, 'tool.exe'), 'pretend program');
  await writeFile(join(root, 'data', 'words.txt'), 'words');
  await writeFile(join(root, '.env'), 'PASSWORD=1');
  return { dir, root };
}
const about = { name: 'Demo Tool', version: '1.2.0', publisher: 'Demo "team"', main: 'tool.exe' };

test('bad names, versions and programs are refused before anything is written', async (t) => {
  const { dir, root } = await demo(t);
  const machines = createMachines({ platform: 'win32', appData: dir, documents: dir, run: async () => ({ ok: false, output: '' }) });
  const seen = (await machines({ op: 'setup-preview', folder: root })).value;
  assert.deepEqual([seen.programs, seen.count, seen.leftCount], [['tool.exe'], 2, 1]);
  for (const change of [{ name: '..' }, { name: 'a\\b' }, { name: 'CON' }, { version: 'one' }, { publisher: 'a\nb' }, { main: '.env' }, { main: 'data/words.txt' }, {}]) {
    assert.equal((await machines({ op: 'setup-build', folder: root, ...about, ...change })).ok, false, JSON.stringify(change));
  }
  assert.deepEqual(await readdir(dir), ['tool']);
  assert.match(setupSource(about), /Publisher = "Demo \\"team\\"";/);
});

test('the setup exe installs, updates and removes only its own files', { skip: process.platform !== 'win32' || !existsSync(compiler(process.env)) }, async (t) => {
  const { dir, root } = await demo(t);
  const machines = createMachines({ appData: dir, documents: dir });
  const made = await machines({ op: 'setup-build', folder: root, ...about });
  assert.equal(made.ok, true, made.error);
  assert.equal(made.value.target, `${root}-setup-1.2.0.exe`);
  const into = join(dir, 'installed');
  const quiet = [`/dir=${into}`, '/quiet', '/plain'];
  for (let i = 0; i < 2; i++) assert.equal((await run(made.value.target, quiet)).ok, true);
  assert.equal(await readFile(join(into, 'data', 'words.txt'), 'utf8'), 'words');
  assert.equal(existsSync(join(into, '.env')), false);
  await writeFile(join(into, 'mine.txt'), 'keep');
  assert.equal((await run(made.value.target, [...quiet, '/uninstall'])).ok, true);
  assert.equal(existsSync(join(into, 'tool.exe')), false);
  assert.equal(existsSync(join(into, 'data')), false);
  assert.equal(await readFile(join(into, 'mine.txt'), 'utf8'), 'keep');
  assert.equal((await run(made.value.target, [`/dir=${dir}`, '/quiet', '/plain'])).ok, false);
});

test('the branded program carries the mark that makes Setup run its install steps', { skip: process.platform !== 'win32' && 'needs a Windows program to brand' }, async () => {
  const { brand } = await import('../scripts/brand-exe.mjs');
  const { readFileSync } = await import('node:fs');
  const made = brand(readFileSync(process.execPath), readFileSync(new URL('../build/icon.ico', import.meta.url)), { name: 'The App', company: 'Us', version: '1.2.3', description: 'About it' });
  const { NtExecutable, NtExecutableResource, Resource } = await import('resedit');
  const values = Resource.VersionInfo.fromEntries(NtExecutableResource.from(NtExecutable.from(made, { ignoreCert: true })).entries)[0].getStringValues({ lang: 1033, codepage: 1200 });
  assert.equal(values.SquirrelAwareVersion, '1');
  assert.equal(values.ProductName, 'The App');
});

const odd = { name: 'Demo Tool', version: '1.2.0', publisher: 'A & "B" {c} $d', main: 'tool.exe', desktop: true, open: true, everyone: false, path: false, types: [], values: [], files: [{ from: 'C:\\in\\tool.exe', name: 'tool.exe' }, { from: 'C:\\in\\da{ta\\$a & b.txt', name: 'da{ta/deep/$a & b.txt' }] };
test('the scripts for the other kinds keep odd names as they are', () => {
  const inno = innoScript(odd), nsis = nsisScript(odd), wix = wixScript(odd);
  assert.match(inno, /AppPublisher=A & "B" \{\{c\} \$d/);
  assert.match(inno, /Source: "C:\\in\\da\{ta\\\$a & b\.txt"; DestDir: "\{app\}\\da\{\{ta\\deep"; DestName: "\$a & b\.txt"/);
  assert.match(inno, /PrivilegesRequired=lowest/);
  assert.match(nsis, /File "\/oname=\$\$a & b\.txt" "C:\\in\\da\{ta\\\$a & b\.txt"/);
  assert.match(nsis, /"Publisher" "A & \$\\"B\$\\" \{c\} \$\$d"/);
  // Never a removal of a folder with what is in it.
  assert.doesNotMatch(nsis, /RMDir \/r/i);
  assert.match(nsis, /RMDir "\$INSTDIR\\da\{ta\\deep"\n {2}RMDir "\$INSTDIR\\da\{ta"\n {2}RMDir "\$INSTDIR"/);
  assert.match(wix, /Manufacturer="A &#38; &#34;B&#34; \{c\} \$d"/);
  assert.match(wix, /<File Id="main" Name="tool\.exe"/);
  assert.equal([...wix.matchAll(/<Component Id="(\w+)"/g)].length, [...wix.matchAll(/<ComponentRef Id="(\w+)"/g)].length);
  for (const s of [innoScript, nsisScript, wixScript].map((f) => f({ ...odd, everyone: true }))) assert.match(s, /admin|perMachine/);
});
test('a product keeps its id, an MSI takes only versions it can hold, and a licence becomes a document', () => {
  assert.equal(idFor('a', 'b'), idFor('a', 'b')); assert.notEqual(idFor('a', 'b'), idFor('a', 'c')); assert.match(idFor('a', 'b'), /^[0-9A-F]{8}-[0-9A-F]{4}-5[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  assert.equal(msiVersion('2'), '2.0.0'); for (const v of ['1.2.3.4', '300.1', '1.1.70000']) assert.throws(() => msiVersion(v));
  assert.equal(asRtf('a{b}\\\n權'), '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Segoe UI;}}\\fs18 a\\{b\\}\\\\\\par\n\\u27402?}');
});
test('a compiler with another sum is never unpacked', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'mr-tool-')); t.after(() => rm(dir, { recursive: true, force: true }));
  let ran = 0, asked = '';
  const fetch = async (url) => { asked = url; return new Response('something else'); };
  await assert.rejects(toolFor('nsis', { run: async () => { ran++; return { ok: true, output: '' }; }, env: {}, dir, fetch }), /does not match/);
  assert.equal(ran, 0); assert.equal(asked, `https://api.nuget.org/v3-flatcontainer/nsis-tool/${TOOLS.nsis.version}/nsis-tool.${TOOLS.nsis.version}.nupkg`); assert.deepEqual(await readdir(dir), []);
});
test('the portable zip and the scripts are made without a compiler', async (t) => {
  const { dir, root } = await demo(t), machines = createMachines({ platform: 'win32', appData: dir, documents: dir, run: async () => ({ ok: false, output: '' }) });
  const zip = await machines({ op: 'setup-build', folder: root, ...about, kind: 'zip' });
  assert.equal(zip.value?.target, `${root}-portable-1.2.0.zip`, zip.error); assert.equal((await readFile(zip.value.target)).subarray(0, 2).toString(), 'PK');
  const s = await machines({ op: 'setup-script', folder: root, ...about, kind: 'msi' }); assert.equal(s.value?.name, 'setup.wxs', s.error); assert.ok(!s.value.text.includes('.env'));
  for (const more of [{ kind: 'other' }, { kind: 'exe' }, { kind: 'inno', licence: 'C:\\x.exe' }]) assert.equal((await machines({ op: 'setup-script', folder: root, ...about, ...more })).ok, false);
});
test('the search path, kinds of file and registry values are written, and taken back when it is removed', () => {
  const more = { ...odd, path: true, types: [{ ext: '.dish', name: 'A "dish" {1}' }], values: [{ key: 'Software\\Demo {x}', name: 'Level', data: '5', number: true }, { key: 'Software\\Demo {x}', name: 'Word', data: 'a $b "c" [d]', number: false }] };
  const inno = innoScript(more), nsis = nsisScript(more), wix = wixScript(more), has = (s, ...parts) => { for (const x of parts) assert.ok(s.includes(x), x); };
  has(inno, 'ChangesEnvironment=yes', 'ValueData: "A ""dish"" {{1}"; Flags: uninsdeletekey', 'ValueType: dword; ValueName: "Level"; ValueData: "5"; Flags: uninsdeletevalue uninsdeletekeyifempty', 'ValueData: """{app}\\tool.exe"" ""%1"""', 'ChangePath(False)', 'Software\\Classes\\.dish\\OpenWithProgids');
  has(nsis, 'WriteRegDWORD SHCTX "Software\\Demo {x}" "Level" 5', 'WriteRegStr SHCTX "Software\\Demo {x}" "Word" "a $$b $\\"c$\\" [d]"', 'path.ps1" add "$INSTDIR" 0', 'path.ps1" remove "$INSTDIR" 0', 'SendMessage ${HWND_BROADCAST}', `"" '"$INSTDIR\\tool.exe" "%1"'`);
  has(wix, '<Environment Id="searchPath" Name="PATH" Value="[INSTALLFOLDER]" Action="set" Part="last" Permanent="no" System="no"', 'Value="a $b &#34;c&#34; [\\[]d[\\]]"', 'ForceDeleteOnUninstall="yes"');
  assert.equal([...wix.matchAll(/<Component Id="(\w+)"/g)].length, [...wix.matchAll(/<ComponentRef Id="(\w+)"/g)].length);
  for (const s of [innoScript, nsisScript, wixScript].map((f) => f(odd))) assert.doesNotMatch(s, /OpenWithProgids|path\.ps1|ChangePath|<Environment/);
});
test('what cannot be registered safely is refused in words', async () => {
  const { extras } = await import('../src/machines/installer.mjs');
  assert.deepEqual(extras({ types: [{ ext: 'HF', name: ' x ' }] }).types, [{ ext: '.hf', name: 'x' }]);
  for (const [o, why] of [[{ types: [{ ext: '.exe', name: 'x' }] }, /Windows itself/], [{ types: [{ ext: '.a', name: '' }] }, /few words/], [{ types: [{ ext: 'a', name: 'x' }, { ext: '.A', name: 'y' }] }, /twice/], [{ values: [{ key: 'SYSTEM\\x', name: 'a', data: '' }] }, /starts with Software/], [{ values: [{ key: 'Software', name: 'a', data: '' }] }, /starts with Software/], [{ values: [{ key: 'Software\\x', name: 'a', data: 'b\nc' }] }, /one line/], [{ values: [{ key: 'Software\\x', name: 'a', data: '-1', number: true }] }, /number/]]) assert.throws(() => extras(o), why);
});
test('a Squirrel package holds the files under names it can read, and opens again as a folder and a project', async (t) => {
  const { squirrelPack } = await import('../src/machines/installer-kinds.mjs'), { openInstaller } = await import('../src/machines/installer-open.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'mr-sq-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const names = ['tool.exe', '點心 $x/a {b} & 100%.txt', 'LICENSE'], files = [];
  for (const n of names) { const from = join(dir, `in${files.length}`); await writeFile(from, n); files.push({ from, name: n, modified: new Date() }); }
  const pack = await squirrelPack({ ...odd, name: 'Demo Tool', publisher: 'A & "B"', files }, dir), silent = async () => ({ ok: false, output: '' });
  assert.equal(pack, join(dir, 'DemoTool.1.2.0.nupkg'));
  const r = await openInstaller(silent, {}, { file: pack });
  assert.deepEqual([r.name, r.version, r.publisher], ['Demo Tool', '1.2.0', 'A & "B"']);
  for (const n of names) assert.equal(await readFile(join(r.folder, ...n.split('/')), 'utf8'), n);
  await assert.rejects(openInstaller(silent, {}, { file: join(dir, 'x.exe') }), /install 7-Zip/);
  await assert.rejects(openInstaller(silent, {}, { file: join(dir, 'x.txt') }), /Choose an MSI/);
});
test('an MSI is read from the text WiX makes of it, without a name that leads out of the folder', async () => {
  const { readWix } = await import('../src/machines/installer-open.mjs');
  const xml = '<?xml version="1.0"?><!-- <File/> --><Wix><Product Name="Tea &amp; Co" Version="2.1.0" Manufacturer="Us"><CustomAction Id="x" /><Directory Id="TARGETDIR" Name="SourceDir"><Directory Id="ProgramFiles64Folder"><Directory Id="A" Name="Tea"><Component Id="c1"><File Id="f1" Name="tea.exe" Source="C:\\w\\File\\f1" /><Environment Id="e" Name="PATH" Value="[A]" /></Component><Directory Id="B" Name="data"><Component Id="c2"><File Id="f2" Name="a &gt; b" Source="C:\\w\\File\\f2" /><File Id="f3" Name="ok.txt" Source="C:\\w\\File\\f3" /><File Id="f4" Name="../../out.txt" Source="C:\\w\\File\\f4" /></Component></Directory></Directory></Directory><Directory Id="ProgramMenuFolder" Name="M"><Component Id="c3"><Shortcut Id="s" Name="Tea" Target="[#f1]" /><RegistryValue Key="Software\\Classes\\.tea\\OpenWithProgids" Name="Tea.tea" Value="x" /><RegistryKey Key="Software\\Classes\\Tea.tea"><RegistryValue Value="Tea leaves" /></RegistryKey></Component></Directory></Directory></Product></Wix>';
  const r = readWix(xml);
  assert.deepEqual([r.name, r.version, r.publisher, r.main, r.path], ['Tea & Co', '2.1.0', 'Us', 'tea.exe', true]);
  assert.deepEqual(r.files.map((f) => f.name), ['tea.exe', 'data/ok.txt']); assert.deepEqual(r.types, [{ ext: '.tea', name: 'Tea leaves' }]); assert.deepEqual(r.missed, ['action']);
  const served = readWix('<Wix><Product Name="S"><Property Id="ALLUSERS" Value="1" /><Directory Id="TARGETDIR"><Component Id="c"><File Id="f" Name="s.exe" Source="C:\\f" /><ServiceInstall Name="s-1" DisplayName="S &amp; [\\[]1[\\]]" Type="ownProcess" Start="demand" Arguments="--x [\\[]y[\\]]" /><Environment Id="e" Name="S_HOME" Value="a [\\{]b[\\}] [\\[]c[\\]]" Action="set" System="yes" /><Environment Id="g" Name="S_AT" Value="[TARGETDIR]" Action="set" /></Component></Directory></Product></Wix>');
  assert.deepEqual([served.everyone, served.vars, served.services, served.missed], [true, [{ name: 'S_HOME', data: 'a {b} [c]' }], [{ name: 's-1', title: 'S & [1]', args: '--x [y]', auto: false, program: 's.exe' }], ['environment']]);
});
test('signing names a certificate of this computer, and believes only what Windows says afterwards', async () => {
  const { sign, certificates } = await import('../src/machines/installer-sign.mjs'), id = 'AB'.repeat(20), said = [];
  const run = (answer) => async (_f, args) => { said.push(Buffer.from(args.at(-1), 'base64').toString('utf16le')); return { ok: true, output: JSON.stringify(answer) }; };
  assert.equal(await sign(run({ status: 'UnknownError', by: id, stamped: false }), "C:\\it's.exe", { id }), 'untrusted'); assert.ok(said[0].includes("-LiteralPath 'C:\\it''s.exe'")); assert.doesNotMatch(said[0], /TimestampServer/);
  assert.equal(await sign(run({ status: 'Valid', by: id, stamped: true }), 'C:\\a.exe', { id, stamp: true }), 'valid');
  await assert.rejects(sign(run({ status: 'Valid', by: id, stamped: false }), 'C:\\a.exe', { id, stamp: true }), /could not be signed/); await assert.rejects(sign(run({ status: 'NotSigned', by: null, says: 'no' }), 'C:\\a.exe', { id }), /could not be signed: no/);
  await assert.rejects(sign(run({}), 'C:\\a.exe', { id: "x' ; y" }), /Choose a certificate/);
  // An app package goes through the call of Windows for packages, with the stamp in the same call, and fits on a command line.
  said.length = 0; await sign(run({ status: 'Valid', by: id, stamped: true }), 'C:\\a.msix', { id, stamp: true }); assert.match(said[0], /\[AppPackage\]::Sign\('C:\\a\.msix', \$c\.Handle, 'http:/); assert.doesNotMatch(said[0], /Set-AuthenticodeSignature/); assert.ok(Buffer.from(said[0], 'utf16le').toString('base64').length < 30_000);
  assert.deepEqual(await certificates(run([{ id, name: 'Me', until: '2030-01-01', secret: 1 }, { id: 'no', name: '' }])), [{ id, name: 'Me', until: '2030-01-01' }]);
});

test('services, own steps, variables and pages are written for each compiler, and what is not safe is refused', async () => {
  const { extras } = await import('../src/machines/installer.mjs');
  const asked = { vars: [{ name: 'DEMO_HOME', data: '%TEMP%\\a $b {c}' }], services: [{ name: 'demo-svc', title: 'Demo service', program: 'tool.exe', args: '--say "a b" $c {d}' }], steps: [{ program: 'tool.exe', args: 'in "x y" $z {w}' }, { program: 'tool.exe', args: 'again' }, { program: 'tool.exe', args: 'out', leaving: true }], pages: { welcome: true, folder: false, finish: false } };
  const more = { ...odd, everyone: true, open: false, ...extras(asked) }, inno = innoScript(more), nsis = nsisScript(more), wix = wixScript(more), has = (s, ...parts) => { for (const x of parts) assert.ok(s.includes(x), x); };
  has(inno, 'DisableWelcomePage=no', 'DisableDirPage=yes', 'DisableFinishedPage=yes', String.raw`"create ""demo-svc"" binPath= ""\""{app}\tool.exe\"" --say \""a b\"" $c {{d}"" start= auto DisplayName= ""Demo service"""`, '"in ""x y"" $z {{w}"', 'RunOnceId: "step0"', 'ValueType: expandsz; ValueName: "DEMO_HOME"', "'delete \"demo-svc\"'");
  has(nsis, 'MUI_PAGE_WELCOME', String.raw`create "demo-svc" binPath= "\"$INSTDIR\tool.exe\" --say \"a b\" $$c {d}" start= auto`, String.raw`'"$INSTDIR\tool.exe" in "x y" $$z {w}'`, 'WriteRegExpandStr HKLM', 'DeleteRegValue HKLM'); assert.doesNotMatch(nsis, /MUI_PAGE_DIRECTORY|MUI_PAGE_FINISH/);
  assert.ok(nsis.indexOf('tool.exe" out') > nsis.indexOf('Section "Uninstall"') && nsis.indexOf('tool.exe" out') < nsis.indexOf('Delete "$INSTDIR\\tool.exe"'), 'the last step runs before its program is gone');
  has(wix, '<ServiceInstall Id="service0" Name="demo-svc"', 'Arguments="--say &#34;a b&#34; $c [\\{]d[\\}]"', 'Before="after1">NOT REMOVE', 'Before="InstallFinalize">NOT REMOVE', 'After="InstallInitialize">REMOVE~="ALL" AND NOT UPGRADINGPRODUCTCODE');
  assert.equal([...wix.matchAll(/<Component Id="(\w+)"/g)].length, [...wix.matchAll(/<ComponentRef Id="(\w+)"/g)].length);
  const first = { ...odd, ...extras({ needs: ['windows11', 'vcredist', 'webview2', 'vcredist'] }) }; assert.deepEqual(first.needs, ['windows11', 'vcredist', 'webview2']);
  has(innoScript(first), 'function InitializeSetup(): Boolean;', "if StrToIntDef(Words, 0) < 22000 then"); has(nsisScript(first), 'IntCmp $0 22000 has_windows11 0 has_windows11', 'SetErrorLevel 3'); has(wixScript(first), '<![CDATA[Installed OR WINDOWS11 >= 22000]]>', '<![CDATA[Installed OR WEBVIEW2 OR WEBVIEW2MINE]]>');
  for (const s of [innoScript, nsisScript, wixScript].map((f) => f(odd))) assert.doesNotMatch(s, /InitializeSetup|needs_met|<Condition/);
  for (const [o, why] of [[{ needs: ['toString'] }, /not known/], [{ vars: [{ name: 'Path', data: 'x' }] }, /Windows itself/], [{ vars: [{ name: 'a b', data: 'x' }] }, /letters/], [{ services: [{ name: 'a"b', program: 'x.exe' }] }, /service needs/], [{ services: [{ name: 'a', title: 'a"' }] }, /no quotes/], [{ steps: [{ program: 'x.exe', args: 'a\nb' }] }, /one line/]]) assert.throws(() => extras(o), why);
});

test('an MSIX holds every file with sums of its pieces, and a manifest that keeps odd names as they are', async (t) => {
  const { manifest, partName, pieces, publisherId, writePackage } = await import('../src/machines/installer-msix.mjs'), { entries, read } = await import('../src/local/minecraft/zip.mjs'), { createHash } = await import('node:crypto'), { inflateRawSync } = await import('node:zlib');
  const dir = await mkdtemp(join(tmpdir(), 'msix-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const big = Buffer.from(Array.from({ length: 150_000 }, (_, i) => (i * 7 + (i >> 9)) & 255)); await writeFile(join(dir, 'big'), big); await writeFile(join(dir, 'none'), '');
  const { body, blocks } = pieces(big); assert.equal(blocks.length, 3); assert.deepEqual(inflateRawSync(body), big); assert.equal(blocks.reduce((n, b) => n + b.size, 0), body.length); assert.equal(blocks[1].sum, createHash('sha256').update(big.subarray(65536, 131072)).digest('base64'));
  const p = { ...odd, path: true, types: [{ ext: '.dish', name: 'A "dish" & more' }] }, text = manifest(p, publisherId('A & "B", Ltd'));
  assert.match(text, /Identity Name="ABcd\.DemoTool" Publisher="CN=&#34;A &#38; &#34;&#34;B&#34;&#34;, Ltd&#34;" Version="1\.2\.0\.0"/); assert.match(text, /ExecutionAlias Alias="tool\.exe"/); assert.match(text, /<uap:FileType>\.dish</); assert.equal(publisherId('Tea house'), 'CN=Tea house');
  assert.throws(() => manifest({ ...p, version: '0.9.0' }, 'CN=a'), /1\.0\.0/); assert.throws(() => manifest({ ...p, version: '1.2.3.4' }, 'CN=a'), /three numbers/);
  const file = join(dir, 'a.msix'); await writePackage(file, [{ from: join(dir, 'big'), name: 'data/點心 (1) & {b}.bin' }, { from: join(dir, 'none'), name: 'LICENCE' }], text);
  const all = await entries(file); assert.deepEqual(all.map((e) => e.name), [partName('data/點心 (1) & {b}.bin'), 'LICENCE', 'AppxManifest.xml', 'AppxBlockMap.xml', '[Content_Types].xml']); assert.deepEqual(await read(file, all[0]), big);
  const map = (await read(file, all[3])).toString(); assert.match(map, /<File Name="data\\點心 \(1\) &#38; \{b\}\.bin" Size="150000" LfhSize="\d+"><Block /); assert.match(map, /<File Name="LICENCE" Size="0" LfhSize="37"><\/File>/); assert.match((await read(file, all[4])).toString(), /PartName="\/LICENCE"/);
});
