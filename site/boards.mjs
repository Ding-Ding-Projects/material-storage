// Draws the design boards of this page from the same pieces as the page. Usage: node site/boards.mjs <folder for the canvas files> [labels.json]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { appBoard } from './app-boards.mjs';
import * as P from './src/page.mjs';
import { T, LANGS } from './src/strings.mjs';
import { list, road, states } from './src/data.mjs';
import { LIST, guide } from './guides.mjs';
import { tokenCss, light, dark } from './src/tokens.mjs';
import { formatBox, formats, seam } from './src/live.js';
import { more } from './src/more-meter.js';
import { small } from './src/meter.js';
import { settle } from './src/both.js';
import { dot as tintDot } from './src/tint.js';
import * as K from './src/looks.js';
import * as G from './src/guard.js';
import { plan, strip, views } from './src/tabs.js';
import { coach, dish, now, palette } from './src/panels.js';
import { sheet, listbox, viewer, context, snack, shape, icon, esc, match, say } from './src/ui.js';
const here = new URL('./', import.meta.url), read = (p) => readFileSync(new URL(p, here), 'utf8');
const css = tokenCss + read('src/site.css') + read('src/meter.css') + read('src/page.css'), plain = read('src/plain.css'), appCss = appBoard('Main').css, R = road(), S = states(R);
// A made-up release, to show what the page looks like once there is one.
const soon = (v, date, l) => ({ v, date, files: Object.fromEntries(l.map(([k, name, size]) => [k, { name, size, v, date, url: `${P.REPO}/releases` }])) });
const SOON = [soon('1.0.0', '2027-02-01T12:00:00Z', [['setup', 'Material-Storage-1.0.0-Setup.exe', 175e6], ['online', 'Material-Storage-1.0.0-Online-Installer.exe', 117e3], ['portable', 'Material-Storage-1.0.0-portable.exe', 126e6], ['deb', 'Material-Storage-1.0.0-linux-amd64.deb', 119e6], ['appimage', 'Material-Storage-1.0.0-linux-x86_64.AppImage', 146e6], ['tar', 'Material-Storage-1.0.0-linux-x64-portable.tar.gz', 139e6], ['sumsWin', 'SHA256SUMS.txt', 900], ['sumsLinux', 'SHA256SUMS-linux.txt', 900]]), soon('0.9.0', '2027-01-20T12:00:00Z', [['setup', 'x.exe', 174e6]])];

