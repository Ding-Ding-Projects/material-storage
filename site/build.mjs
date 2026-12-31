// Makes the site in site/dist. Usage: node site/build.mjs [file with GitHub's newest answer about releases]
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import * as P from './src/page.mjs';
import { T, LANGS } from './src/strings.mjs';
import { settle } from './src/both.js';
import { list, pick, road, states } from './src/data.mjs';
import { tokenCss, light, dark } from './src/tokens.mjs';
import { esc } from './src/ui.js';
import { appBoard } from './app-boards.mjs';
import { boards, draw } from './boards.mjs';
import { LIST, MADE, guide, named, plainText } from './guides.mjs';
import { changes } from './changes.mjs';
import { parts, html as alone, svg } from './src/export.js';
import { zip, xhtml } from './zip.mjs';
import { OPEN, openBody, openCss } from './open.mjs';
const here = new URL('./', import.meta.url), dist = new URL('dist/', here), read = (p) => readFileSync(new URL(p, here), 'utf8');
const out = (p, s) => { mkdirSync(new URL('./', new URL(p, dist)), { recursive: true }); writeFileSync(new URL(p, dist), s); };
rmSync(dist, { recursive: true, force: true });
const raw = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : [], releases = pick(raw).slice(0, 40); MADE.changes = changes(raw);

const fonts = (up) => `@font-face{font-family:'Google Sans Flex';src:url(${up}fonts/google-sans-flex.woff2) format('woff2');font-weight:400 700;font-stretch:100% 125%;font-display:swap}\n@font-face{font-family:'Google Sans Code';src:url(${up}fonts/google-sans-code.woff2) format('woff2');font-weight:300 800;font-display:swap}\n`;
out('assets/site.css', fonts('../') + tokenCss + read('src/site.css') + read('src/meter.css') + read('src/page.css') + openCss);
out('assets/plain.css', read('src/plain.css')); out('assets/tokens.js', `export const light = ${JSON.stringify(light)}, dark = ${JSON.stringify(dark)};\n`); out('sw.js', read('src/sw.js'));
const PICS = existsSync(new URL('../docs/pictures/', here)) ? readdirSync(new URL('../docs/pictures/', here)).filter((f) => [...P.LIVE, P.PHONE].includes(f.replace('.webp', ''))) : []; for (const f of PICS) { mkdirSync(new URL('pictures/', dist), { recursive: true }); copyFileSync(new URL('../docs/pictures/' + f, here), new URL('pictures/' + f, dist)); }
const OFF = { v: '@@V@@', size: 11e10 };
for (const f of ['site.js', 'ui.js', 'icons.js', 'releases.js', 'early.js', 'art.js', 'live.js', 'try.js', 'export.js', 'reset.js', 'meter.js', 'more-meter.js', 'panels.js', 'jobs.js', 'lock.js', 'board.js', 'open.js', 'both.js', 'extra.js', 'guard.js', 'tabs.js', 'looks.js', 'voice.js', 'tint.js']) out('assets/' + f, read('src/' + f));
mkdirSync(new URL('fonts/', dist));
for (const f of ['google-sans-flex.woff2', 'google-sans-code.woff2', 'LICENSE-google-sans-flex.txt', 'LICENSE-google-sans-code.txt']) copyFileSync(new URL('fonts/' + f, here), new URL('fonts/' + f, dist));
out('icon.svg', read('icons/icon.svg')); out('.nojekyll', '');

