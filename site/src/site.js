// Everything that moves or answers on the page. Without it the page still reads and links. Guides use it too, so every part looks first whether it is there.
import * as Reset from './reset.js';
import { small } from './meter.js';
import { more, news } from './more-meter.js';
import * as U from './ui.js';
import { newest, pick } from './releases.js';
import { setup } from './try.js';
import { parts, html as alone, svg } from './export.js';
import * as Jobs from './jobs.js';
import * as N from './panels.js';
import * as Both from './both.js';
import { fill } from './both.js';
import { setup as extra } from './extra.js';
import { setup as guards } from './guard.js';
import { setup as tabbing } from './tabs.js';
const D = JSON.parse(document.getElementById('data').textContent), t = D.t, yue = D.lang === 'yue';
if (D.lang === 'both') Both.watch(document.body);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement, body = document.body, on = (e, f, o) => addEventListener(e, f, o);
const calm = matchMedia('(prefers-reduced-motion: reduce)'), touch = matchMedia('(pointer: coarse)'), sysDark = matchMedia('(prefers-color-scheme: dark)');
const store = { get(k) { try { return localStorage.getItem('ms.' + k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('ms.' + k) : localStorage.setItem('ms.' + k, v); } catch { /* private window */ } } };
const plain = () => root.classList.contains('plain'), dark = () => root.classList.contains('dark'), still = () => calm.matches || plain();
const el = (html) => { const x = document.createElement('div'); x.innerHTML = html; return x.firstElementChild; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = yue ? 'zh-Hant-HK' : 'en-GB', start = !!$('#seam');

/* List boxes */
class List {
  constructor(o) { Object.assign(this, { q: '', rx: false, at: 0 }, o); this.el = $(`[data-lb="${o.id}"]`, o.root || document); this.btn = $('.h-lb-b', this.el); this.btn.addEventListener('click', () => (this.pop ? this.close(true) : this.open())); this.btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !this.pop) { e.preventDefault(); this.open(); } }); }
  filter() { const m = U.match(this.q, this.rx); this.bad = m.bad; this.options = this.all.filter((x) => m.ok(x.t) || m.ok(`${x.t} ${x.s || ''}`)); this.at = m.bad ? -1 : Math.min(Math.max(0, this.at), this.options.length - 1); }
  open() {
    List.now?.close(); List.now = this; this.q = ''; this.at = Math.max(0, this.all.findIndex((x) => x.v === this.value)); this.filter();
    this.pop = el(U.listpop(t, this)); this.el.append(this.pop); this.btn.setAttribute('aria-expanded', 'true'); this.onopen?.(true);
    if (this.el.getBoundingClientRect().left + this.pop.offsetWidth > innerWidth - 8) this.pop.classList.add('end');
    this.in = $('input', this.pop); this.ul = $('ul', this.pop); this.ul.tabIndex = -1;
    this.pop.addEventListener('input', () => { this.q = this.in.value; this.at = 0; this.draw(); });
    this.pop.addEventListener('keydown', (e) => this.key(e));
    this.pop.addEventListener('click', (e) => { const r = e.target.closest('.h-rx'); if (r) { this.rx = !this.rx; r.setAttribute('aria-pressed', this.rx); this.at = 0; this.draw(); this.in.focus(); return; } const li = e.target.closest('.h-opt'); if (li) this.take(li.dataset.v); });
    this.pop.addEventListener('pointermove', (e) => { const li = e.target.closest('.h-opt'); if (li && !touch.matches) { const i = $$('.h-opt', this.ul).indexOf(li); if (i !== this.at) { this.at = i; this.mark(false); } } });
    (touch.matches ? this.ul : this.in).focus({ preventScroll: true }); this.mark();
    this.pop.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
  }
  draw() { this.filter(); this.ul.innerHTML = U.options(this); $('.h-lb-s', this.pop).textContent = U.status(t, this); this.mark(); }
  mark(scroll = true) { mark(this.ul, this.in, this.at, scroll); }
  key(e) {
    const n = this.options.length, go = STEP[e.key];
    if (go && n) { e.preventDefault(); this.at = move(this.at, go, n); this.mark(); }
    else if (e.key === 'Enter' && !e.target.closest('.h-rx')) { e.preventDefault(); if (this.options[this.at]) this.take(this.options[this.at].v); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(true); }
    else if (e.key === 'Tab' && !(e.target === this.in && !e.shiftKey)) this.close(false);
  }
  set(v) { this.value = v; $('.v', this.btn).textContent = (this.all.find((x) => x.v === v) || this.all[0]).t; }
  take(v) { this.set(v); this.close(true); this.onpick?.(v); }
  close(back) { if (!this.pop) return; this.pop.remove(); this.pop = null; if (List.now === this) List.now = null; this.btn.setAttribute('aria-expanded', 'false'); this.onopen?.(false); if (back) this.btn.focus({ preventScroll: true }); }
}
const STEP = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }, move = (at, go, n) => (Math.abs(go) === 1 ? (at + go + n) % n : Math.min(n - 1, Math.max(0, at + go)));
function mark(ul, input, at, scroll = true) { $$('.h-opt', ul).forEach((li, i) => { li.classList.toggle('at', i === at); if (i === at) { input.setAttribute('aria-activedescendant', li.id); if (scroll) ul.scrollTop = Math.max(0, li.offsetTop - ul.offsetTop - ul.clientHeight / 2 + li.clientHeight / 2); } }); if (at < 0 || !$('.h-opt', ul)) input.removeAttribute('aria-activedescendant'); }
on('pointerdown', (e) => { if (List.now && !List.now.el.contains(e.target)) List.now.close(); });

if (start) setup({ t, lang: D.lang, core: D.core, still, wait, List, $, $$ });

