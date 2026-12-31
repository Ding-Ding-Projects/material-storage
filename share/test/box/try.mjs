// Tries the container for real: node share/test/box/try.mjs [user@computer]. It uses this computer's network instead of
// a tunnel, because a real tunnel needs someone who agrees to Cloudflare's terms.
import assert from 'node:assert/strict';
import { linkOf, openBundle, partsOf, planBundle } from '../../../core/src/share.js';
import { boxes } from '../../box.mjs';
import { buildKeeper, buildPage } from '../../build.mjs';
import { SHOPS } from '../../shops/goods.mjs';

const where = process.argv[2] ?? '', page = await buildPage(), keeper = await buildKeeper(), at = (n) => boxes({ where, page, keeper, network: 'host', env: { SHARE_TUNNEL: 'none', SHARE_DOOR: String(8100 + n), SHARE_BACK: String(8200 + n) } }), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), say = (x) => console.log(`TRY ${where ? 'over SSH' : 'here'}: ${x}`);
async function open(n, shop, seconds) { const s = planBundle(shop), box = at(n), r = await box.start({ id: s.id, list: s.id, seconds, size: partsOf(s).reduce((a, x) => a + s.size(x), 0), parts: (async function* () { for (const x of partsOf(s)) yield [x, await s.part(x)]; })() }); return { ...r, s, box, link: linkOf({ where: { s: 1 }, id: s.id, key: s.key }, `${r.url}/`) }; }
const gone = async (b) => (await b.box.list()).every((x) => x.name !== b.name), up = (b) => fetch(`${b.url}/api/share`).then((r) => r.ok, () => false);
const a = await open(1, SHOPS.family(), 600), b = await open(2, SHOPS.small(), 600); assert.ok(await up(a) && await up(b)); const x = await openBundle(a.link); assert.equal(x.title, 'The family shop 屋企舖頭'); let n = 0; for (const f of x.files) for await (const c of f.stream()) n += c.length; assert.equal(n, x.total); say('two shares are open side by side, and every file came out whole');
const env = JSON.stringify(await a.box.status(a.name)); assert.ok(!env.includes(a.s.key)); const o = await (await fetch(`${a.url}/api/orders`, { method: 'POST', body: JSON.stringify({ parts: [a.s.id] }) })).json(); await fetch(`${a.url}/api/orders/${o.id}/time`, { method: 'POST', body: '{"hours":6}' });
let v = await a.box.status(a.name); assert.deepEqual(v.asks.map((q) => q.number), [o.number]); v = await at(1).answer(a.name, o.number, 7200); assert.ok(v.until - v.now > 7_100_000); say('a question for more time was heard and answered from outside, as an app that was closed and opened again would');
await a.box.stop(a.name); assert.ok(await gone(a) && !(await up(a)) && await up(b)); say('one was stopped by hand and is gone, the other goes on');
const c = await open(3, SHOPS.small(), 25); assert.ok(await up(c)); await c.box.extend(c.name, 14); await sleep(9000); assert.ok(await up(c)); await sleep(9000); assert.ok(await gone(c) && !(await up(c))); say('one ended by itself when its time was over, with nobody asking it to, and took everything with it');
await b.box.stop(b.name); assert.equal((await b.box.list()).length, 0); say('nothing is left there'); process.exit(0);
