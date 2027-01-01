// The XML inside office files, as a small tree. Names keep their prefixes.
import { XMLParser } from 'fast-xml-parser';
import { damaged } from './source';

export interface Node { tag: string; at: Record<string, string>; kids: Node[]; text: string }
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false, parseAttributeValue: false, processEntities: true, htmlEntities: true });
const tree = (list: any[]): Node[] => (list ?? []).map((o) => {
  const tag = Object.keys(o).find((k) => k !== ':@') ?? '';
  return tag === '#text' ? { tag, at: {}, kids: [], text: String(o[tag]) } : { tag, at: o[':@'] ?? {}, kids: tree(o[tag]), text: '' };
});
export function xml(b: Uint8Array | string | undefined): Node {
  // When the parser gives up (too deeply nested, say), its own words are not for the person.
  try { return { tag: '', at: {}, text: '', kids: b ? tree(parser.parse(typeof b === 'string' ? b : new TextDecoder().decode(b))) : [] }; }
  catch { throw damaged(); }
}
/** Every element of that name, at any depth. One inside another of the same name is not listed again. */
export const all = (n: Node, ...tags: string[]): Node[] => n.kids.flatMap((k) => (tags.includes(k.tag) ? [k] : all(k, ...tags)));
export const words = (n: Node): string => n.text + n.kids.map(words).join('');
/** The same tree with element names without their namespace prefix: `<x:row>` is a row. */
export const bare = (n: Node): Node => ({ ...n, tag: n.tag.slice(n.tag.indexOf(':') + 1), kids: n.kids.map(bare) });

/** The words of an OpenDocument paragraph as written: spaces, tabs and line breaks are elements there. A
 *  comment or a drawing that sits inside it is not part of it. */
export const odfText = (n: Node): string => n.text + n.kids.map((k) => (k.tag === 'text:s' ? ' '.repeat(Math.max(1, Math.min(1000, Number(k.at['text:c'] ?? 1) || 1))) : k.tag === 'text:tab' ? '\t' : k.tag === 'text:line-break' ? '\n' : k.tag === 'text:ruby-text' ? `(${odfText(k)})` : aside(k) ? '' : odfText(k))).join('');
/** A comment: Impress writes its own under another prefix. */
export const comment = (n: Node): boolean => n.tag.endsWith(':annotation');
const aside = (n: Node): boolean => comment(n) || n.tag === 'presentation:notes' || n.tag.startsWith('draw:') && n.tag !== 'draw:a';
/** The paragraphs that are content: not those of comments or speaker notes. With `drawn` false, drawings are left out too. */
export const paragraphs = (n: Node, drawn: boolean): Node[] => n.kids.flatMap((k) => (k.tag === 'text:p' || k.tag === 'text:h' ? [k] : comment(k) || k.tag === 'presentation:notes' || (!drawn && k.tag.startsWith('draw:')) ? [] : paragraphs(k, drawn)));
