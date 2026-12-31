// Turns the guides and the documents of the project into pages of this site. A small part of Markdown is enough for them.
import { existsSync, readFileSync } from 'node:fs';
import { say } from './src/both.js';
import { esc, icon } from './src/ui.js';
import { REPO } from './src/page.mjs';
import { states } from './src/data.mjs';
const here = new URL('./', import.meta.url), root = new URL('../', here);
export const LIST = JSON.parse(readFileSync(new URL('guides/list.json', here), 'utf8'));
/** Texts that the build makes, by the id of their guide. */
export const MADE = {};
const DOC = Object.fromEntries(LIST.filter((g) => g.file).map((g) => [g.file.split('/').pop(), g.id]));
const to = (u, from) => { const f = u.split('#')[0].split('/').pop(); if (/^https:\/\//.test(u) || u[0] === '#') return u; if (DOC[f]) return `${DOC[f]}.html`; const p = new URL(u, 'https://x/' + (from ? from.replace(/[^/]*$/, '') : '')).pathname; return `${REPO}/blob/main${p}`; };
function line(s, from) {
  const keep = [], hold = (x) => `\u0001${keep.push(x) - 1}\u0001`;
  return esc(s.replace(/`([^`]+)`/g, (m, c) => hold(`<code>${esc(c)}</code>`)).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, a, u) => hold(`<a href="${esc(to(u, from))}">${line(a.replace(/\u0001(\d+)\u0001/g, (x, i) => ''), from) || esc(u)}</a>`))).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/\u0001(\d+)\u0001/g, (m, i) => keep[i]);
}
export const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
export function render(md, from) {
  const L = md.replace(/\r/g, '').split('\n'), out = []; let i = 0; const t = (s) => line(s, from);
  const starts = (l) => /^(#{1,4} |```|> |\||\s{4}\S|\s*(?:[-*]|\d+\.) )/.test(l);
  while (i < L.length) {
    const l = L[i]; if (!l.trim()) { i++; continue; } let m;
    if ((m = /^(#{1,4}) (.+)/.exec(l))) { out.push(`<h${m[1].length} id="${slug(m[2])}">${t(m[2])}</h${m[1].length}>`); i++; }
    else if (/^```/.test(l)) { const c = []; while (++i < L.length && !/^```/.test(L[i])) c.push(L[i]); i++; out.push(`<pre tabindex="0"><code>${esc(c.join('\n'))}</code></pre>`); }
    else if (/^> /.test(l)) { const c = []; while (/^> ?/.test(L[i] || '')) c.push(L[i++].replace(/^> ?/, '')); out.push(`<blockquote>${render(c.join('\n'), from)}</blockquote>`); }
    else if (/^\|/.test(l)) { const r = []; while (/^\|/.test(L[i] || '')) r.push(L[i++].trim().slice(1, -1).split('|').map((x) => x.trim())); const [h, , ...b] = r; out.push(`<div class="g-tab" tabindex="0"><table><thead><tr>${h.map((x) => `<th scope="col">${t(x)}</th>`).join('')}</tr></thead><tbody>${b.map((x) => `<tr>${x.map((y, k) => (k ? `<td>${t(y)}</td>` : `<th scope="row">${t(y)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`); }
    else if (/^ {4}\S/.test(l)) { const c = []; while (i < L.length && (/^ {4}/.test(L[i]) || (!L[i].trim() && /^ {4}/.test(L[i + 1] || '')))) c.push(L[i++].slice(4)); out.push(`<pre tabindex="0"><code>${esc(c.join('\n'))}</code></pre>`); }
    else if (/^\s*(?:[-*]|\d+\.) /.test(l)) { const tag = /^\s*\d/.test(l) ? 'ol' : 'ul', it = []; while (i < L.length && L[i].trim()) { const x = /^\s*(?:[-*]|\d+\.) (.*)/.exec(L[i]); if (x) it.push(x[1]); else it[it.length - 1] += ' ' + L[i].trim(); i++; } out.push(`<${tag}>${it.map((x) => `<li>${t(x)}</li>`).join('')}</${tag}>`); }
    else { const c = [l.trim()]; while (++i < L.length && L[i].trim() && !starts(L[i])) c.push(L[i].trim()); out.push(`<p>${t(c.join(' '))}</p>`); }
  }
  return out.join('\n');
}
// A line that starts with "> [name]" is there only until the roadmap has a tick for that name.
const S = states();
/** The names of a guide in a language, and whether its text is there in Cantonese. */
export const named = (g, lang = 'en') => ({ ...g, t: say(lang)(g.t, g.yue.t), d: say(lang)(g.d, g.yue.d) });
const inYue = (g) => existsSync(new URL(`guides/yue/${g.id}.md`, here));
export const text = (g, lang = 'en') => g.made ? MADE[g.id] || '' : readFileSync(lang === 'yue' && inYue(g) ? new URL(`guides/yue/${g.id}.md`, here) : g.file ? new URL(g.file, root) : new URL(`guides/${g.id}.md`, here), 'utf8').replace(/^> \[(\w+)\] (.*)\n\n?/gm, (m, k, x) => { if (!(k in S)) throw new Error(`${g.id}.md asks about "${k}", which is not in src/data.mjs`); return S[k] === 'works' ? '' : `> ${x}\n\n`; });
export const plainText = (g, lang) => (lang === 'both' && inYue(g) ? [text(g), text(g, 'yue')].join(' ') : text(g, lang)).replace(/[`*#>|\[\]()-]+/g, ' ').replace(/\s+/g, ' ');
/** The middle of the page of one guide. */
export function guide(g, t, lang = 'en') {
  const L = LIST.map((x) => named(x, lang)), by = (id) => L.find((x) => x.id === id), y = inYue(g), partOf = (g, l) => { const y = l === 'yue' && inYue(g); return `<div lang="${y ? 'yue-Hant-HK' : 'en'}">${render(text(g, l), y ? '' : g.file)}</div>`; }, part = (l) => partOf(g, l);
  if (g.id === 'all') { const one = (x) => (x.made ? '' : `<section>${lang === 'both' && inYue(x) ? partOf(x, 'en') + partOf(x, 'yue') : partOf(x, lang === 'yue' && inYue(x) ? 'yue' : 'en')}</section>`.replace(/ id="[^"]*"/g, '')); return `<main class="h-wrap g-all" id="top"><p class="g-print"><button type="button" class="h-btn h-pri" id="print">${icon('down')}${esc(t.print)}</button></p><article class="g-text">${LIST.map(one).join('')}</article></main>`; }
  const body = lang === 'both' && y ? `<div class="g-two">${part('en')}${part('yue').replace(/ id="([^"]*)"/g, ' id="yue-$1"')}</div>` : part(lang === 'both' ? 'en' : lang);
  return `<main class="h-wrap g-main" id="top"><nav class="g-side" aria-label="${esc(t.guideOn)}">${L.map((x) => `<a href="${x.id}.html"${x.id === g.id ? ' aria-current="page"' : ''}>${icon(x.icon)}<span>${esc(x.t)}</span></a>`).join('')}</nav><article class="g-text">${body}<div class="g-next"><h2>${esc(t.guideNext)}</h2><ul class="m-gl">${g.next.map(by).map((x) => `<li><a href="${x.id}.html">${icon(x.icon)}<span><b>${esc(x.t)}</b><small>${esc(x.d)}</small></span></a></li>`).join('')}</ul></div></article></main>`;
}
