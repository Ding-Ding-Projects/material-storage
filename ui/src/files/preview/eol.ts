// A text box gives every line ending back as a line feed. This puts a file's own endings back.

/** The text as a text box holds it. */
export const boxed = (s: string): string => s.replace(/\r\n?/g, '\n');

/** `edited` came out of a text box that was filled with `original`. Lines that stayed keep the ending they had;
 *  in a changed stretch they keep them in order, and new lines get the ending the file uses most. */
export function keepEndings(original: string, edited: string): string {
  const old = original.split(/(\r\n|\r|\n)/), now = edited.split('\n');
  const lines = old.filter((_, i) => !(i % 2)), ends = old.filter((_, i) => i % 2);
  const count = new Map<string, number>();
  for (const e of ends) count.set(e, (count.get(e) ?? 0) + 1);
  const usual = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '\n';
  const most = Math.min(lines.length, now.length);
  let first = 0; while (first < most && lines[first] === now[first]) first++;
  let last = 0; while (last < most - first && lines[lines.length - 1 - last] === now[now.length - 1 - last]) last++;
  const moved = lines.length - now.length;
  return now.map((line, i) => {
    if (i === now.length - 1) return line;
    const was = i >= now.length - last ? i + moved : i < lines.length - last ? i : -1;
    return line + (ends[was] ?? usual);
  }).join('');
}
