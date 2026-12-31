// The files as a small WebDAV server that only this computer can reach: 127.0.0.1, a random port and a
// long random word in the address. Windows shows it as a drive with its own client, Linux through FUSE.
// Contents are opened while they are read and locked while they are written; nothing open lies on a disk here.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const PIECE = 4 << 20, DAY = 86_400_000;
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const enc = (l) => l.map(encodeURIComponent).join('/');
/** Files that programs make beside a document while they save it, and system crumbs. They never reach the bin. */
const CRUMB = /^(~\$|~WRL|\.~lock|\.goutputstream|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)|\.(tmp|temp|swp|part|crdownload)$|~$/i;

/** Reads a request in order, as the pieces that the vault asks for. */
export function sourceOf(req, size) {
  const it = req[Symbol.asyncIterator](); let left = Buffer.alloc(0), at = 0;
  return { size, async read(a, b) { if (a !== at) throw new Error('The file is read in order.'); const want = b - a, l = [left]; let n = left.length; while (n < want) { const { value, done } = await it.next(); if (done) break; l.push(value); n += value.length; } const all = Buffer.concat(l); left = all.subarray(want); at = b; return new Uint8Array(all.subarray(0, want)); } };
}
async function text(req, most = 1 << 20) { const l = []; let n = 0; for await (const c of req) { n += c.length; if (n > most) throw Object.assign(new Error('Too long.'), { status: 413 }); l.push(c); } return Buffer.concat(l).toString('utf8'); }
const typeOf = (n) => ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', txt: 'text/plain', mp4: 'video/mp4', mp3: 'audio/mpeg' })[n.split('.').pop().toLowerCase()] ?? 'application/octet-stream';

