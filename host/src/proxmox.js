// Hands a request of the web version on to a Proxmox server in the same network, and the answer back. A browser may not
// ask one itself: it allows no other websites, and its certificate is its own. Only people signed in here can use this, and
// only for addresses that the owner of this host put on the list. The certificate is compared with the one the person agreed
// to before the first byte is sent. Nothing is kept and nothing is written down. Plain lines go the same way for SSH, which
// locks itself: this host only carries them.
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { connect as plain } from 'node:net';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { away, connect, Pinned, pinnedNode } from '@material-storage/core/platform/pinned-node';
import { acceptOf, frame, reader } from '@material-storage/core/proxmox/frames';
import { No } from './accounts.js';

const PATH = /^(?:\/api2\/json\/[\w%.,:@!~+=\-/]*(?:\?[^\s#]*)?|\/pve-docs\/api-viewer\/apidoc\.js)$/, HOST = /^[\w.:-]{1,253}$/, PIN = /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/;
const name = (to) => `${to.host.includes(':') ? `[${to.host}]` : to.host}:${to.port}`, line = (v) => String(v ?? '').replace(/[\r\n]/g, '');

export async function createProxmox({ dir }) {
  const file = join(dir, 'proxmox.json'), known = pinnedNode(), agents = new Map(), tickets = new Map(), open = new Set();
  let list = await readFile(file, 'utf8').then((t) => JSON.parse(t).filter((x) => typeof x === 'string'), () => []), saving = Promise.resolve();
  const save = () => (saving = saving.then(async () => { await writeFile(`${file}.new`, JSON.stringify(list), { mode: 0o600 }); await rename(`${file}.new`, file); }));
  function target(o) {
    const to = { host: String(o.host ?? '').toLowerCase(), port: Number(o.port), pin: o.pin || undefined };
    if (!HOST.test(to.host) || !Number.isInteger(to.port) || to.port < 1 || to.port > 65535 || (to.pin && !PIN.test(to.pin))) throw new No(400, 'refused');
    return to;
  }
  const allowed = (o) => { const to = target(o); if (!list.includes(name(to))) throw new No(403, 'pve-blocked'); return to; };
  const reply = (res, v, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
  const failed = (res, e) => { if (res.headersSent) { res.destroy(); return; } const x = away(e); reply(res, { code: x.code, message: x.message, ...(x.seen ? { seen: x.seen } : {}) }, 502); };
  const agent = (to) => { const k = `${name(to)} ${to.pin ?? ''}`; if (!agents.has(k)) agents.set(k, new Pinned(to)); return agents.get(k); };
  const checked = (path) => { if (!PATH.test(path ?? '') || path.split('?')[0].includes('..')) throw new No(400, 'refused'); return path; };
  /** The person's own way in, which a browser may not put into these fields by itself. */
  const own = (h) => Object.fromEntries([['authorization', 'x-pass-authorization'], ['cookie', 'x-pass-cookie'], ['csrfpreventiontoken', 'x-pass-csrf'], ['content-type', 'content-type'], ['accept', 'accept']].filter(([, k]) => h[k]).map(([n, k]) => [n, line(h[k])]));

  function ask(req, res, to, path) {
    const has = req.method === 'POST' || req.method === 'PUT', size = req.headers['content-length'];
    return new Promise((done) => {
      const go = (again) => {
        // A question may use a connection again. An order gets a fresh one, so it can never be lost in one the server was just closing.
        const r = request({ agent: req.method === 'GET' ? agent(to) : new Pinned(to, false), host: to.host, port: to.port, method: req.method, path, headers: { ...own(req.headers), host: name(to), ...(has ? { 'content-length': size ?? '0' } : {}) } }, (a) => {
          // The answer of the server goes inside of an answer of this host, so the two are never taken for each other.
          res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-proxmox-status': String(a.statusCode), 'x-proxmox-reason': encodeURIComponent(a.statusMessage ?? ''), ...(a.headers['content-length'] ? { 'content-length': a.headers['content-length'] } : {}) });
          a.on('error', () => res.destroy()); a.pipe(res); a.on('close', done);
        });
        r.on('error', (e) => { if (!again && !has && r.reusedSocket && e.code === 'ECONNRESET') { go(true); return; } failed(res, e); req.resume(); done(); });
        res.on('close', () => r.destroy()); if (has) req.pipe(r); else r.end();
      };
      go(false);
    });
  }
  const ticketRoom = () => { for (const [k, t] of tickets) if (!t.far && t.until < Date.now()) tickets.delete(k); if (tickets.size > 500) throw new No(429, 'refused'); };
  /** Carries bytes between a page and a server, each only as fast as the other side takes them. The word `end` says that one side has nothing more. */
  async function carry(socket, head, far, key) {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${await acceptOf(key)}\r\nsec-websocket-protocol: binary\r\n\r\n`);
    const end = () => { clearInterval(beat); open.delete(socket); socket.destroy(); far.destroy(); }, say = (b, kind) => socket.write(frame(b, kind, true)), beat = setInterval(() => say(new Uint8Array(0), 9), 30_000); open.add(socket);
    const take = reader({ message: (b, kind) => { if (kind === 1) { far.end(); return; } if (!far.write(b)) socket.pause(); }, ping: (b) => say(b, 10), close: () => { socket.end(frame(new Uint8Array([3, 232]), 8, true)); far.destroy(); } }, true), hear = (b) => { try { take(b); } catch { end(); } };
    for (const s of [socket, far]) { s.setNoDelay(true); s.setTimeout(0); s.on('error', end); } socket.on('close', end); far.on('drain', () => socket.resume()); socket.on('drain', () => far.resume());
    far.on('data', (b) => { if (!say(b)) far.pause(); }); far.on('end', () => say(Buffer.from('end'), 1)); far.on('close', () => { if (!socket.destroyed) socket.end(frame(new Uint8Array([3, 232]), 8, true)); }); socket.on('data', hear); if (head.length) hear(head); far.resume();
  }
  return {
    /** What a signed-in person asks for. `owner` is whether this host is theirs. */
    async api(req, res, [what, more], { account, json }) {
      const q = new URL(req.url, 'http://x').searchParams;
      if (req.method === 'GET' && what === undefined) { reply(res, { owner: !!account.owner, ...(account.owner ? { allowed: list } : {}) }); return; }
      if (what === 'allowed' && more === undefined && (req.method === 'PUT' || req.method === 'DELETE')) {
        if (!account.owner) throw new No(403, 'refused'); const at = name(target(await json(req)));
        list = req.method === 'PUT' ? [...new Set([...list, at])].slice(0, 200) : list.filter((x) => x !== at); await save(); reply(res, { allowed: list }); return;
      }
      if (req.method === 'POST' && what === 'look') { const to = allowed(await json(req)); await known.look(to).then((v) => reply(res, v), (e) => failed(res, e)); return; }
      if (req.method === 'POST' && what === 'screen') {
        const o = await json(req), to = allowed(o), path = checked(o.path); if (!/\/vncwebsocket\?/.test(path)) throw new No(400, 'refused');
        ticketRoom();
        const ticket = randomBytes(32).toString('base64url'); tickets.set(ticket, { to, path, headers: own(req.headers), until: Date.now() + 30_000 }); reply(res, { ticket }); return;
      }
      if (req.method === 'POST' && what === 'line') { const to = allowed(await json(req)), far = plain({ host: to.host, port: to.port, allowHalfOpen: true }); ticketRoom();
        await new Promise((ok, no) => { far.setTimeout(15_000, () => no(Object.assign(new Error(), { code: 'ETIMEDOUT' }))); far.once('error', no); far.once('connect', ok); }).then(() => { far.setTimeout(0); far.pause(); const ticket = randomBytes(32).toString('base64url'), late = setTimeout(() => { tickets.delete(ticket); far.destroy(); }, 30_000); far.on('error', () => {}); tickets.set(ticket, { far, late, until: Date.now() + 30_000 }); reply(res, { ticket }); }, (e) => { far.destroy(); failed(res, e); }); return;
      }
      if (what === 'ask' && ['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) { await ask(req, res, allowed(Object.fromEntries(q)), checked(q.get('path'))); return; }
      throw new No(404, 'refused');
    },
    /** A console. The ticket was given to a signed-in person a moment ago and works once. From here on both ends talk to each other. */
    async upgrade(req, socket, head) {
      socket.on('error', () => socket.destroy()); const u = new URL(req.url, 'http://x'), kind = { '/api/v1/proxmox/screen': 'to', '/api/v1/proxmox/line': 'far' }[u.pathname], found = tickets.get(u.searchParams.get('ticket')), t = kind && found?.[kind] ? found : undefined, no = (s) => socket.end(`HTTP/1.1 ${s}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
      if (t) { tickets.delete(u.searchParams.get('ticket')); clearTimeout(t.late); } const key = req.headers['sec-websocket-key']; if (!t || t.until < Date.now() || !key) { t?.far?.destroy(); no('403 Forbidden'); return; } if (t.far) { await carry(socket, head, t.far, key); return; }
      let far; try { far = await connect(t.to); } catch { no('502 Bad Gateway'); return; } if (socket.destroyed) { far.destroy(); return; }
      const { 'content-type': _a, csrfpreventiontoken: _b, accept: _c, ...way } = t.headers, h = { ...way, host: name(t.to), upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': line(key), 'sec-websocket-version': '13', 'sec-websocket-protocol': 'binary' };
      far.write(`GET ${t.path} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`); if (head.length) far.write(head);
      const end = () => { open.delete(socket); socket.destroy(); far.destroy(); }; open.add(socket); for (const s of [socket, far]) { s.setNoDelay(true); s.setTimeout(0); s.on('error', end); s.on('close', end); } socket.pipe(far); far.pipe(socket);
    },
    close() { for (const s of open) s.destroy(); for (const t of tickets.values()) { clearTimeout(t.late); t.far?.destroy(); } for (const a of agents.values()) a.destroy(); tickets.clear(); },
  };
}