const live = (id, box, o = {}) => { const d = appBoard(id), w = o.w || d.w, k = box / w; return `<div class="h-live" style="width:${w}px;height:${Math.max(d.h, Math.round(2000 / k))}px;transform:scale(${k.toFixed(4)})">${d.html(o.dark).replace(/class="app /, 'class="still app ')}</div>`; };
function base(lang, x = {}) {
  const t = T[lang], tag = LANGS.find((l) => l.id === lang).tag;
  const o = { tag, releases: SOON, road: R, state: S, guides: LIST, designs: '#', openQ: 1, reset: { now: 187.8e6, last: 1, p24: 26, p48: 44 }, zip: 24e6, ...list(lang, boards.map((b) => ({ id: b.id, name: b.name, w: b.w, h: b.h }))), ...x };
  o.versionBox = P.versionBox(t, o); o.groupBox = P.groupBox(t, o); return [t, o];
}
const wrap = (cls, inner) => `<div class="h ${cls}" style="position:relative;min-height:100%"><div class="h-body">${inner}</div></div>`;
const first = ['app/Main', 'app/Places', 'app/Dark', 'app/Connect', 'app/SignIn', 'app/Drive', 'app/Export', 'app/Host', 'app/Duck'];
function whole(lang, th, phone) {
  const dk = th === 'dark', [t, o] = base(lang, { phone, x: phone ? 50 : 54, inside: (id) => live(id, phone ? 350 : 892, { dark: dk, w: phone ? 440 : 1240 }), thumb: (d) => live(d.id.slice(4), phone ? 176 : 410, { dark: dk, w: phone ? 560 : 1440 }) });
  o.cards = first.slice(0, phone ? 4 : 9).map((id) => o.list.find((d) => d.id === id));
  return { html: settle(wrap(th, P.body(t, o))), css: css + appCss };
}
const panel = (title, inner, w = '') => `<section style="min-width:0;${w}"><h2 class="h-h3" style="margin:0 0 20px;font-size:24px">${esc(title)}</h2>${inner}</section>`;
const boards = [
  { id: 'Page', w: 1440, h: 11920, name: { en: 'The page, light', yue: '成版，淺色' }, draw: () => whole('en', 'light') },
  { id: 'PageDark', w: 1440, h: 11920, name: { en: 'The page, dark', yue: '成版，深色' }, draw: () => whole('en', 'dark') },
  { id: 'Phone', w: 390, h: 19590, name: { en: 'The page on a phone', yue: '手機版' }, draw: () => whole('en', 'light', true) },
  { id: 'Cantonese', w: 1440, h: 11510, name: { en: 'The page in Cantonese', yue: '廣東話版' }, draw: () => whole('yue', 'light') },
  { id: 'Released', w: 1440, h: 1910, name: { en: 'Downloads', yue: '下載' }, draw: () => { const [t, o] = base('en', { releases: SOON }); return { css, html: wrap('light', `<div style="padding:32px 0">${P.get(t, o)}</div>`) }; } },
  { id: 'Seam', w: 1440, h: 750, name: { en: 'The line, almost all the way', yue: '條線差唔多拉到盡' }, draw: () => ({ css, html: wrap('light', `<div class="h-wrap" style="padding-top:20px">${seam(T.en, 16)}</div>`) }) },
  { id: 'Lists', w: 1440, h: 1210, name: { en: 'Lists with search', yue: '有搜尋嘅清單' }, draw: lists },
  { id: 'Menus', w: 1440, h: 1380, name: { en: 'Page options and the right-click menu', yue: '版面選項同右鍵選單' }, draw: menus },
  { id: 'Finder', w: 1440, h: 600, name: { en: 'Find anything', yue: '乜都搵到' }, draw: finder },
  { id: 'Duck', w: 1440, h: 950, name: { en: '🐤', yue: '🐤' }, draw: duck },
  { id: 'Meter', w: 1440, h: 1240, name: { en: 'Codex reset meter', yue: 'Codex 重置計' }, draw: () => ({ css, html: wrap('light', `<div class="h-wrap" style="padding-top:40px;padding-bottom:40px">${meter('en')}</div>`) }) },
  { id: 'Moments', w: 1440, h: 950, name: { en: 'Moments', yue: '動起上嚟嘅一刻' }, draw: moments },
  { id: 'Both', w: 1440, h: 13910, name: { en: 'Both languages at once', yue: '兩種語言一齊睇' }, draw: () => whole('both', 'light') },
  { id: 'Tabs', w: 1440, h: 1310, name: { en: 'The page as tabs', yue: '變做分頁' }, draw: tabbed },
  { id: 'Voice', w: 1440, h: 940, name: { en: 'Read aloud, and the lock for fun', yue: '讀出嚟，同玩嘅鎖' }, draw: spoken },
  { id: 'Guide', w: 1440, h: 1410, name: { en: 'A guide', yue: '一篇教學' }, draw: () => ({ css, html: wrap('light', P.bar(T.en, {}) + guide(LIST.find((g) => g.id === 'places'), T.en)) }) },
  { id: 'Viewer', w: 1440, h: 900, name: { en: 'A design, opened', yue: '打開咗嘅設計圖' }, draw: () => ({ html: `<div class="h light" style="position:relative;height:900px"><div class="h-body" style="height:100%"><div class="h-view on" style="position:absolute">${viewer(T.en, { t: 'My files', g: 'The app', w: 'wide', inside: live('Main', 1408) })}</div></div></div>`, css: css + appCss }) },
  { id: 'Parts', w: 1440, h: 1160, name: { en: 'Colours, type and shapes', yue: '顏色、字體同形狀' }, draw: kit },
  { id: 'Plain', w: 1440, h: 9190, name: { en: 'The plain look', yue: '樸素外觀' }, draw: () => { const [t, o] = base('en', { show: 200, noMore: true }); return { html: wrap('light plain', P.body(t, o)), css: plain }; } },
];
function lists() {
  const [t, o] = base('en', { releases: SOON }), V = P.versions(t, o), G = P.groups(t, o), X = formats(t), of = (all, q, rx) => { const m = match(q, rx); return { all, q, rx, bad: m.bad, options: all.filter((x) => m.ok(x.t) || m.ok(x.t + ' ' + x.s)) }; };
  const box = (x) => `<div style="height:480px">${listbox(t, { open: true, at: 0, ...x })}</div>`, f = { label: t.expFmt, find: t.expFind, value: '0' };
  return { css, html: wrap('light', `<div class="h-wrap" style="padding-top:56px;padding-bottom:40px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:48px 40px">
${panel('Just opened', box({ id: 'a', ...f, all: X, options: X }))}${panel('Searching for a word', box({ id: 'b', ...f, value: '2', ...of(X, 'password') }))}${panel('Searching with a pattern', box({ id: 'c', ...f, value: '8', ...of(X, 'zst|xz$', true) }))}
${panel('A pattern that is not finished', box({ id: 'd', ...f, at: -1, ...of(X, '(zip', true) }))}${panel('Nothing found', box({ id: 'e', ...f, at: -1, ...of(X, 'zebra') }))}${panel('Other lists', `<div style="display:flex;flex-direction:column;gap:24px;align-items:flex-start">${formatBox(t)}${listbox(t, { id: 'g', label: t.version, value: V[0].v, all: V, options: V })}${listbox(t, { id: 'h', label: t.desGroup, value: '', all: G, options: G })}</div>`)}</div>`) };
}
const lang = (t, x = {}) => { const L = LANGS.map((l) => ({ v: l.id, t: l.name, s: l.also === l.name ? '' : l.also })); return listbox(t, { id: 'lang', label: t.language, find: t.findLang, value: 'en', all: L, options: L, ...x }); };
const dot = (h) => tintDot(h, light);
function menus() {
  const t = T.en, at = (th, inner, w) => `<div class="h ${th}" style="flex:1 1 ${w}px;position:relative;border-radius:40px;background:var(--c1);padding:36px;min-height:760px;box-sizing:border-box"><div class="h-body" style="overflow:visible">${inner}</div></div>`;
  const s = (th) => sheet(t, { theme: th, plain: false, lang: lang(t), more: K.colour(t, th === 'dark' ? 150 : 264, dot) + K.letters(t, '') + K.view(t, '', views(t)) + K.keep(t, { on: th === 'dark', say: th === 'dark' ? 'Kept, about 6 MB. It opens without the internet.' : 'Takes about 6 MB of this browser.' }) }).replace('h-sheet"', 'h-sheet" style="position:relative;inset:auto;width:100%;max-height:none"');
  const c = (dk) => `<div class="h-menu" style="padding:8px;max-width:300px">${context([['dl', 'down', t.dlSoon], ['part', 'link', t.cPart], '-', ['find', 'search', t.palette], ['theme', dk ? 'light' : 'dark', dk ? t.toLight : t.toDark], ['options', 'tune', t.options], '-', ['top', 'up', t.top]])}</div>`;
  const l = `<div class="h-menu" style="padding:8px;max-width:300px;margin-top:20px">${context([['open', 'arrow_ne', t.cOpen], ['link', 'link', t.cCopyLink]])}</div><div class="h-menu" style="padding:8px;max-width:300px;margin-top:20px">${context([['html', 'globe', t.takeHtml], ['svg', 'image', t.takeSvg]])}</div>`;
  return { css, html: wrap('light', `<div style="display:flex;gap:24px;padding:80px 48px;align-items:stretch">${at('light', s('light'), 430)}${at('light', c() + l, 340)}${at('dark', s('dark'), 430)}</div>`) };
}
function tabbed() {
  const [t, o] = base('en'), l = [['top', 'home', t.tabStart], ['try', 'play', t.navTry], ['free', 'money', t.navFree], ['what', 'spark', t.navWhat], ['get', 'down', t.navGet], ['designs', 'palette', t.navDesigns], ['guides', 'book', t.navGuides], ['reset', 'clock', t.mTitle], ['questions', 'info', t.navAsk]].map(([id, ic, n]) => ({ id, icon: ic, t: n })), s = plan({ pinned: ['guides'] }, l.map((x) => x.id)), part = P.free(t, o).replace('class="m-free"', 'class="m-free t-on"');
  return { css, html: `<div class="h light is-tabs t-left" style="position:relative;min-height:100%"><div class="h-body" style="min-height:1310px">${P.bar(t, o)}${strip(t, l, s, 'free', true).replace('id="tabs"', 'id="tabs" style="position:absolute;height:924px;bottom:auto"').replace(/(data-lb="tabs-all"[\s\S]*?<span[^>]*>)[^<]*(<\/span>\s*<svg)/, `$1${t.tabAll}$2`)}<main style="margin-left:264px">${part}</main></div></div>` };
}
function spoken() {
  const t = T.en, H = (th, inner) => `<div class="h ${th}" style="flex:1;border-radius:40px;background:var(--c2);padding:32px"><div class="h-body"><div class="m-dlg" style="display:flex;flex-direction:column;width:100%;max-height:none;background:${th === 'dark' ? 'var(--c1)' : 'var(--low)'}">${inner}</div></div></div>`, box = (id, label, name) => listbox(t, { id, label, value: 'a', all: [{ v: 'a', t: name }], options: [{ v: 'a', t: name }] });
  const v = K.voice(t, { on: true, rate: 1.1, pitch: 1, boxes: [['en', box('v-en', t.voiceEn, t.voiceAuto), 'A voice of your device speaks.'], ['yue', box('v-yue', t.voiceYue, t.voiceAuto), 'A voice of your device speaks. It needs the internet.']] });
  return { css, html: wrap('light', `<div style="display:flex;gap:24px;padding:48px">${H('light', v)}${H('dark', G.panel(t, { lock: true, school: false, name: t.school }))}<div class="h light" style="flex:1;border-radius:40px;overflow:hidden;position:relative"><div class="h-body" style="height:100%">${G.gate(t).replace('class="k-gate"', 'class="k-gate" style="position:absolute;padding:24px"')}</div></div></div>`) };
}
function finder() {
  const t = T.en, items = [{ k: 'part', icon: 'money', t: t.navFree }, { k: 'design', icon: 'folder', t: 'Storage places', d: 'The app' }, { k: 'guide', icon: 'cloud', t: 'Choosing storage places', d: 'What each one is good for' }, { k: 'guide', icon: 'globe', t: 'What strangers can see', d: 'The honest list' }, { k: 'do', icon: 'dark', t: t.toDark }];
  const dlg = (th, o) => `<div class="h ${th}" style="flex:1;border-radius:40px;background:var(--c2);padding:40px 32px"><div class="h-body"><div class="m-dlg" style="display:flex;flex-direction:column;width:100%;max-height:none;background:${th === 'dark' ? 'var(--c1)' : 'var(--low)'}">${palette(t, o)}</div></div></div>`;
  return { css, html: wrap('light', `<div style="display:flex;gap:24px;padding:60px 48px;align-items:stretch">${dlg('light', { q: 'place', say: '5 choices', items })}${dlg('dark', { q: '^(what|how)', rx: true, say: '4 choices', items: [items[0], items[3], { k: 'guide', icon: 'palette', t: 'How this page works', d: 'Shortcuts and looks' }, { k: 'part', icon: 'spark', t: 'What you see' }] })}</div>`) };
}
function duck() {
  const t = T.en, at = Date.UTC(2026, 11, 30, 18, 4, 9), clock = (x) => new Date(x).toISOString().slice(11, 16), s = { at, jobs: [{ name: 'take', from: at - 2400 }], bad: [{ name: 'meter', from: at - 9e4, to: at - 78e3 }], log: [{ name: 'lock', from: at - 3e5, to: at - 2981e2, ok: true }, { name: 'rel', from: at - 6e5, to: at - 5996e2, ok: true }] };
  const p = (th, x) => `<div class="h ${th}" style="flex:1;border-radius:40px;background:var(--c2);padding:36px;display:grid;justify-items:center;align-content:start"><div class="h-body" style="width:440px"><div class="m-dlg" style="display:flex;flex-direction:column;width:100%;max-height:none;margin:0;background:${th === 'dark' ? 'var(--c1)' : 'var(--low)'}"><div class="m-now" style="margin:0;width:100%">${now(t, x, clock)}</div></div></div></div>`;
  return { css, html: wrap('light', `<div style="display:flex;gap:24px;padding:48px">${p('light', s)}${p('dark', { at, jobs: [], bad: [], log: [] })}</div>`) };
}
function meter(l) {
  const H = 36e5, at = Date.UTC(2026, 11, 30, 18), when = (x) => P.day(new Date(x).toISOString(), l === 'en' ? 'en' : 'yue-Hant-HK');
  return small({ lang: l, now: 187.8e6, last: 1, p24: 26, p48: 44, href: '#', read: 'Read 18:04.' }) + more(T[l], { lang: l, read: true, when, five: { left: 1.8 * H, part: .64 }, week: { empty: true }, list: [{ at: at - 52 * H, kind: 'reset', text: 'Example: limits were given back', url: '#' }, { at: at - 86 * H, kind: 'banked', text: 'Example: one saved reset was added', url: '#' }, { at: at - 120 * H, kind: 'boost', text: 'Example: twice the usual amount', url: '#' }] });
}
function moments() {
  const t = T.en, cell = (n, w, inner) => `<div><div style="position:relative;height:340px;border-radius:36px;background:var(--c1);overflow:hidden;display:grid;place-items:center">${inner}</div><p style="margin:14px 8px 0;font-size:16px;color:var(--on2)"><b style="color:var(--on);font-weight:620">${esc(n)}</b> ${esc(w)}</p></div>`;
  const still = 'position:relative;inset:auto;transform:none;animation:none;margin:0 16px;';
  return { css, html: wrap('light', `<div class="h-wrap" style="padding-top:56px;padding-bottom:48px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:32px 20px">
${cell('A download starts.', 'A line at the foot says what is coming. Nothing is blocked.', `<div class="h-snack" style="${still}width:auto">${snack(t, 'Material-Storage-Setup.exe', '98 MB')}</div>`)}${cell('Something is copied.', 'The same line, with what was copied.', `<div class="h-snack" style="${still}width:auto">${say('check', t.copied, 'https://…/#free')}</div>`)}${cell('One visit in ten.', 'A dish says hello and leaves by itself.', `<div class="m-dish" style="${still}">${dish({ en: 'Classic Har Gow', yue: '蝦餃' }, 'en')}</div>`)}
${cell('The tour, first step.', 'A card beside the real thing, with a way out.', `<div class="m-coach" style="${still}">${coach(t, 0)}</div>`)}${cell('The tour, last step.', 'Done is the last press.', `<div class="m-coach" style="${still}">${coach(t, 5)}</div>`)}${cell('Nothing here yet.', 'What a design shows until it is drawn.', `<div class="h-thumb" style="width:80%;" data-c="0"><span class="h-ph">${shape('cookie')}${icon('folder')}</span></div>`)}</div>`) };
}
function kit() {
  const sw = (c, n, h, ink) => `<div style="background:${c};color:${ink};border-radius:20px;padding:14px 16px;min-height:76px;box-sizing:border-box;font-size:14px;line-height:1.35"><b style="font-weight:620;display:block">${n}</b>${esc(h)}</div>`;
  const set = (p) => [['p', 'Main blue', 'onp'], ['pc', 'Soft blue', 'onpc'], ['inv', 'Night blue', 'oninv'], ['sun', 'The line', 'onsun'], ['gr', 'Green', 'ongr'], ['pk', 'Pink', 'onpk'], ['bg', 'Ground', 'on'], ['c1', 'Raised', 'on']].map(([a, n, b]) => sw(p[a], n, p[a], p[b])).join(''), t = T.en;
  const type = [['Keep them private', 'h-h1', 'Headline, wide and round'], ['What free means here', 'h-h2', 'Section'], ['Lose a place, keep the files', 'h-h3', 'Part']].map(([x, c, n]) => `<div><div class="${c}" style="margin:0;text-align:start">${x}</div><small style="color:var(--on2);font-size:14px">${n}</small></div>`).join('');
  return { css, html: wrap('light', `<div class="h-wrap" style="padding-top:56px;padding-bottom:56px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:52px 56px">
${panel('Light', `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">${set(light)}</div>`)}${panel('Dark', `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">${set(dark)}</div>`)}
${panel('Type: Google Sans Flex', `<div style="display:flex;flex-direction:column;gap:24px">${type}<p style="margin:0;max-width:52ch">Text is 17 pixels, with room between the lines. Names of blocks use <code style="font:450 15px 'Google Sans Code',monospace">Google Sans Code</code>.</p></div>`)}
${panel('Shapes', `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px 16px">${['cookie', 'flower', 'sunny', 'clover', 'gem', 'puffy', 'burst', 'circle'].map((s) => `<div style="aspect-ratio:1;display:grid">${shape(s, 'var(--p)')}</div>`).join('')}</div>`)}
${panel('Buttons', `<div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center"><button type="button" class="h-btn h-pri h-big">${icon('down')}<span>${t.dlSoon}</span></button><button type="button" class="h-btn h-ton h-big">${t.tryIt}</button><button type="button" class="h-btn h-ton">${t.openDesign}</button><button type="button" class="h-btn h-gho">${icon('link')}${t.share}</button><button type="button" class="h-ib" style="background:var(--c2)" aria-label="${t.options}">${icon('tune')}</button></div>`)}
${panel('What a part says about itself', `<div style="display:flex;gap:10px;flex-wrap:wrap;--soft:var(--c2)"><span class="m-chip works">${icon('check')}${t.works}</span><span class="m-chip partly">${icon('check')}${t.partly}</span><span class="m-chip planned">${icon('clock')}${t.planned}</span><span class="m-chip behind">${icon('check')}${t.behind}</span></div>`)}</div>`) };
}

const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wdth,wght,ROND@6..144,25..151,1..1000,0..100&amp;family=Google+Sans+Code:wght@400..700&amp;family=Noto+Sans+HK:wght@400..700&amp;display=swap">';
export function draw(b, title, cut) {
  let { html, css } = b.draw(); if (cut) html = `<div style="height:${cut.h}px;overflow:hidden"><div style="margin-top:-${cut.from}px">${html}</div></div>`; if (/\{\{/.test(html + css)) throw new Error(b.id + ' holds a double brace');
  return `<!doctype html>\n<html lang="${b.id === 'Cantonese' ? 'yue-Hant-HK' : 'en'}">\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n<script src="./support.js"></script>\n</head>\n<body>\n<x-dc>\n<helmet>\n${b.id === 'Plain' ? '' : FONTS + '\n'}<style>\nbody{margin:0}\n${css}\n</style>\n</helmet>\n${html}\n</x-dc>\n<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${b.w},"height":${cut?.h || b.h}}}'>\nclass Component extends DCLogic {\nrenderVals() { return {}; }\n}\n</script>\n</body>\n</html>\n`;
}
export { boards };
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const out = process.argv[2] || new URL('design/', here).pathname, L = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : null, name = (i) => (i ? boards[i].id : 'Main') + '.dc.html';
  mkdirSync(out, { recursive: true });
  const c = { v: 3, createdOnFiles: { v: 1, at: '2026-12-30T23:50:00Z' }, title: L?.title || 'Landing page of Material Storage', launch: { view: 'canvas', page: boards[0].id }, pages: [], boards: {}, order: [], notes: {}, designSystems: [] };
  // A frame can be 8000 high at most, so a longer page goes on in the next frame beside it.
  const MOST = 7600;
  boards.forEach((b, i) => {
    const n = L?.boards[b.id] || { name: b.name.en }, parts = Math.ceil(b.h / MOST), each = Math.ceil(b.h / parts); c.pages.push({ id: b.id, name: n.name });
    for (let k = 0; k < parts; k++) {
      const file = k ? `${b.id}-${k + 1}.dc.html` : name(i), title = n.name + (parts > 1 ? ` ${k + 1}/${parts}` : '');
      writeFileSync(`${out}/${file}`, draw(b, title, parts > 1 && { from: k * each, h: each }));
      c.boards[file] = { x: k * (b.w + 80), y: 0, w: b.w, h: each, title, page: b.id, ...(parts > 1 ? {} : { expand: 'fill' }) }; c.order.push(file);
    }
    if (n.note) c.notes['n-' + b.id] = { x: parts * (b.w + 80), y: 0, w: 380, text: n.note, page: b.id, fill: 'blue', size: 'm' };
  });
  writeFileSync(`${out}/canvas.json`, JSON.stringify(c, null, 1) + '\n'); console.log(`${boards.length} boards in ${out}`);
}
