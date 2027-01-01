// "Can I delete the app from this device?" One answer, and only from what was seen: every file, the lists that name them and
// a way back in have to be somewhere else. Everything that is missing is named, so the screen can offer what helps.
import { b64, utf8 } from './bytes.js';
import { hash } from './sodium.js';

// ---- The recovery key: whether the person still has it ----
/** Belongs to one recovery key. When another one is made, what was said about the old one no longer counts. */
const slotOf = (me) => b64(hash(16, me.vk, utf8(`ms1 recovery slot ${JSON.stringify(me.record.slots.recovery)}`)));
/** What is written down: the day, and whether the key was typed or only said to be there. Never the key. */
export const newKeyNote = (me, how, at) => ({ how, at, slot: slotOf(me) });
export const keyNote = (me) => (me.data.key?.slot === slotOf(me) ? { how: me.data.key.how, at: me.data.key.at } : null);

/** The recovery key alone opens what lies at these. The other places first need an account that knows their sign-in. */
const OPENS = ['github', 'dockerhub', 'quay'];
const HERE = /^(localhost|127(\.\d+){3}|\[::1\])$/;
const elsewhere = (base) => { try { return !HERE.test(new URL(base).hostname); } catch { return false; } };
/** A folder, and a host that runs on this very device, go when the device goes. */
const outside = (p) => p.kind !== 'folder' && !(p.kind === 'host' && !elsewhere(p.info?.base));
const within = (work, ms) => new Promise((ok) => { const t = setTimeout(ok, ms); t.unref?.(); work.then(ok, ok).finally(() => clearTimeout(t)); });

/** `why` holds what is missing, the most urgent first, and is empty when the answer is yes. */
export async function canLeave(o, fresh) {
  const who = o.me(); let v = o.look(true);
  // When nothing is known to wait, the places are asked once more, so the answer is from now. A place that says nothing is not waited for forever.
  if (fresh && !v.undone.length) { await within(o.sync(), 20_000); o.need(); v = o.look(true); }
  const why = [], vault = o.vault(), firm = vault.places.filter((p) => !p.extra), out = firm.filter(outside), good = out.filter((p) => !o.trouble.has(p.id)), ids = (l) => l.map((p) => p.id), jobs = o.work.list().filter((w) => ['in', 'web'].includes(w.kind) && !w.ended).length;
  if (!out.length) why.push({ code: firm.length ? 'inside' : o.places().some((p) => !p.away && !p.extra) ? 'resting' : 'place' });
  else {
    if (v.failed) why.push({ code: 'failed', n: v.failed });
    const waits = v.undone.length - v.failed; if (waits > 0) why.push({ code: 'waiting', n: waits, bytes: v.undone.reduce((n, it) => { const s = v.by.get(it.id); return s.s === 'fail' ? n : n + (s.size - s.sent); }, 0) });
    if (jobs) why.push({ code: 'work', n: jobs });
    if (!good.length) why.push({ code: 'answer', places: ids(out) });
    else if (!v.checked && !v.undone.length) why.push({ code: 'checking' });
    else if (!v.undone.length) { const less = vault.without(ids(good)); if (less.parts || less.lists) { const all = vault.without(ids(out)); why.push(!all.parts && !all.lists ? { code: 'answer', places: ids(out.filter((p) => !good.includes(p))) } : { code: 'rest', parts: less.parts, bytes: less.bytes, lists: less.lists }); } }
  }
  // Getting in again: an account at a host that answers, or the recovery key and a copy of the account beside the files.
  const key = keyNote(who), remote = who.host.kind === 'firebase' || (who.host.kind === 'own' && elsewhere(who.host.base)), doors = good.filter((p) => OPENS.includes(p.kind));
  const host = remote && !!(await who.host.load(who.session).catch(() => null)); o.need();
  for (const p of doors) if (!o.copied(p)) await o.copyRecord(p).catch(() => {});
  const open = doors.filter(o.copied), byKey = !!key && open.length > 0;
  if (!host && !byKey) {
    if (remote) why.push({ code: 'host' }); else { if (!good.length) { /* said above */ } else if (!doors.length) why.push({ code: 'door' }); else if (!open.length) why.push({ code: 'record', places: ids(doors) }); if (!key) why.push({ code: 'key' }); }
  }
  const whole = vault.without(ids(good)).whole, first = host ? [] : whole.filter((id) => open.some((p) => p.id === id)).slice(0, 1);
  return {
    yes: !why.length, why, files: v.files, places: ids(good), key,
    /** What the person needs on the next device. `sign`: the places whose sign-in is asked for there. */
    way: host ? { by: 'host', email: who.email, password: !!who.record.slots.password, google: !!who.record.slots.drive, sign: [] } : { by: 'key', sign: first.length ? first : ids(open.length ? [...open, ...good.filter((p) => !open.includes(p))] : good) },
    /** What is only on this device and goes with the app. */
    gone: { chats: await o.chats(), downloads: await o.downloads(), face: o.face() },
  };
}
