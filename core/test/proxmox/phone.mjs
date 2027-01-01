// The phone's side of a connection, for tests: played by Node, or by the real code of a phone in a process of its own.
// That process reads one JSON line per order and answers with one, and bytes travel as base64.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { connect, isIP } from 'node:net';
import { connect as tls } from 'node:tls';

export function playedPhone() {
  const lines = new Map(); let n = 0;
  const reach = ({ host, port }) => new Promise((ok) => { const s = tls({ host, port, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: false }); s.once('error', (e) => ok({ trouble: { ECONNREFUSED: 'refused', ENOTFOUND: 'name' }[e.code] ?? 'tls' })); s.once('secureConnect', () => { const der = s.getPeerCertificate().raw; ok({ s, der: new Uint8Array(der), pin: createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g).join(':'), trusted: s.authorized }); }); });
  return async (op, o) => {
    if (op === 'pve.look') { const { s, ...r } = await reach(o); s?.destroy(); return r; }
    if (op === 'pve.dial') {
      const { s, ...r } = await reach(o); if (!s) return r; if (o.pin ? r.pin !== o.pin : !r.trusted) { s.destroy(); return { ...r, trouble: 'certificate' }; }
      const line = `l${++n}`, l = { s, got: [], over: false, wake: () => {} }; s.on('data', (b) => { l.got.push(b); l.wake(); }); s.on('error', () => {}); s.on('close', () => { l.over = true; l.wake(); }); lines.set(line, l); return { line };
    }
    if (op === 'pve.find') return { hosts: await new Promise((ok) => { const s = connect({ host: '127.0.0.1', port: o.port }); s.once('connect', () => { s.destroy(); ok(['127.0.0.1']); }); s.once('error', () => ok([])); }) };
    if (op === 'pve.clear') { for (const l of lines.values()) l.s.destroy(); lines.clear(); return {}; }
    const l = lines.get(o.line); if (!l) return { end: true };
    if (op === 'pve.read') { while (!l.got.length && !l.over) await new Promise((r) => { l.wake = r; }); return l.got.length ? { data: new Uint8Array(Buffer.concat(l.got.splice(0))) } : { end: true }; }
    if (op === 'pve.write') return new Promise((ok) => { l.s.write(o.data, (e) => ok(e ? { trouble: 'lost' } : {})); });
    l.s.destroy(); lines.delete(o.line); return {};
  };
}
/** `command` starts the code of a phone, such as `java -cp out Try`. */
export function realPhone(command) {
  const [what, ...rest] = command.split(' '), p = spawn(what, rest, { stdio: ['pipe', 'pipe', 'inherit'] }), open = new Map(); let held = '', n = 0; p.unref(); for (const s of [p.stdin, p.stdout]) s.unref?.();
  p.stdout.setEncoding('utf8').on('data', (t) => { held += t; for (let i; (i = held.indexOf('\n')) >= 0; held = held.slice(i + 1)) { const r = JSON.parse(held.slice(0, i)), ok = open.get(r.n); open.delete(r.n); for (const k of ['der', 'data']) if (r[k]) r[k] = new Uint8Array(Buffer.from(r[k], 'base64')); ok(r); } });
  p.on('exit', (c) => { for (const ok of open.values()) ok({ trouble: 'lost', why: `The phone stopped with ${c}.` }); });
  return Object.assign((op, o) => new Promise((ok) => { open.set(++n, ok); p.stdin.write(`${JSON.stringify({ n, op, ...o, ...(o.data ? { data: Buffer.from(o.data).toString('base64') } : {}) })}\n`); }), { close: () => p.kill() });
}
