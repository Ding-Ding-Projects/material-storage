// Slides of PowerPoint and OpenDocument: their words and their pictures, one card each. The layout of the
// real slide is not drawn.
import { encodeBase64 } from '../../tools/bytes';
import { damaged, Src } from './source';
import { all, Node, words, xml } from './xml';
import { openZip, Zip } from './zip';

export interface Slide { lines: string[]; pictures: string[] }
export interface Deck { slides: Slide[]; total: number; undrawn: number }
const SLIDES = 100, PICTURES = 6, PICTURE = 8 << 20, ALL_PICTURES = 40 << 20, PART = 4 << 20;
const KIND: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp' };

function pictures(z: Zip) {
  let used = 0;
  const deck = { undrawn: 0 };
  const add = async (slide: Slide, name: string) => {
    const kind = KIND[name.split('.').pop()!.toLowerCase()], e = z.entries.find((x) => x.name === name);
    if (!e) return;
    if (!kind || e.size > PICTURE || used + e.size > ALL_PICTURES || slide.pictures.length >= PICTURES) { deck.undrawn++; return; }
    used += e.size; slide.pictures.push(`data:image/${kind};base64,${encodeBase64(await z.take(name, PICTURE))}`);
  };
  return { add, deck };
}
/** A path named from inside another part. */
function beside(from: string, to: string): string {
  if (to.startsWith('/')) return to.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const p of to.split('/')) if (p === '..') out.pop(); else if (p && p !== '.') out.push(p);
  return out.join('/');
}

export async function pptx(s: Src): Promise<Deck> {
  const z = await openZip(s), show = xml(await z.take('ppt/presentation.xml', PART)), ids = all(show, 'p:sldId');
  if (!z.has('ppt/presentation.xml')) throw damaged();
  const rels = async (part: string) => new Map(all(xml(await z.take(part.replace(/([^/]+)$/, '_rels/$1.rels'), PART)), 'Relationship').map((r) => [r.at.Id, r.at.TargetMode === 'External' ? '' : beside(part, r.at.Target)]));
  const links = await rels('ppt/presentation.xml'), p = pictures(z), slides: Slide[] = [];
  const text = (n: Node): string => n.kids.map((k) => (k.tag === 'a:t' ? words(k) : k.tag === 'a:br' ? '\n' : text(k))).join('');
  for (const id of ids.slice(0, SLIDES)) {
    const part = links.get(id.at['r:id']) ?? '', doc = xml(await z.take(part, PART)), own = await rels(part), slide: Slide = { lines: all(doc, 'a:p').map(text).filter((l) => l.trim()), pictures: [] };
    for (const b of all(doc, 'a:blip')) await p.add(slide, own.get(b.at['r:embed']) ?? '');
    slides.push(slide);
  }
  return { slides, total: ids.length, undrawn: p.deck.undrawn };
}

export async function odp(s: Src): Promise<Deck> {
  const z = await openZip(s); if (!z.has('content.xml')) throw damaged();
  const pages = all(xml(await z.take('content.xml', 16 << 20)), 'draw:page'), p = pictures(z), slides: Slide[] = [];
  const text = (n: Node): string => n.text + n.kids.map((k) => (k.tag === 'text:s' ? ' ' : k.tag === 'text:line-break' ? '\n' : text(k))).join('');
  for (const page of pages.slice(0, SLIDES)) {
    const slide: Slide = { lines: all(page, 'text:p', 'text:h').map(text).filter((l) => l.trim()), pictures: [] };
    for (const f of all(page, 'draw:frame')) { const i = all(f, 'draw:image')[0]; if (i) await p.add(slide, (i.at['xlink:href'] ?? '').replace(/^\.\//, '')); }
    slides.push(slide);
  }
  return { slides, total: pages.length, undrawn: p.deck.undrawn };
}
