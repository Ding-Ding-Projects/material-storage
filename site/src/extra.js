// The further page options at work: main colour, letters, the voice, and the page without a connection.
import * as L from './looks.js';
import * as V from './voice.js';
import { listbox } from './ui.js';
import { fill } from './both.js';
import { views } from './tabs.js';
export function setup({ t, D, List, store, el, $, $$, dialog, snack, say, still, relook }) {
  const root = document.documentElement; let T; const tint = async () => (T ??= await Promise.all([import('./tint.js'), import('./tokens.js')]).then(([x, k]) => ({ css: (h) => x.css(h, k.light, k.dark), dot: (h) => x.dot(h, k.light) }))), num = (k, d) => { const v = parseFloat(store.get(k)); return Number.isFinite(v) ? v : d; };
  /* Main colour. The finished rules are kept, so the next page has them before it is drawn. */
  const hue = () => num('hue', 264), dye = async (h) => { const x = await tint(); let s = $('#css-tint'); if (h === 264) { store.set('hue'); store.set('tint'); s?.remove(); } else { const c = x.css(h); store.set('hue', h); store.set('tint', c); if (!s) { s = document.createElement('style'); s.id = 'css-tint'; document.head.append(s); } s.textContent = c; } relook(); };
  if (hue() !== 264) dye(hue());
  /* Letters */
  const face = () => store.get('face') || '', wear = (v) => { store.set('face', v || null); for (const f of L.FACES) if (f) root.classList.toggle('f-' + f, f === v); };
  /* Without a connection */
  const can = 'serviceWorker' in navigator && 'caches' in window, NAME = 'material-storage-page'; let asked, busy = false; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); asked = e; });
  const mb = Math.round(D.offline.size / 1e6), state = () => (!can ? t.keepNo : store.get('kept') ? fill(t.keepOn, { n: mb }) : fill(t.keepOff, { n: mb }));
  async function fetchAll(tell) { const r = await fetch(D.base + 'offline.json', { cache: 'no-cache' }), o = await r.json(), c = await caches.open(NAME), at = new URL(D.base, location.href), l = [...o.files]; let n = 0; await Promise.all([1, 2, 3, 4, 5, 6].map(async () => { while (l.length) { const f = l.shift(), u = new URL(f, at), x = await fetch(u, { cache: 'no-cache' }); if (!x.ok) throw new Error(`${x.status} ${f}`); await c.put(u, x); tell?.(Math.round(++n / o.files.length * 100)); } })); const good = new Set(o.files.map((f) => new URL(f, at).href)); for (const k of await c.keys()) if (!good.has(k.url)) await c.delete(k); store.set('kept', o.v); }
  async function keepOn(tell) { await navigator.serviceWorker.register(D.base + 'sw.js', { scope: D.base }); await fetchAll(tell); }
  async function keepOff() { store.set('kept'); for (const r of await navigator.serviceWorker.getRegistrations()) if (new URL(D.base, location.href).href === r.scope) await r.unregister(); await caches.delete(NAME); }
  if (can && store.get('kept') && store.get('kept') !== D.offline.v && navigator.onLine) fetchAll().catch(() => { /* the kept one stays */ });
  /* The voice */
  const LANGS = D.lang === 'both' ? ['en', 'yue'] : D.lang === 'yue' ? ['yue', 'en'] : ['en'], NAMES = { en: 'voiceEn', yue: 'voiceYue' }; let pan, bar, off, from;
  const hold = () => { const x = $('[data-v=hold]', bar), y = $('[data-v=hold]', el(L.bar(t, 1, 1, reader.held))); if (x.getAttribute('aria-label') !== y.getAttribute('aria-label')) { x.innerHTML = y.innerHTML; x.setAttribute('aria-label', y.getAttribute('aria-label')); } };
  const reader = new V.Reader({ pick: (l) => store.get('voice.' + l), rate: () => ({ rate: num('rate', 1), pitch: num('pitch', 1) }),
    onat: (e, i, n) => { $$('.is-read').forEach((x) => x.classList.remove('is-read')); e.classList.add('is-read'); e.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' }); if (bar) { $('em', bar).textContent = `${i + 1} / ${n}`; hold(); return; } const b = (bar = el(L.bar(t, i + 1, n, reader.held))); document.body.append(b); b.addEventListener('click', (k) => { const v = k.target.closest('[data-v]')?.dataset.v; if (v === 'end') reader.stop(); else if (v === 'hold') { reader.pause(); hold(); } else if (v) reader.go(Math.max(0, reader.i + (v === 'next' ? 1 : -1))); }); },
    onstop: (why) => { bar?.remove(); bar = null; $$('.is-read').forEach((x) => x.classList.remove('is-read')); if (why) snack(say('warn', t.voiceFail, String(why))); } });
  addEventListener('pagehide', () => reader.stop(true));
  // What a person can see of the text, in order. Of a line in both languages each part goes to its own voice.
  function script() {
    const own = D.lang === 'yue' ? 'yue' : 'en', out = []; for (const e of $$('main :is(h1,h2,h3,p,li,dt,dd,summary,blockquote,td,th)')) { if (e.closest('.s-win,[hidden],pre,dialog,.h-pop') || !e.checkVisibility() || e.querySelector('h1,h2,h3,p,li,dt,dd,div,ul,table')) continue; const c = e.cloneNode(true), two = [...c.querySelectorAll('.h-2')].map((x) => { x.remove(); return x.textContent; }).join(' '); c.querySelectorAll('svg,button,select,.h-sr').forEach((x) => x.remove()); const lang = /^(yue|zh)/i.test(e.closest('[lang]')?.lang || '') ? 'yue' : e.closest('main [lang]') ? 'en' : own, a = c.textContent.trim(); if (a || two) out.push([e, [[lang, a], ['yue', two]].filter(([, s]) => s)]); }
    return out;
  }
  // Close to the top it starts with the headline.
  const top = () => (scrollY < innerHeight / 2 ? null : script().find(([e]) => e.getBoundingClientRect().top >= 70)?.[0]);
  function read() { const l = script(); reader.start(l, Math.max(0, l.findIndex(([e]) => e === from))); }
  const speaks = (l) => { const { v, lost } = V.voice(l, store.get('voice.' + l)); return !v ? t.voiceNo : fill(lost ? t.voiceLost : v.localService ? t.voiceIs : t.voiceNet, { v: v.name }); };
  const all = (l) => [{ v: '', t: t.voiceAuto, s: '' }, ...V.voices(l).map((v) => ({ v: v.voiceURI, t: v.name, s: `${v.lang}${v.localService ? '' : ', ' + t.voiceWeb}` }))], has = (l) => { const x = store.get('voice.' + l) || ''; return all(l).some((o) => o.v === x) ? x : ''; };
  function draw() {
    const o = { none: !V.there, on: store.get('voice') === 'on', rate: num('rate', 1), pitch: num('pitch', 1), boxes: LANGS.map((l) => [l, listbox(t, { id: 'v-' + l, label: t[NAMES[l]], value: has(l), all: all(l), options: all(l) }), speaks(l)]) };
    pan.innerHTML = L.voice(t, o); if (!V.there) return; for (const l of LANGS) new List({ id: 'v-' + l, root: pan, label: t[NAMES[l]], find: t.voiceFind, value: has(l), all: all(l), onpick: (v) => { store.set('voice.' + l, v || null); $('#voice-' + l).textContent = speaks(l); } });
  }
  function openVoice() {
    from = top();
    pan = dialog('m-now l-pan', t.voice); draw(); $('.h-ib', pan)?.focus(); off = V.onvoices(() => { if (pan && !List.now) draw(); }); pan.addEventListener('close', () => { off(); pan = null; });
    pan.addEventListener('input', (e) => { const k = { 'v-rate': 'rate', 'v-pitch': 'pitch' }[e.target.id]; if (!k) return; store.set(k, e.target.value === '1' ? null : e.target.value); e.target.style.setProperty('--at', `${((e.target.value - .5) / 1.5) * 100}%`); $('output', e.target.parentElement).textContent = e.target.value; });
    pan.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'close-voice') pan.close(); else if (a === 'voice-on') { const on = store.get('voice') !== 'on'; store.set('voice', on ? 'on' : null); if (!on) reader.stop(); draw(); $('[data-act=voice-on]', pan).focus(); } else if (a === 'voice-reset') { for (const k of ['voice.en', 'voice.yue', 'rate', 'pitch']) store.set(k); draw(); $('[data-act=voice-reset]', pan).focus(); } else if (a === 'read') { pan.dataset.gone = '1'; pan.close(); read(); } });
  }
  return {
    openVoice, reader,
    /** Puts the options into the sheet that was just opened. */
    async into(sh) {
      const box = $('#sheet-more', sh), x = await tint(); if (!sh.isConnected) return; box.innerHTML = L.colour(t, hue(), x.dot) + L.letters(t, face()) + (this.tabs?.there ? L.view(t, this.tabs.view(), views(t)) : '') + L.keep(t, { on: !!store.get('kept'), say: state(), install: !!asked });
      const mark = (h) => { $('output', box).textContent = t.hues[L.HUES.findIndex(([, y]) => y === h)] ?? `${h}°`; $$('[data-hue]', box).forEach((b) => b.setAttribute('aria-pressed', +b.dataset.hue === h)); $('#hue', box).value = h; };
      new List({ id: 'face', root: sh, label: t.face, find: t.faceFind, value: face(), all: L.faces(t), onopen: (o) => sh.classList.toggle('has-pop', o), onpick: wear });
      if (this.tabs?.there) new List({ id: 'view', root: sh, label: t.view, find: t.viewFind, value: this.tabs.view(), all: views(t), onopen: (o) => sh.classList.toggle('has-pop', o), onpick: (v) => this.tabs.set(v) });
      box.addEventListener('input', (e) => { if (e.target.id === 'hue') { mark(+e.target.value); dye(+e.target.value); } });
      box.addEventListener('click', async (e) => {
        const b = e.target.closest('button'); if (!b) return; if (b.dataset.hue) { mark(+b.dataset.hue); return dye(+b.dataset.hue); }
        if (b.dataset.act === 'install') { asked?.prompt(); asked = null; return b.remove(); }
        if (b.dataset.act !== 'keep' || !can || busy) return; const note = $('#keep-say', box); busy = true;
        try { if (store.get('kept')) await keepOff(); else await keepOn((n) => (note.textContent = fill(t.keepGo, { n }))); note.textContent = state(); } catch (x) { await keepOff().catch(() => {}); note.textContent = t.keepBad; } busy = false; b.setAttribute('aria-checked', !!store.get('kept'));
      });
    },
  };
}
