// A small stand-in for GitHub's side of a lasting link: repositories with branches, Pages, keys, and what anyone can read.
// `full` says whether the sign-in may also turn on Pages and add keys, as the one of GitHub's own program may.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
export async function pageStandIn({ login = 'sam', token = 'gho_page', full = true } = {}) {
  const s = { repos: new Map(), log: [], full, builds: 0 }, sha = (b) => createHash('sha1').update(b).digest('hex');
  const repo = (n, o = {}) => { s.repos.set(n, { private: false, branches: new Map(), pages: null, keys: [], actions: true, ...o }); return s.repos.get(n); };
  const server = createServer(async (req, res) => {
    const l = []; for await (const c of req) l.push(c); const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), mine = req.headers.authorization === `Bearer ${token}`, body = () => JSON.parse(Buffer.concat(l).toString() || '{}'); s.log.push(`${req.method} ${p}`);
    const send = (code, o, h = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', ...h }); res.end(o === undefined ? '' : typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o)); }; if (req.method === 'OPTIONS') return send(204);
    let m = /^\/site\/([^/]+)\/(.*)$/.exec(p); // what GitHub Pages would show
    if (m) { const r = s.repos.get(m[1]), f = r?.pages && r.branches.get(r.pages.source.branch); if (!f) return send(404, 'no site'); const hit = f.get(m[2] === '' || m[2].endsWith('/') ? `${m[2]}index.html` : m[2]); return send(hit ? 200 : 404, hit ?? f.get('404.html') ?? '', { 'content-type': 'text/html; charset=utf-8' }); }
    if ((m = /^\/raw\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(p))) { const f = s.repos.get(m[2])?.branches.get(m[3])?.get(m[4]); return f ? send(200, f, { 'content-type': 'text/plain' }) : send(404, ''); }
    if (p === '/meta') return send(200, { ssh_keys: ['ssh-ed25519 AAAAhost'] }); if (p === '/user') return mine ? send(200, { login }) : send(401, {});
    m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(p); const r = m && m[1] === login && s.repos.get(m[2]), rest = m?.[3] ?? ''; if (!r || (r.private && !mine)) return send(404, {}); if (req.method !== 'GET' && !mine) return send(404, {});
    const ref = (n) => u.searchParams.get('ref') ?? n ?? 'main'; let x; if (!rest) return send(200, { private: r.private, permissions: { push: mine }, default_branch: 'main' });
    if (rest === '/contents') { const f = r.branches.get(ref()); return f?.size ? send(200, [...new Set([...f.keys()].map((n) => n.split('/')[0]))].map((name) => ({ name }))) : send(404, {}); }
    if ((x = /^\/contents\/(.+)$/.exec(rest))) {
      const b = req.method === 'GET' ? {} : body(), n = ref(b.branch), f = r.branches.get(n), have = f?.get(x[1]); if (req.method === 'GET') return have === undefined ? send(404, {}) : /raw/.test(req.headers.accept ?? '') ? send(200, have, { 'content-type': 'text/plain' }) : send(200, { sha: sha(have), size: have.length, content: have.toString('base64').replace(/(.{60})/g, '$1\n') });
      if (!f && n !== 'main') return send(404, { message: 'Branch not found' }); if (have !== undefined && b.sha !== sha(have)) return send(409, {}); const g = f ?? r.branches.set('main', new Map()).get('main'); if (req.method === 'DELETE') g.delete(x[1]); else { if (typeof b.content !== 'string' || b.content.length % 4) return send(422, {}); g.set(x[1], Buffer.from(b.content, 'base64')); } if (r.pages && n === r.pages.source.branch) s.builds++; return send(200, {});
    }
    if (rest === '/git/trees') { if (!r.branches.size) return send(409, {}); s.tree = body().tree; return send(201, { sha: 't1' }); } if (rest === '/git/commits') return send(201, { sha: 'c1' }); if (rest === '/git/refs') { const n = body().ref.replace('refs/heads/', ''); if (r.branches.has(n)) return send(422, {}); r.branches.set(n, new Map(s.tree.map((t) => [t.path, Buffer.from(t.content)]))); return send(201, {}); }
    if (!s.full && /^\/(pages|keys|actions)/.test(rest) && !(rest === '/pages' && req.method === 'GET' && r.pages)) return send(rest === '/pages' && req.method === 'GET' ? 404 : 403, {});
    const site = () => ({ html_url: `http://127.0.0.1:${server.address().port}/site/${m[2]}/`, source: r.pages.source }); if (rest === '/pages') { if (req.method === 'GET') return r.pages ? send(200, site()) : send(404, {}); if (r.pages) return send(409, {}); r.pages = { source: body().source }; return send(201, site()); }
    if (rest === '/keys') { const k = { id: r.keys.length + 7, ...body() }; r.keys.push(k); return send(201, { id: k.id }); } if ((x = /^\/keys\/(\d+)$/.exec(rest))) { r.keys = r.keys.filter((k) => k.id !== Number(x[1])); return send(204); }
    if (rest === '/actions/permissions') { if (req.method === 'PUT') { r.actions = body().enabled; return send(204); } return send(200, { enabled: r.actions }); } return send(404, {});
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${server.address().port}`; return { s, base, repo, login, token, close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}
