// Every drawn page has its page in the program, with the words that make it that page.
//   node drive/test/parity.mjs [chrome] [part of a name]     (after the pages are built)
import { existsSync, readdirSync } from 'node:fs';
import { PROGRAM } from '../design/program.mjs';
import { each, wait } from './browser.mjs';
const drawn = readdirSync(new URL('../design/boards/', import.meta.url)).map((f) => f.replace('.dc.html', '')), bad = [], only = process.argv[3];
for (const d of drawn) if (!PROGRAM[d]) bad.push(`${d} is drawn, and nothing says where it is in the program`); for (const p of Object.keys(PROGRAM)) if (!drawn.includes(p)) bad.push(`${p} is named, and is not drawn`);
for (const [n, p] of Object.entries(PROGRAM)) if (p.windows && !existsSync(new URL(`../../${p.windows}`, import.meta.url))) bad.push(`${n}: ${p.windows} is not there`);
await each(Object.entries(PROGRAM).filter(([n, p]) => p.page && (!only || n.includes(only))), async ([n, p], t) => {
  await t.open(p.page, { ...p.as, drawn: p.page.startsWith('index') ? `document.querySelector('#content, main')?.innerText?.trim()` : `document.querySelector('.setup main > *, .small > *')` }); if (p.act) { await t.run(`(async () => { await ${p.act}; })()`).catch((e) => bad.push(`${n}: ${e.message}`)); await wait(700); }
  // What is drawn a moment later is waited for.
  let gone; for (let i = 0; i < 14; i++) { const text = await t.run(`(() => { const at = location.hash.replace(/^#\\/?/, ''), front = [...document.querySelectorAll('.dock-page')].find((e) => e.dataset.route === at); const parts = front ? [front, ...document.querySelectorAll('.context-menu, .sheet, .scrim, .palette')] : [document.body]; return parts.map((r) => r.innerText + [...r.querySelectorAll('[aria-label], [label]')].map((e) => ' ' + (e.getAttribute('aria-label') ?? '') + ' ' + (e.getAttribute('label') ?? '')).join('')).join(' ').replace(/\\s+/g, ' '); })()`); gone = p.has.filter((w) => !text.toLowerCase().includes(w.toLowerCase())); if (!gone.length) break; await wait(150); } const short = await t.run(`[...document.querySelectorAll('.f-sheet')].filter((e) => e.offsetHeight && e.scrollHeight > e.offsetHeight + 1).map((e) => e.scrollHeight - e.offsetHeight)[0] ?? 0`); if (short) bad.push(`${n}: the page runs ${short} past its own ground`);
  if (gone.length) bad.push(`${n} (${p.page}): no ${gone.map((g) => `"${g}"`).join(', ')}`);
});
for (const b of bad) console.log(b); console.log(bad.length ? `FAILED ${bad.length}` : `parity: good, ${drawn.length} drawings`); process.exit(bad.length ? 1 : 0);
