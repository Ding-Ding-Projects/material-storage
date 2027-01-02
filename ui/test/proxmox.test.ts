// The Proxmox manager: every page opened, and the things people do most, done by pressing the buttons.
import { afterEach, describe, expect, it } from 'vitest';
import { TOOLS } from '../src/views/tools/registry';
import { danger } from '../src/views/tools/proxmox/guard';
import { putTogether, takeApart } from '../src/views/tools/proxmox/form';
import { open, real, schema, until, wait } from './proxmox-door';
import { clearVocabulary, saveVocabulary } from '../src/vocab';
import { startOwnWords } from '../src/own-words';

let a: Awaited<ReturnType<typeof open>>; afterEach(async () => { await a?.close(); });
const told = (m: string, p: RegExp) => a.s.w.calls.filter((c: any) => c.method === m && p.test(c.path));

describe('the way in', () => {
  it('is on the Tools page', () => { expect(TOOLS.map((t) => t.id)).toContain('proxmox'); });
  it('adds a server: the certificate first, then one sign-in that leaves a key', async () => {
    a = await open(); await a.go(); await a.still(); expect(a.text()).toContain('No server yet'); await a.go('add');
    await a.type('#pv-address', `127.0.0.1:${a.s.port}`); await a.click('Go on'); await until(() => a.text().includes('Is this your server?')); expect(a.text()).toContain('pve1.example'); expect(a.s.w.calls).toEqual([]); expect(document.querySelector('#pv-password')).toBeNull();
    const sure = document.querySelector<any>('#pv-sure md-switch'); sure.selected = true; sure.dispatchEvent(new Event('change')); await a.type('#pv-password', 'wrong'); await a.click('Sign in'); await until(() => a.text().includes('not right'));
    await a.type('#pv-password', 'correct horse'); await a.click('Sign in'); await until(() => a.text().includes('files'), 'the machines'); expect(JSON.stringify(a.data)).not.toContain('correct horse'); expect(a.data.pve.servers[0].auth.kind).toBe('token');
  });
  it('asks for a code when the person uses one', async () => {
    a = await open(); await a.go('add'); await a.type('#pv-address', `127.0.0.1:${a.s.port}`); await a.click('Go on'); await until(() => document.querySelector('#pv-sure')); const sure = document.querySelector<any>('#pv-sure md-switch'); sure.selected = true; sure.dispatchEvent(new Event('change')); await until(() => document.querySelector('#pv-who'));
    await a.type('#pv-who', 'sam@pve'); await a.type('#pv-password', 'sam sam sam'); await a.click('Sign in'); await a.type('#pv-code', '123456'); await a.click('Sign in'); await until(() => a.text().includes('files')); expect(a.s.w.tokens['sam@pve']).toHaveLength(1);
  });
  it('stops when the certificate changes, and goes on only after a yes', async () => {
    a = await open({ rights: 'all' }); a.data.pve.servers[0].pin = a.data.pve.servers[0].pin.replace(/^../, (x: string) => (x === '00' ? '11' : '00')); const n = a.s.w.calls.length; await a.go(a.id); await until(() => a.text().includes('another certificate')); expect(a.s.w.calls.length).toBe(n);
    await until(() => a.text().includes('pve1.example')); await a.click('Yes, this is my server'); await until(() => a.text().includes('files'));
  });
});

