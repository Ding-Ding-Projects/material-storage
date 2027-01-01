// Everything that takes longer than a moment: files going in, coming out, being checked. Each kind of
// work has its own line, so one never waits for another kind, and each piece can be paused and stopped.
export class Stopped extends Error { constructor() { super('Stopped.'); this.name = 'Stopped'; this.code = 'stopped'; } }

export function createWork({ emit = () => {}, now = Date.now, keep = 60, side = 2, mark = '' } = {}) {
  const all = new Map(), lines = new Map(); let n = 0, told = 0, timer;
  const show = (w) => ({ id: w.id, kind: w.kind, title: w.title, detail: w.detail, state: w.state, done: w.done, total: w.total, unit: w.unit, items: w.items, item: w.item, error: w.error, code: w.code, started: w.started, ended: w.ended, more: w.more, speed: w.speed });
  const list = () => [...all.values()].map(show);
  function tell(soon) { if (soon && now() - told < 200) { timer ??= setTimeout(() => { timer = undefined; tell(); }, 200); timer.unref?.(); return; } told = now(); emit(list()); }
  function next(kind) {
    const l = lines.get(kind); if (!l) return;
    while (l.on < side && l.wait.length) { const w = l.wait.shift(); if (w.state !== 'waiting') continue; l.on++; void go(w).finally(() => { l.on--; next(kind); }); }
  }
  async function go(w) {
    w.state = 'running'; w.started = now(); tell();
    try { w.result = await w.run(w.hand); w.state = 'done'; if (w.total) w.done = w.total; }
    catch (e) { const s = w.stop.signal.aborted || e instanceof Stopped; w.state = s ? 'stopped' : 'failed'; if (!s) { w.error = e?.message ?? String(e); w.code = e?.code; } w.thrown = s ? new Stopped() : e; }
    w.ended = now(); w.finish(); tell();
    const old = [...all.values()].filter((x) => x.ended).sort((a, b) => a.ended - b.ended); for (const x of old.slice(0, Math.max(0, old.length - keep))) all.delete(x.id);
  }
  return {
    list,
    /** Gives { id, ended }: `ended` settles when the work does. */
    start(kind, title, run, more = {}) {
      const w = { id: `${mark}w${++n}`, kind, title, run, state: 'waiting', done: 0, total: 0, unit: 'bytes', ...more, stop: new AbortController() };
      let at = 0, from = 0;
      w.ended2 = new Promise((ok) => { w.finish = ok; });
      w.hand = {
        id: w.id, signal: w.stop.signal,
        /** Says how far it is. Waits here while the work is paused. */
        async step(o = {}) {
          w.stop.signal.throwIfAborted(); Object.assign(w, o);
          const t = now(); if (!at) { at = t; from = w.done; } else if (t - at > 1500) { w.speed = Math.max(0, Math.round((w.done - from) / ((t - at) / 1000))); at = t; from = w.done; }
          tell(true);
          if (w.held) { w.state = 'paused'; w.speed = undefined; tell(); await w.held.promise; at = 0; w.stop.signal.throwIfAborted(); w.state = 'running'; tell(); }
        },
      };
      all.set(w.id, w); if (!lines.has(kind)) lines.set(kind, { on: 0, wait: [] }); lines.get(kind).wait.push(w); tell(); queueMicrotask(() => next(kind));
      return { id: w.id, ended: w.ended2.then(() => { if (w.thrown) throw w.thrown; return w.result; }) };
    },
    pause(id) { const w = all.get(id); if (!w || w.held || w.ended) return; let go; const promise = new Promise((ok) => { go = ok; }); w.held = { promise, go }; if (w.state === 'waiting') w.state = 'paused'; tell(); },
    resume(id) { const w = all.get(id), h = w?.held; if (!h) return; w.held = undefined; h.go(); if (w.state === 'paused' && !w.started) { w.state = 'waiting'; lines.get(w.kind).wait.push(w); next(w.kind); } tell(); },
    stop(id) { const w = all.get(id); if (!w || w.ended) return; w.stop.abort(new Stopped()); w.held?.go(); w.held = undefined; if (!w.started) { w.state = 'stopped'; w.ended = now(); w.thrown = new Stopped(); w.finish(); } tell(); },
    /** Next in its line. */
    first(id) { const w = all.get(id), l = lines.get(w?.kind)?.wait, i = l?.indexOf(w) ?? -1; if (i > 0) { l.splice(i, 1); l.unshift(w); tell(); } },
    clear() { for (const [id, w] of all) if (w.ended) all.delete(id); tell(); },
    busy: () => [...all.values()].some((w) => !w.ended && w.state !== 'paused'),
    /** When everything that was stopped has really ended. */
    settled: () => Promise.all([...all.values()].filter((w) => !w.ended).map((w) => w.ended2)),
    stopAll() { for (const id of [...all.keys()]) this.stop(id); },
  };
}
