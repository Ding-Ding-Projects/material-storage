import test from 'node:test';
import assert from 'node:assert/strict';
import { experts, familyOf, gather, judge, place, room, share, sorted } from '../src/local/fits.mjs';
const G = 1e9, laptop = { memory: 16 * G, cards: [], disk: 200 * G }, gamer = { memory: 32 * G, cards: [{ memory: 12 * G }], disk: 500 * G }, mac = { memory: 32 * G, cards: [{ memory: 21 * G, shared: true }] };
const m = (id, b) => ({ id, total: b * G });
test('a model goes where this computer can carry it, with the reason', () => {
  const g = (x, pc) => { const j = judge(x, pc); return [j.group, j.why]; };
  assert.deepEqual(g(m('a/x-4B', 4), laptop), ['well', 'small']); assert.deepEqual(g(m('a/x-8B', 8), laptop), ['push', 'slow']); assert.deepEqual(g(m('a/x-70B', 70), laptop), ['no', 'memory']);
  assert.deepEqual(g(m('a/x-8B', 8), gamer), ['well', 'card']); assert.deepEqual(g(m('a/x-32B', 32), gamer), ['push', 'spills']); assert.deepEqual(g(m('a/x-70B', 70), gamer), ['push', 'squeezed']);
  assert.deepEqual(g(m('a/x-30B-A3B', 30), { ...gamer, memory: 64 * G, cards: [] }), ['well', 'experts']); assert.deepEqual(g(m('a/x-14B', 14), mac), ['well', 'shared']);
  assert.deepEqual(g(m('a/x-8B', 8), { ...laptop, disk: 2 * G }), ['no', 'disk']); assert.equal(judge(m('a/x-1B', 1), laptop).quant, 'Q8_0');
});
test('the real files count more than the number of parameters', () => {
  const v = (quant, size) => ({ id: quant, kind: 'gguf', quant, files: ['a'], first: 'a.gguf', size, near: [] }), odd = { ...m('a/x-35B-A3B', 56), versions: [v('Q2_K', 13 * G), v('Q4_K_M', 21 * G), v('Q8_0', 37 * G)] };
  assert.deepEqual([judge(odd, gamer).group, judge(odd, gamer).size / G, judge(odd, gamer).sure], ['well', 21, true]); assert.equal(judge({ ...odd, versions: [v('Q2_K', 13 * G), v('Q8_0', 60 * G)] }, gamer).quant, 'Q2_K');
  assert.equal(judge(odd, { ...gamer, memory: 64 * G, cards: [] }).why, 'experts'); assert.equal(judge({ ...odd, versions: [v('Q8_0', 90 * G)] }, laptop).group, 'no');
});
// Much memory beside a card of middling size: what does not fit on the card still has a place to go.
const workshop = { memory: 80 * G, free: 38 * G, cards: [{ memory: 8.59 * G, free: 7.02 * G }], disk: 340 * G };
test('a card of 8 GB with 80 GB of memory: on the card, mostly on it, split, and made of experts', () => {
  const g = (id, b, more) => { const j = judge({ ...m(id, b), ...more }, workshop); return [j.group, j.where, j.why]; };
  for (const [id, b] of [['a/x-4B', 4], ['a/x-8B', 8.2], ['a/x-9B', 9]]) assert.deepEqual(g(id, b), ['well', 'card', 'card'], id);
  for (const [id, b] of [['a/x-12B', 12.2], ['a/x-14B', 14.8]]) assert.deepEqual(g(id, b), ['well', 'both', 'mostly'], id);
  for (const [id, b] of [['a/x-24B', 23.6], ['a/x-27B', 27], ['a/x-32B', 32.8], ['a/x-70B', 70.6]]) assert.deepEqual(g(id, b), ['push', 'both', 'spills'], id);
  for (const [id, b] of [['a/x-30B-A3B', 30.5], ['a/x-35B-A3B', 35], ['openai/gpt-oss-20b', 20.9]]) assert.deepEqual(g(id, b), ['well', 'both', 'experts'], id);
  assert.deepEqual(g('a/x-80B-A3B', 80), ['push', 'both', 'full']); assert.deepEqual(g('a/x-235B-A22B', 235), ['no', 'none', 'memory']);
  // The larger of two that spill is the slower one, and experts are quicker than their size.
  const words = (id, b) => judge(m(id, b), workshop).words; assert.ok(words('a/x-24B', 24) > words('a/x-32B', 32) && words('a/x-32B', 32) > words('a/x-70B', 70) && words('a/x-35B-A3B', 35) > 10 && words('a/x-70B', 70) < 1);
});
test('memory that other programs hold does not move a model to the other group, but it is said', () => {
  const big = m('a/x-80B-A3B', 80), idle = { ...workshop, free: 70 * G }; assert.equal(judge(big, workshop).busy, 'memory'); assert.equal(judge(big, idle).busy, undefined); assert.equal(judge(big, workshop).group, judge(big, idle).group);
  const nine = m('a/x-9B', 10.4), full = { ...workshop, cards: [{ memory: 8.59 * G, free: 3 * G }] }; assert.equal(judge(nine, full).busy, 'card'); assert.equal(judge(nine, full).group, 'well'); assert.equal(judge(m('a/x-1B', 1), full).busy, undefined);
});
test('how much of a model works for each word is read from its name, or from its kind', () => {
  for (const [id, total, want] of [['a/Q-35B-A3B-GGUF', 35 * G, 3 / 35], ['q:30b-a3b-q4', 0, 0.1], ['x/gpt-oss-20b-GGUF', 21 * G, 0.17], ['gpt-oss:20b', 0, 0.17], ['a/V-35BA3B-GGUF', 35 * G, 3 / 35], ['a/M-8x7B-Instruct', 47 * G, 0.25], ['a/DeepSeek-R1-GGUF', 671 * G, 0.055], ['a/DeepSeek-R1-Distill-L-8B', 8 * G, 1], ['a/DeepSeek-R1-0528-Q-8B', 8 * G, 1], ['a/x-8B', 8 * G, 1], ['a/x-2x7B', 14 * G, 1]]) assert.ok(Math.abs(share(id, total) - want) < 0.001, `${id}: ${share(id, total)}`);
  assert.equal(share('a/some-name', 30 * G, 'newmoe'), 0.12); assert.equal(share('a/some-name', 30 * G, 'llama'), 1); assert.equal(share('a/some-name', 30 * G, 'other', 'a/Q-30B-A3B'), 0.1);
  const near = (c, want) => assert.ok(Math.abs(experts(c) - want) < 0.001, JSON.stringify(c)); near({ num_experts: 128, num_experts_per_tok: 8 }, 0.1025); near({ text_config: { n_routed_experts: 256, num_experts_per_tok: 8 } }, 0.07125); near({ hidden_size: 5 }, 1); near(undefined, 1);
  assert.equal(judge({ ...m('a/plain-60B', 60), works: 0.07 }, workshop).why, 'experts');
  assert.equal(gather([{ id: 'a/Forge-30B-GGUF', gguf: { total: 30 * G, chat_template: 'x' }, tags: ['gguf', 'base_model:a/Q-30B-A3B', 'base_model:quantized:a/Q-30B-A3B'] }])[0].base, 'a/Q-30B-A3B');
});
test('the version offered without asking may use a fair part of the memory too', () => {
  assert.ok(room(workshop) > 21 * G && room(workshop) < 40 * G); assert.ok(room(laptop) < 7 * G); assert.equal(place(9 * G, workshop, { context: 131072 }).group, 'push');
});
test('one model packed by several people is one line, and what does not chat is left out', () => {
  for (const [a, b] of [['unsloth/Qwen3-8B-GGUF', 'bartowski/Qwen_Qwen3-8B-GGUF'], ['bartowski/Meta-Llama-3.1-8B-Instruct-GGUF', 'x/Llama-3.1-8B-Instruct-GGUF'], ['mradermacher/thing-7B-i1-GGUF', 'x/thing-7B-GGUF'], ['google/gemma-3-4b-it-qat-q4_0-gguf', 'x/gemma-3-4b-it-GGUF']]) assert.equal(familyOf(a), familyOf(b), a);
  const t = { total: 8 * G, chat_template: 'x' }, l = gather([{ id: 'a/Qwen3-8B-GGUF', downloads: 5, gguf: t }, { id: 'b/Qwen3-8B-GGUF', downloads: 9, gguf: t }, { id: 'a/bge-large-GGUF', downloads: 9, gguf: t }, { id: 'a/none', downloads: 9 }, { id: 'a/closed-GGUF', gated: 'manual', gguf: t }]);
  assert.deepEqual(l.map((x) => x.id), ['b/Qwen3-8B-GGUF']); const s = sorted(l, laptop); assert.equal(s.push.length, 1); assert.equal(s.well.length, 0);
});
