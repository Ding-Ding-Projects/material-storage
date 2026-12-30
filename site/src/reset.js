// The logic of the Codex reset meter, without anything on screen: reading codex-reset.com politely, checking what comes back,
// the times a person typed, and which update is new. The start page and the workshop share one copy of the data in this browser.
export const API = 'https://codex-reset.com/api/', HOUR = 36e5, DAY = 864e5, FIVE = 5 * HOUR, WEEK = 7 * DAY;
const OWN = 'ms.reset.v1', SEEN = 'ms.reset.seen.v1', KEEP = 30, MOST = 3e6;
export const EVERY = 3e5, LEAST = 6e4; // five minutes between reads, and never less than the one minute the site asks for
export const KIND_LIST = ['reset', 'banked', 'boost', 'unlock', 'credits', 'note'];
const get = (k) => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage is blocked: it works until the page closes */ } mem[k] = v; for (const f of [...watchers]) f(); };
const mem = {}, watchers = new Set();
export const watch = (f) => { watchers.add(f); return () => watchers.delete(f); };
if (typeof addEventListener === 'function') addEventListener('storage', (e) => { if (e.key === OWN || e.key === SEEN || e.key === null) for (const f of [...watchers]) f(); });
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/* What the person chose and typed. It stays in this browser. */
export function own() {
  const v = { ...(mem[OWN] ?? {}), ...get(OWN) }, one = (x) => ({ on: x?.on !== false, at: num(x?.at), typed: num(x?.typed) });
  return { read: v.read !== false, notify: v.notify !== false, met: v.met === true, five: one(v.five), week: one(v.week), kinds: Object.fromEntries(KIND_LIST.map((k) => [k, typeof v.kinds?.[k] === 'boolean' ? v.kinds[k] : k === 'reset' || k === 'banked'])) };
}
export const setOwn = (patch) => put(OWN, { ...own(), ...patch });
export const setTime = (which, at, now = Date.now()) => setOwn({ [which]: { ...own()[which], at, typed: at === undefined ? undefined : now } });

