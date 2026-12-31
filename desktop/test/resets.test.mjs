import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createResets, kindOf, readEvents, readForecast, reader } from '../src/local/resets.mjs';

// Everything here goes against a stand-in. The real source is never asked by the tests.
const MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 5, 3, 12), iso = (t) => new Date(t).toISOString();
const event = (id, at, o = {}) => ({ id, announced_at: iso(at), type: 'reset', group: 'reset', announcement_state: 'announced', summary: `Event ${id}`, url: `https://x.example/${id}`, ...o });
async function made(t, first = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'resets-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const box = { t: T0, asks: [], file: join(dir, 'r.json'), forecast: { probabilities: { rounded_24h: 11, rounded_48h: 21 }, confidence: 'low', last_reset_at: iso(T0 - 20 * HOUR), updated_at: iso(T0 - 5 * MIN) }, events: [event('a', T0 - 20 * HOUR)], status: 200, headers: {}, ...first };
  const fetcher = async (u, o) => { box.asks.push({ u, o, t: box.t }); if (box.down) throw new TypeError('fetch failed'); return new Response(JSON.stringify(u.endsWith('forecast') ? box.forecast : { events: box.events }), { status: box.status, headers: box.headers }); };
  box.make = () => createResets({ file: box.file, fetcher, now: () => box.t, agent: reader('1.2.3') }); box.r = box.make(); return box;
}

