// OpenDocument text. The same rule as for Word: only changed blocks of content.xml are written again.
import { Align, Block, Cell, DocModel, Inline, Look, Paragraph, Picture, Row, Table, print, safeLink, sealed, tableWidth, unchanged } from './model';
import { damaged, DocError } from './limits';
import { part, readZip, writeZip, Zip } from './zip';
import { declare, El, esc, guard, kid, parseXml, pieces, slice, textOf, xmlText } from './xml';
import { EXT, sniff } from './picture';

const oasis = (n: string) => `urn:oasis:names:tc:opendocument:xmlns:${n}`;
const SPACES = {
  style: oasis('style:1.0'), text: oasis('text:1.0'), table: oasis('table:1.0'), draw: oasis('drawing:1.0'),
  fo: oasis('xsl-fo-compatible:1.0'), svg: oasis('svg-compatible:1.0'), xlink: 'http://www.w3.org/1999/xlink',
};

interface Style { master?: string; parent: string; text: Record<string, string>; para: Record<string, string> }
interface Unit { src: string; before: string; ids: number[]; style: string }
interface Source { zip: Zip; text: string; head: string; tail: string; auto: Map<string, Style>; named: Set<string>; lists: Map<string, string[]>; units: Unit[] }

export function openOdt(bytes: Uint8Array, name: string, zip = readZip(bytes)): DocModel {
  for (const e of zip.entries) if (/\.(xml|rdf)$/i.test(e.name)) guard(e.data);
  const manifest = part(zip, 'META-INF/manifest.xml');
  if (manifest && /encryption-data/.test(new TextDecoder().decode(manifest))) throw new DocError('This document is locked with a password, so it cannot be opened.', '呢份文件有密碼鎖住，開唔到。');
  const data = part(zip, 'content.xml');
  if (!data) throw damaged('it has no main text', '冇正文');
  const text = xmlText(data, 'content.xml'), root = parseXml(text, 'content.xml');
  const body = kid(kid(root, 'office:body'), 'office:text');
  if (!body) throw new DocError('This OpenDocument file is not a text document.', '呢個 OpenDocument 檔唔係文字文件。');
  const source: Source = { zip, text, head: '', tail: '', auto: new Map(), named: new Set(), lists: new Map(), units: [] };
  const lists = (e: El | undefined) => { for (const l of e?.kids ?? []) if (l.name === 'text:list-style') source.lists.set(l.at['style:name'], l.kids.map((v) => (v.name === 'text:list-level-style-number' ? 'number' : 'bullet'))); };
  const sheet = part(zip, 'styles.xml');
  if (sheet) {
    const top = parseXml(xmlText(sheet, 'styles.xml'), 'styles.xml');
    for (const s of kid(top, 'office:styles')?.kids ?? []) if (s.name === 'style:style') source.named.add(s.at['style:name']);
    lists(kid(top, 'office:styles'));
    lists(kid(top, 'office:automatic-styles'));
  }
  const autos = kid(root, 'office:automatic-styles');
  for (const s of autos?.kids ?? []) if (s.name === 'style:style') source.auto.set(s.at['style:name'], { master: s.at['style:master-page-name'], parent: s.at['style:parent-style-name'] ?? '', text: { ...kid(s, 'style:text-properties')?.at }, para: { ...kid(s, 'style:paragraph-properties')?.at } });
  lists(autos);
  const model: DocModel = { kind: 'odt', name, blocks: [], notes: notes(zip, text), nextId: 1, source };
  let at = body.open;
  for (const e of body.kids) {
    const before = text.slice(at, e.start);
    at = e.end;
    const items: Block[] = [];
    if (e.name === 'text:list' && flatten(model, text, e, 0, e.at['text:style-name'] ?? '', [], items)) {
      const unit = source.units.length;
      source.units.push({ src: slice(text, e), before, ids: items.map((b) => b.id), style: e.at['text:style-name'] ?? '' });
      for (const b of items) b.keep!.unit = unit;
      model.blocks.push(...items);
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
  if (/<draw:image[^>]*xlink:href="[a-z]+:/i.test(content)) out.push(new DocError('Pictures kept elsewhere are never loaded.', '放喺其他地方嘅圖片唔會載入。').message);
  return out;
}

const openTag = (s: string, e: El) => s.slice(e.start, e.open).replace(/\/>$/, '>');

/** A list becomes its paragraphs, each with its level. False when it holds something that is not a list item. */
function flatten(model: DocModel, s: string, list: El, level: number, style: string, above: string[], out: Block[]): boolean {
  if (list.at['text:style-name']) style = list.at['text:style-name'];
  const lists = [...above, openTag(s, list)];
  return list.kids.every((item) => {
    if (item.name !== 'text:list-item') return false;
    let inside = false;
    return item.kids.every((k) => {
      // Only the first paragraph of an item begins it; the others carry it on.
      const cont = inside;
      inside = true;
      if (k.name === 'text:list') return flatten(model, s, k, level + 1, style, lists, out);
      if (k.name !== 'text:p' && k.name !== 'text:h') return false;
      const p = paragraphOf(model, s, k, '');
      p.list = { level, kind: (source(model).lists.get(style)?.[level] ?? 'bullet') as 'bullet' };
      Object.assign(p.keep!, { lists, cont, item: cont ? undefined : openTag(s, item) });
      p.keep!.was.list = { ...p.list };
      out.push(sealed(p));
      return true;
    });
  });
}
const source = (m: DocModel) => m.source as Source;

function block(model: DocModel, s: string, e: El, before: string): Block {
  if (e.name === 'text:p' || e.name === 'text:h') return paragraphOf(model, s, e, before);
  if (e.name === 'table:table') return tableOf(model, s, e, before);
  const words = e.name === 'text:tracked-changes' ? '' : textOf(s, e);
  return sealed({ type: 'kept', id: model.nextId++, label: words ? 'Kept part' : '', text: words, keep: { src: slice(s, e), before } });
}

function lookOf(t: Record<string, string> | undefined): Look {
  const look: Look = {};
  if (!t) return look;
  if (t['fo:font-weight']) look.bold = t['fo:font-weight'] !== 'normal';
  if (t['fo:font-style']) look.italic = t['fo:font-style'] !== 'normal';
  if (t['style:text-underline-style']) look.underline = t['style:text-underline-style'] !== 'none';
  if (t['style:text-line-through-style']) look.strike = t['style:text-line-through-style'] !== 'none';
  const color = /^#([0-9a-f]{6})$/i.exec(t['fo:color'] ?? ''), back = /^#([0-9a-f]{6})$/i.exec(t['fo:background-color'] ?? '');
  if (color) look.color = color[1].toUpperCase();
  if (back) look.highlight = back[1].toUpperCase();
  const font = t['style:font-name'] ?? t['fo:font-family'], size = /^([\d.]+)pt$/.exec(t['fo:font-size'] ?? '');
  if (font) look.font = font;
  if (size) look.size = Number(size[1]);
  return look;
}

const alignOf = (v?: string): Align => ({ start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' } as const)[v as 'left'] ?? '';

function paragraphOf(model: DocModel, s: string, p: El, before: string): Paragraph {
  const style = p.at['text:style-name'] ?? '', auto = source(model).auto.get(style);
  const props = {
    heading: p.name === 'text:h' ? Math.min(6, Math.max(1, Number(p.at['text:outline-level'] ?? 1) || 1)) : 0,
    list: null, align: alignOf(auto?.para['fo:text-align']), pageBreakBefore: auto?.para['fo:break-before'] === 'page',
  };
  const inlines: Inline[] = [];
  let spaced = true;
  const walk = (e: El, look: Look, span: string, link: string | undefined, depth: number) => {
    const with_ = () => ({ ...look, keep: { r: span }, ...(link !== undefined && { link }) });
    for (const piece of pieces(s, e)) {
      if (typeof piece === 'string') {
        let t = piece.replace(/[ \t\r\n]+/g, ' ');
        if (spaced && t.startsWith(' ')) t = t.slice(1);
        if (t) { inlines.push({ type: 'text', text: t, ...with_() }); spaced = t.endsWith(' '); }
        continue;
      }
      const c = piece, frameImage = c.name === 'draw:frame' && kid(c, 'draw:image');
      if (c.name === 'text:span') { const name = c.at['text:style-name'] ?? ''; walk(c, { ...look, ...lookOf(source(model).auto.get(name)?.text) }, name, link, depth + 1); }
      else if (c.name === 'text:a' && link === undefined) walk(c, look, span, c.at['xlink:href'] ?? '', depth + 1);
      else if (c.name === 'text:s') { inlines.push({ type: 'text', text: ' '.repeat(Math.min(1000, Math.max(1, Number(c.at['text:c'] ?? 1) || 1))), ...with_() }); spaced = false; }
      else if (c.name === 'text:tab') { inlines.push({ type: 'tab', ...with_() }); spaced = false; }
      else if (c.name === 'text:line-break') { inlines.push({ type: 'break', page: false, ...with_() }); spaced = false; }
      else if (frameImage) { inlines.push({ ...pictureOf(source(model), s, c, frameImage), keep: { r: span, xml: slice(s, c) }, ...(link !== undefined && { link }) }); spaced = false; }
      else {
        const label = c.name.startsWith('office:annotation') ? 'Comment' : c.name === 'text:note' ? 'Footnote' : /change/.test(c.name) ? 'Tracked change' : c.name.startsWith('draw:') ? 'Drawing' : '';
        const words = c.name === 'office:annotation' ? '' : textOf(s, c);
        inlines.push({ type: 'kept', label: label || (words ? 'Field' : ''), text: words, keep: { r: span, xml: slice(s, c) }, ...(link !== undefined && { link }) });
        if (words) spaced = false;
      }
    }
  };
  walk(p, {}, '', undefined, 0);
  const attrs = Object.entries(p.at).filter(([k]) => !['text:style-name', 'text:outline-level', 'xml:id'].includes(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  return sealed({ type: 'paragraph', id: model.nextId++, ...props, inlines, keep: { src: slice(s, p), before, style, was: { ...props }, id: p.at['xml:id'], attrs, ...(auto?.master && { starts: true }) } });
}

const PX: Record<string, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72 };
const pixels = (v: string | undefined) => { const m = /^([\d.]+)(px|in|cm|mm|pt)$/.exec(v ?? ''); return m ? Math.round(Number(m[1]) * PX[m[2]]) : 0; };

function pictureOf(src: Source, s: string, frame: El, image: El): Picture {
  const href = image.at['xlink:href'] ?? '', remote = /^[a-z][\w+.-]*:|^\/|\.\./i.test(href);
  const data = remote ? undefined : part(src.zip, href.replace(/^\.\//, ''));
  const info = data && sniff(data);
  const alt = kid(frame, 'svg:desc') ?? kid(frame, 'svg:title');
  return { type: 'image', data: info ? data! : null, mime: info?.mime ?? '', width: pixels(frame.at['svg:width']) || info?.width || 100, height: pixels(frame.at['svg:height']) || info?.height || 100, alt: alt ? textOf(s, alt) : '', ...(remote && { remote: href }) };
}

const WRAPS = ['table:table-header-rows', 'table:table-rows', 'table:table-row-group'];

function tableOf(model: DocModel, s: string, t: El, before: string): Table {
  const found: { tr: El; wraps: El[] }[] = [];
  const walk = (e: El, wraps: El[]) => { for (const k of e.kids) if (k.name === 'table:table-row') found.push({ tr: k, wraps }); else if (WRAPS.includes(k.name)) walk(k, [...wraps, k]); };
  walk(t, []);
  const head = t.kids.filter((k) => k.name !== 'table:table-row' && !WRAPS.includes(k.name)).map((k) => slice(s, k)).join('');
  const number = (e: El, name: string) => Math.min(1000, Math.max(1, Number(e.at[name] ?? 1) || 1));
  const rows: Row[] = found.map(({ tr, wraps }) => {
    const cells: Cell[] = [];
    // A covered cell belongs to the wide cell before it, or else to the tall one above.
    let between = '', lead: string[] = [];
    for (const tc of tr.kids) {
      if (tc.name === 'table:covered-table-cell') {
        const one = slice(s, tc).replace(/\stable:number-columns-repeated="[^"]*"/, ''), last = cells[cells.length - 1];
        for (let i = number(tc, 'table:number-columns-repeated'); i > 0; i--) if (!lead.length && last && !last.keep!.repeat && last.keep!.tail.length < (last.span ?? 1) - 1) last.keep!.tail.push(one); else lead.push(one);
        continue;
      }
      if (tc.name !== 'table:table-cell') { between += slice(s, tc); continue; }
      let at = tc.open;
      const blocks: Block[] = tc.kids.map((k) => { const own = s.slice(at, k.start); at = k.end; return k.name === 'text:list' ? sealed({ type: 'kept', id: model.nextId++, label: 'List', text: textOf(s, k), keep: { src: slice(s, k), before: own } }) : block(model, s, k, own); });
      const repeat = tc.at['table:number-columns-repeated'] !== undefined;
      const span = number(tc, repeat ? 'table:number-columns-repeated' : 'table:number-columns-spanned'), down = number(tc, 'table:number-rows-spanned');
      cells.push({ blocks, ...(span > 1 && { span }), ...(down > 1 && { down }), ...(lead.length && { skip: lead.length }), keep: { open: openTag(s, tc), before: between, lead, tail: [], repeat, span, down } });
      between = '';
      lead = [];
    }
    return { cells, ...(lead.length && { skip: lead.length }), keep: { open: openTag(s, tr), after: between, lead, wraps: wraps.map((w) => [s.slice(w.start, w.open), w.name]) } };
  });
  const table: Table = sealed({ type: 'table', id: model.nextId++, rows, keep: { src: slice(s, t), before, open: openTag(s, t), head } });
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
  private headings = new Set<number>();
  private sheet = '';
  private manifest = '';
  private pictures = 0;
  constructor(readonly s: Source) {}
  private fresh(prefix: string) { let n = ''; do n = `${prefix}${++this.made}`; while (this.s.auto.has(n) || this.s.lists.has(n) || this.s.text.includes(`"${n}"`)); return n; }
  style(family: 'text' | 'paragraph', parent: string, para: Record<string, string>, text: Record<string, string>): string {
    const attrs = (a: Record<string, string>) => Object.entries(a).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
    const body = `${Object.keys(para).length ? `<style:paragraph-properties${attrs(para)}/>` : ''}${Object.keys(text).length ? `<style:text-properties${attrs(text)}/>` : ''}`;
    const key = `${family}|${parent}|${body}`;
    let name = this.cache.get(key);
    if (!name) {
      name = this.fresh(family === 'text' ? 'MsT' : 'MsP');
      this.cache.set(key, name);
      this.styles += `<style:style style:name="${name}" style:family="${family}"${parent ? ` style:parent-style-name="${esc(parent)}"` : ''}>${body}</style:style>`;
    }
    return name;
  }
  list(kind: 'bullet' | 'number', old: string): string {
    if (old && (this.s.lists.get(old)?.[0] ?? 'bullet') === kind) return old;
    let name = this.cache.get(`list|${kind}`);
    if (!name) {
      name = this.fresh('MsL');
      this.cache.set(`list|${kind}`, name);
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
    if (!this.s.named.has(name) && !this.headings.has(n)) {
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

function textProps(extra: Extra, name: string, look: Look): string {
  const old = extra.s.auto.get(name), was = lookOf(old?.text);
  const same = (['bold', 'italic', 'underline', 'strike', 'color', 'highlight', 'font', 'size'] as const).every((k) => look[k] === was[k]);
  if (same) return name;
  const t: Record<string, string> = { ...old?.text };
  const put = (changed: boolean, keys: string[], value: string | undefined) => { if (!changed) return; for (const k of keys) delete t[k]; if (value !== undefined) t[keys[0]] = value; };
  const hex = (c?: string) => (/^[0-9a-f]{6}$/i.test(c ?? '') ? `#${c!.toLowerCase()}` : undefined);
  const flag = (v: boolean | undefined, yes: string, no: string) => (v === undefined ? undefined : v ? yes : no);
  put(look.bold !== was.bold, ['fo:font-weight'], flag(look.bold, 'bold', 'normal'));
  put(look.italic !== was.italic, ['fo:font-style'], flag(look.italic, 'italic', 'normal'));
  put(look.underline !== was.underline, ['style:text-underline-style'], flag(look.underline, 'solid', 'none'));
  put(look.strike !== was.strike, ['style:text-line-through-style'], flag(look.strike, 'solid', 'none'));
  put(look.color !== was.color, ['fo:color'], hex(look.color));
  put(look.highlight !== was.highlight, ['fo:background-color'], hex(look.highlight));
  put(look.font !== was.font, ['fo:font-family', 'style:font-name'], look.font);
  put(look.size !== was.size, ['fo:font-size'], look.size && look.size > 0 ? `${Math.min(1638, look.size)}pt` : undefined);
  // The parent of a named style is that style itself.
  return Object.keys(t).length || old ? extra.style('text', old ? old.parent : name, old?.para ?? {}, t) : name;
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
  if (i.type === 'tab') return '<text:tab/>';
  if (i.type === 'break') return '<text:line-break/>';
  const xml: string = i.keep?.xml ?? '';
  if (!xml) return extra.picture(i);
  const root = parseXml(xml, ['a picture', '一張圖片']), now = { width: i.width, height: i.height, alt: i.alt };
  const was = { width: pixels(root.at['svg:width']), height: pixels(root.at['svg:height']), alt: ((a) => (a ? textOf(xml, a) : ''))(kid(root, 'svg:desc') ?? kid(root, 'svg:title')) };
  if (print(now) === print(was)) return xml;
  let out = xml;
  if (was.width && now.width !== was.width) out = out.replace(/svg:width="[^"]*"/, `svg:width="${(now.width * 2.54 / 96).toFixed(3)}cm"`);
  if (was.height && now.height !== was.height) out = out.replace(/svg:height="[^"]*"/, `svg:height="${(now.height * 2.54 / 96).toFixed(3)}cm"`);
  if (now.alt !== was.alt) out = out.replace(/<svg:desc>[\s\S]*?<\/svg:desc>|<svg:desc\/>/, '').replace(/<\/draw:frame>$/, `<svg:desc>${esc(now.alt)}</svg:desc></draw:frame>`);
  return out;
}

function inlines(list: Inline[], extra: Extra): string {
  const state = { spaced: true };
  let out = '';
  for (let i = 0; i < list.length;) {
    const href = list[i].link || '';
    let j = i + 1;
    while (j < list.length && (list[j].link || '') === href) j++;
    let inner = '';
    for (let a = i; a < j;) {
      const nameOf = (x: Inline) => { const r: string = x.keep?.r ?? ''; if (x.type === 'kept' || x.type === 'image') return r; const { type, keep, link, text, page, ...look } = x as any; return textProps(extra, r, look); };
      const name = nameOf(list[a]);
      let part_ = inlineOf(list[a], extra, state), b = a + 1;
      while (b < j && nameOf(list[b]) === name) part_ += inlineOf(list[b++], extra, state);
      inner += name ? `<text:span text:style-name="${esc(name)}">${part_}</text:span>` : part_;
      a = b;
    }
    if (!href) out += inner;
    else {
      const kept = list.slice(i, j).every((x) => x.keep) && extra.s.text.includes(`xlink:href="${esc(href)}"`);
      if (!kept && !safeLink(href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
      out += `<text:a xlink:type="simple" xlink:href="${esc(href)}">${inner}</text:a>`;
    }
    i = j;
  }
  return out;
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
    if (restyle || p.heading !== was.heading || p.align !== was.align || breakBefore !== was.pageBreakBefore) {
      const old = extra.s.auto.get(style);
      const base = p.heading !== was.heading ? (p.heading ? extra.heading(Math.min(6, p.heading)) : 'Standard') : old ? old.parent : style || 'Standard';
      const para: Record<string, string> = { ...old?.para };
      if (p.align !== was.align) { delete para['fo:text-align']; if (p.align) para['fo:text-align'] = p.align === 'left' ? 'start' : p.align === 'right' ? 'end' : p.align === 'center' ? 'center' : 'justify'; }
      if (breakBefore) para['fo:break-before'] = 'page'; else delete para['fo:break-before'];
      style = extra.style('paragraph', base, para, old?.text ?? {});
    }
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
  let head: string = k?.head ?? column;
  if (k && cols !== k.cols) head = head.replace(/<table:table-column(s)?\b[^>]*(\/>|>[\s\S]*?<\/table:table-column(s)?>)/g, '') + column;
  const covered = (kept: string[] | undefined, n: number) => (kept ?? []).slice(0, n).join('') + '<table:covered-table-cell/>'.repeat(Math.max(0, n - (kept?.length ?? 0)));
  const cell = (c: Cell) => {
    const span = c.span ?? 1, down = c.down ?? 1, keep = c.keep;
    let open: string = keep?.open ?? '<table:table-cell office:value-type="string">';
    if (keep?.copy) open = open.replace(/\sxml:id="[^"]*"/g, '');
    if (span !== (keep?.span ?? 1) || down !== (keep?.down ?? 1) || (keep?.copy && down > 1)) {
      const set = (name: string, n: number) => (n > 1 ? ` table:number-${name}="${n}"` : '');
      open = open.replace(/\stable:number-(columns-spanned|rows-spanned|columns-repeated)="[^"]*"/g, '').replace(/>$/, `${set(keep?.repeat ? 'columns-repeated' : 'columns-spanned', span)}${set('rows-spanned', down)}>`);
    }
    const own = keep && !keep.copy;
    return `${own ? keep.before : ''}${covered(own ? keep.lead : undefined, c.skip ?? 0)}${open}${c.blocks.map((b) => blockXml(b, extra)).join('') || '<text:p/>'}</table:table-cell>${keep?.repeat ? '' : covered(own ? keep.tail : undefined, span - 1)}`;
  };
  let out = '', open: [string, string][] = [];
  const close = (to: number) => { while (open.length > to) out += `</${open.pop()![1]}>`; };
  for (const r of t.rows) {
    const wraps: [string, string][] = r.keep?.wraps ?? [];
    let same = 0;
    while (same < open.length && same < wraps.length && open[same][0] === wraps[same][0]) same++;
    close(same);
    for (const w of wraps.slice(same)) { out += w[0]; open.push(w); }
    out += `${r.keep?.open ?? '<table:table-row>'}${r.cells.map(cell).join('')}${covered(r.keep && !r.keep.copy ? r.keep.lead : undefined, r.skip ?? 0)}${r.keep && !r.keep.copy ? r.keep.after : ''}</table:table-row>`;
  }
  close(0);
  return `${k?.open ?? '<table:table>'}${head}${out}</table:table>`;
}

function blockXml(b: Block, extra: Extra): string {
  const before: string = b.keep?.before ?? '';
  if (b.type === 'kept') return before + b.keep!.src;
  if (unchanged(b) && b.keep!.src) return before + b.keep!.src;
  return before + (b.type === 'table' ? tableXml(b, extra) : paragraphXml(b, extra));
}

/** Consecutive list paragraphs, written as one nested list. */
function listXml(run: Paragraph[], extra: Extra): string {
  const units = extra.s.units, unit = units[run[0].keep?.unit];
  // Untouched means the same paragraphs in the same order, none of them changed.
  if (unit && run.length === unit.ids.length && run.every((p, i) => p.id === unit.ids[i] && unchanged(p))) return unit.before + unit.src;
  let at = 0;
  const level = (p: Paragraph) => Math.min(8, Math.max(0, p.list!.level));
  const xml = (p: Paragraph) => (p.keep?.src && unchanged(p) ? p.keep.src : paragraphXml(p, extra));
  const nest = (depth: number, style: string): string => {
    // The list and item tags as they were read, so numbering and the like stay.
    let open: string = run[at].keep?.lists?.[depth] ?? '<text:list>';
    if (style && !open.includes(` text:style-name="${esc(style)}"`)) open = open.replace(/\stext:style-name="[^"]*"/, '').replace(/>$/, ` text:style-name="${esc(style)}">`);
    if (extra.opened.has(open)) open = open.replace(/\sxml:id="[^"]*"/, '');
    extra.opened.add(open);
    let items = '';
    while (at < run.length && level(run[at]) >= depth) {
      let item = '', tag = '<text:list-item>';
      if (level(run[at]) === depth) { const p = run[at++]; tag = p.keep?.item ?? tag; item = xml(p); }
      while (at < run.length) {
        if (level(run[at]) > depth) item += nest(depth + 1, '');
        else if (level(run[at]) === depth && run[at].keep?.cont) item += xml(run[at++]);
        else break;
      }
      items += `${tag}${item}</text:list-item>`;
    }
    return `${open}${items}</text:list>`;
  };
  const kind = run[0].list!.kind;
  // A list that already reads as the kind wanted keeps its style, or its lack of one.
  const style = unit && kind === (extra.s.lists.get(unit.style)?.[0] ?? 'bullet') ? unit.style : extra.list(kind, unit?.style ?? '');
  return (unit?.before ?? '') + nest(0, style);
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
      if (u === undefined && next.list.level === 0 && next.list.kind !== first.list.kind) break;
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
