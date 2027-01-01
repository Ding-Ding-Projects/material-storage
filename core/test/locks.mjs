// The browsers the app runs in have locks between windows (navigator.locks). Node got them only in version 24, and the
// builds use 22, so a test that plays two windows brings them along. Where Node has its own, those are used.
if (!globalThis.navigator?.locks) {
  const line = new Map(), held = new Map();
  const locks = {
    request(name, work) {
      const run = async () => { const lock = { name, mode: 'exclusive' }; held.set(name, lock); try { return await work(lock); } finally { held.delete(name); } };
      const r = (line.get(name) ?? Promise.resolve()).then(run);
      line.set(name, r.catch(() => {}));
      return r;
    },
    query: async () => ({ held: [...held.values()], pending: [] }),
  };
  if (globalThis.navigator) Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true });
  else Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true });
}
