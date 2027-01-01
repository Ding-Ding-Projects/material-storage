// Asks a web server over a connection that was opened, and checked, by somebody else. The phones need this: what their own
// system offers for asking web servers has no way to send nothing at all before a certificate was compared.
// A line is `{ read, write, close }`: `read` waits for bytes and gives null at the end.
import { concat } from '../bytes.js';

const plain = new TextEncoder(), read = new TextDecoder('latin1'), NONE = new Uint8Array(0);
const gone = () => Object.assign(new Error('The server closed the connection.'), { code: 'pve-away' });

function taker(line) {
  let held = NONE, heard = false; const more = async () => { const b = await line.read(); if (!b) return false; heard = true; held = held.length ? concat(held, b) : b; return true; };
  return {
    get heard() { return heard; }, get left() { return held.length; },
    async until(mark, most = 65536) { for (let from = 0; ;) { const at = read.decode(held).indexOf(mark, from); if (at >= 0) { const t = read.decode(held.subarray(0, at)); held = held.subarray(at + mark.length); return t; } from = Math.max(0, held.length - mark.length); if (held.length > most) throw new Error('The server gave no answer that fits.'); if (!(await more())) throw gone(); } },
    async take(n) { const l = []; let got = 0; while (got < n) { if (!held.length && !(await more())) throw gone(); const b = held.subarray(0, n - got); held = held.subarray(b.length); l.push(b); got += b.length; } return l; },
    async rest(most) { const l = held.length ? [held] : []; let n = held.length; held = NONE; for (;;) { const b = await line.read(); if (!b) return l; l.push(b); if ((n += b.length) > most) throw new Error('That answer is too large to show.'); } },
  };
}
/** One question and its answer. `again` says whether the line can be used for another one. */
export async function exchange(line, { method = 'GET', path, host, headers = {}, parts, size, onSent, most = 256 * 1024 * 1024 }) {
  const t = taker(line), sized = parts ? { 'content-length': String(size) } : method === 'GET' ? {} : { 'content-length': '0' };
  await line.write(plain.encode([`${method} ${path} HTTP/1.1`, `host: ${host}`, ...Object.entries({ ...headers, ...sized }).map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]/g, '')}`), '', ''].join('\r\n'))).catch((e) => { throw Object.assign(e, { early: true }); });
  // A server may say no while a file is still on its way. Then its words count, and not that it hung up.
  if (parts) try { let sent = 0; for await (const p of parts) for (let at = 0; at < p.length; at += 512 * 1024) { const b = p.subarray(at, at + 512 * 1024); await line.write(b); sent += b.length; onSent?.(sent, size); } } catch (e) { if (e.name === 'AbortError') throw e; line.broken = e; }
  let first, h; do { const words = await t.until('\r\n\r\n').catch((e) => { throw Object.assign(line.broken ?? e, { early: !t.heard && !parts }); }); const [a, ...rest] = words.split('\r\n'); first = /^HTTP\/1\.([01]) (\d{3}) ?(.*)$/.exec(a); if (!first) throw new Error('Something answers there, but it is not a web server.'); h = Object.fromEntries(rest.map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()])); } while (first[2][0] === '1');
  const status = Number(first[2]), got = []; let again = first[1] === '1' && !/close/i.test(h.connection ?? '') && !line.broken, n = 0; const add = (l) => { for (const b of l) { got.push(b); n += b.length; } };
  if (method === 'HEAD' || status === 204 || status === 304) { /* there is nothing more */ }
  else if (/chunked/i.test(h['transfer-encoding'] ?? '')) for (;;) { const c = parseInt(await t.until('\r\n'), 16); if (!(c >= 0)) throw gone(); if (n + c > most) throw new Error('That answer is too large to show.'); if (!c) { while (await t.until('\r\n')) { /* what follows the last piece says nothing here */ } break; } add(await t.take(c)); await t.take(2); }
  else if (h['content-length'] !== undefined) { const c = Number(h['content-length']); if (!(c <= most)) throw new Error('That answer is too large to show.'); add(await t.take(c)); }
  else { again = false; add(await t.rest(most)); }
  return { again: again && !t.left, answer: { status, reason: first[3], headers: h, body: got.length === 1 ? got[0].slice() : concat(...got) } };
}
/** Keeps a few lines open for questions. An order always gets a fresh one, so it can never be lost in one the server was just closing. */
export function asker(dial, { rest = 15_000, most = 4 } = {}) {
  const idle = new Map(), name = (to) => `${to.host} ${to.port} ${to.pin ?? ''}`;
  const put = (to, line) => { const k = name(to), l = idle.get(k) ?? []; if (l.length >= most) { line.close(); return; } const x = { line, clock: setTimeout(() => { idle.set(k, (idle.get(k) ?? []).filter((y) => y !== x)); line.close(); }, rest) }; x.clock.unref?.(); l.push(x); idle.set(k, l); };
  const get = (to) => { const x = idle.get(name(to))?.pop(); if (x) clearTimeout(x.clock); return x?.line; };
  return async function ask(to, o) {
    const { signal, body, ...more } = o, question = !o.method || o.method === 'GET', host = `${to.host.includes(':') ? `[${to.host}]` : to.host}:${to.port}`; signal?.throwIfAborted();
    const sent = typeof body === 'string' ? { parts: [plain.encode(body)] } : body ? { parts: whole(body), size: body.head.length + body.size + body.tail.length } : {}; if (typeof body === 'string') sent.size = sent.parts[0].length;
    for (let kept = question ? get(to) : undefined; ; kept = undefined) {
      const line = kept ?? await dial(to), stop = () => line.close(); signal?.addEventListener('abort', stop, { once: true });
      try { const r = await exchange(line, { ...more, ...sent, host }); if (r.again && !signal?.aborted) put(to, line); else line.close(); return r.answer; }
      catch (e) { line.close(); if (signal?.aborted) throw signal.reason; if (kept && e.early) continue; throw e; }
      finally { signal?.removeEventListener('abort', stop); }
    }
  };
}
/** A file with what stands before and after it. */
async function* whole({ head, tail, blob, chunks }) { yield head; if (blob) for (let at = 0; at < blob.size; at += 1 << 20) yield new Uint8Array(await blob.slice(at, at + (1 << 20)).arrayBuffer()); else for await (const c of chunks) yield c; yield tail; }
