// Writes project/*.dc.html, project/canvas.json and HANDOFF.md from the boards in this folder: node design/phone/build.mjs
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { board, missing } from './kit.mjs';
import { START } from './start.mjs';
import { FILES } from './files.mjs';
import { FILE } from './file.mjs';
import { SEARCH } from './find.mjs';
import { ADDING } from './adding.mjs';
import { SHARING } from './sharing.mjs';
import { SETTINGS } from './settings.mjs';
import { TOOLS } from './tools.mjs';
import { TROUBLE } from './trouble.mjs';
import { handoff } from './handoff.mjs';

const out = new URL('./project/', import.meta.url);
const PAGES = [['start', 'First screen and getting around', START], ['files', 'Files and picking many', FILES], ['file', 'One file: open, menu, More info', FILE], ['search', 'Search', SEARCH], ['adding', 'Adding, and how far it is', ADDING], ['sharing', 'Sharing', SHARING], ['settings', 'Settings, Face ID and account', SETTINGS], ['tools', 'Tools', TOOLS], ['trouble', 'Trouble, empty, and other looks', TROUBLE]];
const NOTE = 300, GAP = 90, ACROSS = 3, boards = {}, notes = {}, order = [], words = {}, files = {};
for (const [page, name, mine] of PAGES) {
  notes[`title-${page}`] = { kind: 'title1', x: 0, y: -300, text: name, maxW: 1400, page };
  let x = 0, y = 0, tall = 0, i = 0;
  for (const b of mine) {
    const w = b.w ?? 390, h = b.h ?? 844;
    if (i && i % ACROSS === 0) { x = 0; y += tall + 120; tall = 0; }
    const made = board({ ...b, w, h }), path = `${b.name}.dc.html`;
    if (files[path]) throw new Error(`Two boards are called ${b.name}`);
    files[path] = made.html; words[b.name] = made.words; order.push(path);
    boards[path] = { x, y, w, h, title: b.title, page, is_interactive: true, radius: w > 600 && h > 600 ? 24 : 36 };
    notes[`note-${b.name}`] = { x: x + w + 24, y, w: NOTE, text: b.note, fill: 'blue', size: 's', page };
    x += w + 24 + NOTE + GAP; tall = Math.max(tall, h); i++;
  }
}
// What must hold for every board: each text in both languages, each link to a board that exists, nothing left of a template.
if (missing.size) { console.log([...missing].join('\n')); throw new Error(`${missing.size} texts have no Cantonese in words.mjs`); }
const wrong = [];
for (const [f, html] of Object.entries(files)) {
  for (const [, to] of html.matchAll(/href="([^"#]+\.dc\.html)"/g)) if (!files[to]) wrong.push(`${f} leads to ${to}, which is not there`);
  for (const [, to] of html.matchAll(/"go":"(\w+)"/g)) if (!files[`${to}.dc.html`]) wrong.push(`${f} opens ${to}, which is not there`);
  for (const [, to] of html.matchAll(/"to":"(\w+)"/g)) if (!files[`${to}.dc.html`]) wrong.push(`${f} leads to ${to}, which is not there`);
  if (/undefined|NaN|\[object/.test(html.replace(/=== undefined/g, ''))) wrong.push(`${f} holds a value that is missing`);
  if (/\u2014/.test(html)) wrong.push(`${f} holds a long dash`);
}
if (wrong.length) throw new Error(wrong.join('\n'));
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.dc.html') && !files[f]) rmSync(new URL(f, out));
for (const [f, html] of Object.entries(files)) writeFileSync(new URL(f, out), html);
writeFileSync(new URL('canvas.json', out), `${JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: '2027-01-01T12:00:00.000Z' }, title: 'Material Storage on a phone', launch: { view: 'canvas', page: 'start' }, pages: PAGES.map(([id, name]) => ({ id, name })), boards, order, notes, designSystems: [] }, null, 2)}\n`);
writeFileSync(new URL('./HANDOFF.md', import.meta.url), handoff(PAGES, words));
console.log(`${order.length} boards on ${PAGES.length} pages, ${Object.keys(notes).length} notes, ${new Set(Object.values(words).flat()).size} texts in two languages`);
