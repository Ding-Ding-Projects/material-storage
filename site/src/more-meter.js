// The larger part of the Codex reset meter: a person's own two times, the updates in colour, and the switch for reading. Markup only.
import { esc, icon, findbox, match } from './ui.js';
import { KINDS, credit, kindBadge, ringOf, span } from './meter.js';
import { fill as F, say as inLang } from './both.js';
import { span as time } from './reset.js';
export function own(t, which, w, lang) {
  const say = w.empty ? t.mNone : w.over ? t.mOver : F(t.mLeft, { t: lang === 'both' ? time(w.left) : span(w.left, lang) });
  return `<section class="${which}"><div class="x-own">${ringOf(w.empty ? null : w.part)}<div><h3>${esc(which === 'five' ? t.mFive : t.mWeek)}</h3><p role="status" data-own="${which}">${esc(say)}</p><form class="x-in" data-form="${which}"><label for="x-${which}">${esc(t.mType)}</label><input id="x-${which}" autocomplete="off" placeholder="${esc(t.mHint)}"><button class="h-btn">${esc(t.mKeep)}</button>${w.empty ? '' : `<button type="button" class="h-btn" data-clear="${which}">${esc(t.mClear)}</button>`}${which === 'five' ? `<button type="button" class="h-btn" data-start>${esc(t.mStart)}</button>` : ''}</form></div></div></section>`;
}
export function news(t, list, lang, o = {}) {
  const m = match(o.q, o.rx), name = (k) => inLang(lang)(KINDS[k].en, KINDS[k].yue), hit = list.filter((e) => (!o.kind || e.kind === o.kind) && m.ok(`${name(e.kind)} ${e.text}`));
  return m.bad ? `<li><span></span><div>${esc(t.badRegex)}</div></li>` : hit.map((e) => `<li>${kindBadge(e.kind)}<div><b>${esc(name(e.kind))}</b> ${esc(e.text)}<small>${esc(o.when(e.at))}</small></div>${e.url ? `<a class="h-link" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(t.mSource)}</a>` : ''}</li>`).join('') || `<li><span></span><div>${esc(list.length ? t.noMatch : t.mNewsNone)}</div></li>`;
}
export function more(t, s) {
  const kinds = [...new Set(s.list.map((e) => e.kind))];
  return `<div class="x-more cm">${own(t, 'five', s.five, s.lang)}${own(t, 'week', s.week, s.lang)}<section class="x-news"><h3>${esc(t.mNews)}</h3>${findbox(t, { id: 'x-q', hint: t.mFind, q: s.q, rx: s.rx })}<div class="x-chips" role="group" aria-label="${esc(t.mNews)}"><button type="button" class="h-chip" data-kind="" aria-pressed="${!s.kind}">${esc(t.mAll)}</button>${kinds.map((k) => `<button type="button" class="h-chip" data-kind="${k}" aria-pressed="${s.kind === k}">${esc(inLang(s.lang)(KINDS[k].en, KINDS[k].yue))}</button>`).join('')}</div><ul id="x-list">${news(t, s.list, s.lang, s)}</ul><p style="margin:14px 0 0">${credit(s.lang)}</p></section><section class="x-read"><button type="button" class="h-switch" role="switch" aria-checked="${s.read}" data-read><span><b>${esc(t.mRead)}</b><small>${esc(t.mReadD)}</small></span><i class="h-sw"></i></button></section></div>`;
}