// The app's own locking code, as it is, for the first box to try. Only the address of libsodium is changed.
const need = createRequire(new URL('../core/package.json', here)), sodium = new URL('file://' + need.resolve('libsodium-wrappers-sumo')), base = new URL(/^.*?libsodium-wrappers-sumo\//.exec(sodium.href)[0]);
// The parts it needs come along with it, wherever they are in the folder.
const coreParts = new Set(['object.js', 'keys.js', 'share.js']);
for (const f of coreParts) { const x = read('../core/src/' + f); for (const m of x.matchAll(/from '(\.[\w./-]+\.js)'/g)) coreParts.add(new URL(m[1], 'file:///' + f).pathname.slice(1)); out('assets/core/' + f, x.replace("'libsodium-wrappers-sumo'", `'${'../'.repeat(f.split('/').length - 1) || './'}libsodium-wrappers.mjs'`)); if (/from '[^.'][^']*'/.test(x.replace("'libsodium-wrappers-sumo'", ''))) throw new Error(`core/src/${f} needs a package that this page does not have`); }
const esm = (n) => { const d = new URL('dist/modules-sumo-esm/', base); if (existsSync(new URL(n, d))) return readFileSync(new URL(n, d), 'utf8'); const e = new URL(`../libsodium-sumo/dist/modules-sumo-esm/${n}`, base); return readFileSync(e, 'utf8'); };
out('assets/core/libsodium-wrappers.mjs', esm('libsodium-wrappers.mjs').replace(/(from\s*)["'][^"']*libsodium-sumo[^"']*["']/, '$1"./libsodium-sumo.mjs"')); out('assets/core/libsodium-sumo.mjs', esm('libsodium-sumo.mjs'));
const coreSize = ['object.js', 'keys.js', 'bytes.js', 'sodium.js', 'libsodium-wrappers.mjs', 'libsodium-sumo.mjs'].reduce((n, f) => n + readFileSync(new URL('assets/core/' + f, dist)).length, 0);

const page = boards.map((b) => ({ id: b.id, name: b.name, w: b.w, h: b.h })), app = list('en').list.map((d) => ({ ...d, b: appBoard(d.id.slice(4)) }));
out('designs/app.css', `${fonts('../')}body{margin:0}html.is-still,html.is-still *{scrollbar-width:none!important}\n${app[0].b.css}`);
for (const d of app) {
  if (d.b.css !== app[0].b.css) throw new Error(`${d.id} has rules of its own`);
  out(`designs/${d.id}.js`, d.b.js);
  out(`designs/${d.id}.html`, `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(d.t)}</title><link rel="stylesheet" href="../app.css"><script defer src="../../assets/board.js"></script><script defer src="../${d.id}.js"></script></head><body data-w="${d.w}" data-h="${d.h}"${d.b.night ? ' data-dark="1"' : ''}>${xhtml(d.b.html())}</body></html>\n`);
}
for (const b of boards) {
  const s = draw(b, b.name.en), css = s.slice(s.indexOf('<style>') + 7, s.indexOf('</style>')), html = s.slice(s.indexOf('</helmet>') + 9, s.indexOf('</x-dc>'));
  out(`designs/page/${b.id}.html`, `<!doctype html>\n<html lang="${b.id === 'Cantonese' ? 'yue-Hant-HK' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(b.name.en)}</title><style>${/Plain$/.test(b.id) ? '' : fonts('../../')}${css}</style></head><body data-w="${b.w}" data-h="${b.h}"${/Dark$/.test(b.id) ? ' data-dark="1"' : ''}>${xhtml(html)}</body></html>\n`);
}
// Every design as files that open by themselves, all in one zip. One design at a time is made in the browser by the same code.
const all = list('en', page).list, seen = {}, pack = [], get = async (p) => (/\.woff2$/.test(p) ? readFileSync(new URL(p, dist)).toString('base64') : readFileSync(new URL(p, dist), 'utf8'));
for (const d of all) { const p = await parts(readFileSync(new URL(`designs/${d.id}.html`, dist), 'utf8'), async (x) => (seen[x] ??= await get(x))); pack.push([`html/${d.file2}.html`, alone(p)], [`svg/${d.file2}.svg`, svg(p, true)]); }
if (new Set(pack.map(([n]) => n)).size !== all.length * 2) throw new Error('Two designs share a file name');
const readme = `The designs of Material Storage\n\nhtml/  ${all.length} designs as pages. Open one in a browser; it needs no internet. Those of the app work: lists open and switches switch.\nsvg/   The same designs as pictures. They hold web page parts, so open them in a browser.\n\nNames, sizes and numbers in the designs are examples.\nThe designs are part of the project and under its licence, which is in LICENSE.txt.\nThe fonts inside are Google Sans Flex and Google Sans Code, under the SIL Open Font License in the folder fonts.\n`;
const bundle = zip([['README.txt', readme], ['LICENSE.txt', readFileSync(new URL('../LICENSE', here), 'utf8')], ...['google-sans-flex', 'google-sans-code'].map((f) => [`fonts/LICENSE-${f}.txt`, read(`fonts/LICENSE-${f}.txt`)]), ...pack]);
writeFileSync(new URL('designs/all-designs.zip', dist), bundle);

// Dishes for the dim sum surprise: names and addresses of pictures from the public collection. Without a connection only the names below are used.
let dishes = [['Classic Har Gow', '蝦餃'], ['Siu mai', '燒賣'], ['Char siu bao', '叉燒包'], ['Cheung fun', '腸粉'], ['Egg tart', '蛋撻'], ['Lo mai gai', '糯米雞']].map(([en, yue]) => ({ en, yue }));
try {
  const r = await fetch('https://raw.githubusercontent.com/Ding-Ding-Projects/dim-sum-photos/main/catalog/index.json', { signal: AbortSignal.timeout(20000) }), l = (await r.json()).dishes, step = Math.max(1, Math.floor(l.length / 60));
  const f = l.filter((x, i) => i % step === 0).map((x) => { const m = /^images\/(?:[\w-]+\/)*(hk-dish-(\d{4})-[a-z0-9-]+\.png)$/.exec(x.image?.path || ''), n = m && +m[2]; return m && x.name?.en ? { en: x.name.en, yue: x.name.zhHant || '', img: `https://github.com/Ding-Ding-Projects/dim-sum-photos/releases/download/${n < 996 ? 'catalog-v1' : n < 1986 ? 'catalog-v1-part-002' : 'catalog-v1-part-003'}/${m[1]}` } : null; }).filter(Boolean); if (f.length) dishes = f;
} catch (e) { console.warn('The collection of dishes did not answer, so names without pictures are used:', e.message); }
out('assets/dishes.json', JSON.stringify(dishes));

const site = 'https://ding-ding-projects.github.io/material-storage/', social = readFileSync(new URL('icons/social.png', here)), mark = createHash('sha256').update(social).digest('hex').slice(0, 10);
writeFileSync(new URL('social-preview.png', dist), social); copyFileSync(new URL('icons/icon-180.png', here), new URL('icon-180.png', dist));
const card = `<meta property="og:site_name" content="Material Storage"><meta property="og:image" content="${site}social-preview.png?v=${mark}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="640"><meta property="og:image:alt" content="A window of files, half of it turned into locked blocks"><meta name="twitter:card" content="summary_large_image">`;
const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' https://github.com https://*.githubusercontent.com; font-src 'self'; connect-src 'self' https://api.github.com https://codex-reset.com; frame-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'";
const R = road(), S = states(R), index = (lang) => LIST.map((x) => named(x, lang)).map((g) => ({ id: g.id, icon: g.icon, t: g.t, d: g.d, x: plainText(g, lang).slice(0, 6000) }));
const shell = ({ l, t, up, path, title, desc, body, data }) => `<!doctype html>
<html lang="${l.tag}" class="h"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="${light.bg}" media="(prefers-color-scheme: light)"><meta name="theme-color" content="${dark.bg}" media="(prefers-color-scheme: dark)">
<link rel="canonical" href="${site}${path}">${LANGS.filter((x) => x.id !== 'both').map((x) => `<link rel="alternate" hreflang="${x.tag}" href="${site}${x.path}${path.slice(l.path.length)}">`).join('')}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website">${card}<link rel="apple-touch-icon" href="${up}icon-180.png"><meta property="og:url" content="${site}${path}">
<link rel="icon" href="${up}icon.svg" type="image/svg+xml"><link rel="manifest" href="${up}manifest.webmanifest">
<link rel="stylesheet" id="css-modern" href="${up}assets/site.css"><link rel="stylesheet" id="css-plain" href="${up}assets/plain.css" media="not all">
<script src="${up}assets/early.js"></script><script type="module" src="${up}assets/site.js"></script></head>
<body class="h-body">${body}<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script></body></html>
`;
for (const l of LANGS) {
  const up = l.path ? '../' : './', t = T[l.id], L = list(l.id, page), o = { lang: l.id, tag: l.tag, releases, road: R, state: S, designs: up + 'designs/', base: up, guides: LIST.map((g) => named(g, l.id)), show: 9, zip: bundle.length, pictures: PICS.map((f) => f.replace('.webp', '')), ...L };
  o.versionBox = P.versionBox(t, o); o.groupBox = P.groupBox(t, o);
  out(l.path + 'index.html', settle(shell({ l, t, up, path: l.path, title: t.title, desc: t.description, body: P.body(t, o), data: { lang: l.id, base: up, home: '', t, zip: bundle.length, core: coreSize, releases, groups: L.groups, langs: LANGS, offline: OFF, guides: index(l.id).map(({ x, ...g }) => g) } })));
}
for (const l of LANGS) {
  const t = T[l.id], up = l.path ? '../../' : '../', all = index(l.id);
  for (const g of LIST) { const n = named(g, l.id === 'both' ? 'en' : l.id), path = `${l.path}guides/${g.id}.html`; out(path, settle(shell({ l, t, up, path, title: `${n.t}, Material Storage`, desc: n.d, body: `<a class="h-skip" href="#top">${esc(t.skip)}</a>${P.bar(t, { home: '../' })}${guide(g, t, l.id)}${P.foot(t)}`, data: { lang: l.id, base: up, home: '../', guide: g.id, t, zip: bundle.length, releases, groups: [], langs: LANGS, offline: OFF, guides: all.map(({ x, ...y }) => y) } }))); }
  out(`${l.path}guides/search.json`, JSON.stringify(all));
}
// Shared links lead here. Nothing on this page asks anyone but the place where the locked file is, and nothing about the visit is passed on.
out('open/index.html', `<!doctype html>
<html lang="en" class="h"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src blob:; font-src 'self'; connect-src 'self' https://raw.githubusercontent.com https://github.com; base-uri 'none'; form-action 'none'">
<title>${esc(OPEN.en.title)}</title><link rel="icon" href="../icon.svg" type="image/svg+xml"><link rel="stylesheet" id="css-modern" href="../assets/site.css"><link rel="stylesheet" id="css-plain" href="../assets/plain.css" media="not all"><script src="../assets/early.js"></script><script type="module" src="../assets/open.js"></script></head>
<body class="h-body">${openBody(OPEN.en)}<script type="application/json" id="data">${JSON.stringify({ t: OPEN }).replace(/</g, '\\u003c')}</script></body></html>
`);
out('404.html', `<!doctype html><html lang="en" class="h"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Not found</title><link rel="stylesheet" href="/material-storage/assets/site.css"></head><body class="h-body"><main class="h-wrap" style="padding-top:96px"><h1 class="h-h1" style="margin:0">This page is not here</h1><p class="h-lead">It may have moved. The start page has everything.</p><div class="h-acts"><a class="h-btn h-pri h-big" href="/material-storage/">Go to the start page</a></div></main></body></html>\n`);
out('manifest.webmanifest', JSON.stringify({ name: 'Material Storage, the page', short_name: 'Storage page', description: T.en.description, start_url: './', scope: './', display: 'standalone', background_color: light.bg, theme_color: light.bg, icons: [{ src: 'icon.svg', type: 'image/svg+xml', sizes: 'any' }, { src: 'icon-180.png', type: 'image/png', sizes: '180x180' }] }));
// What the page keeps when a person wants it without a connection: everything but the big zip and the page's own designs. The mark changes with any of the files.
const walk = (d) => readdirSync(new URL(d, dist), { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(`${d}${x.name}/`) : [d + x.name])), files = walk('').filter((f) => !/^(\.nojekyll|sw\.js|social-preview\.png|404\.html|designs\/(page\/|all-designs\.zip))/.test(f)).sort();
const sum = createHash('sha256'); let size = 0; for (const f of files) { const b = readFileSync(new URL(f, dist)); size += b.length; sum.update(f).update(b); }
const mark2 = sum.digest('hex').slice(0, 12); for (const f of files.filter((f) => f.endsWith('.html'))) { const s = readFileSync(new URL(f, dist), 'utf8'); if (s.includes('@@V@@')) writeFileSync(new URL(f, dist), s.replace('"v":"@@V@@","size":110000000000', `"v":"${mark2}","size":${size}`)); }
out('offline.json', JSON.stringify({ v: mark2, size, files }));
console.log(`Built: ${app.length} app designs, ${boards.length} page designs, ${LIST.length} guides, ${releases.length} versions, ${dishes.length} dishes, all designs in ${(bundle.length / 1e6).toFixed(1)} MB, locking code ${(coreSize / 1e6).toFixed(1)} MB`);
