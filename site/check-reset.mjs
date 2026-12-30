// Checks the logic of the Codex reset meter against answers made up here, never the real site. Usage: node --test site/check-reset.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
let store = {}, asked = [], answer, clock = Date.UTC(2026, 11, 30, 18, 0);
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
Date.now = () => clock;
globalThis.fetch = async (u, o) => { asked.push([u, o]); return answer(u); };
const R = await import('./src/reset.js'), iso = (t) => new Date(t).toISOString(), H = R.HOUR, D = R.DAY;
const ok = (x, h = {}) => ({ ok: true, status: 200, headers: new Headers({ 'cache-control': 'max-age=60', ...h }), text: async () => (typeof x === 'string' ? x : JSON.stringify(x)) });
const no = (n, h = {}) => ({ ok: false, status: n, headers: new Headers(h), text: async () => '' });
const cast = (x = {}) => ({ probabilities: { rounded_24h: 11, rounded_48h: 21 }, confidence: 'medium', last_reset_at: iso(clock - 5 * H), updated_at: iso(clock - 6e4), ...x });
const ev = (id, h, x = {}) => ({ id, announced_at: iso(clock - h * H), announcement_state: 'announced', group: 'reset', type: 'reset', summary: 'All done https://t.co/x', url: 'https://x.com/a/1', ...x });
const both = (f, l) => { answer = (u) => { const x = u.endsWith('forecast') ? f : l; if (x instanceof Error) throw x; return x; }; };
beforeEach(() => { store = {}; asked = []; clock += 10 * D; R.setOwn({ read: true, five: { on: true }, week: { on: true } }); localStorage.removeItem('ms.reset.seen.v1'); R.forget(); store = { 'ms.reset.v1': store['ms.reset.v1'] }; });

