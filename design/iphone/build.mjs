// Writes the iPhone screens: node design/iphone/build.mjs. One screen per page of the canvas.
// OUT=<folder> writes another copy, and NOTES=<file> gives it other words around the screens.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { board, nav } from './kit.mjs';
import * as s from './screens.mjs';
import * as live from './main.mjs';
import { qr } from '../../ui/src/personal/qr.ts';
const { NOTES, TITLE } = await import(process.env.NOTES ? pathToFileURL(process.env.NOTES) : './notes.mjs');
const out = process.env.OUT ? pathToFileURL(`${process.env.OUT}/`) : new URL('./boards/', import.meta.url); mkdirSync(out, { recursive: true });
const code = qr('https://example.org/s/8Kf2#a-key-that-is-only-an-example');
const code1 = `<svg viewBox="0 0 ${code.length} ${code.length}" width="176" height="176" role="img" aria-label="Code to scan"><path d="${code.map((r, y) => [...r].map((v, x) => (v ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('')}" fill="#121318"></path></svg>`;
const S = {
  Main: { ...live, interactive: true },
  Home: { body: s.home() + nav(0) }, Files: { body: s.files() + nav(1) }, Grid: { body: s.grid() + nav(1) }, Folder: { body: s.folder() + nav(1) }, Swipes: { body: s.swipes() + s.undo('Old phone.7z went to the bin') + nav(1) },
  Hold: { body: s.files() + nav(1) + s.holdMenu() }, Menu: { body: s.folder() + nav(1) + s.menu() }, Picking: { body: s.picking() + s.pickBar() }, Filter: { body: s.files() + nav(1) + s.filter() },
  View: { body: s.viewer() }, Details: { body: s.viewer() + s.details() }, Add: { body: s.folder() + nav(1) + s.add() }, Adding: { body: s.adding() }, Account: { body: s.home() + nav(0) + s.account() },
  Share: { body: s.folder() + nav(1) + s.share() }, ShareReady: { body: s.folder() + nav(1) + s.shareDone(code1) }, Shared: { body: s.sharedPage() + nav(3) },
  Photos: { body: s.photos() + nav(2) }, PhotosMonth: { body: s.photos() + s.scrub() + nav(2) }, PhotosPick: { body: s.photosPick() + s.pickBar() }, Search: { body: s.searchPage() },
  More: { body: s.morePage().replace('class="pg"', 'class="pg" style="overflow: visible; padding-bottom: 20px"'), h: 2160 }, Pages: { body: s.pages() }, Settings: { body: s.settings() + nav(4) }, Look: { body: s.look() + nav(4) }, Duck: { body: s.duck() + nav(4) },
  Tools: { body: s.toolsPage() + nav(4) }, Tool: { body: s.web() + nav(4) }, Places: { body: s.places() + nav(4) }, Bin: { body: s.bin() + nav(4) }, Notices: { body: s.notices() + nav(0) },
  LiveFiles: { body: s.liveFiles() }, LiveShare: { body: s.liveShare() }, Island: { body: s.island() }, Codex: { body: s.codex() }, LiveSettings: { body: s.liveAsk() + nav(4) },
  Locked: { body: s.locked() }, Start: { body: s.start() }, HomeLight: { body: s.home() + nav(0), dark: false }
};
const boards = {}, notes = {}, pages = [];
for (const [k, o] of Object.entries(S)) {
  if (Object.keys(S).length > 40) throw new Error('A canvas has 40 pages at most');
  if (!NOTES[k]) throw new Error(`No words for ${k}`);
  const [name, text] = NOTES[k], h = o.h ?? 844;
  writeFileSync(new URL(`${k}.dc.html`, out), board({ title: name, ...o, h }));
  pages.push({ id: k, name }); boards[`${k}.dc.html`] = { x: 0, y: 0, w: 390, h, title: name, page: k, radius: 46, ...(o.interactive ? { is_interactive: true } : {}) };
  notes[`n-${k}`] = { x: 450, y: 0, w: 380, text, page: k, size: 'm', fill: 'blue' };
}
writeFileSync(new URL(process.env.OUT ? 'canvas.json' : '../canvas.json', out), `${JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: '2027-01-01T18:00:00Z' }, title: TITLE, launch: { view: 'canvas', page: 'Main' }, pages, boards, order: Object.keys(boards), notes, designSystems: [] }, null, 1)}\n`);
console.log(`${Object.keys(S).length} screens`);
