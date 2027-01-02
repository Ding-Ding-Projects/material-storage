// A small container registry that writes down whatever it gets: Docker Hub, or Quay.io with its API beside it. Every repository
// is kept apart. As at Docker Hub, one that is not there is made by what is sent there, public or private as the person set it
// (`fresh`), a person may have `privates` private ones, and somebody without a sign-in cannot tell a private one from none.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
const sha = (b) => createHash('sha256').update(b).digest('hex');
export async function registryStandIn({ user = 'sam', token = 'a token', stale = false, fresh = 'public', privates = 1, may = 'manage', slow = 0 } = {}) {
  const repos = new Map(), got = [], owner = user.split('+')[0], notes = new Map(), is = { silent: null, closed: false }, s = { is, fresh, privates, may, slow, fail: null, made: [], most: {} };
  const make = (name, open) => { if (!open && [...repos.values()].filter((r) => !r.open).length >= s.privates) return null; const r = { name, open, tags: new Map(), blobs: new Map(), about: {} }; repos.set(name, r); return r; };
  const real = (r) => [...r.tags.keys()].filter((t) => !t.startsWith('sha256:'));
  const drop = (r, t) => { const o = r.tags.get(t); if (!o) return false; for (const [k, x] of r.tags) if (k === t || x.body.equals(o.body)) r.tags.delete(k); return true; };
  const server = createServer(async (req, res) => {
    const c = []; for await (const x of req) c.push(x); const body = Buffer.concat(c), u = new URL(req.url, 'http://x'), p = u.pathname, me = `http://127.0.0.1:${server.address().port}`, end = (code, h = {}, b) => { res.writeHead(code, h); res.end(b); }, json = (code, o, h = {}) => end(code, { 'content-type': 'application/json', ...h }, JSON.stringify(o));
    got.push({ line: `${req.method} ${req.url}`, headers: JSON.stringify(req.headers), body }); if (s.slow) await new Promise((ok) => setTimeout(ok, s.slow));
    if (is.silent?.test(req.url)) return; // takes the question and never answers it
    const bad = s.fail?.(req.method, p, req.headers); if (bad === 'cut') return req.socket.destroy(); if (bad) return json(bad, { message: 'no' }, bad === 429 ? { 'retry-after': '1' } : {});
    if (p === '/token') { const a = req.headers.authorization; if (a && a !== `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`) return json(401, {}); return json(200, { token: a ? 'rw' : 'r', expires_in: 300 }); }
    if (p.startsWith('/api/v1/repository/')) return json(200, { is_public: true });
    // Docker Hub's own site.
    if (p === '/v2/auth/token') return json(200, { access_token: 'site' });
    const site = req.headers.authorization === 'Bearer site';
    if (p === `/v2/namespaces/${owner}/repositories` && req.method === 'POST') { if (!site) return json(401, {}); if (s.may !== 'manage') return json(403, {}); const o = JSON.parse(body), name = `${owner}/${o.name}`; if (repos.has(name)) return json(400, { message: 'there already' }); const r = make(name, !o.is_private); if (!r) return json(403, {}); r.about = { description: o.description, full_description: o.full_description }; s.made.push(name); return json(201, { name: o.name }); }
    // The list of a person's repositories. Private ones are held back without a word from whoever has no sign-in, as Docker writes it.
    if (p === `/v2/namespaces/${owner}/repositories` && req.method === 'GET') { const size = Number(u.searchParams.get('page_size') ?? 10), page = Number(u.searchParams.get('page') ?? 1), l = [...repos.values()].filter((x) => (x.open || (site && !s.hides)) && x.name.split('/')[1].includes(u.searchParams.get('name') ?? '')); if (page > 1 && (page - 1) * size >= l.length) return json(404, {}); return json(200, { count: l.length, next: page * size < l.length ? `${me}${p}?page=${page + 1}` : null, previous: null, results: l.slice((page - 1) * size, page * size).map((x) => ({ name: x.name.split('/')[1], namespace: owner, is_private: !x.open })) }); }
    if (p.startsWith('/v2/repositories/')) {
      const [ns, n, , tag] = p.split('/').slice(3), r = repos.get(`${ns}/${n}`); if (!r || (!site && !r.open)) return json(404, {});
      if (req.method === 'PATCH') { Object.assign(r.about, JSON.parse(body)); return json(200, r.about); } if (req.method === 'DELETE') return s.may === 'write' ? json(403, {}) : end(drop(r, tag) ? 204 : 404); return json(200, { description: '', is_private: !r.open, ...r.about });
    }
    const name = /^\/v2\/(.+?)\/(tags|blobs|manifests)\//.exec(p)?.[1], a = (req.headers.authorization ?? '').slice(7), write = !['GET', 'HEAD'].includes(req.method); let r = repos.get(name);
    if (a !== 'rw' && (write || a !== 'r' || !r?.open)) return json(401, {}, { 'www-authenticate': `Bearer realm="${me}/token",service="registry"` });
    if (is.closed && write) return json(403, {});
    if (!r && write && p.endsWith('/blobs/uploads/') && req.method === 'POST') { /* made by the first thing that arrives */ } else if (!r && write && req.method === 'PUT') { if (!name.startsWith(`${owner}/`)) return json(403, {}); r = make(name, s.fresh === 'public'); if (!r) return json(403, { errors: [{ code: 'DENIED' }] }); } else if (!r) return json(404, { errors: [{ code: 'NAME_UNKNOWN' }] });
    if (p.endsWith('/tags/list')) { const n = Math.min(stale ? 50 : 1e9, Number(u.searchParams.get('n'))), last = u.searchParams.get('last') ?? '', k = `${name} ${n} ${last}`; if (!stale || !notes.has(k)) { const l = real(r).filter((t) => t > last).sort(); notes.set(k, [l.slice(0, n), l.length > n]); } const [l, more] = notes.get(k); return json(200, { tags: l }, more ? { link: `<${p}?n=${n}&last=${l.at(-1)}>; rel="next"` } : {}); }
    if (p.endsWith('/blobs/uploads/')) return end(202, { location: `${p}${randomBytes(6).toString('hex')}` });
    if (req.method === 'PUT' && p.includes('/blobs/uploads/')) { const d = sha(body); if (u.searchParams.get('digest') !== `sha256:${d}`) return json(400, {}); r.blobs.set(d, body); return end(201); }
    if (p.includes('/manifests/')) {
      const t = p.split('/manifests/')[1]; if (req.method === 'PUT') { const o = { type: req.headers['content-type'], body }; r.tags.set(t, o); r.tags.set(`sha256:${sha(body)}`, o); s.most[name] = Math.max(s.most[name] ?? 0, real(r).length); return end(201); }
      if (req.method === 'DELETE') { if (stale && !t.startsWith('sha256:')) return end(405); drop(r, t); return end(202); } const o = r.tags.get(t); if (!o) return json(404, {}); return end(200, { 'content-type': o.type, 'docker-content-digest': `sha256:${sha(o.body)}` }, req.method === 'HEAD' ? undefined : o.body);
    }
    const b = r.blobs.get(p.split('sha256:')[1]); if (!b) return json(404, {}); const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? ''), x = m ? b.subarray(+m[1], +m[2] + 1) : b; end(m ? 206 : 200, { 'content-length': x.length }, req.method === 'HEAD' ? undefined : x);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  // All repositories as one map, which stays true when it is kept or copied.
  const all = (k) => { const gone = new Map(), of = (x) => [...repos.values()].find((r) => r[k].has(x))?.[k], list = () => [...repos.values()].flatMap((r) => [...r[k]]); return { get: (x) => of(x)?.get(x), has: (x) => !!of(x), get size() { return list().length; }, keys: () => list().map(([x]) => x)[Symbol.iterator](), values: () => list().map(([, v]) => v)[Symbol.iterator](), entries: () => list()[Symbol.iterator](), [Symbol.iterator]: () => list()[Symbol.iterator](), set: (x, v) => { const m = of(x) ?? gone.get(x); if (!m) throw new Error('no repository has that'); m.set(x, v); }, delete: (x) => { let was = false; for (const r of repos.values()) if (r[k].delete(x)) { was = true; gone.set(x, r[k]); } return was; }, clear: () => { for (const r of repos.values()) r[k].clear(); } }; };
  return Object.assign(s, { got, repos, make, drop, real, blobs: all('blobs'), tags: all('tags'), base: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } });
}
