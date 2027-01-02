// The parts the iPhone screens are drawn with. Colours are the app's own (design/tokens.json); shapes and type
// follow Material 3 Expressive; the glass is only on what floats over the files: the bar, the menu, the sheets.
import { readFileSync } from 'node:fs';
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const icons = read('./icons.json'), tokens = read('../tokens.json');
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const ic = (name, size = 24, fill = 0, style = '') => {
  if (!icons[name]) throw new Error(`No icon named ${name}`);
  return `<svg width="${size}" height="${size}" viewBox="0 0 960 960" aria-hidden="true" style="flex: none; display: block${style ? `; ${style}` : ''}"><path transform="matrix(1 0 0 -1 0 960)" fill="currentColor" d="${icons[name][fill]}"></path></svg>`;
};
const vars = (o) => Object.entries(o).filter(([k]) => !/^(rim|gl|l\d|sh2)/.test(k)).map(([k, v]) => `--${k}:${v}`).join(';');
export const css = `
.app{${vars(tokens.dark)};--bar:rgba(38,39,46,.84);--edge:rgba(255,255,255,.1)}.app.light{${vars(tokens.light)};--bar:rgba(255,255,255,.84);--edge:rgba(20,22,40,.1);--menu:rgba(250,249,255,.9)}
.app{position:relative;width:390px;height:844px;overflow:hidden;background:var(--bg);color:var(--on);font:450 16px/1.35 'Google Sans Flex','Noto Sans HK',system-ui,sans-serif;font-variation-settings:'ROND' 100;-webkit-user-select:none;user-select:none;touch-action:none}
.app *{box-sizing:border-box}.app button,.app a,.app input{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;text-decoration:none;text-align:start;cursor:pointer;outline-offset:2px}.app ::-webkit-scrollbar{display:none}
h1,h2,h3,p{margin:0}h1{font-size:36px;line-height:1.08;font-weight:640;font-stretch:112%;letter-spacing:-.01em}h2{font-size:20px;font-weight:620;font-stretch:108%}
.pg{position:absolute;inset:0;overflow-y:auto;padding:58px 16px 132px;background:var(--bg);display:flex;flex-direction:column;gap:16px}
.row{display:flex;align-items:center;gap:12px}.f1{flex:1;min-width:0}.cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mut{color:var(--on2)}.sm{font-size:13.500px}
.app .ib{width:44px;height:44px;border-radius:22px;display:grid;place-items:center;flex:none}.app .ib.t{background:var(--s2)}.app .ib.f{background:var(--sc);color:var(--onsc)}
.gl{background:var(--bar);backdrop-filter:blur(28px) saturate(1.6);-webkit-backdrop-filter:blur(28px) saturate(1.6);box-shadow:inset 0 0 0 1px var(--edge),0 10px 34px rgba(0,0,0,.3)}
.grp{display:flex;flex-direction:column;gap:3px;flex:none}.it{position:relative;border-radius:8px;overflow:hidden;background:var(--s2);flex:none}.grp>.it:first-child{border-start-start-radius:26px;border-start-end-radius:26px}.grp>.it:last-child{border-end-start-radius:26px;border-end-end-radius:26px}
.app .fr{position:relative;display:flex;align-items:center;gap:14px;width:100%;min-height:68px;padding:10px 6px 10px 12px;background:var(--s1);will-change:transform}.app .fr.on{background:var(--pc);color:var(--onpc)}.fr.on .mut{color:inherit}
.th{width:48px;height:48px;border-radius:15px;overflow:hidden;flex:none;display:grid;place-items:center;position:relative}.th>svg{width:100%;height:100%}
.app .chip{height:40px;padding:0 15px;border-radius:13px;background:var(--s2);display:inline-flex;align-items:center;gap:8px;white-space:nowrap;font-weight:530;font-size:14.500px;flex:none}.app .chip.on{background:var(--sc);color:var(--onsc);border-radius:20px}
.app .btn{height:54px;padding:0 24px;border-radius:27px;display:inline-flex;align-items:center;justify-content:center;gap:10px;font-weight:600;background:var(--p);color:var(--onp);flex:none}.app .btn.t{background:var(--sc);color:var(--onsc)}.app .btn.q{background:none;color:var(--p)}.app .btn.e{background:var(--ec);color:var(--onec)}
.sh{position:absolute;left:0;right:0;bottom:0;max-height:770px;overflow-y:auto;border-radius:34px 34px 0 0;background:var(--s1);padding:10px 16px 36px;display:flex;flex-direction:column;gap:16px;will-change:transform;z-index:6}.sh .it{background:var(--s3)}.app .sh .fr{background:var(--s2)}.app .sh .fr.on{background:var(--pc)}.gr{width:44px;height:5px;border-radius:3px;background:var(--ln2);margin:0 auto;flex:none}.scrim{position:absolute;inset:0;background:rgba(0,0,0,.52);z-index:5}
.sw{width:54px;height:32px;border-radius:16px;background:var(--s3);box-shadow:inset 0 0 0 2px var(--ln2);position:relative;flex:none;display:block}.sw i{position:absolute;left:8px;top:8px;width:16px;height:16px;border-radius:50%;background:var(--ln2)}.sw.on{background:var(--p);box-shadow:none}.sw.on i{left:26px;top:4px;width:24px;height:24px;background:var(--onp)}
.nav{position:absolute;left:12px;right:12px;bottom:24px;display:flex;gap:10px;z-index:3}.nav .pill{flex:1;height:66px;border-radius:33px;display:flex;padding:5px}.app .nav .tb{flex:1;border-radius:28px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font-size:11px;font-weight:560;color:var(--on2)}.app .nav .tb.on{background:var(--sc);color:var(--onsc)}.app .nav .add{width:66px;height:66px;border-radius:24px;background:var(--p);color:var(--onp);display:grid;place-items:center;flex:none;box-shadow:0 10px 30px rgba(0,0,0,.35)}
@keyframes wave{to{transform:translateX(-36px)}}@media (prefers-reduced-motion:reduce){.app *{animation:none!important}}`.trim();

