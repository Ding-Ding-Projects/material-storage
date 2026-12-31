// The small kit the Material Docs boards are written with. The look comes from ../material.css and ../storage.css;
// docs.css adds what an editor needs. Every control registers what it needs at run time and answers with a path such as c.k3.
import { readFileSync } from 'node:fs';
import { ICONS } from './icons.mjs';
import { WORDS } from './words.mjs';
const text = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').trim();
const css = `${text('../material.css')}\n${text('../storage.css')}\n${text('./docs.css')}`;
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const ic = (name, size = 22, style = '') => {
  if (!ICONS[name]) throw new Error(`No icon named ${name}`);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" class="si"${style ? ` style="${style}"` : ''}><path d="${ICONS[name]}"></path></svg>`;
};

// ---- Words: every text of a screen is in words.mjs once, in English and Cantonese ----
export const missing = new Set(); let used = new Set();
/** A text of the app, by its English. A text without Cantonese stops the build. */
export const t = (en) => { if (!WORDS.has(en)) missing.add(en); used.add(en); return process.env.SHOW === 'yue' ? WORDS.get(en) ?? en : en; };

// ---- Controls ----
let ctl = [], fields = 0;
export const reg = (c) => { c.id = `k${ctl.length}`; ctl.push(c); return `c.${c.id}`; };
export const when = (path, html) => `<sc-if value="{{${path}}}" hint-placeholder-val="{{ false }}">${html}</sc-if>`;
export const flag = (on = false) => reg({ k: 'sw', d: on });
export const pick = (n, at = 0) => reg({ k: 'seg', d: at, n });
export const pop = (open = false) => reg({ k: 'pop', open });
export const typed = (v = '') => reg({ k: 'tx', d: v });
export const num = (d, min = 0, max = 100, step = 1) => reg({ k: 'rg', d, min, max, step });
/** Sets several controls with one press: [[path, value]]. */
export const multi = (...of) => reg({ k: 'multi', of: of.map(([k, v]) => [k.slice(2), v]) });
export const sw = (label, on = true, key) => { const k = key ?? flag(on); return `<button class="{{${k}.sw}}" role="switch" aria-checked="{{${k}.on}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}"><i></i></button>`; };
export const rx = () => { const k = flag(false); return `<button class="{{${k}.rx}}" aria-pressed="{{${k}.on}}" aria-label="${esc(t('Use a regular expression'))}" onClick="{{${k}.tap}}">.*</button>`; };
export const seg = (label, names, at = 0, key, cls = '') => { const k = key ?? pick(names.length, at); return `<div class="seg ${cls}" role="group" aria-label="${esc(label)}">${names.map((n, i) => { const [s, icon, only] = [].concat(n); return `<button class="{{${k}.i${i}.cls}}" aria-pressed="{{${k}.i${i}.on}}"${only ? ` aria-label="${esc(s)}" title="${esc(s)}"` : ''} onClick="{{${k}.i${i}.tap}}">${icon ? ic(icon, 19) : ''}${only ? '' : `<span>${s}</span>`}</button>`; }).join('')}</div>`; };
export const dd = (label, options, picked, { w = '', icon = '', up = false, right = false, key } = {}) => {
  const o = options.map((x) => (Array.isArray(x) ? x : [x, ''])), k = key ?? reg({ k: 'dd', d: picked ?? o[0][0], o }), s = t('Search');
  return `<div class="dd" data-keep="1"${w ? ` style="width: ${w}; flex: none"` : ''}><button class="{{${k}.bc}}" aria-haspopup="listbox" aria-expanded="{{${k}.open}}" aria-label="${esc(label)}" title="${esc(label)}" onClick="{{${k}.tap}}">${icon ? ic(icon, 20) : ''}<span class="ddv">{{${k}.val}}</span>${ic('chev', 18)}</button>${when(`${k}.open`, `<div class="ddp${up ? ' up' : ''}${right ? ' rt' : ''}"><div class="dds">${ic('search', 18)}<input aria-label="${s}: ${esc(label)}" placeholder="${s}" value="{{${k}.q}}" onChange="{{${k}.onq}}"><button class="{{${k}.rc}}" aria-pressed="{{${k}.rx}}" aria-label="${esc(t('Use a regular expression'))}" onClick="{{${k}.rt}}">.*</button></div><div class="ddl" role="listbox" aria-label="${esc(label)}"><sc-for list="{{${k}.opts}}" as="o" hint-placeholder-count="4"><button role="option" class="{{o.cls}}" aria-selected="{{o.sel}}" onClick="{{o.tap}}"><span>{{o.t}}</span><sc-if value="{{o.has}}" hint-placeholder-val="{{ false }}"><small>{{o.s}}</small></sc-if></button></sc-for></div>${when(`${k}.none`, `<p class="sm mut" style="padding: 4px 16px 8px" role="status">${t('Nothing matches')}</p>`)}</div>`)}</div>`;
};
export const field = (label, value, { icon = '', after = '', key, ph = '', area = 0, bare = false } = {}) => { const k = key ?? typed(value), id = `f${fields++}`, a = `id="${id}" value="{{${k}.val}}" onChange="{{${k}.set}}"${ph ? ` placeholder="${esc(ph)}"` : ''}`; return `<div class="fld"${bare ? ' style="flex: 1"' : ''}><label class="${bare ? 'xhide' : 'lb'}" for="${id}">${label}</label><div class="in">${icon ? ic(icon, 20) : ''}${area ? `<textarea rows="${area}" ${a}></textarea>` : `<input type="text" ${a}>`}${after}</div></div>`; };
export const range = (label, k, unit = '') => { const c = ctl.find((x) => `c.${x.id}` === k); return `<div class="rg"><div class="row sb"><span class="lb">${label}</span><b class="mono">{{${k}.val}}${unit}</b></div><div class="xrg"><i style="width: {{${k}.pct}}"></i><input type="range" min="${c.min}" max="${c.max}" step="${c.step}" aria-label="${esc(label)}" value="{{${k}.val}}" onChange="{{${k}.set}}"></div></div>`; };

