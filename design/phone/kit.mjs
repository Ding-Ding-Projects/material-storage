// The small kit the phone boards are written with. The look comes from ../material.css and ../storage.css, phone.css adds
// what a phone needs. Every control registers what it needs at run time and answers with a path such as c.k3.
import { readFileSync } from 'node:fs';
import { ICONS as DRAWN } from '../material-docs/icons.mjs';
import { WORDS } from './words.mjs';
const text = (f) => readFileSync(new URL(f, import.meta.url), 'utf8').trim(), json = (f) => JSON.parse(text(f));
const css = `${text('../material.css')}\n${text('../storage.css')}\n${text('./phone.css')}`;
const SYMBOLS = { ...json('../features/icons.json'), ...json('../icons.json').icons, ...json('./icons.json') };
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
/** Material Symbols first. The few that are missing there come from the drawn set of Material Docs, by `d:name`. */
export const ic = (name, size = 22, style = '') => {
  const own = name.startsWith('d:'), d = own ? DRAWN[name.slice(2)] : [].concat(SYMBOLS[name])[0];
  if (!d) throw new Error(`No icon named ${name}`);
  return `<svg width="${size}" height="${size}" viewBox="${own ? '0 0 24 24' : '0 -960 960 960'}" aria-hidden="true" class="${own ? 'si' : 'ic'}"${style ? ` style="${style}"` : ''}><path d="${d}"></path></svg>`;
};

// ---- Words: every text of a screen is in words.mjs once, in English and Cantonese ----
export const missing = new Set(); let used = new Map();
/** The key of a text, by its English. A text without Cantonese stops the build. */
export const key = (en) => { if (!WORDS.has(en)) missing.add(en); if (!used.has(en)) used.set(en, `w${used.size}`); return used.get(en); };
/** In the page. */
export const t = (en) => `{{w.${key(en)}}}`;
/** In the code of a board. */
export const j = (en) => `w.${key(en)}`;

// ---- Controls ----
let ctl = [], ids = 0;
export const reg = (c) => { c.id = `k${ctl.length}`; ctl.push(c); return `c.${c.id}`; };
export const when = (path, html) => `<sc-if value="{{${path}}}" hint-placeholder-val="{{ false }}">${html}</sc-if>`;
export const flag = (on = false) => reg({ k: 'sw', d: on });
export const pick = (n, at = 0) => reg({ k: 'seg', d: at, n });
/** A sheet. One is open at a time. */
export const pop = (open = false) => reg({ k: 'pop', open });
export const typed = (v = '') => reg({ k: 'tx', d: v });
/** Says what happened, sets controls, closes the sheet. No Undo unless the app can keep that word: see `undoes`. `go` is a board where the result lies. */
export const does = (en, { set = [], undo = false, open = null, go = '' } = {}) => `${reg({ k: 'does', t: en ? key(en) : '', undo, go, open: open && open.slice(2), set: set.map(([k, v]) => [k.slice(2), v]) })}.tap`;
/** The same for what can really be taken back. The message then offers Undo. */
export const undoes = (en, o = {}) => does(en, { ...o, undo: true });
/** What a search goes through: of(words, html, group) puts a thing behind it. */
export const finder = ({ q = '', rx = false, group } = {}) => {
  const c = { k: 'find', d: q, rx, of: [], g: [], by: group ? group.slice(2) : '' }, k = reg(c);
  return { k, c, of: (words, html, g = 0) => { c.of.push([].concat(words).map((x) => (WORDS.has(x) ? { w: key(x) } : x))); c.g.push(g); return when(`${k}.m${c.of.length - 1}`, html); }, group: (g, html) => when(`${k}.g${g}`, html) };
};

