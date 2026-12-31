// One name, one look. A class that gets a second set of values later in the file quietly breaks the place that had it first.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** The rules at the top of a style sheet, each with its own values. */
function rules(css: string): { names: string[]; values: Record<string, string> }[] {
  const out: { names: string[]; values: Record<string, string> }[] = []; let depth = 0, text = '', head = '';
  for (const c of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (c === '{') { if (!depth++) { head = text.trim(); text = ''; } else text += c; }
    else if (c === '}') { if (!--depth) { if (!head.startsWith('@')) out.push({ names: head.split(',').map((x) => x.trim()), values: Object.fromEntries(text.split(';').filter((x) => x.includes(':')).map((x) => [x.slice(0, x.indexOf(':')).trim(), x.slice(x.indexOf(':') + 1).trim()])) }); text = ''; } else text += c; }
    else text += c;
  }
  return out;
}
it.each(['src/styles/hub.css', 'public/plain.css'])('no class of %s is laid out twice in two ways', (file) => {
  const first = new Map<string, Record<string, string>>(), twice: string[] = [];
  for (const r of rules(readFileSync(file, 'utf8'))) for (const n of r.names) {
    if (!/^\.[a-z][\w-]*$/.test(n)) continue;
    const old = first.get(n); if (!old) { first.set(n, { ...r.values }); continue; }
    for (const k of ['display', 'position', 'width', 'height', 'grid-template-columns']) if (old[k] && r.values[k] && old[k] !== r.values[k]) twice.push(`${n}: ${k} is ${old[k]} and then ${r.values[k]}`);
    Object.assign(old, r.values);
  }
  expect(twice).toEqual([]);
});
