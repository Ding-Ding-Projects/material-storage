// Raw DEFLATE, done by the platform itself: every browser, phone and Node has it.
/** Straight through, without a Blob in between: a phone that is short of room for Blobs refuses one in the middle of the work. */
const run = async (bytes, stream) => {
  const w = stream.writable.getWriter(), r = stream.readable.getReader(), parts = []; let n = 0;
  const fed = w.write(bytes).then(() => w.close()); fed.catch(() => {}); // what is wrong with the bytes is said where they are read
  for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; }
  await fed; if (parts.length === 1) return parts[0]; const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
};
export const deflate = (b) => run(b, new CompressionStream('deflate-raw'));
export const inflate = (b) => run(b, new DecompressionStream('deflate-raw'));
