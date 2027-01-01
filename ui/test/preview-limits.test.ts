// @vitest-environment jsdom
// Hostile files: limits count what is really unpacked, and every search over file bytes ends in time.
import { describe, expect, it, vi } from 'vitest';
import { zipSync, gzipSync } from 'fflate';
import { load } from '../src/files/preview/load';
import { shows } from '../src/files/kinds';
import { insideRaw } from '../src/files/preview/photo';
import { readMail } from '../src/files/preview/mail';
import { b, blobAddresses, noise, src, zip } from './preview-kit';

blobAddresses();
const open = (name: string, data: Uint8Array): Promise<any> => load(src(name, data), shows(name));
const quickly = async (ms: number, work: () => unknown) => { const from = performance.now(); try { await work(); } finally { expect(performance.now() - from).toBeLessThan(ms); } };
const u32 = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
/** The list at the end of the ZIP says every member whose name fits holds nothing. */
function lie(data: Uint8Array, of: RegExp): Uint8Array {
  const v = u32(data);
  for (let at = 0; at + 46 < data.length; at++) if (v.getUint32(at, true) === 0x02014b50) {
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + v.getUint16(at + 28, true)));
    if (of.test(name)) v.setUint32(at + 24, 0, true);
  }
  return data;
}
const packed = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? b(v) : v])), { level: 6 });
const show = (n: number) => `<p:presentation><p:sldIdLst>${Array.from({ length: n }, () => '<p:sldId r:id="s"/>').join('')}</p:sldIdLst></p:presentation>`;
const rels = (id: string, target: string) => `<Relationships><Relationship Id="${id}" Target="${target}"/></Relationships>`;
const deck = (n: number, slide: string, target = '../media/a.png', more: Record<string, Uint8Array> = {}) => packed({
  'ppt/presentation.xml': show(n), 'ppt/_rels/presentation.xml.rels': rels('s', 'slides/s.xml'),
  'ppt/slides/s.xml': slide, 'ppt/slides/_rels/s.xml.rels': rels('p', target), ...more,
});

describe('limits count what is really there', () => {
  it('counts slide pictures as they come out, not as the list declares them', async () => {
    const data = lie(deck(4, `<p:sld>${'<a:blip r:embed="p"/>'.repeat(6)}</p:sld>`, '../media/a.png', { 'ppt/media/a.png': new Uint8Array(8 << 20) }), /media/);
    const p = await open('a.pptx', data);
    const drawn = p.deck.slides.reduce((n: number, s: any) => n + s.pictures.reduce((m: number, u: string) => m + u.length, 0), 0);
    expect(drawn).toBeLessThan((40 << 20) * 1.4);
    expect(p.deck.undrawn).toBeGreaterThan(0);
  }, 30_000);
  it('stops a deck that unpacks the same large slide again and again', async () => {
    await expect(open('a.pptx', deck(100, `<p:sld><a:p><a:t>${'x'.repeat(3 << 20)}</a:t></a:p></p:sld>`))).rejects.toThrow(/too large/);
  }, 30_000);
  it('does not search a long part name over and over', async () => {
    await quickly(3000, () => open('a.pptx', packed({ 'ppt/presentation.xml': show(1), 'ppt/_rels/presentation.xml.rels': rels('s', `${'a'.repeat(200_000)}/x`) })));
  });
  it('measures a Word file by unpacking it, not by its list', async () => {
    const data = lie(packed({ 'word/document.xml': '<w:document><w:body/></w:document>', 'word/media/big.bin': new Uint8Array(160 << 20) }), /big/);
    await expect(open('a.docx', data)).rejects.toThrow(/too large/);
  }, 60_000);
  it('refuses a Parquet page that declares far more than it could be shown', async () => {
    await quickly(1500, () => expect(open('a.parquet', parquet({ values: 40_000_000 }))).rejects.toThrow(/too large/));
    await quickly(1500, () => expect(open('a.parquet', parquet({ unpacked: 1_500_000_000, codec: 2 }))).rejects.toThrow(/too large/));
  }, 60_000);
  it('refuses a Zstandard frame that asks for a huge window', async () => {
    await expect(open('a.zst', Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd, 0, 0xa0, 1, 0, 0))).rejects.toThrow(/too large/);
  });
});

