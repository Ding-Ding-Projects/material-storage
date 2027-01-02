// "Can I delete the app from this device?" One answer, and only from what was seen: every file, the lists that name them and
// a way back in have to be somewhere else. Everything that is missing is named, so the screen can offer what helps.
//
// A place counts only when it told what it holds after the question was asked. What was known before proves nothing: a place that says
// nothing now may have lost everything since. The same goes for the copy of the account, which is read back from the place.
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
/** What comes of `work`, or undefined when it fails or takes too long. */
const within = (work, ms) => new Promise((ok) => { const t = setTimeout(ok, ms); t.unref?.(); Promise.resolve().then(work).then(ok, () => ok()).finally(() => clearTimeout(t)); });
/** An answer that is this young still counts when only the key was asked about since. */
const YOUNG = 60_000;
/** How long what the places of an account said before it signed out here still counts. */
export const KEPT = 3_600_000;

/** `why` holds what is missing, the most urgent first, and is empty when the answer is yes. */
/** `part`: only for the files of one more drive, and the way back in is asked of the account. `more`: the account has other drives too. */
export async function canLeave(o, fresh) {
  const asked = o.now(), vault = o.vault(), before = vault.rounds, firm = () => vault.places.filter((p) => !p.extra);
  const told = (p) => { const h = vault.heard(p.id); return !!h && (h.round > before || (!fresh && h.at <= asked && h.at >= asked - YOUNG && !vault.silent(p.id))) && !o.trouble.has(p.id); };
  // When nothing is known to wait, the places are asked once more, so the answer is from now. A round that runs already may have asked
  // them before the question, so another one follows it. A place that says nothing is not waited for forever.
  const open0 = o.look(true).undone.length, counts = (p, waits) => (waits && open0 ? !o.trouble.has(p.id) : told(p));
  const ask = !open0 && (fresh || firm().some((p) => !told(p) && !o.trouble.has(p.id)));
  if (ask) { await within(async () => { await o.going()?.catch(() => {}); await o.sync(); }, o.patience); o.need(); }

  // Getting in again: an account at a host that answers, or the recovery key and a copy of the account beside the files.
  const who = o.me(), key = o.part ? null : keyNote(who), remote = !o.part && (who.host.kind === 'firebase' || (who.host.kind === 'own' && elsewhere(who.host.base))), doorsNow = o.part ? [] : firm().filter((p) => outside(p) && counts(p, open0) && OPENS.includes(p.kind));
  const [host, ...records] = await Promise.all([remote ? within(async () => !!(await who.host.load(who.session)), o.patience) : false, ...doorsNow.map((p) => within(() => o.recordAt(p), o.patience))]); o.need();
  const withRecord = (r) => doorsNow.filter((_, i) => records[i] === r).map((p) => p.id), copies = withRecord(true), taken = withRecord('taken');
  const own = await o.own(firm().filter((p) => outside(p) && counts(p, open0)).map((p) => p.id)), others = await o.others(), chats = await o.chats(), downloads = await o.downloads(), drafts = await o.drafts(); o.need();

  // From here on nothing is waited for, so everything below is about one moment.
  const v = o.look(true), why = [], out = firm().filter(outside), good = out.filter((p) => counts(p, v.undone.length)), mute = out.filter((p) => !good.includes(p)), ids = (l) => l.map((p) => p.id), jobs = o.work.list().filter((w) => ['in', 'web'].includes(w.kind) && !w.ended).length;
  // Without a round of its own nobody asked a place anything yet, unless it is a place that already keeps an earlier one waiting.
  const no = (l) => (l.some((p) => o.trouble.has(p.id) || vault.silent(p.id)) || vault.rounds > before ? { code: 'answer', places: ids(l) } : { code: 'checking' });
  // A drive without any file needs no place, as long as something else leads back to the account.
  const bare = !out.length && !v.files && !jobs && !vault.without([]).parts && (o.part || (o.more && remote));
  if (bare) { /* nothing of it can be lost */ } else if (!out.length) why.push({ code: firm().length ? 'inside' : o.places().some((p) => !p.away && !p.extra) ? 'resting' : 'place' });
  else {
    if (v.failed) why.push({ code: 'failed', n: v.failed });
    const waits = v.undone.length - v.failed; if (waits > 0) why.push({ code: 'waiting', n: waits, bytes: v.undone.reduce((n, it) => { const s = v.by.get(it.id); return s.s === 'fail' ? n : n + (s.size - s.sent); }, 0) });
    if (jobs) why.push({ code: 'work', n: jobs });
    if (!good.length) why.push(no(mute));
    else if (!v.checked && !v.undone.length) why.push({ code: 'checking' });
    else if (!v.undone.length) { const less = vault.without(ids(good)); if (less.parts || less.lists) { const all = vault.without(ids(out)); why.push(!all.parts && !all.lists ? no(mute) : { code: 'rest', parts: less.parts, bytes: less.bytes, lists: less.lists }); }
      // Other copies may be enough, and a new device may still read the damaged one first.
      else { const d = vault.damaged(ids(out)); if (d.parts) why.push({ code: 'damaged', n: d.parts, places: d.places }); } }
  }
  // The private vault is not named: it may be hidden, and nobody here asked for it.
  if ((good.length || bare) && own.parts) why.push({ code: 'own' });
  if (drafts.length) why.push({ code: 'draft', n: drafts.length, drafts: drafts.map(({ id, name }) => ({ id, name })) });
  const doors = good.filter((p) => OPENS.includes(p.kind)), open = doors.filter((p) => copies.includes(p.id) && o.copied(p)), byKey = !!key && open.length > 0;
  if (!o.part && !host && !byKey) {
    if (remote) why.push({ code: 'host' }); else { if (!good.length) { /* said above */ } else if (!doors.length) why.push({ code: 'door' }); else if (!open.length) { const free = doors.filter((p) => !taken.includes(p.id)); why.push(free.length ? { code: 'record', places: ids(free) } : { code: 'taken', places: ids(doors) }); } if (!key) why.push({ code: 'key' }); }
  }
  // This account could go. Signed out after this, that is remembered of it for a while, counted from when the first of its places answered.
  o.safe(why.length || !good.length ? undefined : { at: Math.min(...good.map((p) => vault.heard(p.id).at)), good: ids(good), out: ids(out) });
  // Everything of the other accounts here goes with the app too, and nobody can look into those while they are locked.
  const left = others.filter((x) => !(x.safe > o.now() - KEPT)); if (left.length) why.push({ code: 'kept', n: left.length, accounts: left.map((x) => x.email) });
  const whole = vault.without(ids(good)).whole, first = host ? [] : whole.filter((id) => open.some((p) => p.id === id)).slice(0, 1);
  return {
    yes: !why.length, why, files: v.files,
    /** What the files were when this was answered. The state carries the same number, and a higher one there means that something changed since. */
    stamp: o.stamp(), places: ids(good), key,
    /** What the person needs on the next device. `sign`: the places whose sign-in is asked for there. */
    way: host ? { by: 'host', email: who.email, password: !!who.record.slots.password, google: !!who.record.slots.drive, sign: [] } : { by: 'key', sign: first.length ? first : ids(open.length ? [...open, ...good.filter((p) => !open.includes(p))] : good) },
    /** What is only on this device and goes with the app. */
    gone: { chats, downloads, ...(own.pin ? { pin: true } : {}), face: o.face() || others.some((x) => x.face), spoiled: vault.spoiled(),
      /** The same of the other accounts here. Without numbers nobody counted them before they were locked. */
      others: others.map(({ email, chats: c, downloads: d }) => ({ email, chats: c, downloads: d })) },
    /** Other accounts on this device that were safe elsewhere when they signed out: { email, at }, and `at` is when their places said so. */
    others: others.filter((x) => !left.includes(x)).map((x) => ({ email: x.email, at: x.safe })),
  };
}
