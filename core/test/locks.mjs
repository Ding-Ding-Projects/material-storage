// The browsers the app runs in have locks between windows (navigator.locks). Node got them only in version 24, and the
// builds use 22, so a test that plays two windows brings them along. Where Node has its own, those are used.
if (!globalThis.navigator?.locks) {
  const line = new Map(), held = new Set();
  const locks = {
    request(name, ...a) {
      const work = a.at(-1), mode = a.length > 1 ? a[0].mode ?? 'exclusive' : 'exclusive';
      const run = async () => { const lock = { name, mode, clientId: 'node' }; held.add(lock); try { return await work(lock); } finally { held.delete(lock); } };
      if (mode === 'shared') return run(); // the tests never mix the two kinds under one name
      const r = (line.get(name) ?? Promise.resolve()).then(run);
      line.set(name, r.catch(() => {}));
      return r;
    },
    query: async () => ({ held: [...held], pending: [] }),
  };
  if (globalThis.navigator) Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true });
  else Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true });
}
