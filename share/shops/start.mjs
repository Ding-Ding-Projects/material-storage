// Opens the three made-up shops, each in a container of its own, on a computer with Docker that SSH reaches:
//   npm run shops -- --on someone@computer      (or --on here for the Docker of this computer)
//   npm run shops -- --status | --stop | --more 6      with the same --on
// It asks when --on is left out. The links, with their keys, are only shown here and kept in share/dist/shops.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { CUT, linkOf, partsOf, planBundle } from '../../core/src/share.js';
import { HOST } from '../../desktop/src/local/far.mjs';
import { boxes } from '../box.mjs';
import { buildKeeper, buildPage } from '../build.mjs';
import { harmed, SHOPS } from './goods.mjs';

const args = process.argv.slice(2), has = (n) => args.includes(`--${n}`), val = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; }, FILE = fileURLToPath(new URL('../dist/shops.json', import.meta.url)), kept = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return []; } }, keep = (l) => { mkdirSync(fileURLToPath(new URL('../dist/', import.meta.url)), { recursive: true }); writeFileSync(FILE, JSON.stringify(l, null, 1)); };
const ask = async (q) => { if (!process.stdin.isTTY) return ''; const r = createInterface({ input: process.stdin, output: process.stdout }), a = await r.question(q); r.close(); return a.trim(); };
let on = val('on') ?? process.env.SHARE_ON ?? await ask('Where does Docker run? user@computer, or "here": '); if (on !== 'here' && !HOST.test(on)) { console.error('Say where with --on user@computer, or --on here.'); process.exit(2); }
const where = on === 'here' ? '' : on, only = (val('only') ?? '').split(',').filter(Boolean), names = Object.keys(SHOPS).filter((n) => !only.length || only.includes(n)), hours = Number(val('hours') ?? 6), big = Number(val('big') ?? 1.2) * 1e9;
const extra = JSON.parse(process.env.SHARE_TRY ?? '{}'); // for the tests: another network, no tunnel
const page = await buildPage(), box = boxes({ where, keeper: await buildKeeper(), page, share: Number(val('part') ?? 0.15), ...extra }), left = (t) => { const m = Math.max(0, Math.round((t - Date.now()) / 60_000)); return `${Math.floor(m / 60)} h ${m % 60} min`; }, mine = async () => { const l = await box.list(); return kept().filter((k) => k.on === on && l.some((b) => b.name === k.name)); };
if (has('status')) { const l = await mine(); if (!l.length) console.log('No shop is open there.'); for (const k of l) { const s = await box.status(k.name).catch((e) => ({ trouble: e.message })); console.log(`${k.shop}: ${s.url ? `${k.link.replace(/^[^#]*/, `${s.url}/`)}\n   open for ${left(s.until - s.now + Date.now())}, ${s.orders.length} orders, ${s.saving} at the door, ${Math.round(s.memory / 1e6)} MB of memory, held back: ${s.grandma.held.length}` : `not reachable. ${s.trouble}`}`); } process.exit(0); }
if (has('stop')) { let bad = 0; for (const k of await mine()) try { await box.stop(k.name); console.log(`${k.shop}: gone, with everything in it.`); } catch (e) { bad = 1; console.log(`${k.shop}: could not be stopped. ${e.message}`); } keep(kept().filter((k) => k.on !== on)); process.exit(bad); }
if (has('more')) { const h = Number(val('more')) || 6; for (const k of await mine()) { const s = await box.status(k.name), r = await box.extend(k.name, (s.until - s.now) / 1000 + h * 3600); console.log(`${k.shop}: open for ${left(r.until - r.now + Date.now())}.`); } process.exit(0); }
if (!has('tunnel-ok') && !extra.env) { console.log('Each shop gets an address through a free Cloudflare tunnel. Cloudflare\'s terms apply to it: https://www.cloudflare.com/website-terms/'); if (!/^y/i.test(await ask('Go on? (y/n) '))) { console.error('Nothing was started. Add --tunnel-ok when that is fine.'); process.exit(2); } }
console.log(`Docker ${await box.look()} answers${where ? ' over SSH' : ''}.`); for (const k of (await mine()).filter((x) => names.includes(x.shop))) { await box.stop(k.name); console.log(`${k.shop}: the one from before was closed.`); }
let bad = 0; for (const n of names) try {
  const shop = SHOPS[n]({ big }), s = planBundle({ ...shop, until: Date.now() + hours * 3_600_000 }), l = partsOf(s), harm = harmed(shop, CUT) + 1, size = l.reduce((a, x) => a + s.size(x), 0); let told = 0;
  const parts = (async function* () { for (const [i, x] of l.entries()) { const b = await s.part(x); if (harm > 0 && i === harm) b[b.length >> 1] ^= 1; yield [x, b]; } })();
  const r = await box.start({ id: s.id, list: s.id, seconds: hours * 3600, size, parts, cooks: 2, step: (w, a, b) => { if (w === 'send') { const p = Math.floor((a / b) * 10); if (p > told) { told = p; console.log(`${n}: ${p * 10}% is there`); } } else console.log(`${n}: ${{ build: 'preparing the container', start: 'starting it', tunnel: 'asking for an address' }[w]}`); } });
  const link = linkOf({ where: { s: 1 }, id: s.id, key: s.key }, `${r.url}/`); keep([...kept().filter((k) => k.shop !== n || k.on !== on), { shop: n, on, name: r.name, link }]);
  // A new address takes a moment until everyone knows it, so it is tried from here before it is called open.
  let ok = extra.env?.SHARE_TUNNEL === 'none' && !extra.reach; for (let i = 0; i < 40 && !ok; i++) { ok = await fetch(`${r.url}/api/share`, { signal: AbortSignal.timeout(8000) }).then((x) => x.ok, () => false); if (!ok) await new Promise((w) => setTimeout(w, 3000)); }
  console.log(`${n}: ${ok ? 'open' : 'started, but its address does not answer yet'}, for ${hours} hours\n${link}\n`); if (!ok) bad = 1;
} catch (e) { bad = 1; console.error(`${n}: did not open. ${e.message}`); }
process.exit(bad);
