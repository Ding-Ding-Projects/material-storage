// Locks a few words with the app's own code, the same files as in core/src. It is fetched on the first press.
let code;
export const ready = () => !!code?.done;
export async function load() {
  if (!code) { code = Promise.all([import('./core/object.js'), import('./core/keys.js')]); code.then(() => { code.done = true; }, () => { code = null; }); }
  const [o, k] = await code; return { o, k };
}
const enc = new TextEncoder(), dec = new TextDecoder(), newKey = (k) => k.vaultKeys(k.newVaultKey()).obj;
export async function lock(words) {
  const { o, k } = await load(), key = newKey(k), name = o.newName('p'), plain = enc.encode(words), bytes = o.seal(key, name, plain);
  return { key, name, bytes, before: plain.length };
}
export async function open(x) { const { o } = await load(); return dec.decode(o.open(x.key, x.name, x.bytes)); }
/** True when a new, wrong key was turned away. */
export async function refuse(x) { const { o, k } = await load(); try { o.open(newKey(k), x.name, x.bytes); return false; } catch (e) { if (e instanceof k.Damaged) return true; throw e; } }
export const hex = (b, n = 16) => [...b.subarray(0, n)].map((v) => v.toString(16).padStart(2, '0')).join(' ');
/** The bytes themselves as a picture: each square is one of them. */
export function picture(b, w = 44, h = 10, from = 24) {
  const p = ['', '', '']; for (let i = 0; i < w * h; i++) { const v = b[from + i] >> 6; if (v) p[v - 1] += `M${i % w} ${Math.floor(i / w)}h1v1h-1z`; }
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges" aria-hidden="true">${p.map((d, i) => `<path d="${d}" opacity="${[.28, .6, 1][i]}"></path>`).join('')}</svg>`;
}
