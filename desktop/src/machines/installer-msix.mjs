// An MSIX package, the kind of the Microsoft Store and of companies that manage their computers. It is written
// here without another program: a zip with a manifest, and a list of sums that Windows holds every piece against.
import { createHash } from 'node:crypto';
import { open, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { constants, deflateRawSync } from 'node:zlib';
import { quoted } from './disks.mjs';
import { problem } from './problem.mjs';
import { crc32 } from './zip.mjs';

const BLOCK = 65_536;
const x = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), back = (s) => s.replaceAll('/', '\\');
/** A name as it stands in the package: every sign outside plain letters is written as % and its number. */
export const partName = (n) => n.split('/').map((s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');
/** The bytes of a file as they are kept: pieces of 64 KB, each packed by itself, with the sum of what is in it. */
export function pieces(data) {
  const blocks = [], out = [];
  for (let at = 0; at < data.length; at += BLOCK) {
    const raw = data.subarray(at, at + BLOCK), packed = deflateRawSync(raw, { finishFlush: at + BLOCK >= data.length ? constants.Z_FINISH : constants.Z_FULL_FLUSH });
    out.push(packed); blocks.push({ sum: createHash('sha256').update(raw).digest('base64'), size: packed.length });
  }
  return { body: Buffer.concat(out), blocks };
}

/** Who made it, the way a certificate writes it. */
export const publisherId = (name) => (/^[^,+="<>#;\\]+$/.test(name) && name.trim() === name ? `CN=${name}` : `CN="${name.replaceAll('"', '""')}"`);
export function identity(p) {
  const clean = (s) => s.replace(/[^A-Za-z0-9]/g, ''), n = p.version.split('.').map(Number);
  if (n.length > 3 || n.some((v) => v > 65535)) throw problem('An MSIX takes a version of up to three numbers, such as 1.2.3.', 'MSIX 嘅版本最多三個數字，例如 1.2.3。');
  if (!n[0]) throw problem('An MSIX needs a version from 1.0.0 on.', 'MSIX 嘅版本要由 1.0.0 開始。');
  return { name: p.storeName || [clean(p.publisher).slice(0, 20), clean(p.name).slice(0, 28)].filter(Boolean).join('.').padEnd(3, 'x'), version: [n[0], n[1] ?? 0, n[2] ?? 0, 0].join('.') };
}

export function manifest(p, publisher) {
  const me = identity(p), alias = p.main.split('/').pop();
  const extensions = [
    ...p.types.map((t) => `          <uap:Extension Category="windows.fileTypeAssociation"><uap:FileTypeAssociation Name="${t.ext.slice(1).replace(/[^a-z0-9]/g, '') || 'file'}"><uap:DisplayName>${x(t.name)}</uap:DisplayName><uap:SupportedFileTypes><uap:FileType>${t.ext}</uap:FileType></uap:SupportedFileTypes></uap:FileTypeAssociation></uap:Extension>`),
    ...(p.path ? [`          <uap5:Extension Category="windows.appExecutionAlias" Executable="${x(back(p.main))}" EntryPoint="Windows.FullTrustApplication"><uap5:AppExecutionAlias><uap5:ExecutionAlias Alias="${x(alias)}" /></uap5:AppExecutionAlias></uap5:Extension>`] : [])];
  return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:uap5="http://schemas.microsoft.com/appx/manifest/uap/windows10/5" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap uap5 rescap">
  <Identity Name="${x(me.name)}" Publisher="${x(publisher)}" Version="${me.version}" ProcessorArchitecture="x64" />
  <Properties><DisplayName>${x(p.name)}</DisplayName><PublisherDisplayName>${x(p.publisher || p.name)}</PublisherDisplayName><Logo>Setup.Pictures\\50.png</Logo></Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications>
    <Application Id="App" Executable="${x(back(p.main))}" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="${x(p.name)}" Description="${x(p.name)}" BackgroundColor="transparent" Square150x150Logo="Setup.Pictures\\150.png" Square44x44Logo="Setup.Pictures\\44.png" />
${extensions.length ? `      <Extensions>\n${extensions.join('\n')}\n      </Extensions>\n` : ''}    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
`;
}

function record(signature, size, fields) { const b = Buffer.alloc(size); b.writeUInt32LE(signature, 0); for (const [at, v, w = 2] of fields) w === 2 ? b.writeUInt16LE(v, at) : b.writeUInt32LE(v, at); return b; }

/** Writes the package. The files are { from, name }, and the manifest is a text. */
export async function writePackage(target, files, text) {
  const out = await open(target, 'wx'), central = [], map = []; let offset = 0;
  const put = async (b) => { await out.write(b); offset += b.length; };
  const add = async (part, data, listed) => {
    const { body, blocks } = pieces(data), name = Buffer.from(part, 'latin1'), shared = [[4, 20], [6, 0], [8, data.length ? 8 : 0], [10, 0], [12, 0x5c21], [14, crc32(data), 4], [18, body.length, 4], [22, data.length, 4], [26, name.length]];
    if (listed) map.push(`<File Name="${x(back(listed))}" Size="${data.length}" LfhSize="${30 + name.length}">${blocks.map((b) => `<Block Hash="${b.sum}" Size="${b.size}"/>`).join('')}</File>`);
    central.push(record(0x02014b50, 46, [[4, 20], ...shared.map(([at, v, w]) => [at + 2, v, w]), [42, offset, 4]]), name);
    await put(record(0x04034b50, 30, shared)); await put(name); await put(body);
  };
  try {
    for (const f of files) await add(partName(f.name), await readFile(f.from), f.name);
    await add('AppxManifest.xml', Buffer.from(text), 'AppxManifest.xml');
    await add('AppxBlockMap.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<BlockMap xmlns="http://schemas.microsoft.com/appx/2010/blockmap" HashMethod="http://www.w3.org/2001/04/xmlenc#sha256">${map.join('')}</BlockMap>`));
    const ends = new Set(), odd = []; for (const f of files) { const e = /\.([A-Za-z0-9]+)$/.exec(f.name)?.[1]?.toLowerCase(); if (e) ends.add(e); else odd.push(f.name); }
    ends.delete('xml');
    await add('[Content_Types].xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="text/xml"/>${[...ends].map((e) => `<Default Extension="${e}" ContentType="${e === 'png' ? 'image/png' : 'application/octet-stream'}"/>`).join('')}<Override PartName="/AppxManifest.xml" ContentType="application/vnd.ms-appx.manifest+xml"/><Override PartName="/AppxBlockMap.xml" ContentType="application/vnd.ms-appx.blockmap+xml"/>${odd.map((n) => `<Override PartName="/${x(partName(n))}" ContentType="application/octet-stream"/>`).join('')}</Types>`));
    const start = offset; for (const b of central) await put(b);
    if (offset > 0xfffffffe || central.length / 2 > 65_534) throw problem('An MSIX made here can hold up to 4 GB.', '喺度整嘅 MSIX 最多放到 4 GB。');
    await put(record(0x06054b50, 22, [[8, central.length / 2], [10, central.length / 2], [12, offset - start, 4], [16, start, 4]]));
  } finally { await out.close(); }
}

/** The three pictures Windows asks for, drawn from the icon of the program. */
async function pictures(run, exe, work) {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Drawing; $i = [Drawing.Icon]::ExtractAssociatedIcon(${quoted(exe)}).ToBitmap(); foreach ($n in 150, 50, 44) { $b = New-Object Drawing.Bitmap $n, $n; $g = [Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'; $s = [int]($n * $(if ($n -eq 150) { 0.5 } else { 0.9 })); $o = [int](($n - $s) / 2); $g.DrawImage($i, $o, $o, $s, $s); $b.Save((Join-Path ${quoted(work)} "$n.png"), [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $b.Dispose() }`], { timeoutMs: 60_000 });
  if (!r.ok) throw problem('Windows could not draw the pictures of the package from the icon of the program.', 'Windows 用唔到個程式嘅圖示畫套件嘅圖。');
  return [150, 50, 44].map((n) => ({ from: join(work, `${n}.png`), name: `Setup.Pictures/${n}.png` }));
}

export async function msix(p, work, { run, subject }) {
  if (p.files.some((f) => /^(AppxManifest\.xml|AppxBlockMap\.xml|AppxSignature\.p7x|\[Content_Types\]\.xml|AppxMetadata\/|Setup\.Pictures\/)/i.test(f.name))) throw problem('The folder holds files of a package already. Choose the folder of the program itself.', '呢個資料夾已經有套件嘅檔案。揀程式本身嘅資料夾。');
  const target = join(work, 'package.msix'), text = manifest(p, subject ?? p.storePublisher ?? publisherId(p.publisher || p.name));
  await writePackage(target, [...p.files, ...await pictures(run, p.files.find((f) => f.name === p.main).from, work)], text);
  await writeFile(join(work, 'AppxManifest.xml'), text);
  return target;
}
