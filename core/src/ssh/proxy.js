// The way to a server through a proxy, as companies and schools have them: SOCKS 5 or HTTP. Whatever goes through is locked
// by SSH already.
const utf8 = new TextEncoder(), words = new TextDecoder('latin1'), fail = (m) => Object.assign(new Error(m), { code: 'ssh-away' });
const join = (...l) => { const o = new Uint8Array(l.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of l) { o.set(b, at); at += b.length; } return o; };
const WHY = { 1: 'The proxy could not do it.', 2: 'The proxy does not allow that server.', 3: 'The proxy cannot reach that network.', 4: 'The proxy cannot reach that server.', 5: 'Nothing answers at that address and port.' };
/** `line` leads to the proxy. Gives back a line to `host` and `port`. */
export async function through(line, { kind, user = '', password = '' }, { host, port }) {
  let held = new Uint8Array(0); const more = async () => { const b = await line.read(); if (!b) throw fail('The proxy hung up.'); held = join(held, b); }, take = async (n) => { while (held.length < n) await more(); const r = held.slice(0, n); held = held.slice(n); return r; };
  const name = utf8.encode(host.replace(/^\[|\]$/g, ''));
  if (kind === 'http') {
    const at = `${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${port}`; if (/[\r\n\s]/.test(at)) throw fail('That is not an address.');
    await line.write(utf8.encode(`CONNECT ${at} HTTP/1.1\r\nHost: ${at}\r\n${user ? `Proxy-Authorization: Basic ${btoa(String.fromCharCode(...utf8.encode(`${user}:${password}`)))}\r\n` : ''}\r\n`));
    let end; while ((end = words.decode(held).indexOf('\r\n\r\n')) < 0) { if (held.length > 65536) throw fail('The proxy gave no answer that fits.'); await more(); } const first = words.decode(held).split('\r\n')[0]; held = held.slice(end + 4);
    if (!/^HTTP\/1\.[01] 2\d\d/.test(first)) throw fail(/ 407/.test(first) ? 'The proxy wants a name and a password, or another one.' : `The proxy said no: ${first.replace(/^HTTP\/\S+\s*/, '').slice(0, 120)}`);
  } else {
    await line.write(user ? new Uint8Array([5, 2, 0, 2]) : new Uint8Array([5, 1, 0])); const [v, way] = await take(2); if (v !== 5) throw fail('That is not a SOCKS 5 proxy.');
    if (way === 2) { const u = utf8.encode(user), p = utf8.encode(password); if (u.length > 255 || p.length > 255) throw fail('That name or password is too long for the proxy.'); await line.write(join(new Uint8Array([1, u.length]), u, new Uint8Array([p.length]), p)); if ((await take(2))[1]) throw fail('The proxy wants a name and a password, or another one.'); } else if (way) throw fail('The proxy wants a name and a password, or another one.');
    if (name.length > 255) throw fail('That is not an address.'); await line.write(join(new Uint8Array([5, 1, 0, 3, name.length]), name, new Uint8Array([port >> 8, port & 255]))); const [, code, , kind2] = await take(4); if (code) throw fail(WHY[code] ?? 'The proxy could not do it.'); await take((kind2 === 1 ? 4 : kind2 === 4 ? 16 : (await take(1))[0]) + 2);
  }
  return { ...line, async read() { if (held.length) { const b = held; held = new Uint8Array(0); return b; } return line.read(); } };
}
