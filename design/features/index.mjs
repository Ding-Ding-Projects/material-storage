// The first page of each part: every feature of the part, by theme, with what is built, and the way to the other parts.
import * as K from './kit.mjs';
const { ic, esc, when, tag, finder, logo } = K;
const THEMES = [
  [['translate', 'Words and voice', 'Language'], ['party', 'Name, focus and fun', 'AppName'], ['palette', 'Looks', 'Material'], ['access', 'Fits everyone', 'Panels'], ['search', 'Finding your way', 'Extensions'], ['edit', 'Changing things', 'Rich']],
  [['folder', 'Starting well', 'QuickAdd'], ['lock', 'Locks and accounts', 'Duck'], ['history', 'Records', 'ProblemLog'], ['menu_book', 'Reading and news', 'Changelog'], ['stack', 'Working', 'Docking']],
  [['tools', 'Tools', 'Converter'], ['computer', 'Machines and servers', 'Disks'], ['smart', 'Models, requests and downloads', 'Ollama'], ['shield', 'Proof', 'Publishing'], ['download', 'Installing and updating', 'Setup']],
];
const tone = { done: 'g', part: 'p', miss: 'r', none: '' };
const main = (at) => ({ h: 900, main: ({ parts, all, NAMES, INDEX, STATE, NUM }) => {
  const W = INDEX.words, of = parts[at].of, groups = THEMES[at].map(([i, n, from], g, l) => [i, INDEX.themes?.[n] ?? n, of.slice(of.indexOf(from), l[g + 1] ? of.indexOf(l[g + 1][2]) : undefined)]);
  const f = finder(W.find, of.map((id) => [NAMES[id], '']), { none: W.none, big: true });
  const say = { done: W.done, part: W.part, miss: W.miss, none: W.none2 };
  const cards = groups.map(([icon, name, ids]) => `<section class="card"><h2 class="row g8">${ic(icon, 24, 'color: var(--p)')}<span>${name}</span></h2><div class="col g4">${ids.map((id) => { const i = of.indexOf(id), ready = !!all[id]; return when(`${f.k}.i${i}`, `<${ready ? `a href="${id}.dc.html"` : 'span'} class="ixr${ready ? '' : ' wait'}"><b class="mono">${NUM[id]}</b><span class="f1">${NAMES[id]}</span>${ready ? (INDEX.ahead[id]?.length ? tag(W.ahead, 'y') : '') : tag(W.soon)}${ready && STATE[id] !== 'done' ? tag(say[STATE[id]], tone[STATE[id]]) : ''}</${ready ? 'a' : 'span'}>`); }).join('')}</div></section>`).join('');
  const other = parts.map((p, i) => { const inner = `<span class="ixn">${i + 1}</span><span class="f1"><b class="t1">${INDEX.short[i]}</b><span class="sm">${W.part_of} ${i + 1}, ${p.of.filter((x) => x !== 'NotNeeded').length}</span></span>`; return i === at ? `<span class="ixp on" aria-current="page">${inner}${tag(W.here)}</span>` : INDEX.links[i] ? `<a class="ixp" href="${INDEX.links[i]}">${inner}${ic('open', 20)}</a>` : `<span class="ixp">${inner}${tag(W.soon)}</span>`; }).join('');
  return `<div class="ix"><header class="row w g16">${logo(56)}<div class="f1" style="min-width: 260px"><h1>${W.title}</h1><p class="mut">${W.sub}</p></div></header><div class="ixps">${other}</div>${f.box}<div class="ixg">${cards}</div>${when(`${f.k}.none`, K.empty('search', W.none, ''))}</div>`;
} });
export default { Main1: main(0), Main2: main(1), Main3: main(2) };
