// Reads what a person needs to know a certificate again, where the system only hands over its bytes.
const plain = new TextDecoder();
/** One piece of DER: what kind it is, where its content lies, and where the next one starts. */
function piece(b, at) { const kind = b[at]; let n = b[at + 1], from = at + 2; if (n & 0x80) { const k = n & 0x7f; if (!k || k > 4) throw new Error('This is not a certificate.'); n = 0; for (let i = 0; i < k; i++) n = n * 256 + b[from + i]; from += k; } if (!(from + n <= b.length)) throw new Error('This is not a certificate.'); return { kind, from, to: from + n }; }
const inside = (b, p) => { const l = []; for (let at = p.from; at < p.to;) { const x = piece(b, at); l.push(x); at = x.to; } return l; };
const text = (b, p) => { const x = b.subarray(p.from, p.to); return p.kind === 30 ? String.fromCharCode(...Array.from({ length: x.length >> 1 }, (_, i) => (x[i * 2] << 8) | x[i * 2 + 1])) : plain.decode(x); };
const is = (b, p, ...bytes) => p.to - p.from === bytes.length && bytes.every((x, i) => b[p.from + i] === x);
/** The name of a person or a machine in it, or else who it belongs to. */
function who(b, name) { let unit = ''; for (const set of inside(b, name)) for (const pair of inside(b, set)) { const [id, v] = inside(b, pair); if (is(b, id, 0x55, 4, 3)) return text(b, v); if (is(b, id, 0x55, 4, 10)) unit ||= text(b, v); } return unit; }
function time(b, p) { const t = plain.decode(b.subarray(p.from, p.to)), long = p.kind === 24, y = Number(t.slice(0, long ? 4 : 2)), r = t.slice(long ? 4 : 2).match(/\d\d/g).map(Number); return Date.UTC(long ? y : y < 50 ? 2000 + y : 1900 + y, r[0] - 1, r[1], r[2], r[3], r[4] ?? 0); }
const address = (b) => (b.length === 4 ? [...b].join('.') : Array.from({ length: 8 }, (_, i) => ((b[i * 2] << 8) | b[i * 2 + 1]).toString(16)).join(':'));
export function readCertificate(b) {
  const body = inside(b, inside(b, piece(b, 0))[0]), at = body[0].kind === 0xa0 ? 1 : 0, [, , issuer, valid, subject] = body.slice(at), [from, to] = inside(b, valid).map((p) => time(b, p)), names = [];
  for (const x of body) if (x.kind === 0xa3) for (const e of inside(b, inside(b, x)[0])) { const l = inside(b, e); if (is(b, l[0], 0x55, 0x1d, 17)) for (const n of inside(b, piece(b, l.at(-1).from))) if (n.kind === 0x82) names.push(text(b, n)); else if (n.kind === 0x87) names.push(address(b.subarray(n.from, n.to))); }
  return { name: who(b, subject), by: who(b, issuer), from, to, names };
}
