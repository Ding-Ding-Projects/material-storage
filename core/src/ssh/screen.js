// Windows of programs that run on a server. A program says a word first. It is the one this app made up for the connection,
// and only then is the real word of the screen here put in its place, so the server never learns it.
const NAME = 'MIT-MAGIC-COOKIE-1', plain = new TextEncoder(), words = new TextDecoder('latin1');
const pad = (n) => (n + 3) & ~3, join = (...l) => { const o = new Uint8Array(l.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of l) { o.set(b, at); at += b.length; } return o; };
/** Reads what a program says first from `line`, compares its word and gives back what the screen should hear, with all that came after it. */
export async function greet(line, mine, real) {
  let held = new Uint8Array(0); const need = async (n) => { while (held.length < n) { const b = await line.read(); if (!b) throw new Error('The program left before it said anything.'); held = join(held, b); } };
  await need(12); const little = held[0] === 0x6c, view = new DataView(held.buffer, held.byteOffset, 12), a = view.getUint16(6, little), b = view.getUint16(8, little), end = 12 + pad(a) + pad(b); if ((!little && held[0] !== 0x42) || a > 256 || b > 256) throw new Error('That is no window of a program.'); await need(end);
  const name = words.decode(held.subarray(12, 12 + a)), said = held.subarray(12 + pad(a), 12 + pad(a) + b); let wrong = name !== NAME || said.length !== mine.length ? 1 : 0; for (let i = 0; i < mine.length; i++) wrong |= (said[i] ?? 0) ^ mine[i]; if (wrong) throw new Error('A program there did not know the word of this connection, so its window was not shown.');
  const head = held.slice(0, 12), v = new DataView(head.buffer), n = real ? plain.encode(NAME) : new Uint8Array(0), w = real ?? new Uint8Array(0), full = (x) => join(x, new Uint8Array(pad(x.length) - x.length)); v.setUint16(6, n.length, little); v.setUint16(8, w.length, little); return join(head, full(n), full(w), held.subarray(end));
}