// ---- Pictures of files, drawn here ----
const art = (x) => `<svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${x}</svg>`;
export const ART = {
  lake: art('<rect width="120" height="120" fill="#f6b38a"></rect><circle cx="78" cy="42" r="15" fill="#fff0cf"></circle><path d="M0 62l26-20 22 16 28-24 44 30v20H0z" fill="#5a4b7d"></path><path d="M0 74h120v46H0z" fill="#2c3b6b"></path><path d="M62 78h32M56 88h44M66 98h24" stroke="#f9c9a0" stroke-width="3" stroke-linecap="round"></path>'),
  hill: art('<rect width="120" height="120" fill="#a8cfff"></rect><circle cx="88" cy="30" r="12" fill="#fff"></circle><path d="M0 84c24-34 44-30 64-8 18-18 34-20 56-4v48H0z" fill="#3f8f5b"></path><path d="M0 102c40-20 80-16 120-4v22H0z" fill="#1f5b3a"></path>'),
  city: art('<rect width="120" height="120" fill="#1f2347"></rect><path d="M8 120V58h20v62zM34 120V36h18v84zM58 120V66h22v54zM86 120V46h24v74z" fill="#47529c"></path><path d="M13 68h4M21 68h4M13 80h4M39 48h4M45 60h4M39 72h4M64 76h4M72 88h4M92 58h4M100 70h4M92 82h4" stroke="#ffd479" stroke-width="5"></path>'),
  sea: art('<rect width="120" height="120" fill="#c8f0ee"></rect><path d="M0 50h120v70H0z" fill="#1b8a96"></path><path d="M0 70q15-9 30 0t30 0 30 0 30 0M0 90q15-9 30 0t30 0 30 0 30 0" stroke="#bff2f0" stroke-width="4" fill="none"></path><path d="M58 48V16l26 32z" fill="#fff"></path><path d="M44 52h48l-8 12H52z" fill="#b93c3c"></path>'),
  leaf: art('<rect width="120" height="120" fill="#ffe3b3"></rect><path d="M60 108V44" stroke="#5d7a2c" stroke-width="6"></path><path d="M60 74C34 74 24 56 22 36c24 0 38 14 38 38zM60 58c0-24 14-36 38-36 0 22-12 36-38 36z" fill="#7ba33a"></path>'),
  cake: art('<rect width="120" height="120" fill="#ffc9d9"></rect><path d="M22 62h76v40H22z" fill="#fff6ea"></path><path d="M22 62q0-16 14-16h48q14 0 14 16-9 12-19 0-9 12-19 0-9 12-19 0-10 12-19 0z" fill="#b0476d"></path><path d="M60 46V28" stroke="#2f4480" stroke-width="5"></path><path d="M60 14q8 9 0 15-8-6 0-15z" fill="#f29b2c"></path>'),
  train: art('<rect width="120" height="120" fill="#ffd18a"></rect><path d="M0 88h120v32H0z" fill="#7a5a3a"></path><rect x="14" y="36" width="92" height="52" rx="16" fill="#b3261e"></rect><rect x="24" y="46" width="20" height="18" rx="4" fill="#dff1ff"></rect><rect x="50" y="46" width="20" height="18" rx="4" fill="#dff1ff"></rect><rect x="76" y="46" width="20" height="18" rx="4" fill="#dff1ff"></rect><circle cx="36" cy="90" r="8" fill="#222"></circle><circle cx="84" cy="90" r="8" fill="#222"></circle>'),
  moon: art('<rect width="120" height="120" fill="#14203f"></rect><circle cx="66" cy="46" r="22" fill="#f5e9c8"></circle><circle cx="76" cy="40" r="19" fill="#14203f"></circle><path d="M0 96l30-16 26 12 30-20 34 20v28H0z" fill="#2b3f6e"></path>'),
};
const KIND = { pdf: ['picture_as_pdf', '#ffb4ab', '#8a0008', '#ffdeda', '#a3171a'], doc: ['description', '#b4c5ff', '#2f4480', '#dbe1ff', '#2155cd'], sheet: ['table_chart', '#9be3ae', '#0b4d25', '#c4f2cf', '#00682e'], music: ['music_note', '#ffb0d5', '#6e1e4c', '#ffd8e9', '#9b2f6c'], zip: ['folder_zip', '#ffd76a', '#5c4200', '#ffe9b3', '#6e5000'], folder: ['folder', 'var(--onsc)', 'var(--sc)', 'var(--sc)', 'var(--onsc)'], film: ['movie', '#d3bcff', '#4a3180', '#e9ddff', '#5b3fa8'] };
/** The picture of a file, or its kind in a colour of its own. */
export const thumb = (k, size = 48, r = 15) => { const s = Math.round(size * 0.52); return ART[k] ? `<span class="th" style="width: ${size}px; height: ${size}px; border-radius: ${r}px">${ART[k]}</span>` : `<span class="th k-${k}" style="width: ${size}px; height: ${size}px; border-radius: ${k === 'folder' ? r : Math.round(size / 2)}px">${ic(KIND[k][0], s, 1, `width: ${s}px; height: ${s}px`)}</span>`; };
export const kinds = Object.entries(KIND).map(([k, [, a, b, c, d]]) => `.k-${k}{background:${b};color:${a}}.light .k-${k}{background:${c};color:${d}}`).join('');

