// A small XML reader and writer that keeps what it read. Writing back a tree that nobody changed
// gives the very same text, so an edit to one box leaves the rest of its part as it was.
// Files are not trusted: a document type, and with it every entity of its own, is refused.
import { fail } from './model';

export interface Attr { n: string; c: string; v: string }
/** The attributes are changed only by `setAttr` and `carry`, as the open mark that was read has to be written again then. */
export interface El { name: string; tag: string; attrs: readonly Attr[]; kids: XNode[]; open: string | null; close: string | null }
export interface Txt { text: string; raw: string | null }
export interface Other { other: string }
export type XNode = El | Txt | Other;
export interface Doc { kids: XNode[]; root: El }

export const MAX_XML = 30_000_000;
const MAX_DEPTH = 120;
const MAX_NODES = 600_000;

const OOXML = 'http://schemas.openxmlformats.org/';
const STRICT = 'http://purl.oclc.org/ooxml/';
const ODF = 'urn:oasis:names:tc:opendocument:xmlns:';
/** Namespace to the prefix the rest of the code uses, whatever the file calls it. */
const PREFIX: Record<string, string> = {
  [`${OOXML}presentationml/2006/main`]: 'p', [`${STRICT}presentationml/main`]: 'p',
  [`${OOXML}drawingml/2006/main`]: 'a', [`${STRICT}drawingml/main`]: 'a',
  [`${OOXML}officeDocument/2006/relationships`]: 'r', [`${STRICT}officeDocument/relationships`]: 'r',
  [`${OOXML}markup-compatibility/2006`]: 'mc', [`${OOXML}drawingml/2006/chart`]: 'c', [`${OOXML}drawingml/2006/diagram`]: 'dgm',
  'http://schemas.microsoft.com/office/powerpoint/2010/main': 'p14',
  [`${OOXML}package/2006/relationships`]: '', [`${OOXML}package/2006/content-types`]: '',
  [`${ODF}office:1.0`]: 'office', [`${ODF}style:1.0`]: 'style', [`${ODF}text:1.0`]: 'text', [`${ODF}table:1.0`]: 'table',
  [`${ODF}drawing:1.0`]: 'draw', [`${ODF}presentation:1.0`]: 'presentation', [`${ODF}xsl-fo-compatible:1.0`]: 'fo',
  [`${ODF}svg-compatible:1.0`]: 'svg', [`${ODF}animation:1.0`]: 'anim', [`${ODF}smil-compatible:1.0`]: 'smil', [`${ODF}form:1.0`]: 'form', [`${ODF}manifest:1.0`]: 'manifest', 'http://www.w3.org/1999/xlink': 'xlink',
};

export const isEl = (n: XNode): n is El => 'kids' in n;
const bad = (en: string, yue: string) => fail(`A part of this file is damaged or unsafe: ${en}.`, `呢個檔案有部分壞咗或者唔安全：${yue}。`);

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&([^;&]{0,12});?/g, (all, name: string) => {
    if (!all.endsWith(';')) throw bad('a mark that is not finished', '有個記號未寫完');
    if (Object.prototype.hasOwnProperty.call(NAMED, name)) return NAMED[name];
    const m = /^#(?:x([0-9a-fA-F]{1,6})|(\d{1,7}))$/.exec(name);
    const code = m ? parseInt(m[1] ?? m[2], m[1] ? 16 : 10) : -1;
    if (code < 0 || code > 0x10ffff) throw bad('it names an entity of its own', '佢用咗自己定義嘅實體');
    return String.fromCodePoint(code);
  });
}
// XML cannot hold these at all, not even escaped.
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
export const escapeText = (s: string) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
export const escapeAttr = (s: string) => escapeText(s).replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');