// ---- Small pieces ----
export const on = (path) => ` onClick="{{${path}}}"`;
export const btn = (s, kind = 'p', icon = '', act = '', more = '') => `<button class="btn ${kind}"${act ? on(act) : ''}${more}>${icon ? ic(icon, 20) : ''}<span>${s}</span></button>`;
export const link = (s, to, kind = 'p', icon = '') => `<a class="btn ${kind}" href="${to}.dc.html">${icon ? ic(icon, 20) : ''}<span>${s}</span></a>`;
export const ib = (label, icon, act = '', { size = 24, cls = '', more = '' } = {}) => `<button class="ib ${cls}" aria-label="${label}" data-w="${icon === 'more' ? t('More') : label}" title="${label}"${act ? on(act) : ''}${more}>${ic(icon, size)}</button>`;
export const iba = (label, icon, to, { size = 24, cls = '', dot = '' } = {}) => `<a class="ib ${cls}" aria-label="${label}" data-w="${label}" title="${label}" href="${to}.dc.html">${ic(icon, size)}${dot}</a>`;
export const sw = (label, isOn = true, k = flag(isOn)) => `<button class="swb" role="switch" aria-checked="{{${k}.on}}" aria-label="${label}" onClick="{{${k}.tap}}"><span class="{{${k}.sw}}"><i></i></span></button>`;
export const chip = (s, k, icon = '') => `<button class="{{${k}.chp}}" aria-pressed="{{${k}.on}}"${on(`${k}.tap`)}>${icon ? ic(icon, 18) : ''}<span>${s}</span></button>`;
/** The same as `chip`, tighter, so five or six stand in one row. items: [position, name]. */
export const row1 = (label, items, k) => `<div class="chps tgt" role="group" aria-label="${label}">${items.map(([i, n]) => chip(n, `${k}.i${i}`)).join('')}</div>`;
export const chips = (label, names, k) => `<div class="chps" role="group" aria-label="${label}">${names.map((n, i) => chip(n, `${k}.i${i}`)).join('')}</div>`;
export const seg = (label, names, k) => `<div class="sgs" role="group" aria-label="${label}">${names.map((n, i) => `<button class="{{${k}.i${i}.sgb}}" aria-pressed="{{${k}.i${i}.on}}"${on(`${k}.i${i}.tap`)}><span>${n}</span></button>`).join('')}</div>`;
export const field = (label, k, { icon = '', after = '', type = 'text', hint = '', hold = '' } = {}) => { const id = `f${ids++}`; return `<div class="fld"><label class="lb" for="${id}">${label}</label><div class="in">${icon ? ic(icon, 22) : ''}<input id="${id}" type="${type}" value="{{${k}.val}}" onChange="{{${k}.set}}"${hold ? ` placeholder="${hold}"` : ''}>${after}</div>${hint ? `<p class="s2">${hint}</p>` : ''}</div>`; };
export const bar = (w, tone = '') => `<div class="pbr ${tone}" role="progressbar" aria-label="${t('Progress')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${w}"><i style="width: ${w}%"></i></div>`;
export const logo = (size = 30) => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" style="flex: none"><rect x="3" y="8" width="42" height="34" rx="11" style="fill: var(--p)"></rect><path d="M3 21h42" style="stroke: var(--onp)" stroke-width="3" opacity=".35"></path><circle cx="24" cy="26" r="5.500" style="fill: var(--onp)"></circle><path d="M21.500 29h5l1.500 8h-8z" style="fill: var(--onp)"></path></svg>`;

/** The search field of a page, with the switch for patterns that opens the builder. */
export const search = (label, k, { more = '' } = {}) => `<div class="srch">${ic('search', 22)}<input aria-label="${label}" placeholder="${label}" value="{{${k}.q}}" onChange="{{${k}.set}}">${when(`${k}.has`, ib(t('Clear'), 'close', `${k}.clr`, { size: 20 }))}<button class="{{${k}.rxc}}" aria-pressed="{{${k}.rx}}" aria-label="${t('Search with a pattern')}"${on(`${k}.build`)}><b>.*</b></button>${more}</div>`;
const PIECES = [['Begins with', '^'], ['Ends with', '$'], ['Any letters', '\\w+'], ['Numbers', '\\d+'], ['This or that', '|'], ['Anything between', '.*']];
/** A sheet from the foot. */
export const sheet = (path, title, body, { foot = '', head = '', cls = '', close = true, sub = '' } = {}) => when(`${path}.open`, `<div class="scrm"><button aria-label="${t('Close')}"${on(`${path}.no`)}></button></div><section class="sht ${cls}" role="dialog" aria-modal="true" aria-label="${title}"><span class="grab" aria-hidden="true"></span>${head || `<div class="shh"><div class="f1"><h2>${title}</h2>${sub ? `<p class="s2">${sub}</p>` : ''}</div>${close ? ib(t('Close'), 'close', `${path}.no`) : ''}</div>`}<div class="shb">${body}</div>${foot ? `<div class="shf">${foot}</div>` : ''}</section>`);
export const builder = (k) => when(`${k}.building`, sheet('c.none', t('Pattern'), '').replace('{{c.none.open}}', `{{${k}.building}}`).replaceAll('{{c.none.no}}', `{{${k}.built}}`).replace('<div class="shb"></div>', () => `<div class="shb"><div class="srch"><input class="mono" aria-label="${t('Pattern')}" placeholder="${t('Pattern')}" value="{{${k}.q}}" onChange="{{${k}.set}}">${ib(t('Clear'), 'close', `${k}.clr`, { size: 20 })}</div><div class="chps">${PIECES.map(([n], i) => `<button class="chp"${on(`${k}.p${i}`)}><span>${t(n)}</span></button>`).join('')}</div><div class="set"><span class="f1">${t('Use as a pattern')}</span><button class="swb" role="switch" aria-checked="{{${k}.rx}}" aria-label="${t('Use as a pattern')}"${on(`${k}.rt`)}><span class="{{${k}.sw}}"><i></i></span></button></div><p class="s2" role="status">{{${k}.said}}</p></div><div class="shf">${btn(t('Done'), 'p', '', `${k}.built`)}</div>`));

