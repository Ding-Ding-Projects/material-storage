// Word, OpenDocument, e-books, rich text and Excel, read and written here. Each of them is a ZIP of
// XML (or text with marks), so what a converter needs is their words, structure, pictures and cells.
import { XMLParser } from 'fast-xml-parser';
import { marked, Token, Tokens } from 'marked';
import { Entries, readZip, writeZip } from './archive';
import { encodeBase64 } from '../bytes';
import { inFont, symbol, symbolField, symbolFont, UNKNOWN } from './symbols';

interface Node { tag: string; at: Record<string, string>; kids: Node[]; text: string }
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false, parseAttributeValue: false, processEntities: true, htmlEntities: true });
const tree = (list: any[]): Node[] => (list ?? []).map((o) => {
  const tag = Object.keys(o).find((k) => k !== ':@') ?? '';
  return tag === '#text' ? { tag, at: {}, kids: [], text: String(o[tag]) } : { tag, at: o[':@'] ?? {}, kids: tree(o[tag]), text: '' };
});
const utf8 = (b?: Uint8Array) => new TextDecoder().decode(b ?? new Uint8Array());
const xml = (files: Entries, name: string): Node => ({ tag: '', at: {}, kids: files[name] ? tree(parser.parse(utf8(files[name]))) : [], text: '' });
const all = (n: Node, tag: string): Node[] => n.kids.flatMap((k) => (k.tag === tag ? [k] : all(k, tag)));
const one = (n: Node | undefined, tag: string): Node | undefined => n?.kids.find((k) => k.tag === tag);
const words = (n: Node): string => n.text + n.kids.map(words).join('');
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const safeLink = (u: string) => (/^(https?:|mailto:|#)/i.test(u.trim()) ? u.trim() : '');
const KIND: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp' };
/** What a reader leaves out of its page: pictures of a kind that cannot be drawn, or that the file does not hold. */
export interface Left { pictures: number; /** It holds comments, which are not shown. */ comments?: boolean; /** Some symbols are not known here. */ symbols?: boolean }
/** How much the repeats of a table may add to a page, in characters. */
const COPIES = 8 << 20;
const drawable = (files: Entries, name: string) => !!KIND[name.split('.').pop()!.toLowerCase()] && !!files[name];
const picture = (files: Entries, name: string, about = '', left?: Left) => { if (!drawable(files, name)) { if (left) left.pictures++; return ''; } return `<img alt="${esc(about)}" src="data:image/${KIND[name.split('.').pop()!.toLowerCase()]};base64,${encodeBase64(files[name])}"/>`; };
const beside = (from: string, to: string) => { const parts = [...from.split('/').slice(0, -1), ...decodeURIComponent(to.split('#')[0]).split('/')]; const out: string[] = []; for (const p of parts) if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); return out.join('/'); };

/** Turns a run of list items with depths into nested lists. */
function lists(items: { depth: number; ordered: boolean; html: string }[]): string {
  let out = ''; const open: string[] = [];
  for (const i of items) {
    while (open.length > i.depth + 1) out += `</li></${open.pop()}>`;
    if (open.length === i.depth + 1) out += '</li>';
    while (open.length < i.depth + 1) { const t = i.ordered ? 'ol' : 'ul'; if (open.length < i.depth) out += `<${t}><li>`; else out += `<${t}>`; open.push(t); }
    out += `<li>${i.html}`;
  }
  while (open.length) out += `</li></${open.pop()}>`;
  return out;
}

/* Reading */

// Elements of a Word document that only wrap what is inside them.
const WRAPS = new Set(['w:sdt', 'w:sdtContent', 'w:ins', 'w:moveTo', 'w:customXml', 'w:smartTag', 'w:fldSimple', 'w:dir', 'w:bdo']);
const holds = (n: Node): boolean => /^(w:t|w:sym|w:txbxContent|a:blip|v:imagedata)$/.test(n.tag) || n.kids.some(holds);
/** The same tree without its wrappers, and with one of the two forms where Word writes a thing twice. */
const unwrapped = (n: Node): Node => ({
  ...n,
  kids: n.kids.flatMap((k) => {
    // Words taken out, or moved to another place, are not part of the document, nor are boxes among them.
    if (k.tag === 'w:del' || k.tag === 'w:moveFrom') return [];
    // A symbol written as a simple field, with nothing shown for it, is handled like any other field.
    if (k.tag === 'w:fldSimple' && symbolField(k.at['w:instr'] ?? '') && !holds(k)) {
      const node = (tag: string, at: Record<string, string>, text = ''): Node => ({ tag, at, text: '', kids: text ? [{ tag: '#text', at: {}, kids: [], text }] : [] });
      return [{ ...node('w:r', {}), kids: [node('w:fldChar', { 'w:fldCharType': 'begin' }), node('w:instrText', {}, k.at['w:instr']), node('w:fldChar', { 'w:fldCharType': 'end' })] }];
    }
    if (k.tag === 'mc:AlternateContent') { const fresh = one(k, 'mc:Choice'), old = one(k, 'mc:Fallback'), take = fresh && (!old || holds(fresh)) ? fresh : old; return take ? unwrapped(take).kids : []; }
    return WRAPS.has(k.tag) ? unwrapped(k).kids : [unwrapped(k)];
  }),
});
/** Elements of that name, not those inside a text box: a box is read as paragraphs of its own. */
const outside = (n: Node, tag: string): Node[] => n.kids.flatMap((k) => (k.tag === tag ? [k] : k.tag === 'w:txbxContent' ? [] : outside(k, tag)));

export function docxToHtml(bytes: Uint8Array, left?: Left): string {
  const files = readZip(bytes);
  const body = one(one(xml(files, 'word/document.xml'), 'w:document'), 'w:body');
  if (!body) throw new Error('This is not a Word document, or it is damaged.');
  const linksOf = (part: string) => new Map(all(xml(files, `word/_rels/${part}.xml.rels`), 'Relationship').map((r) => [r.at.Id, r.at.Target]));
  let links = linksOf('document');
  // A style can be a heading under any name; its outline level says so.
  const heads = new Map<string, number>();
  const boxes = new Map<string, 'pre' | 'blockquote'>();
  for (const s of all(xml(files, 'word/styles.xml'), 'w:style')) {
    const named = /^(?:heading |title$)(\d)?/i.exec(one(s, 'w:name')?.at['w:val'] ?? '');
    const box = one(s, 'w:name')?.at['w:val']?.toLowerCase() ?? '';
    if (s.at['w:type'] === 'paragraph' && /^(source )?code$|^html preformatted$|^plain text$/.test(box)) boxes.set(s.at['w:styleId'], 'pre'); else if (/^(intense )?quote$|^block text$/.test(box)) boxes.set(s.at['w:styleId'], 'blockquote');
    const level = one(one(s, 'w:pPr'), 'w:outlineLvl')?.at['w:val'];
    if (named) heads.set(s.at['w:styleId'], Number(named[1] ?? 1)); else if (level !== undefined && Number(level) < 6) heads.set(s.at['w:styleId'], Number(level) + 1);
  }
  const numbering = xml(files, 'word/numbering.xml');
  const kinds = new Map(all(numbering, 'w:abstractNum').map((a) => [a.at['w:abstractNumId'], new Map(all(a, 'w:lvl').map((l) => [l.at['w:ilvl'], one(l, 'w:numFmt')?.at['w:val'] !== 'bullet']))]));
  const numbers = new Map(all(numbering, 'w:num').map((n) => [n.at['w:numId'], kinds.get(one(n, 'w:abstractNumId')?.at['w:val'] ?? '')]));
  const on = (pr: Node | undefined, tag: string) => { const x = one(pr, tag); return x && !/^(0|false|none)$/.test(x.at['w:val'] ?? ''); };
  const missed = () => { if (left) left.symbols = true; };
  const shape = (font: string | undefined, code: number) => { const s = symbol(font, code); if (s === undefined) missed(); return esc(s ?? UNKNOWN); };
  // A field may run over several runs. A SYMBOL field with nothing written for it shows its character, and
  // a check box of a form its box.
  let field: { code: string; written: boolean; ticked: boolean } | undefined;
  const fields = (c: Node): string => {
    const type = c.at['w:fldCharType'];
    if (c.tag === 'w:instrText') { if (field) field.code += words(c); return ''; }
    if (type === 'begin') {
      const box = one(one(c, 'w:ffData'), 'w:checkBox'), set = one(box, 'w:checked') ?? one(box, 'w:default');
      field = { code: '', written: false, ticked: !!set && !/^(0|false|off)$/.test(set.at['w:val'] ?? '') };
    }
    if (type !== 'end') return '';
    const done = field && !field.written ? field : undefined;
    field = undefined;
    if (done && /^\s*FORMCHECKBOX\b/i.test(done.code)) return done.ticked ? '☒' : '☐';
    const named = done && symbolField(done.code);
    return named ? shape(named.font, named.code) : '';
  };
  const written = (c: Node, font: string | undefined): string => {
    if (field) field.written = true;
    if (c.tag === 'w:sym') return shape(c.at['w:font'], parseInt(c.at['w:char'] ?? '', 16));
    return esc(symbolFont(font) ? inFont(font!, words(c), missed) : words(c));
  };
  const inline = (n: Node): string => n.kids.map((k) => {
    if (k.tag === 'w:r') {
      const pr = one(k, 'w:rPr'), fonts = one(pr, 'w:rFonts')?.at, font = fonts?.['w:ascii'] ?? fonts?.['w:hAnsi'];
      let s = k.kids.map((c) => (c.tag === 'w:t' || c.tag === 'w:sym' ? written(c, font) : c.tag === 'w:fldChar' || c.tag === 'w:instrText' ? fields(c) : c.tag === 'w:ruby' ? guided(c) : c.tag === 'w:tab' ? '\t' : c.tag === 'w:br' || c.tag === 'w:cr' ? '<br/>' : c.tag === 'w:noBreakHyphen' ? '-' : c.tag === 'w:drawing' || c.tag === 'w:pict' || c.tag === 'w:object' ? [...outside(c, 'a:blip').map((b) => b.at['r:embed'] ?? b.at['r:link']), ...outside(c, 'v:imagedata').map((b) => b.at['r:id'])].filter(Boolean).map((r) => picture(files, beside('word/x', links.get(r) ?? ''), outside(c, 'wp:docPr')[0]?.at.descr, left)).join('') : '')).join('');
      if (!s.trim()) return s;
      if (on(pr, 'w:strike')) s = `<del>${s}</del>`;
      if (on(pr, 'w:i')) s = `<em>${s}</em>`;
      if (on(pr, 'w:b')) s = `<strong>${s}</strong>`;
      return s;
    }
    if (k.tag === 'w:hyperlink') { const u = safeLink(links.get(k.at['r:id']) ?? ''); return u ? `<a href="${esc(u)}">${inline(k)}</a>` : inline(k); }
    // An equation keeps its letters, without its shape.
    return k.tag === 'm:oMath' || k.tag === 'm:oMathPara' ? esc(all(k, 'm:t').map(words).join('')) : '';
  }).join('');
  /** Words with a guide to their sound written over them. */
  const guided = (n: Node): string => {
    const base = one(n, 'w:rubyBase'), over = one(n, 'w:rt'), said = base ? inline(base) : '', guide = over ? inline(over).replace(/<[^>]+>/g, '') : '';
    return guide ? `<ruby>${said}<rt>${guide}</rt></ruby>` : said;
  };
  const blocks = (n: Node, bold = true): string => {
    let out = ''; let run: Parameters<typeof lists>[0] = []; let top = '';
    const flush = () => { if (run.length) out += `${lists(run)}\n`; run = []; };
    for (const k of n.kids) {
      if (k.tag === 'w:p') {
        const pr = one(k, 'w:pPr');
        const level = heads.get(one(pr, 'w:pStyle')?.at['w:val'] ?? '');
        const num = one(pr, 'w:numPr');
        let s = inline(k);
        // Text boxes anchored here follow their paragraph.
        const boxed = all(k, 'w:txbxContent').map((b) => blocks(b, bold)).join('');
        if (num && !level && one(num, 'w:numId')?.at['w:val'] !== '0') { const depth = Math.min(8, Number(one(num, 'w:ilvl')?.at['w:val'] ?? 0)); const id = one(num, 'w:numId')?.at['w:val'] ?? ''; if (depth === 0 && id !== top) { flush(); top = id; } run.push({ depth, ordered: numbers.get(one(num, 'w:numId')?.at['w:val'] ?? '')?.get(String(depth)) ?? false, html: s + boxed }); continue; }
        flush();
        const box = boxes.get(one(pr, 'w:pStyle')?.at['w:val'] ?? '');
        // Neighbours in the same kind of box belong together.
        if (box && s.trim()) { const inner = box === 'pre' ? s.replace(/<br\/>/g, '\n').replace(/<[^>]+>/g, '') : `<p>${s}</p>`; const end = `</${box}>\n`; out = out.endsWith(end) ? `${out.slice(0, -end.length)}${box === 'pre' ? '\n' : ''}${inner}${end}` : `${out}<${box}>${inner}${end}`; }
        else if (level) { s = s.replace(/<\/?strong>/g, ''); if (s.trim()) out += `<h${Math.min(6, level)}>${s}</h${Math.min(6, level)}>\n`; } else if (s.trim()) out += `<p>${s}</p>\n`;
        out += boxed;
      } else if (k.tag === 'w:tbl') {
        flush();
        out += `<table>${k.kids.filter((r) => r.tag === 'w:tr').map((r) => `<tr>${'<td></td>'.repeat(Math.max(0, Math.min(63, Number(one(one(r, 'w:trPr'), 'w:gridBefore')?.at['w:val'] ?? 0) || 0)))}${r.kids.filter((c) => c.tag === 'w:tc').map((c) => { const span = Number(one(one(c, 'w:tcPr'), 'w:gridSpan')?.at['w:val'] ?? 1); return `<td${span > 1 ? ` colspan="${span}"` : ''}>${blocks(c, bold).trim().replace(/^<p>([\s\S]*)<\/p>$/, (m, x) => (x.includes('<p>') ? m : x))}</td>`; }).join('')}</tr>`).join('')}</table>\n`;
      }
    }
    flush();
    return out;
  };
  const page = blocks(unwrapped(body));
  const notes = ['footnote', 'endnote'].map((kind) => {
    const part = one(xml(files, `word/${kind}s.xml`), `w:${kind}s`);
    links = linksOf(`${kind}s`);
    return (part?.kids ?? []).filter((k) => k.tag === `w:${kind}` && (k.at['w:type'] ?? 'normal') === 'normal').map((k) => blocks(unwrapped(k))).join('');
  }).join('');
  return notes ? `${page}<hr/>\n${notes}` : page;
}

// Parts of an OpenDocument text that only hold paragraphs.
const HOLDS = new Set(['text:section', 'text:table-of-content', 'text:illustration-index', 'text:table-index', 'text:object-index', 'text:user-index', 'text:alphabetical-index', 'text:bibliography', 'text:index-body', 'text:index-title', 'text:numbered-paragraph']);

export function odtToHtml(bytes: Uint8Array, left?: Left): string {
  const files = readZip(bytes);
  const doc = one(xml(files, 'content.xml'), 'office:document-content');
  const body = one(one(doc, 'office:body'), 'office:text');
  if (!body) throw new Error('This is not an OpenDocument text, or it is damaged.');
  const look = new Map(all(doc!, 'style:style').map((s) => { const p = one(s, 'style:text-properties')?.at ?? {}; return [s.at['style:name'], { b: p['fo:font-weight'] === 'bold', i: p['fo:font-style'] === 'italic' }]; }));
  const ordered = new Map(all(doc!, 'text:list-style').map((s) => [s.at['style:name'], s.kids.filter((k) => k.tag !== '#text').map((k) => k.tag === 'text:list-level-style-number')]));
  // Text boxes and shapes met inside a paragraph, and the footnotes, which are shown at the end.
  let aside = ''; const notes: string[] = [];
  /** The picture of a frame: it may give one in several kinds, and the first that can be drawn is taken. */
  const framed = (k: Node): string => {
    const named = k.kids.filter((i) => i.tag === 'draw:image').map((i) => (i.at['xlink:href'] ?? '').replace(/^\.\//, ''));
    // A table or object carries a picture of itself, which is not one the writer put there.
    const own = k.kids.some((c) => c.tag === 'draw:object' || c.tag === 'draw:object-ole' || c.tag === 'table:table');
    const take = named.find((name) => drawable(files, name)) ?? (own ? undefined : named[0]);
    return take === undefined ? '' : picture(files, take, '', left);
  };
  const inline = (n: Node): string => n.kids.map((k) => {
    if (k.tag === '#text') return esc(k.text.replace(/\s+/g, ' '));
    if (k.tag === 'text:s') return ' '.repeat(Math.max(1, Math.min(1000, Number(k.at['text:c'] ?? 1) || 1)));
    // A comment is not part of the sentence it is pinned to.
    if (k.tag === 'office:annotation' || k.tag === 'office:annotation-end') return '';
    if (k.tag === 'text:ruby') { const base = one(k, 'text:ruby-base'), over = one(k, 'text:ruby-text'), said = base ? inline(base) : '', guide = over ? inline(over) : ''; return guide ? `<ruby>${said}<rt>${guide}</rt></ruby>` : said; }
    if (k.tag === 'text:tab') return '\t';
    if (k.tag === 'text:line-break') return '<br/>';
    if (k.tag === 'text:a') { const u = safeLink(k.at['xlink:href'] ?? ''); return u ? `<a href="${esc(u)}">${inline(k)}</a>` : inline(k); }
    if (k.tag.startsWith('draw:') && k.tag !== 'draw:a') {
      const s = k.tag === 'draw:frame' ? framed(k) : '';
      aside += blocks(k);
      return s;
    }
    if (k.tag === 'text:span') { const l = look.get(k.at['text:style-name']); let s = inline(k); if (l?.i && s.trim()) s = `<em>${s}</em>`; if (l?.b && s.trim()) s = `<strong>${s}</strong>`; return s; }
    if (k.tag === 'text:note') { const body = one(k, 'text:note-body'); if (body) notes.push(said(() => blocks(body))); return ''; }
    return inline(k);
  }).join('');
  /** What `read` gives, followed by the boxes met while reading it. */
  const said = (read: () => string): string => { const before = aside; aside = ''; const s = read() + aside; aside = before; return s; };
  const blocks = (n: Node, depth = 0, style = ''): string => n.kids.map((k) => {
    if (k.tag === 'text:h') { const l = Math.min(6, Number(k.at['text:outline-level'] ?? 1)); return said(() => `<h${l}>${inline(k)}</h${l}>\n`); }
    if (k.tag === 'text:p') return said(() => { const s = inline(k); return s.trim() ? `<p>${s}</p>\n` : ''; });
    if (k.tag.startsWith('draw:')) { const s = k.tag === 'draw:frame' ? framed(k) : ''; return `${s ? `<p>${s}</p>\n` : ''}${blocks(k, depth, style)}`; }
    if (k.tag === 'text:list') { const own = k.at['text:style-name'] ?? style; const t = ordered.get(own)?.[depth] ? 'ol' : 'ul'; return `<${t}>${k.kids.filter((i) => i.tag === 'text:list-item' || i.tag === 'text:list-header').map((i) => `<li>${blocks(i, depth + 1, own).trim().replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`).join('')}</${t}>\n`; }
    if (k.tag === 'table:table') return `<table>${all(k, 'table:table-row').map(line).join('')}</table>\n`;
    return HOLDS.has(k.tag) ? blocks(k, depth, style) : '';
  }).join('');
  // A few bytes can ask for millions of copies, of whole tables inside tables too. Only the copies are
  // limited, by what they add: every cell the file holds is written at least once.
  let copied = 0;
  const repeated = (s: string, times: number): string => {
    const more = Math.max(0, Math.min(times - 1, Math.floor((COPIES - copied) / (s.length || 1))));
    copied += more * s.length;
    return s.repeat(1 + more);
  };
  /** One row. Cells hidden under a merged one are left to its width and height. Repeats are written out,
   *  except the endless empty ones that only pad a table to its edge. */
  function line(r: Node): string {
    const own = r.kids.filter((c) => c.tag === 'table:table-cell' || c.tag === 'table:covered-table-cell');
    let empty = true;
    const out = own.map((c, i) => {
      if (c.tag !== 'table:table-cell') return '';
      const inside = blocks(c).trim().replace(/^<p>([\s\S]*)<\/p>$/, '$1');
      const span = (name: string, as: string) => { const n = Math.min(1000, Number(c.at[name] ?? 1) || 1); return n > 1 ? ` ${as}="${n}"` : ''; };
      const times = !inside && i === own.length - 1 ? 1 : Math.max(1, Math.min(100, Number(c.at['table:number-columns-repeated'] ?? 1) || 1));
      if (inside) empty = false;
      return repeated(`<td${span('table:number-columns-spanned', 'colspan')}${span('table:number-rows-spanned', 'rowspan')}>${inside}</td>`, times);
    }).join('');
    return repeated(`<tr>${out}</tr>`, empty ? 1 : Math.max(1, Math.min(100, Number(r.at['table:number-rows-repeated'] ?? 1) || 1)));
  }
  const page = blocks(body);
  // A comment may be pinned between paragraphs or to a cell, where nothing above walks past it.
  if (left && /<office:annotation[\s/>]/.test(utf8(files['content.xml']))) left.comments = true;
  return notes.length ? `${page}<hr/>\n${notes.join('')}` : page;
}

const KEEP = new Set('h1 h2 h3 h4 h5 h6 p br hr ul ol li strong b em i del s sub sup code pre blockquote table thead tbody tr td th a img ruby rt rp'.split(' '));
export function epubToHtml(bytes: Uint8Array, left?: Left): string {
  const files = readZip(bytes);
  const main = all(xml(files, 'META-INF/container.xml'), 'rootfile')[0]?.at['full-path'];
  const book = main ? one(xml(files, main), 'package') ?? one(xml(files, main), 'opf:package') : undefined;
  if (!book) throw new Error('This is not an e-book, or it is damaged.');
  if (files['META-INF/encryption.xml'] && /xmlenc#(aes|rsa)/i.test(utf8(files['META-INF/encryption.xml']))) throw new Error('This e-book is locked by its shop, so it cannot be read.');
  const any = (n: Node, t: string) => [...all(n, t), ...all(n, `opf:${t}`)];
  const items = new Map(any(book, 'item').map((i) => [i.at.id, i.at.href]));
  const clean = (n: Node, at: string): string => n.kids.map((k) => {
    if (k.tag === '#text') return esc(k.text);
    if (['script', 'style', 'head', 'title', 'svg'].includes(k.tag)) return k.tag === 'svg' ? all(k, 'image').map((i) => picture(files, beside(at, i.at['xlink:href'] ?? i.at.href ?? ''), '', left)).join('') : '';
    if (k.tag === 'img') return picture(files, beside(at, k.at.src ?? ''), k.at.alt, left);
    const inner = clean(k, at);
    if (!KEEP.has(k.tag)) return ['div', 'section', 'article', 'header', 'footer', 'aside'].includes(k.tag) ? `${inner}\n` : inner;
    if (k.tag === 'a') { const u = safeLink(k.at.href ?? ''); return u && !u.startsWith('#') ? `<a href="${esc(u)}">${inner}</a>` : inner; }
    const spans = k.tag === 'td' || k.tag === 'th' ? ['colspan', 'rowspan'].map((name) => (/^\d{1,4}$/.test(k.at[name] ?? '') ? ` ${name}="${k.at[name]}"` : '')).join('') : '';
    return k.tag === 'br' || k.tag === 'hr' ? `<${k.tag}/>` : `<${k.tag}${spans}>${inner}</${k.tag}>`;
  }).join('');
  const parts = any(book, 'itemref').map((r) => items.get(r.at.idref)).filter((h): h is string => !!h).map((h) => { const at = beside(main!, h); const root = xml(files, at); return clean(one(one(root, 'html'), 'body') ?? { tag: '', at: {}, kids: [], text: '' }, at); });
  if (!parts.join('').trim()) throw new Error('This e-book holds no text that can be read.');
  return parts.join('\n<hr/>\n');
}

const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
// Code pages, by the character set a font in rich text names (\fcharset) and by the names the browser knows.
// 2 is the Symbol set: its bytes are shapes, one each, never halves of a letter.
const CHARSET: Record<number, number> = { 0: 1252, 2: 1252, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250 };
const PAGES: Record<number, string> = { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 1250: 'windows-1250', 1251: 'windows-1251', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 10000: 'macintosh', 65001: 'utf-8' };
/** The code pages where one letter may take two bytes. */
const DOUBLE = new Set([932, 936, 949, 950]);
function fromCodePage(bytes: number[], page: number): string {
  if (PAGES[page]) return new TextDecoder(PAGES[page]).decode(new Uint8Array(bytes));
  // Western, and every page not known here. Written out: some runtimes read windows-1252 as Latin-1.
  return bytes.map((c) => (c >= 128 && c < 160 ? CP1252[c - 128] : String.fromCharCode(c))).join('');
}
/** Whether this byte, at the start of a letter, is only the first half of it. */
const leads = (c: number, page: number) => DOUBLE.has(page) && c >= 0x81 && c <= 0xfe && !(page === 932 && c >= 0xa0 && c <= 0xdf);

/** `text` holds the file byte for byte, one letter of it for each byte. */
export function rtfToHtml(text: string, left?: Left): string {
  if (!text.startsWith('{\\rtf')) throw new Error('This is not a rich text file.');
  // `star`: a group marked \* that would else have been read. `inside`: in a shape or object that would have
  // been read, whose words and pictures lie in parts that are skipped. `boxed`: in the words of a shape.
  interface S { b: boolean; i: boolean; skip: boolean; uc: number; f: number; fonts: boolean; star?: boolean; inside?: boolean; shppict?: boolean; boxed?: boolean; gone?: boolean; instr?: boolean; result?: boolean }
  // The shape being read has given its words or picture, so its copy for old programs is left alone.
  let had = false;
  let s: S = { b: false, i: false, skip: false, uc: 1, f: -1, fonts: false }; const stack: S[] = [];
  let out = '', line = '', drop = 0;
  // Bytes wait until the next thing that is not a byte, since two of them may be one letter.
  let ansi = 1252, usual = -1, listing = 0, bytes: number[] = [];
  const pages = new Map<number, number>(), page = () => pages.get(s.f) ?? ansi;
  // The names of the fonts, as letters in some of them are shapes; the code of the field being read, and the
  // symbol it stands for while its written result is still awaited.
  const names = new Map<number, string>(), missed = () => { if (left) left.symbols = true; };
  const font = () => (symbolFont(names.get(s.f)) ? names.get(s.f) : undefined);
  let code = '', awaited: { shape: string; at: number } | undefined;
  // The state of a form's check box: what it was set to, and 25 for its default.
  let ticked = 25, usually = 0;
  const say = (t: string) => { if (drop > 0) { drop--; return; } if (s.skip || s.gone) return; const shapes = font(); if (shapes) t = inFont(shapes, t, missed); let h = esc(t); if (t.trim()) { if (s.i) h = `<em>${h}</em>`; if (s.b) h = `<strong>${h}</strong>`; } line += h; };
  // Whether the last byte waiting is the first half of a letter, kept as each one is taken.
  let half = false;
  const take = (c: number) => { half = !half && leads(c, page()); bytes.push(c); };
  const flush = () => { if (!bytes.length) return; const t = font() ? bytes.map((c) => String.fromCharCode(c)).join('') : fromCodePage(bytes, page()); bytes = []; half = false; say(t); };
  const plainly = (t: string) => {
    if (s.skip) return;
    if (!/[\x80-\xff]/.test(t) && !half) { flush(); say(t); return; }
    // Bytes written as they are, and a second half written as an ordinary letter.
    let run = '';
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (c < 256 && (c >= 128 || (!run && half))) { if (run) { say(run); run = ''; } take(c); }
      else { if (!run) flush(); run += t[i]; }
    }
    if (run) say(run);
  };
  const end = () => { const l = line.replace(/<\/strong><strong>|<\/em><em>/g, ''); if (l.trim()) out += `<p>${l}</p>\n`; line = ''; };
  const re = /\\([a-z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  const SKIP = new Set('fonttbl colortbl stylesheet info themedata datastore latentstyles listtable listoverridetable generator header footer headerl headerr footerl footerr xmlnstbl rsidtbl fldinst'.split(' '));
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const [, word, n, hex, sign, brace, plain] = m;
    // A brace or a backslash may be the second half of a letter.
    if (sign && '\\{}'.includes(sign) && !drop && half) { take(sign.charCodeAt(0)); continue; }
    // What a field or a font table says is not text of the document, but is needed to read it.
    if (s.instr && plain) code += plain; else if (s.instr && sign && '\\{}'.includes(sign)) code += sign;
    if (s.fonts && plain) names.set(listing, `${names.get(listing) ?? ''}${plain}`.replace(/;.*$/s, '').slice(0, 60));
    if (brace || word || sign) flush();
    if (brace === '{') stack.push({ ...s });
    else if (brace === '}') {
      const inner = s; s = stack.pop() ?? s;
      if (inner.boxed && !s.boxed) end();
      if (inner.instr && !s.instr) {
        const named = symbolField(code);
        if (/^\s*FORMCHECKBOX/i.test(code)) awaited = { shape: (ticked === 25 ? usually : ticked) === 1 ? '☒' : '☐', at: line.length };
        else if (named) { const shape = symbol(named.font, named.code); if (shape === undefined) missed(); awaited = { shape: shape ?? UNKNOWN, at: line.length }; }
        code = '';
      }
      // The field wrote nothing of its own, so the symbol it names is written here.
      if (inner.result && !s.result && awaited) { if (line.length === awaited.at && !s.skip && !s.gone) line += esc(awaited.shape); awaited = undefined; }
    }
    else if (plain) { if (drop && plain.length > drop) { const rest = plain.slice(drop); drop = 0; plainly(rest); } else if (drop) drop -= plain.length; else plainly(plain); }
    else if (hex) { if (drop) drop--; else if (!s.skip) take(parseInt(hex, 16)); }
    else if (sign) { if (sign === '*') { s.star = !s.skip; s.skip = true; s.fonts = false; } else if ('\\{}'.includes(sign)) say(sign); else if (sign === '~') say('\u00a0'); else if (sign === '_') say('-'); }
    else if (word) {
      const v = n === undefined ? 1 : Number(n);
      if (word === 'fonttbl') s.skip = s.fonts = true;
      else if (s.fonts && (word === 'f' || word === 'fcharset' || word === 'cpg')) { if (word === 'f') listing = v; else { const p = word === 'cpg' ? v : CHARSET[v]; if (p) pages.set(listing, p); } }
      else if (word === 'f') s.f = v; else if (word === 'deff') s.f = usual = v;
      else if (word === 'ansicpg') ansi = v; else if (word === 'mac') ansi = 10000;
      else if (word === 'fldinst') { s.skip = s.instr = true; code = ''; ticked = 25; usually = 0; }
      else if (word === 'ffres') ticked = v; else if (word === 'ffdefres') usually = v;
      else if (word === 'fldrslt') s.result = true;
      else if (word === 'deleted') s.gone = v !== 0;
      else if (word === 'shp') had = false;
      else if (word === 'shpinst') s.inside = s.star;
      else if (word === 'object') { s.inside = !s.skip; s.skip = true; }
      else if (word === 'result') { if (s.inside && !s.gone) s.skip = false; }
      else if (word === 'shptxt') { if (s.inside) { had = true; if (!s.gone) { end(); s.skip = false; s.boxed = true; } } }
      else if (word === 'shprslt') { if (had) s.skip = true; }
      else if (word === 'shppict') s.shppict = s.star;
      else if (word === 'nonshppict') s.skip = true;
      else if (word === 'pict') { if (!s.skip || s.inside || s.shppict) { if (left) left.pictures++; if (s.inside) had = true; } s.skip = true; s.inside = s.shppict = false; }
      else if (SKIP.has(word)) s.skip = true;
      else if (word === 'par' || word === 'sect' || word === 'page' || word === 'row') { if (!s.skip) end(); }
      else if (word === 'line') line += '<br/>'; else if (word === 'tab' || word === 'cell') say('\t');
      else if (word === 'b') s.b = v !== 0; else if (word === 'i') s.i = v !== 0; else if (word === 'plain') { s.b = false; s.i = false; s.gone = false; s.f = usual; }
      else if (word === 'uc') s.uc = v; else if (word === 'u') { drop = 0; say(String.fromCharCode(v < 0 ? v + 65536 : v)); drop = s.uc; }
      else if (word === 'emdash') say('—'); else if (word === 'endash') say('–'); else if (word === 'bullet') say('•');
      else if (word === 'lquote') say('‘'); else if (word === 'rquote') say('’'); else if (word === 'ldblquote') say('“'); else if (word === 'rdblquote') say('”');
      else if (word === 'bin') re.lastIndex += v;
    }
  }
  flush();
  end();
  return out;
}

/** The readers above give tidy HTML; this gives the same thing as Markdown, tables and nested lists included. */
/** Without brackets of its own, a guide over words would run into them. */
const guides = (html: string) => html.replace(/<ruby>[\s\S]*?<\/ruby>/g, (m) => (m.includes('<rp>') ? m : m.replace(/<rt>([\s\S]*?)<\/rt>/g, '($1)')));
/** The cells of a table at their places: a merged one leaves its other places empty. */
function grid(table: Node): (Node | undefined)[][] {
  const down: number[] = [];
  return all(table, 'tr').map((r) => {
    const row: (Node | undefined)[] = []; let x = 0;
    const under = () => { while (down[x] > 0) { down[x]--; row[x++] = undefined; } };
    for (const c of r.kids.filter((k) => k.tag === 'td' || k.tag === 'th')) {
      under();
      const wide = Math.max(1, Math.min(100, Number(c.at.colspan) || 1)), tall = Math.min(1000, Number(c.at.rowspan) || 1);
      for (let i = 0; i < wide; i++) { row[x] = i ? undefined : c; if (tall > 1) down[x] = tall - 1; x++; }
    }
    under();
    for (; x < down.length; x++) if (down[x] > 0) down[x]--;
    return row;
  });
}

/** What a table holds that is in no cell: a caption, words between cells or rows. */
const outsideCells = (n: Node): Node[] => n.kids.flatMap((k) => (k.tag === 'tr' ? k.kids.filter((c) => c.tag !== 'td' && c.tag !== 'th') : /^(thead|tbody|tfoot)$/.test(k.tag) ? outsideCells(k) : [k]));

export function tidyToMarkdown(html: string): string {
  html = guides(html);
  const plain = (t: string) => t.replace(/[\\`*_[\]<]/g, '\\$&').replace(/\s+/g, ' ');
  const inline = (n: Node): string => n.kids.map((k) => {
    if (k.tag === '#text') return plain(k.text);
    const s = k.tag === 'code' ? words(k) : inline(k);
    const edge = (m: string) => (s.trim() ? s.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${m}$2${m}$3`) : s);
    switch (k.tag) {
      case 'strong': case 'b': return edge('**');
      case 'em': case 'i': return edge('*');
      case 'del': case 's': return edge('~~');
      case 'code': return `\`${s}\``;
      case 'br': return '  \n';
      case 'a': return `[${s}](${k.at.href})`;
      case 'img': return k.at.src ? `![${plain(k.at.alt ?? '')}](${k.at.src})` : '';
      default: return s;
    }
  }).join('');
  const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'pre', 'blockquote', 'hr']);
  const list = (n: Node, pad: string): string => { let i = 0; return n.kids.map((li) => {
    // A list inside a list, or words that are in no item.
    if (li.tag === 'ul' || li.tag === 'ol') return list(li, `${pad}  `);
    if (li.tag !== 'li') { const s = inline({ tag: '', at: {}, text: '', kids: [li] }).trim(); return s ? `${pad}- ${s}` : ''; }
    const mark = n.tag === 'ol' ? `${++i}. ` : '- ';
    const inner = pad + ' '.repeat(mark.length);
    const first = inline({ ...li, kids: li.kids.filter((k) => !BLOCK.has(k.tag)) }).trim();
    const rest = li.kids.filter((k) => BLOCK.has(k.tag)).map((k) => (k.tag === 'ul' || k.tag === 'ol' ? list(k, inner) : `${inner}${inline(k).trim()}`));
    return [`${pad}${mark}${first || (rest.length ? rest.shift()!.trim() : '')}`, ...rest].join('\n');
  }).filter(Boolean).join('\n'); };
  const block = (n: Node): string[] => {
    const out: string[] = []; let loose: Node[] = [];
    const flush = () => { const s = inline({ tag: '', at: {}, text: '', kids: loose }).trim(); if (s) out.push(s); loose = []; };
    for (const k of n.kids) {
      if (!BLOCK.has(k.tag)) { loose.push(k); continue; }
      flush();
      if (/^h\d$/.test(k.tag)) out.push(`${'#'.repeat(Number(k.tag[1]))} ${inline(k).trim()}`);
      else if (k.tag === 'ul' || k.tag === 'ol') out.push(list(k, ''));
      else if (k.tag === 'hr') out.push('---');
      else if (k.tag === 'pre') out.push(`\`\`\`\n${words(k).replace(/\n+$/, '')}\n\`\`\``);
      else if (k.tag === 'blockquote') out.push(block(k).join('\n\n').replace(/^/gm, '> '));
      else if (k.tag === 'table') {
        out.push(...outsideCells(k).flatMap((x) => block({ tag: '', at: {}, text: '', kids: [x] })));
        const rows = grid(k).map((r) => Array.from(r, (c) => (c ? inline(c).trim().replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|') : '')));
        const width = Math.max(1, ...rows.map((r) => r.length));
        const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
        if (rows.length) out.push([line(rows[0].map((c) => c.replace(/^\*\*(.*)\*\*$/, '$1'))), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n'));
      } else { const s = inline(k).trim().replace(/^(#{1,6}\s|[-+>]\s)/, '\\$1').replace(/^(\d+)([.)]\s)/, '$1\\$2'); if (s) out.push(s); }
    }
    flush();
    return out;
  };
  return block({ tag: '', at: {}, text: '', kids: tree(parser.parse(`<x>${html}</x>`)) }.kids[0] ?? { tag: '', at: {}, text: '', kids: [] }).join('\n\n') + '\n';
}
/** Only the words, a line for each paragraph and a tab between cells. */
export const tidyToText = (html: string): string => {
  const lines = (n: Node): string => n.kids.map((k): string => {
    if (k.tag === '#text') return k.text.trim() || !k.text.includes('\n') ? k.text.replace(/\n/g, ' ') : '';
    if (k.tag === 'br') return '\n';
    if (k.tag === 'table') {
      const loose = outsideCells(k).map((x) => lines({ tag: '', at: {}, text: '', kids: [x] }).trim()).filter(Boolean);
      return [...loose, ...grid(k).map((r) => Array.from(r, (c) => (c ? lines(c).trim() : '')).join('\t').replace(/[ \t]+$/, ''))].map((l) => `${l}\n`).join('');
    }
    return /^(p|h\d|li|pre)$/.test(k.tag) ? `${lines(k).trimEnd()}\n` : lines(k);
  }).join('');
  return lines({ tag: '', at: {}, text: '', kids: tree(parser.parse(`<x>${guides(html)}</x>`)) }).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() + '\n';
};

/* Excel */

const column = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? 'A')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const DAY = new Set([14, 15, 16, 17, 22]);

/** The cells of the first sheet, or of the named one. Dates come out as dates, not as day numbers. */
export function readXlsx(bytes: Uint8Array): { name: string; rows: unknown[][] }[] {
  const files = readZip(bytes);
  const book = one(xml(files, 'xl/workbook.xml'), 'workbook');
  if (!book) throw new Error('This is not an Excel workbook, or it is damaged. The old .xls kind cannot be read.');
  // The reading guide written over East Asian words (rPh) is not part of them.
  const text = (n: Node): string => n.kids.map((k) => (k.tag === 't' ? words(k) : k.tag === 'rPh' ? '' : text(k))).join('');
  const shared = all(xml(files, 'xl/sharedStrings.xml'), 'si').map(text);
  const styles = xml(files, 'xl/styles.xml');
  const own = new Set(all(styles, 'numFmt').filter((f) => /[ymdh]/i.test((f.at.formatCode ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))).map((f) => Number(f.at.numFmtId)));
  const dates = (one(one(styles, 'styleSheet'), 'cellXfs')?.kids ?? []).filter((x) => x.tag === 'xf').map((x) => { const f = Number(x.at.numFmtId ?? 0); return DAY.has(f) || own.has(f); });
  const from1904 = /^(1|true)$/.test(one(book, 'workbookPr')?.at.date1904 ?? '');
  const where = new Map(all(xml(files, 'xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.at.Id, r.at.Target.startsWith('/') ? r.at.Target.slice(1) : beside('xl/x', r.at.Target)]));
  return all(book, 'sheet').map((s) => {
    const rows: unknown[][] = [];
    let next = 0;
    for (const r of all(xml(files, where.get(s.at['r:id']) ?? ''), 'row')) {
      const y = r.at.r ? Number(r.at.r) - 1 : next; next = y + 1;
      if (y > 1_048_576) continue;
      const row: unknown[] = (rows[y] = []);
      for (const c of r.kids.filter((k) => k.tag === 'c')) {
        const x = c.at.r ? column(c.at.r) : row.length;
        const v = one(c, 'v') && words(one(c, 'v')!);
        const t = c.at.t;
        row[x] = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? text(c) : t === 'b' ? v === '1' : t === 'str' || t === 'e' ? v ?? '' : v === undefined || v === '' ? null
          : dates[Number(c.at.s ?? -1)] ? new Date(Math.round((Number(v) - (from1904 ? 24107 : 25569)) * 86400) * 1000).toISOString().replace(/T00:00:00\.000Z$/, '').replace(/\.000Z$/, '') : Number(v);
      }
    }
    return { name: s.at.name ?? '', rows: Array.from(rows, (r) => Array.from(r ?? [], (v) => v ?? null)) };
  });
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const bytesOf = (s: string) => new TextEncoder().encode(s);
// XML cannot hold these at all, not even escaped.
const xmlText = (s: string) => esc(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''));
const types = (...parts: [string, string][]) => bytesOf(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([p, t]) => `<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join('')}</Types>`);
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [string, string, string, boolean?][]) => bytesOf(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, out]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${xmlText(target)}"${out ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);

export function writeXlsx(rows: unknown[][]): Uint8Array {
  if (rows.length > 1_048_576 || rows.some((r) => r.length > 16_384)) throw new Error('A sheet holds at most 1,048,576 rows and 16,384 columns.');
  const cell = (v: unknown, x: number, y: number) => {
    if (v === null || v === undefined || v === '') return '';
    const ref = `${letters(x)}${y + 1}`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (s.length > 32_767) throw new Error(`Cell ${ref} is longer than a sheet can hold (32,767 letters).`);
    return `<c r="${ref}" t="inlineStr"${y === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlText(s)}</t></is></c>`;
  };
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return writeZip({
    '[Content_Types].xml': types(['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['xl/styles.xml', 'spreadsheetml.styles']),
    '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': bytesOf(`${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="r1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': rels([['r1', 'worksheet', 'worksheets/sheet1.xml'], ['r2', 'styles', 'styles.xml']]),
    'xl/styles.xml': bytesOf(`${HEAD}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`),
    'xl/worksheets/sheet1.xml': bytesOf(`${HEAD}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, x, y)).join('')}</row>`).join('')}</sheetData></worksheet>`),
  });
}

/* Writing Word */

export function markdownToDocx(text: string): Uint8Array {
  const links: string[] = [];
  let orders = 1; // each numbered list starts again at one
  interface L { b?: boolean; i?: boolean; s?: boolean; code?: boolean; link?: boolean }
  const run = (t: string, l: L) => `<w:r>${l.b || l.i || l.s || l.code || l.link ? `<w:rPr>${l.link ? '<w:rStyle w:val="Hyperlink"/>' : ''}${l.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ''}${l.b ? '<w:b/>' : ''}${l.i ? '<w:i/>' : ''}${l.s ? '<w:strike/>' : ''}</w:rPr>` : ''}${t.split('\n').map((x) => `<w:t xml:space="preserve">${xmlText(x)}</w:t>`).join('<w:br/>')}</w:r>`;
  const plain = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_m, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[n]!);
  const inline = (list: Token[] | undefined, l: L = {}): string => (list ?? []).map((t) => {
    switch (t.type) {
      case 'strong': return inline(t.tokens, { ...l, b: true });
      case 'em': return inline(t.tokens, { ...l, i: true });
      case 'del': return inline(t.tokens, { ...l, s: true });
      case 'codespan': return run(plain((t as Tokens.Codespan).text), { ...l, code: true });
      case 'br': return '<w:r><w:br/></w:r>';
      case 'link': { const u = safeLink((t as Tokens.Link).href); if (!u || u.startsWith('#')) return inline(t.tokens, l); links.push(u); return `<w:hyperlink r:id="l${links.length}">${inline(t.tokens, { ...l, link: true })}</w:hyperlink>`; }
      case 'image': return run((t as Tokens.Image).text || (t as Tokens.Image).href, { ...l, i: true });
      case 'text': case 'escape': return 'tokens' in t && t.tokens ? inline(t.tokens, l) : run(plain((t as Tokens.Text).text), l);
      default: return run((t as { raw?: string }).raw ?? '', l);
    }
  }).join('');
  const p = (inner: string, pr = '') => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${inner}</w:p>`;
  const block = (list: Token[], pr = '', depth = 0): string => list.map((t) => {
    switch (t.type) {
      case 'heading': return p(inline(t.tokens), `<w:pStyle w:val="Heading${(t as Tokens.Heading).depth}"/>`);
      case 'paragraph': case 'text': return p('tokens' in t && t.tokens ? inline(t.tokens) : run(plain((t as Tokens.Text).text), {}), pr);
      case 'code': return p(run((t as Tokens.Code).text, { code: true }), '<w:pStyle w:val="Code"/>');
      case 'blockquote': return block(t.tokens!, '<w:pStyle w:val="Quote"/>', depth);
      case 'hr': return p('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
      case 'list': { const l = t as Tokens.List; const id = l.ordered ? ++orders : 1; return l.items.map((i) => { let first = true; return i.tokens.map((x) => { const mark = first && x.type !== 'list'; first = false; return x.type === 'list' ? block([x], '', depth + 1) : block([x], mark ? `<w:numPr><w:ilvl w:val="${Math.min(8, depth)}"/><w:numId w:val="${id}"/></w:numPr>` : `<w:ind w:left="${720 * (depth + 1)}"/>`, depth); }).join(''); }).join(''); }
      case 'table': { const b = t as Tokens.Table; const edge = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((e) => `<w:${e} w:val="single" w:sz="4" w:color="999999"/>`).join(''); const row = (cells: Tokens.TableCell[], head: boolean) => `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${p(inline(c.tokens, head ? { b: true } : {}))}</w:tc>`).join('')}</w:tr>`; return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${edge}</w:tblBorders></w:tblPr><w:tblGrid>${b.header.map(() => `<w:gridCol w:w="${Math.floor(9360 / b.header.length)}"/>`).join('')}</w:tblGrid>${row(b.header, true)}${b.rows.map((r) => row(r, false)).join('')}</w:tbl>${p('')}`; }
      case 'space': return '';
      default: return p(run((t as { raw?: string }).raw?.trim() ?? '', {}), pr);
    }
  }).join('');
  const body = block(marked.lexer(text));
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const head = (n: number, size: number) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const levels = (ordered: boolean) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${i + 1}.` : '•'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  return writeZip({
    '[Content_Types].xml': types(['word/document.xml', 'wordprocessingml.document.main'], ['word/styles.xml', 'wordprocessingml.styles'], ['word/numbering.xml', 'wordprocessingml.numbering']),
    '_rels/.rels': rels([['r1', 'officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': rels([['r1', 'styles', 'styles.xml'], ['r2', 'numbering', 'numbering.xml'], ...links.map((u, i): [string, string, string, boolean] => [`l${i + 1}`, 'hyperlink', u, true])]),
    'word/document.xml': bytesOf(`${HEAD}<w:document ${W} xmlns:r="${REL}"><w:body>${body || p('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    'word/styles.xml': bytesOf(`${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[36, 30, 26, 24, 22, 22].map((s, i) => head(i + 1, s)).join('')}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:pPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`),
    'word/numbering.xml': bytesOf(`${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${levels(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1">${levels(true)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${Array.from({ length: orders - 1 }, (_, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`),
  });
}
