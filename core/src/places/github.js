// Storage at GitHub: the parts are files attached to releases of one public repository in the person's
// own account. GitHub sets no limit on their total or their traffic, only 2 GiB a file and 1,000 a
// release. Nothing goes into Git itself except a short README and the public copy of the record.
import { b64 as _b64, utf8 } from '../bytes.js';
import { isName } from '../object.js';
import { PlaceError } from './memory.js';
import { talker } from './web.js';

const PER_RELEASE = 990, plainB64 = (b) => _b64(b).replace(/-/g, '+').replace(/_/g, '/');
const full64 = (b) => plainB64(b) + '='.repeat((3 - (b.length % 3)) % 3);
export const REPO = 'material-storage-files';
const README = `# Locked files

These are the locked files of someone who uses [Material Storage](https://github.com/Ding-Ding-Projects/material-storage).
They are attached to the releases of this repository, under random names. They cannot be opened without a key
that is not here. Changing or deleting something here can lose files of that person.
`;

export function githubPlace({ owner, repo = REPO, token, fetch = (...a) => globalThis.fetch(...a), api = 'https://api.github.com', uploads = 'https://uploads.github.com', web = 'https://github.com', perRelease = PER_RELEASE, gap = 1000, ...rest }) {
  const t = talker({ who: 'GitHub', fetch, gap, ...rest }), at = `${api}/repos/${owner}/${repo}`;
  const head = (more = {}) => ({ accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(token ? { authorization: `Bearer ${token}` } : {}), ...more });
  const parts = new Map(); let releases = null; // name -> { id, size, release }; releases: [{ id, n, count }]
  const pages = async (url, signal) => { const out = []; for (let p = 1; ; p++) { const l = await (await t.ask(`${url}?per_page=100&page=${p}`, { headers: head(), signal })).json(); out.push(...l); if (l.length < 100) return out; } };

  async function load(signal) {
    const rel = (await pages(`${at}/releases`, signal)).map((r) => ({ id: r.id, n: Number(/^parts-(\d+)$/.exec(r.tag_name)?.[1]) })).filter((r) => r.n), found = new Map();
    for (const r of rel) { const list = await pages(`${at}/releases/${r.id}/assets`, signal); r.count = list.length; for (const a of list) { const n = a.name.replace(/\.bin$/, ''); if (isName(n)) { if (a.state === 'uploaded') found.set(n, { id: a.id, size: a.size, release: r }); else r.broken = [...(r.broken ?? []), a.id]; } } }
    releases = rel.sort((a, b) => a.n - b.n); parts.clear(); for (const [k, v] of found) parts.set(k, v);
    // What a broken upload left behind takes up a name, so it goes.
    if (token) for (const r of releases) for (const id of r.broken ?? []) { await t.ask(`${at}/releases/assets/${id}`, { method: 'DELETE', headers: head(), signal, ok: [404] }); r.count--; }
  }
  async function room(signal) {
    if (!releases) await load(signal);
    const r = releases.find((x) => x.count < perRelease); if (r) return r;
    const n = (releases.at(-1)?.n ?? 0) + 1; await t.pace(signal);
    const made = await (await t.ask(`${at}/releases`, { method: 'POST', headers: head(), signal, body: JSON.stringify({ tag_name: `parts-${n}`, name: `Locked parts ${n}`, body: 'Locked files. They cannot be opened without a key that is not here.', make_latest: 'false' }) })).json(), x = { id: made.id, n, count: 0 };
    releases.push(x); return x;
  }
  return {
    id: `github ${owner}/${repo}`, kind: 'github', owner, repo, web: `https://github.com/${owner}/${repo}`, pausedUntil: t.pausedUntil,
    async list({ signal } = {}) { await load(signal); return new Map([...parts].map(([n, p]) => [n, p.size])); },
    async put(name, bytes, { signal } = {}) {
      const r = await room(signal); await t.pace(signal);
      const send = () => t.ask(`${uploads}/repos/${owner}/${repo}/releases/${r.id}/assets?name=${name}.bin`, { method: 'POST', headers: head({ 'content-type': 'application/octet-stream' }), body: bytes, signal, ms: 1_800_000, ok: [422] });
      let res = await send();
      if (res.status === 422) { // the name is taken: by a whole upload whose answer was lost, or by a broken one
        await res.body?.cancel?.(); await load(signal); const have = parts.get(name);
        if (have?.size === bytes.length) return;
        if (have) { await this.remove(name, { signal }); }
        res = await send(); if (res.status === 422) throw new PlaceError('GitHub did not accept that.', { status: 422 });
      }
      const a = await res.json(); if (a.size !== bytes.length) { await t.ask(`${at}/releases/assets/${a.id}`, { method: 'DELETE', headers: head(), ok: [404] }); throw new PlaceError('GitHub kept only a part of it. It is sent again.', { again: true, code: 'part' }); }
      parts.set(name, { id: a.id, size: a.size, release: r }); r.count++;
    },
    async get(name, from = 0, to = Infinity, { signal } = {}) {
      if (!parts.has(name)) await load(signal);
      const p = parts.get(name); if (!p) throw new PlaceError('This part is not there.', { missing: true });
      const end = Math.min(to, p.size), res = await t.ask(`${at}/releases/assets/${p.id}`, { headers: { ...head(), accept: 'application/octet-stream', ...(from || end < p.size ? { range: `bytes=${from}-${end - 1}` } : {}) }, signal, ms: 1_800_000 });
      const b = new Uint8Array(await res.arrayBuffer());
      return b.length === end - from ? b : b.slice(from, end); // a server that ignores the range sends all of it
    },
    /** Where anyone can fetch it without a sign-in. */
    publicAt: (name) => { const p = parts.get(name); return p && { url: `${web}/${owner}/${repo}/releases/download/parts-${p.release.n}/${name}.bin` }; },
    async remove(name, { signal } = {}) {
      const p = parts.get(name);
      if (!p && name[0] === 's') { const path = `${at}/contents/${name}.bin`, f = await t.ask(`${path}?ref=shared`, { headers: head(), signal, ok: [404] }); if (f.ok) await t.ask(path, { method: 'DELETE', headers: head(), signal, body: JSON.stringify({ message: 'Stop sharing', branch: 'shared', sha: (await f.json()).sha }) }); return true; }
      if (!p) return true; await t.ask(`${at}/releases/assets/${p.id}`, { method: 'DELETE', headers: head(), signal, ok: [404] }); parts.delete(name); p.release.count--; return true;
    },
    /** Small shared files go where a browser may read them; larger ones where only the apps can. */
    async putShared(name, bytes, { signal } = {}) {
      if (bytes.length > 20 << 20) { await this.put(name, bytes, { signal }); return { where: { a: [owner, repo, String(parts.get(name).release.n)] } }; }
      const send = () => t.ask(`${at}/contents/${name}.bin`, { method: 'PUT', headers: head(), signal, ms: 600_000, ok: [404, 422], body: JSON.stringify({ message: 'Share a locked file', branch: 'shared', content: full64(bytes) }) });
      await t.pace(signal); let r = await send();
      if (r.status === 404 || r.status === 422) { // the branch is not there yet: it starts with nothing in it but a line of text
        const make = async (what, body) => (await t.ask(`${at}/git/${what}`, { method: 'POST', headers: head(), signal, body: JSON.stringify(body) })).json();
        const tree = await make('trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: 'Locked files that someone shared with a link.\n' }] }), c = await make('commits', { message: 'Shared files', tree: tree.sha, parents: [] });
        await make('refs', { ref: 'refs/heads/shared', sha: c.sha }); r = await send(); if (!r.ok) throw new PlaceError('GitHub did not accept that.', { status: r.status });
      }
      return { where: { g: [owner, repo] } };
    },
    async readRecord({ signal } = {}) { const res = await t.ask(`${at}/contents/record.json`, { headers: head({ accept: 'application/vnd.github.raw+json' }), signal, ok: [404] }); if (res.status === 404) return null; return JSON.parse(await res.text()); },
    async writeRecord(record, { signal } = {}) {
      const old = await t.ask(`${at}/contents/record.json`, { headers: head(), signal, ok: [404] }), sha = old.ok ? (await old.json()).sha : undefined; await t.pace(signal);
      await t.ask(`${at}/contents/record.json`, { method: 'PUT', headers: head(), signal, body: JSON.stringify({ message: 'Update the locked record', content: full64(utf8(JSON.stringify(record))), sha }) });
    },
  };
}

/** What a person typed: nothing, a name, "owner/name" or the address of a repository. */
export function githubRepo(typed) {
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?(?:([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/)?([\w.-]{1,100}?)(?:\.git)?\/?$/.exec(String(typed ?? '').trim() || REPO);
  if (!m || /^\.+$/.test(m[2])) throw new PlaceError('That is not the name of a repository. Use letters, digits, dots and dashes.'); return { owner: m[1], repo: m[2] };
}
/** Makes the repository when it is not there. One that is private or holds something else is not used. */
export async function prepareGithub({ token, make = true, owner, repo = REPO, fetch = (...a) => globalThis.fetch(...a), api = 'https://api.github.com' }) {
  const t = talker({ who: 'GitHub', fetch }), headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` };
  const me = await (await t.ask(`${api}/user`, { headers })).json(), who = owner && owner.toLowerCase() !== me.login.toLowerCase() ? owner : me.login, at = `${api}/repos/${who}/${repo}`, have = await t.ask(at, { headers, ok: [404] });
  if (have.status === 404 && !make) throw new PlaceError(`There is no repository ${repo} at ${who}.`, { missing: true });
  if (have.status === 404) {
    const made = await t.ask(who === me.login ? `${api}/user/repos` : `${api}/orgs/${who}/repos`, { method: 'POST', headers, ok: who === me.login ? [] : [403, 404], body: JSON.stringify({ name: repo, private: false, auto_init: false, has_issues: false, has_wiki: false, has_projects: false, description: 'Locked files of Material Storage. They open only with their owner’s key.' }) });
    if (!made.ok) throw new PlaceError('This sign-in may not make a repository there. Use your own account, or make it on GitHub first.', { status: made.status });
    const b = utf8(README);
    await t.ask(`${at}/contents/README.md`, { method: 'PUT', headers, body: JSON.stringify({ message: 'Say what this is', content: full64(b) }) });
  } else { const r = await have.json(); if (r.private) throw new PlaceError(`Your repository ${repo} is private. Rename it or make it public, then connect again.`, { status: 409 }); if (!r.permissions?.push) throw new PlaceError('This sign-in may not write there.', { signIn: true });
    // A repository with somebody's own work in it is left alone. The one with the usual name was made by this app.
    if (repo !== REPO) {
      const l = await t.ask(`${at}/contents`, { headers, ok: [404] }), names = l.ok ? (await l.json()).map((x) => x.name) : [];
      const ours = !names.length || names.includes('record.json') || (names.length === 1 && names[0] === 'README.md' && (await (await t.ask(`${at}/contents/README.md`, { headers: { ...headers, accept: 'application/vnd.github.raw+json' } })).text()).startsWith('# Locked files'));
      if (!ours) throw new PlaceError(`The repository ${repo} holds something else already. Choose another name.`, { status: 409 });
    }
  }
  return { kind: 'github', owner: who, repo, token };
}

/** Sign-in with a code: the person types it on GitHub's own page. No password and no secret pass through here. */
export async function githubCode({ clientId, fetch = (...a) => globalThis.fetch(...a), site = 'https://github.com', wait = (ms) => new Promise((ok) => setTimeout(ok, ms)) }) {
  const post = async (path, body) => { let r; try { r = await fetch(`${site}${path}`, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch (e) { throw new PlaceError('GitHub could not be reached. Check the connection.', { again: true, cause: e }); } return r.json(); };
  const c = await post('/login/device/code', { client_id: clientId, scope: 'public_repo' });
  if (!c.device_code) throw new PlaceError('GitHub did not start the sign-in.', { said: c.error });
  return {
    code: c.user_code, page: c.verification_uri, minutes: Math.round(c.expires_in / 60),
    /** Gives the token once the person has said yes. */
    async done({ signal } = {}) {
      let gap = (c.interval ?? 5) * 1000; const end = Date.now() + c.expires_in * 1000;
      while (Date.now() < end) {
        await wait(gap); signal?.throwIfAborted();
        const r = await post('/login/oauth/access_token', { client_id: clientId, device_code: c.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
        if (r.access_token) return r.access_token;
        if (r.error === 'slow_down') gap = (r.interval ? r.interval * 1000 : gap + 5000); else if (r.error === 'access_denied') throw new PlaceError('You said no at GitHub, so nothing was connected.', { denied: true }); else if (r.error !== 'authorization_pending') throw new PlaceError('That code has run out. Start again for a new one.', { expired: true });
      }
      throw new PlaceError('That code has run out. Start again for a new one.', { expired: true });
    },
  };
}
