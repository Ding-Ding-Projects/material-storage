// An account that lives on this device only: for people who want to begin before they choose a host.
// It can be moved to a host later with the same files and the same keys.
import { fault } from './errors.js';

export function deviceHost({ kv }) {
  const at = (e) => `account ${e}`, session = (email) => ({ kind: 'device', email, user: 'device' });
  return {
    kind: 'device', needsMail: false,
    about: async () => ({ name: 'This device', accounts: 'open' }),
    async create({ email, record }) { if (await kv.get(at(email))) throw fault('taken'); await kv.set(at(email), { record }); return session(email); },
    async signIn({ email }) { if (!(await kv.get(at(email)))) throw fault('wrong', { message: 'There is no account with that email on this device.' }); return session(email); },
    signOut: async () => {},
    load: async (s) => (await kv.get(at(s.email)))?.record ?? null,
    async save(s, record) { const o = await kv.get(at(s.email)); if (o && record.rev !== o.record.rev + 1) throw fault('behind'); await kv.set(at(s.email), { record }); return { rev: record.rev }; },
    async changePassword(s, { finished }) { await kv.set(at(s.email), { record: finished }); return s; },
    async recoverRecord({ email }) { const o = await kv.get(at(email)); if (!o) throw fault('wrong', { message: 'There is no account with that email on this device.' }); return o.record; },
    async recover({ email, record }) { await kv.set(at(email), { record }); return session(email); },
    async remove(s) { await kv.delete(at(s.email)); },
  };
}
