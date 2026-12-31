// The XML inside office files, as a small tree. Names keep their prefixes.
import { XMLParser } from 'fast-xml-parser';

export interface Node { tag: string; at: Record<string, string>; kids: Node[]; text: string }
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false, parseAttributeValue: false, processEntities: true, htmlEntities: true });
const tree = (list: any[]): Node[] => (list ?? []).map((o) => {
  const tag = Object.keys(o).find((k) => k !== ':@') ?? '';
  return tag === '#text' ? { tag, at: {}, kids: [], text: String(o[tag]) } : { tag, at: o[':@'] ?? {}, kids: tree(o[tag]), text: '' };
});
export const xml = (b: Uint8Array | string | undefined): Node => ({ tag: '', at: {}, text: '', kids: b ? tree(parser.parse(typeof b === 'string' ? b : new TextDecoder().decode(b))) : [] });
/** Every element of that name, at any depth. One inside another of the same name is not listed again. */
export const all = (n: Node, ...tags: string[]): Node[] => n.kids.flatMap((k) => (tags.includes(k.tag) ? [k] : all(k, ...tags)));
export const words = (n: Node): string => n.text + n.kids.map(words).join('');