test('a normal reading', async () => {
  both(ok(cast()), ok({ events: [ev('1', 5)] })); assert.deepEqual(await R.read(), []);
  assert.equal(R.lastReset(), clock - 5 * H); assert.equal(R.chances().p24, 11); assert.equal(R.chances().p48, 21); assert.equal(R.chances().sure, 'medium'); assert.equal(R.seen().list[0].text, 'All done');
  assert.deepEqual(asked.map(([u]) => u), ['https://codex-reset.com/api/forecast', 'https://codex-reset.com/api/timeline']); for (const [, o] of asked) assert.equal(o.credentials, 'omit');
});
test('never more than once a minute, and by itself every five', async () => {
  both(ok(cast()), ok({ events: [] })); await R.read(); clock += 59e3; await R.read({ pressed: true }); assert.equal(asked.length, 2);
  clock += 2e3; await R.read(); assert.equal(asked.length, 2); await Promise.all([R.read({ pressed: true }), R.read({ pressed: true }), R.read()]); assert.equal(asked.length, 4); clock += 301e3; await R.read(); assert.equal(asked.length, 6);
});
test('every kind of update keeps its own name, and only an announced reset is a reset', () => {
  const k = (x) => R.kindOf(ev('1', 1, x)); assert.equal(k({}), 'reset'); assert.equal(k({ announcement_state: 'none' }), 'note'); assert.equal(k({ preview: true }), 'note'); assert.equal(k({ group: 'credits', type: 'credits', reset_kind: 'banked' }), 'banked');
  for (const g of ['boost', 'unlock', 'credits']) assert.equal(k({ group: g, type: g }), g); assert.equal(k({ group: 'else', type: 'else' }), 'note');
});
test('a new reset is told once, also after the page is opened again', async () => {
  both(ok(cast()), ok({ events: [ev('1', 5)] })); await R.read(); clock += 6e5;
  both(ok(cast({ last_reset_at: iso(clock - 6e4) })), ok({ events: [ev('2', 1 / 60), ev('1', 5)] })); const n = await R.read(); assert.deepEqual(n.map((e) => [e.id, e.kind]), [['2', 'reset']]); clock += 6e5; assert.deepEqual(await R.read(), []);
});
test('a higher chance or a saved reset does not move the last reset', async () => {
  both(ok(cast()), ok({ events: [ev('1', 5)] })); await R.read(); const was = R.lastReset(), at = iso(was); clock += 6e5;
  both(ok(cast({ last_reset_at: at, probabilities: { rounded_24h: 90, rounded_48h: 97 } })), ok({ events: [ev('3', .1, { group: 'credits', type: 'credits', reset_kind: 'banked' }), ev('4', .1, { announcement_state: 'none' })] })); const n = await R.read(); assert.equal(R.lastReset(), was); assert.deepEqual(n.map((e) => e.kind).sort(), ['banked', 'note']);
});
test('wrong kinds and ranges are left out', async () => {
  assert.throws(() => R.forecast([])); assert.throws(() => R.forecast({})); const f = R.forecast(cast({ probabilities: { rounded_24h: 140, rounded_48h: '21' }, confidence: '<b>', updated_at: 5 })); assert.equal(f.p24, undefined); assert.equal(f.p48, undefined); assert.equal(f.sure, undefined);
  assert.equal(R.forecast(cast({ last_reset_at: iso(clock + D) })).last, undefined); const l = R.events({ events: [null, 5, ev('a', -48), ev('b', 1, { url: 'javascript:alert(1)' }), ev('b', 2), { id: 'c' }, ev('d', 3, { summary: 'x'.repeat(5000) })] }); assert.deepEqual(l.map((e) => e.id), ['b', 'd']); assert.equal(l[0].url, undefined); assert.ok(l[1].text.length <= 121);
  both(ok('<html>'), ok('[1')); await R.read(); assert.equal(R.seen().bad, 1); assert.equal(R.lastReset(), undefined);
});
test('one address may fail without the other', async () => { both(new Error('net'), ok({ events: [ev('1', 5), ev('2', 1, { group: 'boost', type: 'boost' })] })); await R.read(); assert.equal(R.lastReset(), clock - 5 * H); assert.equal(R.chances().p24, undefined); assert.equal(R.seen().bad, 1); });
test('a site that says wait is left alone that long, and each failure waits longer', async () => {
  both(no(429, { 'retry-after': '1800' }), no(429)); await R.read(); clock += 20 * 6e4; await R.read({ pressed: true }); assert.equal(asked.length, 2); clock += 11 * 6e4; await R.read(); assert.equal(asked.length, 4);
  const s = () => R.nextAsk() - clock; both(no(500), no(500)); clock += 2 * H; await R.read(); const a = s(); clock += 2 * H; await R.read(); assert.ok(s() >= a && s() <= H, String(s()));
});
test('with no network the last known reset stays and an old chance is hidden', async () => {
  both(ok(cast()), ok({ events: [] })); await R.read(); const was = R.lastReset(); both(new Error('net'), new Error('net')); clock += 23 * H; await R.read(); assert.equal(R.lastReset(), was); assert.equal(R.chances().p24, 11); clock += 2 * H; assert.equal(R.chances().p24, undefined); assert.equal(R.lastReset(), was);
});
test('a read that was cut off is made up for after a minute', async () => { store['ms.reset.seen.v1'] = JSON.stringify({ asked: { forecast: clock, timeline: clock } }); both(ok(cast()), ok({ events: [] })); clock += 5e4; await R.read(); assert.equal(asked.length, 0); clock += 11e3; await R.read(); assert.equal(asked.length, 2); });
test('the switch stops all reading', async () => { R.setOwn({ read: false }); both(ok(cast()), ok({ events: [] })); await R.read({ pressed: true }); assert.equal(asked.length, 0); });
test('typed times count, pass, and are asked about after a reset', async () => {
  R.setTime('five', clock + 2.5 * H); assert.equal(R.windowOf('five').part, .5); R.setTime('week', clock + H); clock += 2 * H; const w = R.windowOf('week'); assert.equal(w.over, true); assert.equal(w.again, clock - H + 7 * D);
  R.setTime('week', clock + 3 * D); const at = R.own().week.at; both(ok(cast()), ok({ events: [] })); await R.read(); assert.equal(R.windowOf('week').check, false); clock += H; both(ok(cast({ last_reset_at: iso(clock - 6e4) })), ok({ events: [] })); await R.read(); assert.equal(R.windowOf('week').check, true); assert.equal(R.own().week.at, at);
  assert.ok(!JSON.stringify(asked).includes(String(at)) && !JSON.stringify(asked).includes(iso(at).slice(0, 16)), 'a typed time is in no request');
});
test('typed words', () => {
  const n = new Date(2026, 11, 30, 13, 0).getTime(), t = (s) => { const x = R.typedTime(s, n); return x && new Date(x).toString().slice(4, 21); };
  for (const [s, r] of [['3 h 20 min', 'Dec 30 2026 16:20'], ['tomorrow 9:00', 'Dec 31 2026 09:00'], ['fri 2:30 pm', 'Jan 01 2027 14:30'], ['31 Dec 14:30', 'Dec 31 2026 14:30'], ['9:00', 'Dec 31 2026 09:00'], ['聽日 9:00', 'Dec 31 2026 09:00'], ['12月31日 14:30', 'Dec 31 2026 14:30'], ['星期五 14:30', 'Jan 01 2027 14:30']]) assert.equal(t(s), r, s); for (const s of ['', 'soon', '5', '25:00', '31 feb 10:00', '13 pm']) assert.equal(t(s), undefined, s);
});
