// A lock for this page and a school mode. Both are for fun: they live in this browser only, and clearing the data of this site takes them away.
import { esc, icon } from './ui.js';
const enc = new TextEncoder(), hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const stretch = async (word, salt) => hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 210000 }, await crypto.subtle.importKey('raw', enc.encode(word), 'PBKDF2', false, ['deriveBits']), 256));
export const make = async (word) => { const s = hex(crypto.getRandomValues(new Uint8Array(16))); return `${s}.${await stretch(word, s)}`; };
export const fits = async (word, kept) => { const [s, h] = kept.split('.'); return (await stretch(word, s)) === h; };
const field = (id, label, more = '') => `<label class="h-ctl-l" for="${id}">${esc(label)}</label><input class="k-in" id="${id}" type="password" autocomplete="off" maxlength="200" ${more}>`;
export const gate = (t) => `<div class="k-gate" role="dialog" aria-modal="true" aria-labelledby="k-h"><form class="k-box"><span class="k-mark">${icon('lock')}</span><h1 id="k-h">${esc(t.lockGateH)}</h1><p>${esc(t.lockFun)}</p>${field('k-w', t.lockWord)}<p class="h-small" id="k-say" role="alert"></p><button class="h-btn h-pri h-big">${esc(t.lockGateGo)}</button><details><summary>${esc(t.lockLost)}</summary><p>${esc(t.lockLostD)}</p></details></form></div>`;
export function panel(t, o) {
  return `<div class="m-now-h">${icon('lock')}<h2>${esc(t.guardH)}</h2><button type="button" class="h-ib" data-act="close-guard" aria-label="${esc(t.close)}">${icon('close')}</button></div><div class="l-voice"><p>${esc(t.lockFun)}</p>${o.lock ? `<p><b>${esc(t.lockIsOn)}</b></p><div class="h-row"><button type="button" class="h-btn h-pri" data-act="lock-now">${icon('lock')}${esc(t.lockNow)}</button><button type="button" class="h-btn h-gho" data-act="lock-off">${esc(t.lockOff)}</button></div>` : `<form data-form="lock">${field('k-new', t.lockNew)}<p class="h-small">${esc(t.lockNewD)}</p><button class="h-btn h-pri">${icon('lock')}${esc(t.lockOn)}</button></form>`}<p class="h-small" id="guard-say" role="status"></p><hr class="h-sep"><button type="button" class="h-switch" role="switch" aria-checked="${o.school}" data-act="school"><span><b>${esc(o.name)}</b><small>${esc(t.schoolD)}</small></span><i class="h-sw"></i></button><form data-form="name"><label class="h-ctl-l" for="k-name">${esc(t.schoolName)}</label><input class="k-in" id="k-name" maxlength="40" value="${esc(o.name)}" autocomplete="off"><button class="h-btn h-gho">${esc(t.mKeep)}</button></form></div>`;
}
export function setup({ t, D, store, el, $, $$, dialog, plain }) {
  const root = document.documentElement, isLocked = () => !!store.get('lock'), school = () => store.get('school') === 'on', name = () => store.get('school.name') || t.school; let tries = 0, until = 0;
  const open = () => { try { sessionStorage.setItem('ms.open', store.get('lock')); } catch { /* it asks again on the next page */ } root.classList.remove('is-shut'); };
  const wait = () => Math.ceil((until - Date.now()) / 1000);
  // One count of tries for every place that asks for the word.
  const check = async (w, say) => { if (wait() > 0) { say(t.lockWait.replaceAll('{n}', wait())); return false; } if (await fits(w, store.get('lock'))) { tries = 0; return true; } if (++tries % 5 === 0) until = Date.now() + 30000; say(tries % 5 === 0 ? t.lockWait.replaceAll('{n}', 30) : t.lockWrong); return false; };
  function shut() {
    if ($('.k-gate')) return; root.classList.add('is-shut'); const g = el(gate(t)), inp = $('#k-w', g); document.body.append(g); $('dialog[open]')?.close(); for (const k of ['keydown', 'contextmenu', 'click', 'pointerdown']) g.addEventListener(k, (e) => e.stopPropagation()); const only = (e) => { if (g.isConnected && !g.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } }; for (const k of ['keydown', 'contextmenu', 'click']) addEventListener(k, only, true); for (const x of document.body.children) if (x !== g && x.nodeName !== 'SCRIPT') x.inert = true; inp.focus();
    g.addEventListener('submit', async (e) => { e.preventDefault(); const ok = await check(inp.value, (s) => ($('#k-say', g).textContent = s)); if (!ok) { inp.select(); return; } g.remove(); for (const x of document.body.children) x.inert = false; open(); $('#options').focus({ preventScroll: true }); });
  }
  // School mode: English only, and no dim sum. The other languages are not offered while it is on.
  const strict = () => { root.classList.toggle('is-school', school()); if (school() && D.lang !== 'en') location.replace(D.base + (D.guide ? `guides/${D.guide}.html` : '')); $$('.m-dish').forEach((x) => x.remove()); };
  function openGuard() {
    const p = dialog('m-now l-pan', t.guardH), draw = () => { p.innerHTML = panel(t, { lock: isLocked(), school: school(), name: name() }); }, say = (s) => ($('#guard-say', p).textContent = s); draw(); $('.h-ib', p).focus(); let ask;
    // Taking the lock or the school mode away needs the word, when there is one.
    const need = (then) => { if (!isLocked()) return then(); if (!ask) { ask = el(`<form class="k-ask">${field('k-old', t.lockWord)}<button class="h-btn h-pri">${esc(t.lockGateGo)}</button></form>`); $('#guard-say', p).before(ask); ask.addEventListener('submit', async (e) => { e.preventDefault(); e.stopPropagation(); if (await check($('input', ask).value, say)) { ask = null; then(); } }); } $('input', ask).focus(); };
    p.addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target.dataset.form; if (f === 'lock') { const w = $('#k-new', p).value; if (w.length < 4) return say(t.lockShort); store.set('lock', await make(w)); open(); draw(); say(t.lockDoneOn); } else if (f === 'name') { store.set('school.name', $('#k-name', p).value.trim() || null); draw(); } });
    p.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'close-guard') p.close(); else if (a === 'lock-now') { p.dataset.gone = '1'; p.close(); try { sessionStorage.removeItem('ms.open'); } catch { /* no store */ } shut(); } else if (a === 'lock-off') need(() => { store.set('lock'); draw(); say(t.lockDoneOff); }); else if (a === 'school') { if (school()) need(() => { store.set('school'); strict(); draw(); }); else { store.set('school', 'on'); strict(); draw(); } } });
  }
  addEventListener('storage', (e) => { if (/^ms\.school/.test(e.key || '')) strict(); if (e.key === 'ms.lock' && e.newValue) shut(); });
  if (root.classList.contains('is-shut')) shut(); strict();
  return { openGuard, school };
}