// ---- Pieces ----
export const btn = (s, kind = 'p', icon = '', more = '') => `<button class="btn ${kind}"${more ? ` ${more}` : ''}>${icon ? ic(icon, 19) : ''}${s}</button>`;
export const tapb = (path, s, kind = 'p', icon = '') => btn(s, kind, icon, `onClick="{{${path}}}"`);
export const link = (s, to, kind = 'p', icon = '') => `<a class="btn ${kind}" href="${to}.dc.html">${icon ? ic(icon, 19) : ''}${s}</a>`;
export const ib = (label, icon, size = 22, more = '', cls = '') => `<button class="ib${cls ? ` ${cls}` : ''}" aria-label="${esc(label)}" title="${esc(label)}"${more ? ` ${more}` : ''}>${ic(icon, size)}</button>`;
export const iba = (label, icon, to) => `<a class="ib" aria-label="${esc(label)}" title="${esc(label)}" href="${to}.dc.html">${ic(icon, 22)}</a>`;
export const tag = (s, tone = '', icon = '') => `<span class="tg ${tone}">${icon ? ic(icon, 15) : ''}${s}</span>`;
export const logo = (size = 30) => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" style="flex: none"><rect x="3" y="8" width="42" height="34" rx="11" style="fill: var(--p)"></rect><path d="M3 21h42" style="stroke: var(--onp)" stroke-width="3" opacity=".35"></path><circle cx="24" cy="26" r="5.500" style="fill: var(--onp)"></circle><path d="M21.500 29h5l1.500 8h-8z" style="fill: var(--onp)"></path></svg>`;
export const KIND = { doc: ['doc', 'var(--c1)'], sheet: ['sheet', 'var(--c2)'], slides: ['slides', 'var(--c3)'] };
export const kind = (k, size = 20) => ic(KIND[k][0], size, `color: ${KIND[k][1]}`);
export const tile = (k, size = 40) => `<span class="xtile" style="width: ${size}px; height: ${size}px; --k: ${KIND[k][1]}">${ic(KIND[k][0], Math.round(size * .55))}</span>`;
export const wave = (w) => `<div class="xwv" role="progressbar" aria-label="${esc(t('Progress'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="{{s.n}}"><i style="width: ${w}"><svg width="2000" height="14" viewBox="0 0 2000 14" aria-hidden="true"><path d="M0 7${' q9 -6 18 0 t18 0'.repeat(56)}"></path></svg></i></div>`;
export const hill = (a = '#8fb7ff', b = '#2155cd', c = '#ffdb98', d = '#0b2a6b', alt = '') => `<svg viewBox="0 0 200 112" preserveAspectRatio="xMidYMax slice" ${alt ? `role="img" aria-label="${esc(alt)}"` : 'aria-hidden="true"'}><rect width="200" height="112" fill="${a}"></rect><circle cx="148" cy="34" r="14" fill="${c}"></circle><path d="M0 90 48 46l34 30 30-24 88 50v10H0z" fill="${b}"></path><path d="M0 98c50-16 120-12 200 0v14H0z" fill="${d}"></path><path d="M66 95h26l-4 6H70zM78 78v16M78 80l10 12H78z" fill="#ffffff" stroke="#ffffff" stroke-width="1"></path></svg>`;

