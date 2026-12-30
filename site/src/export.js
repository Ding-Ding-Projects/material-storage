// Turns a design page of this site into one file that opens by itself. The build and the browser both use it.
// get(path) gives back the text of a style sheet, or a font as base64. Paths start at the folder of the site.
const CODE = 'google-sans-code.woff2', put = (s, a, b) => s.split(a).join(b);
const usesCode = (html, css) => /Google Sans Code/.test(html) || [...css.matchAll(/([^{}]+)\{[^{}]*Google Sans Code[^{}]*\}/g)].some(([, s]) => !/@font-face/.test(s) && s.split(',').some((x) => { const c = /\.([\w-]+)[^.]*$/.exec(x.trim()); return c && new RegExp(`class="[^"]*(?:^|[\\s"])${c[1]}[\\s"]`).test(html); }));
export async function parts(page, get) {
  const lang = /<html lang="([^"]+)"/.exec(page)[1], title = /<title>(.*?)<\/title>/.exec(page)[1], [, w, h] = /<body data-w="(\d+)" data-h="(\d+)"/.exec(page);
  const body = page.slice(page.indexOf('>', page.indexOf('<body')) + 1, page.lastIndexOf('</body>')); let css = '';
  for (const m of page.slice(0, page.indexOf('<body')).matchAll(/<link rel="stylesheet" href="\.\.\/([^"]+)">|<style>([\s\S]*?)<\/style>/g)) css += (m[1] ? await get('designs/' + m[1]) : m[2]) + '\n';
  if (!usesCode(body, css)) css = css.replace(/@font-face\{font-family:'Google Sans Code'[^}]*\}\n?/g, '');
  for (const u of new Set([...css.matchAll(/url\(((?:\.\.\/)+fonts\/([\w.-]+))\)/g)].map((m) => m[1]))) css = put(css, `url(${u})`, `url(data:font/woff2;base64,${await get(u.replace(/^(\.\.\/)+/, ''))})`);
  const js = []; for (const m of page.slice(0, page.indexOf('<body')).matchAll(/<script (?:defer )?src="\.\.\/([^"]+)"/g)) js.push(await get(m[1].startsWith('../') ? m[1].replace(/^(\.\.\/)+/, '') : 'designs/' + m[1]));
  return { lang, title, w: +w, h: +h, css, body, js: js.join('\n'), night: /<body[^>]* data-dark/.test(page) };
}
export function html(p) {
  return `<!doctype html>\n<html lang="${p.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${p.title}</title><style>${p.css}</style></head><body data-w="${p.w}" data-h="${p.h}">${p.body}${p.js ? `<script>${p.js}</script>` : ''}</body></html>\n`;
}
// A picture has one width, so every rule for small or large windows is decided here.
const settle = (css, w) => css.replace(/@media\s*([^{]+)\{/g, (all, q) => (/(min|max)-width/.test(q) ? `@media ${[...q.matchAll(/\((min|max)-width:\s*([\d.]+)px\)/g)].every(([, k, n]) => (k === 'max' ? w <= +n : w >= +n)) ? 'all' : 'not all'}{` : all));
export function svg(p, light) {
  light = light && !p.night;
  const body = p.body.replace(/class="((?:still )?app(?: [^"]*)?)"/, (m, c) => `class="${c.replace(/ (?:light|still)\b/g, '')} still${light ? ' light' : ''}"`), css = settle(p.css, p.w).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${p.w}" height="${p.h}" viewBox="0 0 ${p.w} ${p.h}"><title>${p.title}</title><foreignObject width="${p.w}" height="${p.h}"><div xmlns="http://www.w3.org/1999/xhtml" lang="${p.lang}"><style>${css}</style>${body}</div></foreignObject></svg>\n`;
}
