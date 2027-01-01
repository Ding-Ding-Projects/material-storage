// SSH for every part of the app: one list of servers and keys, one connection to each server that everything shares. Keys
// and passwords lie in the locked account record and never travel to the page. What a person has to answer on the way is
// asked as news, and the page answers with `ssh.answer`.
import { readConfig } from './config.js';
import { through } from './proxy.js';
import { readPutty } from './putty.js';
import { command, quote } from './quote.js';
import { greet } from './screen.js';

const BEAT = 20_000, utf8 = new TextEncoder(), words = new TextDecoder(), KINDS = { 'ssh-ed25519': ['ssh-ed25519'], 'ssh-rsa': ['rsa-sha2-512', 'rsa-sha2-256'] };
const fail = (message, code) => Object.assign(new Error(message), { code });
/** user@host:port, the way people write it. */
export function whereOf(text) {
  const m = /^\s*(?:ssh:\/\/)?(?:([^@\s]+)@)?(?:\[([0-9a-f:.]+)\]|([^\s:/]+|[0-9a-f:]*:[0-9a-f:]*:[0-9a-f:.]*))(?::(\d{1,5}))?\/?\s*$/i.exec(String(text ?? '')); if (!m) throw new Error('Write the address like pat@192.168.1.20 or server.example.com.');
  return { user: m[1] ?? '', host: m[2] ?? m[3], port: Number(m[4]) || 22 };
}

