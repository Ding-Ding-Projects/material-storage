// OpenDocument text. The same rule as for Word: only changed blocks of content.xml are written again.
import { Align, Block, Cell, DocModel, Inline, Level, Look, Numbers, Paragraph, Picture, Row, Table, print, safeLink, sealed, tableWidth, unchanged } from './model';
import { damaged, DocError, LIMITS, tooBig } from './limits';
import { Wrap, wrapped } from './wraps';
import { part, readZip, writeZip, Zip } from './zip';
import { declare, El, esc, guard, kid, openTagOf, parseXml, pieces, slice, textOf, xmlText, ended, lined, LINE } from './xml';
import { EXT, sniff } from './picture';
import { odfNumber } from './numerals';

const oasis = (n: string) => `urn:oasis:names:tc:opendocument:xmlns:${n}`;
const SPACES = {
  style: oasis('style:1.0'), text: oasis('text:1.0'), table: oasis('table:1.0'), draw: oasis('drawing:1.0'),
  fo: oasis('xsl-fo-compatible:1.0'), svg: oasis('svg-compatible:1.0'), xlink: 'http://www.w3.org/1999/xlink',
};

type Props = Record<string, string>;
/** An automatic style as it was read. `el` points into the text of the content. */
interface Style { el: El; master?: string; parent: string; text: Props; para: Props }
interface Common { master?: string; parent: string }
interface Unit { src: string; before: string; ids: number[]; style: string }
interface Source { zip: Zip; text: string; head: string; tail: string; auto: Map<string, Style>; common: Map<string, Common>; masters: Map<string, string | undefined>; lists: Map<string, Level[]>; chains: Map<string, string>; units: Unit[]; hrefs: Set<string>; spaces: number; slots: number; repeated: number }

/** A span or link around a piece of text. `under` is how many spans stood outside a link. */
interface Span { key: number; name: string; open: string }
interface LinkTag { key: number; href: string; open: string; at: Record<string, string>; under: number }

/** A paragraph style and a text style may share a name. */
const autoOf = (s: Source, family: 'paragraph' | 'text', name: string) => s.auto.get(`${family}:${name}`);

/** The page style a paragraph style starts, its own or one it takes from the style it is made from. */
function masterOf(s: Source, name: string): string | undefined {
  const walked: string[] = [], met = new Set<string>();
  let at = name, found: string | undefined;
  while (at && !met.has(at)) {
    if (s.masters.has(at)) { found = s.masters.get(at); break; }
    met.add(at);
    walked.push(at);
    const style: Common | undefined = autoOf(s, 'paragraph', at) ?? s.common.get(at);
    if (style?.master !== undefined) { found = style.master; break; }
    at = style?.parent ?? '';
  }
  for (const n of walked) s.masters.set(n, found);
  return found;
}

export function openOdt(bytes: Uint8Array, name: string, zip = readZip(bytes)): DocModel {
  for (const e of zip.entries) if (/\.(xml|rdf)$/i.test(e.name)) guard(e.data);
  const manifest = part(zip, 'META-INF/manifest.xml');
  if (manifest && /encryption-data/.test(new TextDecoder().decode(manifest))) throw new DocError('This document is locked with a password, so it cannot be opened.', '呢份文件有密碼鎖住，開唔到。');
  const data = part(zip, 'content.xml');
  if (!data) throw damaged('it has no main text', '冇正文');
  const text = xmlText(data, 'content.xml'), root = parseXml(text, 'content.xml');
  const body = kid(kid(root, 'office:body'), 'office:text');
  if (!body) throw new DocError('This OpenDocument file is not a text document.', '呢個 OpenDocument 檔唔係文字文件。');
  const source: Source = { zip, text, head: '', tail: '', auto: new Map(), common: new Map(), masters: new Map(), lists: new Map(), chains: new Map(), units: [], hrefs: new Set(), spaces: 0, slots: 0, repeated: 0 };
  const lists = (e: El | undefined) => { for (const l of e?.kids ?? []) if (l.name === 'text:list-style') source.lists.set(l.at['style:name'], levelsOf(l)); };
  const sheet = part(zip, 'styles.xml');
  if (sheet) {
    const top = parseXml(xmlText(sheet, 'styles.xml'), 'styles.xml');
    for (const s of kid(top, 'office:styles')?.kids ?? []) if (s.name === 'style:style') source.common.set(s.at['style:name'], { master: s.at['style:master-page-name'], parent: s.at['style:parent-style-name'] ?? '' });
    lists(kid(top, 'office:styles'));
    lists(kid(top, 'office:automatic-styles'));
  }
  const autos = kid(root, 'office:automatic-styles');
  for (const s of autos?.kids ?? []) if (s.name === 'style:style') source.auto.set(`${s.at['style:family']}:${s.at['style:name']}`, { el: s, master: s.at['style:master-page-name'], parent: s.at['style:parent-style-name'] ?? '', text: { ...kid(s, 'style:text-properties')?.at }, para: { ...kid(s, 'style:paragraph-properties')?.at } });
  lists(autos);
  const model: DocModel = { kind: 'odt', name, blocks: [], notes: notes(zip, text), nextId: 1, source };
  let at = body.open;
  for (const e of body.kids) {
    const before = text.slice(at, e.start);
    at = e.end;
    const items: Block[] = [];
    if (e.name === 'text:list' && flatten(model, text, e, 0, e.at['text:style-name'] ?? '', [], items, chainOf(source, e))) {
      const unit = source.units.length;
      source.units.push({ src: slice(text, e), before, ids: items.map((b) => b.id), style: e.at['text:style-name'] ?? '' });
      for (const b of items) b.keep!.unit = unit;
      for (const b of items) model.blocks.push(b);
    } else model.blocks.push(block(model, text, e, before));
  }
  source.head = text.slice(0, body.open);
  source.tail = text.slice(at);
  return model;
}