// ---- Menus: everyday actions on top, the rest in named groups that fold ----
/** list: [icon, text, keys, more]; groups: [icon, name, list, open]. A search looks through everything, folded or not. */
export const menu = (label, list, groups, { style = '', find = true, cls = '' } = {}) => {
  const all = [...list.map((x) => [x[1], '']), ...groups.flatMap(([, n, l]) => l.map((x) => [x[1], n]))], k = reg({ k: 'menu', of: all, g: groups.map(([, , l, open]) => ({ n: l.length, open: !!open })), top: list.length }), s = t('Search this menu');
  let i = 0; const one = ([icon, name, keys = '', more = '']) => when(`${k}.m${i++}`, `<button role="menuitem" class="xmi${more === 'off' ? ' off' : ''}${more === 'bad' ? ' bad' : ''}"${more === 'off' ? ' aria-disabled="true"' : ''}>${ic(icon, 20)}<span class="f1">${name}</span>${keys ? `<kbd>${keys}</kbd>` : ''}</button>`);
  const top = list.map(one).join('');
  return `<div class="xmu ${cls}" role="menu" aria-label="${esc(label)}" data-keep="1"${style ? ` style="${style}"` : ''}>${find ? `<div class="dds">${ic('search', 18)}<input aria-label="${s}" placeholder="${s}" value="{{${k}.q}}" onChange="{{${k}.set}}"><button class="{{${k}.rc}}" aria-pressed="{{${k}.rx}}" aria-label="${esc(t('Use a regular expression'))}" onClick="{{${k}.rt}}">.*</button></div>` : ''}<div class="xml">${top}${groups.length ? when(`${k}.line`, '<hr>') : ''}${groups.map(([icon, name, l], g) => when(`${k}.g${g}.show`, `<button role="menuitem" class="xmi grp" aria-expanded="{{${k}.g${g}.open}}" onClick="{{${k}.g${g}.tap}}">${ic(icon, 20)}<span class="f1">${name}</span><span class="sm mut">${l.length}</span><span class="{{${k}.g${g}.turn}}">${ic('chev', 18)}</span></button>`) + when(`${k}.g${g}.in`, `<div class="xsub" role="group" aria-label="${esc(name)}">${l.map(one).join('')}</div>`)).join('')}${when(`${k}.none`, `<p class="sm mut" style="padding: 10px 14px" role="status">${t('Nothing matches')}</p>`)}</div></div>`;
};

