// The way through a VPN on a computer: starts the small program for the kind of file (vpn/), tells how it goes,
// and sends the app's own requests into the proxy it opens. The file and the password go in by its first line,
// never on the command line, and the proxy asks for a word that is new each time.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fetch as go, ProxyAgent, WebSocket } from 'undici';

const NAMES = { openvpn: 'material-storage-vpn', wireguard: 'material-storage-wireguard' };
export function createVpnRunner({ dirs, platform = process.platform, start = spawn, exists = existsSync }) {
  const find = (kind) => dirs.filter(Boolean).map((d) => join(d, `${NAMES[kind]}${platform === 'win32' ? '.exe' : ''}`)).find(exists);
  return function run({ kind, text, user, password }, tell) {
    const program = find(kind); if (!program) throw Object.assign(new Error('This version of the app came without the program for VPN files.'), { code: 'profile' });
    const token = randomBytes(24).toString('hex'), p = start(program, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); let rest = '', agent, over = false;
    const end = (s) => { if (over) return; over = true; void agent?.destroy().catch(() => {}); if (s) tell(s); };
    p.on('error', () => end({ state: 'failed', code: 'other', why: 'The program for VPN files could not be started.' }));
    p.on('exit', () => end({ state: 'stopped', code: 'other', why: 'The program for VPN files stopped.' }));
    p.stdin.on('error', () => {}); p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      rest += d; const l = rest.split('\n'); rest = l.pop();
      for (const x of l) {
        let s; try { s = JSON.parse(x); } catch { continue; } if (over) return;
        if (s.proxy && !agent) agent = new ProxyAgent({ uri: `http://127.0.0.1:${s.proxy}`, token: `Basic ${Buffer.from(`storage:${token}`).toString('base64')}`, proxyTunnel: true, connections: 32, headersTimeout: 120_000, bodyTimeout: 120_000 });
        if (s.state === 'failed' || s.state === 'stopped') end(s); else tell(s);
      }
    });
    p.stdin.write(`${JSON.stringify({ profile: text, username: user ?? '', password: password ?? '', token })}\n`);
    return {
      fetch: (url, o) => { if (!agent || over) return Promise.reject(new Error('The VPN is not connected.')); return go(url, { ...o, dispatcher: agent }); },
      /** The same way out for a connection that stays open. */
      socket: class extends WebSocket { constructor(url, protocols) { if (!agent || over) throw new Error('The VPN is not connected.'); super(url, { protocols, dispatcher: agent }); } },
      close() { end(); p.stdin.end('{"op":"stop"}\n'); const t = setTimeout(() => p.kill(), 3000); p.once('exit', () => clearTimeout(t)); },
    };
  };
}