test('a normal reading: the last reset, the chance with its times, and who is reading', async (t) => {
  const b = await made(t), x = await b.r.now();
  assert.equal(x.last, T0 - 20 * HOUR); assert.deepEqual(x.chance, { in24: 11, in48: 21, made: T0 - 5 * MIN, sure: 'low' }); assert.equal(x.readAt, T0); assert.equal(x.source, 'https://codex-reset.com/'); assert.deepEqual(x.fresh, []); assert.equal(x.away, '');
  assert.deepEqual(b.asks.map((a) => a.u).sort(), ['https://codex-reset.com/api/forecast', 'https://codex-reset.com/api/timeline']);
  for (const { o } of b.asks) { assert.equal(o.method, 'GET'); assert.equal(o.body, undefined); assert.deepEqual(o.headers, { 'user-agent': 'material-storage/1.2.3 (+https://github.com/Ding-Ding-Projects/material-storage)', accept: 'application/json' }); }
});
test('several windows share one read, five minutes apart, and pressing again never asks twice in a minute', async (t) => {
  const b = await made(t); await Promise.all([b.r.now(), b.r.now(), b.r.now({ again: true })]); assert.equal(b.asks.length, 2);
  for (let i = 0; i < 59; i++) { b.t += 1000; await b.r.now({ again: true }); } assert.equal(b.asks.length, 2);
  b.t += 1000; await b.r.now({ again: true }); assert.equal(b.asks.length, 4); b.t += 4 * MIN; await b.r.now(); assert.equal(b.asks.length, 4); b.t += MIN; await b.r.now(); assert.equal(b.asks.length, 6);
});
test('with the switch off nothing is asked, and what was known stays', async (t) => {
  const b = await made(t); assert.equal((await b.r.now({ read: false })).readAt, undefined); assert.equal(b.asks.length, 0); await b.r.now(); b.t += HOUR; const x = await b.r.now({ read: false }); assert.equal(b.asks.length, 2); assert.equal(x.last, T0 - 20 * HOUR); assert.equal(x.stale, true);
});
test('every kind of event is told apart, and only an announced reset counts', () => {
  const k = (o) => kindOf({ group: 'reset', type: 'reset', announcement_state: 'announced', ...o });
  assert.equal(k({}), 'reset'); assert.equal(k({ announcement_state: 'hinted' }), 'note'); assert.equal(k({ announcement_state: undefined }), 'note'); assert.equal(k({ banked_grant: true }), 'banked'); assert.equal(k({ type: 'banked_reset' }), 'banked');
  assert.equal(k({ group: 'boost', type: 'boost' }), 'boost'); assert.equal(k({ group: 'unlock', type: 'unlock' }), 'unlock'); assert.equal(k({ group: 'credits', type: 'credits' }), 'credits'); assert.equal(k({ group: 'other', type: 'x' }), 'note'); assert.equal(kindOf(null), 'note');
});
test('a new reset is told once, also after a restart, and a banked one or a rising chance never moves the clock', async (t) => {
  const b = await made(t); await b.r.now(); b.t += 6 * MIN; b.forecast = { ...b.forecast, probabilities: { rounded_24h: 90, rounded_48h: 97 }, updated_at: iso(b.t) }; b.events = [event('bank', b.t - MIN, { banked_grant: true }), ...b.events];
  let x = await b.r.now(); assert.equal(x.last, T0 - 20 * HOUR); assert.deepEqual(x.fresh.map((e) => [e.id, e.kind]), [['bank', 'banked']]); assert.equal(x.chance.in24, 90);
  b.t += 6 * MIN; b.events = [event('new', b.t - MIN), ...b.events]; x = await b.r.now(); assert.deepEqual(x.fresh.map((e) => e.id), ['new']); assert.equal(x.last, b.t - MIN); assert.deepEqual((await b.r.now()).fresh, []);
  b.r = b.make(); b.t += 6 * MIN; assert.deepEqual((await b.r.now()).fresh, []); assert.equal((await b.r.now()).last, b.t - 7 * MIN);
});
test('wrong types, ranges and addresses read as unavailable, never as a number', () => {
  const f = (o) => readForecast({ probabilities: { rounded_24h: 1, rounded_48h: 2 }, updated_at: iso(T0), ...o }, T0);
  for (const p of [{ rounded_24h: 101, rounded_48h: 5 }, { rounded_24h: '11', rounded_48h: 5 }, { rounded_24h: -1, rounded_48h: 5 }, { rounded_24h: 5 }, null]) assert.equal(f({ probabilities: p }).chance, undefined);
  assert.equal(f({ last_reset_at: iso(T0 + HOUR) }).last, undefined); assert.equal(f({ updated_at: 'soon' }).chance, undefined); assert.equal(f({ confidence: '<b>x</b>' }).chance.sure, ''); assert.equal(readForecast(null, T0).chance, undefined);
  const l = readEvents({ events: [event('a', T0 - HOUR, { url: 'javascript:alert(1)', summary: `a\u202eb\n${'x'.repeat(500)}` }), event('a', T0 - HOUR), event('late', T0 + HOUR), { id: 5 }, null] }, T0);
  assert.equal(l.length, 1); assert.equal(l[0].url, ''); assert.ok(l[0].words.length <= 180 && !/[\u202e\n]/.test(l[0].words)); assert.deepEqual(readEvents({ events: 'x' }, T0), []);
});
test('told to wait it waits, also when asked again', async (t) => {
  const b = await made(t, { status: 429, headers: { 'retry-after': '1800' } }); let x = await b.r.now(); assert.equal(x.away, 'The source asks to wait a while.'); assert.equal(x.readAt, undefined); assert.equal(x.chance, undefined);
  b.t += 20 * MIN; await b.r.now(); await b.r.now({ again: true }); assert.equal(b.asks.length, 2); b.t += 11 * MIN; b.status = 200; x = await b.r.now(); assert.equal(b.asks.length, 4); assert.equal(x.away, ''); assert.equal(x.chance.in48, 21);
});
test('away: the last known stays with its time, an old chance is hidden, and it waits longer each time', async (t) => {
  const b = await made(t); await b.r.now(); b.down = true; b.t += 6 * MIN; let x = await b.r.now(); assert.equal(x.away, 'The source could not be reached.'); assert.equal(x.readAt, T0); assert.equal(x.chance.in24, 11);
  const asks = b.asks.length; b.t += 6 * MIN; await b.r.now(); b.t += 6 * MIN; await b.r.now(); assert.equal(b.asks.length, asks + 2, 'the second wait is longer'); b.t += 26 * HOUR; x = await b.r.now(); assert.equal(x.chance, undefined); assert.equal(x.last, T0 - 20 * HOUR); assert.equal(x.stale, true);
});
test('what is kept holds nothing about the person', async (t) => { const b = await made(t); await b.r.now(); assert.deepEqual(Object.keys(JSON.parse(await readFile(b.file, 'utf8'))).sort(), ['chance', 'chanceRead', 'events', 'eventsRead', 'last', 'told', 'v']); });
