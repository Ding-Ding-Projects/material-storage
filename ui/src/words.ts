// The template tag every page uses. In Cantonese mode the English written in a template is swapped
// for the sentence in yue.json. Values put into a template are never touched, so anything a person
// or a program wrote keeps its own words.
import { html as litHtml, TemplateResult } from 'lit';
import { cantonese, inCantonese, zh } from './cantonese';

const SPOKEN = /(\s(?:aria-label|title|placeholder|alt|label|data-label|supporting-text)=")([^"]*)(")/g;
const TAG = /(<!--[\s\S]*?-->|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^<>"'])*>)/;

// Code and icon names are kept as written: an icon name that is translated draws as clipped text.
function translated(strings: ReadonlyArray<string>): string[] {
  const codes: string[] = [];
  const joined = strings.join('\u0001').replace(/<(code|md-icon)\b[^>]*>[^<]*<\/\1>/g, (m) => { codes.push(m); return '\u0002'; });
  const parts = joined.split(TAG).map((part, i) => i % 2
    ? part.replace(SPOKEN, (_m, a: string, v: string, b: string) => a + inCantonese(v).replace(/"/g, '&quot;') + b)
    : inCantonese(part).replace(/</g, '&lt;'));
  let n = 0;
  const out = parts.join('').replace(/\u0002/g, () => codes[n++]).split('\u0001');
  return out.length === strings.length ? out : [...strings];
}

/** Lit keeps a page's elements while the same strings come back, so keep one copy per template. */
const cache = new WeakMap<TemplateStringsArray, TemplateStringsArray>();
function templateFor(strings: TemplateStringsArray): TemplateStringsArray {
  let out = cache.get(strings);
  if (!out) {
    const next = translated(strings);
    out = next.every((s, i) => s === strings[i]) ? strings : (Object.assign(next, { raw: next }) as unknown as TemplateStringsArray);
    cache.set(strings, out);
  }
  return out;
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): TemplateResult {
  return litHtml(cantonese() ? templateFor(strings) : strings, ...values);
}

/** "1 files" reads as a mistake, so a count of one takes the word for one. */
const ONE: Record<string, string> = { people: 'person', things: 'thing', files: 'file', versions: 'version', chats: 'chat', repositories: 'repository', parameters: 'parameter', tools: 'tool', providers: 'provider', tensors: 'tensor', rows: 'row', items: 'item', folders: 'folder', tokens: 'token', settings: 'setting' };

/** Text passed to a helper (`say('Try again')`) or holding values (say`Revision ${n}`). */
export function say(text: string): string;
export function say(strings: TemplateStringsArray, ...values: unknown[]): string;
export function say(input: string | TemplateStringsArray, ...values: unknown[]): string {
  const worded = (s: string) => (cantonese() ? inCantonese(s) : s);
  if (typeof input === 'string') return worded(input);
  const one = (s: string, i: number) => (i && Number(values[i - 1]) === 1 ? s.replace(/^ ([a-z]+)\b/, (m, w: string) => (ONE[w] ? ` ${ONE[w]}` : m)) : s);
  return worded(input.join('\u0001')).split('\u0001').map((s, i) => (i ? String(zh(values[i - 1])) : '') + one(s, i)).join('');
}

/** A job keeps its own name; what happened to it is said in the chosen language. */
export function jobName(title: string): string {
  if (!cantonese()) return title;
  return title.replace(/ finished$/, ' 做完').replace(/ failed$/, ' 失敗').replace(/^Could not load /, '載唔到 ');
}
