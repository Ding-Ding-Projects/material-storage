// A small container registry that writes down whatever it gets: Docker Hub, or Quay.io with its API beside it.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
export async function registryStandIn({ user = 'sam', token = 'a token', stale = false } = {}) {
  const notes = new Map(), blobs = new Map(), tags = new Map(), got = [], sha = (b) => createHash('sha256').update(b).digest('hex');
  const server = createServer(async (req, res) => {
    const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c), u = new URL(req.url, 'http://x'), p = u.pathname, me = `http://127.0.0.1:${server.address().port}`, json = (code, o, h = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o)); }; got.push({ line: `${req.method} ${req.url}`, headers: JSON.stringify(req.headers), body });
    if (p === '/token') return json(200, { token: req.headers.authorization === `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}` ? 'rw' : 'r', expires_in: 300 });
    if (p.startsWith('/api/v1/repository/')) return json(200, { is_public: true }); if (p === '/v2/auth/token') return json(200, { access_token: 'site' }); if (p.startsWith('/v2/repositories/')) return json(200, {});
    const a = (req.headers.authorization ?? '').slice(7), write = !['GET', 'HEAD'].includes(req.method); if (a !== 'rw' && (write || a !== 'r')) return json(401, {}, { 'www-authenticate': `Bearer realm="${me}/token",service="registry"` });
    if (p.endsWith('/tags/list')) { const n = Number(new URL(req.url, 'http://a').searchParams.get('n')), last = new URL(req.url, 'http://a').searchParams.get('last') ?? '', k = `${n} ${last}`; if (!stale || !notes.has(k)) { const l = [...tags.keys()].filter((t) => !t.startsWith('sha256:') && t > last).sort(); notes.set(k, [l.slice(0, n), l.length > n]); } const [l, more] = notes.get(k); return json(200, { tags: l }, more ? { link: `<${p}?n=${n}&last=${l.at(-1)}>; rel="next"` } : {}); } if (p.endsWith('/blobs/uploads/')) { res.writeHead(202, { location: `${p}${randomBytes(6).toString('hex')}` }); return res.end(); }
    if (req.method === 'PUT' && p.includes('/blobs/uploads/')) { const d = sha(body); if (u.searchParams.get('digest') !== `sha256:${d}`) return json(400, {}); blobs.set(d, body); res.writeHead(201); return res.end(); }
    if (p.includes('/manifests/')) { const t = p.split('/manifests/')[1]; if (req.method === 'PUT') { const o = { type: req.headers['content-type'], body }; tags.set(t, o); tags.set(`sha256:${sha(body)}`, o); res.writeHead(201); return res.end(); } if (req.method === 'DELETE') { tags.delete(t); res.writeHead(202); return res.end(); } const o = tags.get(t); if (!o) return json(404, {}); res.writeHead(200, { 'content-type': o.type }); return res.end(req.method === 'HEAD' ? undefined : o.body); }
    const b = blobs.get(p.split('sha256:')[1]); if (!b) return json(404, {}); const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? ''), x = m ? b.subarray(+m[1], +m[2] + 1) : b; res.writeHead(m ? 206 : 200, { 'content-length': x.length }); res.end(req.method === 'HEAD' ? undefined : x);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); return { got, blobs, tags, base: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } };
}
