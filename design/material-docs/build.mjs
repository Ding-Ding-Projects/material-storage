// Writes project/*.dc.html, project/canvas.json and HANDOFF.md from the boards in this folder: node design/material-docs/build.mjs
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { board, missing } from './kit.mjs';
import { START_BOARDS } from './start.mjs';
import { DOCUMENT_BOARDS } from './documents.mjs';
import { SHEET_BOARDS } from './sheets.mjs';
import { SLIDE_BOARDS } from './slides.mjs';
import { MENU_BOARDS } from './menus.mjs';
import { PHONE_BOARDS } from './phone.mjs';
import { STATE_BOARDS } from './states.mjs';
import { handoff } from './handoff.mjs';

const out = new URL('./project/', import.meta.url);
const PAGES = [['start', 'Start and files'], ['documents', 'Documents'], ['sheets', 'Sheets'], ['slides', 'Slides'], ['menus', 'Menus'], ['phone', 'On a phone'], ['states', 'States']];
const ALL = [START_BOARDS, DOCUMENT_BOARDS, SHEET_BOARDS, SLIDE_BOARDS, MENU_BOARDS, PHONE_BOARDS, STATE_BOARDS].flat();
const NOTE = 340, GAP = 80, boards = {}, notes = {}, order = [], words = {}, files = {};
for (const [page, name] of PAGES) {
  const mine = ALL.filter((b) => b.page === page), across = page === 'phone' ? 3 : 2;
  notes[`title-${page}`] = { kind: 'title1', x: 0, y: -300, text: name, maxW: 1400, page };
  let x = 0, y = 0, tall = 0;
  mine.forEach((b, i) => {
    if (i && i % across === 0) { x = 0; y += tall + 120; tall = 0; }
    const made = board(b), path = `${b.id}.dc.html`;
    files[path] = made.html; words[b.id] = made.words; order.push(path);
    boards[path] = { x, y, w: b.w, h: b.h, title: b.title, page, is_interactive: true, ...(b.phone ? { radius: 36 } : { expand: 'fill' }) };
    notes[`note-${b.id}`] = { x: x + b.w + 24, y, w: NOTE, text: b.note, fill: 'blue', size: 's', page };
    x += b.w + 24 + NOTE + GAP; tall = Math.max(tall, b.h);
  });
}
if (missing.size) { console.log([...missing].join('\n')); throw new Error(`${missing.size} texts have no Cantonese in words.mjs`); }
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.dc.html') && !files[f]) rmSync(new URL(f, out));
for (const [f, html] of Object.entries(files)) writeFileSync(new URL(f, out), html);
writeFileSync(new URL('canvas.json', out), `${JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: '2026-12-31T12:00:00.000Z' }, title: 'Material Docs', launch: { view: 'canvas', page: 'start' }, pages: PAGES.map(([id, name]) => ({ id, name })), boards, order, notes, designSystems: [] }, null, 2)}\n`);
writeFileSync(new URL('./HANDOFF.md', import.meta.url), handoff(PAGES, ALL, words));
console.log(`${order.length} boards on ${PAGES.length} pages, ${Object.keys(notes).length} notes`);
