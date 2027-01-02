// Work that can be stopped between two steps, so that the same code runs in one go or a little at a time.

/** Work that lets go of the page at every yield, and gives back what it made. */
export type Steps<T> = Generator<void, T>;

/** All of it at once. */
export function finish<T>(work: Steps<T>): T {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

/** How long the page is kept at once, in milliseconds. */
const STRETCH = 12;
/** A page that is out of sight may be closed at any time, so there nothing is put off. */
export const hurry = () => typeof document === 'undefined' || document.hidden;

/** Lets everything that waits have its turn. A timer would be held back by the browser. */
const pause = () => new Promise<void>((go) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); go(); };
  port2.postMessage(0);
});

/** A little at a time, so that the page can take in what is done on it in between. */
export async function bit<T>(work: Steps<T>): Promise<T> {
  for (let from = performance.now(); ;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - from < STRETCH || hurry()) continue;
    await pause();
    from = performance.now();
  }
}
