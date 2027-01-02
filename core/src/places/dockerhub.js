// Storage at a container registry, Docker Hub or Quay.io: each part is one small image with one layer, in a public
// repository of the person. When that has nearly 1000 tags, the next parts go to a repository beside it, and both stay one
// storage place (docs/VAULT-FORMAT.md). The name of a tag says everything needed to fetch the part, "name.size.digest", so reading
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
/** So many tags a repository at Docker Hub gets at most. The next parts go to the repository beside it, which has this name. */
export const DOCKER_TAGS = 1000, moreName = (repo, n) => `${repo}_more-${n}`, isMore = (repo) => /_more-\d+$/.test(repo);
/** Room that new parts leave free: for lists of changes, the record, the names of what follows, and other devices that send at the same moment. */
export const spare = (limit) => Math.max(2, Math.ceil(limit / 5));
/** Quay.io only takes layers that are archives, so there a part lies in an archive of its own, always 512 bytes in. */
export const INSIDE = 512;
export function wrap(name, bytes) {
  const pad = (512 - (bytes.length % 512)) % 512, b = new Uint8Array(INSIDE + bytes.length + pad + 1024), put = (at, t) => b.set(utf8(t), at), oct = (n, l) => n.toString(8).padStart(l - 1, '0') + '\0';
  put(0, `locked/${name}`); put(100, oct(0o444, 8)); put(108, oct(0, 8)); put(116, oct(0, 8)); put(124, oct(bytes.length, 12)); put(136, oct(0, 12)); put(148, '        '); put(156, '0'); put(257, 'ustar\x0000'); let sum = 0; for (let i = 0; i < 512; i++) sum += b[i]; put(148, `${sum.toString(8).padStart(6, '0')}\0 `); b.set(bytes, INSIDE); return b;
}

export const quayPlace = (o) => dockerPlace({ registry: QUAY, ...o, quay: true });

