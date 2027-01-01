// A connection to a server of one's own, whose certificate nobody official vouches for. Checking is never switched off:
// a certificate is either one the system trusts for that name, or exactly the one a person looked at and agreed to. It is
// compared before the first byte is sent, so a password or a key never reaches anything else.
import { Agent, request } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { connect as tcp, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connect as tls } from 'node:tls';

export class PinError extends Error { constructor(message, code, seen) { super(message); this.code = code; if (seen) this.seen = seen; } }
const AWAY = { ECONNREFUSED: 'Nothing answers at that address and port.', ENOTFOUND: 'That name leads nowhere.', EAI_AGAIN: 'That name cannot be looked up right now.', EHOSTUNREACH: 'That address cannot be reached from here.', ENETUNREACH: 'That address cannot be reached from here.', ECONNRESET: 'The server closed the connection.', ETIMEDOUT: 'The server did not answer in time.' };
export const away = (e) => (e instanceof PinError ? e : new PinError(AWAY[e.code] ?? (/SSL|TLS|wrong version/i.test(`${e.code} ${e.message}`) ? 'Something answers there, but not with a secure connection.' : e.message), 'pve-away'));
const names = (o) => (o ? [o.CN].flat()[0] ?? [o.O].flat()[0] ?? '' : '');
/** What a person needs to know a certificate again. */
export function facts(s) { const c = s.getPeerCertificate(); return { pin: c.fingerprint256, name: names(c.subject), by: names(c.issuer), from: Date.parse(c.valid_from), to: Date.parse(c.valid_to), names: String(c.subjectaltname ?? '').split(', ').filter(Boolean).map((x) => x.replace(/^(DNS|IP Address):/, '')), trusted: s.authorized === true, ...(s.authorized ? {} : { why: String(s.authorizationError?.message ?? s.authorizationError ?? '') }) }; }
function reach({ host, port }, wait = 15_000) {
  return new Promise((ok, no) => {
    const s = tls({ host, port, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: false, ALPNProtocols: ['http/1.1'], minVersion: 'TLSv1.2' }), fail = (e) => { s.destroy(); no(away(e)); };
    s.setTimeout(wait, () => fail(Object.assign(new Error(), { code: 'ETIMEDOUT' }))); s.once('error', fail);
    s.once('secureConnect', () => { s.setTimeout(0); s.off('error', fail); ok(s); });
  });
}
/** A connection that is certainly the right one. Without `pin` only what the system trusts will do. */
export async function connect(to) {
  const s = await reach(to), f = facts(s);
  if (to.pin ? f.pin !== to.pin : !f.trusted) { s.destroy(); throw new PinError(to.pin ? 'This server now shows another certificate than the one you agreed to. Nothing was sent.' : 'Nobody vouches for the certificate of this server yet.', 'pve-cert', f); }
  return s;
}
export class Pinned extends Agent { constructor(to, keepAlive = true) { super({ keepAlive, maxSockets: 8, timeout: 60_000 }); this.to = to; } createConnection(_o, done) { connect(this.to).then((s) => done(null, s), (e) => done(e)); } }

export function pinnedNode() {
  const agents = new Map(), agent = (to) => { const k = `${to.host} ${to.port} ${to.pin ?? ''}`; if (!agents.has(k)) agents.set(k, new Pinned({ host: to.host, port: to.port, pin: to.pin })); return agents.get(k); };
  /** Whether anything listens there at all, without saying a word to it. */
  const open = (host, port) => new Promise((ok) => { const s = tcp({ host, port }), done = (v) => { s.destroy(); ok(v); }; s.setTimeout(700, () => done(false)); s.once('connect', () => done(true)); s.once('error', () => done(false)); });
  return {
    /** Servers in the same home network. Only asked for by a person, and only the one port Proxmox uses. */
    async find(port = 8006, near = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)).map((i) => i.address)) {
      const all = [...new Set(near.map((a) => a.replace(/\d+$/, '')))].slice(0, 4).flatMap((a) => Array.from({ length: 254 }, (_, i) => a + (i + 1))), out = []; await Promise.all(Array.from({ length: 64 }, async () => { for (let h; (h = all.shift()); ) if (await open(h, port)) { const f = await this.look({ host: h, port }).catch(() => null); if (f) out.push({ host: h, port, name: f.name }); } })); return out.sort((a, b) => a.host.localeCompare(b.host, undefined, { numeric: true }));
    },
    async look(to) { const s = await reach(to), f = facts(s); s.destroy(); return f; },
    /** `body` is text, or `{ head, path | chunks, size, tail }` for a file that is sent along. */
    async ask(to, { method = 'GET', path, headers = {}, body, signal, onSent, most = 256 * 1024 * 1024, again }) {
      let parts, size; if (typeof body === 'string') { parts = [body]; size = Buffer.byteLength(body); } else if (body) { const own = body.size ?? (await stat(body.path)).size; size = body.head.length + own + body.tail.length; parts = (async function* () { yield body.head; yield* body.chunks ?? createReadStream(body.path, { highWaterMark: 1 << 20 }); yield body.tail; })(); }
      return new Promise((ok, no) => {
        // A question may use a connection again. An order gets a fresh one, so it can never be lost in one the server was just closing.
        const r = request({ agent: method === 'GET' ? agent(to) : new Pinned(to, false), host: to.host, port: to.port, method, path, signal, headers: { ...headers, host: `${to.host.includes(':') ? `[${to.host}]` : to.host}:${to.port}`, ...(size === undefined ? {} : { 'content-length': size }) } }, (res) => {
          const got = []; let n = 0; res.on('data', (c) => { n += c.length; if (n > most) { r.destroy(new Error('That answer is too large to show.')); return; } got.push(c); });
          res.on('error', (e) => no(away(e))); res.on('end', () => ok({ status: res.statusCode, reason: res.statusMessage, headers: res.headers, body: new Uint8Array(Buffer.concat(got)) }));
        });
        r.on('error', (e) => { if (r.reusedSocket && e.code === 'ECONNRESET' && !again) { ok(this.ask(to, { method, path, headers, signal, most, again: true })); return; } no(e.name === 'AbortError' ? e : away(e)); });
        if (!parts) { r.end(); return; }
        (async () => { let sent = 0; for await (const p of parts) { if (r.destroyed) return; if (!r.write(p)) await new Promise((go) => { r.once('drain', go); r.once('close', go); }); sent += p.length; onSent?.(sent, size); } r.end(); })().catch((e) => r.destroy(e));
      });
    },
    async pipe(to, on) { const s = await connect(to); let why; s.setNoDelay(true); s.on('data', (b) => on.data(new Uint8Array(b.buffer, b.byteOffset, b.length))); s.on('error', (e) => { why = away(e).message; }); s.on('close', () => on.end(why)); return { write: (b) => s.write(b), end: () => s.end() }; },
  };
}