/** A Zstandard frame of repeated zero bytes: four bytes of input are 128 KB of output. */
function rle(blocks: number): Uint8Array {
  const out = new Uint8Array(6 + blocks * 4); out.set([0x28, 0xb5, 0x2f, 0xfd, 0, 0x38]);
  for (let i = 0; i < blocks; i++) out.set([i === blocks - 1 ? 3 : 2, 0, 0x10, 0], 6 + i * 4);
  return out;
}

/** A one-column Parquet file written by hand, with whatever its page claims about itself. */
function parquet({ values = 1, unpacked = 4, codec = 0 }): Uint8Array {
  type F = [number, 'i32' | 'i64' | 'text' | 'struct' | 'list', any];
  const code = { i32: 5, i64: 6, text: 8, list: 9, struct: 12 };
  const varint = (n: number) => { const out: number[] = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  const value = (type: F[1], v: any): number[] => type === 'i32' || type === 'i64' ? varint(v * 2) : type === 'text' ? [...varint(v.length), ...b(v)] : type === 'struct' ? struct(v) : [(Math.min(v[1].length, 15) << 4) | code[v[0] as F[1]], ...v[1].flatMap((x: any) => value(v[0], x))];
  const struct = (fields: F[]): number[] => { let last = 0; const out = fields.flatMap(([id, type, v]) => { const head = ((id - last) << 4) | code[type]; last = id; return [head, ...value(type, v)]; }); return [...out, 0]; };
  const page = struct([[1, 'i32', 0], [2, 'i32', unpacked], [3, 'i32', 4], [5, 'struct', [[1, 'i32', values], [2, 'i32', 0], [3, 'i32', 3], [4, 'i32', 3]]]]);
  const chunk = [...page, 0, 0, 0, 0];
  const meta = struct([[1, 'i32', 1], [2, 'list', ['struct', [[[4, 'text', 's'], [5, 'i32', 1]], [[1, 'i32', 0], [3, 'i32', 0], [4, 'text', 'a']]]]], [3, 'i64', values],
    [4, 'list', ['struct', [[[1, 'list', ['struct', [[[2, 'i64', 4], [3, 'struct', [[1, 'i32', 0], [2, 'list', ['i32', [0]]], [3, 'list', ['text', ['a']]], [4, 'i32', codec], [5, 'i64', values], [6, 'i64', chunk.length], [7, 'i64', chunk.length], [9, 'i64', 4]]]]]]], [2, 'i64', chunk.length], [3, 'i64', values]]]]]]);
  const n = meta.length;
  return Uint8Array.from([...b('PAR1'), ...chunk, ...meta, n & 255, (n >> 8) & 255, 0, 0, ...b('PAR1')]);
}

describe('every search over the bytes ends in time', () => {
  it('looks for a camera JPEG once through, however many false starts', async () => {
    const unit = [0xff, 0xd8, 0xff, 0xda, 0, 2], starts = new Uint8Array(512 << 10);
    for (let i = 0; i < starts.length; i++) starts[i] = unit[i % 6];
    await quickly(1500, async () => expect(await insideRaw(src('x.dng', starts))).toBeUndefined());
    // Many starts that all walk into one long chain of segments.
    const chain = new Uint8Array(1 << 20);
    for (let i = 0; i < 60_000; i += 6) chain.set([0xff, 0xd8, 0xff, 0xe0, (60_000 - i - 4) >> 8, (60_000 - i - 4) & 255], i);
    for (let i = 60_000; i + 4 <= chain.length; i += 4) chain.set([0xff, 0xe1, 0, 2], i);
    await quickly(1500, async () => expect(await insideRaw(src('x.dng', chain))).toBeUndefined());
  }, 60_000);
  it('reads hostile e-mail headings at once', async () => {
    await quickly(500, () => readMail(b(`Subject: =?${'a'.repeat(100_000)}\r\n\r\nx`)));
    await quickly(500, () => readMail(b(`Subject:${' '.repeat(100_000)}\rx\ry\r\n\r\nx`)));
    expect(readMail(b('Subject: =?utf-8*en?q?a_b?= =?utf-8?b?Yw==?=\r\n\r\nx')).head).toEqual([['Subject', 'a bc']]);
  }, 60_000);
  it('judges a spreadsheet number format without backtracking', async () => {
    const data = zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="a" r:id="r"/></sheets></workbook>', 'xl/styles.xml': `<styleSheet><numFmts><numFmt numFmtId="200" formatCode="${'['.repeat(200_000)}"/></numFmts></styleSheet>` });
    await quickly(1500, () => open('a.xlsx', data));
  }, 60_000);
  it('reads a long TAR path record at once', async () => {
    const head = (name: string, size: number, type: string) => {
      const h = new Uint8Array(512), put = (at: number, s: string) => h.set(b(s), at);
      put(0, name); put(124, size.toString(8).padStart(11, '0')); put(156, type); put(257, 'ustar');
      put(148, (h.reduce((n, c) => n + c, 0) + 256).toString(8).padStart(6, '0'));
      return h;
    };
    const long = b('1'.repeat(200_000)), tar = new Uint8Array(512 + 391 * 512 + 1024); tar.set(head('x', long.length, 'x')); tar.set(long, 512);
    await quickly(1500, () => open('a.tar', tar).catch(() => {}));
  }, 60_000);
  it('refuses a 7z that states the same thing about its files over and over', async () => {
    const list = [1, 5, 0xc1, 0xa0, 0x86, ...Array.from({ length: 6000 }, () => [20, 2, 1, 1]).flat(), 0, 0];
    const data = new Uint8Array(32 + list.length); data.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]); u32(data).setUint32(20, list.length, true); data.set(list, 32);
    await quickly(1500, () => expect(open('a.7z', data)).rejects.toThrow(/damaged/));
  }, 60_000);
  it('stops a Zstandard bomb and still tells the size of a small one', async () => {
    await quickly(4000, async () => expect((await open('a.zst', rle(8000))).note).toContain('very large'));
    expect((await open('a.zst', rle(3))).list.entries[0].size).toBe(3 << 17);
  }, 60_000);
  it('gives up on a GZIP heading that never ends', async () => {
    const data = new Uint8Array(16 << 20).fill(65); data.set([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 0]);
    await quickly(2000, () => expect(open('a.gz', data)).rejects.toThrow(/damaged/));
    expect((await open('a.gz', gzipSync(noise(100_000)))).list.entries[0].size).toBe(100_000);
  }, 60_000);
});

describe('the engines that cannot be bounded from inside run where they can be ended', () => {
  it('ends a worker that does not answer in time', async () => {
    const { slow } = await import('../src/files/preview/slow');
    const end = vi.fn();
    await expect(slow({ name: 'markdown', args: ['x'] }, 30, () => ({ postMessage: () => {}, terminate: end, onmessage: null, onerror: null }))).rejects.toThrow(/too long/);
    expect(end).toHaveBeenCalled();
  });
});

describe('a reader that had to be stopped', () => {
  it('says it took too long in Cantonese too, not that the file is damaged', async () => {
    const { settings } = await import('../src/settings');
    settings.set({ language: 'yue' });
    vi.stubGlobal('Worker', class { postMessage() {} terminate() {} });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const told = expect(load(src('a.rtf', b('{\\rtf1 x}')), 'office')).rejects.toThrow(/太耐/);
      await vi.advanceTimersByTimeAsync(60_000);
      await told;
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); settings.set({ language: 'en' }); }
  });
});
