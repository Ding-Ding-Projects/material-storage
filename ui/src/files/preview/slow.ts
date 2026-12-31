// Some of what a preview needs is done by libraries whose running time cannot be bounded from outside:
// Markdown, code colouring and the document readers. A hostile file can keep them busy for hours, so each
// runs in a worker that is ended when its time is up.
import { tp } from '../../i18n';
import type { Job } from './slow-jobs';

export interface WorkerLike { postMessage(job: Job): void; terminate(): void; onmessage: ((e: { data: { value?: string; error?: string } }) => void) | null; onerror: ((e: unknown) => void) | null }
const browserWorker = (): WorkerLike | undefined => (typeof Worker === 'undefined' ? undefined : (new Worker(new URL('./slow-worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike));

export class TooLong extends Error {}

export async function slow(job: Job, limit: number, make: () => WorkerLike | undefined = browserWorker): Promise<string> {
  const worker = make();
  // Tests only: every browser the app runs in has workers.
  if (!worker) return (await import('./slow-jobs')).run(job);
  return new Promise((resolve, reject) => {
    const end = () => { clearTimeout(timer); worker.terminate(); };
    const timer = setTimeout(() => { end(); reject(new TooLong(tp('This file takes too long to draw, so it was stopped.', '呢個檔畫得太耐，停咗手。'))); }, limit);
    worker.onmessage = (e) => { end(); if (e.data.error === undefined) resolve(e.data.value!); else reject(new Error(e.data.error)); };
    worker.onerror = () => { end(); reject(new Error('The background work stopped.')); };
    worker.postMessage(job);
  });
}
