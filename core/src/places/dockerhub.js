// Storage at a container registry, Docker Hub or Quay.io: each part is one small image with one layer, in a public
// repository of the person. The name of a tag says everything needed to fetch the part, "name.size.digest", so reading
// asks for no manifest and does not count as a download of an image. Beside the part each tag holds a little web page, a
// made-up restaurant, which is what somebody gets who starts the image. It says that locked files are stored with it.
import { sodium } from '../sodium.js';
import { utf8 } from '../bytes.js';
import { isName } from '../object.js';
import { PlaceError } from './memory.js';
import { talker } from './web.js';

const MANIFEST = 'application/vnd.oci.image.manifest.v1+json', INDEX = 'application/vnd.oci.image.index.v1+json', TAR = 'application/vnd.oci.image.layer.v1.tar', TYPE = 'application/vnd.material-storage.part';
const hex = async (b) => sodium.to_hex(sodium.crypto_hash_sha256(b));
const EMPTY = utf8('{}');
export const DOCKER_REPO = 'material-storage-files', QUAY = 'https://quay.io';
/** Quay.io only takes layers that are archives, so there a part lies in an archive of its own, always 512 bytes in. */
export const INSIDE = 512;
export function wrap(name, bytes) {
  const pad = (512 - (bytes.length % 512)) % 512, b = new Uint8Array(INSIDE + bytes.length + pad + 1024), put = (at, t) => b.set(utf8(t), at), oct = (n, l) => n.toString(8).padStart(l - 1, '0') + '\0';
  put(0, `locked/${name}`); put(100, oct(0o444, 8)); put(108, oct(0, 8)); put(116, oct(0, 8)); put(124, oct(bytes.length, 12)); put(136, oct(0, 12)); put(148, '        '); put(156, '0'); put(257, 'ustar\x0000'); let sum = 0; for (let i = 0; i < 512; i++) sum += b[i]; put(148, `${sum.toString(8).padStart(6, '0')}\0 `); b.set(bytes, INSIDE); return b;
}
export const quayPlace = (o) => dockerPlace({ registry: QUAY, ...o, quay: true });

