import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGrandma, RULES } from '../grandma.mjs';

const zeros = (b) => { let n = 0; for (const x of b) { if (x) return n + Math.clz32(x) - 24; n += 8; } return n; };
const solve = ({ seed, bits }) => { for (let n = 0; ; n++) if (zeros(createHash('sha256').update(`${seed}:${n}`).digest()) >= bits) return { seed, n }; };
const door = () => { let t = 1e12; return { g: createGrandma({ now: () => t }), go: (s) => { t += s * 1000; } }; };

test('a family with the same phones on one address notices nothing', () => {
  const { g, go } = door(), m = g.mark('home'); let n = 0;
  for (let minute = 0; minute < 60; minute++) { for (let p = 0; p < 5; p++) { assert.ok(g.request(m, minute % 6 ? 'other' : 'open').ok); for (let i = 0; i < 60; i++) assert.ok(g.request(m).ok); } if (minute % 3 === 0) { const r = g.order(m, { open: 3 }); assert.deepEqual(r, { ok: true, back: false }); n++; } go(60); }
  assert.equal(n, 20); assert.equal(g.report().held.length, 0); assert.equal(g.report().log.length, 0);
});
test('a script goes to the back, gets harder and harder puzzles, and then has to rest, longer each time', () => {
  const { g, go } = door(), m = g.mark('script'), steps = [], bits = [], rests = []; let r;
  for (let i = 0; i < 400 && rests.length < 3; i++) { r = g.order(m, {}); if (r.why === 'puzzle') { bits.push(r.puzzle.bits); r = g.order(m, { answer: solve(r.puzzle) }); } steps.push(r.ok ? (r.back ? 'back' : 'in') : r.why); if (r.why === 'rest') { rests.push(r.wait); go(r.wait + 1); } else go(0.5); }
  assert.ok(steps.indexOf('back') > 10, 'the first ones are taken as they are'); assert.ok(bits.length && bits.at(-1) > bits[0] && Math.max(...bits) <= RULES.bits[1]); assert.ok(rests[1] > rests[0] * 1.9 && rests[2] > rests[1] * 1.9 - 2, String(rests)); assert.ok(g.report().log.some((l) => l.what === 'rest'));
  // Whoever else comes is not touched by it, and the one who shares can let them in again.
  assert.deepEqual(g.order(g.mark('someone else'), {}), { ok: true, back: false }); g.allow(m); assert.ok(g.order(m, {}).ok); assert.equal(g.knows(m).trusted, true);
});
test('an answer counts once, for one visitor, for a while', () => {
  const { g, go } = door(), m = g.mark('a'), p = g.puzzle(m, 8), a = solve(p); assert.equal(g.solved(g.mark('b'), a), false); // One number in 256 is right by chance too, and would use the puzzle up.
  let wrong = a.n + 1; while (zeros(createHash('sha256').update(`${p.seed}:${wrong}`).digest()) >= 8) wrong++; assert.equal(g.solved(m, { ...a, n: wrong }), false); assert.equal(g.solved(m, { seed: p.seed.replace('.8.', '.1.'), n: 0 }), false); assert.equal(g.solved(m, a), true); assert.equal(g.solved(m, a), false); const late = g.puzzle(m, 4); go(200); assert.equal(g.solved(m, solve(late)), false); for (const x of [{}, { seed: '..' }, { seed: null }]) assert.equal(g.solved(m, x), false);
});
test('a flood is held off cheaply, and a kitchen that is too hot takes no new orders until it cooled down', () => {
  const { g, go } = door(), m = g.mark('flood'); let ok = 0; const t = performance.now(); for (let i = 0; i < 50_000; i++) if (g.request(m).ok) ok++; assert.ok(ok <= RULES.bucket + 1); assert.ok(performance.now() - t < 1500); assert.equal(g.order(m, {}).why, 'rest');
  assert.equal(g.busy({ line: RULES.hot.line + 1, late: 0 }), true); const r = g.order(g.mark('new'), {}); assert.equal(r.why, 'hot'); assert.equal(r.wait, 30); go(31); assert.equal(g.busy({ line: 0, late: 5 }), false); assert.ok(g.order(g.mark('new'), {}).ok);
  // One slow moment is nothing; a computer that stays slow is.
  for (let i = 1; i < RULES.hot.turns; i++) assert.equal(g.busy({ line: 0, late: 900 }), false); assert.equal(g.busy({ line: 0, late: 5 }), false); for (let i = 1; i < RULES.hot.turns; i++) g.busy({ line: 0, late: 900 }); assert.equal(g.busy({ line: 0, late: 900 }), true); go(31);
  for (let i = 0; i < 5000; i++) g.request(g.mark(`v${i}`)); go(1000); g.tidy(); assert.ok(g.report().visitors < 3000);
});
test('no address is kept, only a mark that means nothing in another share', () => { const a = createGrandma(), b = createGrandma(); assert.notEqual(a.mark('1.2.3.4'), b.mark('1.2.3.4')); a.request(a.mark('1.2.3.4')); assert.ok(!JSON.stringify([a.report(), a.knows(a.mark('1.2.3.4')), a.save()]).includes('1.2.3.4')); });
