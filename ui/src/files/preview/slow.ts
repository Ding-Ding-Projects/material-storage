// Some of what a preview needs is done by libraries whose running time cannot be bounded from outside:
// Markdown, code colouring, the document readers and the XML inside sheets and slides. A hostile file can
// keep them busy for hours, so each runs in a worker that is ended when its time is up.
import { tp } from '../../i18n';
import type { Answer, Job, Part } from './slow-jobs';
import { again, damaged, Src } from './source';

export interface WorkerLike { postMessage(message: Job | Part): void; terminate(): void; onmessage: ((e: { data: Answer }) => void) | null; onerror: ((e: unknown) => void) | null }
const browserWorker = (): WorkerLike | undefined => (typeof Worker === 'undefined' ? undefined : (new Worker(new URL('./slow-worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike));

export class TooLong extends Error {}

/** `file` is what a job that reads a file as it goes is given the parts of. Whatever goes wrong in such a
 *  job is told as one of the app's own reasons; what goes wrong in reading the file itself is passed on. */
export async function slow<T = string>(job: Job, limit: number, make: () => WorkerLike | undefined = browserWorker, file?: Src): Promise<T> {
  const told = (e: { why?: Parameters<typeof again>[0]; most?: number }) => (e.why ? again(e.why, e.most) : damaged());
  const worker = make();
  // Tests only: every browser the app runs in has workers.
  if (!worker) {
    let unread: unknown;
    const read = file && ((from: number, length: number) => file.read(from, length).catch((e) => { throw (unread = e); }));
    return (await import('./slow-jobs')).run(job, read).catch((e) => { throw !file || e === unread ? e : told(e); }) as Promise<T>;
  }
  return new Promise<T>((resolve, reject) => {
    // Only the worker's own time counts: while it waits for a part of the file, the clock stands.
    let left = limit, since = 0, waiting = 0, over = false, timer: ReturnType<typeof setTimeout>;
    const end = () => { over = true; clearTimeout(timer); worker.terminate(); };
    const clock = () => { since = Date.now(); timer = setTimeout(() => { end(); reject(new TooLong(tp('This file takes too long to draw, so it was stopped.', '呢個檔畫得太耐，停咗手。'))); }, left); };
    const give = async ({ id, from, length }: NonNullable<Answer['read']>) => {
      if (!waiting++) { clearTimeout(timer); left -= Date.now() - since; }
      try {
        // A copy of just these bytes: what was read may be a small view of something large.
        const bytes = new Uint8Array(await file!.read(from, length));
        if (over) return;
        worker.postMessage({ id, bytes });
        if (!--waiting) clock();
      } catch (e) { end(); reject(e); }
    };
    worker.onmessage = ({ data }) => {
      if (data.read) { void give(data.read); return; }
      end();
      if (data.error === undefined) resolve(data.value as T); else reject(file || data.why ? told(data) : new Error(data.error));
    };
    worker.onerror = () => { end(); reject(file ? damaged() : new Error('The background work stopped.')); };
    clock();
    worker.postMessage(job);
  });
}
