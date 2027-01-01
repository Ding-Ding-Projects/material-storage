// What a file is, judged by its first bytes, whether it is text, and a look at its start in hex.
import { tp } from '../../i18n';
import { codePage } from './codepage';

const at = (b: Uint8Array, from: number, s: string) => [...s].every((c, i) => b[from + i] === c.charCodeAt(0));

export type Found = 'archive' | 'picture' | 'pdf' | undefined;
/** The kind in words, and whether a viewer of the app can still show it. */
export function kindOf(b: Uint8Array): { name: string; as?: Found } {
  const k = (name: string, as?: Found) => ({ name, as });
  if (at(b, 0, '\x89PNG')) return k(tp('PNG picture', 'PNG 圖'), 'picture');
  if (at(b, 0, '\xff\xd8\xff')) return k(tp('JPEG picture', 'JPEG 圖'), 'picture');
  if (at(b, 0, 'GIF8')) return k(tp('GIF picture', 'GIF 圖'), 'picture');
  if (at(b, 0, 'RIFF') && at(b, 8, 'WEBP')) return k(tp('WebP picture', 'WebP 圖'), 'picture');
  if (at(b, 0, 'RIFF') && at(b, 8, 'WAVE')) return k(tp('WAV sound', 'WAV 聲音'));
  if (at(b, 0, 'RIFF') && at(b, 8, 'AVI ')) return k(tp('AVI video', 'AVI 影片'));
  if (at(b, 0, '%PDF-')) return k('PDF', 'pdf');
  if (at(b, 0, 'PK\x03\x04') || at(b, 0, 'PK\x05\x06')) return k(tp('ZIP archive, or a file built on one', 'ZIP 壓縮檔，或者用 ZIP 整嘅檔'), 'archive');
  if (at(b, 0, '7z\xbc\xaf\x27\x1c')) return k(tp('7z archive', '7z 壓縮檔'), 'archive');
  if (at(b, 0, '\x1f\x8b')) return k(tp('GZIP packed file', 'GZIP 壓縮檔'), 'archive');
  if (at(b, 257, 'ustar')) return k(tp('TAR archive', 'TAR 壓縮檔'), 'archive');
  if (at(b, 0, '\x28\xb5\x2f\xfd')) return k(tp('Zstandard packed file', 'Zstandard 壓縮檔'), 'archive');
  if (at(b, 0, 'Rar!')) return k(tp('RAR archive', 'RAR 壓縮檔'));
  if (at(b, 0, '\xfd7zXZ\0')) return k(tp('XZ packed file', 'XZ 壓縮檔'));
  if (at(b, 0, 'BZh')) return k(tp('BZIP2 packed file', 'BZIP2 壓縮檔'));
  if (at(b, 0, 'MZ')) return k(tp('Windows program or library', 'Windows 程式或者程式庫'));
  if (at(b, 0, '\x7fELF')) return k(tp('Linux program or library', 'Linux 程式或者程式庫'));
  if (at(b, 0, '\xcf\xfa\xed\xfe') || at(b, 0, '\xfe\xed\xfa\xcf')) return k(tp('Mac program or library', 'Mac 程式或者程式庫'));
  if (at(b, 0, '\0asm')) return k(tp('WebAssembly module', 'WebAssembly 模組'));
  if (at(b, 0, '\xca\xfe\xba\xbe')) return k(tp('Java class or Mac program', 'Java class 或者 Mac 程式'));
  if (at(b, 0, 'dex\n')) return k(tp('Android program code', 'Android 程式碼'));
  if (at(b, 0, 'SQLite format 3\0')) return k(tp('SQLite database', 'SQLite 資料庫'));
  if (at(b, 0, '\xd0\xcf\x11\xe0')) return k(tp('Old Office file or Windows installer', '舊版 Office 檔或者 Windows 安裝檔'));
  if (at(b, 4, 'ftyp')) return k(tp('MP4 family: video, sound or picture', 'MP4 類：影片、聲音或者圖'));
  if (at(b, 0, '\x1a\x45\xdf\xa3')) return k(tp('Matroska or WebM video', 'Matroska 或者 WebM 影片'));
  if (at(b, 0, 'OggS')) return k(tp('Ogg sound or video', 'Ogg 聲音或者影片'));
  if (at(b, 0, 'fLaC')) return k(tp('FLAC sound', 'FLAC 聲音'));
  if (at(b, 0, 'ID3')) return k(tp('MP3 sound', 'MP3 聲音'));
  if (at(b, 0, 'PAR1')) return k(tp('Parquet table', 'Parquet 表'));
  if (at(b, 0, 'glTF')) return k(tp('3D model (glTF)', '3D 模型（glTF）'));
  if (at(b, 0, 'wOFF') || at(b, 0, 'wOF2') || at(b, 0, 'OTTO') || at(b, 0, '\0\x01\0\0\0')) return k(tp('Font', '字型'));
  if (at(b, 0x8001, 'CD001')) return k(tp('Disc image (ISO)', '光碟映像（ISO）'));
  if (at(b, 0, 'vhdxfile') || at(b, 0, 'conectix')) return k(tp('Virtual disk', '虛擬磁碟'));
  if (at(b, 0, '!<arch>\n')) return k(tp('Library or Debian package', '程式庫或者 Debian 套件'));
  return k(tp('Data of an unknown kind', '唔知咩類型嘅資料'));
}

export interface Text { text: string; utf8: boolean }
/** The text in these bytes, or undefined when they are not text. `cut` allows a letter broken at the end. */
export function textOf(b: Uint8Array, cut = false): Text | undefined {
  const wide = (b[0] === 0xff && b[1] === 0xfe) ? 'utf-16le' : (b[0] === 0xfe && b[1] === 0xff) ? 'utf-16be' : '';
  if (wide) return { text: new TextDecoder(wide).decode(b), utf8: false };
  const head = b.subarray(0, 65536);
  let odd = 0;
  for (const c of head) { if (!c) return undefined; if (c < 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13 && c !== 27) odd++; }
  if (odd > head.length / 50) return undefined;
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: cut }), utf8: true }; }
  catch {
    // Chinese text that is not UTF-8 is in Big5 or GBK, as the names in a ZIP may be. Text from Hong Kong also
    // uses the Big5 letters below A1. The start of a large file says which it is.
    // Judged from the first letters that are not plain, which may come late.
    const from = Math.max(0, b.findIndex((c) => c > 127)), sample = b.subarray(from, from + 65536);
    const page = codePage([sample], 0x87, 0xfe, cut || from + sample.length < b.length);
    return { text: new TextDecoder(page).decode(b, { stream: cut }), utf8: false };
  }
}

export function hexDump(b: Uint8Array, rows = 32): string {
  const out: string[] = [];
  for (let at = 0; at < Math.min(b.length, rows * 16); at += 16) {
    const line = [...b.subarray(at, at + 16)];
    out.push(`${at.toString(16).padStart(6, '0')}  ${line.map((c) => c.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${line.map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : '.')).join('')}`);
  }
  return out.join('\n');
}
