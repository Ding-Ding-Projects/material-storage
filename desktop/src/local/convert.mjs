// Kinds of file the converter cannot read itself, read with programs that are already on this
// computer: Windows' own tar and picture reader, or 7-Zip, ImageMagick and FFmpeg where they are.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, lstat, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as zip from './minecraft/zip.mjs';
import { bring } from './bring.mjs';

const LIMIT = 200_000_000, UNPACKED = 500_000_000;
const windows = process.platform === 'win32';
const systemTar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
const run = (file, args, o = {}) => new Promise((done, fail) => execFile(file, args, { timeout: 15 * 60_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...o }, (e, out, err) => (e ? fail(Object.assign(e, { said: String(err || out || e.message).trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300) })) : done(out))));
const works = (file, args) => run(file, args, { timeout: 10_000 }).then(() => true, (e) => e.code !== 'ENOENT' && typeof e.code === 'number');
const first = async (list) => { for (const [file, args] of list) if (await works(file, args)) return file; return undefined; };

let found;
/** Which helpers are here. Asked once; a program installed later is seen after a restart. */
export const helpers = () => (found ??= (async () => ({
  archive: windows && existsSync(systemTar) ? systemTar : await first([['bsdtar', ['--version']], ['7z', ['i']], ['7zz', ['i']], ['7za', ['i']]]) ?? (!windows && bring().can('7zz') ? 'bring:7zz' : undefined),
  picture: windows ? 'windows' : process.platform === 'darwin' ? 'sips' : await first([['magick', ['-version']], ['convert', ['-version']]]),
  ffmpeg: await first([['ffmpeg', ['-version']]]) ?? (bring().can('ffmpeg') ? 'bring:ffmpeg' : undefined),
}))());

const PICTURE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
$in = [IO.File]::OpenRead($env:MS_IN)
$d = [Windows.Media.Imaging.BitmapDecoder]::Create($in, 'IgnoreColorProfile', 'OnLoad')
$e = if ($env:MS_TO -eq 'png') { New-Object Windows.Media.Imaging.PngBitmapEncoder } else { $j = New-Object Windows.Media.Imaging.JpegBitmapEncoder; $j.QualityLevel = 92; $j }
$e.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($d.Frames[0]))
$out = [IO.File]::Create($env:MS_OUT)
$e.Save($out); $out.Close(); $in.Close()
`;
const KINDS = {
  '7z': ['archive', ['zip']], rar: ['archive', ['zip']],
  heic: ['picture', ['png', 'jpeg']], tiff: ['picture', ['png', 'jpeg']], raw: ['picture', ['png', 'jpeg']],
  mkv: ['ffmpeg', ['mp4', 'mp3', 'wav']], mov: ['ffmpeg', ['mp4', 'mp3', 'wav']], wma: ['ffmpeg', ['mp3', 'wav']],
};
const FF = { mp4: ['-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'], mp3: ['-vn', '-c:a', 'libmp3lame', '-q:a', '2'], wav: ['-vn', '-c:a', 'pcm_s16le'] };

/** Nothing unpacked may be a link, and together it stays under the limit. */
async function measure(dir) {
  let total = 0;
  for (const name of await readdir(dir)) {
    const s = await lstat(join(dir, name));
    if (s.isSymbolicLink()) throw new Error('The archive holds a link to somewhere else, so it was not converted.');
    total += s.isDirectory() ? await measure(join(dir, name)) : s.size;
    if (total > UNPACKED) throw new Error('Unpacked, this archive is over the 500 MB limit.');
  }
  return total;
}

export async function convertFile({ data, from, to }) {
  const [need, targets] = KINDS[from] ?? [];
  if (!need || !targets.includes(to)) throw new Error('That conversion is not offered.');
  if (!(data instanceof Uint8Array) || !data.length || data.length > LIMIT) throw new Error('The file is empty or over the 200 MB limit.');
  // Looked at first, because tar takes a file of zeros for an empty archive.
  const mark = { '7z': [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], rar: [0x52, 0x61, 0x72, 0x21] }[from];
  if (mark?.some((b, i) => data[i] !== b)) throw new Error('The file could not be read. It is another kind of file, or it is damaged.');
  let tool = (await helpers())[need];
  if (tool?.startsWith('bring:')) { tool = tool.slice(6); await bring().need(tool); found = undefined; }
  if (!tool) throw new Error('The program for that is not on this computer.');
  const work = await mkdtemp(join(tmpdir(), 'mhf-convert-'));
  try {
    const input = join(work, `in.${from === 'raw' ? 'dng' : from}`), output = join(work, `out.${to === 'jpeg' ? 'jpg' : to}`);
    await writeFile(input, data);
    try {
      if (need === 'archive') {
        const out = join(work, 'out');
        await mkdir(out);
        // A wrong or missing password must end it, not wait for someone to type.
        if (/7z[za]?$/.test(tool)) await run(tool, ['x', '-y', '-p-', `-o${out}`, input]); else await run(tool, ['-xf', input, '-C', out]);
        if (!(await measure(out)) && !(await readdir(out)).length) throw new Error('The archive is empty.');
        await zip.pack(out, [''], output);
        await zip.check(output);
      } else if (tool === 'windows') await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PICTURE, 'utf16le').toString('base64')], { env: { ...process.env, MS_IN: input, MS_OUT: output, MS_TO: to } });
      else if (tool === 'sips') await run('sips', ['-s', 'format', to, input, '--out', output]);
      else if (need === 'picture') await run(tool, [`${input}[0]`, '-auto-orient', output]);
      else await run(tool, ['-nostdin', '-v', 'error', '-i', input, ...FF[to], '-y', output]);
    } catch (e) {
      if (!e.said) throw e;
      if (tool === 'windows') throw new Error(from === 'tiff' ? `Windows could not read this picture. ${e.said.replace(/<[^>]+>/g, ' ').slice(0, 160)}` : 'Windows has no reader for this kind of picture yet. The free "HEIF Image Extensions" or "Raw Image Extension" from the Microsoft Store add it.');
      throw new Error(/passw|encrypt/i.test(e.said) ? 'This archive is locked with a password, so it cannot be read.' : `The file could not be read. ${e.said}`);
    }
    return await readFile(output);
  } finally { await rm(work, { recursive: true, force: true }); }
}

export async function runConvert(op) {
  try {
    if (op.op === 'conv-status') { const h = await helpers(); return { ok: true, output: JSON.stringify(Object.fromEntries(Object.entries(KINDS).filter(([, [need]]) => h[need]).map(([k, [need, to]]) => [k, { to, by: need }]))) }; }
    if (op.op === 'conv-file') return { ok: true, output: '', data: new Uint8Array(await convertFile(op)) };
  } catch (e) { return { ok: false, output: '', error: e.message, errorZh: e.zh }; }
  return { ok: false, output: '', error: 'That action is not allowed.' };
}