/* Files and versions. Until there is a release every row says that it is coming. */
let rel = D.releases, version; const dayIn = (l) => new Intl.DateTimeFormat(l, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), dayOf = { format: (d) => (D.lang === 'both' ? Both.join(dayIn('en-GB').format(d), dayIn('zh-Hant-HK').format(d)) : dayIn(tag).format(d)) };
const versionList = () => [{ v: '', t: t.eachNew, s: t.eachNewD }, ...rel.map((r) => ({ v: r.v, t: r.v, s: dayOf.format(new Date(r.date)) }))], chosen = () => rel.find((x) => x.v === version?.value) || newest(rel);
const ua = navigator.userAgent, os = /Android/.test(ua) ? 'android' : /iPhone|iPad|Mobile/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? 'phone' : /Mac OS/.test(ua) ? 'mac' : /Linux|X11|CrOS/.test(ua) ? 'linux' : 'win';
const mainFile = () => { const f = newest(rel).files; return (os === 'linux' ? ['appimage', 'deb', 'tar'] : os === 'android' ? ['apk'] : []).concat('setup', 'portable', 'appimage', 'apk', 'web').find((k) => f[k]); };
const wordOf = (k) => (['setup', 'online', 'portable'].includes(k) ? t.dlWin : ['appimage', 'deb', 'tar'].includes(k) ? t.dlLinux : k === 'apk' ? t.dlPhone : t.download);
function showFiles() {
  if (!rel.length) return;
  const r = chosen(), k = mainFile(), top = newest(rel).files[k];
  $$('[data-row]').forEach((li) => { const f = r.files[li.dataset.row], a = $('a', li); $('[data-size]', li).textContent = f ? `${f.v}, ${U.mb(f.size)}` : version?.value ? t.notInVersion : t.coming; a.hidden = !f; if (f) a.href = f.url; });
  $$('[data-sums]').forEach((a) => { const f = r.files[a.dataset.sums]; a.hidden = !f; if (f) a.href = f.url; });
  $('#get-p').textContent = t.getPnow; $('#version-box').hidden = false; const q = $('#ask-now'); if (q) q.textContent = q.dataset.now;
  if (top) { const p = $('#primary'); p.href = top.url; p.dataset.file = k; $('span', p).textContent = wordOf(k); $('#meta').textContent = fill(t.meta, { v: top.v, size: U.mb(top.size), date: dayOf.format(new Date(top.date)) }); }
}
function versions() { if (!version) version = new List({ id: 'version', label: t.version, find: t.findVersion, value: '', all: versionList(), onpick: () => showFiles() }); }
if (start) {
  if (os === 'linux' || os === 'android') { const ul = $('#files'), k = os === 'linux' ? 'linux' : 'phone'; $$(`[data-os=${k}]`, ul).reverse().forEach((li) => ul.prepend(li)); }
  $('#phone').hidden = !(os === 'phone' || os === 'mac' || os === 'android');
  if (rel.length) { versions(); showFiles(); }
  (async () => {
    try {
      let list; try { const c = JSON.parse(sessionStorage.getItem('ms.releases')); if (c && Date.now() - c.at < 6e5) list = c.list; } catch { /* no store */ }
      if (!list) { list = await Jobs.job('rel', async () => { const all = []; for (let page = 1; page <= 6; page++) { const a = await fetch(`https://api.github.com/repos/Ding-Ding-Projects/material-storage/releases?per_page=100&page=${page}`, { headers: { accept: 'application/vnd.github+json' } }); if (!a.ok) throw new Error(a.status); const l = await a.json(); all.push(...l); if (l.length < 100) break; } return pick(all); }); try { sessionStorage.setItem('ms.releases', JSON.stringify({ at: Date.now(), list })); } catch { /* no store */ } }
      if (!list.length) return;
      rel = [...list, ...rel.filter((r) => !list.some((x) => x.v === r.v))];
      versions(); version.all = versionList(); version.set(version.value); if (version.pop) version.draw(); showFiles();
    } catch { $('#offline').hidden = false; }
  })();
}

