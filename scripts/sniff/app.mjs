// The app's own engine, as it runs on a computer, doing one errand. What must stay unreadable is written to a file for the watcher.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { createStorage } from '../../core/src/storage.js';
import { nodePlatform } from '../../core/src/platform/node.js';
import { createHome } from '../../desktop/src/home.mjs';
import { createVpnRunner } from '../../desktop/src/vpn.mjs';

const [, , errand, dir, program] = process.argv, { github, docker, home } = JSON.parse(process.env.KEYS), ask = createInterface({ input: process.stdin })[Symbol.asyncIterator](), tell = async (w) => { console.log(w); await ask.next(); };
const mark = (n) => `${n} ${Array.from({ length: 6 }, () => Math.random().toString(36).slice(2, 10)).join(' ')}`, email = `${mark('m').replace(/\W/g, '').slice(0, 20)}@example.com`, password = mark('a made up password'), folder = mark('Holiday in').slice(0, 40), file = `${mark('tax').slice(0, 40)}.txt`, text = mark('A line that nobody else may read:');
const secrets = [['the password', password], ['the name of a folder', folder], ['the name of a file', file], ['what is in a file', text], ['the email', email]], sign = [['the sign-in at GitHub', github], ['the sign-in at Docker Hub', docker.token]], keep = () => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${errand}.json`), JSON.stringify([...secrets, ...sign].map(([n, v]) => [n, Buffer.isBuffer(v) ? { b: v.toString('base64') } : v]))); };
const make = (name) => createStorage(nodePlatform({ dir: join(dir, name), name, secret: { put: (x) => x, get: (x) => x }, home: createHome(), ...(program ? { vpn: createVpnRunner({ dirs: [join(program, '..')], exists: () => true, start: (_p, a, o) => spawn(program, a, o) }) } : {}) }), { cost: { ops: 2, mem: 64 << 20 } });
const { spawn } = await import('node:child_process'); const until = async (f, s = 30) => { for (let i = 0; i < s * 20; i++) { if (await f()) return; await wait(50); } throw new Error('It took too long.'); };
const account = async (s, host) => { const { sheet } = await s.call('create', { email, password, host }); secrets.push(['the recovery key', String(sheet.code ?? sheet.words ?? sheet.text ?? (typeof sheet === 'string' ? sheet : JSON.stringify(sheet)))], ['the key of the files', Buffer.from(s.me.vk)]); if (s.me.session?.token) sign.push(['the sign-in at the own host', s.me.session.token]); };
const body = Buffer.from(`${text}\n`.repeat(40_000)), same = async (s, id, b) => { if (Buffer.compare(Buffer.from(await s.call('read', { id })), b)) throw new Error('The file came back changed.'); };
async function useIt(s) {
  await s.call('place.github', { token: github }); await s.call('place.docker', docker); const f = await s.call('folder', { name: folder }), { id } = await s.call('write', { parent: f.id, name: file, bytes: body });
  const r = await s.call('sync'); if (r.errors.length) throw new Error(JSON.stringify(r.errors)); await s.call('makeRoom'); await same(s, id, body); return { id, f };
}
if (errand === 'control') { // everything, in the open, so the watcher shows that it can find it
  keep(); for (const [, v] of [...secrets, ...sign]) for (const e of [(x) => x, (x) => Buffer.from(x).toString('base64'), (x) => Buffer.from(`ab${x}`).toString('base64'), (x) => Buffer.from(x).toString('hex')]) await fetch(`http://${home}:8787/nothing`, { method: 'POST', body: `${'.'.repeat(1400)}${e(v)}` }).then((r) => r.arrayBuffer()).catch((x) => { if (!/other side closed|terminated|RESET|EPIPE/.test(`${x.cause?.message} ${x.cause?.code} ${x.message}`)) throw x; });
} else if (errand === 'straight') { const s = await make('a'); await account(s, { kind: 'own', base: 'https://files.example.com' }); keep(); await useIt(s); keep(); await s.close(); }
else if (errand === 'vpn') {
  const s = await make('b'); await account(s, { kind: 'device' }); keep(); await s.call('vpn.add', { files: [{ name: 'made-up.conf', bytes: readFileSync(process.env.PROFILE) }] }); await until(async () => (await s.call('state')).vpn.now.state === 'connected');
  const { f } = await useIt(s); await tell('stop'); await until(async () => (await s.call('state')).vpn.now.state !== 'connected', 40);
  const b2 = Buffer.concat([body, Buffer.from('later')]), { id } = await s.call('write', { parent: f.id, name: `late ${file}`, bytes: b2 }), going = s.call('sync'); await wait(6000); if ((await s.call('state')).sync.state !== 'working') throw new Error('It did not wait.'); await tell('start');
  await going; await until(async () => (await s.call('state')).vpn.now.state === 'connected', 60); await s.call('sync'); await s.call('makeRoom'); await same(s, id, b2); await s.close();
} else if (errand === 'false') {
  const s = await make('c'); await s.call('create', { email, password, host: { kind: 'own', base: 'https://files.example.com' } }).then(() => { throw new Error('A false certificate was taken.'); }, (e) => { if (e.code !== 'offline') throw e; });
  await account(s, { kind: 'device' }); keep(); for (const [op, o] of [['place.github', { token: github }], ['place.docker', docker], ['place.host', { base: 'https://files.example.com', email, password }]]) await s.call(op, o).then(() => { throw new Error(`A false certificate was taken: ${op}`); }, (e) => { if (!/reached|answer/.test(e.message)) throw e; }); await s.close();
} else if (errand === 'open') { const s = await make('d'); keep(); await s.call('create', { email, password, host: { kind: 'own', base: 'http://files.example.com' } }).then(() => { throw new Error('It was sent without https.'); }, (e) => { if (e.code !== 'open') throw e; }); await s.close(); }
else if (errand === 'home') { const s = await make('e'); await account(s, { kind: 'own', base: `http://${home}:8787` }); const { id } = await s.call('write', { name: file, bytes: body }); await s.call('sync'); await s.call('makeRoom'); await same(s, id, body); keep(); await s.close(); }
process.exit(0);
