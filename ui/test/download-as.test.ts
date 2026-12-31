// "Download as…", with files made here and a pretend helper process behind the door.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoor } from '../src/files/client';
import { menuFor } from '../src/files/actions';
import { convertOne, downloadAs, fit, FILE_LIMIT, LETTERS_LIMIT } from '../src/files/download-as';
import { settings } from '../src/settings';
import { readFileSync } from 'node:fs';
import { say } from '../src/views/tools/messages';
import { borrow } from '../src/tools/convert/catalog';

vi.mock('../src/bridge', async (real) => ({ ...(await real<object>()), askBridge: async () => (globalThis as any).asked, canAct: () => false }));

const text = (s: string) => new TextEncoder().encode(s);
const stored: Record<string, { name: string; data: Uint8Array; size?: number }> = {
  a: { name: 'fruit.csv', data: text('name,count\napple,2\npear,3\n') },
  b: { name: 'veg.csv', data: text('name,count\nleek,1\n') },
  m: { name: 'note.md', data: text('# Hello\n\nA note.\n') },
  h: { name: 'photo.heic', data: Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99, 0, 0, 0, 0]) },
  big: { name: 'huge.csv', data: text('a\n1\n'), size: FILE_LIMIT + 1 },
  bad: { name: 'broken.json', data: text('{"a":') },
};
const item = (id: string, o = {}) => ({ id, kind: 'file' as const, name: stored[id].name, parent: 'root', trash: false, star: false, color: '', note: '', tags: [], size: stored[id].size ?? stored[id].data.length, mtime: 0, versions: 1, ...o });

let reads: { id: string; length?: number }[] = [];
let saves: { name: string; blob: Blob }[] = [];
let hold: Promise<void> | undefined;

beforeEach(() => {
  settings.set({ look: 'modern', language: 'en' } as never);
  reads = []; saves = []; hold = undefined;
  useDoor({
    on: () => () => {},
    async call(op, o: any) {
      if (op !== 'read') return { value: {} };
      reads.push(o);
      if (!o.length && hold) await hold;
      return { value: stored[o.id].data.slice(0, o.length) };
    },
  });
  URL.createObjectURL = vi.fn((blob: Blob) => { saves.push({ name: '', blob }); return 'blob:made'; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saves[saves.length - 1].name = this.download; });
});
afterEach(() => { useDoor(undefined); delete (globalThis as any).materialStorage; vi.restoreAllMocks(); document.body.innerHTML = ''; });

const sheet = () => document.querySelector<HTMLElement>('.dl-as')!;
// The first conversion loads the converter, which takes a moment on a slow computer.
const says = (s: string) => vi.waitFor(() => expect(sheet().textContent).toContain(s), { timeout: 15_000 });
const button = (label: string) => [...sheet().querySelectorAll<HTMLElement>('button, md-filled-button, md-text-button, md-outlined-button')].find((b) => b.textContent!.trim().endsWith(label))!;
const radio = (id: string) => sheet().querySelector<HTMLInputElement>(`input[name="dl-as-to"][value="${id}"]`)!;
const pickTarget = (id: string) => { radio(id).checked = true; radio(id).dispatchEvent(new Event('change')); };
const read = (b: Blob) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsText(b); });

describe('the menu', () => {
  const entry = (l: any[], where: 'files' | 'bin' = 'files') => menuFor(l, where).find((x) => x.label === 'Download as…');
  it('offers it for one file and for several, in "Take it out"', () => {
    for (const l of [[item('a')], [item('a'), item('b')]]) expect(entry(l)?.group).toBe('Take it out');
  });
  it('leaves it out for a folder and for the bin', () => {
    expect(entry([item('a', { kind: 'folder' })])).toBeUndefined();
    expect(entry([item('a')], 'bin')).toBeUndefined();
  });
});

