// @vitest-environment jsdom
// A save or a share that was called off is never told as saved.
import { afterEach, describe, expect, it, vi } from 'vitest';

const made: FakeWorker[] = [];
class FakeWorker {
  said: any[] = []; onmessage?: (e: MessageEvent) => void; onerror?: unknown;
  constructor() { made.push(this); }
  postMessage(m: any) { this.said.push(m); }
}
vi.mock('../src/files/storage-worker?worker', () => ({ default: FakeWorker }));

import { saved, saveMade } from '../src/files/save';
import { open } from '../src/files/worker-door';

// jsdom's Blob has no arrayBuffer(), which every browser has.
Blob.prototype.arrayBuffer ??= async function () { return new ArrayBuffer(this.size); };

const phone = (answers: Record<string, unknown>) => { (globalThis as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', nativePromise: async (_p: string, what: string) => answers[what] ?? {} }; };
afterEach(() => { delete (globalThis as any).Capacitor; delete (navigator as any).share; delete (navigator as any).canShare; document.body.innerHTML = ''; });

describe('on a phone', () => {
  it('a save that was called off keeps nothing', async () => {
    phone({ save: { saved: false } });
    expect(await saveMade('a.txt', new Uint8Array([1]))).toBeNull();
    expect(await saved({ name: 'a.txt', blob: new Blob(['a']) })).toBe(false);
  });
  it('a finished save and a finished share count', async () => {
    phone({ save: { saved: true }, share: {} });
    expect(await saveMade('a.txt', new Uint8Array([1]))).toEqual({ how: 'phone' });
    expect(await saved({ name: 'a.txt', blob: new Blob(['a']), to: { share: true } })).toBe(true);
  });
  it('a share sheet that says it was closed does not count', async () => {
    phone({ share: { shared: false } });
    expect(await saved({ name: 'a.txt', blob: new Blob(['a']), to: { share: true } })).toBe(false);
  });
});

describe('in a browser', () => {
  it('Cancel in the Share question does not count', async () => {
    Object.assign(navigator, { canShare: () => true, share: async () => {} });
    const done = saved({ name: 'a.txt', blob: new Blob(['a']), to: { share: true } });
    const box = await vi.waitFor(() => { const d = document.querySelector<HTMLElement & { returnValue?: string }>('md-dialog'); expect(d).toBeTruthy(); return d!; }, { timeout: 15_000 });
    box.returnValue = 'no'; box.dispatchEvent(new Event('closed'));
    expect(await done).toBe(false);
  });
});

describe('the worker asks the page to save', () => {
  it('and hears whether it was saved', async () => {
    phone({ save: { saved: false }, about: {} });
    await open();
    const w = made.at(-1)!;
    w.onmessage!({ data: { need: 7, op: 'save', o: { name: 'a.txt', blob: new Blob(['a']) } } } as MessageEvent);
    await vi.waitFor(() => expect(w.said).toContainEqual({ answer: 7, value: false }));
  });
  it('through the same question in the worker', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/files/storage-worker.ts', 'utf8')).toContain("need('save', file)");
  });
});
