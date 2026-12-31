// Runs one regular expression in a worker with a time limit. A pattern that backtracks for too long
// is stopped by ending the worker, so the page never freezes.
import type { RegexAnswer, RegexJob } from './engine';

export const TIME_LIMIT_MS = 500;
export const TOO_SLOW = 'This pattern took too long and was stopped. Try a simpler one.';
export const NO_WORKER = 'Regular expression search is not available here because background workers are blocked. Plain text search still works.';

export interface WorkerLike { postMessage(job: RegexJob): void; terminate(): void; onmessage: ((e: { data: RegexAnswer }) => void) | null; onerror: ((e: unknown) => void) | null }
export type WorkerFactory = () => Promise<WorkerLike>;

const browserWorker: WorkerFactory = async () => {
  if (typeof Worker === 'undefined') throw new Error('no worker');
  // A file of its own, since the app's page policy allows no worker made from text.
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
};

export async function runWithLimit(job: RegexJob, factory: WorkerFactory = browserWorker, limit = TIME_LIMIT_MS): Promise<RegexAnswer> {
  const failed = (error: string): RegexAnswer => ({ matches: job.texts.map(() => null), error });
  let worker: WorkerLike;
  try {
    worker = await factory();
  } catch {
    return failed(NO_WORKER);
  }
  return new Promise((resolve) => {
    const done = (a: RegexAnswer) => { clearTimeout(timer); worker.terminate(); resolve(a); };
    const timer = setTimeout(() => done(failed(TOO_SLOW)), limit);
    worker.onmessage = (e) => done(e.data);
    worker.onerror = () => done(failed(NO_WORKER));
    worker.postMessage(job);
  });
}
