// The page as tabs instead of one long page: a strip at any edge, tabs that can be moved, pinned, closed and found again. The choice stays in this browser.
import { esc, icon, context, listbox } from './ui.js';
export const VIEWS = ['', 'left', 'right', 'top', 'bottom'];
const PARTS = [['top', 'home', 'tabStart'], ['try', 'play', 'navTry'], ['free', 'money', 'navFree'], ['what', 'spark', 'navWhat'], ['running', 'image', 'liveH'], ['get', 'down', 'navGet'], ['designs', 'palette', 'navDesigns'], ['guides', 'book', 'navGuides'], ['reset', 'clock', 'mTitle'], ['questions', 'info', 'navAsk']];
export const views = (t) => VIEWS.map((v, i) => ({ v, t: t.views[i], s: '' }));
/** Puts what a person kept together with what the page has: new parts are open, parts that are gone are left out. */
export function plan(kept, ids) {
  const k = kept && typeof kept === 'object' ? kept : {}, clean = (l) => (Array.isArray(l) ? l.filter((x, i) => ids.includes(x) && l.indexOf(x) === i) : []), order = clean(k.order); for (const [i, id] of ids.entries()) if (!order.includes(id)) order.splice(i ? order.indexOf(ids[i - 1]) + 1 : 0, 0, id);
  const pinned = clean(k.pinned), closed = clean(k.closed).filter((x) => !pinned.includes(x)); if (closed.length === ids.length) closed.length = 0;
  return { order: [...order.filter((x) => pinned.includes(x)), ...order.filter((x) => !pinned.includes(x))], pinned, closed };
}
export const strip = (t, l, s, at, tall) => `<div class="t-strip" id="tabs"><div class="t-list" role="tablist" aria-label="${esc(t.tabs)}" aria-orientation="${tall ? 'vertical' : 'horizontal'}">${s.order.filter((x) => !s.closed.includes(x)).map((id) => { const p = l.find((x) => x.id === id), pin = s.pinned.includes(id); return `<div class="t-one${pin ? ' is-pin' : ''}" role="presentation" draggable="true" data-tab="${id}"><button type="button" class="h-tab" role="tab" id="t-${id}" aria-controls="${id}" aria-selected="${id === at}" tabindex="${id === at ? 0 : -1}" title="${esc(p.t)}">${icon(p.icon)}<span>${esc(p.t)}</span>${pin ? `<i class="t-pin" aria-label="${esc(t.tabPinned)}">${icon('star')}</i>` : ''}</button>${pin ? '' : `<button type="button" class="t-x" tabindex="-1" aria-hidden="true" data-x="${id}">${icon('close')}</button>`}</div>`; }).join('')}</div>${listbox(t, { id: 'tabs-all', label: t.tabAll, value: at, all: l.map((x) => ({ v: x.id, t: x.t, s: '' })), options: [] })}</div>`;
export function setup({ t, store, el, $, $$, List, still, menuAt }) {
  const root = document.documentElement, main = $('main'), l = PARTS.filter(([id]) => document.getElementById(id)?.parentElement === main).map(([id, ic, k]) => ({ id, icon: ic, t: t[k] })), ids = l.map((x) => x.id); let at = 'top', bar, s, drag;
  const view = () => (VIEWS.includes(store.get('view')) ? store.get('view') || '' : ''), narrow = matchMedia('(max-width: 860px)'), tall = () => /left|right/.test(view()) && !narrow.matches, read = () => { let k; try { k = JSON.parse(store.get('tabs')); } catch { /* broken, start fresh */ } s = plan(k, ids); }, keep = () => store.set('tabs', JSON.stringify(s));
  const partOf = (e) => { while (e && e.parentElement !== main) e = e.parentElement; return e && ids.includes(e.id) ? e.id : null; };
  function draw(focus) {
    const old = bar, n = el(strip(t, l, s, at, tall())), y = old ? $('.t-list', old).scrollTop : 0, x = old ? $('.t-list', old).scrollLeft : 0; if (old) old.replaceWith(n); else main.before(n); bar = n; const box = $('.t-list', n); box.scrollTop = y; box.scrollLeft = x;
    new List({ id: 'tabs-all', root: n, label: t.tabAll, find: t.tabFind, value: at, all: l.map((p) => ({ v: p.id, t: p.t, s: s.closed.includes(p.id) ? t.tabClosed : s.pinned.includes(p.id) ? t.tabPinned : '' })), onpick: (v) => show(v, true) });
    $('.h-lb-b span', n).textContent = t.tabAll; const b = $(`#t-${at}`, n); b?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (focus) $(`#t-${focus === true ? at : focus}`, n)?.focus({ preventScroll: true });
  }
  function show(id, focus) { if (!view() || !ids.includes(id)) return; at = id; if (s.closed.includes(id)) { s.closed = s.closed.filter((x) => x !== id); keep(); } for (const p of l) { const e = document.getElementById(p.id); e.classList.toggle('t-on', p.id === id); e.setAttribute('role', 'tabpanel'); e.setAttribute('aria-labelledby', `t-${p.id}`); } draw(focus); dispatchEvent(new Event('resize')); }
  const pick = (id, focus) => { show(id, focus); history.replaceState(null, '', '#' + id); scrollTo({ top: 0 }); };
  const isOpen = () => s.order.filter((x) => !s.closed.includes(x));
  function shut(list) { const o = isOpen(), gone = list.filter((x) => !s.pinned.includes(x) && o.includes(x)); if (!gone.length || gone.length === o.length) return; const i = o.indexOf(at); s.closed.push(...gone); keep(); const left = isOpen(), next = left.includes(at) ? at : o.slice(i).find((x) => left.includes(x)) || left.at(-1); if (next !== at) pick(next, true); else draw(true); }
  function move(id, to) { const o = s.order.filter((x) => x !== id), seen = o.filter((x) => !s.closed.includes(x)), pin = s.pinned.includes(id), lo = pin ? 0 : seen.filter((x) => s.pinned.includes(x)).length, hi = pin ? seen.filter((x) => s.pinned.includes(x)).length : seen.length, i = Math.max(lo, Math.min(hi, to)); o.splice(i < seen.length ? o.indexOf(seen[i]) : o.length, 0, id); s.order = o; keep(); draw(id); }
  function pinIt(id) { s.pinned = s.pinned.includes(id) ? s.pinned.filter((x) => x !== id) : [...s.pinned, id]; s = plan(s, ids); keep(); draw(id); }
  function menuFor(id, x, y) {
    const i = isOpen().indexOf(id), pin = s.pinned.includes(id), its = [['pin', 'star', pin ? t.tabUnpin : t.tabPin]]; if (i > 0) its.push(['up', 'up', t.tabBefore]); if (i < isOpen().length - 1) its.push(['down', 'down', t.tabAfter]); if (!pin && isOpen().length > 1) its.push('-', ['close', 'close', t.tabClose], ['others', 'close', t.tabOthers]); if (s.closed.length) its.push(['all', 'restore', t.tabOpenAll]); its.push('-', ...VIEWS.slice(1).filter((v) => v !== view()).map((v) => [`to-${v}`, 'grid', t.views[VIEWS.indexOf(v)]]), ['to-', 'list', t.views[0]]);
    menuAt(context(its), x, y, $(`#t-${id}`), (d) => { if (d === 'pin') pinIt(id); else if (d === 'up') move(id, i - 1); else if (d === 'down') move(id, i + 1); else if (d === 'close') shut([id]); else if (d === 'others') shut(isOpen().filter((x) => x !== id)); else if (d === 'all') { s.closed = []; keep(); draw(true); } else set(d.slice(3)); });
  }
  function wire() {
    const on = (k, f) => document.addEventListener(k, (e) => { if (view() && bar?.contains(e.target)) f(e); });
    on('click', (e) => { const x = e.target.closest('[data-x]'), b = e.target.closest('.t-list [role=tab]'); if (x) shut([x.dataset.x]); else if (b) pick(b.parentElement.dataset.tab, true); });
    on('auxclick', (e) => { const o = e.target.closest('[data-tab]'); if (e.button === 1 && o) { e.preventDefault(); shut([o.dataset.tab]); } });
    on('keydown', (e) => { const b = e.target.closest('.t-list [role=tab]'); if (!b) return; const id = b.parentElement.dataset.tab, o = isOpen(), i = o.indexOf(id), g = { [tall() ? 'ArrowDown' : 'ArrowRight']: 1, [tall() ? 'ArrowUp' : 'ArrowLeft']: -1 }[e.key]; if (g && e.altKey) { e.preventDefault(); move(id, i + g); } else if (g) { e.preventDefault(); pick(o[(i + g + o.length) % o.length], true); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); pick(o.at(e.key === 'Home' ? 0 : -1), true); } else if (e.key === 'Delete') { e.preventDefault(); shut([id]); } });
    on('contextmenu', (e) => { const o = e.target.closest('[data-tab]'); if (!o || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); const r = o.getBoundingClientRect(); menuFor(o.dataset.tab, e.clientX || r.left + 16, e.clientY || r.bottom); });
    on('dragstart', (e) => { drag = e.target.closest?.('[data-tab]')?.dataset.tab; if (drag) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag); } });
    on('dragover', (e) => { const o = e.target.closest('[data-tab]'); if (drag && o) { e.preventDefault(); $$('.t-over', bar).forEach((x) => x !== o && x.classList.remove('t-over')); o.classList.add('t-over'); } });
    on('drop', (e) => { const o = e.target.closest('[data-tab]'); if (drag && o) { e.preventDefault(); const id = drag, to = isOpen().indexOf(o.dataset.tab); drag = null; if (id !== o.dataset.tab) move(id, to); } }); on('dragend', () => { drag = null; $$('.t-over', bar).forEach((x) => x.classList.remove('t-over')); });
    // A link to a part opens its tab first, so the browser finds the place.
    document.addEventListener('click', (e) => { const a = e.target.closest?.('a[href^="#"]'); if (!view() || !a || a.getAttribute('href').length < 2) return; reveal(document.getElementById(a.getAttribute('href').slice(1))); }, true);
    addEventListener('hashchange', () => { if (view() && !location.hash.startsWith('#design=')) { const x = document.getElementById(location.hash.slice(1)); if (x) { reveal(x); if (!ids.includes(x.id)) x.scrollIntoView(); else scrollTo({ top: 0 }); } } });
    narrow.addEventListener('change', () => view() && draw());
  }
  const reveal = (e) => { const id = view() && e && partOf(e); if (id && id !== at) show(id); };
  function set(v) {
    const near = !root.classList.contains('is-tabs') && l.filter((p) => document.getElementById(p.id).getBoundingClientRect().top < 200).at(-1)?.id; store.set('view', v || null); for (const x of VIEWS) if (x) root.classList.toggle('t-' + x, x === v); root.classList.toggle('is-tabs', !!v);
    if (!v) { const was = document.getElementById(at); bar?.remove(); bar = null; for (const p of l) { const e = document.getElementById(p.id); e.classList.remove('t-on'); e.removeAttribute('role'); e.removeAttribute('aria-labelledby'); } was?.scrollIntoView(); return; }
    read(); const hash = partOf(document.getElementById(location.hash.slice(1))) || (location.hash.startsWith('#design=') ? 'designs' : null); show(bar ? at : hash || (!near || s.closed.includes(near) ? isOpen()[0] : near));
  }
  if (l.length > 1) { wire(); if (view()) set(view()); }
  return { set, view, reveal, there: l.length > 1 };
}