describe('machines', () => {
  it('start at once, and stop only after a yes', async () => {
    a = await open({ rights: 'all' }); await a.go(a.id); await a.still(); await a.click('Start desk-win'); await until(() => a.s.w.guests.find((g: any) => g.vmid === 101).status === 'running'); expect(a.sheet()).toBeNull();
    await a.go(a.id, 'vm', 100); await a.still(); await a.click('Shut down'); await until(() => a.sheet()); expect(a.sheet()!.textContent).toContain('100 files'); await a.click('Cancel', a.sheet()!); expect(told('POST', /shutdown/)).toEqual([]);
    await a.click('Shut down'); await until(() => a.sheet()); await a.click('Shut down', a.sheet()!); await until(() => a.s.w.guests.find((g: any) => g.vmid === 100).status === 'stopped');
  });
  it('several at once', async () => {
    a = await open({ rights: 'all' }); await a.go(a.id); await a.still(); for (const n of ['files', 'web']) { const b = document.querySelector<HTMLInputElement>(`[aria-label="Pick ${n}"]`)!; b.checked = true; b.dispatchEvent(new Event('change')); await wait(3); } await until(() => a.text().includes('2 picked'));
    await a.click('Shut down', a.box.querySelector('.pv-picked')!); await until(() => a.sheet()); expect(a.sheet()!.textContent).toContain('102 web'); await a.click('Shut down', a.sheet()!); await until(() => [100, 102].every((id) => a.s.w.guests.find((g: any) => g.vmid === id).status === 'stopped'));
  });
  it.runIf(real)('are deleted only after the number was typed', async () => {
    a = await open({ rights: 'all' }); await a.go(a.id, 'vm', 101); await a.still(); const { deleteIt } = await import('../src/views/tools/proxmox/machine'), { guestOf } = await import('../src/views/tools/proxmox/client'); deleteIt(a.id, guestOf(a.id, 101)!); await until(() => document.querySelector('#pv-send:not([disabled])')); await a.click('Go on', a.sheet()!); await until(() => document.querySelector('#pv-type')); const yes = document.querySelector<any>('#pv-yes'); expect(yes.hasAttribute('disabled') || yes.disabled).toBe(true); yes.click(); await wait(20); expect(told('DELETE', /qemu/)).toEqual([]);
    await a.type('#pv-type', '100'); document.querySelector<any>('#pv-yes').click(); await wait(20); expect(told('DELETE', /qemu/)).toEqual([]); await a.type('#pv-type', '101'); document.querySelector<any>('#pv-yes').click(); await until(() => !a.s.w.guests.some((g: any) => g.vmid === 101));
  });
  it('new ones are made with what suits them', async () => {
    a = await open({ rights: 'all' }); await a.go(a.id, 'new'); await a.still(); await until(() => document.querySelector<any>('#pv-name')); await a.type('#pv-name', 'fresh'); await until(() => a.text().includes('Make it')); await until(() => !document.querySelector('#pv-make')!.hasAttribute('disabled'), 'the button to be ready'); await wait(20); document.querySelector<any>('#pv-make').click(); await until(() => a.s.w.guests.some((g: any) => g.name === 'fresh'), 'the new machine'); const c = told('POST', /\/qemu$/)[0].p; expect(c.scsi0).toMatch(/^local-lvm:32,/); expect(c.net0).toContain('bridge=vmbr0'); expect(c.vmid).toBe('104');
  });
  it('the text console opens and hears what is typed', async () => {
    globalThis.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never; a = await open({ rights: 'all' }); await a.go(a.id, 'vm', 102, 'screen'); await until(() => document.querySelector('.pv-stage[data-state="on"]'), 'the console').catch((e) => { throw new Error(`${e.message} ${a.text().slice(-400)}`); }); (document.querySelector('pv-screen') as any).type('ls\r'); await until(() => a.s.w.typed === 'ls\r'); await a.go(a.id); await wait(20);
  });
});

describe('a screen that speaks first', () => {
  it('is heard from its first word, also by a page that listens late', async () => {
    a = await open({ rights: 'all' }); const { ask, hear, openLine, pve } = await import('../src/views/tools/proxmox/client'), p = await ask<any>(a.id, { method: 'POST', path: '/nodes/pve1/qemu/100/vncproxy', params: { websocket: 1 } }); let said = '', line = '';
    await openLine({ id: a.id, path: '/nodes/pve1/qemu/100', port: p.port, ticket: p.ticket }, (x) => { line = x; return (v) => { if (v.data) said += new TextDecoder().decode(v.data); }; }); await until(() => said.startsWith('RFB 003'), 'its first word'); hear(line, undefined); await pve('close', { line });
  });
});

describe('after the files were locked', () => {
  it('nothing about the servers stays on the page', async () => {
    let tell: (n: string, v: unknown) => void = () => {}; a = await open({ rights: 'all', say: (f) => { tell = f; } }); const { servers } = await import('../src/views/tools/proxmox/client'); await a.go(a.id); await until(() => a.text().includes('desk-win')); expect(servers.list.length).toBe(1);
    tell('state', { signedIn: false }); expect(servers.list).toEqual([]); expect(servers.at).toBe(0);
  });
});

