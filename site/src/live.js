// The drive at the top and the parts you can try. The build draws them, and try.js brings them to life.
import { esc, icon, listbox } from './ui.js';
import { FILES, SIZES, blockName, drawn, noise } from './art.js';
export const F = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
export const logo = () => `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="8" width="42" height="34" rx="11" fill="var(--p)"></rect><path d="M3 21h42" stroke="var(--onp)" stroke-width="3" opacity=".35"></path><circle cx="24" cy="26" r="5.5" fill="var(--onp)"></circle><path d="M21.5 29h5l1.5 8h-8z" fill="var(--onp)"></path></svg>`;

/* One window, seen by two: left of the line by its owner, right of it by everyone else. */
export function seam(t, x = 54) {
  const s = t.seam, nav = ['folder', 'send', 'clock', 'star', 'trash'];
  const mine = `<div class="s-lay s-mine"><div class="s-top"><span class="s-brand">${logo()}${esc(t.name)}</span><span class="s-find">${icon('search')}${esc(s.find)}</span></div><div class="s-body"><div class="s-side"><span class="s-new">${icon('plus')}${esc(s.add)}</span>${s.nav.map((n, i) => `<span${i ? '' : ' class="on"'}>${icon(nav[i])}${esc(n)}</span>`).join('')}</div><div class="s-sheet"><p class="s-path"><span>${esc(s.at[0])}</span>${icon('chev')}<b>${esc(s.at[1])}</b></p><div class="s-folds">${s.folders.map((n, i) => `<span style="--k:var(--${['f1', 'f4', 'f3'][i]})">${icon('folder')}${esc(n)}</span>`).join('')}</div><div class="s-grid">${s.files.map((n, i) => `<div class="s-tile"><p>${icon(FILES[i][1]).replace('class="h-ic"', `class="h-ic" style="color:var(${FILES[i][2]})"`)}<span>${esc(n)}</span></p>${drawn(FILES[i][0])}</div>`).join('')}</div></div></div></div>`;
  const theirs = `<div class="s-lay s-them" aria-hidden="true"><div class="s-top"><span class="s-brand">${icon('globe')}${esc(s.place)}</span></div><div class="s-body"><div class="s-side"><dl>${s.facts.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></div><div class="s-sheet"><p class="s-path"><b>${esc(blockName(40).slice(0, 14))}</b></p><div class="s-folds">${[0, 1, 2].map((i) => `<span>${esc(blockName(50 + i).slice(0, 12))}</span>`).join('')}</div><div class="s-grid">${s.files.map((n, i) => `<div class="s-tile"><p><span>${blockName(i).slice(0, 13)}</span><small>${SIZES[i]}</small></p>${noise(i)}</div>`).join('')}</div></div></div></div>`;
  return `<div class="s-seam" id="seam" style="--x:${x}"><div class="s-win">${mine}${theirs}<span class="s-who a">${icon('eye')}${esc(s.you)}</span><span class="s-who b">${icon('globe')}${esc(s.them)}</span><span class="s-line" aria-hidden="true"><i>${icon('lock')}</i></span><input type="range" id="seam-x" min="0" max="100" value="${x}" aria-label="${esc(s.label)}"></div><p class="s-note"><b>${esc(s.drag)}</b> ${esc(s.note)}</p></div>`;
}

const seg = (name, label, list, at) => `<div class="h-ctl"><span class="h-ctl-l" id="l-${name}">${esc(label)}</span><div class="h-seg" role="group" aria-labelledby="l-${name}">${list.map(([v, n]) => `<button type="button" data-${name}="${v}" aria-pressed="${String(v) === String(at)}">${esc(n)}</button>`).join('')}</div></div>`;
const range = (id, label, min, max, v, out) => `<div class="h-ctl"><label class="h-ctl-l" for="${id}">${esc(label)}<output id="${id}-o" for="${id}">${esc(out)}</output></label><input class="h-range" type="range" id="${id}" min="${min}" max="${max}" value="${v}" style="--at:${((v - min) / (max - min)) * 100}%"></div>`;

/* Two copies */
export const SPOTS = ['gh', 'dh', 'own'];
export const mark = (k) => (k === 'own' ? `<span class="m-mk own">${icon('home')}</span>` : `<span class="m-mk ${k}" aria-hidden="true">${{ gh: 'G', dh: 'D', ra: 'R' }[k]}</span>`);
export const spotName = (t, k) => (k === 'own' ? t.copyOwn : t.places.find((p) => p.id === k).n);

