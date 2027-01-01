// A played Proxmox server as the pages see it: what the app's SSH part would answer, with the commands run for real by
// the played server of the shared tests.
import { spawn } from 'node:child_process';
// @ts-ignore plain JavaScript
import { led, playedNode as played } from '../../core/test/ssh/played-node.mjs';

export function playedNode(programs: Record<string, string> = {}) {
  const at = played(programs) as { dir: string; put: (p: string, t: string) => void; get: (p: string) => string | undefined; program: (n: string, b: string) => void; clear: () => void }, { get } = at, ran: { host: string; command: string; input?: string }[] = [];
  const data = { can: true, hosts: [] as any[], keys: [] as any[], known: [] as any[], doors: [], snippets: [], up: [], doorsHere: true, agentHere: false }; let say: (n: string, v: unknown) => void = () => {}, seq = 0, cut = false; const waits = new Map<number, (v: any) => void>(), taken: unknown[] = [];
  const ask = (q: object) => new Promise<any>((ok) => { const n = ++seq; waits.set(n, ok); say('ssh', { ask: n, ...q }); });
  const run = (h: string, command: string, input = '') => new Promise<any>((ok, no) => {
    ran.push({ host: h, command, input }); if (cut) { no(Object.assign(new Error('The line was cut.'), { code: 'ssh-away' })); return; }
    const p = spawn('bash', ['-c', led(command, at.dir)], { stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; }); p.stdin.on('error', () => {}); p.stdin.end(input); p.on('close', (code) => ok({ code, out, err }));
  });
  const more: Record<string, (x: any) => unknown> = {
    'ssh.list': () => structuredClone(data), 'ssh.answer': ({ ask: a, value }) => { taken.push(value); waits.get(a)?.(value); waits.delete(a); return {}; },
    'ssh.save': ({ host }) => { const was = data.hosts.find((h) => h.id === host.id); if (was) { Object.assign(was, host); return { id: was.id }; } const h = { port: 22, ...host, id: `h${++seq}` }; data.hosts.push(h); return { id: h.id }; },
    'ssh.remove': ({ id }) => { data.hosts = data.hosts.filter((h) => h.id !== id); return {}; }, 'ssh.leave': () => ({}),
    'ssh.key.make': ({ name }) => { const k = { id: `k${++seq}`, name, type: 'ssh-ed25519', print: 'SHA256:own', public: 'ssh-ed25519 AAAAown app', added: 1 }; data.keys.push(k); return { id: k.id, public: k.public }; }, 'ssh.key.remove': ({ id }) => { data.keys = data.keys.filter((k) => k.id !== id); return {}; },
    'ssh.known.add': ({ text }) => { for (const l of text.trim().split('\n')) data.known.push({ host: l.split(' ')[0] }); return {}; },
    'ssh.join': async ({ host, job }) => { const h = data.hosts.find((x) => x.id === host); if (h.keys?.length && h.let) return {}; if (!data.known.some((k) => k.host === h.host)) { const y = await ask({ job, kind: 'new', host: h.host, port: 22, name: h.name, type: 'ssh-ed25519', print: 'SHA256:uN3xp1Qe8ZkaYc0vHq7b' }); if (!y) throw Object.assign(new Error('The sign-in was called off.'), { code: 'ssh-stopped' }); data.known.push({ host: h.host }); } for (let round = 1; ; round++) { const a = await ask({ job, kind: 'password', host: h.host, name: h.name, user: h.user, round }); if (!a) throw Object.assign(new Error('The sign-in was called off.'), { code: 'ssh-stopped' }); if (a.value === 'correct horse') return {}; } },
    'ssh.key.give': ({ id, host }) => { const h = data.hosts.find((x) => x.id === host); h.keys = [id]; h.let = true; return {}; }, 'ssh.run': ({ host, command, input }) => run(host, command, input),
  };
  return { ...at, ran, data, taken, more, let: (f: typeof say) => { say = f; }, cut: (x: boolean) => { cut = x; }, /** As if the app had been let in before. */ inside: (s: string, n: string) => { data.keys.push({ id: 'k0', name: 'Material Storage, Home', public: 'ssh-ed25519 AAAAown app' }); data.hosts.push({ id: `h-${n}`, name: n, host: n, port: 22, user: 'root', keys: ['k0'], let: true, pve: { s, node: n } }); }, log: (p = 'zpool.log') => get(p)?.trim().split('\n') ?? [] };
}
