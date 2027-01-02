// The SSH pages on the real engine and a real OpenSSH server of this computer: adding a server, terminals, files, keys,
// doors and one command on several servers, done by pressing the buttons.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Blob as NodeBlob } from 'node:buffer';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { render } from 'lit';
// @ts-ignore plain JavaScript
import { linesNode } from '../../core/src/platform/lines-node.js';
// @ts-ignore plain JavaScript
import { sshEngine } from '../../core/src/ssh/engine.js';
// @ts-ignore plain JavaScript
import { sshOps } from '../../core/src/ssh/ops.js';
// @ts-ignore plain JavaScript
import { hasServer, startServer } from '../../core/test/ssh/server.mjs';
import { useDoor } from '../src/files/client';
import { setRerender } from '../src/load';
import { TOOLS } from '../src/views/tools/registry';
import { view } from '../src/views/tools/ssh';
import { forgetBring } from '../src/views/tools/ssh/bring';
import { forgetAll, ssh } from '../src/views/tools/ssh/client';
import { closeOwn } from '../src/views/tools/ssh/doors';
import { forgetFiles } from '../src/views/tools/ssh/files';
import { forgetMany } from '../src/views/tools/ssh/many';
import { forgetForm } from '../src/views/tools/ssh/servers';
import { endAll, pace, sessions } from '../src/views/tools/ssh/term';
import { until, wait } from './proxmox-door';

