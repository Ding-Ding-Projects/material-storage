// What the app does with a Proxmox server: knows it again by its certificate, signs in once, and asks it things. Tokens lie
// in the locked account record, like the other sign-ins, and never travel to the page. A password is used and forgotten.
import { openSocket } from './frames.js';
import { cutSchema, flatten } from './schema.js';

const HOUR = 3_600_000, utf8 = new TextEncoder(), words = new TextDecoder();
export const RIGHTS = { see: ['PVEAuditor'], machines: ['PVEAuditor', 'PVEVMAdmin', 'PVEDatastoreUser', 'PVESDNUser', 'PVEPoolUser'], all: [] };
/** A form the way Proxmox reads one: yes is 1, a list is the name again and again, and what is empty stays away. */
export function form(o = {}) {
  const f = new URLSearchParams(); for (const [k, v] of Object.entries(o)) { if (v === undefined || v === null) continue; for (const x of Array.isArray(v) ? v : [v]) f.append(k, x === true ? '1' : x === false ? '0' : String(x)); } return f.toString();
}
/** An address as people write it, or paste it from a browser. */
export function addressOf(text) {
  const t = String(text ?? '').trim(); let u; try { u = new URL(/^\w+:\/\//.test(t) ? t : `https://${/^[0-9a-f:]+$/i.test(t) && t.split(':').length > 2 ? `[${t}]` : t}`); } catch { throw new Error('Write the address like 192.168.1.10 or proxmox.example.com.'); }
  const port = Number(u.port) || (/:443(\/|$)/.test(t) ? 443 : 8006), host = u.hostname.replace(/^\[|\]$/g, ''); if (!host || !t) throw new Error('Write the address like 192.168.1.10 or proxmox.example.com.'); return { host, port };
}
const GOOD = /^\/[\w%.,:@!~+=\-/]*$/;

export function proxmoxOps({ platform, now, need, change, emit, vault }) {
  const net = () => { if (!platform.pinned) throw Object.assign(new Error('This way of using the app cannot reach a server of your own.'), { code: 'pve-none' }); return platform.pinned; };
  const sessions = new Map(), lines = new Map(), lists = new Map(); let turn = 0, n = 0;
  const kept = () => need().data.pve?.servers ?? [], set = (f) => change((d) => ({ ...d, pve: { ...d.pve, servers: f(d.pve?.servers ?? []) } }));
  const find = (id) => { const s = kept().find((x) => x.id === id); if (!s) throw new Error('That server is no longer on your list.'); return s; };
  const shown = ({ auth, ...s }) => ({ ...s, sign: auth.kind, user: auth.user, token: auth.token, open: auth.kind === 'token' || sessions.has(s.id), full: sessions.get(s.id)?.user });
  const answer = (r) => { const t = words.decode(r.body); let j; try { j = JSON.parse(t); } catch { j = undefined; } const ok = r.status >= 200 && r.status < 300; return { status: r.status, data: j ? j.data : ok ? t : undefined, ...(j?.total === undefined ? {} : { total: j.total }), ...(j?.changes === undefined ? {} : { changes: j.changes }), ...(ok ? {} : { message: String(j?.message || r.reason || `Error ${r.status}`).trim(), errors: j?.errors }) }; };
  const raw = (to, o) => net().ask({ host: to.host, port: to.port, pin: to.pin || undefined }, o);

  async function ticket(to, { user, password, challenge }) {
    const r = answer(await raw(to, { method: 'POST', path: '/api2/json/access/ticket', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ username: user, password, 'new-format': 1, ...(challenge ? { 'tfa-challenge': challenge } : {}) }) }));
    if (r.status !== 200 || !r.data?.ticket) throw Object.assign(new Error(r.status === 401 ? 'The name or the password is not right.' : r.message ?? 'The server did not let you in.'), { code: 'pve-sign' });
    return r.data;
  }
  /** What goes along with a request. A full sign-in is renewed on the way, for as long as the app is open. */
  async function pass(s, full) {
    let now2 = sessions.get(s.id); if (now2 && now() - now2.at > 2 * HOUR) { sessions.delete(s.id); now2 = undefined; }
    if (now2 && (full || s.auth?.kind !== 'token')) {
      if (now() - now2.at > HOUR) { const d = await ticket(s, { user: now2.user, password: now2.ticket }).catch(() => null); if (d) { now2 = { user: d.username, ticket: d.ticket, csrf: d.CSRFPreventionToken, at: now() }; sessions.set(s.id, now2); } }
      return { cookie: `PVEAuthCookie=${encodeURIComponent(now2.ticket)}`, csrfpreventiontoken: now2.csrf };
    }
    if (!full && s.auth?.kind === 'token') return { authorization: `PVEAPIToken=${s.auth.user}!${s.auth.token}=${s.auth.secret}` };
    throw Object.assign(new Error('This needs your password.'), { code: 'pve-password' });
  }
  async function ask(s, { method = 'GET', path, params, full }) {
    if (!GOOD.test(path ?? '') || path.includes('..') || !['GET', 'POST', 'PUT', 'DELETE'].includes(method)) throw new Error('That is not something a Proxmox server can be asked.');
    const q = form(params), inBody = method === 'POST' || method === 'PUT';
    return answer(await raw(s, { method, path: `/api2/json${path}${!inBody && q ? `?${q}` : ''}`, headers: { accept: 'application/json', ...(await pass(s, full)), ...(inBody ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, ...(inBody ? { body: q } : {}) }));
  }
  const must = async (s, o) => { const r = await ask(s, o); if (r.message) throw Object.assign(new Error([r.message, ...Object.entries(r.errors ?? {}).map(([k, v]) => `${k}: ${v}`)].join('\n')), { status: r.status }); return r.data; };
  const draft = (id) => { const s = sessions.get(id); if (!s?.to) throw new Error('That sign-in is over. Please start again.'); return { ...s.to, id }; };
  /** A key of the app's own, with no more rights than were picked. */
  async function makeKey(s, user, rights, name) {
    const at = `/access/users/${encodeURIComponent(user)}/token/`; let token = name; const there = new Set((await must(s, { path: at.slice(0, -1) })).map((t) => t.tokenid)); for (let i = 2; there.has(token); i++) token = `${name}-${i}`;
    const made = await must(s, { method: 'POST', path: at + token, params: { comment: 'Made by Material Storage', privsep: rights !== 'all' } });
    if (rights !== 'all') try { const have = new Set((await must(s, { path: '/access/roles' })).map((r) => r.roleid)); await must(s, { method: 'PUT', path: '/access/acl', params: { path: '/', roles: RIGHTS[rights].filter((r) => have.has(r)).join(','), tokens: `${user}!${token}`, propagate: true } }); } catch (e) { await ask(s, { method: 'DELETE', path: at + token }).catch(() => {}); throw e; }
    return { kind: 'token', user, token, secret: made.value };
  }
  const shut = (id) => { lines.get(id)?.close(); lines.delete(id); };

  const ops = {
    'pve.list': async () => ({ can: !!platform.pinned, find: !!platform.pinned?.find, servers: kept().map(shown), ...(platform.pinned?.state ? { way: await platform.pinned.state() } : {}) }),
    /** Reads the certificate. Nothing is sent. */
    'pve.look': async ({ address }) => { const to = addressOf(address); return { ...to, ...(await net().look(to)) }; },
    'pve.find': async () => net().find(),
    'pve.allow': async ({ address }) => net().allow(addressOf(address)),
    'pve.realms': async ({ host, port, pin }) => { const r = answer(await raw({ host, port, pin }, { path: '/api2/json/access/domains', headers: { accept: 'application/json' } })); if (r.message) throw new Error(r.message); return r.data; },
    /** With `id` for a server on the list, else for one that is being added. Answers with what is still missing, or `{ session }`. */
    'pve.sign': async ({ id, host, port, pin, user, password, challenge, code, kind = 'totp' }) => {
      const to = id ? find(id) : { host, port, pin: pin || undefined }, d = await ticket(to, challenge ? { user, password: `${kind}:${code}`, challenge } : { user, password });
      if (d.NeedTFA || /^PVE:!tfa!/.test(d.ticket)) { let ways = ['totp']; try { ways = Object.keys(JSON.parse(decodeURIComponent(d.ticket.split('!tfa!')[1].split(':')[0]))); } catch { /* an older server only says that a code is needed */ } return { user: d.username, challenge: d.ticket, ways }; }
      const session = id ?? `new-${++turn}`; sessions.set(session, { user: d.username, ticket: d.ticket, csrf: d.CSRFPreventionToken, at: now(), ...(id ? {} : { to }) }); return { session, user: d.username };
    },
    'pve.out': async ({ id }) => { sessions.delete(id); return {}; },
    /** Keeps a server: with a key made now, with a key that was pasted, or with nothing but the name of the person. */
    'pve.add': async ({ session, host, port, pin, trusted, name, rights, key }) => {
      let auth, to, user;
      if (key) { const m = /^\s*(?:PVEAPIToken=)?([^\s!]+@[^\s!]+)!([\w.-]+)=([0-9a-f-]{36})\s*$/i.exec(key); if (!m) throw new Error('A key looks like name@pam!phone=12345678-1234-1234-1234-123456789abc.'); to = { host, port, pin: pin || undefined }; auth = { kind: 'token', user: m[1], token: m[2], secret: m[3].toLowerCase() }; await must({ ...to, auth }, { path: '/version' }); }
      else { const d = draft(session); to = { host: d.host, port: d.port, pin: d.pin }; user = sessions.get(session).user; auth = rights === 'ask' ? { kind: 'password', user } : await makeKey(d, user, rights, 'material-storage'); }
      const s = { id: `${now().toString(36)}${(++n).toString(36)}`, name: String(name || to.host).slice(0, 80), ...to, trusted: !to.pin && !!trusted, auth, rights: key ? 'own' : rights, added: now() };
      const had = sessions.get(session); await set((l) => [...l, s]); if (had) { sessions.delete(session); if (rights === 'ask') sessions.set(s.id, { ...had, to: undefined }); } return { id: s.id };
    },
    'pve.edit': async ({ id, name, host, port, pin }) => { find(id); await set((l) => l.map((s) => (s.id === id ? { ...s, ...(name ? { name: String(name).slice(0, 80) } : {}), ...(host ? { host, port } : {}), ...(pin === undefined ? {} : { pin: pin || undefined }) } : s))); return {}; },
    /** Forgets a server, and takes the key back there when asked. */
    'pve.remove': async ({ id, key }) => { const s = find(id); let left; if (key && s.auth.kind === 'token') left = await must(s, { method: 'DELETE', path: `/access/users/${encodeURIComponent(s.auth.user)}/token/${s.auth.token}` }).then(() => undefined, (e) => e.message); await set((l) => l.filter((x) => x.id !== id)); sessions.delete(id); lists.delete(id); return { left }; },
    'pve.ask': async ({ id, ...o }) => ask(find(id), o),
    /** Something that is no list but a file, such as a log or one file out of a backup. */
    'pve.take': async ({ id, path, params }) => { if (!GOOD.test(path ?? '') || path.includes('..')) throw new Error('That is not something a Proxmox server can be asked.'); const s = find(id), q = form(params), r = await raw(s, { path: `/api2/json${path}${q ? `?${q}` : ''}`, headers: await pass(s) }); if (r.status !== 200) throw new Error(answer(r).message); return r.body; },
    'pve.schema': async ({ id }) => { const s = find(id); if (!lists.has(id)) { const p = raw(s, { path: '/pve-docs/api-viewer/apidoc.js' }).then((r) => { if (r.status !== 200) throw new Error('This server does not show its list of commands.'); return flatten(cutSchema(words.decode(r.body))); }); lists.set(id, p); p.catch(() => lists.delete(id)); } return lists.get(id); },
    /** Sends a file there: one of this device, or one of the locked files. */
    'pve.upload': async ({ id, job, node, storage, content, name, path, blob, item, checksum, algorithm, tell = true }) => {
      const s = find(id), edge = `----${[...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(36)).join('')}`, safe = String(name).replace(/["\r\n\\]/g, '_');
      const fields = { content, ...(checksum ? { checksum, 'checksum-algorithm': algorithm || 'sha256' } : {}) }, head = utf8.encode(`${Object.entries(fields).map(([k, v]) => `--${edge}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('')}--${edge}\r\nContent-Disposition: form-data; name="filename"; filename="${safe}"\r\nContent-Type: application/octet-stream\r\n\r\n`), tail = utf8.encode(`\r\n--${edge}--\r\n`);
      const from = item ? { chunks: vault().stream(item), size: vault().item(item).size } : blob ? { blob, size: blob.size } : { path }, stop = new AbortController(); let at = 0; if (job) lines.set(job, { close: () => stop.abort() });
      try { const r = answer(await raw(s, { method: 'POST', path: `/api2/json/nodes/${encodeURIComponent(node)}/storage/${encodeURIComponent(storage)}/upload`, signal: stop.signal, headers: { ...(await pass(s)), 'content-type': `multipart/form-data; boundary=${edge}` }, body: { head, tail, ...from }, onSent: (done, total) => { if (tell && (now() - at > 250 || done === total)) { at = now(); emit('pve', { job, done, total }); } } })); return r; } finally { lines.delete(job); }
    },
    'pve.stop': async ({ job }) => { shut(job); return {}; },
    /** Opens the screen or the text console that was asked for before, and hands its bytes to the page as news. */
    'pve.open': async ({ id, path, port, ticket: t, full }) => {
      if (!GOOD.test(path) || path.includes('..')) throw new Error('That is not a console.'); const s = find(id), line = `line-${++turn}`, to = { host: s.host, port: s.port, pin: s.pin || undefined }, at = `/api2/json${path}/vncwebsocket?${form({ port, vncticket: t })}`, headers = await pass(s, full); delete headers.csrfpreventiontoken;
      const on = { message: (b) => emit('pve', { line, data: b }), close: (code, why) => { lines.delete(line); emit('pve', { line, closed: true, code, why }); } };
      const host = `${s.host.includes(':') ? `[${s.host}]` : s.host}:${s.port}`; lines.set(line, net().socket ? await net().socket(to, { path: at, headers }, on) : await openSocket((o) => net().pipe(to, o), { host, path: at, headers }, on)); return { line };
    },
    'pve.send': async ({ line, data }) => { lines.get(line)?.send(data); return {}; },
    'pve.close': async ({ line }) => { shut(line); return {}; },
  };
  return { ops, /** Leaving: full sign-ins and open consoles end with the files being locked. */ stop() { for (const k of [...lines.keys()]) shut(k); sessions.clear(); lists.clear(); } };
}
