// A small stand-in for Google's sign-in, Google Drive and Firebase together: only the addresses the app uses. It keeps
// Firebase's awkward habit: a password on an address that was never confirmed goes away once Google vouches for it.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const DRIVE = 'https://www.googleapis.com/auth/drive.file';
export async function googleStandIn({ email = 'kim@example.com' } = {}) {
  const s = { email, files: new Map(), users: new Map(), docs: new Map(), codes: new Map(), deny: false, box: true, full: false, failSave: 0, revoked: false, log: [] }; let n = 1;
  const pass = (u) => ({ localId: u.id, email: u.email, idToken: `id-${u.id}`, refreshToken: `re-${u.id}`, expiresIn: '3600' }), byEmail = (e) => [...s.users.values()].find((u) => u.email === e), byToken = (t) => s.users.get(String(t).slice(3));
  const user = (o) => { const u = { id: `u${n++}`, ...o }; s.users.set(u.id, u); return u; };
  const server = createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c); const raw = Buffer.concat(parts).toString(), u = new URL(req.url, 'http://x'), p = u.pathname, form = () => Object.fromEntries(new URLSearchParams(raw)), body = () => JSON.parse(raw || '{}');
    const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(o === undefined ? '' : JSON.stringify(o)); }, no = (m) => send(400, { error: { message: m } }); s.log.push(`${req.method} ${p}`);
    // ---- Google's page and passes ----
    if (p === '/auth') {
      const q = Object.fromEntries(u.searchParams), back = new URL(q.redirect_uri); back.searchParams.set('state', q.state);
      if (s.deny) back.searchParams.set('error', 'access_denied'); else { const code = `c${n++}`; s.codes.set(code, { ...q, email: s.email }); back.searchParams.set('code', code); }
      res.writeHead(302, { location: back.href }); return res.end();
    }
    if (p === '/token') {
      const f = form(); if (f.client_id !== 'desk' || f.client_secret !== 'public') return no('invalid_client'); const scope = `openid email${s.box ? ` ${DRIVE}` : ''}`;
      if (f.grant_type === 'refresh_token') return s.revoked || f.refresh_token !== 'g-refresh' ? no('invalid_grant') : send(200, { access_token: 'g-access', expires_in: 3600, scope });
      const c = s.codes.get(f.code); s.codes.delete(f.code); if (!c || c.redirect_uri !== f.redirect_uri || createHash('sha256').update(f.code_verifier).digest('base64url') !== c.code_challenge) return no('invalid_grant');
      return send(200, { access_token: 'g-access', refresh_token: 'g-refresh', id_token: `google:${c.email}`, expires_in: 3600, scope });
    }
    // ---- Drive ----
    if (p.startsWith('/drive') || p.startsWith('/upload')) {
      if (req.headers.authorization !== 'Bearer g-access') return send(401, {}); const id = /\/files\/([^/]+)$/.exec(p)?.[1];
      if (id) { const f = s.files.get(id); if (!f) return send(404, {}); if (req.method === 'DELETE') { s.files.delete(id); return send(204); } res.writeHead(200); return res.end(f.content); }
      if (req.method === 'GET') { const want = [...u.searchParams.get('q').matchAll(/key='([^']+)' and value='([^']+)'/g)]; return send(200, { files: [...s.files.values()].filter((f) => !f.trashed && want.every(([, k, v]) => f.appProperties?.[k] === v)).reverse().map((f) => ({ id: f.id, webViewLink: `https://drive.example/${f.id}` })) }); }
      if (s.full) return send(403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } });
      const f = { id: `f${n++}` }; if (p.startsWith('/upload')) { const [, a, b] = raw.split(/--ms[\w-]+(?:--)?/), cut = (x) => x.slice(x.indexOf('\r\n\r\n') + 4, -2); Object.assign(f, JSON.parse(cut(a)), { content: cut(b) }); } else Object.assign(f, body());
      s.files.set(f.id, f); return send(200, { id: f.id, webViewLink: `https://drive.example/${f.id}` });
    }
    // ---- Firebase ----
    const act = /accounts:(\w+)$/.exec(p)?.[1];
    if (act) {
      const b = body();
      if (act === 'signUp') return byEmail(b.email) ? no('EMAIL_EXISTS') : send(200, pass(user({ email: b.email, password: b.password })));
      if (act === 'signInWithPassword') { const x = byEmail(b.email); return !x?.password || x.password !== b.password ? no('INVALID_LOGIN_CREDENTIALS') : send(200, pass(x)); }
      if (act === 'signInWithIdp') {
        const e = new URLSearchParams(b.postBody).get('id_token').replace('google:', ''), holder = [...s.users.values()].find((x) => x.google === e);
        if (b.idToken) { const me = byToken(b.idToken); if (holder && holder !== me) return no('FEDERATED_USER_ID_ALREADY_LINKED'); me.google = e; return send(200, pass(me)); }
        let x = holder ?? byEmail(e), isNewUser = false; if (!x) { x = user({ email: e }); isNewUser = true; } else if (!x.google) delete x.password; x.google = e; return send(200, { ...pass(x), isNewUser });
      }
      const x = byToken(b.idToken); if (!x) return no('INVALID_ID_TOKEN');
      if (act === 'delete') { s.users.delete(x.id); return send(200, {}); }
      if (act === 'update') { if (b.password) x.password = b.password; if (b.deleteProvider) delete x.google; return send(200, pass(x)); }
    }
    const d = /\/documents\/accounts\/(\w+)$/.exec(p)?.[1];
    if (d) {
      if (req.headers.authorization !== `Bearer id-${d}`) return send(403, {}); const was = s.docs.get(d); if (req.method === 'GET') return was ? send(200, was) : send(404, {});
      if (s.failSave && !--s.failSave) return send(500, {}); const b = body(), rev = Number(b.fields.rev.integerValue); if (rev !== Number(was?.fields.rev.integerValue ?? 0) + 1) return send(403, {}); s.docs.set(d, b); return send(200, b);
    }
    return send(404, {});
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${server.address().port}`;
  return Object.assign(s, {
    base, config: { firebase: { apiKey: 'demo', projectId: 'demo-storage', emulator: { auth: base, firestore: base } }, google: { clientId: 'desk', clientSecret: 'public', sites: { auth: `${base}/auth`, token: `${base}/token`, api: `${base}/drive`, upload: `${base}/upload` } } },
    keyFiles: () => [...s.files.values()].filter((f) => f.appProperties?.ms === 'key'), record: (e = s.email) => JSON.parse(s.docs.get(byEmail(e).id).fields.record.stringValue), close: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }),
  });
}