describe('the words before something is lost', () => {
  it('fields made of parts come back as they were', () => {
    const f: any = [{ n: 'model', default_key: 1 }, { n: 'virtio', alias: 'macaddr', keyAlias: 'model' }, { n: 'macaddr' }, { n: 'bridge' }, { n: 'firewall' }], v = takeApart(f, 'virtio=BC:24:11:00:00:01,bridge=vmbr0,firewall=1'); expect(v).toEqual({ model: 'virtio', macaddr: 'BC:24:11:00:00:01', bridge: 'vmbr0', firewall: '1' }); expect(putTogether(f, { ...v, bridge: 'vmbr1' })).toBe('virtio,macaddr=BC:24:11:00:00:01,bridge=vmbr1,firewall=1'); expect(takeApart([{ n: 'file', default_key: 1 }, { n: 'size' }] as any, 'local-lvm:vm-1-disk-0,size=8G')).toEqual({ file: 'local-lvm:vm-1-disk-0', size: '8G' });
  });
  it('name what is hit', () => {
    const d = (method: string, path: string, params?: any) => danger('x', { method, path, params }); expect(d('GET', '/nodes')).toBeUndefined(); expect(d('POST', '/nodes/pve1/qemu/100/status/start')).toBeUndefined(); expect(d('DELETE', '/nodes/pve1/qemu/100')).toMatchObject({ type: '100' }); expect(d('POST', '/nodes/pve1/qemu', { vmid: 100, archive: 'x', force: 1 })).toMatchObject({ type: '100' }); expect(d('POST', '/nodes/pve1/qemu', { vmid: 100 })).toBeUndefined(); expect(d('PUT', '/nodes/pve1/disks/wipedisk', { disk: '/dev/sdb' })).toMatchObject({ type: '/dev/sdb' }); expect(d('POST', '/nodes/pve1/status', { command: 'reboot' })).toMatchObject({ type: 'pve1' });
    for (const [m, p] of [['POST', '/cluster/firewall/rules'], ['PUT', '/nodes/pve1/qemu/100/firewall/options'], ['PUT', '/nodes/pve1/network'], ['POST', '/nodes/pve1/network'], ['PUT', '/cluster/sdn'], ['POST', '/nodes/pve1/lxc/102/status/stop'], ['POST', '/nodes/pve1/qemu/100/snapshot/a/rollback']]) expect(d(m, p), `${m} ${p}`).toBeTruthy(); expect(d('PUT', '/access/password', { password: 'secret one' })).toBeUndefined(); expect(JSON.stringify(d('POST', '/nodes/pve1/qemu/100/agent/set-user-password', { password: 'secret one' }))).not.toContain('secret one');
  });
  it.runIf(real)('come for every single way to delete', () => { for (const e of schema!) if (e.method === 'DELETE') expect(danger('x', { method: 'DELETE', path: e.path.replace(/\{vmid\}/g, '100').replace(/\{[^}]+\}/g, 'x') }), e.path).toBeTruthy(); });
});

describe.runIf(real)('every page', () => {
  const pages: string[][] = [[], ['new'], ['storage'], ['storage', 'pve1', 'local'], ['storage', 'pve1', 'nas'], ['backups'], ['firewall'], ['firewall', 'groups'], ['firewall', 'addresses'], ['firewall', 'group', 'web'], ['firewall', 'list', 'trusted'], ['sdn'], ['sdn', 'routes'], ['sdn', 'addresses'], ['sdn', 'net', 'labnet'], ['people'], ['people', 'rights'], ['people', 'roles'], ['people', 'keys'], ['people', 'second'], ['people', 'realms'], ['up'], ['pools'], ['pools', 'home'], ['devices'], ['notify'], ['cluster'], ['cluster', 'settings'], ['cluster', 'certificates'], ['cluster', 'numbers'], ['tasks'], ['commands'], ['commands', 'GET', '/version'], ...['', 'parts', 'settings', 'snapshots', 'backups', 'copies', 'firewall', 'tasks'].flatMap((t) => [['vm', '100', t].filter(Boolean), ['vm', '102', t].filter(Boolean)]), ...['', 'updates', 'disks', 'network', 'firewall', 'services', 'certificate', 'ceph', 'copies', 'tasks'].map((t) => ['node', 'pve1', t].filter(Boolean))];
  it('opens, and asks only for what a real server knows', async () => {
    a = await open({ rights: 'all' }); const bad: string[] = [], had = a.s.w.calls; void had;
    for (const p of pages) { await a.go(a.id, ...p); await a.still().catch((e) => bad.push(`${p.join('/')}: ${e.message}`)); const wrong = [...a.box.querySelectorAll('.t-note.bad')].map((x) => x.textContent!.replace(/\s+/g, ' ').trim()); if (wrong.length) bad.push(`${p.join('/')}: ${wrong.join(' | ')}`); if (/undefined|NaN|\[object/.test(a.text())) bad.push(`${p.join('/')}: ${/.{30}(undefined|NaN|\[object).{10}/.exec(a.text())?.[0]}`); }
    expect(bad).toEqual([]);
  }, 60_000);
});

describe("a person's own words", () => {
  it('are on these pages too, but never in the name of a machine or in what has to be typed', async () => {
    a = await open({ rights: 'all' }); startOwnWords(); saveVocabulary(JSON.stringify({ entries: { machine: 'gadget', running: 'humming', files: 'sheets', memory: 'brains', web: 'net' } }));
    try {
      await a.go(a.id); await a.still(); await until(() => a.text().includes('Humming')); expect(a.text()).toContain('New gadget'); expect(a.text()).not.toMatch(/machine/i); expect(a.text()).not.toMatch(/sheets|\bnet\b/);
      await a.go(a.id, 'vm', 100, 'parts'); await a.still(); expect(a.text()).toContain('100 files'); expect(a.text()).toContain('Brains');
      await a.click('Shut down'); await until(() => a.sheet()); await wait(5); expect(a.sheet()!.textContent).toContain('100 files'); expect(a.sheet()!.textContent).not.toContain('sheets');
    } finally { clearVocabulary(); }
  });
});
