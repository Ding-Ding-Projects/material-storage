// Find and replace, for any engine that can give its words in pieces. Plain text is matched here: a text without pattern
// signs cannot run away. A regular expression runs in a worker that is ended after a time limit, so it cannot hang.
import { tp } from '../i18n';
import { runWithLimit, WorkerFactory } from '../regex/runner';
import { newSearch, SearchState } from '../regex/search-box';
import type { Hit, Piece } from './engine';

export type Match = Hit & { text: string };
export interface Answer { hits: Match[]; error?: string; /** A paragraph had more matches than are taken at once. */ more: boolean }
export const MOST = 2000;
const LIMIT_MS = 2000;

/** The query is the shared search state, so its switch, flags and builder work here as everywhere else. */
export interface Finder { query: SearchState; put: string; whole: boolean }
export const newFinder = (): Finder => ({ query: newSearch(), put: '', whole: false });
export const sameCapitals = (f: Finder): boolean => !f.query.flags.includes('i');

const WORD = /[\p{L}\p{N}_]/u;
const before = (t: string, at: number) => (at > 0 ? Array.from(t.slice(Math.max(0, at - 2), at)).pop()! : '');
const after = (t: string, at: number) => (at < t.length ? String.fromCodePoint(t.codePointAt(at)!) : '');

export async function search(pieces: Piece[], f: Finder, factory?: WorkerFactory): Promise<Answer> {
  const { text, regex, flags } = f.query, none: Answer = { hits: [], more: false };
  if (!text) return none;
  let found: [number, number, string][][], more = false;
  if (regex) {
    const a = await runWithLimit({ pattern: text, flags: flags.includes('g') ? flags : `${flags}g`, texts: pieces.map((p) => p.text), replace: f.put, max: MOST }, factory, LIMIT_MS);
    if (a.error) return { ...none, error: a.error };
    found = pieces.map((_, i) => (a.matches[i]?.ranges ?? []).map(([from, to], n) => [from, to, a.puts![i][n]]));
  } else {
    const re = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), sameCapitals(f) ? 'gu' : 'giu');
    found = pieces.map((p) => {
      const out: [number, number, string][] = [];
      re.lastIndex = 0;
      for (let m; out.length < MOST && (m = re.exec(p.text));) out.push([m.index, m.index + m[0].length, f.put]);
      return out;
    });
  }
  const hits: Match[] = [];
  pieces.forEach((p, i) => {
    if (found[i].length >= MOST) more = true;
    for (const [from, to, put] of found[i]) {
      // An empty match marks nothing, and a picture is not words.
      if (to === from || p.text.slice(from, to).includes('\uFFFC')) continue;
      if (f.whole && (WORD.test(before(p.text, from)) || WORD.test(after(p.text, to)))) continue;
      hits.push({ id: p.id, from, to, text: put });
    }
  });
  return { hits, more };
}

export const counted = (at: number, n: number, more: boolean): string => {
  if (!n) return tp('None', '冇');
  const all = `${n}${more ? '+' : ''}`;
  return tp(`${at + 1} of ${all}`, `第 ${at + 1} 個，共 ${all} 個`);
};
