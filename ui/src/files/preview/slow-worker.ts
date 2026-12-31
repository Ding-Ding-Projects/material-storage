import { Job, run } from './slow-jobs';

self.onmessage = (e: MessageEvent<Job>) => void run(e.data).then(
  (value) => (self as unknown as Worker).postMessage({ value }),
  (error) => (self as unknown as Worker).postMessage({ error: String((error as Error)?.message ?? error) }),
);
