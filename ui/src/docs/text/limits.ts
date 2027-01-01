// Every file is treated as hostile. These are the most an opened document may ask for, and the one kind of error
// that says why a file was refused.
import { tp } from '../../i18n';

export const LIMITS = {
  file: 100_000_000, entries: 4_000, part: 60_000_000, total: 300_000_000, xml: 25_000_000,
  depth: 256, elements: 800_000, rtf: 30_000_000, pixels: 50_000_000, ratio: 300,
  // A table past these is kept as it is and not edited: columns, and tables inside tables. The cells of the grid, and
  // the text that writing out repeated cells would add, are counted over all the tables of a document together.
  columns: 1_000, slots: 200_000, nested: 8, spans: 16, repeated: 1_000_000,
  // Spans inside spans past `spans` are kept whole and not edited.
  // Longer links and font names are kept in the file and not used by the editor. Spaces asked for by count, in all.
  link: 2_048, font: 200,
  // Style and list names past this are no real ones: what uses them is kept whole, and the editor never repeats them.
  name: 255, spaces: 2_000_000, words: 160,
  // Rich text settings are copied for the words and paragraphs written with them: the copies of a document in all.
  copied: 4_000_000,
};

export class DocError extends Error {
  constructor(en: string, yue: string) { super(tp(en, yue)); this.name = 'DocError'; }
}
/* Each reason is given in both languages, so a message is in one language throughout. */
export const damaged = (en: string, yue: string) => new DocError(`This document is damaged: ${en}.`, `呢份文件壞咗：${yue}。`);
export const tooBig = (en: string, yue: string) => new DocError(`This document is refused because ${en} is over the limit.`, `呢份文件唔開得：${yue}超出上限。`);
