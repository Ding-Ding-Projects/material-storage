// A link that lasts: one public page in the person's own GitHub account holds all of them. The page looks up where the
// share runs now and sends the visitor there. What it looks up is locked with the key in the link, after the "#", which
// no website gets. The page itself runs this file too, so only what every browser has is used.
import { b64, concat, text, unb64, utf8 } from './bytes.js';

const C = () => globalThis.crypto.subtle, AES = 'AES-GCM', P = { name: 'ECDSA', namedCurve: 'P-256' }, HASH = { name: 'ECDSA', hash: 'SHA-256' }, PAD = 1024;
export const NAME = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/, isLinkName = (n) => typeof n === 'string' && n.length <= 40 && NAME.test(n);
export const TUNNEL = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
const ad = (what, name) => utf8(`ms-lasting 1 ${what} ${name}`);
/** 32 random bytes lock every note of one link, each with a nonce of its own. The name is tied in, so one note never passes for another. */
async function shut(key, what, name, o) {
  const body = utf8(JSON.stringify(o)), full = new Uint8Array(Math.ceil((body.length + 1) / PAD) * PAD).fill(32); full.set(body); const iv = globalThis.crypto.getRandomValues(new Uint8Array(12)), k = await C().importKey('raw', key, AES, false, ['encrypt']);
  return concat(iv, new Uint8Array(await C().encrypt({ name: AES, iv, additionalData: ad(what, name) }, k, full)));
}
async function unshut(key, what, name, b) { const k = await C().importKey('raw', key, AES, false, ['decrypt']); return JSON.parse(text(new Uint8Array(await C().decrypt({ name: AES, iv: b.slice(0, 12), additionalData: ad(what, name) }, k, b.slice(12))))); }

export const newLink = (name, now = Date.now()) => ({ name, key: b64(globalThis.crypto.getRandomValues(new Uint8Array(32))), made: now });
/** What the app writes: { open, at, to, key, until, watch } */
export const lockNote = async (link, o) => b64(await shut(unb64(link.key), 'note', link.name, { v: 1, ...o }));
export const openNote = async (key, name, s) => unshut(unb64(key), 'note', name, unb64(String(s).trim()));

// ---- The watcher beside a share ----
// It is on another computer, so it never gets the key of the link. It gets a key that locks nothing but the address, and
// one that signs it. The page only follows an address with that signature, so a stolen sign-in of the watcher leads nobody astray.
export async function newWatch() {
  const pair = await C().generateKey(P, true, ['sign', 'verify']), seal = b64(globalThis.crypto.getRandomValues(new Uint8Array(32)));
  return { there: { seal, sign: b64(new Uint8Array(await C().exportKey('pkcs8', pair.privateKey))) }, page: { seal, pub: b64(new Uint8Array(await C().exportKey('raw', pair.publicKey))) } };
}
export async function signSeen({ seal, sign }, name, o) { const b = await shut(unb64(seal), 'seen', name, o), k = await C().importKey('pkcs8', unb64(sign), P, false, ['sign']); return `${b64(b)}.${b64(new Uint8Array(await C().sign(HASH, k, concat(ad('sign', name), b))))}`; }
export async function openSeen({ seal, pub }, name, s) {
  const [a, c] = String(s).trim().split('.').map(unb64), k = await C().importKey('raw', unb64(pub), P, false, ['verify']); if (!(await C().verify(HASH, k, c, concat(ad('sign', name), a)))) throw new Error('That is not from the watcher.');
  return unshut(unb64(seal), 'seen', name, a);
}
/** Where to go, from the app's note and, when there is one, the newer word of the watcher. */
export function whereTo(note, seen, now = Date.now()) {
  if (!note?.open) return { closed: true }; const s = seen && seen.at > note.at ? seen : null, until = Math.max(note.until, s?.until ?? 0), to = s?.to ?? note.to; if (until <= now) return { closed: true }; return { to, key: note.key, until };
}

// ---- The page at GitHub ----
export const BRANCH = 'addresses', MARK = '<!-- material-storage links 1 -->', PAGES_REPO = 'my-shares', watchRepo = (repo) => `${repo}-addresses`;
/** GitHub's own form, filled in. The person presses Create there. */
export const newRepo = (owner, repo, about = 'The page of my shared links. Made for Material Storage.') => `https://github.com/new?${new URLSearchParams({ ...(owner ? { owner } : {}), name: repo, description: about, visibility: 'public' })}`;
const DISHES = ['har-gow', 'siu-mai', 'egg-tart', 'char-siu-bao', 'rice-roll', 'turnip-cake', 'spring-roll', 'sesame-ball', 'lotus-rice', 'custard-bun', 'taro-puff', 'pan-bun'];
/** Says nothing about what is shared. */
export function dishName(taken = []) { for (;;) { const n = globalThis.crypto.getRandomValues(new Uint16Array(2)), s = `${DISHES[n[0] % DISHES.length]}-${String(10 + (n[1] % 90))}`; if (!taken.includes(s) || taken.length > 500) return s; } }
