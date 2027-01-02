// Accounts that were signed out on a phone that opens with a face, a finger or its code. Nothing of them lies open:
// their files and what was not sent yet stay locked where they are, and the key stays behind the question of the phone. Where
// a phone cannot tie a key to its owner, the key stays in the phone's own box for this app and the phone is asked first.
import { b64, concat, unb64, utf8 } from './bytes.js';
import { cleanEmail, WrongPassword } from './keys.js';
import { openWithPassword, openWithRecovery, readData } from './record.js';
import { hash, lock, random, unlock } from './sodium.js';
import { AccountError, moveAccount, signIn } from './accounts/index.js';

// ---- Sign-ins, locked with a key made from the vault key ----
const SIGNINS = utf8('ms1 drive sign-in'), keyFor = (vk) => hash(32, vk, utf8('ms1 drive sign-ins'));
export const sealFor = (vk, x) => { const nonce = random(24); return b64(concat(nonce, lock(keyFor(vk), nonce, SIGNINS, utf8(JSON.stringify(x))))); };
export const openFor = (vk, t) => { const b = unb64(t), v = unlock(keyFor(vk), b.subarray(0, 24), SIGNINS, b.subarray(24)); return v ? JSON.parse(new TextDecoder().decode(v)) : undefined; };

const WAIT = 6_000;
/** Is the account still the one that this device knows? Without an answer of its host nothing speaks against it.
 *  `changed`: the host showed another password than the one known here. `signin`: it does not accept this device any more, and nobody
 *  knows why. Either way the face opens nothing until the password was typed. */
export async function atHost(host, session, record) {
  let t, r; const late = new Promise((ok) => { t = setTimeout(() => ok(undefined), WAIT); });
  try { r = await Promise.race([host.load(session ?? {}), late]); } catch (e) { return e.code === 'signed-out' ? { why: 'signin' } : {}; } finally { clearTimeout(t); }
  if (r === undefined) return {}; if (!r || r.vault !== record.vault) return { why: 'removed' };
  const ways = ({ slots: { password, next } }) => JSON.stringify([password, next]);
  return ways(r) !== ways(record) ? { why: 'changed' } : { record: r.rev > record.rev ? r : undefined };
}

const wrong = () => new AccountError('wrong', 'That is not the password.');
/** `app`: { platform, kv, cost, hostOf, begin, me, tell, now }. `why` at an account says for what reason only the password opens it. */
export function keptAccounts({ platform, kv, cost, hostOf, begin, me, tell, clear }) {
  let list = [];
  const save = async (next) => { if (next.length) await kv.set('kept', next); else await kv.delete('kept'); list = next; };
  const of = (vault) => list.find((e) => e.vault === vault), need = (vault) => { const e = vault ? of(vault) : list[0]; if (!e || me()) throw new AccountError('signed-out', 'That account is not on this device any more.'); return e; };
  const mark = async (e, why) => { await save(list.map((x) => (x === e ? { ...e, why } : x))).catch(() => { e.why = why; }); tell(); return { yes: false, why }; };
  const box = async (e) => Promise.resolve(e.secret ? platform.secret.get(e.secret) : null).then(JSON.parse).catch(() => null);
  /** The sign-ins that were put away with it. */
  const inside = async (e, vk) => { const open = await box(e), x = e.seat ? openFor(vk, e.seat) : open; return { session: x?.session ?? null, google: x?.google ?? (e.drive ? openFor(vk, e.drive) : undefined) }; };
  const into = async (e, vk, record, session) => { const x = await inside(e, vk); await begin({ session: session ?? x.session ?? {}, email: e.email, vk, vault: e.vault, record, data: readData(record, vk), google: x.google, hostId: e.hostId }, hostOf(e.host)); return {}; };

  return {
    of, inside,
    load: async () => { list = (await kv.get('kept')) ?? []; },
    facts: () => list.map(({ vault, email, host, face, why }) => ({ vault, email, host, face, why })),
    /** One key of the phone serves all of them, so it goes only with the last. */
    bound: () => list.some((e) => e.face === 'bound'),
    put: (e) => save([e, ...list.filter((x) => x.vault !== e.vault)]),
    drop: (vault) => (of(vault) ? save(list.filter((x) => x.vault !== vault)) : undefined),
    /** The account is gone at its host, and the recovery key still fits what lies here: from now on it lives on this device. */
    async rescue({ email, sheet, password }, kind, why) {
      const e = list.find((x) => x.host.kind === kind && cleanEmail(x.email) === cleanEmail(email)); if (!e || (why && e.why !== why)) return false;
      const { vk, data: was } = openWithRecovery(e.record, sheet), off = (was.places ?? []).filter((p) => p.kind === 'host').map((p) => p.id), data = { ...was, past: (was.past ?? 0) + e.record.rev, off: [...new Set([...(was.off ?? []), ...off])] }, h = hostOf({ kind: 'device' });
      await begin({ ...(await moveAccount(h, { email, password, vk, vault: e.vault, data, cost, sheet })), vk, vault: e.vault, data, email }, h); return true;
    },
    ops: {
      /** Asks the owner of the phone. A yes opens the files only when the account is still what it was. */
      'kept.open': async ({ vault, why } = {}) => {
        const e = need(vault), { guard } = platform; if (!guard) return { yes: false, why: 'none' }; if (e.why) return { yes: false, why: e.why }; let vk, session, record = e.record;
        if (e.face === 'bound') { const r = await guard.open({ box: e.guard, why }); if (!r.yes) return ['gone', 'new'].includes(r.why) ? mark(e, r.why) : { yes: false, why: r.why }; vk = r.text; }
        else { const r = await guard.ask({ why }); if (!r.yes) return { yes: false, why: r.why }; vk = (await box(e))?.vk; }
        try { vk = unb64(vk); readData(record, vk); session = (await inside(e, vk)).session; } catch { return mark(e, 'gone'); }
        const now = await atHost(hostOf(e.host), session, record); if (now.why) return mark(e, now.why);
        need(e.vault); await into(e, vk, now.record ?? record, session); return { yes: true };
      },
      /** The password works at the host, and here while the host is away or no longer has the account. Only when the host showed that the
       *  password is another one now, the old one opens nothing here either, and the new one needs the host. */
      'kept.password': async ({ vault, password } = {}) => {
        const e = need(vault), h = hostOf(e.host);
        if (e.why !== 'removed') try { const o = await signIn(h, { email: e.email, password, cost }); await begin({ ...o, email: e.email }, h); return {}; } catch (x) { if (x instanceof WrongPassword || x.code === 'wrong') throw wrong(); if (x.code !== 'offline' || e.why === 'changed') throw x; }
        need(e.vault); let o; try { o = openWithPassword(e.record, password); } catch (x) { throw x instanceof WrongPassword ? wrong() : x; } return into(e, o.vk, e.record);
      },
      /** Takes it off this device, with everything of it that was not sent. */
      'kept.forget': async ({ vault } = {}) => {
        const e = need(vault); await save(list.filter((x) => x !== e)); if (!list.some((x) => x.face === 'bound')) await Promise.resolve(platform.guard?.drop()).catch(() => {});
        // An account that lives on this device keeps its files, so what is known about their copies stays as well.
        const gone = e.host.kind !== 'device' && !!platform.wipe; if (gone) await platform.wipe(e.vault); await clear?.(e.vault, gone); tell(); return {};
      },
    },
  };
}