export function parseXml(source: string): Doc {
  if (source.length > MAX_XML) throw bad('it is too large', '佢太大');
  const top: XNode[] = [];
  // One table of prefixes for the whole part: what an element declares is taken back when it ends,
  // so the work grows with the declarations and not with declarations times elements.
  type Before = [string, string | undefined][];
  const stack: { el: El; before: Before }[] = [];
  const ns = new Map<string, string>([['xml', 'http://www.w3.org/XML/1998/namespace']]);
  const restore = (before: Before) => { for (let i = before.length - 1; i >= 0; i--) { const [p, uri] = before[i]; if (uri === undefined) ns.delete(p); else ns.set(p, uri); } };
  let root: El | undefined;
  let count = 0;
  const add = (n: XNode) => { if (++count > MAX_NODES) throw bad('it holds too many parts', '佢入面嘅部分太多'); (stack.length ? stack[stack.length - 1].el.kids : top).push(n); };
  const until = (mark: string, from: number) => { const e = source.indexOf(mark, from); if (e < 0) throw bad('it ends too early', '佢未完就斷咗'); return e + mark.length; };
  const canon = (name: string, attribute: boolean) => {
    const colon = name.indexOf(':');
    if (attribute && colon < 0) return name;
    const prefix = colon < 0 ? '' : name.slice(0, colon);
    const uri = ns.get(prefix) ?? '';
    const known = Object.hasOwn(PREFIX, uri) ? PREFIX[uri] : undefined;
    if (known === undefined) return name;
    return known ? `${known}:${name.slice(colon + 1)}` : name.slice(colon + 1);
  };
  const tagName = /[^\s/>"'<=]+/y;
  const attr = /\s+([^\s=/>"'<]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  const tail = /\s*(\/?)>/y;
  let at = 0;
  while (at < source.length) {
    if (source[at] !== '<') {
      let end = source.indexOf('<', at);
      if (end < 0) end = source.length;
      const raw = source.slice(at, end);
      add({ text: decode(raw), raw });
      at = end;
    } else if (source.startsWith('<!--', at)) { const e = until('-->', at + 4); add({ other: source.slice(at, e) }); at = e; }
    else if (source.startsWith('<![CDATA[', at)) { const e = until(']]>', at + 9); add({ text: source.slice(at + 9, e - 3), raw: source.slice(at, e) }); at = e; }
    else if (source.startsWith('<?', at)) { const e = until('?>', at + 2); add({ other: source.slice(at, e) }); at = e; }
    else if (source.startsWith('<!', at)) throw bad('it declares a document type', '佢宣告咗文件類型');
    else if (source[at + 1] === '/') {
      const e = until('>', at);
      const open = stack.pop();
      if (!open || source.slice(at + 2, e - 1).trim() !== open.el.name) throw bad('its marks do not pair up', '啲記號唔成對');
      open.el.close = source.slice(at, e);
      restore(open.before);
      at = e;
    } else {
      tagName.lastIndex = at + 1;
      const name = tagName.exec(source)?.[0];
      if (!name) throw bad('a mark has no name', '有個記號冇名');
      let i = at + 1 + name.length;
      const attrs: Attr[] = [];
      const seen = new Set<string>();
      for (attr.lastIndex = i; ; attr.lastIndex = i) {
        const m = attr.exec(source);
        if (!m) break;
        if (seen.has(m[1]) || seen.size > 500) throw bad('a mark repeats itself', '有個記號重複');
        seen.add(m[1]);
        attrs.push({ n: m[1], c: m[1], v: decode(m[2] ?? m[3]) });
        i = attr.lastIndex;
      }
      const before: Before = [];
      for (const a of attrs) if (a.n === 'xmlns' || a.n.startsWith('xmlns:')) { const p = a.n === 'xmlns' ? '' : a.n.slice(6); before.push([p, ns.get(p)]); ns.set(p, a.v); }
      for (const a of attrs) if (!a.n.startsWith('xmlns')) a.c = canon(a.n, true);
      tail.lastIndex = i;
      const t = tail.exec(source);
      if (!t) throw bad('a mark is not closed', '有個記號冇收尾');
      const el: El = { name, tag: canon(name, false), attrs, kids: [], open: source.slice(at, tail.lastIndex), close: null };
      if (!stack.length) { if (root) throw bad('it has two roots', '佢有兩個根'); root = el; }
      add(el);
      if (!t[1]) { if (stack.length >= MAX_DEPTH) throw bad('it is nested too deeply', '佢一層套一層，太深'); stack.push({ el, before }); } else restore(before);
      at = tail.lastIndex;
    }
  }
  if (stack.length || !root) throw bad('it ends too early', '佢未完就斷咗');
  return { kids: top, root };
}

function write(n: XNode, out: string[]): void {
  if (!isEl(n)) { out.push('other' in n ? n.other : n.raw ?? escapeText(n.text)); return; }
  const selfClosed = n.open?.endsWith('/>') ?? false;
  let open = n.open;
  if (open === null || (selfClosed && n.kids.length)) open = `<${n.name}${n.attrs.map((a) => ` ${a.n}="${escapeAttr(a.v)}"`).join('')}${n.kids.length ? '>' : '/>'}`;
  out.push(open);
  if (open.endsWith('/>')) return;
  for (const k of n.kids) write(k, out);
  out.push(n.close ?? `</${n.name}>`);
}
export const writeXml = (doc: Doc): string => { const out: string[] = []; for (const k of doc.kids) write(k, out); return out.join(''); };

/** New elements from markup of our own, written with the prefixes above. */
export function frag(markup: string): El[] {
  const spaces = Object.entries(PREFIX).filter(([uri, p]) => p && !uri.startsWith(STRICT)).map(([uri, p]) => `xmlns:${p}="${uri}"`).join(' ');
  const made = parseXml(`<x ${spaces}>${markup}</x>`).root.kids.filter(isEl);
  return made;
}
export const el = (markup: string): El => frag(markup)[0];

/** Make sure the root names every prefix that new elements may use. */
export function declare(doc: Doc, ...prefixes: string[]): void {
  for (const p of prefixes) {
    if (doc.root.attrs.some((a) => a.n === `xmlns:${p}`)) continue;
    const uri = Object.entries(PREFIX).find(([u, x]) => x === p && !u.startsWith(STRICT))?.[0];
    if (uri) setAttr(doc.root, `xmlns:${p}`, uri);
  }
}

/** The long lists of attributes by name, so one that many lines ask about is not searched each time. */
const indexed = new WeakMap<readonly Attr[], Map<string, string>>();
export function attrOf(e: El | undefined, name: string): string | undefined {
  if (!e) return undefined;
  if (e.attrs.length <= 12) return e.attrs.find((a) => a.c === name)?.v;
  let known = indexed.get(e.attrs);
  // Backwards, so the first of two with one name is the one kept.
  if (!known) indexed.set(e.attrs, (known = new Map([...e.attrs].reverse().map((a) => [a.c, a.v]))));
  return known.get(name);
}
export function setAttr(e: El, name: string, value: string | undefined): void {
  const i = e.attrs.findIndex((a) => a.c === name);
  if (value === undefined ? i < 0 : i >= 0 && e.attrs[i].v === value) return;
  const attrs = e.attrs as Attr[];
  if (value === undefined) attrs.splice(i, 1); else if (i < 0) attrs.push({ n: name, c: name, v: value }); else attrs[i] = { ...attrs[i], v: value };
  rewrite(e);
}
/** Give an element attributes that another one had, by the names they had there. */
export function carry(e: El, attrs: readonly Attr[]): void {
  if (!attrs.length) return;
  for (const a of attrs) (e.attrs as Attr[]).push({ ...a });
  rewrite(e);
}
/** The open mark has to be written again; a closed one stays closed. */
function rewrite(e: El): void { indexed.delete(e.attrs); e.open = null; }
export const elements = (e: El | undefined): El[] => e?.kids.filter(isEl) ?? [];
export const child = (e: El | undefined, tag: string): El | undefined => e?.kids.find((k): k is El => isEl(k) && k.tag === tag);
export const children = (e: El | undefined, tag: string): El[] => elements(e).filter((k) => k.tag === tag);
export const path = (e: El | undefined, ...tags: string[]): El | undefined => tags.reduce<El | undefined>((n, t) => child(n, t), e);
export function all(e: El | undefined, tag: string, found: El[] = []): El[] {
  for (const k of elements(e)) { if (k.tag === tag) found.push(k); else all(k, tag, found); }
  return found;
}
/** About as many characters as a node is written with, found once for each one asked about. */
const tags = new WeakMap<El, number>(), wholes = new WeakMap<El, number>();
export function weighTag(e: El): number {
  let total = tags.get(e);
  if (total === undefined) tags.set(e, (total = e.attrs.reduce((sum, a) => sum + a.n.length + a.v.length + 4, 2 * e.name.length + 5)));
  return total;
}
export function weigh(n: XNode): number {
  if (!isEl(n)) return 'other' in n ? n.other.length : n.text.length;
  let total = wholes.get(n);
  if (total === undefined) wholes.set(n, (total = n.kids.reduce((sum, k) => sum + weigh(k), weighTag(n))));
  return total;
}
export const textOf = (n: XNode): string => (isEl(n) ? n.kids.map(textOf).join('') : 'other' in n ? '' : n.text);
export const copy = <T extends XNode>(n: T): T => (isEl(n) ? { ...n, attrs: n.attrs.map((a) => ({ ...a })), kids: n.kids.map(copy) } : { ...n }) as T;
export function remove(parent: El, node: XNode): void { const i = parent.kids.indexOf(node); if (i >= 0) parent.kids.splice(i, 1); }
export function find(e: El, test: (x: El) => boolean): El | undefined {
  for (const k of elements(e)) { if (test(k)) return k; const inner = find(k, test); if (inner) return inner; }
  return undefined;
}
