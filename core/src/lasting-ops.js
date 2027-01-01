// What the app does with links that last: the sign-in at GitHub, the page in the person's own repository, the links on it,
// and following a share whose tunnel got a new address. Everything it remembers lies in the locked account record.
import { dishName, isLinkName, lockNote, MARK, newLink, newRepo, newWatch, PAGES_REPO, watchRepo } from './lasting.js';
import { githubPage } from './places/github-page.js';
import { githubRepo } from './places/github.js';
import { PlaceError } from './places/memory.js';

const originOf = (link) => { try { return new URL(link).origin; } catch { return ''; } }, fragOf = (link) => link.slice(link.indexOf('#'));
/** `app` is the running app: its data, how to change it, and what this device can do. */
export function lastingOps(app) {
  const { platform, now } = app; let signing = null, page = null;
  const data = () => app.need().data, kept = () => data().lasting ?? {}, keep = (o) => app.change((d) => ({ ...d, lasting: { ...d.lasting, ...(typeof o === 'function' ? o(d.lasting ?? {}) : o) } }));
  const shares = app.shares ?? (() => data().shares ?? []), on = (s) => !!s.live && s.live.until > now(), using = (name) => shares().find((s) => s.live?.lasting === name && on(s));
  const place = () => (data().places ?? []).find((p) => p.kind === 'github' && p.token);
  const token = () => data().github?.token ?? place()?.token, door = (k = kept()) => { const t = token(); if (!t) throw new PlaceError('Sign in at GitHub first.', { code: 'sign' }); return githubPage({ owner: k.owner, repo: k.repo, token: t, fetch: app.fetch, ...(app.config.github ?? {}) }); };
  const html = async (k = kept()) => { page ??= await platform.live.page(); return page.replaceAll('{{owner}}', k.owner).replaceAll('{{repo}}', k.repo); };
  const linkOf = (l, k = kept()) => `${k.page}${l.name}/#${l.key}`, usable = () => (kept().links ?? []).filter((l) => l.key);

  const ops = {
    lasting: async () => {
      const k = kept(), links = usable().map((l) => { const s = using(l.name); return { name: l.name, made: l.made, link: linkOf(l), ...(s ? { share: s.id, shows: s.name, moved: s.live.moved, run: s.live.run, where: s.live.where ?? s.live.on, until: s.live.until, watch: !!s.live.watch } : {}) }; });
      return { can: !!platform.live, signed: token() ? { login: data().github?.login ?? place()?.owner, full: !!data().github } : null, signing: signing && { code: signing.code, page: signing.page, step: signing.step, wrong: signing.wrong }, owner: k.owner, repo: k.repo ?? PAGES_REPO, page: k.ready ? k.page : undefined, links, watch: !!k.watch, here: k.here };
    },
    /** GitHub's own program does the sign-in. Here only its code is shown, and its yes is noticed. */
    'github.here': async () => ({ login: await platform.githubCli?.here().catch(() => null) ?? null, can: !!platform.githubCli }),
    'github.sign': async ({ use } = {}) => {
      app.need(); const cli = platform.githubCli; if (!cli) throw new PlaceError('GitHub’s program runs on Windows and Linux. Sign in there once, and this device has it too.', { code: 'cli' }); signing?.stop.abort(); const mine = (signing = { stop: new AbortController(), step: 'begin' }), tell = (o) => { Object.assign(mine, o); app.tell(); };
      void (async () => { const r = use ? await cli.use() : await cli.sign({ signal: mine.stop.signal, tell }); if (signing !== mine) return; await app.change((d) => ({ ...d, github: { ...r, at: now() } })); signing = null; app.tell(); })().catch((e) => { if (signing === mine) { if (mine.stop.signal.aborted) signing = null; else tell({ code: undefined, step: undefined, wrong: e.message }); } });
      return {};
    },
    'github.stop': () => { signing?.stop.abort(); signing = null; app.tell(); return {}; },
    'github.forget': async () => { await app.change(({ github: _, ...d }) => d); app.tell(); return {}; },
    /** Looks how far the page is and does the next thing that the app can do. The screen asks again until it says ready. */
    'lasting.look': async ({ repo } = {}) => {
      app.need(); if (!token()) return { step: 'sign' }; const was = kept(), t = githubRepo(repo ?? was.repo ?? PAGES_REPO), probe = door({ owner: '', repo: t.repo }), owner = t.owner ?? data().github?.login ?? await probe.who(), k = { owner, repo: t.repo }, g = door(k), there = await g.look();
      if (!there) return { step: 'repo', owner, repo: t.repo, form: newRepo(owner, t.repo) };
      await g.deploy(await html(k)); const o = await g.turnOn(there.branch); if (!o.on) { const url = g.home(), up = await seen(url); if (!up) return { step: 'hand', owner, repo: t.repo, form: o.hand }; }
      const url = g.home(o.url), up = await seen(url); if (was.owner !== owner || was.repo !== t.repo || !was.ready) await keep({ ...k, page: url, ready: up, ...(was.owner === owner && was.repo === t.repo ? {} : { links: [], watch: undefined }) }); return { step: up ? 'ready' : 'wait', owner, repo: t.repo, page: url };
    },
    'lasting.add': async ({ name } = {}) => {
      const k = kept(); if (!k.ready) throw new PlaceError('Set up your page first.', { code: 'page' }); const taken = usable().map((l) => l.name), n = String(name ?? '').trim().toLowerCase() || dishName(taken); if (!isLinkName(n)) throw new PlaceError('Use small letters, digits and dashes for the name.'); if (taken.includes(n)) throw new PlaceError('You have a link with that name already.');
      const l = newLink(n, now()), g = door(); await g.write(n, await lockNote(l, { open: false, at: now() })); await g.add(n, await html()); await keep((x) => ({ links: [...(x.links ?? []).filter((y) => y.key), l] })); return { name: n, link: linkOf(l) };
    },
    'lasting.remove': async ({ name }) => { const s = using(name); if (s) throw new PlaceError('A share uses that link right now. Stop it first.'); await door().remove(name); await keep((x) => ({ links: (x.links ?? []).filter((l) => l.name !== name) })); return {}; },
    /** The second repository, only for the watcher. */
    'lasting.watch': async () => { const k = kept(); if (!k.ready) throw new PlaceError('Set up your page first.', { code: 'page' }); const r = watchRepo(k.repo), o = await door().watchReady(r); if (!o) return { step: 'repo', repo: r, form: newRepo(k.owner, r, 'Locked notes of Material Storage: where my shares run now.') }; await keep({ watch: { repo: r, branch: o.branch } }); return { step: 'ready', repo: r }; },
  };
  const seen = async (url) => { try { const r = await app.fetch(`${url}?t=${now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) }); return r.ok && (await r.text()).includes(MARK); } catch { return false; } };

  /** Before a share starts: is the link free, and is everything there? */
  function check(name, watch, run) { const l = usable().find((x) => x.name === name); if (!l || !kept().ready) throw new PlaceError('That link is not there any more.'); if (using(name)) throw new PlaceError('A share uses that link right now. Stop it first.'); token() || door(); if (watch && (run === 'app' || !kept().watch)) throw new PlaceError('Set up the watcher first.', { code: 'watch' }); return l; }
  const noteOf = (s, at = now()) => ({ open: true, at, to: originOf(s.direct ?? s.link), key: fragOf(s.direct ?? s.link), until: s.live.until, ...(s.live.watch ? { watch: s.live.watch.page } : {}) });
  /** The share runs: the link leads there from now on. Gives what is kept with the share. */
  async function begin(s, name, watch) {
    const l = check(name, watch, s.live.run), k = kept(), g = door(); s = { ...s, direct: s.link, link: linkOf(l), live: { ...s.live, lasting: name } }; let w, id;
    if (watch) try {
      w = await newWatch(); const ssh = await platform.live.sshKey(), hosts = await g.hostKeys(); id = await g.keyOn(k.watch.repo, `Watcher of ${name}, ${new Date(now()).toISOString().slice(0, 10)}`, ssh.open); s.live.watch = { page: { ...w.page, owner: k.owner, repo: k.watch.repo, branch: k.watch.branch }, id, repo: k.watch.repo };
      await platform.live.watch(s, { name, owner: k.owner, repo: k.watch.repo, branch: k.watch.branch, to: originOf(s.direct), until: s.live.until, ssh: ssh.shut, hosts, ...w.there });
    } catch (e) { if (id) await g.keyOff(k.watch.repo, id).catch(() => {}); delete s.live.watch; s.live.noWatch = e.message; }
    try { await g.write(name, await lockNote(l, noteOf(s))); } catch (e) { if (s.live.watch) await g.keyOff(k.watch.repo, id).catch(() => {}); throw e; } return s;
  }
  async function close(s) { const l = usable().find((x) => x.name === s.live.lasting), g = door(); if (s.live.watch) await g.keyOff(s.live.watch.repo, s.live.watch.id).catch(() => {}); if (l && !shares().some((x) => x.id !== s.id && x.live?.lasting === l.name && on(x))) await g.write(l.name, await lockNote(l, { open: false, at: now() })); }
  /** Something about a running share changed: its address, or its end. */
  async function moved(s) { const l = usable().find((x) => x.name === s.live.lasting); if (l) await door().write(l.name, await lockNote(l, noteOf(s))); }
  return { ops, check, begin, close, moved, signedIn: () => data().github?.token, stop: () => { signing?.stop.abort(); signing = null; page = null; } };
}
