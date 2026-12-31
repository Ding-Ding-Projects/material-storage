// Writes the boards of every shared feature: node design/features/build.mjs [an id, or part of one].
// parts.json says which feature is in which part; heights.json keeps how tall each board has to be.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { board, needed, states } from './kit.mjs';
const here = (f) => new URL(f, import.meta.url), only = process.argv[2];
const { NAMES, NOTES, MOMENTS, INDEX, STATE } = await import(process.env.NOTES ? pathToFileURL(process.env.NOTES) : './notes.mjs');
const out = process.env.OUT ? pathToFileURL(`${process.env.OUT}/`) : here('./boards/');
const heights = existsSync(here('./heights.json')) ? JSON.parse(readFileSync(here('./heights.json'), 'utf8')) : {};
const parts = JSON.parse(readFileSync(here('./parts.json'), 'utf8')), all = {};
for (const f of ['words', 'looks', 'finding', 'forms', 'locks', 'records', 'work', 'tools', 'machines', 'proof', 'install', 'index']) if (existsSync(here(`./${f}.mjs`))) Object.assign(all, (await import(`./${f}.mjs`)).default);
const NUM = Object.fromEntries(parts.flatMap((p) => p.of).map((id, i) => [id, i + 1]));
let n = 0; const missing = [];
for (const [at, part] of parts.entries()) {
  const dir = new URL(`./${at + 1}/`, out); mkdirSync(dir, { recursive: true });
  const boards = {}, order = [], notes = {}, pages = [], put = (file, w, h, html, title, page, x, y, more = {}) => { boards[file] = { x, y, w, h, title, page, is_interactive: true, ...more }; order.push(file); if (html) { writeFileSync(new URL(file, dir), html); n++; } };
  for (const id of ['Main', ...part.of]) {
    const key = id === 'Main' ? `Main${at + 1}` : id, f = all[key]; if (!f) { missing.push(key); continue; }
    const name = NUM[id] ? `${NUM[id]}. ${NAMES[key] ?? key}` : NAMES[key] ?? key, W = f.w ?? 1360, H = (k, d) => Math.max(d, heights[`${key}${k}`] ?? 0), make = !only || key.includes(only), o = f.look ?? {};
    pages.push({ id, name });
    const h = H('', f.h ?? 860), ph = f.phone ? H('Phone', 844) : 0; let x = W + 80, y = Math.max(h, ph) + 120;
    put(`${id}.dc.html`, W, h, make && board({ title: name, w: W, h, body: () => f.main({ at, parts, all, NAMES, INDEX, STATE, NUM }), ...o }), name, id, 0, 0, { expand: 'fill' });
    if (f.phone) { put(`${id}Phone.dc.html`, 390, ph, make && board({ title: `${name}, ${MOMENTS.phone}`, w: 390, h: ph, phone: true, body: f.phone, ...o }), `${name}, ${MOMENTS.phone}`, id, x, 0); x += 470; }
    const said = NOTES[key]; if (said) notes[`n-${id}`] = { x, y: 0, w: 380, text: said, page: id, fill: 'blue', size: 'm' };
    const ahead = INDEX.ahead[key]; if (ahead?.length) notes[`a-${id}`] = { x, y: 420, w: 380, text: `${INDEX.aheadTitle}\n\n${ahead.map((t) => `• ${t}`).join('\n')}`, page: id, fill: 'orange', size: 'm' };
    for (const [k, extra] of Object.entries(f.more ?? {})) { const eh = H(k, extra.h ?? 860), ew = extra.w ?? W; put(`${id}${k}.dc.html`, ew, eh, make && board({ title: `${name}, ${MOMENTS[extra.name] ?? extra.name}`, w: ew, h: eh, body: extra.main, ...o, ...(extra.look ?? {}) }), `${name}, ${MOMENTS[extra.name] ?? extra.name}`, id, 0, y, { expand: 'fill' }); y += eh + 120; }
    if (f.states) { const sh = H('States', 200); put(`${id}States.dc.html`, W, sh, make && board({ title: `${name}, ${MOMENTS.states}`, w: W, h: sh, body: () => states(f.states(), MOMENTS), ...o }), `${name}, ${MOMENTS.states}`, id, 0, y, { expand: 'fill' }); }
  }
  writeFileSync(new URL('canvas.json', dir), `${JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: '2026-12-31T20:00:00Z' }, title: INDEX.titles[at], launch: { view: 'canvas', page: 'Main' }, pages, boards, order, notes, designSystems: [] }, null, 1)}\n`);
  if (pages.length > 40) throw new Error(`Part ${at + 1} has ${pages.length} pages; a canvas holds 40.`);
}
console.log(`${n} boards written.${missing.length ? ` Not drawn yet: ${missing.join(', ')}` : ''}`);
if (needed.size) writeFileSync(process.env.ICONS, [...needed].join('\n'));
