// The host: accounts, locked files and the app itself, over plain HTTP. It needs nothing but Node.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, statfs } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { isName } from '@material-storage/core/object';
import { folderPlace } from '@material-storage/core/places/folder';
import { createAccounts, No } from './accounts.js';
import { pass } from './pass.js';
import { createProxmox } from './proxmox.js';

const MOST = 80 * 1024 * 1024, JSON_MOST = 512 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data: https:; media-src 'self' blob:; frame-src 'self' blob:; connect-src 'self' https: wss://*.web.telegram.org; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** `proxies`: how many programs of your own stand in front and add X-Forwarded-For. */
export async function createHost({ dir, web, open, firstCodeHash, title, proxies = 0, version = process.env.STORAGE_VERSION ?? '0.1.0', now, far }) {
  const accounts = await createAccounts({ dir, open, firstCodeHash, title, ...(now ? { now } : {}) }), started = Date.now(), stores = new Map(), used = new Map();
  const store = (a) => { if (!stores.has(a.id)) stores.set(a.id, folderPlace(join(dir, 'files', a.id))); return stores.get(a.id); };
  const usage = async (a) => { if (!used.has(a.id)) { let n = 0; for (const s of (await store(a).list()).values()) n += s; used.set(a.id, n); } return used.get(a.id); };
  const shared = folderPlace(join(dir, 'shared')), proxmox = await createProxmox({ dir });
  const from = (req) => { const l = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean); return (proxies > 0 && l.at(-proxies)) || req.socket.remoteAddress || ''; };

  async function body(req, most) {
    const size = Number(req.headers['content-length'] ?? NaN); if (size > most) throw new No(413, 'refused');
    const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > most) throw new No(413, 'refused'); parts.push(c); } return Buffer.concat(parts);
  }
  const json = async (req) => { if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new No(415, 'refused'); try { const v = JSON.parse((await body(req, JSON_MOST)).toString('utf8')); if (v && typeof v === 'object') return v; } catch (e) { if (e instanceof No) throw e; } throw new No(400, 'refused'); };
  const token = (req) => /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1];
  const owner = (a) => { if (!a.owner) throw new No(403, 'refused'); return a; };

  async function sendPart(req, res, place, name) {
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''), a = m ? Number(m[1]) : 0, b = m && m[2] ? Number(m[2]) + 1 : Infinity;
    const data = await place.get(name, a, b).catch((e) => { throw e.missing ? new No(404, 'missing') : e; });
    res.writeHead(m ? 206 : 200, { 'content-type': 'application/octet-stream', 'content-length': data.length, 'cache-control': 'private, max-age=31536000, immutable', ...(m ? { 'content-range': `bytes ${a}-${a + data.length - 1}/*` } : {}) });
    res.end(data);
  }
  async function api(req, res, path) {
    const [what, id] = path, is = (m, w, n = 1) => req.method === m && what === w && path.length === n;
    if (is('GET', 'about')) return { name: 'Material Storage', id: accounts.host.id, version,
      ...(accounts.host.title ? { title: accounts.host.title } : {}),
      ...(!accounts.count() && accounts.host.firstProtected ? { first: 'code' } : {}),
      accounts: accounts.count() === 0 ? 'first' : accounts.host.open ? 'open' : 'invite' };
    if (is('POST', 'accounts')) return accounts.create(await json(req), from(req));
    if (is('POST', 'sessions')) return accounts.signIn(await json(req), from(req));
    if (is('POST', 'recover')) return accounts.recover(await json(req), from(req));
    if (is('GET', 'shared', 2)) { if (!isName(id) || id[0] !== 's') throw new No(404, 'missing'); await sendPart(req, res, shared, id); return undefined; }
    const t = token(req), a = accounts.who(t);
    if (is('DELETE', 'sessions')) { await accounts.signOut(t); return {}; }
    if (what === 'pass' && path.length === 1) { await pass(req, res, new URL(req.url, 'http://x').searchParams.get('to') ?? '', { fetch: far ?? globalThis.fetch, most: MOST }); return undefined; }
    if (what === 'proxmox') { await proxmox.api(req, res, path.slice(1), { account: a, json }); return undefined; }
    if (is('GET', 'account')) return { record: a.record, owner: a.owner, limit: a.limit, used: await usage(a) };
    if (is('PUT', 'account')) return accounts.put(a, await json(req));
    if (is('PUT', 'account', 2) && id === 'password') return accounts.password(a, await json(req));
    if (is('DELETE', 'account')) { await accounts.remove(a, await json(req)); return {}; }
    if (is('GET', 'parts')) return { parts: Object.fromEntries(await store(a).list()) };
    if (what === 'parts' && path.length === 2) {
      if (!isName(id)) throw new No(400, 'refused'); const place = id[0] === 's' ? shared : store(a);
      if (req.method === 'GET') { await sendPart(req, res, place, id); return undefined; }
      if (req.method === 'PUT') {
        const had = await place.get(id, 0, 1).then(() => true, () => false); if (had) { req.resume(); return { there: true }; }
        const data = await body(req, MOST), disk = await statfs(dir).catch(() => null);
        if (a.limit && (await usage(a)) + data.length > a.limit) throw new No(507, 'full'); if (disk && disk.bavail * disk.bsize < data.length + 256 * 1024 * 1024) throw new No(507, 'full');
        await place.put(id, data); used.set(a.id, (await usage(a)) + data.length); if (id[0] === 's') { a.shares = [...(a.shares ?? []), id]; await accounts.keepShares(a); } return {};
      }
      if (req.method === 'DELETE') { if (id[0] === 's' && !a.shares?.includes(id)) throw new No(404, 'missing'); await place.remove(id); used.delete(a.id); return {}; }
    }
    if (what === 'host') {
      owner(a);
      if (is('GET', 'host')) { const d = await statfs(dir), list = []; for (const x of accounts.list()) list.push({ ...x, used: await usage(x) }); return { version, started, title: accounts.host.title, free: d.bavail * d.bsize, open: accounts.host.open, accounts: list }; }
      if (is('PUT', 'host')) return accounts.settings(await json(req));
      if (is('POST', 'host', 2) && id === 'invite') return accounts.invite();
      if (req.method === 'PUT' && path.length === 3 && id === 'accounts') { await accounts.setLimit(path[2], Number((await json(req)).limit)); return {}; }
    }
    throw new No(404, 'refused');
  }
  async function page(req, res, path) {
    if (!web) throw new No(404, 'refused'); if (req.method !== 'GET' && req.method !== 'HEAD') throw new No(405, 'refused');
    // A shared link of this host leads to the page that opens it, which brings rules of its own.
    const open = /^\/?open\/?$/.test(path) && await stat(join(web, 'open.html')).then((x) => x.isFile(), () => false); if (open) path = 'open.html';
    let f = normalize(join(web, path)); if (!f.startsWith(normalize(web) + sep) && f !== normalize(web)) throw new No(404, 'refused');
    let s = await stat(f).catch(() => null); if (!s?.isFile()) { if (extname(path)) throw new No(404, 'refused'); f = join(web, 'index.html'); s = await stat(f); }
    const lasting = /[.-][\w-]{8}\.(js|css|woff2|wasm|png|svg)$/.test(f);
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': lasting ? 'public, max-age=31536000, immutable' : 'no-cache', ...(open ? { 'referrer-policy': 'no-referrer' } : { 'content-security-policy': POLICY }) });
    if (req.method === 'HEAD') res.end(); else createReadStream(f).on('error', () => res.destroy()).pipe(res);
  }
  // Apps are other origins, and no cookies are used, so any origin may ask: without the pass it learns nothing.
  const open2 = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, range, accept, x-pass-authorization, x-github-api-version', 'access-control-allow-methods': 'GET, PUT, POST, PATCH, DELETE', 'access-control-expose-headers': 'content-range, retry-after', 'access-control-max-age': '86400' };
  const server = createServer(async (req, res) => {
    for (const [k, v] of Object.entries({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })) res.setHeader(k, v);
    try {
      let path; try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { throw new No(400, 'refused'); }
      if (!path.startsWith('/api/v1/')) return await page(req, res, path);
      for (const [k, v] of Object.entries(open2)) res.setHeader(k, v);
      if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
      const out = await api(req, res, path.slice(8).split('/').filter(Boolean));
      if (out !== undefined) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(out)); }
    } catch (e) {
      if (!(e instanceof No)) console.error(e);
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(e.status ?? 500, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(e.wait ? { 'retry-after': String(e.wait) } : {}), ...(req.complete ? {} : { connection: 'close' }) });
      res.end(JSON.stringify({ code: e instanceof No ? e.code : 'refused' }));
    }
  });
  server.on('upgrade', (req, socket, head) => { proxmox.upgrade(req, socket, head).catch(() => socket.destroy()); });
  server.requestTimeout = 30 * 60_000; server.headersTimeout = 20_000;
  return { server, accounts, listen: (port, address) => new Promise((ok, no) => { server.once('error', no); server.listen(port, address, () => ok(server.address())); }), close: () => new Promise((ok) => { proxmox.close(); server.close(() => ok()); server.closeAllConnections(); }) };
}
