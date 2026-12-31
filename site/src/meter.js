// Shapes, rings and waves of the Codex reset meter, and its small card. The start page, the workshop and the design boards all draw with these.
import { esc, icon, shape, badge } from './ui.js';
import { span as time } from './reset.js';
import { join, say } from './both.js';
export const span = (ms, lang) => (lang === 'both' ? join(time(ms, 'en'), time(ms, 'yue')) : time(ms, lang));
export const SOURCE = 'https://codex-reset.com/';
// Every kind of update has a colour, a shape, two pictures (one for each set of signs) and a name, so colour is never the only sign.
export const KINDS = {
  reset: { en: 'Reset for everyone', yue: '全部人重置', c: 'sun', s: 'cookie', i: 'retry', m: 'restart_alt' },
  banked: { en: 'Saved reset', yue: '儲起嘅重置', c: 'gr', s: 'gem', i: 'box', m: 'inventory_2' },
  boost: { en: 'More for a while', yue: '暫時加量', c: 'pk', s: 'burst', i: 'rocket', m: 'rocket_launch' },
  unlock: { en: 'Limit lifted', yue: '解除限制', c: 'sc', s: 'flower', i: 'key', m: 'lock_open' },
  credits: { en: 'Credits', yue: '點數', c: 'pc', s: 'clover', i: 'spark', m: 'toll' },
  note: { en: 'Note', yue: '備註', c: 'c3', s: 'circle', i: 'info', m: 'info' },
};
const ring = (() => { const n = 14, p = []; for (let i = 0; i <= 420; i++) { const a = (i / 420) * 2 * Math.PI, r = 84 + 4.2 * Math.sin(a * n); p.push(`${(100 + r * Math.sin(a)).toFixed(1)} ${(100 - r * Math.cos(a)).toFixed(1)}`); } return 'M' + p.join('L') + 'Z'; })();
/** A ring that is wavy where time has passed and smooth where it has not. part is 0 to 1, or nothing when no time is known. */
export const ringOf = (part) => { const v = part == null ? 0 : Math.min(1, Math.max(0, part)) * 100, gap = v > 0 && v < 97 ? 3.4 : 0; return `<svg class="cm-ring" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="84" pathLength="100" transform="rotate(-90 100 100)" stroke-dasharray="${Math.max(0, 100 - v - gap * 2).toFixed(2)} 200" stroke-dashoffset="${(-(v + gap)).toFixed(2)}"></circle>${v ? `<path d="${ring}" pathLength="100" stroke-dasharray="${v.toFixed(2)} 200"></path>` : ''}</svg>`; };
const wave = (() => { let d = 'M0 8'; for (let x = 0; x < 1600; x += 20) d += `q5 -9 10 0t10 0`; return d; })();
export const waveOf = (n) => `<span class="cm-bar" aria-hidden="true"><i style="width:${n}%"><svg width="1600" height="16" viewBox="0 0 1600 16"><path d="${wave}"></path></svg></i><b></b></span>`;
export const turn = (cls = '') => shape('sunny', '', 'cm-turn ' + cls);
export const shapeOf = (n) => shape(n, 'currentColor');
export const kindBadge = (k) => { const x = KINDS[k]; return badge(x.s, `var(--cm-${x.c})`, `var(--cm-on${x.c})`, x.i).replace('h-shape', 'cm-shape'); };
export const credit = (lang) => `<span class="cm-credit">${lang === 'yue' ? '資料：' : 'Data: '}<a href="${SOURCE}" target="_blank" rel="noopener noreferrer">codex-reset.com</a></span>`;
/** The small meter. now, last and the two chances come from the reader; a missing one says so and never shows as 0. */
export function small(o) {
  const w = (a, b) => esc(say(o.lang)(a, b)), chance = (n, a, b) => `<div class="cm-ch"><span>${w(a, b)}</span>${n == null ? `<em>${w('not known', '未知')}</em>` : `<strong>${n}%</strong>${o.plain ? ` <progress value="${n}" max="100"></progress>` : waveOf(n)}`}</div>`;
  return `<div class="cm cm-small${o.away ? ' is-away' : ''}"><div class="cm-s1">${o.plain ? '' : `<span class="cm-face">${turn()}${icon('retry')}</span>`}<div><h2 class="cm-h">${w('Codex reset meter', 'Codex 重置計')}</h2><p class="cm-last">${o.last ? `${o.lang === 'yue' ? '上次全部人重置' : 'Everyone’s limit was last reset'} <strong data-cm="ago">${esc(time(o.now - o.last, o.lang))}</strong>${o.lang === 'yue' ? '前' : ' ago'}${o.lang === 'both' ? w('', `上次全部人重置：${time(o.now - o.last, 'yue')}前`) : ''}` : o.off ? w('Reading is switched off.', '已經熄咗讀取。') : o.away ? w('codex-reset.com cannot be reached right now.', '而家連唔到 codex-reset.com。') : w('Shown when codex-reset.com answers.', 'codex-reset.com 答咗就會顯示。')}</p></div></div>
<div class="cm-s2">${chance(o.p24, 'Another within 24 hours', '24 小時內再有')}${chance(o.p48, 'Within 48 hours', '48 小時內')}</div>
<p class="cm-foot">${w('An estimate by a community site, not OpenAI’s word.', '社群網站嘅估計，唔係 OpenAI 講嘅。')} ${o.read ? `<span data-cm="read">${esc(o.read)}</span> ` : ''}${credit(o.lang)}</p>
<a class="cm-go" href="${o.href}">${o.plain ? '' : icon('clock')}<span>${w('Open the meter', '打開重置計')}</span></a></div>`;
}
