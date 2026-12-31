// An account at a host people run themselves (host/ in this repository).
import { ask, fault } from './errors.js';

export function hostAddress(text) {
  let u; try { u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
  return u.origin + u.pathname.replace(/\/+$/, '');
}
export function ownHost({ base, fetch = (...a) => globalThis.fetch(...a) }) {
  const root = hostAddress(base); if (!root) throw fault('email', { message: 'That is not the address of a host.' });
  async function call(method, path, { session, body } = {}) {
    const res = await ask(fetch, `${root}/api/v1/${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(session ? { authorization: `Bearer ${session.token}` } : {}) }, body: body && JSON.stringify(body) });
    const out = await res.json().catch(() => null);
    if (!res.ok) throw fault(out?.code ?? (res.status === 401 ? 'signed-out' : 'refused'), { status: res.status, wait: Number(res.headers.get('retry-after')) || undefined });
    if (!out) throw fault('refused', { message: 'There is no Material Storage host at that address.' });
    return out;
  }
  const session = (o) => ({ kind: 'own', base: root, token: o.token, email: o.email, user: o.user });
  return {
    kind: 'own', base: root,
    about: () => call('GET', 'about'),
    async create({ email, proof, recoveryProof, record, invite }) { return session(await call('POST', 'accounts', { body: { email, proof, recoveryProof, record, invite } })); },
    async signIn({ email, proof }) { return session(await call('POST', 'sessions', { body: { email, proof } })); },
    signOut: (s) => call('DELETE', 'sessions', { session: s }),
    load: async (s) => (await call('GET', 'account', { session: s })).record,
    save: (s, record) => call('PUT', 'account', { session: s, body: { record } }),
    /** The new record and the new proof go in together. Every other device has to sign in again. */
    async changePassword(s, { oldProof, proof, finished }) { return session(await call('PUT', 'account/password', { session: s, body: { oldProof, proof, record: finished } })); },
    /** With the recovery key: gives the record first, and later takes the new proof. */
    recoverRecord: async ({ email, recoveryProof }) => (await call('POST', 'recover', { body: { email, recoveryProof } })).record,
    async recover({ email, recoveryProof, proof, record }) { return session(await call('POST', 'recover', { body: { email, recoveryProof, proof, record } })); },
    remove: (s, { proof }) => call('DELETE', 'account', { session: s, body: { proof } }),
    needsMail: false,
    /** For the person who owns the host. */
    look: (s) => call('GET', 'host', { session: s }), set: (s, o) => call('PUT', 'host', { session: s, body: o }), invite: (s) => call('POST', 'host/invite', { session: s, body: {} }), limit: (s, id, limit) => call('PUT', `host/accounts/${encodeURIComponent(id)}`, { session: s, body: { limit } }),
  };
}