/* What came from the site. Everything is checked before it is believed. */
const when = (s, now) => { const t = typeof s === 'string' && /^\d{4}-\d\d-\d\dT/.test(s) ? Date.parse(s) : NaN; return t > Date.UTC(2020, 0) && t <= now + 5 * 6e4 ? t : undefined; };
const chance = (n) => (typeof n === 'number' && n >= 0 && n <= 100 ? Math.round(n) : undefined);
export function forecast(x, now = Date.now()) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('shape');
  const p24 = chance(x.probabilities?.rounded_24h), p48 = chance(x.probabilities?.rounded_48h), last = when(x.last_reset_at, now), made = when(x.updated_at, now);
  if (p24 === undefined && p48 === undefined && last === undefined) throw new Error('shape');
  return { p24, p48, last, made, sure: typeof x.confidence === 'string' && /^[a-z][a-z -]{1,20}$/i.test(x.confidence) ? x.confidence.toLowerCase() : undefined, signal: !!x.official_signal };
}
/** Only an announced reset is a reset. One that is promised for later is a note until it happens. */
export function kindOf(e) {
  if (e.group === 'reset' || e.type === 'reset') return e.announcement_state === 'announced' && e.preview !== true ? 'reset' : 'note';
  if (e.reset_kind === 'banked' || typeof e.banked_state === 'string' || /banked/.test(`${e.type} ${e.group}`)) return 'banked';
  return ['boost', 'unlock', 'credits'].find((k) => e.group === k || e.type === k) ?? 'note';
}
const short = (s) => { const x = s.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim(); return x.length > 120 ? x.slice(0, 117).replace(/\s+\S*$/, '') + '…' : x; };
export function events(x, now = Date.now()) {
  if (!Array.isArray(x?.events)) throw new Error('shape');
  const seen = new Set(), out = [];
  for (const e of x.events) {
    if (!e || typeof e !== 'object') continue;
    const at = when(e.announced_at, now), id = typeof e.id === 'string' && e.id.length < 80 ? e.id : typeof e.id === 'number' ? String(e.id) : '';
    if (at === undefined || !id || seen.has(id)) continue; seen.add(id);
    out.push({ id, at, kind: kindOf(e), text: typeof e.summary === 'string' ? short(e.summary) : '', url: typeof e.url === 'string' && /^https:\/\/[^\s"'<>\\]+$/.test(e.url) ? e.url : undefined });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, KEEP);
}
export function seen() {
  const v = { ...(mem[SEEN] ?? {}), ...get(SEEN) };
  return { now: v.now && typeof v.now === 'object' ? v.now : undefined, list: Array.isArray(v.list) ? v.list.filter((e) => e && KIND_LIST.includes(e.kind) && num(e.at)) : [], read: num(v.read), listRead: num(v.listRead), asked: { forecast: num(v.asked?.forecast) ?? 0, timeline: num(v.asked?.timeline) ?? 0 }, wait: num(v.wait) ?? 0, bad: num(v.bad) ?? 0, known: Array.isArray(v.known) ? v.known : undefined, last: num(v.last) };
}
/** The last reset for everyone: what the forecast says, or the newest announced one when it says nothing. */
export const lastReset = (s = seen()) => s.now?.last ?? s.list.find((e) => e.kind === 'reset')?.at;
/** A chance older than a day means nothing any more, so it is not given out. */
export const chances = (s = seen(), now = Date.now()) => (s.now && s.read && now - s.read < DAY && (!s.now.made || now - s.now.made < DAY) ? { p24: s.now.p24, p48: s.now.p48, sure: s.now.sure, made: s.now.made } : {});

async function ask(path) {
  const stop = new AbortController(), clock = setTimeout(() => stop.abort(), 12_000);
  try {
    const r = await fetch(API + path, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal });
    if (!r.ok) throw Object.assign(new Error(String(r.status)), { after: Number(r.headers.get('retry-after')) || 0 });
    if (Number(r.headers.get('content-length')) > MOST) throw new Error('size');
    const text = await r.text(); if (text.length > MOST) throw new Error('size');
    return [JSON.parse(text), Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') ?? '')?.[1]) || 0];
  } finally { clearTimeout(clock); }
}
/** When the site may be asked again: at once, or the time to wait for. */
export const nextAsk = (pressed = false, now = Date.now()) => { const s = seen(), last = Math.max(s.asked.forecast, s.asked.timeline), done = Math.max(s.read ?? 0, s.listRead ?? 0) >= last || s.bad > 0; return last > now + LEAST ? now : Math.max(last + (pressed || !done ? LEAST : EVERY), s.wait); }; // a page closed in the middle of a read leaves it undone
let busy = false;
export const reading = () => busy;
/** Reads both addresses once, when it is time. Gives back the updates that nobody was told about yet. */
export async function read({ pressed = false } = {}) {
  if (busy || !own().read || Date.now() < nextAsk(pressed)) return [];
  const go = async () => {
    if (Date.now() < nextAsk(pressed)) return []; // another tab was first
    const start = Date.now(); busy = true; put(SEEN, { ...seen(), asked: { forecast: start, timeline: start } });
    const [f, l] = await Promise.allSettled([ask('forecast').then(([x, age]) => [forecast(x), age]), ask('timeline').then(([x, age]) => [events(x), age])]);
    busy = false; const s = seen(), now = Date.now(), n = { ...s };
    if (f.status === 'fulfilled') { n.now = f.value[0]; n.read = now; }
    if (l.status === 'fulfilled') { n.list = l.value[0]; n.listRead = now; }
    const lost = [f, l].filter((x) => x.status === 'rejected'), age = Math.max(0, ...[f, l].map((x) => (x.status === 'fulfilled' ? x.value[1] : 0)));
    if (lost.length) { n.bad = s.bad + 1; n.wait = now + Math.max(Math.min(EVERY * 2 ** (n.bad - 1), HOUR), ...lost.map((x) => Math.min(x.reason?.after || 0, 86_400) * 1000)); }
    else { n.bad = 0; n.wait = age * 1000 > EVERY ? now + Math.min(age, 3600) * 1000 : 0; }
    // The first reading ever only sets the start: nothing in it is news.
    const fresh = []; if (l.status === 'fulfilled') { if (s.known) fresh.push(...n.list.filter((e) => !s.known.includes(e.id) && now - e.at < 2 * DAY)); n.known = [...new Set([...n.list.map((e) => e.id), ...(s.known ?? [])])].slice(0, 200); }
    const last = lastReset(n), moved = last !== undefined && s.last !== undefined && last > s.last; if (last !== undefined) n.last = Math.max(last, s.last ?? 0);
    if (moved && !fresh.some((e) => e.kind === 'reset')) fresh.unshift({ id: 'at' + last, at: last, kind: 'reset', text: '' });
    const told = moved ? fresh : fresh.filter((e) => e.kind !== 'reset'); // a reset counts when the last one moved forward
    put(SEEN, n); return told;
  };
  const locks = typeof navigator === 'object' ? navigator.locks : undefined;
  try { return locks ? (await locks.request('ms-reset', { ifAvailable: true }, (l) => (l ? go() : []))) ?? [] : await go(); } catch { busy = false; return []; }
}
export const forget = () => put(SEEN, { asked: seen().asked, wait: seen().wait });

/* The person's own two windows */
export function windowOf(which, now = Date.now()) {
  const w = own()[which], size = which === 'five' ? FIVE : WEEK; if (!w.on) return { off: true };
  if (w.at === undefined) return { empty: true };
  const left = w.at - now, last = lastReset(), check = !!(last && w.typed && last > w.typed && left > 0);
  return { at: w.at, left, over: left <= 0, part: left <= 0 ? 1 : Math.max(0, 1 - left / size), check, again: which === 'week' && left <= 0 ? w.at + WEEK * Math.ceil((now - w.at + 1) / WEEK) : undefined };
}
/** Reads what a person types: "3 h 20 min", "tomorrow 9:00", "fri 2:30 pm", "31 Dec 14:30" or "14:30". Nothing when it is not clear. */
export function typedTime(s, now = Date.now()) {
  const x = String(s ?? '').trim().toLowerCase().replace(/^(in|at|on)\s+/, '').replace(/[,，]/g, ' ').replace(/\s+/g, ' '); if (!x) return;
  if (/^\d{4}-\d\d-\d\d[t ]\d\d:\d\d(:\d\d)?$/.test(x)) { const t = new Date(x.replace(' ', 't').toUpperCase()).getTime(); return Number.isFinite(t) ? t : undefined; }
  const len = /^(?:(\d+)\s*(?:d|days?|日)\s*)?(?:(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?|個鐘|小時)\s*)?(?:(\d+)\s*(?:m|mins?|minutes?|分鐘|分)?)?$/.exec(x);
  if (len && /[a-z日個小分]/.test(x)) { const ms = (len[1] || 0) * DAY + (len[2] || 0) * HOUR + (len[3] || 0) * 6e4; return ms > 0 && ms < 60 * DAY ? now + ms : undefined; }
  const c = /(?:^|\s)(\d{1,2})(?::(\d\d))?(?::\d\d)?\s*(am|pm)?$/.exec(x); if (!c || (!c[2] && !c[3])) return;
  let h = +c[1]; const m = +(c[2] || 0); if (m > 59 || h > 23 || (c[3] && (h < 1 || h > 12))) return; if (c[3]) h = (h % 12) + (c[3] === 'pm' ? 12 : 0);
  const d = new Date(now); d.setHours(h, m, 0, 0); const day = x.slice(0, c.index).trim();
  if (!day || day === 'today' || day === '今日') return d.getTime() <= now && !day ? (d.setDate(d.getDate() + 1), d.getTime()) : d.getTime();
  if (day === 'tomorrow' || day === '聽日') { d.setDate(d.getDate() + 1); return d.getTime(); }
  const w = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].findIndex((k) => new RegExp(`^${k}[a-z]*$`).test(day)), y = '日一二三四五六'.indexOf(/^(?:星期|禮拜|週)(.)$/.exec(day)?.[1] ?? '-'), wd = w >= 0 ? w : y;
  if (wd >= 0) { let n = (wd - d.getDay() + 7) % 7; if (!n && d.getTime() <= now) n = 7; d.setDate(d.getDate() + n); return d.getTime(); }
  const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), a = /^(\d{1,2}) ([a-z]{3,9})$/.exec(day) ?? /^([a-z]{3,9}) (\d{1,2})$/.exec(day), z = /^(\d{1,2})月(\d{1,2})[日號]$/.exec(day);
  const mo = z ? z[1] - 1 : a ? MON.indexOf((/^\d/.test(a[1]) ? a[2] : a[1]).slice(0, 3)) : -1, dd = z ? +z[2] : a ? +(/^\d/.test(a[1]) ? a[1] : a[2]) : 0; if (mo < 0 || mo > 11 || dd < 1 || dd > 31) return;
  d.setMonth(mo, dd); if (d.getMonth() !== mo) return; if (d.getTime() < now - 180 * DAY) d.setFullYear(d.getFullYear() + 1); return d.getTime();
}
/** How long, in at most two parts: "2 days 4 h", "17 h 52 min", "52 min 10 s". */
export function span(ms, lang = 'en') {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, y = lang === 'yue';
  const two = (a, b) => (b ? `${a} ${b}` : a);
  if (d) return two(y ? `${d} 日` : `${d} day${d > 1 ? 's' : ''}`, h && (y ? `${h} 個鐘` : `${h} h`));
  if (h) return two(y ? `${h} 個鐘` : `${h} h`, m && (y ? `${m} 分鐘` : `${m} min`));
  return m ? two(y ? `${m} 分鐘` : `${m} min`, y ? `${s % 60} 秒` : `${s % 60} s`) : y ? `${s} 秒` : `${s} s`;
}
