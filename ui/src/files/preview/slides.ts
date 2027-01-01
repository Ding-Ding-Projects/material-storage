// Slides of PowerPoint and OpenDocument: their words and their pictures, one card each. The layout of the
// real slide is not drawn.
import { encodeBase64 } from '../../tools/bytes';
import { inFont, symbol, symbolFont, UNKNOWN } from '../../tools/convert/symbols';
import { damaged, Src, tooLarge } from './source';
import { all, comment, Node, odfText, paragraphs, words, xml } from './xml';
import { openZip, unsealed, Zip } from './zip';

/** `unread` says it holds a chart, diagram or object whose words are not shown. */
export interface Slide { lines: string[]; pictures: string[]; unread?: boolean; /** It holds a picture that is not shown. */ hidden?: boolean; /** Some of its words are left out. */ cut?: boolean }
export interface Deck { slides: Slide[]; total: number; undrawn: number; /** Part of it is left out of the drawing. */ over?: boolean; /** It holds comments, which are not shown. */ commented?: boolean; /** Some symbols are not known here. */ symbols?: boolean }
const SLIDES = 100, PICTURES = 6, PICTURE = 8 << 20, ALL_PICTURES = 40 << 20, PART = 4 << 20, WORDS = 32 << 20, NAME = 1000;
const KIND: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp' };

const kindOf = (name: string): string | undefined => KIND[name.split('.').pop()!.toLowerCase()];
function pictures(z: Zip) {
  let used = 0;
  const names = new Map(z.entries.map((e) => [e.name, e.size]));
  const deck = { undrawn: 0 };
  const add = async (slide: Slide, name: string) => {
    const kind = kindOf(name), skip = () => { deck.undrawn++; slide.hidden = true; };
    // One the list already calls too large is not unpacked, so it takes nothing from the others.
    if (!names.has(name) || !kind || used >= ALL_PICTURES || slide.pictures.length >= PICTURES || names.get(name)! > PICTURE) return skip();
    // What comes out is counted, never what the archive's list says is there.
    const { bytes, cut } = await z.head(name, Math.min(PICTURE, ALL_PICTURES - used));
    used += bytes.length;
    if (cut) return skip();
    slide.pictures.push(`data:image/${kind};base64,${encodeBase64(bytes)}`);
  };
  return { add, deck, has: (name: string) => names.has(name) && !!kindOf(name) };
}
/** A path named from inside another part. */
function beside(from: string, to: string): string {
  if (from.length > NAME || to.length > NAME) return '';
  if (to.startsWith('/')) return to.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const p of to.split('/')) if (p === '..') out.pop(); else if (p && p !== '.') out.push(p);
  return out.join('/');
}

