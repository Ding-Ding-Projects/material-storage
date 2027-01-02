// Storage places that several drives of one account use together. Each is opened once: what one drive sent there the others
// know too, they never send at the same moment, and the list of what lies there is not fetched again for each of them.
const KEEP = 30_000;

export function createPool({ now = Date.now } = {}) {
  const all = new Map(), lanes = new Map(); let turn = 0;
  function view(e, me = ++turn) {
    const raw = e.raw, v = Object.create(raw);
    const inLine = (f, signal) => { const r = e.line.then(() => { signal?.throwIfAborted(); return f(); }); e.line = r.catch(() => {}); return r; };
    const one = (n) => { if (typeof raw[n] === 'function') v[n] = (...a) => inLine(() => raw[n](...a), a.at(-1)?.signal); };
    for (const n of ['putShared', 'writeRecord', 'settle', 'dress', 'introduce', 'look', 'home', 'finish']) one(n);
    if (typeof raw.without === 'function') v.without = (...a) => inLine(async () => { try { return await raw.without(...a); } finally { e.list = null; } }, a.at(-1)?.signal);
    v.put = (n, b, o) => inLine(async () => { await raw.put(n, b, o); e.list?.set(n, b.length); }, o?.signal);
    v.remove = async (n, o) => { const r = await raw.remove(n, o); if (r !== false) e.list?.delete(n); return r; };
    /** A drive that asks again gets a new answer. One that did not see the last answer yet gets that, if it is not old. */
    v.list = async (o) => {
      if (e.list && !e.saw.has(me) && e.at > now() - KEEP) { e.saw.add(me); return new Map(e.list); }
      if (e.asking && !e.asking.by.has(me)) { e.asking.by.add(me); try { return new Map(await e.asking.list); } catch (x) { if (!o?.signal?.aborted && x?.name !== 'AbortError' && x?.name !== 'Stopped') throw x; } o?.signal?.throwIfAborted(); }
      const a = { by: new Set([me]), list: raw.list(o) }; e.asking = a; a.list.catch(() => {});
      try { const l = await a.list; e.list = new Map(l); e.at = now(); e.saw = a.by; return new Map(l); } finally { if (e.asking === a) e.asking = null; }
    };
    return v;
  }
  return {
    /** The place under this key for one drive (`who`), made when it is asked for the first time. null when it cannot be reached from here. */
    get(key, make, who) { let e = all.get(key); if (!e) { const raw = make(); if (!raw) return null; e = { raw, line: Promise.resolve(), list: null, at: 0, saw: new Set(), asking: null }; all.set(key, e); } return view(e, who); },
    /** Requests to one service for one person keep one pace, however many repositories they have there. */
    lane(key) { if (!lanes.has(key)) lanes.set(key, { next: 0, pausedUntil: 0 }); return lanes.get(key); },
    clear() { all.clear(); lanes.clear(); },
  };
}
