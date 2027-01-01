// Pure regular-expression work. It runs inside a worker, so a slow pattern can be stopped.
export interface RegexJob { pattern: string; flags: string; texts: string[]; /** With this, each match's parts and the text with it put in are answered too. */ replace?: string; /** The most matches taken from one text. */ max?: number }
export interface TextMatch { ranges: [number, number][] }
export interface RegexAnswer { matches: (TextMatch | null)[]; error?: string; replaced?: string[]; parts?: { text: string; at: number; groups: [string, string | undefined][] }[]; /** With `replace`: what each range of each text would be replaced by. */ puts?: string[][] }

export const FLAGS: [string, string][] = [
  ['i', 'regex.flag.i'], ['g', 'regex.flag.g'], ['m', 'regex.flag.m'], ['s', 'regex.flag.s'], ['u', 'regex.flag.u'],
];
export const MAX_PATTERN = 500;
const MAX_RANGES = 200;

export function cleanFlags(flags: string): string {
  return FLAGS.map(([f]) => f).filter((f) => flags.includes(f)).join('');
}

/** The reason a pattern cannot be used, or undefined when it can. */
export function patternError(pattern: string, flags: string): string | undefined {
  if (pattern.length > MAX_PATTERN) return `The pattern is longer than ${MAX_PATTERN} characters.`;
  try {
    new RegExp(pattern, cleanFlags(flags));
    return undefined;
  } catch (e) {
    return e instanceof Error ? e.message : 'Invalid pattern';
  }
}

export function runRegex(job: RegexJob): RegexAnswer {
  const error = patternError(job.pattern, job.flags);
  if (error) return { matches: job.texts.map(() => null), error };
  const flags = cleanFlags(job.flags);
  const re = new RegExp(job.pattern, flags.includes('g') ? flags : flags + 'g');
  const matches = job.texts.map((text) => {
    const ranges: [number, number][] = [];
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while (ranges.length < (job.max ?? MAX_RANGES) && (m = re.exec(text))) {
      ranges.push([m.index, m.index + m[0].length]);
      if (!m[0].length) re.lastIndex++;
      if (!flags.includes('g')) break;
    }
    return ranges.length ? { ranges } : null;
  });
  if (job.replace === undefined) return { matches };
  const parts = job.texts.flatMap((text) => { const all = flags.includes('g') ? [...text.matchAll(re)].slice(0, MAX_RANGES) : [new RegExp(job.pattern, flags).exec(text)].filter((m): m is RegExpExecArray => !!m); return all.map((m) => ({ text: m[0], at: m.index, groups: m.slice(1).map((g, i): [string, string | undefined] => [Object.entries(m.groups ?? {}).find(([, v]) => v === g)?.[0] ?? String(i + 1), g]) })); });
  // A sticky copy replaces exactly the match at one place, with everything a replacement can refer to.
  const here = new RegExp(job.pattern, flags.replace('g', '') + 'y');
  const puts = job.texts.map((text, i) => (matches[i]?.ranges ?? []).map(([from, to]) => { here.lastIndex = from; const r = text.replace(here, job.replace!); return r.slice(from, r.length - (text.length - to)); }));
  return { matches, parts, puts, replaced: job.texts.map((text) => text.replace(new RegExp(job.pattern, flags), job.replace!)) };
}