export async function pptx(s: Src): Promise<Deck> {
  const z = await openZip(s);
  // The words of all slides together: one part named by every slide is counted every time.
  let spent = 0;
  const read = async (name: string) => { const b = await z.take(name, PART); if ((spent += b.length) > WORDS) throw tooLarge(WORDS); return b; };
  const show = xml(await read('ppt/presentation.xml')), ids = all(show, 'p:sldId');
  if (!z.has('ppt/presentation.xml')) throw damaged();
  const rels = async (part: string) => new Map(all(xml(part ? await read(`${part.slice(0, part.lastIndexOf('/') + 1)}_rels/${part.slice(part.lastIndexOf('/') + 1)}.rels`) : undefined), 'Relationship').map((r) => [r.at.Id, r.at.TargetMode === 'External' ? '' : beside(part, r.at.Target)]));
  const links = await rels('ppt/presentation.xml'), p = pictures(z), slides: Slide[] = [];
  let symbols: boolean | undefined;
  const missed = () => { symbols = true; };
  /** A run in a symbol font draws shapes: all its letters, or those set aside for them. */
  const shaped = (run: Node): string => {
    const said = text(run), pr = run.kids.find((k) => k.tag === 'a:rPr');
    const face = (tag: string) => pr?.kids.find((k) => k.tag === tag)?.at.typeface;
    const latin = face('a:latin'), some = face('a:sym');
    if (symbolFont(latin)) return inFont(latin!, said, missed);
    return symbolFont(some) ? said.replace(/[\uf000-\uf0ff]/g, (c) => symbol(some, c.charCodeAt(0)) ?? (missed(), UNKNOWN)) : said;
  };
  const text = (n: Node): string => n.kids.map((k) => (k.tag === 'a:t' || k.tag === 'm:t' ? words(k) : k.tag === 'a:br' ? '\n' : k.tag === 'a:r' ? shaped(k) : text(k))).join('');
  const said = (n: Node): string[] => all(n, 'a:p').map(text).filter((l) => l.trim());
  /** The words of a diagram or a chart, which lie in parts of their own, or nothing when they cannot be read. */
  const inside = async (name: string): Promise<string[] | undefined> => {
    if (!z.has(name) || (z.entries.find((e) => e.name === name)?.size ?? 0) > PART) return undefined;
    const doc = xml(await read(name));
    // A chart names its series and its groups in a copy kept beside the numbers.
    return [...said(doc), ...all(doc, 'c:strCache', 'c:strLit', 'c:multiLvlStrCache').flatMap((c) => all(c, 'c:v')).map(words).filter((l) => l.trim())];
  };
  // Several slides may name one part: it is parsed once, and counted every time, as its words are shown again.
  const done = new Map<string, { size: number; lines: string[]; pictures: string[]; unread: boolean }>();
  for (const id of ids.slice(0, SLIDES)) {
    const part = links.get(id.at['r:id']) ?? '';
    let was = done.get(part);
    if (was) { if ((spent += was.size) > WORDS) throw tooLarge(WORDS); }
    else {
      const before = spent, raw = await read(part), doc = xml(raw), own = await rels(part), lines = said(doc);
      let unread = false;
      for (const frame of all(doc, 'p:graphicFrame')) {
        const named = [...all(frame, 'dgm:relIds').map((d) => d.at['r:dm']), ...all(frame, 'c:chart').map((c) => c.at['r:id'])];
        // A table's words are in the slide itself, and a frame with nothing in it holds no drawing.
        if (!named.length) { if (!all(frame, 'a:tbl').length && all(frame, 'a:graphicData').some((g) => g.kids.some((k) => k.tag !== '#text'))) unread = true; continue; }
        for (const link of named) { const more = await inside(own.get(link) ?? ''); if (more) lines.push(...more); else unread = true; }
      }
      was = { size: spent - before, lines, pictures: all(doc, 'a:blip').filter((b) => b.at['r:embed'] || b.at['r:link']).map((b) => own.get(b.at['r:embed']) ?? ''), unread };
      done.set(part, was);
    }
    const slide: Slide = { lines: was.lines, pictures: [], unread: was.unread };
    for (const name of was.pictures) await p.add(slide, name);
    slides.push(slide);
  }
  return { slides, total: ids.length, undrawn: p.deck.undrawn, symbols };
}

export async function odp(s: Src): Promise<Deck> {
  const z = await openZip(s); await unsealed(z); if (!z.has('content.xml')) throw damaged();
  const pages = all(xml(await z.take('content.xml', 16 << 20)), 'draw:page'), p = pictures(z), slides: Slide[] = [];
  const written = (n: Node) => paragraphs(n, true).map(odfText).filter((l) => l.trim());
  let spent = 0;
  for (const page of pages.slice(0, SLIDES)) {
    const slide: Slide = { lines: written(page), pictures: [] };
    // A chart is a small document of its own inside the file.
    for (const o of all(page, 'draw:object', 'draw:object-ole')) {
      const name = `${(o.at['xlink:href'] ?? '').replace(/^\.\//, '')}/content.xml`;
      if (o.tag === 'draw:object-ole' || !z.has(name) || (z.entries.find((e) => e.name === name)?.size ?? 0) > PART) { slide.unread = true; continue; }
      const b = await z.take(name, PART); if ((spent += b.length) > WORDS) throw tooLarge(WORDS);
      slide.lines.push(...written(xml(b)));
    }
    for (const f of all(page, 'draw:frame')) {
      // A frame may give one picture in several kinds: the first that can be drawn is taken.
      const named = all(f, 'draw:image').map((i) => (i.at['xlink:href'] ?? '').replace(/^\.\//, '')), one = named.find(p.has);
      // A table or object carries a picture of itself, whose words are read or told of above.
      if (one ?? (named.length && !all(f, 'table:table', 'draw:object', 'draw:object-ole').length)) await p.add(slide, one ?? named[0]);
    }
    slides.push(slide);
  }
  const commented = (n: Node): boolean => comment(n) || n.kids.some(commented);
  return { slides, total: pages.length, undrawn: p.deck.undrawn, commented: pages.some(commented) || undefined };
}
