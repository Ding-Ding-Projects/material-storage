// Local personal-vocabulary file: a JSON map of original words to the person's own words.
// It is validated in full before use, stays on this device, and never leaves it.

export const VOCAB_KEY = 'material-storage.vocabulary.v1';
export const LIMITS = { bytes: 256 * 1024, depth: 8, keyLength: 160, valueLength: 1000 };

export interface Vocabulary {
  version: 1;
  name?: string;
  entries: Record<string, string>;
}

export type VocabResult = { ok: true; vocabulary: Vocabulary } | { ok: false; error: string };

function depthOf(v: unknown, d = 0): number {
  if (d > LIMITS.depth) return d;
  if (v && typeof v === 'object') {
    let max = d;
    for (const x of Object.values(v as object)) max = Math.max(max, depthOf(x, d + 1));
    return max;
  }
  return d;
}

function hasDuplicateKeys(text: string): boolean {
  // JSON.parse silently keeps the last duplicate; scan object key sets ourselves.
  const stack: Set<string>[] = [];
  let i = 0;
  let expectKey = false;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\') { s += text[j] + text[j + 1]; j += 2; continue; }
        s += text[j++];
      }
      const after = text.slice(j + 1).trimStart();
      if (stack.length && after.startsWith(':') && expectKey) {
        const set = stack[stack.length - 1];
        if (set.has(s)) return true;
        set.add(s);
      }
      i = j + 1;
      expectKey = false;
      continue;
    }
    if (c === '{') { stack.push(new Set()); expectKey = true; }
    else if (c === '}') stack.pop();
    else if (c === ',') expectKey = true;
    else if (c === '[') expectKey = false;
    i++;
  }
  return false;
}

export function validateVocabulary(text: string): VocabResult {
  if (new TextEncoder().encode(text).length > LIMITS.bytes) return { ok: false, error: 'The file is larger than 256 KiB.' };
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  if (hasDuplicateKeys(text)) return { ok: false, error: 'The file repeats a key.' };
  if (depthOf(parsed) > LIMITS.depth) return { ok: false, error: 'The file is nested more than 8 levels deep.' };
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'The file must hold a JSON object.' };
  // Accept either {version, entries:{...}} or a flat {original: replacement} map, or a list of
  // {term, meaning} style records found in larger vocabulary files.
  let source: Record<string, unknown> = parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : parsed;
  if (Array.isArray(parsed.terms)) {
    source = {};
    for (const t of parsed.terms) {
      if (t && typeof t.meaning === 'string' && typeof t.term === 'string') (source as any)[t.meaning] = t.term;
    }
  }
  const entries: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (source === parsed && (k === 'version' || k === 'name')) continue; // about the file, and not two words of it
    if (typeof v !== 'string') continue;
    if ([...k].length > LIMITS.keyLength) return { ok: false, error: `A key is longer than ${LIMITS.keyLength} characters.` };
    if ([...v].length > LIMITS.valueLength) return { ok: false, error: `A value is longer than ${LIMITS.valueLength} characters.` };
    if (!k.trim()) continue;
    entries[k] = v;
  }
  if (!Object.keys(entries).length) return { ok: false, error: 'The file has no word pairs.' };
  const name = typeof parsed.name === 'string' ? parsed.name.slice(0, 80) : typeof entries['private vocabulary'] === 'string' ? entries['private vocabulary'] : undefined;
  return { ok: true, vocabulary: { version: 1, name, entries } };
}

let cache: Vocabulary | null | undefined;
let compiled: { re: RegExp; map: Map<string, string> } | null = null;

export function loadVocabulary(): Vocabulary | null {
  if (cache !== undefined) return cache;
  try {
    const raw = localStorage.getItem(VOCAB_KEY);
    if (!raw) return (cache = null);
    const r = validateVocabulary(raw);
    cache = r.ok ? r.vocabulary : null;
    if (!r.ok) localStorage.removeItem(VOCAB_KEY); // a corrupt cache is purged, never half-used
  } catch {
    cache = null;
  }
  compiled = null;
  return cache;
}

