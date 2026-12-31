// Small helpers the boards are written with. Every control works: lists open with a search and a
// regular-expression switch, switches switch, choices choose.
import { readFileSync } from 'node:fs';
import { kitchenCss } from '../share/food.mjs';
const { icons, shapes } = JSON.parse(readFileSync(new URL('./icons.json', import.meta.url), 'utf8'));
const css = readFileSync(new URL('./material.css', import.meta.url), 'utf8').trim() + '\n' + readFileSync(new URL('./storage.css', import.meta.url), 'utf8').trim() + '\n' + kitchenCss;
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const ic = (name, size = 22, style = '') => {
  if (!icons[name]) throw new Error(`No icon named ${name}`);
  const d = [].concat(icons[name])[0];
  return `<svg width="${size}" height="${size}" viewBox="0 -960 960 960" aria-hidden="true" class="ic"${style ? ` style="${style}"` : ''}><path d="${d}"></path></svg>`;
};
export const shape = (name) => shapes[name];
export const logo = (size = 32) => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="8" width="42" height="34" rx="11" style="fill: var(--p)"></rect><path d="M3 21h42" style="stroke: var(--onp)" stroke-width="3" opacity=".35"></path><circle cx="24" cy="26" r="5.500" style="fill: var(--onp)"></circle><path d="M21.500 29h5l1.500 8h-8z" style="fill: var(--onp)"></path></svg>`;

let ctl = [];
const reg = (c) => { c.id = `k${ctl.length}`; ctl.push(c); return `c.${c.id}`; };
export const dd = (label, options, picked = options[0][0] ?? options[0], width = '', icon = '') => {
  const o = options.map((x) => (Array.isArray(x) ? x : [x, ''])), k = reg({ k: 'dd', d: picked, o });
  return `<div class="dd"${width ? ` style="width: ${width}; flex: none"` : ''}><button class="{{${k}.bc}}" aria-haspopup="listbox" aria-expanded="{{${k}.open}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}">${icon ? ic(icon, 20) : ''}<span class="ddv">{{${k}.val}}</span>${ic('chev', 18)}</button><sc-if value="{{${k}.open}}" hint-placeholder-val="{{ false }}"><div class="ddp"><div class="dds">${ic('search', 18)}<input aria-label="Search ${esc(label)}" placeholder="Search" value="{{${k}.q}}" onChange="{{${k}.onq}}"><button class="{{${k}.rc}}" aria-pressed="{{${k}.rx}}" aria-label="Use a regular expression" onClick="{{${k}.rt}}">.*</button></div><div class="ddh">{{${k}.hint}}</div><div class="ddl" role="listbox" aria-label="${esc(label)}"><sc-for list="{{${k}.opts}}" as="o" hint-placeholder-count="4"><button role="option" class="{{o.cls}}" aria-selected="{{o.sel}}" onClick="{{o.tap}}"><span>{{o.t}}</span><sc-if value="{{o.has}}" hint-placeholder-val="{{ false }}"><small>{{o.s}}</small></sc-if></button></sc-for></div></div></sc-if></div>`;
};
export const sw = (label, on = true) => { const k = reg({ k: 'sw', d: on }); return `<button class="{{${k}.sw}}" role="switch" aria-checked="{{${k}.on}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}"><i></i></button>`; };
export const rx = (label) => { const k = reg({ k: 'sw', d: false }); return `<button class="{{${k}.rx}}" aria-pressed="{{${k}.on}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}">.*</button>`; };
export const seg = (label, names, at = 0) => { const k = reg({ k: 'seg', d: at, n: names.length }); return `<div class="seg" role="group" aria-label="${esc(label)}">${names.map((n, i) => { const [t, icon] = [].concat(n); return `<button class="{{${k}.i${i}.cls}}" aria-pressed="{{${k}.i${i}.on}}"${t ? '' : ` aria-label="${esc(icon)}"`} onClick="{{${k}.i${i}.tap}}">${icon ? ic(icon, 19) : ''}${t ? `<span>${t}</span>` : ''}</button>`; }).join('')}</div>`; };
export const tx = (label, value, { icon = '', type = 'text', after = '', hint = '' } = {}) => { const k = reg({ k: 'tx', d: value }), id = `f-${k.slice(2)}`; return `<div class="fld"><label class="lb" for="${id}">${label}</label><div class="in">${icon ? ic(icon, 20) : ''}<input id="${id}" type="${type}" value="{{${k}.val}}" onChange="{{${k}.set}}">${after}</div>${hint ? `<div class="sm mut">${hint}</div>` : ''}</div>`; };
export const btn = (text, kind = 'p', icon = '', more = '') => `<button class="btn ${kind}"${more ? ` ${more}` : ''}>${icon ? ic(icon, 19) : ''}${text}</button>`;
export const link = (text, to, kind = 'p', icon = '') => `<a class="btn ${kind}" href="${to}.dc.html">${icon ? ic(icon, 19) : ''}${text}</a>`;
export const ib = (label, icon, size = 22) => `<button class="ib" aria-label="${esc(label)}">${ic(icon, size)}</button>`;
export const bar = (pct, live = false) => (live ? `<div class="pb live" style="--v: ${pct}%"><i style="width: ${pct}%"><svg width="2000" height="14" viewBox="0 0 2000 14" aria-hidden="true"><path d="M0 7${' q9 -6 18 0 t18 0'.repeat(56)}"></path></svg></i></div>` : `<div class="pb"><i style="width: ${pct}%"></i></div>`);

export function board({ title, w, h, accent = 'daylight', dark = false, plain = false, body, phone = false }) {
  const html = body(), props = { dark: { editor: 'boolean', default: dark, section: 'Look' }, accent: { editor: 'enum', options: ['daylight', 'marigold', 'jade', 'coral', 'sky'], default: accent, section: 'Look' }, glass: { editor: 'boolean', default: true, section: 'Look' }, $preview: { width: w, height: h } };
  const out = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wdth,wght,ROND@6..144,25..151,1..1000,0..100&amp;family=Google+Sans+Code:wght@400..700&amp;family=Noto+Sans+HK:wght@400..700&amp;display=swap">
<style>
body{margin:0}
${css}
</style>
</helmet>
<div class="{{root}}${phone ? ' phone' : ''}${plain ? ' plain' : ''}"${phone ? ` style="width: ${w}px; height: ${h}px"` : ''}>${html}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props)}'>
class Component extends DCLogic {
ctl = ${JSON.stringify(ctl)};
constructor(...a) { super(...a); const v = {}; this.ctl.forEach((k) => { v[k.id] = k.d; }); this.state = { v, open: null, q: {}, r: {} }; }
put(id, val) { this.setState({ v: { ...this.state.v, [id]: val } }); }
renderVals() {
const S = this.state, c = {}, p = this.props;
this.ctl.forEach((k) => { const v = S.v[k.id], on = !!v; let m;
if (k.k === 'sw') m = { on, sw: 'sw' + (on ? ' on' : ''), rx: 'rx' + (on ? ' on' : ''), tap: () => this.put(k.id, !on) };
if (k.k === 'tx') m = { val: v, set: (e) => this.put(k.id, e.target.value) };
if (k.k === 'seg') { m = {}; for (let i = 0; i < k.n; i++) m['i' + i] = { on: v === i, cls: 'sg' + (v === i ? ' on' : ''), tap: () => this.put(k.id, i) }; }
if (k.k === 'dd') { const open = S.open === k.id, q = S.q[k.id] || '', rx = !!S.r[k.id]; let bad = false, f = () => true;
if (q) { if (rx) { try { const R = new RegExp(q, 'i'); f = (o) => R.test(o[0] + ' ' + o[1]); } catch (e) { bad = true; } } else f = (o) => (o[0] + ' ' + o[1]).toLowerCase().includes(q.toLowerCase()); }
const list = k.o.filter(f);
m = { open, val: v, q, rx, bc: 'ddb' + (open ? ' op' : ''), rc: 'rx' + (rx ? ' on' : ''), hint: bad ? 'That pattern is not valid yet' : (list.length ? list.length + (list.length === 1 ? ' choice' : ' choices') + (rx ? ', regex on' : '') : 'Nothing matches'),
tap: () => this.setState({ open: open ? null : k.id }), onq: (e) => this.setState({ q: { ...S.q, [k.id]: e.target.value } }), rt: () => this.setState({ r: { ...S.r, [k.id]: !rx } }),
opts: list.map((o) => ({ t: o[0], s: o[1], has: !!o[1], sel: o[0] === v, cls: 'op1' + (o[0] === v ? ' on' : ''), tap: () => this.setState({ v: { ...S.v, [k.id]: o[0] }, open: null }) })) }; }
c[k.id] = m; });
const root = 'app ' + (p.accent || '${accent}') + ((p.dark ?? ${dark}) ? '' : ' light') + (p.glass === false ? ' off' : '');
return { root, c };
}
}
</script>
</body>
</html>
`;
  ctl = [];
  return out;
}
