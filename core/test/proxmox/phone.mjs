// The phone's side of a connection, for tests: played by Node, or by the real code of a phone in a process of its own.
// That process reads one JSON line per order and answers with one, and bytes travel as base64.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { connect, isIP } from 'node:net';
import { connect as tls } from 'node:tls';
import { linesNode } from '../../src/platform/lines-node.js';

export function playedPhone() {
  const lines = new Map(), plain = new Map(), doors = new Map(), node = linesNode({ agentAt: undefined }); let n = 0;
  const reach = ({ host, port }) => new Promise((ok) => { const s = tls({ host, port, ...(isIP(host) ? {} : { servername: host }), rejectUnauthorized: false }); s.once('error', (e) => ok({ trouble: { ECONNREFUSED: 'refused', ENOTFOUND: 'name' }[e.code] ?? 'tls' })); s.once('secureConnect', () => { const der = s.getPeerCertificate().raw; ok({ s, der: new Uint8Array(der), pin: createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g).join(':'), trusted: s.authorized }); }); });
  return async (op, o) => {
    if (op === 'pve.look') { const { s, ...r } = await reach(o); s?.destroy(); return r; }
    if (op === 'pve.dial') {
      const { s, ...r } = await reach(o); if (!s) return r; if (o.pin ? r.pin !== o.pin : !r.trusted) { s.destroy(); return { ...r, trouble: 'certificate' }; }
      const line = `l${++n}`, l = { s, got: [], over: false, wake: () => {} }; s.on('data', (b) => { l.got.push(b); l.wake(); }); s.on('error', () => {}); s.on('close', () => { l.over = true; l.wake(); }); lines.set(line, l); return { line };
    }
    if (op === 'pve.find') return { hosts: await new Promise((ok) => { const s = connect({ host: '127.0.0.1', port: o.port }); s.once('connect', () => { s.destroy(); ok(['127.0.0.1']); }); s.once('error', () => ok([])); }) };
    // The plain ones, for SSH.
    if (op === 'pve.plain') { try { const line = `l${++n}`; plain.set(line, await node.dial(o)); return { line }; } catch (e) { return { trouble: 'refused', why: e.message }; } }
    if (op === 'pve.door') { const line = `d${++n}`, d = { came: [], wake: () => {} }; try { d.at = await node.listen(o, (l) => { const c = `l${++n}`; plain.set(c, l); d.came.push(c); d.wake(); }); } catch { return { trouble: 'used' }; } doors.set(line, d); return { line, port: d.at.port }; }
    if (op === 'pve.came') { const d = doors.get(o.line); while (d && !d.over && !d.came.length) await new Promise((r) => { d.wake = r; }); return d?.came.length ? { line: d.came.shift() } : {}; }
    if (doors.has(o.line)) { const d = doors.get(o.line); doors.delete(o.line); d.over = true; d.at.close(); d.wake(); return {}; }
    if (plain.has(o.line)) { const l = plain.get(o.line); if (op === 'pve.read') { const data = await l.read(); return data ? { data } : { end: true }; } if (op === 'pve.write') return l.write(o.data).then(() => ({}), () => ({ trouble: 'lost' })); if (op === 'pve.finish') { l.finish(); return {}; } l.close(); plain.delete(o.line); return {}; }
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