// ---- Where a file is: the small dot beside its size ----
const DOT = { done: ['cloud_done', 'At two places', 'var(--g)'], wait: ['schedule', 'Waiting to go up', 'var(--on2)'], here: ['mobile', 'Only on this iPhone', 'var(--t)'], bad: ['error', 'Did not go up', 'var(--e)'] };
export const ring = (pct, size = 18, w = 3, label = '') => { const r = (size - w) / 2, c = 2 * Math.PI * r; return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true" style="flex: none; display: block; transform: rotate(-90deg)"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--s4)" stroke-width="${w}"></circle><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--p)" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}"></circle></svg>`; };
export const dot = (s, pct = 40) => (s === 'go' ? `<span class="row" style="gap: 5px; color: var(--p); flex: none" aria-label="Going up, ${pct} percent">${ring(pct, 16)}${pct}%</span>` : `<span role="img" aria-label="${DOT[s][1]}" style="color: ${DOT[s][2]}; display: inline-flex; flex: none">${ic(DOT[s][0], 17, 1)}</span>`);
/** A wave for work that is going on. */
export const wave = (pct, h = 12) => `<span style="display: block; position: relative; height: ${h}px; flex: none" role="img" aria-label="${pct} percent"><span style="position: absolute; left: 0; width: ${pct}%; top: 0; bottom: 0; overflow: hidden; border-radius: 3px"><svg width="700" height="${h}" viewBox="0 0 700 ${h}" aria-hidden="true" style="display: block; animation: wave 1.6s linear infinite"><path d="M0 ${h / 2}${` q9 -${h * 0.72} 18 0 t18 0`.repeat(19)}" fill="none" stroke="var(--p)" stroke-width="4" stroke-linecap="round"></path></svg></span><span style="position: absolute; left: calc(${pct}% + 7px); right: 0; top: ${h / 2 - 2}px; height: 4px; border-radius: 2px; background: var(--s4)"></span></span>`;
/** The person, with a wavy ring while files go up. */
export const avatar = (pct = 0, size = 44) => {
  const R = size / 2 - 3, turn = (pct / 100) * 2 * Math.PI, pts = [];
  for (let i = 0; i <= 160; i++) { const t = (i / 160) * turn, r = R + 1.5 * Math.sin(13 * t); pts.push(`${(size / 2 + r * Math.sin(t)).toFixed(1)} ${(size / 2 - r * Math.cos(t)).toFixed(1)}`); }
  const inner = pct ? size - 15 : size - 6;
  return `<span style="position: relative; width: ${size}px; height: ${size}px; display: grid; place-items: center">${pct ? `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true" style="position: absolute; inset: 0"><circle cx="${size / 2}" cy="${size / 2}" r="${R}" fill="none" stroke="var(--s3)" stroke-width="3"></circle><path d="M${pts.join('L')}" fill="none" stroke="var(--p)" stroke-width="3.200" stroke-linecap="round" stroke-linejoin="round"></path></svg>` : ''}<span style="width: ${inner}px; height: ${inner}px; border-radius: 50%; background: var(--pc); color: var(--onpc); display: grid; place-items: center; font-weight: 640; font-size: ${Math.round(inner * 0.48)}px">S</span></span>`;
};

// ---- Parts of the screens ----
export const ib = (label, icon, more = '', cls = '', fill = 0, size = 24) => `<button class="ib ${cls}" aria-label="${esc(label)}"${more ? ` ${more}` : ''}>${ic(icon, size, fill)}</button>`;
export const search = (words = 'Search your files', more = 'data-go="search"') => `<div class="row" style="gap: 0; height: 52px; border-radius: 26px; background: var(--s2); padding: 0 5px 0 16px; flex: none">${ic('search', 22, 0, 'color: var(--on2)')}<button class="f1 cut mut" style="height: 52px; padding-left: 12px" aria-label="${words}" ${more}>${words}</button>${ib('Use a regular expression', 'regular_expression', '', 'mut', 0, 22)}${ib('Find anything in the app', 'tune', '', 'mut', 0, 22)}</div>`;
export const head = (title, { sub = '', pct = 30, tools = '', bell = true } = {}) => `<header class="row" style="align-items: flex-start; gap: 2px; flex: none"><div class="f1"><h1${title.length > 11 ? ' style="font-size: 30px; white-space: nowrap; line-height: 44px"' : ''}>${title}</h1>${sub ? `<p class="mut" style="margin-top: ${title.length > 11 ? 0 : 6}px; font-size: 15px">${sub}</p>` : ''}</div>${tools}${bell ? `<button class="ib" aria-label="Notifications, 2 new" data-go="bell" style="position: relative">${ic('notifications', 25)}<span aria-hidden="true" style="position: absolute; right: 9px; top: 8px; width: 11px; height: 11px; border-radius: 6px; background: var(--e); box-shadow: 0 0 0 2px var(--bg)"></span></button>` : ''}<button class="ib" aria-label="Your account. ${pct ? '12 of 40 files are copied' : 'Everything is copied'}" data-sheet="account">${avatar(pct)}</button></header>`;
const act = (i, bg, fg, more = '') => `<span${more} style="flex: 1; min-width: 0; background: ${bg}; color: ${fg}; display: grid; place-items: center; overflow: hidden">${ic(i, 25, 1)}</span>`;
/** A file in a list. Swipes bring out the buttons behind it, and the three dots hold all of them. */
export const file = (name, k, meta, state = 'done', { star = false, on = false, pick = false, pct = 40, x = 0 } = {}) => `<div class="it" data-row="${esc(name)}"><div aria-hidden="true" style="position: absolute; inset: 0; display: flex; justify-content: space-between"><span data-lead="1" style="width: ${Math.max(x, 0)}px; background: var(--tc); color: var(--ontc); display: grid; place-items: center; overflow: hidden">${ic('star', 26, 1)}</span><span data-trail="1" style="width: ${Math.max(-x, 0)}px; display: flex; overflow: hidden">${act('link', 'var(--sc)', 'var(--onsc)')}${act('drive_file_move', 'var(--pc)', 'var(--onpc)')}${act('delete', 'var(--ec)', 'var(--onec)', ' data-full="1"')}</span></div><div class="fr${on ? ' on' : ''}" data-slide="1" style="transform: translateX(${x}px)">${pick ? `<span aria-hidden="true" style="width: 26px; height: 26px; border-radius: 13px; display: grid; place-items: center; flex: none; ${on ? 'background: var(--p); color: var(--onp)' : 'box-shadow: inset 0 0 0 2px var(--ln2)'}">${on ? ic('check', 20) : ''}</span>` : ''}<button class="row f1" style="gap: 14px" data-open="${k === 'folder' ? 'folder' : 'view'}"${pick ? ` aria-pressed="${on}"` : ''}>${thumb(k)}<span class="f1"><span class="cut" style="display: block; font-weight: 560">${name}</span><span class="row mut sm" style="gap: 7px; margin-top: 2px"><span class="cut">${meta}</span>${state ? dot(state, pct) : ''}${star ? `<span style="color: var(--t); flex: none" role="img" aria-label="Starred">${ic('star', 17, 1)}</span>` : ''}</span></span></button>${pick ? '' : ib(`More for ${name}`, 'more_vert', 'data-sheet="menu"', 'mut')}</div></div>`;
export const group = (...rows) => `<div class="grp">${rows.join('')}</div>`;
const chev = ic('chevron_right', 22, 0, 'color: var(--on2)');
export const line = (icon, title, sub = '', after = chev, more = '', tone = '') => `<div class="it"><button class="fr" style="padding: 10px 14px 10px 12px; min-height: 64px"${more ? ` ${more}` : ''}>${icon ? `<span style="width: 42px; height: 42px; border-radius: 15px; display: grid; place-items: center; flex: none; ${tone || 'background: var(--sc); color: var(--onsc)'}">${icon.startsWith('<') ? icon : ic(icon, 23, 1)}</span>` : ''}<span class="f1"><span style="display: block; font-weight: 550">${title}</span>${sub ? `<span class="mut sm" style="display: block; margin-top: 1px">${sub}</span>` : ''}</span>${after}</button></div>`;
export const sw = (on = true) => `<span class="sw${on ? ' on' : ''}" role="img" aria-label="${on ? 'On' : 'Off'}"><i></i></span>`;
const TABS = [['home', 'Home'], ['folder', 'My files'], ['photo_library', 'Photos'], ['link', 'Shared'], ['more_horiz', 'More']];
export const nav = (at, live = false) => `<div class="nav"><nav class="pill gl" aria-label="Main">${TABS.map(([i, t], n) => `<button class="tb${live ? ` {{t${n}}}` : n === at ? ' on' : ''}" data-tab="${n}"${!live && n === at ? ' aria-current="page"' : ''}>${ic(i, 25, live || n === at ? 1 : 0)}${t}</button>`).join('')}</nav><button class="add" aria-label="Add" data-sheet="add">${ic('add', 33)}</button></div>`;
export const grab = '<div class="gr" aria-hidden="true"></div>';
export const sheet = (inner, { name = '', h = '' } = {}) => `<div class="scrim" data-shut="1"></div><section class="sh" role="dialog" aria-label="${esc(name)}" data-drag="1"${h ? ` style="height: ${h}px"` : ''}>${grab}${inner}</section>`;
export const back = (title, { up = 'My files', tools = '', sub = '' } = {}) => `<header style="flex: none; display: flex; flex-direction: column; gap: 12px"><div class="row" style="gap: 10px"><button class="ib t" aria-label="Back to ${up}" data-back="1">${ic('arrow_back', 24)}</button><span class="f1 mut cut" style="font-weight: 540">${up}</span>${tools}</div><div><h1>${title}</h1>${sub ? `<p class="mut" style="margin-top: 6px; font-size: 15px">${sub}</p>` : ''}</div></header>`;

/** One screen as a file of the canvas. */
export function board({ title, body, dark = true, logic = '', vals = '', state = '{}', more = '', root = '', w = 390, h = 844 }) {
  const props = { dark: { editor: 'boolean', default: dark, section: 'Look' }, $preview: { width: w, height: h } };
  return `<!doctype html>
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
${css}${kinds}${more}
</style>
</helmet>
<div class="{{look}}"${w !== 390 || h !== 844 ? ` style="width: ${w}px; height: ${h}px"` : ''}${root}>${body}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${JSON.stringify(props)}'>
class Component extends DCLogic {
state = ${state};
${logic}
renderVals() {
const S = this.state;
return { look: 'app' + ((this.props.dark ?? ${dark}) ? '' : ' light')${vals ? `, ${vals}` : ''} };
}
}
</script>
</body>
</html>
`;
}
