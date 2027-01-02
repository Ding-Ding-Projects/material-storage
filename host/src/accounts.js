// The accounts of a host: one small file for each. A file holds hashes of the proofs and the locked
// record. Nothing in it opens a file of anyone.
import { createHash, randomBytes, scrypt as slow, timingSafeEqual } from 'node:crypto';
import { readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { saveFile } from '@material-storage/core/places/folder';

const scrypt = promisify(slow), DAY = 86_400_000, STAY = 90 * DAY;
export class No extends Error { constructor(status, code, more = {}) { super(code); Object.assign(this, { status, code }, more); } }
const sha = (s) => createHash('sha256').update(s).digest('hex');
const keep = async (proof) => { const salt = randomBytes(16); return `${salt.toString('hex')}.${(await scrypt(proof, salt, 32)).toString('hex')}`; };
const right = async (proof, kept) => { const [salt, h] = (kept ?? `${'0'.repeat(32)}.${'0'.repeat(64)}`).split('.'), got = await scrypt(proof, Buffer.from(salt, 'hex'), 32); return !!kept && timingSafeEqual(got, Buffer.from(h, 'hex')); };
const PROOF = /^[A-Za-z0-9_-]{43}$/, EMAIL = /^[^\s@]{1,64}@[^\s@]{1,185}\.[^\s@]{2,63}$/;
const text = (x, re) => { if (typeof x !== 'string' || !re.test(x)) throw new No(400, 'refused'); return x; };
const good = (r) => { if (!r || typeof r !== 'object' || r.v !== 1 || !/^[a-z2-7]{26}$/.test(r.vault) || !Number.isInteger(r.rev) || r.rev < 1 || typeof r.data !== 'string' || typeof r.slots?.password !== 'string' || JSON.stringify(r).length > 200_000) throw new No(400, 'refused'); return r; };

export async function createAccounts({ dir, now = Date.now, open = false, firstCodeHash = '', title = '' }) {
  if (firstCodeHash && !/^[a-f0-9]{64}$/i.test(firstCodeHash)) throw new Error('Invalid first code configuration.');
  const firstHash = firstCodeHash.toLowerCase();
  const all = new Map(), byToken = new Map(), tries = new Map(), lines = new Map();
  const file = (id) => join(dir, 'accounts', `${id}.json`), hostFile = join(dir, 'host.json');
  const read = async (p) => JSON.parse(await readFile(p, 'utf8'));
  const host = { invites: [], open, title: [...title.trim()].slice(0, 40).join(''), usedFirstCodes: [], ...(await read(hostFile).catch((e) => { if (e.code === 'ENOENT') return {}; throw e; })) };
  for (const n of await readdir(join(dir, 'accounts')).catch(e => { if (e.code === 'ENOENT') return []; throw e; })) if (/^[0-9a-f]{32}\.json$/.test(n)) { const a = await read(join(dir, 'accounts', n)); all.set(a.email, a); for (const s of a.sessions) byToken.set(s.h, a); }
  const save = (a) => saveFile(file(a.id), JSON.stringify(a)), saveHost = () => saveFile(hostFile, JSON.stringify(host));
  // One host can have several addresses. This tells an app that they are the same one.
  // Once protected, removing the configuration must not silently reopen registration.
  const protectedHost = host.firstProtected || !!firstHash;
  if (!host.id || (protectedHost && !host.firstProtected)) {
    host.id ||= randomBytes(12).toString('hex');
    host.firstProtected = protectedHost;
    await saveHost();
  }
  /** One change at a time for each name, so two devices cannot both be "the next one". */
  const inLine = (k, work) => { const r = (lines.get(k) ?? Promise.resolve()).then(work), end = r.catch(() => {}); lines.set(k, end); void end.then(() => { if (lines.get(k) === end) lines.delete(k); }); return r; };
  /** Slower with every wrong try, for each email and for each address it comes from. */
  function mayTry(...keys) { for (const k of keys) { const t = tries.get(k); if (t && t.until > now()) throw new No(429, 'wait', { wait: Math.ceil((t.until - now()) / 1000) }); } }
  function missed(...keys) { for (const [i, k] of keys.entries()) { const t = tries.get(k) ?? { n: 0 }; t.n++; const free = i ? 30 : 5; t.until = t.n < free ? 0 : now() + Math.min(900_000, 1000 * 2 ** (t.n - free)); t.at = now(); tries.set(k, t); } if (tries.size > 5000) for (const [k, t] of tries) if (now() - t.at > DAY / 24) tries.delete(k); }
  const newSession = async (a, name = '') => { const token = randomBytes(32).toString('base64url'); a.sessions = a.sessions.filter((s) => s.until > now()).slice(-49); a.sessions.push({ h: sha(token), at: now(), until: now() + STAY, name }); byToken.set(sha(token), a); await save(a); return { token, email: a.email, user: a.id }; };
  const endAll = (a) => { for (const s of a.sessions) byToken.delete(s.h); a.sessions = []; };
  const mail = (e) => text(typeof e === 'string' ? e.normalize('NFKC').trim().toLowerCase() : e, EMAIL);

  return {
    host,
    count: () => all.size,
    who(token) { const h = sha(String(token ?? '')), a = byToken.get(h), s = a?.sessions.find((x) => x.h === h); if (!s || s.until < now()) throw new No(401, 'signed-out'); if (s.until - now() < STAY - DAY) { s.until = now() + STAY; void save(a).catch(() => {}); } return a; },
    create: ({ email, proof, recoveryProof, record, invite }, from) => inLine('new', async () => {
      const e = mail(email); text(proof, PROOF); text(recoveryProof, PROOF); if (good(record).rev !== 1) throw new No(400, 'refused');
      const first = all.size === 0;
      if (first && protectedHost) {
        const attempt = 'first ' + from;
        mayTry(attempt);
        if (!firstHash || host.usedFirstCodes.includes(firstHash)) throw new No(403, 'closed');
        if (typeof invite !== 'string' || !timingSafeEqual(Buffer.from(sha(invite), 'hex'), Buffer.from(firstHash, 'hex'))) {
          missed(attempt);
          throw new No(403, invite ? 'invite' : 'closed');
        }
        // Consume before issuing a session. A storage failure cannot allow replay.
        host.usedFirstCodes.push(firstHash);
        await saveHost();
      }
      if (!first && !host.open) { mayTry(`invite ${from}`); const i = host.invites.findIndex((x) => x.h === sha(String(invite ?? '')) && x.until > now()); if (i < 0) { if (invite) missed(`invite ${from}`); throw new No(403, invite ? 'invite' : 'closed'); } if (all.has(e)) throw new No(409, 'taken'); host.invites.splice(i, 1); await saveHost(); }
      if (all.has(e)) throw new No(409, 'taken');
      const a = { id: randomBytes(16).toString('hex'), email: e, owner: first, made: now(), proof: await keep(proof), recovery: await keep(recoveryProof), record, sessions: [], limit: 0 };
      all.set(e, a);
      try { return await newSession(a); } catch (x) { all.delete(e); throw x; }
    }),
    async signIn({ email, proof }, from) { const e = mail(email); text(proof, PROOF); mayTry(`in ${e}`, `from ${from}`); const a = all.get(e); if (!(await right(proof, a?.proof))) { missed(`in ${e}`, `from ${from}`); throw new No(401, 'wrong'); } tries.delete(`in ${e}`); return inLine(a.id, () => newSession(a)); },
    async signOut(token) { const h = sha(token), a = byToken.get(h); if (!a) return; byToken.delete(h); a.sessions = a.sessions.filter((s) => s.h !== h); await save(a); },
    put: (a, { record }) => inLine(a.id, async () => { if (good(record).vault !== a.record.vault) throw new No(400, 'refused'); if (record.rev !== a.record.rev + 1) throw new No(409, 'behind'); a.record = record; await save(a); return { rev: record.rev }; }),
    password: (a, { oldProof, proof, record }) => inLine(a.id, async () => { mayTry(`in ${a.email}`); if (!(await right(text(oldProof, PROOF), a.proof))) { missed(`in ${a.email}`); throw new No(401, 'wrong'); } text(proof, PROOF); if (good(record).vault !== a.record.vault) throw new No(400, 'refused'); if (record.rev !== a.record.rev + 1) throw new No(409, 'behind'); a.proof = await keep(proof); a.record = record; endAll(a); return newSession(a); }),
    async recover({ email, recoveryProof, proof, record }, from) {
      const e = mail(email); text(recoveryProof, PROOF); mayTry(`back ${e}`, `from ${from}`); const a = all.get(e);
      if (!(await right(recoveryProof, a?.recovery))) { missed(`back ${e}`, `from ${from}`); throw new No(401, 'wrong'); }
      if (!proof) return { record: a.record };
      return inLine(a.id, async () => { text(proof, PROOF); if (good(record).vault !== a.record.vault) throw new No(400, 'refused'); if (record.rev !== a.record.rev + 1) throw new No(409, 'behind'); a.proof = await keep(proof); a.record = record; endAll(a); return newSession(a); });
    },
    remove: (a, { proof }) => inLine(a.id, async () => { if (!(await right(text(proof, PROOF), a.proof))) throw new No(401, 'wrong'); if (a.owner && all.size > 1) throw new No(409, 'owner'); endAll(a); all.delete(a.email); await rm(file(a.id), { force: true }); }),
    keepShares: (a) => inLine(a.id, () => save(a)),
    // ---- For the owner ----
    list: () => [...all.values()].map((a) => ({ id: a.id, email: a.email, owner: a.owner, made: a.made, limit: a.limit, devices: a.sessions.filter((s) => s.until > now()).length })),
    async invite() { const code = randomBytes(12).toString('base64url'); host.invites = host.invites.filter((x) => x.until > now()).slice(-49); host.invites.push({ h: sha(code), until: now() + 7 * DAY }); await saveHost(); return { code, until: now() + 7 * DAY }; },
    async settings(o) { if (typeof o.title === 'string') host.title = [...o.title.trim()].slice(0, 40).join(''); if (typeof o.open === 'boolean') host.open = o.open; await saveHost(); return { open: host.open }; },
    async setLimit(id, limit) { const a = [...all.values()].find((x) => x.id === id); if (!a || !Number.isFinite(limit) || limit < 0) throw new No(404, 'refused'); a.limit = limit; await save(a); },
  };
}