export function saveVocabulary(text: string): VocabResult {
  const r = validateVocabulary(text);
  if (!r.ok) return r;
  localStorage.setItem(VOCAB_KEY, JSON.stringify({ version: 1, name: r.vocabulary.name, entries: r.vocabulary.entries }));
  cache = r.vocabulary;
  compiled = null;
  window.dispatchEvent(new CustomEvent('vocabulary-changed'));
  return r;
}

export function clearVocabulary(): void {
  localStorage.removeItem(VOCAB_KEY);
  cache = null;
  compiled = null;
  window.dispatchEvent(new CustomEvent('vocabulary-changed'));
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// An address, a file name with its ending, a path or a long code is exact: one changed letter and it is wrong.
const EXACT = /[a-z][a-z0-9+.-]*:\/\/\S+|[^\s@]+@[^\s@]+\.[^\s@]+|(?:[A-Za-z]:)?[\\/][^\s/\\]+(?:[\\/][^\s/\\]*)+|(?:\*|[\p{L}\p{N}_-]+)(?:\.[\p{L}\p{N}_-]+)*\.[A-Za-z][A-Za-z0-9]{0,9}(?![\p{L}\p{N}])|[0-9a-f]{16,}/giu;
/** Names of files, folders and devices. They belong to the person and are shown as they are, also inside a sentence. */
const names = new Set<string>(); let risky: string[] | null = null;
export function keepNames(list: Iterable<string | undefined>): void { for (const n of list) if (n && !names.has(n)) { names.add(n); if (risky && isRisky(n)) { risky.push(n); sayings.clear(); } } }
/** A name that is nothing but one of the words says nothing about a sentence: a folder can be called Home as well. */
function isRisky(n: string): boolean { const { re, map } = compiled!; re.lastIndex = 0; const yes = re.test(n) && !map.has(n.trim().toLowerCase()); re.lastIndex = 0; return yes; }
const sayings = new Map<string, string>(), said = new Set<string>();

/** Replaces whole words and their simple plurals with the person's words. */
export function applyVocabulary(text: string): string {
  // Asked for every label of every page, so the settings are read only when there are words to put in.
  const v = loadVocabulary();
  if (!v || !/[\p{L}]/u.test(text) || isSchoolMode()) return text;
  if (!compiled) {
    const map = new Map<string, string>();
    for (const [k, val] of Object.entries(v.entries)) map.set(k.toLowerCase(), val);
    const keys = [...map.keys()].sort((a, b) => b.length - a.length).map(escapeRe);
    if (!keys.length) return text;
    // Letters and digits must not go on to either side. A word may end in a mark of its own, such as a question mark.
    compiled = { re: new RegExp(`(?<![A-Za-z0-9_])(${keys.join('|')})(s|es)?(?![A-Za-z0-9_])`, 'gi'), map };
    risky = null; sayings.clear(); said.clear();
  }
  const { re, map } = compiled;
  const known = sayings.get(text); if (known !== undefined) return known; if (said.has(text)) return text; // a label that one part hands on to the next has them already
  re.lastIndex = 0; if (!re.test(text)) { re.lastIndex = 0; return text; } re.lastIndex = 0;
  risky ??= [...names].filter(isRisky);
  const safe: [number, number][] = [...text.matchAll(EXACT)].map((m) => [m.index, m.index + m[0].length]);
  for (const n of risky) for (let at = text.indexOf(n); at >= 0; at = text.indexOf(n, at + n.length)) safe.push([at, at + n.length]);
  const out = text.replace(re, (m: string, word: string, plural: string | undefined, at: number) => {
    const rep = map.get(word.toLowerCase());
    if (rep === undefined || safe.some(([a, b]) => at < b && at + m.length > a)) return m;
    const first = /^[A-Z]/.test(m) && !/^[A-Z]/.test(rep) && rep ? rep[0].toUpperCase() + rep.slice(1) : rep;
    return plural ? first + 's' : first;
  });
  if (sayings.size > 4000) { sayings.clear(); said.clear(); } sayings.set(text, out); if (out !== text) said.add(out); return out;
}

let read = '', school = false;
function isSchoolMode(): boolean {
  try {
    // Asked for every word on a page, so the settings are only read again when they are others than last time.
    const s = localStorage.getItem('material-storage.settings.v1') ?? '{}'; if (s !== read) { school = JSON.parse(s).schoolMode === true; read = s; } return school;
  } catch {
    return false;
  }
}
