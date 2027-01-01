// An account at Firebase, over its plain web addresses, so the same code runs in every app. Firebase
// gets the proof as its password and one document: the locked record. firebase/firestore.rules says
// that nobody but its owner can read it.
import { ask, fault } from './errors.js';

const CODES = { EMAIL_EXISTS: 'taken', EMAIL_NOT_FOUND: 'wrong', INVALID_PASSWORD: 'wrong', INVALID_LOGIN_CREDENTIALS: 'wrong', USER_DISABLED: 'wrong', TOO_MANY_ATTEMPTS_TRY_LATER: 'wait', INVALID_EMAIL: 'email', TOKEN_EXPIRED: 'signed-out', USER_NOT_FOUND: 'signed-out', INVALID_ID_TOKEN: 'signed-out', INVALID_REFRESH_TOKEN: 'signed-out', CREDENTIAL_TOO_OLD_LOGIN_AGAIN: 'signed-out', FEDERATED_USER_ID_ALREADY_LINKED: 'google-used', INVALID_OOB_CODE: 'link', EXPIRED_OOB_CODE: 'link', OPERATION_NOT_ALLOWED: 'setup', CONFIGURATION_NOT_FOUND: 'setup', API_KEY_INVALID: 'setup' };

/** `emulator` is for tests: { auth: 'http://…', firestore: 'http://…' }. */
export function firebaseHost({ apiKey, projectId, emulator, fetch = (...a) => globalThis.fetch(...a), now = Date.now }) {
  if (!apiKey || !/^[a-z0-9-]{4,40}$/.test(projectId ?? '')) throw fault('setup');
  const id = emulator ? `${emulator.auth}/identitytoolkit.googleapis.com/v1` : 'https://identitytoolkit.googleapis.com/v1';
  const secure = emulator ? `${emulator.auth}/securetoken.googleapis.com/v1` : 'https://securetoken.googleapis.com/v1';
  const docs = `${emulator ? `${emulator.firestore}/v1` : 'https://firestore.googleapis.com/v1'}/projects/${projectId}/databases/(default)/documents`;
  const wrong = async (res) => { const m = (await res.json().catch(() => null))?.error, name = String(m?.message ?? '').split(/[\s:]/)[0]; return fault(CODES[name] ?? (m?.details?.some?.((d) => d.reason === 'API_KEY_INVALID') ? 'setup' : 'refused'), { status: res.status, reason: name }); };
  async function auth(path, body) { const res = await ask(fetch, `${id}/accounts:${path}?key=${encodeURIComponent(apiKey)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!res.ok) throw await wrong(res); return res.json(); }
  const session = (o, email) => ({ kind: 'firebase', projectId, email: o.email ?? email, user: o.localId ?? o.user_id, token: o.idToken ?? o.id_token, refresh: o.refreshToken ?? o.refresh_token, until: now() + (Number(o.expiresIn ?? o.expires_in ?? 3600) - 120) * 1000 });
  /** The pass lasts an hour and is made new by itself. The session object is changed in place. */
  async function fresh(s) {
    if (s.until > now()) return s.token;
    const res = await ask(fetch, `${secure}/token?key=${encodeURIComponent(apiKey)}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh }).toString() });
    if (!res.ok) throw res.status >= 500 ? fault('offline') : fault('signed-out');
    Object.assign(s, session(await res.json(), s.email)); return s.token;
  }
  const doc = async (s, method, query = '', body) => ask(fetch, `${docs}/accounts/${s.user}${query}`, { method, headers: { authorization: `Bearer ${await fresh(s)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const fields = (r) => ({ fields: { v: { integerValue: '1' }, rev: { integerValue: String(r.rev) }, record: { stringValue: JSON.stringify(r) } } });
  async function save(s, record) {
    const res = await doc(s, 'PATCH', record.rev === 1 ? '?currentDocument.exists=false' : '?currentDocument.exists=true', fields(record));
    if (res.ok) return { rev: record.rev };
    // The rules only take the number after the newest one, so a refusal of a good sign-in means: behind.
    if (res.status === 403 || res.status === 409 || res.status === 412 || res.status === 400) { const now2 = await load(s).catch(() => null); if (now2 && now2.rev >= record.rev) throw fault('behind'); }
    throw res.status === 401 ? fault('signed-out') : res.status === 429 ? fault('wait') : fault('refused', { status: res.status });
  }
  async function load(s) {
    const res = await doc(s, 'GET');
    if (res.status === 404) return null;
    if (!res.ok) throw res.status === 401 ? fault('signed-out') : res.status === 429 ? fault('wait') : fault('refused', { status: res.status });
    return JSON.parse((await res.json()).fields.record.stringValue);
  }
  return {
    kind: 'firebase', projectId,
    about: async () => ({ name: 'Material Storage', accounts: 'open' }),
    /** Two steps: the sign-in, then the record. When the second one never came, such as without internet, the email is taken by an account
     *  with nothing in it. The same email and password finish that one. `begun` is an account that is there, for who has the same password. */
    async create({ email, proof, record }) {
      let s; try { s = session(await auth('signUp', { email, password: proof, returnSecureToken: true }), email); } catch (e) {
        if (e.code !== 'taken') throw e; const mine = await this.signIn({ email, proof }).catch((x) => { throw x.code === 'wrong' ? e : x; }), there = await load(mine);
        if (there) throw fault('taken', { begun: { session: mine, record: there } }); s = mine;
      }
      await save(s, record); return s;
    },
    signIn: async ({ email, proof }) => session(await auth('signInWithPassword', { email, password: proof, returnSecureToken: true }), email),
    /** Google's own proof of who somebody is. With `s` it is joined to that account. */
    async google(token, s) { const o = await auth('signInWithIdp', { postBody: new URLSearchParams({ id_token: token, providerId: 'google.com' }).toString(), requestUri: 'http://localhost', returnSecureToken: true, ...(s ? { idToken: await fresh(s) } : {}) }); if (!o.idToken || o.needConfirmation) throw fault('taken'); return { session: session(o, s?.email), isNew: !!o.isNewUser }; },
    setProof: async (s, proof) => session(await auth('update', { idToken: await fresh(s), password: proof, returnSecureToken: true }), s.email),
    dropGoogle: async (s) => { const o = await auth('update', { idToken: await fresh(s), deleteProvider: ['google.com'], returnSecureToken: true }); return o.idToken ? session(o, s.email) : s; },
    dropEmpty: async (s) => { await auth('delete', { idToken: await fresh(s) }); },
    signOut: async () => {},
    load, save,
    /** Two places have to change here. `both` opens with the old and the new password, so stopping half way locks nobody out. */
    async changePassword(s, { both, proof, finished }) { await save(s, both); const n = session(await auth('update', { idToken: await fresh(s), password: proof, returnSecureToken: true }), s.email); await save(n, finished); return n; },
    needsMail: true,
    /** Forgotten password: Firebase sends a mail. The link in it is pasted into the app. */
    askMail: async (email) => { await auth('sendOobCode', { requestType: 'PASSWORD_RESET', email }).catch((e) => { if (e.code !== 'wrong') throw e; }); },
    async withMail({ email, link, proof }) { const code = /[?&]oobCode=([\w-]+)/.exec(String(link).replace(/&amp;/g, '&'))?.[1]; if (!code) throw fault('link'); await auth('resetPassword', { oobCode: code, newPassword: proof }); return this.signIn({ email, proof }); },
    async remove(s, { proof }) { const n = await this.signIn({ email: s.email, proof }), res = await doc(n, 'DELETE'); if (!res.ok && res.status !== 404) throw fault('refused', { status: res.status }); await auth('delete', { idToken: n.token }); },
  };
}
