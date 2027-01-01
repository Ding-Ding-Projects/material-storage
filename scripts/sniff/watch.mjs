// Reads a recording of a network line (pcap) the way somebody listening there would: every stream is put together again,
// and then searched for what should never be readable.
import { readFileSync } from 'node:fs';

export function readLine(file) {
  const b = readFileSync(file), le = b.readUInt32LE(0) === 0xa1b2c3d4 || b.readUInt32LE(0) === 0xa1b23c4d, u32 = (i) => (le ? b.readUInt32LE(i) : b.readUInt32BE(i)), flows = new Map(), other = {}; let packets = 0;
  if (u32(20) !== 1) throw new Error('This recording is not of an Ethernet line.');
  for (let i = 24; i + 16 <= b.length;) {
    const n = u32(i + 8), p = b.subarray(i + 16, i + 16 + n); if (u32(i + 12) > n) throw new Error('A packet was cut off in the recording.'); i += 16 + n; packets++;
    if (p.readUInt16BE(12) !== 0x0800) { const k = p.readUInt16BE(12).toString(16); other[k] = (other[k] ?? 0) + 1; continue; }
    const ip = p.subarray(14, 14 + p.readUInt16BE(16)), head = (ip[0] & 15) * 4, from = [...ip.subarray(12, 16)].join('.'), to = [...ip.subarray(16, 20)].join('.'), t = ip.subarray(head), kind = { 6: 'tcp', 17: 'udp' }[ip[9]];
    if (ip.readUInt16BE(6) & 0x3fff) throw new Error('A packet came in pieces.'); if (!kind) { other[`ip ${ip[9]}`] = (other[`ip ${ip[9]}`] ?? 0) + 1; continue; }
    const key = `${kind} ${from}:${t.readUInt16BE(0)} > ${to}:${t.readUInt16BE(2)}`; if (!flows.has(key)) flows.set(key, { kind, from, to, sport: t.readUInt16BE(0), port: t.readUInt16BE(2), parts: [], bytes: 0 });
    const f = flows.get(key), body = kind === 'udp' ? t.subarray(8) : t.subarray((t[12] >> 4) * 4); if (kind === 'tcp' && t[13] & 2) f.first = (t.readUInt32BE(4) + 1) >>> 0; if (body.length) { f.bytes += body.length; f.parts.push([kind === 'tcp' ? t.readUInt32BE(4) : f.parts.length, body]); }
  }
  for (const f of flows.values()) {
    if (f.kind === 'udp') { f.data = Buffer.concat(f.parts.flatMap(([, x]) => [x, Buffer.from([0])])); continue; }
    const base = f.first ?? f.parts[0]?.[0] ?? 0, l = f.parts.map(([s, x]) => [(s - base) >>> 0, x]).sort((x, y) => x[0] - y[0]), out = []; let at = 0; for (const [s, x] of l) { if (s > at) { out.push(Buffer.from([0])); at = s; } if (s + x.length > at) { out.push(x.subarray(at - s)); at = s + x.length; } } f.data = Buffer.concat(out);
  }
  return { packets, flows: [...flows.values()], other };
}
/** One secret in every way it could be written down on the way. */
const forms = (v) => {
  const b = Buffer.isBuffer(v) ? v : Buffer.from(v), out = { 'as it is': b, hex: Buffer.from(b.toString('hex')), 'UTF-16': Buffer.isBuffer(v) ? null : Buffer.from(v, 'utf16le'), 'in an address': Buffer.isBuffer(v) || encodeURIComponent(v) === v ? null : Buffer.from(encodeURIComponent(v)) };
  for (const e of ['base64', 'base64url']) for (const k of [0, 1, 2]) { const t = Buffer.concat([Buffer.alloc(k), b]).toString(e).replace(/=+$/, ''); out[`${e} ${k}`] = Buffer.from(t.slice(k ? k + 1 : 0, t.length - (((b.length + k) % 3) ? 1 : 0))); }
  return Object.entries(out).filter(([, x]) => x?.length >= 6);
};
/** Which of these can be read on the line: [name, way it was written, where]. */
export function find(line, secrets) {
  const got = []; for (const [name, v] of secrets) for (const [form, x] of forms(v)) { const f = line.flows.find((y) => y.data.includes(x)); if (f) { got.push([name, form, `${f.from} > ${f.to}:${f.port}`]); break; } } return got;
}
/** The names a watcher sees: what is asked for at a name server, and the name at the start of each https connection. */
export function names(line) {
  const out = new Set();
  for (const f of line.flows) {
    if (f.kind === 'udp' && f.port === 53) for (const [, p] of f.parts) { let i = 12; const l = []; while (p[i]) { l.push(p.toString('latin1', i + 1, i + 1 + p[i])); i += p[i] + 1; } out.add(`asked for: ${l.join('.')}`); }
    const d = f.data; if (f.kind !== 'tcp' || d[0] !== 22 || d[5] !== 1) continue;
    let i = 43; i += 1 + d[i]; i += 2 + d.readUInt16BE(i); i += 1 + d[i]; const end = i + 2 + d.readUInt16BE(i); i += 2; while (i < end) { const k = d.readUInt16BE(i), n = d.readUInt16BE(i + 2); if (!k) out.add(`connected to: ${d.toString('latin1', i + 9, i + 4 + n)}`); i += 4 + n; }
  }
  return [...out].sort();
}
