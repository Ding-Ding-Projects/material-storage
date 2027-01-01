// Makes a certificate that nobody vouches for, as a new Proxmox server does for itself. Made anew for every test, so no
// private key has to lie in the repository.
import { createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
const len = (n) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]), t = (tag, ...b) => { const d = Buffer.concat(b.map((x) => Buffer.from(x))); return Buffer.concat([Buffer.from([tag, ...len(d.length)]), d]); };
const oid = (s) => { const [a, b, ...r] = s.split('.').map(Number); return t(6, [a * 40 + b, ...r.flatMap((n) => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; })]); };
const name = (cn) => t(0x30, t(0x31, t(0x30, oid('2.5.4.3'), t(12, Buffer.from(cn))))), time = (d) => t(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
export function makeCertificate(cn = 'pve1.example', by = 'Proxmox Virtual Environment') {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), how = t(0x30, oid('1.2.840.113549.1.1.11'), t(5)), day = 86_400_000;
  const body = t(0x30, t(0xa0, t(2, [2])), t(2, [1], randomBytes(8)), how, name(by), t(0x30, time(new Date(Date.now() - day)), time(new Date(Date.now() + 700 * day))), name(cn), publicKey.export({ type: 'spki', format: 'der' }), t(0xa3, t(0x30, t(0x30, oid('2.5.29.17'), t(4, t(0x30, t(0x82, Buffer.from(cn)), t(0x87, [127, 0, 0, 1])))))));
  const cert = t(0x30, body, how, t(3, [0], createSign('sha256').update(body).sign(privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}
