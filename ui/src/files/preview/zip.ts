// A ZIP read the way it is meant to be read: its list from the end, then only the members asked for.
import { Inflate } from 'fflate';
import { damaged, join, locked, packed, Src, tooLarge } from './source';

export interface ZipEntry { name: string; size: number; packed: number; at: number; method: number; locked: boolean; time: number; dir: boolean }
export interface Zip {
  entries: ZipEntry[]; total: number;
  has(name: string): boolean;
  /** At most `most` bytes from the start of a member. `cut` says there was more. */
  head(name: string, most: number): Promise<{ bytes: Uint8Array; cut: boolean }>;
  /** A whole member, or an error when it is larger than `most`. A missing one is empty. */
  take(name: string, most: number): Promise<Uint8Array>;
}

// WORK is what one opened archive may cost in all, packed bytes read and bytes unpacked together, so that
// the same large member asked for again and again, or many entries over the same bytes, come to an end.
const LIST_BYTES = 32 << 20, LIST_ENTRIES = 50_000, PIECE = 32 << 10, WORK = 640 << 20;
const dos = (time: number, date: number) => (date ? new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime() : 0);
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const utf8 = (raw: Uint8Array): string | undefined => { try { return new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { return undefined; } };

// Common letters of each, to tell which of the two Chinese code pages some bytes were meant for.
const SIMPLE = new Set('的一是在不了有人这中大为上个国我以要他时来用们生到作地于出就对会可发年动同工也能下过子说面方后多定行学所经文件报告图片视频资料新建夹副本照计划总结表单名称数据公司项目管理合约');
const FULL = new Set('的一是在不了有人這中大為上個國我以要他時來用們生到作地於出就對會可發年動同工也能下過子說面方後多定行學所經文件報告圖片視頻資料新建夾副本照計劃總結表單名稱數據公司項目管理合約');
const common = (raws: Uint8Array[], page: string, list: Set<string>) => raws.reduce((n, r) => n + [...new TextDecoder(page).decode(r)].filter((c) => list.has(c)).length, 0);

/** The code page of names that are not UTF-8. Chinese ones are pairs of bytes throughout, somewhere two pairs
 *  in a row with a high second byte, which accented western letters next to plain ones are not. */
function codePage(raws: Uint8Array[]): 'big5' | 'gbk' | 'windows-1252' {
  let chinese = false, simple = true;
  for (const raw of raws) for (let i = 0, run = 0, high = false; i < raw.length; i++) {
    const a = raw[i], b = raw[i + 1];
    if (a < 0x80) { run = 0; high = false; continue; }
    if (!(a >= 0xa1 && a <= 0xf9 && ((b >= 0x40 && b <= 0x7e) || (b >= 0xa1 && b <= 0xfe)))) return 'windows-1252';
    i++; run++; if (b >= 0xa1) high = true; if (run > 1 && high) chinese = true;
    if (b < 0xa1 || !(a <= 0xa3 || (a >= 0xb0 && a <= 0xf7))) simple = false;
  }
  if (!chinese) return 'windows-1252';
  return simple && common(raws, 'gbk', SIMPLE) > common(raws, 'big5', FULL) ? 'gbk' : 'big5';
}

/** An office file locked with a password is not a ZIP: it is an older kind of container that holds the locked one. */
async function sealed(s: Src): Promise<boolean> {
  const h = await s.read(0, 52);
  if (h.length < 52 || view(h).getUint32(0, true) !== 0xe011cfd0 || view(h).getUint32(4, true) !== 0xe11ab1a1) return false;
  const shift = view(h).getUint16(30, true); if (shift !== 9 && shift !== 12) return false;
  // The list of what the container holds, whose names are written two bytes to a letter.
  const list = await s.read((view(h).getUint32(48, true) + 1) * 2 ** shift, 64 << 10);
  return new TextDecoder('utf-16le').decode(list.subarray(0, list.length & ~1)).includes('EncryptedPackage');
}

/** OpenDocument locks the parts inside an ordinary ZIP, and says so in its list of them. */
export async function unsealed(z: Zip): Promise<void> {
  const list = await z.head('META-INF/manifest.xml', 1 << 20);
  if (/<(?:[\w.-]+:)?encryption-data/.test(new TextDecoder().decode(list.bytes))) throw locked();
}

export async function openZip(s: Src): Promise<Zip> {
  const from = Math.max(0, s.size - 65_558), tail = await s.read(from, s.size - from), t = view(tail);
  let end = tail.length - 22;
  while (end >= 0 && t.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw (await sealed(s)) ? locked() : damaged();
  let count = t.getUint16(end + 10, true), length = t.getUint32(end + 12, true), offset = t.getUint32(end + 16, true), stop = from + end;
  if (end >= 20 && t.getUint32(end - 20, true) === 0x07064b50) {
    // The large kind: a second record says where the list is.
    const big = Number(t.getBigUint64(end - 12, true)); let b = await s.read(big, 56), at = big;
    if (b.length < 56 || view(b).getUint32(0, true) !== 0x06064b50) { at = from + end - 76; b = await s.read(at, 56); }
    if (b.length < 56 || view(b).getUint32(0, true) !== 0x06064b50) throw damaged();
    const v = view(b); count = Number(v.getBigUint64(32, true)); length = Number(v.getBigUint64(40, true)); offset = Number(v.getBigUint64(48, true)); stop = at;
  }
  if (length > LIST_BYTES) throw tooLarge(LIST_BYTES);
  // Bytes put in front of an archive (a program that unpacks itself) move everything along by the same amount.
  const shift = stop - length - offset;
  if (shift < 0) throw damaged();
  const list = await s.read(offset + shift, length), v = view(list), entries: ZipEntry[] = [], byName = new Map<string, ZipEntry>();
  // The names that do not say how they are written share one code page.
  const local: Uint8Array[] = [];
  for (let at = 0, i = 0; i < Math.min(count, LIST_ENTRIES) && at + 46 <= list.length; i++) {
    const n = v.getUint16(at + 28, true), raw = list.subarray(at + 46, at + 46 + n);
    if (!(v.getUint16(at + 8, true) & 0x800) && utf8(raw) === undefined) local.push(raw);
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  const page = new TextDecoder(local.length ? codePage(local) : 'windows-1252');
  for (let at = 0, i = 0; i < Math.min(count, LIST_ENTRIES); i++) {
    if (at + 46 > list.length || v.getUint32(at, true) !== 0x02014b50) throw damaged();
    const flags = v.getUint16(at + 8, true), n = v.getUint16(at + 28, true), more = v.getUint16(at + 30, true), note = v.getUint16(at + 32, true);
    const raw = list.subarray(at + 46, at + 46 + n);
    let name = utf8(raw), unicode: string | undefined;
    let packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), local = v.getUint32(at + 42, true);
    for (let x = at + 46 + n; x + 4 <= at + 46 + n + more; x += 4 + v.getUint16(x + 2, true)) if (v.getUint16(x, true) === 0x7075) {
      // Some programs write the name a second time in UTF-8, after a version and a checksum.
      unicode = utf8(list.subarray(x + 9, x + 4 + v.getUint16(x + 2, true))) || undefined;
    } else if (v.getUint16(x, true) === 1) {
      let p = x + 4; const next = () => { const y = Number(v.getBigUint64(p, true)); p += 8; return y; };
      if (size === 0xffffffff) size = next(); if (packed === 0xffffffff) packed = next(); if (local === 0xffffffff) local = next();
    }
    name ??= unicode ?? page.decode(raw);
    const e: ZipEntry = { name, size, packed, at: local + shift, method: v.getUint16(at + 10, true), locked: !!(flags & 1), time: dos(v.getUint16(at + 12, true), v.getUint16(at + 14, true)), dir: name.endsWith('/') };
    entries.push(e); byName.set(name, e); at += 46 + n + more + note;
  }
  let work = 0;
  const spend = (n: number) => { if ((work += n) > WORK) throw tooLarge(WORK); };
  async function head(name: string, most: number): Promise<{ bytes: Uint8Array; cut: boolean }> {
    const e = byName.get(name); if (!e) return { bytes: new Uint8Array(0), cut: false };
    if (e.locked) throw locked();
    const h = await s.read(e.at, 30); if (h.length < 30 || view(h).getUint32(0, true) !== 0x04034b50) throw damaged();
    const start = e.at + 30 + view(h).getUint16(26, true) + view(h).getUint16(28, true);
    if (e.method === 0) { const b = await s.read(start, Math.min(e.packed, most)); spend(b.length); return { bytes: b, cut: e.packed > most }; }
    if (e.method !== 8) throw packed();
    const parts: Uint8Array[] = []; let got = 0, done = false;
    const z = new Inflate((c, final) => { parts.push(c.slice()); got += c.length; if (final) done = true; });
    for (let at = 0; at < e.packed && !done && got <= most; at += PIECE) {
      const c = await s.read(start + at, Math.min(PIECE, e.packed - at)); if (!c.length) break;
      const before = got;
      try { z.push(c, at + c.length >= e.packed); } catch { throw damaged(); }
      spend(c.length + got - before);
    }
    if (!done && got <= most) throw damaged();
    const out = join(parts);
    return out.length > most ? { bytes: out.subarray(0, most), cut: true } : { bytes: out, cut: false };
  }
  return {
    entries, total: count, head, has: (name) => byName.has(name),
    async take(name, most) { if ((byName.get(name)?.size ?? 0) > most) throw tooLarge(most); const r = await head(name, most); if (r.cut) throw tooLarge(most); return r.bytes; },
  };
}
