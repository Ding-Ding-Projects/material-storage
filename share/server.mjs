// Hands out one share and nothing else: the page, the locked parts, and orders. It never has the key, so it can
// neither read a file nor make a zip; both happen in the visitor's browser. The same code runs inside the app and
// alone in a small container, where it needs only Node.
//
//   have(name)        -> size of a part that lies here, or undefined
//   whole             -> parts are made when they are asked for, anew each time, so they only go out whole
//   read(name, a, b)  -> its bytes, or a stream of them
//   far               -> Map name -> { size, from: [{ url } | { registry, repo, digest }] }, parts that lie at a public place
//   store             -> { room, has, put(name, stream, size), read, drop } where parts of orders are kept meanwhile
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createGrandma, RULES } from './grandma.mjs';

const NAME = /^s[a-z2-7]{26}$|^p[a-z2-7]{26}$/, ORDER = /^[a-z0-9]{32}$/;
const MOST_ORDERS = 1000, AT_ONCE = 3, ASKS = 12, KEEP = 6 * 3_600_000, EXTRA = 15 * 60_000, MAKERS = 3, TIMES = 3, WAIT = [1000, 2000, 5000, 10_000, 20_000, 30_000];

/** Who asks. The server listens only to the tunnel beside it, and Cloudflare writes this header itself, over whatever a visitor sent. Kept as a mixed-up mark in memory, never on disk. */
export const visitor = (req) => { const a = String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? ''); return a.includes(':') && !a.includes('.') ? a.split(':').slice(0, 4).join(':') : a; };
export function createShareServer({ page, list, have, read, far = new Map(), store, until, now = Date.now, fetch = globalThis.fetch, saved, save = () => {}, onEnd = () => {}, speed = 0, cores = 0, cooks = 3, ahead = false, whole = false, who = visitor, rules = RULES, work = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; } }) {
  const packed = gzipSync(page, { level: 9 }); page = Buffer.from(page);
  const secret = saved?.secret ? Buffer.from(saved.secret, 'base64url') : randomBytes(24), grandma = createGrandma({ now, rules, secret, saved: saved?.grandma }), late = monitorEventLoopDelay({ resolution: 20 }); late.enable();
  const orders = new Map(saved?.orders ?? []), asks = new Map(saved?.asks ?? []), running = new Set(); let end = until, chosen = saved?.chosen ?? until, closed = false, busy = 0, trouble = null, timer, cooking = 0, rest = 0;
  const known = (n) => NAME.test(n) && (have(n) !== undefined || far.has(n));
  const warm = (n) => ahead && !whole && far.has(n) && have(n) === undefined, wanted = () => new Set([...orders.values()].flatMap((o) => o.parts));
  const here = (n) => have(n) !== undefined || !!store?.has(n), sizeOf = (n) => have(n) ?? far.get(n)?.size ?? 0;
  const over = () => closed || now() >= end;
  const keep = () => save({ until: end, chosen, orders: [...orders], asks: [...asks], grandma: grandma.save(), secret: secret.toString('base64url') });

  /** An order from before the chosen end keeps the share open until it is all there, while it is collected here and while its parts are fetched. Each part counts only a few times, and orders from after that end do not count, so it cannot go on for ever. */
  const taken = new WeakMap();
  function stays(o, name) {
    const t = now(); if (closed || t >= Math.min(end, o.until) || o.made >= chosen || Math.min(end, o.until) - t >= EXTRA) return;
    const m = taken.get(o) ?? taken.set(o, new Map()).get(o), n = (m.get(name) ?? 0) + 1; m.set(name, n); if (n > TIMES) return;
    o.until = Math.max(o.until, t + EXTRA); end = Math.max(end, t + EXTRA); keep();
  }

  // ---- Fetching from public places ----
  const passes = new Map();
  async function docker(f, headers, signal) {
    // At Quay.io a part lies inside a small archive, always the same way in.
    if (f.skip) { const r = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? ''), a = r ? Number(r[1]) : 0, b = r ? Number(r[2]) : f.size - 1; headers = { ...headers, range: `bytes=${a + f.skip}-${b + f.skip}` }; }
    for (let turn = 0; ; turn++) {
      const pass = passes.get(f.repo), res = await fetch(`${f.registry}/v2/${f.repo}/blobs/sha256:${f.digest}`, { headers: { ...headers, ...(pass ? { authorization: `Bearer ${pass}` } : {}) }, signal, redirect: 'follow' });
      if (res.status !== 401 || turn) return res; await res.body?.cancel();
      const m = Object.fromEntries([...String(res.headers.get('www-authenticate')).matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]])), u = new URL(m.realm); if (u.protocol !== 'https:' && f.registry.startsWith('https:')) return res;
      u.searchParams.set('service', m.service ?? ''); u.searchParams.set('scope', `repository:${f.repo}:pull`); const o = await (await fetch(u, { signal })).json(); passes.set(f.repo, o.token ?? o.access_token);
    }
  }
  /** One part from wherever it lies, first place first. GitHub comes before Docker Hub; a place that asks for a rest gets it. */
  async function open(name, headers, signal) {
    let last; for (const f of far.get(name)?.from ?? []) try {
      const res = f.url ? await fetch(f.url, { headers, signal, redirect: 'follow' }) : await docker(f, headers, signal); if (res.ok) return res;
      last = Object.assign(new Error(`${f.url ? 'GitHub' : f.skip ? 'Quay.io' : 'Docker Hub'} answered ${res.status}.`), { status: res.status, wait: Number(res.headers.get('retry-after')) || 0 }); await res.body?.cancel();
    } catch (e) { signal?.throwIfAborted(); last = e; }
    throw last ?? new Error('That part is nowhere.');
  }
  /** Collects what the orders want, a few parts at a time and in turns, so a small order never waits behind a large one. */
  function cook() { while (cooking < AT_ONCE && !over()) { const o = turn(), n = o ? o.parts.find((x) => !here(x) && !running.has(x)) : early(); if (!n) return; if (o) clear(sizeOf(n) + soon()); running.add(n); cooking++; void fetchOne(n).finally(() => { running.delete(n); cooking--; keep(); cook(); }); } }
  // Only a few orders are cooked at once. The others stand in line, and each knows its place.
  const waiting = () => { const n = new Map(), rank = (o) => { const k = o.code ?? o.id, c = n.get(k) ?? 0; n.set(k, c + 1); return (o.back ? 1000 : 0) + (c < rules.sameCode ? 0 : c); }; return [...orders.values()].filter((o) => now() < o.until && o.parts.some((x) => !here(x))).map((o) => [rank(o), o]).sort((a, b) => a[0] - b[0]).map(([, o]) => o); }, line = (o) => Math.max(0, waiting().indexOf(o) - cooks + 1);
  let last = 0; const turn = () => { const l = waiting().slice(0, cooks).filter((o) => o.parts.some((n) => !here(n) && !running.has(n))); return l.length ? l[last++ % l.length] : null; };
  // ---- Before anyone orders ----
  /** Everything of the share is collected while nobody waits, and stays until the share ends. So an order is ready at once, and the computer it came from, or the visitor's, may be off. Orders always go first. */
  const all = () => [...far.keys()].filter(warm); let whatAhead = null; const list2 = () => (whatAhead ??= all());
  const soon = () => [...running].filter((n) => !here(n) && !store?.comes?.(n)).reduce((a, n) => a + sizeOf(n), 0);
  function early() { if (!ahead || !store || store.full) return; const owed = [...wanted()].filter((n) => !here(n)).reduce((a, n) => a + sizeOf(n), 0); return list2().find((n) => !here(n) && !running.has(n) && sizeOf(n) <= store.room() - owed - soon()); }
  /** What was only collected ahead makes room for what somebody ordered. */
  function clear(need) { if (!store || store.room() >= need) return; const w = wanted(); for (const n of store.names().reverse()) { if (store.room() >= need) return; if (!w.has(n) && !running.has(n)) store.drop(n); } }
  const aheadNow = () => { let done = 0, total = 0; for (const n of list2()) { const s = sizeOf(n); total += s; done += store?.has(n) ? s : store?.partly?.(n) ?? 0; } return { on: ahead, done, total, fits: !store || total <= store.most, waits: trouble && trouble.until > now() && done < total ? (trouble.status === 429 || trouble.status === 403 ? 'limit' : 'away') : undefined }; };
  const stop = new AbortController();
  async function fetchOne(name) {
    for (let i = 0; !over(); i++) try {
      if (rest > now()) await sleep(rest - now()); const size = sizeOf(name), res = await open(name, {}, stop.signal);
      await store.put(name, res.body, size); trouble = null; for (const o of orders.values()) if (o.parts.includes(name)) stays(o, `got ${name}`); return;
    } catch (e) { if (stop.signal.aborted) return; const ms = Math.max((e.wait ?? 0) * 1000, WAIT[Math.min(i, WAIT.length - 1)]); trouble = { until: now() + ms, status: e.status }; if (e.status === 429 || e.status === 403) rest = now() + ms; if (e.code === 'ENOSPC') store.full = true; await sleep(ms); }
  }
  const sleep = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); t.unref?.(); stop.signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });

  // ---- Orders ----
  function sweep() {
    for (const [id, o] of orders) if (now() >= o.until) orders.delete(id);
    if (store) { const used = new Set([...orders.values()].flatMap((o) => o.parts)); for (const n of store.names()) if (!used.has(n) && !running.has(n) && !warm(n)) store.drop(n); }
  }
  // A part whose last bytes came is not put away yet, so it counts as one byte short: an order is only full when all of it can be fetched.
  const view = (o) => { let done = 0, total = 0; const ready = []; for (const n of o.parts) { const s = sizeOf(n); total += s; if (here(n)) { done += s; ready.push(n); } else done += Math.min(store?.partly?.(n) ?? 0, s - 1); } return { id: o.id, number: o.number, line: done < total ? line(o) || undefined : undefined, ask: ((a) => a && { hours: a.hours, said: a.said, at: a.at })(asks.get(o.id)), made: o.made, until: Math.min(o.until, end), done, total, ready, more: o.more || undefined, waits: trouble && trouble.until > now() && done < total ? { until: trouble.until, why: trouble.status === 429 || trouble.status === 403 ? 'limit' : 'away' } : undefined }; };
  /** When all of it fits there, an order waits as long as the share is open. Otherwise its room is needed again. */
  const lasts = () => ahead && !whole && aheadNow().fits;
  function place(names, by, code, answer) {
    sweep(); const may = grandma.order(by, { open: [...orders.values()].filter((o) => o.by === by).length, answer }); if (!may.ok) throw Object.assign(no(may.why === 'puzzle' ? 428 : may.why === 'hot' ? 503 : 429, may.why), { wait: may.wait, puzzle: may.puzzle }); const parts = [...new Set(names)].filter(known); if (!parts.length) throw no(400, 'nothing'); if (orders.size >= MOST_ORDERS) throw no(429, 'many');
    // What does not fit at once is made ready in portions: the browser asks for the next one when it has saved this one.
    const w = wanted(); let left = store ? store.room() + store.names().reduce((n, x) => n + (w.has(x) || parts.includes(x) ? 0 : sizeOf(x)), 0) - [...orders.values()].flatMap((o) => o.parts).filter((n, i, l) => l.indexOf(n) === i && !here(n)).reduce((n, x) => n + sizeOf(x), 0) : 0; const take = []; let more = 0;
    for (const n of parts) { const s = here(n) ? 0 : sizeOf(n); if (s <= left || !s) { take.push(n); left -= s; } else more++; }
    if (!take.length) throw no(507, 'full');
    const id = randomBytes(24).toString('hex').slice(0, 32), o = { id, number: 100 + Math.floor(Math.random() * 9900), made: now(), until: lasts() ? end : Math.min(now() + KEEP, end), parts: take, more, by, ...(may.back ? { back: true } : {}), ...(code ? { code } : {}) }; orders.set(id, o); keep(); cook(); return view(o);
  }

  // ---- The door ----
  const no = (code, why) => Object.assign(new Error(why), { code });
  const HEAD = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow', 'cross-origin-opener-policy': 'same-origin' };
  const json = (res, code, o) => { const b = Buffer.from(JSON.stringify(o)); res.writeHead(code, { ...HEAD, 'content-type': 'application/json', 'content-length': b.length }); res.end(b); };
  const body = async (req) => { const l = []; let n = 0; for await (const c of req) { n += c.length; if (n > 4 << 20) throw no(413, 'large'); l.push(c); } try { return JSON.parse(Buffer.concat(l)); } catch { throw no(400, 'bad'); } };
  async function part(req, res, name, by) {
    if (!known(name)) throw no(404, 'missing'); if (req.method === 'GET') for (const o of orders.values()) if (o.by === by && o.parts.includes(name)) stays(o, name); const size = sizeOf(name), m = whole ? null : /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range ?? ''), from = m ? Number(m[1]) : 0, to = m?.[2] ? Math.min(size, Number(m[2]) + 1) : size; if (from >= size || to <= from) throw no(416, 'range');
    const head = { ...HEAD, 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*', 'accept-ranges': whole ? 'none' : 'bytes', 'content-length': to - from, ...(m ? { 'content-range': `bytes ${from}-${to - 1}/${size}` } : {}) };
    if (req.method === 'HEAD') { res.writeHead(m ? 206 : 200, head); res.end(); return; }
    let out; if (have(name) !== undefined) out = await share(() => read(name, from, to)); else if (store?.has(name)) out = await store.read(name, from, to);
    else { const gone = new AbortController(); res.on('close', () => gone.abort()); let r; try { r = await open(name, m ? { range: `bytes=${from}-${to - 1}` } : {}, gone.signal); } catch (e) { if (gone.signal.aborted) return; throw Object.assign(no(e.status === 429 || e.status === 403 ? 429 : 502, 'away'), { wait: e.wait || 10 }); } if (m && r.status !== 206) { const b = new Uint8Array(await r.arrayBuffer()); out = b.subarray(from, to); } else out = Readable.fromWeb(r.body); }
    res.writeHead(m ? 206 : 200, head); const it = out instanceof Uint8Array ? [...Array(Math.ceil(out.length / 65536))].map((_, i) => out.subarray(i * 65536, (i + 1) * 65536)) : out;
    let go = () => {}; res.on('drain', () => go()); res.on('close', () => go());
    try { for await (const c of it) { await pace(c.length); if (res.destroyed) break; if (!res.write(c)) await new Promise((ok) => { go = ok; }); } res.end(); } catch { res.destroy(); } finally { out.destroy?.(); }
  }
  // ---- Not too much for one visitor, and not too much for this computer ----
  /** Lets the bytes out no faster than the person allows. */
  let owed = 0, paid = 0; const pace = async (n) => { if (!speed) return; const t = now(); owed = Math.max(0, owed - ((t - paid) / 1000) * speed) + n; paid = t; if (owed > speed) await new Promise((ok) => setTimeout(ok, ((owed - speed) / speed) * 1000)); };
  /** When the app itself locks the parts, it works at most its share of the time. Only work counts: waiting for a disk or a storage place costs this computer nothing, so a few parts are made side by side. */
  let making = 0, seen = 0, rested = 0; const line2 = [];
  async function share(f) {
    if (making >= MAKERS) await new Promise((ok) => line2.push(ok)); else making++;
    try {
      while (cores && cores < 1 && rested > performance.now()) await new Promise((ok) => setTimeout(ok, rested - performance.now()));
      if (making === 1) seen = work(); const t = performance.now(), r = await f(), w = work(), used = Math.max(0, Math.min(w - seen, performance.now() - t)); seen = w;
      if (cores && cores < 1) rested = Math.max(rested, performance.now()) + used * (1 / cores - 1); return r;
    } finally { const next = line2.shift(); if (next) next(); else making--; }
  }
  const server = createServer(async (req, res) => {
    busy++; res.on('close', () => { busy--; if (over() && !busy) finish(); });
    try {
      const u = new URL(req.url, 'http://x'), p = u.pathname, me = grandma.mark(who(req)); let m; const may = grandma.request(me, p === '/' ? 'open' : 'other'); if (!may.ok) throw Object.assign(no(429, may.why), { wait: may.wait });
      if (over()) { if (p === '/' && req.method === 'GET') { res.writeHead(410, { ...HEAD, 'content-type': 'text/html; charset=utf-8' }); res.end(page); return; } if (p === '/api/open') res.setHeader('access-control-allow-origin', '*'); throw no(410, 'over'); }
      if ((p === '/' || p === '/index.html') && /^(GET|HEAD)$/.test(req.method)) { const small = /\bgzip\b/.test(req.headers['accept-encoding'] ?? ''), b = small ? packed : page; res.writeHead(200, { ...HEAD, 'content-type': 'text/html; charset=utf-8', 'content-length': b.length, vary: 'accept-encoding', ...(small ? { 'content-encoding': 'gzip' } : {}), 'x-frame-options': 'DENY' }); res.end(req.method === 'HEAD' ? undefined : b); return; }
      if (p === '/api/share' && req.method === 'GET') { sweep(); json(res, 200, { list, now: now(), until: end, orders: orders.size, collects: far.size > 0 && !(ahead && list2().every(here)) }); return; }
      // For the page of a lasting link: whether the shop is open here. It says nothing else.
      if (p === '/api/open' && req.method === 'GET') { const b = Buffer.from('{"open":true}'); res.writeHead(200, { ...HEAD, 'content-type': 'application/json', 'content-length': b.length, 'access-control-allow-origin': '*' }); res.end(b); return; }
      if ((m = /^\/p\/([a-z0-9]{27})\.bin$/.exec(p)) && /^(GET|HEAD)$/.test(req.method)) { await part(req, res, m[1], me); return; }
      // Everything that is kept about whoever asks, read from where it is kept. Only their own.
      if (p === '/api/me' && req.method === 'GET') { const l = [...orders.values()].filter((o) => o.by === me); json(res, 200, { ...grandma.knows(me), codes: [...new Set(l.map((o) => o.code).filter(Boolean))], numbers: l.map((o) => o.number), hot: grandma.hot || undefined, ends: end, now: now() }); return; }
      if (p === '/api/orders' && req.method === 'POST') { const o = await body(req); if (!Array.isArray(o.parts) || o.parts.length > 200_000 || o.parts.some((x) => typeof x !== 'string')) throw no(400, 'bad');  const code = /^[A-Za-z0-9_-]{16}$/.test(o.code) ? o.code : undefined; json(res, 201, place(o.parts, me, code, o.answer)); return; }
      if ((m = /^\/api\/orders\/([a-z0-9]{32})\/time$/.exec(p)) && req.method === 'POST') {
        const o = orders.get(m[1]), b = await body(req); if (!o) throw no(404, 'missing'); const a = asks.get(o.id); if (a && !a.said) throw no(409, 'asked'); if (asks.size >= ASKS || a?.times >= 2) throw no(429, 'asked');
        asks.set(o.id, { number: o.number, hours: [1, 6, 24].includes(b.hours) ? b.hours : 6, at: now(), times: (a?.times ?? 0) + 1 }); keep(); json(res, 201, view(o)); return;
      }
      if ((m = /^\/api\/orders\/([a-z0-9]+)$/.exec(p)) && ORDER.test(m[1])) { sweep(); const o = orders.get(m[1]); if (!o) throw no(404, 'missing'); if (req.method === 'GET') { json(res, 200, view(o)); return; } if (req.method === 'DELETE') { if (o.by === me) grandma.cancel(me); orders.delete(o.id); sweep(); keep(); json(res, 200, {}); return; } }
      grandma.wrong(me); throw no(404, 'missing');
    } catch (e) { if (res.headersSent) { res.destroy(); return; } if (e.wait) res.setHeader('retry-after', Math.ceil(e.wait)); json(res, typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'failed', ...(e.puzzle ? { puzzle: e.puzzle } : {}), ...(e.wait ? { wait: e.wait } : {}) }); }
  });
  server.requestTimeout = 60_000; server.headersTimeout = 20_000; server.keepAliveTimeout = 30_000;
  let ended = false; async function finish() { if (ended) return; ended = true; clearInterval(timer); late.disable(); stop.abort(); server.close(); server.closeAllConnections?.(); await onEnd(); }
  timer = setInterval(() => { if (over() && !busy) void finish(); else { sweep(); grandma.tidy(); grandma.busy({ line: waiting().length, late: late.percentile(95) / 1e6 }); late.reset(); cook(); } }, 1000); timer.unref?.();
  return {
    server, listen: (port = 0, host = '127.0.0.1') => new Promise((ok, bad) => { server.once('error', bad); server.listen(port, host, () => { cook(); ok(server.address().port); }); }),
    get until() { return end; }, extend(t) { if (over()) return false; const was = end; end = chosen = t; for (const o of orders.values()) if (o.until >= was) o.until = lasts() ? end : Math.min(o.made + KEEP + (t - was), end); keep(); return true; },
    /** The answer to a question for more time: a new end, or no. */
    answer(number, t) { for (const a of asks.values()) if (a.number === number && !a.said) { a.said = t ? 'yes' : 'no'; if (t) this.extend(t); keep(); return true; } return false; },
    allow: (m) => { grandma.allow(m); keep(); },
    limit(o) { if (o.speed !== undefined) speed = o.speed; if (o.cores !== undefined) cores = o.cores; if (o.ahead !== undefined) { ahead = !!o.ahead; whatAhead = null; sweep(); cook(); } },
    /** By hand: everything ends at once, also what is being saved right now. */
    async stop() { closed = true; await finish(); },
    status: () => { sweep(); return { until: end, now: now(), saving: busy, orders: [...orders.values()].map((o) => { const v = view(o); return { number: v.number, made: v.made, done: v.done, total: v.total, until: v.until, waits: v.waits }; }), asks: [...asks.values()].filter((a) => !a.said).map(({ number, hours, at }) => ({ number, hours, at })), grandma: grandma.report(), used: store?.used() ?? 0, most: store?.most ?? 0, ahead: far.size && store && !whole ? aheadNow() : undefined }; },
  };
}
