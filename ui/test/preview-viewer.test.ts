// @vitest-environment jsdom
// The viewer around the previews: tables with tabs by keyboard, text that stays editable, states and both languages.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDoor } from '../src/files/client';
import { view } from '../src/files/viewer';
import { settings } from '../src/settings';
import { b, blobAddresses, book, PNG, zip } from './preview-kit';

blobAddresses();

const files = new Map<string, Uint8Array>(), asked: { id: string; from?: number; length?: number }[] = [];
useDoor({ on: () => () => {}, call: async (op, o: any) => {
  if (op === 'item') { const d = files.get(o.id)!; return { value: { id: o.id, name: o.id, size: d.length, mtime: 0 } }; }
  if (op !== 'read') return { value: undefined };
  asked.push(o); const d = files.get(o.id)!, from = o.from ?? 0;
  return { value: d.slice(from, o.length === undefined ? d.length : from + o.length) };
} });
const item = (name: string, data: Uint8Array, size = data.length) => { files.set(name, data); return { id: name, kind: 'file' as const, name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size, mtime: 0, versions: 1 }; };
const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T & HTMLElement>(q)!;
const until = (q: string) => vi.waitFor(() => { const e = document.querySelector<HTMLElement>(q); if (!e) throw new Error(`no ${q}: ${document.querySelector('.f-stage')?.innerHTML}`); return e; }, { timeout: 10_000 });
const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const shut = async () => { press(document.body, 'Escape'); await vi.waitFor(() => expect(document.querySelector('.f-viewer')).toBeNull()); };
afterEach(async () => { if (document.querySelector('.f-viewer')) await shut(); });

describe('the viewer', () => {
  it('draws a workbook as a table with tabs that arrows move between, and reads nothing as page code', async () => {
    view(item('a.xlsx', book(3)));
    await until('.pv-sheet table');
    expect($('.pv-sheet').textContent).toContain('<img src=x onerror=alert(1)>');
    expect(document.querySelector('.pv-sheet img')).toBeNull();
    const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs().map((t) => t.textContent)).toEqual(['First', '<Second>']);
    press(tabs()[0], 'ArrowRight');
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    await vi.waitFor(() => expect($('.pv-sheet thead')?.textContent).toContain('7'));
    expect($('.f-name').textContent).toBe('a.xlsx');
  });
  it('shows CSV as a table that can still be changed as text', async () => {
    view(item('a.csv', b('name,n\nbun,"1,5"\n')));
    await until('.pv-sheet table');
    expect([...document.querySelectorAll('.pv-sheet td')].map((c) => c.textContent)).toEqual(['bun', '1,5']);
    $('[aria-label="Change the text"]').click();
    expect($<HTMLTextAreaElement>('textarea.f-edit').value).toBe('name,n\nbun,"1,5"\n');
  });
  it('offers no change to a text too large to read whole', async () => {
    view(item('a.txt', new Uint8Array((5 << 20) + 1).fill(97)));
    await until('.pv .f-code');
    expect(document.querySelector('[aria-label="Change the text"]')).toBeNull();
    expect($('.pv-note').textContent).toContain('Only its first');
  });
  it('draws documents and Markdown in a frame that may run and load nothing', async () => {
    view(item('a.md', b('# T\n\n![x](https://example.com/a.png)\n\n<script>alert(1)</script>')));
    const f = await until('iframe.pv-frame') as HTMLIFrameElement;
    expect(f.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(f.srcdoc).toContain("default-src 'none'");
    expect(f.srcdoc).not.toMatch(/example\.com|alert\(1\)/);
  });
  it('gives a drawing as data, so it cannot run', async () => {
    view(item('a.svg', b('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')));
    expect((await until('.f-canvas img')).getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);
  });
  it('shows a picture with the wrong name as the picture it is', async () => {
    view(item('a.dat', PNG));
    expect((await until('.f-canvas img')).getAttribute('src')).toMatch(/^blob:/);
  });
  it('says what is wrong with a damaged file and offers the download', async () => {
    view(item('a.zip', b('this is not a zip file')));
    await until('.f-sound');
    expect($('.f-sound p').textContent).toContain('damaged');
    expect($('.f-sound').textContent).toContain('Download');
  });
  it('lists an archive by reading parts of it', async () => {
    asked.length = 0;
    view(item('b.zip', zip({ 'inside.txt': 'x' })));
    await until('.pv-list table');
    expect(asked.every((o) => o.from !== undefined && o.length !== undefined)).toBe(true);
  });
  it('says so when an iPhone photo needs a program that is not there', async () => {
    view(item('a.heic', b('....ftypheic')));
    (await until('.f-canvas img')).dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect($('.f-sound p').textContent).toContain('desktop app'));
  });
  it('turns it with the computer’s program where there is one', async () => {
    const run = vi.fn(async (o: any) => (o.op === 'conv-status' ? { ok: true, output: '{"mkv":{}}' } : { ok: true, output: '', data: new Uint8Array([1]) }));
    (globalThis as any).materialStorage = { bridge: { run } };
    view(item('a.mkv', b('not really')));
    (await until('video')).dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({ op: 'conv-file', from: 'mkv', to: 'mp4' })));
    await until('video');
    delete (globalThis as any).materialStorage;
  });
  it('offers “Download as…” beside Download', async () => {
    view(item('a.bin', Uint8Array.from([0, 1, 2])));
    expect((await until('[aria-label="Download"]')).nextElementSibling?.getAttribute('aria-label')).toBe('Download as…');
  });
  it('names the parts of a font in the language chosen', async () => {
    settings.set({ language: 'yue' });
    vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
    Object.defineProperty(document, 'fonts', { value: { add: () => {} }, configurable: true });
    const family = [0, 77, 0, 121], out = new Uint8Array(12 + 16 + 18 + family.length), v = new DataView(out.buffer);
    v.setUint32(0, 0x00010000); v.setUint16(4, 1); v.setUint32(12, 0x6e616d65); v.setUint32(20, 28);
    v.setUint16(30, 1); v.setUint16(32, 18); v.setUint16(34, 3); v.setUint16(40, 1); v.setUint16(42, family.length); out.set(family, 46);
    view(item('a.ttf', out));
    expect((await until('.pv-font dt')).textContent).toBe('字型家族');
    vi.unstubAllGlobals(); settings.set({ language: 'en' });
  });
  it('speaks Cantonese', async () => {
    settings.set({ language: 'yue' });
    view(item('a.bin', Uint8Array.from([0, 1, 2])));
    expect((await until('.pv-kind')).textContent).toBe('唔知咩類型嘅資料');
    settings.set({ language: 'en' });
  });
});
