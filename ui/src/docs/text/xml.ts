// XML read for editing: every element knows where it begins and ends in the text, so whatever is not changed can be
// copied instead of written again. No DTD, no entities of its own, nothing is ever fetched.
import { damaged, DocError, LIMITS, tooBig } from './limits';

export interface El { name: string; at: Record<string, string>; start: number; open: number; close: number; end: number; kids: El[] }

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e: string) => {
  const n = e[0] === '#' ? (e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NaN;
  const c = e[0] === '#' ? (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : undefined) : NAMED[e];
  if (c === undefined) throw damaged(`it uses an entity that is not allowed (&${e};)`);
  return c;
});
export const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);

const noDtd = () => new DocError('This document is refused because its XML declares a document type, which can be used to read other files.', '呢份文件唔開得：入面嘅 XML 有文件類型宣告，可以用嚟偷讀其他檔案。');

/** The text of a part that is going to be read. A part that is only carried along is checked by `guard`. */
export function xmlText(data: Uint8Array, name: string): string {
  if (data.length > LIMITS.xml) throw tooBig(name);
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data); }
  catch { throw damaged(`${name} is not UTF-8 text`); }
}
/** Refuses a part that declares entities, whether or not this editor reads it: another program will. */
export function guard(data: Uint8Array) {
  const wide = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : '';
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/.test(new TextDecoder(wide || 'latin1').decode(data))) throw noDtd();
}

const TAG = /<([^\s/>!?<]+)/y, ATTR = /\s+([^\s=/><]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y, SHUT = /\s*(\/?)>/y;

export function parseXml(s: string, what: string): El {
  if (s.length > LIMITS.xml) throw tooBig(what);
  const root: El = { name: '', at: {}, start: 0, open: 0, close: s.length, end: s.length, kids: [] };
  const stack = [root];
  let count = 0;
  const skip = (from: number, until: string) => { const i = s.indexOf(until, from); if (i < 0) throw damaged(`${what} ends too early`); return i + until.length; };
  for (let at = s.indexOf('<'); at >= 0; at = s.indexOf('<', at)) {
    if (s.startsWith('<!--', at)) { at = skip(at + 4, '-->'); continue; }
    if (s.startsWith('<![CDATA[', at)) { at = skip(at + 9, ']]>'); continue; }
    if (s.startsWith('<?', at)) { at = skip(at + 2, '?>'); continue; }
    if (s.startsWith('<!', at)) throw noDtd();
    if (s[at + 1] === '/') {
      const end = skip(at + 2, '>'), name = s.slice(at + 2, end - 1).trim(), el = stack.pop()!;
      if (el === root || el.name !== name) throw damaged(`${what} has tags that do not match`);
      el.close = at; el.end = end; at = end;
      continue;
    }
    TAG.lastIndex = at;
    const tag = TAG.exec(s);
    if (!tag) throw damaged(`${what} is not well formed`);
    const el: El = { name: tag[1], at: Object.create(null), start: at, open: 0, close: 0, end: 0, kids: [] };
    let i = TAG.lastIndex;
    for (;;) { ATTR.lastIndex = i; const a = ATTR.exec(s); if (!a) break; el.at[a[1]] = decode(a[2] ?? a[3]); i = ATTR.lastIndex; }
    SHUT.lastIndex = i;
    const shut = SHUT.exec(s);
    if (!shut) throw damaged(`${what} is not well formed`);
    el.open = at = SHUT.lastIndex;
    if (++count > LIMITS.elements) throw tooBig(`the number of elements in ${what}`);
    stack[stack.length - 1].kids.push(el);
    if (shut[1]) { el.close = el.end = el.open; continue; }
    if (stack.length > LIMITS.depth) throw tooBig(`how deeply ${what} is nested`);
    stack.push(el);
  }
  if (stack.length !== 1 || root.kids.length !== 1) throw damaged(`${what} is not one complete document`);
  return root.kids[0];
}

export const slice = (s: string, e: El) => s.slice(e.start, e.end);
export const kid = (e: El | undefined, name: string) => e?.kids.find((k) => k.name === name);
export function every(e: El, name: string, out: El[] = []): El[] { for (const k of e.kids) { if (k.name === name) out.push(k); every(k, name, out); } return out; }
export const deep = (e: El, name: string) => every(e, name)[0];
/** The words between an element's tags, in order with its child elements. */
export function pieces(s: string, e: El): (string | El)[] {
  const out: (string | El)[] = [];
  let at = e.open;
  const words = (to: number) => {
    const raw = s.slice(at, to);
    if (raw) out.push(raw.split(/(<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>)/).map((p, i) => (i % 2 ? (p.startsWith('<![') ? p.slice(9, -3) : '') : decode(p))).join(''));
  };
  for (const k of e.kids) { words(k.start); out.push(k); at = k.end; }
  words(e.close);
  return out;
}
export const textOf = (s: string, e: El): string => pieces(s, e).map((p) => (typeof p === 'string' ? p : textOf(s, p))).join('');

/** Adds name spaces that new elements need to the root, where the document does not have them yet. */
export function declare(s: string, spaces: Record<string, string>): string {
  const root = parseXml(s, 'a part');
  const add = Object.entries(spaces).filter(([p]) => !(`xmlns:${p}` in root.at)).map(([p, u]) => ` xmlns:${p}="${u}"`).join('');
  if (!add) return s;
  const gt = s[root.open - 2] === '/' ? root.open - 2 : root.open - 1;
  return s.slice(0, gt) + add + s.slice(gt);
}
/** Puts `add` just inside the closing tag of the root. */
export function append(s: string, add: string): string {
  const root = parseXml(s, 'a part');
  if (root.close === root.end) return `${s.slice(0, root.open - 2)}>${add}</${root.name}>${s.slice(root.end)}`;
  return s.slice(0, root.close) + add + s.slice(root.close);
}
