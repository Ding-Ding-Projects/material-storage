// The small kit the feature boards are written with. The look comes from ../material.css and ../storage.css.
// Every control works: lists open with a search and a regular-expression switch, searches really filter,
// ticks count, two keys arm a slider and a started job runs to its end.
import { readFileSync } from 'node:fs';
const here = (f) => new URL(f, import.meta.url), text = (f) => readFileSync(here(f), 'utf8').trim();
const own = JSON.parse(text('./icons.json')), { icons: base, shapes } = JSON.parse(text('../icons.json'));
const css = `${text('../material.css')}\n${text('../storage.css')}\n${text('./features.css')}`;
export const needed = new Set(), SHAPES = shapes;
/** Icons that another set of boards brings along. */
export const addIcons = (more) => Object.assign(own, more);
export const shape = (name, size = 64, style = '', inner = '') => `<span style="position: relative; display: inline-grid; place-items: center; width: ${size}px; height: ${size}px"><svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true" style="position: absolute; inset: 0; fill: var(--p); ${style}"><path d="${shapes[name]}Z"></path></svg><span style="position: relative">${inner}</span></span>`;
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const ic = (name, size = 22, style = '') => {
  const d = [].concat(own[name] ?? base[name] ?? [])[0];
  if (!d) { needed.add(name); if (!process.env.ICONS) throw new Error(`No icon named ${name}`); }
  return `<svg width="${size}" height="${size}" viewBox="0 -960 960 960" aria-hidden="true" class="ic"${style ? ` style="${style}"` : ''}><path d="${d}"></path></svg>`;
};
export const logo = (size = 32, a = 'var(--p)', b = 'var(--onp)') => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="8" width="42" height="34" rx="11" style="fill: ${a}"></rect><path d="M3 21h42" style="stroke: ${b}" stroke-width="3" opacity=".35"></path><circle cx="24" cy="26" r="5.500" style="fill: ${b}"></circle><path d="M21.500 29h5l1.500 8h-8z" style="fill: ${b}"></path></svg>`;

// ---- Controls. Each one registers what it needs at run time and answers with a path such as c.k3 ----
let ctl = [];
export const reg = (c) => { c.id = `k${ctl.length}`; ctl.push(c); return `c.${c.id}`; };
export const when = (path, html) => `<sc-if value="{{${path}}}" hint-placeholder-val="{{ false }}">${html}</sc-if>`;
const lab = (t, id = '') => `<${id ? `label for="${id}"` : 'span'} class="lb">${t}</${id ? 'label' : 'span'}>`;

export const dd = (label, options, picked, { icon = '', w = '', show = !!label, open = false } = {}) => {
  const o = options.map((x) => (Array.isArray(x) ? x : [x, ''])), k = reg({ k: 'dd', d: picked ?? o[0][0], o, open });
  return `<div class="dd"${w ? ` style="width: ${w}; flex: none"` : ''}>${show ? lab(label) : ''}<div class="ddx"><button class="{{${k}.bc}}" aria-haspopup="listbox" aria-expanded="{{${k}.open}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}">${icon ? ic(icon, 20) : ''}<span class="ddv">{{${k}.val}}</span>${ic('chev', 18)}</button><sc-if value="{{${k}.open}}" hint-placeholder-val="{{ ${open} }}"><div class="ddp"><div class="dds">${ic('search', 18)}<input aria-label="Search ${esc(label)}" placeholder="Search" value="{{${k}.q}}" onChange="{{${k}.onq}}"><button class="{{${k}.rc}}" aria-pressed="{{${k}.rx}}" aria-label="Use a regular expression" onClick="{{${k}.rt}}">.*</button></div><div class="ddh">{{${k}.hint}}</div><div class="ddl" role="listbox" aria-label="${esc(label)}"><sc-for list="{{${k}.opts}}" as="o" hint-placeholder-count="4"><button role="option" class="{{o.cls}}" aria-selected="{{o.sel}}" onClick="{{o.tap}}"><span>{{o.t}}</span><sc-if value="{{o.has}}" hint-placeholder-val="{{ false }}"><small>{{o.s}}</small></sc-if></button></sc-for></div></div></sc-if></div></div>`;
};
export const sw = (label, on = true, key) => { const k = key ?? reg({ k: 'sw', d: on }); return `<button class="{{${k}.sw}}" role="switch" aria-checked="{{${k}.on}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}"><i></i></button>`; };
export const flag = (on = false) => reg({ k: 'sw', d: on });
export const rx = (label = 'Search with a regular expression') => { const k = reg({ k: 'sw', d: false }); return `<button class="{{${k}.rx}}" aria-pressed="{{${k}.on}}" aria-label="${esc(label)}" onClick="{{${k}.tap}}">.*</button>`; };
/** A row of choices. `pick` alone only registers it, so other buttons can switch it as well. */
export const pick = (n, at = 0) => reg({ k: 'seg', d: at, n });
export const go = (k, i, html, cls = 'btn p', more = '') => `<button class="${cls}" onClick="{{${k}.i${i}.tap}}"${more ? ` ${more}` : ''}>${html}</button>`;
export const seg = (label, names, at = 0, key) => { const k = key ?? pick(names.length, at); return `<div class="seg" role="group" aria-label="${esc(label)}">${names.map((n, i) => { const [t, icon] = [].concat(n); return `<button class="{{${k}.i${i}.cls}}" aria-pressed="{{${k}.i${i}.on}}"${t ? '' : ` aria-label="${esc(icon)}"`} onClick="{{${k}.i${i}.tap}}">${icon ? ic(icon, 19) : ''}${t ? `<span>${t}</span>` : ''}</button>`; }).join('')}</div>`; };
/** Choices with what each one shows under them. */
export const panes = (label, list, at = 0) => { const k = pick(list.length, at); return { k, bar: seg(label, list.map(([n]) => n), at, k), body: list.map(([, h], i) => when(`${k}.i${i}.on`, h)).join('') }; };
export const chips = (label, names, on = []) => { const k = reg({ k: 'tick', n: names.length, d: names.map((_, i) => on.includes(i)) }); return `<div class="row w g8" role="group" aria-label="${esc(label)}">${names.map((n, i) => { const [t, icon] = [].concat(n); return `<button class="{{${k}.i${i}.ch}}" aria-pressed="{{${k}.i${i}.on}}" onClick="{{${k}.i${i}.tap}}">${icon ? ic(icon, 17) : ''}${t}</button>`; }).join('')}</div>`; };
export const ticks = (n, on = []) => reg({ k: 'tick', n, d: Array.from({ length: n }, (_, i) => on.includes(i)) });
export const box = (k, i, label) => `<button class="{{${k}.i${i}.ck}}" role="checkbox" aria-checked="{{${k}.i${i}.on}}" aria-label="${esc(label)}" onClick="{{${k}.i${i}.tap}}">${ic('check', 17)}</button>`;
let fields = 0;
export const field = (label, value, { icon = '', type = 'text', after = '', hint = '', clear = true, area = 0, key, ph = '' } = {}) => { const k = key ?? reg({ k: 'tx', d: value }), id = `f${fields++}`, a = `id="${id}" value="{{${k}.val}}" onChange="{{${k}.set}}"${ph ? ` placeholder="${esc(ph)}"` : ''}`; return `<div class="fld">${label ? lab(label, id) : ''}<div class="in">${icon ? ic(icon, 20) : ''}${area ? `<textarea rows="${area}" ${a}></textarea>` : `<input type="${type}" ${a}>`}${clear && !area && type === 'text' ? when(`${k}.has`, `<button class="ib s" aria-label="Clear ${esc(label || ph)}" onClick="{{${k}.clr}}">${ic('close', 18)}</button>`) : ''}${after}</div>${hint ? `<div class="sm mut">${hint}</div>` : ''}</div>`; };
export const words = (value, sets) => reg({ k: 'tx', d: value, ...(sets ? { sets } : {}) });
/** A slider that shows its own value. */
export const range = (label, value, { unit = '', min = 0, max = 100, step = 1, icon = '', key } = {}) => { const k = key ?? reg({ k: 'rg', d: value, min, max }); return `<div class="rg"><div class="row sb"><span class="lb">${icon ? ic(icon, 18) : ''}${label}</span><b class="mono">{{${k}.val}}${unit}</b></div><div class="rgt"><progress max="100" value="{{${k}.pct}}" aria-hidden="true"></progress><input type="range" min="${min}" max="${max}" step="${step}" aria-label="${esc(label)}" value="{{${k}.val}}" onChange="{{${k}.set}}"></div></div>`; };
/** A search that filters its rows. rows: [what is searched, html]. */
export const finder = (label, rows, { q = '', none = 'Nothing matches.', cls = '', extra = '', tail = '', big = false, rx = false, sets } = {}) => { const k = reg({ k: 'find', d: q, of: rows.map(([t]) => t), ...(rx ? { rx } : {}), ...(sets ? { sets } : {}) }); return { k, box: `<div class="sbox${big ? ' big' : ''}">${ic('search', 22)}<input aria-label="${esc(label)}" placeholder="${esc(label)}" value="{{${k}.q}}" onChange="{{${k}.set}}">${when(`${k}.has`, `<button class="ib s" aria-label="Clear the search" onClick="{{${k}.clr}}">${ic('close', 18)}</button>`)}<button class="{{${k}.rc}}" aria-pressed="{{${k}.rx}}" aria-label="Search with a regular expression" onClick="{{${k}.rt}}">.*</button>${extra}</div>`, list: `<div class="${cls}">${rows.map(([, h], i) => when(`${k}.i${i}`, h)).join('')}</div>${when(`${k}.none`, `<p class="mut" role="status">${none}</p>`)}`, count: `{{${k}.n}}`, tail }; };
/** A job that can be started: idle, going, over. */
export const color = (h, s, l, of = []) => reg({ k: 'col', d: { h, s, l }, of });
export const job = (d = 0, sec = 5) => reg({ k: 'job', d, sec });
export const both = (...of) => reg({ k: 'and', of: of.map((x) => x.slice(2)) });

// ---- Pieces ----
export const btn = (t, kind = 'p', icon = '', more = '') => `<button class="btn ${kind}"${more ? ` ${more}` : ''}>${icon ? ic(icon, 19) : ''}${t}</button>`;
export const link = (t, to, kind = 'p', icon = '') => `<a class="btn ${kind}" href="${to}.dc.html">${icon ? ic(icon, 19) : ''}${t}</a>`;
export const ib = (label, icon, size = 22, cls = '') => `<button class="ib${cls ? ` ${cls}` : ''}" aria-label="${esc(label)}">${ic(icon, size)}</button>`;
export const bar = (pct, live = false) => (live ? `<div class="pb live" style="--v: ${pct}%"><i style="width: ${pct}%"><svg width="2000" height="14" viewBox="0 0 2000 14" aria-hidden="true"><path d="M0 7${' q9 -6 18 0 t18 0'.repeat(56)}"></path></svg></i></div>` : `<div class="pb"><i style="width: ${pct}%"></i></div>`);
export const tag = (t, tone = '', icon = '') => `<span class="tg ${tone}">${icon ? ic(icon, 15) : ''}${t}</span>`;
export const kbd = (...keys) => keys.map((k) => `<kbd>${k}</kbd>`).join(' ');
export const mut = (t, cls = '') => `<p class="mut ${cls}">${t}</p>`;
export const grid = (min, ...items) => `<div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(min(${min}px, 100%), 1fr)); gap: 16px">${items.join('')}</div>`;
export const stack = (...items) => `<div class="col g16">${items.join('')}</div>`;
export const line = (...items) => `<div class="row w g8">${items.join('')}</div>`;
export const card = (title, body, { icon = '', cls = '', right = '', sub = '' } = {}) => `<section class="card ${cls}">${title ? `<div class="row w"><div class="f1" style="min-width: 140px"><h2 class="row g8">${icon ? ic(icon, 22) : ''}<span>${title}</span></h2>${sub ? `<p class="sm mut">${sub}</p>` : ''}</div>${right}</div>` : ''}${body}</section>`;
export const item = (icon, t, s = '', right = '', { tone = '--p', on = false, lead = '', cls = '' } = {}) => `<div class="it${on ? ' on' : ''} ${cls}">${lead}${icon ? (icon.startsWith('<') ? icon : ic(icon, 24, `color: var(${tone})`)) : ''}<div class="f1"><div class="t1">${t}</div>${s ? `<div class="sm mut">${s}</div>` : ''}</div>${right}</div>`;
export const items = (...l) => `<div>${l.join('')}</div>`;
export const info = (t) => ib(`What does ${t} do?`, 'info', 20, 'nf2');
export const set = (t, s, ctl, { i = true } = {}) => `<div class="set"><div class="f1"><div class="t1">${t}</div>${s ? `<div class="sm mut">${s}</div>` : ''}</div>${ctl}${i ? info(t) : ''}</div>`;
export const note = (icon, t, tone = '', right = '') => `<div class="ban ${tone}" role="note">${ic(icon, 22)}<div class="f1">${t}</div>${right}</div>`;
export const empty = (icon, t, s, action = '') => `<div class="emp"><span class="blob">${ic(icon, 30)}</span><h2>${t}</h2><p class="mut">${s}</p>${action}</div>`;
export const code = (t, style = '') => `<pre class="cd"${style ? ` style="${style}"` : ''}>${t}</pre>`;
export const steps = (...l) => `<ol class="stp">${l.map(([s, t, r = '']) => `<li class="${s}">${ic(s === 'ok' ? 'done' : s === 'on' ? 'pending' : s === 'bad' ? 'warn' : 'clock', 20)}<span class="f1">${t}</span><span class="sm mut">${r}</span></li>`).join('')}</ol>`;
export const table = (heads, rows, label) => `<div class="tw"><table class="tbl" aria-label="${esc(label)}"><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
export const menuItem = (icon, t, right = '', cls = '', more = '') => `<button role="menuitem"${cls ? ` class="${cls}"` : ''}${more ? ` ${more}` : ''}>${ic(icon, 20)}<span class="f1">${t}</span>${right}</button>`;
export const menu = (label, body, style = '') => `<div class="mu" role="menu" aria-label="${esc(label)}"${style ? ` style="${style}"` : ''}>${body}</div>`;
export const win = `<div class="win">${[['min', 'Minimise'], ['max', 'Maximise'], ['close', 'Close']].map(([i, t]) => `<button aria-label="${t}">${ic(i, 18)}</button>`).join('')}</div>`;
export const duck = '<button class="ib" aria-label="What the app is doing right now"><span aria-hidden="true" style="font-size: 20px; line-height: 1">🐤</span></button>';

// ---- Pictures of files, drawn ----
export const art = {
  hill: (a = '#8fb7ff', b = '#2155cd', c = '#ffdb98') => `<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><rect width="200" height="130" fill="${a}"></rect><circle cx="148" cy="38" r="17" fill="${c}"></circle><path d="M0 104 48 56l34 32 30-26 88 58v10H0z" fill="${b}"></path><path d="M0 118c50-18 120-14 200 0v12H0z" fill="#0b2a6b"></path></svg>`,
  dusk: () => art.hill('#ffc2a8', '#a03c2a', '#fff1d0'),
  page: () => '<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M28 0h144v130H28z" fill="#fff"></path><path d="M44 20h70" stroke="#2155cd" stroke-width="7"></path><path d="M44 40h112M44 53h112M44 66h84M44 88h112M44 101h96M44 114h112" stroke="#c6c6d0" stroke-width="4"></path></svg>',
  cells: () => '<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M0 0h200v130H0z" fill="#fff"></path><path d="M0 0h200v22H0z" fill="#bfe8cb"></path><path d="M0 22h200M0 44h200M0 66h200M0 88h200M0 110h200M50 0v130M100 0v130M150 0v130" stroke="#c6c6d0" stroke-width="1.500"></path><path d="M60 33h28M110 55h30M60 77h24M160 33h26M110 99h22" stroke="#00682e" stroke-width="5"></path></svg>',
  film: () => '<svg viewBox="0 0 200 130" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="130" fill="#241f3d"></rect><path d="M0 92c40-30 70 8 110-14s60-10 90-26v78H0z" fill="#ca4f91"></path><circle cx="100" cy="65" r="22" fill="#fff"></circle><path d="M94 54l18 11-18 11z" fill="#241f3d"></path></svg>',
  pack: () => '<svg viewBox="0 0 200 130" aria-hidden="true"><path d="M58 34h84v66H58z" fill="var(--c3)"></path><path d="M94 34h12v66H94z" fill="#fff" opacity=".7"></path><path d="M96 58h8v12h-8z" fill="#402d00"></path></svg>',
};
const KIND = { hill: ['image', '--c1'], dusk: ['image', '--c1'], page: ['file', '--p'], cells: ['grid', '--c2'], film: ['video', '--e'], pack: ['box', '--c3'] };
export const file = (n, k, { on = false, lead = '' } = {}) => `<article class="file${on ? ' on' : ''}"><header>${lead}${ic(KIND[k][0], 18, `color: var(${KIND[k][1]})`)}<span class="f1 el">${n}</span>${ib(`More for ${n}`, 'more', 20, 's')}</header><div class="th">${art[k]()}</div></article>`;
export const fold = (n, c = '--c1') => `<button class="fold">${ic('folder', 24, `color: var(${c})`)}<span class="f1 el">${n}</span>${ic('more', 20)}</button>`;

// ---- The frames ----
export const topbar = ({ q = 'Search your files', name = 'Material Storage', mark = logo(), extra = '' } = {}) => `<header class="top"><div class="logo">${mark}<span class="el">${name}</span></div><div class="sbox">${ic('search', 22)}<input aria-label="${q}" placeholder="${q}">${rx()}${ib('Search options', 'tune', 20)}</div><span class="sp"></span>${extra}${duck}${ib('Accessibility', 'access')}<button class="ib bd" aria-label="Notifications, 2 new">${ic('bell')}<i>2</i></button>${ib('Settings', 'settings')}<button class="ib" aria-label="Account: Sam"><span class="mk me">S</span></button>${win}</header>`;
const NAV = [['home', 'Home'], ['folder', 'My files'], ['data', 'Drives'], ['image', 'Photos'], ['link', 'Shared'], ['clock', 'Recent'], ['star', 'Starred'], ['trash', 'Bin'], ['menu_more', 'More']];
export const side = (on = 'More') => `<nav class="side" aria-label="Main"><button class="new">${ic('plus', 24)}New</button>${NAV.map(([i, t]) => `<a class="sn${t === on ? ' on' : ''}" href="Main.dc.html"${t === on ? ' aria-current="page"' : ''}>${ic(i, 21)}${t}</a>`).join('')}<div class="stp0"><span class="row sb t1">Storage places${ic('next', 18)}</span><span class="row g8 sm">${ic('done', 16, 'color: var(--g)')}<span class="f1">GitHub</span><span class="mut">4.1 GB</span></span><span class="row g8 sm">${ic('done', 16, 'color: var(--g)')}<span class="f1">Docker Hub</span><span class="mut">4.1 GB</span></span></div></nav>`;
const TABS = [['home', 'Home'], ['folder', 'My files'], ['bell', ''], ['tools', '']];
export const strip = (icon, name, more = TABS) => `<div class="tabs2" role="tablist" aria-label="Open pages">${more.map(([i, t]) => `<span class="tb2"><button role="tab" aria-selected="false"${t ? '' : ' aria-label="Open page"'}>${ic(i, 17)}${t}</button></span>`).join('')}<span class="tb2 on"><button role="tab" aria-selected="true">${name === '🐤' ? '' : ic(icon, 17)}${name}</button><button class="x" aria-label="Close ${esc(name)}">${ic('close', 14)}</button></span>${ib('Find a tab', 'findtab', 18)}${ib('Open a page', 'plus', 18)}</div>`;
export const head = (t, s = '', ...right) => `<div class="row w hd"><div class="f1" style="min-width: 220px"><h1>${t}</h1>${s ? `<p class="mut">${s}</p>` : ''}</div>${right.length ? `<div class="row w g8">${right.join('')}</div>` : ''}</div>`;
export const foot = `<footer class="ftr"><span class="row g6"><i class="dot"></i>sam@example.org</span><span>Every file is in 2 places</span><span class="sp"></span><span>4.1 GB</span><span>Version 0.2.0, updated 2026-12-31 14:06:07 EST</span></footer>`;
/** A page of the app. */
export const page = (icon, tab, body, { on = 'More', aside = '', over = '', top = {}, tabs, float = '', footer = foot } = {}) => `${topbar(top)}<div class="body">${side(on)}<div class="rgh">${strip(icon, tab, tabs)}<div class="row at f1 wr"><section class="sheet">${body}${float}</section>${aside ? `<aside class="info">${aside}</aside>` : ''}</div></div></div>${footer}${over}`;
/** Settings: the sections on one side and one of them open. */
const SECT = [['link', 'Account and places'], ['palette', 'Change the look'], ['translate', 'Language and wording'], ['edit', 'Use your own words'], ['access', 'Focus and accessibility'], ['sound', 'Sound and reading aloud'], ['clock', 'Time and dates'], ['repeat', 'Switch automatically'], ['school', 'School mode'], ['badge', 'App name'], ['gift', 'Dim sum surprise'], ['help', 'Help, reminders and updates'], ['data', 'Back up, restore and reset']];
export const settings = (on, title, sub, body, o = {}) => page('settings', 'Settings', `<div class="stt"><nav class="col g4" aria-label="Settings sections">${SECT.map(([i, t]) => `<a class="sn${t === on ? ' on' : ''}" href="Main.dc.html">${ic(i, 20)}${t}</a>`).join('')}</nav><div class="col g16 f1">${head(title, sub, ...(o.right ?? []))}${body}</div></div>`, o);
export const dlg = (body, w = 560, label = '') => `<div class="scr"><section class="dlg flt" role="dialog" aria-modal="true" aria-label="${esc(label)}" style="max-width: ${w}px">${body}</section></div>`;
export const float = (body, style = '', label = '') => `<section class="anch" role="dialog" aria-label="${esc(label)}"${style ? ` style="${style}"` : ''}>${body}</section>`;
/** A page on a phone. */
export const phone = (t, body, { nav = '', back = true, over = '', right = ib('More', 'more') } = {}) => `<header class="phd">${back ? ib('Back', 'back') : logo(28)}<h1 class="f1">${t}</h1>${right}</header><main class="phm">${body}</main><nav class="pnav" aria-label="Main">${[['home', 'Home'], ['folder', 'Files'], ['image', 'Photos'], ['link', 'Shared'], ['menu_more', 'More']].map(([i, n]) => `<a class="pn${n === nav ? ' on' : ''}" href="Main.dc.html"><span>${ic(i, 22)}</span>${n}</a>`).join('')}</nav>${over}`;
export const sheet = (body, label = '') => `<div class="scr low"></div><section class="bs" role="dialog" aria-label="${esc(label)}"><i class="grab"></i>${body}</section>`;
/** The other moments of a feature, side by side: [name, html]. */
export const states = (list, names = {}) => `<div class="sts${list.length === 3 && !list.some((x) => x[2]) ? " n3" : ""}">${list.map(([n, h, wide]) => `<section class="stc${wide ? ' wide' : ''}" aria-label="${esc(names[n] ?? n)}"><h3 class="stn">${names[n] ?? n}</h3><div class="stb">${h}</div></section>`).join('')}</div>`;

const RUN = `ctl = CTL;
constructor(...a) { super(...a); const v = {}; this.ctl.forEach((k) => { v[k.id] = k.d; }); const r = {}; this.ctl.forEach((k) => { if (k.rx) r[k.id] = true; }); this.state = { v, open: (this.ctl.find((k) => k.open) || {}).id || null, q: {}, r }; this.t = {}; }
componentWillUnmount() { Object.values(this.t).forEach(clearInterval); }
put(id, val) { this.setState((s) => ({ v: { ...s.v, [id]: val } })); }
start(k) { clearInterval(this.t[k.id]); this.put(k.id, 1); let n = 1; this.t[k.id] = setInterval(() => { n = Math.min(100, n + 100 / (k.sec * 10)); this.put(k.id, n); if (n >= 100) clearInterval(this.t[k.id]); }, 100); }
renderVals() {
const S = this.state, c = {}, p = this.props;
const test = (q, rx) => { if (!q) return () => true; if (rx) { try { const R = new RegExp(q, 'i'); return (s) => R.test(s); } catch (e) { return null; } } return (s) => s.toLowerCase().includes(q.toLowerCase()); };
this.ctl.forEach((k) => { const v = S.v[k.id], on = !!v; let m;
if (k.k === 'sw') m = { on, off: !on, sw: 'sw' + (on ? ' on' : ''), rx: 'rx' + (on ? ' on' : ''), ck: 'ck' + (on ? ' on' : ''), key: 'bigk' + (on ? ' on' : ''), tap: () => this.put(k.id, !on), yes: () => this.put(k.id, true), no: () => this.put(k.id, false) };
if (k.k === 'tx') m = { val: v, has: !!v, not: !v, n: String(v).length, set: (e) => this.put(k.id, e.target.value), clr: () => this.put(k.id, '') };
if (k.k === 'rg') m = { val: v, pct: ((v - k.min) / (k.max - k.min)) * 100, w: ((v - k.min) / (k.max - k.min)) * 100 + '%', set: (e) => this.put(k.id, Number(e.target.value)), full: v >= k.max, low: v < k.max };
if (k.k === 'seg') { m = {}; for (let i = 0; i < k.n; i++) m['i' + i] = { on: v === i, off: v !== i, past: v > i, cls: 'sg' + (v === i ? ' on' : ''), nav: 'sn' + (v === i ? ' on' : ''), it: 'it' + (v === i ? ' on' : ''), dot: 'dotc' + (v === i ? ' on' : ''), tap: () => this.put(k.id, i) }; }
if (k.k === 'tick') { const n = v.filter(Boolean).length; m = { n, any: n > 0, none: n === 0, every: n === k.n, all: () => this.put(k.id, v.map(() => true)), clear: () => this.put(k.id, v.map(() => false)), flip: () => this.put(k.id, v.map((x) => !x)) }; v.forEach((x, i) => { m['i' + i] = { on: x, off: !x, ck: 'ck' + (x ? ' on' : ''), ch: 'ch' + (x ? ' on' : ''), it: 'it' + (x ? ' on' : ''), file: 'file' + (x ? ' on' : ''), tap: () => this.put(k.id, v.map((y, j) => (j === i ? !y : y))) }; }); }
if (k.k === 'find') { const rx = !!S.r[k.id], f = test(v, rx); let n = 0; m = { q: v, rx, has: !!v, rc: 'rx' + (rx ? ' on' : ''), set: (e) => this.put(k.id, e.target.value), clr: () => this.put(k.id, ''), rt: () => this.setState({ r: { ...S.r, [k.id]: !rx } }) }; k.of.forEach((t, i) => { const y = !!f && f(t); m['i' + i] = y; if (y) n++; }); m.n = n; m.none = n === 0; m.bad = !f; }
if (k.k === 'job') m = { n: Math.round(v), w: v + '%', idle: v <= 0, going: v > 0 && v < 100, over: v >= 100, go: () => this.start(k), stop: () => { clearInterval(this.t[k.id]); this.put(k.id, 0); } };
if (k.k === 'col') { const { h, s, l } = v, L = l / 100, a = (s / 100) * Math.min(L, 1 - L), f = (n) => { const q = (n + h / 30) % 12; return L - a * Math.max(-1, Math.min(q - 3, 9 - q, 1)); }, R = [f(0), f(8), f(4)], B = R.map((x) => Math.round(x * 255)), lin = R.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)), Y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2], K = 1 - Math.max(...R), hx = (n) => n.toString(16).padStart(2, '0'), set = (o) => this.put(k.id, { ...v, ...o }), mx = Math.max(...R), mn = Math.min(...R), wh = 1.05 / (Y + 0.05), bk = (Y + 0.05) / 0.05;
const [r, g, b] = lin, c1 = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), c2 = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), c3 = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b), oL = 0.2104542553 * c1 + 0.793617785 * c2 - 0.0040720468 * c3, oa = 1.9779984951 * c1 - 2.428592205 * c2 + 0.4505937099 * c3, ob = 0.0259040371 * c1 + 0.7827717662 * c2 - 0.808675766 * c3;
m = { h, s, l, fill: 'hsl(' + h + ' ' + s + '% ' + l + '%)', hue: 'hsl(' + h + ' 100% 50%)', on: wh > bk ? '#ffffff' : '#111111', x: 'calc(' + s + '% - 11px)', y: 'calc(' + (100 - l) + '% - 11px)', hex: '#' + B.map(hx).join(''), rgb: 'rgb(' + B.join(' ') + ')', hsl: 'hsl(' + h + ' ' + s + '% ' + l + '%)', hsv: 'hsv(' + h + ' ' + Math.round(mx ? ((mx - mn) / mx) * 100 : 0) + '% ' + Math.round(mx * 100) + '%)', cmyk: K >= 1 ? 'cmyk(0% 0% 0% 100%)' : 'cmyk(' + R.map((x) => Math.round(((1 - x - K) / (1 - K)) * 100) + '%').join(' ') + ' ' + Math.round(K * 100) + '%)', oklch: 'oklch(' + (oL * 100).toFixed(1) + '% ' + Math.hypot(oa, ob).toFixed(3) + ' ' + Math.round((Math.atan2(ob, oa) * 180 / Math.PI + 360) % 360) + ')', white: wh.toFixed(1), black: bk.toFixed(1), good: Math.max(wh, bk) >= 4.5, ph: (h / 360) * 100, setH: (e) => set({ h: Number(e.target.value) }), setS: (e) => set({ s: Number(e.target.value) }), setL: (e) => set({ l: Number(e.target.value) }) };
(k.of || []).forEach((o, i) => { m['i' + i] = { on: h === o[0] && s === o[1] && l === o[2], cls: 'dotc' + (h === o[0] && s === o[1] && l === o[2] ? ' on' : ''), tap: () => this.put(k.id, { h: o[0], s: o[1], l: o[2] }) }; }); }
if (k.k === 'and') { const y = k.of.every((id) => S.v[id]); m = { on: y, off: !y, lock: !y }; }
if (k.k === 'dd') { const open = S.open === k.id, q = S.q[k.id] || '', rx = !!S.r[k.id], f = test(q, rx), list = f ? k.o.filter((o) => f(o[0] + ' ' + o[1])) : [];
m = { open, val: v, q, rx, bc: 'ddb' + (open ? ' op' : ''), rc: 'rx' + (rx ? ' on' : ''), hint: !f ? 'That pattern is not valid yet' : (list.length ? list.length + (list.length === 1 ? ' choice' : ' choices') + (rx ? ', regex on' : '') : 'Nothing matches'),
tap: () => this.setState({ open: open ? null : k.id }), onq: (e) => this.setState({ q: { ...S.q, [k.id]: e.target.value } }), rt: () => this.setState({ r: { ...S.r, [k.id]: !rx } }),
opts: list.map((o) => ({ t: o[0], s: o[1], has: !!o[1], sel: o[0] === v, cls: 'op1' + (o[0] === v ? ' on' : ''), tap: () => this.setState({ v: { ...S.v, [k.id]: o[0] }, open: null }) })) }; }
(k.sets || []).forEach((x, i) => { m['s' + i] = { on: v === x, ch: 'ch' + (v === x ? ' on' : ''), it: 'it' + (v === x ? ' on' : ''), tap: () => this.put(k.id, x) }; });
c[k.id] = m; });`;

export function board({ title, w, h, accent = 'daylight', dark = false, plain = false, still = false, body, phone: small = false, lang = 'en' }) {
  ctl = []; fields = 0;
  const html = body().replace(/<div class="dark-pane"[\s\S]*?<\/div>/g, (m) => m.replace(/\n/g, '<br>')), props = { dark: { editor: 'boolean', default: dark, section: 'Look' }, accent: { editor: 'enum', options: ['daylight', 'marigold', 'jade', 'coral', 'sky'], default: accent, section: 'Look' }, glass: { editor: 'boolean', default: true, section: 'Look' }, plain: { editor: 'boolean', default: plain, section: 'Look' }, $preview: { width: w, height: h } };
  return `<!doctype html>
<html lang="${lang}">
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
<div class="{{root}}${small ? ' phone' : ''}"${small ? ` style="width: ${w}px; height: ${h}px"` : ''}>${html}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props).replace(/'/g, '&#39;')}'>
class Component extends DCLogic {
${RUN.replace('CTL', () => JSON.stringify(ctl).replace(/<\//g, '<\\/'))}
const root = 'app ' + (p.accent || '${accent}') + ((p.dark ?? ${dark}) ? '' : ' light') + (p.glass === false ? ' off' : '') + ((p.plain ?? ${plain}) ? ' plain' : '')${still ? " + ' still'" : ''};
return { root, c };
}
}
</script>
</body>
</html>
`;
}
