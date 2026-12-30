// The one place where libsodium is loaded. Everything secret in this project is done by it.
import _sodium from 'libsodium-wrappers-sumo';
await _sodium.ready;
export const sodium = _sodium;
export const random = (n) => sodium.randombytes_buf(n);
export const hash = (n, key, data) => sodium.crypto_generichash(n, data, key && key.length ? key : null);
export const lock = (key, nonce, ad, plain) => sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, ad, null, nonce, key);
/** null when the key is wrong or the bytes were changed. */
export function unlock(key, nonce, ad, box) { try { return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, box, ad, nonce, key); } catch { return null; } }
export const wipe = (...keys) => { for (const k of keys) if (k) sodium.memzero(k); };
