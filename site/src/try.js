// Brings the line at the top and the boxes to try to life. Only the first box locks anything; the others are models.
import * as L from './live.js';
import * as Lock from './lock.js';
import { icon, mb } from './ui.js';
import { job } from './jobs.js';
export function setup({ t, lang, core, still, wait, List, $, $$ }) {
  const F = L.F, press = (list, b) => list.forEach((x) => x.setAttribute('aria-pressed', x === b)), num = (n) => n.toLocaleString('en');
  const say = (id, x) => { const e = $(id); if (e.textContent !== x) e.textContent = x; };
  const range = (r) => r.style.setProperty('--at', ((r.value - r.min) / (r.max - r.min)) * 100 + '%');

  /* The line. It moves once by itself, so it is clear that it can. */
  const seam = $('#seam'), line = $('#seam-x'), at = (v) => seam.style.setProperty('--x', v); let touched = false;
  line.addEventListener('input', () => { touched = true; at(line.value); });
  for (const e of ['pointerdown', 'keydown']) line.addEventListener(e, () => (touched = true));
  if (!still() && scrollY < 200) { const to = +line.value, from = 92, t0 = performance.now() + 350; let rest = false; at(from); setTimeout(() => { rest = true; at(line.value); }, 2400); (function step(n) { if (touched || rest) return at(line.value); const x = Math.min(1, Math.max(0, (n - t0) / 1300)), k = 1 - (1 - x) ** 4; at((from + (to - from) * k).toFixed(2)); if (x < 1) requestAnimationFrame(step); })(performance.now()); }

  /* Locking for real */
  const go = $('#lock-go'), openB = $('#lock-open'), badB = $('#lock-bad'), out = $('#lock-out'); let last, turn = 0;
  const bytes = (n) => F(t.bytes, { n: num(n) });
  async function act(f) {
    const id = ++turn; out.classList.add('busy'); if (!Lock.ready()) say('#lock-say', F(t.lockWait, { n: mb(core) }));
    try { await (Lock.ready() ? Lock.load() : job('lock', Lock.load)); if (!still()) await wait(320); if (id === turn) await f(); } catch (e) { console.warn(e); if (id === turn) say('#lock-say', t.lockFail); }
    if (id === turn) out.classList.remove('busy');
  }
  go.addEventListener('click', () => act(async () => {
    last = await Lock.lock($('#lock-in').value); $('.m-noise', out).innerHTML = Lock.picture(last.bytes);
    say('#lock-name', last.name); say('#lock-size', bytes(last.bytes.length)); say('#lock-head', Lock.hex(last.bytes, 24)); say('#lock-say', F(t.lockDone, { a: bytes(last.before), b: bytes(last.bytes.length) }));
    $('span', go).textContent = t.lockAgain; openB.hidden = badB.hidden = false;
  }));
  openB.addEventListener('click', () => act(async () => { say('#lock-say', F(t.lockOpened, { x: await Lock.open(last) })); }));
  badB.addEventListener('click', () => act(async () => { say('#lock-say', (await Lock.refuse(last)) ? t.lockShut : t.lockFail); }));

  /* Two copies */
  const S = Object.fromEntries(L.SPOTS.map((k, i) => [k, { on: true, has: i < 2 }])); let fix = 0;
  const count = () => L.SPOTS.filter((k) => S[k].has).length, paint = (now) => { for (const k of L.SPOTS) $(`[data-spot=${k}]`).className = [S[k].has && 'has', !S[k].on && 'off', k === now && 'fill'].filter(Boolean).join(' '); };
  async function mend() {
    const id = ++fix, n = count(), to = L.SPOTS.find((k) => S[k].on && !S[k].has);
    if (n > 1) { paint(); return say('#copy-say', F(t.copy2, { n })); }
    if (!to) { paint(); return say('#copy-say', n ? t.copy1no : t.copy0); }
    paint(to); say('#copy-say', F(t.copyFix, { n: L.spotName(t, to) })); await wait(still() ? 500 : 1900); if (id !== fix) return;
    S[to].has = true; paint(); if (count() < 2) return mend(); say('#copy-say', t.copyNow);
  }
  $$('[data-flip]').forEach((b) => b.addEventListener('click', () => { const s = S[b.dataset.flip]; s.on = !s.on; if (!s.on) s.has = false; b.setAttribute('aria-checked', s.on); mend(); }));

  /* The first copy */
  const size = $('#size'), P = { net: 50 };
  function pace() { const gb = L.GB[size.value], s = L.pace(t, gb, P.net), e = $('#pace'); range(size); say('#size-o', L.gbText(gb)); size.setAttribute('aria-valuetext', L.gbText(gb)); e.style.setProperty('--v', s.part + '%'); e.dataset.hub = s.hubSlower; $('b', e).textContent = F(t.sizeParts, { n: num(s.parts) }); say('#size-say', s.text); }
  size.addEventListener('input', pace); $$('[data-net]').forEach((b) => b.addEventListener('click', () => { P.net = +b.dataset.net; press($$('[data-net]'), b); pace(); })); pace();

  /* The drive */
  const D = { os: 'win', mb: 30 };
  function drive() { const [is, text] = L.drive(t, D.os, D.mb), e = $('#drv'); e.dataset.is = is; say('#drv-at', D.os === 'win' ? 'S:' : '~/'); say('#drv-mb', D.mb < 1000 ? `${D.mb} MB` : `${D.mb / 1000} GB`); e.lastElementChild.outerHTML = icon({ ok: 'check', set: 'sliders', no: 'close' }[is]); say('#drv-say', text); }
  $$('.h-seg [data-os]').forEach((b) => b.addEventListener('click', () => { D.os = b.dataset.os; press($$('.h-seg [data-os]'), b); drive(); }));
  $$('[data-mb]').forEach((b) => b.addEventListener('click', () => { D.mb = +b.dataset.mb; press($$('[data-mb]'), b); drive(); }));

  /* Export, recovery key, shared link */
  new List({ id: 'fmt', label: t.expFmt, find: t.expFind, value: '0', all: L.formats(t), onpick: (v) => { const x = L.exported(t, +v); $('b', $('#exp-out')).textContent = x.file; say('#exp-say', x.text); } });
  $('#rec-go').addEventListener('click', () => { const b = crypto.getRandomValues(new Uint8Array(32)); let i = 0; const r = $('#rec'); r.innerHTML = L.keyRows(L.sheetKey(() => b[i++])); if (!still()) $$('span', r).forEach((s, k) => s.animate([{ transform: 'scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: k * 45, easing: 'cubic-bezier(.42,1.67,.21,.9)', fill: 'backwards' })); });
  $$('[data-as]').filter((b) => b.matches('button')).forEach((b) => b.addEventListener('click', () => { press($$('button[data-as]'), b); $('#shr').dataset.as = b.dataset.as; say('#shr-say', t.shrSay[b.dataset.as]); }));
}
