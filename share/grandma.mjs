// Grandma stands by the kitchen door. Her one job is that the computer sharing the files does not break down when
// too much is asked of it at once. All her rules are here, and share/test/grandma.test.mjs tries them on a family,
// a script and a flood.
//
//   0  welcome    everyone begins here, and an ordinary visitor never leaves it
//   1  watched    their orders stand behind the others
//   2  puzzled    their browser solves a small puzzle by itself before an order is taken, harder the more they ask
//   3  resting    five minutes without orders, twice as long each time after that
//   and when the computer is too busy all the same, nobody can place a new order until it has cooled down.
//
// She knows people only by a mark made from their address and by the code of their browser. The code only ever puts an
// order further back, because phones of one kind look the same.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const RULES = {
  cost: { order: 1, cancel: 1.5, open: 0.25, wrong: 2, fast: 0.5 }, // what each thing adds to a visitor's heat
  half: 180_000, watched: 22, puzzled: 36, resting: 64, // heat that halves every three minutes, and where each step begins
  bucket: 400, refill: 40, // requests one address may make at once, and how many come back each second
  rest: 300_000, longest: 3_600_000, bits: [14, 19], puzzle: 120_000,
  each: 14, sameCode: 4, // orders of one address at once, and how many of one code stay in the ordinary line
  hot: { line: 60, late: 400, turns: 5, cool: 30_000 }, // too many in line, or answers that come too late for five seconds on end, close the door for a while
};
export function createGrandma({ now = Date.now, rules = RULES, secret = randomBytes(24), saved } = {}) {
  const all = new Map(saved ?? []), R = rules, salt = secret; let hotUntil = 0, tired = 0, opened = now(), log = [];
  const sha = (...x) => { const h = createHash('sha256'); for (const i of x) h.update(i); return h.digest(); };
  const mark = (address) => sha(salt, String(address)).toString('base64url').slice(0, 12);
  const see = (m) => { const t = now(); let v = all.get(m); if (!v) all.set(m, v = { heat: 0, at: t, left: R.bucket, orders: 0, cancels: 0, opens: 0, asks: 0, rests: 0, until: 0, solved: 0 }); v.heat *= 2 ** ((v.at - t) / R.half); v.left = Math.min(R.bucket, v.left + ((t - v.at) / 1000) * R.refill); v.at = t; return v; };
  const level = (v) => (v.trusted ? 0 : v.until > now() ? 3 : v.heat >= R.puzzled ? 2 : v.heat >= R.watched ? 1 : 0);
  const note = (m, what) => { const l = log.at(-1); if (l?.mark === m && l.what === what) { l.at = now(); l.times++; } else { log.push({ mark: m, what, at: now(), times: 1 }); log = log.slice(-60); } };
  function heat(m, v, what) { const was = level(v); v.heat += R.cost[what]; if (v.trusted) return; if (v.heat >= R.resting) { v.rests++; v.until = now() + Math.min(R.longest, R.rest * 2 ** (v.rests - 1)); v.heat = R.watched; note(m, 'rest'); } else if (level(v) > was) note(m, level(v) === 2 ? 'puzzle' : 'watch'); }
  const bitsFor = (v) => Math.round(Math.min(R.bits[1], R.bits[0] + ((v.heat - R.puzzled) / (R.resting - R.puzzled)) * (R.bits[1] - R.bits[0]) + v.rests));
  const no = (why, wait, more) => ({ ok: false, why, wait: Math.max(1, Math.ceil(wait / 1000)), ...more });
  return {
    mark, level: (m) => level(see(m)),
    /** Every request comes by here. Fetching what was ordered goes on for everyone, also for who is resting. */
    request(m, kind = 'other') { const v = see(m); v.asks++; if (kind === 'open') { v.opens++; heat(m, v, 'open'); } if (v.left < 1 && !v.trusted) { heat(m, v, 'fast'); return no('fast', 2000); } v.left = Math.max(0, v.left - 1); return { ok: true }; },
    wrong(m) { heat(m, see(m), 'wrong'); },
    cancel(m) { const v = see(m); v.cancels++; heat(m, v, 'cancel'); },
    /** May this order be placed? `open` is how many this address has going, `answer` the solved puzzle. */
    order(m, { open = 0, answer } = {}) {
      const v = see(m), t = now(); if (hotUntil > t && !v.trusted) return no('hot', hotUntil - t); if (v.until > t && !v.trusted) return no('rest', v.until - t); if (open >= R.each) return no('yours', 30_000);
      if (level(v) === 2) { if (!answer || !this.solved(m, answer)) return no('puzzle', 1000, { puzzle: this.puzzle(m, bitsFor(v)) }); v.solved++; }
      v.orders++; heat(m, v, 'order'); return { ok: true, back: level(v) >= 1 };
    },
    puzzle(m, bits) { const at = String(now()), seed = sha(salt, m, at, String(bits)).toString('base64url').slice(0, 22); return { seed: `${at}.${bits}.${seed}`, bits }; },
    solved(m, { seed, n }) { const [at, bits, s] = String(seed).split('.'), good = sha(salt, m, at ?? '', bits ?? '').toString('base64url').slice(0, 22); if (!s || s.length !== 22 || !timingSafeEqual(Buffer.from(s), Buffer.from(good)) || now() - Number(at) > R.puzzle || used.has(seed)) return false; if (zeros(sha(`${seed}:${n}`)) < Number(bits)) return false; used.add(seed); if (used.size > 2000) used.delete(used.values().next().value); return true; },
    /** How busy the computer is: orders in line, and how late answers come. */
    busy({ line, late }) { const t = now(); tired = late > R.hot.late ? tired + 1 : 0; if (line > R.hot.line || tired >= R.hot.turns) { if (hotUntil <= t) note('', 'hot'); hotUntil = t + R.hot.cool; } return hotUntil > t; },
    get hot() { return Math.max(0, hotUntil - now()); },
    allow(m) { const v = see(m); Object.assign(v, { trusted: true, until: 0, heat: 0 }); note(m, 'let in'); },
    /** What she knows about one visitor, for that visitor alone. */
    knows(m) { const v = see(m); return { mark: m, orders: v.orders, cancels: v.cancels, opens: v.opens, asks: v.asks, puzzles: v.solved, rests: v.rests, heat: Math.round(v.heat * 10) / 10, level: level(v), until: v.until > now() ? v.until : undefined, trusted: v.trusted || undefined }; },
    /** For the person who shares: who was slowed and why, by mark only. */
    report() { return { hot: hotUntil > now() ? hotUntil : undefined, visitors: all.size, held: [...all].flatMap(([m]) => { const k = this.knows(m); return k.level ? [k] : []; }).slice(0, 50), log: log.slice(-20).reverse() }; },
    tidy() { const t = now(); if (all.size > 3000) for (const [m, v] of all) if (t - v.at > 900_000 && v.until < t && !v.trusted) all.delete(m); },
    save: () => [...all].filter(([, v]) => v.rests || v.trusted), age: () => now() - opened,
  };
}
const used = new Set(), zeros = (b) => { let n = 0; for (const x of b) { if (x) return n + Math.clz32(x) - 24; n += 8; } return n; };
