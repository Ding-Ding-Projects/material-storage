// Bytes, and the few ways they are written as text.
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });
export const utf8 = (s) => enc.encode(s);
export const text = (b) => dec.decode(b);
export function concat(...parts) { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }
export function u64(n) { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; }
export const readU64 = (b, at = 0) => Number(new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(at, true));

export function b64(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export function unb64(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('That is not base64url text.');
  const r = atob(s.replace(/-/g, '+').replace(/_/g, '/')), b = new Uint8Array(r.length);
  for (let i = 0; i < r.length; i++) b[i] = r.charCodeAt(i);
  return b;
}
function base32(b, letters) { let out = '', bits = 0, v = 0; for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { bits -= 5; out += letters[(v >>> bits) & 31]; } v &= (1 << bits) - 1; } if (bits) out += letters[(v << (5 - bits)) & 31]; return out; }
export const nameOf = (b) => base32(b, 'abcdefghijklmnopqrstuvwxyz234567');
// No 0, 1, I or O: they are easy to mix up on paper.
const SHEET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const sheetText = (b) => base32(b, SHEET).match(/.{4}/g).join(' ');
export function fromSheet(s) {
  const t = String(s).toUpperCase().replace(/[\s-]+/g, '');
  if (t.length !== 32) return null;
  const out = new Uint8Array(20); let bits = 0, v = 0, at = 0;
  for (const c of t) { const i = SHEET.indexOf(c); if (i < 0) return null; v = (v << 5) | i; bits += 5; if (bits >= 8) { bits -= 8; out[at++] = v >>> bits; v &= (1 << bits) - 1; } }
  return out;
}
export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