describe('the sheet', () => {
  it('says what the file is, groups the kinds, converts and saves', async () => {
    downloadAs([item('a')]);
    await says('Now: CSV');
    expect([...sheet().querySelectorAll('.dl-as-group legend')].map((x) => x.textContent)).toEqual(['Tables and data', 'Bytes as letters']);
    pickTarget('json');
    button('Convert').click();
    await says('Saved to your downloads.');
    expect(saves.map((x) => x.name)).toEqual(['fruit.json']);
    expect(JSON.parse(await read(saves[0].blob))).toEqual([{ name: 'apple', count: '2' }, { name: 'pear', count: '3' }].map((x) => expect.objectContaining({ name: x.name })));
    // Looked at by its start first, then read whole.
    expect(reads).toEqual([{ id: 'a', length: 4096 }, { id: 'a' }]);
  });

  it('converts several of one kind one after another', async () => {
    downloadAs([item('a'), item('b')]);
    await says('2 files');
    pickTarget('tsv');
    button('Convert 2 files').click();
    await says('Saved to your downloads.');
    expect(saves.map((x) => x.name)).toEqual(['fruit.tsv', 'veg.tsv']);
    expect(reads.filter((x) => !x.length).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('takes one kind at a time when the kinds differ', async () => {
    downloadAs([item('a'), item('b'), item('m')]);
    await says('These are different kinds');
    expect(sheet().textContent).toContain('Now: CSV');
    const md = sheet().querySelectorAll<HTMLInputElement>('input[name="dl-as-from"]')[1];
    md.dispatchEvent(new Event('change'));
    await says('Now: Markdown');
    pickTarget('html');
    button('Convert').click();
    await says('Saved to your downloads.');
    expect(saves.map((x) => x.name)).toEqual(['note.html']);
  });

  it('says so when a kind has no conversion', async () => {
    downloadAs([item('h')]);
    await says('There is no conversion for iPhone photo here. It needs libheif');
    expect(sheet().querySelector('input[type="radio"]')).toBeNull();
  });

  it('refuses a file over the limit without reading it', async () => {
    downloadAs([item('big')]);
    await says('Over the 200 MB limit');
    expect(reads).toEqual([]);
    expect(button('Convert')).toBeUndefined();
  });

  it('says why a damaged file failed and saves nothing', async () => {
    downloadAs([item('bad')]);
    await says('Now: JSON');
    pickTarget('yaml');
    button('Convert').click();
    await says('Nothing was saved.');
    expect(sheet().querySelector('.dl-as-done .f-wrong')!.textContent).toBeTruthy();
    expect(saves).toEqual([]);
  });

  it('saves nothing after Cancel', async () => {
    let go!: () => void;
    hold = new Promise((ok) => { go = ok; });
    downloadAs([item('a'), item('b')]);
    await says('2 files');
    button('Convert 2 files').click();
    await says('Converting 1 of 2');
    expect(sheet().querySelector('progress')).toBeTruthy();
    button('Cancel').click();
    await says('Stopped. 0 saved before that.');
    go();
    await new Promise((r) => setTimeout(r, 30));
    expect(saves).toEqual([]);
    expect(reads.filter((x) => !x.length)).toHaveLength(1);
  });

  it('writes into the folder for saved files where the desktop app can, and shows it', async () => {
    const saveMade = vi.fn(async (name: string, _bytes: Uint8Array) => `/saved/${name}`), show = vi.fn();
    (globalThis as any).materialStorage = { storage: { saveMade, show } };
    downloadAs([item('m')]);
    await says('Now: Markdown');
    pickTarget('text');
    button('Convert').click();
    await says('Saved in your folder for saved files.');
    expect(saveMade.mock.calls[0][0]).toBe('note.txt');
    expect(new TextDecoder().decode(saveMade.mock.calls[0][1])).toContain('A note.');
    expect(saves).toEqual([]);
    button('Show it').click();
    expect(show).toHaveBeenCalledWith('/saved/note.txt');
  });

  it('says nothing was saved when the phone\'s save window was called off', async () => {
    Blob.prototype.arrayBuffer ??= async function () { return new ArrayBuffer(this.size); };
    (globalThis as any).Capacitor = { isNativePlatform: () => true, nativePromise: async (_p: string, what: string) => (what === 'save' ? { saved: false } : {}) };
    try {
      downloadAs([item('a')]);
      await says('Now: CSV');
      pickTarget('tsv');
      button('Convert').click();
      await says('Nothing was saved.');
      expect(sheet().textContent).not.toContain('Handed to this phone.');
      expect(sheet().querySelector('.dl-as-done')!.textContent).toContain('Not saved.');
      expect(sheet().querySelector('.dl-as-done')!.textContent).not.toContain('check_circle');
    } finally { delete (globalThis as any).Capacitor; }
  });

  it('closes on Escape and is in Cantonese when that is the language', async () => {
    settings.set({ language: 'yue' } as never);
    downloadAs([item('a')]);
    await says('而家');
    expect(sheet().querySelector('h2')!.textContent).toBe('下載做…');
    expect(sheet().textContent).toContain('會冇咗乜');
    sheet().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.dl-as')).toBeNull();
  });
});

describe('what goes wrong is said in the chosen language', () => {
  const run = async (language: string, door: () => Promise<any>) => {
    settings.set({ language } as never);
    useDoor({ on: () => () => {}, call: door });
    downloadAs([item('a')]);
    await vi.waitFor(() => expect(sheet().querySelector('.dl-as-left .f-wrong')).toBeTruthy());
    return sheet().querySelector('.dl-as-left .f-wrong')!.textContent!;
  };
  it('has Cantonese for every message the sheet throws itself', async () => {
    settings.set({ language: 'yue' } as never);
    const thrown = [...readFileSync('src/files/download-as.ts', 'utf8').matchAll(/new Error\((['`])(.*?)\1\)/g)].map((x) => x[2].replace('${mime.slice(6).toUpperCase()}', 'WEBP'));
    expect(thrown).toContain('Written as letters, the limit is 50 MB.');
    for (const m of [...thrown, 'The file could not be saved.']) expect(say(m), m).toMatch(/[\u4e00-\u9fff]/);
  });
  it('says why a stored file could not be read in Cantonese', async () => {
    expect(await run('yue', async () => ({ failed: { message: 'The ZIP file is damaged.' } }))).toBe('個 ZIP 檔壞咗。');
  });
  it('says what a borrowed program answered once, not twice, with both languages on', async () => {
    settings.set({ language: 'both' } as never);
    borrow({ heic: { to: ['png'] } });
    (globalThis as any).asked = { ok: false, error: 'It broke.', errorZh: '壞咗。' };
    downloadAs([item('h')]);
    await vi.waitFor(() => expect(radio('png')).toBeTruthy(), { timeout: 15_000 });
    pickTarget('png');
    [...sheet().querySelectorAll<HTMLElement>('.actions md-filled-button, .actions button')].at(-1)!.click();
    await vi.waitFor(() => expect(sheet().querySelector('.dl-as-done .f-wrong')).toBeTruthy());
    expect(sheet().querySelector('.dl-as-done .f-wrong')!.textContent!.trim()).toBe('It broke. · 壞咗。');
  });
});

describe('the conversion itself', () => {
  it('keeps the limit for writing bytes as letters', async () => {
    await expect(convertOne(new Uint8Array(LETTERS_LIMIT + 1), 'x.bin', 'binary', 'hex')).rejects.toThrow('50 MB');
  });
  it('shrinks a picture by its longer side and never grows one', () => {
    expect(fit(4000, 3000, 1280)).toEqual([1280, 960]);
    expect(fit(300, 200, 640)).toEqual([300, 200]);
    expect(fit(300, 200, 0)).toEqual([300, 200]);
  });
  it('draws a picture at the chosen size and quality', async () => {
    vi.stubGlobal('Image', class { naturalWidth = 2000; naturalHeight = 1000; onload?: () => void; set src(_: string) { queueMicrotask(() => this.onload?.()); } });
    const drawn: unknown[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect() {}, drawImage: (_i: unknown, _x: number, _y: number, w: number, h: number) => { drawn.push([w, h]); } } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type, quality) => { drawn.push([type, quality]); done({ type, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } as Blob); });
    const out = await convertOne(new Uint8Array([9]), 'shot.png', 'png', 'jpeg', { quality: 0.6, longest: 640 });
    expect(out.name).toBe('shot.jpg');
    expect(drawn).toEqual([[640, 320], ['image/jpeg', 0.6]]);
    vi.unstubAllGlobals();
  });
});