// ---- What runs a board ----
const RUN = `constructor(...a) { super(...a); const v = {}, r = {}; let open = null; this.ctl.forEach((k) => { v[k.id] = k.d; if (k.rx) r[k.id] = true; if (k.open === true) open = k.id; }); this.state = { v, r, open, x: this.first(), toast: null, ...this.also() }; this.esc = (e) => { if (e.key === 'Escape') this.setState({ open: null }); }; }
first() { return {}; }
also() { return {}; }
more() { return {}; }
still() { return this.props.motion === false || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); }
put(id, val) { this.setState((s) => ({ v: { ...s.v, [id]: val } })); }
putx(p) { this.setState((s) => ({ x: { ...s.x, ...p } })); }
words() { const y = this.props.cantonese === true, w = {}; for (const k in this.W) w[k] = this.W[k][y ? 1 : 0]; return w; }
/** Says what happened. Undo is offered only when asked for, and puts back everything as it stood. */
does(text, p = {}, undo = false, go = '') { const was = { v: this.state.v, x: this.state.x }; clearTimeout(this.tt); this.setState((s) => ({ open: null, ...p, v: { ...s.v, ...(p.v || {}) }, x: { ...s.x, ...(p.x || {}) }, toast: text ? { t: text, undo, go, was } : null })); if (text) this.tt = setTimeout(() => this.setState({ toast: null }), 10000); }
test(q, rx) { if (!q) return () => true; if (rx) { try { const R = new RegExp(q, 'i'); return (s) => R.test(s); } catch (e) { return null; } } return (s) => s.toLowerCase().includes(q.toLowerCase()); }
renderVals() {
const S = this.state, c = {}, p = this.props, w = this.words(), P = ${JSON.stringify(PIECES.map(([, x]) => x))};
this.ctl.forEach((k) => { const v = S.v[k.id], on = !!v; let m = {};
if (k.k === 'sw') m = { on, off: !on, sw: 'sw' + (on ? ' on' : ''), chp: 'chp' + (on ? ' on' : ''), turn: 'trn' + (on ? ' on' : ''), tck: 'tck' + (on ? ' on' : ''), tap: () => this.put(k.id, !on), yes: () => this.put(k.id, true), no: () => this.put(k.id, false) };
if (k.k === 'tx') m = { val: v, has: !!v, set: (e) => this.put(k.id, e.target.value), clr: () => this.put(k.id, '') };
if (k.k === 'seg') { m.at = v; for (let i = 0; i < k.n; i++) m['i' + i] = { on: v === i, off: v !== i, chp: 'chp' + (v === i ? ' on' : ''), sgb: 'sgb' + (v === i ? ' on' : ''), rad: 'rad' + (v === i ? ' on' : ''), tap: () => this.put(k.id, i) }; }
if (k.k === 'pop') { const o = S.open === k.id; m = { open: o, tap: () => this.setState({ open: o ? null : k.id }), no: () => this.setState({ open: null }) }; }
if (k.k === 'does') m = { tap: () => { const x = { open: k.open || null, v: Object.fromEntries(k.set) }; this.does(k.t ? w[k.t] : '', x, k.undo, k.go); } };
if (k.k === 'find') { const rx = !!S.r[k.id], f = this.test(v, rx), by = k.by ? S.v[k.by] : 0; let n = 0, all = 0; const hit = k.of.map((l, i) => { const h = !!f && l.some((s) => (s.w ? this.W[s.w].some(f) : f(s))); if (h) all++; return h; });
m = { q: v, has: !!v, empty: !v, rx, rxc: 'rxb' + (rx ? ' on' : ''), sw: 'sw' + (rx ? ' on' : ''), set: (e) => this.put(k.id, e.target.value), clr: () => this.put(k.id, ''), rt: () => this.setState({ r: { ...S.r, [k.id]: !rx } }), building: S.open === k.id + 'b', build: () => this.setState({ open: k.id + 'b', r: { ...S.r, [k.id]: true } }), built: () => this.setState({ open: null }), counts: {} };
hit.forEach((h, i) => { const g = k.g[i], s = h && (!by || by === g); m['m' + i] = s; if (h) m.counts['g' + g] = (m.counts['g' + g] || 0) + 1; if (s) { n++; m['g' + g] = true; } }); P.forEach((x, i) => { m['p' + i] = () => this.setState((s) => ({ v: { ...s.v, [k.id]: i === 0 ? x + s.v[k.id] : s.v[k.id] + x }, r: { ...s.r, [k.id]: true } })); });
k.g.forEach((g) => { m.counts['g' + g] = m.counts['g' + g] || 0; m['g' + g] = !!m['g' + g]; }); m.n = n; m.all = all; m.none = !n; m.said = f ? w.found.replace('{n}', n) : w.bad; }
c[k.id] = m; });
const hex = String(p.accent || '#2d6cff').toLowerCase(), known = { '#2d6cff': 'daylight', '#e9ac00': 'marigold', '#00b692': 'jade', '#f38061': 'coral', '#4ca7f0': 'sky' }[hex], ts = S.toast;
return { c, w, seed: hex, esc: this.esc, root: 'app ' + (known || 'daylight own') + ((p.dark ?? DARK) ? '' : ' light') + (p.motion === false ? ' still' : '') + CLS, lang: p.cantonese === true ? 'zh-HK' : 'en', toast: { on: !!ts, t: ts ? ts.t : '', undo: !!ts && ts.undo, go: !!ts && !!ts.go, to: ts && ts.go ? ts.go + '.dc.html' : '', back: () => { clearTimeout(this.tt); this.setState({ v: ts.was.v, x: ts.was.x, toast: null }); }, no: () => this.setState({ toast: null }) }, s: this.more(S, c, w) };
}`;

