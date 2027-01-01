// XML read for editing: every element knows where it begins and ends in the text, so whatever is not changed can be
// copied instead of written again. No DTD, no entities of its own, nothing is ever fetched.
import { damaged, DocError, LIMITS, tooBig } from './limits';

export interface El { name: string; at: Record<string, string>; start: number; open: number; close: number; end: number; kids: El[] }

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
/** A part's name, or for text made here an English and a Cantonese name for it. */
export type What = string | [string, string];
const named = (w: What) => (typeof w === 'string' ? [w, w] : w);

export const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (_, e: string) => {
  const n = e[0] === '#' ? (e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NaN;
  const c = e[0] === '#' ? (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : undefined) : Object.hasOwn(NAMED, e) ? NAMED[e] : undefined;
  if (c === undefined) throw damaged(`it uses an entity that is not allowed (&${e};)`, `用咗唔准用嘅實體（&${e};）`);
  return c;
});
export const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[c]};`);

const noDtd = () => new DocError('This document is refused because its XML declares a document type, which can be used to read other files.', '呢份文件唔開得：入面嘅 XML 有文件類型宣告，可以用嚟偷讀其他檔案。');

/** The text of a part that is going to be read. A part that is only carried along is checked by `guard`. */
export function xmlText(data: Uint8Array, name: string): string {
  if (data.length > LIMITS.xml) throw tooBig(name, name);
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data); }
  catch { throw damaged(`${name} is not UTF-8 text`, `${name} 唔係 UTF-8 文字`); }
}
/** Refuses a part that declares entities, whether or not this editor reads it: another program will. */
export function guard(data: Uint8Array) {
  const wide = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : '';
  const text = new TextDecoder(wide || 'latin1').decode(data);
  if (text.includes('<!ENTITY')) throw noDtd();
  // A subset in square brackets, before the declaration closes. Each stretch is looked at once.
  const run = /[^\[>]*/y;
  for (let at = text.indexOf('<!DOCTYPE'); at >= 0; at = text.indexOf('<!DOCTYPE', run.lastIndex)) {
    run.lastIndex = at + 9;
    run.test(text);
    if (text[run.lastIndex] === '[') throw noDtd();
  }
}

const TAG = /<([^\s/>!?<]+)/y, ATTR = /\s+([^\s=/><]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y, SHUT = /\s*(\/?)>/y;

export function parseXml(s: string, what: What): El {
  const [en, yue] = named(what);
  if (s.length > LIMITS.xml) throw tooBig(en, yue);
  const root: El = { name: '', at: {}, start: 0, open: 0, close: s.length, end: s.length, kids: [] };
  const stack = [root];
  let count = 0;
  const skip = (from: number, until: string) => { const i = s.indexOf(until, from); if (i < 0) throw damaged(`${en} ends too early`, `${yue} 未完就斷咗`); return i + until.length; };
  for (let at = s.indexOf('<'); at >= 0; at = s.indexOf('<', at)) {
    if (s.startsWith('<!--', at)) { at = skip(at + 4, '-->'); continue; }
    if (s.startsWith('<![CDATA[', at)) { at = skip(at + 9, ']]>'); continue; }
    if (s.startsWith('<?', at)) { at = skip(at + 2, '?>'); continue; }
    if (s.startsWith('<!', at)) throw noDtd();
    if (s[at + 1] === '/') {
      const end = skip(at + 2, '>'), name = s.slice(at + 2, end - 1).trim(), el = stack.pop()!;
      if (el === root || el.name !== name) throw damaged(`${en} has tags that do not match`, `${yue} 嘅標籤唔配對`);
      el.close = at; el.end = end; at = end;
      continue;
    }
    TAG.lastIndex = at;
    const tag = TAG.exec(s);
    if (!tag) throw damaged(`${en} is not well formed`, `${yue} 嘅格式唔啱`);
    const el: El = { name: tag[1], at: Object.create(null), start: at, open: 0, close: 0, end: 0, kids: [] };
    let i = TAG.lastIndex;
    for (;;) { ATTR.lastIndex = i; const a = ATTR.exec(s); if (!a) break; el.at[a[1]] = decode(a[2] ?? a[3]); i = ATTR.lastIndex; }
    SHUT.lastIndex = i;
    const shut = SHUT.exec(s);
    if (!shut) throw damaged(`${en} is not well formed`, `${yue} 嘅格式唔啱`);
    el.open = at = SHUT.lastIndex;
    if (++count > LIMITS.elements) throw tooBig(`the number of elements in ${en}`, `${yue} 入面嘅元素數目`);
    stack[stack.length - 1].kids.push(el);
    if (shut[1]) { el.close = el.end = el.open; continue; }
    if (stack.length > LIMITS.depth) throw tooBig(`how deeply ${en} is nested`, `${yue} 嘅巢狀層數`);
    stack.push(el);
  }
  if (stack.length !== 1 || root.kids.length !== 1) throw damaged(`${en} is not one complete document`, `${yue} 唔係一份完整文件`);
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

/** An opening tag written again with other attributes. */
/** `text` without the `end` signs it closes with. (A pattern for this takes time by the square of a long run of them.) */
export const ended = (text: string, end: string) => { let n = text.length; while (n && text[n - 1] === end) n--; return text.slice(0, n); };
/** Stands for the end of a paragraph or row while the words of a kept part are gathered. */
export const LINE = '\u0001';
/** The gathered words, line by line. The end of the last paragraph opens no new line. */
export const lined = (text: string) => ended(text, LINE).replaceAll(LINE, '\n');
export const openTagOf = (name: string, at: Record<string, string>, shut: boolean) => `<${name}${Object.entries(at).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}${shut ? '/>' : '>'}`;
/** Writes some elements of a small piece of XML again. `change` gives the new text of one, or nothing to leave it. */
export function rewrite(xml: string, change: (e: El) => string | undefined): string {
  let out = '', at = 0;
  const walk = (e: El) => {
    const now = change(e);
    if (now === undefined) return e.kids.forEach(walk);
    out += xml.slice(at, e.start) + now;
    at = e.end;
  };
  walk(parseXml(xml, ['a picture', '一張圖片']));
  return out + xml.slice(at);
}
/** Adds name spaces that new elements need to the root, where the document does not have them yet. */
export function declare(s: string, spaces: Record<string, string>): string {
  const root = parseXml(s, ['a part', '一個部分']);
  const add = Object.entries(spaces).filter(([p]) => !(`xmlns:${p}` in root.at)).map(([p, u]) => ` xmlns:${p}="${u}"`).join('');
  if (!add) return s;
  const gt = s[root.open - 2] === '/' ? root.open - 2 : root.open - 1;
  return s.slice(0, gt) + add + s.slice(gt);
}
/** Puts `add` just inside the closing tag of the root. */
export function append(s: string, add: string): string {
  const root = parseXml(s, ['a part', '一個部分']);
  if (root.close === root.end) return `${s.slice(0, root.open - 2)}>${add}</${root.name}>${s.slice(root.end)}`;
  return s.slice(0, root.close) + add + s.slice(root.close);
}
