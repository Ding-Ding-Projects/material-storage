// Hands a request of the web version on to GitHub or Docker Hub, and the answer back. A browser may not
// ask those itself: they do not allow other websites. Only people signed in here can use it, only these
// addresses can be reached, and what passes is locked. Nothing is kept and nothing is written down.
import { Readable } from 'node:stream';
import { No } from './accounts.js';

const EXACT = new Set(['api.github.com', 'uploads.github.com', 'registry-1.docker.io', 'auth.docker.io', 'hub.docker.com', 'quay.io']), BUCKET = /^[\w-]+\.s3\.hf\.co$/;
/** Where those two send a download on to. A pass is never sent along to these. */
const STORES = /^([\w-]+\.githubusercontent\.com|production\.cloudflare\.docker\.com|[\w-]+\.cloudfront\.net|docker-images-prod\.[\w-]+\.r2\.cloudflarestorage\.com|[\w.-]+\.docker\.com|[\w-]+\.quay\.io|[\w.-]+\.hf\.co|quayio-production-s3\.s3\.(?:[\w-]+\.)?amazonaws\.com)$/;
const SENT = ['accept', 'content-type', 'range', 'authorization', 'x-github-api-version', 'x-amz-content-sha256', 'x-amz-date'], BACK = ['content-type', 'content-length', 'content-range', 'location', 'link', 'www-authenticate', 'docker-content-digest', 'docker-upload-uuid', 'retry-after', 'ratelimit-limit', 'ratelimit-remaining', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-ratelimit-resource', 'x-oauth-scopes'];

export function allowed(address, { stores = false } = {}) {
  let u; try { u = new URL(address); } catch { return null; } if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  if (EXACT.has(u.hostname) || BUCKET.test(u.hostname) || (u.hostname === 'huggingface.co' && u.pathname.startsWith('/api/buckets/'))) return u; if (u.hostname === 'github.com' && (/^\/login\/(device\/code|oauth\/access_token)$/.test(u.pathname) || /^\/[\w.-]+\/[\w.-]+\/releases\/download\//.test(u.pathname))) return u;
  return stores && STORES.test(u.hostname) ? u : null;
}
export async function pass(req, res, to, { fetch = globalThis.fetch, most }) {
  let u = allowed(to); if (!u) throw new No(403, 'refused'); const size = Number(req.headers['content-length'] ?? 0); if (size > most) throw new No(413, 'refused');
  const headers = {}; for (const h of SENT) if (req.headers[h] && h !== 'authorization') headers[h] = req.headers[h]; if (req.headers['x-pass-authorization']) headers.authorization = req.headers['x-pass-authorization']; headers['user-agent'] = 'material-storage';
  const has = !['GET', 'HEAD'].includes(req.method), stop = new AbortController(); res.on('close', () => stop.abort()); if (has) headers['content-length'] = String(size);
  let r;
  try {
    r = await fetch(u, { method: req.method, headers, redirect: 'manual', signal: stop.signal, ...(has && size ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
    for (let i = 0; i < 5 && !has && r.status >= 300 && r.status < 400 && r.headers.get('location'); i++) {
      const next = allowed(new URL(r.headers.get('location'), u).href, { stores: true }); await r.body?.cancel(); if (!next) throw new No(502, 'refused');
      if (next.origin !== u.origin) delete headers.authorization; u = next; r = await fetch(u, { method: req.method, headers, redirect: 'manual', signal: stop.signal });
    }
  } catch (e) { if (e instanceof No) throw e; if (stop.signal.aborted) return; throw new No(502, 'away'); }
  const out = { 'cache-control': 'no-store' }; for (const h of BACK) { const v = r.headers.get(h); if (v !== null && !(h === 'content-length' && r.headers.get('content-encoding'))) out[h] = v; }
  res.writeHead(r.status, out); if (!r.body || req.method === 'HEAD') { res.end(); return; }
  Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
}