// ---- Tools: written once, drawn as a row on a computer and as a sheet of tiles on a phone ----
/** One tool: { l: text, i: icon, k: on/off path, act: path, wide: with its words, dd: [options, picked, width], seg: [[text, icon]…], html }. */
const tool = (x) => {
  if (x.html) return x.html;
  if (x.dd) return dd(x.l, x.dd[0], x.dd[1], { w: x.dd[2], icon: x.i ?? '', key: x.key });
  if (x.seg) return seg(x.l, x.seg.map(([a, b]) => [a, b, !x.wide]), x.at ?? 0, x.key, 'xsg');
  if (x.sw) return `<label class="xlab">${ic(x.i, 20)}<span>${x.l}</span>${sw(x.l, false, x.sw)}</label>`;
  return `<button class="${x.k ? `{{${x.k}.tl}}` : 'xi'}${x.wide ? ' wide' : ''}"${x.k ? ` aria-pressed="{{${x.k}.on}}"` : ''} aria-label="${esc(x.l)}" title="${esc(x.l)}"${x.k ? ` onClick="{{${x.k}.tap}}"` : x.act ? ` onClick="{{${x.act}}}"` : ''}>${ic(x.i, 20)}${x.wide ? `<span>${x.l}</span>` : ''}</button>`;
};
export const tools = (label, groups) => `<div class="xb" role="toolbar" aria-label="${esc(label)}">${groups.map((g) => `<div class="xg">${g.map(tool).join('')}</div>`).join('')}</div>`;
export const tiles = (groups) => { const l = groups.flat(), small = l.filter((x) => !x.dd && !x.seg && !x.sw && !x.html), big = l.filter((x) => x.dd || x.seg || x.sw || x.html); return `<div class="col g8">${big.map((x) => `<div class="xln"><span class="lb">${x.l}</span>${x.html ?? (x.sw ? sw(x.l, false, x.sw) : x.dd ? dd(x.l, x.dd[0], x.dd[1], { icon: x.i ?? '', key: x.key }) : seg(x.l, x.seg.map(([a, b]) => [a, b, true]), x.at ?? 0, x.key))}</div>`).join('')}</div>${small.length ? `<div class="xtl">${small.map((x) => `<button class="${x.k ? `{{${x.k}.tile}}` : 'xtb'}"${x.k ? ` aria-pressed="{{${x.k}.on}}" onClick="{{${x.k}.tap}}"` : x.act ? ` onClick="{{${x.act}}}"` : ''}>${ic(x.i, 22)}<span>${x.l}</span></button>`).join('')}</div>` : ''}`; };

