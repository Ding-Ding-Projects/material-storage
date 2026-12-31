// Reads an existing HTML page into elements. What has no element of its own stays as it is, as a
// piece of HTML, and is listed.
import type { El, Page, Site } from './model';
import { LOOK, newId } from './model';
import { make } from './library';

const TEXTY = /^(SPAN|B|I|EM|STRONG|SMALL|U|S|SUB|SUP|BR|MARK|ABBR|TIME|CODE|KBD|A|LABEL)$/;
export function bringHtml(source: string): { body: El[]; title: string; about: string; kept: string[] } {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const kept: string[] = [];
  const words = (n: Element) => (n.textContent ?? '').replace(/\s+/g, ' ').trim();
  const keep = (n: Element): El => { kept.push(`<${n.tagName.toLowerCase()}> ${words(n).slice(0, 60)}`.trim()); return make('embed', { html: n.outerHTML }); };
  const md = (n: Node): string => [...n.childNodes].map((c) => {
    if (c.nodeType === 3) return (c.textContent ?? '').replace(/\s+/g, ' ');
    if (c.nodeType !== 1) return '';
    const e = c as Element, t = md(e);
    if (/^(B|STRONG)$/.test(e.tagName)) return t.trim() ? `**${t.trim()}**` : '';
    if (/^(I|EM)$/.test(e.tagName)) return t.trim() ? `*${t.trim()}*` : '';
    if (e.tagName === 'CODE') return `\`${t}\``;
    if (e.tagName === 'BR') return '  \n';
    if (e.tagName === 'A') return `[${t}](${e.getAttribute('href') ?? '#'})`;
    return t;
  }).join('');
  const kids = (n: Element): El[] => {
    const out: El[] = []; let run: Node[] = [];
    const flush = () => { const holder = document.createElement('p'); run.forEach((r) => holder.append(r.cloneNode(true))); if (words(holder)) out.push(...one(holder)); run = []; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3 || (c.nodeType === 1 && TEXTY.test((c as Element).tagName) && !(c as Element).querySelector('img,video,div,p'))) { run.push(c); continue; }
      if (c.nodeType !== 1) continue;
      flush(); out.push(...one(c as Element));
    }
    flush();
    return out;
  };
  const one = (n: Element): El[] => {
    const at = (a: string) => n.getAttribute(a) ?? '';
    switch (n.tagName) {
      case 'SCRIPT': case 'STYLE': case 'LINK': case 'META': case 'NOSCRIPT': case 'TEMPLATE': if (words(n)) kept.push(`<${n.tagName.toLowerCase()}> was left out`); return [];
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': return [make('heading', { text: words(n), level: String(Math.min(4, Number(n.tagName[1]))) })];
      case 'P': { if (n.querySelector('img,video')) return kids(n); if (!words(n)) return []; const links = n.children.length === 1 && n.children[0].tagName === 'A' && words(n) === words(n.children[0]); return links ? [make('link', { text: words(n), link: n.children[0].getAttribute('href') ?? '#' })] : n.children.length ? [make('rich', { text: md(n).trim() })] : [make('text', { text: words(n) })]; }
      case 'A': return n.querySelector('img') ? kids(n) : [make('link', { text: words(n), link: at('href') || '#' })];
      case 'BUTTON': return [make('button', { text: words(n) })];
      case 'IMG': return [make('image', { src: at('src'), alt: at('alt') })];
      case 'FIGURE': { const i = n.querySelector('img'), c = n.querySelector('figcaption'); return i ? [make('image', { src: i.getAttribute('src') ?? '', alt: i.getAttribute('alt') ?? '', note: c ? words(c) : '' })] : [keep(n)]; }
      case 'HR': return [make('divider')];
      case 'PRE': return [make('code', { text: n.textContent ?? '' })];
      case 'BLOCKQUOTE': return [make('quote', { text: words(n), who: '' })];
      case 'UL': case 'OL': return n.querySelector('ul,ol,img') ? [keep(n)] : [make('list', { type: n.tagName === 'OL' ? 'numbers' : 'dots', items: [...n.children].map(words).filter(Boolean).join('\n') })];
      case 'TABLE': return [make('table', { items: [...n.querySelectorAll('tr')].map((r) => [...r.children].map((c) => words(c).replace(/\|/g, '/')).join(' | ')).join('\n') })];
      case 'VIDEO': case 'AUDIO': return [make(n.tagName.toLowerCase(), { src: at('src') || (n.querySelector('source')?.getAttribute('src') ?? ''), alt: at('aria-label') || at('title') })];
      case 'DETAILS': return [make('accordion', { items: `${words(n.querySelector('summary') ?? n)} | ${[...n.childNodes].filter((c) => (c as Element).tagName !== 'SUMMARY').map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()).join(' ').trim()}` })];
      case 'SECTION': case 'MAIN': case 'ARTICLE': case 'ASIDE': case 'HEADER': case 'FOOTER': { const k = kids(n); return k.length ? [make('section', { as: /^(MAIN|ARTICLE|ASIDE)$/.test(n.tagName) ? n.tagName.toLowerCase() : 'section', mark: n.id }, k)] : []; }
      case 'DIV': case 'NAV': { const k = kids(n); return k.length > 1 ? [make('stack', {}, k)] : k; }
      default: return TEXTY.test(n.tagName) ? (words(n) ? [make('text', { text: words(n) })] : []) : [keep(n)];
    }
  };
  return { body: kids(doc.body), title: doc.title.trim(), about: doc.querySelector('meta[name="description"]')?.getAttribute('content') ?? '', kept };
}

export function starter(name: string, kind: 'blank' | 'landing' | 'model' | 'docs', ready: (id: string) => El): Site {
  const page = (n: string, path: string, body: El[], about = ''): Page => ({ id: newId(), name: n, path, title: '', about, body });
  const footer = [make('section', {}, [make('text', { text: name })], { base: { 'padding-block': '32px' } })];
  const base = { v: 1 as const, name, look: { ...LOOK }, data: {}, parts: [], css: '' };
  if (kind === 'landing') return { ...base, header: [make('nav', { brand: name })], footer, pages: [page('Home', '', ['hero', 'features', 'faq', 'action'].map(ready)), page('Contact', 'contact', [make('section', {}, [make('heading', { text: 'Contact', level: '1' })]), ready('contact')])] };
  if (kind === 'model') return { ...base, header: [make('nav', { brand: name })], footer, pages: [page('Home', '', [make('section', {}, [make('stack', {}, [make('heading', { text: 'Ask it anything', level: '1' }), make('text', { text: 'The answers come from a model on Hugging Face.' }), make('chat')])])])] };
  if (kind === 'docs') return { ...base, header: [make('nav', { brand: name })], footer, pages: [page('Start', '', [make('section', {}, [make('stack', {}, [make('heading', { text: 'How to start', level: '1' }), make('steps'), make('code'), make('callout')])])]), page('Reference', 'reference', [make('section', {}, [make('stack', {}, [make('heading', { text: 'Reference', level: '1' }), make('search', { target: 'tr', label: 'Find a setting' }), make('table', { items: 'Setting | What it does\nport | Where it listens\nname | What it is called' })])])])] };
  return { ...base, header: [], footer: [], pages: [page('Home', '', [])] };
}