export function sshOps({ platform, now, need, change, emit, vault }) {
  const conns = new Map(), asks = new Map(), lines = new Map(), rooms = new Map(), doors = new Map(); let n = 0, held;
  const all = () => need().data.ssh ?? {}, set = (f) => change((d) => ({ ...d, ssh: { ...d.ssh, ...f(d.ssh ?? {}) } })), id = (p) => `${p}${now().toString(36)}${(++n).toString(36)}`;
  const find = (k, x, what) => { const v = (all()[k] ?? []).find((y) => y.id === x); if (!v) throw new Error(what); return v; }, hostOf = (x) => (typeof x === 'object' ? { id: `at ${x.user}@${x.host}:${x.port}`, name: x.host, ...x } : find('hosts', x, 'That server is no longer on your list.')), keyOf = (x) => find('keys', x, 'That key is no longer on your list.');
  const net = () => { if (!platform.lines) throw fail('This way of using the app cannot reach a server of your own.', 'ssh-none'); return platform.lines; }, engine = () => platform.ssh();
  const shownHost = ({ password, proxyPassword, ...h }) => ({ ...h, secret: !!password, proxySecret: !!proxyPassword || undefined, open: conns.get(h.id)?.ready === true }), shownKey = ({ private: _p, passphrase, ...k }) => ({ ...k, locked: k.locked && !passphrase, kept: !!passphrase });
  /** Puts something to the person. Undefined means they called it off. */
  const put = (job, what) => new Promise((ok) => { const ask = ++n; asks.set(ask, { ok, job }); emit('ssh', { ask, job, ...what }); });
  const same = (a, h) => a.host.toLowerCase() === h.host.toLowerCase() && a.port === h.port;

  /** Whether this is the server the person knows. A changed key is never taken without a word. */
  async function known(h, k, job) {
    const list = all().known ?? [], line = (k.inner ?? k.key).split(' ').slice(0, 2).join(' '), cert = k.certificate;
    if (cert && k.true && list.some((x) => x.authority && x.print === cert.by && (x.host === '*' || same(x, h)))) return true;
    const mine = list.filter((x) => !x.authority && same(x, h)); if (mine.some((x) => x.key === line)) return true;
    const print = cert?.key ?? k.print, was = mine.find((x) => x.type === k.type) ?? mine[0], yes = await put(job, { kind: was ? 'changed' : 'new', host: h.host, port: h.port, name: h.name, type: k.type, print, ...(was ? { was: was.print, since: was.added } : {}), ...(cert ? { certificate: { ...cert, true: k.true } } : {}) });
    if (!yes) return false; if (yes !== 'once') await set((s) => ({ known: [...(s.known ?? []).filter((x) => !(same(x, h) && !x.authority && (was ? true : x.type === k.type))), { host: h.host, port: h.port, type: k.type, key: line, print, added: now() }] })); return true;
  }
  async function keysFor(h, job) {
    const out = []; for (const x of h.keys ?? []) { const k = keyOf(x); let pass = k.passphrase; for (let round = 1; k.locked && !pass; round++) { const v = await put(job, { kind: 'passphrase', round, key: k.name }); if (v === undefined || v === null) throw fail('Signing in was called off.', 'ssh-stopped'); try { await (await engine()).readKey({ private: k.private, passphrase: v.value }); pass = v.value; if (v.keep) await set((s) => ({ keys: s.keys.map((y) => (y.id === k.id ? { ...y, passphrase: v.value } : y)) })); } catch (e) { if (e.code !== 'ssh-locked-wrong') throw e; } } out.push({ private: k.private, passphrase: pass, certificate: k.certificate, comment: k.name }); } return out;
  }
  async function join(h, job, seen = []) {
    if (seen.includes(h.id)) throw new Error('These servers lead to each other in a circle.'); const e = await engine(); let via, line, clock;
    if (h.jump) via = await use(h.jump, job, [...seen, h.id]); else if (h.proxy?.host) { const p = h.proxy, far = await net().dial({ host: p.host, port: p.port }); try { line = await through(far, { ...p, password: h.proxyPassword }, h); } catch (x) { far.close(); throw x; } } else line = await net().dial({ host: h.host, port: h.port });
    const busy = (f) => async (...a) => { clearTimeout(clock); try { return await f(...a); } finally { watch(); } }, watch = () => { clearTimeout(clock); clock = setTimeout(() => line?.close(), 30_000); };
    const mine = (all().known ?? []).filter((x) => !x.authority && same(x, h)).map((x) => x.type), c = { host: h.id, ready: false, misses: 0, word: h.x11 && net().screen ? crypto.getRandomValues(new Uint8Array(16)) : undefined }; let keep;
    try {
      const keys = await keysFor(h, job), agent = h.agent ? await net().agent?.() : undefined; watch();
      const r = await e.connect({
        host: h.host, port: h.port, user: h.user, line, via: via?.conn, keys, old: !!h.old, forwardAgent: !!h.forwardAgent, ...(agent ? { agent } : {}),
        // The kind of key that is known already is asked for, so that another kind never looks like another server.
        ...(mine.length ? { hostKeys: [...new Set(mine.flatMap((t) => KINDS[t] ?? [t]))] } : {}),
        ...(c.word ? { window: (far) => { void (async () => { let s; try { const first = await greet(far, c.word, (s = await net().screen())?.word); if (!s) throw new Error('No screen for windows is running on this computer.'); await s.line.write(first); await bridge(far, s.line); } catch (x) { s?.line.close(); far.close(); emit('ssh', { host: h.id, window: x.message }); } })(); } } : {}),
        known: busy((k) => known(h, k, job)), banner: (text) => { emit('ssh', { job, host: h.id, banner: text }); },
        ask: busy(async (q) => {
          if (q.round === 1 && h.password && (q.kind === 'password' || (q.questions.length === 1 && !q.questions[0].shown && /pass(word|phrase)|密碼/i.test(q.questions[0].text)))) return q.kind === 'password' ? h.password : [h.password];
          const v = await put(job, { ...q, host: h.id, name: h.name, user: h.user }); if (v === undefined || v === null) return null; if (q.kind === 'password' && v.keep) keep = v.value; return q.kind === 'password' ? v.value : v;
        }),
        ...(h.forwardAgent === 'ask' ? { allowKey: async ({ print }) => !!(await put(undefined, { kind: 'use-key', host: h.id, name: h.name, print })) } : {}),
        closed: (why) => { c.ready = false; clearInterval(c.beat); if (conns.get(h.id) === c) conns.delete(h.id); via?.users.delete(c); emit('ssh', { host: h.id, gone: true, why, wanted: c.wanted }); },
      });
      Object.assign(c, r, { ready: true, users: new Set(), via }); via?.users.add(c);
    } catch (x) { line?.close(); throw x; } finally { clearTimeout(clock); }
    if (keep && typeof keep === 'string' && (all().hosts ?? []).some((x) => x.id === h.id)) await set((s) => ({ hosts: s.hosts.map((x) => (x.id === h.id ? { ...x, password: keep } : x)) }));
    // A line that died without a word is found out, and one that only waits is kept from being cut.
    const beat = (h.keepalive ?? 20) * 1000 || BEAT; c.beat = setInterval(async () => { if (c.asking) { if (++c.misses > 2) e.close({ conn: c.conn }); return; } c.asking = true; try { c.delay = await e.ping({ conn: c.conn }); c.misses = 0; } catch { /* `closed` says it */ } c.asking = false; }, beat); c.beat.unref?.();
    emit('ssh', { host: h.id, up: true, server: c.server, kex: c.kex, cipher: c.cipher }); return c;
  }
  /** The one connection to a server. Who comes second waits for the first. */
  function use(x, job, seen) { const h = hostOf(x), had = conns.get(h.id); if (had) return had.joining ?? Promise.resolve(had); const joining = join(h, job, seen).then((c) => { conns.set(h.id, c); return c; }, (e) => { conns.delete(h.id); throw e; }); conns.set(h.id, { joining }); return joining; }
  async function room(x, job, as) { const c = await use(x, job), k = `${c.conn} ${as ?? ''}`; if (!rooms.has(k)) { const e = await engine(), r = e.sftp({ conn: c.conn, ...(as ? { command: `sudo -n -u ${quote(as)} -- sh -c 'for f in /usr/lib/openssh/sftp-server /usr/libexec/openssh/sftp-server /usr/lib/ssh/sftp-server /usr/libexec/sftp-server; do [ -x "$f" ] && exec "$f"; done; exit 127'` } : {}) }); rooms.set(k, r); r.catch(() => rooms.delete(k)); } return rooms.get(k); }
  async function run(x, cmd, { input, job, most, stop, hear } = {}) { const c = await use(x, job), r = await (await engine()).exec({ conn: c.conn, command: cmd, ...(input === undefined ? {} : { input: typeof input === 'string' ? utf8.encode(input) : input }), most, signal: stop, ...(hear ? { data: hear } : {}) }); return { code: r.code, signal: r.signal || undefined, why: r.why || undefined, cut: r.cut || undefined, out: words.decode(r.out), err: words.decode(r.err) }; }

  /** Both ways at once until one side is done. */
  async function bridge(a, b) { const way = async (x, y) => { try { for (let d; (d = await x.read()); ) await y.write(d); await y.finish?.(); } catch { /* one side left */ } }; await Promise.all([way(a, b), way(b, a)]); a.close(); b.close(); }
  /** A door of this device that leads wherever the program behind it asks for: SOCKS 5, without a password. */
  async function socks(line, dial) {
    let held = new Uint8Array(0); const take = async (k) => { while (held.length < k) { const b = await line.read(); if (!b) throw new Error('gone'); const o = new Uint8Array(held.length + b.length); o.set(held); o.set(b, held.length); held = o; } const r = held.slice(0, k); held = held.slice(k); return r; };
    const [v, k] = await take(2); if (v !== 5) throw new Error('not SOCKS 5'); const ways = await take(k); if (!ways.includes(0)) { await line.write(new Uint8Array([5, 255])); throw new Error('no way in'); } await line.write(new Uint8Array([5, 0]));
    const [, what, , kind] = await take(4), host = kind === 1 ? [...(await take(4))].join('.') : kind === 3 ? words.decode(await take((await take(1))[0])) : kind === 4 ? Array.from({ length: 8 }, ((b) => (_, i) => ((b[i * 2] << 8) | b[i * 2 + 1]).toString(16))(await take(16))).join(':') : '', [p1, p2] = await take(2), say = (c) => line.write(new Uint8Array([5, c, 0, 1, 0, 0, 0, 0, 0, 0]));
    if (what !== 1 || !host) { await say(7); throw new Error('only connections'); } let far; try { far = await dial(host, (p1 << 8) | p2); } catch (e) { await say(5); throw e; } await say(0); if (held.length) await far.write(held); return far;
  }
  async function openDoor(d, job) {
    const e = await engine(), c = await use(d.host, job), x = { ...d, state: 'open', uses: 0, now: 0, conn: c.conn }, tell = () => emit('ssh', { door: d.id, state: x.state, port: x.port, uses: x.uses, now: x.now, why: x.why }), count = async (f) => { x.uses++; x.now++; tell(); try { await f(); } catch (y) { x.why = y.message; } finally { x.now--; tell(); } };
    const out = (host, port, path) => e.dial({ conn: c.conn, host, port, path });
    if (d.kind === 'here') { const l = await net().listen({ host: d.from.host, port: d.from.port }, (line) => { void count(async () => { let far; try { far = await out(d.to.host ?? 'localhost', d.to.port, d.to.path); } catch (y) { line.close(); throw y; } await bridge(line, far); }); }); x.port = l.port; x.close = () => l.close(); }
    else if (d.kind === 'socks') { const l = await net().listen({ host: d.from.host, port: d.from.port }, (line) => { void count(async () => { let far; try { far = await socks(line, (h, p) => out(h, p)); } catch (y) { line.close(); throw y; } await bridge(line, far); }); }); x.port = l.port; x.close = () => l.close(); }
    else { const l = await e.listen({ conn: c.conn, host: d.from.host, port: d.from.port, path: d.from.path, over: () => { if (x.state === 'open') { x.state = 'closed'; doors.delete(d.id); tell(); } }, came: (far) => { void count(async () => { let line; try { line = d.kind === 'socks-there' ? await socks(far, (h, p) => net().dial({ host: h, port: p })) : await net().dial({ host: d.to.host ?? 'localhost', port: d.to.port }); } catch (y) { far.close(); throw y; } await bridge(far, line); }); } }); x.port = l.port || d.from.port; x.close = () => l.close(); }
    doors.set(d.id, x); tell(); return { port: x.port };
  }
  const shutDoor = (x) => { const d = doors.get(x); doors.delete(x); if (d) { d.state = 'closed'; d.close(); emit('ssh', { door: x, state: 'closed' }); } };

  const ops = {
    'ssh.list': async () => { const s = all(); return { can: !!platform.lines, doorsHere: !!platform.lines?.listen, windowsHere: !!platform.lines?.screen, agentHere: !!platform.lines?.agent && !!(await platform.lines.agent().then((a) => { a?.close(); return a; }, () => null)), hosts: (s.hosts ?? []).map(shownHost), keys: (s.keys ?? []).map(shownKey), known: s.known ?? [], snippets: s.snippets ?? [], doors: (s.doors ?? []).map((d) => ({ ...d, ...(doors.has(d.id) ? (({ state, port, uses, now: open }) => ({ state, port, uses, now: open }))(doors.get(d.id)) : { state: 'closed' }) })), up: [...conns].filter(([, c]) => c.ready).map(([host, c]) => ({ host, server: c.server, kex: c.kex, cipher: c.cipher, delay: c.delay })) }; },
    /** In the web version the host carries the lines, and only to servers its owner allowed. */
    'ssh.blocked': async () => ({ ...net().blocked, owner: !!(await net().state?.())?.owner }),
    'ssh.allow': async ({ host, port }) => net().allow({ host, port }),
    /** After a device slept its lines are often dead without a word. Each one is asked now, and one that says nothing is closed, so what hangs on it can begin again. */
    'ssh.awake': async ({ wait = 4000 } = {}) => { const e = await engine(); await Promise.all([...conns.values()].filter((c) => c.ready).map(async (c) => { let late; const ok = await Promise.race([Promise.resolve(c.asking ? undefined : e.ping({ conn: c.conn })).then((x) => x !== undefined, () => true), new Promise((r) => { late = setTimeout(() => r(false), wait); })]); clearTimeout(late); if (!ok) e.close({ conn: c.conn }); })); return {}; },
    'ssh.answer': async ({ ask, value }) => { asks.get(ask)?.ok(value); asks.delete(ask); return {}; },
    /** Adds a server or changes one. A password that is not given stays; null takes it away. */
    'ssh.save': async ({ host: h }) => { const was = h.id && (all().hosts ?? []).find((x) => x.id === h.id), { secret: _s, proxySecret: _p, open: _o, password, proxyPassword, ...rest } = h; if (!String(rest.host ?? '').trim()) throw new Error('An address is missing.'); const x = { ...was, ...rest, id: was?.id ?? h.id ?? id('h'), name: String(rest.name || rest.host).slice(0, 80), port: Number(rest.port) || 22, added: was?.added ?? now(), ...(password === undefined ? {} : { password: password || undefined }), ...(proxyPassword === undefined ? {} : { proxyPassword: proxyPassword || undefined }) }; await set((s) => ({ hosts: was ? s.hosts.map((y) => (y.id === x.id ? x : y)) : [...(s.hosts ?? []), x] })); return { id: x.id }; },
    'ssh.remove': async ({ id: x }) => { await ops['ssh.leave']({ host: x }); await set((s) => ({ hosts: (s.hosts ?? []).filter((h) => h.id !== x).map((h) => (h.jump === x ? { ...h, jump: undefined } : h)), doors: (s.doors ?? []).filter((d) => d.host !== x) })); return {}; },
    'ssh.join': async ({ host, job }) => { const c = await use(host, job); return { server: c.server, kex: c.kex, cipher: c.cipher }; },
    'ssh.leave': async ({ host }) => { for (const [k, a] of asks) if (a.job && a.job === host) { a.ok(undefined); asks.delete(k); } const h = hostOf(host).id, c = conns.get(h); if (c?.ready) { c.wanted = true; c.ready = false; conns.delete(h); await (await engine()).close({ conn: c.conn }); } return {}; },
    /** Calls off what is still being asked for a job. */
    'ssh.off': async ({ job }) => { for (const [k, a] of asks) if (a.job === job) { a.ok(undefined); asks.delete(k); } return {}; },
    'ssh.run': async ({ host, command: c, input, job, most }) => { const stop = new AbortController(); if (job) lines.set(`run ${job}`, { close: () => stop.abort() }); try { return await run(host, c, { input, job, most, stop: stop.signal, hear: job ? (b) => emit('ssh', { job, said: words.decode(b) }) : undefined }); } finally { lines.delete(`run ${job}`); } },
    'ssh.stop': async ({ job }) => { lines.get(`run ${job}`)?.close(); return {}; },
    'ssh.shell': async ({ host, job, cols, rows, command: c, env, term }) => {
      const k = await use(host, job), line = id('s'), h = hostOf(host), s = await (await engine()).shell({ conn: k.conn, cols, rows, term, command: c ?? h.start, ...(k.word ? { x11: [...k.word].map((b) => b.toString(16).padStart(2, '0')).join('') } : {}), env: [...(h.env ?? []), ...(env ?? [])], data: (b) => emit('ssh', { line, data: b }), closed: (r) => { lines.delete(line); emit('ssh', { line, closed: true, ...r }); } }); lines.set(line, s); return { line, ...(k.word && !s.shows ? { noWindows: true } : {}) };
    },
    'ssh.type': async ({ line, data }) => { lines.get(line)?.send(typeof data === 'string' ? utf8.encode(data) : data); return {}; },
    'ssh.size': async ({ line, cols, rows }) => { await lines.get(line)?.size({ cols, rows }); return {}; },
    'ssh.signal': async ({ line, name }) => { await lines.get(line)?.signal(name); return {}; },
    'ssh.break': async ({ line }) => { await lines.get(line)?.pause({}); return {}; },
    'ssh.close': async ({ line }) => { lines.get(line)?.close().catch(() => {}); lines.delete(line); return {}; },

    // ---- Files ----
    'ssh.files': async ({ host, job, as, what, ...o }) => { const r = await room(host, job, as); if (!['home', 'real', 'list', 'stat', 'folder', 'rename', 'remove', 'rmdir', 'rights', 'owner', 'times', 'link', 'twin', 'cut', 'room'].includes(what)) throw new Error('That is not something a server can be asked.'); return (await r[what](o)) ?? {}; },
    /** A whole file, for looking at it or changing it here. */
    'ssh.read': async ({ host, job, as, path, most = 64 << 20 }) => { const r = await room(host, job, as), at = await r.stat({ path }); if (at.size > most) throw fail('That file is too large to open here.', 'ssh-large'); const l = []; let size = 0; await r.get({ path, data: (b) => { if ((size += b.length) > most) throw new Error('That file is too large to open here.'); l.push(b); } }); const out = new Uint8Array(size); let i = 0; for (const b of l) { out.set(b, i); i += b.length; } return { data: out, ...at }; },
    /** Writes a file beside the old one and puts it in its place, so a cut line never leaves half of one. With `was` only when nobody changed it meanwhile. */
    'ssh.write': async ({ host, job, as, path, data, was, mode, keep }) => {
      const r = await room(host, job, as), at = await r.stat({ path }).catch((e) => { if (e.code === 'ssh-missing') return null; throw e; }); if (was !== undefined && at && at.changed !== was) throw fail('Somebody changed this file since you opened it.', 'ssh-changed');
      const real = at ? await r.real({ path }) : path, part = `${real}.${id('ms')}.part`, b = typeof data === 'string' ? utf8.encode(data) : data; let sent = false;
      if (at && keep) { const old = `${real}.${new Date(now()).toISOString().replace(/[-:]|\..*/g, '')}.bak`, { data: d } = await ops['ssh.read']({ host, job, as, path: real }); await r.put({ path: old, new: true, next: once(d) }); await r.rights({ path: old, mode: at.mode }).catch(() => {}); keep = old; }
      try { await r.put({ path: part, new: true, safe: true, next: () => (sent ? null : ((sent = true), b)) }); if (at || mode !== undefined) await r.rights({ path: part, mode: mode ?? at.mode }); if (at) await r.owner({ path: part, user: at.user, group: at.group }).catch(() => {}); await r.rename({ path: part, to: real, over: true }); } catch (e) { await r.remove({ path: part }).catch(() => {}); throw e; }
      return { ...(await r.stat({ path: real })), copy: typeof keep === 'string' ? keep : undefined };
    },
    /** From the server into the locked files. */
    'ssh.bring': async ({ host, job, as, path, to, name }) => {
      const r = await room(host, job, as), at = await r.stat({ path }); let done = 0;
      const read = async (from, end) => { const out = new Uint8Array(end - from); let i = 0; await r.get({ path, from, length: end - from, data: (b) => { out.set(b, i); i += b.length; } }); if (i !== out.length) throw new Error('The file changed while it was read.'); done += i; if (job) emit('ssh', { job, done, total: at.size }); return out; };
      return { id: await vault().add(to, name ?? path.split('/').pop(), { size: at.size, read }, {}) };
    },
    'ssh.send': async ({ host, job, as, path, item, blob, file, over: _o }) => {
      const r = await room(host, job, as); let size, next; if (item) { const it = vault().stream(item)[Symbol.asyncIterator](); size = vault().item(item).size; next = async () => { const x = await it.next(); return x.done ? null : x.value; }; } else if (blob) { let at = 0; size = blob.size; next = async () => { if (at >= size) return null; const b = new Uint8Array(await blob.slice(at, at + (1 << 19)).arrayBuffer()); at += b.length; return b; }; } else { const f = await net().file(file); size = f.size; const it = f.stream()[Symbol.asyncIterator](); next = async () => { const x = await it.next(); return x.done ? null : x.value; }; }
      let done = 0, last = 0; const part = `${path}.${id('ms')}.part`; try { await r.put({ path: part, next: async () => { const b = await next(); if (b) { done += b.length; if (job && (now() - last > 200 || done === size)) { last = now(); emit('ssh', { job, done, total: size }); } } return b; } }); await r.rename({ path: part, to: path, over: true }); } catch (e) { await r.remove({ path: part }).catch(() => {}); throw e; } return { size: done };
    },

    // ---- Keys ----
    'ssh.key.make': async ({ name, type, bits, passphrase, comment }) => { const k = await (await engine()).makeKey({ type, bits, comment: comment ?? name, to: passphrase || undefined }), x = { id: id('k'), name: String(name || 'Key').slice(0, 80), added: now(), type: k.type, bits: k.bits, print: k.print, public: k.public, private: k.private, locked: !!passphrase }; await set((s) => ({ keys: [...(s.keys ?? []), x] })); return shownKey(x); },
    'ssh.key.add': async ({ name, text, passphrase, certificate, keep }) => { const e = await engine(), k = await e.readKey({ private: text, passphrase: passphrase || undefined, comment: name }), same2 = (all().keys ?? []).find((x) => x.print === k.print); if (same2) throw new Error(`That key is on your list already, as ${same2.name}.`); const plain = await e.readKey({ private: text }).then(() => true, () => false), own = /^\s*PuTTY/.test(text) ? (await e.writeKey({ private: text, passphrase, comment: name, to: passphrase || undefined })).private : text; if (certificate) await checkCert(certificate, k.print); const x = { id: id('k'), name: String(name || 'Key').slice(0, 80), added: now(), type: k.type, bits: k.bits, print: k.print, public: k.public, private: own, locked: !plain, ...(keep && passphrase ? { passphrase } : {}), ...(certificate ? { certificate: certificate.trim() } : {}) }; await set((s) => ({ keys: [...(s.keys ?? []), x] })); return shownKey(x); },
    'ssh.key.edit': async ({ id: x, name, certificate, forget }) => { const k = keyOf(x); if (certificate) await checkCert(certificate, k.print); await set((s) => ({ keys: s.keys.map((y) => (y.id === x ? { ...y, ...(name ? { name: String(name).slice(0, 80) } : {}), ...(certificate === undefined ? {} : { certificate: certificate?.trim() || undefined }), ...(forget ? { passphrase: undefined } : {}) } : y)) })); return {}; },
    'ssh.key.lock': async ({ id: x, passphrase, to }) => { const k = keyOf(x), w = await (await engine()).writeKey({ private: k.private, passphrase: passphrase || k.passphrase, comment: k.name, to: to || undefined }); await set((s) => ({ keys: s.keys.map((y) => (y.id === x ? { ...y, private: w.private, locked: !!to, passphrase: undefined } : y)) })); return {}; },
    /** The secret half, only when the person asks for it. */
    'ssh.key.out': async ({ id: x }) => { const k = keyOf(x); return { private: k.private, public: k.public, name: k.name }; },
    'ssh.key.remove': async ({ id: x }) => { await set((s) => ({ keys: (s.keys ?? []).filter((k) => k.id !== x), hosts: (s.hosts ?? []).map((h) => ({ ...h, keys: (h.keys ?? []).filter((k) => k !== x) })) })); return {}; },
    'ssh.key.look': async ({ text }) => (await engine()).readPublic({ text }),
    /** Lets a key in at a server, the way ssh-copy-id does, and only once. */
    'ssh.key.give': async ({ id: x, host, job, use: u = true }) => { const k = keyOf(x), line = k.public.split(' ').slice(0, 2).join(' '), r = await run(host, `umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && { grep -qF -- ${quote(line)} ~/.ssh/authorized_keys || { [ -z "$(tail -c1 ~/.ssh/authorized_keys)" ] || echo >> ~/.ssh/authorized_keys; cat >> ~/.ssh/authorized_keys; }; }`, { input: `${k.public}\n`, job }); if (r.code) throw new Error(r.err.trim() || 'The server did not take the key.'); if (u && typeof host === 'string') await set((s) => ({ hosts: s.hosts.map((h) => (h.id === host ? { ...h, keys: [...new Set([...(h.keys ?? []), x])], password: undefined } : h)) })); return {}; },

    // ---- Known servers, doors, kept commands, settings of other programs ----
    'ssh.known.remove': async ({ host, port, print }) => { await set((s) => ({ known: (s.known ?? []).filter((k) => !(k.host === host && k.port === port && k.print === print)) })); return {}; },
    'ssh.known.add': async ({ text }) => { const l = await (await engine()).readPublic({ hosts: text }), add = l.flatMap((k) => k.names.filter((h) => !h.startsWith('|')).map((h) => { const m = /^\[(.+)\]:(\d+)$/.exec(h); return { host: m ? m[1] : h, port: m ? Number(m[2]) : 22, type: k.type, key: k.key.split(' ').slice(0, 2).join(' '), print: k.print, added: now(), ...(k.mark === 'cert-authority' ? { authority: true } : {}) }; }).filter(() => k.mark !== 'revoked')); await set((s) => ({ known: [...(s.known ?? []).filter((x) => !add.some((a) => a.host === x.host && a.port === x.port && a.print === x.print)), ...add] })); return { added: add.length, hidden: l.filter((k) => k.names.some((h) => h.startsWith('|'))).length }; },
    'ssh.door.save': async ({ door: d }) => { const x = { ...d, id: d.id ?? id('d') }; delete x.state; await set((s) => ({ doors: [...(s.doors ?? []).filter((y) => y.id !== x.id), x] })); return { id: x.id }; },
    'ssh.door.remove': async ({ id: x }) => { shutDoor(x); await set((s) => ({ doors: (s.doors ?? []).filter((d) => d.id !== x) })); return {}; },
    'ssh.door.open': async ({ id: x, job }) => (doors.has(x) ? { port: doors.get(x).port } : openDoor(find('doors', x, 'That door is no longer on your list.'), job)),
    'ssh.door.shut': async ({ id: x }) => { shutDoor(x); return {}; },
    'ssh.snippet.save': async ({ snippet: d }) => { const x = { ...d, id: d.id ?? id('c') }; await set((s) => ({ snippets: [...(s.snippets ?? []).filter((y) => y.id !== x.id), x] })); return { id: x.id }; },
    'ssh.snippet.remove': async ({ id: x }) => { await set((s) => ({ snippets: (s.snippets ?? []).filter((d) => d.id !== x) })); return {}; },
    'ssh.config.read': async ({ text }) => readConfig(text),
    /** Looks through what a person has from other programs, and says what is in it. Secret halves of keys stay in here. */
    'ssh.find': async ({ files } = {}) => {
      const l = files ?? (await platform.lines?.home?.()) ?? [], e = await engine(), out = { config: '', known: '', keys: [], putty: '' }, base = (x) => x.split(/[\\/]/).pop();
      for (const { name, text } of l) {
        if (/^-----BEGIN [A-Z ]*PRIVATE KEY-----|^PuTTY-User-Key-File/m.test(text)) { const k = await e.readKey({ private: text }).catch((x) => ({ locked: x.code === 'ssh-locked', bad: x.code === 'ssh-locked' ? undefined : x.message })), twin = l.find((x) => x.name === `${name}-cert.pub`)?.text; out.keys.push({ name: base(name), text, certificate: twin, print: k.print, type: k.type, locked: !!k.locked, bad: k.bad, have: (all().keys ?? []).some((x) => x.print === k.print) }); } else if (/^known_hosts/.test(base(name))) out.known += `${text}\n`; else if (/\\PuTTY\\Sessions\\/i.test(text)) out.putty += `${text}\n`; else if (/^\s*(Host|Match)\s/im.test(text)) out.config += `${text}\n`;
      }
      const seen = out.known.trim() ? await e.readPublic({ hosts: out.known }).catch(() => []) : [], c = readConfig(out.config), p = readPutty(out.putty), have = new Set((all().hosts ?? []).map((h) => h.name)); c.hosts.push(...p.hosts.filter((h) => !c.hosts.some((x) => x.name === h.name))); c.left.push(...p.left); held = { ...out, hosts: c.hosts };
      return { files: l.length, hosts: c.hosts.map((h) => ({ name: h.name, host: h.host, port: h.port, user: h.user, have: have.has(h.name) })), left: c.left, keys: out.keys.map(({ text: _t, certificate, ...k }) => ({ ...k, certificate: !!certificate })), known: seen.filter((k) => k.names.some((n) => !n.startsWith('|'))).length, hidden: seen.filter((k) => k.names.every((n) => n.startsWith('|'))).length };
    },
    /** Takes over what was picked of it. What cannot come along is said. */
    'ssh.take': async ({ hosts = [], keys = [], known: k, pass = {}, me = '' }) => {
      if (!held) throw new Error('Look for them first.'); const ids = new Map(), not = [], did = { hosts: 0, keys: 0, known: 0 };
      for (const x of held.keys) { const same2 = x.print && (all().keys ?? []).find((y) => y.print === x.print); if (same2) { ids.set(x.name, same2.id); continue; } if (!keys.includes(x.name)) continue; try { const r = await ops['ssh.key.add']({ name: x.name, text: x.text, passphrase: pass[x.name], keep: false, ...(x.certificate ? { certificate: x.certificate } : {}) }); ids.set(x.name, r.id); did.keys++; } catch (e) { not.push({ name: x.name, why: e.message, code: e.code }); } }
      if (k && held.known.trim()) did.known = (await ops['ssh.known.add']({ text: held.known })).added;
      const named = new Map((all().hosts ?? []).map((h) => [h.name, h.id])), base = (x) => x.split(/[\\/]/).pop(), take = held.hosts.filter((h) => hosts.includes(h.name) && !named.has(h.name));
      for (const h of take) { named.set(h.name, (await ops['ssh.save']({ host: { name: h.name, host: h.host, port: h.port, user: h.user || me, keys: h.keyFiles.map((f) => ids.get(base(f))).filter(Boolean), ...(h.keyFiles.length ? {} : { agent: true }), ...(h.forwardAgent ? { forwardAgent: 'ask' } : {}), ...(h.keepalive ? { keepalive: h.keepalive } : {}), ...(h.x11 ? { x11: true } : {}), ...(h.start ? { start: h.start } : {}), ...(h.env?.length ? { env: h.env } : {}), ...(h.proxy ? { proxy: h.proxy } : {}) } })).id); did.hosts++; }
      // The way through other servers, once all of them are there. One that has no entry of its own gets one.
      for (const h of take) { let before; for (const j of h.jumps) { let x = named.get(j); if (!x) { const w = whereOf(j); x = (await ops['ssh.save']({ host: { ...w, name: j, user: w.user || h.user || me } })).id; named.set(j, x); } if (before && !hostOf(x).jump) await set((s) => ({ hosts: s.hosts.map((y) => (y.id === x ? { ...y, jump: before } : y)) })); before = x; } if (before) await set((s) => ({ hosts: s.hosts.map((y) => (y.id === named.get(h.name) ? { ...y, jump: before } : y)) })); for (const d of h.doors) await ops['ssh.door.save']({ door: { ...d, host: named.get(h.name) } }); }
      return { ...did, not };
    },
    'ssh.algorithms': async () => (await engine()).algorithms(),
  };
  const once = (b) => { let sent = false; return () => (sent ? null : ((sent = true), b)); };
  async function checkCert(text, print) { const [c] = await (await engine()).readPublic({ text }); if (!c?.certificate) throw new Error('That is not a certificate for a key.'); if (c.certificate.key !== print) throw new Error('That certificate belongs to another key.'); }
  return {
    ops, run, command, /** Leaving: everything that is open ends with the files being locked. */
    stop() { for (const a of asks.values()) a.ok(undefined); asks.clear(); held = undefined; for (const x of [...doors.keys()]) shutDoor(x); for (const l of lines.values()) Promise.resolve(l.close()).catch(() => {}); lines.clear(); rooms.clear(); for (const c of conns.values()) if (c.ready) { c.wanted = true; void platform.ssh().then((e) => e.close({ conn: c.conn })); } },
  };
}
