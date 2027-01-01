// A large workbook takes seconds to write. Here it is written a little at a time, so that the page can take in typing in
// between, and the package is packed in a worker. What is written has to be a picture of the workbook that no longer changes.
import { Entries, writePackage } from './package';

/** How long the page is kept at once, in milliseconds. */
const STRETCH = 12;
/** A package of fewer bytes than this is packed sooner than a worker starts. */
const SMALL = 400_000;
/** A page that is out of sight may be closed at any time, so there nothing is put off. */
const hurry = () => typeof document === 'undefined' || document.hidden;

/** Lets everything that waits have its turn. A timer would be held back by the browser. */
const pause = () => new Promise<void>((go) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); go(); };
  port2.postMessage(0);
});

export async function slowly(work: Generator<void, Entries>): Promise<Uint8Array> {
  for (let from = performance.now(); ;) {
    const step = work.next();
    if (step.done) return pack(step.value);
    if (performance.now() - from < STRETCH || hurry()) continue;
    await pause();
    from = performance.now();
  }
}

export function pack(files: Entries): Promise<Uint8Array> | Uint8Array {
  const size = Object.values(files).reduce((n, x) => n + x.length, 0);
  if (size < SMALL || typeof Worker === 'undefined' || hurry()) return writePackage(files);
  return new Promise<Uint8Array>((done) => {
    const worker = new Worker(new URL('./pack-worker.ts', import.meta.url), { type: 'module' });
    const end = (bytes: Uint8Array) => { worker.terminate(); done(bytes); };
    worker.onmessage = (e: MessageEvent<Uint8Array | null>) => end(e.data ?? writePackage(files));
    // Without the worker it is still written, only not beside the page.
    worker.onerror = () => end(writePackage(files));
    worker.postMessage(files);
  });
}
