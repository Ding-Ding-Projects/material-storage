// Puts values into a command of a server so that they stay values: whatever a name holds, the shell over there reads it as
// one word and never as a command.
/** One word. */
export function quote(v) {
  const t = String(v); if (t.includes('\0')) throw new Error('That holds a sign that cannot be sent.');
  return /^[\w@%+=:,./-]+$/.test(t) && !t.startsWith('=') ? t : `'${t.replace(/'/g, `'\\''`)}'`;
}
/** A command out of its words. What is empty on purpose stays as a word; undefined, null and false are left out. */
export const command = (...words) => words.flat(Infinity).filter((w) => w !== undefined && w !== null && w !== false).map(quote).join(' ');
/** sh`rm -- ${name}`: the fixed part as it is, every value as one word. A list becomes several words. */
export const sh = (fixed, ...values) => fixed.reduce((t, f, i) => t + f + (i < values.length ? (values[i]?.raw !== undefined ? values[i].raw : Array.isArray(values[i]) ? values[i].map(quote).join(' ') : quote(values[i])) : ''), '');
/** A piece of a command that was already put together here. Never for anything a person or a server wrote. */
export const raw = (text) => ({ raw: text });
