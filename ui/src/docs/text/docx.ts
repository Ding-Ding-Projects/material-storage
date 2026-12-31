// Word documents. Only the body of the main part is ever written again, and in it only the blocks that were changed;
// an edited paragraph keeps every property and mark that the editor has no name for.
import { Block, Cell, DocModel, Inline, List, Look, Paragraph, Picture, Row, Table, print, safeLink, sealed, tableWidth, unchanged } from './model';
import { damaged, DocError } from './limits';
import { part, readZip, writeZip, Zip } from './zip';
import { append, declare, deep, El, esc, every, guard, kid, parseXml, slice, textOf, xmlText } from './xml';
import { EXT, sniff } from './picture';

const NS = 'http://schemas.openxmlformats.org';
const W = `${NS}/wordprocessingml/2006/main`, R = `${NS}/officeDocument/2006/relationships`;
const REL = `${NS}/officeDocument/2006/relationships/`;
const EMU = 9525;
const HIGHLIGHT: Record<string, string> = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '00008B', darkCyan: '008B8B', darkGreen: '006400', darkMagenta: '8B008B', darkRed: '8B0000', darkYellow: '808000', darkGray: 'A9A9A9', lightGray: 'D3D3D3', black: '000000', white: 'FFFFFF' };
const TCPR = 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark headers cellIns cellDel cellMerge tcPrChange';
const order = (s: string) => new Map(s.split(' ').map((n, i) => [`w:${n}`, i]));
const RPR = order('ins del moveFrom moveTo rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange');
const PPR = order('pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange');

interface Rel { type: string; target: string; external: boolean }
interface Style { heading: number; numId?: string; level: number }
interface Source { zip: Zip; main: string; dir: string; text: string; head: string; tail: string; rels: Map<string, Rel>; styles: Map<string, Style>; nums: Map<string, string[]> }

const val = (e: El | undefined) => e?.at['w:val'];
const on = (e: El | undefined) => (e ? !['0', 'false', 'off', 'none'].includes(val(e) ?? '') : undefined);
const near = (dir: string, target: string) => {
  const out: string[] = [];
  for (const s of (target.startsWith('/') ? target.slice(1) : dir + target).split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s);
  return out.join('/');
};
const relsOf = (name: string) => name.replace(/([^/]*)$/, '_rels/$1.rels');

function readRels(zip: Zip, name: string): Map<string, Rel> {
  const data = part(zip, name), out = new Map<string, Rel>();
  if (data) for (const r of parseXml(xmlText(data, name), name).kids) out.set(r.at.Id, { type: (r.at.Type ?? '').split('/').pop()!, target: r.at.Target ?? '', external: r.at.TargetMode === 'External' });
  return out;
}

