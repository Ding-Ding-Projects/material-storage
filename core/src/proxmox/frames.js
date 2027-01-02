// A WebSocket spoken by the app itself, over a connection whose certificate was already checked. Consoles need one, and
// the WebSocket a page brings along has no way to compare a certificate with the one a person agreed to.
import { concat } from '../bytes.js';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', plain = new TextEncoder(), read = new TextDecoder('latin1');
const base64 = (b) => btoa(String.fromCharCode(...b));
export const acceptOf = async (key) => base64(new Uint8Array(await crypto.subtle.digest('SHA-1', plain.encode(key + GUID))));
export const newKey = () => base64(crypto.getRandomValues(new Uint8Array(16)));

/** One message as it travels from the app to a server: always masked, as the standard asks. One from a server never is. */
export function frame(data, kind = 2, server = false) {
  const n = data.length, long = n > 65535 ? 8 : n > 125 ? 2 : 0, head = server ? 2 : 6, out = new Uint8Array(head + long + n), view = new DataView(out.buffer);
  out[0] = 0x80 | kind; out[1] = (server ? 0 : 0x80) | (long === 8 ? 127 : long === 2 ? 126 : n);
  if (long === 2) view.setUint16(2, n); else if (long === 8) { view.setUint32(2, Math.floor(n / 2 ** 32)); view.setUint32(6, n >>> 0); }
  if (server) { out.set(data, head + long); return out; }
  const mask = crypto.getRandomValues(new Uint8Array(4)); out.set(mask, 2 + long); for (let i = 0, a = 6 + long; i < n; i++) out[a + i] = data[i] ^ mask[i & 3];
  return out;
}
const MOST = 64 * 1024 * 1024;
/** Takes bytes as they come and hands out whole messages. `server` is for the other side, which only hears masked ones. */
export function reader(on, server = false) {
  let held = new Uint8Array(0), parts = [], size = 0, kind = 0;
  return (more) => {
    held = held.length ? concat(held, more) : more;
    for (;;) {
      if (held.length < 2) return; const view = new DataView(held.buffer, held.byteOffset, held.length), end = held[0] & 0x80, op = held[0] & 15, masked = held[1] & 0x80; let n = held[1] & 127, at = 2;
      if (n === 126) { if (held.length < 4) return; n = view.getUint16(2); at = 4; } else if (n === 127) { if (held.length < 10) return; n = view.getUint32(2) * 2 ** 32 + view.getUint32(6); at = 10; }
      if (n + size > MOST || !!masked !== server) throw new Error('The server sent something that is not a console.');
      const key = server ? at : -1; if (server) at += 4; if (held.length < at + n) return; const data = held.slice(at, at + n); if (server) for (let i = 0; i < n; i++) data[i] ^= held[key + (i & 3)]; held = held.subarray(at + n);
      if (op === 8) { on.close?.(data.length > 1 ? (data[0] << 8) | data[1] : 1005); return; } if (op === 9) { on.ping?.(data); continue; } if (op === 10) continue;
      if (op) kind = op; parts.push(data); size += n; if (end) { const whole = parts.length === 1 ? parts[0] : concat(...parts); parts = []; size = 0; on.message(whole, kind); }
    }
  };
}
/** Opens one over `pipe(on)`, which gives back `{ write, end }` and tells `on.data` and `on.end`. */
export async function openSocket(pipe, { host, path, headers = {}, protocol = 'binary' }, on) {
  const key = newKey(); let line, head = new Uint8Array(0), up = false, over = false, take, ok, no; const ready = new Promise((a, b) => { ok = a; no = b; });
  const finish = (code, why) => { if (over) return; over = true; line?.end(); if (up) on.close?.(code, why); else no(Object.assign(new Error(why || 'The server closed the connection.'), { code: 'pve-socket' })); };
  take = reader({ message: (b) => on.message(b), ping: (b) => line.write(frame(b, 10)), close: (c) => finish(c, '') });
  const want = await acceptOf(key);
  line = await pipe({
    data(b) {
      if (over) return;
      try {
        if (up) { take(b); return; }
        head = concat(head, b); const words = read.decode(head), stop = words.indexOf('\r\n\r\n'); if (stop < 0) { if (head.length > 65536) finish(1002, 'The server gave no answer that fits.'); return; }
        const [first, ...rest] = words.slice(0, stop).split('\r\n'), got = Object.fromEntries(rest.map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]));
        if (!/^HTTP\/1\.1 101/.test(first) || got['sec-websocket-accept'] !== want) { finish(1002, first.replace(/^HTTP\/\S+\s*/, '') || 'The server refused the console.'); return; }
        up = true; ok(); const left = head.slice(stop + 4); head = undefined; if (left.length) take(left);
      } catch (e) { finish(1002, e.message); }
    },
    end: (why) => finish(1006, why),
  });
  line.write(plain.encode([`GET ${path} HTTP/1.1`, `Host: ${host}`, 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', `Sec-WebSocket-Key: ${key}`, ...(protocol ? [`Sec-WebSocket-Protocol: ${protocol}`] : []), ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), '', ''].join('\r\n')));
  await ready;
  return { send: (b) => { if (!over) line.write(typeof b === 'string' ? frame(plain.encode(b), 1) : frame(b)); }, close: () => { if (!over) { line.write(frame(new Uint8Array([3, 232]), 8)); up = false; over = true; line.end(); } } };
}