/** `vault()` gives the open vault, or nothing while the app is locked. */
export function createDav({ vault, changed = () => {}, log = () => {} }) {
  const word = randomBytes(24).toString('hex'), locks = new Map(), fresh = new Map(); let server, port = 0;
  const parts = (url) => { let p; try { p = decodeURIComponent(new URL(url, 'http://x').pathname); } catch { return null; } const l = p.split('/').filter(Boolean); return l.shift() === word && !l.some((x) => x === '.' || x === '..') ? l : null; };
  const child = (v, id, name) => { const n = name.normalize('NFC'), l = v.list(id); return l.find((x) => x.name === n) ?? l.find((x) => x.name.toLowerCase() === n.toLowerCase()); };
  const find = (v, path) => { let it = { id: v.ROOT, kind: 'folder', name: '', mtime: 0, size: 0 }; for (const n of path) { if (it.kind !== 'folder') return null; it = child(v, it.id, n); if (!it) return null; } return it; };
  const tag = (it) => `"${it.version ?? it.id}"`;
  const props = (href, it) => { const when = new Date(it.mtime || Date.now() - DAY); return `<D:response><D:href>${esc(href)}</D:href><D:propstat><D:prop><D:displayname>${esc(it.name)}</D:displayname>${it.kind === 'folder' ? '<D:resourcetype><D:collection/></D:resourcetype>' : `<D:resourcetype/><D:getcontentlength>${it.size}</D:getcontentlength><D:getcontenttype>${typeOf(it.name)}</D:getcontenttype><D:getetag>${esc(tag(it))}</D:getetag>`}<D:getlastmodified>${when.toUTCString()}</D:getlastmodified><D:creationdate>${when.toISOString()}</D:creationdate><D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`; };
  const XML = { 'content-type': 'application/xml; charset=utf-8' }, many = (x) => `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${x}</D:multistatus>`;
  const held = (path) => { const k = path.join('/').toLowerCase(), l = locks.get(k); if (l && l.until < Date.now()) { locks.delete(k); return undefined; } return l; };
  /** A write to something another program holds is refused, unless it brings the token. */
  const barred = (req, path) => { const l = held(path); return l && !`${req.headers.if ?? ''}${req.headers['lock-token'] ?? ''}`.includes(l.token); };
  const drop = async (v, it) => { if (CRUMB.test(it.name) || (it.kind === 'file' && !it.size)) await v.forget([it.id]); else await v.trash([it.id]); };

  async function handle(req, res) {
    const send = (code, body = '', headers = {}) => { res.writeHead(code, { 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
    const path = parts(req.url); if (!path) return send(404);
    if (req.method === 'OPTIONS') return send(200, '', { DAV: '1, 2', 'MS-Author-Via': 'DAV', Allow: 'OPTIONS, PROPFIND, PROPPATCH, GET, HEAD, PUT, DELETE, MKCOL, MOVE, COPY, LOCK, UNLOCK' });
    const v = vault(); if (!v) return send(503, 'Material Storage is locked.');
    const base = `/${word}${path.length ? `/${enc(path)}` : ''}`, name = path.at(-1);
    switch (req.method) {
      case 'PROPFIND': {
        await text(req); const it = find(v, path); if (!it) return send(404);
        let xml = props(it.kind === 'folder' ? `${base}/` : base, it);
        if (it.kind === 'folder' && req.headers.depth !== '0') for (const x of v.list(it.id)) xml += props(`${base}/${encodeURIComponent(x.name)}${x.kind === 'folder' ? '/' : ''}`, x);
        return send(207, many(xml), XML);
      }
      case 'PROPPATCH': {
        // Times and attributes of Windows. They are answered with yes, or copying would stop with a warning.
        const body = await text(req), names = [...new Set([...body.matchAll(/<(?:[\w-]+:)?(Win32\w+)[\s>]/g)].map((m) => m[1]))]; if (!find(v, path)) return send(404);
        return send(207, many(`<D:response><D:href>${esc(base)}</D:href><D:propstat><D:prop>${names.map((n) => `<Z:${n} xmlns:Z="urn:schemas-microsoft-com:"/>`).join('')}</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`), XML);
      }
      case 'HEAD': case 'GET': {
        const it = find(v, path); if (!it) return send(404); if (it.kind === 'folder') return send(200, '', { 'content-type': 'text/html' });
        let a = 0, b = it.size - 1; const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ''), part = !!m && (m[1] || m[2]) && it.size > 0;
        if (part) { if (m[1]) { a = Number(m[1]); if (m[2]) b = Math.min(b, Number(m[2])); } else a = Math.max(0, it.size - Number(m[2])); if (a > b) return send(416, '', { 'content-range': `bytes */${it.size}` }); }
        res.writeHead(part ? 206 : 200, { 'content-type': typeOf(it.name), 'accept-ranges': 'bytes', etag: tag(it), 'last-modified': new Date(it.mtime || Date.now()).toUTCString(), 'content-length': Math.max(0, b - a + 1), 'cache-control': 'no-store', ...(part ? { 'content-range': `bytes ${a}-${b}/${it.size}` } : {}) });
        if (req.method === 'HEAD') return res.end();
        for (let at = a; at <= b && !res.destroyed; at += PIECE) { const got = await v.read(it.id, at, Math.min(PIECE, b - at + 1), it.version); if (!res.write(got)) await new Promise((ok) => { const go = () => { res.off('drain', go); res.off('close', go); ok(); }; res.on('drain', go); res.on('close', go); }); }
        return res.end();
      }
      case 'PUT': {
        if (!name) return send(405); if (barred(req, path)) return send(423);
        const up = find(v, path.slice(0, -1)); if (up?.kind !== 'folder') return send(409);
        let size = Number(req.headers['content-length'] ?? req.headers['x-expected-entity-length']), source;
        if (Number.isFinite(size)) source = sourceOf(req, size); else { const l = []; let n = 0; for await (const c of req) { l.push(c); n += c.length; if (n > 512 << 20) return send(411); } const all = new Uint8Array(Buffer.concat(l)); source = { size: n, read: async (x, y) => all.subarray(x, y) }; }
        const it = child(v, up.id, name); if (it?.kind === 'folder') return send(405);
        const mtime = Number(req.headers['x-oc-mtime']) * 1000 || undefined;
        if (it) await v.write(it.id, source, { mtime }); else { const id = await v.add(up.id, name, source, { mtime }); if (!size) fresh.set(id, Date.now()); }
        changed(); return send(it ? 204 : 201, '', mtime ? { 'x-oc-mtime': 'accepted' } : {});
      }
      case 'MKCOL': { if (!name || find(v, path)) return send(405); const up = find(v, path.slice(0, -1)); if (up?.kind !== 'folder') return send(409); await v.folder(up.id, name); changed(); return send(201); }
      case 'DELETE': { const it = name && find(v, path); if (!name) return send(403); if (!it) return send(404); if (barred(req, path)) return send(423); await drop(v, it); locks.delete(path.join('/').toLowerCase()); changed(); return send(204); }
      case 'MOVE': case 'COPY': {
        const to = req.headers.destination ? parts(req.headers.destination) : null, it = name && find(v, path); if (!to?.length) return send(502); if (!it) return send(404);
        if ((req.method === 'MOVE' && barred(req, path)) || barred(req, to)) return send(423);
        const up = find(v, to.slice(0, -1)); if (up?.kind !== 'folder') return send(409);
        const there = child(v, up.id, to.at(-1)), other = there && there.id !== it.id;
        if (other) {
          if (req.headers.overwrite === 'F') return send(412);
          // A program saved beside the document and now puts it in place: that is a new version of the document.
          if (there.kind === 'file' && it.kind === 'file') { await v.write(there.id, { size: it.size, read: (x, y) => v.read(it.id, x, y - x, it.version) }, { mtime: it.mtime }); if (req.method === 'MOVE') await v.forget([it.id]); changed(); return send(204); }
          await drop(v, there);
        }
        if (req.method === 'COPY') await v.copy(it.id, up.id, to.at(-1)); else { if (it.parent !== up.id) await v.move([it.id], up.id); if (it.name !== to.at(-1)) await v.rename(it.id, to.at(-1)); }
        locks.delete(path.join('/').toLowerCase()); changed(); return send(other ? 204 : 201);
      }
      case 'LOCK': {
        const body = await text(req), k = path.join('/').toLowerCase(), have = held(path); if (have && body && barred(req, path)) return send(423);
        const l = !body && have ? have : { token: `opaquelocktoken:${randomBytes(16).toString('hex')}` }; l.until = Date.now() + 3600_000; locks.set(k, l); let made = false;
        if (name && !find(v, path)) { const up = find(v, path.slice(0, -1)); if (up?.kind !== 'folder') { locks.delete(k); return send(409); } await v.add(up.id, name, { size: 0, read: async () => new Uint8Array(0) }, {}); made = true; }
        return send(made ? 201 : 200, `<?xml version="1.0" encoding="utf-8"?><D:prop xmlns:D="DAV:"><D:lockdiscovery><D:activelock><D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope><D:depth>0</D:depth><D:timeout>Second-3600</D:timeout><D:locktoken><D:href>${l.token}</D:href></D:locktoken><D:lockroot><D:href>${esc(base)}</D:href></D:lockroot></D:activelock></D:lockdiscovery></D:prop>`, { ...XML, 'lock-token': `<${l.token}>` });
      }
      case 'UNLOCK': locks.delete(path.join('/').toLowerCase()); return send(204);
      default: return send(405);
    }
  }
  return {
    async start() {
      if (server) return; const s = createServer((req, res) => { if (!/^(::ffff:)?127\.0\.0\.1$/.test(req.socket.remoteAddress ?? '')) { res.writeHead(403).end(); return; } handle(req, res).catch((e) => { log(e); if (!res.headersSent) res.writeHead(e.status ?? (e.full ? 507 : 500), { 'content-type': 'text/plain; charset=utf-8' }); res.end(e.message); }); });
      s.requestTimeout = 0; await new Promise((ok, no) => { s.once('error', no); s.listen(0, '127.0.0.1', ok); }); server = s; port = s.address().port;
    },
    get on() { return !!server; }, address: () => `http://127.0.0.1:${port}/${word}`, unc: () => `\\\\127.0.0.1@${port}\\DavWWWRoot\\${word}`,
    async stop() { const s = server; server = undefined; locks.clear(); if (s) { s.closeAllConnections(); await new Promise((ok) => { s.close(ok); }); } },
  };
}
