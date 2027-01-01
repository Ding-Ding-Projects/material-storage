// A real OpenSSH server for tests, on a port of its own, with keys made a moment ago. It only lets in the person who
// runs the tests, and needs no rights of its own. Nothing of the computer's own SSH is read or changed.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

export const hasServer = existsSync('/usr/sbin/sshd') && existsSync('/usr/bin/ssh-keygen');
const free = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export async function startServer(more = '') {
  const dir = mkdtempSync(join(tmpdir(), 'ms-sshd-')), port = await free(), at = (n) => join(dir, n), keygen = (...a) => execFileSync('ssh-keygen', ['-q', ...a]), { username: user } = userInfo();
  for (const t of ['ed25519', 'rsa', 'ecdsa']) keygen('-t', t, '-N', '', '-f', at(`host-${t}`)); writeFileSync(at('keys'), '', { mode: 0o600 });
  writeFileSync(at('config'), `Port ${port}\nListenAddress 127.0.0.1\n${['ed25519', 'rsa', 'ecdsa'].map((t) => `HostKey ${at(`host-${t}`)}`).join('\n')}\nPidFile none\nAuthorizedKeysFile ${at('keys')}\nStrictModes no\nUsePAM no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin yes\nAllowTcpForwarding yes\nAllowStreamLocalForwarding yes\nGatewayPorts clientspecified\nAllowAgentForwarding yes\nX11Forwarding yes\nAcceptEnv MS_*\nSubsystem sftp internal-sftp\nMaxAuthTries 12\nMaxStartups 100\n${typeof more === 'function' ? more({ at, keygen }) : more}\n`);
  try { execFileSync('mkdir', ['-p', '/run/sshd']); } catch { /* only root needs this */ }
  const p = spawn('/usr/sbin/sshd', ['-D', '-e', '-f', at('config')], { stdio: ['ignore', 'ignore', 'pipe'] }); let log = ''; p.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i++) { if (await new Promise((ok) => { const s = connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); })) break; await new Promise((r) => setTimeout(r, 50)); if (i === 99 || p.exitCode !== null) throw new Error(`The SSH server did not start: ${log}`); }
  return { dir, port, user, at, keygen, pid: p.pid, get log() { return log; }, public: (t) => readFileSync(at(`host-${t}.pub`), 'utf8').trim(), allow: (...lines) => writeFileSync(at('keys'), `${lines.join('\n')}\n`), close() { p.kill(); rmSync(dir, { recursive: true, force: true }); } };
}
