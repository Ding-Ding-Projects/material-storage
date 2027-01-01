// How a phone reaches a Proxmox server. The phone itself only opens the connection and compares the certificate, before
// anything is sent; what is said over it is shared with nobody and the same on both kinds of phone.
import { asker } from '../proxmox/http.js';
import { readCertificate } from '../proxmox/certificate.js';

const AWAY = { refused: 'Nothing answers at that address and port.', name: 'That name leads nowhere.', unreachable: 'That address cannot be reached from here.', timeout: 'No answer came in time.', tls: 'Something answers there, but not with a secure connection.', local: 'The phone does not let this app reach your own network. Allow it in the settings of the phone, under Local network.' };
/** `asks(op, o)` asks the phone. Its answers are plain: bytes, or what stood in the way. */
export function pinnedPhone(asks) {
  let fresh; const need = async (op, o) => { await (fresh ??= asks('pve.clear', {})); return asks(op, o); };
  const facts = (r) => ({ pin: r.pin, trusted: !!r.trusted, ...readCertificate(r.der) }), away = (r) => Object.assign(new Error(AWAY[r.trouble] ?? r.why ?? 'The connection was lost.'), { code: 'pve-away' });
  async function dial(to) {
    const r = await need('pve.dial', { host: to.host, port: to.port, pin: to.pin }), { line } = r;
    if (r.trouble === 'certificate') throw Object.assign(new Error(to.pin ? 'This server now shows another certificate than the one you agreed to. Nothing was sent.' : 'Nobody vouches for the certificate of this server yet.'), { code: 'pve-cert', seen: facts(r) });
    if (r.trouble) throw away(r); let over = false, why;
    return {
      get why() { return why; },
      async read() { if (over) return null; const x = await need('pve.read', { line }); if (x.data) return x.data; over = true; why = x.trouble ? away(x).message : undefined; return null; },
      async write(data) { const x = await need('pve.write', { line, data }); if (x?.trouble) throw away(x); },
      close() { over = true; void need('pve.shut', { line }).catch(() => {}); },
    };
  }
  return {
    async look({ host, port }) { const r = await need('pve.look', { host, port }); if (r.trouble) throw away(r); return facts(r); },
    async find(port = 8006) { const r = await need('pve.find', { port }); if (r.trouble) throw away(r); return r.hosts.map((host) => ({ host, port })); },
    ask: asker(dial),
    async pipe(to, on) { const line = await dial(to); let last = Promise.resolve(); void (async () => { for (let b; (b = await line.read().catch(() => null)); ) on.data(b); on.end(line.why); })(); return { write: (b) => { last = last.then(() => line.write(b)).catch(() => {}); }, end: () => { void last.then(() => line.close()); } }; },
  };
}
