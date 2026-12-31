// A small player that speaks the game's own login, for the tests of the approval door.
import { createDecipheriv, createPublicKey, publicEncrypt, constants, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { packet, readVarint, serverHash } from '../src/local/minecraft/door.mjs';

const str = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length]), b]); };
const bytes = (b) => { const n = []; let l = b.length; do { let x = l & 127; l >>>= 7; if (l) x |= 128; n.push(x); } while (l); return Buffer.concat([Buffer.from(n), b]); };
const hello = (protocol, next) => packet(0, bytesOf(protocol), str('localhost'), Buffer.from([0x63, 0xdd, next]));
const bytesOf = (n) => { const out = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; out.push(b); } while (n); return Buffer.from(out); };

/** Joins as `name`. Gives the words the door turned it away with, or what the server behind said. */
export function join(port, name, { protocol = 769, joined }) {
  return new Promise((done) => {
    const s = connect(port, '127.0.0.1');
    let got = Buffer.alloc(0), secret, clear;
    s.on('connect', () => { s.write(hello(protocol, 2)); s.write(packet(0, str(name), Buffer.alloc(16))); });
    s.on('error', () => {});
    s.on('close', () => done({ closed: true, raw: got.toString() }));
    s.on('data', (d) => {
      got = Buffer.concat([got, secret ? clear.update(d) : d]);
      if (got.toString().startsWith('SERVER')) { done({ server: got.toString() }); s.destroy(); return; }
      const [n, from] = readVarint(got) ?? [];
      if (from === undefined || got.length < from + n) return;
      const body = got.subarray(from, from + n); got = got.subarray(from + n);
      if (body[0] === 0) { const [, a] = readVarint(body, 1); done({ words: JSON.parse(body.toString('utf8', a)).text }); s.destroy(); return; }
      let at = 2; // the id and an empty server name
      const [kl, k] = readVarint(body, at); const key = body.subarray(k, k + kl); at = k + kl;
      const [tl, t] = readVarint(body, at); const token = body.subarray(t, t + tl); at = t + tl;
      assert.equal(body.length - at, protocol >= 766 ? 1 : 0);
      secret = randomBytes(16);
      joined?.(name, serverHash('', secret, key));
      const lock = (x) => bytes(publicEncrypt({ key: createPublicKey({ key, format: 'der', type: 'spki' }), padding: constants.RSA_PKCS1_PADDING }, x));
      s.write(packet(1, lock(secret), ...(protocol === 759 || protocol === 760 ? [Buffer.from([1])] : []), lock(token)));
      clear = createDecipheriv('aes-128-cfb8', secret, secret);
    });
  });
}
