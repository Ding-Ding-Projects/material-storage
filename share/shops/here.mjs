// The three shops on this computer alone, without Docker and without a tunnel: node share/shops/here.mjs [small|family|banquet …]
import { linkOf, partsOf, planBundle, CUT } from '../../core/src/share.js';
import { buildPage } from '../build.mjs';
import { createShareServer } from '../server.mjs';
import { harmed, SHOPS } from './goods.mjs';
export async function openHere(which, { page, port = 0, hours = 6, big, ...more } = {}) {
  const shop = typeof which === 'string' ? SHOPS[which]({ big }) : which, until = Date.now() + hours * 3_600_000, s = planBundle({ ...shop, until }), names = partsOf(s), bad = harmed(shop, CUT) + 1;
  const server = createShareServer({ page: page ?? await buildPage(), list: s.id, until, whole: true, have: s.size, read: async (n, a, b) => { const x = await s.part(n); if (bad > 0 && names[bad] === n) x[x.length >> 1] ^= 1; return x.subarray(a, b); }, ...more });
  const at = await server.listen(port); return { ...s, server, port: at, link: linkOf({ where: { s: 1 }, id: s.id, key: s.key }, `http://localhost:${at}/`) };
}
if (process.argv[1]?.endsWith('here.mjs')) { const page = await buildPage(), l = process.argv.slice(2); for (const [i, w] of (l.length ? l : Object.keys(SHOPS)).entries()) console.log(`${w}: ${(await openHere(w, { page, port: 8810 + i })).link}`); }
