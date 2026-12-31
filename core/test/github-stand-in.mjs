// A small stand-in for GitHub: the few addresses the app uses, with GitHub's own refusals.
import { createServer } from 'node:http';
export async function githubStandIn({ login = 'sam', token = 'gho_test' } = {}) {
  const s = { repos: new Map(), log: [], limit: 0, breakUpload: 0, answers: [] }; let id = 1;
  const repo = (n, o = {}) => { s.repos.set(n, { name: n, private: false, files: new Map(), releases: [], ...o }); return s.repos.get(n); };
  const server = createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c); const raw = Buffer.concat(parts), u = new URL(req.url, 'http://x'), p = u.pathname, mine = req.headers.authorization === `Bearer ${token}`;
    const send = (code, o, h = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(o === undefined ? '' : JSON.stringify(o)); }, body = () => JSON.parse(raw.toString() || '{}'), page = (l) => { const n = Number(u.searchParams.get('per_page') ?? 30), k = Number(u.searchParams.get('page') ?? 1); return l.slice((k - 1) * n, k * n); };
    s.log.push(`${req.method} ${p}`);
    if (p === '/login/device/code') return send(200, { device_code: 'd', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 });
    if (p === '/login/oauth/access_token') return send(200, s.answers.shift() ?? { access_token: token });
    if (p.startsWith('/raw/')) { const a = [...s.repos.values()].flatMap((r) => r.releases).flatMap((r) => r.assets).find((x) => x.id === Number(p.slice(5))); if (req.headers.authorization) return send(400, { message: 'Only one auth mechanism allowed' }); const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? ''); const b = m ? a.data.subarray(Number(m[1]), Number(m[2]) + 1) : a.data; res.writeHead(m ? 206 : 200); return res.end(b); }
    const pub = /^\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/.exec(p); // what anyone can fetch, without a sign-in
    if (pub) { const r = pub[1] === login && s.repos.get(pub[2]), f = !r?.private && r?.releases.find((y) => y.tag_name === pub[3])?.assets.find((y) => y.name === pub[4]); if (!f) return send(404, {}); const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? ''), b = m ? f.data.subarray(Number(m[1]), Number(m[2]) + 1) : f.data; res.writeHead(m ? 206 : 200, { 'content-length': b.length }); return res.end(b); }
    if (req.headers.authorization && !mine) return send(401, { message: 'Bad credentials' });
    if (s.limit > 0 && s.limit-- === 1) return send(403, { message: 'You have exceeded a secondary rate limit' }, { 'retry-after': '30' });
    if (p === '/user') return mine ? send(200, { login }) : send(401, {});
    if (p === '/user/repos' && req.method === 'POST') { const b = body(); if (s.repos.has(b.name)) return send(422, {}); repo(b.name, { private: b.private }); return send(201, {}); }
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(p), r = m && m[1] === login && s.repos.get(m[2]), rest = m?.[3] ?? ''; if (!r) return send(404, { message: 'Not Found' });
    if (req.method !== 'GET' && !mine) return send(404, {});
    if (!rest) return send(200, { private: r.private, permissions: { push: mine } });
    if (rest === '/contents') return r.files.size ? send(200, [...r.files.keys()].map((n) => ({ name: n.split('/')[0] }))) : send(404, {});
    let x;
    if ((x = /^\/contents\/(.+)$/.exec(rest))) { const f = r.files.get(x[1]); if (req.method === 'GET') return !f ? send(404, {}) : /raw/.test(req.headers.accept) ? (res.writeHead(200), res.end(f.data)) : send(200, { sha: f.sha }); const b = body(); if (f && b.sha !== f.sha) return send(409, {}); if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b.content) || b.content.length % 4) return send(422, {}); r.files.set(x[1], { sha: `s${id++}`, data: Buffer.from(b.content, 'base64') }); return send(201, {}); }
    if (rest === '/releases') { if (req.method === 'POST') { const rel = { id: id++, tag_name: body().tag_name, assets: [] }; r.releases.unshift(rel); return send(201, { id: rel.id }); } return send(200, page(r.releases).map((y) => ({ id: y.id, tag_name: y.tag_name }))); }
    if ((x = /^\/releases\/(\d+)\/assets$/.exec(rest))) { const rel = r.releases.find((y) => y.id === Number(x[1])); if (!rel) return send(404, {}); if (req.method === 'GET') return send(200, page(rel.assets).map(({ data, ...a }) => ({ ...a, size: data.length }))); const name = u.searchParams.get('name'); if (rel.assets.length >= 1000 || rel.assets.some((a) => a.name === name)) return send(422, {}); if (s.breakUpload > 0) { s.breakUpload--; rel.assets.push({ id: id++, name, state: 'starter', data: Buffer.alloc(0) }); return send(502, {}); } const a = { id: id++, name, state: 'uploaded', data: raw }; rel.assets.push(a); if (s.loseAnswer) { s.loseAnswer = false; return req.socket.destroy(); } return send(201, { id: a.id, name, size: raw.length }); }
    if ((x = /^\/releases\/assets\/(\d+)$/.exec(rest))) { const rel = r.releases.find((y) => y.assets.some((a) => a.id === Number(x[1]))); if (!rel) return send(404, {}); if (req.method === 'DELETE') { rel.assets = rel.assets.filter((a) => a.id !== Number(x[1])); return send(204); } res.writeHead(302, { location: `http://${req.headers.host.startsWith('files.') ? req.headers.host.replace('files.', 'parts.') : `localhost:${server.address().port}`}/raw/${x[1]}` }); return res.end(); }
    return send(404, {});
  });
  await new Promise((ok) => server.listen(0, ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { s, base, repo, token, login, close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}
