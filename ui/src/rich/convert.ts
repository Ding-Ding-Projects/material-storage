// Markdown to the formatted editor and back. The Hub keeps Markdown, so that is what is stored and sent.
import { Marked } from 'marked';
import TurndownService from 'turndown';
import { gfm } from '@joplin/turndown-plugin-gfm';
import { clean } from './clean';

const marked = new Marked({ gfm: true, breaks: false });
const raw = (md: string) => marked.parse(md, { async: false }) as string;

const back = new TurndownService({ headingStyle: 'atx', hr: '---', bulletListMarker: '-', codeBlockStyle: 'fenced', emDelimiter: '*', strongDelimiter: '**' });
back.use(gfm);
back.addRule('bare link', { filter: (n) => n.nodeName === 'A' && /^https?:/.test(n.textContent ?? '') && n.getAttribute('href') === n.textContent, replacement: (_, n) => n.textContent ?? '' });
back.addRule('struck', { filter: ['del', 's', 'strike' as never], replacement: (t) => (t.trim() ? `~~${t}~~` : t) });
back.addRule('list item', { filter: ['li'], replacement: (text, n) => {
  const list = n.parentElement, at = list?.nodeName === 'OL' ? `${Number(list.getAttribute('start') ?? 1) + [...list.children].indexOf(n)}. ` : '- ';
  return at + text.trim().replace(/\n(?=[^\n])/g, `\n${' '.repeat(at.length)}`) + (n.nextSibling ? '\n' : '');
} });
const escape = back.escape.bind(back);
// An underscore inside a word is no emphasis, and names such as @some_one must stay as they are.
back.escape = (s) => escape(s).replace(/(?<=[\p{L}\p{N}])\\_(?=[\p{L}\p{N}])/gu, '_').replace(/<(?=[a-z/!?])/gi, '\\<').replace(/&(?=#?\w+;)/g, '\\&'); // typed marks stay words, never HTML

export const toHtml = (md: string): string => clean(raw(md));
export const toMarkdown = (html: string): string => back.turndown(clean(html)).replace(/\ufeff/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+$/gm, (s) => (s.length === 2 ? s : '')).trim();

const level = (html: string) => html.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
/** Whether the formatted editor gives this text back unchanged. Pages with HTML, notes, formulas or tick lists stay in Markdown. */
export function keeps(md: string): boolean {
  if (!md.trim()) return true;
  if (/\$\$|\\\(|\\\[|\$[^$\n]*[\\_^][^$\n]*\$|^\s*>\s*\[!|\[\^/m.test(md)) return false;
  const before = raw(md);
  return level(before) === level(raw(toMarkdown(before)));
}
