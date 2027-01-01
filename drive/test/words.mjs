// Someone's own words reach every text of the drive's windows. Each page is read once to learn its words, then every one
// of them gets a made-up word in its place, and whatever still stands there as it was went past the person's file.
//   node drive/test/words.mjs [chrome] [part of a name]     (after the pages are built)
import { PROGRAM } from '../design/program.mjs';
import { each, wait } from './browser.mjs';
const only = process.argv[3], bad = new Map();
// The pages that are only the drive's. The others are the main app's, which has its own check.
const MINE = /^(small|setup)\.html|#\/(drive|vpn|keep|backup|asks|drive-settings|uploads|lost|back)?$/;
/** Names that no file changes: the program's own, the made-up files and folders, a language by its own name, and words

 *  of the frame around the pages, which the main app looks after. */
const NAMES = /[\w ()-]+\.(mp4|zip|7z|pdf|md|jpg|xlsx)|\S+@\S+|#[0-9a-f]{6}|\/\^draft\/|\*\.iso|\b(Material Storage( Drive)?|WireGuard|OpenVPN|GitHub|Docker Hub|Zurich|Toronto|Holidays|Study|Work|Desktop|Documents|Pictures|English|EST|UTC|GMT|Ctrl|Alt|Shift|name|version|Material|Hub|UDP|opened)\b/gi;
/** Every word of the program on the page: what is written, and what is only spoken or shown on pointing. A Material button
 *  hands its spoken name to the real button inside of it, so that one is read, as a screen reader does. */
const READ = `(() => { const out = [], skip = 'md-icon, code, pre, style, script, svg, kbd, .build-line, [data-user-text], .material-symbols-rounded, input, textarea'; const walk = (r) => { for (const e of r.querySelectorAll('*')) { if (e.shadowRoot && e.tagName.startsWith('MR-')) walk(e.shadowRoot); if (e.closest(skip)) continue; for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) out.push(n.data.trim()); for (const a of ['aria-label', 'title', 'label', 'placeholder', 'supporting-text', 'alt']) { const v = a === 'aria-label' && e.hasAttribute('data-aria-label') ? [...e.shadowRoot?.querySelectorAll('[aria-label]') ?? []].map((x) => x.getAttribute(a)).join(' ') || 'nothing is read out' : e.getAttribute(a); if (v?.trim()) out.push(v.trim()); } } }; for (const r of [document.querySelector('.small, .setup') ?? document.querySelector('.dock-page, #content') ?? document.body]) walk(r); return [...new Set(out)]; })()`;
const words = (t) => t.replace(NAMES, ' ').match(/[A-Za-z][A-Za-z]{2,}/g) ?? [];
const pages = Object.entries(PROGRAM).filter(([n, p]) => p.page && MINE.test(p.page.replace(/\?[^#]*/, '')) && !p.as?.language && (!only || n.includes(only))), own = {}, KEY = 'material-storage.vocabulary.v1';
const see = async (t, p, act) => { await t.open(p.page, { ...p.as, drawn: p.page.startsWith('index') ? `document.querySelector('#content, main')?.innerText?.trim()` : `document.querySelector('.setup main > *, .small > *')` }); await wait(500); const first = await t.run(READ); if (!p.act || !act) return first; await t.run(`(async () => { await ${p.act}; })()`).catch(() => {}); await wait(700); return [...first, ...await t.run(READ)]; };
await each(pages, async ([, p], t) => { await t.run(`localStorage.removeItem('${KEY}')`); for (const w of (await see(t, p, true)).flatMap(words)) own[w.toLowerCase()] = `zq${w.toLowerCase()}`; }, 6, true);
await each(pages, async ([n, p], t) => {
  await t.run(`localStorage.setItem('${KEY}', ${JSON.stringify(JSON.stringify({ version: 1, entries: own }))})`);
  for (const text of await see(t, p, !/say\(|f.textContent/.test(p.act ?? ''))) { const left = words(text).filter((w) => !/^zq/i.test(w)); if (left.length) bad.set(text, [...new Set([...(bad.get(text) ?? []), n])]); }
});
for (const [t, n] of bad) console.log(`${n.slice(0, 3).join(', ')}: ${t.slice(0, 160)}`); console.log(bad.size ? `FAILED ${bad.size}` : 'words: good'); process.exit(bad.size ? 1 : 0);