function notes(zip: Zip, content: string): string[] {
  const out: string[] = [];
  const say = (re: RegExp, en: string, yue: string) => { const names = zip.entries.filter((e) => re.test(e.name)).map((e) => e.name); if (names.length) out.push(new DocError(`${en}: ${names.join(', ')}`, `${yue}：${names.join('、')}`).message); };
  say(/^(Basic|Scripts)\/.*[^/]$/i, 'This document has macros. They are kept and never run', '呢份文件有巨集。會原封保留，永遠唔會執行');
  say(/^Object[^/]*\/content\.xml$/i, 'Embedded objects are kept and never opened', '嵌入物件會保留，唔會打開');
  if (/<draw:image[^<>]*xlink:href="[a-z]+:/i.test(content)) out.push(new DocError('Pictures kept elsewhere are never loaded.', '放喺其他地方嘅圖片唔會載入。').message);
  return out;
}

const openTag = (s: string, e: El) => s.slice(e.start, e.open).replace(/\/>$/, '>');

/** The levels of a list style. A level may show the numbers of the levels above it in front of its own. */
function levelsOf(style: El): Level[] {
  const out: Level[] = [];
  for (const v of style.kids) {
    const i = Number(v.at['text:level']) - 1;
    if (!(i >= 0 && i < 9)) continue;
    if (v.name !== 'text:list-level-style-number') { out[i] = { as: 'blt', text: (v.at['text:bullet-char'] ?? '').slice(0, 8), start: 1 }; continue; }
    const shows = Math.min(i + 1, Math.max(1, Math.floor(Number(v.at['text:display-levels'] ?? 1)) || 1));
    const numbers = Array.from({ length: shows }, (_, k) => `%${i + 2 - shows + k}`).join('.');
    const words = (name: string) => (v.at[name] ?? '').slice(0, LIMITS.font);
    out[i] = { as: odfNumber(v.at['style:num-format'] ?? ''), text: `${words('style:num-prefix')}${numbers}${words('style:num-suffix')}`, start: Math.min(32767, Math.max(0, Math.floor(Number(v.at['text:start-value'] ?? 1)) || 0)) };
  }
  return out;
}
/**
 * Which count a list belongs to: its own, unless it says it carries on another one. Lists are met in reading order.
 * Under `style <name>` and `id <id>` the counts met so far are remembered.
 */
function chainOf(src: Source, list: El): string {
  const style = list.at['text:style-name'] ?? '', on = list.at['text:continue-list'];
  const chain = (on ? src.chains.get(`id ${on}`) : list.at['text:continue-numbering'] === 'true' ? src.chains.get(`style ${style}`) : undefined) ?? `list ${list.start}`;
  src.chains.set(`style ${style}`, chain);
  if (list.at['xml:id']) src.chains.set(`id ${list.at['xml:id']}`, chain);
  return chain;
}
/** One frozen record for each count and style, shared by its paragraphs. */
const records = new WeakMap<Level[], Map<string, Numbers>>();
function numbersOf(src: Source, chain: string, style: string, levels: Level[]): Numbers {
  let of = records.get(levels);
  if (!of) records.set(levels, (of = new Map()));
  let held = of.get(chain);
  if (!held) of.set(chain, (held = Object.freeze({ key: chain, levels })));
  return held;
}

/** A list becomes its paragraphs, each with its level. False when it holds something that is not a list item. */
function flatten(model: DocModel, s: string, list: El, level: number, style: string, above: string[], out: Block[], chain: string): boolean {
  if (list.at['text:style-name']) style = list.at['text:style-name'];
  const lists = [...above, openTag(s, list)];
  return list.kids.every((item) => {
    if (item.name !== 'text:list-item') return false;
    let inside = false;
    return item.kids.every((k) => {
      // Only the first paragraph of an item begins it; the others carry it on.
      const cont = inside;
      inside = true;
      if (k.name === 'text:list') return flatten(model, s, k, level + 1, style, lists, out, chain);
      if (long(style) || (k.name !== 'text:p' && k.name !== 'text:h') || !usable(source(model), k)) return false;
      const p = paragraphOf(model, s, k, '');
      const levels = source(model).lists.get(style);
      p.list = { level, kind: (levels?.[level]?.as ?? 'blt') === 'blt' ? 'bullet' : 'number' };
      if (levels) p.keep!.num = numbersOf(source(model), chain, style, levels);
      const start = Number(item.at['text:start-value']);
      if (!cont && start >= 0) p.keep!.start = Math.min(32767, Math.floor(start));
      Object.assign(p.keep!, { lists, cont, item: cont ? undefined : openTag(s, item) });
      p.keep!.was.list = { ...p.list };
      out.push(sealed(p));
      return true;
    });
  });
}
const source = (m: DocModel) => m.source as Source;

/**
 * The words a kept part shows, line by line. The patterns an index is built from are not on the page. `line` says
 * that spaces between words count here, and not only the layout of the file.
 */
function saidOf(src: Source, s: string, e: El, line = false): string {
  if (e.name === 'text:tracked-changes' || (e.name.startsWith('text:') && e.name.endsWith('-source'))) return '';
  if (e.name === 'text:tab') return '\t';
  if (e.name === 'text:line-break') return '\n';
  if (e.name === 'text:s') {
    const n = Math.min(1000, Math.max(1, Math.floor(Number(e.at['text:c'] ?? 1)) || 1));
    if ((src.spaces += n) > LIMITS.spaces) throw tooBig('the number of spaces asked for', '要求嘅空格數目');
    return ' '.repeat(n);
  }
  const paragraph = e.name === 'text:p' || e.name === 'text:h';
  const inside = pieces(s, e).map((p) => {
    if (typeof p !== 'string') return saidOf(src, s, p, line || paragraph);
    const t = p.replace(/[ \t\r\n]+/g, ' ');
    return line || paragraph || t !== ' ' ? t : '';
  }).join('');
  if (paragraph) return `${inside}${LINE}`;
  if (e.name === 'text:list-item' && inside) return `• ${inside}`;
  if (e.name === 'table:table-cell') return `${ended(inside, LINE)}\t`;
  if (e.name === 'table:table-row') return `${ended(inside, '\t')}${LINE}`;
  return inside;
}

function block(model: DocModel, s: string, e: El, before: string, depth = 0): Block {
  if ((e.name === 'text:p' || e.name === 'text:h') && usable(source(model), e)) return paragraphOf(model, s, e, before);
  if (e.name === 'table:table' && fits(source(model), s, e, depth)) return tableOf(model, s, e, before, depth + 1);
  const words = lined(saidOf(source(model), s, e));
  return sealed({ type: 'kept', id: model.nextId++, label: e.name === 'table:table' ? 'Table' : words ? 'Kept part' : '', text: words, keep: { src: slice(s, e), before } });
}

function lookOf(t: Record<string, string> | undefined): Look {
  const look: Look = {};
  if (!t) return look;
  if (t['fo:font-weight']) look.bold = t['fo:font-weight'] !== 'normal';
  if (t['fo:font-style']) look.italic = t['fo:font-style'] !== 'normal';
  if (t['style:text-underline-style']) look.underline = t['style:text-underline-style'] !== 'none';
  if (t['style:text-line-through-style']) look.strike = t['style:text-line-through-style'] !== 'none';
  // `super 58%` and `sub 58%`, or how far up (down when below nought) the letters stand.
  const raise = t['style:text-position'];
  // Only the first word counts, and a real one is short: very many spans may share one style.
  if (raise) { const word = raise.slice(0, 40).trim().split(/\s+/)[0], far = parseFloat(word); look.script = word === 'super' || far > 0 ? 'super' : word === 'sub' || far < 0 ? 'sub' : 'none'; }
  const color = /^#([0-9a-f]{6})$/i.exec(t['fo:color'] ?? ''), back = /^#([0-9a-f]{6})$/i.exec(t['fo:background-color'] ?? '');
  if (color) look.color = color[1].toUpperCase();
  if (back) look.highlight = back[1].toUpperCase();
  const font = t['style:font-name'] ?? t['fo:font-family'], size = /^([\d.]+)pt$/.exec((t['fo:font-size'] ?? '').slice(0, 20));
  if (font && font.length <= LIMITS.font) look.font = font;
  if (size) look.size = Number(size[1]);
  return look;
}

const ALIGN: Record<string, Align> = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' };
const alignOf = (v = ''): Align => (Object.hasOwn(ALIGN, v) ? ALIGN[v] : '');

const long = (v: string | undefined) => (v?.length ?? 0) > LIMITS.name;
/** Whether a paragraph's style has names the editor can repeat. A paragraph with one that has not is kept whole. */
function usable(src: Source, p: El): boolean {
  const name = p.at['text:style-name'] ?? '';
  return !long(name) && !long(autoOf(src, 'paragraph', name)?.parent) && !long(masterOf(src, name));
}

function paragraphOf(model: DocModel, s: string, p: El, before: string): Paragraph {
  const style = p.at['text:style-name'] ?? '', auto = autoOf(source(model), 'paragraph', style);
  const props = {
    heading: p.name === 'text:h' ? Math.min(6, Math.max(1, Number(p.at['text:outline-level'] ?? 1) || 1)) : 0,
    list: null, align: alignOf(auto?.para['fo:text-align']), pageBreakBefore: auto?.para['fo:break-before'] === 'page',
  };
  const inlines: Inline[] = [];
  let spaced = true;
  const walk = (e: El, look: Look, spans: Span[], link: LinkTag | undefined, depth: number) => {
    // What the writer needs to put a piece back: the spans and the link around it, as they were opened.
    const held = { r: spans[spans.length - 1]?.name ?? '', ...(spans.length && { spans, was: look }), ...(link && { link }) };
    const linked = link && { link: link.href };
    const with_ = () => ({ ...look, keep: held, ...linked });
    for (const piece of pieces(s, e)) {
      if (typeof piece === 'string') {
        let t = piece.replace(/[ \t\r\n]+/g, ' ');
        if (spaced && t.startsWith(' ')) t = t.slice(1);
        if (t) { inlines.push({ type: 'text', text: t, ...with_() }); spaced = t.endsWith(' '); }
        continue;
      }
      const c = piece, frameImage = c.name === 'draw:frame' && kid(c, 'draw:image');
      const name = c.at['text:style-name'] ?? '';
      if (c.name === 'text:span' && spans.length < LIMITS.spans && !long(name) && !long(autoOf(source(model), 'text', name)?.parent)) { walk(c, { ...look, ...lookOf(autoOf(source(model), 'text', name)?.text) }, [...spans, { key: c.start, name, open: openTag(s, c) }], link, depth + 1); }
      else if (c.name === 'text:a' && link === undefined && (c.at['xlink:href'] ?? '').length <= LIMITS.link) { const href = c.at['xlink:href'] ?? ''; source(model).hrefs.add(href); walk(c, look, spans, { key: c.start, href, open: openTag(s, c), at: { ...c.at }, under: spans.length }, depth + 1); }
      else if (c.name === 'text:s') {
        const n = Math.min(1000, Math.max(1, Math.floor(Number(c.at['text:c'] ?? 1)) || 1));
        if ((source(model).spaces += n) > LIMITS.spaces) throw tooBig('the number of spaces asked for', '要求嘅空格數目');
        inlines.push({ type: 'text', text: ' '.repeat(n), ...with_() });
        spaced = false;
      }
      else if (c.name === 'text:tab') { inlines.push({ type: 'tab', ...with_(), keep: { ...held, xml: slice(s, c) } }); spaced = false; }
      else if (c.name === 'text:line-break') { inlines.push({ type: 'break', page: false, ...with_(), keep: { ...held, xml: slice(s, c) } }); spaced = false; }
      else if (frameImage) { inlines.push({ ...pictureOf(source(model), s, c, frameImage), keep: { ...held, xml: slice(s, c) }, ...linked }); spaced = false; }
      else {
        const label = c.name.startsWith('office:annotation') ? 'Comment' : c.name === 'text:note' ? 'Footnote' : /change/.test(c.name) ? 'Tracked change' : c.name.startsWith('draw:') ? 'Drawing' : '';
        const words = c.name === 'office:annotation' ? '' : lined(saidOf(source(model), s, c, true));
        inlines.push({ type: 'kept', label: label || (words ? 'Field' : ''), text: words, keep: { ...held, xml: slice(s, c) }, ...linked });
        if (words) spaced = false;
      }
    }
  };
  walk(p, {}, [], undefined, 0);
  const attrs = Object.entries(p.at).filter(([k]) => !['text:style-name', 'text:outline-level', 'xml:id'].includes(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  return sealed({ type: 'paragraph', id: model.nextId++, ...props, inlines, keep: { src: slice(s, p), before, style, was: { ...props }, id: p.at['xml:id'], attrs, ...(masterOf(source(model), style) && { starts: true }) } });
}

const PX: Record<string, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72 };
const pixels = (v: string | undefined) => { const m = /^([\d.]+)(px|in|cm|mm|pt)$/.exec(v ?? ''); return m ? Math.round(Number(m[1]) * PX[m[2]]) : 0; };

function pictureOf(src: Source, s: string, frame: El, image: El): Picture {
  const href = image.at['xlink:href'] ?? '', remote = /^[a-z][\w+.-]*:|^\/|\.\./i.test(href);
  const data = remote ? undefined : part(src.zip, href.replace(/^\.\//, ''));
  const info = data && sniff(data);
  const alt = kid(frame, 'svg:desc') ?? kid(frame, 'svg:title');
  return { type: 'image', data: info ? data! : null, mime: info?.mime ?? '', width: pixels(frame.at['svg:width']) || info?.width || 100, height: pixels(frame.at['svg:height']) || info?.height || 100, alt: alt ? textOf(s, alt) : '', ...(remote && { remote: href.slice(0, 500) }) };
}

const WRAPS = ['table:table-header-rows', 'table:table-rows', 'table:table-row-group'];
const COLUMNS = ['table:table-column', 'table:table-columns', 'table:table-header-columns', 'table:table-column-group'];
const isCell = (e: El) => e.name === 'table:table-cell' || e.name === 'table:covered-table-cell';
const number = (e: El, name: string) => Math.min(LIMITS.columns + 1, Math.max(1, Math.floor(Number(e.at[name] ?? 1)) || 1));

/** The rows of a table, inside whatever groups them, with what stands between them. */
function rowsOf(s: string, t: El) {
  const items: { tr: El; wraps: Wrap[]; before: string }[] = [], head: [string, string][] = [];
  let loose: string[] = [];
  const take = () => { const x = loose.join(''); loose = []; return x; };
  const walk = (e: El, wraps: Wrap[]) => {
    for (const k of e.kids) {
      if (k.name === 'table:table-row') items.push({ tr: k, wraps, before: take() });
      else if (WRAPS.includes(k.name)) {
        const wrap: Wrap = { key: k.start, open: s.slice(k.start, k.open), close: s.slice(k.close, k.end), before: take(), tail: '' };
        walk(k, [...wraps, wrap]);
        wrap.tail = take();
      } else if (!wraps.length && !items.length) head.push([k.name, slice(s, k)]);
      else loose.push(slice(s, k));
    }
  };
  walk(t, []);
  return { items, head, rest: take() };
}

/** About what an empty cell takes to write. */
const BARE = 200;

/** Whether a table is small enough to be edited, with its repeated rows and cells written out. */
function fits(src: Source, s: string, t: El, depth: number): boolean {
  if (depth >= LIMITS.nested) return false;
  let widest = 0, rows = 0, added = 0;
  for (const { tr } of rowsOf('', t).items) {
    const times = number(tr, 'table:number-rows-repeated');
    // A spreadsheet's million empty rows: too many to write out, and cutting them short would lose the count.
    if (times > LIMITS.columns) return false;
    let width = 0, spanned = 0, grown = 0, heavy = 0;
    for (const tc of tr.kids) if (isCell(tc)) {
      const n = number(tc, 'table:number-columns-repeated');
      // A wide cell is followed by covered ones, which are counted in their own right.
      width += n;
      if (tc.name === 'table:table-cell') spanned += n * number(tc, 'table:number-columns-spanned');
      grown += (n - 1) * (tc.end - tc.start);
      heavy += (n - 1) * Math.max(0, tc.end - tc.start - BARE);
    }
    widest = Math.max(widest, width, spanned);
    rows += times;
    // A repeated row is written out with its repeated cells in it, each time.
    // Bare cells written out this way are held down by the count of cells; what they hold beyond that is counted here.
    added += grown + (times - 1) * (tr.end - tr.start + heavy);
    if (src.repeated + added > LIMITS.repeated) return false;
  }
  const size = Math.max(1, widest) * rows;
  if (widest > LIMITS.columns || src.slots + size > LIMITS.slots) return false;
  src.slots += size;
  src.repeated += added;
  return true;
}

const unrepeated = (open: string) => open.replace(/\stable:number-(columns|rows)-repeated="[^"]*"/g, '');
const unnamed = (open: string) => open.replace(/\sxml:id="[^"]*"/g, '');

function tableOf(model: DocModel, s: string, t: El, before: string, depth: number): Table {
  const found = rowsOf(s, t);
  const rows: Row[] = [];
  for (const { tr, wraps, before: front } of found.items) {
    // A repeated row or cell is written out, so that typing changes only the one it is typed in.
    for (let copy = 0, times = number(tr, 'table:number-rows-repeated'); copy < times; copy++) {
      const cells: Cell[] = [];
      // A covered cell belongs to the wide cell before it, or else to the tall one above.
      let between = '', lead: string[] = [];
      for (const tc of tr.kids) {
        if (tc.name === 'table:covered-table-cell') {
          const one = unrepeated(slice(s, tc)), last = cells[cells.length - 1];
          for (let i = number(tc, 'table:number-columns-repeated'); i > 0; i--) if (!lead.length && last && last.keep!.tail.length < (last.span ?? 1) - 1) last.keep!.tail.push(one); else lead.push(one);
          continue;
        }
        if (tc.name !== 'table:table-cell') { between += slice(s, tc); continue; }
        for (let again = 0, n = number(tc, 'table:number-columns-repeated'); again < n; again++) {
          let at = tc.open;
          const blocks: Block[] = tc.kids.map((k) => { const own = s.slice(at, k.start); at = k.end; return k.name === 'text:list' ? sealed({ type: 'kept', id: model.nextId++, label: 'List', text: lined(saidOf(source(model), s, k)), keep: { src: slice(s, k), before: own } }) : block(model, s, k, own, depth); });
          const span = number(tc, 'table:number-columns-spanned'), down = number(tc, 'table:number-rows-spanned');
          const open = unrepeated(openTag(s, tc));
          cells.push({ blocks, ...(span > 1 && { span }), ...(down > 1 && { down }), ...(lead.length && { skip: lead.length }), keep: { open: again || copy ? unnamed(open) : open, before: between, lead, tail: [], span, down } });
          between = '';
          lead = [];
        }
      }
      const open = unrepeated(openTag(s, tr));
      rows.push({ cells, ...(lead.length && { skip: lead.length }), keep: { open: copy ? unnamed(open) : open, before: copy ? '' : front, after: between, lead, wraps } });
    }
  }
  const table: Table = sealed({ type: 'table', id: model.nextId++, rows, keep: { src: slice(s, t), before, open: openTag(s, t), head: found.head, after: found.rest } });
  table.keep!.cols = tableWidth(table);
  return table;
}

/* ---------- writing ---------- */

class Extra {
  changes = new Map<string, Uint8Array>();
  styles = '';
  /** List tags already written, so an id is not written twice. */
  opened = new Set<string>();
  private made = 0;
  private cache = new Map<string, string>();
  /** The kind of each list style made here. */
  private kinds = new Map<string, 'bullet' | 'number'>();
  private headings = new Set<number>();
  private sheet = '';
  private manifest = '';
  private pictures = 0;
  constructor(readonly s: Source) {}
  private taken?: Set<string>;
  private fresh(prefix: string) {
    this.taken ??= new Set(this.s.text.match(/"Ms[TPL]\d+"/g));
    let n = '';
    do n = `${prefix}${++this.made}`; while (this.s.lists.has(n) || this.taken.has(`"${n}"`));
    return n;
  }
  /** Styles already made for a change asked for before. */
  readonly asked = new Map<string, string>();
  /**
   * A new automatic style. It is the old one written again with the properties given: every other attribute and every
   * element it holds (tab stops, conditions, pictures behind) is copied as it was.
   */
  style(family: 'text' | 'paragraph', parent: string, old: Style | undefined, para: Props, text: Props, attrs: Record<string, string | undefined> = {}): string {
    const name = this.fresh(family === 'text' ? 'MsT' : 'MsP');
    const own: Props = { ...old?.el.at, 'style:name': name, 'style:family': family };
    delete own['style:display-name'];
    for (const [k, v] of Object.entries({ 'style:parent-style-name': parent || undefined, ...attrs })) if (v === undefined) delete own[k]; else own[k] = v;
    const held = old?.el.kids ?? [];
    const written = (e: El | undefined, tag: string, at: Props) => {
      const inside = e ? this.s.text.slice(e.open, e.close) : '';
      if (!inside && !Object.keys(at).length) return '';
      return inside ? `${openTagOf(tag, at, false)}${inside}</${tag}>` : openTagOf(tag, at, true);
    };
    const is = (tag: string) => held.find((k) => k.name === tag);
    const rest = held.filter((k) => k.name !== 'style:paragraph-properties' && k.name !== 'style:text-properties').map((k) => slice(this.s.text, k)).join('');
    const body = written(is('style:paragraph-properties'), 'style:paragraph-properties', para) + written(is('style:text-properties'), 'style:text-properties', text) + rest;
    this.styles += `${openTagOf('style:style', own, !body)}${body ? `${body}</style:style>` : ''}`;
    // A new style is a copy of the old one, so what one large style adds up to is counted.
    if (this.styles.length > LIMITS.copied) throw tooBig('the copying of styles', '要複製嘅樣式');
    return name;
  }
  /** Whether a list of this style shows, at this depth, bullets or numbers as wanted. No style shows bullets. */
  reads(style: string, depth: number, kind: 'bullet' | 'number'): boolean {
    return (this.kinds.get(style) ?? ((this.s.lists.get(style)?.[depth]?.as ?? 'blt') === 'blt' ? 'bullet' : 'number')) === kind;
  }
  list(kind: 'bullet' | 'number'): string {
    let name = this.cache.get(`list|${kind}`);
    if (!name) {
      name = this.fresh('MsL');
      this.cache.set(`list|${kind}`, name);
      this.kinds.set(name, kind);
      const levels = Array.from({ length: 9 }, (_, i) => {
        const where = `<style:list-level-properties text:space-before="${(i + 1) * 0.63}cm" text:min-label-width="0.63cm"/>`;
        return kind === 'bullet' ? `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="•">${where}</text:list-level-style-bullet>` : `<text:list-level-style-number text:level="${i + 1}" style:num-format="1" style:num-suffix=".">${where}</text:list-level-style-number>`;
      }).join('');
      this.styles += `<text:list-style style:name="${name}">${levels}</text:list-style>`;
    }
    return name;
  }
  heading(n: number): string {
    const name = `Heading_20_${n}`;
    if (!this.s.common.has(name) && !this.headings.has(n)) {
      const data = part(this.s.zip, 'styles.xml');
      if (data) {
        this.sheet ||= declare(xmlText(data, 'styles.xml'), SPACES);
        const at = this.sheet.lastIndexOf('</office:styles>');
        if (at < 0) return 'Standard';
        this.sheet = `${this.sheet.slice(0, at)}<style:style style:name="${name}" style:display-name="Heading ${n}" style:family="paragraph" style:default-outline-level="${n}"><style:text-properties fo:font-size="${[18, 16, 14, 13, 12, 11][n - 1]}pt" fo:font-weight="bold"/></style:style>${this.sheet.slice(at)}`;
        this.changes.set('styles.xml', new TextEncoder().encode(this.sheet));
      }
      this.headings.add(n);
    }
    return name;
  }
  picture(i: Picture): string {
    const info = i.data && sniff(i.data);
    if (!info) throw new DocError('Only PNG, JPEG, GIF, BMP and WebP pictures can be put in.', '只可以放 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
    let name = '';
    do name = `Pictures/ms${++this.pictures}.${EXT[info.mime]}`; while (part(this.s.zip, name));
    this.changes.set(name, i.data!);
    const data = part(this.s.zip, 'META-INF/manifest.xml');
    if (data) {
      this.manifest ||= new TextDecoder().decode(data);
      this.manifest = this.manifest.replace(/<\/manifest:manifest>\s*$/, (m) => `<manifest:file-entry manifest:full-path="${name}" manifest:media-type="${info.mime}"/>${m}`);
      this.changes.set('META-INF/manifest.xml', new TextEncoder().encode(this.manifest));
    }
    const cm = (px: number) => `${(Math.max(1, px) * 2.54 / 96).toFixed(3)}cm`;
    return `<draw:frame draw:name="ms${this.pictures}" text:anchor-type="as-char" svg:width="${cm(i.width)}" svg:height="${cm(i.height)}"><draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${i.alt ? `<svg:desc>${esc(i.alt)}</svg:desc>` : ''}</draw:frame>`;
  }
}

function textProps(extra: Extra, name: string, look: Look, read?: Look): string {
  // `read` is the look as it came, which may owe something to spans further out.
  const old = autoOf(extra.s, 'text', name), was = read ?? lookOf(old?.text);
  const same = (['bold', 'italic', 'underline', 'strike', 'script', 'color', 'highlight', 'font', 'size'] as const).every((k) => look[k] === was[k]);
  if (same) return name;
  const key = `${JSON.stringify(look)}${JSON.stringify(was)}${name}`, made = extra.asked.get(key);
  if (made !== undefined) return made;
  const t: Record<string, string> = { ...old?.text };
  const put = (changed: boolean, keys: string[], value: string | undefined) => { if (!changed) return; for (const k of keys) delete t[k]; if (value !== undefined) t[keys[0]] = value; };
  const hex = (c?: string) => (/^[0-9a-f]{6}$/i.test(c ?? '') ? `#${c!.toLowerCase()}` : undefined);
  const flag = (v: boolean | undefined, yes: string, no: string) => (v === undefined ? undefined : v ? yes : no);
  put(look.bold !== was.bold, ['fo:font-weight'], flag(look.bold, 'bold', 'normal'));
  put(look.italic !== was.italic, ['fo:font-style'], flag(look.italic, 'italic', 'normal'));
  put(look.underline !== was.underline, ['style:text-underline-style'], flag(look.underline, 'solid', 'none'));
  put(look.strike !== was.strike, ['style:text-line-through-style'], flag(look.strike, 'solid', 'none'));
  put(look.script !== was.script, ['style:text-position'], look.script && { super: 'super 58%', sub: 'sub 58%', none: '0% 100%' }[look.script]);
  put(look.color !== was.color, ['fo:color'], hex(look.color));
  put(look.highlight !== was.highlight, ['fo:background-color'], hex(look.highlight));
  put(look.font !== was.font, ['fo:font-family', 'style:font-name'], look.font);
  put(look.size !== was.size, ['fo:font-size'], look.size && look.size > 0 ? `${Math.min(1638, look.size)}pt` : undefined);
  // The parent of a named style is that style itself.
  const out = Object.keys(t).length || old ? extra.style('text', old ? old.parent : name, old, old?.para ?? {}, t) : name;
  extra.asked.set(key, out);
  return out;
}

/** The style of a paragraph whose alignment, heading or page break changed, or that must not start its page style. */
function paragraphStyle(extra: Extra, p: Paragraph, was: { heading: number; align: string; pageBreakBefore: boolean }, name: string, breakBefore: boolean, again: boolean): string {
  const s = extra.s, old = autoOf(s, 'paragraph', name), heading = p.heading !== was.heading;
  const base = heading ? (p.heading ? extra.heading(Math.min(6, p.heading)) : 'Standard') : old ? old.parent : name || 'Standard';
  const key = `${name}|${base}|${p.align === was.align ? '-' : p.align}|${breakBefore === was.pageBreakBefore ? '-' : breakBefore}|${again}`;
  let made = extra.asked.get(key);
  if (made !== undefined) return made;
  const para: Props = { ...old?.para };
  if (p.align !== was.align) { delete para['fo:text-align']; if (p.align) para['fo:text-align'] = p.align === 'left' ? 'start' : p.align === 'right' ? 'end' : p.align === 'center' ? 'center' : 'justify'; }
  if (breakBefore) para['fo:break-before'] = 'page'; else if (para['fo:break-before'] === 'page') delete para['fo:break-before'];
  const attrs: Record<string, string | undefined> = {};
  if (heading) attrs['style:default-outline-level'] = undefined;
  const master = masterOf(s, name), inherited = masterOf(s, base);
  // Where the page style must not start again, an empty name switches off one that the parent would bring.
  if (again) attrs['style:master-page-name'] = inherited ? '' : undefined;
  else if (master && inherited !== master && old?.master === undefined) attrs['style:master-page-name'] = master;
  made = extra.style('paragraph', base, old, para, old?.text ?? {}, attrs);
  extra.asked.set(key, made);
  return made;
}

function inlineOf(i: Inline, extra: Extra, state: { spaced: boolean }): string {
  if (i.type === 'kept') { if (i.text) state.spaced = false; return i.keep!.xml; }
  if (i.type === 'text') return i.text.split(/([\t\n]| +)/).map((x) => {
    if (!x) return '';
    if (x === '\t' || x === '\n') { state.spaced = false; return x === '\t' ? '<text:tab/>' : '<text:line-break/>'; }
    if (x[0] !== ' ') { state.spaced = false; return esc(x); }
    const plain = state.spaced ? 0 : 1;
    state.spaced = true;
    return (plain ? ' ' : '') + (x.length > plain ? `<text:s text:c="${x.length - plain}"/>` : '');
  }).join('');
  state.spaced = false;
  // A tab or line break keeps what else it says.
  if (i.type === 'tab') return i.keep?.xml ?? '<text:tab/>';
  if (i.type === 'break') return i.keep?.xml ?? '<text:line-break/>';
  const xml: string = i.keep?.xml ?? '';
  if (!xml) return extra.picture(i);
  const root = parseXml(xml, ['a picture', '一張圖片']), now = { width: i.width, height: i.height, alt: i.alt };
  const was = { width: pixels(root.at['svg:width']), height: pixels(root.at['svg:height']), alt: ((a) => (a ? textOf(xml, a) : ''))(kid(root, 'svg:desc') ?? kid(root, 'svg:title')) };
  if (print(now) === print(was)) return xml;
  const at: Props = { ...root.at };
  if (was.width && now.width !== was.width) at['svg:width'] = `${(now.width * 2.54 / 96).toFixed(3)}cm`;
  if (was.height && now.height !== was.height) at['svg:height'] = `${(now.height * 2.54 / 96).toFixed(3)}cm`;
  const alt = now.alt !== was.alt;
  let inside = '', from = root.open;
  if (alt) for (const k of root.kids) if (k.name === 'svg:desc') { inside += xml.slice(from, k.start); from = k.end; }
  inside += xml.slice(from, root.close);
  return `${openTagOf(root.name, at, false)}${inside}${alt ? `<svg:desc>${esc(now.alt)}</svg:desc>` : ''}</${root.name}>`;
}

function inlines(list: Inline[], extra: Extra): string {
  const state = { spaced: true }, used = new Set<string>();
  const wrap = (key: string, open: string, tag: string): Wrap => {
    // Opened again elsewhere, it must not claim the same identity twice.
    const again = extra.opened.has(open);
    used.add(open);
    return { key, open: again ? unnamed(open) : open, close: `</${tag}>`, before: '', tail: '' };
  };
  const items = list.map((x) => {
    const spans: Span[] = x.keep?.spans ?? [], last = spans[spans.length - 1], old: string = x.keep?.r ?? '';
    let name = old;
    if (x.type !== 'kept' && x.type !== 'image') { const { type, keep, link, text, page, ...look } = x as any; name = textProps(extra, old, look, keep?.was); }
    const chain = spans.slice(0, -1).map((s) => wrap(`${s.key}|${s.name}`, s.open, 'text:span'));
    if (last) {
      let open = last.open;
      // Only the name of the style is written anew.
      if (name !== last.name) open = `${open.replace(/\stext:style-name="[^"]*"/, '').slice(0, -1)} text:style-name="${esc(name)}">`;
      chain.push(wrap(`${last.key}|${name}`, open, 'text:span'));
    } else if (name) chain.push(wrap(`new|${name}`, `<text:span text:style-name="${esc(name)}">`, 'text:span'));
    const href = x.link || '', was: LinkTag | undefined = x.keep?.link;
    if (href) {
      const kept = !!x.keep && extra.s.hrefs.has(href);
      if (!kept && !safeLink(href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
      const open = !was ? `<text:a xlink:type="simple" xlink:href="${esc(href)}">` : was.href === href ? was.open : openTagOf('text:a', { ...was.at, 'xlink:href': href }, false);
      chain.splice(was ? Math.min(was.under, chain.length) : 0, 0, wrap(`a|${was?.key ?? 'new'}|${href}`, open, 'text:a'));
    }
    return { xml: inlineOf(x, extra, state), wraps: chain };
  });
  for (const open of used) extra.opened.add(open);
  return wrapped(items);
}

function paragraphXml(p: Paragraph, extra: Extra): string {
  const k = p.keep, was = k?.was ?? { heading: 0, align: '', pageBreakBefore: false };
  // The second half of a split paragraph does not start the page style again.
  const restyle = k?.starts === false;
  // A page break inside a paragraph is, here, a second paragraph that starts a new page.
  const groups: Inline[][] = [[]];
  for (const i of p.inlines) if (i.type === 'break' && i.page) groups.push([]); else groups[groups.length - 1].push(i);
  return groups.map((group, n) => {
    const breakBefore = n > 0 || p.pageBreakBefore;
    let style: string = k?.style ?? '';
    if (restyle || p.heading !== was.heading || p.align !== was.align || breakBefore !== was.pageBreakBefore)
      style = paragraphStyle(extra, p, was, style, breakBefore, restyle || n > 0);
    const tag = p.heading ? 'text:h' : 'text:p';
    const attrs = `${style ? ` text:style-name="${esc(style)}"` : ''}${p.heading ? ` text:outline-level="${Math.min(6, p.heading)}"` : ''}${k?.id && !k.copy && !n ? ` xml:id="${esc(k.id)}"` : ''}`;
    let other: string = k?.attrs ?? '';
    if (k?.copy || n) other = other.replace(/\s(text:id|text:start-value|text:restart-numbering)="[^"]*"/g, '');
    return `<${tag}${attrs}${other}>${inlines(group, extra)}</${tag}>`;
  }).join('');
}

function tableXml(t: Table, extra: Extra): string {
  const k = t.keep, cols = tableWidth(t);
  const column = `<table:table-column table:number-columns-repeated="${cols}"/>`;
  const held: [string, string][] = k?.head ?? [['table:table-column', column]];
  let head = held.map(([, x]) => x).join('');
  if (k?.head && cols !== k.cols) {
    const rest = held.filter(([name]) => !COLUMNS.includes(name)), at = held.findIndex(([name]) => COLUMNS.includes(name));
    rest.splice(at < 0 ? rest.length : at, 0, ['table:table-column', column]);
    head = rest.map(([, x]) => x).join('');
  }
  const covered = (kept: string[] | undefined, n: number) => (kept ?? []).slice(0, n).join('') + '<table:covered-table-cell/>'.repeat(Math.max(0, n - (kept?.length ?? 0)));
  const cell = (c: Cell) => {
    const span = c.span ?? 1, down = c.down ?? 1, keep = c.keep;
    let open: string = keep?.open ?? '<table:table-cell office:value-type="string">';
    if (keep?.copy) open = open.replace(/\sxml:id="[^"]*"/g, '');
    if (span !== (keep?.span ?? 1) || down !== (keep?.down ?? 1) || (keep?.copy && down > 1)) {
      const set = (name: string, n: number) => (n > 1 ? ` table:number-${name}="${n}"` : '');
      open = open.replace(/\stable:number-(columns-spanned|rows-spanned)="[^"]*"/g, '').replace(/>$/, `${set('columns-spanned', span)}${set('rows-spanned', down)}>`);
    }
    const own = keep && !keep.copy;
    return `${own ? keep.before : ''}${covered(own ? keep.lead : undefined, c.skip ?? 0)}${open}${c.blocks.map((b) => blockXml(b, extra)).join('') || '<text:p/>'}</table:table-cell>${covered(own ? keep.tail : undefined, span - 1)}`;
  };
  const rows = t.rows.map((r) => {
    const own = r.keep && !r.keep.copy;
    return { xml: `${own ? r.keep!.before : ''}${r.keep?.open ?? '<table:table-row>'}${r.cells.map(cell).join('')}${covered(own ? r.keep!.lead : undefined, r.skip ?? 0)}${own ? r.keep!.after : ''}</table:table-row>`, wraps: r.keep?.wraps, copy: r.keep?.copy };
  });
  return `${k?.open ?? '<table:table>'}${head}${wrapped(rows)}${k?.after ?? ''}</table:table>`;
}

function blockXml(b: Block, extra: Extra): string {
  const before: string = b.keep?.before ?? '';
  const xml = b.type === 'kept' || (unchanged(b) && b.keep!.src) ? b.keep!.src : b.type === 'table' ? tableXml(b, extra) : paragraphXml(b, extra);
  return before + xml + (b.keep?.after ?? '');
}

/** Consecutive list paragraphs, written as one nested list. */
function listXml(run: Paragraph[], extra: Extra): string {
  const units = extra.s.units, unit = units[run[0].keep?.unit];
  // Untouched means the same paragraphs in the same order, none of them changed.
  if (unit && run.length === unit.ids.length && run.every((p, i) => p.id === unit.ids[i] && unchanged(p))) return unit.before + unit.src;
  let at = 0;
  const level = (p: Paragraph) => Math.min(8, Math.max(0, p.list!.level));
  const xml = (p: Paragraph) => (p.keep?.src && unchanged(p) ? p.keep.src : paragraphXml(p, extra));
  // Each list element has one style, so it says one kind for its depth: an item of the other kind opens another list.
  const nest = (depth: number, inherited: string, wanted?: string): string => {
    let own = at;
    while (own < run.length && level(run[own]) > depth) own++;
    const kind = (own < run.length && level(run[own]) === depth ? run[own] : run[at]).list!.kind;
    // The list and item tags as they were read, so numbering and the like stay.
    let open: string = run[at].keep?.lists?.[depth] ?? '<text:list>';
    const said = /\stext:style-name="([^"]*)"/.exec(open)?.[1];
    let style = wanted ?? said ?? inherited;
    // A list made here always names a style: without one other programs may show no bullets.
    if (!extra.reads(style, depth, kind) || (!style && !unit)) style = extra.list(kind);
    if (style && (said !== undefined || style !== inherited) && said !== esc(style)) open = open.replace(/\stext:style-name="[^"]*"/, '').replace(/>$/, ` text:style-name="${esc(style)}">`);
    if (extra.opened.has(open)) open = open.replace(/\sxml:id="[^"]*"/, '');
    extra.opened.add(open);
    let items = '';
    while (at < run.length && level(run[at]) >= depth && !(level(run[at]) === depth && run[at].list!.kind !== kind)) {
      let item = '', tag = '<text:list-item>';
      if (level(run[at]) === depth) { const p = run[at++]; tag = p.keep?.item ?? tag; item = xml(p); }
      while (at < run.length) {
        if (level(run[at]) > depth) item += nest(depth + 1, style);
        else if (level(run[at]) === depth && run[at].keep?.cont) item += xml(run[at++]);
        else break;
      }
      items += `${tag}${item}</text:list-item>`;
    }
    return `${open}${items}</text:list>`;
  };
  // A list that was read keeps its style at the top, as far as that shows the kind wanted.
  let out = unit?.before ?? '';
  while (at < run.length) out += nest(0, '', unit?.style);
  return out;
}

export function saveOdt(model: DocModel): Uint8Array {
  const s = model.source as Source, extra = new Extra(s);
  let body = '';
  for (let i = 0; i < model.blocks.length;) {
    const first = model.blocks[i];
    if (first.type !== 'paragraph' || !first.list) { body += blockXml(first, extra); i++; continue; }
    const run = [first];
    let unit = first.keep?.unit;
    for (i++; i < model.blocks.length; i++) {
      const next = model.blocks[i];
      if (next.type !== 'paragraph' || !next.list) break;
      const u = next.keep?.unit;
      if (u !== undefined && unit !== undefined && u !== unit) break;
      // A new list of the other kind is one of its own; `listXml` splits one that was read.
      if (u === undefined && unit === undefined && next.list.level === 0 && next.list.kind !== first.list.kind) break;
      unit ??= u;
      run.push(next);
    }
    body += listXml(run, extra);
  }
  let text = s.head + body + s.tail;
  if (text !== s.text) {
    text = declare(text, SPACES);
    if (extra.styles) {
      const autos = kid(parseXml(text, 'content.xml'), 'office:automatic-styles');
      if (autos && autos.close !== autos.end) text = text.slice(0, autos.close) + extra.styles + text.slice(autos.close);
      else {
        const block_ = `<office:automatic-styles>${extra.styles}</office:automatic-styles>`;
        const at = autos ? autos.start : text.indexOf('<office:body');
        text = text.slice(0, at) + block_ + text.slice(autos ? autos.end : at);
      }
    }
    parseXml(text, ['the written text', '寫出嚟嘅文字']);
    extra.changes.set('content.xml', new TextEncoder().encode(text));
  }
  return writeZip(s.zip, extra.changes);
}