/** body() answers with the page, or { html, first, code, more } when the board has code of its own. */
export function board({ title, w, h, body, cls = '', dark = false, cantonese = false, frame = true }) {
  ctl = []; ids = 0; used = new Map(); const found = key('{n} found'), bad = key('This pattern is not complete yet');
  const made = body(), html = made.html ?? made;
  const status = `<div class="stat0" aria-hidden="true"><b>14:20</b><span><svg width="18" height="18" viewBox="0 0 24 24" class="si keep"><path d="M2.500 9.500a14 14 0 0 1 19 0M5.800 13.200a9 9 0 0 1 12.400 0M9 16.700a4.500 4.500 0 0 1 6 0M12 20h.01"></path></svg><i class="bat"><i></i></i></span></div>`, line = '<div class="hln" aria-hidden="true"></div>';
  const toast = when('toast.on', `<div class="tst" role="status"><span class="f1">{{toast.t}}</span>${when('toast.undo', `<button class="tsb"${on('toast.back')}>${t('Undo')}</button>`)}${when('toast.go', `<a class="tsb row" href="{{toast.to}}">${t('Open')}</a>`)}${ib(t('Close'), 'close', 'toast.no', { size: 20 })}</div>`);
  const props = { accent: { editor: 'color', default: '#2d6cff', options: ['#2d6cff', '#e9ac00', '#00b692', '#f38061'], section: 'Look' }, motion: { editor: 'boolean', default: true, section: 'Look' }, dark: { editor: 'boolean', default: dark, section: 'Look' }, cantonese: { editor: 'boolean', default: cantonese, section: 'Look' }, $preview: { width: w, height: h } };
  const own = [made.first && `first() { return ${made.first}; }`, made.code, made.more && `more(S, c, w) { ${made.more} }`].filter(Boolean).join('\n');
  const page = `<div class="{{root}}" lang="{{lang}}" style="--seed: {{seed}}; width: ${w}px; height: ${h}px" onKeyDown="{{esc}}">${frame ? status : ''}${html}${toast}${frame ? line : ''}</div>`;
  const W = Object.fromEntries([...used].map(([en, k]) => [k, [en, WORDS.get(en) ?? en]]));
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
${page}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props)}'>
class Component extends DCLogic {
ctl = ${JSON.stringify(ctl).replace(/<\//g, '<\\/')};
W = ${JSON.stringify(W)};
${RUN.replace('DARK', String(dark)).replace('CLS', () => JSON.stringify(` phone${cls ? ` ${cls}` : ''}`)).replace('w.found', `w.${found}`).replace('w.bad', `w.${bad}`).replace(own.includes('first()') ? 'first() { return {}; }\n' : '\u0000', '').replace(own.includes('more(S, c, w)') ? 'more() { return {}; }\n' : '\u0000', '')}
${own}
}
</script>
</body>
</html>
`;
  return { html: out, words: [...used.keys()] };
}