export function dockerPlace({ user, repo = DOCKER_REPO, token, fetch = (...a) => globalThis.fetch(...a), registry = 'https://registry-1.docker.io', hub = 'https://hub.docker.com', gap = 300, quay = false, limit = DOCKER_TAGS, older = () => [], table = () => import('./restaurant-image.js').then((m) => m.default), ...rest }) {
  const WHO = quay ? 'Quay.io' : 'Docker Hub', skip = quay ? INSIDE : 0, t = talker({ who: WHO, fetch, gap, ...rest }), now = rest.now ?? Date.now, who = user.split('+')[0].toLowerCase(), name = `${who}/${repo}`, passes = new Map();
  let office = ''; // what the registry said about where passes come from
  async function pass(challenge, scope, signal, open) {
    const m = Object.fromEntries([...String(challenge).matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]])); if (!m.realm) return null;
    const u = new URL(m.realm); if (u.protocol !== 'https:' && registry.startsWith('https:')) throw new PlaceError(`${WHO} could not be reached safely.`);
    if (m.service) u.searchParams.set('service', m.service); u.searchParams.set('scope', scope);
    const res = await t.ask(u.href, { signal, headers: token && !open ? { authorization: `Basic ${btoa(`${user}:${token}`)}` } : {} }), o = await res.json(), p = { token: o.token ?? o.access_token, until: now() + Math.max(30, (o.expires_in ?? 60) - 30) * 1000 };
    office = challenge; passes.set(`${open ? 'open ' : ''}${scope}`, p); return p;
  }
  async function hubPass(signal) { const s = await t.ask(`${hub}/v2/auth/token`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: user, secret: token }) }); return (await s.json()).access_token; }
  const stopped = (e, signal) => signal?.aborted || e.until;

  /** One repository: number 1 is the one the person knows, the others follow it. */
  function repository(n) {
    const name = `${who}/${n === 1 ? repo : moreName(repo, n)}`; let emptyThere = false;
    /** One request to the registry. The first answer says where passes come from. `open` asks like somebody without a sign-in. */
    async function call(path, { write = false, open = false, ok = [], headers = {}, ...o } = {}) {
      const scope = `repository:${name}:${write ? 'pull,push' : 'pull'}`, key = `${open ? 'open ' : ''}${scope}`, url = /^https?:/.test(path) ? path : `${registry}/v2/${name}/${path}`;
      if (new URL(url).origin !== new URL(registry).origin) throw new PlaceError(`${WHO} did not accept that.`);
      if (office && !(passes.get(key)?.until > now())) await pass(office, scope, o.signal, open);
      for (let turn = 0; ; turn++) {
        const p = passes.get(key), good = p && p.until > now() ? p.token : null, res = await t.ask(url, { ...o, ok: [401, ...ok], headers: { ...headers, ...(good ? { authorization: `Bearer ${good}` } : {}) } });
        if (res.status !== 401) return res;
        await res.body?.cancel?.(); passes.delete(key);
        if (turn || !(await pass(res.headers.get('www-authenticate'), scope, o.signal, open))) throw new PlaceError(`${WHO} does not accept this sign-in any more. Connect it again.`, { signIn: true, status: 401 });
      }
    }
    // Quay.io answers a list of tags from a note that can be two minutes old. So each list asks for pages of another length, which
    // it has no note of (never more than the 50 that it gives at once), and what this device just sent or took away counts whatever the list says.
    const mine = new Map();
    // What is sent or taken away while a list is on its way counts as well.
    const lists = new Set(), note = (tag, there) => { for (const l of lists) l.set(tag, there); if (there) { r.tags.add(tag); r.there = true; r.since++; } else r.tags.delete(tag); };
    const r = {
      n, name, call, tags: new Set(), there: false, at: 0, since: 0, busy: 0, open: undefined, looked: 0,
      web: quay ? `${QUAY}/repository/${name}` : `https://hub.docker.com/r/${name}`,
      /** Every tag that is there. False when there is no such repository. Anything else that goes wrong is an error and changes nothing here. */
      async load(signal) {
        const all = new Set(), news = new Map(); lists.add(news); try { let there = true, path = `tags/list?n=${quay ? 30 + (Math.floor(now() / 6000) % 21) : 1000}`;
        while (path) { const r = await call(path, { signal, ok: [404] }); if (r.status === 404) { await r.body?.cancel?.(); if (all.size) throw new PlaceError(`${WHO} did not give the whole list.`, { again: true }); there = false; break; } for (const x of (await r.json()).tags ?? []) all.add(x); const next = /<([^>]+)>;\s*rel="?next/.exec(r.headers.get('link') ?? '')?.[1]; path = next ? new URL(next, registry).href : ''; }
        for (const [x, w] of mine) if (w.at < now() - 300_000) mine.delete(x); else if (w.there) all.add(x); else all.delete(x);
        for (const [x, yes] of news) if (yes) { all.add(x); there = true; } else all.delete(x);
        r.tags = all; r.there = there; r.at = now(); r.since = 0; return there; } finally { lists.delete(news); }
      },
      keep, dress, introduce, fetchBlob, forget, set,
    };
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
      await t.pace(signal); const body = quay ? wrap(n, bytes) : bytes, d = await hex(body), tag = `${n}.${bytes.length}.${d}`; await blob(body, d, signal); await set(tag, bytes.length, d, signal); if (quay) mine.set(tag, { at: now(), there: true }); note(tag, true); return { tag, size: bytes.length, digest: d };
    }
    /** Gives the restaurant to parts that were sent before there was one. Nothing is sent again: a tag says all it takes. True when no more are left. */
    let dressedTo = 0; async function dress({ signal, most = 40 } = {}) {
      if (!token || !(await lay(signal))) return true; const l = [...r.tags].filter((x) => read(x)?.part).sort();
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
    /** At Docker Hub deleting goes through the site's own address, and needs a token that may delete. */
    async function forget(tag, signal) { const gone = await drop(tag, signal); if (gone) note(tag, false); return gone; }
    async function drop(tag, signal) {
      if (quay) {
        // Some versions of Quay only take away what is named by its digest. No other tag ever leads to the same one.
        const away = async (x) => { const y = await call(`manifests/${x}`, { method: 'DELETE', write: true, signal, ok: [403, 404, 405] }); await y.body?.cancel?.(); return y; }; let r = await away(tag);
        if (r.status === 405) { const h = await here(`manifests/${tag}`, signal, { accept: `${INDEX}, ${MANIFEST}` }), d = h?.headers.get('docker-content-digest'); if (h && !/^sha256:[0-9a-f]{64}$/.test(d ?? '')) return false; if (h) r = await away(d); else r = { status: 404 }; if (r.status === 405) return false; }
        if (r.status !== 403) mine.set(tag, { at: now(), there: false }); return r.status !== 403;
      }
      const a = await hubPass(signal), r = await t.ask(`${hub}/v2/repositories/${name}/tags/${tag}/`, { method: 'DELETE', signal, ok: [403, 404], headers: { authorization: `Bearer ${a}` } }); await r.body?.cancel?.(); return r.status !== 403;
    }
    return r;
  }

  // ---- All repositories of this place ----
  // The first one names every other with a tag of its own, "more-2.size.digest", before the first part goes there. So one list of the
  // first says what else has to be read. The other one says in the same way, "follows.size.digest", whose it is.
  const first = repository(1), others = new Map(), parts = new Map(); // parts: name -> [{ repo, tag, size, digest }]
  let record = null, loaded = false;
  const marks = new Map(), sign = async (n) => { if (!marks.has(n)) { const b = utf8(`material-storage more ${name} ${n}`); marks.set(n, { b, end: `${b.length}.${await hex(b)}` }); } return marks.get(n); };
  /** What a tag says: a part, the record, or the number of a repository that follows. */
  function read(tag) {
    const [n, size, digest, x] = tag.split('.'); if (x !== undefined || !/^[0-9a-f]{64}$/.test(digest ?? '') || !/^\d+$/.test(size)) return null; const o = { tag, name: n, size: Number(size), digest };
    return isName(n) ? { ...o, part: true } : /^record-\d+$/.test(n) ? { ...o, rev: Number(n.slice(7)) } : /^more-([2-9]|[1-9]\d+)$/.test(n) ? { ...o, more: Number(n.slice(5)) } : n === 'follows' ? { ...o, follows: true } : null;
  }
  const mineToo = async (r) => r.tags.has(`follows.${(await sign(r.n)).end}`), foreign = (r) => [...r.tags].some((x) => !read(x)), all = () => [first, ...[...others.values()].sort((a, b) => a.n - b.n)];
  function sort() {
    parts.clear(); record = null; for (const r of all()) for (const x of r.tags) { const o = read(x); if (o?.part) { const l = parts.get(o.name); if (l) l.push({ ...o, repo: r }); else parts.set(o.name, [{ ...o, repo: r }]); } else if (r === first && o?.rev && (!record || o.rev > record.rev)) record = o; }
  }
  /** The first repository, and the numbers of those that follow. */
  async function begin(signal, anyway) {
    await first.load(signal); const l = new Set(); for (const x of first.tags) { const o = read(x); if (o?.more && x === `more-${o.more}.${(await sign(o.more)).end}`) l.add(o.more); }
    // No first one is a new place, unless one that follows it is there.
    if (!quay && !first.tags.size) for (let n = 2; ; n++) {
      const r = others.get(n) ?? repository(n); let there = false; try { there = await r.load(signal); } catch (e) { if (token || !e.signIn) throw e; } if (!there || !(await mineToo(r))) break;
      if (!first.there && !anyway) throw new PlaceError(`The repository ${name} is missing at Docker Hub, and ${r.name} is still there.`, { code: 'repo-missing', repo: name, n: 1 }); others.set(n, r); l.add(n);
    }
    return l;
  }
  /** Everything, or an error: a list that is not whole is never given. */
  async function load(signal) {
    const l = await begin(signal), got = [], ask = async (n) => {
      const r = others.get(n) ?? repository(n); let there; try { there = await r.load(signal); } catch (e) { if (!token && e.signIn) throw new PlaceError(`The repository ${r.name} at Docker Hub is private, so nobody can read it without the sign-in.`, { code: 'repo-private', repo: r.name }); throw e; }
      if (there) got.push(r); else if (l.has(n)) throw new PlaceError(`The repository ${r.name} is missing at Docker Hub. The parts that lay there cannot be read.`, { code: 'repo-missing', repo: r.name, n });
    };
    const todo = [...new Set([...l, ...others.keys()])].sort((a, b) => a - b); await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length) { signal?.throwIfAborted(); await ask(todo.shift()); } }));
    others.clear(); for (const r of got) others.set(r.n, r); sort(); loaded = true;
  }
  const room = limit - spare(limit), often = Math.max(1, Math.floor(spare(limit) / 8)), full = (r) => r.tags.size + r.busy >= room;
  /**
   * Where the next part goes: the first repository that has room, counted anew while others may be sending too. An app from before
   * this sees the first one only. It would take the parts elsewhere for missing and keep its own changes to itself, so while the
   * account has such a device (`older` names them) everything goes on into the first one.
   */
  async function choose(signal) {
    if (quay || older().length) return first; if (!loaded) await load(signal);
    for (const r of all()) { if (full(r) || (r !== first && foreign(r))) continue; if (r.since >= often || r.at < now() - 60_000) { if (!(await r.load(signal)) && r !== first) throw new PlaceError(`The repository ${r.name} is missing at Docker Hub. The parts that lay there cannot be read.`, { code: 'repo-missing', repo: r.name, n: r.n }); sort(); } if (!full(r)) return r; }
    return next(signal);
  }
  /** Makes the next repository. Two devices may do so at the same moment: both write the same there. */
  async function next(signal) {
    for (let n = 2; ; n++) {
      if (others.has(n)) continue; const r = repository(n), there = await r.load(signal); if (there && r.tags.size && !(await mineToo(r))) continue; // somebody's own images: never touched
      const s = await sign(n), made = !there && await make(r, signal);
      for (let turn = 0; ; turn++) try { if (!(await mineToo(r))) await r.keep('follows', s.b, signal); break; } catch (e) {
        if (stopped(e, signal)) throw e; if (turn < 2 && !e.signIn) { await r.load(signal).catch(() => {}); continue; }
        if (e.signIn || e.status) throw new PlaceError(`${name} is nearly full, and Docker Hub did not let this app make ${r.name}. A free account may have one private repository only. Make ${r.name} there by yourself, and choose Public.`, { code: 'repo-more', repo: r.name, status: e.status }); throw e;
      }
      await first.keep(`more-${n}`, s.b, signal); others.set(n, r);
      try { await look(r, signal); if (!made) await r.introduce(signal); } catch (e) { if (signal?.aborted) throw e; }
      if (!full(r)) return r;
    }
  }
  /** Docker Hub's own address makes a public one when the token may do that. Otherwise the first thing sent there makes it, public or private as the person set it. */
  async function make(r, signal) {
    try { const a = await hubPass(signal), { about } = await table(), x = await t.ask(`${hub}/v2/namespaces/${who}/repositories`, { method: 'POST', signal, ok: [400, 401, 403, 404, 405, 409], headers: { authorization: `Bearer ${a}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: r.name.split('/')[1], namespace: who, description: about.short, full_description: about.full, registry: 'docker.io', is_private: false }) }); await x.body?.cancel?.(); return x.ok; } catch (e) { if (stopped(e, signal)) throw e; return false; }
  }
  /** Whether somebody without a sign-in can read it. */
  async function look(r, signal) {
    r.looked = now(); try { const x = await r.call('tags/list?n=1', { open: true, signal, ok: [403, 404] }); await x.body?.cancel?.(); r.open = x.ok; } catch (e) { if (!e.signIn) throw e; r.open = false; } return r.open;
  }
  const away = (l) => !l.some((p) => p.repo === first), at = (n) => parts.get(n)?.[0], noPart = () => new PlaceError('This part is not there.', { missing: true });
  return {
    id: `${quay ? 'quay' : 'docker'} ${name}`, kind: quay ? 'quay' : 'dockerhub', user, repo, web: first.web, pausedUntil: t.pausedUntil,
    dress: async ({ signal, most = 40 } = {}) => { for (const r of all()) if (!(await r.dress({ signal, most }))) return false; return true; }, introduce: async ({ signal } = {}) => { for (const r of all()) await r.introduce(signal); },
    /** Where anyone can fetch it without a sign-in. */
    publicAt: (n) => { const p = at(n); return p && { registry, repo: p.repo.name, digest: p.digest, ...(skip ? { skip, size: p.size } : {}) }; },
    async list({ signal } = {}) { await load(signal); return new Map([...parts].map(([n, l]) => [n, l[0].size])); },
    /** Lists of changes stay in the first repository, also those whose name does not tell (`list`): an older app that knows no other one then still sees every change. */
    async put(n, bytes, { signal, list = false } = {}) {
      const r = n[0] !== 'p' || list ? first : await choose(signal); r.busy++; try { const k = await r.keep(n, bytes, signal), o = { ...k, name: n, part: true, repo: r }; parts.set(n, [...(parts.get(n) ?? []).filter((x) => x.repo.n !== r.n || x.tag !== k.tag), o]); } finally { r.busy--; }
    },
    async get(n, from = 0, to = Infinity, { signal } = {}) { if (!at(n)) await load(signal); const l = parts.get(n); if (!l) throw noPart(); let last; for (const p of l) try { return await p.repo.fetchBlob(p, from, Math.min(to, p.size), signal); } catch (e) { signal?.throwIfAborted(); last = e; } throw last; },
    async remove(n, { signal } = {}) { for (const p of [...(parts.get(n) ?? [])]) { if (!(await p.repo.forget(p.tag, signal))) return false; const l = (parts.get(n) ?? []).filter((x) => x.tag !== p.tag || x.repo.n !== p.repo.n); if (l.length) parts.set(n, l); else parts.delete(n); } return true; },
    async readRecord({ signal } = {}) { await begin(signal); sort(); return record ? JSON.parse(new TextDecoder().decode(await first.fetchBlob(record, 0, record.size, signal))) : null; },
    async writeRecord(r, { signal } = {}) { const old = record, n = old && old.rev > r.rev ? old.rev + 1 : r.rev; /* at a new account host the count began anew, and the highest one is what is read */ const k = await first.keep(`record-${n}`, utf8(JSON.stringify(r)), signal); record = { rev: n, ...k }; if (old && old.rev !== n) await first.forget(old.tag, signal).catch(() => {}); },
    /** The repositories as they were counted last, and what comes after them. */
    repos: () => (loaded ? { limit: quay ? undefined : limit, from: quay ? undefined : room, waits: quay ? [] : older(), next: quay ? undefined : `${who}/${moreName(repo, [...Array(others.size + 2).keys()].map((i) => i + 2).find((n) => !others.has(n)))}`, list: all().map((r) => ({ name: r.name, web: r.web, tags: r.tags.size, parts: [...r.tags].filter((x) => read(x)?.part).length, open: r.open, settings: quay ? undefined : `https://hub.docker.com/repository/docker/${r.name}/settings` })) } : undefined),
    /** True while nothing may be given up: an older app in the account does not see all that is there, so it cannot say what it still needs. */
    keepAll: () => older().length > 0 && [...parts.values()].some(away),
    /** An older app came into the account after there were more repositories: what it cannot see is copied into the first one, a few at a time. */
    async home({ signal, most = 40 } = {}) { if (quay || !token || !loaded || !older().length) return; for (const [n, l] of [...parts]) { if (!away(l)) continue; if (most-- <= 0) return; const p = l[0], k = await first.keep(n, await p.repo.fetchBlob(p, 0, p.size, signal), signal); parts.set(n, [...(parts.get(n) ?? []), { ...k, name: n, part: true, repo: first }]); } },
    /** Learns now and then whether everybody can read each of them. */
    async look({ signal } = {}) { if (!quay && loaded) for (const r of all()) if (r.there && r.open !== true && r.looked < now() - 600_000) await look(r, signal); },
    /** After every part was taken away: the marks go too. Nothing is done while a part is left anywhere. */
    async finish({ signal } = {}) { if (quay || !token) return; await load(signal); if (parts.size) return; for (const r of [...others.values()]) { if (!(await mineToo(r)) || !(await first.forget(`more-${r.n}.${(await sign(r.n)).end}`, signal))) continue; await r.forget(`follows.${(await sign(r.n)).end}`, signal); others.delete(r.n); } },
    /** The person says that a repository was taken away at Docker Hub and will not come back. Only its mark goes, and only when it is really not there. */
    async without(n, { signal } = {}) { n = Number(n); if (n === 1) { for (const x of await begin(signal, true)) await first.keep(`more-${x}`, (await sign(x)).b, signal); return; } await first.load(signal); const tag = `more-${n}.${(await sign(n)).end}`, r = repository(n); if (!first.tags.has(tag)) return; if (await r.load(signal)) throw new PlaceError(`The repository ${r.name} is there again.`, { status: 409 }); if (!(await first.forget(tag, signal))) throw new PlaceError(`This sign-in may not do that at ${WHO}.`, { status: 403 }); others.delete(n); },
    /** Whether the user name and the token belong together and may write. */
    async check({ signal } = {}) {
      const { call } = first;
      // At Quay.io a new repository is private, and the free plan has public ones only, so the person makes it there first.
      if (quay) { const r = await t.ask(`${registry}/api/v1/repository/${name}`, { signal, ok: [401, 403, 404] }), o = r.ok ? await r.json().catch(() => null) : (await r.body?.cancel?.(), null); if (!o || o.is_public === false) throw new PlaceError(`Quay.io has no public repository ${name}. Make it there first, and choose Public.`, { code: 'repo' }); }
      // A repository with somebody's own images in it is left alone. One that is not there is made by the first part.
      if (repo !== DOCKER_REPO) { const r = await call('tags/list?n=100', { signal, ok: [404] }), l = r.status === 404 ? [] : (await r.json()).tags ?? []; if (l.some((x) => !/^[\w-]+\.\d+\.[0-9a-f]{64}$/.test(x))) throw new PlaceError(`The repository ${repo} holds something else already. Choose another name.`, { status: 409 }); }
      const r = await call('blobs/uploads/', { method: 'POST', write: true, signal }); await r.body?.cancel?.(); },
  };
}
