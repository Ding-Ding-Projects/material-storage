// The page itself. The build makes the site from it, and site/boards.mjs makes the design boards from it.
import { esc, icon, shape, badge, listbox, findbox, mb, navLinks } from './ui.js';
import { areas, chip, logo, mark, seam } from './live.js';
import { small } from './meter.js';
import { fill, ROAD_YUE } from './strings.mjs';
import { newest } from './releases.js';
import { first, join } from './both.js';
export const REPO = 'https://github.com/Ding-Ding-Projects/material-storage';
export const FILES = [['setup', 'win', 'cookie', 'pc'], ['online', 'win', 'burst', 'pc'], ['portable', 'win', 'flower', 'pc'], ['deb', 'linux', 'clover', 'gr'], ['appimage', 'linux', 'sunny', 'gr'], ['tar', 'linux', 'puffy', 'gr'], ['apk', 'phone', 'gem', 'pk'], ['ios', 'phone', 'circle', 'pk'], ['web', 'web', 'cookie', 'sun']];
export const day = (iso, tag) => new Intl.DateTimeFormat(tag === 'yue-Hant-HK' ? 'zh-Hant-HK' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

export function bar(t, o) {
  return `<header class="h-bar"><div class="h-wrap h-bar-in"><a class="h-brand" href="${o.home || ''}#top">${logo()}<span>${esc(t.name)}</span></a><nav class="h-nav" aria-label="${esc(t.menu)}">${navLinks(t).filter(([h]) => !['#get', '#what'].includes(h)).map(([h, n]) => `<a href="${o.home || ''}${h}">${esc(n)}</a>`).join('')}</nav><button type="button" class="h-ib" id="palette" aria-haspopup="dialog" aria-label="${esc(t.palette)}" title="${esc(t.paletteD)}">${icon('search')}</button><button type="button" class="h-ib m-duck" id="now" aria-haspopup="dialog" aria-label="🐤" title="${esc(t.now)}"><span aria-hidden="true">🐤</span><em id="now-n"></em></button><button type="button" class="h-ib" id="options" aria-haspopup="dialog" aria-expanded="${!!o.sheet}" aria-label="${esc(t.options)}">${icon('tune')}</button><a class="h-btn h-pri" href="${o.home || ''}#get">${esc(t.navGet)}</a></div>${o.sheet || ''}</header>`;
}
export function hero(t, o) {
  const v = o.releases.length > 0, s = v && (newest(o.releases).files.setup || Object.values(newest(o.releases).files)[0]);
  return `<section class="m-hero" id="top"><div class="h-wrap"><h1 class="h-h1">${[first(t.h1), t.h1.slice(first(t.h1).length)].filter(Boolean).map((l) => l[0] === '\uE000' ? esc(l) : l.split(/(?<=[.，]) ?/).map((x) => `<span>${esc(x)}</span>`).join(l.includes('，') ? '' : ' ')).join('')}</h1><p class="h-lead">${esc(t.lead)}</p>
<div class="h-acts"><a class="h-btn h-pri h-big" id="primary" href="${esc(v ? s.url : '#get')}"${v ? ' data-file="setup"' : ''}>${icon('down')}<span>${esc(v ? t.dlWin : t.dlSoon)}</span></a><a class="h-btn h-ton h-big" href="#try">${esc(t.tryIt)}</a></div>
<p class="h-meta" id="meta">${v ? esc(fill(t.meta, { v: s.v, size: mb(s.size), date: o.lang === 'both' ? join(day(s.date, o.tag), day(s.date, 'yue-Hant-HK')) : day(s.date, o.tag) })) : `${esc(t.soon)} <a class="h-link" href="${REPO}">${esc(t.soonLink)}</a>`}</p>
${seam(t, o.x)}</div></section>`;
}
export function free(t, o) {
  return `<section class="m-free" id="free"><div class="h-wrap"><h2 class="h-h2">${esc(t.freeH)}</h2><p class="h-sub">${esc(t.freeP)}</p><ul class="m-places">${t.places.map((p) => `<li><div class="m-pl-h">${mark(p.id)}<h3 class="h-h3">${esc(p.n)}</h3></div>${chip(t, o.state[{ gh: 'size', dh: 'docker', ra: 'radicle', own: 'own' }[p.id]], p.id === 'ra' && t.untried)}<dl><div><dt>${esc(t.goodFor)}</dt><dd>${esc(p.g)}</dd></div><div><dt>${esc(t.limits)}</dt><dd>${esc(p.l)}</dd></div><div class="${p.id === 'ra' ? 'stop' : ''}"><dt>${esc(t.deleting)}</dt><dd>${esc(p.d)}</dd></div></dl>${p.u ? `<a class="h-link" href="${esc(p.u)}" rel="noopener">${esc(t.source)}<span class="h-sr"> ${esc(p.n)}</span></a>` : ''}</li>`).join('')}</ul>
<div class="m-truth"><h3 class="h-h3">${esc(t.truthH)}</h3><ul>${t.truths.map(([a, b], i) => `<li>${icon(['globe', 'keyoff', 'eye'][i])}<div><b>${esc(a)}</b><p>${esc(b)}</p></div></li>`).join('')}</ul></div></div></section>`;
}
export function what(t, o) {
  const at = o.at || 0, f = t.features[at];
  return `<section class="h-what" id="what"><div class="h-wrap"><h2 class="h-h2">${esc(t.tourH)}</h2><p class="h-sub">${esc(t.whatP)}</p>
<div class="h-explore"><div class="h-tabs" role="tablist" aria-label="${esc(t.tourH)}" aria-orientation="vertical">${t.features.map((x, i) => `<a class="h-tab" role="tab" id="tab-${x.id}" href="${o.designs}app/${x.id}.html" aria-selected="${i === at}" aria-controls="panel"${i === at ? '' : ' tabindex="-1"'} data-i="${i}">${icon(x.icon)}<span>${esc(x.t)}</span></a>`).join('')}</div>
<div class="h-panel" id="panel" role="tabpanel" aria-labelledby="tab-${f.id}"><div class="h-panel-top"><div><h3 class="h-h3" id="feat-t">${esc(f.t)}</h3><p id="feat-d">${esc(f.d)}</p></div><a class="h-btn h-ton" id="feat-open" href="${o.designs}app/${f.id}.html" data-open="app/${f.id}">${esc(t.openDesign)}</a></div><div class="h-frame" id="stage"><span class="h-ph">${shape('cookie')}${icon('folder')}</span>${o.inside ? o.inside(f.id) : ''}</div></div></div></div></section>`;
}
/** The pictures of the running app come from docs/pictures. One that is not there is left out. */
export const LIVE = ['files', 'home', 'places', 'drives', 'photos', 'files-dark', 'files-cantonese', 'files-plain'], PHONE = 'phone-files';
export function running(t, o) {
  const l = LIVE.map((f, i) => [f, t.live[i]]).filter(([f]) => o.pictures?.includes(f)); if (!l.length) return '';
  return `<section class="m-live" id="running"><div class="h-wrap"><h2 class="h-h2">${esc(t.liveH)}</h2><p class="h-sub">${esc(t.liveP)}</p><div class="m-live-t" role="group" aria-label="${esc(t.liveH)}">${l.map(([f, n], i) => `<button type="button" class="h-chip" data-live="${f}" aria-pressed="${!i}">${esc(n)}</button>`).join('')}</div><div class="m-live-b"><img id="live" src="${o.base || ''}pictures/${l[0][0]}.webp" width="1360" height="850" loading="lazy" decoding="async" alt="${esc(fill(t.liveAlt, { n: l[0][1] }))}">${o.pictures.includes(PHONE) ? `<img class="m-live-p" src="${o.base || ''}pictures/${PHONE}.webp" width="390" height="800" loading="lazy" decoding="async" alt="${esc(t.livePhone)}">` : ''}</div></div></section>`;
}
export function get(t, o) {
  const v = o.releases.length ? newest(o.releases) : null, web = o.state.web !== 'planned';
  const row = ([id, os, sh, c]) => { const x = v?.files[id]; if (id === 'web' && web) return `<li class="h-file" data-os="${os}">${badge(sh, `var(--${c})`, `var(--on${c})`, t.files[id].icon)}<div><b>${esc(t.files[id].t)}</b><span class="d">${esc(t.files[id].d)}</span></div><span class="h-size"></span><a class="h-btn h-ink" href="guides/host.html">${esc(t.how)}</a></li>`; return `<li class="h-file" data-row="${id}" data-os="${os}">${badge(sh, `var(--${c})`, `var(--on${c})`, t.files[id].icon)}<div><b>${esc(t.files[id].t)}</b><span class="d">${esc(t.files[id].d)}</span></div><span class="h-size" data-size>${x ? `${x.v}, ${mb(x.size)}` : esc(t.coming)}</span><a class="h-btn h-ink" data-file="${id}" href="${esc(x ? x.url : REPO + '/releases')}"${x ? '' : ' hidden'} aria-label="${esc(t.download + ': ' + t.files[id].t)}">${icon('down')}${esc(t.download)}</a></li>`; };
  const all = o.road.flatMap((g) => g.items), done = all.filter((x) => x.done).length, w = (s) => (o.lang === 'both' ? join(s, ROAD_YUE[s]) : o.tag === 'en' ? s : ROAD_YUE[s] || s);
  return `<section class="h-get" id="get"><div class="h-wrap"><div class="h-get-in"><div class="h-get-side"><div><h2 class="h-h2">${esc(t.getH)}</h2><p class="h-sub" id="get-p">${esc(v ? t.getPnow : t.getP)}</p></div><div id="version-box"${v ? '' : ' hidden'}>${o.versionBox}</div><p class="h-small" id="offline" hidden>${esc(t.offline)}</p><p class="h-links h-small">${['sumsWin', 'sumsLinux', 'sumsPhone'].map((k) => `<a class="h-link" data-sums="${k}" href="${esc(v?.files[k]?.url || REPO + '/releases')}"${v?.files[k] ? '' : ' hidden'}>${esc(t[k])}</a>`).join('')}<a class="h-link" href="${REPO}/releases">${esc(t.releases)}</a></p><div class="h-phone" id="phone"${o.phone ? '' : ' hidden'}><span>${esc(t.phone)}</span><button type="button" class="h-btn h-gho" data-act="share">${icon('link')}${esc(t.share)}</button></div><div class="m-tell">${icon('bell')}<div><b>${esc(t.tellH)}</b><p>${esc(t.tellP)}</p><a class="h-btn h-ink" href="${REPO}">${esc(t.tellGo)}</a></div></div></div><ul class="h-files" id="files">${FILES.map(row).join('')}</ul></div>
<div class="m-stand" id="stand"><div class="m-stand-h"><div><h3 class="h-h3">${esc(t.standH)}</h3><p>${esc(t.standP)}</p></div><div class="m-meter"><b>${esc(fill(t.standN, { a: done, b: all.length }))}</b><div class="m-bar" role="progressbar" aria-label="${esc(t.standH)}" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${done}"><i style="width:${(done / all.length) * 100}%"></i></div></div></div><div class="m-road" style="--n:${o.road.filter((g) => g.items.length < 8).length || 1}">${[...o.road].sort((a, b) => (a.items.length > 7) - (b.items.length > 7)).map((g) => `<div${g.items.length > 7 ? ' class="long"' : ''}><h4>${esc(w(g.name))}</h4><ul>${g.items.map((x) => `<li class="${x.done ? 'ok' : ''}">${icon(x.done ? 'check' : 'clock')}<span${o.tag !== 'en' && !ROAD_YUE[x.t] ? ' lang="en"' : ''}>${esc(w(x.t))}</span><span class="h-sr">${esc(x.done ? t.works : t.planned)}</span></li>`).join('')}</ul></div>`).join('')}</div></div></div></section>`;
}
const PH = { app: 'cookie', phone: 'gem', page: 'sunny' }, TINT = { app: 0, phone: 2, page: 1 };
export function designs(t, o) {
  const card = (d, i) => `<li data-id="${esc(d.id)}" data-g="${esc(d.gid)}" data-s="${esc(d.search)}" data-w="${d.w}"${i < (o.show || 9) ? '' : ' data-later'}><div class="h-card"><div class="h-thumb" data-c="${TINT[d.gid]}"><span class="h-ph">${shape(PH[d.gid])}${icon(d.icon)}</span>${o.thumb ? o.thumb(d) : ''}</div><a class="h-cap" href="${o.designs}${esc(d.id)}.html" data-open="${esc(d.id)}"><b>${esc(d.t)}</b><span>${esc(d.g)}</span></a><button type="button" class="h-ib h-take1" data-file2="${esc(d.file2)}" aria-haspopup="menu" aria-label="${esc(fill(t.takeOne, { n: d.t }))}">${icon('down')}</button></div></li>`;
  return `<section class="h-des" id="designs"><div class="h-wrap"><h2 class="h-h2">${esc(t.desH)}</h2><p class="h-sub">${esc(fill(t.desP, { n: o.list.length }))}</p>
<div class="h-takeall"><a class="h-btn h-pri" id="take-all" href="${o.designs}all-designs.zip" download="material-storage-designs.zip">${icon('down')}<span>${esc(fill(t.takeAll, { size: mb(o.zip) }))}</span></a><p>${esc(t.takeP)} <a class="h-link" href="${REPO}/blob/main/LICENSE">${esc(t.takeLic)}</a>.</p></div>
<div class="h-tools">${findbox(t, { id: 'dq', hint: t.desSearch, q: o.q, rx: o.rx })}${o.groupBox}<p class="h-count" id="dcount" role="status">${esc(fill(t.desCount, { n: o.count ?? o.list.length }))}</p></div>
<ul class="h-gal" id="gal">${(o.cards || o.list).map(card).join('')}</ul><p class="h-none" id="dnone" hidden>${esc(t.desNone)}</p><div class="h-more"${o.noMore ? ' hidden' : ''}><button type="button" class="h-btn h-ton h-big" id="more">${esc(t.desMore)}</button></div></div></section>`;
}
export function guides(t, o) {
  return `<section class="m-guides" id="guides"><div class="h-wrap"><h2 class="h-h2">${esc(t.guideH)}</h2><p class="h-sub">${esc(t.guideP)}</p><ul class="m-gl">${o.guides.map((g) => `<li><a href="guides/${g.id}.html">${icon(g.icon)}<span><b>${esc(g.t)}</b><small>${esc(g.d)}</small></span></a></li>`).join('')}</ul></div></section>`;
}
export function questions(t, o) {
  const now = o.releases.length > 0;
  return `<section class="h-ask" id="questions"><div class="h-wrap h-ask-in"><h2 class="h-h2">${esc(t.askH)}</h2><div class="h-qs">${t.asks.map((x, i) => `<details class="h-qd"${o.openQ === i ? ' open' : ''}><summary class="h-q"><span>${esc(x.q)}</span>${icon('chev')}</summary><p${x.now ? ` id="ask-now" data-now="${esc(x.now)}"` : ''}>${esc(now && x.now ? x.now : x.a)}</p></details>`).join('')}</div></div></section>`;
}
/* The Codex reset meter. The browser fills it in; nothing live is ever written into the page. */
export const reset = (t, o) => `<section class="h-reset" id="reset"><div class="h-wrap" id="meter">${small({ lang: o.lang || (o.tag === 'en' ? 'en' : 'yue'), now: 0, href: '#reset-more', ...o.reset })}</div><div class="h-wrap" id="reset-more"${o.more ? '' : ' hidden'}>${o.more || ''}</div></section>`;
export function foot(t) {
  return `<footer class="h-foot"><div class="h-wrap h-foot-in"><div><p>${esc(t.boundary)} ${esc(t.footP)}</p><p>${esc(t.privacy)}</p></div><nav aria-label="GitHub"><a href="${REPO}">${esc(t.source2)}</a><a href="${REPO}/blob/main/LICENSE">${esc(t.licence)}</a><a href="${REPO}/issues">${esc(t.report)}</a></nav></div></footer>`;
}
export const versions = (t, o) => [{ v: '', t: t.eachNew, s: t.eachNewD }, ...o.releases.map((r) => ({ v: r.v, t: r.v, s: day(r.date, o.tag) }))];
export function versionBox(t, o, x = {}) { const all = o.releases.length ? versions(t, o) : [{ v: '', t: t.noVersion, s: '' }]; return listbox(t, { id: 'version', label: t.version, find: t.findVersion, value: all[0].v, all, options: all, ...x }); }
export const groups = (t, o) => [{ v: '', t: t.allGroups, s: '' }, ...o.groups.map((g) => ({ v: g.id, t: g.t, s: g.n === 1 ? t.desCount1 : fill(t.desCount, { n: g.n }) }))];
export const groupBox = (t, o, x = {}) => listbox(t, { id: 'group', label: t.desGroup, find: t.findGroup, value: '', all: groups(t, o), options: groups(t, o), ...x });
export function body(t, o) {
  return `<a class="h-skip" href="#try">${esc(t.skip)}</a>${bar(t, o)}<main>${hero(t, o)}${areas(t, o)}${free(t, o)}${what(t, o)}${running(t, o)}${get(t, o)}${designs(t, o)}${guides(t, o)}${reset(t, o)}${questions(t, o)}</main>${foot(t)}`;
}
