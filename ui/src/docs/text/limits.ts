// Every file is treated as hostile. These are the most an opened document may ask for, and the one kind of error
// that says why a file was refused.
import { tp } from '../../i18n';

export const LIMITS = {
  file: 100_000_000, entries: 4_000, part: 60_000_000, total: 300_000_000, xml: 25_000_000,
  depth: 256, elements: 800_000, rtf: 30_000_000, pixels: 50_000_000, ratio: 300,
};

export class DocError extends Error {
  constructor(en: string, yue: string) { super(tp(en, yue)); this.name = 'DocError'; }
}
export const damaged = (what: string) => new DocError(`This document is damaged: ${what}.`, `呢份文件壞咗：${what}。`);
export const tooBig = (what: string) => new DocError(`This document is refused because ${what} is over the limit.`, `呢份文件唔開得：${what}超出上限。`);
