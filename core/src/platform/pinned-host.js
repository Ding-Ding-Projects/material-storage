// How the web version reaches a Proxmox server: through the host of one's own that this page comes from. The host compares
// the certificate and hands everything on; see host/src/proxmox.js.
const failure = (v, status) => Object.assign(new Error(v?.code === 'pve-blocked' ? 'This host may not reach that address yet.' : v?.message ?? (status === 401 ? 'Please sign in again.' : 'Your host does not answer as it should.')), { code: v?.code ?? 'pve-away', ...(v?.seen ? { seen: v.seen } : {}) });
const WAY = { authorization: 'x-pass-authorization', cookie: 'x-pass-cookie', csrfpreventiontoken: 'x-pass-csrf' };

/** `session` gives `{ base, token }` of the signed-in person, or nothing when this page is not from their own host. */
export function pinnedHost({ session, fetch = globalThis.fetch, Socket = globalThis.WebSocket, Request = globalThis.XMLHttpRequest }) {
  const at = (path) => `${session().base.replace(/\/$/, '')}/api/v1/proxmox${path}`, pass = () => ({ authorization: `Bearer ${session().token}` }), own = (h = {}) => Object.fromEntries(Object.entries(h).map(([k, v]) => [WAY[k.toLowerCase()] ?? k, v]));
  const call = async (method, path, o, headers) => { let r; try { r = await fetch(at(path), { method, headers: { ...pass(), ...headers, ...(o ? { 'content-type': 'application/json' } : {}) }, ...(o ? { body: JSON.stringify(o) } : {}) }); } catch { throw failure({ message: 'Your host cannot be reached right now.' }); } const v = await r.json().catch(() => null); if (!r.ok) throw failure(v, r.status); return v; };
  const query = (to, path) => `/ask?${new URLSearchParams({ host: to.host, port: String(to.port), ...(to.pin ? { pin: to.pin } : {}), path })}`;
  const reason = (x) => { try { return decodeURIComponent(x ?? ''); } catch { return ''; } };
  /** A file goes out as one piece that the browser keeps on its disk, and says how far it is. */
  async function send(to, { method, path, headers, body, signal, onSent }) {
    const parts = [body.head]; if (body.blob) parts.push(body.blob); else for await (const c of body.chunks) parts.push(new Blob([c])); parts.push(body.tail); const all = new Blob(parts);
    return new Promise((ok, no) => {
      const r = new Request(); r.open(method, at(query(to, path))); r.responseType = 'arraybuffer'; for (const [k, v] of Object.entries({ ...own(headers), ...pass() })) r.setRequestHeader(k, v);
      r.upload.onprogress = (e) => onSent?.(e.loaded, all.size); r.onerror = () => no(failure({ message: 'The file did not arrive. Your host cannot be reached right now.' })); r.onabort = () => no(signal?.reason ?? new Error('Stopped.'));
      r.onload = () => { const s = r.getResponseHeader('x-proxmox-status'), b = new Uint8Array(r.response ?? 0); if (!s) { let v; try { v = JSON.parse(new TextDecoder().decode(b)); } catch { v = null; } no(failure(v, r.status)); return; } ok({ status: Number(s), reason: reason(r.getResponseHeader('x-proxmox-reason')), headers: {}, body: b }); };
      if (signal?.aborted) { no(signal.reason); return; } signal?.addEventListener('abort', () => r.abort(), { once: true }); r.send(all);
    });
  }
  return {
    state: () => call('GET', ''), allow: ({ host, port }) => call('PUT', '/allowed', { host, port }), look: ({ host, port }) => call('POST', '/look', { host, port }),
    async ask(to, o) {
      if (o.body && typeof o.body !== 'string') return send(to, o);
      let r; try { r = await fetch(at(query(to, o.path)), { method: o.method ?? 'GET', headers: { ...own(o.headers), ...pass() }, signal: o.signal, ...(o.body === undefined ? {} : { body: o.body }) }); } catch (e) { if (e.name === 'AbortError') throw e; throw failure({ message: 'Your host cannot be reached right now.' }); }
      const s = r.headers.get('x-proxmox-status'); if (!s) throw failure(await r.json().catch(() => null), r.status);
      return { status: Number(s), reason: reason(r.headers.get('x-proxmox-reason')), headers: {}, body: new Uint8Array(await r.arrayBuffer()) };
    },
    /** A browser may not say who it is when it opens one of these, so it shows a ticket that works once. */
    async socket(to, { path, headers }, on) {
      const { ticket } = await call('POST', '/screen', { host: to.host, port: to.port, pin: to.pin, path }, own(headers)), s = new Socket(`${at('/screen').replace(/^http/, 'ws')}?ticket=${ticket}`, 'binary'); s.binaryType = 'arraybuffer';
      await new Promise((ok, no) => { s.onopen = ok; s.onerror = () => no(Object.assign(new Error('The server did not open the screen.'), { code: 'pve-socket' })); });
      s.onmessage = (e) => on.message(typeof e.data === 'string' ? new TextEncoder().encode(e.data) : new Uint8Array(e.data)); s.onerror = null; s.onclose = (e) => on.close(e.code, e.reason);
      return { send: (b) => s.send(b), close: () => s.close() };
    },
  };
}
/** Plain lines through the same host, only to what its owner allowed. What goes over them locks itself: the host sees no more of it than any other machine on the way. */
export function linesHost({ session, way = pinnedHost({ session }), Socket = globalThis.WebSocket, fetch = globalThis.fetch }) {
  const base = () => `${session().base.replace(/\/$/, '')}/api/v1/proxmox/line`, lost = (message, code = 'ssh-away') => Object.assign(new Error(message), { code }); let blocked;
  return {
    state: way.state, allow: way.allow, /** What was asked for last and is not allowed yet. */ get blocked() { return blocked; },
    async dial({ host, port }) {
      let r; try { r = await fetch(base(), { method: 'POST', headers: { authorization: `Bearer ${session().token}`, 'content-type': 'application/json' }, body: JSON.stringify({ host, port }) }); } catch { throw lost('Your host cannot be reached right now.'); }
      const v = await r.json().catch(() => null); if (!r.ok) { const e = failure(v, r.status), no = e.code === 'pve-blocked'; if (no) blocked = { host, port }; throw Object.assign(e, { code: no ? 'ssh-blocked' : 'ssh-away' }); }
      const s = new Socket(`${base().replace(/^http/, 'ws')}?ticket=${v.ticket}`, 'binary'), got = []; let over = false, closed = false, wake; s.binaryType = 'arraybuffer';
      await new Promise((ok, no) => { s.onopen = ok; s.onerror = () => no(lost('Your host did not open the line.')); }); s.onerror = null;
      s.onmessage = (e) => { if (typeof e.data === 'string') over = true; else got.push(new Uint8Array(e.data)); wake?.(); }; s.onclose = () => { over = closed = true; wake?.(); };
      return {
        async read() { while (!got.length && !over) await new Promise((k) => { wake = k; }); return got.shift() ?? null; },
        /** Waits while much is on its way, so a large file does not pile up in the page. */
        async write(b) { if (closed) throw lost('The connection is closed.'); s.send(b); while (!closed && s.bufferedAmount > 1 << 20) await new Promise((k) => setTimeout(k, 5)); },
        finish() { if (!closed) s.send('end'); }, close() { over = closed = true; wake?.(); s.close(); },
      };
    },
  };
}
