// Pieces of the page that both the build and the browser draw. Each function gives back markup.
import { fill as F } from './both.js';
import { ICONS, SHAPES } from './icons.js';
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = (n) => `<svg class="h-ic" viewBox="0 -960 960 960" aria-hidden="true"><path d="${ICONS[n]}"></path></svg>`;
export const points = (name) => SHAPES[name];
// A smooth outline through the points: each corner becomes a curve between the middles of its sides.
export function outline(p) {
  const n = p.length / 2; let d = '';
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, mx = (p[2 * i] + p[2 * j]) / 2, my = (p[2 * i + 1] + p[2 * j + 1]) / 2;
    d += i ? `Q${p[2 * i].toFixed(1)} ${p[2 * i + 1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}` : `M${mx.toFixed(1)} ${my.toFixed(1)}`;
    if (i === n - 1) d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${((p[0] + p[2]) / 2).toFixed(1)} ${((p[1] + p[3]) / 2).toFixed(1)}`;
  }
  return d + 'Z';
}
export const shape = (name, fill, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 100 100" aria-hidden="true"><path d="${outline(SHAPES[name])}"${fill ? ` style="fill:${fill}"` : ''}></path></svg>`;
export const badge = (name, fill, ink, ic) => `<span class="h-shape" style="color:${ink}">${shape(name, fill)}${icon(ic)}</span>`;

// The list box. o: id, label, value, open, find, q, rx, status, options [{v, t, s}], at, end
export function listbox(t, o) {
  const cur = o.all.find((x) => x.v === o.value) || o.all[0];
  return `<div class="h-lb" data-lb="${o.id}"><span class="h-lb-l" id="lb-${o.id}-l">${esc(o.label)}</span><button type="button" class="h-lb-b" id="lb-${o.id}" aria-haspopup="dialog" aria-expanded="${!!o.open}" aria-labelledby="lb-${o.id}-l lb-${o.id}-v"><span class="v" id="lb-${o.id}-v">${esc(cur.t)}</span>${icon('chev')}</button>${o.open ? listpop(t, o) : ''}</div>`;
}
export function listpop(t, o) {
  return `<div class="h-pop${o.end ? ' end' : ''}">${findbox(t, { id: 'lbq-' + o.id, hint: o.find, q: o.q, rx: o.rx, list: 'lbo-' + o.id })}<p class="h-lb-s" role="status">${esc(status(t, o))}</p><ul class="h-opts" id="lbo-${o.id}" role="listbox" aria-labelledby="lb-${o.id}-l">${options(o)}</ul></div>`;
}
export function status(t, o) {
  if (o.bad) return t.badRegex;
  const n = o.options.length;
  return n === 0 ? t.noMatch : n === 1 ? t.matches1 : F(t.matches, { n });
}
export const options = (o) => o.options.map((x, i) => `<li class="h-opt${i === o.at ? ' at' : ''}" id="lbo-${o.id}-${i}" role="option" aria-selected="${x.v === o.value}" data-v="${esc(x.v)}"><span>${esc(x.t)}${x.s ? `<small>${esc(x.s)}</small>` : ''}</span>${icon('check')}</li>`).join('');
export function findbox(t, o) {
  return `<div class="h-find">${icon('search')}<input class="h-in" type="search" id="${o.id}" value="${esc(o.q || '')}" placeholder="${esc(o.hint)}" aria-label="${esc(o.hint)}" autocomplete="off" spellcheck="false" autocapitalize="off"${o.list ? ` role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="${o.list}"` : ''}><button type="button" class="h-rx" aria-pressed="${!!o.rx}" aria-label="${esc(t.regex)}" title="${esc(t.regex)}">.*</button></div>`;
}
export function match(q, rx) {
  if (!q) return { ok: () => true };
  if (rx) { try { const r = new RegExp(q, 'i'); return { ok: (s) => r.test(s) }; } catch { return { ok: () => true, bad: true }; } }
  const w = q.toLowerCase().split(/\s+/).filter(Boolean);
  return { ok: (s) => { const x = s.toLowerCase(); return w.every((k) => x.includes(k)); } };
}

export function sheet(t, o) {
  const th = (id, ic, name) => `<button type="button" data-theme="${id}" aria-pressed="${o.theme === id}">${icon(ic)}${esc(name)}</button>`;
  return `<div class="h-menu h-sheet${o.langOpen ? ' has-pop' : ''}" id="sheet" role="dialog" aria-label="${esc(t.options)}"><div class="h-sheet-h"><h2>${esc(t.options)}</h2><button type="button" class="h-ib" data-act="close-sheet" aria-label="${esc(t.close)}">${icon('close')}</button></div>
<nav class="h-sheet-nav" aria-label="${esc(t.menu)}">${navLinks(t).map(([h, n, i]) => `<a class="h-mi" href="${o.home || ''}${h}">${icon(i)}${esc(n)}</a>`).join('')}</nav>
<div><span class="h-lb-l">${esc(t.theme)}</span><div class="h-seg" role="group" aria-label="${esc(t.theme)}">${th('system', 'sliders', t.system)}${th('light', 'light', t.light)}${th('dark', 'dark', t.dark)}</div></div>
${o.lang}
<div id="sheet-more">${o.more || ''}</div>
<button type="button" class="h-switch" role="switch" aria-checked="${!!o.plain}" data-act="plain"><span><b>${esc(t.plain)}</b><small>${esc(t.plainD)}</small></span><i class="h-sw"></i></button>
<button type="button" class="h-switch" role="switch" aria-checked="true" data-act="dim"><span><b>${esc(t.dim)}</b><small id="dim-say">${esc(t.dimD)}</small></span><i class="h-sw"></i></button>
<div class="h-sheet-end"><button type="button" class="h-btn h-gho" data-act="voice">${icon('audio')}${esc(t.voice)}</button><button type="button" class="h-btn h-gho" data-act="guard">${icon('lock')}${esc(t.guardH)}</button><button type="button" class="h-btn h-gho" data-act="tour">${icon('play')}${esc(t.tour)}</button><button type="button" class="h-btn h-gho" data-act="palette">${icon('search')}${esc(t.palette)}</button></div></div>`;
}
export const navLinks = (t) => [['#try', t.navTry, 'play'], ['#free', t.navFree, 'money'], ['#what', t.navWhat, 'spark'], ['#get', t.navGet, 'down'], ['#designs', t.navDesigns, 'palette'], ['#guides', t.navGuides, 'book'], ['#questions', t.navAsk, 'info']];
export const context = (items) => items.map((x) => (x === '-' ? '<hr class="h-sep">' : `<button type="button" class="h-mi" role="menuitem" data-do="${x[0]}">${icon(x[1])}${esc(x[2])}</button>`)).join('');
export function viewer(t, o) {
  return `<div class="h-view-top"><div><b id="view-t">${esc(o.t)}</b><small>${esc(o.g)}</small></div><div class="h-seg" role="group" aria-label="${esc(t.width)}"><button type="button" data-w="wide" aria-pressed="${o.w === 'wide'}">${esc(t.wide)}</button><button type="button" data-w="narrow" aria-pressed="${o.w === 'narrow'}">${esc(t.narrow)}</button></div><button type="button" class="h-btn h-ton h-dl" data-act="take" aria-haspopup="menu" aria-label="${esc(t.takeIt)}">${icon('down')}<span>${esc(t.takeIt)}</span></button><button type="button" class="h-ib" data-act="prev" aria-label="${esc(t.prev)}">${icon('back')}</button><button type="button" class="h-ib" data-act="next" aria-label="${esc(t.next)}">${icon('next')}</button><button type="button" class="h-ib h-x" data-act="close-view" aria-label="${esc(t.close)}">${icon('close')}</button></div><div class="h-canvas">${o.inside || ''}</div>`;
}
export const snack = (t, file, size) => `${badge('cookie', 'var(--sun)', 'var(--onsun)', 'down')}<div><b>${esc(t.started)}</b><small>${esc(F(t.startedD, { file, size }))}</small></div>`;
export const say = (ic, head, text) => `${badge('cookie', 'var(--sun)', 'var(--onsun)', ic)}<div><b>${esc(head)}</b>${text ? `<small>${esc(text)}</small>` : ''}</div>`;
export const mb = (n) => (n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
