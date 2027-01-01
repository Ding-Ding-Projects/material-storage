// A new account at Firebase takes two steps. Whatever stops between them, the same email and password finish it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAccount, firebaseHost, moveAccount, signIn } from '../src/accounts/index.js';
import { newId, newVaultKey } from '../src/keys.js';
import { openWithRecovery } from '../src/record.js';

const PW = 'a long enough one 42', OTHER = 'another long one 43', cost = { ops: 2, mem: 64 << 20 };
/** Firebase as far as this needs it. `lose` is called before ('in') and after ('out') each saving, and may throw. */
function stand(lose = () => {}) {
  const people = new Map(), docs = new Map(), json = (status, o) => new Response(JSON.stringify(o), { status }), no = (m) => json(400, { error: { message: m } });
  const pass = (email) => json(200, { email, localId: `u-${email}`, idToken: `t-${email}`, refreshToken: 'r', expiresIn: '3600' });
  const fetch = async (url, { method, body }) => {
    const o = body && JSON.parse(body);
    if (url.includes(':signUp')) { if (people.has(o.email)) return no('EMAIL_EXISTS'); people.set(o.email, o.password); return pass(o.email); }
    if (url.includes(':signInWithPassword')) return people.get(o.email) === o.password ? pass(o.email) : no('INVALID_LOGIN_CREDENTIALS');
    const at = new URL(url).pathname; if (method === 'GET') return docs.has(at) ? json(200, docs.get(at)) : json(404, {});
    lose('in'); if (docs.has(at) === url.includes('exists=false')) return json(409, {});
    if (docs.has(at) && Number(o.fields.rev.integerValue) !== Number(docs.get(at).fields.rev.integerValue) + 1) return json(403, {});
    docs.set(at, o); lose('out'); return json(200, o);
  };
  return { host: firebaseHost({ apiKey: 'k', projectId: 'made-up-one', fetch }), people, docs };
}
const once = (when) => { let n = 0; return (w) => { if (w === when && !n++) throw new TypeError('the line is cut'); }; };
const mine = () => ({ email: 'a@b.co', password: PW, vk: newVaultKey(), vault: newId(), data: { places: ['one'] }, cost });

test('a move that was cut before the record arrived is finished by trying again', async () => {
  const f = stand(once('in')), m = mine(); await assert.rejects(moveAccount(f.host, m), { code: 'offline' }); assert.equal(f.people.size, 1); assert.equal(f.docs.size, 0);
  const r = await moveAccount(f.host, m), s = await signIn(f.host, { email: m.email, password: PW, cost }); assert.equal(s.vault, m.vault); assert.deepEqual(s.data, m.data); assert.ok(r.sheet);
});
test('a move that arrived but whose answer was lost is finished too, and the recovery key that is shown works', async () => {
  const f = stand(once('out')), m = mine(); await assert.rejects(moveAccount(f.host, m), { code: 'offline' }); assert.equal(f.docs.size, 1);
  const r = await moveAccount(f.host, m), s = await signIn(f.host, { email: m.email, password: PW, cost }); assert.equal(s.vault, m.vault); assert.equal(s.record.rev, 2);
  assert.ok(openWithRecovery(s.record, r.sheet));
});
test('a new account that was cut short is finished too', async () => {
  const f = stand(once('in')), a = { email: 'a@b.co', password: PW, cost }; await assert.rejects(createAccount(f.host, a), { code: 'offline' }); await createAccount(f.host, a); assert.ok((await signIn(f.host, a)).vault);
});
test('an account of somebody, or another storage of the same person, is never written over', async () => {
  const f = stand(); await createAccount(f.host, { email: 'a@b.co', password: PW, cost }); const was = JSON.stringify([...f.docs]);
  await assert.rejects(moveAccount(f.host, mine()), { code: 'taken' }); await assert.rejects(moveAccount(f.host, { ...mine(), password: OTHER }), { code: 'taken' }); await assert.rejects(createAccount(f.host, { email: 'a@b.co', password: PW, cost }), { code: 'taken' });
  assert.equal(JSON.stringify([...f.docs]), was);
  const g = stand(once('in')); await assert.rejects(createAccount(g.host, { email: 'a@b.co', password: PW, cost })); await assert.rejects(createAccount(g.host, { email: 'a@b.co', password: OTHER, cost }), { code: 'taken' }); assert.equal(g.docs.size, 0);
});
