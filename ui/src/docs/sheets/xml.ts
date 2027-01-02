// A small XML reader that remembers where each element sat in the text, so a part can be changed in
// one place and keep every other character as it was. It reads no DTD and knows only the five
// built-in entities and character numbers, so nothing outside the file is ever asked for.
import { SheetError } from './model';
import { Steps, finish } from './steps';

export interface XNode {
  /** The name as written, with its prefix. */
  name: string;
  /** The name without its prefix. */
  local: string;
  attrs: Record<string, string>;
  kids: (XNode | string)[];
  start: number;
  /** Just after the opening tag. */
  inner: number;
  /** Where the closing tag begins; the same as `end` for an empty element. */
  close: number;
  end: number;
}

const MAX_DEPTH = 256;
const MAX_NODES = 12_000_000;
const broken = () => new SheetError('The file holds XML that is broken.', '呢個檔案入面嘅 XML 壞咗。');

export function decodeXml(bytes: Uint8Array): string {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(wide).decode(bytes);
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export function unescapeXml(text: string): string {
  if (text.indexOf('\r') >= 0) text = text.replace(/\r\n?/g, '\n');
  if (text.indexOf('&') < 0) return text;
  return text.replace(/&([^;&]{0,10});?/g, (all, name: string) => {
    if (all.endsWith(';')) {
      if (Object.prototype.hasOwnProperty.call(NAMED, name)) return NAMED[name];
      const m = /^#(?:x([0-9a-fA-F]+)|(\d+))$/.exec(name);
      const code = m ? parseInt(m[1] ?? m[2], m[1] ? 16 : 10) : -1;
      if (code >= 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    }
    throw new SheetError('The file uses an XML entity of its own, which is not allowed.', '呢個檔案自己定義咗 XML 實體，唔准用。');
  });
}

export const escapeXml = (s: string) =>
  s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"\r]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' })[c]!);

/** ` a="1" b="2"` from an object, leaving out what is undefined. */
export const attrs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).map(([k, v]) => (v === undefined ? '' : ` ${k}="${escapeXml(String(v))}"`)).join('');

const NAME = /[^\s/>=<"']+/y;
const ATTR = /\s*([^\s/>=<"']+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
const TAIL = /\s*(\/?)>/y;

export const parseXml = (text: string, leave?: string): XNode => finish(parsing(text, leave));

export function* parsing(text: string, leave?: string): Steps<XNode> {
  const root: XNode = { name: '', local: '', attrs: {}, kids: [], start: 0, inner: 0, close: text.length, end: text.length };
  const stack = [root];
  let at = 0, nodes = 0;
  const skip = (mark: string, from: number) => {
    const i = text.indexOf(mark, from);
    if (i < 0) throw broken();
    return i + mark.length;
  };
  while (at < text.length) {
    const open = text.indexOf('<', at);
    const stop = open < 0 ? text.length : open;
    if (stop > at && stack.length > 1) stack[stack.length - 1].kids.push(unescapeXml(text.slice(at, stop)));
    if (open < 0) break;
    const next = text[open + 1];
    if (next === '?') at = skip('?>', open + 2);
    else if (next === '!') {
      if (text.startsWith('<!--', open)) at = skip('-->', open + 4);
      else if (text.startsWith('<![CDATA[', open)) {
        at = skip(']]>', open + 9);
        stack[stack.length - 1].kids.push(text.slice(open + 9, at - 3));
      } else throw new SheetError('The file holds an XML document type, which is not allowed.', '呢個檔案入面有 XML 文件類型宣告，唔准用。');
    } else if (next === '/') {
      const node = stack.pop()!;
      at = skip('>', open + 2);
      if (!stack.length || text.slice(open + 2, at - 1).trim() !== node.name) throw broken();
      node.close = open;
      node.end = at;
    } else {
      NAME.lastIndex = open + 1;
      const name = NAME.exec(text)?.[0];
      if (!name) throw broken();
      const own: Record<string, string> = Object.create(null);
      let i = NAME.lastIndex;
      for (;;) {
        ATTR.lastIndex = i;
        const a = ATTR.exec(text);
        if (!a) break;
        own[a[1]] = unescapeXml(a[2] ?? a[3]);
        i = ATTR.lastIndex;
      }
      TAIL.lastIndex = i;
      const tail = TAIL.exec(text);
      if (!tail) throw broken();
      at = TAIL.lastIndex;
      const node: XNode = { name, local: name.slice(name.indexOf(':') + 1), attrs: own, kids: [], start: open, inner: at, close: at, end: at };
      stack[stack.length - 1].kids.push(node);
      if (++nodes > MAX_NODES) throw new SheetError('This file has more parts than can be opened.', '呢個檔案嘅部件太多，開唔到。');
      if (nodes % 1024 === 0) yield;
      if (!tail[1]) {
        if (stack.length >= MAX_DEPTH) throw new SheetError('The XML in this file is nested too deeply.', '呢個檔案嘅 XML 疊得太深。');
        stack.push(node);
        if (node.local === leave) { at = text.lastIndexOf(`</${name}`); if (at < node.inner) throw broken(); }
      }
    }
  }
  if (stack.length !== 1) throw broken();
  return root;
}

export const kids = (n: XNode | undefined, local?: string): XNode[] => (n ? (n.kids.filter((k) => typeof k !== 'string' && (!local || k.local === local)) as XNode[]) : []);
export const kid = (n: XNode | undefined, local: string): XNode | undefined => n?.kids.find((k): k is XNode => typeof k !== 'string' && k.local === local);
export const textOf = (n: XNode | undefined): string => (n ? n.kids.map((k) => (typeof k === 'string' ? k : textOf(k))).join('') : '');
/** An attribute by its name without prefix. */
export const attr = (n: XNode | undefined, local: string): string | undefined => {
  if (!n) return undefined;
  if (n.attrs[local] !== undefined) return n.attrs[local];
  for (const k in n.attrs) if (k.endsWith(`:${local}`)) return n.attrs[k];
  return undefined;
};
export function find(n: XNode | undefined, local: string, out: XNode[] = []): XNode[] {
  for (const k of kids(n)) {
    if (k.local === local) out.push(k);
    else find(k, local, out);
  }
  return out;
}

/** Changes to a text by position: [start, end, replacement]. Positions must not overlap. */
export type Splice = [number, number, string];
export function splice(text: string, edits: Splice[]): string {
  edits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let out = '', at = 0;
  for (const [s, e, put] of edits) {
    out += text.slice(at, s) + put;
    at = e;
  }
  return out + text.slice(at);
}

/** Puts, replaces or (with "") removes one child of an element, keeping the order a schema asks for. */
export function setChild(text: string, parent: XNode, local: string, xml: string, order: string[]): Splice[] {
  const found = kids(parent, local);
  if (found.length) return found.map((n, i): Splice => [n.start, n.end, i ? '' : xml]);
  if (!xml) return [];
  const rank = order.indexOf(local);
  const after = kids(parent).find((k) => order.indexOf(k.local) > rank);
  const at = after ? after.start : parent.close;
  return [[at, at, xml]];
}

/** Adds text at the end of an element, opening it up first if it was written as empty. */
export function append(text: string, node: XNode, xml: string): Splice {
  if (node.close !== node.end) return [node.close, node.close, xml];
  return [node.start, node.end, `${text.slice(node.start, node.end - 2).trimEnd()}>${xml}</${node.name}>`];
}
/** The opening tag with some attributes set or (undefined) removed. */
export function retag(node: XNode, change: Record<string, string | undefined>, empty = false): string {
  const all: Record<string, string | undefined> = { ...node.attrs, ...change };
  return `<${node.name}${attrs(all)}${empty ? '/>' : '>'}`;
}