export function openDocx(bytes: Uint8Array, name: string, zip = readZip(bytes)): DocModel {
  for (const e of zip.entries) if (/\.(xml|rels|vml)$/i.test(e.name)) guard(e.data);
  const start = [...readRels(zip, '_rels/.rels').values()].find((r) => r.type === 'officeDocument');
  const main = near('', start?.target ?? 'word/document.xml'), dir = main.replace(/[^/]*$/, '');
  const data = part(zip, main);
  if (!data || !part(zip, '[Content_Types].xml')) throw damaged('it has no main text', '冇正文');
  const text = xmlText(data, main), root = parseXml(text, main), body = kid(root, 'w:body');
  if (!body || ![W, 'http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(root.at['xmlns:w'])) throw new DocError('This Word document is written in a way this editor cannot change safely.', '呢份 Word 文件嘅寫法，呢個編輯器冇辦法安全咁改。');
  const source: Source = { zip, main, dir, text, head: '', tail: '', rels: readRels(zip, relsOf(main)), styles: new Map(), nums: new Map() };
  const side = (type: string, usual: string) => { const r = [...source.rels.values()].find((x) => x.type === type); const n = near(dir, r?.target ?? usual); const d = part(zip, n); return d ? { text: xmlText(d, n), name: n } : null; };
  const styles = side('styles', 'styles.xml');
  if (styles) for (const s of parseXml(styles.text, styles.name).kids) if (s.name === 'w:style') {
    const id = s.at['w:styleId'], p = kid(s, 'w:pPr'), numPr = kid(p, 'w:numPr');
    const h = /^heading ([1-6])$/i.exec(val(kid(s, 'w:name')) ?? '') ?? /^Heading([1-6])$/.exec(id ?? '');
    const outline = Number(val(kid(p, 'w:outlineLvl')) ?? 9);
    source.styles.set(id, { heading: h ? +h[1] : outline < 6 ? outline + 1 : 0, numId: val(kid(numPr, 'w:numId')), level: Number(val(kid(numPr, 'w:ilvl')) ?? 0) });
  }
  const numbering = side('numbering', 'numbering.xml');
  if (numbering) {
    const top = parseXml(numbering.text, numbering.name), abstract = new Map<string, string[]>();
    for (const a of top.kids) if (a.name === 'w:abstractNum') {
      const levels: string[] = [];
      for (const l of a.kids) if (l.name === 'w:lvl') levels[Number(l.at['w:ilvl'])] = val(kid(l, 'w:numFmt')) ?? 'decimal';
      abstract.set(a.at['w:abstractNumId'], levels);
    }
    for (const n of top.kids) if (n.name === 'w:num') source.nums.set(n.at['w:numId'], abstract.get(val(kid(n, 'w:abstractNumId')) ?? '') ?? []);
  }
  const model: DocModel = { kind: 'docx', name, blocks: [], notes: notes(zip, source), nextId: 1, source };
  const kids = body.kids.filter((k, i) => !(k.name === 'w:sectPr' && i === body.kids.length - 1));
  let at = body.open;
  for (const k of kids) { model.blocks.push(block(model, text, k, text.slice(at, k.start))); at = k.end; }
  source.head = text.slice(0, body.open);
  source.tail = text.slice(at);
  return model;
}

function notes(zip: Zip, s: Source): string[] {
  const out: string[] = [];
  const found = (re: RegExp) => zip.entries.filter((e) => re.test(e.name)).map((e) => e.name);
  const say = (names: string[], en: string, yue: string) => { if (names.length) out.push(new DocError(`${en}: ${names.join(', ')}`, `${yue}：${names.join('、')}`).message); };
  say(found(/vbaProject\.bin$|vbaData\.xml$/i), 'This document has macros. They are kept and never run', '呢份文件有巨集。會原封保留，永遠唔會執行');
  say(found(/(embeddings|activeX)\//i), 'Embedded objects are kept and never opened', '嵌入物件會保留，唔會打開');
  say([...s.rels.values()].filter((r) => r.external && r.type !== 'hyperlink').map((r) => r.target.slice(0, 200)), 'Things kept elsewhere are never loaded', '放喺其他地方嘅嘢唔會載入');
  return out;
}

/* ---------- reading ---------- */

function block(model: DocModel, s: string, e: El, before: string): Block {
  if (e.name === 'w:p') return paragraphOf(model, s, e, before);
  if (e.name === 'w:tbl') return tableOf(model, s, e, before);
  const words = every(e, 'w:t').map((t) => textOf(s, t)).join('');
  return sealed({ type: 'kept', id: model.nextId++, label: words || e.name === 'w:sdt' ? 'Content control' : '', text: words, keep: { src: slice(s, e), before } });
}

function lookOf(rPr: El | undefined): Look {
  const look: Look = {};
  if (!rPr) return look;
  const flag = (k: 'bold' | 'italic' | 'strike', n: string) => { const v = on(kid(rPr, n)); if (v !== undefined) look[k] = v; };
  flag('bold', 'w:b'); flag('italic', 'w:i'); flag('strike', 'w:strike');
  const u = kid(rPr, 'w:u');
  if (u) look.underline = (val(u) ?? 'none') !== 'none';
  const color = val(kid(rPr, 'w:color')), hi = val(kid(rPr, 'w:highlight')), fill = kid(rPr, 'w:shd')?.at['w:fill'];
  if (/^[0-9a-f]{6}$/i.test(color ?? '')) look.color = color!.toUpperCase();
  if (HIGHLIGHT[hi ?? '']) look.highlight = HIGHLIGHT[hi!]; else if (/^[0-9a-f]{6}$/i.test(fill ?? '')) look.highlight = fill!.toUpperCase();
  const fonts = kid(rPr, 'w:rFonts'), font = fonts?.at['w:ascii'] ?? fonts?.at['w:hAnsi'], size = Number(val(kid(rPr, 'w:sz')));
  if (font) look.font = font;
  if (size > 0) look.size = size / 2;
  return look;
}

function propsOf(source: Source, pPr: El | undefined) {
  const style = source.styles.get(val(kid(pPr, 'w:pStyle')) ?? '');
  const outline = Number(val(kid(pPr, 'w:outlineLvl')) ?? 9);
  const numPr = kid(pPr, 'w:numPr');
  const numId = val(kid(numPr, 'w:numId')) ?? style?.numId;
  const level = Number(val(kid(numPr, 'w:ilvl')) ?? style?.level ?? 0) || 0;
  const list: List | null = numId && numId !== '0' ? { kind: source.nums.get(numId)?.[level] === 'bullet' ? 'bullet' : 'number', level } : null;
  const jc = val(kid(pPr, 'w:jc')) ?? '';
  const align = ({ left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify' } as const)[jc as 'left'] ?? '';
  return { heading: outline < 6 ? outline + 1 : style?.heading ?? 0, list, align, pageBreakBefore: !!on(kid(pPr, 'w:pageBreakBefore')), numId, styleList: !!style?.numId };
}

const tag = (s: string, e: El) => s.slice(e.start, e.open).replace(/\/>$/, '>');
const kept = (s: string, xml: string, label: string, e: El, link?: string): Inline => ({ type: 'kept', label, text: ['w:del', 'w:moveFrom'].includes(e.name) ? '' : every(e, 'w:t').map((t) => textOf(s, t)).join(''), keep: { xml }, ...(link !== undefined && { link }) });
const LABEL: Record<string, string> = { 'w:ins': 'Tracked insertion', 'w:moveTo': 'Tracked insertion', 'w:del': 'Tracked deletion', 'w:moveFrom': 'Tracked deletion', 'w:commentRangeStart': 'Comment', 'w:commentRangeEnd': 'Comment', 'w:commentReference': 'Comment', 'w:footnoteReference': 'Footnote', 'w:endnoteReference': 'Endnote', 'w:fldSimple': 'Field', 'w:sdt': 'Content control', 'w:object': 'Embedded object', 'w:pict': 'Drawing', 'w:drawing': 'Drawing', 'm:oMath': 'Formula', 'm:oMathPara': 'Formula', 'mc:AlternateContent': 'Drawing', 'w:sym': 'Symbol' };

function paragraphOf(model: DocModel, s: string, p: El, before: string): Paragraph {
  const source = model.source as Source, pPr = kid(p, 'w:pPr');
  const { numId, styleList, ...props } = propsOf(source, pPr);
  const inlines: Inline[] = [];
  const children = p.kids.filter((k) => k !== pPr);
  const fld = (e: El, type: string) => every(e, 'w:fldChar').filter((f) => f.at['w:fldCharType'] === type).length;
  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    if (fld(c, 'begin') > fld(c, 'end')) {
      // A field spread over several runs is one thing: taking a piece of it away would break it.
      let open = 0, j = i;
      for (; j < children.length; j++) { open += fld(children[j], 'begin') - fld(children[j], 'end'); if (open <= 0) break; }
      if (j < children.length) {
        const whole = children.slice(i, j + 1);
        inlines.push({ type: 'kept', label: 'Field', text: whole.flatMap((e) => every(e, 'w:t')).map((t) => textOf(s, t)).join(''), keep: { xml: s.slice(c.start, children[j].end) } });
        i = j;
        continue;
      }
      inlines.push(kept(s, slice(s, c), 'Field', c));
      continue;
    }
    if (c.name === 'w:r') { if (fld(c, 'begin') || fld(c, 'end') || fld(c, 'separate') || deep(c, 'w:instrText')) inlines.push(kept(s, slice(s, c), 'Field', c)); else run(model, s, c, inlines); continue; }
    if (c.name === 'w:hyperlink' && c.kids.length && c.kids.every((r) => r.name === 'w:r' && !deep(r, 'w:fldChar') && !deep(r, 'w:instrText'))) {
      const rel = source.rels.get(c.at['r:id']);
      const href = rel ? rel.target + (c.at['w:anchor'] ? `#${c.at['w:anchor']}` : '') : c.at['w:anchor'] ? `#${c.at['w:anchor']}` : '';
      const link = { open: tag(s, c), href };
      const from = inlines.length;
      for (const r of c.kids) run(model, s, r, inlines);
      for (const piece of inlines.slice(from)) { piece.link = href; piece.keep = { ...piece.keep, link, ...(piece.type === 'kept' && { wrapped: true }) }; }
      continue;
    }
    inlines.push(kept(s, slice(s, c), LABEL[c.name] ?? '', c));
  }
  return sealed({ type: 'paragraph', id: model.nextId++, ...props, inlines, keep: { src: slice(s, p), before, open: tag(s, p), pPr: pPr ? slice(s, pPr) : '', sect: ((x) => (x ? slice(s, x) : ''))(kid(pPr, 'w:sectPr')), was: { ...props }, numId, styleList } });
}

function run(model: DocModel, s: string, r: El, out: Inline[]) {
  const rPr = kid(r, 'w:rPr'), raw = rPr ? slice(s, rPr) : '', look = lookOf(rPr);
  let words: (Inline & { type: 'text' }) | null = null;
  for (const c of r.kids) {
    if (c === rPr) continue;
    if (c.name === 'w:t') {
      if (words) words.text += textOf(s, c); else out.push(words = { type: 'text', text: textOf(s, c), ...look, keep: { r: raw } });
      continue;
    }
    words = null;
    const own = `<w:r>${raw}${slice(s, c)}</w:r>`;
    const type = c.at['w:type'];
    if (c.name === 'w:tab') out.push({ type: 'tab', ...look, keep: { r: raw } });
    else if (c.name === 'w:br' && (type === 'page' || !type || type === 'textWrapping')) out.push({ type: 'break', page: type === 'page', ...look, keep: { r: raw } });
    else if (c.name === 'w:drawing' && deep(c, 'a:blip')) out.push(picture(model.source, s, c, raw));
    else out.push(kept(s, own, LABEL[c.name] ?? '', c));
  }
}

function picture(source: Source, s: string, d: El, raw: string): Picture {
  const blip = deep(d, 'a:blip'), extent = deep(d, 'wp:extent'), doc = deep(d, 'wp:docPr');
  const rid = blip.at['r:embed'], rel = source.rels.get(rid ?? blip.at['r:link']);
  const data = rid && rel && !rel.external ? part(source.zip, near(source.dir, rel.target)) : undefined;
  const info = data && sniff(data);
  const shown = { width: Math.round(Number(extent?.at.cx ?? 0) / EMU) || info?.width || 100, height: Math.round(Number(extent?.at.cy ?? 0) / EMU) || info?.height || 100, alt: doc?.at.descr ?? '' };
  return { type: 'image', data: info ? data! : null, mime: info?.mime ?? '', ...shown, ...(rel?.external && { remote: rel.target }), keep: { r: raw, xml: slice(s, d), was: shown } };
}

function tableOf(model: DocModel, s: string, t: El, before: string): Table {
  const rows: Row[] = [];
  let pending = '', head = '';
  for (const tr of t.kids) {
    if (tr.name !== 'w:tr') { pending += slice(s, tr); continue; }
    if (!rows.length) { head = pending; pending = ''; }
    const cells: Cell[] = [];
    let between = '', top = '';
    for (const tc of tr.kids) {
      if (tc.name === 'w:trPr' || tc.name === 'w:tblPrEx') { top += slice(s, tc); continue; }
      if (tc.name !== 'w:tc') { between += slice(s, tc); continue; }
      const tcPr = kid(tc, 'w:tcPr');
      let at = tcPr?.end ?? tc.open;
      const blocks = tc.kids.filter((k) => k !== tcPr).map((k) => { const b = block(model, s, k, s.slice(at, k.start)); at = k.end; return b; });
      const span = Number(val(kid(tcPr, 'w:gridSpan')) ?? 1) || 1;
      cells.push({ blocks, ...(span > 1 && { span }), keep: { open: tag(s, tc), tcPr: tcPr ? slice(s, tcPr) : '', before: between, span } });
      between = '';
    }
    const trPr = kid(tr, 'w:trPr'), front = Number(val(kid(trPr, 'w:gridBefore')) ?? 0) || 0, back = Number(val(kid(trPr, 'w:gridAfter')) ?? 0) || 0;
    if (front && cells[0]) cells[0].skip = front;
    rows.push({ cells, ...(back && { skip: back }), keep: { open: tag(s, tr), head: top, after: between, before: pending, front, back } });
    pending = '';
  }
  const table: Table = sealed({ type: 'table', id: model.nextId++, rows, keep: { src: slice(s, t), before, open: tag(s, t), head: rows.length ? head : pending, after: rows.length ? pending : '' } });
  table.keep!.cols = tableWidth(table);
  return table;
}
/* ---------- writing ---------- */

/** What a save adds to the package: relationships, pictures, styles and numbering, each only when needed. */
class Extra {
  changes = new Map<string, Uint8Array>();
  private texts = new Map<string, string>();
  private lists = new Map<string, string>();
  private headings = new Map<number, string>();
  private made = 0;
  private drawing: number;
  constructor(private s: Source) { this.drawing = Math.max(0, ...[...s.text.matchAll(/<wp:docPr[^>]*\sid="(\d+)"/g)].map((m) => +m[1])); }
  private read(name: string, empty: string) { return this.texts.get(name) ?? (part(this.s.zip, name) ? xmlText(part(this.s.zip, name)!, name) : empty); }
  private write(name: string, text: string) { this.texts.set(name, text); this.changes.set(name, new TextEncoder().encode(text)); }
  private unused(stem: string, ext: string) { let n = 1; while (part(this.s.zip, `${stem}${n}${ext}`) || this.changes.has(`${stem}${n}${ext}`)) n++; return `${stem}${n}${ext}`; }
  rel(type: string, target: string, external = false) {
    const name = relsOf(this.s.main), text = this.read(name, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS}/package/2006/relationships"></Relationships>`);
    let id = '';
    do id = `rIdMs${++this.made}`; while (text.includes(`"${id}"`));
    this.write(name, append(text, `<Relationship Id="${id}" Type="${REL}${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`));
    return id;
  }
  private type(add: string, has: (t: string) => boolean) { const t = this.read('[Content_Types].xml', ''); if (!has(t)) this.write('[Content_Types].xml', append(t, add)); }
  picture(i: Picture): string {
    const info = i.data && sniff(i.data);
    if (!info) throw new DocError('Only PNG, JPEG, GIF, BMP and WebP pictures can be put in.', '只可以放 PNG、JPEG、GIF、BMP 同 WebP 圖片。');
    const ext = EXT[info.mime], name = this.unused(`${this.s.dir}media/image`, `.${ext}`);
    this.changes.set(name, i.data!);
    this.type(`<Default Extension="${ext}" ContentType="${info.mime}"/>`, (t) => new RegExp(`Extension="${ext}"`, 'i').test(t));
    const rid = this.rel('image', name.slice(this.s.dir.length)), id = ++this.drawing;
    const cx = Math.max(1, Math.round(i.width * EMU)), cy = Math.max(1, Math.round(i.height * EMU)), D = `${NS}/drawingml/2006`;
    return `<w:drawing><wp:inline xmlns:wp="${D}/wordprocessingDrawing" xmlns:a="${D}/main" xmlns:pic="${D}/picture" xmlns:r="${R}"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(i.alt)}"/><a:graphic><a:graphicData uri="${D}/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
  }
  private sidePart(kind: 'styles' | 'numbering') {
    const rel = [...this.s.rels.values()].find((r) => r.type === kind), name = near(this.s.dir, rel?.target ?? `${kind}.xml`);
    if (!part(this.s.zip, name) && !this.changes.has(name)) {
      this.write(name, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${kind} xmlns:w="${W}"></w:${kind}>`);
      if (!rel) this.rel(kind, `${kind}.xml`);
      this.type(`<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`, (t) => t.includes(`"/${name}"`));
    }
    return { name, text: this.read(name, '') };
  }
  heading(n: number) {
    let id = this.headings.get(n) ?? [...this.s.styles].find(([, x]) => x.heading === n)?.[0];
    if (!id) {
      id = `Heading${n}`;
      const { name, text } = this.sidePart('styles');
      this.write(name, append(text, `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="heading ${n}"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[36, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`));
    }
    this.headings.set(n, id);
    return id;
  }
  list(list: List, old?: string): string {
    // The paragraph's own list still serves when its level there is of the kind asked for.
    if (old && this.s.nums.has(old) && (this.s.nums.get(old)![list.level] === 'bullet') === (list.kind === 'bullet')) return old;
    let id = this.lists.get(list.kind) ?? (list.kind === 'bullet' ? [...this.s.nums].find(([, l]) => l[0] === 'bullet')?.[0] : undefined);
    if (!id) {
      const { name, text } = this.sidePart('numbering');
      const next = (re: RegExp) => Math.max(0, ...[...text.matchAll(re)].map((m) => +m[1])) + 1;
      const a = next(/w:abstractNumId="(\d+)"/g);
      id = String(next(/w:numId="(\d+)"/g));
      const levels = Array.from({ length: 9 }, (_, l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${list.kind === 'bullet' ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][l % 3]}"/><w:lvlText w:val="${list.kind === 'bullet' ? '•' : `%${l + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
      const abstract = `<w:abstractNum w:abstractNumId="${a}">${levels}</w:abstractNum>`;
      const first = text.search(/<w:num[\s>]/);
      const withAbstract = first < 0 ? append(text, abstract) : text.slice(0, first) + abstract + text.slice(first);
      this.write(name, append(withAbstract, `<w:num w:numId="${id}"><w:abstractNumId w:val="${a}"/></w:num>`));
    }
    this.lists.set(list.kind, id);
    return id;
  }
}

/** The children of a property element, by name, so single ones can be swapped and the rest left as written. */
function parts(raw: string): [string, string][] {
  return raw ? parseXml(raw, ['a property', '一項屬性']).kids.map((k) => [k.name, slice(raw, k)]) : [];
}
function joined(tagName: string, list: [string, string][], ranks: Map<string, number>) {
  const sorted = list.map((x, i) => [x, i] as const).sort((a, b) => (ranks.get(a[0][0]) ?? 999) - (ranks.get(b[0][0]) ?? 999) || a[1] - b[1]);
  return sorted.length ? `<${tagName}>${sorted.map(([x]) => x[1]).join('')}</${tagName}>` : '';
}

function rPrOf(raw: string, look: Look): string {
  const was = lookOf(raw ? parseXml(raw, ['a property', '一項屬性']) : undefined);
  let list = parts(raw), changed = false;
  const swap = (names: string[], xml: [string, string][]) => { list = list.filter(([n]) => !names.includes(n)).concat(xml); changed = true; };
  const flag = (k: 'bold' | 'italic' | 'strike', ...names: string[]) => { if (look[k] !== was[k]) swap(names, look[k] === undefined ? [] : names.map((n) => [n, look[k] ? `<${n}/>` : `<${n} w:val="0"/>`])); };
  flag('bold', 'w:b', 'w:bCs'); flag('italic', 'w:i', 'w:iCs'); flag('strike', 'w:strike');
  if (look.underline !== was.underline) swap(['w:u'], look.underline === undefined ? [] : [['w:u', `<w:u w:val="${look.underline ? 'single' : 'none'}"/>`]]);
  const hex = (c?: string) => (/^[0-9a-f]{6}$/i.test(c ?? '') ? c!.toUpperCase() : undefined);
  if (look.color !== was.color) swap(['w:color'], hex(look.color) ? [['w:color', `<w:color w:val="${hex(look.color)}"/>`]] : []);
  if (look.highlight !== was.highlight) {
    const c = hex(look.highlight), named = Object.keys(HIGHLIGHT).find((k) => HIGHLIGHT[k] === c);
    swap(['w:highlight', 'w:shd'], !c ? [] : named ? [['w:highlight', `<w:highlight w:val="${named}"/>`]] : [['w:shd', `<w:shd w:val="clear" w:color="auto" w:fill="${c}"/>`]]);
  }
  if (look.font !== was.font) swap(['w:rFonts'], look.font ? [['w:rFonts', `<w:rFonts w:ascii="${esc(look.font)}" w:hAnsi="${esc(look.font)}" w:eastAsia="${esc(look.font)}" w:cs="${esc(look.font)}"/>`]] : []);
  if (look.size !== was.size) { const half = Math.round(Math.min(1638, Math.max(1, look.size || 0)) * 2); swap(['w:sz', 'w:szCs'], look.size ? [['w:sz', `<w:sz w:val="${half}"/>`], ['w:szCs', `<w:szCs w:val="${half}"/>`]] : []); }
  return changed ? joined('w:rPr', list, RPR) : raw;
}

function pPrOf(p: Paragraph, extra: Extra): string {
  const k = p.keep, was = k?.was ?? { heading: 0, list: null, align: '', pageBreakBefore: false };
  const raw: string = k?.pPr ?? '';
  let list = parts(raw), changed = false;
  const swap = (names: string[], xml: string[] = []) => { list = list.filter(([n]) => !names.includes(n)).concat(xml.map((x, i) => [names[i], x])); changed = true; };
  if (p.heading !== was.heading) {
    swap(['w:outlineLvl']);
    swap(['w:pStyle'], p.heading ? [`<w:pStyle w:val="${esc(extra.heading(Math.min(6, Math.max(1, p.heading | 0))))}"/>`] : []);
  }
  if (print(p.list) !== print(was.list)) {
    const level = Math.min(8, Math.max(0, p.list?.level ?? 0));
    const id = p.list ? extra.list({ kind: p.list.kind, level }, k?.numId) : k?.styleList ? '0' : '';
    swap(['w:numPr'], id ? [`<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`] : []);
  }
  if (p.align !== was.align) swap(['w:jc'], p.align ? [`<w:jc w:val="${p.align === 'justify' ? 'both' : ['left', 'center', 'right'].includes(p.align) ? p.align : 'left'}"/>`] : []);
  if (p.pageBreakBefore !== was.pageBreakBefore) swap(['w:pageBreakBefore'], p.pageBreakBefore ? ['<w:pageBreakBefore/>'] : []);
  const sect: string = k?.sect ?? '';
  if (sect !== (list.find(([n]) => n === 'w:sectPr')?.[1] ?? '')) swap(['w:sectPr'], sect ? [sect] : []);
  return changed ? joined('w:pPr', list, PPR) : raw;
}

const words = (t: string) => t.split(/([\t\n])/).map((x) => (x === '\t' ? '<w:tab/>' : x === '\n' ? '<w:br/>' : x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('');

function inlineOf(i: Inline, extra: Extra): string {
  if (i.type === 'kept') return i.keep!.xml;
  const raw: string = i.keep?.r ?? '';
  if (i.type === 'image') {
    let xml: string = i.keep?.xml ?? '';
    if (!xml) return `<w:r>${raw}${extra.picture(i)}</w:r>`;
    const was = i.keep!.was;
    if (i.width !== was.width || i.height !== was.height) xml = xml.replace(/<(wp:extent|a:ext)(\s[^>]*)?\/>/g, (m) => m.replace(/\scx="\d+"/, ` cx="${Math.max(1, Math.round(i.width * EMU))}"`).replace(/\scy="\d+"/, ` cy="${Math.max(1, Math.round(i.height * EMU))}"`));
    if (i.alt !== was.alt) xml = xml.replace(/<wp:docPr(\s[^>]*?)(\/?)>/, (_m, at: string, shut: string) => `<wp:docPr${at.replace(/\sdescr="[^"]*"/, '')} descr="${esc(i.alt)}"${shut}>`);
    return `<w:r>${raw}${xml}</w:r>`;
  }
  const { type, keep, link, ...rest } = i as Inline & { text?: string; page?: boolean };
  const { text, page, ...look } = rest as Look & { text?: string; page?: boolean };
  return `<w:r>${rPrOf(raw, look)}${i.type === 'text' ? words(i.text) : i.type === 'tab' ? '<w:tab/>' : i.page ? '<w:br w:type="page"/>' : '<w:br/>'}</w:r>`;
}

function paragraphXml(p: Paragraph, extra: Extra): string {
  let open: string = p.keep?.open ?? '<w:p>';
  if (p.keep?.copy) open = open.replace(/\sw14:(paraId|textId)="[^"]*"/g, '');
  let out = open + pPrOf(p, extra);
  for (let i = 0; i < p.inlines.length;) {
    const href = p.inlines[i].link || '';
    let j = i + 1;
    while (j < p.inlines.length && (p.inlines[j].link || '') === href) j++;
    const group = p.inlines.slice(i, j), link = group.find((x) => x.keep?.link)?.keep?.link;
    const inner = group.map((x) => inlineOf(x, extra)).join('');
    i = j;
    if (!href) out += inner;
    else if (link && link.href === href) out += `${link.open}${inner}</w:hyperlink>`;
    else {
      if (!safeLink(href)) throw new DocError(`This link is not allowed: ${href}`, `呢條連結唔准用：${href}`);
      out += href.startsWith('#') ? `<w:hyperlink w:anchor="${esc(href.slice(1))}">${inner}</w:hyperlink>` : `<w:hyperlink xmlns:r="${R}" r:id="${extra.rel('hyperlink', href, true)}">${inner}</w:hyperlink>`;
    }
  }
  return `${out}</w:p>`;
}

/** The properties of a cell made to say how many columns it covers. */
function spanned(raw: string, span: number): string {
  const list = parts(raw).filter(([n]) => n !== 'w:gridSpan');
  if (span > 1) list.push(['w:gridSpan', `<w:gridSpan w:val="${span}"/>`]);
  return joined('w:tcPr', list, order(TCPR));
}

function tableXml(t: Table, extra: Extra): string {
  const k = t.keep, cols = tableWidth(t);
  const width = Math.floor(9000 / Math.max(1, cols));
  const grid = `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('');
  let head: string = k?.head ?? `<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>${grid}`;
  if (k && cols !== k.cols) head = head.replace(/<w:tblGrid(\s*\/>|>[\s\S]*<\/w:tblGrid>)/, grid);
  // The columns where the row above has a cell merged downwards: only there can a cell carry one on.
  let above = new Set<number>();
  const filled = t.rows.filter((r) => r.cells.length);
  /** Whether the cell of `row` at column `at` carries on a cell above it. */
  const carries = (row: Row | undefined, at: number) => {
    let x = 0;
    return !!row?.cells.some((c) => { x += c.skip ?? 0; const own = x === at; x += c.span ?? 1; return own && /<w:vMerge\b(?![^>]*restart)[^>]*\/>/.test(c.keep?.tcPr ?? '') && !c.keep?.copy; });
  };
  const rows = filled.map((r, n) => {
    const own = r.keep && !r.keep.copy, merged = new Set<number>();
    let x = 0;
    const cells = r.cells.map((c) => {
      x += c.skip ?? 0;
      const span = c.span ?? 1;
      let tcPr: string = c.keep?.tcPr ?? `<w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>`;
      if (c.keep?.copy) tcPr = tcPr.replace(/<w:(vMerge|hMerge)\b[^>]*\/>/g, '');
      // A new row in the middle of a tall cell is part of it.
      if (c.keep?.copy && above.has(x) && carries(filled[n + 1], x)) tcPr = joined('w:tcPr', [...parts(tcPr).filter(([name]) => name !== 'w:vMerge'), ['w:vMerge', '<w:vMerge/>']], order(TCPR));
      if (span !== (c.keep?.span ?? 1)) tcPr = spanned(tcPr, span);
      const down = /<w:vMerge\b[^>]*\/>/.exec(tcPr)?.[0];
      if (down) { merged.add(x); if (!down.includes('restart') && !above.has(x)) tcPr = tcPr.replace(down, '<w:vMerge w:val="restart"/>'); }
      x += span;
      const last = c.blocks[c.blocks.length - 1];
      return `${c.keep && !c.keep.copy ? c.keep.before : ''}${c.keep?.open ?? '<w:tc>'}${tcPr}${c.blocks.map((b) => blockXml(b, extra)).join('')}${last?.type === 'paragraph' ? '' : '<w:p/>'}</w:tc>`;
    }).join('');
    above = merged;
    let open: string = r.keep?.open ?? '<w:tr>', top: string = r.keep?.head ?? '';
    if (r.keep?.copy) open = open.replace(/\sw14:(paraId|textId)="[^"]*"/g, '');
    // The empty columns at either end of the row, where a column was taken from them.
    for (const [name, now, was] of [['gridBefore', r.cells[0].skip ?? 0, r.keep?.front ?? 0], ['gridAfter', r.skip ?? 0, r.keep?.back ?? 0]] as const)
      if (now !== was) top = top.replace(new RegExp(`<w:${name}\\b[^>]*/>`), now ? `<w:${name} w:val="${now}"/>` : '');
    return `${own ? r.keep!.before : ''}${open}${top}${cells}${own ? r.keep!.after : ''}</w:tr>`;
  }).join('');
  return `${k?.open ?? '<w:tbl>'}${head}${rows}${k?.after ?? ''}</w:tbl>`;
}

function blockXml(b: Block, extra: Extra): string {
  const before = b.keep?.before ?? '';
  if (b.type === 'kept') return before + b.keep!.src;
  if (unchanged(b) && b.keep!.src) return before + b.keep!.src;
  return before + (b.type === 'table' ? tableXml(b, extra) : paragraphXml(b, extra));
}

export function saveDocx(model: DocModel): Uint8Array {
  const s = model.source as Source, extra = new Extra(s);
  const body = model.blocks.map((b) => blockXml(b, extra)).join('');
  let text = s.head + body + s.tail;
  if (text !== s.text) {
    if (/<w:drawing|<w:hyperlink/.test(body) && /\sr:(id|embed)="/.test(body)) text = declare(text, { r: R });
    // What was written must read back as XML before it may replace the old text.
    parseXml(text, ['the written text', '寫出嚟嘅文字']);
    extra.changes.set(s.main, new TextEncoder().encode(text));
  }
  return writeZip(s.zip, extra.changes);
}
