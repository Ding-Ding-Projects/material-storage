// @vitest-environment jsdom
// The worker's two sides, joined by messages as in a browser: it asks for parts of the file as it goes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { load } from '../src/files/preview/load';
import { slow, WorkerLike } from '../src/files/preview/slow';
import { serve } from '../src/files/preview/slow-jobs';
import { shows } from '../src/files/kinds';
import { settings } from '../src/settings';
import type { Src } from '../src/files/preview/source';
import { blobAddresses, book, PNG, src, zip } from './preview-kit';

blobAddresses();
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); settings.set({ language: 'en' }); });

/** A worker made of the real worker side and copied messages, each delivered later. */
function joined(seen: { ended: number; asked: number }) {
  return class {
    onmessage: WorkerLike['onmessage'] = null;
    onerror: WorkerLike['onerror'] = null;
    private dead = false;
    private port: Parameters<typeof serve>[0] = { onmessage: null, postMessage: (m) => { if (m.read) seen.asked++; const data = structuredClone(m); queueMicrotask(() => { if (!this.dead) this.onmessage?.({ data }); }); } };
    constructor() { serve(this.port); }
    postMessage(m: Parameters<WorkerLike['postMessage']>[0]) { const data = structuredClone(m); queueMicrotask(() => this.port.onmessage?.({ data })); }
    terminate() { this.dead = true; seen.ended++; }
  };
}
const withWorker = () => { const seen = { ended: 0, asked: 0 }; vi.stubGlobal('Worker', joined(seen)); return seen; };
const open = (s: Src): Promise<any> => load(s, shows(s.name));

const slides = zip({
  'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="a"/></p:sldIdLst></p:presentation>', 'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="a" Target="slides/s.xml"/></Relationships>',
  'ppt/slides/s.xml': '<p:sld><a:p><a:t>hello</a:t></a:p><a:blip r:embed="i"/></p:sld>', 'ppt/slides/_rels/s.xml.rels': '<Relationships><Relationship Id="i" Target="../media/p.png"/></Relationships>', 'ppt/media/p.png': PNG,
});
const files: [string, Uint8Array][] = [
  ['a.xlsx', book(3)],
  ['a.ods', zip({ 'content.xml': '<a><table:table table:name="T"><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table></a>' })],
  ['a.pptx', slides],
  ['a.odp', zip({ 'content.xml': '<a><draw:page><text:p>Hi</text:p></draw:page></a>' })],
];

describe('sheets and slides read in the worker', () => {
  it.each(files)('gives the same %s as without one, and is ended', async (name, data) => {
    const here = await open(src(name, data));
    const seen = withWorker();
    // A way of reading a later sheet is part of the answer, and is a new one each time.
    expect({ ...await open(src(name, data)), open: undefined }).toEqual({ ...here, open: undefined });
    expect(seen.asked).toBeGreaterThan(0);
    expect(seen.ended).toBe(1);
  });
  it('tells its reasons in the person’s language', async () => {
    withWorker(); settings.set({ language: 'yue' });
    await expect(open(src('a.xlsx', zip({ 'a.txt': 'x' })))).rejects.toThrow(/壞咗/);
    await expect(open(src('a.xlsx', zip({ 'xl/workbook.xml': ' '.repeat((8 << 20) + 1) })))).rejects.toThrow(/太大.*8\.4 MB/);
    const shut = zip({ 'content.xml': '<a/>' }), v = new DataView(shut.buffer, shut.byteOffset);
    for (let at = 0; at + 10 < shut.length; at++) if (v.getUint32(at, true) === 0x02014b50) v.setUint16(at + 8, v.getUint16(at + 8, true) | 1, true);
    await expect(open(src('a.ods', shut))).rejects.toThrow(/密碼/);
  }, 60_000);
  it('passes on what went wrong in reading the file, not that it is damaged', async () => {
    const broken: Src = { name: 'a.xlsx', size: 100, read: async () => { throw new Error('The place is away.'); } };
    await expect(open(broken)).rejects.toThrow('The place is away.');
    const seen = withWorker();
    await expect(open(broken)).rejects.toThrow('The place is away.');
    expect(seen.ended).toBe(1);
  });
  it('does not count the time a part of the file takes to arrive', async () => {
    const real = src('a.xlsx', book(3));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const slowly: Src = { name: real.name, size: real.size, read: (a, n) => new Promise((ok) => setTimeout(() => ok(real.read(a, n)), 15_000)) };
    let got: any; const done = open(slowly).then((p) => { got = p; });
    withWorker();
    const again = open(slowly);
    await vi.advanceTimersByTimeAsync(600_000);
    await done;
    expect((await again as any).sheets.length).toBe(2);
    expect(got.sheets.length).toBe(2);
  });
  it('still ends a worker that stays busy between two parts', async () => {
    const end = vi.fn();
    const stuck = (): WorkerLike => { const w: WorkerLike = { terminate: end, onmessage: null, onerror: null, postMessage: (m) => { if ('name' in m) queueMicrotask(() => w.onmessage!({ data: { read: { id: 1, from: 0, length: 1 } } })); } }; return w; };
    await expect(slow({ name: 'sheets', args: ['xlsx', 'a.xlsx', 1, 0, ''] }, 30, stuck, src('a.xlsx', new Uint8Array(1)))).rejects.toThrow(/too long/);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
