// Names that only the key of a drive can tell from others. Every drive but the first uses them, so several drives can lie
// in one repository: nobody sees how many there are, which part belongs to which, or which parts are lists of changes.
import { concat, nameOf, utf8 } from './bytes.js';
import { hash, random } from './sodium.js';
import { PlaceError } from './places/memory.js';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567', OUT = /^p[a-z2-7]{26}$/;
function bytesOf(s) { const out = new Uint8Array(16); let bits = 0, v = 0, at = 0; for (const c of s) { v = (v << 5) | LETTERS.indexOf(c); bits += 5; if (bits >= 8 && at < 16) { bits -= 8; out[at++] = v >>> bits; v &= (1 << bits) - 1; } } return out; }

/** `make(kind)` gives a new name, `out` what a storage place sees of it, `read` the name behind one that was seen, or ''. */
export function hiddenNames(vk) {
  const key = hash(32, vk, utf8('ms1 hidden names')), known = new Map();
  const mark = (kind, r) => hash(16, key, concat(utf8(kind), r)).subarray(0, 8);
  const mine = (kind, b) => { const m = mark(kind, b.subarray(0, 8)); let d = 0; for (let i = 0; i < 8; i++) d |= m[i] ^ b[8 + i]; return d === 0; };
  return {
    make(kind) { const r = random(8); return kind + nameOf(concat(r, mark(kind, r))); },
    out: (n) => (n[0] === 'l' ? `p${n.slice(1)}` : n),
    read(n) {
      let k = known.get(n); if (k !== undefined) return k;
      if (!OUT.test(n)) return ''; const b = bytesOf(n.slice(1)); k = nameOf(b) !== n.slice(1) ? '' : mine('p', b) ? n : mine('l', b) ? `l${n.slice(1)}` : '';
      known.set(n, k); return k;
    },
  };
}

/** A storage place as one drive sees it: its own parts alone, under the names it knows them by. */
export function hiddenPlace(place, names) {
  const own = (n) => (n[0] === 'p' || n[0] === 'l' ? names.out(n) : n), x = Object.create(place);
  return Object.assign(x, {
    async list(o) { const out = new Map(); for (const [n, s] of await place.list(o)) { const k = names.read(n); if (k) out.set(k, s); } return out; },
    get: (n, a, b, o) => place.get(own(n), a, b, o), put: (n, b, o) => place.put(own(n), b, n[0] === 'p' ? o : { ...o, list: true }), remove: (n, o) => place.remove(own(n), o),
    ...(place.publicAt ? { publicAt: (n) => place.publicAt(own(n)) } : {}),
    // Radicle never lets go of anything and is not for this.
    ...(place.kind === 'radicle' ? { put() { throw new PlaceError('Only the first drive can send to Radicle.', { only: true }); }, takes: () => false } : {}),
  });
}
