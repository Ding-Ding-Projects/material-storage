// HTML that came out of a file is drawn in a frame of its own that may run nothing and load nothing.
import DOMPurify, { type Config } from 'dompurify';

const RULES: Config = {
  ALLOWED_TAGS: ['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 'del', 's', 'sub', 'sup', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'span', 'center', 'font', 'ruby', 'rt', 'rp', '#text'],
  ALLOWED_ATTR: ['src', 'alt', 'title', 'colspan', 'rowspan', 'href', 'start'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
};
let own: ReturnType<typeof DOMPurify> | undefined;
function purifier() {
  if (own) return own;
  own = DOMPurify(window);
  own.addHook('afterSanitizeAttributes', (node) => {
    // A link would take the frame to that address, so it keeps its words and only names where it led.
    if (node.hasAttribute('href')) { node.setAttribute('title', node.getAttribute('href')!.slice(0, 500)); node.removeAttribute('href'); }
    if (node.hasAttribute('src') && !(node.nodeName === 'IMG' && /^data:image\/(png|jpeg|gif|webp|bmp);base64,/i.test(node.getAttribute('src')!))) node.removeAttribute('src');
    if (node.nodeName === 'IMG' && !node.hasAttribute('src')) node.remove();
  });
  return own;
}
export const safeHtml = (dirty: string): string => purifier().sanitize(dirty, RULES) as string;

export interface Colours { color: string; background: string; line: string }
const colour = (v: string, other: string) => (/^[\w\s#(),.%/-]+$/.test(v) && v ? v : other);
/** A whole page for the frame. `body` must have been through safeHtml. */
export const framePage = (body: string, c: Colours): string => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html{color:${colour(c.color, 'CanvasText')};background:${colour(c.background, 'Canvas')}}body{margin:0;padding:24px clamp(16px,5vw,56px);font:15px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{border-collapse:collapse;display:block;overflow-x:auto}td,th{border:1px solid ${colour(c.line, 'GrayText')};padding:4px 10px}pre{white-space:pre-wrap}</style></head><body>${body}</body></html>`;
