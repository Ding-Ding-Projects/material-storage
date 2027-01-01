// Setup and the small window at many sizes: nothing may run off the side, be cut, or lie over something else.
//   node drive/test/fits.mjs [chrome]     (after the pages are built)
import { each, wait } from './browser.mjs';
const PRESS = `[...document.querySelectorAll('.s-right md-filled-button, .s-right .plain-btn.primary, .s-left md-filled-button, .s-left .plain-btn.primary')].at(-1)?.click()`;
const PAGES = [['setup.html', ''], ['setup.html?where=more', PRESS], ['setup.html?where=more&offer', PRESS], ['setup.html?where=more&offer&asking', PRESS, 1], ['setup.html?where=more&offer&no', PRESS, 1], ['setup.html?where=first', PRESS], ['setup.html?wrong', PRESS], ['setup.html?stay', PRESS], ['setup.html?leaving', ''], ['small.html', ''], ['small.html?out', ''], ['small.html?vpn=on', ''], ['small.html?drives', ''], ['small.html?drives&vpn=wrong', `document.querySelector('.s-drive')?.click()`], ['small.html?vpn=wait', ''], ['small.html?vpn=wrong', '']];
const jobs = []; for (const [page, act, more] of PAGES) for (const language of ['en', 'yue', 'both']) for (const look of ['modern', 'plain']) for (const [w, h] of page.startsWith('small') ? [[404, 600]] : [[1040, 740], [700, 620], [440, 520]]) for (const fontScale of [1, 1.6]) jobs.push({ page, act, more, language, look, w, h, fontScale });
const LOOK = `(() => { const out = [], W = innerWidth, H = innerHeight, name = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : '') + ' "' + (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40) + '"';
  const shown = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length && !e.closest('.sr-only');
  if (!document.querySelector('.setup main > *, .small > *')) out.push('the page is empty');
  for (const e of document.querySelectorAll('#app *')) { if (!shown(e)) continue; const r = e.getBoundingClientRect(), s = getComputedStyle(e), words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (r.width < 2) continue;
    if ((words || e.matches('button, a, md-icon-button, md-switch, md-filled-button, mr-select')) && (r.right > W + 1 || r.left < -1)) out.push('off the side: ' + name(e));
    if (words && e.scrollWidth > e.clientWidth + 2 && s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && e.tagName !== 'MD-ICON') out.push('cut: ' + name(e)); }
  const foot = document.querySelector('footer')?.getBoundingClientRect(), head = document.querySelector('header')?.getBoundingClientRect(), main = document.querySelector('.setup main, .small section')?.getBoundingClientRect();
  const all = document.querySelector('main.small'), slides = all && all.scrollHeight > all.clientHeight + 1;
  if (foot && foot.bottom > H + 1 && !slides) out.push('the foot is below the window by ' + Math.round(foot.bottom - H)); if (main && foot && main.bottom > foot.top + 1) out.push('the middle lies over the foot'); if (main && head && main.top < head.bottom - 1) out.push('the middle lies over the top'); if (main && main.height < 60) out.push('no room for the middle: ' + Math.round(main.height));
  const press = [...document.querySelectorAll('#app :is(button, a, md-icon-button, md-switch, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, mr-select)')].filter(shown).map((e) => [e, e.getBoundingClientRect()]);
  for (let i = 0; i < press.length; i++) for (let j = i + 1; j < press.length; j++) { const [a, p] = press[i], [b, q] = press[j]; if (a.contains(b) || b.contains(a) || !!a.closest('footer, header') !== !!b.closest('footer, header')) continue; const x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (x > 3 && y > 3) out.push('one over the other: ' + name(a) + ' and ' + name(b)); }
  return [...new Set(out)].slice(0, 5); })()`;
const bad = [];
await each(jobs, async (j, t) => {
  await t.open(j.page, { w: j.w, h: j.h, language: j.language, look: j.look, fontScale: j.fontScale, funnyEn: 5, funnyYue: 5, drawn: `document.querySelector('.setup main > *, .small > *')` });
  if (j.act) { await t.run(`(${j.act}, null)`); await wait(j.page.includes('stay') ? 420 : 750); if (j.more) { await t.run(`([...document.querySelectorAll('.s-left md-filled-button, .s-left .plain-btn.primary')][0]?.click(), null)`); await wait(450); } }
  const out = await t.run(LOOK); if (out.length) bad.push(`${j.page} ${j.language} ${j.look} ${j.w}x${j.h} text ${j.fontScale}: ${out.join('; ')}`);
});
for (const b of bad) console.log(b); console.log(bad.length ? `FAILED ${bad.length} of ${jobs.length}` : `fits: good, ${jobs.length} looks`); process.exit(bad.length ? 1 : 0);
