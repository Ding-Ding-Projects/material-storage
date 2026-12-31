// Storage at Docker Hub: each part is one small image with one layer, in a public repository of the
// person. The name of a tag says everything needed to fetch the part, "name.size.digest", so reading
// asks for no manifest and does not count as a download of an image.
import { sodium } from '../sodium.js';
import { utf8 } from '../bytes.js';
import { isName } from '../object.js';
import { PlaceError } from './memory.js';
import { talker } from './web.js';

const MANIFEST = 'application/vnd.oci.image.manifest.v1+json', TYPE = 'application/vnd.material-storage.part';
const hex = async (b) => sodium.to_hex(sodium.crypto_hash_sha256(b));
const EMPTY = utf8('{}');
export const DOCKER_REPO = 'material-storage-files';

export function dockerPlace({ user, repo = DOCKER_REPO, token, fetch = (...a) => globalThis.fetch(...a), registry = 'https://registry-1.docker.io', hub = 'https://hub.docker.com', gap = 300, ...rest }) {
  const t = talker({ who: 'Docker Hub', fetch, gap, ...rest }), now = rest.now ?? Date.now, name = `${user.toLowerCase()}/${repo}`, passes = new Map();
  const tags = new Map(); let record = null, emptyThere = false; // name -> { tag, size, digest }
  async function pass(challenge, scope, signal) {
    const m = Object.fromEntries([...String(challenge).matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]])); if (!m.realm) return null;
    const u = new URL(m.realm); if (u.protocol !== 'https:' && registry.startsWith('https:')) throw new PlaceError('Docker Hub could not be reached safely.');
    if (m.service) u.searchParams.set('service', m.service); u.searchParams.set('scope', scope);
    const res = await t.ask(u.href, { signal, headers: token ? { authorization: `Basic ${btoa(`${user}:${token}`)}` } : {} }), o = await res.json(), p = { token: o.token ?? o.access_token, until: now() + Math.max(30, (o.expires_in ?? 60) - 30) * 1000 };
    passes.set(scope, p); return p;
  }
  /** One request to the registry. The first answer says where passes come from. */
  async function call(path, { write = false, ok = [], headers = {}, ...o } = {}) {
    const scope = `repository:${name}:${write ? 'pull,push' : 'pull'}`, url = /^https?:/.test(path) ? path : `${registry}/v2/${name}/${path}`;
    if (new URL(url).origin !== new URL(registry).origin) throw new PlaceError('Docker Hub did not accept that.');
    for (let turn = 0; ; turn++) {
      const p = passes.get(scope), good = p && p.until > now() ? p.token : null, res = await t.ask(url, { ...o, ok: [401, ...ok], headers: { ...headers, ...(good ? { authorization: `Bearer ${good}` } : {}) } });
      if (res.status !== 401) return res;
      await res.body?.cancel?.(); passes.delete(scope);
      if (turn || !(await pass(res.headers.get('www-authenticate'), scope, o.signal))) throw new PlaceError('Docker Hub does not accept this sign-in any more. Connect it again.', { signIn: true });
    }
  }
  async function load(signal) {
    const all = []; let path = 'tags/list?n=1000';
    while (path) { const r = await call(path, { signal, ok: [404] }); if (r.status === 404) break; all.push(...((await r.json()).tags ?? [])); const next = /<([^>]+)>;\s*rel="?next/.exec(r.headers.get('link') ?? '')?.[1]; path = next ? new URL(next, registry).href : ''; }
    tags.clear(); record = null;
    for (const tag of all) { const [n, size, digest] = tag.split('.'); if (!/^[0-9a-f]{64}$/.test(digest ?? '') || !/^\d+$/.test(size)) continue; if (isName(n)) tags.set(n, { tag, size: Number(size), digest }); else if (/^record-\d+$/.test(n)) { const rev = Number(n.slice(7)); if (!record || rev > record.rev) record = { rev, tag, digest, size: Number(size) }; } }
  }
  async function blob(bytes, digest, signal) {
    const start = await call('blobs/uploads/', { method: 'POST', write: true, signal }); await start.body?.cancel?.();
    const u = new URL(start.headers.get('location'), `${registry}/v2/${name}/`); u.searchParams.set('digest', `sha256:${digest}`);
    const r = await call(u.href, { method: 'PUT', write: true, signal, ms: 1_800_000, body: bytes, headers: { 'content-type': 'application/octet-stream' } }); await r.body?.cancel?.();
  }
  async function keep(n, bytes, signal) {
    await t.pace(signal); const d = await hex(bytes), e = await hex(EMPTY), tag = `${n}.${bytes.length}.${d}`;
    if (!emptyThere) { const h = await call(`blobs/sha256:${e}`, { method: 'HEAD', write: true, ok: [404], signal }); if (h.status === 404) await blob(EMPTY, e, signal); emptyThere = true; }
    await blob(bytes, d, signal);
    const m = { schemaVersion: 2, mediaType: MANIFEST, artifactType: TYPE, config: { mediaType: 'application/vnd.oci.empty.v1+json', digest: `sha256:${e}`, size: 2 }, layers: [{ mediaType: 'application/octet-stream', digest: `sha256:${d}`, size: bytes.length }] };
    const r = await call(`manifests/${tag}`, { method: 'PUT', write: true, signal, body: JSON.stringify(m), headers: { 'content-type': MANIFEST } }); await r.body?.cancel?.();
    return { tag, size: bytes.length, digest: d };
  }
  async function fetchBlob(p, from, end, signal) {
    const res = await call(`blobs/sha256:${p.digest}`, { signal, ms: 1_800_000, headers: from || end < p.size ? { range: `bytes=${from}-${end - 1}` } : {} }), b = new Uint8Array(await res.arrayBuffer());
    return b.length === end - from ? b : b.slice(from, end);
  }
  /** Deleting goes through the site's own address, and needs a token that may delete. */
  async function forget(tag, signal) {
    const s = await t.ask(`${hub}/v2/auth/token`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: user, secret: token }) }), { access_token: a } = await s.json();
    const r = await t.ask(`${hub}/v2/repositories/${name}/tags/${tag}/`, { method: 'DELETE', signal, ok: [403, 404], headers: { authorization: `Bearer ${a}` } }); await r.body?.cancel?.(); return r.status !== 403;
  }
  return {
    id: `docker ${name}`, kind: 'dockerhub', user, repo, web: `https://hub.docker.com/r/${name}`, pausedUntil: t.pausedUntil,
    /** Where anyone can fetch it without a sign-in. */
    publicAt: (n) => { const p = tags.get(n); return p && { registry, repo: name, digest: p.digest }; },
    async list({ signal } = {}) { await load(signal); return new Map([...tags].map(([n, p]) => [n, p.size])); },
    async put(n, bytes, { signal } = {}) { tags.set(n, await keep(n, bytes, signal)); },
    async get(n, from = 0, to = Infinity, { signal } = {}) { if (!tags.has(n)) await load(signal); const p = tags.get(n); if (!p) throw new PlaceError('This part is not there.', { missing: true }); return fetchBlob(p, from, Math.min(to, p.size), signal); },
    async remove(n, { signal } = {}) { const p = tags.get(n); if (!p) return true; const ok = await forget(p.tag, signal); if (ok) tags.delete(n); return ok; },
    async readRecord({ signal } = {}) { await load(signal); return record ? JSON.parse(new TextDecoder().decode(await fetchBlob(record, 0, record.size, signal))) : null; },
    async writeRecord(r, { signal } = {}) { const old = record; const k = await keep(`record-${r.rev}`, utf8(JSON.stringify(r)), signal); record = { rev: r.rev, ...k }; if (old && old.rev !== r.rev) await forget(old.tag, signal).catch(() => {}); },
    /** Whether the user name and the token belong together and may write. */
    async check({ signal } = {}) {
      // A repository with somebody's own images in it is left alone. One that is not there is made by the first part.
      if (repo !== DOCKER_REPO) { const r = await call('tags/list?n=100', { signal, ok: [404] }), l = r.status === 404 ? [] : (await r.json()).tags ?? []; if (l.some((x) => !/^[\w-]+\.\d+\.[0-9a-f]{64}$/.test(x))) throw new PlaceError(`The repository ${repo} holds something else already. Choose another name.`, { status: 409 }); }
      const r = await call('blobs/uploads/', { method: 'POST', write: true, signal }); await r.body?.cancel?.(); },
  };
}