// The page of these tests has byte arrays of its own, which the engine would not know as such.
globalThis.Uint8Array = new TextEncoder().encode('').constructor as never; if (!Blob.prototype.stream) globalThis.Blob = NodeBlob as never;
globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
const pack = new Uint8Array(readFileSync(join(process.cwd(), '../core/src/ssh/ssh.pack')));
async function open() {
  const s = await startServer(); let data: any = {}; const ears = new Set<(v: any) => void>(), states = new Set<(v: any) => void>(), kept: Record<string, any> = {}, home = { files: [] as { name: string; text: string }[] };
  const big = new TextEncoder().encode('from my files\n'), p = sshOps({ platform: { lines: { ...linesNode({ agentAt: undefined }), home: async () => home.files }, ssh: () => sshEngine(async () => pack) }, now: Date.now, need: () => ({ data }), change: async (f: any) => { data = f(data); }, emit: (_n: string, v: any) => { for (const f of ears) f(v); }, vault: () => ({ item: () => ({ size: big.length }), async *stream() { yield big; }, async add(to: string, name: string, src: any) { kept[`${to}/${name}`] = new TextDecoder().decode(await src.read(0, src.size)); return name; } }) });
  const mine: Record<string, (x: any) => any> = { list: ({ id }) => ({ folder: { id: id ?? 'root', name: id ?? '' }, path: [{ id: 'root', name: '' }, ...(id ? [{ id, name: id }] : [])], items: id ? [] : [{ id: 'f1', kind: 'file', name: 'notes.txt', size: big.length, parent: 'root', trash: false }, { id: 'd1', kind: 'folder', name: 'Servers', size: 0, parent: 'root', trash: false }] }), folder: ({ name }) => ({ id: name }), write: (x) => { kept[`${x.parent}/${x.name}`] = x.text; return {}; } };
  useDoor({ async call(op: string, x: any) { try { return { value: await (mine[op] ?? p.ops[op])(x ?? {}) }; } catch (e) { const y = e as Error & { code?: string }; return { failed: { message: y.message, code: y.code } }; } }, on: (n: string, f: any) => { if (n === 'state') states.add(f); if (n === 'ssh') ears.add(f); return () => ears.delete(f); } } as never); /* What the test before left behind may have listened at no door meanwhile. */ forgetAll();
  const box = document.createElement('div'); document.body.append(box); const draw = () => { const l = location.hash.replace(/^#\/tools\/ssh\/?/, '').split('/').filter(Boolean).map(decodeURIComponent); render(view(l), box); }; setRerender(draw); addEventListener('hashchange', draw);
  const go = async (...l: string[]) => { location.hash = ['#/tools/ssh', ...l.map(encodeURIComponent)].join('/'); draw(); await wait(5); await until(() => !box.querySelector('[aria-busy="true"]'), `${l.join(' ')} to be ready`); };
  const button = (t: string | RegExp, at: ParentNode = document) => [...at.querySelectorAll<HTMLElement>('button, a, md-filled-button, md-filled-tonal-button, md-outlined-button, md-text-button, md-icon-button')].find((b) => { const x = [[...b.childNodes].filter((n) => n.nodeType !== 8 && (n as Element).tagName !== 'MD-ICON').map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim(), b.getAttribute('aria-label') ?? '']; return x.some((y) => (typeof t === 'string' ? y === t : t.test(y))); });
  const click = async (t: string | RegExp, at?: ParentNode) => { const b = await until(() => button(t, at), `the button ${t}`); b.click(); await wait(5); }, type = async (sel: string, v: string) => { const f = await until(() => document.querySelector<HTMLInputElement>(sel), sel); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); await wait(2); };
  const pickIn = async (label: string, want: string) => { const s = await until(() => [...document.querySelectorAll<any>('mr-select')].find((x) => x.getAttribute('label') === label || x.label === label), label); s.value = want; s.dispatchEvent(new Event('change', { bubbles: true })); await wait(10); };
  const host = async (more = {}) => { const k = await p.ops['ssh.key.make']({ name: 'mine' }); s.allow(k.public); await p.ops['ssh.known.add']({ text: `[127.0.0.1]:${s.port} ${s.public('ed25519')}\n` }); return (await p.ops['ssh.save']({ host: { name: 'garden', host: '127.0.0.1', port: s.port, user: s.user, keys: [k.id], ...more } })).id as string; };
  return { state: (v: any) => { for (const f of states) f(v); }, s, p, box, go, click, button, type, pickIn, host, kept, home, get data() { return data; }, text: () => box.textContent!.replace(/\s+/g, ' '), sheet: () => document.querySelector<HTMLElement>('[role=dialog], [role=alertdialog]'), async close() { endAll(); removeEventListener('hashchange', draw); setRerender(() => {}); render('', box); box.remove(); for (const d of document.querySelectorAll('.scrim')) d.parentElement?.remove(); p.stop(); useDoor(undefined); s.close(); location.hash = ''; } };
}
let a: Awaited<ReturnType<typeof open>>; const said = () => sessions()[0].text();
beforeEach(() => { forgetAll(); forgetForm(); forgetFiles(); forgetMany(); forgetBring(); closeOwn(); pace.ms = 30; }); afterEach(async () => { await a?.close(); });

it('is on the Tools page', () => { expect(TOOLS.map((t) => t.id)).toContain('ssh'); });
describe.runIf(hasServer)('SSH', { timeout: 15_000 }, () => {
  it('a server is added with its address alone, and its fingerprint is asked first', async () => {
    a = await open(); const k = await a.p.ops['ssh.key.make']({ name: 'laptop' }); a.s.allow(k.public); await a.go(); expect(a.text()).toContain('No server yet'); await a.go('add'); await a.type('#ssh-where', `${a.s.user}@127.0.0.1:${a.s.port}`); await a.pickIn('Key', k.id); await a.click('Go on'); (await until(() => document.querySelector<HTMLElement>('#ssh-yes'), 'the fingerprint')).click();
    await until(() => sessions()[0]?.at === 'on', 'the terminal'); expect(a.data.ssh.known).toHaveLength(1); expect(a.data.ssh.hosts[0].keys).toEqual([k.id]); expect(location.hash).toBe('#/tools/ssh/terminal');
  });
  it('a wrong address says so and leaves nothing behind', async () => { a = await open(); await a.go('add'); await a.type('#ssh-where', 'a b'); await a.click('Go on'); await until(() => a.text().includes('Write the address like')); expect(a.data.ssh?.hosts ?? []).toEqual([]); });
  it('a terminal is typed in, searched, split, and its words can be kept', async () => {
    a = await open(); await a.host({ start: '/bin/sh', record: true }); await a.go(); await a.click('Open'); await until(() => sessions()[0]?.at === 'on'); const t = sessions()[0]; t.type('echo one-$((40+2))\n'); await until(() => said().includes('one-42'), 'the answer'); await a.click('Search'); await a.type('#ssh-find', 'one-42'); await until(() => /1 \/ 1/.test(a.text()), 'the hit'); expect(t.term.getSelection()).toBe('one-42');
    await a.click('New terminal'); await until(() => sessions().length === 2); await a.click('Side by side'); await until(() => a.box.querySelectorAll('ssh-pane').length === 2); t.type('exit 3\n'); await until(() => t.at === 'ended'); await until(() => a.text().includes('It ended with 3')); await until(() => Object.keys(a.kept).some((x) => x.startsWith('SSH recordings/garden'))); expect(Object.values(a.kept)[0]).toContain('one-42'); expect(Object.values(a.kept)[0]).not.toContain('\x1b');
  });
  it('a cut line comes back by itself', async () => {
    a = await open(); await a.host({ start: '/bin/sh' }); await a.go(); await a.click('Open'); await until(() => sessions()[0]?.at === 'on'); const t = sessions()[0], l = t.line; for (const x of execFileSync('pgrep', ['-P', String(a.s.pid)]).toString().split('\n').filter(Boolean)) process.kill(Number(x)); await until(() => t.at === 'waiting' || t.line !== l, 'the cut'); await until(() => t.at === 'on' && t.line !== l, 'the line again'); t.type('echo back\n'); await until(() => t.text().includes('back'));
  });
  it('files go both ways, are changed in place, and a deletion asks first', async () => {
    a = await open(); const id = await a.host(), d = join(a.s.dir, 'f'); mkdirSync(d); writeFileSync(join(d, 'a.conf'), 'x=1\n', { mode: 0o600 }); writeFileSync(join(d, '.hid'), ''); mkdirSync(join(d, 'sub')); writeFileSync(join(d, 'sub/deep.txt'), 'deep'); await a.go('files', id, d); await until(() => a.text().includes('a.conf')); expect(a.text()).not.toContain('.hid');
    await a.click('Send notes.txt to the server'); await until(() => existsSync(join(d, 'notes.txt')) && a.button('notes.txt')); expect(readFileSync(join(d, 'notes.txt'), 'utf8')).toBe('from my files\n'); await a.click('Send notes.txt to the server'); await until(() => a.sheet()); expect(a.sheet()!.textContent).toContain('Replace notes.txt'); await a.click('Cancel', a.sheet()!);
    await a.click('a.conf'); await until(() => a.text().includes('Everybody')); const box = document.querySelector<HTMLInputElement>('[aria-label="Everybody: read"]')!; box.click(); await until(() => (execFileSync('stat', ['-c', '%a', join(d, 'a.conf')]).toString().trim() === '604')); await a.click('Change the text'); await a.type('#ssh-text', 'x=2\n'); await a.click('Save'); await until(() => readFileSync(join(d, 'a.conf'), 'utf8') === 'x=2\n'); await until(() => a.button(/^a\.conf\..*\.bak$/), 'the old one');
    for (const n of ['sub']) { const c = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find((x) => x.getAttribute('aria-label') === `Pick ${n}`)!; c.click(); } await a.click('Bring them'); await until(() => a.kept['sub/deep.txt'] === 'deep', 'the folder'); await until(() => a.button('Delete', a.box.querySelector('.pv-picked') ?? document.createElement('i'))); await a.click('Delete', a.box.querySelector('.pv-picked')!); await until(() => a.sheet()); expect(existsSync(join(d, 'sub'))).toBe(true); expect(a.sheet()!.textContent).toContain(join(d, 'sub')); await a.click('Delete for good', a.sheet()!); await until(() => !existsSync(join(d, 'sub')));
  });
  it('everything about servers leaves the page once the files are locked', async () => {
    a = await open(); await a.host(); await a.go(); expect(a.text()).toContain('garden'); await a.click('Open'); await until(() => sessions()[0]?.at === 'on', 'the terminal'); await a.go('doors'); expect(ssh.all?.hosts.length).toBe(1);
    a.state({ signedIn: true, locked: true }); expect([ssh.all, sessions().length]).toEqual([undefined, 0]); a.state({ signedIn: true }); await a.go(); expect(a.text()).toContain('garden');
  });
  it('doors open and close', async () => {
    a = await open(); await a.host(); const web = createServer((c) => { c.on('error', () => {}); c.end('hello from behind'); }).listen(0, '127.0.0.1'); await new Promise((r) => web.once('listening', r)); const port = (web.address() as any).port, mine = 20000 + Math.floor(Math.random() * 20000); await a.go('doors'); await a.type('#door-port', String(mine)); await a.type('#door-to', '127.0.0.1'); await a.type('#door-to-port', String(port)); await a.click('Open the door'); await until(() => a.data.ssh.doors?.length === 1 && a.text().includes(`here:${mine}`));
    const got = () => new Promise<string>((ok) => { const c = connect(mine, '127.0.0.1'); let t = ''; c.on('data', (x) => { t += x; }); c.on('close', () => ok(t)); c.on('error', () => ok('')); }); await until(() => document.querySelector<any>(`#door-${a.data.ssh.doors[0].id} md-switch, [id^=door-] md-switch`)); let said = ''; for (let i = 0; i < 100 && !(said = await got()); i++) await wait(20); expect(said).toBe('hello from behind'); await a.p.ops['ssh.door.shut']({ id: a.data.ssh.doors[0].id }); expect(await got()).toBe(''); web.close();
  });
  it('one command on several servers, with each answer by itself', async () => {
    a = await open(); await a.host(); await a.p.ops['ssh.save']({ host: { name: 'gone', host: '127.0.0.1', port: 1, user: 'x' } }); await a.go('many'); await a.type('#many-text', 'echo "from $((1+1))"'); for (const c of document.querySelectorAll<HTMLInputElement>('.ssh-tick input')) { if (/All/.test(c.parentElement!.textContent!)) c.click(); } await wait(5); await a.click('Run on 2'); await until(() => a.text().includes('from 2') && a.text().includes('Does not answer'), 'both answers'); await a.type('#many-text', 'rm -rf /tmp/none-such'); await a.click('Run on 2'); await until(() => a.sheet()); expect(a.sheet()!.textContent).toContain('garden, gone'); await a.click('Cancel', a.sheet()!);
  });
  it('keys are made, shown and named; the secret half is never on the page', async () => {
    a = await open(); await a.host(); await a.go('keys'); expect(a.text()).toContain('opens garden'); await a.click('Make a key'); await a.type('#ssh-key-name', 'second'); await a.click('Make it'); await until(() => a.data.ssh.keys.length === 2 && !a.sheet()); expect(a.text()).toContain('opens nothing yet'); expect(document.body.innerHTML).not.toContain('PRIVATE KEY'); await a.go('known'); expect(a.text()).toContain(`127.0.0.1:${a.s.port}`);
  });
  it('takes over what another program has', async () => {
    a = await open(); a.s.keygen('-t', 'ed25519', '-N', '', '-f', a.s.at('id_old')); a.home.files = [{ name: 'config', text: 'Host nas\n  HostName 10.0.0.2\n  User pat\n  IdentityFile ~/.ssh/id_old\n  ProxyCommand nc %h %p\n' }, { name: 'id_old', text: readFileSync(a.s.at('id_old'), 'utf8') }]; await a.go('bring'); await until(() => a.text().includes('nas')); expect(a.text()).toContain('ProxyCommand'); expect(document.body.innerHTML).not.toContain('PRIVATE KEY'); await a.click('Take them over', a.box.querySelector('.pv-two')!); await until(() => a.text().includes('1 servers, 1 keys')); expect(a.data.ssh.hosts[0].keys).toHaveLength(1);
  });
});
