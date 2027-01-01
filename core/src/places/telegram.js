// An extra copy at Telegram, in a private group of the person's own that nobody else is in. They sign in with their own
// account, on each device anew, because two devices must not use one sign-in at once. What goes there is locked: each part is
// a file with a random name. The app opens no other chat, and never asks for the list of them.
import { utf8 } from '../bytes.js';
import { isName } from '../object.js';
import { PlaceError } from './memory.js';

const WHO = 'Telegram', MB = 1 << 20;
export const TITLE = 'Locked files (Material Storage)', ABOUT = 'Locked files of mine, put here by the app Material Storage. Only my key opens them. Please leave this group as it is.';
/** Refusals of Telegram in words. */
export function told(e) {
  const m = String(e?.text ?? e?.errorMessage ?? e?.message ?? e), s = Number(e?.seconds ?? /(?:FLOOD|SLOWMODE|PREMIUM)_WAIT_(\d+)/.exec(m)?.[1] ?? 0); if (e instanceof PlaceError || e?.name === 'AbortError') return e;
  if (s) return new PlaceError(`${WHO} asked for a pause.`, { again: true, until: Date.now() + s * 1000 });
  if (/AUTH_KEY|SESSION_(REVOKED|EXPIRED)|USER_DEACTIVATED/.test(m)) return new PlaceError(`${WHO} does not accept this sign-in any more. Connect it again.`, { signIn: true });
  if (/CHANNEL_(PRIVATE|INVALID)|CHAT_(FORBIDDEN|WRITE_FORBIDDEN)|INVITE_HASH/.test(m)) return new PlaceError('The group for the locked files is gone from Telegram. Connect it again to make a new one.', { signIn: true, code: 'group' });
  return new PlaceError(`${WHO} could not be reached. Check the connection.`, { again: true, cause: e });
}
/** `door` opens the way to Telegram with this device's own sign-in: { files, send, read, remove }, or null without one. */
export function telegramPlace({ group, door, name = '', now = Date.now }) {
  const at = new Map(); let record = null, last = 0, pausedUntil = 0;
  const go = async (f) => { if (pausedUntil > now()) throw new PlaceError(`${WHO} asked for a pause.`, { again: true, until: pausedUntil }); let d; try { d = await door(); if (!d) throw new PlaceError('Sign in at Telegram on this device too. Each device has a sign-in of its own.', { signIn: true }); return await f(d); } catch (e) { const t = told(e); if (t.until) pausedUntil = t.until; throw t; } };
  const learn = (l) => { for (const f of l) { last = Math.max(last, f.id); const r = /^record-(\d+)\.json$/.exec(f.name); if (isName(f.name)) at.set(f.name, f); else if (r && (!record || Number(r[1]) >= record.rev)) record = { rev: Number(r[1]), ...f }; } };
  const load = (signal) => go(async (d) => learn(await d.files({ after: last, signal })));
  return {
    id: `telegram ${group}`, kind: 'telegram', name, pausedUntil: () => pausedUntil, extra: true, last: true, takes: (_n, size) => size < 1900 * MB,
    async list({ signal } = {}) { await load(signal); return new Map([...at].map(([n, f]) => [n, f.size])); },
    async put(n, bytes, { signal } = {}) { if (!isName(n)) throw new PlaceError('That is not a name of ours.'); const f = await go((d) => d.send(n, bytes, { signal })); at.set(n, f); },
    async get(n, from = 0, to = Infinity, { signal } = {}) {
      if (!at.has(n)) await load(signal); const f = at.get(n); if (!f) throw new PlaceError('This part is not there.', { missing: true });
      const end = Math.min(to, f.size), b = await go((d) => d.read(f.id, from, end, { signal })); if (!b) { at.delete(n); throw new PlaceError('This part is not there.', { missing: true }); } return b;
    },
    async remove(n, { signal } = {}) { const f = at.get(n); if (!f) return true; await go((d) => d.remove([f.id], { signal })); at.delete(n); return true; },
    async readRecord({ signal } = {}) { await load(signal); return record ? JSON.parse(new TextDecoder().decode(await go((d) => d.read(record.id, 0, record.size, { signal })))) : null; },
    async writeRecord(r, { signal } = {}) { const old = record, b = utf8(JSON.stringify(r)); record = { rev: r.rev, ...(await go((d) => d.send(`record-${r.rev}.json`, b, { signal }))) }; if (old) await go((d) => d.remove([old.id], { signal })).catch(() => {}); },
  };
}
