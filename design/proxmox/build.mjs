// Writes the boards of the Proxmox manager: node design/proxmox/build.mjs. One board on each page.
// OUT is another place to write them; WORDS is a module whose `words` rewrites every visible text.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { board } from './kit.mjs';
// FROM is another folder with boards that use the same pieces, such as design/shell.
const here = (f) => new URL(f, process.env.FROM ? pathToFileURL(`${process.env.FROM}/`) : import.meta.url), { default: boards } = await import(here('./boards.mjs')), { TITLE, FIRST = 'Main' } = await import(here('./notes.mjs')), out = process.env.OUT ? pathToFileURL(`${process.env.OUT}/`) : here('./boards/'); mkdirSync(out, { recursive: true });
const { words } = await import(process.env.WORDS ? pathToFileURL(process.env.WORDS) : here('./notes.mjs'));
const heights = existsSync(here('./heights.json')) ? JSON.parse(readFileSync(here('./heights.json'), 'utf8')) : {};
/** Rewrites what people read: text between tags, labels, and the choices that the lists open with. */
const said = (html) => {
  const end = html.indexOf('</helmet>'), at = html.indexOf('<script type="text/x-dc"'), tell = (t) => (/[A-Za-z]/.test(t) && !/^\s*\{\{.*\}\}\s*$/.test(t) ? t.replace(/(\{\{.*?\}\})|([^{]+|\{)/g, (m, hole) => hole ?? words(m)) : t);
  const kept = [], body = html.slice(end, at).replace(/<pre[\s\S]*?<\/pre>|<div class="scrn"[\s\S]*?<\/div>|<span class="mono">[^<]*<\/span>/g, (m) => `\u0001${kept.push(m) - 1}\u0002`).replace(/>([^<]+)</g, (_m, t) => `>${tell(t)}<`).replace(/ (aria-label|placeholder)="([^"{]+)"/g, (_m, a, t) => ` ${a}="${tell(t)}"`).replace(/\u0001(\d+)\u0002/g, (_m, i) => kept[i]); // what a server wrote stays as it is
  const script = html.slice(at).replace(/^ctl = (\[.*\]);$/m, (_m, j) => { const l = JSON.parse(j); for (const c of l) { if (c.k === 'dd') { c.o = c.o.map(([a, b]) => [tell(a), tell(b)]); c.d = tell(c.d); } if (c.k === 'find') c.of = c.of.map(tell); } return `ctl = ${JSON.stringify(l).replace(/<\//g, '<\\/')};`; });
  return html.slice(0, end) + body + script;
};
/** A link to a screen of another canvas opens the first one here. */
const near = (html) => html.replace(/href="(\w+)\.dc\.html"/g, (m, id) => (boards[id] ? m : `href="${FIRST}.dc.html"`));
const all = {}, order = [], notes = {}, pages = [];
for (const [id, b] of Object.entries(boards)) {
  const w = b.w ?? 1440, h = Math.max(b.phone ? b.h : heights[id] ?? b.h ?? 1000, 200), name = words(b.name), file = `${id}.dc.html`;
  writeFileSync(new URL(file, out), said(near(board({ title: name, w, h, body: b.main, phone: !!b.phone, ...(b.look ?? {}) }))));
  all[file] = { x: 0, y: 0, w, h, title: name, page: id, is_interactive: true, ...(b.phone ? {} : { expand: 'fill' }) }; order.push(file); pages.push({ id, name });
  notes[`n-${id}`] = { x: w + 80, y: 0, w: 380, text: words(b.note), page: id, fill: 'blue', size: 'm' };
}
if (pages.length > 40) throw new Error(`${pages.length} pages; a canvas holds 40.`);
writeFileSync(new URL('canvas.json', out), `${JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: '2027-01-01T18:30:00Z' }, title: words(TITLE), launch: { view: 'canvas', page: FIRST }, pages, boards: all, order, notes, designSystems: [] }, null, 1)}\n`);
console.log(`${order.length} boards written.`);
