// https for made-up servers: an authority that only the computer of the test trusts, and a front that speaks for a server of plain http.
//   node tls.mjs serve <folder> <port> <port behind it> <file> <name>...   is such a front. Whoever gets through is written into the file.
//   node tls.mjs <folder>   makes the authority. CA names that folder afterwards, when this computer trusts its ca.crt.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const git = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', ssl = (...a) => execFileSync(existsSync(git) ? git : 'openssl', a, { stdio: ['ignore', 'ignore', 'pipe'] });
export function authority(dir) {
  mkdirSync(dir, { recursive: true }); const at = (f) => join(dir, f); writeFileSync(at('ca.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=v\nprompt=no\n[dn]\nCN=Made up for a test\n[v]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\n');
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '5', '-config', at('ca.cnf'), '-keyout', at('ca.key'), '-out', at('ca.crt')); return dir;
}
/** A certificate for these names, by the authority in `ca`. */
export function certificate(ca, names) {
  const dir = mkdtempSync(join(tmpdir(), 'ms-tls-')), at = (f) => join(dir, f); try {
    writeFileSync(at('x.cnf'), `[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=${names[0]}\n[v]\nsubjectAltName=${names.map((n) => `${/^[\d.]+$/.test(n) ? 'IP' : 'DNS'}:${n}`).join(',')}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n`);
    ssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-config', at('x.cnf'), '-keyout', at('x.key'), '-out', at('x.csr'));
    ssl('x509', '-req', '-sha256', '-days', '4', '-in', at('x.csr'), '-CA', join(ca, 'ca.crt'), '-CAkey', join(ca, 'ca.key'), '-set_serial', String(Date.now()), '-extfile', at('x.cnf'), '-extensions', 'v', '-out', at('x.crt'));
    return { key: readFileSync(at('x.key')), cert: readFileSync(at('x.crt')) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** https in front of the server at this port, or at the one that `to` gives for a name. `asked` counts the requests that came through, `words` are their sign-ins. */
export async function front(to, pair, { address = '127.0.0.1', port = 0 } = {}) {
  const f = { asked: 0, lines: 0, words: new Set() }, s = createServer(pair, (q, a) => {
    f.asked++; if (q.headers.authorization) f.words.add(q.headers.authorization.replace(/^\w+ /, '')); const r = request({ host: '127.0.0.1', port: typeof to === 'function' ? to(q.headers.host.split(':')[0]) : to, path: q.url, method: q.method, headers: q.headers }, (x) => { const h = { ...x.headers }; if (h.location) h.location = h.location.replace(/^http:/, 'https:'); a.writeHead(x.statusCode, h); x.pipe(a); }); r.on('error', () => a.destroy()); q.on('error', () => r.destroy()); q.pipe(r);
  });
  s.on('tlsClientError', () => {}); s.on('connection', () => { f.lines++; }); await new Promise((ok) => s.listen(port, address, ok)); f.port = s.address().port; f.close = () => { s.closeAllConnections(); s.close(); }; return f;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , what, dir, port, to, file, ...names] = process.argv; if (what !== 'serve') authority(what); else { const f = await front(Number(to), certificate(dir, names), { port: Number(port) }); setInterval(() => { writeFileSync(file, JSON.stringify({ asked: f.asked, lines: f.lines })); }, 200); }
}
