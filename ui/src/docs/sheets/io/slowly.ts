// A large workbook takes seconds to write. Here it is written a little at a time, so that the page can take in typing in
// between, and the package is packed in a worker. What is written has to be a picture of the workbook that no longer changes.
import { Entries, writePackage } from './package';
import { Steps, bit, hurry } from '../steps';

/** A package of fewer bytes than this is packed sooner than a worker starts. */
const SMALL = 400_000;
export const slowly = async (work: Steps<Entries>): Promise<Uint8Array> => pack(await bit(work));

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