/* How long the first copy takes: the slower of the line and GitHub's hourly limit on new items */
export const GB = [1, 5, 15, 50, 100, 250, 500, 1000, 2000];
export function pace(t, gb, mbit) {
  const parts = Math.max(1, Math.ceil((gb * 1e9) / 67108864)), net = (gb * 8e3) / mbit / 3600, hub = parts > 500 ? parts / 500 : 0, h = Math.max(net, hub), hubSlower = hub > net;
  const time = h < .95 ? F(t.min, { n: Math.max(1, Math.round(h * 60)) }) : h < 1.5 ? t.hour1 : h < 48 ? F(t.hour, { n: Math.round(h) }) : F(t.day, { n: Math.round(h / 24) });
  return { parts, h, hubSlower, text: F(t.sizeSay, { t: time.trim(), why: hubSlower ? t.sizeWhyHub : t.sizeWhyNet }), part: Math.min(100, 8 + (Math.log(h * 60 + 1) / Math.log(60 * 24 * 9)) * 92) };
}
export const gbText = (gb) => (gb >= 1000 ? `${gb / 1000} TB` : `${gb} GB`);
export const DRIVE = [30, 2000, 6000];
export const drive = (t, os, mb) => (os === 'linux' ? ['ok', t.drvLinux] : mb <= 50 ? ['ok', t.drvWinOk] : mb <= 4000 ? ['set', t.drvWinSet] : ['no', t.drvWinNo]);
const EXT = ['.zip', '.zip', '.7z', '.7z', '.tar.gz', '.tar.xz', '.tar.bz2', '.tar.zst', '.tar.br', '.tar.lz4', '.tar', '.gz', ''];
export const exported = (t, i) => ({ file: t.seam.at[1] + EXT[i], text: `${F(t.expSay, { n: t.seam.at[1] + EXT[i] })} ${i === 1 || i === 3 ? t.expLock : t.expOpen}` });
export const formats = (t) => t.formats.map(([a, b], i) => ({ v: String(i), t: a, s: b }));
export const formatBox = (t, x = {}) => listbox(t, { id: 'fmt', label: t.expFmt, find: t.expFind, value: '0', all: formats(t), options: formats(t), ...x });
export const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const sheetKey = (byte) => Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => LETTERS[byte() & 31]).join(''));
export const keyRows = (k) => k.map((w) => `<span>${w}</span>`).join('');
const EXAMPLE = ['K7QM', '2XPA', 'R9TD', 'HW4E', 'N3VB', '8SJC', 'Y6FG', 'M5ZK'];