/* Small messages, and a shape that jumps out of a button when a download starts */
let snackOff;
function snack(inner) { $('.h-snack')?.remove(); clearTimeout(snackOff); const s = el(`<div class="h-snack" role="status">${inner}</div>`); ($('dialog[open]') || body).append(s); snackOff = setTimeout(() => s.remove(), 6500); }
const spring = (x) => 1 - Math.exp(-6 * x) * Math.cos(9 * x);
function morph(path, name, by, ms) { const to = U.points(name), a = U.points('cookie'), t0 = performance.now(); (function step(n) { const x = Math.min(1, (n - t0) / ms), k = x === 1 ? 1 : spring(x); path.setAttribute('d', U.outline(a.map((v, i) => v + (to[i] - v) * k))); path.setAttribute('transform', `rotate(${(by * k).toFixed(2)} 50 50)`); if (x < 1) requestAnimationFrame(step); })(t0); }
async function leap(from, then) {
  if (still() || !from.animate) return then();
  const r = from.getBoundingClientRect(), b = el(`<div class="h-burst">${U.shape('cookie', 'var(--sun)')}${U.icon('down')}</div>`); body.append(b);
  const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2, x1 = innerWidth / 2, y1 = innerHeight / 2;
  $('.h-ic', b).animate([{ transform: 'translateY(-90px)', opacity: 0 }, { transform: 'translateY(-90px)', opacity: 0, offset: .35 }, { transform: 'none', opacity: 1 }], { duration: 720, easing: 'cubic-bezier(.42,1.67,.21,.9)', fill: 'both' });
  const a = b.animate([{ transform: `translate(${x0}px,${y0}px) scale(.18)` }, { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 40}px) scale(.62)`, offset: .45 }, { transform: `translate(${x1}px,${y1}px) scale(1)` }], { duration: 640, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
  setTimeout(() => morph($('path', b), 'burst', 60, 1000), 240); await a.finished; await wait(620);
  await b.animate([{ transform: `translate(${x1}px,${y1}px) scale(1)` }, { transform: `translate(${x1}px,${innerHeight - 56}px) scale(.16)` }], { duration: 360, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }).finished; b.remove(); then();
}
on('click', (e) => {
  const a = e.target.closest?.('a[data-file]'); if (!a || e.defaultPrevented || !rel.length) return;
  const r = a.id === 'primary' ? newest(rel) : chosen(), f = r.files[a.dataset.file]; if (!f) return;
  leap(a, () => snack(U.snack(t, f.name, U.mb(f.size)))); Jobs.note('dl', fill(t.startedD, { file: f.name, size: U.mb(f.size) }));
});

/* Frames that show designs */
const src = (id) => `${D.base}designs/${id}.html`, paintFrame = (f) => f.contentWindow?.postMessage({ light: !dark() }, location.origin === 'null' ? '*' : location.origin), repaint = () => $$('iframe').forEach(paintFrame);
function frame(id, title, calmly) { const f = document.createElement('iframe'); f.src = `${src(id)}#${calmly ? 'still-' : 'x-'}${dark() ? 'dark' : 'light'}`; f.title = title; f.tabIndex = calmly ? -1 : 0; if (calmly) f.setAttribute('aria-hidden', 'true'); f.addEventListener('load', () => { paintFrame(f); f.classList.add('there'); }); return f; }
function fit(box, f, w) { const k = box.clientWidth / w; f.style.width = w + 'px'; f.style.height = Math.ceil(box.clientHeight / k) + 'px'; f.style.transform = `scale(${k})`; }

let cards = [], view, at, openView = (id) => { location.href = `${D.home || D.base}#design=${id}`; };
if (start) {
  /* The screens */
  const tabs = $$('.h-tab'), stage = $('#stage'), ph = $('.h-ph', stage); let feat = 0;
  cards = $$('#gal>li').map((li) => ({ li, file: $('.h-take1', li).dataset.file2, box: $('.h-thumb', li), id: li.dataset.id, g: li.dataset.g, s: li.dataset.s, w: +li.dataset.w, t: $('b', li).textContent, gn: $('span', $('.h-cap', li)).textContent }));
  const card = (id) => cards.find((x) => x.id === id), small = () => innerWidth < 861, widthIn = (c, box) => (c.w < 600 || c.id.startsWith('page/') ? c.w : box.clientWidth < 380 && small() ? 560 : box.clientWidth < 560 ? 480 : box === stage ? 1240 : 1440);
  const stageFit = () => { const f = $('iframe', stage), c = card('app/' + t.features[feat].id); if (!f || !c) return; if (c.w < 600) { const k = Math.min(stage.clientHeight / 844, stage.clientWidth / c.w); f.style.cssText = `width:${c.w}px;height:${Math.ceil(stage.clientHeight / k)}px;transform:translateX(${Math.max(0, (stage.clientWidth - c.w * k) / 2)}px) scale(${k})`; } else fit(stage, f, widthIn(c, stage)); };
  function mountStage() { stage.dataset.on = '1'; if (plain()) return stage.replaceChildren(); const x = t.features[feat], f = frame('app/' + x.id, x.t, true), b = el(`<button type="button" class="h-frame-btn h-ib" data-open="app/${x.id}" style="width:auto;height:auto;background:none;border-radius:inherit" aria-label="${U.esc(t.openDesign + ': ' + x.t)}"></button>`); stage.replaceChildren(ph.cloneNode(true), f, b); stageFit(); }
  function show(i, focus) {
    feat = i; const x = t.features[i]; tabs.forEach((b, j) => { b.setAttribute('aria-selected', j === i); b.tabIndex = j === i ? 0 : -1; });
    $('#panel').setAttribute('aria-labelledby', 'tab-' + x.id); $('#feat-t').textContent = x.t; $('#feat-d').textContent = x.d; const o = $('#feat-open'); o.href = src('app/' + x.id); o.dataset.open = 'app/' + x.id;
    if (focus) tabs[i].focus({ preventScroll: true }); const bar = tabs[i].parentElement; if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: tabs[i].offsetLeft - (bar.clientWidth - tabs[i].offsetWidth) / 2, behavior: still() ? 'auto' : 'smooth' });
    if (stage.dataset.on) mountStage();
  }
  tabs.forEach((b, i) => { b.addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); show(i); }); b.addEventListener('keydown', (e) => { const g = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (g) { e.preventDefault(); show((i + g + tabs.length) % tabs.length, true); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); show(e.key === 'Home' ? 0 : tabs.length - 1, true); } else if (e.key === ' ') { e.preventDefault(); show(i); } }); });
  new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); mountStage(); } }, { rootMargin: '1500px' }).observe(stage);

  /* The designs: only those near the window are running */
  const near = new IntersectionObserver((es) => es.forEach((e) => { const c = cards.find((x) => x.box === e.target); if (e.isIntersecting && !c.f && !plain()) { c.f = frame(c.id, c.t, true); c.box.append(c.f); fit(c.box, c.f, widthIn(c, c.box)); } }), { rootMargin: '900px' });
  const far = new IntersectionObserver((es) => es.forEach((e) => { const c = cards.find((x) => x.box === e.target); if (!e.isIntersecting && c.f) { c.f.remove(); c.f = null; } }), { rootMargin: '2400px' });
  let group = '', q = '', rx = false, limit = 0, shown = cards; const step = () => (innerWidth < 1101 ? 8 : 9);
  function gallery(reset) {
    if (reset) limit = step(); const m = U.match(q, rx), hit = cards.filter((c) => (!group || c.g === group) && m.ok(c.s)), n = plain() ? hit.length : limit; let i = 0;
    for (const c of cards) { const vis = hit.includes(c) && i++ < n; if (c.li.hidden === vis || c.on !== vis) { c.li.hidden = !vis; c.on = vis; for (const o of [near, far]) vis && !plain() ? o.observe(c.box) : o.unobserve(c.box); } if ((!vis || plain()) && c.f) { c.f.remove(); c.f = null; } }
    $('#dcount').textContent = m.bad ? t.badRegex : hit.length === 1 ? t.desCount1 : fill(t.desCount, { n: hit.length }); $('#dnone').hidden = hit.length > 0; $('#more').parentElement.hidden = hit.length <= n; shown = hit;
  }
  new List({ id: 'group', label: t.desGroup, find: t.findGroup, value: '', all: [{ v: '', t: t.allGroups, s: '' }, ...D.groups.map((g) => ({ v: g.id, t: g.t, s: g.n === 1 ? t.desCount1 : fill(t.desCount, { n: g.n }) }))], onpick: (v) => { group = v; gallery(true); } });
  const search = $('#dq'), srx = $('.h-rx', search.parentElement);
  search.addEventListener('input', () => { q = search.value; gallery(true); }); srx.addEventListener('click', () => { rx = !rx; srx.setAttribute('aria-pressed', rx); gallery(true); search.focus(); });
  $('#more').addEventListener('click', () => { const first = shown[limit]; limit += step(); gallery(); $('a', first?.li)?.focus({ preventScroll: true }); });
  gallery(true); relook = () => { gallery(); if (stage.dataset.on) mountStage(); };

  /* One design, opened */
  let mode, backTo;
  openView = (id, push = true) => {
    const c = card(id); if (!c) return;
    if (!view) {
      view = el('<dialog class="h-view" aria-labelledby="view-t"></dialog>'); body.append(view);
      view.addEventListener('close', () => { view.replaceChildren(); body.style.overflow = ''; if (location.hash.startsWith('#design=')) history.replaceState(null, '', '#designs'); backTo?.focus?.({ preventScroll: true }); });
      view.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const l = shown.includes(at) ? shown : cards, i = l.indexOf(at), a = b.dataset.act; if (a === 'take') takeMenu(b, at); else if (a === 'close-view') view.close(); else if (a === 'next' || a === 'prev') openView(l[(i + (a === 'next' ? 1 : -1) + l.length) % l.length].id); else if (b.dataset.w) { mode = b.dataset.w; $$('[data-w]', view).forEach((x) => x.setAttribute('aria-pressed', x === b)); place(); } });
      view.addEventListener('keydown', (e) => { if (e.target.closest('.h-seg,[role=menu]')) return; if (e.key === 'ArrowRight') $('[data-act=next]', view).click(); if (e.key === 'ArrowLeft') $('[data-act=prev]', view).click(); });
    }
    const had = view.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    at = c; mode ||= innerWidth < 700 ? 'narrow' : 'wide'; view.innerHTML = U.viewer(t, { t: c.t, g: c.gn, w: mode }); $('.h-seg', view).hidden = c.id.startsWith('page/') || c.w < 600; $('.h-canvas', view).append(frame(c.id, c.t, false));
    if (!view.open) { view.showModal(); body.style.overflow = 'hidden'; } place(); $(`[data-act=${had || 'close-view'}]`, view).focus(); if (push) history.replaceState(null, '', '#design=' + id);
  };
  function place() { if (!view?.open) return; const box = $('.h-canvas', view), f = $('iframe', box), W = box.clientWidth, w = at.id.startsWith('page/') || at.w < 600 ? at.w : mode === 'narrow' ? 440 : W >= 1000 ? W : 1280, k = Math.min(1, W / w); f.style.width = w + 'px'; f.style.height = Math.ceil(box.clientHeight / k) + 'px'; f.style.transform = `scale(${k})`; f.style.left = Math.max(0, (W - w * k) / 2) + 'px'; }
  on('click', (e) => { const a = e.target.closest?.('[data-open]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); backTo = a; openView(a.dataset.open); });
  // A link inside an opened design leads on to the next one.
  on('message', (e) => { const f = view?.open && $('iframe', view); if (f && e.source === f.contentWindow && e.origin === location.origin && typeof e.data?.open === 'string') openView('app/' + e.data.open); });
  const fromHash = () => { const m = /^#design=((?:app|page)\/\w+)$/.exec(location.hash); if (m) openView(m[1], false); else if (view?.open) view.close(); };
  on('hashchange', fromHash); fromHash();
  let sizing; on('resize', () => { cancelAnimationFrame(sizing); sizing = requestAnimationFrame(() => { stageFit(); for (const c of cards) if (c.f) fit(c.box, c.f, widthIn(c, c.box)); place(); closeMenu(); }); });
}

/* Colours and look */
var relook = relook || (() => {});
function setTheme(k, from) {
  const go = () => { store.set('theme', k === 'system' ? null : k); const d = k === 'dark' || (k === 'system' && sysDark.matches); root.classList.toggle('dark', d); root.classList.toggle('light', !d); repaint(); tint(); $$('[data-theme]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.theme === k)); };
  const change = k === 'system' ? sysDark.matches !== dark() : (k === 'dark') !== dark(); if (!change || still() || !document.startViewTransition) return go();
  const r = from?.getBoundingClientRect(), x = r ? r.left + r.width / 2 : innerWidth / 2, y = r ? r.top + r.height / 2 : 0, far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(go).ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 620, easing: 'cubic-bezier(.3,0,.1,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
}
const tint = () => $$('meta[name=theme-color]').forEach((m) => { m.removeAttribute('media'); m.content = getComputedStyle(root).backgroundColor; }), theme = () => store.get('theme') || 'system';
sysDark.addEventListener('change', () => { if (theme() === 'system') setTheme('system'); }); tint();
function setPlain(x) {
  store.set('look', x ? 'plain' : null); root.classList.toggle('plain', x); $('#css-plain').media = x ? 'all' : 'not all'; $('#css-modern').media = x ? 'not all' : 'all';
  List.now?.close(); relook(); meterWas = ''; if ($('#meter')) drawMeter(); requestAnimationFrame(() => { tint(); $('#options').scrollIntoView({ block: 'nearest' }); });
}

/* Page options */
const opt = $('#options'); let sh;
const langs = D.langs.map((l) => ({ v: l.id, t: l.name, s: l.also === l.name ? '' : l.also }));
function openSheet() {
  sh = el(U.sheet(t, { home: D.home, theme: theme(), plain: plain(), lang: U.listbox(t, { id: 'lang', label: t.language, value: D.lang, all: langs, options: langs }) })); opt.after(sh); opt.setAttribute('aria-expanded', 'true');
  new List({ id: 'lang', root: sh, label: t.language, find: t.findLang, value: D.lang, all: langs, onopen: (o) => sh?.classList.toggle('has-pop', o), onpick: toLang });
  sh.addEventListener('click', (e) => { const b = e.target.closest('button,a'); if (!b) return; const a = b.dataset.act; if (b.dataset.theme) setTheme(b.dataset.theme, b); else if (a === 'close-sheet') closeSheet(true); else if (a === 'plain') { setPlain(!plain()); b.setAttribute('aria-checked', plain()); } else if (a === 'dim') { b.setAttribute('aria-checked', 'false'); $('#dim-say').textContent = t.dimNo; setTimeout(() => b.setAttribute('aria-checked', 'true'), still() ? 120 : 420); } else if (a === 'tour') { closeSheet(); tour(); } else if (a === 'guard') { closeSheet(true); guard.openGuard(); } else if (a === 'voice') { closeSheet(true); xtra.openVoice(); } else if (a === 'palette') { closeSheet(true); openPalette(); } else if (b.matches('a')) closeSheet(); });
  // In the bar, moving to a low switch would drag the page along. Above everything it stays put.
  if (sh.showPopover) { const r = sh.getBoundingClientRect(), top = Math.round(Math.min(r.top, innerHeight * .35)); sh.popover = 'manual'; sh.style.cssText = `position:fixed;overflow:hidden auto;max-height:calc(100dvh - ${top + 12}px);inset:${top}px ${document.documentElement.clientWidth - r.right}px auto auto;margin:0`; sh.showPopover(); }
  $('.h-ib', sh).focus({ preventScroll: true }); xtra.into(sh);
}
const toLang = (v) => { const l = D.langs.find((x) => x.id === v); if (v !== D.lang) location.href = D.base + l.path + (D.guide ? `guides/${D.guide}.html` : location.hash.startsWith('#design=') ? '' : location.hash); };
function closeSheet(back) { if (!sh) return; sh.remove(); sh = null; opt.setAttribute('aria-expanded', 'false'); if (back) opt.focus({ preventScroll: true }); }
opt.addEventListener('click', () => (sh ? closeSheet(true) : openSheet()));
on('pointerdown', (e) => { if (sh && !sh.contains(e.target) && !opt.contains(e.target)) closeSheet(); }); on('focusin', (e) => { if (sh && !sh.contains(e.target) && e.target !== opt) closeSheet(); });

/* A dialog that closes with a press beside it */
function dialog(cls, label) { const d = el(`<dialog class="m-dlg ${cls}" aria-label="${U.esc(label)}"></dialog>`), back = document.activeElement; body.append(d); d.showModal(); d.addEventListener('click', (e) => { if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); } }); d.addEventListener('close', () => { d.remove(); if (!d.dataset.gone) back?.focus?.({ preventScroll: true }); }); return d; }

const xtra = extra({ t, D, List, store, el, $, $$, dialog, snack, say: U.say, still, relook: () => { tint(); repaint(); } });
// A menu at a point, for tabs. It behaves like the one on a right click.
const menuNear = (html, x, y, back, run) => { closeMenu(); List.now?.close(); closeSheet(); menuBack = back; menu = el(`<div class="h-menu h-ctx" role="menu" aria-label="${U.esc(t.tabs)}">${html}</div>`); menuAt = scrollY; body.append(menu); menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px'; menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px'; const its = $$('.h-mi', menu); its[0].focus({ preventScroll: true }); keys(menu, its); menu.addEventListener('click', (k) => { const b = k.target.closest('[data-do]'); if (b) { closeMenu(true); run(b.dataset.do); } }); };
const guard = guards({ t, D, store, el, $, $$, dialog, plain });
for (const b of $$('[data-live]')) b.addEventListener('click', () => { $$('[data-live]').forEach((x) => x.setAttribute('aria-pressed', x === b)); const i = $('#live'); i.src = `${D.base}pictures/${b.dataset.live}.webp`; i.alt = fill(t.liveAlt, { n: b.textContent }); });
$('#print')?.addEventListener('click', () => print());

/* Find anything: parts, designs, guides with their words, and actions */
let pal, words;
function choices() {
  const go = (hash) => () => { if (D.guide) location.href = D.home + hash; else { location.hash = hash; $(hash)?.scrollIntoView({ behavior: still() ? 'auto' : 'smooth' }); } }, act = (icon, name, f) => ({ k: 'do', icon, t: name, f });
  return [...U.navLinks(t).map(([h, n, i]) => ({ k: 'part', icon: i, t: n, f: go(h) })), { k: 'part', icon: 'done', t: t.standH, f: go('#stand') }, { k: 'part', icon: 'retry', t: t.mTitle, f: go('#reset') },
    act('tune', t.options, () => openSheet()), act(dark() ? 'light' : 'dark', dark() ? t.toLight : t.toDark, () => setTheme(dark() ? 'light' : 'dark')), act('speed', t.plain, () => setPlain(!plain())), act('info', t.now, () => openNow()), act('audio', t.voice, () => xtra.openVoice()), act('lock', t.guardH, () => guard.openGuard()), ...(D.guide ? [] : [act('play', t.tour, () => tour())]), ...(guard.school() ? [] : D.langs).filter((l) => l.id !== D.lang).map((l) => act('book', l.name, () => toLang(l.id))), act('link', t.share, () => send()), act('up', t.top, () => scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' })),
    ...D.guides.map((g) => ({ k: 'guide', icon: g.icon, t: g.t, d: g.d, x: words?.[g.id], f: () => (location.href = `${D.guide ? '' : 'guides/'}${g.id}.html`) })), ...cards.map((c) => ({ k: 'design', icon: 'palette', t: c.t, d: c.gn, f: () => openView(c.id) }))];
}
function openPalette() {
  if (pal) return pal.close(); List.now?.close(); closeMenu(); $$('dialog[open].m-dlg').forEach((d) => d.close()); if (view?.open) view.close();
  let rx = false, i = 0, hit = [], all = choices(); pal = dialog('m-pal', t.palette); pal.innerHTML = N.palette(t); const q = $('#pal-q'), ul = $('#pal-l');
  const draw = () => { const m = U.match(q.value, rx); hit = all.filter((x) => m.ok(`${x.t} ${x.d || ''}`)); if (q.value && !m.bad) hit.push(...all.filter((x) => x.x && !hit.includes(x) && m.ok(x.x))); i = Math.max(0, Math.min(i, hit.length - 1)); ul.innerHTML = N.rows(t, hit, i); $('#pal-s').textContent = m.bad ? t.badRegex : U.status(t, { options: hit }); mark(ul, q, i); };
  const take = (x) => { if (!x) return; pal.dataset.gone = '1'; pal.close(); x.f(); };
  q.addEventListener('input', () => { i = 0; draw(); }); $('.h-rx', pal).addEventListener('click', (e) => { rx = !rx; e.currentTarget.setAttribute('aria-pressed', rx); draw(); q.focus(); });
  pal.addEventListener('keydown', (e) => { const g = STEP[e.key]; if (g && hit.length) { e.preventDefault(); i = move(i, g, hit.length); mark(ul, q, i); } else if (e.key === 'Enter' && !e.target.closest('.h-rx')) { e.preventDefault(); take(hit[i]); } });
  ul.addEventListener('click', (e) => { const li = e.target.closest('.h-opt'); if (li) take(hit[+li.dataset.i]); }); pal.addEventListener('close', () => (pal = null)); draw(); q.focus();
  if (!words) fetch(D.guide ? 'search.json' : 'guides/search.json').then((r) => r.json()).then((l) => { words = Object.fromEntries(l.map((g) => [g.id, g.x])); if (pal) { all = choices(); draw(); } }).catch(() => {});
}
$('#palette').addEventListener('click', () => openPalette());
on('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openPalette(); } });

/* 🐤 What the page is doing */
let duck; const badge = $('#now-n'), clock = (x) => new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit', hour12: false }).format(x);
const drawNow = () => { badge.textContent = Jobs.jobs.length || (Jobs.bad.length ? '!' : ''); badge.classList.toggle('bad', !Jobs.jobs.length && Jobs.bad.length > 0); if (!duck) return; const had = document.activeElement?.dataset.act; $('.m-now-b', duck).outerHTML = el(`<div>${N.now(t, { at: Date.now(), jobs: Jobs.jobs, bad: Jobs.bad, log: Jobs.log }, clock)}</div>`).lastElementChild.outerHTML; if (had === 'clear-now') $('[data-act=close-now]', duck).focus(); };
function openNow() { if (duck) return duck.close(); $$('dialog[open].m-dlg').forEach((d) => d.close()); duck = dialog('m-now', '🐤'); duck.innerHTML = N.now(t, { at: Date.now(), jobs: Jobs.jobs, bad: Jobs.bad, log: Jobs.log }, clock); $('[data-act=close-now]', duck).focus(); const tick = setInterval(() => Jobs.jobs.length && drawNow(), 200); duck.addEventListener('close', () => { clearInterval(tick); duck = null; }); duck.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'close-now') duck.close(); else if (a === 'clear-now') Jobs.clear(); }); }
Jobs.watch(drawNow); $('#now').addEventListener('click', openNow);

/* The tour */
let endTour;
function tour() {
  if (endTour) endTour(); if (D.guide) return (location.href = D.home + '#tour'); let i = 0; const back = document.activeElement, ring = el('<div class="m-ring" aria-hidden="true"></div>'), box = el('<div class="m-coach" role="dialog" aria-live="polite"></div>'); body.append(ring, box);
  const put = () => { const x = document.getElementById(t.tourSteps[i][0]), r = x.getBoundingClientRect(), a = Math.max(8, r.top - 6), b = Math.min(innerHeight - 8, r.bottom + 6), l = Math.max(6, r.left - 6), w = Math.min(innerWidth - 6, r.right + 6) - l; ring.style.cssText = `top:${a}px;left:${l}px;width:${w}px;height:${Math.max(0, b - a)}px`; const h = box.offsetHeight, bw = box.offsetWidth, below = b + 14 + h < innerHeight, above = a - 14 - h > 0; box.style.top = (below ? b + 14 : above ? a - 14 - h : innerHeight - h - 20) + 'px'; box.style.left = Math.max(12, Math.min(innerWidth - bw - 12, below || above ? l + w / 2 - bw / 2 : innerWidth - bw - 20)) + 'px'; };
  const step = () => { box.innerHTML = N.coach(t, i); box.setAttribute('aria-label', t.tourSteps[i][1]); const x = document.getElementById(t.tourSteps[i][0]); if (!x.closest('.h-bar')) tabs.reveal(x); const y = x.closest('.h-bar') ? 0 : scrollY + x.getBoundingClientRect().top - 90; scrollTo({ top: y, behavior: still() ? 'auto' : 'smooth' }); put(); $('[data-go="1"]', box).focus({ preventScroll: true }); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTour(); } }; endTour = () => { ring.remove(); box.remove(); removeEventListener('scroll', put); removeEventListener('resize', put); removeEventListener('keydown', key, true); endTour = null; back?.focus?.({ preventScroll: true }); };
  box.addEventListener('click', (e) => { const g = e.target.closest('[data-go]')?.dataset.go; if (!g) return; if (g === '0') return endTour(); i += +g; if (i >= t.tourSteps.length) return endTour(); step(); });
  on('scroll', put, { passive: true }); on('resize', put); on('keydown', key, true); step();
}
if (location.hash === '#tour' && start) setTimeout(tour, 400);

/* The menu on a right click */
let menu, menuBack, menuAt = 0;
function closeMenu(back) { if (!menu) return; menu.remove(); menu = null; if (back) menuBack?.focus?.({ preventScroll: true }); }
const keys = (m, its, stop) => m.addEventListener('keydown', (k) => { const i = its.indexOf(document.activeElement), g = { ArrowDown: 1, ArrowUp: -1 }[k.key]; if (g) { k.preventDefault(); its[(i + g + its.length) % its.length].focus(); } else if (k.key === 'Home' || k.key === 'End') { k.preventDefault(); its.at(k.key === 'Home' ? 0 : -1).focus(); } else if (k.key === 'Escape' || k.key === 'Tab') { k.preventDefault(); if (stop) k.stopPropagation(); closeMenu(true); } });
on('contextmenu', (e) => {
  if (plain() || e.shiftKey || touch.matches || e.target.closest('input,textarea') || $('dialog[open]')) return;
  e.preventDefault(); closeMenu(); List.now?.close(); closeSheet(); menuBack = document.activeElement;
  const link = e.target.closest('a[href]'), picked = String(getSelection()).trim(), s = e.target.closest('section[id]'), part = s ? '#' + s.id : '#top', items = [];
  if (picked) items.push(['copytext', 'copy', t.cCopyText], '-'); if (link) items.push(['open', 'arrow_ne', t.cOpen], ['link', 'link', t.cCopyLink], '-');
  if (start) items.push(['dl', 'down', rel.length ? wordOf(mainFile()) : t.dlSoon]); if (!link) items.push(['part', 'link', t.cPart]);
  items.push('-', ['find', 'search', t.palette], ['theme', dark() ? 'light' : 'dark', dark() ? t.toLight : t.toDark], ['options', 'tune', t.options], '-', ['top', 'up', t.top]);
  menu = el(`<div class="h-menu h-ctx" role="menu" aria-label="${U.esc(t.menu)}">${U.context(items)}</div>`); menuAt = scrollY; body.append(menu);
  let x = e.clientX, y = e.clientY; if (!x && !y) { const r = e.target.getBoundingClientRect(); x = r.left + 16; y = r.bottom; }
  const w = menu.offsetWidth, h = menu.offsetHeight, l = Math.max(8, Math.min(x, innerWidth - w - 8)), tp = Math.max(8, Math.min(y, innerHeight - h - 8)); menu.style.left = l + 'px'; menu.style.top = tp + 'px'; menu.style.transformOrigin = `${x - l}px ${y - tp}px`;
  const its = $$('.h-mi', menu); its[0].focus({ preventScroll: true }); keys(menu, its);
  menu.addEventListener('click', (k) => { const b = k.target.closest('[data-do]'); if (!b) return; const d = b.dataset.do; closeMenu(); if (d === 'copytext') copy(picked); else if (d === 'open') window.open(link.href, '_blank', 'noopener'); else if (d === 'link') copy(link.href); else if (d === 'part') copy(location.origin + location.pathname + part); else if (d === 'dl') $('#primary').click(); else if (d === 'find') openPalette(); else if (d === 'theme') setTheme(dark() ? 'light' : 'dark', { getBoundingClientRect: () => ({ left: x, top: y, width: 0, height: 0 }) }); else if (d === 'options') openSheet(); else if (d === 'top') scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' }); });
});
on('pointerdown', (e) => { if (menu && !menu.contains(e.target) && !(menu.dataset.of && menuBack.contains(e.target))) closeMenu(); });
on('scroll', () => { if (menu && Math.abs(scrollY - menuAt) > 24) closeMenu(); }, { passive: true });
on('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { if (menu) closeMenu(true); else if (sh) closeSheet(true); } });

/* Taking a design along: the browser puts one file together, the way the build does for the zip */
const kept = {}, b64 = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(b); });
const grab = (p) => (kept[p] ??= fetch(D.base + p).then((r) => { if (!r.ok) throw new Error(p); return /woff2$/.test(p) ? r.blob().then(b64) : r.text(); }).catch((e) => { delete kept[p]; throw e; }));
async function take(c, kind, from) {
  const file = `${c.file}.${kind}`; snack(U.say('down', fill(t.takeWait, { n: c.t }))); let url;
  try {
    const blob = await Jobs.job('take', async () => { const p = await parts(await grab(`designs/${c.id}.html`), grab); return new Blob([kind === 'svg' ? svg(p, !dark()) : alone(p)], { type: kind === 'svg' ? 'image/svg+xml' : 'text/html' }); });
    url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = file; a.hidden = true; (view?.open ? view : body).append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    const done = () => snack(U.snack(t, file, U.mb(blob.size))); view?.open ? done() : leap(from, done);
  } catch { snack(U.say('retry', t.takeFail)); }
}
function takeMenu(btn, c) {
  if (menu?.dataset.of === c.id) return closeMenu(true); closeMenu(); List.now?.close(); menuBack = btn; const home = btn.closest('dialog') || body;
  menu = el(`<div class="h-menu h-down" role="menu" aria-label="${U.esc(fill(t.takeOne, { n: c.t }))}">${U.context([['html', 'globe', t.takeHtml], ['svg', 'image', t.takeSvg]])}</div>`); menu.dataset.of = c.id; menuAt = scrollY; home.append(menu);
  const r = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight, up = r.bottom + h + 16 > innerHeight; menu.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px'; menu.style.top = (up ? r.top - h - 8 : r.bottom + 8) + 'px'; menu.style.transformOrigin = up ? '100% 100%' : '100% 0';
  const its = $$('.h-mi', menu); its[0].focus({ preventScroll: true }); keys(menu, its, true); menu.addEventListener('click', (k) => { const b = k.target.closest('[data-do]'); if (!b) return; k.stopPropagation(); closeMenu(true); take(c, b.dataset.do, btn); });
}
if (start) { $('#gal').addEventListener('click', (e) => { const b = e.target.closest('.h-take1'); if (b) takeMenu(b, cards.find((c) => c.li.contains(b))); }); $('#take-all').addEventListener('click', (e) => leap(e.currentTarget, () => snack(U.snack(t, 'material-storage-designs.zip', U.mb(D.zip))))); }

/* Copy and send */
async function copy(text) {
  let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch { const a = document.createElement('textarea'); a.value = text; a.style.cssText = 'position:fixed;top:0;opacity:0'; body.append(a); a.select(); try { ok = document.execCommand('copy'); } catch { /* not allowed */ } a.remove(); }
  if (ok) snack(U.say('check', t.copied, text.slice(0, 90)));
}
async function send() { const url = location.origin + location.pathname; if (navigator.share) { try { await navigator.share({ title: document.title, url }); } catch { /* closed */ } } else copy(url); }
$$('[data-act=share]').forEach((b) => b.addEventListener('click', send));

/* The Codex reset meter: read only while it is near the window */
const meter = $('#meter'), big = $('#reset-more'), stamp = new Intl.DateTimeFormat(tag, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), X = { q: '', rx: false, kind: '' }; let meterOn = false, meterWas = '', moreWas = '';
function drawMeter() {
  const s = Reset.seen(), c = Reset.chances(s), read = Math.max(s.read ?? 0, s.listRead ?? 0), last = Reset.lastReset(s), o = { lang: D.lang, plain: plain(), now: Date.now(), last, p24: c.p24, p48: c.p48, off: !Reset.own().read, away: s.bad > 0, href: '#reset-more', read: read ? fill(yue ? '{t} 讀取。' : 'Read {t}.', { t: stamp.format(read) }) : '' };
  const is = JSON.stringify({ ...o, now: 0 }), ago = $('[data-cm=ago]', meter);
  if (is === meterWas && ago) { const x = Reset.span(o.now - last, D.lang); if (ago.textContent !== x) ago.textContent = x; } else if (is !== meterWas) { meterWas = is; const had = meter.contains(document.activeElement) && document.activeElement.className; meter.innerHTML = small(o); if (had) $('.' + had.split(' ')[0], meter)?.focus({ preventScroll: true }); }
  drawMore();
}
const listOf = () => Reset.seen().list, when = (x) => stamp.format(x), win = (k) => Reset.windowOf(k);
function drawMore(force) {
  if (big.hidden) return; const own = Reset.own(), is = JSON.stringify([own.five, own.week, own.read, win('five').over, win('week').over, plain()]), typing = big.contains(document.activeElement) && document.activeElement.matches('input');
  if (is !== moreWas || force) { const f = document.activeElement?.id, val = typing && document.activeElement.value; moreWas = is; big.innerHTML = more(t, { lang: D.lang, read: own.read, when, five: win('five'), week: win('week'), list: listOf(), ...X }); if (f && big.querySelector('#' + f)) { const i = $('#' + f); i.focus({ preventScroll: true }); if (typing && force !== 'kept') i.value = val; } }
  else { const l = $('#x-list'), h = news(t, listOf(), D.lang, { ...X, when }); if (l.dataset.h !== h) { l.dataset.h = h; l.innerHTML = h; if ($$('[data-kind]', big).length - 1 !== new Set(listOf().map((e) => e.kind)).size && !typing) drawMore(true); } for (const k of ['five', 'week']) { const w = win(k); if (!w.empty && !w.over) { const p = $(`[data-own=${k}]`), x = fill(t.mLeft, { t: Reset.span(w.left, D.lang) }); if (p.textContent !== x) p.textContent = x; } } }
}
function openMore(scroll) { big.hidden = false; moreWas = ''; drawMore(); if (scroll) big.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'start' }); }
if (meter) {
  meter.addEventListener('click', (e) => { if (!e.target.closest('.cm-go')) return; e.preventDefault(); openMore(true); }); if (location.hash === '#reset-more') openMore();
  big.addEventListener('submit', (e) => { e.preventDefault(); const k = e.target.dataset.form, i = $('input', e.target), x = Reset.typedTime(i.value); if (!x) { $(`[data-own=${k}]`).textContent = t.mBad; return i.focus(); } i.value = ''; Reset.setTime(k, x); drawMore('kept'); });
  big.addEventListener('input', (e) => { if (e.target.id === 'x-q') { X.q = e.target.value; $('#x-list').innerHTML = news(t, listOf(), D.lang, { ...X, when }); } });
  big.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.clear) { Reset.setTime(b.dataset.clear); $('#x-' + b.dataset.clear).focus(); } else if ('start' in b.dataset) Reset.setTime('five', Date.now() + Reset.FIVE); else if ('kind' in b.dataset) { X.kind = b.dataset.kind; $$('[data-kind]', big).forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#x-list').innerHTML = news(t, listOf(), D.lang, { ...X, when }); } else if (b.matches('.h-rx')) { X.rx = !X.rx; b.setAttribute('aria-pressed', X.rx); $('#x-list').innerHTML = news(t, listOf(), D.lang, { ...X, when }); $('#x-q').focus(); } else if ('read' in b.dataset) { Reset.setOwn({ read: !Reset.own().read }); $('[data-read]', big).focus(); askMeter(); } });
  Reset.watch(drawMeter); drawMeter(); const looks = () => meterOn && !document.hidden;
  new IntersectionObserver((l) => { meterOn = l.some((x) => x.isIntersecting); askMeter(); }, { rootMargin: '200px' }).observe(meter.parentElement);
  setInterval(() => { if (looks()) drawMeter(); }, 1000); setInterval(askMeter, 15000); document.addEventListener('visibilitychange', askMeter);
}
function askMeter() { if (!meterOn || document.hidden || !Reset.own().read || Date.now() < Reset.nextAsk()) return; Jobs.job('meter', async () => { await Reset.read(); if (Reset.seen().bad) throw new Error('no answer'); }).catch(() => {}).finally(drawMeter); }

/* One visit in ten: a dish says hello */
if (start && Math.random() < .1) setTimeout(async () => {
  if (document.hidden || $('dialog[open],.k-gate') || endTour || guard.school()) return;
  try {
    const d = await Jobs.job('dish', async () => { const l = await (await fetch(D.base + 'assets/dishes.json')).json(), x = l[Math.floor(Math.random() * l.length)]; if (x.img && !plain()) await new Promise((ok) => { const i = new Image(); i.onload = () => { x.src = x.img; ok(); }; i.onerror = ok; i.src = x.img; setTimeout(ok, 8000); }); return x; });
    const b = el(`<div class="m-dish" role="status">${N.dish(d, D.lang)}</div>`); body.append(b); b.addEventListener('click', () => b.remove()); setTimeout(() => b.remove(), 9000);
  } catch { /* no dish today */ }
}, 5000);
const tabs = tabbing({ t, store, el, $, $$, List, still, menuAt: menuNear }); if (!tabs.there) root.classList.remove('is-tabs', 't-left', 't-right', 't-top', 't-bottom'); xtra.tabs = tabs;
root.dataset.ready = '1';