export function dockerPlace({ user, repo = DOCKER_REPO, token, fetch = (...a) => globalThis.fetch(...a), registry = 'https://registry-1.docker.io', hub = 'https://hub.docker.com', gap = 300, quay = false, table = () => import('./restaurant-image.js').then((m) => m.default), ...rest }) {
  const WHO = quay ? 'Quay.io' : 'Docker Hub', skip = quay ? INSIDE : 0, t = talker({ who: WHO, fetch, gap, ...rest }), now = rest.now ?? Date.now, name = `${user.split('+')[0].toLowerCase()}/${repo}`, passes = new Map();
  const tags = new Map(); let record = null, emptyThere = false; // name -> { tag, size, digest }
  async function pass(challenge, scope, signal) {
    const m = Object.fromEntries([...String(challenge).matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]])); if (!m.realm) return null;
    const u = new URL(m.realm); if (u.protocol !== 'https:' && registry.startsWith('https:')) throw new PlaceError(`${WHO} could not be reached safely.`);
    if (m.service) u.searchParams.set('service', m.service); u.searchParams.set('scope', scope);
    const res = await t.ask(u.href, { signal, headers: token ? { authorization: `Basic ${btoa(`${user}:${token}`)}` } : {} }), o = await res.json(), p = { token: o.token ?? o.access_token, until: now() + Math.max(30, (o.expires_in ?? 60) - 30) * 1000 };
    passes.set(scope, p); return p;
  }
  /** One request to the registry. The first answer says where passes come from. */
  async function call(path, { write = false, ok = [], headers = {}, ...o } = {}) {
    const scope = `repository:${name}:${write ? 'pull,push' : 'pull'}`, url = /^https?:/.test(path) ? path : `${registry}/v2/${name}/${path}`;
    if (new URL(url).origin !== new URL(registry).origin) throw new PlaceError(`${WHO} did not accept that.`);
    for (let turn = 0; ; turn++) {
      const p = passes.get(scope), good = p && p.until > now() ? p.token : null, res = await t.ask(url, { ...o, ok: [401, ...ok], headers: { ...headers, ...(good ? { authorization: `Bearer ${good}` } : {}) } });
      if (res.status !== 401) return res;
      await res.body?.cancel?.(); passes.delete(scope);
      if (turn || !(await pass(res.headers.get('www-authenticate'), scope, o.signal))) throw new PlaceError(`${WHO} does not accept this sign-in any more. Connect it again.`, { signIn: true });
    }
  }
  // Quay.io answers a list of tags from a note that can be two minutes old. So each list asks for pages of another length, which
  // it has no note of (never more than the 50 that it gives at once), and what this device just sent or took away counts whatever the list says.
  const mine = new Map();
  async function load(signal) {
    const all = new Set(); let path = `tags/list?n=${quay ? 30 + (Math.floor(now() / 6000) % 21) : 1000}`;
    while (path) { const r = await call(path, { signal, ok: [404] }); if (r.status === 404) break; for (const x of (await r.json()).tags ?? []) all.add(x); const next = /<([^>]+)>;\s*rel="?next/.exec(r.headers.get('link') ?? '')?.[1]; path = next ? new URL(next, registry).href : ''; }
    for (const [x, w] of mine) if (w.at < now() - 300_000) mine.delete(x); else if (w.there) all.add(x); else all.delete(x);
    tags.clear(); record = null;
    for (const tag of all) { const [n, size, digest] = tag.split('.'); if (!/^[0-9a-f]{64}$/.test(digest ?? '') || !/^\d+$/.test(size)) continue; if (isName(n)) tags.set(n, { tag, size: Number(size), digest }); else if (/^record-\d+$/.test(n)) { const rev = Number(n.slice(7)); if (!record || rev > record.rev) record = { rev, tag, digest, size: Number(size) }; } }
  }
  async function blob(bytes, digest, signal) {
    const start = await call('blobs/uploads/', { method: 'POST', write: true, signal }); await start.body?.cancel?.();
    const u = new URL(start.headers.get('location'), `${registry}/v2/${name}/`); u.searchParams.set('digest', `sha256:${digest}`);
    const r = await call(u.href, { method: 'PUT', write: true, signal, ms: 1_800_000, body: bytes, headers: { 'content-type': 'application/octet-stream' } }); await r.body?.cancel?.();
  }
  const here = async (path, signal, headers = {}) => { const h = await call(path, { method: 'HEAD', write: true, ok: [404], signal, headers }); return h.status === 404 ? null : h; };
  const say = async (to, m, type, signal) => { const r = await call(`manifests/${to}`, { method: 'PUT', write: true, signal, body: typeof m === 'string' ? m : JSON.stringify(m), headers: { 'content-type': type } }); await r.body?.cancel?.(); };
  const partOf = (size, d, e) => ({ schemaVersion: 2, mediaType: MANIFEST, artifactType: TYPE, config: { mediaType: quay ? 'application/vnd.unknown.config.v1+json' : 'application/vnd.oci.empty.v1+json', digest: `sha256:${e}`, size: 2 }, layers: [{ mediaType: quay ? TAR : 'application/octet-stream', digest: `sha256:${d}`, size }] });
  // The restaurant goes up once. It is a nicety, so a registry that does not want it still gets the part.
  let laid; const lay = (signal) => (laid ??= (async () => {
    const l = []; for (const x of (await table()).images) { const m = utf8(x.manifest), d = `sha256:${await hex(m)}`; if (!(await here(`manifests/${d}`, signal, { accept: MANIFEST }))) { for (const b of x.blobs) { const y = typeof b === 'string' ? utf8(b) : b, h = await hex(y); if (!(await here(`blobs/sha256:${h}`, signal))) await blob(y, h, signal); } await say(d, x.manifest, MANIFEST, signal); } l.push({ mediaType: MANIFEST, digest: d, size: m.length, platform: { os: 'linux', architecture: x.architecture } }); } return l;
  })().catch((e) => { laid = e.again || signal?.aborted ? undefined : Promise.resolve(null); if (signal?.aborted || e.signIn) throw e; return null; }));
  /** What a tag leads to: the restaurant for this kind of computer, and beside it the locked part, marked as what it is. */
  async function set(tag, size, d, signal) {
    const e = await hex(EMPTY); if (!emptyThere) { if (!(await here(`blobs/sha256:${e}`, signal))) await blob(EMPTY, e, signal); emptyThere = true; }
    const part = JSON.stringify(partOf(quay ? wrapped(size) : size, d, e)), l = await lay(signal); if (!l) return say(tag, part, MANIFEST, signal);
    const b = utf8(part), pd = `sha256:${await hex(b)}`; await say(pd, part, MANIFEST, signal);
    await say(tag, { schemaVersion: 2, mediaType: INDEX, manifests: [...l, { mediaType: MANIFEST, artifactType: TYPE, digest: pd, size: b.length, platform: { os: 'unknown', architecture: 'unknown' }, annotations: { 'org.opencontainers.image.title': 'Locked part of Material Storage' } }] }, INDEX, signal);
  }
  const wrapped = (size) => INSIDE + size + ((512 - (size % 512)) % 512) + 1024;
  async function keep(n, bytes, signal) {
    await t.pace(signal); const body = quay ? wrap(n, bytes) : bytes, d = await hex(body), tag = `${n}.${bytes.length}.${d}`; await blob(body, d, signal); await set(tag, bytes.length, d, signal); if (quay) mine.set(tag, { at: now(), there: true }); return { tag, size: bytes.length, digest: d };
  }
  /** Gives the restaurant to parts that were sent before there was one. Nothing is sent again: a tag says all it takes. True when no more are left. */
  let dressedTo = 0; async function dress({ signal, most = 40 } = {}) {
    if (!token || !(await lay(signal))) return true; const l = [...tags.values()].map((p) => p.tag).sort();
    for (let i = 0, seen = 0; dressedTo < l.length; dressedTo++) { if (++seen > most * 10) return false; const h = await here(`manifests/${l[dressedTo]}`, signal, { accept: `${INDEX}, ${MANIFEST}` }); if (!h || h.headers.get('content-type')?.startsWith(INDEX)) continue; if (i++ >= most) return false; await t.pace(signal); const [, size, d] = l[dressedTo].split('.'); await set(l[dressedTo], Number(size), d, signal); } return true;
  }
  /** The words on the repository's own page, when nobody wrote any. */
  async function introduce(signal) {
    if (quay || !token) return; const a = await hubPass(signal), at = `${hub}/v2/repositories/${name}/`, o = await (await t.ask(at, { signal, headers: { authorization: `Bearer ${a}` } })).json(); if (o.description || o.full_description) return;
    const { about } = await table(), r = await t.ask(at, { method: 'PATCH', signal, ok: [403], headers: { authorization: `Bearer ${a}`, 'content-type': 'application/json' }, body: JSON.stringify({ description: about.short, full_description: about.full }) }); await r.body?.cancel?.();
  }
  async function fetchBlob(p, from, end, signal) {
    const res = await call(`blobs/sha256:${p.digest}`, { signal, ms: 1_800_000, headers: skip || from || end < p.size ? { range: `bytes=${from + skip}-${end - 1 + skip}` } : {} }), b = new Uint8Array(await res.arrayBuffer());
    return b.length === end - from ? b : b.slice(from + skip, end + skip);
  }
  async function hubPass(signal) { const s = await t.ask(`${hub}/v2/auth/token`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: user, secret: token }) }); return (await s.json()).access_token; }
  /** At Docker Hub deleting goes through the site's own address, and needs a token that may delete. */
  async function forget(tag, signal) {
    if (quay) {
      // Some versions of Quay only take away what is named by its digest. No other tag ever leads to the same one.
      const drop = async (x) => { const y = await call(`manifests/${x}`, { method: 'DELETE', write: true, signal, ok: [403, 404, 405] }); await y.body?.cancel?.(); return y; }; let r = await drop(tag);
      if (r.status === 405) { const h = await here(`manifests/${tag}`, signal, { accept: `${INDEX}, ${MANIFEST}` }), d = h?.headers.get('docker-content-digest'); if (h && !/^sha256:[0-9a-f]{64}$/.test(d ?? '')) return false; if (h) r = await drop(d); else r = { status: 404 }; if (r.status === 405) return false; }
      if (r.status !== 403) mine.set(tag, { at: now(), there: false }); return r.status !== 403;
    }
    const a = await hubPass(signal), r = await t.ask(`${hub}/v2/repositories/${name}/tags/${tag}/`, { method: 'DELETE', signal, ok: [403, 404], headers: { authorization: `Bearer ${a}` } }); await r.body?.cancel?.(); return r.status !== 403;
  }
  return {
    id: `${quay ? 'quay' : 'docker'} ${name}`, kind: quay ? 'quay' : 'dockerhub', user, repo, web: quay ? `${QUAY}/repository/${name}` : `https://hub.docker.com/r/${name}`, pausedUntil: t.pausedUntil, dress, introduce: ({ signal } = {}) => introduce(signal),
    /** Where anyone can fetch it without a sign-in. */
    publicAt: (n) => { const p = tags.get(n); return p && { registry, repo: name, digest: p.digest, ...(skip ? { skip, size: p.size } : {}) }; },
    async list({ signal } = {}) { await load(signal); return new Map([...tags].map(([n, p]) => [n, p.size])); },
    async put(n, bytes, { signal } = {}) { tags.set(n, await keep(n, bytes, signal)); },
    async get(n, from = 0, to = Infinity, { signal } = {}) { if (!tags.has(n)) await load(signal); const p = tags.get(n); if (!p) throw new PlaceError('This part is not there.', { missing: true }); return fetchBlob(p, from, Math.min(to, p.size), signal); },
    async remove(n, { signal } = {}) { const p = tags.get(n); if (!p) return true; const ok = await forget(p.tag, signal); if (ok) tags.delete(n); return ok; },
    async readRecord({ signal } = {}) { await load(signal); return record ? JSON.parse(new TextDecoder().decode(await fetchBlob(record, 0, record.size, signal))) : null; },
    async writeRecord(r, { signal } = {}) { const old = record, n = old && old.rev > r.rev ? old.rev + 1 : r.rev; /* at a new account host the count began anew, and the highest one is what is read */ const k = await keep(`record-${n}`, utf8(JSON.stringify(r)), signal); record = { rev: n, ...k }; if (old && old.rev !== n) await forget(old.tag, signal).catch(() => {}); },
    /** Whether the user name and the token belong together and may write. */
    async check({ signal } = {}) {
      // At Quay.io a new repository is private, and the free plan has public ones only, so the person makes it there first.
      if (quay) { const r = await t.ask(`${registry}/api/v1/repository/${name}`, { signal, ok: [401, 403, 404] }), o = r.ok ? await r.json().catch(() => null) : (await r.body?.cancel?.(), null); if (!o || o.is_public === false) throw new PlaceError(`Quay.io has no public repository ${name}. Make it there first, and choose Public.`, { code: 'repo' }); }
      // A repository with somebody's own images in it is left alone. One that is not there is made by the first part.
      if (repo !== DOCKER_REPO) { const r = await call('tags/list?n=100', { signal, ok: [404] }), l = r.status === 404 ? [] : (await r.json()).tags ?? []; if (l.some((x) => !/^[\w-]+\.\d+\.[0-9a-f]{64}$/.test(x))) throw new PlaceError(`The repository ${repo} holds something else already. Choose another name.`, { status: 409 }); }
      const r = await call('blobs/uploads/', { method: 'POST', write: true, signal }); await r.body?.cancel?.(); },
  };
}
