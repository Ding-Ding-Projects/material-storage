// Made-up GitHub, Docker Hub and a host of one's own, behind https under their real names. They only exist inside the test.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:https';
import { createServer as plain, request } from 'node:http';
import { createSocket } from 'node:dgram';
import { githubStandIn } from '../../core/test/github-stand-in.mjs';
import { createHost } from '../../host/src/server.js';

export const HUB = { user: 'sam', token: `dckr_pat_${randomBytes(15).toString('base64url')}` }, GITHUB = `gho_${randomBytes(18).toString('hex')}`;
export function dockerHub() {
  const blobs = new Map(), tags = new Set(), pass = { r: randomBytes(12).toString('hex'), rw: randomBytes(12).toString('hex') };
  return Object.assign(plain(async (req, res) => {
    const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c), u = new URL(req.url, 'http://x'), p = u.pathname, json = (code, o, h = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
    if (p === '/token') { const mine = req.headers.authorization === `Basic ${Buffer.from(`${HUB.user}:${HUB.token}`).toString('base64')}`; return json(200, { token: mine ? pass.rw : pass.r, expires_in: 300 }); }
    const a = (req.headers.authorization ?? '').slice(7), write = !['GET', 'HEAD'].includes(req.method); if (a !== pass.rw && (write || a !== pass.r)) return json(401, {}, { 'www-authenticate': 'Bearer realm="https://auth.docker.io/token",service="registry.docker.io"' });
    // Only the primary repository exists in this fixture. Discovery stops
    // after three missing siblings, just as it does at the real service.
    if (p.endsWith('/tags/list')) return p === '/v2/sam/material-storage-files/tags/list'
      ? json(200, { tags: [...tags] }) : json(404, { errors: [{ code: 'NAME_UNKNOWN' }] });
    if (p.endsWith('/blobs/uploads/')) { res.writeHead(202, { location: `${p}${randomBytes(6).toString('hex')}` }); return res.end(); }
    if (req.method === 'PUT' && p.includes('/blobs/uploads/')) { const d = createHash('sha256').update(body).digest('hex'); if (u.searchParams.get('digest') !== `sha256:${d}`) return json(400, {}); blobs.set(d, body); res.writeHead(201); return res.end(); }
    if (p.includes('/manifests/')) { tags.add(p.split('/').pop()); res.writeHead(201); return res.end(); }
    const b = blobs.get(p.split('sha256:')[1]); if (!b) return json(404, {}); const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? ''), x = m ? b.subarray(+m[1], +m[2] + 1) : b; res.writeHead(m ? 206 : 200, { 'content-length': x.length }); return res.end(req.method === 'HEAD' ? undefined : x);
  }), { empty() { blobs.clear(); tags.clear(); } });
}
const listen = (s, port, at) => new Promise((ok, no) => { s.once('error', no); s.listen(port, at, ok); });
/** `good` and `bad` are { key, cert }. `at` is where everything answers, `names` where the name server does. */
export async function places({ dir, good, bad, at, names: ns, home }) {
  const gh = await githubStandIn({ token: GITHUB }), hub = dockerHub(), own = await createHost({ dir, open: true }), seen = []; await listen(hub, 0, '127.0.0.1'); await own.listen(8787, home);
  const to = (name) => (/github/.test(name) ? { host: '127.0.0.1', port: new URL(gh.base).port } : /docker/.test(name) ? { host: '127.0.0.1', port: hub.address().port } : { host: home, port: 8787 });
  const front = createServer(good, (req, res) => {
    const name = req.headers.host; seen.push(`${name} ${req.method}`); const r = request({ ...to(name), method: req.method, path: req.url, headers: req.headers }, (x) => { const h = { ...x.headers }; if (h.location) h.location = h.location.replace(/^http:\/\/localhost:\d+/, 'https://release-assets.githubusercontent.com'); res.writeHead(x.statusCode, h); x.pipe(res); }); r.on('error', () => res.destroy()); req.pipe(r);
  });
  const open = plain((req, res) => { seen.push(`open ${req.method} ${req.url}`); res.end('{}'); }); await listen(front, 443, at); await listen(open, 80, at);
  const dns = createSocket('udp4', (q, from) => { let i = 12; while (q[i]) i += q[i] + 1; const four = q.readUInt16BE(i + 1) === 1, a = Buffer.concat([q.subarray(0, 2), Buffer.from([0x81, 0x80, 0, 1, 0, four ? 1 : 0, 0, 0, 0, 0]), q.subarray(12, i + 5), ...(four ? [Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 1, 0, 4, ...at.split('.').map(Number)])] : [])]); dns.send(a, from.port, from.address); }); await new Promise((ok) => dns.bind(53, ns, ok));
  return { seen, empty() { gh.s.repos.clear(); hub.empty(); }, trust: (ok) => front.setSecureContext(ok ? good : bad), close() { for (const s of [front, open, hub]) { s.close(); s.closeAllConnections(); } dns.close(); void gh.close(); void own.close?.(); } };
}
