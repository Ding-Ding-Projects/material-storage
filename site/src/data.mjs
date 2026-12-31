// What the page needs from the rest of the repository: the roadmap and the designs.
import { readFileSync } from 'node:fs';
import { GROUPS } from './strings.mjs';
import { first, join } from './both.js';
const root = new URL('../../', import.meta.url), read = (p) => readFileSync(new URL(p, root), 'utf8');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function road() {
  const out = []; for (const l of read('ROADMAP.md').split('\n')) { const h = /^## (.+)/.exec(l), i = /^- \[([ x])\] (.+)/i.exec(l); if (h) out.push({ name: h[1].trim(), items: [] }); else if (i && out.length) out.at(-1).items.push({ done: i[1] !== ' ', t: i[2].replace(/ \(`[^`]*`\)/g, '').replace(/`/g, '').trim() }); }
  const g = out.filter((x) => x.items.length); if (!g.length) throw new Error('ROADMAP.md has no list the page can read.'); return g;
}
// The chip on each box to try follows the roadmap. A line that is reworded beyond these patterns counts as not built.
const RULES = { lock: /^locking/i, copies: [/^each of them for real/i, /several storage places/i], size: [/^each of them for real/i, /^github/i], drive: /drive letter|explorer and drive/i, export: /^export/i, recovery: /^recovery key/i, share: [/^each of them for real/i, /shared links/i], account: [/^firebase, for real/i, /^firebase, with/i], fire: /^firebase, for real/i, radicle: /^radicle/i, own: /^a host people run/i, docker: [/^each of them for real/i, /^docker hub/i], web: /^web version/i, phones: /^android/i };
export function states(r = road()) {
  const all = r.flatMap((g) => g.items), screens = all.find((i) => /\bexplorer\b/i.test(i.t))?.done, hidden = ['export', 'recovery', 'share'];
  return Object.fromEntries(Object.entries(RULES).map(([k, re]) => { const l = [re].flat().map((r) => all.find((i) => r.test(i.t))), x = l.find((i) => i?.done) || l.find(Boolean); if (!x) console.warn(`No line of ROADMAP.md fits "${k}".`); return [k, x?.done ? (k === 'copies' && !/^each/i.test(x.t) || (k === 'share' && !/^each/i.test(x.t)) || (['docker', 'size'].includes(k) && !/^each/i.test(x.t)) || /stand-in|memory|emulator/i.test(x.t) ? 'partly' : hidden.includes(k) && !screens ? 'behind' : 'works') : 'planned']; }));
}
const ICON = { app: 'folder', phone: 'phone', page: 'globe' };
export function list(lang, page = []) {
  const c = JSON.parse(read('design/canvas.json')), out = [];
  for (const p of c.pages) { const file = Object.keys(c.boards).find((k) => c.boards[k].page === p.id), b = c.boards[file], gid = b.w < 600 ? 'phone' : 'app', n = p.name.replace(/^Phone: /, ''); out.push({ id: 'app/' + file.replace('.dc.html', ''), file, gid, file2: slug(p.name) || slug(p.id), t: n[0].toUpperCase() + n.slice(1), w: b.w, h: b.h }); }
  for (const b of page) out.push({ id: 'page/' + b.id, gid: 'page', file2: slug('landing page ' + b.name.en), t: lang === 'both' ? join(b.name.en, b.name.yue) : b.name[lang], w: b.w, h: b.h });
  for (const d of out) { d.g = GROUPS[d.gid][lang]; d.icon = ICON[d.gid]; d.search = `${d.t} ${d.g} ${d.id.split('/')[1]}`; }
  return { list: out, groups: Object.keys(GROUPS).map((id) => ({ id, t: GROUPS[id][lang], n: out.filter((d) => d.gid === id).length })).filter((g) => g.n) };
}
export { pick } from './releases.js';
