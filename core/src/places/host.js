// Storage at a host people run themselves. The same sign-in as the account there.
import { isName } from '../object.js';
import { PlaceError } from './memory.js';

export function hostPlace({ base, token, id = `host ${base}`, fetch = (...a) => globalThis.fetch(...a) }) {
  async function call(method, path, o = {}) {
    let res; try { res = await fetch(`${base}/api/v1/${path}`, { method, ...o, headers: { authorization: `Bearer ${typeof token === 'function' ? token() : token}`, ...(o.headers ?? {}) } }); } catch (e) { if (o.signal?.aborted) throw e; if (e.code === 'open') throw new PlaceError(e.message, { code: 'open', cause: e }); throw new PlaceError('Your own host does not answer.', { again: true, code: 'reach', cause: e }); }
    if (res.ok) return res;
    if (res.status === 404) throw new PlaceError('This part is not there.', { missing: true, status: 404 });
    if (res.status === 401) throw new PlaceError('Sign in at your own host again.', { signIn: true });
    if (res.status === 507) throw new PlaceError('Your own host is full.', { full: true });
    throw new PlaceError('Your own host did not accept that.', { status: res.status, again: res.status >= 500 });
  }
  return {
    id, kind: 'host', base,
    async list(o) { return new Map(Object.entries((await (await call('GET', 'parts', o)).json()).parts).filter(([n]) => isName(n))); },
    async put(name, bytes, o) { await call('PUT', `parts/${name}`, { ...o, body: bytes, headers: { 'content-type': 'application/octet-stream' } }); },
    async get(name, from = 0, to = Infinity, o) { return new Uint8Array(await (await call('GET', `parts/${name}`, { ...o, headers: from || to !== Infinity ? { range: `bytes=${from}-${to === Infinity ? '' : to - 1}` } : {} })).arrayBuffer()); },
    async remove(name, o) { await call('DELETE', `parts/${name}`, o); return true; },
    mostShared: 2 ** 40,
    async putShared(name, bytes) { await this.put(name, bytes); return { where: { h: base }, page: `${base}/open` }; },
    async readRecord() { return null; }, async writeRecord() {}, // the whole record is there already
  };
}
