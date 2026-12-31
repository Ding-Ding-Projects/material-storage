// Formatted text is cleaned here before the editor gets it, whenever the editor puts something into itself,
// and again when it comes back. TinyMCE 6 has known holes that only version 7 mended (see docs/articles/formatted-text.md),
// so nothing relies on its own cleaning: only the few tags and attributes that Markdown can hold go through.
import DOMPurify, { type Config } from 'dompurify';

const TAGS = ['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'del', 's', 'strike', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];
const RULES: Config = {
  ALLOWED_TAGS: [...TAGS, '#text'], ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'start', 'align'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  ALLOWED_NAMESPACES: ['http://www.w3.org/1999/xhtml'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|[^:]*$)/i,
};
let own: ReturnType<typeof DOMPurify> | undefined;
function purifier() {
  if (own) return own;
  own = DOMPurify(window); // one of its own, so that these rules touch no other place
  own.addHook('afterSanitizeAttributes', (node) => {
    if (node.hasAttribute('class') && !(node.nodeName === 'CODE' && /^language-[\w+#.-]{1,40}$/.test(node.className))) node.removeAttribute('class');
    if (node.hasAttribute('src') && (node.nodeName !== 'IMG' || !/^https?:/i.test(node.getAttribute('src')!.trim()))) node.removeAttribute('src');
    if (node.hasAttribute('href') && node.nodeName !== 'A') node.removeAttribute('href');
    if (node.nodeName === 'IMG' && !node.hasAttribute('src')) node.remove(); // a picture that may not be shown leaves no hole
  });
  return own;
}

/** Only what Markdown can hold. `inEditor` keeps the marks TinyMCE sets on its own empty lines. */
export function clean(dirty: string, inEditor = false): string {
  return purifier().sanitize(dirty, inEditor ? { ...RULES, ADD_ATTR: ['data-mce-bogus'] } : RULES) as string;
}