export const chip = (t, s, word) => `<span class="m-chip ${s}">${icon(s === 'planned' ? 'clock' : 'check')}${esc((s === 'planned' && word) || t[s])}</span>`;
export function areas(t, o) {
  const open = (id, n) => `<a class="h-ib h-see" href="${o.designs}app/${id}.html" data-open="app/${id}" aria-label="${esc(F(t.seeDesign, { n }))}">${icon('arrow_ne')}</a>`;
  const tile = (id, cls, h, p, inner, d) => `<section class="h-tile ${cls}" id="try-${id}">${`<div class="h-tile-h"><div>${chip(t, o.state[id] || 'planned')}<h3 class="h-h3">${esc(h)}</h3></div>${d ? open(d, h) : ''}</div>`}<p class="h-tile-p">${esc(p)}</p>${inner}</section>`;
  const s = pace(t, 100, 50), d = drive(t, 'win', 30);
  return `<section class="h-areas" id="try"><div class="h-wrap"><h2 class="h-h2">${esc(t.areaH)}</h2><p class="h-sub">${esc(t.areaP)}</p><div class="h-bento">
${tile('lock', 'w7 t-ink', t.lockH, t.lockP, `<label class="h-ctl-l" for="lock-in">${esc(t.lockIn)}</label><textarea class="m-area" id="lock-in" rows="2" maxlength="600" spellcheck="false">${esc(t.lockEx)}</textarea><div class="h-row"><button type="button" class="h-btn h-pri" id="lock-go">${icon('lock')}<span>${esc(t.lockGo)}</span></button><button type="button" class="h-btn h-gho" id="lock-open" hidden>${icon('key')}<span>${esc(t.lockOpen)}</span></button><button type="button" class="h-btn h-gho" id="lock-bad" hidden>${icon('keyoff')}<span>${esc(t.lockBad)}</span></button></div><div class="m-block" id="lock-out"><div class="m-noise" aria-hidden="true">${noise(9, 44, 10)}</div><dl><div><dt>${esc(t.lockName)}</dt><dd id="lock-name">p…</dd></div><div><dt>${esc(t.lockSize)}</dt><dd id="lock-size">…</dd></div><div><dt>${esc(t.lockHead)}</dt><dd id="lock-head">…</dd></div></dl></div><p class="h-say" id="lock-say" role="status">${esc(t.lockIdle)}</p>`)}
${tile('copies', 'w5 t-low', t.copyH, t.copyP, `<ul class="m-spots" id="spots">${SPOTS.map((k, i) => `<li data-spot="${k}" class="${i < 2 ? 'has' : ''}"><button type="button" class="h-switch" role="switch" aria-checked="true" data-flip="${k}"><span>${mark(k)}<b>${esc(spotName(t, k))}</b></span><i class="h-sw"></i></button><div class="m-files" aria-hidden="true">${'<i></i>'.repeat(6)}</div></li>`).join('')}</ul><p class="h-say" id="copy-say" role="status">${esc(F(t.copy2, { n: 2 }))}</p>`, 'Places')}
${tile('size', 'w7 t-blue', t.sizeH, t.sizeP, `<div class="m-pace" id="pace" style="--v:${s.part}%" data-hub="${s.hubSlower}"><i></i><b>${esc(F(t.sizeParts, { n: s.parts.toLocaleString('en') }))}</b></div><p class="h-say" id="size-say" role="status">${esc(s.text)}</p>${range('size', t.sizeAll, 0, GB.length - 1, 4, '100 GB')}${seg('net', t.sizeNet, [10, 50, 200, 1000].map((n) => [n, String(n)]), 50)}<small>${esc(t.sizeNote)}</small>`, 'Connect')}
${tile('drive', 'w5 t-sun', t.drvH, t.drvP, `<div class="m-drv" id="drv" data-is="${d[0]}"><span class="m-letter" id="drv-at">S:</span><div><b>${esc(t.drvName)}</b><small id="drv-mb">30 MB</small></div>${icon('check')}</div><p class="h-say" id="drv-say" role="status">${esc(d[1])}</p>${seg('os', t.drvOs, [['win', 'Windows'], ['linux', 'Linux']], 'win')}${seg('mb', t.drvFile, [[30, '30 MB'], [2000, '2 GB'], [6000, '6 GB']], 30)}`, 'Drive')}
${tile('export', 'w4 t-green', t.expH, t.expP, `<div class="m-out" id="exp-out">${icon('box')}<b>${esc(exported(t, 0).file)}</b></div>${o.formatBox || formatBox(t)}<p class="h-say" id="exp-say" role="status">${esc(exported(t, 0).text)}</p>`, 'Export')}
${tile('recovery', 'w4 t-pink', t.recH, t.recP, `<div class="m-key" id="rec">${keyRows(EXAMPLE)}</div><div class="h-row"><button type="button" class="h-btn h-pri" id="rec-go">${icon('retry')}<span>${esc(t.recGo)}</span></button><small>${esc(t.recSay)}</small></div>`, 'Sheet')}
${tile('share', 'w4 t-sky', t.shrH, t.shrP, `<div class="m-link" id="shr" data-as="0"><span>…/s4kq2v7m</span><b>#Vf9x-Lr2TqN8</b></div>${seg('as', t.shrAs, t.shrWho.map((n, i) => [i, n]), 0)}<p class="h-say" id="shr-say" role="status">${esc(t.shrSay[0])}</p>`, 'Share')}
${tile('account', 'w12 t-c2', t.accH, t.accP, `<ul class="m-acc">${t.acc.map((a, i) => `<li><span class="m-ac-i">${icon(a.i)}</span><b>${esc(a.t)}</b><small>${esc(!i && o.state.fire === 'planned' ? t.accNot : a.s)}</small><p>${icon('info')}<span>${esc(a.a)}</span></p><p>${icon(i ? 'warn' : 'shield')}<span>${esc(a.b)}</span></p></li>`).join('')}</ul>`, 'SignIn')}
</div></div></section>`;
}
