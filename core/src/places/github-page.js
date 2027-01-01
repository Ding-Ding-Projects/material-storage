// One public repository that the person made for the page of their lasting links. The page lies on the main branch, where
// GitHub Pages serves it. Where each share runs now lies on a branch of its own, so a new address never waits for a new
// build of the page. Nothing but the page and locked notes goes in.
import { b64, utf8 } from '../bytes.js';
import { BRANCH, isLinkName, MARK } from '../lasting.js';
import { PlaceError } from './memory.js';
import { talker } from './web.js';

const full64 = (b) => { const s = b64(b).replace(/-/g, '+').replace(/_/g, '/'); return s + '='.repeat((4 - (s.length % 4)) % 4); };
const README = `# The page of my shared links

[Material Storage](https://github.com/Ding-Ding-Projects/material-storage) put this page here. Each folder is one link.
It leads to wherever a share runs at that moment. The files are not here, and the key is only in the link itself.
`, ADDRESSES = `# Where my shares run now

[Material Storage](https://github.com/Ding-Ding-Projects/material-storage) keeps locked, signed notes here while a share runs on
another computer. They cannot be read without the link.
`;
export function githubPage({ owner, repo, token, fetch = (...a) => globalThis.fetch(...a), api = 'https://api.github.com', ...rest }) {
  const t = talker({ who: 'GitHub', fetch, ...rest }), at = (r = repo) => `${api}/repos/${owner}/${r}`, head = (more = {}) => ({ accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', authorization: `Bearer ${token}`, ...more });
  const ask = (path, o = {}, r) => t.ask(`${at(r)}${path}`, { headers: head(), ...o, ...(o.body ? { body: JSON.stringify(o.body) } : {}) });
  const read = async (path, ref, r) => { const res = await ask(`/contents/${path}${ref ? `?ref=${ref}` : ''}`, { ok: [404] }, r); return res.ok ? res.json() : null; };
  /** One file, written only when it says something new. */
  async function put(path, content, { branch, message, r } = {}) {
    for (let i = 0; ; i++) {
      const old = await read(path, branch, r), body = full64(utf8(content)); if (old && String(old.content ?? '').replace(/\s/g, '') === body) return false;
      const res = await ask(`/contents/${path}`, { method: 'PUT', ok: [404, 409, 422], body: { message, content: body, ...(branch ? { branch } : {}), ...(old ? { sha: old.sha } : {}) } }, r); if (res.ok) return true;
      if (res.status === 404 && branch && i < 2) { await start(r); continue; } if (i > 3) throw new PlaceError('GitHub did not accept that.', { status: res.status });
    }
  }
  const drop = async (path, { branch, message, r } = {}) => { const old = await read(path, branch, r); if (old) await ask(`/contents/${path}`, { method: 'DELETE', ok: [404], body: { message, sha: old.sha, ...(branch ? { branch } : {}) } }, r); };
  /** The branch of the notes begins with nothing in it but a line of text. */
  async function start(r) { const make = async (what, body, ok = []) => (await ask(`/git/${what}`, { method: 'POST', body, ok }, r)).json(), tree = await make('trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: 'Locked notes: where each link leads now.\n' }] }), c = await make('commits', { message: 'Where the links lead', tree: tree.sha, parents: [] }); await make('refs', { ref: `refs/heads/${BRANCH}`, sha: c.sha }, [422]); }
  /** null when it is not there yet. Only an empty repository, or one this app filled before, is used. */
  async function look(r = repo, first = MARK, file = 'index.html') {
    const res = await ask('', { ok: [404] }, r); if (res.status === 404) return null; const o = await res.json();
    if (o.private) throw new PlaceError(`Your repository ${r} is private. A page that everyone can open needs a public one.`, { code: 'private' }); if (!o.permissions?.push) throw new PlaceError('This sign-in may not write there.', { signIn: true });
    const l = await ask('/contents', { ok: [404] }, r), names = l.ok ? (await l.json()).map((x) => x.name) : []; let ours = !names.length || names.every((n) => ['README.md', 'LICENSE', '.gitignore'].includes(n)) && file === 'index.html';
    if (!ours && names.includes(file)) ours = (await (await ask(`/contents/${file}`, { headers: head({ accept: 'application/vnd.github.raw+json' }) }, r)).text()).includes(first);
    if (!ours) throw new PlaceError(`The repository ${r} holds something else already. Choose another name.`, { code: 'other' }); return { branch: o.default_branch ?? 'main', empty: !names.length };
  }
  return {
    owner, repo, look, who: async () => (await (await t.ask(`${api}/user`, { headers: head() })).json()).login,
    /** Puts the page there. GitHub shows it after a build of its own. */
    async deploy(html) { const o = { message: 'The page of my links' }; await put('.nojekyll', '', o); await put('404.html', html, o); await put('index.html', html, o); const r = await read('README.md'); if (!r || r.size < 400) await put('README.md', README, o); },
    /** Turns it on. When this sign-in may not, the person does it with two presses at GitHub. */
    async turnOn(branch) {
      const now = await ask('/pages', { ok: [403, 404] }); if (now.ok) return { on: true, url: (await now.json()).html_url };
      const res = await ask('/pages', { method: 'POST', ok: [403, 404, 409, 422], body: { build_type: 'legacy', source: { branch, path: '/' } } }); if (res.ok || res.status === 409) { const o = await res.json().catch(() => ({})); return { on: true, url: o.html_url }; }
      return { on: false, hand: `https://github.com/${owner}/${repo}/settings/pages` };
    },
    home: (url) => (/^(https:\/\/|http:\/\/127\.0\.0\.1[:/])[^\s"<>]+$/.test(url ?? '') ? url.replace(/\/*$/, '/') : `https://${owner.toLowerCase()}.github.io/${repo.toLowerCase() === `${owner.toLowerCase()}.github.io` ? '' : `${repo}/`}`),
    /** A folder for the link, so its address is a page like any other. Until GitHub has built it, 404.html does the same. */
    async add(name, html) { if (!isLinkName(name)) throw new PlaceError('Use small letters, digits and dashes for the name.'); await put(`${name}/index.html`, html, { message: 'A new link' }); },
    async remove(name) { await drop(`${name}/index.html`, { message: 'Take a link away' }); await drop(`${name}.txt`, { branch: BRANCH, message: 'Take a link away' }); },
    write: (name, note) => put(`${name}.txt`, `${note}\n`, { branch: BRANCH, message: 'Where a link leads' }),

    // ---- For the watcher: a second repository, without a page, so whoever gets hold of its sign-in cannot touch the page ----
    async watchReady(r) {
      const o = await look(r, '# Where my shares run now', 'README.md'); if (!o) return null; await put('README.md', ADDRESSES, { message: 'Say what this is', r });
      // Nothing in it ever has to run, so nothing may.
      const off = await ask('/actions/permissions', { method: 'PUT', ok: [403, 404], body: { enabled: false } }, r), still = off.ok ? (await (await ask('/actions/permissions', {}, r)).json()).enabled : true; if (still) throw new PlaceError('GitHub did not let this sign-in close off that repository. Sign in through GitHub’s own program.', { code: 'rights' });
      return { branch: o.branch };
    },
    /** A key that opens this one repository and nothing else. */
    async keyOn(r, title, key) { const res = await ask('/keys', { method: 'POST', ok: [403, 404], body: { title, key, read_only: false } }, r); if (!res.ok) throw new PlaceError('This sign-in may not add a key there. Sign in through GitHub’s own program.', { code: 'rights' }); return (await res.json()).id; },
    async keyOff(r, id) { await ask(`/keys/${id}`, { method: 'DELETE', ok: [404] }, r); },
    hostKeys: async () => (await (await t.ask(`${api}/meta`, { headers: head() })).json()).ssh_keys ?? [],
  };
}