// ---- What runs a board ----
const RUN = `constructor(...a) { super(...a); const v = {}, o = {}; let open = null; this.ctl.forEach((k) => { if (k.k === 'menu') { v[k.id] = ''; k.g.forEach((g, i) => { o[k.id + '.' + i] = g.open; }); } else v[k.id] = k.d; if (k.open === true) open = k.id; }); this.state = { v, o, open, q: {}, r: {}, ...this.first() }; this.away = (e) => { if (this.state.open && e.target.closest && !e.target.closest('[data-keep]')) this.setState({ open: null }); }; this.esc = (e) => { if (e.key === 'Escape' && this.state.open) this.setState({ open: null }); }; }
first() { return {}; }
more() { return {}; }
still() { return this.props.motion === false || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); }
put(id, val) { this.setState((s) => ({ v: { ...s.v, [id]: val } })); }
test(q, rx) { if (!q) return () => true; if (rx) { try { const R = new RegExp(q, 'i'); return (s) => R.test(s); } catch (e) { return () => false; } } return (s) => s.toLowerCase().includes(q.toLowerCase()); }
renderVals() {
const S = this.state, c = {}, p = this.props;
this.ctl.forEach((k) => { const v = S.v[k.id], on = !!v, rx = !!S.r[k.id], rxs = { rx, rc: 'rx' + (rx ? ' on' : ''), rt: () => this.setState({ r: { ...S.r, [k.id]: !rx } }) }; let m = {};
if (k.k === 'sw') m = { on, off: !on, sw: 'sw' + (on ? ' on' : ''), rx: 'rx' + (on ? ' on' : ''), on1: 'ch' + (on ? ' on' : ''), tl: 'xi' + (on ? ' on' : ''), tile: 'xtb' + (on ? ' on' : ''), tap: () => this.put(k.id, !on), yes: () => this.put(k.id, true), no: () => this.put(k.id, false) };
if (k.k === 'tx') m = { val: v, has: !!v, set: (e) => this.put(k.id, e.target.value), clr: () => this.put(k.id, '') };
if (k.k === 'rg') m = { val: v, pct: ((v - k.min) / (k.max - k.min)) * 100 + '%', set: (e) => this.put(k.id, Number(e.target.value) || k.min), up: () => this.put(k.id, Math.min(k.max, v + k.step)), dn: () => this.put(k.id, Math.max(k.min, v - k.step)) };
if (k.k === 'seg') for (let i = 0; i < k.n; i++) m['i' + i] = { on: v === i, off: v !== i, cls: 'sg' + (v === i ? ' on' : ''), tab: 'xk' + (v === i ? ' on' : ''), it: 'it' + (v === i ? ' on' : ''), ln: 'xol' + (v === i ? ' on' : ''), dot: 'xdot' + (v === i ? ' on' : ''), th: 'xth' + (v === i ? ' on' : ''), ch: 'ch' + (v === i ? ' on' : ''), box: 'xsel' + (v === i ? ' on' : ''), tap: () => this.put(k.id, i) };
if (k.k === 'pop') { const o = S.open === k.id; m = { open: o, tl: 'xi' + (o ? ' on' : ''), tap: () => this.setState({ open: o ? null : k.id }), no: () => this.setState({ open: null }) }; }
if (k.k === 'multi') m = { tap: () => this.setState((s) => ({ open: null, v: { ...s.v, ...Object.fromEntries(k.of) } })) };
if (k.k === 'menu') { const f = this.test(v, rx); let i = 0, n = 0; const hit = k.of.map(([a]) => f(a)); m = { q: v, set: (e) => this.put(k.id, e.target.value), ...rxs, line: !v }; for (; i < k.top; i++) { m['m' + i] = hit[i]; n += hit[i]; } k.g.forEach((g, j) => { const id = k.id + '.' + j, o = S.o[id]; let any = 0; for (let x = 0; x < g.n; x++, i++) { m['m' + i] = hit[i]; any += hit[i]; } n += any; m['g' + j] = { open: !!(v ? any : o), show: !v || any > 0, in: v ? any > 0 : o, turn: 'xturn' + ((v ? any : o) ? ' on' : ''), tap: () => this.setState({ o: { ...S.o, [id]: !o } }) }; }); m.none = n === 0; }
if (k.k === 'dd') { const o = S.open === k.id, q = S.q[k.id] || '', f = this.test(q, rx), l = k.o.filter((x) => f(x[0] + ' ' + x[1])); m = { ...rxs, open: o, val: v, q, none: !l.length, bc: 'ddb' + (o ? ' op' : ''), tap: () => this.setState({ open: o ? null : k.id }), onq: (e) => this.setState({ q: { ...S.q, [k.id]: e.target.value } }), opts: l.map((x) => ({ t: x[0], s: x[1], has: !!x[1], sel: x[0] === v, cls: 'op1' + (x[0] === v ? ' on' : ''), tap: () => this.setState({ v: { ...S.v, [k.id]: x[0] }, open: null }) })) }; }
c[k.id] = m; });
const hex = String(p.accent || '#2d6cff').toLowerCase(), known = { '#2d6cff': 'daylight', '#e9ac00': 'marigold', '#00b692': 'jade', '#f38061': 'coral', '#4ca7f0': 'sky' }[hex];
return { c, seed: hex, away: this.away, esc: this.esc, root: 'app ' + (known || 'daylight own') + ((p.dark ?? true) ? '' : ' light') + (p.motion === false ? ' still' : '') + CLS, s: this.more(S, c) };
}`;

export function board({ title, w, h, body, phone = false, cls = '' }) {
  ctl = []; fields = 0; used = new Set();
  const made = body(), html = made.html ?? made, k = JSON.stringify(ctl).replace(/<\//g, '<\\/');
  const props = { accent: { editor: 'color', default: '#2d6cff', options: ['#2d6cff', '#e9ac00', '#00b692', '#f38061'], section: 'Look' }, motion: { editor: 'boolean', default: true, section: 'Look' }, dark: { editor: 'boolean', default: true, section: 'Look' }, $preview: { width: w, height: h } };
  const own = [made.first && `first() { return ${made.first}; }`, made.code, made.more && `more(S, c) { ${made.more} }`].filter(Boolean).join('\n');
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
<div class="{{root}}" style="--seed: {{seed}}${phone ? `; width: ${w}px; height: ${h}px` : ''}" onClick="{{away}}" onKeyDown="{{esc}}">${html}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props)}'>
class Component extends DCLogic {
ctl = ${k};
${RUN.replace('CLS', () => JSON.stringify(` fix${phone ? ' phone' : ''}${cls ? ` ${cls}` : ''}`)).replace(own.includes('first()') ? 'first() { return {}; }\n' : '\u0000', '').replace(own.includes('more(S, c)') ? 'more() { return {}; }\n' : '\u0000', '')}
${own}
}
</script>
</body>
</html>
`;
  return { html: out, words: [...used] };
}
