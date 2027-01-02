// Finds ids used twice in a saved presentation. An id of an .odp names one thing in its part; in a
// .pptx the numbers of boxes count within their part, and slide and comment ids across the deck.
import { parseXml, isEl, type El } from '../src/docs/slides/xml';
import { readZip } from '../src/tools/convert/archive';
import { t } from './docs-slides-fixtures';

const ODF_IDS = ['xml:id', 'text:id', 'draw:id', 'form:id', 'anim:id'];

export function idsTwice(file: Uint8Array): string[] {
  const out: string[] = [];
  const parts = readZip(file);
  const deck = new Set<string>();
  const once = (set: Set<string>, value: string, what: string) => { if (set.has(value)) out.push(what); set.add(value); };
  for (const [name, data] of Object.entries(parts)) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    let root: El;
    try { root = parseXml(t(data)).root; } catch { continue; }
    const own = new Set<string>();
    const walk = (e: El) => {
      const attr = (n: string) => e.attrs.find((a) => a.n === n)?.v;
      // Glue points are numbered within their shape.
      if (e.name !== 'draw:glue-point') for (const id of new Set(ODF_IDS.flatMap((n) => attr(n) ?? []))) once(own, id, `${name}: id ${id}`);
      if (e.name === 'p:cNvPr') once(own, `box ${attr('id')}`, `${name}: box ${attr('id')}`);
      if (e.name === 'Relationship') once(own, `rel ${attr('Id')}`, `${name}: relationship ${attr('Id')}`);
      if (e.name === 'p:sldId') once(deck, `slide ${attr('id')}`, `${name}: slide ${attr('id')}`);
      if (e.name === 'p14:creationId') once(deck, `creation ${attr('val')}`, `${name}: creationId ${attr('val')}`);
      if (e.name === 'p:cm') once(deck, `cm ${attr('authorId')} ${attr('idx')}`, `${name}: comment ${attr('authorId')}/${attr('idx')}`);
      if (e.name === 'p188:cm' || e.name === 'p188:reply') once(deck, `cm ${attr('id')}`, `${name}: comment ${attr('id')}`);
      for (const k of e.kids) if (isEl(k)) walk(k);
    };
    walk(root);
  }
  return out;
}
