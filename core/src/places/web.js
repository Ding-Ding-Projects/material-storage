// What GitHub and Docker Hub have in common: a request with a time limit, a pace, and refusals turned
// into words. A place that asks for a pause gets one.
import { PlaceError } from './memory.js';

export function talker({ who, fetch, now = Date.now, wait = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true }); }), gap = 0, lane = { next: 0, pausedUntil: 0 } }) {
  return {
    pausedUntil: () => lane.pausedUntil,
    /** Waits for its turn before something new is made there. */
    async pace(signal) { const at = Math.max(lane.next, now()); lane.next = at + gap; if (at > now()) await wait(at - now(), signal); },
    async ask(url, { signal, ms = 60_000, ok = [], ...o } = {}) {
      if (lane.pausedUntil > now()) throw new PlaceError(`${who} asked for a pause.`, { again: true, until: lane.pausedUntil });
      const late = AbortSignal.timeout(ms); let res;
      try { res = await fetch(url, { ...o, signal: signal ? AbortSignal.any([signal, late]) : late }); }
      catch (e) { if (signal?.aborted) throw signal.reason; throw new PlaceError(`${who} could not be reached. Check the connection.`, { again: true, code: 'reach', cause: e }); }
      if (res.ok || ok.includes(res.status)) return res;
      const h = (n) => res.headers.get(n), after = Number(h('retry-after')), reset = h('x-ratelimit-remaining') === '0' || h('ratelimit-remaining')?.startsWith('0') ? Number(h('x-ratelimit-reset') ?? 0) * 1000 : 0, said = await res.text().catch(() => '');
      if (res.status === 429 || (res.status === 403 && (after || reset || /rate limit|abuse/i.test(said)))) { lane.pausedUntil = after ? now() + after * 1000 : reset > now() ? reset : now() + 60_000; throw new PlaceError(`${who} asked for a pause.`, { again: true, until: lane.pausedUntil }); }
      if (res.status === 401) throw new PlaceError(`${who} does not accept this sign-in any more. Connect it again.`, { signIn: true, status: 401 });
      if (res.status === 403) throw new PlaceError(`This sign-in may not do that at ${who}.`, { signIn: true, status: 403, said: said.slice(0, 300) });
      if (res.status === 404) throw new PlaceError(`${who} has nothing there.`, { missing: true, status: 404 });
      if (res.status >= 500) throw new PlaceError(`${who} has a problem of its own right now.`, { again: true, status: res.status });
      throw new PlaceError(`${who} did not accept that.`, { status: res.status, said: said.slice(0, 300) });
    },
  };
}
