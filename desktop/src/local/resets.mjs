// The Codex reset meter's reader. It asks codex-reset.com, an independent community tracker, for its estimate and
// its list of events, and for nothing else: two public addresses, no key, never more than once a minute each. What
// comes back is data, so every field is checked before it is kept. Nothing about the person is ever sent.
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { dataDir } from './where.mjs';

export const SOURCE = 'https://codex-reset.com/';
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE, EVERY = 5 * MINUTE, MOST = 1_500_000, SHOWN = 30;
const version = () => { try { return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version; } catch { return '0'; } };
/** The source asks who is reading: the project's public name and address, and nothing about the person. */
export const reader = (v = version()) => `material-storage/${v} (+https://github.com/Ding-Ding-Projects/material-storage)`;

const past = (x, now) => { const t = typeof x === 'string' ? Date.parse(x) : NaN; return Number.isFinite(t) && t > Date.UTC(2025, 0) && t <= now + 5 * MINUTE ? Math.min(t, now) : undefined; };
const chance = (x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100 ? Math.round(x) : undefined);
const words = (x, most) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');
/** The estimate, or nothing where it does not read as one. */
export function readForecast(d, now) {
  const p = d?.probabilities ?? {}, in24 = chance(p.rounded_24h), in48 = chance(p.rounded_48h), made = past(d?.updated_at, now), sure = words(d?.confidence, 20).toLowerCase();
  return { chance: in24 === undefined || in48 === undefined || made === undefined ? undefined : { in24, in48, made, sure: /^[a-z -]+$/.test(sure) ? sure : '' }, last: past(d?.last_reset_at, now) };
}
/** Which kind an event is. A reset that was only hinted at is a note: it has not happened. */
export function kindOf(e) {
  const type = words(e?.type, 40).toLowerCase(), group = words(e?.group, 40).toLowerCase(), all = `${type} ${group} ${words(e?.reset_kind, 40).toLowerCase()}`;
  if (e?.banked_grant === true || /bank/.test(all)) return 'banked';
  if (group === 'reset') return e.announcement_state === 'announced' ? 'reset' : 'note';
  return ['boost', 'unlock', 'credits'].find((k) => all.includes(k)) ?? 'note';
}
export function readEvents(d, now) {
  const out = [];
  for (const e of Array.isArray(d?.events) ? d.events.slice(0, 2000) : []) {
    const id = words(e?.id, 80), at = past(e?.announced_at, now); if (!id || at === undefined || out.some((x) => x.id === id)) continue;
    let url = ''; try { const u = new URL(e.url); if (u.protocol === 'https:') url = u.href; } catch { /* shown without a link */ }
    out.push({ id, at, kind: kindOf(e), hinted: words(e.group, 40).toLowerCase() === 'reset' && words(e.announcement_state, 20) === 'hinted', words: words(e.summary, 180), url });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, SHOWN);
}

export function createResets({ file = join(dataDir(), 'codex-resets.json'), fetcher = fetch, now = Date.now, base = SOURCE, agent = reader() } = {}) {
  const empty = () => ({ v: 1, last: 0, chance: null, chanceRead: 0, events: [], eventsRead: 0, told: null });
  let d = empty(), ready, going; const gate = { forecast: { next: 0, asked: 0, fails: 0 }, timeline: { next: 0, asked: 0, fails: 0 } }; let trouble = '';
  const load = () => (ready ??= readFile(file, 'utf8').then(JSON.parse, () => null).then((x) => { if (x?.v === 1) d = { ...empty(), ...x }; }));
  const save = async () => { await mkdir(dirname(file), { recursive: true }); const t = `${file}.${randomBytes(4).toString('hex')}`; await writeFile(t, JSON.stringify(d)); await rename(t, file); };
  async function read(name) {
    const g = gate[name], at = now(); g.asked = at; g.next = at + EVERY;
    try {
      const r = await fetcher(`${base}api/${name}`, { method: 'GET', headers: { 'user-agent': agent, accept: 'application/json' }, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15_000) });
      const later = Number(r.headers.get('retry-after')), age = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') ?? '')?.[1]);
      if (!r.ok) { if (later > 0) g.until = at + Math.min(later * 1000, DAY); throw new Error(r.status === 429 ? 'The source asks to wait a while.' : `The source answered with ${r.status}.`); }
      if (age * 1000 > EVERY) g.next = at + Math.min(age * 1000, DAY);
      let size = 0; const parts = []; for await (const c of r.body) { size += c.length; if (size > MOST) throw new Error('The source sent more than expected.'); parts.push(c); }
      const x = JSON.parse(Buffer.concat(parts.map((c) => Buffer.from(c))).toString('utf8')); g.fails = 0; g.until = 0; return x;
    } catch (e) { g.fails++; g.next = Math.max(g.until || 0, at + Math.min(EVERY * 2 ** (g.fails - 1), 6 * 60 * MINUTE)); throw /^The source /.test(e.message) ? e : new Error('The source could not be reached.'); }
  }
  /** One read for everyone who asks: windows, tabs and the home page share it. */
  async function look(again) {
    const due = (g) => now() >= (again ? Math.max(g.asked + MINUTE, g.until || 0) : g.next);
    const want = Object.keys(gate).filter((k) => due(gate[k])); if (!want.length) return;
    const got = await Promise.allSettled(want.map(read)); trouble = '';
    want.forEach((k, i) => {
      if (got[i].status === 'rejected') { trouble = got[i].reason.message; return; }
      const at = now();
      if (k === 'forecast') { const f = readForecast(got[i].value, at); d.chance = f.chance ?? null; d.chanceRead = at; if (f.last > d.last) d.last = f.last; }
      else { const l = readEvents(got[i].value, at); if (l.length || Array.isArray(got[i].value?.events)) { d.events = l; d.eventsRead = at; const r = l.find((e) => e.kind === 'reset'); if (r && r.at > d.last) d.last = r.at; } else trouble = 'The source sent something else than expected.'; }
    });
    await save().catch(() => {});
  }
  return {
    /** What is known. `read` is the person's switch: without it nothing is asked. New events come once, also after a restart. */
    async now({ read: may = true, again = false } = {}) {
      await load(); if (may) await (going ??= look(again).finally(() => { going = undefined; }));
      const at = now(), ids = d.events.map((e) => e.id); let fresh = [];
      if (d.eventsRead) { if (!d.told) { d.told = ids; await save().catch(() => {}); } else { fresh = d.events.filter((e) => !d.told.includes(e.id)); if (fresh.length) { d.told = [...new Set([...ids, ...d.told])].slice(0, 400); await save().catch(() => {}); } } }
      const old = !d.chance || at - d.chanceRead > DAY || at - d.chance.made > 2 * DAY, readAt = Math.max(d.chanceRead, d.eventsRead);
      return { source: SOURCE, last: d.last || undefined, chance: old ? undefined : d.chance, chanceRead: d.chanceRead || undefined, events: d.events, readAt: readAt || undefined, away: may ? trouble : '', stale: !!readAt && at - readAt > 3 * EVERY, fresh, next: Math.min(gate.forecast.next, gate.timeline.next) || undefined };
    },
  };
}
// With the made-up Hub of the tests there is a made-up source too, so that no test asks the real one.
let one; export const resets = () => (one ??= createResets(process.env.HF_TEST_HOST ? { base: `${process.env.HF_TEST_HOST.replace(/\/+$/, '')}/resets/` } : {}));
